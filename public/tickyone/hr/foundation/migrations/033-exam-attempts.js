"use strict";

module.exports = [
  `CREATE TABLE tickyone_exam_invitation (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, paper_id TEXT NOT NULL,
    candidate TEXT NOT NULL, roll TEXT NOT NULL, digest TEXT NOT NULL UNIQUE,
    issued_by TEXT NOT NULL, issued_at TEXT NOT NULL, access_until TEXT NOT NULL, revoked_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,paper_id,roll),
    FOREIGN KEY (tenant_id,entity_id,paper_id) REFERENCES tickyone_exam_paper(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,issued_by) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_exam_attempt (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, invitation_id TEXT NOT NULL,
    started_at TEXT NOT NULL, deadline_at TEXT NOT NULL, question_order TEXT NOT NULL, answers TEXT NOT NULL,
    revision INTEGER NOT NULL, submitted_at TEXT, submission_kind TEXT CHECK (submission_kind IN ('candidate','expired')),
    mcq_points INTEGER, written_points INTEGER, grades TEXT, graded_by TEXT, graded_at TEXT,
    released_by TEXT, released_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,invitation_id),
    FOREIGN KEY (tenant_id,entity_id,invitation_id) REFERENCES tickyone_exam_invitation(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,graded_by) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,released_by) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
