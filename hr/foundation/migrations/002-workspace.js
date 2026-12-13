"use strict";

module.exports = [
  `CREATE TABLE tickyone_module_selection (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, modules TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_inbox_read (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, subject_id TEXT NOT NULL,
    item_id TEXT NOT NULL, read_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,subject_id,item_id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
