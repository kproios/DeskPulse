/**
 * SQLite persistence for the hub, using Node's built-in `node:sqlite` so the
 * whole application has no native dependencies.
 */

import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agents (
  id                TEXT PRIMARY KEY,
  name              TEXT NOT NULL,
  machine_id        TEXT NOT NULL,
  machine_name      TEXT NOT NULL,
  platform          TEXT NOT NULL,
  arch              TEXT,
  hostname          TEXT,
  addresses         TEXT NOT NULL DEFAULT '[]',
  capabilities      TEXT NOT NULL DEFAULT '[]',
  version           TEXT,
  token_hash        TEXT NOT NULL,
  status            TEXT NOT NULL DEFAULT 'online',
  last_heartbeat_at TEXT,
  created_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS machines (
  id            TEXT PRIMARY KEY,
  name          TEXT NOT NULL,
  platform      TEXT NOT NULL,
  platform_label TEXT NOT NULL,
  arch          TEXT,
  hostname      TEXT,
  addresses     TEXT NOT NULL DEFAULT '[]',
  online        INTEGER NOT NULL DEFAULT 1,
  last_seen_at  TEXT,
  agent_version TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  id                TEXT PRIMARY KEY,
  agent_id          TEXT NOT NULL,
  machine_id        TEXT NOT NULL,
  provider          TEXT NOT NULL,
  native_id         TEXT,
  title             TEXT,
  project_name      TEXT,
  cwd               TEXT,
  git_branch        TEXT,
  model             TEXT,
  state             TEXT NOT NULL,
  state_confidence  TEXT NOT NULL,
  started_at        TEXT,
  last_activity_at  TEXT,
  current_task      TEXT,
  turn_count        INTEGER,
  usage             TEXT,
  attention         TEXT NOT NULL DEFAULT '[]',
  discoverer        TEXT NOT NULL,
  revision          INTEGER NOT NULL DEFAULT 0,
  seen              INTEGER NOT NULL DEFAULT 0,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_agent ON sessions(agent_id);
CREATE INDEX IF NOT EXISTS idx_sessions_state ON sessions(state);

CREATE TABLE IF NOT EXISTS events (
  id         TEXT PRIMARY KEY,
  agent_id   TEXT NOT NULL,
  machine_id TEXT,
  session_id TEXT,
  provider   TEXT,
  type       TEXT NOT NULL,
  title      TEXT,
  message    TEXT,
  data       TEXT,
  ts         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(ts);
CREATE INDEX IF NOT EXISTS idx_events_session ON events(session_id);

CREATE TABLE IF NOT EXISTS notifications (
  id         TEXT PRIMARY KEY,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT,
  session_id TEXT,
  agent_id   TEXT,
  ts         TEXT NOT NULL,
  read       INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_notifications_ts ON notifications(ts);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint   TEXT PRIMARY KEY,
  keys       TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS commands (
  id         TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  agent_id   TEXT NOT NULL,
  type       TEXT NOT NULL,
  payload    TEXT,
  status     TEXT NOT NULL,
  result     TEXT,
  error      TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_commands_agent ON commands(agent_id, status);

CREATE TABLE IF NOT EXISTS allowances (
  provider          TEXT PRIMARY KEY,
  label             TEXT NOT NULL,
  used_percent      REAL,
  remaining_percent REAL,
  resets_at         TEXT,
  window_label      TEXT,
  confidence        TEXT NOT NULL,
  source            TEXT,
  updated_at        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS usage_daily (
  date         TEXT PRIMARY KEY,
  total_tokens INTEGER NOT NULL DEFAULT 0
);
`;

export function openDatabase(dbPath: string): DatabaseSync {
  const abs = resolve(dbPath);
  mkdirSync(dirname(abs), { recursive: true });
  const db = new DatabaseSync(abs);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec(SCHEMA);
  return db;
}

export type DB = DatabaseSync;