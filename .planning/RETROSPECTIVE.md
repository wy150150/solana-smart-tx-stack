# Project Retrospective

记录 Solana Smart Transaction Stack 项目交付历程中的决策得失、经验教训与 convention 模式。

---

## Milestone: v1.0 — MVP Shipped

**Shipped:** 2026-06-22  
**Phases:** 3 | **Plans:** 9 | **Tasks:** 26  

### What Was Built
- **实时网络感知订阅**: 锁定 dependency 版本，拉取编译生成 nice-grpc 类型的 Yellowstone TS 客户端，支持高可用 Slot/Leader 订阅与指数退避重连。
- **出块窗口出击与动态估算**: SearcherClient 测试网对接，O(1) 槽位判定（`< 2` 时发送），Jito Tip 百分位动态小费获取与 8 Tip 账户轮询分发。
- **生命周期精密追踪**: 订阅 Geyser 签名事件以微秒计算四阶段延迟，分类并捕获 4 大报错，实现 confirmed 级 expired blockhash 自愈重发。
- **AI 自愈决策与安全隔离**: 引入 @google/genai，声明 4 自愈 Tools，配合本地重签实现物理级私钥安全隔离，被动捕获超时自愈。

### What Worked (高效率之处)
- **Bounded LIFO 队列**: 内存 LIFO 队列轻便解决了 Yellowstone 流在海量 DEX 上出块慢消费断连难题，避免引入 Redis 复杂系统。
- **物理签名隔离**: AI Tool 仅返决策指令，Node.js 闭环重签名。该设计极度安全，防泄露，也大大简化了 prompt 设计复杂度。
- **独立故障注入**: 核心交易库不含脏代码，用独立的 `src/demo.ts` 主动抛过期 blockhash，自愈测试干净快捷。

### What Was Inefficient (低效/教训)
- **网络选型阻碍**: 早期因为 Jito 不支持 Devnet 发生了生态环境断层。后期决定在 Solana Testnet 上全速跑通，耽搁了初始进程。对于底层生态交互，应在 Phase 0 阶段彻底对齐 Jito/Solana 生态更新状况。

### Key Lessons
- **API key 及签名隔离**: 在 AI 智能上链场景中，必须严格规范 AI 仅负责“感知”与“决策提供”，绝不能将核心敏感资产（如私钥、主签名证书）交给 AI 模型。
- **Confirmed 级别 Blockhash 效率**: confirmed 级 Blockhash 足够确保交易安全，相比 finalized 级其长活特性是自愈重发打入 Leader 区块的最佳实践。
