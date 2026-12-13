"use strict";

module.exports = [
  `ALTER TABLE tickyone_notification_outbox ADD COLUMN kind TEXT NOT NULL DEFAULT 'decision'
    CHECK (kind IN ('decision','escalation'))`,
];
