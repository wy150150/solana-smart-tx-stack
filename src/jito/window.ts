import { JitoLeaderTracker } from './leader';

/**
 * 判断当前是否处于最适合提交 Jito Bundle 的槽位窗口
 * @param currentSlot 当前捕获的出块槽位
 * @param tracker JitoLeaderTracker 实例
 */
export function isSubmitWindowOpen(currentSlot: number, tracker: JitoLeaderTracker): boolean {
  if (tracker.cachedNextLeaderSlot === -1) {
    return false;
  }
  
  const diff = tracker.cachedNextLeaderSlot - currentSlot;
  // ponytail: 极简且零阻塞的 LIFO 内存比对，只有在当前 slot 距离下一个 Jito Leader Slot 的差值在 [0, 1] 之间时返回 true
  return diff >= 0 && diff < 2;
}

if (require.main === module) {
  // 运行模拟测试
  (() => {
    console.log('[Window] Running self-test...');
    const tracker = new JitoLeaderTracker();
    tracker.cachedNextLeaderSlot = 1005;

    const testCases = [
      { slot: 1000, expected: false },
      { slot: 1003, expected: false },
      { slot: 1004, expected: true }, // diff = 1
      { slot: 1005, expected: true }, // diff = 0
      { slot: 1006, expected: false } // diff = -1
    ];

    let passed = true;
    for (const tc of testCases) {
      const result = isSubmitWindowOpen(tc.slot, tracker);
      console.log(`[Window] Slot: ${tc.slot} | Next Jito: 1005 | Open: ${result} | Expected: ${tc.expected}`);
      if (result !== tc.expected) {
        passed = false;
      }
    }

    if (passed) {
      console.log('[Window] Self-test passed!');
      process.exit(0);
    } else {
      console.error('[Window] Self-test failed!');
      process.exit(1);
    }
  })();
}
