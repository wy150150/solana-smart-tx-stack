# Solana Smart Tx Stack 阶段功能清单 (FEATURES.md)

本篇文档明确了项目各个开发阶段需要实现的具体功能特性 (Features)，为后续 PLAN.md 的编写提供特性基准。

---

## Phase 1: 环境与基础设施搭建

- **锁定的依赖环境**
  - 在 `package.json` 中配置固定依赖版本，特别是 TypeScript 6.0.3、`@solana/web3.js` 1.98.4、`jito-ts` 4.2.1、`nice-grpc` 2.1.16、`@google/genai` 2.9.0。
- **Proto 获取与编译流**
  - 创建本地 `proto/` 目录，拉取 `yellowstone-grpc` 的 `geyser.proto` 与 `solana-storage.proto`。
  - 使用 `ts-proto` + `grpc-tools` 生成 TypeScript 类型和客户端接口。
- **环境变量管理**
  - 配置 `.env.example`，包含 `SOLANA_RPC_URL` (Testnet)、`YELLOWSTONE_GRPC_ENDPOINT`、`YELLOWSTONE_GRPC_TOKEN`、`GEMINI_API_KEY`、`SENDER_KEYPAIR_PATH`。

---

## Phase 2: 实时流订阅与 Leader 监控

- **gRPC 实时订阅客户端**
  - 使用 `nice-grpc` 建立连接，发送 `SubscribeRequest`。
  - 订阅实时 Slot 数据与 Leader Schedule 数据。
- **连接自愈与背压流控**
  - 实现指数退避重连机制，自动处理连接中断。
  - 在客户端处理循环中采用事件分发/无锁队列，确保慢消费（Slow Consumers）不会阻塞 gRPC 读取流，防止连接被服务器断开（背压处理）。
- **指标控制台输出**
  - 实时解析 Slot 消息，并在控制台标准输出中以极简格式打印：`[Geyser] Current Slot: <Slot> | Leader: <PubKey>`。

---

## Phase 3: Jito Bundle 智能提交与动态小费

- **Jito Searcher 客户端集成**
  - 使用 `jito-ts` 初始化 Searcher 客户端并指向 Testnet Block Engine (`ny.testnet.block-engine.jito.wtf`)。
- **提交时机计算引擎**
  - 订阅 `nice-grpc` 导出的 Leader 调度，计算当前 Slot 到下一个 Jito Leader Slot 的差值。
  - 设定窗口阀值：仅在差值小于 2 个 Slots 时触发 Bundle 发送。
- **动态小费计算与支付**
  - 每次发送前调用 `getTipAccounts()` 并随机选择一个 Tip 账户。
  - 动态估算小费（结合网络状态与历史小费数据），通过日志清晰记录计算依据。
  - 构建含有 Tip Transfer 的 `VersionedTransaction`，通过 `searcherClient.sendBundle(bundle)` 提交。

---

## Phase 4: 全生命周期追踪与失败分类

- **四阶段生命周期订阅流**
  - 监听 gRPC 流的交易确认状态变化，追踪以下四个阶段并记录微秒级延迟：
    `Submitted` ➔ `Processed` ➔ `Confirmed` ➔ `Finalized`
  - 每个阶段记录 ISO 8601 时间戳、当前 Slot 和增量延迟 (`latency_delta_ms`)。
- **交易失败自动分类器**
  - 解析订阅流返回的错误详情，自动映射并分类为以下四种状态之一：
    - `EXPIRED_BLOCKHASH`
    - `FEE_TOO_LOW`
    - `COMPUTE_EXCEEDED`
    - `BUNDLE_FAILURE`
- **自动重试通道**
  - 触发 `EXPIRED_BLOCKHASH` 时，使用 `confirmed` 级别（非 `finalized`）向 RPC 获取最新 Blockhash，自动刷新签名并再次提交，支持重试次数和间隔配置。

---

## Phase 5: AI 决策代理与故障注入 (场景 D)

- **Gemini 2.5 客户端集成**
  - 集成 `@google/genai` 客户端，设定系统 Prompt 约束代理必须输出显式推理（Reasoning）。
- **AI 决策工具箱 (Tools)**
  - 声明 JSON Schema 格式的 Tools：
    - `get_tip_data()`
    - `get_slot_info()`
    - `classify_failure()`
    - `retry_bundle()`
- **故障注入触发器**
  - 编写一个模拟模块，在第 1 次发送时故意传入一个过期的 Blockhash 触发错误。
- **AI 自愈决策闭环**
  - 当检测到失败事件时，将失败日志注入 AI。
  - AI 输出推理日志 ➔ 决定调用 `get_tip_data()` 与 `get_slot_info()` ➔ 决定调用 `retry_bundle()` ➔ 发送成功，完整控制台打印 AI Reasoning 步骤。

---

## Phase 6: 端到端验证与深度文档

- **日志收集与交叉验证**
  - 在 Testnet 上运行整个交易栈，自动输出符合 PRD 要求的 JSON 格式生命周期日志。
  - 收集至少 10 条日志，其中包含至少 2 个由故障注入引起的失败重试用例。
- **系统架构图设计与发布**
  - 撰写包含组件职责、数据流、AI 边界和故障处理策略的架构设计文档（发布为公开 URL / Markdown）。
- **README 技术解答撰写**
  - 根据交易栈实际运行数据，详尽回答 `delta(processed-confirmed)` 的意义、Finalizedcommitment 的危害，以及 Jito Slot 跳过对 Bundle 的影响。
