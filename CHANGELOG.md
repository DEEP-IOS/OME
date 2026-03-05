# Changelog / 更新日志

All notable changes to this project will be documented in this file.

## [1.1.0] - 2026-03-05

### Added / 新增
- Modular architecture: split monolithic file into 12 focused modules / 模块化架构：将单体文件拆分为 12 个专注模块
- Unit tests for core utilities (10 test cases) / 核心工具函数单元测试（10 个测试用例）
- Centralized configuration system with user-overridable parameters / 集中配置系统，支持用户自定义覆盖
- Comprehensive error logging with configurable log levels / 完善的错误日志记录，可配置日志级别
- Silent logger utility for testing / 测试用静默日志工具

### Fixed / 修复
- Agent ID resolution in `after_tool_call` hook (multi-strategy fallback) / `after_tool_call` hook 中的 Agent ID 识别（多策略回退）
- Context injection logic incorrectly counting system prompt messages / 上下文注入逻辑错误地计入系统提示消息

### Changed / 变更
- Entry point renamed from `plugin.js` to `index.js` / 入口文件从 `plugin.js` 重命名为 `index.js`
- All hardcoded values moved to configurable parameters / 所有硬编码值移至可配置参数

---

## [1.0.0] - 2026-03-05

### Added / 新增
- Cross-session memory persistence via plugin hooks / 通过插件 hooks 实现跨会话记忆持久化
- Dual-track checkpoint system (mechanical + LLM summary) / 双轨 checkpoint 系统（机械快照 + LLM 摘要）
- SQLite storage with WAL mode for concurrent-safe writes / SQLite 存储，WAL 模式确保并发写入安全
- 5-level memory hierarchy (D0-D6) / 五级记忆层级（D0-D6）
- 4-level scope system (global, task, agent, session) / 四级作用域系统（全局、任务、智能体、会话）
- Per-agent memory isolation / 每个智能体独立的记忆空间
- Automatic context injection on new sessions / 新会话时自动注入上下文
- In-memory agent state management across hooks / 跨 hooks 的内存状态管理
