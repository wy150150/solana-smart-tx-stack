# Solana Smart Tx Stack 架构设计参考 (ARCHITECTURE.md)

本篇文档定义了 **Solana Smart Tx Stack** 的核心系统架构、组件职责边界、数据流向以及 AI 代理的运营职责范围，旨在作为路线图的系统设计指导。

---

## 1. 系统架构与模块划分

系统整体由 5 个核心模块与一个故障注入器组成，各模块间采用松耦合设计：

```mermaid
graph TD
    subgraph Core Transaction Stack
        Geyser[Yellowstone gRPC Stream Monitor]
        Tracker[Transaction Lifecycle Tracker]
        Builder[Transaction Builder & Tip Calculator]
        Jito[Jito Block Engine Client]
    end

    subgraph AI Controller Loop
        Agent[Gemini AI Decision Agent]
        Tools[Function Calling Tools]
    end

    subgraph Simulation
        Fault[Fault Injector]
    end

    %% 数据流
    Geyser -->|Real-time Slot / Leader Schedule| Builder
    Builder -->|VersionedTransaction| Jito
    Jito -->|Bundle Submission| Chain[Solana Testnet]
    Chain -->|gRPC Update Stream| Tracker
    Tracker -->|Failure Event| Agent
    Fault -.->|Inject Expired Blockhash| Builder
    Agent -->|Execute Decision| Tools
    Tools -->|Refresh & Resubmit| Builder
```

### 1.1 模块职责说明

1. **Yellowstone gRPC Stream Monitor (实时监控器)**：
   - *职责*：基于 `nice-grpc` 订阅外部 Geyser 流。
   - *流数据*：实时 Slot、Leader Schedule、最新区块元数据。
   - *特性*：处理底层 TCP 断线重连，采用非阻塞事件发布以消除背压。
2. **Transaction Builder & Tip Calculator (交易构建与智能小费器)**：
   - *职责*：决定何时提交交易（当前槽位距离 Jito Validator 槽位差 < 2）。
   - *小费估算*：动态拉取 Jito tip 历史指标，结合网络拥堵计算最佳 tip（避免硬编码）。
   - *签名封装*：使用本地 Keypair 对打包交易进行签名。
3. **Jito Block Engine Client (Jito 发送客户端)**：
   - *职责*：使用 `jito-ts` 建立与 Jito Testnet Block Engine 的 gRPC 通道，发送打包好的 Bundle，并接收 Bundle ID。
4. **Transaction Lifecycle Tracker (生命周期跟踪器)**：
   - *职责*：通过 gRPC 过滤订阅交易签名，感知其四阶段状态切换并生成结构化 JSON 日志。
   - *失败判定*：当交易未能在有效 Slot 内落链时，将其解析分类为 `EXPIRED_BLOCKHASH` 等错误，并向 AI 控制器抛出失败事件。
5. **Gemini AI Decision Agent & Tools (AI 决策代理)**：
   - *职责*：订阅失败事件。通过可见推理（Reasoning）分析失败原因，调用挂载的 Tool 链自主获取当前槽位/小费并执行重试。
6. **Fault Injector (故障模拟器)**：
   - *职责*：仅在测试或仿真环境下工作，主动篡改交易 Blockhash 以模拟超时，用于触发并检测 AI 的自愈合能力。

---

## 2. 核心数据流向 (Data Flows)

### 2.1 正常提交链路 (Happy Path)
1. `gRPC Stream Monitor` 收到最新 Slot $S$ 和 Leader $L$。
2. `Transaction Builder` 计算发现 $S$ 距离下一个 Jito Leader 的槽位差为 1，满足时差 $< 2$ Slots 条件。
3. `Tip Calculator` 从 `jito-ts` 拉取 tip 均值，决定支付 $10,000$ lamports。
4. 交易与小费转账被打包签名并向 `Jito Block Engine` 提交。
5. `Lifecycle Tracker` 捕捉到链上状态变化，依次记录微秒延迟，最后输出交易成功 JSON。

### 2.2 故障重试链路 (AI Active Repair Path)
1. `Fault Injector` 将交易的 Blockhash 替换为 200 个 Slot 之前的失效哈希。
2. 交易发送后，`Lifecycle Tracker` 在接下来的 150 个 Slot 内未检测到 `Processed` 状态。
3. `Tracker` 通过流超时判定该交易过期，解析出错类型为 `EXPIRED_BLOCKHASH`，将错误对象抛给 `AI Agent`。
4. `AI Agent` 结合当前网络 Slot，推理得出 Blockhash 已过期，必须刷新。
5. AI 调用 `get_tip_data()` 获取最新小费，调用 `retry_bundle()` 传入新参数。
6. `Transaction Builder` 重新拉取 Confirmed 级别的最新 Blockhash，重新签名，再次通过 Jito 发送，并最终确认成功。

---

## 3. AI 代理的职责边界 (AI Boundaries)

为了保证生产系统的安全性与健壮性，AI 代理只扮演**“运营决策者”**而非**“基础执行者”**：
- **AI 拥有的权力**：
  1. *原因推理*：通过阅读原始错误日志推断失败根因。
  2. *参数决策*：根据工具返回的数据，决定小费加价幅度或等待时间。
  3. *控制指令*：下达“开始重试”或“放弃交易”的动作指令。
- **AI 被剥夺的权力 (安全边界)**：
  1. *绝对没有私钥访问权*：AI 不能直接接触或管理本地 Keypair。签名与转账的构建必须在 Core Transaction Stack 的底层执行，AI 只能触发重构动作。
  2. *无权改变业务逻辑*：AI 无法修改交易的目标接收方与转账金额，只能调整 Meta 属性（Blockhash、Tip、发送时机）。
  3. *安全熔断*：设置最大重试上限（如 3 次），防止 AI 在异常网络下陷入无限加价循环造成 SOL 资金流失。
