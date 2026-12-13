"use strict";

module.exports = [
  `CREATE TABLE tickyone_connected_app (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL,
    name TEXT NOT NULL, url TEXT NOT NULL, provider TEXT NOT NULL CHECK (provider IN ('microsoft','sap','other')),
    audience TEXT NOT NULL CHECK (audience IN ('all','hr','reviewer','employee')), retired_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE UNIQUE INDEX tickyone_connected_active_name ON tickyone_connected_app (tenant_id,entity_id,name)
    WHERE retired_at IS NULL`,
];
