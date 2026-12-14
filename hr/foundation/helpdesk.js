"use strict";

const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { ticketCategories, ticketStatuses, ticketTransitions, normalizeTicketTargets, ticketDue } = require("../../public/tickyone/workspace");

const pageSize = 30;
const eventPageSize = 40;
const permittedRoles = ["hr", "employee"];
const queueFields = `t.id,t.title,t.category,t.status,t.created_at AS "createdAt",t.updated_at AS "updatedAt",
  t.due_at AS "dueAt",t.resolved_at AS "resolvedAt",s.name AS requester,assignee.id AS "assigneeId",assignee.name AS assignee`;
const assignmentJoin = `LEFT JOIN tickyone_ticket_assignment a ON a.tenant_id=t.tenant_id AND a.entity_id=t.entity_id AND a.ticket_id=t.id
  LEFT JOIN tickyone_grant g ON g.tenant_id=a.tenant_id AND g.entity_id=a.entity_id AND g.subject_id=a.subject_id AND g.role='hr'
  LEFT JOIN tickyone_subject assignee ON assignee.tenant_id=g.tenant_id AND assignee.id=g.subject_id AND assignee.enabled=1`;
const orderTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

async function targets(tx, tenantId, entityId) {
  const rows = await tx.all("SELECT category,hours FROM tickyone_ticket_policy WHERE tenant_id=? AND entity_id=?", [tenantId, entityId]);
  return Object.fromEntries(rows.map(({ category, hours }) => [category, hours]));
}

async function setTargets(tx, tenantId, entity, hours) {
  if (!entity.modules.includes("helpdesk")) throw new AppError(403, "Enable Helpdesk for this company first.");
  const desired = normalizeTicketTargets(hours);
  if (!desired) throw new AppError(400, "Use whole hours from 0 to 720 for each ticket category.");
  const current = await targets(tx, tenantId, entity.id);
  const changed = Object.keys(ticketCategories).filter((category) => desired[category] !== current[category]);
  if (!changed.length) return null;
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  for (const category of changed) {
    const scope = [tenantId, entity.id, category];
    if (desired[category]) await tx.run(`INSERT INTO tickyone_ticket_policy (tenant_id,entity_id,category,hours)
      VALUES (?,?,?,?) ON CONFLICT (tenant_id,entity_id,category) DO UPDATE SET hours=excluded.hours`, [...scope, desired[category]]);
    else await tx.run("DELETE FROM tickyone_ticket_policy WHERE tenant_id=? AND entity_id=? AND category=?", scope);
  }
  return revision;
}

