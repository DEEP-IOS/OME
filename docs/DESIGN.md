# OME — OpenClaw Memory Engine

**版本**: 1.0.0
**日期**: 2026-03-05
**状态**: 设计定稿，待实现

---

## 1. OME 是什么

OME 是 OpenClaw 的持久化记忆引擎。解决三个问题：

1. **跨 session 记忆丢失** — `/new` 重置会话后，之前的工作进度全部消失
2. **多 agent 协作无共享记忆** — 多个 agent 各干各的，无法共享发现和进度
3. **按日期回溯困难** — 用户说"上周三做了什么"时，agent 无法快速定位

不解决的问题（OpenClaw 已自动处理）：
- ~~Model fallback 时上下文丢失~~ — OpenClaw 的 `runWithModelFallback()` 自动将同一 session file 传给新 provider，上下文天然保持

---

## 2. 技术基础（已验证）

| 依赖 | 状态 | 说明 |
|------|------|------|
| `node:sqlite` (DatabaseSync) | 内置可用 | Node.js 24+ |
| `before_agent_start` plugin hook | 可用 | 可返回 `prependContext` 注入上下文（不受 bootstrap 24000 字符限制） |
| `agent_end` plugin hook | 可用 | agent run 结束后触发，拿到 messages/success/error |
| `after_tool_call` plugin hook | 可用 | 工具调用后触发，拿到 toolName/result |
| `before_reset` plugin hook | 可用 | 会话重置前触发，可保存记忆 |
| `command:new` internal hook | 可用 | 新会话开始时触发 |
| `gateway_stop` plugin hook | 可用 | Gateway 关闭时 flush 数据 |

**不可用的**（设计中已排除）：
- ~~`agent:response`（每轮响应）~~ — 不存在
- ~~`agent:model_switch`~~ — 不存在
- ~~`memory/*.md` 自动注入 system prompt~~ — 不会，只有 `MEMORY.md` 被注入

---

## 3. 架构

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
        │ Plugin:             │
        │  before_agent_start │ → 注入 prependContext
        │  agent_end          │ → 保存 checkpoint
        │  after_tool_call    │ → 关键动作 checkpoint
        │  before_reset       │ → 会话结束保存
        │  gateway_stop       │ → flush
        │                     │
        │ Internal Hook:      │
        │  command:new        │ → 新会话处理
        └──────────┬──────────┘
                   │
        ┌──────────┴──────────┐
        │   SQLite (WAL mode) │
        │   ome.db            │
        └─────────────────────┘
```

**实现形态**：OME 同时是一个 OpenClaw **Plugin**（处理 agent 生命周期 hook）和一个 **Internal Hook**（处理 command 事件）。

---

## 4. 记忆层级（5 层）

| 层 | 名称 | 内容 | 大小 | 保留期 |
|----|------|------|------|--------|
| D0 | Theme | 主题标签 | ~50 tokens | 永久 |
| D1 | Gist | 一句话要点 | ~200 tokens | 永久 |
| D2 | Outline | 结构化大纲 | ~500 tokens | 永久 |
| D5 | Exchanges | 交互摘要 | ~3000 tokens | 7 天 |
| D6 | Raw | 原始对话 | 不限 | 7 天 |

整合路径：`D6 → D5 → D2 → D1 → D0`（后台异步，由 Consolidator 执行）

---

## 5. Scope 层级（4 层）

```
/global                    全局共享（用户偏好、通用知识）
/task/{task_id}            协作任务共享（目标、进度、发现）
/agent/{agent_id}          agent 私有
/session/{agent_id}/{sid}  会话临时
```

**可见性规则**：agent 看到 `/global` + 自己参与的 `/task` + 自己的 `/agent` + 当前 `/session`。不能看其他 agent 的 `/agent` scope。

**读写规则**：

| Scope | 写入方式 | 冲突策略 |
|-------|---------|---------|
| `/global` | append-only | 无冲突 |
| `/task/{id}` | 参与者 append；task-owner 可编辑 objective/decisions | 乐观锁 |
| `/agent/{id}` | 仅本 agent | 无冲突 |
| `/session` | 仅本 agent | 无冲突 |

**层级与 Scope 交叉**：

```
              D0  D1  D2  D5  D6
