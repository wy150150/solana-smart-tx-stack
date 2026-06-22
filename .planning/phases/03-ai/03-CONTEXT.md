# Phase 3: AI 决策代理自愈、故障注入与端到端验证 - Context

**Gathered:** 2026-06-22
**Status:** Ready for planning

<domain>
## Phase Boundary

本阶段的核心是接入 Gemini AI 代理，将网络感知与重试封装为 Tools，通过在独立的演示程序中主动注入过期 Blockhash 故障，由 AI 在控制台输出可见推理链并自主决策执行自愈重试，输出 10 条以上交易追踪的本地 JSON 日志文件，并完成系统架构设计文档与 README.md 的技术问答。

</domain>

<decisions>
## Implementation Decisions

### 1. AI 代理控制环与私钥隔离机制
- **D-01 (反应式触发)**: AI 决策代理仅在交易失败（具体地，`EXPIRED_BLOCKHASH`）且常规重试失效/需要高级决策时，由主程序被动唤醒。不采用常驻或全程监控的 Active Loop 架构。
- **D-02 (托管签名与绝对隔离)**: AI 绝对不接触签名私钥。AI 调用的 `retry_bundle` 工具不包含任何敏感的私钥或完整的交易字节码，仅包含交易标识和决策参数（如原始 Bundle 标识 and 调整后的小费）。底层的签名重构与发送由主程序在本地读取环境变量中的私钥自行执行。

### 2. 故障注入机制
- **D-03 (独立演示脚本注入)**: 核心交易提交流程（`src/jito/bundle.ts` 等）保持纯净，绝不混入故障注入逻辑。编写独立的演示脚本 `src/demo.ts`，在其中故意构造过期的 Blockhash 并通过客户端发送，由该脚本捕获失败并唤醒 AI 决策环。

### 3. AI Tools API 接口设计
- **D-04 (无状态极简参数)**: 声明的 4 个 Tools 接口设计如下：
  - `get_tip_data()`: 无参数，获取当前 Jito 历史小费百分位数。
  - `get_slot_info()`: 无参数，获取最新 Slot 差值与 Leader 提交窗口状态。
  - `classify_failure(error_message: string)`: 输入原始报错日志，由 AI 返回四类失败原因之一。
  - `retry_bundle(bundle_id: string, new_tip_lamports: number)`: 由主程序执行刷新 confirmed 级别 Blockhash、重新签名并发送，返回新 Bundle ID。

### 4. 日志存储与验证形式
- **D-05 (独立 JSON 追加日志)**: 每次交易的生命周期追踪数据除在控制台输出极简日志外，所有状态变更数据实时以结构化 JSON 的形式追加写入本地 `logs/bundle-lifecycle.json` 中。不引入外部数据库。

### the agent's Discretion
- Gemini 2.5 模型的具体参数（如 temperature、system prompt 的微调）由开发阶段自主控制。
- 4个 Tools 返回的 JSON 细节字段可由 planner 和 executor 根据具体数据结构设计。

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### 上游上下文与设计
- `.planning/phases/02-jito-bundle/02-CONTEXT.md` — Phase 2 的设计决策与追踪器细节。
- `.planning/PROJECT.md` — 项目核心原则、非谈判条款及 evolution 规则。
- `.planning/REQUIREMENTS.md` — 包含 AI-01~03 和 VERIFY-01~03 的验收标准。

### 代码库依赖与已有资产
- `.planning/research/STACK.md` — 确定锁定的核心依赖版本（特别是 `@google/genai` `^2.9.0`）。
- `src/jito/bundle.ts` — Jito Bundle 构造与提交的核心模块。
- `src/monitor/tracker.ts` — 交易生命周期追踪与延迟计算的核心模块。
- `src/jito/retry.ts` — 现有手动重新获取 Blockhash 重试的逻辑。

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- `src/monitor/tracker.ts` 中已实现的交易 signature 状态变更监听机制，可直接用于在 AI 重试时提供实时的状态更新及微秒延迟统计。
- `src/jito/tip.ts` 和 `src/jito/window.ts` 已经实现了动态小费百分位数获取与 Leader 差值计算，可作为工具 `get_tip_data()` 和 `get_slot_info()` 的底层实现。

### Established Patterns
- 所有的 Jito 交互都在 `src/jito/` 模块下完成，AI 工具的底层封装应该放在 `src/jito/` 或是专有的 `src/ai/` 文件夹下以保持模块化。

### Integration Points
- 独立的演示脚本 `src/demo.ts` 将作为触发故障注入和唤醒 AI 代理的主入口，该脚本会从底层捕获到报错并调用 AI Agent 执行自愈流程。

</code_context>

<specifics>
## Specific Ideas
- 运行故障注入演示程序的 npm 命令应设为 `npm run demo:fault`，并在控制台通过标准输出以清晰的格式展示 AI 的 Reasoning 推理链。

</specifics>

<deferred>
## Deferred Ideas

- None — 讨论内容完全锁定在 Phase 3 边界内。

</deferred>

---

*Phase: 03-ai*
*Context gathered: 2026-06-22*
