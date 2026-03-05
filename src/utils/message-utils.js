/**
 * 消息处理工具
 */

/**
 * 截断文本到指定长度，添加省略号
 * @param {string} text
 * @param {number} maxLen
 * @returns {string}
 */
export function truncate(text, maxLen) {
  if (!text) return "";
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 3) + "...";
}

/**
 * 从消息对象提取文本内容
 * 处理多种格式：string | {content: string} | {content: Array} | Array
 * @param {unknown} msg
 * @returns {string}
 */
export function extractMessageText(msg) {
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

/**
 * 从消息中提取工具调用信息
 * @param {object} msg - assistant 消息
 * @returns {Array<{name: string, params: string}>}
 */
export function extractToolCalls(msg) {
  if (!msg || msg.role !== "assistant") return [];
  if (!Array.isArray(msg.content)) return [];
  
  const tools = [];
  for (const block of msg.content) {
    if (block?.type === "tool_use" || block?.type === "tool_call") {
      const name = block.name || block.function?.name || "unknown";
      const params = JSON.stringify(block.input || block.function?.arguments || {});
      tools.push({ name, params });
    }
  }
  return tools;
}

/**
 * 从工具结果消息提取内容
 * @param {object} msg - tool 消息
 * @returns {string}
 */
export function extractToolResult(msg) {
  if (!msg || msg.role !== "tool") return "";
  return extractMessageText(msg);
}

/**
 * 格式化时间差为可读字符串
 * @param {number} ms - 毫秒数
 * @returns {string}
 */
export function formatDuration(ms) {
  if (ms < 60000) return "刚刚";
  if (ms < 3600000) return `${Math.round(ms / 60000)} 分钟前`;
  if (ms < 86400000) return `${Math.round(ms / 3600000)} 小时前`;
  return `${Math.round(ms / 86400000)} 天前`;
}

/**
 * 获取今天的日期字符串 YYYY-MM-DD
 * @returns {string}
 */
export function todayStr() {
  return new Date().toISOString().split("T")[0];
}
