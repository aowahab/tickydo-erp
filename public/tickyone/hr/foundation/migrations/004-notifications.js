"use strict";

module.exports = [
  `CREATE TABLE tickyone_notification_policy (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, channels TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_notification_preference (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, subject_id TEXT NOT NULL, channels TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,subject_id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_notification_outbox (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, subject_id TEXT NOT NULL, notice_id TEXT NOT NULL,
    module TEXT NOT NULL, employee_id TEXT NOT NULL, channel TEXT NOT NULL CHECK (channel IN ('email','sms')),
    status TEXT NOT NULL CHECK (status IN ('queued','simulated','suppressed')),
    created_at TEXT NOT NULL, processed_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,subject_id,notice_id,channel),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_notification_queue ON tickyone_notification_outbox
    (tenant_id,status,created_at,entity_id,subject_id,notice_id,channel)`,
];
