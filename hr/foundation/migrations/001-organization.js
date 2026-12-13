"use strict";

module.exports = [
  `CREATE TABLE tickyone_tenant (
    id TEXT PRIMARY KEY, name TEXT NOT NULL
  )`,
  `CREATE TABLE tickyone_entity (
    tenant_id TEXT NOT NULL REFERENCES tickyone_tenant(id), id TEXT NOT NULL, name TEXT NOT NULL,
    PRIMARY KEY (tenant_id,id), UNIQUE (tenant_id,name)
  )`,
  `CREATE TABLE tickyone_site (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,name),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_department (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, site_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,site_id,id), UNIQUE (tenant_id,entity_id,site_id,name),
    FOREIGN KEY (tenant_id,entity_id,site_id) REFERENCES tickyone_site(tenant_id,entity_id,id)
  )`,
  `CREATE TABLE tickyone_subject (
    tenant_id TEXT NOT NULL REFERENCES tickyone_tenant(id), id TEXT NOT NULL, name TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK (enabled IN (0,1)),
    PRIMARY KEY (tenant_id,id)
  )`,
  `CREATE TABLE tickyone_grant (
    tenant_id TEXT NOT NULL, subject_id TEXT NOT NULL, entity_id TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('hr','reviewer','employee')), employee_id TEXT,
    CHECK ((role='employee' AND employee_id IS NOT NULL) OR (role<>'employee' AND employee_id IS NULL)),
    PRIMARY KEY (tenant_id,subject_id,entity_id,role),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_company_workspace (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, revision INTEGER NOT NULL, content TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id), FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_audit (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, subject_id TEXT NOT NULL,
    actor TEXT NOT NULL, action TEXT NOT NULL, record_id TEXT NOT NULL, at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_audit_recent ON tickyone_audit (tenant_id,entity_id,at)`,
];
