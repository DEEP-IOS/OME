/**
 * OME Database Module
 * 
 * SQLite database initialization and CRUD operations using node:sqlite (DatabaseSync).
 * All operations are synchronous (WAL mode, 1-5ms per write).
 */

import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import path from "node:path";
import fs from "node:fs";

// ---------------------------------------------------------------------------
// Singleton
// ---------------------------------------------------------------------------

/** @type {DatabaseSync | null} */
let _db = null;

/**
 * Initialize the database. Idempotent — returns existing instance if already open.
 * @param {string} dbPath - Full path to ome.db
 * @returns {DatabaseSync}
 */
export function initDb(dbPath) {
  if (_db) return _db;

  // Ensure parent directory exists
  const dir = path.dirname(dbPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  _db = new DatabaseSync(dbPath);

  // WAL mode for concurrent reads + fast writes
  _db.exec("PRAGMA journal_mode = WAL");
  _db.exec("PRAGMA synchronous = NORMAL");
  _db.exec("PRAGMA busy_timeout = 5000");

  // Create tables
  _db.exec(SCHEMA);

  return _db;
}

/**
 * Get the current database instance. Throws if not initialized.
 * @returns {DatabaseSync}
 */
export function getDb() {
  if (!_db) throw new Error("OME database not initialized. Call initDb() first.");
  return _db;
}

/**
 * Close the database. Safe to call multiple times.
 */
export function closeDb() {
  if (_db) {
    try { _db.close(); } catch {}
    _db = null;
  }
}

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const SCHEMA = `
CREATE TABLE IF NOT EXISTS memories (
  id          TEXT PRIMARY KEY,
  scope       TEXT NOT NULL,
  layer       TEXT NOT NULL,
  agent_id    TEXT NOT NULL,
  content     TEXT NOT NULL,
  importance  REAL DEFAULT 0.5,
  tags        TEXT,
  date        TEXT NOT NULL,
  version     INTEGER DEFAULT 1,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  expires_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_mem_scope ON memories(scope, layer);
CREATE INDEX IF NOT EXISTS idx_mem_date ON memories(date);
CREATE INDEX IF NOT EXISTS idx_mem_date_agent ON memories(date, agent_id);

CREATE TABLE IF NOT EXISTS daily_summaries (
  date        TEXT NOT NULL,
  agent_id    TEXT NOT NULL,
  summary     TEXT NOT NULL,
  topics      TEXT,
  stats       TEXT,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (date, agent_id)
);

CREATE TABLE IF NOT EXISTS checkpoints (
  id          TEXT PRIMARY KEY,
  agent_id    TEXT NOT NULL,
  session_id  TEXT NOT NULL,
  trigger     TEXT NOT NULL,
  mechanical  TEXT NOT NULL,
  summary     TEXT,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cp_agent ON checkpoints(agent_id, created_at DESC);

CREATE TABLE IF NOT EXISTS events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  type        TEXT NOT NULL,
  source_agent TEXT NOT NULL,
  scope       TEXT NOT NULL,
  payload     TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  task_id     TEXT PRIMARY KEY,
  created_by  TEXT NOT NULL,
  owner       TEXT NOT NULL,
  acting_owner TEXT,
  participants TEXT NOT NULL,
  objective   TEXT NOT NULL,
  status      TEXT DEFAULT 'active',
  data        TEXT NOT NULL,
  version     INTEGER DEFAULT 1,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS event_cursors (
  agent_id    TEXT PRIMARY KEY,
  last_event_id INTEGER DEFAULT 0
);
`;

// ---------------------------------------------------------------------------
// Checkpoint CRUD
// ---------------------------------------------------------------------------

/**
 * Save a checkpoint.
 * @param {{
 *   agentId: string,
 *   sessionId: string,
 *   trigger: string,
 *   mechanical: object,
 *   summary?: object | null
 * }} params
 * @returns {string} checkpoint id
 */
export function saveCheckpoint({ agentId, sessionId, trigger, mechanical, summary }) {
  const db = getDb();
  const id = randomUUID();
  const now = Date.now();

  const stmt = db.prepare(`
    INSERT INTO checkpoints (id, agent_id, session_id, trigger, mechanical, summary, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  stmt.run(id, agentId, sessionId, trigger, JSON.stringify(mechanical), summary ? JSON.stringify(summary) : null, now);
  return id;
}

/**
 * Get the latest checkpoint for an agent.
 * @param {string} agentId
 * @returns {{ id: string, agent_id: string, session_id: string, trigger: string, mechanical: object, summary: object | null, created_at: number } | null}
 */
export function getLatestCheckpoint(agentId) {
  const db = getDb();
  const stmt = db.prepare(`
    SELECT * FROM checkpoints WHERE agent_id = ? ORDER BY created_at DESC LIMIT 1
  `);
  const row = stmt.get(agentId);
  if (!row) return null;
  return {
    ...row,
    mechanical: JSON.parse(row.mechanical),
    summary: row.summary ? JSON.parse(row.summary) : null,
  };
}

/**
 * Get recent checkpoints for an agent (for building richer context).
 * @param {string} agentId
 * @param {number} [limit=3]
 * @returns {Array}
 */
export function getRecentCheckpoints(agentId, limit = 3) {
  const db = getDb();
  const stmt = db.prepare(`
    SELECT * FROM checkpoints WHERE agent_id = ? ORDER BY created_at DESC LIMIT ?
  `);
  const rows = stmt.all(agentId, limit);
  return rows.map(row => ({
    ...row,
    mechanical: JSON.parse(row.mechanical),
    summary: row.summary ? JSON.parse(row.summary) : null,
  }));
}

// ---------------------------------------------------------------------------
// Memory CRUD
// ---------------------------------------------------------------------------

/**
 * Write a memory entry.
 * @param {{
 *   scope: string,
 *   layer: string,
 *   agentId: string,
 *   content: string,
 *   importance?: number,
 *   tags?: string[],
 *   date?: string,
 *   expiresAt?: number
 * }} params
 * @returns {string} memory id
 */
export function writeMemory({ scope, layer, agentId, content, importance, tags, date, expiresAt }) {
  const db = getDb();
  const id = randomUUID();
  const now = Date.now();
  const dateStr = date || new Date().toISOString().split("T")[0];

  const stmt = db.prepare(`
    INSERT INTO memories (id, scope, layer, agent_id, content, importance, tags, date, version, created_at, updated_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `);
  stmt.run(
    id, scope, layer, agentId, content,
    importance ?? 0.5,
    tags ? JSON.stringify(tags) : null,
    dateStr, now, now,
    expiresAt ?? null
  );
  return id;
}

/**
 * Read memories by scope and optional layer/date filters.
 * @param {{
 *   scope?: string,
 *   layer?: string,
 *   agentId?: string,
 *   date?: string,
 *   limit?: number
 * }} params
 * @returns {Array}
 */
export function readMemories({ scope, layer, agentId, date, limit } = {}) {
  const db = getDb();
  const conditions = [];
  const params = [];

  if (scope) { conditions.push("scope = ?"); params.push(scope); }
  if (layer) { conditions.push("layer = ?"); params.push(layer); }
  if (agentId) { conditions.push("agent_id = ?"); params.push(agentId); }
  if (date) { conditions.push("date = ?"); params.push(date); }

  // Exclude expired
  conditions.push("(expires_at IS NULL OR expires_at > ?)");
  params.push(Date.now());

  const where = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const limitClause = limit ? `LIMIT ${Number(limit)}` : "LIMIT 100";

  const stmt = db.prepare(`SELECT * FROM memories ${where} ORDER BY created_at DESC ${limitClause}`);
  const rows = stmt.all(...params);
  return rows.map(row => ({
    ...row,
    tags: row.tags ? JSON.parse(row.tags) : null,
  }));
}

/**
 * Read memories for a specific date range.
 * @param {string} startDate - YYYY-MM-DD
 * @param {string} endDate - YYYY-MM-DD
 * @param {{ agentId?: string, layer?: string }} [opts]
 * @returns {Array}
 */
export function readMemoriesByDateRange(startDate, endDate, opts = {}) {
  const db = getDb();
  const conditions = ["date >= ?", "date <= ?"];
  const params = [startDate, endDate];

  if (opts.agentId) { conditions.push("agent_id = ?"); params.push(opts.agentId); }
  if (opts.layer) { conditions.push("layer = ?"); params.push(opts.layer); }

  conditions.push("(expires_at IS NULL OR expires_at > ?)");
  params.push(Date.now());

  const stmt = db.prepare(`SELECT * FROM memories WHERE ${conditions.join(" AND ")} ORDER BY created_at ASC LIMIT 500`);
  return stmt.all(...params).map(row => ({
    ...row,
    tags: row.tags ? JSON.parse(row.tags) : null,
  }));
}

// ---------------------------------------------------------------------------
// Daily Summary CRUD (Phase 3, but schema ready)
// ---------------------------------------------------------------------------

/**
 * Get daily summary.
 * @param {string} date - YYYY-MM-DD
 * @param {string} [agentId="_all"]
 * @returns {object | null}
 */
export function getDailySummary(date, agentId = "_all") {
  const db = getDb();
  const stmt = db.prepare(`SELECT * FROM daily_summaries WHERE date = ? AND agent_id = ?`);
  const row = stmt.get(date, agentId);
  if (!row) return null;
  return {
    ...row,
    topics: row.topics ? JSON.parse(row.topics) : null,
    stats: row.stats ? JSON.parse(row.stats) : null,
  };
}

/**
 * Upsert daily summary.
 * @param {{ date: string, agentId: string, summary: string, topics?: string[], stats?: object }} params
 */
export function upsertDailySummary({ date, agentId, summary, topics, stats }) {
  const db = getDb();
  const now = Date.now();
  const stmt = db.prepare(`
    INSERT INTO daily_summaries (date, agent_id, summary, topics, stats, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(date, agent_id) DO UPDATE SET
      summary = excluded.summary,
      topics = excluded.topics,
      stats = excluded.stats,
      updated_at = excluded.updated_at
  `);
  stmt.run(
    date, agentId, summary,
    topics ? JSON.stringify(topics) : null,
    stats ? JSON.stringify(stats) : null,
    now, now
  );
}

// ---------------------------------------------------------------------------
// Event Cursor (Phase 2, but schema ready)
// ---------------------------------------------------------------------------

/**
 * Get last processed event ID for an agent.
 * @param {string} agentId
 * @returns {number}
 */
export function getEventCursor(agentId) {
  const db = getDb();
  const stmt = db.prepare(`SELECT last_event_id FROM event_cursors WHERE agent_id = ?`);
  const row = stmt.get(agentId);
  return row ? row.last_event_id : 0;
}

/**
 * Update event cursor for an agent.
 * @param {string} agentId
 * @param {number} lastEventId
 */
export function updateEventCursor(agentId, lastEventId) {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO event_cursors (agent_id, last_event_id)
    VALUES (?, ?)
    ON CONFLICT(agent_id) DO UPDATE SET last_event_id = excluded.last_event_id
  `);
  stmt.run(agentId, lastEventId);
}
