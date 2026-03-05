/**
 * before_reset Hook 处理器
 * 会话重置前保存最终 checkpoint
 */

import { resolveAgentId } from "../utils/agent-resolver.js";
import { extractMessageText, todayStr } from "../utils/message-utils.js";
import { getAgentState, resetAgentState } from "../services/agent-state-service.js";
import { persistCheckpoint } from "../services/checkpoint-service.js";
import { writeMemory } from "../db.js";

/**
 * 处理 before_reset 事件
 * @param {object} event - { sessionFile, messages, reason }
 * @param {object} ctx
 * @param {object} config
 * @param {object} logger
 */
export async function handleBeforeReset(event, ctx, config, logger) {
  const agentId = resolveAgentId(ctx, event, config);
  const sessionId = ctx.sessionId || "unknown";
  
  try {
    // 保存最终 checkpoint
    const state = getAgentState(agentId);
    const checkpointId = persistCheckpoint(
      agentId,
      sessionId,
      `reset:${event.reason || "unknown"}`,
      state,
      event.messages,
      null,
      config
    );
    
    logger.info(`重置 checkpoint 已保存: agent=${agentId}, reason=${event.reason}, id=${checkpointId.slice(0, 8)}`);
    
    // 写入 D5 会话摘要
    if (event.messages && event.messages.length > 0) {
      try {
        const userTopics = extractUserTopics(event.messages, config);
        if (userTopics.length > 0) {
          writeMemory({
            scope: `/agent/${agentId}`,
            layer: "D5",
            agentId,
            content: `Session topics: ${userTopics.join(" | ")}`,
            date: todayStr(),
            expiresAt: Date.now() + 7 * 24 * 3600 * 1000,
          });
          logger.debug(`D5 会话摘要已写入: agent=${agentId}`);
        }
      } catch (memErr) {
        logger.warn(`D5 摘要写入失败: ${memErr.message}`);
      }
    }
    
    // 重置内存状态
    resetAgentState(agentId);
    logger.debug(`Agent ${agentId} 状态已重置`);
    
  } catch (err) {
    logger.error(`before_reset 处理失败: agent=${agentId}, error=${err.message}`);
  }
}

/**
 * 提取用户话题（用于 D5 摘要）
 */
function extractUserTopics(messages, config) {
  return messages
    .filter(m => m?.role === "user")
    .map(m => extractMessageText(m))
    .filter(text => text && text.length > 0)
    .map(text => text.slice(0, 200)) // 截断
    .slice(-5); // 最近 5 个话题
}
