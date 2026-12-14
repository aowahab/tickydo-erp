"use strict";

module.exports = [
  `CREATE TABLE tickyone_access_event (
    tenant_id TEXT NOT NULL, id TEXT NOT NULL, subject_id TEXT NOT NULL, actor_id TEXT NOT NULL,
    actor_name TEXT NOT NULL, entity_id TEXT, action TEXT NOT NULL, details TEXT NOT NULL, at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,actor_id) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_access_recent ON tickyone_access_event (tenant_id,at,id)`,
];
