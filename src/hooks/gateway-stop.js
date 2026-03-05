/**
 * gateway_stop Hook 处理器
 * 优雅关闭，flush 所有状态
 */

import { closeDb } from "../db.js";
import { forEachAgentState } from "../services/agent-state-service.js";
import { persistCheckpoint } from "../services/checkpoint-service.js";

/**
 * 处理 gateway_stop 事件
 * @param {object} event - { reason }
 * @param {object} ctx
 * @param {object} config
 * @param {object} logger
 */
export async function handleGatewayStop(event, ctx, config, logger) {
  try {
    logger.info(`Gateway 正在关闭，开始 flush 状态... (reason: ${event.reason})`);
    
    // 为所有活跃的 agent 保存最终 checkpoint
    let savedCount = 0;
    forEachAgentState((agentId, state) => {
      if (state.turnCount > 0) {
        try {
          persistCheckpoint(
            agentId,
            state.sessionId || "unknown",
            "gateway_stop",
            state,
            null,
            null,
            config
          );
          savedCount++;
          logger.debug(`Shutdown checkpoint: agent=${agentId}`);
        } catch (err) {
          logger.error(`保存 agent ${agentId} checkpoint 失败: ${err.message}`);
        }
      }
    });
    
    logger.info(`已保存 ${savedCount} 个 agent 的 checkpoint`);
    
  } catch (err) {
    logger.error(`Gateway stop flush 失败: ${err.message}`);
  } finally {
    // 确保数据库关闭
    try {
      closeDb();
      logger.info("数据库已安全关闭");
    } catch (closeErr) {
      logger.error(`数据库关闭失败: ${closeErr.message}`);
    }
  }
}
