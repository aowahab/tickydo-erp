"use strict";

module.exports = [
  `CREATE TABLE tickyone_exam_appeal (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, invitation_id TEXT NOT NULL, reason TEXT NOT NULL,
    submitted_at TEXT NOT NULL, original_grades TEXT NOT NULL, original_written_points INTEGER,
    status TEXT NOT NULL CHECK (status IN ('pending','upheld','adjusted')),
    reviewed_by TEXT, reviewed_at TEXT, review_note TEXT, revised_grades TEXT, revised_written_points INTEGER,
    published_by TEXT, published_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,invitation_id),
    FOREIGN KEY (tenant_id,entity_id,invitation_id) REFERENCES tickyone_exam_attempt(tenant_id,entity_id,invitation_id),
    FOREIGN KEY (tenant_id,reviewed_by) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,published_by) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
