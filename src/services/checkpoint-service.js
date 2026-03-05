/**
 * Checkpoint 服务
 * 构建和保存 checkpoint
 */

import { saveCheckpoint } from "../db.js";
import { extractMessageText, extractToolCalls, truncate } from "../utils/message-utils.js";

/**
 * 构建 Mechanical Checkpoint
 * 这是"双轨 checkpoint"的第一轨，不依赖 LLM
 * @param {object} state - agent 内存状态
 * @param {Array} [messages] - session 消息（可选，来自 agent_end）
 * @param {object} config
 * @returns {object}
 */
export function buildMechanicalCheckpoint(state, messages, config) {
  // 如果有完整 messages（来自 agent_end），优先从中提取
  if (messages && Array.isArray(messages) && messages.length > 0) {
    return buildFromMessages(messages, state, config);
  }
  
  // 否则从内存状态构建
  return buildFromState(state, config);
}

/**
 * 从消息数组构建 checkpoint
 */
function buildFromMessages(messages, state, config) {
  const recentMsgs = [];
  const recentTools = [];
  const modFiles = new Set(state?.modifiedFiles || []);
  let lastUserMsg = "";
  
  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue;
    
    const role = msg.role;
    const text = extractMessageText(msg);
    
    // 用户消息
    if (role === "user" && text && !text.startsWith("/")) {
      lastUserMsg = text;
      recentMsgs.push({
        role: "user",
        content: truncate(text, config.maxMsgChars),
      });
    }
    // 助手消息
    else if (role === "assistant" && text) {
      recentMsgs.push({
        role: "assistant", 
        content: truncate(text, config.maxMsgChars),
      });
      
      // 提取工具调用
      const tools = extractToolCalls(msg);
      for (const tool of tools) {
        recentTools.push({
          name: tool.name,
          params: truncate(tool.params, 200),
          ts: Date.now(),
        });
      }
    }
    // 工具结果
    else if (role === "tool" && recentTools.length > 0) {
      const result = truncate(extractMessageText(msg), 300);
      const lastTool = recentTools[recentTools.length - 1];
      if (!lastTool.result) {
        lastTool.result = result;
      }
    }
  }
  
  return {
    recent_messages: recentMsgs.slice(-config.maxRecentMsgs * 2),
    recent_tool_calls: recentTools.slice(-config.maxRecentTools),
    modified_files: [...modFiles].slice(-config.maxModifiedFiles),
    last_user_message: truncate(lastUserMsg, config.maxMsgChars),
    turn_count: state?.turnCount || 0,
    timestamp: Date.now(),
  };
}

/**
 * 从内存状态构建 checkpoint
 */
function buildFromState(state, config) {
  return {
    recent_messages: (state?.recentMessages || []).slice(-config.maxRecentMsgs * 2),
    recent_tool_calls: (state?.recentToolCalls || []).slice(-config.maxRecentTools),
    modified_files: [...(state?.modifiedFiles || [])].slice(-config.maxModifiedFiles),
    last_user_message: truncate(state?.lastUserMessage || "", config.maxMsgChars),
    turn_count: state?.turnCount || 0,
    timestamp: Date.now(),
  };
}

/**
 * 保存 checkpoint 到数据库
 * @param {string} agentId
 * @param {string} sessionId
 * @param {string} trigger - 触发原因
 * @param {object} state - 内存状态
 * @param {Array} [messages] - 消息（可选）
 * @param {object} summary - LLM 摘要（可选，Phase 2）
 * @param {object} config
 * @returns {string} checkpoint ID
 */
export function persistCheckpoint(agentId, sessionId, trigger, state, messages, summary, config) {
  const mechanical = buildMechanicalCheckpoint(state, messages, config);
  
  return saveCheckpoint({
    agentId,
    sessionId: sessionId || "unknown",
    trigger,
    mechanical,
    summary,
  });
}
