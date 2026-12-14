"use strict";

const { randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { assetCategories, assetStates, assetConditions, assetTag } = require("../../public/tickyone/workspace");

const pageSize = 50;
const employeeActions = ["asset-acknowledge", "asset-request-return"];
const assetInventoryState = "CASE WHEN h.id IS NULL THEN a.state ELSE 'assigned' END";
const assignmentFields = `h.id AS "assignmentId",h.employee_snapshot AS "employeeSnapshot",h.assigned_at AS "assignedAt",
  h.acknowledged_at AS "acknowledgedAt",h.return_requested_at AS "returnRequestedAt",
  h.returned_at AS "returnedAt",h.return_condition AS "condition"`;

function companyFor(claims, workspaces, values) {
  if (!["hr", "employee"].includes(claims.role)) throw new AppError(403, "Asset access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) {
    throw new AppError(400, "Choose a company.");
  }
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("assets"));
  if (!entity) throw new AppError(403, "Assets are unavailable for this selection.");
  return entity;
}

function allocation({ employeeSnapshot, ...entry }) {
  return { ...entry, employee: employeeSnapshot ? JSON.parse(employeeSnapshot) : null };
}

async function list(tx, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  const { state, tag, after } = values;
  if ((state !== undefined && (typeof state !== "string" || !Object.hasOwn(assetStates, state))) ||
      (tag !== undefined && !assetTag(tag)) || (after !== undefined && (typeof after !== "string" || after !== assetTag(after)))) {
    throw new AppError(400, "Choose a valid asset status or tag.");
  }
  const self = claims.role === "employee";
  const currentState = self ? "CASE WHEN h.returned_at IS NULL THEN 'assigned' ELSE 'returned' END" : assetInventoryState;
  const assignment = self ? `h.id=(SELECT own.id FROM tickyone_asset_assignment own
    WHERE own.tenant_id=a.tenant_id AND own.entity_id=a.entity_id AND own.asset_id=a.id AND own.employee_id=?
    ORDER BY own.assignment_no DESC LIMIT 1)` : "h.returned_at IS NULL";
  const rows = await tx.all(`SELECT a.id,a.tag,a.name,a.category,s.name AS site,
      ${currentState} AS state,${assignmentFields}
    FROM tickyone_asset a
    JOIN tickyone_site s ON s.tenant_id=a.tenant_id AND s.entity_id=a.entity_id AND s.id=a.site_id
    ${self ? "JOIN" : "LEFT JOIN"} tickyone_asset_assignment h
      ON h.tenant_id=a.tenant_id AND h.entity_id=a.entity_id AND h.asset_id=a.id AND ${assignment}
    WHERE a.tenant_id=? AND a.entity_id=?
      ${state ? "AND " + currentState + "=?" : ""}${tag ? " AND a.tag LIKE ? ESCAPE '!'" : ""}${after ? " AND a.tag>?" : ""}
    ORDER BY a.tag LIMIT ?`, [...(self ? [entity.employee_id] : []), claims.tenantId, entity.id,
    ...(state ? [state] : []), ...(tag ? [assetTag(tag).replaceAll("_", "!_") + "%"] : []), ...(after ? [after] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map(allocation);
  return { company: entity.name, entries, next: rows.length > pageSize ? entries.at(-1).tag : null };
}

async function history(tx, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  const { id, cursor } = values;
  if (!validId(id) || (cursor !== undefined && (!Number.isSafeInteger(cursor) || cursor < 2))) {
    throw new AppError(400, "Choose a valid asset and history page.");
  }
  const self = claims.role === "employee";
  const scope = [claims.tenantId, entity.id, id];
  const asset = await tx.get(`SELECT a.id,a.tag,a.name FROM tickyone_asset a WHERE a.tenant_id=? AND a.entity_id=? AND a.id=?
    ${self ? `AND EXISTS (SELECT 1 FROM tickyone_asset_assignment h
      WHERE h.tenant_id=a.tenant_id AND h.entity_id=a.entity_id AND h.asset_id=a.id AND h.employee_id=?)` : ""}`,
  [...scope, ...(self ? [entity.employee_id] : [])]);
  if (!asset) throw new AppError(404, "Asset unavailable.");
  const rows = await tx.all(`SELECT h.assignment_no,${assignmentFields} FROM tickyone_asset_assignment h
    WHERE h.tenant_id=? AND h.entity_id=? AND h.asset_id=?${self ? " AND h.employee_id=?" : ""}
    ${cursor ? "AND h.assignment_no<?" : ""}
    ORDER BY h.assignment_no DESC LIMIT ?`, [...scope, ...(self ? [entity.employee_id] : []), ...(cursor ? [cursor] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map(({ assignment_no, ...row }) => allocation(row));
  return { asset: { ...asset }, entries, next: rows.length > pageSize ? rows[pageSize - 1].assignment_no : null };
}

async function register(tx, scope, id, values) {
  const tag = assetTag(values.tag);
  if (!tag) throw new AppError(400, "Use an asset tag of up to 32 letters, numbers, dashes or underscores.");
  if (typeof values.category !== "string" || !Object.hasOwn(assetCategories, values.category)) throw new AppError(400, "Choose an asset category.");
  if (!validId(values.siteId) || !await tx.get("SELECT id FROM tickyone_site WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, values.siteId])) {
    throw new AppError(404, "Site unavailable in this company.");
  }
  const inserted = await tx.get(`INSERT INTO tickyone_asset (tenant_id,entity_id,id,site_id,tag,name,category,state)
    VALUES (?,?,?,?,?,?,?,'available') ON CONFLICT DO NOTHING RETURNING id`,
  [...scope, id, values.siteId, tag, safeLabel(values.name), values.category]);
  if (!inserted) throw new AppError(409, "This asset tag already exists in the company.");
}

async function manage(tx, claims, entity, scope, id, action, values, at) {
  const self = claims.role === "employee";
  const asset = validId(id) && await tx.get(`SELECT a.state,h.id AS holder,h.employee_id,h.acknowledged_at,h.return_requested_at
    FROM tickyone_asset a LEFT JOIN tickyone_asset_assignment h
      ON h.tenant_id=a.tenant_id AND h.entity_id=a.entity_id AND h.asset_id=a.id AND h.returned_at IS NULL
    WHERE a.tenant_id=? AND a.entity_id=? AND a.id=?${self ? " AND h.employee_id=?" : ""}`,
  [...scope, id, ...(self ? [entity.employee_id] : [])]);
  if (!asset) throw new AppError(404, "Asset unavailable.");
  if (action === "asset-allocate") {
    if (asset.state !== "available" || asset.holder) throw new AppError(409, "Only available assets can be assigned.");
    const code = safeLabel(values.employeeCode).toUpperCase();
    const person = JSON.parse(entity.content).staff.find(({ company, code: value, status }) => company === entity.id && value === code && status === "Active");
    if (!person) throw new AppError(404, "Active employee unavailable in this company.");
    const sequence = await tx.get(`SELECT COALESCE(MAX(assignment_no),0)+1 AS next_number FROM tickyone_asset_assignment
      WHERE tenant_id=? AND entity_id=? AND asset_id=?`, [...scope, id]);
    await tx.run(`INSERT INTO tickyone_asset_assignment
      (tenant_id,entity_id,id,asset_id,employee_id,employee_snapshot,assigned_at,assignment_no) VALUES (?,?,?,?,?,?,?,?)`,
    [...scope, randomUUID(), id, person.id, JSON.stringify({ code: person.code, name: person.name }), at, sequence.next_number]);
  } else if (employeeActions.includes(action)) {
    const field = action === "asset-acknowledge" ? "acknowledged_at" : "return_requested_at";
    if (asset[field]) throw new AppError(409, "This action was already recorded.");
    await tx.run(`UPDATE tickyone_asset_assignment SET ${field}=? WHERE tenant_id=? AND entity_id=? AND id=?`, [at, ...scope, asset.holder]);
  } else if (action === "asset-return") {
    if (!asset.holder) throw new AppError(409, "Only assigned assets can be returned.");
    const { condition } = values;
    if (typeof condition !== "string" || !Object.hasOwn(assetConditions, condition)) throw new AppError(400, "Choose an asset return condition.");
    await tx.run("UPDATE tickyone_asset_assignment SET returned_at=?,return_condition=? WHERE tenant_id=? AND entity_id=? AND id=?",
      [at, condition, ...scope, asset.holder]);
    const state = condition === "good" ? "available" : "maintenance";
    await tx.run("UPDATE tickyone_asset SET state=? WHERE tenant_id=? AND entity_id=? AND id=?", [state, ...scope, id]);
  } else {
    const retire = action === "asset-retire";
    if (asset.holder || asset.state === "retired" || (!retire && asset.state !== "maintenance")) {
      throw new AppError(409, "This action is unavailable at the asset's current status.");
    }
    await tx.run("UPDATE tickyone_asset SET state=? WHERE tenant_id=? AND entity_id=? AND id=?", [retire ? "retired" : "available", ...scope, id]);
  }
}

async function change(tx, claims, actor, entity, action, values) {
  const { tenantId, subjectId, role } = claims;
  if (role !== (employeeActions.includes(action) ? "employee" : "hr")) throw new AppError(403, "Asset change access denied.");
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const at = new Date().toISOString();
  const scope = [tenantId, entity.id];
  const id = action === "asset-register" ? randomUUID() : values.id;
  if (action === "asset-register") await register(tx, scope, id, values);
  else await manage(tx, claims, entity, scope, id, action, values, at);
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
}

module.exports = { list, history, change };
