"use strict";

module.exports = [
  `CREATE TABLE tickyone_ai_operation (
    tenant_id TEXT NOT NULL, id TEXT NOT NULL, day TEXT NOT NULL, feature TEXT NOT NULL CHECK (feature IN ('notices','policies')),
    source_count INTEGER NOT NULL CHECK (source_count>0), started_at TEXT NOT NULL, finished_at TEXT,
    outcome TEXT NOT NULL CHECK (outcome IN ('reserved','answered','timeout','provider_error','invalid_response')),
    PRIMARY KEY (tenant_id,id),
    FOREIGN KEY (tenant_id) REFERENCES tickyone_tenant(id)
  )`,
  "CREATE INDEX tickyone_ai_operation_day ON tickyone_ai_operation (tenant_id,day,started_at,id)",
];
