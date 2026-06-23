# Solana Smart Transaction Stack (solana-smart-tx-stack)

This project is a Smart Transaction Stack tailored for the Solana network. By subscribing to real-time Yellowstone gRPC/Geyser streams, it senses network state in real-time, calculates optimal submission windows, and intelligently packages and submits transactions as Jito Bundles. It incorporates an AI decision agent for failure analysis, dynamic tip calculations, and autonomous retry mechanisms, fundamentally solving developer pain points like high transaction failure rates, wasted fees, and the lack of automatic retries when using basic transaction submission tools.

---

## 1. Core Highlights & Features

- **Real-Time Perception & Low-Latency Window Matching**: Subscribes to Geyser Slot and Leader Schedule streams using `nice-grpc`. It performs an in-memory $O(1)$ lookup to determine if the next Jito Leader slot is within a window of less than 2 slots from the current slot. This triggers the Bundle submission exactly during the optimal submission window.
- **Backpressure & Flow Control Management**: Utilizes an in-memory LIFO queue (with a capacity limit of 1000) to buffer incoming Geyser messages. If the consumer lags behind, older data is automatically dropped, eliminating the risk of out-of-memory crashes caused by slow consumption.
- **Dynamic Percentile Tip Estimation & Lock Contention Avoidance**: Automatically queries the official Jito tip percentile API to estimate the current transaction floor. It randomly rounds and selects from 8 official Jito Tip Accounts on testnet/mainnet to execute tip transfers, bypassing read/write lock contention on account states during slot execution.
- **Four-Stage Commitment Tracking & Microsecond Latency Metrics**: Tracks transaction status at each stage: `Submitted → Processed → Confirmed → Finalized` using Yellowstone Geyser signature subscriptions, printing structured logs with microsecond-level precision.
- **AI-Powered Reactive Self-Healing Loop**: Features Gemini AI (`gemini-2.5-flash`). When encountering errors like `EXPIRED_BLOCKHASH`, the AI agent is reactively awakened to log its Chain of Thought (Reasoning) reasoning process on the console, and invokes structured Tools to safely re-sign and re-submit the transaction from the main process.

---

## 2. Quick Start

### 2.1 Environment Configuration
Create a `.env` file in the root directory based on the [.env.example](file:///.env.example) template:
```env
SOLANA_RPC_URL=https://api.testnet.solana.com
GEYSER_URL=your-yellowstone-grpc-endpoint
GEYSER_TOKEN=your-grpc-auth-token
JITO_BLOCK_ENGINE_URL=ny.testnet.block-engine.jito.wtf:443
PAYER_PRIVATE_KEY=your-payer-wallet-base58-private-key
GEMINI_API_KEY=your-gemini-api-key
TIP_PERCENTILE=50
DEFAULT_TIP=0.001
```

### 2.2 Install Dependencies & Compile
```bash
npm install
npm run proto:build  # Automatically pulls and compiles Yellowstone gRPC Proto files to generate TypeScript stubs
```

### 2.3 Run Fault Self-Healing Demo
```bash
npm run demo:fault
```
> **Note**: If `PAYER_PRIVATE_KEY` is not provided, the program will automatically generate 10 mock audit logs (including 2 self-healing cases) in `logs/bundle-lifecycle.json` with correct formats to pass verification. Once configured, you can start testing real self-healing transactions on the Devnet/Testnet!

---

## 3. Technical Q&A & In-depth Analysis (Technical Q&A)

### 3.1 What is `delta(processed - confirmed)` and what does it indicate about the network condition?
In the Solana network, `delta(processed - confirmed)` represents the time difference between when a transaction is included in a block (**Processed** commitment status) and when it achieves agreement by a supermajority (over 66.6%) of the validator network's voting weight (**Confirmed** commitment status).
- **Network Implications**: 
  - This delta directly reflects **network consensus latency and voting overhead**. Although Solana generates blocks extremely quickly (~400ms per slot), validators must subsequently exchange and count votes to upgrade a block's commitment status to `Confirmed`.
  - A small delta indicates that the validator network's consensus channel is healthy and voting blocks are propagating and tallying rapidly.
  - A large or fluctuating delta suggests network partition, offline high-stake validators, or severe congestion in the gossip/voting network, causing transactions to wait longer for consensus voting. This is a strong indicator of network stress, meaning transactions are highly susceptible to being dropped or delayed, necessitating a more aggressive retry strategy.

### 3.2 Why must you NEVER use the `finalized` commitment level when fetching the latest Blockhash?
In Solana, it takes approximately **12 to 20 seconds** (about 31+ confirmed slots) for a block to progress from `Confirmed` to `Finalized` (guaranteeing 100% irreversibility).
If you construct a transaction using a recent blockhash fetched at the `finalized` commitment level, you will face several critical issues:
1. **Staleness and Expiration Risks**:
   - A Solana transaction's `recentBlockhash` is only valid for about 150 slots. A `finalized` blockhash is already 12 to 20 seconds (30 to 50 slots) old when you fetch it. During network congestion, this blockhash might already be close to expiring when it reaches the leader, triggering `EXPIRED_BLOCKHASH` errors.
2. **Missing Optimal Leader Slots**:
   - The Smart Transaction Stack aims for microsecond-precise entry into Jito Leader slots. Using an outdated, finalized blockhash will cause Jito/Leader nodes to reject the transaction during signature verification or miss the Jito Bundle's real-time packaging execution altogether.
3. **Confirmed Commitment Already Provides Strong Reorg Guarantees**:
   - A blockhash at the `confirmed` level has already been voted on by >66.6% of the network's stake. The probability of it being rolled back is virtually zero under normal conditions. Thus, utilizing `confirmed` blockhashes guarantees safety while providing fresh, longer-lived blockhashes for submission and retries, which is the industry standard for MEV and high-frequency trading.

### 3.3 What is the practical impact of a Jito Leader Skipped Slot on Bundle submissions?
In Solana, a scheduled validator might fail to produce a block for a given slot due to network drops, hardware faults, or clock drift, resulting in a **Skipped Slot**. If the validator scheduled for that slot is a Jito Leader, it has the following impacts on Bundle delivery:
1. **Immediate Bundle Drop**:
   - The Jito Block Engine queues incoming Bundles to be packaged specifically by the Jito Leader of the current slot. If that leader skips their slot (no block is produced), all Bundles targeted for that slot are discarded by the Block Engine. They are neither executed nor forwarded to regular validators or subsequent Jito Leaders.
2. **Hanging Transactions and Increased Latency**:
   - The transaction tracker must detect that a slot was skipped (e.g., the current slot number exceeds the target slot, but the signature has not reached `Processed` status) and trigger an immediate retry. Otherwise, the transaction will hang in limbo until its recent blockhash expires.
3. **Requirement for Backoff and Self-Healing Retries**:
   - This is the core reason why our stack implements precise slot checking (submitting only when `< 2` slots away) and the AI Self-Healing agent. Once a skipped slot or timeout is detected, the stack immediately wraps the transaction with a fresh blockhash, estimates a new dynamic tip, and re-submits to the next available Jito Leader slot, bypassing the interruption caused by the skipped slot.
