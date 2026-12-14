"use strict";

module.exports = [
  `CREATE TABLE tickyone_seat (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, site_id TEXT NOT NULL, name TEXT NOT NULL,
    PRIMARY KEY (tenant_id,entity_id,id),
    UNIQUE (tenant_id,entity_id,site_id,name),
    FOREIGN KEY (tenant_id,entity_id,site_id) REFERENCES tickyone_site(tenant_id,entity_id,id)
  )`,
  `CREATE TABLE tickyone_seat_booking (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, seat_id TEXT NOT NULL,
    employee_id TEXT NOT NULL, subject_id TEXT NOT NULL, day TEXT NOT NULL, created_at TEXT NOT NULL, cancelled_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,seat_id) REFERENCES tickyone_seat(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE UNIQUE INDEX tickyone_active_seat_day ON tickyone_seat_booking (tenant_id,entity_id,day,seat_id)
    WHERE cancelled_at IS NULL`,
  `CREATE UNIQUE INDEX tickyone_active_employee_seat_day ON tickyone_seat_booking (tenant_id,entity_id,day,employee_id)
    WHERE cancelled_at IS NULL`,
];
