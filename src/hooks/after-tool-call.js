/**
 * after_tool_call Hook 处理器
 * 追踪工具调用，文件修改时额外 checkpoint
 */

import { resolveAgentId } from "../utils/agent-resolver.js";
import { isFileModifyingTool } from "../config.js";
import { getAgentState, trackToolCall } from "../services/agent-state-service.js";
import { persistCheckpoint } from "../services/checkpoint-service.js";

/**
 * 处理 after_tool_call 事件
 * @param {object} event - { toolName, params, result, error, durationMs }
 * @param {object} ctx
 * @param {object} config
 * @param {object} logger
 */
export async function handleAfterToolCall(event, ctx, config, logger) {
  try {
    // 关键修复：after_tool_call 的 ctx 可能没有 agentId
    // 使用 event 作为第二个参数提供额外线索
    const agentId = resolveAgentId(ctx, event, config);
    const state = getAgentState(agentId);
    
    // 追踪工具调用
    trackToolCall(
      agentId,
      event.toolName,
      event.params,
      event.result,
      event.error,
      config
    );
    
    logger.debug(`工具调用已追踪: agent=${agentId}, tool=${event.toolName}`);
    
    // 检查是否为文件修改工具
    if (!event.error && isFileModifyingTool(event.toolName, event.params, config)) {
      const sessionId = ctx.sessionId || state.sessionId || "unknown";
      
      const checkpointId = persistCheckpoint(
        agentId,
        sessionId,
        `tool:${event.toolName}`,
        state,
        null, // 没有完整 messages
        null,
        config
      );
      
      logger.info(`文件修改 checkpoint: agent=${agentId}, tool=${event.toolName}, id=${checkpointId.slice(0, 8)}`);
    }
    
  } catch (err) {
    // 不再静默吞错，至少记录
    logger.error(`after_tool_call 处理失败: ${err.message}`);
  }
}
