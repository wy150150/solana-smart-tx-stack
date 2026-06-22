# Solana Smart Tx Stack 2026 技术栈研究报告 (STACK.md)

本篇技术栈研究报告针对 **Solana Smart Tx Stack** 从零构建的底层依赖项、版本规划、架构考量进行全面论证，旨在为路线图设计提供高可靠性的决策支撑。

---

## 1. 核心依赖项与推荐版本一览 (2026年标准)

根据 2026 年最新生态标准与工作区既有配置，核心技术栈依赖项建议如下表所示：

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

---

## 2. 核心技术选型深度论证 (Why vs What)

### 2.1 `@solana/web3.js` 为什么坚守 v1.x (`^1.98.4`)？

> [!IMPORTANT]
> 虽然 `@solana/web3.js` v2.0 已经在 2025/2026 年正式普及并具有革命性的函数式设计，但本项目**必须**使用 v1.x（推荐 `^1.98.4`）。

- **兼容性壁垒**：`jito-ts` 的底层设计和参数定义完全绑定了 web3.js v1.x 的核心类（如 `Keypair`, `VersionedTransaction`, `Transaction` 等）。如果强行升级到 web3.js v2.0，将面临严重的类型冲突，且必须编写大量的高开销桥接代码。
- **开发效率 (Ponytail 准则)**：使用成熟的 `^1.98.4` 版本可免除不必要的复杂抽象，能够直接使用 `jito-ts` 内置的 `bundle.addTipTx(keypair, ...)` 等便捷方法，最大化减少代码量。

### 2.2 为什么选择 `nice-grpc` + 原始 Proto 编译，而不是官方 `@triton-one/yellowstone-grpc` 库？

- **平台独立性与无痛部署**：Triton 官方的 `@triton-one/yellowstone-grpc` 自 v5+ 版本起，为了应对海量数据流引入了基于 Rust 的 NAPI 原生模块（`@triton-one/yellowstone-grpc-napi`）。虽然在超高频 DEX 场景下能提升性能，但它要求在目标机器上进行 C++/Rust 原生编译，这极易引发 Docker 容器、不同架构 Mac（Intel vs Apple Silicon）以及 Serverless 部署环境下的兼容性灾难。
- **Async Iterator 优势**：使用 `nice-grpc` 配合通过 `ts-proto` 生成的客户端 stubs，可以提供纯 JS/TS 的轻量化消费端。你可以通过以下极简、无 native 依赖的代码直接消费 Geyser 流：
  ```typescript
  const responseStream = client.subscribe(requestGenerator());
  for await (const response of responseStream) {
    // 自动获得完美背压支持 (Backpressure)
    // 循环的处理速率自然限制了 gRPC TCP 窗口读取速度
  }
  ```
- **更强的控制力**：直接操作 `geyser.proto` 可以自由定义重连退避策略、细粒度过滤条件，完美契合“不引入冗余抽象”的精简原则。

### 2.3 为什么选用新版 `@google/genai` 库？

- **官方迁移要求**：谷歌官方已明确将旧的 `@google/generative-ai` 标为遗留（Legacy）。全新的 `@google/genai` 提供了对 Gemini 2.5 系列模型的原生支持，且集成了更为高效的 Tool Calling 与 Chat Session 状态管理器。
- **Tool Use (Function Calling) 的稳定性**：场景 D（自主重试 + 故障注入）依赖 AI 代理稳定执行 `classify_failure`、`retry_bundle` 等本地工具。`@google/genai` 能够生成符合最新标准的 tool_use 报文，极大地减少了模型解析参数失败的概率。

---

## 3. 避免使用的组件及禁用理由 (What NOT to Use)

- **避免使用 `@triton-one/yellowstone-grpc` (特别是 5.x 版本)**
  * *理由*：带有原生编译模块，增加构建和跨平台运行的复杂性，不符合 Ponytail 提倡的“无痛、最简、无冗余依赖”理念。
- **避免使用 `@solana/web3.js` v2.x**
  * *理由*：与 `jito-ts` 产生直接冲突，类型不兼容。
- **避免使用 `@google/generative-ai`**
  * *理由*：已被谷歌官方弃用，缺乏 2026 新版模型 (Gemini 2.5) 的部分高级特性支持。
- **严禁硬编码 Jito Tip 账户地址**
  * *理由*：Jito 官方会定期轮换或增删接收小费的账户（当前包含 8 个活跃账户）。硬编码这些地址不仅容易导致手续费支付失败（Bundle 被抛弃），还违反了 PRD 规定。
  * *推荐方案*：使用 `searcherClient.getTipAccounts()` 动态拉取，并在每次构建 Bundle 时，随机选择一个地址进行 tip 支付以分摊负载。

---

## 4. 关键生态调研：Jito Devnet 支持难题与破局方案

> [!CAUTION]
> **重大风险警告：Jito 官方并不在 Solana Devnet 上运行 Block Engine 拍卖服务和小费账户。**
> Jito 仅在 **Mainnet-Beta** 和 **Testnet** (测试网) 上部署了完整的基础设施。

在 Devnet 下，你无法将打包好的 Bundle 真实投递给 Jito 验证节点，因为 Jito Block Engine 对 Devnet 的请求会返回错误或无法连接，这会导致交易生命周期追踪链路直接卡在提交阶段。

### 破局方案 (Roadmap 采纳建议)：
为满足“无需产生真实 SOL 损耗”与“核心功能全链条验证”的平衡，推荐在路线图中做出如下调整：

1. **开发测试网转向 (Recommended)**：将原定在 **Devnet** 进行的验证变更为在 **Solana Testnet** 进行。
   - Jito 专门为 Testnet 提供了公共 Block Engine 节点：`https://ny.testnet.block-engine.jito.wtf`
   - Testnet 的 mock SOL 同样是免费的，可以通过 faucet 轻松获取，完全规避了 Mainnet 的资金消耗。
   - 使用 Testnet 可以端到端验证完整的生命周期追踪（Submitted → Processed → Confirmed → Finalized）以及真实的 `onBundleResult` 回调。
2. **故障注入与 AI 自主重试仿真 (Fallback)**：
   - 编写一层环境适配器。如果在本地开发或特殊测试环境下必须连接 Devnet，则自动开启 Mock 模拟模式，模拟 `EXPIRED_BLOCKHASH` 等错误返回给 AI 决策代理。
   - 对外交互的统一接口完全遵循 Jito 生产标准。

---

## 5. 调研结论与路线图前置约束 (Pre-requisites)

1. **依赖准备**：在 Phase 1 开始时，应直接安装上述锁定版本的依赖包。
2. **Proto 编译脚本**：需在 `package.json` 中配置编译命令，从 `yellowstone-grpc` 仓库中下载最新版本的 `geyser.proto` 与 `solana-storage.proto` 并一键生成 TypeScript stubs：
   ```json
   "scripts": {
     "proto:generate": "grpc_tools_node_protoc --plugin=protoc-gen-ts_proto=./node_modules/.bin/protoc-gen-ts_proto --ts_proto_out=./src/proto --ts_proto_opt=outputServices=nice-grpc,outputServices=generic-definitions,useExactTypes=false --proto_path=./proto ./proto/geyser.proto"
   }
   ```
3. **网络决策**：明确配置项 `NETWORK=testnet`，并预先配置 Jito Testnet 的 Block Engine 端点。
