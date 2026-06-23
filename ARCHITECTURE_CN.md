# Solana Smart Transaction Stack — 系统架构设计文档

> **参赛赛事**: Superteam Nigeria — Advanced Infrastructure Challenge: Build a Smart Transaction Stack
> **更新日期**: 2026-06-23

本文件详述了 **Solana Smart Transaction Stack** 的系统拓扑、组件分工、交易全生命周期数据流、AI 决策代理的作用边界，以及私钥安全的物理隔离设计。

---

## 1. 系统拓扑图

下图展示了系统内所有组件的关联关系，通过颜色区分三类来源：
- 🟦 **蓝色** — 原创核心服务（本项目实现）
- 🟩 **绿色** — 既有外部基础设施（Helius / Jito / Solana）
- 🟨 **黄色** — AI 决策层（Gemini API）

```mermaid
graph TB
    subgraph USER ["👤 用户 / 客户端"]
        U[应用代码]
    end

    subgraph ORIGINAL ["🟦 Smart Transaction Stack — 原创核心服务"]
        direction TB
        NM["网络监听模块 Network Monitor\n(src/monitor/geyserClient.ts)\n• nice-grpc Yellowstone 订阅\n• 有界 LIFO Slot 队列（上限 1000）\n• 指数退避自动重连"]
        LT["Leader 追踪器 Leader Tracker\n(src/monitor/leaderTracker.ts)\n• Jito Leader Schedule 缓存\n• O(1) Slot 差值判定\n• 出块窗口阈值: < 2 slots"]
        BC["Jito 打包客户端 Bundle Client\n(src/jito/bundleClient.ts)\n• 动态 Tip 估算\n• 8 个 Tip 账户负载均衡\n• Bundle 组装与发送"]
        TK["交易追踪器 Tx Tracker\n(src/monitor/tracker.ts)\n• Geyser Signature 订阅\n• 四阶段延迟测量\n• 异常归因分类"]
        AI["AI 自愈代理 Self-Healing Agent\n(src/ai/agent.ts)\n• Gemini 2.5 Flash\n• 4 个 Tool 定义\n• 自主重试决策"]
        LOG["审计日志 Audit Logger\n(logs/bundle-lifecycle.json)\n• PRD 规范 Schema\n• 不可变追加写入\n• 完整 AI 推理链记录"]
    end

    subgraph INFRA ["🟩 既有外部基础设施"]
        HEL["Helius gRPC\n(Yellowstone / Geyser)\nDevnet 节点"]
        JITO["Jito Block Engine\n(Testnet)\nBundle 发送端点"]
        SOL["Solana Devnet\n(RPC + 链上状态)"]
    end

    subgraph AICLOUD ["🟨 AI 决策层"]
        GEM["Google Gemini API\n(gemini-2.5-flash)\nFunction Calling / Tool Use"]
    end

    U -->|"构建并签名交易"| BC
    NM -->|"实时 Slot 流"| LT
    LT -->|"出块窗口开启信号"| BC
    BC -->|"发送 Bundle"| JITO
    BC -->|"监听 Signature"| TK
    TK -->|"查询确认状态"| SOL
    TK -->|"捕获链上错误"| AI
    AI <-->|"Tool 调用（无状态、已去敏化）"| GEM
    AI -->|"retry_bundle 指令"| BC
    BC --> LOG
    AI --> LOG
    HEL -->|"gRPC 流"| NM
    JITO -->|"Bundle ID / 状态"| TK
    SOL -->|"blockhash / 账户状态"| BC
```

---

## 2. 交易生命周期时序图

下图完整呈现了交易从**用户发出意图** → **AI 评估路由** → **Jito MEV 防夹打包** → **最终确认上链**的完整数据流向，直接命中官方要求的 Data flow 与 AI Agent responsibilities 考察维度。

