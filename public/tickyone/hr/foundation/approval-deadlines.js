"use strict";

const { AppError } = require("../../lib/errors");
const { approvalWorkflows, validApprovalHours, moduleForData, approvalDeadline } = require("../../public/tickyone/workspace");
const { advanceCompanyRevision } = require("./store");

async function read(tx, tenantId, entityId) {
  const rows = await tx.all("SELECT module,hours FROM tickyone_approval_deadline WHERE tenant_id=? AND entity_id=?",
    [tenantId, entityId]);
  return Object.fromEntries(rows.map(({ module, hours }) => [module, hours]));
}

async function update(tx, tenantId, entity, desired) {
  if (!desired || typeof desired !== "object" || Array.isArray(desired) ||
      Object.entries(desired).some(([module, hours]) => !Object.hasOwn(approvalWorkflows, module) || !validApprovalHours(hours))) {
    throw new AppError(400, "Use whole hours from 0 to 720 for each workflow.");
  }
  const changes = Object.keys(approvalWorkflows).map((module) => [module, desired[module] ?? 0])
    .filter(([module, hours]) => hours !== (entity.approvalHours[module] ?? 0));
  if (!changes.length) return null;
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  for (const [module, hours] of changes) {
    if (hours) {
      await tx.run(`INSERT INTO tickyone_approval_deadline (tenant_id,entity_id,module,hours) VALUES (?,?,?,?)
        ON CONFLICT (tenant_id,entity_id,module) DO UPDATE SET hours=excluded.hours`, [tenantId, entity.id, module, hours]);
      entity.approvalHours[module] = hours;
    } else {
      await tx.run("DELETE FROM tickyone_approval_deadline WHERE tenant_id=? AND entity_id=? AND module=?",
        [tenantId, entity.id, module]);
      delete entity.approvalHours[module];
    }
  }
  return revision;
}

async function dueDates(tx, tenantId, entity, items, data, now) {
  const deadlines = new Map();
  for (const list of ["leave", "pay", "exit"]) {
    const hours = entity.approvalHours[moduleForData(list)];
    if (!hours) continue;
    const records = new Map(data[list].map((record) => [record.id, record]));
    const tasks = items.filter((item) => item.list === list && (item.actions.length || item.escalation));
    const origins = new Map();
    const older = tasks.filter((item) => item.stage !== "final" && !records.get(item.record)?.submittedAt);
    for (let start = 0; start < older.length; start += 100) {
      const ids = older.slice(start, start + 100).map(({ record }) => record);
      const events = await tx.all(`SELECT record_id,MIN(at) AS at FROM tickyone_audit
        WHERE tenant_id=? AND entity_id=? AND action=? AND record_id IN (${ids.map(() => "?").join(",")})
        GROUP BY record_id`, [tenantId, entity.id, list, ...ids]);
      for (const event of events) origins.set(event.record_id, event.at);
    }
    for (const item of tasks) {
      const record = records.get(item.record);
      const deadline = approvalDeadline(hours, record, item.stage, now, origins.get(item.record));
      if (deadline) deadlines.set(item.id, deadline);
    }
  }
  return deadlines;
}

module.exports = { read, update, dueDates };
