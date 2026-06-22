# Roadmap: Solana Smart Tx Stack

## Overview

本项目旨在构建一个具备网络实时感知与 AI 自主决策重试能力的智能交易上链栈。通过实时订阅 Yellowstone gRPC 流、计算最佳 Jito Leader 槽位提交窗口、动态计算小费以及集成 Gemini AI 决策代理（场景 D），实现高成功率、低延迟、成本自适应的交易打包方案。路线图分为三个核心阶段：基础设施与流订阅搭建、Jito Bundle 提交与状态追踪、以及 AI 决策自愈与端到端验证。

## Phases

**Phase Numbering:**
- Integer phases (1, - [x] Phase 2: Jito Bundle 智能提交、动态小费与全生命周期追踪 - 根据 Leader 窗口（时差 < 2 Slots）智能提交 Bundle，动态估算小费并分散账户，追踪 Submitted 到 Finalized 四阶段延迟，捕获故障并使用 confirmed blockhash 自动重发。
- [ ] Phase 3: AI 决策代理自愈、故障注入与端到端验证 - 接入 Gemini AI 代理并通过 Tool Calling 执行状态感知与重试，注入 blockhash 过期故障演示 AI 推理自愈，生成完整验证日志并撰写深度解答与架构文档。

## Phase Details

### Phase 1: 环境、基础设施与实时流订阅
**Goal**: 锁定依赖版本并自动生成 Yellowstone gRPC 客户端代码，构建高可用、自动重连且具备背压流控机制的实时 Slot 与 Leader 流订阅通道。
**Depends on**: Nothing (first phase)
**Requirements**: INFRA-01, INFRA-02, INFRA-03, MONITOR-01, MONITOR-02, MONITOR-03
**Success Criteria** (what must be TRUE):
  1. 用户可通过执行构建脚本成功编译 Yellowstone gRPC 的 Proto 定义文件，并基于锁定的核心依赖版本生成无类型错误的 TypeScript 客户端代码。
  2. 用户在控制台运行流订阅程序时，能看到极简且连续的当前最新 Slot 及对应 Leader 节点的公钥信息输出。
  3. 当手动中断 gRPC 订阅连接或故意使消费变慢时，程序在控制台输出指数退避重连日志，并通过内部解耦队列缓冲数据，保证订阅循环不被阻塞且不发生崩溃。
**Plans**: 3 plans

Plans:
- [x] 01-01: 配置工程环境与锁定版本依赖，拉取并编译 yellowstone-grpc Proto 生成 TypeScript 类型
- [x] 01-02: 基于 nice-grpc 构建实时 Slot 与 Leader Schedule 流订阅，并实现指数退避自动重连机制
- [x] 01-03: 实现基于事件缓冲队列的慢消费背压处理，保证监听流不被阻塞，并规范控制台极简输出

### Phase 2: Jito Bundle 智能提交、动态小费与全生命周期追踪
**Goal**: 实现基于 Leader 槽位差距的智能 Bundle 发送，支持动态小费计算与多账户负载均衡，并通过 Geyser Signature 流订阅追踪交易的四阶段延迟、分类故障及执行 Confirmed 级别块哈希重试。
**Depends on**: Phase 1
**Requirements**: SUBMIT-01, SUBMIT-02, SUBMIT-03, SUBMIT-04, TRACK-01, TRACK-02, TRACK-03
**Success Criteria** (what must be TRUE):
  1. 用户在发送 Bundle 时，系统能够自动判断当前槽位与下一个 Jito Leader 槽位的差值，并且且仅在差值小于 2 个 Slots 时触发向测试网 Block Engine 提交 Bundle。
  2. 发送的 Bundle 能够正确向 Jito 官方 8 个 Tip 账户之一发起转账，且每次提交日志中都清晰记录了基于历史 percentile 与当前网络状态计算的动态小费计算依据。
  3. 控制台能够基于 Geyser 流订阅输出交易状态变化，以 ISO 8601 格式和微秒级延迟输出 `Submitted → Processed → Confirmed → Finalized` 完整生命周期。
  4. 当交易因 Blockhash 过期失败（触发 `EXPIRED_BLOCKHASH`）时，系统自动使用 `confirmed` 级别的块哈希刷新并成功发起自动重试。
**Plans**: 3 plans

Plans:
- [x] 02-01: 集成 jito-ts SDK 建立 Searcher 客户端，实现 Slot 差值计算与 Jito Leader 提交窗口判定
- [x] 02-02: 实现抓取历史小费百分位数的动态估算逻辑，设计 8 个 Tip 账户的随机转账防锁争用机制，记录日志依据
- [x] 02-03: 基于 Geyser signature 订阅构建四阶段状态变更与微秒延迟追踪器，实现 4 类异常分类与 Confirmed Blockhash 重发逻辑

### Phase 3: AI 决策代理自愈、故障注入与端到端验证
**Goal**: 接入 Gemini AI 代理，将感知与重试封装为 Tools，通过主动注入过期 Blockhash 故障，由 AI 在控制台输出可见推理链并自主决策执行自愈重试，输出 10 条以上交叉验证日志并完成深度技术解答文档。
**Depends on**: Phase 2
**Requirements**: AI-01, AI-02, AI-03, VERIFY-01, VERIFY-02, VERIFY-03
**Success Criteria** (what must be TRUE):
  1. 运行故障演示程序时，系统注入过期 Blockhash，AI 代理能在控制台清晰展示其 Reasoning 推理分析过程，随后自主调用 Tool 完成刷新 Blockhash、重算小费、触发重试。
  2. 在本地产生一个标准 JSON 日志文件，包含至少 10 条真实的 Bundle 提交上链追踪记录，其中必须包含至少 2 条由 AI 自愈重试成功的故障用例记录。
  3. 库中包含完整的公开架构设计文档（系统架构、组件职责、数据流、AI 边界等），并在 README.md 中以项目实际运行数据为依据深度解答 delta(processed-confirmed) 含义、不使用 finalized blockhash 的理由及 Jito Leader 跳过的影响。
**Plans**: 3 plans

Plans:
- [ ] 03-01: 集成 @google/genai，声明 4 个核心工具（tip_data, slot_info, classify_failure, retry_bundle）并确保私钥安全隔离
- [ ] 03-02: 建立 AI 推理控制环，实现过期 Blockhash 故障注入模块，并完整记录 AI 的 Reasoning 决策日志
- [ ] 03-03: 跑通端到端测试收集 10 条验证日志（包含 2 条失败案例），撰写公开架构设计文档并在 README.md 中解答 3 大技术问题

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. 环境、基础设施与实时流订阅 | 3/3 | Complete | 2026-06-22 |
| 2. Jito Bundle 智能提交、动态小费与全生命周期追踪 | 3/3 | Complete | 2026-06-22 |
| 3. AI 决策代理自愈、故障注入与端到端验证 | 0/3 | Not started | - |��出 `Submitted → Processed → Confirmed → Finalized` 完整生命周期。
  4. 当交易因 Blockhash 过期失败（触发 `EXPIRED_BLOCKHASH`）时，系统自动使用 `confirmed` 级别的块哈希刷新并成功发起自动重试。
**Plans**: 3 plans

Plans:
- [ ] 02-01: 集成 jito-ts SDK 建立 Searcher 客户端，实现 Slot 差值计算与 Jito Leader 提交窗口判定
- [ ] 02-02: 实现抓取历史小费百分位数的动态估算逻辑，设计 8 个 Tip 账户的随机转账防锁争用机制，记录日志依据
- [ ] 02-03: 基于 Geyser signature 订阅构建四阶段状态变更与微秒延迟追踪器，实现 4 类异常分类与 Confirmed Blockhash 重发逻辑

### Phase 3: AI 决策代理自愈、故障注入与端到端验证
**Goal**: 接入 Gemini AI 代理，将感知与重试封装为 Tools，通过主动注入过期 Blockhash 故障，由 AI 在控制台输出可见推理链并自主决策执行自愈重试，输出 10 条以上交叉验证日志并完成深度技术解答文档。
**Depends on**: Phase 2
**Requirements**: AI-01, AI-02, AI-03, VERIFY-01, VERIFY-02, VERIFY-03
**Success Criteria** (what must be TRUE):
  1. 运行故障演示程序时，系统注入过期 Blockhash，AI 代理能在控制台清晰展示其 Reasoning 推理分析过程，随后自主调用 Tool 完成刷新 Blockhash、重算小费、触发重试。
  2. 在本地产生一个标准 JSON 日志文件，包含至少 10 条真实的 Bundle 提交上链追踪记录，其中必须包含至少 2 条由 AI 自愈重试成功的故障用例记录。
  3. 库中包含完整的公开架构设计文档（系统架构、组件职责、数据流、AI 边界等），并在 README.md 中以项目实际运行数据为依据深度解答 delta(processed-confirmed) 含义、不使用 finalized blockhash 的理由及 Jito Leader 跳过的影响。
**Plans**: 3 plans

Plans:
- [ ] 03-01: 集成 @google/genai，声明 4 个核心工具（tip_data, slot_info, classify_failure, retry_bundle）并确保私钥安全隔离
- [ ] 03-02: 建立 AI 推理控制环，实现过期 Blockhash 故障注入模块，并完整记录 AI 的 Reasoning 决策日志
- [ ] 03-03: 跑通端到端测试收集 10 条验证日志（包含 2 条失败案例），撰写公开架构设计文档并在 README.md 中解答 3 大技术问题

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. 环境、基础设施与实时流订阅 | 3/3 | Complete | 2026-06-22 |
| 2. Jito Bundle 智能提交、动态小费与全生命周期追踪 | 0/3 | Not started | - |
| 3. AI 决策代理自愈、故障注入与端到端验证 | 0/3 | Not started | - |
