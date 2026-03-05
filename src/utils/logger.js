/**
 * 日志封装
 * 提供统一的日志接口，避免直接依赖 api.logger
 */

export class Logger {
  constructor(apiLogger, config) {
    this.logger = apiLogger;
    this.level = config.logLevel;
    this.prefix = "[OME]";
    
    this.levels = {
      debug: 0,
      info: 1,
      warn: 2,
      error: 3,
    };
  }
  
  _shouldLog(level) {
    return this.levels[level] >= this.levels[this.level];
  }
  
  _log(level, message, ...args) {
    if (!this._shouldLog(level)) return;
    
    const fullMessage = `${this.prefix} ${message}`;
    
    // 优先使用 api.logger 的方法
    if (this.logger?.[level]) {
      this.logger[level](fullMessage, ...args);
    } else if (this.logger?.log) {
      this.logger.log(`[${level.toUpperCase()}] ${fullMessage}`, ...args);
    } else {
      // Fallback 到 console
      console[level](fullMessage, ...args);
    }
  }
  
  debug(message, ...args) {
    this._log("debug", message, ...args);
  }
  
  info(message, ...args) {
    this._log("info", message, ...args);
  }
  
  warn(message, ...args) {
    this._log("warn", message, ...args);
  }
  
  error(message, ...args) {
    this._log("error", message, ...args);
  }
}

/**
 * 创建一个静默 logger（用于测试）
 * @returns {Logger}
 */
export function createSilentLogger() {
  return new Logger({}, { logLevel: "error" });
}
