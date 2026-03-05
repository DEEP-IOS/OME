# 架构说明

## 整体架构

```
┌─────────────────────────────────────────────┐
│              OpenClaw Gateway               │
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
         │ before_agent_start  │ → prependContext 注入
         │ agent_end           │ → checkpoint 保存
         │ after_tool_call     │ → 工具调用追踪
         │ before_reset        │ → 会话结束前保存
         │ gateway_stop        │ → flush + 关闭
         └──────────┬──────────┘
                    │
         ┌──────────┴──────────┐
         │   SQLite (WAL)      │
         │   ~/.openclaw/ome/  │
         └─────────────────────┘
```

## 核心组件

### 1. Database Module (db.js)

**职责**: SQLite 封装，所有持久化操作

**核心表**:
- `memories`: 记忆存储（D0-D6 层级）
- `checkpoints`: 双轨快照
- `daily_summaries`: 日报摘要
- `events`: Memory Bus 事件流
- `tasks`: 协作任务（Phase 2）
- `event_cursors`: 事件消费游标

**模式**: WAL（Write-Ahead Logging）
- 读写并发安全
- 1-5ms 写入延迟
- 崩溃恢复可靠

### 2. Plugin Module (plugin.js)

**职责**: OpenClaw 插件生命周期管理

**Hook 注册**:

| Hook | 优先级 | 功能 |
|------|--------|------|
| `before_agent_start` | 50 | 注入记忆恢复上下文 |
| `agent_end` | - | 保存 checkpoint |
| `after_tool_call` | - | 追踪工具调用 |
| `before_reset` | - | 会话结束前最终保存 |
| `gateway_stop` | - | 优雅关闭 |

**State Management**:
- `Map<agentId, AgentState>` 内存状态
- 跨 hook 保持状态
- Gateway 重启后重建

### 3. Checkpoint System

**双轨设计**:

**Mechanical（机械部分）**:
- 最近 3 轮对话（用户+助手）
- 最近 5 次工具调用
- 已修改文件列表
- 用户最后一句话
- 轮次计数

**Summary（摘要部分）**:
- `current_goal`: 当前目标
- `progress_summary`: 进度摘要
- `immediate_next`: 下一步
- `key_findings`: 关键发现

**注入策略**:
- 新 session 第一次消息时注入
- Gateway 重启后首次对话注入
- 优先使用 summary，降级使用 mechanical

### 4. Scope 层级

```
/global                    # 全局共享
/task/{task_id}           # 协作任务（Phase 2）
/agent/{agent_id}         # Agent 私有
/session/{agent_id}/{sid} # 会话临时
```

**Phase 1 实现**:
- `/agent/{id}`: 自动读写
- `/global`: 手动写入（`--global` 标志）

### 5. Memory 层级

| 层 | 大小 | 保留期 | 用途 |
|----|------|--------|------|
| D0 | ~50 tokens | 永久 | 主题标签 |
| D1 | ~200 tokens | 永久 | 一句话要点 |
| D2 | ~500 tokens | 永久 | 结构化大纲 |
| D5 | ~3000 tokens | 7天 | 交互摘要 |
| D6 | 不限 | 7天 | 原始对话 |

**Phase 1 写入**:
- `agent_end` → D6
- `before_reset` → D5

## 数据流

### Checkpoint 保存

```
agent_end hook 触发
        │
        ▼
┌───────────────┐
│ 构建 Mechanical │ ← messages[] 提取
│  - 最近对话      │
│  - 工具调用      │
│  - 修改文件      │
└───────────────┘
        │
        ▼
INSERT INTO checkpoints
        │
        ▼
  写入成功
```

### Context 注入

```
before_agent_start hook 触发
        │
        ▼
┌──────────────────┐
│ 新 session？      │ ──No──▶ 不注入
└──────────────────┘
        │Yes
        ▼
SELECT * FROM checkpoints
WHERE agent_id = ?
ORDER BY created_at DESC
LIMIT 1
        │
        ▼
┌──────────────────┐
│ 构建 prependContext│
│  [OME 记忆恢复]   │
│  目标：xxx       │
│  进度：xxx       │
└──────────────────┘
        │
        ▼
return { prependContext }
```

## 错误处理

**数据库错误**:
- 初始化失败 → 插件注册失败，不影响 Gateway 启动
- 写入失败 → 日志警告，继续运行

**Hook 错误**:
- 每个 hook 包裹 try/catch
- 错误记录但不传播
- 不影响其他 hook 执行

## 性能

| 操作 | 延迟 | 说明 |
|------|------|------|
| Checkpoint 写入 | 1-5ms | WAL mode |
| Context 读取 | <1ms | 索引命中 |
| 内存状态访问 | O(1) | Map 查找 |
| DB 关闭 | <10ms | 同步 flush |

## 限制

- **单机部署**: SQLite 不支持多机共享
- **内存状态**: Gateway 重启后重建
- **文件监控**: 依赖工具名启发式，非精确监控
- **Agent 识别**: `after_tool_call` 可能识别错误 agent（待优化）
