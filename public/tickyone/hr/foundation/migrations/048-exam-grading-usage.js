"use strict";

module.exports = [
  `CREATE TABLE tickyone_ai_operation_next (
    tenant_id TEXT NOT NULL, id TEXT NOT NULL, day TEXT NOT NULL, feature TEXT NOT NULL,
    source_count INTEGER NOT NULL CHECK (
      (feature IN ('notices','policies') AND source_count>0) OR (feature IN ('exam-drafts','exam-grading') AND source_count=0)
    ),
    started_at TEXT NOT NULL, finished_at TEXT,
    outcome TEXT NOT NULL CHECK (outcome IN ('reserved','answered','timeout','provider_error','invalid_response')),
    PRIMARY KEY (tenant_id,id),
    FOREIGN KEY (tenant_id) REFERENCES tickyone_tenant(id)
  )`,
  "INSERT INTO tickyone_ai_operation_next SELECT tenant_id,id,day,feature,source_count,started_at,finished_at,outcome FROM tickyone_ai_operation",
  "DROP TABLE tickyone_ai_operation",
  "ALTER TABLE tickyone_ai_operation_next RENAME TO tickyone_ai_operation",
  "CREATE INDEX tickyone_ai_operation_day ON tickyone_ai_operation (tenant_id,day,started_at,id)",
];
