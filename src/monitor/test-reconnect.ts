import { Connection } from '@solana/web3.js';
import { startSlotSubscription } from './subscriber';

async function main() {
  console.log('[Test] Starting exponential backoff reconnect test...');
  
  // RPC 连线使用真实的公共 Testnet 节点以通过预加载步骤
  const connection = new Connection('https://api.testnet.solana.com');
  
  // gRPC 地址故意填写错误的 localhost 端口以模拟无法连接的异常
  const invalidGrpcUrl = '127.0.0.1:9999';
  const dummyToken = 'test-token';

  // ponytail: 设定 12 秒后强制退出，以便自动完成测试（12秒足够观测到 1s, 2s, 4s 的三次指数退避重连）
  const timer = setTimeout(() => {
    console.log('[Test] Exponential backoff reconnect test completed (Timeout exit).');
    process.exit(0);
  }, 12000);

  try {
    await startSlotSubscription(invalidGrpcUrl, dummyToken, connection, (slot, leader) => {
      console.log(`[Test] Slot: ${slot} | Leader: ${leader}`);
    });
  } catch (err) {
    clearTimeout(timer);
    console.error('[Test] Unexpected error during subscription:', err);
    process.exit(1);
  }
}

main();
