"use strict";

module.exports = [
  "ALTER TABLE tickyone_ticket ADD COLUMN due_at TEXT",
  "ALTER TABLE tickyone_ticket ADD COLUMN resolved_at TEXT",
  "ALTER TABLE tickyone_ticket_event ADD COLUMN due_at TEXT",
  `CREATE TABLE tickyone_ticket_assignment (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, ticket_id TEXT NOT NULL, subject_id TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,ticket_id),
    FOREIGN KEY (tenant_id,entity_id,ticket_id) REFERENCES tickyone_ticket(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_ticket_policy (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, category TEXT NOT NULL,
    hours INTEGER NOT NULL CHECK (hours BETWEEN 1 AND 720),
    PRIMARY KEY (tenant_id,entity_id,category),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `UPDATE tickyone_ticket SET resolved_at=(
    SELECT MAX(e.at) FROM tickyone_ticket_event e
    WHERE e.tenant_id=tickyone_ticket.tenant_id AND e.entity_id=tickyone_ticket.entity_id
      AND e.ticket_id=tickyone_ticket.id AND e.action='ticket-resolve'
  ) WHERE status='resolved'`,
];