async function operators(tx, tenantId, entityId) {
  const rows = await tx.all(`SELECT s.id,s.name FROM tickyone_grant g
    JOIN tickyone_subject s ON s.tenant_id=g.tenant_id AND s.id=g.subject_id AND s.enabled=1
    WHERE g.tenant_id=? AND g.entity_id=? AND g.role='hr' ORDER BY s.name,s.id`, [tenantId, entityId]);
  return rows.map((row) => ({ ...row }));
}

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
  const { status, category, cursor, assignment, overdue } = values;
  if ((status !== undefined && (typeof status !== "string" || !Object.hasOwn(ticketStatuses, status))) ||
      (category !== undefined && (typeof category !== "string" || !Object.hasOwn(ticketCategories, category)))) {
    throw new AppError(400, "Choose a valid status and category.");
  }
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !orderTime.test(cursor.at))) {
    throw new AppError(400, "Invalid page cursor.");
  }
  if (assignment !== undefined && (claims.role !== "hr" || !["mine", "unassigned"].includes(assignment))) {
    throw new AppError(400, "Choose a valid assignment filter.");
  }
  if (overdue !== undefined && (claims.role !== "hr" || typeof overdue !== "boolean")) throw new AppError(400, "Invalid overdue filter.");
  const scope = accessScope(claims, entity);
  const at = new Date().toISOString();
  const rows = await tx.all(`SELECT ${queueFields} FROM tickyone_ticket t
    JOIN tickyone_subject s ON s.tenant_id=t.tenant_id AND s.id=t.requester_id
    ${assignmentJoin}
    WHERE t.tenant_id=? AND t.entity_id=?${scope.sql}${status ? " AND t.status=?" : ""}${category ? " AND t.category=?" : ""}
      ${assignment === "mine" ? "AND assignee.id=?" : assignment === "unassigned" ? "AND assignee.id IS NULL" : ""}
      ${overdue ? "AND t.status<>'resolved' AND t.due_at<?" : ""}
      ${cursor ? "AND (t.created_at<? OR (t.created_at=? AND t.id<?))" : ""}
    ORDER BY t.created_at DESC,t.id DESC LIMIT ?`,
  [...scope.args, ...(status ? [status] : []), ...(category ? [category] : []),
    ...(assignment === "mine" ? [claims.subjectId] : []), ...(overdue ? [at] : []),
    ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map(({ assigneeId, ...row }) => ({
    ...row, ...(claims.role === "hr" ? { assigneeId } : {}),
  }));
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
    ${assignmentJoin}
    WHERE t.tenant_id=? AND t.entity_id=?${scope.sql} AND t.id=?`, [...scope.args, id]);
  if (!ticket) throw new AppError(404, "Ticket unavailable.");
  const { last_event, assigneeId, ...record } = ticket;
  const events = await tx.all(`SELECT e.seq,e.action,e.message,e.at,e.due_at AS "dueAt",s.name AS actor
    FROM tickyone_ticket_event e JOIN tickyone_subject s ON s.tenant_id=e.tenant_id AND s.id=e.actor_id
    WHERE e.tenant_id=? AND e.entity_id=? AND e.ticket_id=? AND e.seq<=?
    ORDER BY e.seq DESC LIMIT ?`, [claims.tenantId, entity.id, id, Math.min(last_event, (before ?? Infinity) - 1), eventPageSize + 1]);
  const history = events.slice(0, eventPageSize).map((event) => ({ ...event }));
  return {
    ticket: { ...record, ...(claims.role === "hr" ? { assigneeId } : {}) }, history,
    next: events.length > eventPageSize ? history.at(-1).seq : null,
    ...(claims.role === "hr" ? { operators: await operators(tx, claims.tenantId, entity.id) } : {}),
  };
}

async function assign(tx, scope, entity, ticketId, assigneeId) {
  if (typeof assigneeId !== "string" || (assigneeId && !validId(assigneeId))) throw new AppError(400, "Choose an operator.");
  const assignee = assigneeId && (await operators(tx, scope[0], entity.id)).find(({ id }) => id === assigneeId);
  if (assigneeId && !assignee) throw new AppError(404, "Operator unavailable in this company.");
  const current = await tx.get("SELECT subject_id FROM tickyone_ticket_assignment WHERE tenant_id=? AND entity_id=? AND ticket_id=?", [...scope, ticketId]);
  if ((current?.subject_id || "") === assigneeId) throw new AppError(409, "Ticket assignment is already set.");
  if (assignee) await tx.run(`INSERT INTO tickyone_ticket_assignment (tenant_id,entity_id,ticket_id,subject_id)
    VALUES (?,?,?,?) ON CONFLICT (tenant_id,entity_id,ticket_id) DO UPDATE SET subject_id=excluded.subject_id`,
  [...scope, ticketId, assignee.id]);
  else await tx.run("DELETE FROM tickyone_ticket_assignment WHERE tenant_id=? AND entity_id=? AND ticket_id=?", [...scope, ticketId]);
  return assignee ? "Assigned to " + assignee.name : "Assignment cleared";
}

async function change(tx, claims, actor, entity, action, values) {
  const { tenantId, subjectId, role } = claims;
  if (!permittedRoles.includes(role) ||
      (action === "ticket-submit" && role !== "employee") ||
      (["ticket-start", "ticket-resolve", "ticket-assign"].includes(action) && role !== "hr")) {
    throw new AppError(403, "Helpdesk change access denied.");
  }
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const now = Date.now();
  const at = new Date(now).toISOString();
  const scope = [tenantId, entity.id];
  const id = action === "ticket-submit" ? crypto.randomUUID() : values.id;
  let seq = 1;
  let note = null;
  let eventDue = null;
  if (action === "ticket-submit") {
    if (!isActive(entity)) throw new AppError(403, "An active employee assignment is required.");
    const { category } = values;
    if (typeof category !== "string" || !Object.hasOwn(ticketCategories, category)) throw new AppError(400, "Choose a valid category.");
    eventDue = ticketDue((await targets(tx, tenantId, entity.id))[category], now);
    await tx.run(`INSERT INTO tickyone_ticket
      (tenant_id,entity_id,id,employee_id,requester_id,title,description,category,status,created_at,updated_at,last_event,due_at)
      VALUES (?,?,?,?,?,?,?,?,'open',?,?,?,?)`,
    [...scope, id, entity.employee_id, subjectId, safeLabel(values.title), message(values.description), category, at, at, seq, eventDue]);
  } else {
    const readScope = accessScope(claims, entity);
    const found = validId(id) && await tx.get(`SELECT t.status,t.last_event,t.category,t.due_at FROM tickyone_ticket t
      WHERE t.tenant_id=? AND t.entity_id=?${readScope.sql} AND t.id=?`, [...readScope.args, id]);
    if (!found) throw new AppError(404, "Ticket unavailable.");
    const transition = ticketTransitions[action];
    if (transition ? !transition.from.includes(found.status) : found.status === "resolved") {
      throw new AppError(409, "This action is unavailable at the ticket's current status.");
    }
    if (action === "ticket-assign") note = await assign(tx, scope, entity, id, values.assigneeId);
    else if (action !== "ticket-start") note = message(values.message);
    const due = action === "ticket-reopen" ? ticketDue((await targets(tx, tenantId, entity.id))[found.category], now) : found.due_at;
    const resolved = action === "ticket-resolve" ? at : null;
    if (action === "ticket-resolve" || action === "ticket-reopen") eventDue = due;
    seq = found.last_event + 1;
    await tx.run("UPDATE tickyone_ticket SET status=?,updated_at=?,last_event=?,due_at=?,resolved_at=? WHERE tenant_id=? AND entity_id=? AND id=?",
      [transition?.to ?? found.status, at, seq, due, resolved, ...scope, id]);
  }
  await tx.run(`INSERT INTO tickyone_ticket_event (tenant_id,entity_id,ticket_id,seq,actor_id,action,message,at,due_at)
    VALUES (?,?,?,?,?,?,?,?,?)`, [...scope, id, seq, subjectId, action, note, at, eventDue]);
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, crypto.randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
}

module.exports = { list, detail, change, targets, setTargets };
