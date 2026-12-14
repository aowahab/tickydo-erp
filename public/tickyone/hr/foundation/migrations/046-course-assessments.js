"use strict";

module.exports = [
  "ALTER TABLE tickyone_course ADD COLUMN pass_percent INTEGER CHECK (pass_percent BETWEEN 1 AND 100)",
  `CREATE TABLE tickyone_course_assessment (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, course_id TEXT NOT NULL, employee_id TEXT NOT NULL,
    paper_id TEXT NOT NULL, invitation_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,invitation_id), UNIQUE (tenant_id,entity_id,course_id,employee_id,paper_id),
    FOREIGN KEY (tenant_id,entity_id,course_id,employee_id)
      REFERENCES tickyone_course_assignment(tenant_id,entity_id,course_id,employee_id),
    FOREIGN KEY (tenant_id,entity_id,invitation_id) REFERENCES tickyone_exam_invitation(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,paper_id) REFERENCES tickyone_exam_paper(tenant_id,entity_id,id)
  )`,
  "ALTER TABLE tickyone_course_certificate ADD COLUMN assessment_invitation_id TEXT",
];
