# Solana Smart Tx Stack (solana-smart-tx-stack)

## What This Is

本项目是一个针对 Solana 网络的智能交易栈（Smart Transaction Stack）。它通过订阅实时 Yellowstone gRPC/Geyser 流来实时感知网络状态，计算最佳提交时机并以 Jito Bundle 形式进行智能打包提交，同时引入 AI 决策代理实现失败判定、动态小费计算与自主重试机制，从根本上解决开发者使用基础提交手段时交易容易失败、成本浪费及缺乏自动重试的痛点。

## Core Value

构建具备网络实时感知与 AI 自主决策重试能力的智能上链通道，实现高成功率、低延迟、成本自适应的交易打包方案。

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] **系统架构与组件设计**：撰写详细的系统整体架构、组件职责、数据流向及 AI 职责边界文档。
- [ ] **实时网络监控**：基于 Yellowstone gRPC/Geyser 订阅实时 Slot 与 Leader Schedule 数据，实现自动重连与背压处理。
- [ ] **提交时机检测**：根据 Leader 调度计算距离下一个 Jito Leader 的 Slot 差，确保在最佳 Jito Leader 窗口内提交（时差 < 2 Slots）。
- [ ] **Jito Bundle 提交**：使用 TypeScript SDK 正确封装并打包交易，向 Jito Block Engine 提交至少 10 个 Bundle。
- [ ] **动态小费计算**：实时抓取 Jito 历史小费数据并结合网络拥堵度动态计算最佳小费，实现计算依据的日志追溯。
- [ ] **全生命周期追踪**：通过 gRPC 流追踪交易四个状态（Submitted → Processed → Confirmed → Finalized），并记录各阶段精确延迟。
- [ ] **交易失败分类**：自动捕获并分类 EXPIRED_BLOCKHASH、FEE_TOO_LOW、COMPUTE_EXCEEDED、BUNDLE_FAILURE 四类交易失败。
- [ ] **自动重试机制**：针对 blockhash 过期或失效的情况，自动刷新并重新发起提交（使用 confirmed 级别的 Blockhash，重试参数可配）。
- [ ] **真实日志收集**：收集至少 10 条真实 Bundle 提交日志，其中必须包含至少 2 条失败日志以作交叉验证。
- [ ] **AI 决策代理（场景 D）**：集成 AI 代理并注入 blockhash 过期故障，代理需通过可见推理（Reasoning）进行失败分类、重计算小费、刷新 blockhash 并自主触发重试。
- [ ] **README 深度解答**：在文档中观察并解答 delta(processed-confirmed) 含义、不使用 finalized blockhash 的原因以及 Jito Leader 跳过槽位的影响。

### Out of Scope

- **主网（Mainnet）首发** — 现阶段交易均在 Devnet 上运行和验证，避免在 Mainnet 上产生高额的真实 SOL 小费与手续费开销。
- **自动额度申请** — 向 SolInfra 申请 Yellowstone gRPC 节点基础设施额度目前需开发者在线下手动完成。

## Context

- 项目是在 Solana Devnet 上运行，基于 Geyser gRPC 流提供底层状态订阅。
- Yellowstone gRPC 节点采用 SolInfra 提供的额度进行连接测试。
- 当前是一个空的 TypeScript 工程，处于从零开始的初始化阶段。

## Constraints

- **Tech Stack**: TypeScript + Node.js (使用 `jito-ts`, `@solana/web3.js`, `@grpc/grpc-js`/`nice-grpc`)。
- **Testing Environment**: Solana Devnet。
- **AI Model**: Gemini API (例如 `gemini-2.5-flash` / `gemini-2.5-pro`），侧重高频的 Tool Use/Function Calling 能力。

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| 使用 TypeScript 开发 | 与核心依赖库 `jito-ts` 官方生态完美匹配，类型安全度高 | — Pending |
| 运行于 Solana Devnet | 降本增效，测试阶段无需产生主网的真实 SOL 损耗 | — Pending |
| AI 场景选择“场景D” | 能够最全面地检验智能上链栈的自愈合能力，包含故障注入、决策刷新和重新计费 | — Pending |
| AI 选用 Gemini 厂商 | 相比其他厂商，Gemini 在 Tool Calling 上表现出众、响应迅速且成本极低 | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-06-22 after initialization*
