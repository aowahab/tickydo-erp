"use strict";

const { randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { validId } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { cutoffFor } = require("./lunch");
const { localInput, dayRange } = require("../../public/tickyone/room-time");
const { lunchClaimStatuses } = require("../../public/tickyone/workspace");

const pageSize = 50;
const utcPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const employee = (entity) => JSON.parse(entity.content).staff
  .find(({ id, company, status }) => id === entity.employee_id && company === entity.id && status === "Active");

function message(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 1200 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)) {
    throw new AppError(400, "Enter a message of up to 1,200 characters.");
  }
  return value.trim().replace(/\r\n?/g, "\n");
}

async function list(tx, claims, workspaces, values) {
  const { role, tenantId } = claims;
  if (!["hr", "employee"].includes(role)) throw new AppError(403, "Lunch claim access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) {
    throw new AppError(400, "Choose a company.");
  }
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("lunch"));
  if (!entity) throw new AppError(403, "Lunch is unavailable for this selection.");
  const [day, time] = localInput(Date.now()).split("T");
  const { from, through, status, cursor } = values;
  if (!dayRange(from, through, 31) || through > day) throw new AppError(400, "Choose up to 31 days ending today or earlier (Dhaka).");
  if (status !== undefined && (typeof status !== "string" || !Object.hasOwn(lunchClaimStatuses, status))) {
    throw new AppError(400, "Choose a valid claim status.");
  }
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !utcPattern.test(cursor.at))) {
    throw new AppError(400, "Invalid page cursor.");
  }
  const scope = [tenantId, entity.id];
  const self = role === "employee";
  const rows = await tx.all(`SELECT c.id,c.day,c.employee_snapshot AS "employeeSnapshot",c.status,c.message,
      c.submitted_at AS "submittedAt",c.decision_note AS "decisionNote",c.decided_at AS "decidedAt",s.name AS "decidedBy"
    FROM tickyone_lunch_claim c
    LEFT JOIN tickyone_subject s ON s.tenant_id=c.tenant_id AND s.id=c.decided_by
    WHERE c.tenant_id=? AND c.entity_id=? AND c.day>=? AND c.day<=?${self ? " AND c.employee_id=?" : ""}
      ${status ? "AND c.status=?" : ""}${cursor ? " AND (c.submitted_at<? OR (c.submitted_at=? AND c.id<?))" : ""}
    ORDER BY c.submitted_at DESC,c.id DESC LIMIT ?`, [...scope, from, through, ...(self ? [entity.employee_id] : []),
    ...(status ? [status] : []), ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map(({ employeeSnapshot, ...row }) => ({ ...row, employee: JSON.parse(employeeSnapshot) }));
  const last = entries.at(-1);
  let eligibleDays = [];
  if (self && employee(entity)) {
    const beforeCutoff = through === day && time < await cutoffFor(tx, tenantId, entity.id);
    eligibleDays = (await tx.all(`SELECT r.day FROM tickyone_lunch_response r
      WHERE r.tenant_id=? AND r.entity_id=? AND r.employee_id=? AND r.choice='yes'
        AND r.day>=? AND r.day${beforeCutoff ? "<" : "<="}?
        AND NOT EXISTS (SELECT 1 FROM tickyone_lunch_claim c
          WHERE c.tenant_id=r.tenant_id AND c.entity_id=r.entity_id AND c.employee_id=r.employee_id AND c.day=r.day)
      ORDER BY r.day DESC`, [...scope, entity.employee_id, from, through])).map(({ day }) => day);
  }
  return { entries, eligibleDays, next: rows.length > pageSize ? { at: last.submittedAt, id: last.id } : null };
}

async function change(tx, claims, actor, entity, action, values) {
  const { tenantId, subjectId, role } = claims;
  const submitting = action === "lunch-claim-submit";
  if (role !== (submitting ? "employee" : "hr")) throw new AppError(403, "Lunch claim change access denied.");
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const now = Date.now();
  const at = new Date(now).toISOString();
  const scope = [tenantId, entity.id];
  const id = submitting ? randomUUID() : values.id;
  if (submitting) {
    const person = employee(entity);
    if (!person) throw new AppError(403, "An active employee assignment is required.");
    const { day } = values;
    const [today, time] = localInput(now).split("T");
    if (!dayRange(day, day, 1) || day > today) throw new AppError(400, "Choose today or a past date in Dhaka.");
    if (day === today && time < await cutoffFor(tx, tenantId, entity.id)) {
      throw new AppError(409, "Wait until the lunch response cutoff.");
    }
    if (!await tx.get(`SELECT employee_id FROM tickyone_lunch_response
      WHERE tenant_id=? AND entity_id=? AND day=? AND employee_id=? AND choice='yes'`, [...scope, day, person.id])) {
      throw new AppError(409, "A recorded Yes response is required for that date.");
    }
    const saved = await tx.get(`INSERT INTO tickyone_lunch_claim
      (tenant_id,entity_id,id,day,employee_id,employee_snapshot,submitted_by,message,submitted_at,status)
      VALUES (?,?,?,?,?,?,?,?,?,'pending') ON CONFLICT DO NOTHING RETURNING id`,
    [...scope, id, day, person.id, JSON.stringify({ code: person.code, name: person.name }), subjectId, message(values.message), at]);
    if (!saved) throw new AppError(409, "A claim already exists for that date.");
  } else {
    const claim = validId(id) && await tx.get("SELECT status FROM tickyone_lunch_claim WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, id]);
    if (!claim) throw new AppError(404, "Lunch claim unavailable.");
    if (claim.status !== "pending") throw new AppError(409, "This lunch claim has already been decided.");
    const status = action === "lunch-claim-confirm" ? "confirmed" : "declined";
    await tx.run(`UPDATE tickyone_lunch_claim SET status=?,decided_by=?,decision_note=?,decided_at=?
      WHERE tenant_id=? AND entity_id=? AND id=?`, [status, subjectId, message(values.message), at, ...scope, id]);
  }
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
}

module.exports = { list, change };
