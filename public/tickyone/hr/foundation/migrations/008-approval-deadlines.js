"use strict";

module.exports = [
  `CREATE TABLE tickyone_approval_deadline (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, module TEXT NOT NULL CHECK (module IN ('leave','payroll','exits')),
    hours INTEGER NOT NULL CHECK (hours BETWEEN 1 AND 720),
    PRIMARY KEY (tenant_id,entity_id,module),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_audit_approval_origin ON tickyone_audit (tenant_id,entity_id,record_id,action,at)`,
];
