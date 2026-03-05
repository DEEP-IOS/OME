# OME — OpenClaw Memory Engine

[English](README.md)

**AI 智能体持久化记忆插件**

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Node.js 24+](https://img.shields.io/badge/node-24+-blue.svg)](https://nodejs.org/)

每次 AI 智能体会话都从零开始。重置后上下文丢失，用户不得不反复重复自己说过的话。OME 通过提供一个零依赖的持久化记忆层作为 OpenClaw 插件，让智能体能够跨会话记忆、学习和延续工作。

## 特性

- **跨会话持久化** — 通过自动保存检查点，在 `/new` 重置后保留记忆
- **双轨检查点** — 机械快照（始终可用）+ LLM 摘要（可用时使用）
- **Agent 级隔离** — 每个智能体维护独立的私有记忆空间
- **5 级记忆层次** — D0（主题）→ D1（要点）→ D2（大纲）→ D5（交互摘要）→ D6（原始记录）
- **4 级作用域** — 全局、任务、智能体、会话四层作用域
- **自动上下文注入** — 新会话启动时自动恢复上次会话的上下文
- **零依赖** — 仅使用 Node.js 24+ 内置模块（`node:sqlite`）
- **SQLite WAL 存储** — 并发安全，1-5ms 写入延迟
- **完全可配置** — 所有参数均可由用户覆盖，无硬编码值

## 环境要求

- Node.js >= 24.0.0（使用内置 `node:sqlite`）
- OpenClaw >= 2026.2.0（对等依赖）

## 安装

### 方式一：复制到扩展目录

```bash
# 创建插件目录
mkdir -p ~/.openclaw/extensions/ome

# 复制插件源码和配置
cp -r src/ ~/.openclaw/extensions/ome/src/
cp -r config/ ~/.openclaw/extensions/ome/config/

# 在 openclaw.json 中启用插件
cat <<'EOF' >> ~/.openclaw/openclaw.json
{
  "plugins": {
    "entries": {
      "ome": {
        "enabled": true
      }
    }
  }
}
EOF
```

### 方式二：Git Clone

```bash
# 克隆仓库
git clone https://github.com/user/ome.git ~/.openclaw/extensions/ome

# 或从开发目录创建符号链接
ln -s /path/to/ome ~/.openclaw/extensions/ome
```

完成以上任一方式后，重启 OpenClaw Gateway 即可。

## 配置说明

OME 采用分层配置机制。内置默认值可通过 `~/.openclaw/openclaw.json` 覆盖：

```json
{
  "plugins": {
    "entries": {
      "ome": {
        "enabled": true,
        "config": {
          "dbPath": "~/.openclaw/ome/ome.db",
          "maxPrependChars": 4000,
          "maxMsgChars": 500,
          "maxRecentMsgs": 3,
          "maxRecentTools": 5,
          "logLevel": "info"
        }
      }
    }
  }
}
```

| 参数 | 默认值 | 说明 |
|------|--------|------|
| `dbPath` | `~/.openclaw/ome/ome.db` | SQLite 数据库文件路径 |
| `maxPrependChars` | `4000` | 注入上下文的字符预算 |
| `maxMsgChars` | `500` | 检查点中每条消息的最大字符数 |
| `maxRecentMsgs` | `3` | 保留的最近对话轮次数 |
| `maxRecentTools` | `5` | 保留的最近工具调用次数 |
| `maxModifiedFiles` | `20` | 追踪的已修改文件数量 |
| `logLevel` | `"info"` | 日志级别：`debug`、`info`、`warn`、`error` |

## 架构

```
┌─────────────────────────────────────────────┐
│              OpenClaw Gateway                │
└──────────────────┬──────────────────────────┘
                   │
     ┌─────────────┼─────────────┐
     │             │             │
┌────┴───┐   ┌────┴───┐   ┌────┴───┐
│  Main  │   │Agent-A │   │Agent-B │
└────┬───┘   └────┬───┘   └────┬───┘
     │             │             │
     └─────────────┼─────────────┘
                   │
        ┌──────────┴──────────┐
        │     OME Engine      │
        ├─────────────────────┤
        │ before_agent_start  │ → 注入上下文
        │ agent_end           │ → 保存检查点
        │ after_tool_call     │ → 追踪工具调用
        │ before_reset        │ → 重置前保存
        │ gateway_stop        │ → 刷写并关闭
        └──────────┬──────────┘
                   │
        ┌──────────┴──────────┐
        │   SQLite (WAL)      │
        │   ~/.openclaw/ome/  │
        └─────────────────────┘
```

每个智能体连接到共享的 OME 引擎，所有记忆和检查点持久化到一个 SQLite 数据库中，使用 WAL 模式保证并发安全。

## 工作原理

### 检查点生命周期

| Hook | 触发时机 | 执行动作 |
|------|---------|---------|
| `before_agent_start` | 检测到新会话 | 通过 `prependContext` 注入上次会话上下文 |
| `agent_end` | 每次智能体运行完成 | 保存双轨检查点 + 写入 D6 原始记忆 |
| `after_tool_call` | 文件修改类工具调用 | 追踪工具调用；文件修改时额外保存检查点 |
| `before_reset` | `/new` 或会话重置 | 保存最终检查点 + 写入 D5 会话摘要 |
| `gateway_stop` | Gateway 关闭 | 刷写所有活跃智能体状态，关闭数据库 |

### 记忆层次

| 层级 | 内容 | 大小 | 保留期 |
|------|------|------|--------|
| D0 | 主题标签 | ~50 tokens | 永久 |
| D1 | 一句话要点 | ~200 tokens | 永久 |
| D2 | 结构化大纲 | ~500 tokens | 永久 |
| D5 | 交互摘要 | ~3000 tokens | 7 天 |
| D6 | 原始对话 | 不限 | 7 天 |

整合路径：`D6 → D5 → D2 → D1 → D0`（异步执行，Phase 3 由 Consolidator 处理）。

### 作用域层次

```
/global                    — 所有智能体共享（用户偏好、通用知识）
/task/{task_id}            — 协作任务内共享（目标、进度、发现）
/agent/{agent_id}          — 单个智能体私有
/session/{agent_id}/{sid}  — 临时，限定在单次会话内
```

可见性规则：智能体可见 `/global` + 自己参与的 `/task` 作用域 + 自己的 `/agent` 作用域 + 当前 `/session`。

### 上下文注入格式

新会话启动时，OME 通过 `prependContext` 注入以下内容：

```
[OME 记忆恢复 — 上次活动: 15 分钟前]
目标: <current_goal>
进度: <progress_summary>
下一步: <immediate_next>
关键发现: <key_findings>

用户最后说: "<last_user_message>"
最近对话:
  用户: ...
  助手: ...
最近工具调用:
  - edit({"filePath": "..."}) → 成功
已修改文件: src/index.js, src/config.js
```

如果存在 LLM 摘要，优先使用。否则降级到机械检查点（最近对话、工具调用、已修改文件）。

## 项目结构

```
ome/
├── config/
│   └── openclaw.plugin.json      # 插件清单和配置 Schema
├── docs/
│   ├── ARCHITECTURE.md            # 详细架构文档
│   ├── DEPLOY.md                  # 部署指南
│   └── DESIGN.md                  # 完整设计规范
├── src/
│   ├── index.js                   # 插件入口和 Hook 注册
│   ├── config.js                  # 配置默认值和合并逻辑
│   ├── db.js                      # SQLite 数据库模块（Schema、CRUD）
│   ├── hooks/
│   │   ├── before-agent-start.js  # 新会话时注入上下文
│   │   ├── agent-end.js           # 智能体完成时保存检查点 + D6 记忆
│   │   ├── after-tool-call.js     # 工具调用追踪 + 文件修改检查点
│   │   ├── before-reset.js        # 重置前保存最终检查点 + D5 摘要
│   │   └── gateway-stop.js        # 优雅关闭和数据库关闭
│   ├── services/
│   │   ├── agent-state-service.js # 内存中的智能体状态管理
│   │   ├── checkpoint-service.js  # 双轨检查点构建器
│   │   └── context-service.js     # prependContext 构建器
│   └── utils/
│       ├── agent-resolver.js      # Agent ID 解析策略
│       ├── logger.js              # 可配置的日志封装
│       └── message-utils.js       # 消息解析和文本提取
└── tests/
    └── unit.test.js               # 单元测试（Node.js 内置测试运行器）
```

## 运行测试

```bash
npm test
# 或
node --test tests/unit.test.js
```

测试使用 Node.js 内置测试运行器（`node:test`），无需任何外部测试依赖。

## 路线图

- **Phase 1**：跨会话记忆持久化 — **已完成**
- **Phase 2**：多智能体共享记忆（Task Memory + Memory Bus）— 设计完成
- **Phase 3**：记忆整合 + 日报生成 — 规划中

## 参考与致谢

本项目的设计参考了以下研究和项目：

- [Letta](https://github.com/letta-ai/letta) — 共享记忆块、所有者模型、仅追加模式
- [CrewAI](https://github.com/crewAIInc/crewAI) — 作用域层级树设计
- [LangGraph](https://github.com/langchain-ai/langgraph) — Checkpointer 与 Store 双层架构
- CaveAgent (arXiv:2601.01569) — 持久化智能体的状态外部化
- SPL (arXiv:2602.21257) — Token 预算管理策略

## 免责声明

本项目按原样提供，不保证持续维护、更新或支持。请自行判断使用。

## 许可证

MIT 许可证。详见 [LICENSE](LICENSE)。
