"use strict";

module.exports = [
  "ALTER TABLE tickyone_policy_version ADD COLUMN acknowledgement_required INTEGER NOT NULL DEFAULT 0 CHECK (acknowledgement_required IN (0,1))",
  `CREATE TABLE tickyone_policy_acknowledgement (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, document_id TEXT NOT NULL, version INTEGER NOT NULL,
    subject_id TEXT NOT NULL, acknowledged_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,document_id,version,subject_id),
    FOREIGN KEY (tenant_id,entity_id,document_id,version) REFERENCES tickyone_policy_version(tenant_id,entity_id,document_id,version),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
