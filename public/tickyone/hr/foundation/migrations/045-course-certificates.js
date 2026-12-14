"use strict";

const { randomUUID } = require("node:crypto");

const statements = [
  `CREATE TABLE tickyone_course_certificate (
    tenant_id TEXT NOT NULL, entity_id TEXT NOT NULL, course_id TEXT NOT NULL, employee_id TEXT NOT NULL, id TEXT NOT NULL,
    course_title TEXT NOT NULL, employee_name TEXT NOT NULL, company_name TEXT NOT NULL,
    completed_at TEXT NOT NULL, issued_at TEXT NOT NULL, revoked_at TEXT, revocation_reason TEXT,
    PRIMARY KEY (tenant_id,entity_id,id), UNIQUE (tenant_id,entity_id,course_id,employee_id),
    FOREIGN KEY (tenant_id,entity_id,course_id,employee_id)
      REFERENCES tickyone_course_assignment(tenant_id,entity_id,course_id,employee_id)
  )`,
  "CREATE INDEX tickyone_certificate_history ON tickyone_course_certificate (tenant_id,entity_id,employee_id,completed_at,id)",
];

async function backfill(tx) {
  const issuedAt = new Date().toISOString();
  let after = ["", "", "", ""];
  while (true) {
    const rows = await tx.all(`SELECT a.tenant_id,a.entity_id,a.course_id,a.employee_id,a.employee_name,a.completed_at,
        c.title,e.name AS company
      FROM tickyone_course_assignment a
      JOIN tickyone_course c ON c.tenant_id=a.tenant_id AND c.entity_id=a.entity_id AND c.id=a.course_id
      JOIN tickyone_entity e ON e.tenant_id=a.tenant_id AND e.id=a.entity_id
      WHERE a.completed_at IS NOT NULL AND a.completed_lessons=c.lesson_count AND c.status<>'draft'
        AND (a.tenant_id,a.entity_id,a.course_id,a.employee_id)>(?,?,?,?)
      ORDER BY a.tenant_id,a.entity_id,a.course_id,a.employee_id LIMIT 100`, after);
    if (!rows.length) return;
    await tx.run(`INSERT INTO tickyone_course_certificate
      (tenant_id,entity_id,course_id,employee_id,id,course_title,employee_name,company_name,completed_at,issued_at)
      VALUES ${rows.map(() => "(?,?,?,?,?,?,?,?,?,?)").join(",")}
      ON CONFLICT (tenant_id,entity_id,course_id,employee_id) DO NOTHING`,
    rows.flatMap((row) => [row.tenant_id, row.entity_id, row.course_id, row.employee_id, randomUUID(),
      row.title, row.employee_name, row.company, row.completed_at, issuedAt]));
    const last = rows.at(-1);
    after = [last.tenant_id, last.entity_id, last.course_id, last.employee_id];
  }
}

module.exports = { statements, backfill };
