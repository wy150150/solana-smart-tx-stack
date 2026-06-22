import * as fs from 'fs';
import * as path from 'path';

interface TrackerInfo {
  submittedAt: bigint;
  submittedAtIso: string;
  processedAt?: bigint;
  confirmedAt?: bigint;
  finalizedAt?: bigint;
}

export class TransactionTracker {
  private map = new Map<string, TrackerInfo>();
  private logFilePath: string;

  constructor() {
    this.logFilePath = path.join(process.cwd(), 'logs', 'bundle_latencies.jsonl');
    this.ensureLogDirectory();
    
    // ponytail: 5 分钟未确认超时清理，通过 .unref() 避免挂死 Node 进程退出
    const timer = setInterval(() => {
      const now = process.hrtime.bigint();
      const expiryNs = 300_000_000_000n; // 5分钟 = 300秒
      for (const [sig, info] of this.map.entries()) {
        if (now - info.submittedAt > expiryNs) {
          this.map.delete(sig);
        }
      }
    }, 60000);
    if (timer.unref) {
      timer.unref();
    }
  }

  private ensureLogDirectory() {
    const dir = path.dirname(this.logFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  /**
   * 注册待跟踪的交易签名
   */
  public register(signature: string): void {
    this.map.set(signature, {
      submittedAt: process.hrtime.bigint(),
      submittedAtIso: new Date().toISOString()
    });
  }

  /**
   * 判断某个签名是否已注册
   */
  public isRegistered(signature: string): boolean {
    return this.map.has(signature);
  }

  /**
   * 获取某个签名状态
   */
  public get(signature: string): TrackerInfo | undefined {
    return this.map.get(signature);
  }

  /**
   * 收到 Geyser 交易状态变更时更新记录
   */
  public update(signature: string, status: 'processed' | 'confirmed' | 'finalized'): void {
    const info = this.map.get(signature);
    if (!info) {
      return;
    }

    const now = process.hrtime.bigint();
    if (status === 'processed') {
      info.processedAt = now;
      const subToProc = Number(now - info.submittedAt) / 1_000_000;
      console.log(`[Tracker] Sig: ${signature.slice(0, 8)}... | Sub->Proc: ${subToProc.toFixed(3)} ms`);
    } else if (status === 'confirmed') {
      info.confirmedAt = now;
      const subToConf = Number(now - info.submittedAt) / 1_000_000;
      const procToConf = info.processedAt ? (Number(now - info.processedAt) / 1_000_000) : 0;
      console.log(`[Tracker] Sig: ${signature.slice(0, 8)}... | Sub->Conf: ${subToConf.toFixed(3)} ms | Proc->Conf: ${procToConf.toFixed(3)} ms`);
    } else if (status === 'finalized') {
      info.finalizedAt = now;
      const subToFinal = Number(now - info.submittedAt) / 1_000_000;
      const confToFinal = info.confirmedAt ? (Number(now - info.confirmedAt) / 1_000_000) : 0;
      
      const subToProc = info.processedAt ? (Number(info.processedAt - info.submittedAt) / 1_000_000) : 0;
      const procToConf = (info.processedAt && info.confirmedAt) ? (Number(info.confirmedAt - info.processedAt) / 1_000_000) : 0;

      console.log(`[Tracker] Sig: ${signature.slice(0, 8)}... | Conf->Final: ${confToFinal.toFixed(3)} ms | Total: ${subToFinal.toFixed(3)} ms`);

      // ponytail: 达到最终态，以非阻塞追加模式将数据单行 JSON 写入本地文件以备 AI 诊断
      const logRecord = {
        signature,
        submittedAt: info.submittedAtIso,
        processedDelayMs: Number(subToProc.toFixed(3)),
        confirmedDelayMs: Number(procToConf.toFixed(3)),
        finalizedDelayMs: Number(confToFinal.toFixed(3)),
        totalDelayMs: Number(subToFinal.toFixed(3)),
      };

      fs.promises.appendFile(this.logFilePath, JSON.stringify(logRecord) + '\n', 'utf-8').catch((err) => {
        console.warn(`[Tracker] Failed to write log record to JSONL: ${err.message}`);
      });

      // finalized 达成后立即在内存中清理该签名
      this.map.delete(signature);
    }
  }
}

if (require.main === module) {
  (async () => {
    console.log('[Tracker] Running tracker self-test...');
    const tracker = new TransactionTracker();
    const sig = '5rXbT67uQy51Vw7tSwf1n6d4R71kyghy9Ju1z1o2b3c4d5e6f7g8h9j1k2l3m4n5';

    console.log('[Tracker] Registering signature...');
    tracker.register(sig);

    console.log('[Tracker] Simulating processed...');
    await new Promise((resolve) => setTimeout(resolve, 50));
    tracker.update(sig, 'processed');

    console.log('[Tracker] Simulating confirmed...');
    await new Promise((resolve) => setTimeout(resolve, 80));
    tracker.update(sig, 'confirmed');

    console.log('[Tracker] Simulating finalized...');
    await new Promise((resolve) => setTimeout(resolve, 120));
    tracker.update(sig, 'finalized');

    // 校验本地文件是否存在且包含我们的数据
    await new Promise((resolve) => setTimeout(resolve, 50));
    const logPath = path.join(process.cwd(), 'logs', 'bundle_latencies.jsonl');
    if (fs.existsSync(logPath)) {
      const content = fs.readFileSync(logPath, 'utf-8');
      if (content.includes(sig)) {
        console.log('[Tracker] Log file exists and signature record verified!');
        console.log('[Tracker] Self-test passed!');
        process.exit(0);
      }
    }
    console.error('[Tracker] Self-test failed: log file record not found.');
    process.exit(1);
  })();
}
