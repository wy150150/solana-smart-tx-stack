import { Connection, Keypair, VersionedTransaction, SystemProgram, Transaction } from '@solana/web3.js';
import * as dotenv from 'dotenv';
import bs58 from 'bs58';
import { startSlotSubscription } from './monitor/subscriber';
import { startSignatureSubscription } from './monitor/signature';
import { BackpressureQueue } from './monitor/queue';
import { startProcessor } from './monitor/processor';
import { getSearcherClient } from './jito/client';
import { JitoLeaderTracker } from './jito/leader';
import { isSubmitWindowOpen } from './jito/window';
import { fetchDynamicTipFloor, getRandomTipAccount, refreshTipAccounts } from './jito/tip';
import { buildJitoBundle } from './jito/bundle';
import { TransactionTracker } from './monitor/tracker';
import { classifyFailure, retryBundle } from './jito/retry';

dotenv.config();

async function main() {
  console.log('[System] Initializing Solana Smart Tx Stack (Phase 2)...');

  const rpcUrl = process.env.SOLANA_RPC_URL || 'https://api.testnet.solana.com';
  const gRPCUrl = process.env.GEYSER_URL;
  const gRPCToken = process.env.GEYSER_TOKEN;

  if (!gRPCUrl) {
    console.error('[System] Error: GEYSER_URL is not configured in .env');
    process.exit(1);
  }

  // 1. 获取/初始化 Payer Keypair
  let payerKeypair: Keypair;
  const privateKeyStr = process.env.PAYER_PRIVATE_KEY;
  if (!privateKeyStr || privateKeyStr === 'your-payer-wallet-base58-private-key') {
    console.warn('[System] WARNING: PAYER_PRIVATE_KEY is missing. Generating temporary Keypair for simulation.');
    payerKeypair = Keypair.generate();
  } else {
    try {
      payerKeypair = Keypair.fromSecretKey(bs58.decode(privateKeyStr.trim()));
    } catch (err) {
      console.warn('[System] Failed to decode PAYER_PRIVATE_KEY. Generating temporary Keypair.');
      payerKeypair = Keypair.generate();
    }
  }

  const payerPublicKeyStr = payerKeypair.publicKey.toBase58();
  console.log(`[System] Payer Wallet: ${payerPublicKeyStr}`);

  const connection = new Connection(rpcUrl);

  // 2. 初始化 Jito Searcher 客户端
  let searcher: ReturnType<typeof getSearcherClient> | null = null;
  try {
    searcher = getSearcherClient();
    console.log('[System] Jito Searcher Client initialized.');
    
    // 初始化时异步获取一次小费账户
    await refreshTipAccounts(searcher);
    // 开启每 10 分钟刷新小费账户的定时器
    const tipTimer = setInterval(() => {
      if (searcher) refreshTipAccounts(searcher).catch(() => {});
    }, 600000);
    if (tipTimer.unref) tipTimer.unref();
  } catch (err: any) {
    console.warn(`[System] Jito Searcher initialization warning: ${err.message}. Jito integrations will run in simulation mode.`);
  }

  const leaderTracker = new JitoLeaderTracker();
  const txTracker = new TransactionTracker();

  // 3. 订阅 Jito Bundle Result 并处理 EXPIRED_BLOCKHASH 快速重试
  const bundleToUserTx = new Map<string, { userTx: VersionedTransaction, retryCount: number }>();

  if (searcher) {
    try {
      searcher.onBundleResult(
        (result: any) => {
          if (result && result.rejected) {
            const bundleId = result.bundleId;
            const mapped = bundleToUserTx.get(bundleId);
            if (mapped) {
              const failureType = classifyFailure(result.rejected);
              console.log(`\n[Jito] Bundle ${bundleId} rejected. Reason: ${JSON.stringify(result.rejected)} | Classified: ${failureType}`);
              
              if (failureType === 'EXPIRED_BLOCKHASH' && mapped.retryCount < 3) {
                console.log(`[Jito] Expired blockhash detected for bundle ${bundleId}. Resubmitting...`);
                executeRetry(mapped.userTx, mapped.retryCount).catch(() => {});
              }
              bundleToUserTx.delete(bundleId);
            }
          }
        },
        (err: any) => {
          console.warn(`[Jito] Bundle result subscription error: ${err.message || err}`);
        }
      );
    } catch (err: any) {
      console.warn(`[System] Jito onBundleResult subscription failed: ${err.message}`);
    }
  }

  // 4. 重试处理器
  async function executeRetry(userTx: VersionedTransaction, currentRetryCount: number) {
    if (!searcher) return;
    const nextRetry = currentRetryCount + 1;
    const retryResult = await retryBundle(userTx, searcher, connection, payerKeypair, currentRetryCount);
    if (retryResult) {
      const { bundleId, newSignature } = retryResult;
      txTracker.register(newSignature);
      bundleToUserTx.set(bundleId, { userTx, retryCount: nextRetry });
      setupTimeoutTimer(userTx, newSignature, nextRetry);
    }
  }

  // 5. 15秒超时定时器设置
  function setupTimeoutTimer(userTx: VersionedTransaction, signature: string, retryCount: number) {
    const timer = setTimeout(async () => {
      const info = txTracker.get(signature);
      if (info && !info.processedAt) {
        console.log(`\n[Timeout] Transaction ${signature.slice(0, 8)}... not processed in 15s.`);
        if (retryCount < 3) {
          await executeRetry(userTx, retryCount);
        } else {
          console.warn(`[Timeout] Max retries reached for transaction. Giving up.`);
        }
      }
    }, 15000);
    if (timer.unref) {
      timer.unref();
    }
  }

  // 6. 启动 Payer 交易生命周期推送订阅
  startSignatureSubscription(gRPCUrl, gRPCToken, payerPublicKeyStr, (sig, status, slot) => {
    if (txTracker.isRegistered(sig)) {
      txTracker.update(sig, status);
    }
  }).catch((err) => {
    console.error('[System] Signature subscription fatal error:', err);
  });

  // 7. 队列与消费者控制主控制环
  const queue = new BackpressureQueue<{ slot: number; leader: string }>(1000);

  startProcessor(queue, async (item) => {
    if (searcher) {
      leaderTracker.updateSlot(item.slot, searcher);
    }

    const isWindowOpen = isSubmitWindowOpen(item.slot, leaderTracker);
    const lShort = item.leader.length > 16 
      ? `${item.leader.slice(0, 8)}...${item.leader.slice(-8)}`
      : item.leader;
    
    if (isWindowOpen) {
      const diff = leaderTracker.cachedNextLeaderSlot - item.slot;
      console.log(`\n[Jito] Window OPEN! Slot: ${item.slot} | Jito Leader Slot: ${leaderTracker.cachedNextLeaderSlot} | Diff: ${diff}`);
      
      if (searcher) {
        try {
          const { blockhash } = await connection.getLatestBlockhash('confirmed');
          
          // 构造自循环转账测试交易
          const dummyTx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: payerKeypair.publicKey,
              toPubkey: payerKeypair.publicKey,
              lamports: 1000,
            })
          );
          dummyTx.recentBlockhash = blockhash;
          dummyTx.feePayer = payerKeypair.publicKey;

          const versionedTx = new VersionedTransaction(dummyTx.compileMessage());
          versionedTx.sign([payerKeypair]);
          
          const sigBytes = versionedTx.signatures[0];
          if (!sigBytes) {
            throw new Error('Failed to sign versionedTx');
          }
          const userSignature = bs58.encode(sigBytes);

          const tipLamports = await fetchDynamicTipFloor();
          const tipAccount = getRandomTipAccount();

          const b = buildJitoBundle(versionedTx, payerKeypair, tipLamports, tipAccount, blockhash);

          console.log(`[Jito] Submitting Bundle with Payer Signature: ${userSignature}`);
          const resp = await searcher.sendBundle(b) as any;
          const bundleId = resp.value ? resp.value : resp;
          console.log(`[Jito] Submitted Bundle Successful. ID: ${bundleId}`);

          txTracker.register(userSignature);
          bundleToUserTx.set(bundleId, { userTx: versionedTx, retryCount: 0 });

          setupTimeoutTimer(versionedTx, userSignature, 0);

        } catch (err: any) {
          console.error(`[Jito] Failed to construct or send Bundle in window: ${err.message || err}`);
        }
      } else {
        console.log('[Jito] [Simulation] Running bundle submission mockup (Searcher client not authorized).');
      }
    } else {
      const nextLeaderStr = leaderTracker.cachedNextLeaderSlot !== -1 
        ? leaderTracker.cachedNextLeaderSlot.toString() 
        : 'Unknown';
      process.stdout.write(`\r[Monitor] Slot: ${item.slot} | Leader: ${lShort} | Next Jito: ${nextLeaderStr}`);
    }
  });

  // 8. 启动 Yellowstone gRPC Slot 订阅
  try {
    await startSlotSubscription(gRPCUrl, gRPCToken, connection, (slot, leader) => {
      queue.push({ slot, leader });
    });
  } catch (err) {
    console.error('[System] Slot subscription runtime error:', err);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[System] Fatal startup error:', err);
  process.exit(1);
});
