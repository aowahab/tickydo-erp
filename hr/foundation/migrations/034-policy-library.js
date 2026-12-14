"use strict";

module.exports = [
  `CREATE TABLE tickyone_policy_document (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, category TEXT NOT NULL,
    audience TEXT NOT NULL CHECK (audience IN ('members','review','hr')),
    created_by TEXT NOT NULL, created_at TEXT NOT NULL, archived_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,created_by) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_policy_version (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, document_id TEXT NOT NULL, version INTEGER NOT NULL,
    title TEXT NOT NULL, body TEXT NOT NULL, proposed_by TEXT NOT NULL, proposed_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','published','superseded','declined')),
    approved_by TEXT, decided_at TEXT, review_note TEXT, provider_allowed INTEGER NOT NULL DEFAULT 0 CHECK (provider_allowed IN (0,1)),
    PRIMARY KEY (tenant_id,entity_id,document_id,version),
    FOREIGN KEY (tenant_id,entity_id,document_id) REFERENCES tickyone_policy_document(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,proposed_by) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,approved_by) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE UNIQUE INDEX tickyone_policy_pending ON tickyone_policy_version (tenant_id,entity_id,document_id) WHERE status='pending'`,
  `CREATE UNIQUE INDEX tickyone_policy_current ON tickyone_policy_version (tenant_id,entity_id,document_id) WHERE status='published'`,
  `CREATE INDEX tickyone_policy_feed ON tickyone_policy_document (tenant_id,entity_id,created_at,id)`,
];
