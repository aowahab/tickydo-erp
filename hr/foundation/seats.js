"use strict";

const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { localInput, dayWindow, dayRange } = require("../../public/tickyone/room-time");

const availabilityActions = ["seat-pause", "seat-resume"];
const validDay = (day) => typeof day === "string" && Boolean(dayWindow(day));
const dhakaDay = (now) => localInput(now).slice(0, 10);
const activeEmployee = (entity) => Boolean(entity.employee_id) && JSON.parse(entity.content).staff
  .some(({ id, company, status }) => id === entity.employee_id && company === entity.id && status === "Active");

async function list(tx, claims, workspaces, values = {}) {
  const { tenantId, role } = claims;
  if (!["hr", "reviewer", "employee"].includes(role)) throw new AppError(403, "Seat booking access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values) ||
      (values.entityId !== undefined && !validId(values.entityId))) throw new AppError(400, "Invalid desk filters.");
  const today = dhakaDay(Date.now());
  const day = values.day ?? today;
  if (!validDay(day)) throw new AppError(400, "Choose a valid booking date.");
  const selected = workspaces.filter(({ id, modules }) => modules.includes("seats") && (!values.entityId || id === values.entityId));
  if (!selected.length) throw new AppError(403, "Seat booking is unavailable for this selection.");
  const companies = [];
  for (const entity of selected) {
    const rows = await tx.all(`SELECT d.id,d.name,d.paused_at,s.name AS site,b.id AS booking_id,b.employee_id
      FROM tickyone_seat d
      JOIN tickyone_site s ON s.tenant_id=d.tenant_id AND s.entity_id=d.entity_id AND s.id=d.site_id
      LEFT JOIN tickyone_seat_booking b ON b.tenant_id=d.tenant_id AND b.entity_id=d.entity_id
        AND b.seat_id=d.id AND b.day=? AND b.cancelled_at IS NULL
      WHERE d.tenant_id=? AND d.entity_id=? ORDER BY s.name,d.name,d.id`, [day, tenantId, entity.id]);
    const owns = (row) => role === "employee" && row.employee_id === entity.employee_id && Boolean(row.booking_id);
    const hasBooking = rows.some(owns);
    const canBook = day >= today && role === "employee" && activeEmployee(entity) && !hasBooking;
    const desks = rows.map((row) => {
      const mine = owns(row);
      const canCancel = Boolean(row.booking_id) && day >= today && (mine || role === "hr");
      return {
        id: row.id, name: row.name, site: row.site, paused: Boolean(row.paused_at), booked: Boolean(row.booking_id), mine,
        ...(canCancel ? { bookingId: row.booking_id } : {}),
      };
    });
    companies.push({ id: entity.id, company: entity.name, desks, canBook, hasBooking });
  }
  return { day, companies };
}

