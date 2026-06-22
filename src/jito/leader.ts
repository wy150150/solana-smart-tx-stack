import { searcher } from 'jito-ts';

/**
 * Jito Leader Slot 缓存与非阻塞刷新追踪器
 */
export class JitoLeaderTracker {
  public cachedNextLeaderSlot: number = -1;
  public cachedLeaderIdentity: string = '';
  private isRefreshing: boolean = false;

  /**
   * 异步获取最新的 Jito Leader 信息并刷新缓存
   */
  public async refreshNextLeader(client: ReturnType<typeof searcher.searcherClient>): Promise<void> {
    if (this.isRefreshing) {
      return;
    }
    this.isRefreshing = true;
    try {
      // ponytail: 异步请求 Jito 服务的下一个 Leader 计划
      const resp = await client.getNextScheduledLeader() as any;
      if (resp) {
        const val = resp.value ? resp.value : resp;
        if (val.nextLeaderSlot !== undefined) {
          this.cachedNextLeaderSlot = val.nextLeaderSlot;
          this.cachedLeaderIdentity = val.nextLeaderIdentity;
          console.log(`[LeaderTracker] Refreshed Jito Leader. Next Slot: ${this.cachedNextLeaderSlot}, Identity: ${this.cachedLeaderIdentity}`);
        }
      }
    } catch (err: any) {
      console.warn(`[LeaderTracker] Failed to refresh next Jito leader schedule: ${err.message || err}`);
    } finally {
      this.isRefreshing = false;
    }
  }

  /**
   * 在捕获到新 Slot 时调用，非阻塞触发过期刷新
   */
  public updateSlot(slot: number, client: ReturnType<typeof searcher.searcherClient>): void {
    // ponytail: 只有当 Slot 超过或等于缓存的下一个 Leader Slot 时，才异步触发刷新
    if (this.cachedNextLeaderSlot === -1 || slot >= this.cachedNextLeaderSlot) {
      // 异步调用，绝不阻塞主 Slot 循环
      this.refreshNextLeader(client).catch(() => {});
    }
  }
}

if (require.main === module) {
  // 简易自检，模拟 Slot 流动
  (async () => {
    console.log('[LeaderTracker] Running self-test...');
    const tracker = new JitoLeaderTracker();
    console.log(`[LeaderTracker] Initial cached Slot: ${tracker.cachedNextLeaderSlot}`);
    
    // 模拟一个伪 client 触发刷新
    const mockClient = {
      getNextScheduledLeader: async () => {
        return {
          currentSlot: 1000,
          nextLeaderSlot: 1004,
          nextLeaderIdentity: 'MockJitoValidatorPubkey'
        };
      }
    } as any;

    console.log('[LeaderTracker] Simulating slot update...');
    tracker.updateSlot(999, mockClient);
    
    // 等待异步刷新完成
    await new Promise((resolve) => setTimeout(resolve, 100));
    console.log(`[LeaderTracker] After update, cached Slot: ${tracker.cachedNextLeaderSlot} (Expected: 1004)`);
    
    if (tracker.cachedNextLeaderSlot === 1004) {
      console.log('[LeaderTracker] Self-test passed!');
      process.exit(0);
    } else {
      console.error('[LeaderTracker] Self-test failed!');
      process.exit(1);
    }
  })();
}
