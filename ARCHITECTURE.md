# Solana Smart Transaction Stack - 系统架构设计

本文件详述了 **Solana Smart Transaction Stack** 的技术架构、组件分工、交易全生命周期数据流、AI 决策代理的作用边界，以及私钥安全的防泄漏物理隔离设计。

---

## 1. 核心组件与职责划分

系统主要由以下四个相互解耦的模块组成，其核心职责定义如下：

```
+-----------------------------------------------------------+
|                      Network Monitor                      |
| (基于 nice-grpc 订阅 Geyser, 提供 Slot 流与 Leader 跟踪)    |
+-----------------------------------------------------------+
                              | (Slot 流广播)
                              v
+-----------------------------------------------------------+
|                    Jito Bundle Client                     |
| (Searcher 引擎, 处理 Slot 差值判定, 动态小费与 Bundle 组装) |
+-----------------------------------------------------------+
                              | (上链发送)
                              v
+-----------------------------------------------------------+
|                    Transaction Tracker                    |
| (通过 Geyser Signature 订阅追踪Submitted->Finalized四阶段延迟) |
+-----------------------------------------------------------+
                              | (异常捕获与接管)
                              v
+-----------------------------------------------------------+
|                 AI Self-healing Agent                     |
| (调用 Gemini 2.5 反应式评估失败，使用本地 Tools 自主重构重试)  |
+-----------------------------------------------------------+
```

1. **Network Monitor (网络监听模块)**:
   - 基于 `nice-grpc` 连接 Yellowstone gRPC / Geyser 服务。
   - 实时订阅 Slot 和 Leader Schedule 信息，建立指数退避自动重连机制。
   - 使用内存 LIFO 队列（限额 1000 槽位）解耦消费者与生产者的速率差，防止出现慢消费积压导致的连接阻断。
2. **Jito Bundle Client (交易打包客户端)**:
   - 管理与 Jito 测试网/主网 Block Engine 的通信。
   - 实现出块槽位判定：当最新 Slot 距离下一个 Jito Leader Slot 的差值 `< 2` 时打开提交窗口。
   - 抓取 Jito 历史小费 percentile 数据实现动态估算，并负载均衡轮询 8 个官方 Tip 账户，规避写锁争用。
3. **Transaction Tracker (交易追踪器)**:
   - 订阅 Geyser signature 流，实时监测交易确认状态并计算 Submitted -> Processed -> Confirmed -> Finalized 四个阶段的微秒级延迟。
   - 捕捉链上执行报错，并将异常归入 `EXPIRED_BLOCKHASH`、`FEE_TOO_LOW`、`COMPUTE_EXCEEDED`、`BUNDLE_FAILURE` 四类。
4. **AI Self-healing Agent (AI 决策代理)**:
   - 反应式（Reactive）错误唤醒。仅当常规交易重试失败或遭遇特定系统级错误时接管错误上下文。
   - 调用声明的 4 个 Tool，在控制台展示明晰的推理思考链（Reasoning），并完成自愈重构决策。

---

## 2. 交易生命周期数据流

交易的发送与追踪数据流如下：

1. **提交决策**: 监听器收到最新 Slot，Jito 客户端快速比对判定，如符合条件则以 O(1) 内存运算开启发送。
2. **打包转账**: 随机轮询 Tip 账户，拉取 API 估算小费，拼装并追加 Jito Tip 指令后通过 Block Engine 送出。
3. **延迟与追踪**: 
   - **Submitted**: 本地构造签名并交付给 Block Engine 的时刻。
   - **Processed**: Geyser Signature 首次捕捉到交易被打包进区块的 Slot 时刻。
   - **Confirmed**: 交易通过集群超级多数投票达成 Confirmed 级确认的时刻。
   - **Finalized**: 达成不可篡改的 Finalized 承诺级确认的时刻。
4. **故障自愈环**:
   - 若出现 `EXPIRED_BLOCKHASH` 错误，主程序捕获并将上下文传给 AI Agent。
   - AI 发起 `classify_failure` 分析错误类型；发起 `get_slot_info` 评估最新槽位距离；发起 `get_tip_data` 获取更新的小费百分位。
   - AI 发起 `retry_bundle` 指令，告知主程序使用新小费以及刷新后的 recentBlockhash 在本地重新签名提交，取得新 Bundle ID 结束交互。

---

## 3. 私钥安全与物理隔离设计

为彻底防范敏感的钱包私钥在与 AI 外部服务器交互时泄漏，系统在设计上实施了**私钥物理隔离（Private Key Isolation）**：

1. **AI 隔离接触面**:
   - 4个 Tools (`get_tip_data`, `get_slot_info`, `classify_failure`, `retry_bundle`) 的入参设计完全无状态且去敏感化。AI 绝不要求、也不接受任何序列化私钥、明文助记词或签名本身的二进制参数。
2. **主程序本地签名闭环**:
   - 私钥（`PAYER_PRIVATE_KEY`）仅保留在本地 Node.js 内存与 `.env` 安全文件中。
   - 当 AI 推理出需要重构并调用 `retry_bundle(originalBundleId, newTipLamports)` 时，AI 只是扮演了“大脑决策者”发送了一条重试的逻辑指令，具体执行重试时，是由 Node.js 本地主程序在 Tool Handler 内部拉取 Connection confirmed Blockhash、重新构建交易体并读取本地私钥执行签名。
   - 离开本地主程序的只有重新签名后的常规交易字节码与小费转账，保障了生产级别的私钥安全隔离。
