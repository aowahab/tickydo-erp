"use strict";

module.exports = [
  `CREATE TABLE tickyone_transport_trip (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, site_id TEXT NOT NULL,
    route TEXT NOT NULL, pickup TEXT NOT NULL, day TEXT NOT NULL, departure TEXT NOT NULL,
    capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 200), cancelled_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,site_id) REFERENCES tickyone_site(tenant_id,entity_id,id)
  )`,
  `CREATE UNIQUE INDEX tickyone_transport_active_trip ON tickyone_transport_trip (tenant_id,entity_id,day,departure,site_id,route)
    WHERE cancelled_at IS NULL`,
  `CREATE TABLE tickyone_transport_reservation (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, trip_id TEXT NOT NULL,
    employee_id TEXT NOT NULL, employee_snapshot TEXT NOT NULL, booked_at TEXT NOT NULL, cancelled_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,trip_id) REFERENCES tickyone_transport_trip(tenant_id,entity_id,id)
  )`,
  `CREATE UNIQUE INDEX tickyone_transport_active_employee ON tickyone_transport_reservation (tenant_id,entity_id,trip_id,employee_id)
    WHERE cancelled_at IS NULL`,
  `CREATE INDEX tickyone_transport_manifest ON tickyone_transport_reservation (tenant_id,entity_id,trip_id,booked_at,id)`,
  `CREATE INDEX tickyone_transport_schedule ON tickyone_transport_trip (tenant_id,entity_id,day,departure,id)`,
];
