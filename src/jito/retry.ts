import { VersionedTransaction, Keypair, Connection } from '@solana/web3.js';
import { getSearcherClient } from './client';
import { buildJitoBundle } from './bundle';
import { fetchDynamicTipFloor, getRandomTipAccount } from './tip';
import bs58 from 'bs58';

/**
 * 故障分类函数，解析 Jito Bundle Result 拒绝原因
 */
export function classifyFailure(error: any): 'EXPIRED_BLOCKHASH' | 'FEE_TOO_LOW' | 'COMPUTE_EXCEEDED' | 'BUNDLE_FAILURE' {
  const errMsg = typeof error === 'string' ? error : (error.message || JSON.stringify(error) || '');
  if (errMsg.includes('BlockhashNotFound') || errMsg.includes('ExpiredBlockhash') || errMsg.includes('BlockhashNotValid')) {
    return 'EXPIRED_BLOCKHASH';
  }
  if (errMsg.includes('tip') || errMsg.includes('fee') || errMsg.includes('TipError') || errMsg.includes('TipFloor')) {
    return 'FEE_TOO_LOW';
  }
  if (errMsg.includes('exceeded') || errMsg.includes('Simulation') || errMsg.includes('Compute') || errMsg.includes('Slippage')) {
    return 'COMPUTE_EXCEEDED';
  }
  return 'BUNDLE_FAILURE';
}

/**
 * 执行交易超时和 Blockhash 过期的自愈重试逻辑
 */
export async function retryBundle(
  userTx: VersionedTransaction,
  searcher: ReturnType<typeof getSearcherClient>,
  connection: Connection,
  payerKeypair: Keypair,
  retryCount: number
): Promise<{ bundleId: string, newSignature: string } | null> {
  if (retryCount >= 3) {
    console.warn(`[Retry] Max retry count (3) reached. Stopping retry.`);
    return null;
  }

  console.log(`[Retry] [Attempt ${retryCount + 1}] Blockhash expired or timeout, refreshing blockhash and resubmitting Bundle...`);

  try {
    // 1. 拉取 confirmed 级别的最新 Blockhash
    const { blockhash } = await connection.getLatestBlockhash('confirmed');

    // 2. 刷新 recentBlockhash 并重新对交易进行签名
    userTx.message.recentBlockhash = blockhash;
    userTx.sign([payerKeypair]);
    const sigBytes = userTx.signatures[0];
    if (!sigBytes) {
      throw new Error('Transaction signature is empty after signing');
    }
    const newSignature = bs58.encode(sigBytes);

    // 3. 动态计算小费及分配随机收款账户
    const tipLamports = await fetchDynamicTipFloor();
    const tipAccount = getRandomTipAccount();

    // 4. 通过 buildJitoBundle 拼装成新 Bundle
    const b = buildJitoBundle(userTx, payerKeypair, tipLamports, tipAccount, blockhash);

    // 5. 重新向 Jito Searcher 发送 Bundle
    const resp = await searcher.sendBundle(b) as any;
    const bundleId = resp.value ? resp.value : resp;

    console.log(`[Retry] Success resubmitted. New Bundle ID: ${bundleId} | New Signature: ${newSignature}`);
    return { bundleId, newSignature };
  } catch (err: any) {
    console.error(`[Retry] Retry execution failed: ${err.message || err}`);
    return null;
  }
}

if (require.main === module) {
  (async () => {
    console.log('[Retry] Running retry self-test...');

    // 1. 测试 classifyFailure
    const errors = [
      'Error: BlockhashNotFound in slot 100',
      'Bundle rejected due to TipFloorViolation',
      'Simulation failed: Compute budget exceeded',
      'Random network failure'
    ];
    for (const err of errors) {
      console.log(`[Retry] Error: "${err}" -> Classified as: ${classifyFailure(err)}`);
    }

    // 2. 测试 retryBundle 模拟
    const payer = Keypair.generate();
    const recipient = Keypair.generate();
    const { SystemProgram, Transaction: SolTransaction, VersionedTransaction: SolVersionedTransaction } = require('@solana/web3.js');
    
    const tx = new SolTransaction().add(
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: recipient.publicKey,
        lamports: 1000,
      })
    );
    tx.recentBlockhash = '11111111111111111111111111111111';
    tx.feePayer = payer.publicKey;
    const versionedTx = new SolVersionedTransaction(tx.compileMessage());
    versionedTx.sign([payer]);

    const mockConnection = {
      getLatestBlockhash: async () => ({ blockhash: payer.publicKey.toBase58() })
    } as any;

    const mockSearcher = {
      sendBundle: async () => ({ value: 'mockBundleId123456789' })
    } as any;

    const result = await retryBundle(versionedTx, mockSearcher, mockConnection, payer, 0);
    console.log('[Retry] Result of mock retry:', result);

    if (result && result.bundleId === 'mockBundleId123456789') {
      console.log('[Retry] Self-test passed!');
      process.exit(0);
    } else {
      console.error('[Retry] Self-test failed!');
      process.exit(1);
    }
  })();
}
