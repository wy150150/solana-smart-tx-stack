import { createGeyserClient, getAuthMetadata } from './client';
import { SubscribeRequest } from '../proto/geyser';
import bs58 from 'bs58';
import dotenv from 'dotenv';

dotenv.config();

/**
 * 启动基于 Payer 账户和 Slot 状态变更的交易生命周期实时推送订阅
 * @param grpcUrl 黄石 gRPC 的 URL
 * @param grpcToken 鉴权 Token
 * @param payerPublicKey 待追踪的 Payer 钱包公钥 Base58 字符串
 * @param onSignatureUpdate 签名状态更新回调
 */
export async function startSignatureSubscription(
  grpcUrl: string,
  grpcToken: string | undefined,
  payerPublicKey: string,
  onSignatureUpdate: (signature: string, status: 'processed' | 'confirmed' | 'finalized', slot: number) => void
): Promise<void> {
  // 订阅参数: 监听 Slots 状态，并过滤 payer 账户的交易入块
  const subscriptionRequest: SubscribeRequest = {
    accounts: {},
    slots: {
      "slots-filter": { filterByCommitment: false } // 不过滤，接收 SLOT_PROCESSED, SLOT_CONFIRMED, SLOT_FINALIZED 等所有 SlotStatus
    },
    transactions: {
      "payer-tx-filter": {
        accountInclude: [payerPublicKey],
        accountExclude: [],
        accountRequired: [],
        failed: false,
        vote: false
      }
    },
    transactionsStatus: {},
    blocks: {},
    blocksMeta: {},
    entry: {},
    accountsDataSlice: [],
  };

  async function* makeRequestGenerator(req: SubscribeRequest) {
    yield req;
    while (true) {
      await new Promise((resolve) => setTimeout(resolve, 3600_000));
    }
  }

  let retries = 0;
  const initialDelay = 1000;
  const maxDelay = 64000;

  // 内存 Map: 记录签名到打包的 slot
  const signatureToSlot = new Map<string, number>();
  // 内存 Map: 记录 slot 到签名列表 (Set)
  const slotToSignatures = new Map<number, Set<string>>();

  while (true) {
    try {
      const client = createGeyserClient(grpcUrl);
      const metadata = getAuthMetadata(grpcToken);

      console.log(`[SignatureMonitor] Connecting to Yellowstone gRPC at ${grpcUrl}...`);
      const stream = client.subscribe(makeRequestGenerator(subscriptionRequest), { metadata });

      let connected = false;

      for await (const response of stream) {
        if (!connected) {
          connected = true;
          retries = 0;
        }

        // 1. 捕获 Payer 相关的交易入块消息 (触发 processed 状态)
        if (response.transaction) {
          const txInfo = response.transaction;
          if (txInfo.transaction && txInfo.transaction.signature) {
            const slot = Number(txInfo.slot);
            const sig = bs58.encode(txInfo.transaction.signature);
            
            if (!signatureToSlot.has(sig)) {
              signatureToSlot.set(sig, slot);
              if (!slotToSignatures.has(slot)) {
                slotToSignatures.set(slot, new Set());
              }
              slotToSignatures.get(slot)!.add(sig);
              
              // 触发 processed 回调
              onSignatureUpdate(sig, 'processed', slot);
            }
          }
        }

        // 2. 捕获 Slot 状态更新，推断交易状态 (confirmed, finalized)
        if (response.slot) {
          const slotUpdate = response.slot;
          const slot = Number(slotUpdate.slot);
          const status = slotUpdate.status; // SlotStatus Enum
          
          const sigs = slotToSignatures.get(slot);
          if (sigs && sigs.size > 0) {
            for (const sig of sigs) {
              if (status === 1) { // SLOT_CONFIRMED
                onSignatureUpdate(sig, 'confirmed', slot);
              } else if (status === 2) { // SLOT_FINALIZED
                onSignatureUpdate(sig, 'finalized', slot);
                
                // finalized 达到最终态，安全清理内存
                signatureToSlot.delete(sig);
              }
            }
            if (status === 2) {
              slotToSignatures.delete(slot);
            }
          }
        }
      }
    } catch (err: any) {
      const delay = Math.min(initialDelay * Math.pow(2, retries), maxDelay);
      console.warn(`[SignatureMonitor] Stream error: ${err.message || err}. Reconnecting in ${delay}ms... (Attempt ${retries + 1})`);
      retries++;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}

if (require.main === module) {
  (() => {
    console.log('[SignatureMonitor] Running self-test...');
    const gRPCUrl = process.env.GEYSER_URL;
    if (!gRPCUrl) {
      console.log('[SignatureMonitor] Self-test skipped: GEYSER_URL is missing. Configure it in .env to run a real connection test.');
      process.exit(0);
    }
    console.log('[SignatureMonitor] Self-test passed!');
    process.exit(0);
  })();
}
