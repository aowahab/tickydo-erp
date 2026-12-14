"use strict";

const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { localInput, dayRange } = require("../../public/tickyone/room-time");
const { selected } = require("./modules");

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

async function overrideFor(tx, tenantId, entityId) {
  const row = await tx.get("SELECT enabled FROM tickyone_lunch_override WHERE tenant_id=? AND entity_id=?", [tenantId, entityId]);
  return Boolean(row?.enabled);
}

async function setOverride(tx, tenantId, entity, enabled) {
  if (!entity.modules.includes("lunch")) throw new AppError(403, "Enable Lunch for this company first.");
  if (typeof enabled !== "boolean") throw new AppError(400, "Choose whether to allow historical lunch corrections.");
  if (enabled === await overrideFor(tx, tenantId, entity.id)) return null;
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  await tx.run(`INSERT INTO tickyone_lunch_override (tenant_id,entity_id,enabled) VALUES (?,?,?)
    ON CONFLICT (tenant_id,entity_id) DO UPDATE SET enabled=excluded.enabled`, [tenantId, entity.id, Number(enabled)]);
  return revision;
}

const activeStaff = (entity) => JSON.parse(entity.content).staff
  .filter((person) => person.company === entity.id && person.status === "Active");

async function dailyRows(tx, tenantId, entity, day, self) {
  const staff = activeStaff(entity).filter(({ id }) => !self || id === entity.employee_id);
  const responses = await tx.all(`SELECT employee_id,choice FROM tickyone_lunch_response
    WHERE tenant_id=? AND entity_id=? AND day=?${self ? " AND employee_id=?" : ""}`,
  [tenantId, entity.id, day, ...(self ? [entity.employee_id] : [])]);
  const byEmployee = new Map(responses.map(({ employee_id, choice }) => [employee_id, choice]));
  return staff.map(({ id, code, name, site }) => ({ code, name, site, choice: byEmployee.get(id) ?? null }));
}

function responseCounts(rows) {
  const totals = { yes: 0, no: 0, unanswered: 0 };
  for (const { choice } of rows) totals[choice ?? "unanswered"]++;
  return totals;
}

async function dailyCounts(tx, tenantId, entity, day) {
  return responseCounts(await dailyRows(tx, tenantId, entity, day, false));
}

