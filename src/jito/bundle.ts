import { bundle } from 'jito-ts';
import { Keypair, PublicKey, VersionedTransaction } from '@solana/web3.js';

/**
 * 构建 Jito Bundle 并追加小费交易
 * @param userTx 用户签名好的原始交易 (必须是 VersionedTransaction)
 * @param tipKeypair 支付小费的钱包 Keypair
 * @param tipLamports 小费金额（Lamports）
 * @param tipAccount 接收小费的官方账号 PublicKey
 * @param recentBlockhash 用于小费交易的 recentBlockhash
 */
export function buildJitoBundle(
  userTx: VersionedTransaction,
  tipKeypair: Keypair,
  tipLamports: number,
  tipAccount: PublicKey,
  recentBlockhash: string
): bundle.Bundle {
  // 实例化 Bundle 对象，上限设为 5 个交易
  const bundleInstance = new bundle.Bundle([userTx], 5);
  
  // ponytail: 调用 jito-ts 官方推荐的 addTipTx，屏蔽底层的转账指令构建细节
  const result = bundleInstance.addTipTx(tipKeypair, tipLamports, tipAccount, recentBlockhash);
  
  if (result instanceof Error) {
    throw result;
  }
  
  return bundleInstance;
}

if (require.main === module) {
  (async () => {
    console.log('[Bundle] Running self-test...');
    try {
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
      
      // 编译并签名为 VersionedTransaction
      const versionedTx = new SolVersionedTransaction(tx.compileMessage());
      versionedTx.sign([payer]);

      const tipAccount = Keypair.generate().publicKey;
      const b = buildJitoBundle(
        versionedTx,
        payer,
        10000,
        tipAccount,
        '11111111111111111111111111111111'
      );

      console.log('[Bundle] Successfully built Jito Bundle.');
      console.log('[Bundle] Transactions count in bundle:', (b as any).transactions.length);
      console.log('[Bundle] Self-test passed!');
      process.exit(0);
    } catch (err) {
      console.error('[Bundle] Self-test failed:', err);
      process.exit(1);
    }
  })();
}
