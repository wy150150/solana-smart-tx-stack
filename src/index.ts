import { Connection } from '@solana/web3.js';
import * as dotenv from 'dotenv';
import { startSlotSubscription } from './monitor/subscriber';
import { BackpressureQueue } from './monitor/queue';
import { startProcessor } from './monitor/processor';

// 加载环境变量
dotenv.config();

async function main() {
  console.log('[System] Initializing Solana Smart Tx Stack...');

  const rpcUrl = process.env.SOLANA_RPC_URL || 'https://api.testnet.solana.com';
  const gRPCUrl = process.env.GEYSER_URL;
  const gRPCToken = process.env.GEYSER_TOKEN;

  if (!gRPCUrl) {
    console.error('[System] Error: GEYSER_URL is not configured in .env');
    process.exit(1);
  }

  const connection = new Connection(rpcUrl);
  
  // ponytail: 默认最大容量 1000，保障高频消息涌入时消费端积压不造成 OOM
  const queue = new BackpressureQueue<{ slot: number; leader: string }>(1000);

  // 启动消费端异步处理器
  startProcessor(queue, async (item) => {
    const lShort = item.leader.length > 16 
      ? `${item.leader.slice(0, 8)}...${item.leader.slice(-8)}`
      : item.leader;
    
    // ponytail: 极简单行覆盖日志防止终端刷屏
    process.stdout.write(`\r[Monitor] Slot: ${item.slot} | Leader: ${lShort}`);
  });

  // 启动 Yellowstone gRPC 订阅
  try {
    await startSlotSubscription(gRPCUrl, gRPCToken, connection, (slot, leader) => {
      // 收到推送，同步且以极低开销直接 push 入列
      queue.push({ slot, leader });
    });
  } catch (err) {
    console.error('[System] Subscription runtime error:', err);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[System] Fatal startup error:', err);
  process.exit(1);
});
