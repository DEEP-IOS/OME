/**
 * agent_end Hook 处理器
 * 保存 checkpoint 和原始记忆
 */

import { resolveAgentId } from "../utils/agent-resolver.js";
import { extractMessageText, todayStr } from "../utils/message-utils.js";
import { getAgentState, trackAssistantMessage } from "../services/agent-state-service.js";
import { persistCheckpoint } from "../services/checkpoint-service.js";
import { writeMemory } from "../db.js";

/**
 * 处理 agent_end 事件
 * @param {object} event - { messages, success, error, durationMs }
 * @param {object} ctx
 * @param {object} config
 * @param {object} logger
 */
export async function handleAgentEnd(event, ctx, config, logger) {
  const agentId = resolveAgentId(ctx, event, config);
  const sessionId = ctx.sessionId || "unknown";
  
  try {
    const state = getAgentState(agentId);
    
    // 追踪助手回复
    if (event.messages && Array.isArray(event.messages)) {
      const lastAssistantMsg = findLastAssistantMessage(event.messages);
      if (lastAssistantMsg) {
        trackAssistantMessage(agentId, lastAssistantMsg, config);
      }
    }
    
    // 保存 checkpoint
    const trigger = event.success ? "agent_end" : "agent_end_error";
    const checkpointId = persistCheckpoint(
      agentId,
      sessionId,
      trigger,
      state,
      event.messages,
      null, // Phase 1 无 LLM summary
      config
    );
    
    logger.info(`Checkpoint 已保存: agent=${agentId}, trigger=${trigger}, id=${checkpointId.slice(0, 8)}`);
    
    // 写入 D6 原始记忆（仅成功且有用户消息时）
    if (event.success && state.lastUserMessage) {
      try {
        writeMemory({
          scope: `/agent/${agentId}`,
          layer: "D6",
          agentId,
          content: `[Turn ${state.turnCount}] User: ${state.lastUserMessage.slice(0, 300)}`,
          date: todayStr(),
          expiresAt: Date.now() + 7 * 24 * 3600 * 1000, // 7天
        });
        logger.debug(`D6 记忆已写入: agent=${agentId}`);
      } catch (memErr) {
        logger.warn(`D6 记忆写入失败: ${memErr.message}`);
      }
    }
    
  } catch (err) {
    logger.error(`agent_end 处理失败: agent=${agentId}, error=${err.message}`);
    // 继续抛出？不，这是 void hook，静默处理
  }
}

/**
 * 查找最后一条助手消息
 */
function findLastAssistantMessage(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (msg?.role === "assistant") {
      const text = extractMessageText(msg);
      if (text) return text;
    }
  }
  return null;
}
