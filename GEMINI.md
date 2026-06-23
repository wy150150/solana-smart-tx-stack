<!-- GSD:project-start source:PROJECT.md -->
## Project

**Solana Smart Tx Stack (solana-smart-tx-stack)**

本项目是一个针对 Solana 网络的智能交易栈（Smart Transaction Stack）。它通过订阅实时 Yellowstone gRPC/Geyser 流来实时感知网络状态，计算最佳提交时机并以 Jito Bundle 形式进行智能打包提交，同时引入 AI 决策代理实现失败判定、动态小费计算与自主重试机制，从根本上解决开发者使用基础提交手段时交易容易失败、成本浪费及缺乏自动重试的痛点。

**Core Value:** 构建具备网络实时感知与 AI 自主决策重试能力的智能上链通道，实现高成功率、低延迟、成本自适应的交易打包方案。

### Constraints

- **Tech Stack**: TypeScript + Node.js (使用 `jito-ts`, `@solana/web3.js`, `@grpc/grpc-js`/`nice-grpc`)。
- **Testing Environment**: Solana Devnet。
- **AI Model**: Gemini API (例如 `gemini-2.5-flash` / `gemini-2.5-pro`），侧重高频的 Tool Use/Function Calling 能力。
<!-- GSD:project-end -->

<!-- GSD:stack-start source:research/STACK.md -->
## Technology Stack

## 1. 核心依赖项与推荐版本一览 (2026年标准)
| 依赖库名称 | 推荐版本 (2026) | 置信度 | 核心职责 | 选型理由要点 |
| :--- | :--- | :--- | :--- | :--- |
| **`@solana/web3.js`** | `^1.98.4` | **HIGH** | Solana 链上交互基础库（交易构建、签名与序列化） | 与 `jito-ts` 保持绝对兼容，避免 v2.0 带来的类型破坏与 API 不兼容。 |
| **`jito-ts`** | `^4.2.1` | **HIGH** | Jito 节点通信、Bundle 封装与发送、小费账户查询 | Jito 官方维护的 TypeScript SDK，支持 Bundle 模拟、组装及小费流跟踪。 |
| **`nice-grpc`** | `^2.1.16` | **HIGH** | 基于 Yellowstone Proto 的 gRPC 客户端封装 | 纯 JS/TS 实现，提供极其优雅的 Async Iterator 接口，非常适合流式消费。 |
| **`@grpc/grpc-js`** | `^1.14.4` | **HIGH** | 底层 gRPC 通信引擎 | `nice-grpc` 的底层通信依赖，与既有依赖项对齐。 |
| **`@google/genai`** | `^2.9.0` | **HIGH** | AI 决策代理（Gemini API 交互与 Tool Calling） | 谷歌 2026 年官方统一推荐的全新 SDK，取代已废弃的旧版 `@google/generative-ai`。 |
| **`protobufjs`** | `^8.6.4` | **HIGH** | Protocol Buffers 数据解析 | 解析 Yellowstone gRPC 流传输的二进制区块/Slot 数据。 |
| **`bs58`** | `^6.0.0` | **HIGH** | Base58 编解码工具 | 用于私钥与交易签名的 Base58 格式转换。 |
| **`dotenv`** | `^17.4.2` | **HIGH** | 环境变量管理 | 安全载入私钥、API 密钥以及 gRPC 端点配置。 |
## 2. 核心技术选型深度论证 (Why vs What)
### 2.1 `@solana/web3.js` 为什么坚守 v1.x (`^1.98.4`)？
- **兼容性壁垒**：`jito-ts` 的底层设计和参数定义完全绑定了 web3.js v1.x 的核心类（如 `Keypair`, `VersionedTransaction`, `Transaction` 等）。如果强行升级到 web3.js v2.0，将面临严重的类型冲突，且必须编写大量的高开销桥接代码。
- **开发效率 (Ponytail 准则)**：使用成熟的 `^1.98.4` 版本可免除不必要的复杂抽象，能够直接使用 `jito-ts` 内置的 `bundle.addTipTx(keypair, ...)` 等便捷方法，最大化减少代码量。
### 2.2 为什么选择 `nice-grpc` + 原始 Proto 编译，而不是官方 `@triton-one/yellowstone-grpc` 库？
- **平台独立性与无痛部署**：Triton 官方的 `@triton-one/yellowstone-grpc` 自 v5+ 版本起，为了应对海量数据流引入了基于 Rust 的 NAPI 原生模块（`@triton-one/yellowstone-grpc-napi`）。虽然在超高频 DEX 场景下能提升性能，但它要求在目标机器上进行 C++/Rust 原生编译，这极易引发 Docker 容器、不同架构 Mac（Intel vs Apple Silicon）以及 Serverless 部署环境下的兼容性灾难。
- **Async Iterator 优势**：使用 `nice-grpc` 配合通过 `ts-proto` 生成的客户端 stubs，可以提供纯 JS/TS 的轻量化消费端。你可以通过以下极简、无 native 依赖的代码直接消费 Geyser 流：
- **更强的控制力**：直接操作 `geyser.proto` 可以自由定义重连退避策略、细粒度过滤条件，完美契合“不引入冗余抽象”的精简原则。
### 2.3 为什么选用新版 `@google/genai` 库？
- **官方迁移要求**：谷歌官方已明确将旧的 `@google/generative-ai` 标为遗留（Legacy）。全新的 `@google/genai` 提供了对 Gemini 2.5 系列模型的原生支持，且集成了更为高效的 Tool Calling 与 Chat Session 状态管理器。
- **Tool Use (Function Calling) 的稳定性**：场景 D（自主重试 + 故障注入）依赖 AI 代理稳定执行 `classify_failure`、`retry_bundle` 等本地工具。`@google/genai` 能够生成符合最新标准的 tool_use 报文，极大地减少了模型解析参数失败的概率。
## 3. 避免使用的组件及禁用理由 (What NOT to Use)
- **避免使用 `@triton-one/yellowstone-grpc` (特别是 5.x 版本)**
- **避免使用 `@solana/web3.js` v2.x**
- **避免使用 `@google/generative-ai`**
- **严禁硬编码 Jito Tip 账户地址**
## 4. 关键生态调研：Jito Devnet 支持难题与破局方案
### 破局方案 (Roadmap 采纳建议)：
## 5. 调研结论与路线图前置约束 (Pre-requisites)
<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->
## Conventions

Conventions not yet established. Will populate as patterns emerge during development.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE_CN.md -->
## Architecture

Architecture not yet mapped. Follow existing patterns found in the codebase.
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->
## Project Skills

No project skills found. Add skills to any of: `.agent/skills/`, `.agents/skills/`, `.cursor/skills/`, or `.github/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->
## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:
- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->



<!-- GSD:profile-start -->
## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
