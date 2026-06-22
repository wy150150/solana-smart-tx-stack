# Phase 1: 环境、基础设施与实时流订阅 - Context

**Gathered:** 2026-06-22  
**Status:** Ready for planning  

<domain>
## Phase Boundary

本阶段的目标是锁定依赖版本并自动生成 Yellowstone gRPC 客户端代码，构建高可用、自动重连且具备背压流控机制的实时 Slot 与 Leader 流订阅通道。

</domain>

<decisions>
## Implementation Decisions

### 测试网络选型
- **D-01**: 开发、测试和联调全程使用 **Solana Testnet (测试网)**，彻底放弃 Devnet（由于 Jito 官方 Block Engine 不支持 Devnet 的问题）。

### Proto 编译与管理
- **D-02**: 在 `package.json` 中配置自动拉取和本地编译的一键式脚本。开发时通过 GitHub 自动拉取最新的 `geyser.proto` 与 `solana-storage.proto` 并基于 `ts-proto` 生成无类型错误的 TypeScript 客户端和接口定义，避免一次性手动复制。

### 背压流控与内存管理
- **D-03**: 选用极简的 **内存 LIFO (后进先出) 队列** 缓冲策略。建立一个固定容量限制（最大 1000 槽位）的内存数组，若消费端（Parser）慢于 Geyser 发送速度导致积压超过 1000，则直接丢弃最老的数据，避免内存泄露（OOM）。不使用 Redis 等外部消息队列。

### the agent's Discretion
- 指数退避重连机制的具体参数设计（初始延迟、最大重试次数、延迟上限）。
- Proto 编译生成的中间/临时文件存放结构。
- 控制台 Slot 和 Leader 输出打印的颜色样式和文本格式。

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### 基础需求与问题规避
- `PRD.md` — 包含对环境配置、实时监控及背压流控的基本验收指标。
- `.planning/research/PITFALLS.md` — 重点分析了 Jito 对 Devnet 不兼容的生态瓶颈和 gRPC 慢消费断连的避坑措施。

### 技术选型与组件架构
- `.planning/research/STACK.md` — 规定了锁定的关键三方库依赖版本（`@solana/web3.js` 1.98.4, `jito-ts` 4.2.1, `nice-grpc` 2.1.16）。
- `.planning/research/ARCHITECTURE.md` — Section 1 & Section 2，规定了 Network Monitor 的职责边界和背压流控的组件向导。

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `package.json` / `tsconfig.json` — 现成的基础工程环境配置文件，在此基础上添加脚本与依赖即可。

### Established Patterns
- 目前项目为新建状态，在此阶段我们将确立 Proto 自动生成和 `nice-grpc` 消费的工程范式。

### Integration Points
- 项目核心入口（如 `src/index.ts`）将作为 Network Monitor 的启动节点，是未来 Phase 2 的主要触发入口。

</code_context>

<deferred>
## Deferred Ideas

- Jito Bundle 智能提交与时机引擎 (Phase 2)
- 动态小费估算与百分位竞标 (Phase 2)
- 交易四阶段追踪及 `EXPIRED_BLOCKHASH` 自动重试 (Phase 2)
- AI 决策代理故障自愈与 Tools 工具包设计 (Phase 3)
- 架构图正式发布与 README.md 技术问题深度解答 (Phase 3)

</deferred>

---

*Phase: 01-环境、基础设施与实时流订阅*  
*Context gathered: 2026-06-22*
