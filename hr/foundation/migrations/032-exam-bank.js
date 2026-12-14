"use strict";

module.exports = [
  `CREATE TABLE tickyone_exam_question (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, category TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('mcq','written')), prompt TEXT NOT NULL,
    points INTEGER NOT NULL CHECK (points BETWEEN 1 AND 100), choices TEXT NOT NULL,
    correct_choice INTEGER, rubric TEXT, author_id TEXT NOT NULL, submitted_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','approved','declined','retired')),
    reviewer_id TEXT, review_note TEXT, reviewed_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,author_id) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,reviewer_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_exam_question_bank ON tickyone_exam_question (tenant_id,entity_id,status,submitted_at,id)`,
  `CREATE TABLE tickyone_exam_paper (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL,
    opens_at TEXT NOT NULL, closes_at TEXT NOT NULL, minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 240),
    created_by TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,created_by) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_exam_paper_question (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, paper_id TEXT NOT NULL, question_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,paper_id,question_id),
    FOREIGN KEY (tenant_id,entity_id,paper_id) REFERENCES tickyone_exam_paper(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,question_id) REFERENCES tickyone_exam_question(tenant_id,entity_id,id)
  )`,
  `CREATE INDEX tickyone_exam_schedule ON tickyone_exam_paper (tenant_id,entity_id,opens_at,id)`,
];
