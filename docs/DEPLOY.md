# 部署指南

## 前提条件

- Node.js 24+
- OpenClaw Gateway 已安装
- 管理员权限（修改 ~/.openclaw/ 目录）

## 部署步骤

### 1. 复制插件文件

```bash
# 创建插件目录
mkdir -p ~/.openclaw/extensions/ome

# 复制文件
cp src/db.js ~/.openclaw/extensions/ome/
cp src/plugin.js ~/.openclaw/extensions/ome/
cp config/openclaw.plugin.json ~/.openclaw/extensions/ome/
```

### 2. 启用插件

编辑 `~/.openclaw/openclaw.json`：

```json
{
  "plugins": {
    "entries": {
      "ome": {
        "enabled": true
      }
    }
  }
}
```

### 3. 安装技能（可选）

```bash
mkdir -p ~/.openclaw/skills/ome-recall
cp skill/SKILL.md ~/.openclaw/skills/ome-recall/
```

### 4. 重启 Gateway

```bash
# Restart the Gateway
# Linux/Mac:
pkill -f "openclaw" && openclaw start
# Windows:
# Stop the existing gateway process, then restart
```

### 5. 验证部署

查看启动日志应包含：
```
[OME] Database initialized at ~/.openclaw/ome/ome.db
[OME] Phase 1 plugin registered successfully
```

## 回滚

如需禁用：

```json
{
  "plugins": {
    "entries": {
      "ome": {
        "enabled": false
      }
    }
  }
}
```

重启 Gateway 即可。

## 数据库位置

- **主库**: `~/.openclaw/ome/ome.db`
- **WAL 文件**: `~/.openclaw/ome/ome.db-wal`
- **SHM 文件**: `~/.openclaw/ome/ome.db-shm`

如需备份，复制这三个文件。

## 测试

1. 向任意 agent 发送消息
2. 发送 `/new` 重置会话
3. 再次发送消息 —— 应看到 `[OME 记忆恢复]` 前缀

## 故障排查

### 插件未加载
- 检查 `openclaw.json` 语法
- 检查 `~/.openclaw/extensions/ome/` 目录存在
- 查看 Gateway 启动日志

### 数据库错误
- 确保 `~/.openclaw/ome/` 目录可写
- 删除损坏的数据库：`rm ~/.openclaw/ome/ome.db*`

### Context 未注入
- 首次部署需至少一次 `/new` 才能产生 checkpoint
- 检查日志中 `[OME] Injecting prependContext`