/global        ✓   ✓   ✓   -   -
/task/{id}     ✓   ✓   ✓   ✓   -
/agent/{id}    ✓   ✓   ✓   ✓   ✓
/session       -   -   -   ✓   ✓
```

---

## 6. Checkpoint（双轨快照）

每个 checkpoint 包含两部分：

**Mechanical（机械部分，不依赖 LLM，始终可用）**：
- 最近 3 轮 user+assistant 消息（每条截断 500 字符）
- 最近 5 次工具调用（名称+参数+结果摘要）
- 已修改的文件列表
- 用户最后说的话
- 轮次计数

**Summary（摘要部分，LLM 可用时异步更新）**：
- current_goal — 当前最终目标
- progress_summary — 进度摘要
- immediate_next — 下一步
- key_findings — 关键发现

### 触发时机

| 触发 | 条件 | 来源 hook |
|------|------|----------|
| agent_end | 每次 agent run 结束后 | `agent_end` plugin |
| tool_success | 文件修改等关键工具调用后 | `after_tool_call` plugin |
| session_end | 会话重置前 | `before_reset` plugin |
| shutdown | Gateway 关闭时 | `gateway_stop` plugin |

### 上下文注入

新 session 开始时，OME 通过 `before_agent_start` hook 返回 `prependContext`：

```
优先用 summary（如果存在且新鲜）:
  "[上次会话摘要]
   目标：{current_goal}
   进度：{progress_summary}
   下一步：{immediate_next}
   关键发现：{key_findings}"

降级到 mechanical:
  "[上次会话记录]
   最近对话：{recent_messages}
   最近工具调用：{tool_calls}
   用户最后说的：{last_user_message}"
```

---

## 7. 共享记忆池（Task Memory）

### 数据结构

```typescript
interface TaskMemory {
  task_id: string;
  created_by: string;             // task-owner
  participants: string[];
  objective: string;              // task-owner 编辑
  status: 'active' | 'completed';
  progress: ProgressEntry[];      // 各 agent append
  findings: FindingEntry[];       // 各 agent append
  decisions: DecisionEntry[];     // task-owner 记录
}
```

### Memory Bus

基于 SQLite `events` 表 + 轮询。事件类型：
- `TASK_CREATED` / `TASK_UPDATED` / `FINDING_SHARED` / `DECISION_MADE`

每个 agent 维护 `event_cursors` 中的 `last_event_id`。两阶段确认：拉取 → 处理 → 更新 cursor。事件处理幂等。

### Task Owner 降级

task-owner 连续 3 次 heartbeat 未响应 → 按 participants 顺序自动选代理 acting_owner → 原 owner 恢复后重新接管。

---

## 8. 日期索引与日报摘要

### 三层日期检索

```
用户："上周三做了什么？" → Agent 转换为 2026-02-26

第 1 层（默认）：日报摘要（~200 tokens）
  SELECT summary, topics FROM daily_summaries WHERE date = '2026-02-26'

第 2 层（--detail）：当日 D1/D2 条目（~500-1000 tokens）
  SELECT content FROM memories WHERE date = '2026-02-26' AND layer IN ('D1','D2')

第 3 层（追问细节）：当日 D5 交互摘要（~3000 tokens）
  SELECT content FROM memories WHERE date = '2026-02-26' AND layer = 'D5'
```

### 日报自动生成

每天第一次 `agent_end` 时，为前一天生成日报（如果没有的话）。机械拼接，零 LLM 消耗：
- topics = 当日所有 D0 标签去重
- summary = 当日所有 D1 gist 按时间拼接
- stats = {memory_count, checkpoint_count, task_count}

`agent_id = '_all'` 为全局汇总，具体 agent ID 为各 agent 专属日报。

---

## 9. 数据模型（SQLite）

```sql
CREATE TABLE memories (
  id          TEXT PRIMARY KEY,
  scope       TEXT NOT NULL,
  layer       TEXT NOT NULL,          -- 'D0','D1','D2','D5','D6'
  agent_id    TEXT NOT NULL,
  content     TEXT NOT NULL,
  importance  REAL DEFAULT 0.5,
  tags        TEXT,                   -- JSON array
  date        TEXT NOT NULL,          -- 'YYYY-MM-DD'
  version     INTEGER DEFAULT 1,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  expires_at  INTEGER
);
CREATE INDEX idx_mem_scope ON memories(scope, layer);
CREATE INDEX idx_mem_date ON memories(date);
CREATE INDEX idx_mem_date_agent ON memories(date, agent_id);

