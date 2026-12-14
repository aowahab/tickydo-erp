"use strict";

module.exports = [
  `CREATE TABLE tickyone_asset (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, site_id TEXT NOT NULL,
    tag TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('available','maintenance','retired')),
    PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,tag),
    FOREIGN KEY (tenant_id,entity_id,site_id) REFERENCES tickyone_site(tenant_id,entity_id,id)
  )`,
  `CREATE TABLE tickyone_asset_assignment (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, asset_id TEXT NOT NULL,
    employee_id TEXT NOT NULL, employee_snapshot TEXT NOT NULL, assignment_no INTEGER NOT NULL,
    assigned_at TEXT NOT NULL, acknowledged_at TEXT, return_requested_at TEXT, returned_at TEXT,
    return_condition TEXT CHECK (return_condition IN ('good','service','damaged')),
    PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,asset_id,assignment_no),
    FOREIGN KEY (tenant_id,entity_id,asset_id) REFERENCES tickyone_asset(tenant_id,entity_id,id)
  )`,
  `CREATE UNIQUE INDEX tickyone_asset_one_holder ON tickyone_asset_assignment (tenant_id,entity_id,asset_id) WHERE returned_at IS NULL`,
  `CREATE INDEX tickyone_asset_employee ON tickyone_asset_assignment (tenant_id,entity_id,employee_id,asset_id,assignment_no)`,
];
