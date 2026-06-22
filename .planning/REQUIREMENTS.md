# Requirements: Solana Smart Tx Stack

**Defined:** 2026-06-22  
**Core Value:** 构建具备网络实时感知与 AI 自主决策重试能力的智能上链通道，实现高成功率、低延迟、成本自适应的交易打包方案。

---

## v1 Requirements

项目第一版本必须达成的验收指标。

### INFRA (环境与基础设施搭建)

- [ ] **INFRA-01**: 工程配置文件中必须锁定关键依赖包的版本（`@solana/web3.js` 1.98.4, `jito-ts` 4.2.1, `nice-grpc` 2.1.16, `@google/genai` 2.9.0）。
- [ ] **INFRA-02**: 拉取 `yellowstone-grpc` protobuf 定义文件，并使用工具自动生成对应的 TypeScript 类型和客户端接口代码。
- [ ] **INFRA-03**: 提供 `.env.example` 配置文件，包含 RPC、gRPC 节点地址与 Token、Gemini API Key 及测试账户私钥的配置。

### MONITOR (实时流订阅与 Leader 监控)

- [ ] **MONITOR-01**: 基于 `nice-grpc` 客户端订阅实时 Slot 数据与 Leader Schedule 数据，实现连接中断后的自动指数退避重连。
- [ ] **MONITOR-02**: 处理 gRPC 慢消费（Slow Consumers）带来的背压风险（如使用事件队列进行解耦，保证监听循环不被阻塞），防止连接断连。
- [ ] **MONITOR-03**: 控制台标准输出以极简格式实时输出当前最新 Slot 和 Leader PubKey 信息。

### SUBMIT (Jito Bundle 智能提交与动态小费)

- [ ] **SUBMIT-01**: Searcher 客户端指向 Jito 测试网 Block Engine（`ny.testnet.block-engine.jito.wtf`）。
- [ ] **SUBMIT-02**: 根据当前 Slot 到下一个 Jito Leader Slot 差值进行计算，保证且仅在差值小于 2 个 Slots 时触发 Bundle 提交。
- [ ] **SUBMIT-03**: 抓取 Jito 历史小费百分位数数据并结合当前拥堵度计算动态小费，随机向 8 个官方 Tip 账户之一发起转账（防止账户写锁争用），并在日志中记录详细的小费计算依据。
- [ ] **SUBMIT-04**: 成功向 Jito Block Engine 提交至少 10 个 Bundle 并获取 Bundle ID 用于后续链上追踪。

### TRACK (全生命周期追踪与失败分类)

- [ ] **TRACK-01**: Signature 级订阅 Geyser 流的交易确认状态变化，追踪并计算 `Submitted → Processed → Confirmed → Finalized` 各阶段微秒级延迟并生成 ISO 8601 日志。
- [ ] **TRACK-02**: 自动捕获交易链上处理异常，并分类为 `EXPIRED_BLOCKHASH`、`FEE_TOO_LOW`、`COMPUTE_EXCEEDED`、`BUNDLE_FAILURE` 四类失败。
- [ ] **TRACK-03**: 当交易触发 `EXPIRED_BLOCKHASH` 时，使用 `confirmed` 承诺级别（而非 `finalized`）获取最新 Blockhash 自动刷新并重发，且重试参数可配。

### AI (AI 决策代理 - 场景 D)

- [ ] **AI-01**: 集成 `@google/genai` 并配置系统 Prompt，要求 AI 必须在控制台输出可见的推理链（Reasoning）。
- [ ] **AI-02**: 声明 AI 拥有的 4 个工具（Tools）：`get_tip_data()`、`get_slot_info()`、`classify_failure()`、`retry_bundle()`，且 AI 绝对不接触签名私钥（安全隔离）。
- [ ] **AI-03**: 主动向测试交易中注入过期 Blockhash 故障，触发错误后由 AI 代理接管，AI 代理需经过推理决定刷新 blockhash、重新估计小费、并触发自主重发，实现自愈。

### VERIFY (端到端验证与文档解答)

- [ ] **VERIFY-01**: 在控制台输出符合格式要求的 JSON 格式生命周期日志，记录 ≥ 10 个 Bundle 的信息且必须包含 ≥ 2 个故障注入引起的失败重试案例。
- [ ] **VERIFY-02**: 撰写公开架构文档，内容覆盖整体架构、各组件职责、数据流、故障应对以及 AI 推理边界。
- [ ] **VERIFY-03**: 在 README.md 中解答：delta(processed-confirmed) 的网络状况含义、不能使用 finalized blockhash 的理由，以及 Jito Leader 跳过槽位对 Bundle 的影响。

---

## v2 Requirements

延迟到下一开发版本的功能，暂不列入当前路线图。

### MEV (套利与高级策略)

- **MEV-01**: 集成链上套利/清算等策略，交易栈作为底层库为策略组件提供原子上链保障。

### PROV (自动资金供应)

- **PROV-01**: 实时监控测试钱包资金余额，当低于限额时自动调用外部 Testnet Faucet 接口进行水龙头自动充值。

---

## Out of Scope

显式排除在此版本项目外的内容，以防止需求蔓延。

| 功能 | 排除理由 |
|------|---------|
| 主网真实资金测试 | Mainnet 上测试会产生真实的 SOL 小费与交易费损耗，为降低成本，第一版本锁定在 Testnet 进行。 |
| 自建 Geyser 验证节点 | 维护物理 Geyser 节点和插件的运维成本高，YAGNI（不需要它），我们直接使用云端节点。 |
| 跨链多链事务处理 | 动态小费与 Jito Bundle 是 Solana 链的特有底层机制，项目应聚焦于 Solana 架构，不支持非 Solana 的跨链。 |

---

## Traceability

需求跟踪矩阵，在路线图（ROADMAP.md）制定时映射具体阶段。

| Requirement | Phase | Status |
|-------------|-------|--------|
| INFRA-01 | Phase 1 | Pending |
| INFRA-02 | Phase 1 | Pending |
| INFRA-03 | Phase 1 | Pending |
| MONITOR-01 | Phase 1 | Pending |
| MONITOR-02 | Phase 1 | Pending |
| MONITOR-03 | Phase 1 | Pending |
| SUBMIT-01 | Phase 2 | Pending |
| SUBMIT-02 | Phase 2 | Pending |
| SUBMIT-03 | Phase 2 | Pending |
| SUBMIT-04 | Phase 2 | Pending |
| TRACK-01 | Phase 2 | Pending |
| TRACK-02 | Phase 2 | Pending |
| TRACK-03 | Phase 2 | Pending |
| AI-01 | Phase 3 | Pending |
| AI-02 | Phase 3 | Pending |
| AI-03 | Phase 3 | Pending |
| VERIFY-01 | Phase 3 | Pending |
| VERIFY-02 | Phase 3 | Pending |
| VERIFY-03 | Phase 3 | Pending |

**Coverage:**
- v1 requirements: 19 total
- Mapped to phases: 19
- Unmapped: 0 ✓

---
*Requirements defined: 2026-06-22*  
*Last updated: 2026-06-22 after initial definition*
