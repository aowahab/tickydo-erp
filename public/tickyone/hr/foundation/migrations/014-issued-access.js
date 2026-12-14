"use strict";

module.exports = [
  `CREATE TABLE tickyone_access_key (
    tenant_id TEXT NOT NULL, id TEXT NOT NULL, subject_id TEXT NOT NULL, issued_by TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('module-admin','hr','reviewer','employee')),
    digest TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT,
    PRIMARY KEY (tenant_id,id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,issued_by) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE UNIQUE INDEX tickyone_access_key_current ON tickyone_access_key (tenant_id,subject_id,role) WHERE revoked_at IS NULL`,
];
