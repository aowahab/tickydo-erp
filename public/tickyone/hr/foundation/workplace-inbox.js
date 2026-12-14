"use strict";

const { dayWindow } = require("../../public/tickyone/room-time");

const limit = 15;
const ownRead = (id, alias) => `NOT EXISTS (
  SELECT 1 FROM tickyone_inbox_read seen
  WHERE seen.tenant_id=${alias}.tenant_id AND seen.entity_id=${alias}.entity_id AND seen.subject_id=? AND seen.item_id=${id}
)`;

function notice(row, module, destination, title, status) {
  return {
    id: row.notice_id, module, destination, title, status, at: row.at, record: row.id,
    ...(row.day ? { day: row.day } : {}), ...(row.tag ? { tag: row.tag } : {}), actions: [],
  };
}

async function tickets(tx, claims, entity) {
  const self = claims.role === "employee";
  const id = "('ticket:' || t.id || ':' || CAST(e.seq AS TEXT))";
  const rows = await tx.all(`SELECT t.id,t.status,e.action,e.at,${id} AS notice_id
    FROM tickyone_ticket t JOIN tickyone_ticket_event e ON e.tenant_id=t.tenant_id AND e.entity_id=t.entity_id AND e.ticket_id=t.id
    WHERE t.tenant_id=? AND t.entity_id=?
      ${self ? `AND t.employee_id=? AND e.action IN ('ticket-start','ticket-comment','ticket-assign','ticket-resolve')
        AND (e.action<>'ticket-comment' OR e.actor_id<>?)` : `AND t.status='open' AND e.seq=(
          SELECT MAX(event.seq) FROM tickyone_ticket_event event WHERE event.tenant_id=t.tenant_id AND event.entity_id=t.entity_id
            AND event.ticket_id=t.id AND event.action IN ('ticket-submit','ticket-reopen')
        )`}
      AND ${ownRead(id, "t")}
    ORDER BY e.at DESC,t.id,e.seq DESC LIMIT ?`, [
    claims.tenantId, entity.id, ...(self ? [entity.employee_id, claims.subjectId] : []), claims.subjectId, limit,
  ]);
  const statuses = { "ticket-submit": "New", "ticket-reopen": "Reopened", "ticket-start": "Work started",
    "ticket-comment": "Reply", "ticket-assign": "Assigned", "ticket-resolve": "Resolved" };
  return rows.map((row) => notice(row, "helpdesk", "Helpdesk", self ? "Helpdesk update" : "Helpdesk ticket needs review", statuses[row.action]));
}

async function overdueTickets(tx, claims, entity, now) {
  const id = "('ticket-overdue:' || t.id || ':' || t.due_at)";
  const rows = await tx.all(`SELECT t.id,t.due_at AS at,${id} AS notice_id
    FROM tickyone_ticket t
    WHERE t.tenant_id=? AND t.entity_id=? AND t.status<>'resolved' AND t.due_at<?
      AND NOT EXISTS (
        SELECT 1 FROM tickyone_ticket_assignment a
        JOIN tickyone_subject s ON s.tenant_id=a.tenant_id AND s.id=a.subject_id AND s.enabled=1
        JOIN tickyone_grant g ON g.tenant_id=a.tenant_id AND g.entity_id=a.entity_id AND g.subject_id=a.subject_id AND g.role='hr'
        WHERE a.tenant_id=t.tenant_id AND a.entity_id=t.entity_id AND a.ticket_id=t.id AND a.subject_id<>?
      ) AND ${ownRead(id, "t")}
    ORDER BY t.due_at,t.id LIMIT ?`, [claims.tenantId, entity.id, new Date(now).toISOString(), claims.subjectId, claims.subjectId, limit]);
  return rows.map((row) => ({
    ...notice(row, "helpdesk", "Helpdesk", "Helpdesk resolution overdue", "Overdue"), dueAt: row.at, overdue: true,
  }));
}

async function lunch(tx, claims, entity) {
  const self = claims.role === "employee";
  const id = "('meal:' || c.id || ':' || c.status)";
  const rows = await tx.all(`SELECT c.id,c.day,c.status,COALESCE(c.decided_at,c.submitted_at) AS at,${id} AS notice_id
    FROM tickyone_lunch_claim c WHERE c.tenant_id=? AND c.entity_id=?
      ${self ? "AND c.employee_id=? AND c.status<>'pending'" : "AND c.status='pending'"}
      AND ${ownRead(id, "c")}
    ORDER BY at DESC,c.id LIMIT ?`, [claims.tenantId, entity.id, ...(self ? [entity.employee_id] : []), claims.subjectId, limit]);
  return rows.map((row) => notice(row, "lunch", "Lunch", self ? "Meal claim decision" : "Meal claim needs review",
    { pending: "Pending", confirmed: "Confirmed", declined: "Declined" }[row.status]));
}

