'use strict';

module.exports = [
  `CREATE TABLE IF NOT EXISTS loss_guard_workspace (
    id INTEGER PRIMARY KEY,
    revision BIGINT NOT NULL
  )`,
  `INSERT INTO loss_guard_workspace VALUES (1, 0) ON CONFLICT (id) DO NOTHING`,
  `CREATE TABLE IF NOT EXISTS loss_guard_records (
    id TEXT PRIMARY KEY,
    batch BIGINT NOT NULL,
    line INTEGER NOT NULL,
    payload TEXT NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS loss_guard_record_order ON loss_guard_records (batch, line)`,
  `CREATE TABLE IF NOT EXISTS loss_guard_imports (
    id BIGINT PRIMARY KEY,
    filename TEXT NOT NULL,
    imported_at TEXT NOT NULL,
    added INTEGER NOT NULL,
    skipped INTEGER NOT NULL,
    flagged INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS loss_guard_cases (
    id TEXT PRIMARY KEY,
    revision INTEGER NOT NULL,
    payload TEXT NOT NULL
  )`,
];
