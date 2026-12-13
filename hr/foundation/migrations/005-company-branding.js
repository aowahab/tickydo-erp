"use strict";

module.exports = [
  `CREATE TABLE tickyone_company_branding (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, display_name TEXT NOT NULL, theme TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
];
