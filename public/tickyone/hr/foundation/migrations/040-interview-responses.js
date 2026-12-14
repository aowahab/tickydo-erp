"use strict";

module.exports = [
  "ALTER TABLE tickyone_hiring_application ADD COLUMN interview_version INTEGER NOT NULL DEFAULT 0",
  "ALTER TABLE tickyone_hiring_application ADD COLUMN interview_response TEXT CHECK (interview_response IN ('confirmed','reschedule'))",
  "CREATE INDEX tickyone_hiring_interview_agenda ON tickyone_hiring_application (tenant_id,entity_id,stage,interview_at,id)",
];