```mermaid
sequenceDiagram
    autonumber
    participant U as 👤 用户
    participant NM as 网络监听模块<br/>(Geyser gRPC)
    participant LT as Leader 追踪器
    participant BC as Jito 打包客户端
    participant AI as AI 自愈代理
    participant GEM as Gemini 2.5 API
    participant JITO as Jito Block Engine<br/>（MEV 防夹保护）
    participant SOL as Solana Devnet

    U->>BC: 构建交易（指令 + 密钥对）
    BC->>SOL: getLatestBlockhash("confirmed")
    SOL-->>BC: {blockhash, lastValidSlot}

    loop Slot 窗口判定（O(1) 内存运算）
        NM->>LT: Slot 更新（Geyser 实时流）
        LT-->>BC: 下一个 Jito Leader Slot 差值 < 2 → 窗口开启
    end

    BC->>JITO: 查询 Tip 百分位（p50/p75/p95）
    JITO-->>BC: {p50: 1000, p75: 5000, p95: 10000} lamports
    BC->>BC: 从 8 个 Tip 账户中负载均衡选取一个
    BC->>BC: 将 Tip 转账指令追加至 Bundle
    BC->>JITO: sendBundle(signedBundle) ← MEV 防夹保护提交
    JITO-->>BC: bundleId

    note over BC,SOL: 阶段 1 — Submitted（T₀）
    BC->>NM: 通过 Geyser 订阅 Signature
    NM-->>BC: Processed 通知（T₁，delta = T₁-T₀）
    NM-->>BC: Confirmed 通知（T₂，delta = T₂-T₀）
    NM-->>BC: Finalized 通知（T₃，delta = T₃-T₀）

    alt ✅ 成功路径：交易上链
        BC->>BC: 写入 SUCCESS 日志（含全部 4 个时间戳）
    else ❌ 失败：EXPIRED_BLOCKHASH / FEE_TOO_LOW / BUNDLE_FAILURE
        BC->>AI: 移交错误上下文（errorCode, slot, bundleId）

        note over AI,GEM: AI 自愈循环启动
        AI->>GEM: Tool 调用: classify_failure(errorCode, rawError)
        GEM-->>AI: {failureClass: "EXPIRED_BLOCKHASH", confidence: 0.97}
        AI->>GEM: Tool 调用: get_slot_info()
        GEM-->>AI: {currentSlot, nextJitoLeaderSlot, gap}
        AI->>GEM: Tool 调用: get_tip_data()
        GEM-->>AI: {recommended_tip_lamports: 7500}
        AI->>GEM: Tool 调用: retry_bundle(originalBundleId, 7500)
        GEM-->>AI: 推理: "Blockhash 已过期，获取新 Blockhash 并以 +50% Tip 重试"

        note over AI,BC: 私钥始终不离开 Node.js 进程
        AI->>BC: retry_bundle 逻辑指令（已去敏化）
        BC->>SOL: getLatestBlockhash("confirmed") ← 获取新鲜 Blockhash
        SOL-->>BC: {newBlockhash, lastValidSlot}
        BC->>BC: 本地用私钥重新签名（密钥对驻留内存）
        BC->>JITO: sendBundle(newSignedBundle)
        JITO-->>BC: newBundleId

        BC->>BC: 写入 HEALED 日志（含 AI 推理链 + 新 bundleId）
    end
```

---

## 3. 组件职责总览

| 组件 | 文件 | 职责 |
|---|---|---|
| **Network Monitor** | `src/monitor/geyserClient.ts` | Yellowstone gRPC 流、LIFO Slot 队列、自动重连 |
| **Leader Tracker** | `src/monitor/leaderTracker.ts` | Jito Leader Schedule、O(1) Slot 差值判定 |
| **Jito Bundle Client** | `src/jito/bundleClient.ts` | 动态 Tip、8 账户负载均衡、Bundle 组装与提交 |
| **Transaction Tracker** | `src/monitor/tracker.ts` | 四阶段延迟测量、链上异常归因分类 |
| **AI Self-Healing Agent** | `src/ai/agent.ts` | Gemini 2.5 + 4 Tools、自主重试决策 |
| **Audit Logger** | `logs/bundle-lifecycle.json` | PRD 规范的不可变追加审计日志 |

---

## 4. 关键设计决策

### 4.1 为什么选 `nice-grpc` + 原始 Proto，而非 `@triton-one/yellowstone-grpc`？

Triton 官方 SDK v5+ 内嵌了 **Rust NAPI 原生模块**，会在 Docker 容器、跨架构 Mac（Intel vs Apple Silicon）和 Serverless 环境中产生兼容性灾难。`nice-grpc` 是纯 TypeScript 实现，零原生依赖，并提供优雅的 `AsyncIterator` 接口：

