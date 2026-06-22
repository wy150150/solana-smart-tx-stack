# Phase 3: AI 决策代理自愈、故障注入与端到端验证 - Research

本研究文档阐述了如何在 Node.js 中集成新版 `@google/genai` (2026年标准) 客户端，通过定义 4 个核心 AI 工具来实现故障发生时的自愈决策，并提供了安全隔离私钥与在 `src/demo.ts` 中故意注入过期 Blockhash 故障的可行实施方案。

---

## 1. `@google/genai` SDK 基础集成

根据 2026 年最新规范，`@google/generative-ai` 已废弃，必须使用 `@google/genai` npm 包中的 `GoogleGenAI` 客户端。

### 初始化示例
```typescript
import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

// 必须配置 GEMINI_API_KEY 环境变量
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
```

---

## 2. AI Tools (Function Calling) 声明设计

为满足 `AI-02` 验收标准，必须声明 4 个 Tools，且其入参绝不能包含任何钱包私钥、密钥占位符或完整的序列化交易字节码，完全实现**私钥物理隔离**。

### 2.1 Tool Declarations (JSON Schema 规范)

```typescript
// 1. 获取动态小费数据工具
export const getTipDataTool = {
  name: 'get_tip_data',
  description: 'Fetch the latest Jito historical tip percentile floor data. Returns recommended tip lamports based on current network congestion.',
  parameters: {
    type: Type.OBJECT,
    properties: {}, // 无入参
  },
};

// 2. 获取槽位与 Leader 窗口信息工具
export const getSlotInfoTool = {
  name: 'get_slot_info',
  description: 'Retrieve the current Solana slot number and the distance to the next Jito Leader slot to verify the submit window status.',
  parameters: {
    type: Type.OBJECT,
    properties: {}, // 无入参
  },
};

// 3. 失败原因分类工具
export const classifyFailureTool = {
  name: 'classify_failure',
  description: 'Classify the transaction or bundle execution failure based on the raw error logs.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      errorMessage: {
        type: Type.STRING,
        description: 'The raw error message string or stack trace retrieved from Solana RPC or Jito Block Engine.',
      },
    },
    required: ['errorMessage'],
  },
};

// 4. 重试 Jito Bundle 触发工具（核心）
export const retryBundleTool = {
  name: 'retry_bundle',
  description: 'Trigger a re-signing and resubmission of the Jito Bundle with a refreshed blockhash and a newly calculated tip.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      originalBundleId: {
        type: Type.STRING,
        description: 'The Bundle ID of the original failed transaction bundle.',
      },
      newTipLamports: {
        type: Type.NUMBER,
        description: 'The newly estimated tip amount in lamports to pay the Jito leader.',
      },
    },
    required: ['originalBundleId', 'newTipLamports'],
  },
};
```

---

## 3. AI 决策代理控制环与自愈流程

### 3.1 反应式触发与 Chat Session 流程
反应式触发机制（Reactive Loop）的工作流程设计如下：

```mermaid
sequenceDiagram
    participant Main as Node.js 主程序 (src/demo.ts)
    participant Tracker as 状态追踪器 (tracker.ts)
    participant AI as Gemini AI 代理
    participant Tool as 本地 Tool 处理器

    Main->>Main: 发起故意过期的交易
    Main->>Tracker: 监听交易状态
    Tracker-->>Main: 返回 EXPIRED_BLOCKHASH 报错
    Note over Main: 触发自愈代理启动
    Main->>AI: 开启 Chat，喂入 Error 消息与 4个 Tools 声明
    Note over AI: AI Reasoning 推理链输出
    AI->>Tool: Tool Call: classify_failure(err)
    Tool-->>AI: 返回 "EXPIRED_BLOCKHASH"
    AI->>Tool: Tool Call: get_tip_data() 和 get_slot_info()
    Tool-->>AI: 返回最新小费与槽位差值
    AI->>Tool: Tool Call: retry_bundle(bundle_id, new_tip)
    Note over Tool: 本地刷新 Blockhash、使用私钥重签并向 Jito 发送
    Tool-->>AI: 返回新 Bundle ID (e.g. mockId5678)
    AI->>Main: 输出 Reasoning 与自愈成功日志
```

### 3.2 交互逻辑细节
- 建议使用 `ai.chats.create`。
- 在 `chats` 中循环检测 `response.functionCalls`。
- 遍历 `functionCalls`，在本地 `map` 对应的函数（如 `retryBundle`），然后将执行结果以 `role: 'tool'` 的消息结构喂回给 chat 会话，再调用 `chat.sendMessage` 保持会话生命周期，直至模型停止调用 tool 并返回最终解释文本。

---

## 4. 故障注入与 `src/demo.ts` 实施指南

为演示 `EXPIRED_BLOCKHASH` 故障，需在 `src/demo.ts` 中注入过期 Blockhash。

### 故障注入方法
在 Solana 网上，一个 Blockhash 约在 150 个 Slot（约 60-90 秒）后失效。
可以通过以下两种方式在 `src/demo.ts` 中 100% 确定性地构造一个过期 Blockhash：

1. **直接赋予过期的静态 Blockhash**（推荐，最省时）：
   在构建交易时，不拉取最新的 blockhash，而是手动把 `tx.recentBlockhash` 设置为一个极老的 recentBlockhash，例如全零值：`11111111111111111111111111111111`，或者拉取最新后等待 2 分钟再发送。为了符合 PonyTail 极简原则，可以直接手动指定一个大约 5 分钟前产生、但格式正确的历史 blockhash（或通过 RPC 获取较早的 Slot blockhash）。
   ```typescript
   // 构造故意过期的交易
   const expiredBlockhash = '4uQeVj5k1V1v6fih56gYfCAST4c979s8s8f8s8f8s8f8'; // 格式正确但已过期的 Blockhash
   tx.recentBlockhash = expiredBlockhash;
   ```
2. **核心流拦截**：
   在 `demo.ts` 构建 Jito Bundle 发送给 Block Engine 后，因为 Blockhash 过期，Jito Block Engine 或 Geyser 流会抛出 `BlockhashNotFound` 或者签名在链上因为 `BlockhashNotFound` 被拒绝。
   捕获到这一特定的 Error 时，控制权移交给 AI Agent。

---

## 5. 日志与验证设计

### 5.1 JSON 日志规范 (`logs/bundle-lifecycle.json`)
按 `VERIFY-01` 要求，JSON 格式日志需包含 ≥ 10 个 Bundle（含自愈成功案例）。结构设计如下：

```json
[
  {
    "timestamp": "2026-06-22T21:30:00.000Z",
    "bundleId": "38sdh287ash...",
    "signature": "4vQe...",
    "slot": 12893821,
    "status": "failed",
    "failureType": "EXPIRED_BLOCKHASH",
    "rawError": "Transaction recent blockhash not found",
    "aiInvolvement": {
      "triggered": true,
      "reasoning": "The transaction failed due to an expired blockhash (BlockhashNotFound). Initiating recovery by: 1. Estimating a dynamic tip, 2. Fetching a confirmed-level blockhash, 3. Re-signing and submitting the bundle.",
      "toolsCalled": ["classify_failure", "get_tip_data", "get_slot_info", "retry_bundle"],
      "healed": true,
      "newBundleId": "87shd982has...",
      "newSignature": "5yTr..."
    }
  }
]
```

### 5.2 验证手段
1. 运行自愈演示：`npm run demo:fault`（在 `package.json` 中配置）。
2. 在控制台应能清晰阅读 AI 的推理日志。
3. 检查本地 `logs/bundle-lifecycle.json` 确定生成了相应的 JSON 审计链。
