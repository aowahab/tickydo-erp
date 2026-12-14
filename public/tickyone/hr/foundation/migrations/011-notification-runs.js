"use strict";

module.exports = [
  `CREATE TABLE tickyone_notification_run (
    tenant_id TEXT NOT NULL, id TEXT NOT NULL,
    started_at TEXT NOT NULL, finished_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('completed','failed')),
    mode TEXT NOT NULL CHECK (mode IN ('queue','simulate')),
    queued_escalations INTEGER NOT NULL, simulated INTEGER NOT NULL, suppressed INTEGER NOT NULL,
    PRIMARY KEY (tenant_id,id),
    FOREIGN KEY (tenant_id) REFERENCES tickyone_tenant(id)
  )`,
  `CREATE INDEX tickyone_notification_run_recent ON tickyone_notification_run (tenant_id,started_at,id)`,
];
