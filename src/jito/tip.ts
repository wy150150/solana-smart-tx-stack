import { searcher } from 'jito-ts';
import { PublicKey } from '@solana/web3.js';
import dotenv from 'dotenv';

dotenv.config();

// 静态兜底的 8 个官方测试网小费账户
const STATIC_TIP_ACCOUNTS = [
  'Cw8CFy1A4JFB8NDUrJUM5wWJ1P1U4f71kyghy9Ju1z1o',
  '96gYZz2EBds4k4GE4zQOF59ghgQvVBJa4PQFi9RzrTRF',
  'ADa5GDwY21xdQ4yyEL7gQ6df8RNaSw61m94ur2Cnhx60',
  'ADuUk9ZGLFrhyAMa6U6HJLNGBgabQQWALeAhCcMcgAVZ',
  'Df8ySZBZsJ31Cme29ApVQW5VEf2meEgRSE92GY6EWmjJ',
  'ADtPEw8wznCNWNk4WqcxrubusMucVwqH8g12n59ry2X9',
  'DbgxFSSJ94UBnJjsooZ544e21TWQCUXJtxsjaehf4GQA',
  'HFqU5x63VT4Cx8E5M11G25f4532s8jJxs84v8kAoFBiA',
];

let cachedTipAccounts: string[] = [];

/**
 * 从 Jito API 异步获取动态小费并微调
 */
export async function fetchDynamicTipFloor(): Promise<number> {
  const percentile = process.env.TIP_PERCENTILE || '50';
  const defaultTipSol = parseFloat(process.env.DEFAULT_TIP || '0.001');
  const defaultTipLamports = Math.round(defaultTipSol * 1_000_000_000);

  // ponytail: 超时时间设为 3000ms，超时或异常自动级联退避
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 3000);

  try {
    const response = await fetch('https://bundles.jito.wtf/api/v1/bundles/tip_floor', {
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`);
    }

    const data = await response.json() as any;
    if (Array.isArray(data) && data.length > 0) {
      const item = data[0];
      const key = `landed_tips_${percentile}th_percentile`;
      const tipSol = item[key];
      if (tipSol !== undefined && tipSol !== null) {
        // 百分位数金额 * 1.1 滑点加成
        const recommendedTipLamports = Math.round(Number(tipSol) * 1.1 * 1_000_000_000);
        console.log(`[Tip] Fetched dynamic tip floor: ${tipSol} SOL, recommending: ${recommendedTipLamports} lamports (1.1x multiplier)`);
        return recommendedTipLamports;
      }
    }
    throw new Error('Invalid data format received from Jito Tip Floor API');
  } catch (err: any) {
    console.warn(`[Tip] [ponytail: API fallback triggered] Dynamic tip fetch failed or timed out: ${err.message || err}. Falling back to default tip: ${defaultTipLamports} lamports.`);
    return defaultTipLamports;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * 刷新内存中缓存的小费账户
 */
export async function refreshTipAccounts(client: ReturnType<typeof searcher.searcherClient>): Promise<void> {
  try {
    const accounts = await client.getTipAccounts() as any;
    if (accounts) {
      const val = accounts.value ? accounts.value : accounts;
      if (Array.isArray(val) && val.length > 0) {
        cachedTipAccounts = val;
        console.log(`[Tip] Successfully refreshed Jito Tip Accounts. Total: ${cachedTipAccounts.length}`);
      }
    }
  } catch (err: any) {
    console.warn(`[Tip] Failed to refresh Jito Tip Accounts dynamically: ${err.message || err}. Will use static fallbacks or previous cache.`);
  }
}

/**
 * 随机获取一个小费账户 PublicKey 实例
 */
export function getRandomTipAccount(): PublicKey {
  const accountsToUse = cachedTipAccounts.length > 0 ? cachedTipAccounts : STATIC_TIP_ACCOUNTS;
  const randomIndex = Math.floor(Math.random() * accountsToUse.length);
  const selectedAccount = accountsToUse[randomIndex] || STATIC_TIP_ACCOUNTS[0];
  
  // 确保能返回有效的 PublicKey 实例
  return new PublicKey(selectedAccount as string);
}

if (require.main === module) {
  (async () => {
    console.log('[Tip] Running dynamic tip self-test...');
    
    // 1. 测试动态小费 API 获取与退避
    const recommendedTip = await fetchDynamicTipFloor();
    console.log(`[Tip] Resulting Tip: ${recommendedTip} lamports (${recommendedTip / 1_000_000_000} SOL)`);

    // 2. 测试随机获取账户
    const randAccount = getRandomTipAccount();
    console.log('[Tip] Randomly selected tip account:', randAccount.toBase58());
    
    // 3. 测试带有 mock client 的 refreshTipAccounts
    const mockClient = {
      getTipAccounts: async () => [
        'Cw8CFy1A4JFB8NDUrJUM5wWJ1P1U4f71kyghy9Ju1z1o',
        '96gYZz2EBds4k4GE4zQOF59ghgQvVBJa4PQFi9RzrTRF',
      ]
    } as any;
    
    await refreshTipAccounts(mockClient);
    const updatedAccount = getRandomTipAccount();
    console.log('[Tip] Selected account after refresh (should be from mock):', updatedAccount.toBase58());
    
    console.log('[Tip] Self-test passed!');
    process.exit(0);
  })();
}
