"use strict";

module.exports = [
  `CREATE TABLE tickyone_lunch_policy (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, cutoff TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_lunch_response (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, day TEXT NOT NULL, employee_id TEXT NOT NULL,
    choice TEXT NOT NULL CHECK (choice IN ('yes','no')), actor_id TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,day,employee_id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,actor_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
