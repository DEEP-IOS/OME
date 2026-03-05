/**
 * before_agent_start Hook 处理器
 * 注入记忆恢复上下文
 */

import { resolveAgentId, isNewSession, hasUserMessageHistory } from "../utils/agent-resolver.js";
import { trackUserMessage, incrementTurnCount, updateSessionId } from "../services/agent-state-service.js";
import { buildPrependContext } from "../services/context-service.js";

/**
 * 处理 before_agent_start 事件
 * @param {object} event - { prompt, messages }
 * @param {object} ctx - { agentId, sessionKey, sessionId, ... }
 * @param {object} config
 * @param {object} logger
 * @returns {object | undefined} - { prependContext } 或 undefined
 */
export async function handleBeforeAgentStart(event, ctx, config, logger) {
  const agentId = resolveAgentId(ctx, event, config);
  
  try {
    const state = getAgentState(agentId);
    const newSession = isNewSession(state, ctx);
    
    if (newSession) {
      updateSessionId(agentId, ctx.sessionId);
      incrementTurnCount(agentId); // 重置为 1
      logger.info(`Agent ${agentId} 新会话开始 (sessionId: ${ctx.sessionId})`);
    } else {
      incrementTurnCount(agentId);
    }
    
    // 追踪用户消息
    if (event.prompt) {
      trackUserMessage(agentId, event.prompt, config);
    }
    
    // 决定是否注入 context
    const shouldInject = shouldInjectContext(newSession, state, event, config);
    
    if (shouldInject) {
      const context = buildPrependContext(agentId, config);
      if (context) {
        logger.info(`注入 prependContext: agent=${agentId}, length=${context.length}, newSession=${newSession}`);
        return { prependContext: context };
      } else {
        logger.debug(`没有可注入的 context: agent=${agentId}`);
      }
    }
    
  } catch (err) {
    logger.error(`before_agent_start 处理失败: agent=${agentId}, error=${err.message}`);
    // 不抛出错误，避免影响主流程
  }
  
  return undefined;
}

/**
 * 判断是否应该注入 context
 */
function shouldInjectContext(newSession, state, event, config) {
  // 策略 1：新会话必须注入
  if (newSession && config.injection.onNewSession) {
    return true;
  }
  
  // 策略 2：Gateway 重启后首次对话（session 为空）
  if (config.injection.onGatewayRestart) {
    const isFirstTurn = state.turnCount <= 1;
    const hasHistory = hasUserMessageHistory(event.messages, config);
    
    if (isFirstTurn && !hasHistory) {
      return true;
    }
  }
  
  return false;
}

// 避免循环依赖，这里需要直接导入
import { getAgentState } from "../services/agent-state-service.js";
