/**
 * 轻量级内存有界双端/LIFO (Last-In-First-Out) 队列，用于慢消费下的背压防御
 */
export class BackpressureQueue<T> {
  private queue: T[] = [];
  private readonly maxSize: number;

  constructor(maxSize = 1000) {
    this.maxSize = maxSize;
  }

  /**
   * 向队列中添加新元素。如果超出限制，则从队头移除并丢弃最老的数据。
   */
  push(item: T): void {
    this.queue.push(item);
    if (this.queue.length > this.maxSize) {
      this.queue.shift(); // 丢弃最老的数据
      // ponytail: 队列容量超限，丢弃最老Slot以应对慢消费，并打印防挂死/防 OOM 警报
      console.warn(`[Queue] ponytail: 队列容量超限(${this.maxSize})，丢弃最老 Slot 数据以防御慢消费 OOM`);
    }
  }

  /**
   * 从队列尾部弹出并获取最新的数据（LIFO 策略）
   */
  pop(): T | undefined {
    return this.queue.pop();
  }

  /**
   * 获取当前队列大小
   */
  get size(): number {
    return this.queue.length;
  }
}