CREATE TABLE daily_summaries (
  date        TEXT NOT NULL,
  agent_id    TEXT NOT NULL,           -- '_all' = 全局汇总
  summary     TEXT NOT NULL,
  topics      TEXT,                    -- JSON array
  stats       TEXT,                    -- JSON
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (date, agent_id)
);

CREATE TABLE checkpoints (
  id          TEXT PRIMARY KEY,
  agent_id    TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  trigger     TEXT NOT NULL,
  mechanical  TEXT NOT NULL,           -- JSON: mechanical snapshot
  summary     TEXT,                    -- JSON: LLM summary (nullable)
  created_at  INTEGER NOT NULL
);
CREATE INDEX idx_cp_agent ON checkpoints(agent_id, created_at DESC);

CREATE TABLE events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  type        TEXT NOT NULL,
  source_agent TEXT NOT NULL,
  scope       TEXT NOT NULL,
  payload     TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE tasks (
  task_id     TEXT PRIMARY KEY,
  created_by  TEXT NOT NULL,
  owner       TEXT NOT NULL,
  acting_owner TEXT,
  participants TEXT NOT NULL,          -- JSON array
  objective   TEXT NOT NULL,
  status      TEXT DEFAULT 'active',
  data        TEXT NOT NULL,           -- JSON: full TaskMemory
  version     INTEGER DEFAULT 1,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE event_cursors (
  agent_id    TEXT PRIMARY KEY,
  last_event_id INTEGER DEFAULT 0
);
```

**数据库位置**：`~/.openclaw/ome/ome.db`（SQLite WAL mode）

---

## 10. Skill 指令（ome-recall）

```
skills/ome-recall/SKILL.md

## 记忆查询
ome recall <query>                        语义关键词搜索
ome recall date YYYY-MM-DD                日报摘要（默认第 1 层）
ome recall date YYYY-MM-DD --detail       日报 + 当日 D1/D2 条目
ome recall date-range YYYY-MM-DD YYYY-MM-DD  日期范围内每天摘要
ome recall date YYYY-MM-DD --agent D1     某 agent 在该日的专属日报

## 记忆写入
ome remember <content>                    写入到 /agent/{自己} scope
ome remember --global <content>           写入到 /global scope

## 协作任务
ome task create <objective>               创建协作任务
ome task update <task_id> <progress>      追加进度
ome task finding <task_id> <content>      共享发现
ome task complete <task_id>               标记完成

## 手动存档
ome checkpoint                            手动触发 checkpoint
```

---

## 11. 写时整合（Consolidator）

```
新记忆写入
    │
    ▼
D6 (raw) + D5 (exchange summary)       ← 实时写入
    │
    ▼
后台异步整合：
  D5 → D2 (outline)                    ← 每次 agent_end
  D2 → D1 (gist)                       ← 里程碑时
  D1 → D0 (theme)                      ← 新任务时
```

同时为前一天生成 `daily_summaries`（如果还没有的话）。

---

## 12. 故障防护

| 风险 | 方案 |
|------|------|
| LLM 不可用时 checkpoint 为空 | 双轨 Checkpoint：mechanical 部分始终可用 |
| Gateway 崩溃数据丢失 | SQLite 同步写入（WAL mode，1-5ms），`gateway_stop` flush |
| Task owner 全挂 | 自动降级 acting_owner |
| Event cursor 与处理不原子 | 两阶段确认 + 幂等事件处理 |

**接受的风险**：磁盘物理损坏（缓解：定期备份 ome.db）。

---

## 13. 与现有系统的关系

| 现有系统 | 处理方式 |
|---------|---------|
| `memory-enhancement` (L0/L1/L2) | Phase 1 共存，Phase 2 OME 逐步接管 |
| `memory-iteration` (extractor) | 成为 Consolidator 的输入源之一 |
| `session-memory` hook | 继续运行，OME 从其输出的 md 文件提取数据 |
| `MEMORY.md` | 继续存在，OME 定期同步 D1 层内容到其中 |
| `memory/YYYY-MM-DD.md` daily notes | 继续存在作为人类可读备份，与 daily_summaries 互补 |

---

## 14. 实现路线图

### Phase 1 — 跨 Session 记忆持久化（~8-10h）

解决最痛点：`/new` 后工作进度不丢失。

- [ ] SQLite 数据库初始化（`node:sqlite` DatabaseSync, WAL mode）
- [ ] OME Plugin 注册（`before_agent_start`, `agent_end`, `after_tool_call`, `before_reset`, `gateway_stop`）
- [ ] OME Internal Hook 注册（`command:new`）
- [ ] Memories CRUD（write/read by scope+layer+date）
- [ ] 双轨 Checkpoint（mechanical 从 agent_end 的 messages 提取 + summary 异步）
- [ ] `before_agent_start` → 从最新 checkpoint 生成 prependContext 注入
- [ ] Per-agent scope 隔离

**验证**：`/new` 重置后，新会话的 prependContext 出现上次工作摘要。

### Phase 2 — 多 Agent 共享记忆（~6-8h）

Phase 1 验证通过后。

- [ ] Task Memory CRUD
- [ ] Memory Bus（events + 轮询 + 两阶段 cursor）
- [ ] Scope 可见性过滤
- [ ] Task Owner 降级
- [ ] ome-recall SKILL.md

**验证**：main 创建任务，D1 append finding，main 的 prependContext 中出现 D1 的发现。

### Phase 3 — 写时整合 + 日报（~4-6h）

Phase 2 验证通过后。

- [ ] D6→D5→D2→D1→D0 整合链
- [ ] 日报自动生成（daily_summaries）
- [ ] 三层日期检索
- [ ] 记忆过期清理（D5/D6 保留 7 天）
- [ ] MEMORY.md 自动同步

**验证**：用户问"昨天做了什么"，agent 秒回准确日报。

**总计：~18-24h，分 3 阶段，每阶段验证后再继续。**

---

## 15. 设计决策

| 决策 | 理由 |
|------|------|
| SQLite 单库 | 单机零依赖，WAL 并发够用 |
| `before_agent_start` prependContext 注入 | 不受 bootstrap 白名单和 24000 字符限制 |
| Plugin + Internal Hook 双轨 | 需要两个 hook 系统的不同事件 |
| 不做 model switch handoff | OpenClaw fallback 自动重放 session，不需要 |
| 砍掉 D3/D4 层 | 过度细分，D5→D2 直接压缩够用 |
| 砍掉 embedding 向量搜索 | 记忆量小，date 索引 + 全文搜索够用 |
| 砍掉自动去重/合并 | 消耗 token，容易误合并 |
| 日报机械生成 | 零 LLM 消耗，效果不好再升级 |
| 双轨 Checkpoint | LLM 挂了也有 mechanical 保底 |

---

## 16. 待验证风险

1. **跨协议 fallback**（Provider A → Provider B）— 消息格式是否自动转换？如果不转换可能需要统一协议。
2. **prependContext 的实际效果** — 新 provider 是否真的会利用注入的上下文继续工作？需要实测。
3. **agent 对 ome-recall 指令的遵循度** — 不同 LLM Provider 对 SKILL.md 指令的执行质量可能不同。

---

## 参考

| 来源 | 借鉴点 |
|------|--------|
| Letta Memory Block | 共享 block、owner 模式、append-only |
| CrewAI Unified Memory | Scope 层级树 |
| LangGraph Persistence | Checkpointer vs Store 双层架构 |
| CaveAgent (arXiv:2601.01569) | 状态外部持久化 |
| SPL (arXiv:2602.21257) | Token 预算管理 |

---

*迭代历史归档：`DESIGN-v0.10-archive.md`*
