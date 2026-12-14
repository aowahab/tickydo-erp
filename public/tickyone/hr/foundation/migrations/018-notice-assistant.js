"use strict";

module.exports = [
  "ALTER TABLE tickyone_notice ADD COLUMN ai_allowed INTEGER NOT NULL DEFAULT 0 CHECK (ai_allowed IN (0,1))",
  `CREATE TABLE tickyone_ai_meter (
    tenant_id TEXT NOT NULL, day TEXT NOT NULL, calls INTEGER NOT NULL,
    PRIMARY KEY (tenant_id,day), FOREIGN KEY (tenant_id) REFERENCES tickyone_tenant(id)
  )`,
];
