/**
 * Agent 状态管理服务
 * 管理内存中的 agent 状态（跨 hook 保持）
 */

/**
 * @typedef {{
 *   recentMessages: Array<{role: string, content: string, ts: number}>,
 *   recentToolCalls: Array<{name: string, params: string, result?: string, ts: number}>,
 *   modifiedFiles: Set<string>,
 *   turnCount: number,
 *   lastUserMessage: string,
 *   sessionId: string | null,
 * }} AgentState
 */

/** @type {Map<string, AgentState>} */
const agentStates = new Map();

/**
 * 获取或创建 agent 状态
 * @param {string} agentId
 * @returns {AgentState}
 */
export function getAgentState(agentId) {
  if (!agentStates.has(agentId)) {
    agentStates.set(agentId, createEmptyState());
  }
  return agentStates.get(agentId);
}

/**
 * 重置 agent 状态
 * @param {string} agentId
 */
export function resetAgentState(agentId) {
  agentStates.set(agentId, createEmptyState());
}

/**
 * 删除 agent 状态
 * @param {string} agentId
 */
export function deleteAgentState(agentId) {
  agentStates.delete(agentId);
}

/**
 * 获取所有有活动的 agent ID
 * @returns {Array<string>}
 */
export function getActiveAgentIds() {
  return Array.from(agentStates.keys()).filter(id => {
    const state = agentStates.get(id);
    return state && state.turnCount > 0;
  });
}

/**
 * 遍历所有 agent 状态
 * @param {function} callback - (agentId, state) => void
 */
export function forEachAgentState(callback) {
  for (const [agentId, state] of agentStates) {
    callback(agentId, state);
  }
}

/**
 * 追踪用户消息
 * @param {string} agentId
 * @param {string} content
 * @param {object} config
 */
export function trackUserMessage(agentId, content, config) {
  const state = getAgentState(agentId);
  state.lastUserMessage = content;
  state.recentMessages.push({
    role: "user",
    content: content.slice(0, config.maxMsgChars),
    ts: Date.now(),
  });
  
  // 保持窗口大小
  if (state.recentMessages.length > config.maxRecentMsgs * 4) {
    state.recentMessages = state.recentMessages.slice(-config.maxRecentMsgs * 2);
  }
}

/**
 * 追踪助手消息
 * @param {string} agentId
 * @param {string} content
 * @param {object} config
 */
export function trackAssistantMessage(agentId, content, config) {
  const state = getAgentState(agentId);
  state.recentMessages.push({
    role: "assistant",
    content: content.slice(0, config.maxMsgChars),
    ts: Date.now(),
  });
  
  if (state.recentMessages.length > config.maxRecentMsgs * 4) {
    state.recentMessages = state.recentMessages.slice(-config.maxRecentMsgs * 2);
  }
}

/**
 * 追踪工具调用
 * @param {string} agentId
 * @param {string} toolName
 * @param {object} params
 * @param {string|object} result
 * @param {string} [error]
 * @param {object} config
 */
export function trackToolCall(agentId, toolName, params, result, error, config) {
  const state = getAgentState(agentId);
  
  const resultStr = error 
    ? `Error: ${error}` 
    : (typeof result === "string" ? result : JSON.stringify(result || ""));
  
  state.recentToolCalls.push({
    name: toolName || "unknown",
    params: JSON.stringify(params || {}).slice(0, 200),
    result: resultStr.slice(0, 300),
    ts: Date.now(),
  });
  
  if (state.recentToolCalls.length > config.maxRecentTools * 2) {
    state.recentToolCalls = state.recentToolCalls.slice(-config.maxRecentTools);
  }
  
  // 追踪修改的文件
  const filePath = params?.filePath || params?.path || params?.file || params?.target;
  if (filePath && typeof filePath === "string") {
    state.modifiedFiles.add(filePath);
  }
}

/**
 * 增加轮次计数
 * @param {string} agentId
 * @returns {number} 新的计数
 */
export function incrementTurnCount(agentId) {
  const state = getAgentState(agentId);
  state.turnCount += 1;
  return state.turnCount;
}

/**
 * 更新 session ID
 * @param {string} agentId
 * @param {string} sessionId
 */
export function updateSessionId(agentId, sessionId) {
  const state = getAgentState(agentId);
  state.sessionId = sessionId;
}

/**
 * 创建空状态
 */
function createEmptyState() {
  return {
    recentMessages: [],
    recentToolCalls: [],
    modifiedFiles: new Set(),
    turnCount: 0,
    lastUserMessage: "",
    sessionId: null,
  };
}
