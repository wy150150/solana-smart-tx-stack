# PRD: Solana Smart Tx Stack (`solana-smart-tx-stack`)
**Bounty**: Advanced Infrastructure Challenge – Build a Smart Transaction Stack  
**Sponsor**: Superteam Nigeria  
**奖金池**: $5,000 USDG（1st: $2,500 | 2nd: $1,500 | 3rd: $1,000）  
**截止**: 2026-06-29  
**版本**: v2.1 | 日期: 2026-06-21

---

## 1. 背景与问题陈述

在 Solana 网络上，"发送一笔交易"只是整个链路的冰山一角。真实的生产系统面临以下复杂性：

| 阶段 | 说明 |
|------|------|
| Leader 调度 | 必须知道当前/下一个 Leader 是谁 |
| TPU 接收 | 交易进入 Leader 的传输处理单元 |
| 区块生产 | Leader 打包交易进入区块 |
| Shred 传播 | 区块切片向全网扩散 |
| 多级 Commitment | Processed → Confirmed → Finalized |

当前绝大多数开发者只用基础 `sendTransaction` + RPC 轮询，存在以下痛点：
- 无法判断提交是否在最优 Leader 窗口
- 无法实时感知交易在哪个阶段失败
- 小费（tip）靠猜测或硬编码，造成成本浪费或上链率低
- 失败后依赖人工干预，无自动重试能力

**本项目目标**：构建一套完整的"智能交易栈（Smart Transaction Stack）"，实现网络实时感知、智能提交、全生命周期追踪，以及 AI 代理自主决策。

---

## 2. 核心需求（来自官方 Bounty）

### 2.1 模块一：架构设计文档（Architecture Design Document）

**必须独立发布**（不在 GitHub 仓库内），可用 Figma / Notion / Google Docs 等任意公开 URL。

文档需覆盖：
- [ ] 系统整体架构（含组件图/数据流向图）
- [ ] 各核心组件的职责说明
- [ ] 服务间数据流向
- [ ] 基础设施选型与理由
- [ ] 故障处理策略
- [ ] AI 代理的具体职责边界

> 评委会**单独评分**这份文档，清晰度与深度同等重要。强烈建议附图。

---

### 2.2 模块二：交易栈核心功能

#### 2.2.1 实时网络监控
- **数据源**: Yellowstone gRPC 或任意兼容 Geyser 流的服务商
- 必须订阅实时 Slot 数据与 Leader Schedule
- 必须实现自动重连与背压（Backpressure）处理
- **验收**: 系统能在控制台输出当前 Slot、当前 Leader 地址

#### 2.2.2 提交时机检测
- 根据 Leader 调度数据，计算"距离下一个 Jito Leader 还有多少 Slot"
- 在最佳 Leader 窗口内提交（不能太早，也不能太晚）
- **验收**: 提交时机与 Leader 窗口的时间差 < 2 个 Slot

#### 2.2.3 Jito Bundle 构建与提交
- 使用 Jito TypeScript SDK（`jito-ts`）或 Rust JSON-RPC SDK
- 正确封装交易成 Bundle 格式
- **严格禁止**：硬编码小费数值
- **验收**: 成功构建并提交至少 10 个 Bundle，有 Bundle ID 可追踪

#### 2.2.4 动态小费计算
- 实时读取 Jito 的 tip 账户历史数据
- 结合当前网络状态（Slot 延迟、bundle 竞争情况）动态计算小费
- 计算公式/逻辑需有日志可追溯
- **验收**: 每次提交日志中包含小费计算依据

#### 2.2.5 交易生命周期追踪
每笔交易必须追踪并记录以下 4 个阶段：

```
Submitted → Processed → Confirmed → Finalized
```

每个状态变化需记录：
- `timestamp`（ISO 8601 格式）
- `slot_number`（当前 Slot）
- `latency_delta_ms`（与上一个阶段的时间差，单位毫秒）

**必须通过 gRPC 流订阅确认上链状态**，不得仅依赖 RPC 轮询。

#### 2.2.6 失败检测与分类
系统必须能够自动识别并分类以下 4 类失败：

| 失败类型 | 触发条件 | 处理建议 |
|----------|----------|----------|
| `EXPIRED_BLOCKHASH` | Blockhash 过期，超出有效槽位范围 | 刷新 Blockhash 后重试 |
| `FEE_TOO_LOW` | 计算资源费用不足 | 提高 compute unit price 后重试 |
| `COMPUTE_EXCEEDED` | 超出计算单元限制 | 优化交易或拆分 |
| `BUNDLE_FAILURE` | Bundle 整体失败 | 分析具体原因后处理 |