async function assets(tx, claims, entity) {
  const self = claims.role === "employee";
  const id = "('asset:' || h.id || '" + (self ? ":assigned" : ":return") + "')";
  const at = self ? "h.assigned_at" : "h.return_requested_at";
  const rows = await tx.all(`SELECT a.id,a.tag,${at} AS at,${id} AS notice_id
    FROM tickyone_asset_assignment h
    JOIN tickyone_asset a ON a.tenant_id=h.tenant_id AND a.entity_id=h.entity_id AND a.id=h.asset_id
    WHERE h.tenant_id=? AND h.entity_id=? AND h.returned_at IS NULL
      ${self ? "AND h.employee_id=? AND h.acknowledged_at IS NULL" : "AND h.return_requested_at IS NOT NULL"}
      AND ${ownRead(id, "h")}
    ORDER BY at DESC,h.id LIMIT ?`, [claims.tenantId, entity.id, ...(self ? [entity.employee_id] : []), claims.subjectId, limit]);
  return rows.map((row) => notice(row, "assets", "Assets", self ? "Asset ready for receipt" : "Asset return requested",
    self ? "Assigned" : "Return requested"));
}

async function transport(tx, claims, entity) {
  const id = "('trip:' || t.id || ':cancelled')";
  const rows = await tx.all(`SELECT t.id,t.day,t.cancelled_at AS at,${id} AS notice_id
    FROM tickyone_transport_reservation r
    JOIN tickyone_transport_trip t ON t.tenant_id=r.tenant_id AND t.entity_id=r.entity_id AND t.id=r.trip_id
    WHERE r.tenant_id=? AND r.entity_id=? AND r.employee_id=? AND r.cancelled_at IS NULL AND t.cancelled_at IS NOT NULL
      AND ${ownRead(id, "t")}
    ORDER BY at DESC,t.id LIMIT ?`, [claims.tenantId, entity.id, entity.employee_id, claims.subjectId, limit]);
  return rows.map((row) => notice(row, "transport", "Transport", "Shuttle trip cancelled", "Cancelled"));
}

async function policies(tx, claims, entity) {
  const rows = await tx.all(`SELECT d.id,v.title,v.version,v.decided_at AS at FROM tickyone_policy_document d
    JOIN tickyone_policy_version v ON v.tenant_id=d.tenant_id AND v.entity_id=d.entity_id AND v.document_id=d.id AND v.status='published'
    WHERE d.tenant_id=? AND d.entity_id=? AND d.audience='members' AND d.archived_at IS NULL AND v.acknowledgement_required=1
      AND NOT EXISTS (SELECT 1 FROM tickyone_policy_acknowledgement r
        WHERE r.tenant_id=d.tenant_id AND r.entity_id=d.entity_id AND r.document_id=d.id AND r.version=v.version AND r.subject_id=?)
    ORDER BY v.decided_at DESC,d.id LIMIT ?`, [claims.tenantId, entity.id, claims.subjectId, limit]);
  return rows.map((row) => ({
    ...notice({ ...row, notice_id: "policy:" + row.id + ":" + row.version }, "knowledge", "Policy Library", row.title, "Acknowledgement required"),
    version: row.version, requiresAcknowledgement: true,
  }));
}

async function courses(tx, claims, entity, now) {
  const rows = await tx.all(`SELECT c.id,c.title,a.due_on AS "dueOn",a.assigned_at AS at,a.completed_at AS "lessonsCompleted"
    FROM tickyone_course_assignment a
    JOIN tickyone_course c ON c.tenant_id=a.tenant_id AND c.entity_id=a.entity_id AND c.id=a.course_id AND c.status<>'draft'
    LEFT JOIN tickyone_course_certificate k ON k.tenant_id=a.tenant_id AND k.entity_id=a.entity_id
      AND k.course_id=a.course_id AND k.employee_id=a.employee_id
    WHERE a.tenant_id=? AND a.entity_id=? AND a.employee_id=?
      AND (a.completed_at IS NULL OR (c.pass_percent IS NOT NULL AND k.id IS NULL))
    ORDER BY a.due_on,c.id LIMIT ?`, [claims.tenantId, entity.id, entity.employee_id, limit]);
  return rows.map((row) => {
    const dueAt = new Date(Date.parse(dayWindow(row.dueOn)[1]) - 1).toISOString();
    const overdue = Date.parse(dueAt) < now;
    return {
      ...notice({ ...row, notice_id: "course:" + row.id }, "learning", "Learning Hub", row.title,
        overdue ? "Overdue" : row.lessonsCompleted ? "Assessment required" : "Course assigned"),
      dueAt, overdue, requiresAction: true,
    };
  });
}

async function inboxItems(tx, claims, entity, now) {
  if (!["hr", "employee"].includes(claims.role)) return [];
  const items = [];
  if (entity.modules.includes("helpdesk")) {
    items.push(...await tickets(tx, claims, entity));
    if (claims.role === "hr") items.push(...await overdueTickets(tx, claims, entity, now));
  }
  if (entity.modules.includes("lunch")) items.push(...await lunch(tx, claims, entity));
  if (entity.modules.includes("assets")) items.push(...await assets(tx, claims, entity));
  if (entity.modules.includes("transport") && claims.role === "employee") items.push(...await transport(tx, claims, entity));
  if (entity.modules.includes("knowledge") && claims.role === "employee") items.push(...await policies(tx, claims, entity));
  if (entity.modules.includes("learning") && claims.role === "employee") items.push(...await courses(tx, claims, entity, now));
  return items.sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id));
}

module.exports = { inboxItems };
