/**
 * OME 配置模块
 * 集中管理所有配置项，避免硬编码魔数
 */

import path from "node:path";
import os from "node:os";

// 默认配置
export const DEFAULT_CONFIG = {
  // 数据库路径
  dbPath: path.join(os.homedir(), ".openclaw", "ome", "ome.db"),
  
  // prependContext 预算（字符数）
  // 注意：不同模型 tokenization 不同，这里按字符保守估算
  maxPrependChars: 4000,
  
  // Checkpoint 内容限制
  maxMsgChars: 500,           // 单条消息截断长度
  maxRecentMsgs: 3,           // 保留最近几轮对话
  maxRecentTools: 5,          // 保留最近几次工具调用
  maxModifiedFiles: 20,       // 保留最近修改的文件数
  
  // 触发 checkpoint 的工具（启发式匹配）
  // 注意：这不够精确，应该从 params 中检测文件路径
  fileModifyTools: [
    "write", "edit", "create", 
    "write_file", "edit_file", "create_file",
    "str_replace_editor", "file_editor",
    // bash 不在这里，因为太宽泛，单独处理
  ],
  
  // 注入策略
  injection: {
    // 是否在新 session 时注入
    onNewSession: true,
    // 是否在 Gateway 重启后首次对话注入（如果 session 为空）
    onGatewayRestart: true,
    // 最少需要多少条用户消息才认为是"有历史"（避免 system prompt 干扰）
    minUserMessages: 1,
  },
  
  // 日志级别：'debug' | 'info' | 'warn' | 'error'
  logLevel: "info",
  
  // Agent ID 解析策略
  agentResolution: {
    // 优先使用 ctx.agentId
    preferCtxAgentId: true,
    // 从 sessionKey 提取的 fallback
    fallbackToSessionKey: true,
    // 最后 fallback 到 'main'
    defaultAgentId: "main",
  },
};

/**
 * 合并用户配置和默认配置
 * @param {object} userConfig - 来自 api.pluginConfig
 * @returns {object}
 */
export function mergeConfig(userConfig = {}) {
  return {
    ...DEFAULT_CONFIG,
    ...userConfig,
    // 深层合并嵌套对象
    injection: { ...DEFAULT_CONFIG.injection, ...(userConfig.injection || {}) },
    agentResolution: { ...DEFAULT_CONFIG.agentResolution, ...(userConfig.agentResolution || {}) },
  };
}

/**
 * 检测工具是否可能修改文件
 * @param {string} toolName
 * @param {object} params
 * @returns {boolean}
 */
export function isFileModifyingTool(toolName, params, config) {
  if (!toolName) return false;
  
  const name = toolName.toLowerCase();
  
  // 名单匹配
  if (config.fileModifyTools.some(t => name.includes(t.toLowerCase()))) {
    return true;
  }
  
  // bash 特殊处理：检查参数中是否有文件操作命令
  if (name === "bash" || name === "shell" || name === "exec") {
    const cmd = params?.command || params?.cmd || "";
    const fileOps = [">", ">>", "mv", "cp", "rm", "mkdir", "touch", "cat", "sed", "awk"];
    return fileOps.some(op => cmd.includes(op));
  }
  
  // 检查 params 中是否有文件路径相关字段
  const fileFields = ["filePath", "path", "file", "target", "destination", "source"];
  return fileFields.some(field => params?.[field] && typeof params[field] === "string");
}
