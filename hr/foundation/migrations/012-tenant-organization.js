"use strict";

module.exports = [
  "ALTER TABLE tickyone_tenant ADD COLUMN org_revision INTEGER NOT NULL DEFAULT 0",
  `CREATE TABLE tickyone_tenant_admin_grant (
    tenant_id TEXT NOT NULL, subject_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id,subject_id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
