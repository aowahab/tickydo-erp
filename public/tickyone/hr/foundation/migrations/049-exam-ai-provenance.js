"use strict";
module.exports = [
  `CREATE TABLE tickyone_exam_ai_draft (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, invitation_id TEXT NOT NULL,
    question_id TEXT NOT NULL, input_digest TEXT NOT NULL, model TEXT NOT NULL,
    requested_by TEXT NOT NULL, operation_id TEXT, created_at TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('reserved','answered','timeout','provider_error','invalid_response')),
    draft TEXT, finished_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,invitation_id,question_id,input_digest,model),
    FOREIGN KEY (tenant_id,entity_id,invitation_id) REFERENCES tickyone_exam_attempt(tenant_id,entity_id,invitation_id),
    FOREIGN KEY (tenant_id,entity_id,question_id) REFERENCES tickyone_exam_question(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,requested_by) REFERENCES tickyone_subject(tenant_id,id)
  )`
];
