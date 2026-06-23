# Solana Smart Transaction Stack — Architecture Design Document

> **Submission for**: Superteam Nigeria — Advanced Infrastructure Challenge: Build a Smart Transaction Stack
> **Date**: 2026-06-23

This document details the **system topology**, **transaction lifecycle data flow**, **AI Agent decision boundaries**, and **private key isolation design** of the Solana Smart Transaction Stack.

---

## 1. System Topology Diagram

The diagram below maps every component in the stack, color-coded by origin:
- 🟦 **Blue** — Original core services (this project)
- 🟩 **Green** — Third-party infrastructure (Helius, Jito, Solana)
- 🟨 **Yellow** — AI Decision Layer (Gemini API)

```mermaid
graph TB
    subgraph USER ["👤 User / Client"]
        U[Application Code]
    end

    subgraph ORIGINAL ["🟦 Smart Transaction Stack — Original Core Services"]
        direction TB
        NM["Network Monitor\n(src/monitor/geyserClient.ts)\n• nice-grpc Yellowstone subscription\n• Bounded LIFO slot queue (cap=1000)\n• Exponential backoff reconnection"]
        LT["Leader Tracker\n(src/monitor/leaderTracker.ts)\n• Jito leader schedule cache\n• O(1) slot-window evaluation\n• Slot gap threshold: < 2 slots"]
        BC["Jito Bundle Client\n(src/jito/bundleClient.ts)\n• Dynamic tip calculation\n• 8-account load balancing\n• Bundle assembly & submission"]
        TK["Transaction Tracker\n(src/monitor/tracker.ts)\n• Geyser sig subscription\n• 4-stage latency measurement\n• Exception classification"]
        AI["AI Self-Healing Agent\n(src/ai/agent.ts)\n• Gemini 2.5 Flash\n• 4 Tool definitions\n• Autonomous retry decisions"]
        LOG["Audit Logger\n(logs/bundle-lifecycle.json)\n• PRD-compliant schema\n• Immutable append-only\n• Full AI reasoning trace"]
    end

    subgraph INFRA ["🟩 External Infrastructure (Existing)"]
        HEL["Helius gRPC\n(Yellowstone / Geyser)\nDevnet endpoint"]
        JITO["Jito Block Engine\n(Testnet)\nBundle submission"]
        SOL["Solana Devnet\n(RPC + On-chain)"]
    end

    subgraph AICLOUD ["🟨 AI Decision Layer"]
        GEM["Google Gemini API\n(gemini-2.5-flash)\nFunction Calling / Tool Use"]
    end

    U -->|"Build & sign transaction"| BC
    NM -->|"Real-time slot stream"| LT
    LT -->|"Slot window OPEN signal"| BC
    BC -->|"Submit bundle"| JITO
    BC -->|"Watch signature"| TK
    TK -->|"Confirm status"| SOL
    TK -->|"On-chain error captured"| AI
    AI <-->|"Tool calls (stateless, desensitized)"| GEM
    AI -->|"retry_bundle command"| BC
    BC --> LOG
    AI --> LOG
    HEL -->|"gRPC stream"| NM
    JITO -->|"Bundle ID / status"| TK
    SOL -->|"blockhash / account state"| BC
```

---

## 2. Transaction Lifecycle Sequence Diagram

This diagram traces the complete data flow from **user intent** → **AI routing** → **MEV-protected bundle submission** → **on-chain finalization**, hitting every evaluation dimension in the bounty spec.

```mermaid
sequenceDiagram
    autonumber
    participant U as 👤 User
    participant NM as Network Monitor<br/>(Geyser gRPC)
    participant LT as Leader Tracker
    participant BC as Jito Bundle Client
    participant AI as AI Self-Healing Agent
    participant GEM as Gemini 2.5 API
    participant JITO as Jito Block Engine<br/>(MEV Protection)
    participant SOL as Solana Devnet

    U->>BC: Build transaction (instruction + keypair)
    BC->>SOL: getLatestBlockhash("confirmed")
    SOL-->>BC: {blockhash, lastValidSlot}

    loop Slot window evaluation (O(1))
        NM->>LT: Slot update (real-time Geyser stream)
        LT-->>BC: Next Jito leader slot gap < 2 → OPEN
    end

    BC->>JITO: Query tip percentiles (p50/p75/p95)
    JITO-->>BC: {p50: 1000, p75: 5000, p95: 10000} lamports
    BC->>BC: Select tip account (1 of 8, load-balanced)
    BC->>BC: Append tip transfer instruction to bundle
    BC->>JITO: sendBundle(signedBundle) ← MEV-protected submission
    JITO-->>BC: bundleId

    note over BC,SOL: Stage 1 — Submitted (T₀)
    BC->>NM: Subscribe to signature via Geyser
    NM-->>BC: Processed notification (T₁, delta = T₁-T₀)
    NM-->>BC: Confirmed notification (T₂, delta = T₂-T₀)
    NM-->>BC: Finalized notification (T₃, delta = T₃-T₀)

    alt ✅ Happy Path: Transaction lands
        BC->>BC: Write SUCCESS log (all 4 timestamps)
    else ❌ Failure: EXPIRED_BLOCKHASH / FEE_TOO_LOW / BUNDLE_FAILURE
        BC->>AI: Hand off error context (errorCode, slot, bundleId)

        note over AI,GEM: AI Self-Healing Loop begins
        AI->>GEM: Tool call: classify_failure(errorCode, rawError)
        GEM-->>AI: {failureClass: "EXPIRED_BLOCKHASH", confidence: 0.97}
        AI->>GEM: Tool call: get_slot_info()
        GEM-->>AI: {currentSlot, nextJitoLeaderSlot, gap}
        AI->>GEM: Tool call: get_tip_data()
        GEM-->>AI: {recommended_tip_lamports: 7500}
        AI->>GEM: Tool call: retry_bundle(originalBundleId, 7500)
        GEM-->>AI: Reasoning: "Blockhash expired, fetch fresh blockhash and retry with +50% tip"

        note over AI,BC: Private key NEVER leaves Node.js process
        AI->>BC: retry_bundle command (logical, desensitized)
        BC->>SOL: getLatestBlockhash("confirmed") ← fresh blockhash
        SOL-->>BC: {newBlockhash, lastValidSlot}
        BC->>BC: Re-sign transaction locally (keypair stays in memory)
        BC->>JITO: sendBundle(newSignedBundle)
        JITO-->>BC: newBundleId

        BC->>BC: Write HEALED log (AI reasoning + new bundleId)
    end
```

