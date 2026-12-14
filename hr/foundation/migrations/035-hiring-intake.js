"use strict";

module.exports = [
  `CREATE TABLE tickyone_hiring_job (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, site_id TEXT NOT NULL,
    title TEXT NOT NULL, department TEXT NOT NULL, description TEXT NOT NULL, headcount INTEGER NOT NULL CHECK (headcount BETWEEN 1 AND 1000),
    status TEXT NOT NULL CHECK (status IN ('pending','approved','declined','posted','closed')),
    requested_by TEXT NOT NULL, requested_at TEXT NOT NULL, reviewed_by TEXT, reviewed_at TEXT, review_note TEXT,
    published_at TEXT, deadline_at TEXT, closed_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,site_id) REFERENCES tickyone_site(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,requested_by) REFERENCES tickyone_subject(tenant_id,id),
    FOREIGN KEY (tenant_id,reviewed_by) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_hiring_jobs ON tickyone_hiring_job (tenant_id,entity_id,requested_at,id)`,
  `CREATE INDEX tickyone_hiring_public ON tickyone_hiring_job (tenant_id,status,deadline_at,published_at,id)`,
  `CREATE TABLE tickyone_hiring_application (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, job_id TEXT NOT NULL,
    applicant TEXT NOT NULL, email TEXT NOT NULL, statement TEXT NOT NULL, tracking_digest TEXT NOT NULL UNIQUE, submitted_at TEXT NOT NULL,
    stage TEXT NOT NULL CHECK (stage IN ('received','shortlisted','interview','interviewed','offer-review','offered','accepted','declined','rejected','withdrawn')),
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,job_id) REFERENCES tickyone_hiring_job(tenant_id,entity_id,id)
  )`,
  `CREATE INDEX tickyone_hiring_applicant_queue ON tickyone_hiring_application (tenant_id,entity_id,job_id,submitted_at,id)`,
  `CREATE TABLE tickyone_careers_rate (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, job_id TEXT NOT NULL, bucket TEXT NOT NULL, calls INTEGER NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,job_id),
    FOREIGN KEY (tenant_id,entity_id,job_id) REFERENCES tickyone_hiring_job(tenant_id,entity_id,id)
  )`,
];
