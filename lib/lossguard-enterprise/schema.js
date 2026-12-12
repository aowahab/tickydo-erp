'use strict';

module.exports = [
  `CREATE TABLE IF NOT EXISTS lg_company (
    id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS lg_sync (
    company TEXT NOT NULL REFERENCES lg_company(id), source TEXT NOT NULL,
    cursor TEXT, success_at TEXT, failure_at TEXT, failure TEXT,
    accepted INTEGER NOT NULL DEFAULT 0, rejected INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (company, source)
  )`,
  `CREATE TABLE IF NOT EXISTS lg_job (
    company TEXT NOT NULL REFERENCES lg_company(id), id TEXT NOT NULL,
    source TEXT NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL, payload TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, available_at TEXT NOT NULL, lease_until TEXT,
    lease_token TEXT, created_at TEXT NOT NULL, finished_at TEXT, result TEXT,
    PRIMARY KEY (company, id)
  )`,
  `CREATE INDEX IF NOT EXISTS lg_job_runnable ON lg_job (state, available_at, lease_until)`,
  `CREATE TABLE IF NOT EXISTS lg_record_revision (
    company TEXT NOT NULL REFERENCES lg_company(id), source TEXT NOT NULL, kind TEXT NOT NULL,
    external_id TEXT NOT NULL, version BIGINT NOT NULL, fingerprint TEXT NOT NULL,
    raw TEXT NOT NULL, received_at TEXT NOT NULL, job_id TEXT NOT NULL,
    PRIMARY KEY (company, source, kind, external_id, version)
  )`,
  `CREATE TABLE IF NOT EXISTS lg_archive (
    company TEXT NOT NULL, job_id TEXT NOT NULL, pathname TEXT NOT NULL, checksum TEXT NOT NULL, key_id TEXT NOT NULL,
    created_at TEXT NOT NULL, PRIMARY KEY(company,job_id), FOREIGN KEY(company,job_id) REFERENCES lg_job(company,id)
  )`,
  `CREATE TABLE IF NOT EXISTS lg_archive_row (
    company TEXT NOT NULL, source TEXT NOT NULL, kind TEXT NOT NULL, external_id TEXT NOT NULL,
    version BIGINT NOT NULL, job_id TEXT NOT NULL, row_no INTEGER NOT NULL,
    PRIMARY KEY(company,source,kind,external_id,version),
    FOREIGN KEY(company,source,kind,external_id,version) REFERENCES lg_record_revision(company,source,kind,external_id,version),
    FOREIGN KEY(company,job_id) REFERENCES lg_archive(company,job_id)
  )`,
  `CREATE TABLE IF NOT EXISTS lg_demo_archive_check (
    id TEXT PRIMARY KEY, checked_at TEXT NOT NULL, checksum TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS lg_record (
    company TEXT NOT NULL REFERENCES lg_company(id), source TEXT NOT NULL, kind TEXT NOT NULL,
    external_id TEXT NOT NULL, version BIGINT NOT NULL, fingerprint TEXT NOT NULL,
    normalized TEXT NOT NULL, currency TEXT NOT NULL, invoice_key TEXT NOT NULL, direction TEXT NOT NULL,
    PRIMARY KEY (company, source, kind, external_id),
    FOREIGN KEY (company, source, kind, external_id, version)
      REFERENCES lg_record_revision(company, source, kind, external_id, version)
  )`,
  `CREATE INDEX IF NOT EXISTS lg_record_settlement ON lg_record (company,currency,kind,invoice_key,direction)`,
  `CREATE TABLE IF NOT EXISTS lg_match (
    company TEXT NOT NULL REFERENCES lg_company(id), id TEXT NOT NULL, active INTEGER NOT NULL,
    payload TEXT NOT NULL, first_seen TEXT NOT NULL, PRIMARY KEY(company,id)
  )`,
  `CREATE TABLE IF NOT EXISTS lg_rejection (
    company TEXT NOT NULL, job_id TEXT NOT NULL, row_no INTEGER NOT NULL,
    source TEXT NOT NULL, reason TEXT NOT NULL, raw TEXT NOT NULL,
    PRIMARY KEY (company, job_id, row_no), FOREIGN KEY (company,job_id) REFERENCES lg_job(company,id)
  )`,
  `CREATE TABLE IF NOT EXISTS lg_case (
    company TEXT NOT NULL REFERENCES lg_company(id), id TEXT NOT NULL, currency TEXT NOT NULL,
    category TEXT NOT NULL, status TEXT NOT NULL, detected_on TEXT NOT NULL, due_on TEXT NOT NULL DEFAULT '',
    exposure BIGINT NOT NULL, confirmed BIGINT NOT NULL, recovered BIGINT NOT NULL,
    active INTEGER NOT NULL, recovery_hold INTEGER NOT NULL DEFAULT 0,
    revision INTEGER NOT NULL, fingerprint TEXT NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY (company, id)
  )`,
  `CREATE INDEX IF NOT EXISTS lg_case_filters ON lg_case (company, detected_on, status, category)`,
  `CREATE TABLE IF NOT EXISTS lg_recovery (
    company TEXT NOT NULL, id TEXT NOT NULL, case_id TEXT NOT NULL, source TEXT NOT NULL,
    kind TEXT NOT NULL, external_id TEXT NOT NULL, version BIGINT NOT NULL,
    amount BIGINT NOT NULL, approved_at TEXT NOT NULL,
    PRIMARY KEY (company, id), FOREIGN KEY (company, case_id) REFERENCES lg_case(company,id),
    FOREIGN KEY (company, source, kind, external_id, version)
      REFERENCES lg_record_revision(company, source, kind, external_id, version)
  )`,
  `CREATE INDEX IF NOT EXISTS lg_recovery_record ON lg_recovery (company,source,kind,external_id)`,
  `CREATE TABLE IF NOT EXISTS lg_recovery_basis (
    company TEXT NOT NULL, id TEXT NOT NULL, settlement_on TEXT NOT NULL,
    PRIMARY KEY (company,id), FOREIGN KEY (company,id) REFERENCES lg_recovery(company,id)
  )`,
  `CREATE TABLE IF NOT EXISTS lg_event (
    company TEXT NOT NULL REFERENCES lg_company(id), id TEXT NOT NULL, case_id TEXT,
    actor TEXT NOT NULL, verb TEXT NOT NULL, at TEXT NOT NULL, detail TEXT NOT NULL,
    PRIMARY KEY (company,id)
  )`,
  `CREATE INDEX IF NOT EXISTS lg_event_case ON lg_event (company,case_id,at)`,
  `CREATE TABLE IF NOT EXISTS lg_insight (
    company TEXT NOT NULL, case_id TEXT NOT NULL, version TEXT NOT NULL, state TEXT NOT NULL,
    model TEXT NOT NULL, token TEXT NOT NULL, updated_at TEXT NOT NULL, result TEXT,
    PRIMARY KEY(company,case_id,version), FOREIGN KEY(company,case_id) REFERENCES lg_case(company,id)
  )`,
  `CREATE TABLE IF NOT EXISTS lg_ai_daily (
    company TEXT NOT NULL REFERENCES lg_company(id), day TEXT NOT NULL, used INTEGER NOT NULL,
    PRIMARY KEY(company,day)
  )`,
];
