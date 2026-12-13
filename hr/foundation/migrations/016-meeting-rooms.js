"use strict";

module.exports = [
  `CREATE TABLE tickyone_meeting_room (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, site_id TEXT NOT NULL,
    name TEXT NOT NULL, capacity INTEGER NOT NULL CHECK (capacity>0),
    PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,site_id,name),
    FOREIGN KEY (tenant_id,entity_id,site_id) REFERENCES tickyone_site(tenant_id,entity_id,id)
  )`,
  `CREATE TABLE tickyone_room_booking (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, room_id TEXT NOT NULL,
    subject_id TEXT NOT NULL, title TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
    created_at TEXT NOT NULL, cancelled_at TEXT, CHECK (starts_at<ends_at),
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id,room_id) REFERENCES tickyone_meeting_room(tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,subject_id) REFERENCES tickyone_subject(tenant_id,id)
  )`,
  `CREATE INDEX tickyone_room_active_window ON tickyone_room_booking (tenant_id,entity_id,room_id,starts_at,ends_at)
    WHERE cancelled_at IS NULL`,
  `CREATE INDEX tickyone_room_company_schedule ON tickyone_room_booking (tenant_id,entity_id,starts_at)`,
];
