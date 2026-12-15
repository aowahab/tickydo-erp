"use strict";
module.exports = [
  `CREATE TABLE tickyone_exam_integrity_event (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, invitation_id TEXT NOT NULL,
    id TEXT NOT NULL, event_type TEXT NOT NULL CHECK (event_type IN ('visibility-hidden','fullscreen-exit')),
    received_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,invitation_id,id),
    FOREIGN KEY (tenant_id,entity_id,invitation_id) REFERENCES tickyone_exam_attempt(tenant_id,entity_id,invitation_id)
  )`
];
