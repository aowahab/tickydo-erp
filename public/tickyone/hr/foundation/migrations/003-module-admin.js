"use strict";

module.exports = [
  `CREATE TABLE tickyone_module_admin_grant (
    tenant_id TEXT NOT NULL, subject_id TEXT NOT NULL, entity_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id,subject_id,entity_id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_module_change (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, revision INTEGER NOT NULL,
    subject_id TEXT NOT NULL, actor TEXT NOT NULL, before_modules TEXT NOT NULL,
    after_modules TEXT NOT NULL, at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,revision),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
