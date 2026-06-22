# Phase 2: Jito Bundle 智能提交、动态小费与全生命周期追踪 - Context

**Gathered:** 2026-06-22
**Status:** Ready for planning
**Source:** User decisions & standard recommendations

<domain>
## Phase Boundary
本阶段的核心是建立 Jito Jito-ts SDK 交互，实现 Jito Bundle 封装与智能提交。包括计算 Slot 差值识别出块窗口、动态计算小费转账（8个 Tip 账户随机轮询防写锁争用），并实现 Geyser 级别交易签名状态（Submitted -> Processed -> Confirmed -> Finalized）的纳秒/微秒级延迟追踪，在 Blockhash 过期时进行 Confirmed 级别的自主重试。
</domain>

<decisions>
## Implementation Decisions

### 1. Jito Tip 账户负载均衡 [LOCKED]
- 硬编码 Jito 官方测试网/主网这 8 个 Tip 账户的公钥地址。
- 每次发送 Bundle 时，在本地以随机轮询方式（`Math.random()`）挑出一个收款账户，从而极大分散并发写锁争用，规避网络延迟。
- 8个测试网 Jito Tip 账户：
  - `Cw8CFy1A4JFB8NDUrJUM5wWJ1P1U4f71kyghy9Ju1z1o`
  - `96gYZz2EBds4k4GE4zQOF59ghgQvVBJa4PQFi9RzrTRF`
  - `ADa5GDwY21xdQ4yyEL7gQ6df8RNaSw61m94ur2Cnhx60`
  - `ADuUk9ZGLFrhyAMa6U6HJLNGBgabQQWALeAhCcMcgAVZ`
  - `Df8ySZBZsJ31Cme29ApVQW5VEf2meEgRSE92GY6EWmjJ`
  - `ADtPEw8wznCNWNk4WqcxrubusMucVwqH8g12n59ry2X9`
  - `DbgxFSSJ94UBnJjsooZ544e21TWQCUXJtxsjaehf4GQA`
  - `HFqU5x63VT4Cx8E5M11G25f4532s8jJxs84v8kAoFBiA`

### 2. Jito Leader Slot 出块窗口判定 [LOCKED]
- 本地利用 RPC 和 Epoch 事件，实时更新下一个 Jito Leader Slot 的分布。
- 读取 Yellowstone 流最新的 Slot `S`。如果 `Jito_Leader_Slot - S < 2` 且 `Jito_Leader_Slot >= S`，判定窗口打开，触发提交。
- 为保证绝对延迟，该对比需在收到 Slot 时在内存中以 O(1) 复杂度完成，绝不允许在此路径上执行任何 await RPC 调用。

### 3. 动态小费估算与级联退避 [LOCKED]
- 启动时或以 5 分钟为周期，定时请求 Jito Tip API 获取当前网络小费的百分位数（percentile）。
- 选用 `50%` 或 `75%` 分位数（可配置），乘以系数（如 `1.1`）计算推荐小费。
- 为防网络抖动导致 Jito Tip API 调用失败，必须提供级联退避机制：若 API 挂掉，则使用 `.env` 里的 `DEFAULT_TIP`（默认 0.001 SOL）兜底，确保交易能继续提交。

### 4. 交易生命周期追踪与故障重试 [LOCKED]
- 使用 Geyser 流的 `transaction` 或 `transactionStatus` 过滤器，精准监测我们发送的交易签名的生命周期。
- 纳秒或微秒级精密记录：
  - `Submitted` (提交时间)
  - `Processed` (Slot 被包含)
  - `Confirmed` (Solana confirmed)
  - `Finalized` (最终确认)
- 如果交易因 Blockhash 过期失败（`EXPIRED_BLOCKHASH`），系统必须在 `Confirmed` 状态被确认失败后，立刻自动使用新获取的 Confirmed 级 Blockhash 刷新交易并重新发起 Jito Bundle 发送。

### the agent's Discretion
- 具体估算出价 API 解析的格式，小费自动轮询映射的代码结构等，由开发时以 ponytail 最简原则自主决定。
</decisions>

<canonical_refs>
## Canonical References
- `node_modules/jito-ts/dist/index.d.ts` — jito-ts SDK 导出定义
- `.planning/phases/01-环境、基础设施与实时流订阅/01-03-SUMMARY.md` — Phase 1 交付的背压队列与订阅接口
</canonical_refs>

<specifics>
## Specific Ideas
- 在 `.env` 中加入：
  - `DEFAULT_TIP=0.001`
  - `TIP_PERCENTILE=50`
- 可供参考的 Jito Tip API 获取端点：比如 `https://mainnet.block-engine.jito.wtf/api/v1/bundles/tip_floor` 或类似测试网端点。
</specifics>

<deferred>
## Deferred Ideas
- AI 对故障的自愈分析和自主 Tool Calling 决策被推迟至 Phase 3 实现。
</deferred>

---
*Phase: 02-jito-bundle*
*Context gathered: 2026-06-22*
