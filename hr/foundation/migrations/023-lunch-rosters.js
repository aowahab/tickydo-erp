"use strict";

module.exports = [
  `CREATE TABLE tickyone_lunch_roster (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, day TEXT NOT NULL, captured_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,day),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_lunch_roster_member (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, day TEXT NOT NULL, employee_id TEXT NOT NULL, employee_snapshot TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,day,employee_id),
    FOREIGN KEY (tenant_id,entity_id,day) REFERENCES tickyone_lunch_roster(tenant_id,entity_id,day)
  )`,
];
