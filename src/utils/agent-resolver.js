/**
 * Agent ID 解析工具
 * 解决 after_tool_call ctx 可能没有 agentId 的问题
 */

import { DEFAULT_CONFIG } from "../config.js";

/**
 * 从各种上下文来源解析 agent ID
 * @param {object} ctx - hook context
 * @param {object} [event] - hook event（可选，用于额外线索）
 * @param {object} [config] - 配置
 * @returns {string}
 */
export function resolveAgentId(ctx, event, config = DEFAULT_CONFIG) {
  // 策略 1：直接使用 ctx.agentId（如果存在且不为空）
  if (config.agentResolution.preferCtxAgentId && ctx?.agentId) {
    return ctx.agentId;
  }
  
  // 策略 2：从 sessionKey 提取
  // sessionKey 格式通常为 "agent:main:main" 或 "main:channel:id"
  if (config.agentResolution.fallbackToSessionKey && ctx?.sessionKey) {
    const parts = ctx.sessionKey.split(":");
    // 尝试识别 agent ID
    for (const part of parts) {
      // 常见的 agent ID 模式
      if (/^(main|agent-\w+|creative|default)$/i.test(part)) {
        return part.toLowerCase();
      }
    }
    // 如果没匹配到特定模式，使用第一部分
    if (parts[0] && parts[0].trim()) {
      return parts[0].trim().toLowerCase();
    }
  }
  
  // 策略 3：从 event 中推断（如果有 agentId 字段）
  if (event?.agentId) {
    return event.agentId;
  }
  
  // 策略 4：默认 fallback
  return config.agentResolution.defaultAgentId;
}

/**
 * 检测 session 是否为"新 session"
 * 基于 state.sessionId 和 ctx.sessionId 比较
 * @param {object} state - 当前 agent 的内存状态
 * @param {object} ctx - hook context
 * @returns {boolean}
 */
export function isNewSession(state, ctx) {
  if (!ctx?.sessionId) return false;
  if (!state?.sessionId) return true; // 首次见到这个 agent
  return state.sessionId !== ctx.sessionId;
}

/**
 * 检查 session 是否有实质的用户对话历史
 * 避免被 system prompt 干扰
 * @param {Array} messages - session messages
 * @param {object} config
 * @returns {boolean}
 */
export function hasUserMessageHistory(messages, config) {
  if (!Array.isArray(messages) || messages.length === 0) {
    return false;
  }
  
  const userMsgCount = messages.filter(m => 
    m?.role === "user" && 
    typeof extractMessageText(m) === "string" &&
    extractMessageText(m).length > 0
  ).length;
  
  return userMsgCount >= config.injection.minUserMessages;
}

/**
 * 从消息对象提取文本内容
 * @param {unknown} msg
 * @returns {string}
 */
function extractMessageText(msg) {
  if (!msg) return "";
  if (typeof msg === "string") return msg;
  if (typeof msg.content === "string") return msg.content;
  if (Array.isArray(msg.content)) {
    const textBlock = msg.content.find(c => c?.type === "text");
    return textBlock?.text || "";
  }
  if (Array.isArray(msg)) {
    const textBlock = msg.find(c => c?.type === "text");
    return textBlock?.text || "";
  }
  return String(msg);
}
