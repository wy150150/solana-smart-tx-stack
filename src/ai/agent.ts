import { GoogleGenAI, Type } from '@google/genai';
import { Connection, Keypair, VersionedTransaction } from '@solana/web3.js';
import { searcher } from 'jito-ts';
import { classifyFailure } from '../jito/retry';
import { fetchDynamicTipFloor, getRandomTipAccount } from '../jito/tip';
import { buildJitoBundle } from '../jito/bundle';
import { JitoLeaderTracker } from '../jito/leader';
import bs58 from 'bs58';
import dotenv from 'dotenv';

dotenv.config();

// 初始化 Google Gen AI 客户端
export const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY || '' });

// 1. 获取动态小费数据工具声明
export const getTipDataTool = {
  name: 'get_tip_data',
  description: 'Fetch the latest Jito historical tip percentile floor data. Returns recommended tip lamports based on current network congestion.',
  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};

// 2. 获取槽位与 Leader 窗口信息工具声明
export const getSlotInfoTool = {
  name: 'get_slot_info',
  description: 'Retrieve the current Solana slot number and the distance to the next Jito Leader slot to verify the submit window status.',
  parameters: {
    type: Type.OBJECT,
    properties: {},
  },
};

// 3. 失败原因分类工具声明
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

// 4. 重试 Jito Bundle 触发工具声明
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

/**
 * AI 决策代理自愈控制环函数
 */
export async function runHealingAgent(
  errorMessage: string,
  originalBundleId: string,
  connection: Connection,
  searcherClient: ReturnType<typeof searcher.searcherClient>,
  payerKeypair: Keypair,
  versionedTx: VersionedTransaction,
  leaderTracker: JitoLeaderTracker
): Promise<{ healed: boolean; newBundleId: string | undefined; newSignature: string | undefined; reasoning: string }> {
  console.log(`[AI Agent] Initializing self-healing agent for failed Bundle: ${originalBundleId}`);
  
  // 按照 AI-01 要求：在控制台输出清晰可见的推理链 Reasoning
  console.log(`[AI Agent] [Reasoning] Starting AI reasoning chat session using gemini-2.5-flash...`);

  // 1. 创建 chat 会话并注入自愈指令
  const chat = ai.chats.create({
    model: 'gemini-2.5-flash',
    config: {
      systemInstruction: `You are an AI self-healing decision agent for a Solana Transaction submission stack.
Your objective is to diagnose transaction/bundle failures and automatically trigger recovery.
You have access to 4 tools: get_tip_data, get_slot_info, classify_failure, and retry_bundle.
When a transaction fails, you must:
1. Print detailed, logical reasoning explaining what you are checking and why you decide to call specific tools.
2. Call 'classify_failure' first to categorize the error.
3. If classified as 'EXPIRED_BLOCKHASH', run 'get_slot_info' and 'get_tip_data' to check the network congestion status and Jito Leader window.
4. Finally, call 'retry_bundle' with the original bundle ID and a recommended tip amount (e.g. from get_tip_data) to resubmit.
5. Provide a summary of the self-healing result once retry_bundle completes.`,
      tools: [
        { functionDeclarations: [getTipDataTool, getSlotInfoTool, classifyFailureTool, retryBundleTool] }
      ]
    }
  });

  // 2. 发送首条包含失败上下文的 Prompt 启动决策
  let response = await chat.sendMessage({
    message: `A Jito Bundle transaction failed. 
Original Bundle ID: "${originalBundleId}"
Raw Error: "${errorMessage}"
Please classify the failure, gather the necessary slot and tip data, and initiate self-healing retry.`
  });

  let healed = false;
  let newBundleId: string | undefined;
  let newSignature: string | undefined;
  let accumulatedReasoning = '';

  if (response.text) {
    console.log(`[AI Agent] [Reasoning]:\n${response.text}`);
    accumulatedReasoning += response.text + '\n';
  }

  // 3. 循环处理 Tool Calls 交互，支持多轮交互
  let loopCount = 0;
  while (response.functionCalls && response.functionCalls.length > 0 && loopCount < 10) {
    loopCount++;
    const toolResults = [];

    for (const call of response.functionCalls) {
      console.log(`[AI Agent] [Reasoning] Executing tool request: ${call.name}`);
      let resultData: any;

      try {
        if (call.name === 'classify_failure') {
          const errMsg = (call.args && (call.args as any).errorMessage as string) || errorMessage;
          const failureType = classifyFailure(errMsg);
          resultData = { failureType };
          console.log(`[AI Agent] Tool 'classify_failure' resolved error: "${failureType}"`);
        } else if (call.name === 'get_tip_data') {
          const recommendedTip = await fetchDynamicTipFloor();
          resultData = { recommendedTipLamports: recommendedTip };
          console.log(`[AI Agent] Tool 'get_tip_data' resolved tip: ${recommendedTip} lamports`);
        } else if (call.name === 'get_slot_info') {
          const currentSlot = await connection.getSlot('confirmed');
          const nextJitoLeaderSlot = leaderTracker.cachedNextLeaderSlot;
          const diff = nextJitoLeaderSlot !== -1 ? nextJitoLeaderSlot - currentSlot : -1;
          const isWindowOpen = diff >= 0 && diff < 2;
          resultData = {
            currentSlot,
            nextJitoLeaderSlot,
            diff,
            isWindowOpen
          };
          console.log(`[AI Agent] Tool 'get_slot_info' resolved slot: ${currentSlot}, distance to leader: ${diff}, submit window open: ${isWindowOpen}`);
        } else if (call.name === 'retry_bundle') {
          const tipLamports = (call.args && (call.args as any).newTipLamports as number) || 1000000;
          console.log(`[AI Agent] [Retry] Resubmitting bundle with tip: ${tipLamports} lamports...`);

          // ponytail: 极简签名重构逻辑，防止私钥暴露给 AI
          const { blockhash } = await connection.getLatestBlockhash('confirmed');
          versionedTx.message.recentBlockhash = blockhash;
          versionedTx.sign([payerKeypair]);
          
          const sigBytes = versionedTx.signatures[0];
          if (!sigBytes) {
            throw new Error('Transaction signature is empty after signing');
          }
          newSignature = bs58.encode(sigBytes);

          const tipAccount = getRandomTipAccount();
          const b = buildJitoBundle(versionedTx, payerKeypair, tipLamports, tipAccount, blockhash);

          const resp = await searcherClient.sendBundle(b) as any;
          newBundleId = resp.value ? resp.value : resp;

          healed = true;
          resultData = { success: true, newBundleId, newSignature };
          console.log(`[AI Agent] Tool 'retry_bundle' successfully executed. New Bundle ID: ${newBundleId} | New Signature: ${newSignature}`);
        } else {
          resultData = { error: 'Unknown tool' };
        }
      } catch (err: any) {
        console.error(`[AI Agent] Error executing tool '${call.name}':`, err);
        resultData = { success: false, error: err.message || String(err) };
      }

      // 组装格式正确的 functionResponse 传回
      toolResults.push({
        functionResponse: {
          name: call.name || '',
          response: { content: resultData }
        }
      } as any);
    }

    // 将 Tool 执行结果喂回 Chat 推动决策
    response = await chat.sendMessage({
      message: toolResults as any
    });

    if (response.text) {
      console.log(`[AI Agent] [Reasoning]:\n${response.text}`);
      accumulatedReasoning += response.text + '\n';
    }
  }

  return {
    healed,
    newBundleId,
    newSignature,
    reasoning: accumulatedReasoning
  };
}
