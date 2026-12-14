"use strict";

module.exports = [
  `CREATE TABLE tickyone_approval_route (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, module TEXT NOT NULL CHECK (module IN ('leave','payroll','exits')),
    reviewer_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,module),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,reviewer_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