```typescript
// ponytail: native async iterator — 无需包装类
for await (const update of stream) {
  slotQueue.push(update.slot);
}
```

### 4.2 为什么坚守 `@solana/web3.js` v1.x，而非 v2.0？

`jito-ts` 的底层完全绑定 v1.x 类型（`Keypair`、`VersionedTransaction`、`Transaction`）。强行升级至 v2.0 会引发严重的类型冲突，并需要引入违反 YAGNI 原则的大量桥接代码。

### 4.3 Processed vs. Confirmed 的延迟 Delta 意味着什么？

- **Processed → Confirmed** 的 Delta 衡量的是**超级多数投票传播**的时间（Devnet 典型值 400–800ms）。
- 此延迟对 Blockhash 新鲜度监控至关重要：若 `Confirmed` 过慢，签名时使用的 Blockhash 可能在交易落链前过期，触发 `EXPIRED_BLOCKHASH`。
- 我们使用 `confirmed` 级别（而非 `finalized`）获取 Blockhash，因为 `finalized` 会多引入约 ~31 个 Slot（~12 秒）的不必要延迟，且对签名安全性没有额外保障。

### 4.4 为什么不用 `finalized` 获取 Blockhash？

`finalized` 的 Blockhash 被取回时已经是约 ~31 个 Slot 之前的旧值。Solana 的 `lastValidBlockHeight` 有效窗口仅有 150 个 Block。在交易还未签名时就消耗掉 ~21% 的有效期，会在高负载下急剧提升 `EXPIRED_BLOCKHASH` 发生率。

### 4.5 Jito Leader 跳过出块（Skip Slot）的影响

当 Jito Leader 跳过其分配的出块槽位时，在该窗口内提交的 Bundle 会落入普通 Validator 的区块，**丧失 MEV 排序保障**。我们的 Leader Tracker 通过维护 Leader Schedule 缓存并在每次提交前重新检查 Slot 差值来解决这一问题——若目标 Slot 已过期，系统会推迟到下一个 Jito Leader 窗口再提交，而非盲目向非 Jito 区块打包。

---

## 5. 私钥安全与物理隔离设计

```
┌─────────────────────────────────────────────────────────────┐
│             Node.js 进程（本地可信环境）                       │
│                                                             │
│  PAYER_PRIVATE_KEY（env var，从不序列化输出）                  │
│         │                                                   │
│         ▼                                                   │
│  Keypair.fromSecretKey(bs58.decode(key))                    │
│         │                                                   │
│         ▼                                                   │
│  transaction.sign([payer])  ←── 签名在此发生                   │
│         │                                                   │
│         ▼                                                   │
│  sendBundle(signedTxBytes)  ──►  Jito Block Engine           │
│                                                             │
│  AI Agent Tool 参数: { bundleId, tipLamports }               │
│  ✗ 无私钥   ✗ 无原始签名   ✗ 无助记词                          │
└─────────────────────────────────────────────────────────────┘
```

AI Agent 扮演纯粹的**逻辑决策大脑**角色：它接收已去敏化的上下文（错误码、Slot 编号、Tip 百分位数据），输出逻辑级指令（`retry_bundle`）。所有密码学操作严格在 Node.js 进程内部完成，实现生产级别的私钥物理隔离。

---

## 6. 技术栈汇总

| 依赖库 | 版本 | 用途 |
|---|---|---|
| `@solana/web3.js` | `^1.98.4` | Solana 链上交互、交易构建 |
| `jito-ts` | `^4.2.1` | Jito Bundle 打包、Tip 账户管理 |
| `nice-grpc` | `^2.1.16` | Yellowstone gRPC 流客户端 |
| `@grpc/grpc-js` | `^1.14.4` | gRPC 底层传输引擎 |
| `@google/genai` | `^2.9.0` | Gemini 2.5 AI 代理 + Tool Calling |
| `protobufjs` | `^8.6.4` | Geyser 二进制数据解析 |
| `bs58` | `^6.0.0` | Base58 密钥编解码 |
| `dotenv` | `^17.4.2` | 安全加载环境变量 |
