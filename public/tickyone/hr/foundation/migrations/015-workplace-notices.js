"use strict";

module.exports = [
  `CREATE TABLE tickyone_notice (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, author_id TEXT NOT NULL,
    title TEXT NOT NULL, body TEXT NOT NULL, ends_on TEXT,
    status TEXT NOT NULL CHECK (status IN ('draft','published','archived')), created_at TEXT NOT NULL, published_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,author_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_notice_recent ON tickyone_notice (tenant_id,entity_id,created_at,id)`,
];
