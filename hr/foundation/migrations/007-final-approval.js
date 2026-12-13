"use strict";

module.exports = [
  `CREATE TABLE tickyone_final_approval_route (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, module TEXT NOT NULL, reviewer_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,module),
    FOREIGN KEY (tenant_id,entity_id,module) REFERENCES tickyone_approval_route(tenant_id,entity_id,module) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id,reviewer_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
];
