"use strict";

const workspace = require("../../public/tickyone/workspace");
const { AppError } = require("../../lib/errors");
const moduleSelection = require("./modules");

const channelIds = Object.keys(workspace.channels);

function normalize(channels) {
  if (!Array.isArray(channels) || channels.some((id) => !channelIds.includes(id)) ||
      new Set(channels).size !== channels.length) throw new AppError(400, "Invalid notification channels.");
  return channelIds.filter((id) => channels.includes(id));
}

async function policy(tx, tenant, entity) {
  const row = await tx.get("SELECT channels FROM tickyone_notification_policy WHERE tenant_id=? AND entity_id=?", [tenant, entity]);
  return row ? JSON.parse(row.channels) : [];
}

async function preference(tx, tenant, entity, subject) {
  const row = await tx.get(`SELECT channels FROM tickyone_notification_preference
    WHERE tenant_id=? AND entity_id=? AND subject_id=?`, [tenant, entity, subject]);
  return row ? JSON.parse(row.channels) : [];
}

async function setPolicy(tx, tenant, entity, channels) {
  const current = await policy(tx, tenant, entity.id);
  if (current.length === channels.length && current.every((id) => channels.includes(id))) return null;
  const updated = await tx.get(`UPDATE tickyone_company_workspace SET revision=revision+1
    WHERE tenant_id=? AND entity_id=? AND revision=? RETURNING revision`, [tenant, entity.id, entity.revision]);
  if (!updated) throw new AppError(409, "Data changed. Refresh before retrying.");
  await tx.run(`INSERT INTO tickyone_notification_policy (tenant_id,entity_id,channels) VALUES (?,?,?)
    ON CONFLICT (tenant_id,entity_id) DO UPDATE SET channels=excluded.channels`, [tenant, entity.id, JSON.stringify(channels)]);
  return updated.revision;
}

async function setPreference(tx, tenant, entity, subject, channels) {
  await tx.run(`INSERT INTO tickyone_notification_preference (tenant_id,entity_id,subject_id,channels) VALUES (?,?,?,?)
    ON CONFLICT (tenant_id,entity_id,subject_id) DO UPDATE SET channels=excluded.channels`,
  [tenant, entity, subject, JSON.stringify(channels)]);
}

async function eligible(tx, tenant, entity, subject, module, employee) {
  const grant = await tx.get(`SELECT 1 AS allowed FROM tickyone_grant g
    JOIN tickyone_subject s ON s.tenant_id=g.tenant_id AND s.id=g.subject_id AND s.enabled=1
    WHERE g.tenant_id=? AND g.entity_id=? AND g.subject_id=?
      AND (g.role='hr' OR (g.role='employee' AND g.employee_id=? AND ?='leave'))
    LIMIT 1`, [tenant, entity, subject, employee, module]);
  if (!grant) return [];
  const allowed = await policy(tx, tenant, entity);
  if (!allowed.length) return [];
  const chosen = await preference(tx, tenant, entity, subject);
  return allowed.filter((channel) => chosen.includes(channel));
}

async function enqueueDecision(tx, tenant, entity, snapshot, event) {
  const list = workspace.reviewList(event.action);
  if (!list) return;
  const record = snapshot[list].find(({ id }) => id === event.record);
  if (!record?.authorId) return;
  const module = workspace.moduleForData(list);
  const channels = await eligible(tx, tenant, entity, record.authorId, module, record.employee);
  for (const channel of channels) {
    await tx.run(`INSERT INTO tickyone_notification_outbox
      (tenant_id,entity_id,subject_id,notice_id,module,employee_id,channel,status,created_at)
      VALUES (?,?,?,?,?,?,?,'queued',?)
      ON CONFLICT (tenant_id,entity_id,subject_id,notice_id,channel) DO NOTHING`,
    [tenant, entity, record.authorId, workspace.noticeId(list, record), module, record.employee, channel, event.at]);
  }
}

async function deliveries(tx, tenant, entity, subject) {
  return tx.all(`SELECT notice_id AS "noticeId",channel,status FROM tickyone_notification_outbox
    WHERE tenant_id=? AND entity_id=? AND subject_id=? ORDER BY channel`, [tenant, entity, subject]);
}

async function simulate(db, tenant) {
  if (db.kind !== "sqlite") throw new Error("The simulator requires a local SQLite database.");
  return db.tx(async (tx) => {
    const jobs = await tx.all(`SELECT q.*,m.modules FROM tickyone_notification_outbox q
      LEFT JOIN tickyone_module_selection m ON m.tenant_id=q.tenant_id AND m.entity_id=q.entity_id
      WHERE q.tenant_id=? AND q.status='queued'
      ORDER BY q.created_at,q.entity_id,q.subject_id,q.notice_id,q.channel LIMIT 100`, [tenant]);
    const totals = { simulated: 0, suppressed: 0 };
    for (const job of jobs) {
      const channels = moduleSelection.selected(job.modules).includes(job.module)
        ? await eligible(tx, tenant, job.entity_id, job.subject_id, job.module, job.employee_id) : [];
      const status = channels.includes(job.channel) ? "simulated" : "suppressed";
      await tx.run(`UPDATE tickyone_notification_outbox SET status=?,processed_at=?
        WHERE tenant_id=? AND entity_id=? AND subject_id=? AND notice_id=? AND channel=? AND status='queued'`,
      [status, new Date().toISOString(), tenant, job.entity_id, job.subject_id, job.notice_id, job.channel]);
      totals[status]++;
    }
    return totals;
  });
}

module.exports = { normalize, policy, preference, setPolicy, setPreference, enqueueDecision, deliveries, simulate };
