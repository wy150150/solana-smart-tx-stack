# Phase 3: AI 决策代理自愈、故障注入与端到端验证 - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-06-22
**Phase:** 03-AI 决策代理自愈、故障注入与端到端验证
**Areas discussed:** AI 控制环与安全隔离, 故障注入, AI 工具参数, 日志存储

---

## AI 代理的控制环与私钥隔离机制

| Option | Description | Selected |
|--------|-------------|----------|
| 反应式触发 + 托管签名 | 交易失败时唤醒 AI，主程序本地托管私钥并签名，AI 工具仅发送决策指令 | ✓ |
| 全程循环控制 + 托管签名 | AI 全程监控出块和提交，主程序本地托管私钥 | |

**User's choice:** 反应式触发 + 托管签名
**Notes:** 仅在交易失败且常规重试耗尽/需要高级决策时，才由主程序被动唤醒 AI 决策代理。私钥绝对不触碰 AI，AI 仅向主程序返回决策参数，主程序在本地重新签名并发送。

---

## 故障注入模块的实现方式

| Option | Description | Selected |
|--------|-------------|----------|
| 独立 Demo 脚本注入 | 核心库代码保持纯净，编写一个独立的演示脚本故意构造过期 Blockhash 发送，并由该脚本的失败路径唤醒 AI | ✓ |
| 核心代码配置触发 | 在核心 Jito 客户端中增加 fault-injection 参数或配置项，支持在正常提交流程中触发故障 | |

**User's choice:** 独立 Demo 脚本注入
**Notes:** 交易提交核心库不承担任何故障注入的脏代码。通过编写独立的演示脚本 `src/demo.ts` 来注入故障并触发自愈演示。

---

## 4个 AI Tools 的接口与数据设计

| Option | Description | Selected |
|--------|-------------|----------|
| 无状态与极简参数设计 | Tools 尽量精简，入参极简化，由主程序在工具底层执行细节（如签名、API 拉取） | ✓ |
| 强状态传递 | Tools 传入较多交易序列化细节，由 AI 决策更多可配置字段 | |

**User's choice:** 无状态与极简参数设计
**Notes:** classify_failure 接收报错日志，retry_bundle 仅传入原始交易标识和调整后的小费，其它操作（获取 confirmed 级别 Blockhash、本地重签）在 Tool 底层实现。

---

## 端到端验证日志的记录与存储

| Option | Description | Selected |
|--------|-------------|----------|
| 独立 JSON 追加日志 | 将结构化日志实时追加写入 logs/bundle-lifecycle.json，控制台仅输出极简日志，不使用外部数据库 | ✓ |
| 内存缓存 + 一次性转储 | 所有日志保存在运行内存中，只在 Demo 运行结束时一次性写入文件 | |

**User's choice:** 独立 JSON 追加日志
**Notes:** 将 Bundle 生命周期的所有追踪状态变更数据实时以追加的形式保存到本地 JSON 日志文件，确保能够累积到 10 条以上的有效记录。

---

## the agent's Discretion

- AI 代理的 system prompt 微调和 temperature 设定由开发阶段自主决定。
- 4个 Tools 传参的具体 JSON 接口细化字段可由 planner 和 executor 根据具体数据结构做最简设计。

## Deferred Ideas

- 无。