async function report(tx, claims, workspaces, values) {
  if (claims.role !== "hr") throw new AppError(403, "Only company HR can view seat reports.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) {
    throw new AppError(400, "Choose a company.");
  }
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("seats"));
  if (!entity) throw new AppError(403, "Seat booking is unavailable for this selection.");
  const { from, through, siteId } = values;
  if (!dayRange(from, through, 31)) throw new AppError(400, "Choose a date range of up to 31 days (Dhaka).");
  const scope = [claims.tenantId, entity.id];
  if (siteId !== undefined && (!validId(siteId) ||
      !await tx.get("SELECT id FROM tickyone_site WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, siteId]))) {
    throw new AppError(404, "Site unavailable in this company.");
  }
  const rows = await tx.all(`SELECT b.day,s.name AS site,
      SUM(CASE WHEN b.cancelled_at IS NULL THEN 1 ELSE 0 END) AS reserved,
      SUM(CASE WHEN b.cancelled_at IS NOT NULL THEN 1 ELSE 0 END) AS cancelled
    FROM tickyone_seat_booking b
    JOIN tickyone_seat d ON d.tenant_id=b.tenant_id AND d.entity_id=b.entity_id AND d.id=b.seat_id
    JOIN tickyone_site s ON s.tenant_id=d.tenant_id AND s.entity_id=d.entity_id AND s.id=d.site_id
    WHERE b.tenant_id=? AND b.entity_id=? AND b.day>=? AND b.day<=?${siteId ? " AND s.id=?" : ""}
    GROUP BY b.day,s.name ORDER BY b.day DESC,s.name`, [...scope, from, through, ...(siteId ? [siteId] : [])]);
  const entries = rows.map(({ day, site, reserved, cancelled }) => ({ day, site, reserved, cancelled }));
  return { company: entity.name, from, through, entries };
}

async function change(tx, claims, actor, entity, action, values) {
  const { tenantId, subjectId, role } = claims;
  const changingAvailability = availabilityActions.includes(action);
  if (((action === "seat-create" || changingAvailability) && role !== "hr") ||
      (action === "seat-book" && role !== "employee") ||
      (action === "seat-cancel" && !["hr", "employee"].includes(role))) throw new AppError(403, "Seat booking change access denied.");

  // Serialize updates for this company before checking availability and ownership.
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const scope = [tenantId, entity.id];
  const now = Date.now();
  const today = dhakaDay(now);
  const at = new Date(now).toISOString();
  const id = action === "seat-cancel" || changingAvailability ? values.id : crypto.randomUUID();
  if (action === "seat-create") {
    const name = safeLabel(values.name);
    if (!validId(values.siteId) || !await tx.get("SELECT id FROM tickyone_site WHERE tenant_id=? AND entity_id=? AND id=?",
      [...scope, values.siteId])) throw new AppError(404, "Site unavailable in this company.");
    const created = await tx.get(`INSERT INTO tickyone_seat (tenant_id,entity_id,id,site_id,name)
      VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id`, [...scope, id, values.siteId, name]);
    if (!created) throw new AppError(409, "A desk with that name already exists at this site.");
  } else if (changingAvailability) {
    const desk = validId(id) && await tx.get("SELECT paused_at FROM tickyone_seat WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, id]);
    if (!desk) throw new AppError(404, "Desk unavailable in this company.");
    const pause = action === "seat-pause";
    if (pause === Boolean(desk.paused_at)) throw new AppError(409, pause ? "This desk is already paused." : "This desk is already active.");
    await tx.run("UPDATE tickyone_seat SET paused_at=? WHERE tenant_id=? AND entity_id=? AND id=?", [pause ? at : null, ...scope, id]);
  } else if (action === "seat-book") {
    const { day, seatId } = values;
    if (!validDay(day) || day < today) throw new AppError(400, "Choose today or a future date in Dhaka.");
    if (!activeEmployee(entity) || (values.employeeId !== undefined && values.employeeId !== entity.employee_id)) {
      throw new AppError(403, "An active employee assignment is required for your own booking.");
    }
    const desk = validId(seatId) && await tx.get("SELECT paused_at FROM tickyone_seat WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, seatId]);
    if (!desk) throw new AppError(404, "Desk unavailable in this company.");
    if (desk.paused_at) throw new AppError(409, "This desk is paused for new bookings.");
    const saved = await tx.get(`INSERT INTO tickyone_seat_booking
      (tenant_id,entity_id,id,seat_id,employee_id,subject_id,day,created_at) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT DO NOTHING RETURNING id`, [...scope, id, seatId, entity.employee_id, subjectId, day, at]);
    if (!saved) throw new AppError(409, "This desk is taken or you already have a desk for this date.");
  } else {
    const booking = validId(id) && await tx.get(`SELECT employee_id,day,cancelled_at FROM tickyone_seat_booking
      WHERE tenant_id=? AND entity_id=? AND id=?`, [...scope, id]);
    if (!booking) throw new AppError(404, "Booking unavailable.");
    if (role !== "hr" && booking.employee_id !== entity.employee_id) {
      throw new AppError(403, "Only the employee or company HR can cancel this booking.");
    }
    if (booking.cancelled_at || booking.day < today) throw new AppError(409, "This booking is no longer open for cancellation.");
    await tx.run("UPDATE tickyone_seat_booking SET cancelled_at=? WHERE tenant_id=? AND entity_id=? AND id=?", [at, ...scope, id]);
  }
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, crypto.randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
}

module.exports = { list, change, report };
