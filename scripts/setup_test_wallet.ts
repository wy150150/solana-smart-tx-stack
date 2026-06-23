import { Connection, Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
import dotenv from 'dotenv';

dotenv.config();

async function main() {
  console.log('=== [Safety First] Solana Test Wallet Creator & Faucet Airdrop ===');

  const rpcUrl = process.env.SOLANA_RPC_URL || 'https://api.testnet.solana.com';
  console.log(`Connecting to RPC: ${rpcUrl}`);
  const connection = new Connection(rpcUrl, 'confirmed');

  // 1. 生成一个新的完全干净的测试密钥对
  const keypair = Keypair.generate();
  const pubkeyStr = keypair.publicKey.toBase58();
  const privateKeyStr = bs58.encode(keypair.secretKey);

  console.log(`\n🔑 Created New Test Wallet:`);
  console.log(`👉 PUBLIC KEY (Address): ${pubkeyStr}`);
  console.log(`👉 PRIVATE KEY (Base58): ${privateKeyStr}`);
  console.log('\n------------------------------------------------------------');
  console.log('⚠️ WARNING: DO NOT USE THIS WALLET ON SOLANA MAINNET!');
  console.log('This wallet is strictly for local devnet/testnet validation.');
  console.log('------------------------------------------------------------');

  // 2. 尝试从 Devnet Faucet 自动申请 1 SOL 领水
  console.log(`\n💧 Requesting 1 SOL Airdrop for this new wallet...`);
  try {
    const signature = await connection.requestAirdrop(keypair.publicKey, 1_000_000_000);
    console.log(`   Airdrop transaction submitted! Sig: ${signature}`);
    console.log('   Waiting for transaction confirmation...');
    
    // 等待确认
    const latestBlockHash = await connection.getLatestBlockhash();
    await connection.confirmTransaction({
      blockhash: latestBlockHash.blockhash,
      lastValidBlockHeight: latestBlockHash.lastValidBlockHeight,
      signature
    });

    const balance = await connection.getBalance(keypair.publicKey);
    console.log(`✅ Success! Faucet Airdrop Completed.`);
    console.log(`   New Wallet Balance: ${balance / 1_000_000_000} SOL`);
    console.log('\n🎉 Setup Complete!');
    console.log('Please copy the PRIVATE KEY above and paste it into your .env file:');
    console.log(`   PAYER_PRIVATE_KEY=${privateKeyStr}`);
    console.log(`   TIP_PAYER_PRIVATE_KEY=${privateKeyStr}`);
  } catch (err: any) {
    console.error(`❌ Faucet Airdrop failed: ${err.message || err}`);
    console.log('\n💡 Airdrop limits might be triggered. If automatic airdrop failed, you can:');
    console.log(`   1. Open a browser and use a public faucet website: https://faucet.solana.com/`);
    console.log(`   2. Request 1 SOL to the address: ${pubkeyStr}`);
    console.log(`   3. Then copy the PRIVATE KEY above to your .env file.`);
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
});