---

## 3. Component Responsibilities

| Component | File | Role |
|---|---|---|
| **Network Monitor** | `src/monitor/geyserClient.ts` | Yellowstone gRPC stream, LIFO slot queue, auto-reconnect |
| **Leader Tracker** | `src/monitor/leaderTracker.ts` | Jito leader schedule, O(1) slot-gap check |
| **Jito Bundle Client** | `src/jito/bundleClient.ts` | Dynamic tip, 8-account LB, bundle assembly & submit |
| **Transaction Tracker** | `src/monitor/tracker.ts` | 4-stage latency measurement, exception classification |
| **AI Self-Healing Agent** | `src/ai/agent.ts` | Gemini 2.5 + 4 Tools, autonomous retry decisions |
| **Audit Logger** | `logs/bundle-lifecycle.json` | PRD-compliant append-only lifecycle log |

---

## 4. Key Design Decisions

### 4.1 Why `nice-grpc` + raw proto over `@triton-one/yellowstone-grpc`?

Triton's official SDK v5+ embeds a **Rust NAPI native module**, which breaks in Docker containers, cross-architecture Mac builds (Intel vs Apple Silicon), and serverless environments. `nice-grpc` is pure TypeScript, ships zero native code, and exposes an ergonomic `AsyncIterator` interface:

```typescript
// ponytail: native async iterator — no wrapper class needed
for await (const update of stream) {
  slotQueue.push(update.slot);
}
```

### 4.2 Why `@solana/web3.js` v1.x, not v2.0?

`jito-ts` is built entirely on v1.x types (`Keypair`, `VersionedTransaction`, `Transaction`). Upgrading to v2.0 would introduce severe type conflicts requiring bridging code that violates the YAGNI principle.

### 4.3 Processed vs. Confirmed — what does the latency delta mean?

- **Processed → Confirmed** delta measures the time for **supermajority vote propagation** (typically 400–800ms on devnet).
- This delta is critical for blockhash freshness monitoring: if `Confirmed` is too slow, the blockhash used for signing may expire before the transaction lands, causing `EXPIRED_BLOCKHASH`.
- We use `confirmed` level (not `finalized`) for blockhash retrieval because `finalized` adds an extra ~31 slots (~12s) of unnecessary latency with no benefit for transaction signing safety.

### 4.4 Why not `finalized` for blockhash fetch?

`finalized` blockhash is already ~31 slots old by the time it's retrieved. Solana's `lastValidBlockHeight` window is only 150 blocks. Fetching at `finalized` consumes ~21% of the validity window before the transaction is even signed, dramatically increasing `EXPIRED_BLOCKHASH` risk under high-load conditions.

### 4.5 Impact of Jito leader skip slots

When a Jito leader skips its assigned slots, bundles submitted in that window land in a standard validator block **without MEV ordering guarantees**. Our Leader Tracker monitors this by maintaining the leader schedule cache and rechecking the slot gap before every submission — if the target slot is already past, it defers to the next Jito leader window rather than submitting into a non-Jito block.

---

## 5. Private Key Security & Physical Isolation

```
┌─────────────────────────────────────────────────────────────┐
│             Node.js Process (Local, Trusted)                │
│                                                             │
│  PAYER_PRIVATE_KEY (env var, never serialized)              │
│         │                                                   │
│         ▼                                                   │
│  Keypair.fromSecretKey(bs58.decode(key))                    │
│         │                                                   │
│         ▼                                                   │
│  transaction.sign([payer])  ←── signing happens HERE        │
│         │                                                   │
│         ▼                                                   │
│  sendBundle(signedTxBytes)  ──►  Jito Block Engine          │
│                                                             │
│  AI Agent Tool params: { bundleId, tipLamports }            │
│  ✗ NO private key   ✗ NO raw signature   ✗ NO mnemonic      │
└─────────────────────────────────────────────────────────────┘
```

The AI Agent acts as a pure **logical decision engine**: it receives desensitized context (error codes, slot numbers, tip percentiles) and returns logical commands (`retry_bundle`). All cryptographic operations happen exclusively inside the Node.js process, guaranteeing production-grade private key isolation.

---

## 6. Technology Stack Summary

| Library | Version | Purpose |
|---|---|---|
| `@solana/web3.js` | `^1.98.4` | Solana chain interaction, transaction building |
| `jito-ts` | `^4.2.1` | Jito bundle packaging, tip accounts |
| `nice-grpc` | `^2.1.16` | Yellowstone gRPC stream client |
| `@grpc/grpc-js` | `^1.14.4` | gRPC transport engine |
| `@google/genai` | `^2.9.0` | Gemini 2.5 AI Agent + Tool Calling |
| `protobufjs` | `^8.6.4` | Geyser binary data parsing |
| `bs58` | `^6.0.0` | Base58 key encoding |
| `dotenv` | `^17.4.2` | Secure environment variable loading |
