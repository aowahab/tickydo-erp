"use strict";

module.exports = [
  `CREATE TABLE tickyone_course (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL,
    lessons TEXT NOT NULL, lesson_count INTEGER NOT NULL CHECK (lesson_count BETWEEN 1 AND 3),
    status TEXT NOT NULL CHECK (status IN ('draft','published','archived')), created_at TEXT NOT NULL, published_at TEXT, archived_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,id),
    FOREIGN KEY (tenant_id,entity_id) REFERENCES tickyone_entity(tenant_id,id)
  )`,
  `CREATE TABLE tickyone_course_assignment (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, course_id TEXT NOT NULL, employee_id TEXT NOT NULL, employee_name TEXT NOT NULL,
    due_on TEXT NOT NULL, assigned_at TEXT NOT NULL, completed_lessons INTEGER NOT NULL DEFAULT 0 CHECK (completed_lessons BETWEEN 0 AND 3),
    completed_at TEXT,
    PRIMARY KEY (tenant_id,entity_id,course_id,employee_id),
    FOREIGN KEY (tenant_id,entity_id,course_id) REFERENCES tickyone_course(tenant_id,entity_id,id)
  )`,
  "CREATE INDEX tickyone_courses_feed ON tickyone_course (tenant_id,entity_id,status,created_at,id)",
  "CREATE INDEX tickyone_my_courses ON tickyone_course_assignment (tenant_id,entity_id,employee_id,due_on,course_id)",
];
