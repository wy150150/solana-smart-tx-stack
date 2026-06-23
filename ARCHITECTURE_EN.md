# Solana Smart Transaction Stack - System Architecture Design

This document details the technical architecture, component responsibilities, transaction lifecycle data flow, AI decision agent boundaries, and the physical isolation design for private key leakage prevention in the **Solana Smart Transaction Stack**.

---

## 1. Core Components and Responsibilities

The system consists of four decoupled modules. Their core responsibilities are defined below:

```
+-----------------------------------------------------------+
|                      Network Monitor                      |
|  (nice-grpc Geyser stream subscription & slot tracking)   |
+-----------------------------------------------------------+
                              | (Slot Stream Broadcast)
                              v
+-----------------------------------------------------------+
|                    Jito Bundle Client                     |
| (Searcher engine, slot gap validation, dynamic tipping)   |
+-----------------------------------------------------------+
                              | (On-chain Submission)
                              v
+-----------------------------------------------------------+
|                    Transaction Tracker                    |
| (Geyser signature subscription for Submitted->Finalized)  |
+-----------------------------------------------------------+
                              | (Exception Capture & Handover)
                              v
+-----------------------------------------------------------+
|                 AI Self-healing Agent                     |
|  (Reactive failure evaluation via Gemini 2.5 & E2E Tools) |
+-----------------------------------------------------------+
```

1. **Network Monitor**:
   - Establishes connection to Yellowstone gRPC / Geyser services using `nice-grpc`.
   - Subscribes to real-time Slot and Leader Schedule updates, implementing an exponential backoff auto-reconnection mechanism.
   - Utilizes an in-memory Bounded LIFO Queue (capped at 1,000 slots) to decouple consumer and producer processing speeds, eliminating the risk of connection drops caused by slow consumer accumulation.
2. **Jito Bundle Client**:
   - Manages communication with the Jito Testnet/Mainnet Block Engine.
   - Evaluates submission windows: opens the submission window only when the gap between the current slot and the next Jito Leader slot is `< 2`.
   - Fetches historical Jito tip percentile statistics to calculate dynamic tips, and load-balances across 8 official tip accounts to avoid account write-lock contention.
3. **Transaction Tracker**:
   - Subscribes to Geyser transaction signatures to track transaction confirmation status and measure microsecond-level latencies across four stages: `Submitted -> Processed -> Confirmed -> Finalized`.
   - Captures on-chain execution errors and categorizes exceptions into four classes: `EXPIRED_BLOCKHASH`, `FEE_TOO_LOW`, `COMPUTE_EXCEEDED`, and `BUNDLE_FAILURE`.
4. **AI Self-healing Agent**:
   - Reactive error trigger. It takes over the error context only when regular transaction retries fail or encounter specific system-level errors.
   - Invokes 4 predefined Tools, prints a clear chain of thought (Reasoning) to the console, and makes autonomous recovery decisions.

---

## 2. Transaction Lifecycle Data Flow

The data flow for transaction submission and tracking is as follows:

1. **Submission Evaluation**: The Network Monitor receives a new slot update. The Jito Client performs an O(1) in-memory comparison to open the submission window.
2. **Bundle Assembly & Tipping**: The client queries historical tip percentiles, randomly selects one of the 8 Jito tip accounts, appends the tip transfer instruction to the bundle, and submits the bundle to the Block Engine.
3. **Latency & Lifecycle Tracking**:
   - **Submitted**: The timestamp when the locally signed transaction is dispatched to the Block Engine.
   - **Processed**: The timestamp when the Geyser signature subscription first detects the transaction packed in a block.
   - **Confirmed**: The timestamp when supermajority (66.6%+) voting nodes approve the block.
   - **Finalized**: The timestamp when the block achieves irreversible finalized status.
4. **Self-Healing Loop**:
   - If an `EXPIRED_BLOCKHASH` error is captured, the main program transfers the error context and transaction details to the AI Agent.
   - The AI agent calls `classify_failure` to confirm the error category; calls `get_slot_info` to inspect the Jito Leader window; calls `get_tip_data` to fetch updated tip percentiles.
   - The AI agent triggers `retry_bundle`, instructing the main thread to fetch a fresh `confirmed` level blockhash, re-sign the transaction locally with the new tip, and submit the bundle, concluding the interaction with a new Bundle ID.

---

## 3. Private Key Security & Physical Isolation Design

To prevent private key leakage during interactions with external AI servers, the system implements a strict **Private Key Isolation** architecture:

1. **AI Decoupled Interface**:
   - The parameters for the 4 Tools (`get_tip_data`, `get_slot_info`, `classify_failure`, `retry_bundle`) are completely stateless and desensitized. The AI Agent never receives private keys, mnemonic phrases, or raw transaction signatures.
2. **Local Co-signing**:
   - The private key (`PAYER_PRIVATE_KEY`) resides exclusively in the local Node.js environment variables (`.env`) and memory.
   - When the AI agent decides to re-submit and calls `retry_bundle(originalBundleId, newTipLamports)`, it acts solely as an "external brain" sending a logical retry command.
   - The actual reconstruction of the transaction, retrieval of the latest confirmed blockhash, and transaction signing are performed locally by the Node.js process inside the Tool handler.
   - Only the fully signed transaction payload is dispatched to the network, guaranteeing production-grade private key isolation.
