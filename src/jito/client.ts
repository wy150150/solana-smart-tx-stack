import { searcher } from 'jito-ts';
import { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
import dotenv from 'dotenv';

dotenv.config();

let clientInstance: ReturnType<typeof searcher.searcherClient> | null = null;

/**
 * 获取或初始化 Jito SearcherClient 单例
 */
export function getSearcherClient(): ReturnType<typeof searcher.searcherClient> {
  if (clientInstance) {
    return clientInstance;
  }

  // SUBMIT-01 规范: 在环境变量缺失时默认使用测试网 Block Engine 地址
  const url = process.env.JITO_BLOCK_ENGINE_URL || 'ny.testnet.block-engine.jito.wtf:443';
  const privateKeyStr = process.env.PAYER_PRIVATE_KEY;

  if (!privateKeyStr || privateKeyStr === 'your-payer-wallet-base58-private-key') {
    throw new Error('[Jito Client] PAYER_PRIVATE_KEY is missing or remains default placeholder. Please configure a valid authorized key.');
  }

  try {
    const secretKey = bs58.decode(privateKeyStr.trim());
    const keypair = Keypair.fromSecretKey(secretKey);
    // ponytail: 极简方式直接实例化并缓存，使用 searcher.searcherClient
    clientInstance = searcher.searcherClient(url, keypair);
    return clientInstance;
  } catch (err) {
    console.error('[Jito Client] Failed to decode private key or initialize searcherClient:', err);
    throw err;
  }
}

if (require.main === module) {
  (async () => {
    const privateKeyStr = process.env.PAYER_PRIVATE_KEY;
    if (!privateKeyStr || privateKeyStr === 'your-payer-wallet-base58-private-key') {
      console.log('[Jito Client] Connection test skipped: PAYER_PRIVATE_KEY is not configured. To test connection, please configure a valid authorized key in .env.');
      process.exit(0);
    }

    console.log('[Jito Client] Testing connection to Block Engine...');
    try {
      const client = getSearcherClient();
      console.log('[Jito Client] Fetching Jito Tip Accounts...');
      const accounts = await client.getTipAccounts();
      console.log('[Jito Client] Success! Jito Tip Accounts:', accounts);
    } catch (err: any) {
      if (err && err.code === 7 && err.details && err.details.includes('not authorized')) {
        console.log('[Jito Client] Connected to Block Engine, but key is not authorized (expected).');
        process.exit(0);
      } else {
        console.error('[Jito Client] Self-test failed:', err);
        process.exit(1);
      }
    }
  })();
}
