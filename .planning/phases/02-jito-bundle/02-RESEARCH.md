# Phase 2 Technical Research: Jito Bundle & Lifetime Tracker

## 1. Jito-ts SDK Core Details
- **SearcherClient**：可以通过 `searcherClient(url, keypair)` 创建。在测试网（Testnet），`url` 为 `ny.testnet.block-engine.jito.wtf:443`。
- **Scheduled Leader**：`getNextScheduledLeader()` 可以通过 gRPC 从 Block Engine 极速获取当前的槽和下一个 Jito Leader Slot。
- **Bundle Packaging**：`Bundle` 类提供了构造函数和 `addTipTx` 方法：
  ```typescript
  const bundle = new Bundle([userTx], 5);
  bundle.addTipTx(tipKeypair, tipLamports, new PublicKey(randomTipAccount), recentBlockhash);
  ```
  这使得添加 Tip 交易变得极其轻量，避开了底层序列化逻辑。
- **Tip Accounts**：Jito Testnet 的 8 个静态 Tip 账户需要内置到代码中：
  - `Cw8CFy1A4JFB8NDUrJUM5wWJ1P1U4f71kyghy9Ju1z1o`
  - `96gYZz2EBds4k4GE4zQOF59ghgQvVBJa4PQFi9RzrTRF`
  - `ADa5GDwY21xdQ4yyEL7gQ6df8RNaSw61m94ur2Cnhx60`
  - `ADuUk9ZGLFrhyAMa6U6HJLNGBgabQQWALeAhCcMcgAVZ`
  - `Df8ySZBZsJ31Cme29ApVQW5VEf2meEgRSE92GY6EWmjJ`
  - `ADtPEw8wznCNWNk4WqcxrubusMucVwqH8g12n59ry2X9`
  - `DbgxFSSJ94UBnJjsooZ544e21TWQCUXJtxsjaehf4GQA`
  - `HFqU5x63VT4Cx8E5M11G25f4532s8jJxs84v8kAoFBiA`

## 2. Dynamic Tip Calculation & Fallback
- **API Endpoint**：`https://bundles.jito.wtf/api/v1/bundles/tip_floor`
- **Response Format**：
  ```json
  [
    {
      "time": "2026-06-22T12:00:00Z",
      "landed_tips_25th_percentile": 0.0001,
      "landed_tips_50th_percentile": 0.0005,
      "landed_tips_75th_percentile": 0.001,
      "landed_tips_95th_percentile": 0.005,
      "landed_tips_max": 0.05
    }
  ]
  ```
- **Math Conversion**：返回值为 SOL，需乘以 `10^9`（`LAMPORTS_PER_SOL`）。
- **Fallback Logic**：使用 `try-catch` 请求此 REST 端点。如果超时或报错，系统自动退避到使用环境变量里的 `DEFAULT_TIP`（默认 0.001 SOL）来进行小费支付。

## 3. Window Detection (O(1) Memory Check)
- 为在 gRPC 最新 Slot 消息到达时实现绝对零延迟比对，绝不可在此时同步 await 任何 Jito SDK 的网络接口。
- **缓存机制**：
  - 启动时异步拉取一次并设置 `cachedNextLeaderSlot = nextLeaderSlot`。
  - Yellowstone 每秒推送数十帧 Slot 数据。当 `cachedNextLeaderSlot - S < 2` 且 `cachedNextLeaderSlot >= S`，表明进入最佳提交窗口，主流程允许发送。
  - 当监测到 `S >= cachedNextLeaderSlot` 时，说明当前 Leader 已过期，立刻触发**异步非阻塞**的 `searcher.getNextScheduledLeader()` 刷新缓存。

## 4. Geyser Stream Transaction Lifecycle Tracking & Auto-Retry
- **Transaction Subscription**：
  Yellowstone gRPC `SubscribeRequest` 支持在 `transactions` 中指定过滤：
  ```typescript
  transactions: {
    "tx-filter": {
      signature: "...", // 订阅我们提交的交易签名
    }
  }
  ```
  但由于我们发送的是 Jito Bundle，我们在发送 Bundle 之前只知道交易的签名。
  可以通过向 gRPC stream 动态发送 `SubscribeRequest`（nice-grpc 双向流支持在运行时写入新请求）来添加我们需要监测的签名过滤器。
  或者为了简化（Ponytail 极简原则），我们也可以在 Yellowstone 订阅中始终监听我们所使用的 Payer 地址的交易，当监听到该 Payer 的交易被 `Processed`（打包）、`Confirmed`（网络确认）或 `Finalized`（区块确认）时，触发延迟和状态的回调计算。
- **Lifecycle Delay Tracking**：
  - `Submitted`：发出 Bundle 的时刻 $T_0$
  - `Processed`：Geyser 捕获到 Slot 的时刻 $T_1$
  - `Confirmed`：Geyser 监测到 `status: Confirmed` 的时刻 $T_2$
  - `Finalized`：Geyser 监测到 `status: Finalized` 的时刻 $T_3$
  - 差值计算：以毫秒/微秒级别计算并打印其绝对差值。
- **Auto-Retry**：
  如果交易在 Confirmed 级别被发现过期（由于 `EXPIRED_BLOCKHASH` 等错误）或者 15 秒内未进入 `Processed` 状态，触发自动重发机制：使用 `Connection.getLatestBlockhash('confirmed')` 重新获取 Blockhash，重新打包并签名，轮询随机小费账户重新发送 Bundle。
