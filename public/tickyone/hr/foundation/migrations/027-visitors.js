"use strict";

module.exports = [
  `CREATE TABLE tickyone_visit (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, site_id TEXT NOT NULL,
    host_employee_id TEXT NOT NULL, host_subject_id TEXT NOT NULL, visitor TEXT NOT NULL, purpose TEXT NOT NULL,
    reference TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL CHECK (status IN ('planned','checked-in','checked-out','cancelled')),
    created_at TEXT NOT NULL, checked_in_at TEXT, checked_out_at TEXT, cancelled_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,reference),
    FOREIGN KEY (tenant_id,entity_id,site_id) REFERENCES tickyone_site(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,host_subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_visit_company_schedule ON tickyone_visit (tenant_id,entity_id,day,created_at,id)`,
];
