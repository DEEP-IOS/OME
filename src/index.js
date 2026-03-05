/**
 * OME — OpenClaw Memory Engine (重构版)
 * 
 * Phase 1: Cross-session memory persistence
 * - 模块化架构
 * - 修复 agent ID 识别 Bug
 * - 配置化（无硬编码魔数）
 * - 严格的错误处理
 */

import { initDb, closeDb } from "./db.js";
import { mergeConfig } from "./config.js";
import { Logger } from "./utils/logger.js";

// Hook 处理器
import { handleBeforeAgentStart } from "./hooks/before-agent-start.js";
import { handleAgentEnd } from "./hooks/agent-end.js";
import { handleAfterToolCall } from "./hooks/after-tool-call.js";
import { handleBeforeReset } from "./hooks/before-reset.js";
import { handleGatewayStop } from "./hooks/gateway-stop.js";

/**
 * OME Plugin 主入口
 */
export default {
  id: "ome",
  name: "OpenClaw Memory Engine",
  version: "1.1.0", // 重构版本
  description: "Persistent memory system for AI agents (refactored)",

  register(api) {
    // 合并配置
    const config = mergeConfig(api.pluginConfig);
    const logger = new Logger(api.logger, config);

    // 初始化数据库
    try {
      initDb(config.dbPath);
      logger.info(`数据库初始化成功: ${config.dbPath}`);
    } catch (err) {
      logger.error(`数据库初始化失败: ${err.message}`);
      logger.error("OME 插件加载失败，Gateway 将继续运行但无记忆功能");
      return; // 不注册 hooks
    }

    // 注册 hooks
    // 优先级：中等（50），让其他插件先执行
    api.on("before_agent_start", 
      async (event, ctx) => handleBeforeAgentStart(event, ctx, config, logger),
      { priority: 50 }
    );

    api.on("agent_end",
      async (event, ctx) => handleAgentEnd(event, ctx, config, logger)
      // void hook，无优先级
    );

    api.on("after_tool_call",
      async (event, ctx) => handleAfterToolCall(event, ctx, config, logger)
    );

    api.on("before_reset",
      async (event, ctx) => handleBeforeReset(event, ctx, config, logger)
    );

    api.on("gateway_stop",
      async (event, ctx) => handleGatewayStop(event, ctx, config, logger)
    );

    logger.info("OME Phase 1 (refactored) 已注册所有 hooks");
  }
};

// 优雅处理未捕获的异常
process.on("uncaughtException", (err) => {
  console.error("[OME] 未捕获的异常:", err);
  try {
    closeDb();
  } catch {}
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("[OME] 未处理的 Promise 拒绝:", reason);
});
