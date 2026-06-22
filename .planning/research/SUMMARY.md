# Solana Smart Tx Stack 路线图阶段规划建议 (SUMMARY.md)

本篇文档为 **Solana Smart Tx Stack** 项目提出阶段结构推荐与排序依据，旨在指导路线图（ROADMAP.md）的编写。

## 1. 推荐阶段划分

根据功能内聚性与依赖先后顺序，建议将项目划分为 6 个阶段：

```mermaid
graph TD
    P1[Phase 1: 环境与基础设施搭建] --> P2[Phase 2: 实时流订阅与 Leader 监控]
    P2 --> P3[Phase 3: Jito Bundle 智能提交与动态小费]
    P3 --> P4[Phase 4: 全生命周期追踪与失败分类]
    P4 --> P5[Phase 5: AI 决策代理与故障注入]
    P5 --> P6[Phase 6: 端到端验证与深度文档]
```

- **Phase 1: 环境与基础设施搭建**
  - *目标*：锁定并安装 TypeScript/Node.js 核心依赖包，拉取并编译 Yellowstone gRPC 的 Proto 文件，配置并跑通 Testnet 基础 RPC 连接。
- **Phase 2: 实时流订阅与 Leader 监控**
  - *目标*：基于 `nice-grpc` 订阅 Yellowstone Geyser 实时 Slot 与 Leader Schedule，建立具备自动重连和基本背压流控的流通道，向控制台输出当前 Slot 和 Leader 地址。
- **Phase 3: Jito Bundle 智能提交与动态小费**
  - *目标*：集成 `jito-ts`，实现计算“距离下一个 Jito Leader 的 Slot 差”以判断提交窗口（时差 < 2 Slots）；通过 `getTipAccounts()` 动态拉取小费账户并结合网络延迟动态计算小费，成功向 Jito Block Engine 发送 Bundle。
- **Phase 4: 全生命周期追踪与失败分类**
  - *目标*：基于 Geyser 实时流追踪 Submitted → Processed → Confirmed → Finalized 四个阶段的延迟并打印标准日志；捕获并分类 4 种典型失败（EXPIRED_BLOCKHASH, FEE_TOO_LOW, COMPUTE_EXCEEDED, BUNDLE_FAILURE），并在 Blockhash 过期时使用 Confirmed 级别块哈希触发重试。
- **Phase 5: AI 决策代理与故障注入 (场景 D)**
  - *目标*：集成 `@google/genai` 客户端，向 AI 注入 Blockhash 过期故障；AI 通过 Reasoning 分析失败原因，自主决策调用 Tool 刷新 Blockhash、重算小费并触发重试。
- **Phase 6: 端到端验证与深度文档**
  - *目标*：在 Testnet 连续执行 Bundle 提交，收集 10 条真实日志（包含至少 2 个失败用例）；完成架构设计文档（系统图、数据流、AI 职责），并在 README 中深度解答 PRD 的 3 大核心技术问题。

---

## 2. 排序合理性说明 (Ordering Rationale)

1. **基础先行**：gRPC 的 Proto 编译（Phase 1）与 Yellowstone Geyser 流订阅（Phase 2）是整个交易栈的“眼睛”。只有能实时看到 Slot 变化和 Leader 调度，后面的智能提交时机计算（Phase 3）才有数据源。
2. **渐进式打包**：在能够顺利发送 Bundle 且不硬编码小费（Phase 3）之后，再引入生命周期追踪和失败分类（Phase 4）。这保证了我们在测试失败和重试逻辑时，交易发送和状态订阅这两大模块是高可用的。
3. **AI 隔离集成**：AI 代理（Phase 5）处于控制流的最高层。如果在最底层交易通道不稳的情况下贸然接入 AI，会导致故障排查极其困难。因此，必须等 Phase 1-4 的核心交易逻辑与自动重试自愈逻辑完全稳定并留出 Tool 接口后，再通过 AFC (Automatic Function Calling) 将 AI 接入。
4. **最终验证与沉淀**：Phase 6 收集交叉验证日志并撰写技术文档，此时系统已稳定运转，可提供最真实的运行数据来解答 README 问题。
