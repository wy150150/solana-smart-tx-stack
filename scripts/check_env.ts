import { Connection, Keypair } from '@solana/web3.js';
import { GoogleGenAI } from '@google/genai';
import { createGeyserClient, getAuthMetadata } from '../src/monitor/client';
import bs58 from 'bs58';
import dotenv from 'dotenv';

dotenv.config();

async function checkSolanaRpc() {
  console.log('\n[1/3] Testing Solana RPC connection...');
  const rpcUrl = process.env.SOLANA_RPC_URL;
  if (!rpcUrl) {
    console.error('❌ SOLANA_RPC_URL is missing in .env');
    return false;
  }
  console.log(`RPC Endpoint: ${rpcUrl}`);
  try {
    const connection = new Connection(rpcUrl, 'confirmed');
    const version = await connection.getVersion();
    console.log(`✅ Solana RPC Connected! Version: ${version['solana-core']}`);
    const slot = await connection.getSlot();
    console.log(`   Current RPC Slot: ${slot}`);
    return true;
  } catch (err: any) {
    console.error(`❌ Solana RPC connection failed: ${err.message || err}`);
    return false;
  }
}

async function checkGemini() {
  console.log('\n[2/3] Testing Gemini API connection...');
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('❌ GEMINI_API_KEY is missing in .env');
    return false;
  }
  console.log('Gemini API Key: Configured (hidden)');
  try {
    const ai = new GoogleGenAI({ apiKey });
    const response = await ai.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: 'Respond with exactly "Hello from Antigravity!" to verify API key connection.'
    });
    console.log(`✅ Gemini API Connected! Response: "${response.text?.trim()}"`);
    return true;
  } catch (err: any) {
    console.error(`❌ Gemini API connection failed: ${err.message || err}`);
    return false;
  }
}

async function* makeRequestGenerator(req: any) {
  yield req;
  while (true) {
    await new Promise((resolve) => setTimeout(resolve, 3600_000));
  }
}

async function checkGeyser() {
  console.log('\n[3/3] Testing Yellowstone gRPC connection...');
  const url = process.env.GEYSER_URL;
  const token = process.env.GEYSER_TOKEN;
  if (!url) {
    console.error('❌ GEYSER_URL is missing in .env');
    return false;
  }
  console.log(`gRPC Endpoint: ${url}`);
  console.log(`gRPC Token: ${token ? 'Configured (hidden)' : 'Not configured'}`);

  try {
    const client = createGeyserClient(url);
    const metadata = getAuthMetadata(token);

    console.log('   Sending subscription request for Slot updates...');
    const subscriptionRequest = {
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

    const stream = client.subscribe(makeRequestGenerator(subscriptionRequest), { metadata });

    console.log('   Waiting for first Yellowstone gRPC streaming response...');
    let received = false;

    // 设置一个 10 秒超时以防节点根本不回数据挂死进程
    const timeoutPromise = new Promise<boolean>((_, reject) =>
      setTimeout(() => reject(new Error('Timeout waiting for gRPC response (10s)')), 10000)
    );

    const streamPromise = (async () => {
      for await (const response of stream) {
        if (response) {
          console.log('✅ Yellowstone gRPC connected and received streaming update!');
          if (response.slot) {
            console.log(`   Received Slot Update Frame! Slot: ${response.slot.slot}`);
          } else {
            console.log(`   Received Response Frame:`, JSON.stringify(response).slice(0, 100));
          }
          return true;
        }
      }
      return false;
    })();

    return await Promise.race([streamPromise, timeoutPromise]);
  } catch (err: any) {
    console.error(`❌ Yellowstone gRPC connection failed: ${err.message || err}`);
    return false;
  }
}

async function checkWallet(connection: Connection) {
  console.log('\n[4/4] Testing Wallet configuration...');
  const privateKeyStr = process.env.PAYER_PRIVATE_KEY;
  if (!privateKeyStr || privateKeyStr === 'your-payer-wallet-base58-private-key') {
    console.error('❌ PAYER_PRIVATE_KEY is missing or using default placeholder value in .env');
    return false;
  }
  try {
    const secretKey = bs58.decode(privateKeyStr.trim());
    const keypair = Keypair.fromSecretKey(secretKey);
    const pubkey = keypair.publicKey.toBase58();
    console.log(`✅ Wallet private key decoded successfully!`);
    console.log(`   Public Key: ${pubkey}`);
    const balance = await connection.getBalance(keypair.publicKey);
    console.log(`   Wallet Balance: ${balance / 1_000_000_000} SOL`);
    if (balance === 0) {
      console.warn(`   ⚠️ Warning: Wallet balance is 0. Real transactions or Jito tips will fail.`);
    }
    return true;
  } catch (err: any) {
    console.error(`❌ Wallet private key verification failed: ${err.message || err}`);
    return false;
  }
}

async function main() {
  console.log('=== Starting Environment Credentials Validation ===');
  const connection = new Connection(process.env.SOLANA_RPC_URL || 'https://api.testnet.solana.com', 'confirmed');
  const rpcOk = await checkSolanaRpc();
  const geminiOk = await checkGemini();
  const geyserOk = await checkGeyser();
  const walletOk = await checkWallet(connection);
  console.log('\n=== Validation Summary ===');
  console.log(`Solana RPC:      ${rpcOk ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`Gemini API:      ${geminiOk ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`Yellowstone gRPC: ${geyserOk ? '✅ PASS' : '❌ FAIL'}`);
  console.log(`Payer Wallet:     ${walletOk ? '✅ PASS' : '❌ FAIL'}`);
  if (rpcOk && geminiOk && geyserOk && walletOk) {
    console.log('\n🎉 All checked configurations are fully operational!');
  } else {
    console.log('\n⚠️ Some checks failed. Please inspect the errors above.');
  }
}

main().catch(err => {
  console.error('Fatal error during validation:', err);
});