async function captureRosters(db, tenantId, clock = Date.now) {
  if (!validId(tenantId)) throw new AppError(400, "Choose a valid tenant ID.");
  const day = localInput(clock()).slice(0, 10);
  const candidates = await db.all(`SELECT m.entity_id AS id,m.modules
    FROM tickyone_module_selection m
    WHERE m.tenant_id=? AND NOT EXISTS (
      SELECT 1 FROM tickyone_lunch_roster r WHERE r.tenant_id=m.tenant_id AND r.entity_id=m.entity_id AND r.day=?
    ) ORDER BY m.entity_id`, [tenantId, day]);
  const captured = [];
  for (const { id } of candidates.filter(({ modules }) => selected(modules).includes("lunch"))) {
    const count = await db.tx(async (tx) => {
      const pg = db.kind === "pg";
      const current = await tx.get("SELECT id FROM tickyone_tenant WHERE id=?" + (pg ? " FOR SHARE" : ""), [tenantId]);
      if (!current) return null;
      const entity = await tx.get(`SELECT w.entity_id AS id,w.content,m.modules,p.cutoff
        FROM tickyone_company_workspace w
        JOIN tickyone_module_selection m ON m.tenant_id=w.tenant_id AND m.entity_id=w.entity_id
        LEFT JOIN tickyone_lunch_policy p ON p.tenant_id=w.tenant_id AND p.entity_id=w.entity_id
        WHERE w.tenant_id=? AND w.entity_id=?` + (pg ? " FOR UPDATE OF w" : ""), [tenantId, id]);
      if (!entity || !selected(entity.modules).includes("lunch")) return null;
      const now = clock();
      const [currentDay, time] = localInput(now).split("T");
      if (currentDay !== day || time < (entity.cutoff ?? "11:00")) return null;
      const scope = [tenantId, id, day];
      const inserted = await tx.get(`INSERT INTO tickyone_lunch_roster (tenant_id,entity_id,day,captured_at)
        VALUES (?,?,?,?) ON CONFLICT DO NOTHING RETURNING day`, [...scope, new Date(now).toISOString()]);
      if (!inserted) return null;
      const staff = activeStaff(entity);
      for (let offset = 0; offset < staff.length; offset += 100) {
        const chunk = staff.slice(offset, offset + 100);
        await tx.run(`INSERT INTO tickyone_lunch_roster_member (tenant_id,entity_id,day,employee_id,employee_snapshot)
          VALUES ${chunk.map(() => "(?,?,?,?,?)").join(",")}`,
        chunk.flatMap((person) => [...scope, person.id, JSON.stringify(identity(person))]));
      }
      return staff.length;
    });
    if (count !== null) captured.push({ entityId: id, count });
  }
  return { day, captured };
}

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
    const rows = await dailyRows(tx, claims.tenantId, entity, day, self);
    rows.sort((a, b) => a.name.localeCompare(b.name) || a.code.localeCompare(b.code));
    companies.push({
      company: entity.name, cutoff, rows,
      ...(self ? { canRespond: rows.length > 0 && time < cutoff } : { totals: responseCounts(rows) }),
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

async function correct(tx, claims, actor, entity, values) {
  const { tenantId, role, subjectId } = claims;
  if (role !== "hr" || !await overrideFor(tx, tenantId, entity.id)) {
    throw new AppError(403, "Historical lunch corrections are unavailable.");
  }
  const { day, employeeId, choice } = values;
  if (!validId(employeeId) || !dayRange(day, day, 1) || !["yes", "no"].includes(choice)) {
    throw new AppError(400, "Choose a submitted lunch response and a replacement choice.");
  }
  const reason = safeLabel(values.reason);
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const now = Date.now();
  const [today, time] = localInput(now).split("T");
  if (day > today || (day === today && time < await cutoffFor(tx, tenantId, entity.id))) {
    throw new AppError(409, "Wait until the lunch response window closes.");
  }
  const scope = [tenantId, entity.id];
  const target = await tx.get("SELECT choice FROM tickyone_lunch_response WHERE tenant_id=? AND entity_id=? AND day=? AND employee_id=?",
    [...scope, day, employeeId]);
  if (!target) throw new AppError(404, "Submitted response unavailable.");
  if (target.choice === choice) throw new AppError(409, "Choose a different response.");
  const id = crypto.randomUUID();
  const at = new Date(now).toISOString();
  await tx.run(`INSERT INTO tickyone_lunch_correction
    (tenant_id,entity_id,id,day,employee_id,subject_id,before_choice,after_choice,reason,corrected_at,revision)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [...scope, id, day, employeeId, subjectId, target.choice, choice, reason, at, revision]);
  await tx.run("UPDATE tickyone_lunch_response SET choice=?,updated_at=? WHERE tenant_id=? AND entity_id=? AND day=? AND employee_id=?",
    [choice, at, ...scope, day, employeeId]);
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,'lunch-correct',?,?)`, [...scope, crypto.randomUUID(), subjectId, actor, id, at]);
  entity.revision = revision;
}

async function history(tx, claims, workspaces, values) {
  if (claims.role !== "hr") throw new AppError(403, "Only company HR can view lunch history.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) {
    throw new AppError(400, "Choose a company.");
  }
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("lunch"));
  if (!entity) throw new AppError(403, "Lunch is unavailable for this selection.");
  const { from, through, employeeCode } = values;
  const [today, time] = localInput(Date.now()).split("T");
  if (!dayRange(from, through, 31) || through > today) {
    throw new AppError(400, "Choose up to 31 days ending today or earlier (Dhaka).");
  }
  const staff = new Map(JSON.parse(entity.content).staff.filter(({ company }) => company === entity.id).map((person) => [person.id, person]));
  const code = employeeCode !== undefined ? safeLabel(employeeCode).toUpperCase() : null;
  const selected = code ? [...staff.values()].find(({ code: staffCode }) => staffCode === code)?.id ?? null : null;
  const bounds = [claims.tenantId, entity.id, from, through];
  const reportBounds = code ? [...bounds, selected] : bounds;
  const entries = await tx.all(`SELECT 0 AS entry_type,day,NULL AS employee_id,NULL AS choice,NULL AS employee_snapshot,captured_at,NULL AS correction
    FROM tickyone_lunch_roster WHERE tenant_id=? AND entity_id=? AND day>=? AND day<=?
    UNION ALL
    SELECT 1,r.day,r.employee_id,r.choice,r.employee_snapshot,NULL,
      (SELECT c.reason FROM tickyone_lunch_correction c
        WHERE c.tenant_id=r.tenant_id AND c.entity_id=r.entity_id AND c.day=r.day AND c.employee_id=r.employee_id
        ORDER BY c.revision DESC LIMIT 1)
    FROM tickyone_lunch_response r WHERE r.tenant_id=? AND r.entity_id=? AND r.day>=? AND r.day<=?${code ? " AND r.employee_id=?" : ""}
    UNION ALL
    SELECT 1,m.day,m.employee_id,NULL,m.employee_snapshot,NULL,NULL FROM tickyone_lunch_roster_member m
    WHERE m.tenant_id=? AND m.entity_id=? AND m.day>=? AND m.day<=?${code ? " AND m.employee_id=?" : ""}
      AND NOT EXISTS (SELECT 1 FROM tickyone_lunch_response r
        WHERE r.tenant_id=m.tenant_id AND r.entity_id=m.entity_id AND r.day=m.day AND r.employee_id=m.employee_id)
    ORDER BY entry_type,day DESC,employee_id LIMIT ?`, [...bounds, ...reportBounds, ...reportBounds, historyLimit + 32]);
  const responses = entries.filter(({ entry_type }) => entry_type === 1);
  if (responses.length > historyLimit) throw new AppError(422, "More than 10,000 entries. Narrow the dates or enter an employee code.");
  const enabled = await overrideFor(tx, claims.tenantId, entity.id);
  const canCorrectToday = enabled && time >= await cutoffFor(tx, claims.tenantId, entity.id);
  const rosters = entries.filter(({ entry_type }) => entry_type === 0).map(({ day, captured_at }) => ({ day, capturedAt: captured_at }));
  const rows = responses.map(({ day, employee_id, choice, employee_snapshot, correction }) => {
    const person = staff.get(employee_id);
    const details = employee_snapshot ? JSON.parse(employee_snapshot) : person ? identity(person) : { code: employee_id };
    return { day, choice, ...details, identitySource: !choice ? "roster" : employee_snapshot ? "recorded" : person ? "current" : "id-only",
      ...(correction ? { correction } : {}), ...(enabled && choice && (day < today || canCorrectToday) ? { correctionEmployeeId: employee_id } : {}) };
  });
  return { company: entity.name, from, through, rows, rosters };
}

module.exports = { cutoffFor, setCutoff, overrideFor, setOverride, list, respond, correct, history, captureRosters, dailyCounts };
