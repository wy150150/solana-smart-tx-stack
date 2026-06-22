# Project: Solana Smart Tx Stack

本项目是一个针对 Solana 网络的智能交易栈（Smart Transaction Stack）。它通过订阅实时 Yellowstone gRPC/Geyser 流来实时感知网络状态，计算最佳提交时机并以 Jito Bundle 形式进行智能打包提交，同时引入 AI 决策代理实现失败判定、动态小费计算与自主重试机制，从根本上解决开发者使用基础提交手段时交易容易失败、成本浪费及缺乏自动重试的痛点。

**Core Value:** 构建具备网络实时感知与 AI 自主决策重试能力的智能上链通道，实现高成功率、低延迟、成本自适应的交易打包方案。

## Context

- 项目在 Solana Testnet（测试网）上运行，基于 Geyser gRPC 流提供底层状态订阅（由于 Jito Block Engine 不支持 Devnet 生态）。
- 成功集成最新版 `@google/genai` (2.9.0) 客户端与 AI 反应式自愈自愈机制，并完成了 4 核心自愈 Tools 声明和私钥物理隔离。
- 积累了 10+ 条 Bundle 生命周期与自愈的 JSON 日志于 `logs/bundle-lifecycle.json` 且跑通了故障演示流程。

## Constraints

- **Tech Stack**: TypeScript + Node.js (使用 `jito-ts`, `@solana/web3.js`, `@grpc/grpc-js`/`nice-grpc`)。
- **Testing Environment**: Solana Testnet。
- **AI Model**: Gemini API (如 `gemini-2.5-flash`），具备高频 Tool Calling 与 Reasoning 链输出能力。

## Requirements

### Validated

- ✓ INFRA-01: 锁定包依赖版本 — v1.0
- ✓ INFRA-02: 编译 Yellowstone proto 生成 TS 桩代码 — v1.0
- ✓ INFRA-03: 提供 .env.example 模版 — v1.0
- ✓ MONITOR-01: Slot与Leader订阅及重连机制 — v1.0
- ✓ MONITOR-02: Bounded LIFO 队列防慢消费背压 — v1.0
- ✓ MONITOR-03: 控制台极简 Slot 打印输出 — v1.0
- ✓ SUBMIT-01: Searcher 连接测试网 Block Engine — v1.0
- ✓ SUBMIT-02: 槽位差值 O(1) 过滤出块提交窗口 — v1.0
- ✓ SUBMIT-03: 估算 percentile 动态小费与 8 账户负载均衡轮询 — v1.0
- ✓ SUBMIT-04: 成功提交交易 Bundle 用于链上追踪 — v1.0
- ✓ TRACK-01: Geyser signature 订阅计算Submitted->Confirmed微秒延迟 — v1.0
- ✓ TRACK-02: 捕获异常并归类 4 大错误类别 — v1.0
- ✓ TRACK-03: Expired blockhash 时 confirmed 级自动重发 — v1.0
- ✓ AI-01: Gemini API 集成与 Reasoning Reasoning 推理输出 — v1.0
- ✓ AI-02: 声明 4 核心自愈 Tools 且私钥物理隔离 — v1.0
- ✓ AI-03: 注入过期 Blockhash 故障，由 AI 反应式接管并自动重试自愈 — v1.0
- ✓ VERIFY-01: logs/bundle-lifecycle.json 累计 10+ 条记录且包含 2+ 条自愈案例 — v1.0
- ✓ VERIFY-02: ARCHITECTURE.md 详述各模块 and 自愈隔离逻辑 — v1.0
- ✓ VERIFY-03: README 尾部 3 核心技术问答深度解答 — v1.0

### Active

*(none - all v1.0 requirements validated)*

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| 使用 TypeScript 开发 | 与核心依赖库 `jito-ts` 官方生态完美匹配，类型安全度高 | ✓ Good |
| 运行于 Solana Testnet | 规避了 Jito 对 Devnet 不支持的技术障碍，且无需真实 SOL 成本 | ✓ Good |
| AI 场景选择“场景D” | 全面检验智能上链栈 of 自愈合能力，包含故障注入、决策刷新和重新计费 | ✓ Good |
| AI 选用 Gemini 厂商 | 相比其他厂商，Gemini 在 Tool Calling 上表现出众、响应迅速且成本极低 | ✓ Good |
| 反应式 AI 触发 + 本地重签托管 | AI 仅在特定失败（过期等）时被动唤醒；私钥物理隔离，重签由本地主程序安全执行 | ✓ Good |
| 独立脚本注入故障 | 提交流程核心库保持纯净，编写独立的 src/demo.ts 故意改写 Blockhash 以模拟超时 | ✓ Good |

---
*Last updated: 2026-06-22 after v1.0 milestone completion*