#### 2.2.7 自动重试机制
- Blockhash 过期时，系统需**自动刷新并重试**
- 使用 `confirmed` 级别（而非 `finalized`）获取最新 Blockhash
- 重试次数、间隔需可配置

---

## 3. 生命周期日志（Lifecycle Log）

**提交时必须包含**真实日志，用于评委交叉验证：

**数量要求**:
- ≥ 10 条 Bundle 提交记录
- 其中 **≥ 2 条为失败案例**

**日志字段**（每条记录必须包含）:

```json
{
  "bundle_id": "...",
  "submitted_at": { "timestamp": "...", "slot": 0 },
  "processed_at": { "timestamp": "...", "slot": 0, "delta_ms": 0 },
  "confirmed_at": { "timestamp": "...", "slot": 0, "delta_ms": 0 },
  "finalized_at": { "timestamp": "...", "slot": 0, "delta_ms": 0 },
  "tip_amount_lamports": 0,
  "tip_calculation_basis": "...",
  "status": "SUCCESS | FAILED",
  "failure_class": null,
  "failure_detail": null
}
```

> ⚠️ **关键**: 评委将使用 Solana Explorer 通过 Slot 编号验证这些日志的真实性。请确保你的栈运行在真实 Devnet 或 Mainnet 上。

---

## 4. AI 代理演示（AI Agent）

**核心要求**：AI 代理必须拥有一个**真正的运营决策权**，而不是简单封装函数调用。

> ❌ 不合格：顺序调用函数，没有推理过程  
> ✅ 合格：代理观察上下文 data，输出可见的推理（Reasoning），然后做决策

**选择以下四个场景之一**（建议选场景 D，覆盖度最高）：

#### 场景 A：失败推理（Failure Reasoning）
- 代理观察失败的交易及其分类
- 推理：为什么失败？网络状态如何？
- 决策：下次重试时，应该改变什么（小费？时机？Blockhash？）
- **关键**：重试决策必须来自代理的推理输出，不得硬编码

#### 场景 B：小费智能（Tip Intelligence）
- 代理持续分析近期小费账户数据分布
- 结合当前 Slot 竞争状态
- 每次 Bundle 提交前输出："我选择 X lamports，因为……（推理过程）"
- **平衡维度**：上链概率 vs 成本控制

#### 场景 C：提交时机（Submission Timing）
- 代理观察 Slot 流和 Leader 调度
- 当网络条件不利时（如 Slot 跳过率高），代理决定暂缓提交
- 输出决策日志："当前 Slot X 等待中，原因：……"

#### 场景 D：自主重试 + 故障注入（★★已选择★★）
> 这是最全面的场景，覆盖了前三个场景的能力。

- **故障注入**：系统主动制造至少 1 次 Blockhash 过期错误
- **AI 代理必须**：
  1. 检测到失败事件
  2. 推理失败原因（输出可见的 Reasoning）
  3. 决定刷新 Blockhash（而非硬编码执行）
  4. 重新计算小费（不复用旧值）
  5. 自主触发重试提交

**AI 实现方向**（工具推荐）：
- 使用 LLM Tool Calling（如 OpenAI Function Calling / Gemini Tool Use / Claude tool_use）
- 给代理提供 Tool：`get_tip_data`、`get_slot_info`、`classify_failure`、`retry_bundle`
- 代理的每次推理和 Tool 调用均需日志输出

---

## 5. README 深度解答

README 必须回答以下三个**有标准答案的技术问题**，且答案必须来自你系统的**真实运行观察**：

#### Q1
> `processed_at` 和 `confirmed_at` 之间的 delta 告诉你提交时网络健康状况的什么信息？

**参考要点**：
- 该 delta 通常在 400ms–800ms
- delta 过大（如 >2s）说明 validator 投票缓慢，网络存在潜在拥堵或分叉
- 正常 delta 反映超过 2/3 质押权重的 validator 已完成投票

#### Q2
> 为什么对于时间敏感的交易，获取 Blockhash 时绝对不能使用 `finalized` commitment？

**参考要点**：
- `finalized` blockhash 通常落后当前 Slot 约 31–32 个 Slot（~13秒）
- 交易的 Blockhash 有效期仅约 150 个 Slot（~60秒）
- 若使用 `finalized` blockhash，交易到达时可能只剩不到 120 个 Slot 有效期
- 在网络拥堵时，这段差距可能导致 Blockhash 在交易被处理前即过期

#### Q3
> 如果 Jito Leader 跳过了他们的 Slot，你的 Bundle 会发生什么？

