"use strict";

module.exports = [
  `CREATE TABLE tickyone_ticket (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL,
    employee_id TEXT NOT NULL, requester_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('it','workplace','hr','other')),
    status TEXT NOT NULL CHECK (status IN ('open','in-progress','resolved')),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, last_event INTEGER NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id),
    FOREIGN KEY (tenant_id,requester_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_ticket_event (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, ticket_id TEXT NOT NULL, seq INTEGER NOT NULL,
    actor_id TEXT NOT NULL, action TEXT NOT NULL, message TEXT, at TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,ticket_id,seq),
    FOREIGN KEY (tenant_id,entity_id,ticket_id) REFERENCES tickyone_ticket(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,actor_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_ticket_company_queue ON tickyone_ticket (tenant_id,entity_id,created_at,id)`,
  `CREATE INDEX tickyone_ticket_employee_queue ON tickyone_ticket (tenant_id,entity_id,employee_id,created_at,id)`,
];
