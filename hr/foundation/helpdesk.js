"use strict";

const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { ticketCategories, ticketStatuses, ticketTransitions } = require("../../public/tickyone/workspace");

const pageSize = 30;
const eventPageSize = 40;
const permittedRoles = ["hr", "employee"];
const queueFields = 't.id,t.title,t.category,t.status,t.created_at AS "createdAt",t.updated_at AS "updatedAt",s.name AS requester';
const orderTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function companyFor(claims, workspaces, values) {
  if (!permittedRoles.includes(claims.role)) throw new AppError(403, "Helpdesk access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) {
    throw new AppError(400, "Choose a company.");
  }
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("helpdesk"));
  if (!entity) throw new AppError(403, "Helpdesk is unavailable for this selection.");
  return entity;
}

function accessScope(claims, entity) {
  return { sql: claims.role === "employee" ? " AND t.employee_id=?" : "",
    args: claims.role === "employee" ? [claims.tenantId, entity.id, entity.employee_id] : [claims.tenantId, entity.id] };
}

const isActive = (entity) => JSON.parse(entity.content).staff
  .some(({ id, company, status }) => id === entity.employee_id && company === entity.id && status === "Active");

function message(value) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > 3000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)) {
    throw new AppError(400, "Enter a message of up to 3,000 characters.");
  }
  return value.trim().replace(/\r\n?/g, "\n");
}

async function list(tx, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  const { status, category, cursor } = values;
  if ((status !== undefined && (typeof status !== "string" || !Object.hasOwn(ticketStatuses, status))) ||
      (category !== undefined && (typeof category !== "string" || !Object.hasOwn(ticketCategories, category)))) {
    throw new AppError(400, "Choose a valid status and category.");
  }
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !orderTime.test(cursor.at))) {
    throw new AppError(400, "Invalid page cursor.");
  }
  const scope = accessScope(claims, entity);
  const rows = await tx.all(`SELECT ${queueFields} FROM tickyone_ticket t
    JOIN tickyone_subject s ON s.tenant_id=t.tenant_id AND s.id=t.requester_id
    WHERE t.tenant_id=? AND t.entity_id=?${scope.sql}${status ? " AND t.status=?" : ""}${category ? " AND t.category=?" : ""}
      ${cursor ? "AND (t.created_at<? OR (t.created_at=? AND t.id<?))" : ""}
    ORDER BY t.created_at DESC,t.id DESC LIMIT ?`,
  [...scope.args, ...(status ? [status] : []), ...(category ? [category] : []),
    ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row }));
  const last = entries.at(-1);
  return {
    company: entity.name, entries, canSubmit: claims.role === "employee" && isActive(entity),
    next: rows.length > pageSize ? { at: last.createdAt, id: last.id } : null,
  };
}

async function detail(tx, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  const { id, before } = values;
  if (!validId(id) || (before !== undefined && (!Number.isSafeInteger(before) || before < 2))) {
    throw new AppError(400, "Choose a valid ticket and history page.");
  }
  const scope = accessScope(claims, entity);
  const ticket = await tx.get(`SELECT ${queueFields},t.description,t.last_event
    FROM tickyone_ticket t JOIN tickyone_subject s ON s.tenant_id=t.tenant_id AND s.id=t.requester_id
    WHERE t.tenant_id=? AND t.entity_id=?${scope.sql} AND t.id=?`, [...scope.args, id]);
  if (!ticket) throw new AppError(404, "Ticket unavailable.");
  const { last_event, ...record } = ticket;
  const events = await tx.all(`SELECT e.seq,e.action,e.message,e.at,s.name AS actor
    FROM tickyone_ticket_event e JOIN tickyone_subject s ON s.tenant_id=e.tenant_id AND s.id=e.actor_id
    WHERE e.tenant_id=? AND e.entity_id=? AND e.ticket_id=? AND e.seq<=?
    ORDER BY e.seq DESC LIMIT ?`, [claims.tenantId, entity.id, id, Math.min(last_event, (before ?? Infinity) - 1), eventPageSize + 1]);
  const history = events.slice(0, eventPageSize).map((event) => ({ ...event }));
  return { ticket: record, history, next: events.length > eventPageSize ? history.at(-1).seq : null };
}

async function change(tx, claims, actor, entity, action, values) {
  const { tenantId, subjectId, role } = claims;
  if (!permittedRoles.includes(role) ||
      (action === "ticket-submit" && role !== "employee") ||
      (["ticket-start", "ticket-resolve"].includes(action) && role !== "hr")) {
    throw new AppError(403, "Helpdesk change access denied.");
  }
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const at = new Date().toISOString();
  const scope = [tenantId, entity.id];
  const id = action === "ticket-submit" ? crypto.randomUUID() : values.id;
  let seq = 1;
  let note = null;
  if (action === "ticket-submit") {
    if (!isActive(entity)) throw new AppError(403, "An active employee assignment is required.");
    const { category } = values;
    if (typeof category !== "string" || !Object.hasOwn(ticketCategories, category)) throw new AppError(400, "Choose a valid category.");
    await tx.run(`INSERT INTO tickyone_ticket
      (tenant_id,entity_id,id,employee_id,requester_id,title,description,category,status,created_at,updated_at,last_event)
      VALUES (?,?,?,?,?,?,?,?,'open',?,?,?)`,
    [...scope, id, entity.employee_id, subjectId, safeLabel(values.title), message(values.description), category, at, at, seq]);
  } else {
    const readScope = accessScope(claims, entity);
    const found = validId(id) && await tx.get(`SELECT t.status,t.last_event FROM tickyone_ticket t
      WHERE t.tenant_id=? AND t.entity_id=?${readScope.sql} AND t.id=?`, [...readScope.args, id]);
    if (!found) throw new AppError(404, "Ticket unavailable.");
    const transition = ticketTransitions[action];
    if (transition ? !transition.from.includes(found.status) : found.status === "resolved") {
      throw new AppError(409, "This action is unavailable at the ticket's current status.");
    }
    if (action !== "ticket-start") note = message(values.message);
    seq = found.last_event + 1;
    await tx.run("UPDATE tickyone_ticket SET status=?,updated_at=?,last_event=? WHERE tenant_id=? AND entity_id=? AND id=?",
      [transition?.to ?? found.status, at, seq, ...scope, id]);
  }
  await tx.run(`INSERT INTO tickyone_ticket_event (tenant_id,entity_id,ticket_id,seq,actor_id,action,message,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, id, seq, subjectId, action, note, at]);
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, crypto.randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
}

module.exports = { list, detail, change };
