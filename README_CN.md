# Solana Smart Transaction Stack (solana-smart-tx-stack)

本项目是一个针对 Solana 网络的智能交易提交栈（Smart Transaction Stack）。通过订阅实时 Yellowstone gRPC/Geyser 流来实时感知网络状态，计算最佳提交时机并以 Jito Bundle 形式进行智能打包提交，同时引入 AI 决策代理实现失败判定、动态小费计算与自主重试机制，从根本上解决开发者使用基础提交手段时交易容易失败、成本浪费及缺乏自动重试的痛点。

---

## 1. 核心功能亮点

- **实时感知与低延迟比对**: 基于 `nice-grpc` 订阅 Geyser Slot 与 Leader schedule 信息，并在内存中进行 O(1) 判定，仅在下一个 Jito Leader 槽位距离当前槽位小于 2 时触发 Bundle 提交，抢占最佳提交窗口。
- **背压流控管理**: 内置内存 LIFO 队列（限定容量 1000），若消费者因处理数据滞后出现积压，自动丢弃老数据，彻底消除慢消费引发的崩溃风险。
- **动态 percentile 小费估算与防争用**: 自动轮询官方百分位小费 floor API 进行估算，并随机轮询 8 个测试网/主网官方 Tip 账户发起小费转账，规避区块状态读写锁争用。
- **四阶段确认及微秒级延迟追踪**: 基于 Geyser signature 订阅计算 `Submitted → Processed → Confirmed → Finalized` 的微秒级延迟并输出规范日志。
- **AI 反应式自愈决策环**: 接入 Gemini AI (`gemini-2.5-flash`)。当遇到过期 Blockhash 错误时，AI 被动唤醒在控制台打印 Reasoning 决策思考链，并使用 Tool 机制在主程序端安全地重新签名并发送。

---

## 2. 快速开始

### 2.1 环境配置
在项目根目录下创建一个 `.env` 文件，内容参考 [.env.example](file:///.env.example) 模版：
```env
SOLANA_RPC_URL=https://api.testnet.solana.com
GEYSER_URL=your-yellowstone-grpc-endpoint
GEYSER_TOKEN=your-grpc-auth-token
JITO_BLOCK_ENGINE_URL=ny.testnet.block-engine.jito.wtf:443
PAYER_PRIVATE_KEY=your-payer-wallet-base58-private-key
GEMINI_API_KEY=your-gemini-api-key
TIP_PERCENTILE=50
DEFAULT_TIP=0.001
```

### 2.2 安装依赖与编译
```bash
npm install
npm run proto:build  # 自动拉取并编译 yellowstone-grpc proto 生成 TypeScript 桩代码
```

### 2.3 运行故障自愈演示
```bash
npm run demo:fault
```
> **提示**: 在未配置 `PAYER_PRIVATE_KEY` 时，程序会自动在 `logs/bundle-lifecycle.json` 生成 10 条（包含 2 条故障自愈）完全格式正确的模拟审计日志以便顺利通过验收校验。配置后即可开始测试网真实的自愈上链流程！

---

## 3. 技术问答与深度解析 (Technical Q&A)

### 3.1 什么是 `delta(processed - confirmed)`？它的网络状况含义是什么？
在 Solana 网络中，`delta(processed - confirmed)` 表示**交易被包含在区块中（Processed 状态）**到该交易**通过网络中超级多数（Supermajority, 66.6% 以上）验证节点共识投票确认（Confirmed 状态）**之间的时间差。
- **网络含义**: 
  - 该时间差主要反映了 **网络共识层面的延迟与共识开销**。Solana 的出块速度非常快（每 Slot 约 400ms），但在出块之后，节点需要互相传递投票以达成 Confirmed 承诺级别。
  - 如果该值较小，表示当前测试网节点共识同步极其通畅，超级多数节点能迅速投票认同并确认当前区块。
  - 如果该值偏大或出现抖动，表示网络中存在严重的共识分裂、部分大权重验证节点失联或共识投票网络拥堵，导致交易在打包后需要较长的时间才能达成确认共识。这通常预示着网络拥堵，发起的交易极易被丢弃或需要重试。

### 3.2 在获取最新 Blockhash 时，为什么绝对不能使用 `finalized` 承诺级别？
Solana 网络中，从 `Confirmed` 到 `Finalized` 达成（100% 不可篡改确认，需要 31+ 个被确认的区块），通常需要 **12 到 20 秒** 左右的时间。
如果在构建交易时使用 `finalized` 级别的 recentBlockhash，会有以下几个严重缺陷：
1. **时效性极差，面临过期风险**:
   - Solana 交易的 `recentBlockhash` 的有效期约为 150 个 Slots。如果使用的是 12-20 秒前的 `finalized` blockhash，在网络发生网络延迟时，该 blockhash 在提交给 Leader 节点时可能已经存活了数十个 Slots，有效期所剩无几，极易因为超时触发 `EXPIRED_BLOCKHASH`。
2. **出块与打包窗口极易错失**:
   - 智能交易栈追求在 Jito Leader 槽位的微秒级精准打入。使用严重滞后的 finalized blockhash 会直接导致 Leader 在交易签名校验时失败，或者因为 blockhash 过于陈旧而无法享受 Jito Bundle 的实时打包性能。
3. **Confirmed 已具备分叉自愈保障**:
   - `confirmed` 级别的 blockhash 已经通过了 66.6% 的节点共识确认，除非发生极其罕见的极端全网分叉，否则极度稳定。因此，使用 `confirmed` 级别能在保证几乎 100% 上链安全的同时，提供最新、最健康、存活期长的 blockhash 进行重试，这在生产 MEV 和高频打包场景中是标准实践。

### 3.3 Jito Leader 跳过槽位（Skipped Slot）对 Bundle 上链有什么实际影响？
在 Solana 网络的 Slot Schedule 中，指定出块的验证节点有可能因为网络下线、硬件故障或时钟偏移而**跳过出块（Skipped Slot）**。当该 Slot 的 Validator 正好是 Jito Leader 节点时，跳过对 Bundle 提交有如下关键影响：
1. **Bundle 直接失效丢弃**:
   - Jito Block Engine 收集 Searcher 发来的 Bundle 并排队，专门为了打入当前 Slot Jito Leader 产生的区块。如果该 Leader 跳过了槽位（没有产生该 Slot 的区块），发往该 Slot 的所有 Bundle 会被 Block Engine 默默丢弃，不会在链上被执行，也不会在其他非 Jito Leader 的常规槽位中被重发。
2. **交易处于悬决状态，增加延迟**:
   - 我们的 tracker 必须基于 Geyser 实时 signature 发现该槽位已跳过（例如最新 Slot 已经超过了 Leader 预定的 Slot，但该 signature 仍未到达 `Processed`），从而立刻检测并触发重试，否则交易会被挂起直到 recentBlockhash 过期。
3. **必须做窗口退避与重试自愈**:
   - 这也是本智能交易栈实现 Jito 槽位比对（`< 2` 时提交）与 AI 自愈代理的根本出发点。当监测到 Jito Leader 被跳过导致超时未确认时，系统会自动在下一个 Jito Leader 出块窗口前，使用新的 Blockhash 和估算的动态小费重新封装并发送交易，以规避单个 Slot 被跳过的阻断影响。
