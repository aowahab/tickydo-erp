"use strict";

module.exports = [
  `CREATE TABLE tickyone_approval_escalation (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, reviewer_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,reviewer_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
