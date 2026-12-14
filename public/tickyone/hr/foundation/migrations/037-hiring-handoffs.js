"use strict";

module.exports = [
  `CREATE TABLE tickyone_hiring_assessment (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, application_id TEXT NOT NULL, paper_id TEXT NOT NULL, invitation_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,application_id,paper_id), UNIQUE (tenant_id,entity_id,invitation_id),
    FOREIGN KEY (tenant_id,entity_id,application_id) REFERENCES tickyone_hiring_application(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,paper_id) REFERENCES tickyone_exam_paper(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,invitation_id) REFERENCES tickyone_exam_invitation(tenant_id,entity_id,id)
  )`,
  `CREATE TABLE tickyone_hiring_onboarding (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, application_id TEXT NOT NULL, employee_id TEXT NOT NULL, employee_code TEXT NOT NULL,
    created_at TEXT NOT NULL, PRIMARY KEY (tenant_id,entity_id,application_id), UNIQUE (tenant_id,entity_id,employee_id),
    FOREIGN KEY (tenant_id,entity_id,application_id) REFERENCES tickyone_hiring_application(tenant_id,entity_id,id)
  )`,
];
