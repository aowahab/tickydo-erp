"use strict";

module.exports = [
  "ALTER TABLE tickyone_hiring_application ADD COLUMN last_event INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE tickyone_hiring_application ADD COLUMN interview_at TEXT",
  "ALTER TABLE tickyone_hiring_application ADD COLUMN interview_location TEXT",
  "ALTER TABLE tickyone_hiring_application ADD COLUMN recommendation TEXT",
  `CREATE TABLE tickyone_hiring_event (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, application_id TEXT NOT NULL, seq INTEGER NOT NULL,
    action TEXT NOT NULL, note TEXT, actor_id TEXT, at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,application_id,seq),
    FOREIGN KEY (tenant_id,entity_id,application_id) REFERENCES tickyone_hiring_application(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,actor_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_hiring_offer (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, application_id TEXT NOT NULL, version INTEGER NOT NULL,
    start_on TEXT NOT NULL, reply_by TEXT NOT NULL, terms TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','approved','returned','offered','accepted','declined','withdrawn','expired')),
    proposed_by TEXT NOT NULL, proposed_at TEXT NOT NULL, reviewed_by TEXT, reviewed_at TEXT, published_at TEXT, answered_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,application_id,version),
    FOREIGN KEY (tenant_id,entity_id,application_id) REFERENCES tickyone_hiring_application(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,proposed_by) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,reviewed_by) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
