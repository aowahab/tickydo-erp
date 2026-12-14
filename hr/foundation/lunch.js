"use strict";

const { AppError } = require("../../lib/errors");
const { validId } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { localInput, dayRange } = require("../../public/tickyone/room-time");

const historyLimit = 10000;
const identity = ({ code, name, site }) => ({ code, name, site });

async function cutoffFor(tx, tenantId, entityId) {
  const row = await tx.get("SELECT cutoff FROM tickyone_lunch_policy WHERE tenant_id=? AND entity_id=?", [tenantId, entityId]);
  return row?.cutoff ?? "11:00";
}

async function setCutoff(tx, tenantId, entity, cutoff) {
  if (!entity.modules.includes("lunch")) throw new AppError(403, "Enable Lunch for this company first.");
  if (typeof cutoff !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(cutoff)) {
    throw new AppError(400, "Enter a valid Dhaka cutoff time.");
  }
  if (cutoff === await cutoffFor(tx, tenantId, entity.id)) return null;
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  await tx.run(`INSERT INTO tickyone_lunch_policy (tenant_id,entity_id,cutoff) VALUES (?,?,?)
    ON CONFLICT (tenant_id,entity_id) DO UPDATE SET cutoff=excluded.cutoff`, [tenantId, entity.id, cutoff]);
  return revision;
}

const activeStaff = (entity) => JSON.parse(entity.content).staff
  .filter((person) => person.company === entity.id && person.status === "Active");

async function list(tx, claims, workspaces, values = {}) {
  if (!["hr", "employee"].includes(claims.role)) throw new AppError(403, "Lunch access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new AppError(400, "Invalid company selection.");
  const selected = workspaces.filter(({ id, modules }) => modules.includes("lunch") && (!values.entityId || id === values.entityId));
  if (!selected.length) throw new AppError(403, "Lunch is unavailable for this selection.");
  const [day, time] = localInput(Date.now()).split("T");
  const companies = [];
  for (const entity of selected) {
    const cutoff = await cutoffFor(tx, claims.tenantId, entity.id);
    const self = claims.role === "employee";
    const staff = activeStaff(entity).filter(({ id }) => !self || id === entity.employee_id);
    const responses = await tx.all(`SELECT employee_id,choice FROM tickyone_lunch_response
      WHERE tenant_id=? AND entity_id=? AND day=?${self ? " AND employee_id=?" : ""}`,
    [claims.tenantId, entity.id, day, ...(self ? [entity.employee_id] : [])]);
    const byEmployee = new Map(responses.map(({ employee_id, choice }) => [employee_id, choice]));
    const rows = staff.map(({ id, code, name, site }) => ({ code, name, site, choice: byEmployee.get(id) ?? null }));
    rows.sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
    const totals = { yes: 0, no: 0, unanswered: 0 };
    for (const row of rows) totals[row.choice ?? "unanswered"]++;
    companies.push({
      company: entity.name, cutoff, rows,
      ...(self ? { canRespond: rows.length > 0 && time < cutoff } : { totals }),
    });
  }
  return { day, companies };
}

async function respond(tx, claims, actor, entity, values) {
  if (claims.role !== "employee") throw new AppError(403, "Only employees may submit a lunch response.");
  if (values.employeeId !== undefined && values.employeeId !== entity.employee_id) throw new AppError(403, "Employee access denied.");
  if (!["yes", "no"].includes(values.choice)) throw new AppError(400, "Choose Yes or No.");
  const person = activeStaff(entity).find(({ id }) => id === entity.employee_id);
  if (!person) {
    throw new AppError(403, "An active employee assignment is required.");
  }
  const revision = await advanceCompanyRevision(tx, claims.tenantId, entity);
  const now = Date.now();
  const [day, time] = localInput(now).split("T");
  if (values.day !== day) throw new AppError(409, "The lunch date changed. Refresh and try again.");
  const cutoff = await cutoffFor(tx, claims.tenantId, entity.id);
  if (time >= cutoff) throw new AppError(409, "The lunch response window has closed.");
  const at = new Date(now).toISOString();
  const saved = await tx.get(`INSERT INTO tickyone_lunch_response
    (tenant_id,entity_id,day,employee_id,choice,actor_id,updated_at,employee_snapshot) VALUES (?,?,?,?,?,?,?,?)
    ON CONFLICT (tenant_id,entity_id,day,employee_id) DO UPDATE SET choice=excluded.choice,
      actor_id=excluded.actor_id,updated_at=excluded.updated_at,employee_snapshot=excluded.employee_snapshot
      WHERE tickyone_lunch_response.choice<>excluded.choice RETURNING employee_id`,
  [claims.tenantId, entity.id, day, entity.employee_id, values.choice, claims.subjectId, at, JSON.stringify(identity(person))]);
  if (saved) await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`,
  [claims.tenantId, entity.id, crypto.randomUUID(), claims.subjectId, actor, "lunch-" + values.choice, day + ":" + entity.employee_id, at]);
  entity.revision = revision;
}

async function history(tx, claims, workspaces, values) {
  if (claims.role !== "hr") throw new AppError(403, "Only company HR can view lunch history.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) {
    throw new AppError(400, "Choose a company.");
  }
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("lunch"));
  if (!entity) throw new AppError(403, "Lunch is unavailable for this selection.");
  const { from, through } = values;
  const today = localInput(Date.now()).slice(0, 10);
  if (!dayRange(from, through, 31) || through > today) {
    throw new AppError(400, "Choose up to 31 days ending today or earlier (Dhaka).");
  }
  const responses = await tx.all(`SELECT day,employee_id,choice,employee_snapshot FROM tickyone_lunch_response
    WHERE tenant_id=? AND entity_id=? AND day>=? AND day<=? ORDER BY day DESC,employee_id LIMIT ?`,
  [claims.tenantId, entity.id, from, through, historyLimit + 1]);
  if (responses.length > historyLimit) throw new AppError(422, "More than 10,000 responses. Choose a shorter date range.");
  const staff = new Map(JSON.parse(entity.content).staff.filter(({ company }) => company === entity.id).map((person) => [person.id, person]));
  const rows = responses.map(({ day, employee_id, choice, employee_snapshot }) => {
    const person = staff.get(employee_id);
    const details = employee_snapshot ? JSON.parse(employee_snapshot) : person ? identity(person) : { code: employee_id };
    return { day, choice, ...details, identitySource: employee_snapshot ? "recorded" : person ? "current" : "id-only" };
  });
  return { company: entity.name, from, through, rows };
}

module.exports = { cutoffFor, setCutoff, list, respond, history };
