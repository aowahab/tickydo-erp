"use strict";

const { randomBytes, randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { localInput, dayWindow } = require("../../public/tickyone/room-time");

const pageSize = 50;
const utcPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const referencePattern = /^[0-9A-F]{16}$/;
const roles = ["hr", "employee"];
const isDay = (day) => typeof day === "string" && Boolean(dayWindow(day));
const businessDay = (now) => localInput(now).slice(0, 10);
const isActive = (entity) => JSON.parse(entity.content).staff
  .some(({ id, company, status }) => id === entity.employee_id && company === entity.id && status === "Active");

async function list(tx, claims, workspaces, values) {
  const { role, tenantId } = claims;
  if (!roles.includes(role)) throw new AppError(403, "Visitor access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) {
    throw new AppError(400, "Choose a company.");
  }
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("visitors"));
  if (!entity) throw new AppError(403, "Visitors are unavailable for this selection.");
  const today = businessDay(Date.now());
  const day = values.day ?? today;
  if (!isDay(day)) throw new AppError(400, "Choose a valid date.");
  const { cursor, siteId } = values;
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !utcPattern.test(cursor.at))) {
    throw new AppError(400, "Invalid page cursor.");
  }
  const search = values.reference;
  const reference = typeof search === "string" ? search.trim().toUpperCase() : "";
  if (search !== undefined && !referencePattern.test(reference)) throw new AppError(400, "Enter the 16-character visitor reference.");

  const scope = [tenantId, entity.id];
  const sites = await tx.all("SELECT id,name FROM tickyone_site WHERE tenant_id=? AND entity_id=? ORDER BY name,id", scope);
  if (siteId !== undefined && !sites.some(({ id }) => id === siteId)) throw new AppError(404, "Site unavailable in this company.");
  const self = role === "employee";
  // A reference finds the record even if the visit was scheduled on an earlier day.
  const where = [reference ? "v.reference=?" : "v.day=?"];
  const args = [...scope, reference || day];
  if (self) {
    where.push("v.host_employee_id=?");
    args.push(entity.employee_id);
  }
  if (siteId) {
    where.push("v.site_id=?");
    args.push(siteId);
  }
  if (cursor) {
    where.push("(v.created_at<? OR (v.created_at=? AND v.id<?))");
    args.push(cursor.at, cursor.at, cursor.id);
  }
  const rows = await tx.all(`SELECT v.id,v.visitor,v.reference,v.day,v.purpose,v.status,v.created_at AS "createdAt",
      v.checked_in_at AS "checkedInAt",v.checked_out_at AS "checkedOutAt",v.cancelled_at AS "cancelledAt",
      s.name AS site,h.name AS host
    FROM tickyone_visit v
    JOIN tickyone_site s ON s.tenant_id=v.tenant_id AND s.entity_id=v.entity_id AND s.id=v.site_id
    JOIN tickyone_subject h ON h.tenant_id=v.tenant_id AND h.id=v.host_subject_id
    WHERE v.tenant_id=? AND v.entity_id=? AND ${where.join(" AND ")}
    ORDER BY v.created_at DESC,v.id DESC LIMIT ?`, [...args, pageSize + 1]);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row }));
  const last = entries.at(-1);
  return {
    day, today, sites: sites.map((site) => ({ ...site })), entries,
    canPlan: self && isActive(entity), next: rows.length > pageSize ? { id: last.id, at: last.createdAt } : null,
  };
}

async function change(tx, claims, actor, entity, action, values) {
  const { tenantId, subjectId, role } = claims;
  const planning = action === "visit-create";
  if (!roles.includes(role) || (planning && role !== "employee") ||
      (["visit-check-in", "visit-check-out"].includes(action) && role !== "hr")) {
    throw new AppError(403, "Visitor change access denied.");
  }
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const now = Date.now();
  const today = businessDay(now);
  const at = new Date(now).toISOString();
  const scope = [tenantId, entity.id];
  const id = planning ? randomUUID() : values.id;
  if (planning) {
    if (!isActive(entity)) throw new AppError(403, "An active employee assignment is required.");
    const { day, siteId } = values;
    if (!isDay(day) || day < today) throw new AppError(400, "Choose today or a future date in Dhaka.");
    if (!validId(siteId) || !await tx.get("SELECT id FROM tickyone_site WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, siteId])) {
      throw new AppError(404, "Site unavailable in this company.");
    }
    const created = await tx.get(`INSERT INTO tickyone_visit
      (tenant_id,entity_id,id,site_id,host_employee_id,host_subject_id,visitor,purpose,reference,day,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,'planned',?) ON CONFLICT DO NOTHING RETURNING id`,
    [...scope, id, siteId, entity.employee_id, subjectId, safeLabel(values.visitor), safeLabel(values.purpose),
      randomBytes(8).toString("hex").toUpperCase(), day, at]);
    if (!created) throw new AppError(409, "Could not issue a unique reference. Try again.");
  } else {
    const self = role === "employee";
    const visit = validId(id) && await tx.get(`SELECT day,status FROM tickyone_visit
      WHERE tenant_id=? AND entity_id=? AND id=?${self ? " AND host_employee_id=?" : ""}`,
    [...scope, id, ...(self ? [entity.employee_id] : [])]);
    if (!visit) throw new AppError(404, "Visit unavailable.");
    const required = action === "visit-check-out" ? "checked-in" : "planned";
    if (visit.status !== required) throw new AppError(409, "This action is unavailable at the visit's current status.");
    if (action === "visit-check-in" && visit.day !== today) throw new AppError(409, "Check-in is available on the scheduled Dhaka date.");
    const state = {
      "visit-check-in": ["checked-in", "checked_in_at"],
      "visit-check-out": ["checked-out", "checked_out_at"],
      "visit-cancel": ["cancelled", "cancelled_at"],
    }[action];
    await tx.run(`UPDATE tickyone_visit SET status=?,${state[1]}=? WHERE tenant_id=? AND entity_id=? AND id=?`, [state[0], at, ...scope, id]);
  }
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
}

module.exports = { list, change };
