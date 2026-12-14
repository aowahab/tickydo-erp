"use strict";

module.exports = [
  `CREATE TABLE tickyone_lunch_override (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
    PRIMARY KEY (tenant_id,entity_id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_lunch_correction (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, day TEXT NOT NULL, employee_id TEXT NOT NULL,
    subject_id TEXT NOT NULL, before_choice TEXT NOT NULL CHECK (before_choice IN ('yes','no')),
    after_choice TEXT NOT NULL CHECK (after_choice IN ('yes','no')), reason TEXT NOT NULL, corrected_at TEXT NOT NULL, revision INTEGER NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,day,employee_id) REFERENCES tickyone_lunch_response(tenant_id,entity_id,day,employee_id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_lunch_correction_response ON tickyone_lunch_correction (tenant_id,entity_id,day,employee_id,revision)`,
];
