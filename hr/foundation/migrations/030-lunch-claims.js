"use strict";

module.exports = [
  `CREATE TABLE tickyone_lunch_claim (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, day TEXT NOT NULL, employee_id TEXT NOT NULL,
    employee_snapshot TEXT NOT NULL, submitted_by TEXT NOT NULL, message TEXT NOT NULL, submitted_at TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending','confirmed','declined')),
    decided_by TEXT, decision_note TEXT, decided_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,day,employee_id),
    FOREIGN KEY (tenant_id,entity_id,day,employee_id) REFERENCES tickyone_lunch_response(tenant_id,entity_id,day,employee_id),
    FOREIGN KEY (tenant_id,submitted_by) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,decided_by) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_lunch_claim_company ON tickyone_lunch_claim (tenant_id,entity_id,day,submitted_at,id)`,
];