**参考要点**：
- Bundle 将不会被打包，直接失败（Bundle Dropped）
- Jito Block Engine 会返回相应的错误
- 系统需检测此类失败，寻找下一个 Jito Leader 窗口重新提交
- 需注意：此时 Blockhash 可能仍有效，但 Leader 机会已失去

---

## 6. 通用技术要求

### 6.1 代码要求
- [ ] 开源代码（GitHub 公开仓库）
- [ ] 清晰的 Setup 说明（含环境变量配置、依赖安装）
- [ ] 运行于 **Devnet** 或 **Mainnet**（二选一）
- [ ] 可独立运行，无需手动干预

### 6.2 技术规范

| 要求 | 说明 |
|------|------|
| Slot 流实现 | 必须正确，含自动重连 |
| gRPC 背压处理 | 防止流消费过慢导致断连 |
| Commitment 使用 | 各场景使用正确的 commitment 级别 |
| AI 与核心栈分层 | AI 层与交易栈层必须清晰解耦 |
| 无硬编码捷径 | tip 值、重试逻辑等不得硬编码 |
| 失败处理完备性 | Happy-path only 的提交将被扣分 |

### 6.3 语言/SDK 选型（★★已选择 TypeScript★★）
- **TypeScript (核心技术栈)**: `jito-ts`, `@solana/web3.js`, `@solana/buffer-layout` 等
- gRPC: 基于 `yellowstone-grpc` proto 定义，使用 `@grpc/grpc-js` / `nice-grpc` 进行客户端流式消费

---

## 7. 基础设施计划

### 7.1 Yellowstone gRPC 节点

| 方案 | 适用场景 | 成本 |
|------|----------|------|
| **SolInfra（首选）** | 通过赏金申请最高 $20,000 积分 | 免费（需申请） |
| Triton One | Devnet PAYG，支持免费额度 | PAYG 模式 |
| QuickNode | 支持 Yellowstone Add-on | 付费 |

> **行动项**: 通过 SolInfra 官方渠道申请赏金参与者的基础设施额度。

### 7.2 参考资源

| 资源 | 链接 |
|------|------|
| Jito TypeScript SDK | https://github.com/jito-labs/jito-ts |
| Jito Rust SDK | https://github.com/jito-labs/jito-rust-rpc |
| Jito 文档 | https://docs.jito.wtf |
| Yellowstone gRPC | https://github.com/rpcpool/yellowstone-grpc |
| Triton Yellowstone 文档 | https://docs.triton.one/project-yellowstone/dragons-mouth-grpc-subscriptions |
| Solana JSON RPC | https://solana.com/docs/rpc |
| Solana 文档 | https://solana.com/docs |

---

## 8. 评审维度与得分关键点

| 评审维度 | 权重 | 得分关键 |
|----------|------|----------|
| 功能可用性 | ★★★★ | 核心栈可运行 + 真实日志（含失败案例） |
| 集成深度 | ★★★★ | 正确使用 Jito/gRPC，无硬编码 |
| AI 演示 | ★★★★ | 推理可见，非顺序脚本 |
| 文档质量 | ★★★★ | 架构图清晰 + README 技术深度 |

---

## 9. 开发里程碑（建议排期）

| 周次 | 目标 |
|------|------|
| Day 1-2 (6/21–6/22) | 确定技术选型；申请 SolInfra 积分；搭建 gRPC 流监听器 |
| Day 3-4 (6/23–6/24) | 实现 Jito Bundle 构建与提交；动态小费计算 |
| Day 5-6 (6/25–6/26) | 实现全生命周期追踪；失败分类和自动重试 |
| Day 7-8 (6/27–6/28) | 集成 AI 代理；完成故障注入测试；收集 10+ 条真实日志 |
| Day 9 (6/29 提交截止) | 撰写架构文档；完善 README 三大问题答案；提交 |

---

## 10. 已确认与待决策事项 (Decisions & Open Questions)

### 10.1 已确认事项 (Confirmed)
- [x] **项目名称**: `solana-smart-tx-stack`
- [x] **开发语言**: TypeScript
- [x] **AI 代理场景**: 场景 D（自主重试 + 故障注入）

### 10.2 待决策事项 (Open Questions)
- [ ] **测试网络**：Devnet 还是 Mainnet？（Devnet 成本低，但需验证 Jito 在 Devnet 的支持情况）
- [ ] **SolInfra 额度申请**：是否已发起申请？
- [ ] **AI 后端**：使用哪个 LLM 提供商？（OpenAI / Gemini / Anthropic Claude）
