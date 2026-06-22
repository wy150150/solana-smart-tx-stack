import { Connection } from '@solana/web3.js';
import { createGeyserClient, getAuthMetadata } from './client';
import { SubscribeRequest, SubscribeUpdate } from '../proto/geyser';

/**
 * 内存有界/Epoch 级别的 Leader Schedule 缓存
 */
export class LeaderScheduleCache {
  private connection: Connection;
  private firstSlotOfEpoch: number = 0;
  private slotsInEpoch: number = 0;
  private currentEpoch: number = -1;
  private slotToLeaderMap = new Map<number, string>();
  private isFetching = false;

  constructor(connection: Connection) {
    this.connection = connection;
  }

  /**
   * 同步查询给定 Slot 负责的 Leader PubKey
   */
  getLeader(slot: number): string | undefined {
    return this.slotToLeaderMap.get(slot);
  }

  /**
   * 触发异步加载 Epoch 信息的任务（非阻塞）
   */
  checkAndFetchEpoch(slot: number): void {
    if (this.currentEpoch === -1 || slot >= this.firstSlotOfEpoch + this.slotsInEpoch) {
      if (!this.isFetching) {
        this.isFetching = true;
        // ponytail: 异步执行 RPC 查询，不阻塞 Slot 流的迭代速率
        this.fetchEpochInfoAndSchedule(slot).finally(() => {
          this.isFetching = false;
        });
      }
    }
  }

  /**
   * RPC 获取当前 Epoch 详情与 Leader Schedule
   */
  async fetchEpochInfoAndSchedule(slot: number): Promise<void> {
    try {
      const epochInfo = await this.connection.getEpochInfo();
      this.slotsInEpoch = epochInfo.slotsInEpoch;
      this.currentEpoch = epochInfo.epoch;
      this.firstSlotOfEpoch = epochInfo.absoluteSlot - epochInfo.slotIndex;

      const leaderSchedule = await this.connection.getLeaderSchedule();
      if (leaderSchedule) {
        this.slotToLeaderMap.clear();
        for (const [leaderPubKey, relativeSlots] of Object.entries(leaderSchedule)) {
          if (Array.isArray(relativeSlots)) {
            for (const relativeSlot of relativeSlots) {
              this.slotToLeaderMap.set(this.firstSlotOfEpoch + relativeSlot, leaderPubKey);
            }
          }
        }
      }
    } catch (err) {
      // 仅记录，防止抛出未捕获错误导致进程退出
      console.error(`\n[LeaderScheduleCache] Failed to fetch schedule for slot ${slot}:`, err);
    }
  }
}

/**
 * 启动 Slot 流订阅循环
 */
export async function startSlotSubscription(
  grpcUrl: string,
  grpcToken: string | undefined,
  connection: Connection,
  onSlotUpdate: (slot: number, leader: string) => void
): Promise<void> {
  const cache = new LeaderScheduleCache(connection);

  // 启动前先同步预加载一次缓存，保证启动后的首批 Slot 都能关联到 Leader
  console.log('[Monitor] Pre-loading Leader Schedule from RPC...');
  const currentSlot = await connection.getSlot().catch(() => 0);
  await cache.fetchEpochInfoAndSchedule(currentSlot);

  // 构造 Yellowstone gRPC 订阅参数，仅订阅 Slot 更新
  const subscriptionRequest: SubscribeRequest = {
    accounts: {},
    slots: {
      "slots-filter": { filterByCommitment: true }
    },
    transactions: {},
    transactionsStatus: {},
    blocks: {},
    blocksMeta: {},
    entry: {},
    accountsDataSlice: [],
  };

  // 生成器辅助函数：生成 nice-grpc 双向流所需的 AsyncIterable 请求流
  async function* makeRequestGenerator(req: SubscribeRequest) {
    yield req;
    while (true) {
      await new Promise((resolve) => setTimeout(resolve, 3600_000));
    }
  }

  let retries = 0;
  const initialDelay = 1000;
  const maxDelay = 64000;

  // 守护重连循环
  while (true) {
    try {
      const client = createGeyserClient(grpcUrl);
      const metadata = getAuthMetadata(grpcToken);

      console.log(`[Monitor] Connecting to Yellowstone gRPC at ${grpcUrl}...`);
      const stream = client.subscribe(makeRequestGenerator(subscriptionRequest), { metadata });

      let connected = false;

      for await (const response of stream) {
        if (!connected) {
          // ponytail: 真正连上并接收到第一帧数据时，才重置退避乘数，防前置重置漏洞
          connected = true;
          retries = 0;
        }

        if (response.slot) {
          const slot = response.slot.slot;
          
          // 异步且非阻塞地触发可能存在的 Epoch 变更更新
          cache.checkAndFetchEpoch(slot);

          // 极速获取本地缓存的 Leader PubKey 并回调
          const leader = cache.getLeader(slot) || 'Unknown';
          onSlotUpdate(slot, leader);
        }
      }
    } catch (err) {
      const delay = Math.min(initialDelay * Math.pow(2, retries), maxDelay);
      // ponytail: 指数退避以简化网络重连控制环，极简控制台输出
      console.warn(`[Monitor] Stream error: ${(err as Error).message || err}. Reconnecting in ${delay}ms... (Attempt ${retries + 1})`);
      retries++;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
}
