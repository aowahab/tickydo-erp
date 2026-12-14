"use strict";

const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const roomTime = require("../../public/tickyone/room-time");

async function list(tx, claims, workspaces, values = {}) {
  if (!["hr", "reviewer", "employee"].includes(claims.role)) throw new AppError(403, "Meeting room access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new AppError(400, "Invalid room filters.");
  const day = values.day ?? roomTime.localInput(Date.now()).slice(0, 10);
  const window = typeof day === "string" && roomTime.dayWindow(day);
  if (!window) throw new AppError(400, "Choose a valid schedule date.");
  const selected = workspaces.filter(({ id, modules }) => modules.includes("rooms") && (!values.entityId || id === values.entityId));
  if (!selected.length) throw new AppError(403, "Meeting rooms are unavailable for this selection.");
  const companies = [];
  for (const { id, name } of selected) {
    const rooms = await tx.all(`SELECT r.id,r.name,r.capacity,s.name AS site
      FROM tickyone_meeting_room r
      JOIN tickyone_site s ON s.tenant_id=r.tenant_id AND s.entity_id=r.entity_id AND s.id=r.site_id
      WHERE r.tenant_id=? AND r.entity_id=? ORDER BY s.name,r.name,r.id`, [claims.tenantId, id]);
    const rows = await tx.all(`SELECT b.id,b.room_id,b.starts_at,b.ends_at,b.title,b.subject_id,b.cancelled_at,s.name AS organizer
      FROM tickyone_room_booking b JOIN tickyone_subject s ON s.tenant_id=b.tenant_id AND s.id=b.subject_id
      WHERE b.tenant_id=? AND b.entity_id=? AND b.starts_at<? AND b.ends_at>?
        AND (b.cancelled_at IS NULL OR b.subject_id=? OR ?='hr')
      ORDER BY b.starts_at,b.id`, [claims.tenantId, id, window[1], window[0], claims.subjectId, claims.role]);
    const bookings = rows.map((row) => {
      const own = row.subject_id === claims.subjectId;
      const details = own || claims.role === "hr";
      return {
        id: row.id, roomId: row.room_id, startsAt: row.starts_at, endsAt: row.ends_at,
        cancelled: Boolean(row.cancelled_at), canCancel: details && !row.cancelled_at && row.ends_at > new Date().toISOString(),
        ...(details ? { title: row.title, organizer: row.organizer } : {}),
      };
    });
    companies.push({ id, company: name, rooms, bookings });
  }
  return { day, companies };
}

async function change(tx, claims, actor, entity, action, values) {
  const { tenantId, subjectId, role } = claims;
  if (!["hr", "employee"].includes(role) || (action === "room-create" && role !== "hr")) {
    throw new AppError(403, "Meeting room change access denied.");
  }
  const id = action === "room-cancel" ? values.id : crypto.randomUUID();
  const now = new Date().toISOString();
  // Take the company revision lock before checking room overlap or cancelling a booking.
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  if (action === "room-create") {
    const name = safeLabel(values.name);
    if (!Number.isSafeInteger(values.capacity) || values.capacity <= 0) throw new AppError(400, "Enter a positive room capacity.");
    const siteId = values.siteId;
    if (!validId(siteId) || !await tx.get("SELECT id FROM tickyone_site WHERE tenant_id=? AND entity_id=? AND id=?",
      [tenantId, entity.id, siteId])) throw new AppError(404, "Site unavailable in this company.");
    const created = await tx.get(`INSERT INTO tickyone_meeting_room (tenant_id,entity_id,id,site_id,name,capacity)
      VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id`, [tenantId, entity.id, id, siteId, name, values.capacity]);
    if (!created) throw new AppError(409, "A room with that name already exists at this site.");
  } else if (action === "room-book") {
    const title = safeLabel(values.title);
    const window = roomTime.bookingWindow(values.starts, values.ends, Date.parse(now));
    if (!window) throw new AppError(400, "Choose a future start and a later end time.");
    if (role === "employee" && !JSON.parse(entity.content).staff.some(({ id, status }) => id === entity.employee_id && status === "Active")) {
      throw new AppError(403, "An active employee assignment is required to book a room.");
    }
    const roomId = values.roomId;
    if (!validId(roomId) || !await tx.get("SELECT id FROM tickyone_meeting_room WHERE tenant_id=? AND entity_id=? AND id=?",
      [tenantId, entity.id, roomId])) throw new AppError(404, "Room unavailable in this company.");
    const overlap = await tx.get(`SELECT id FROM tickyone_room_booking WHERE tenant_id=? AND entity_id=? AND room_id=?
      AND cancelled_at IS NULL AND starts_at<? AND ends_at>? LIMIT 1`, [tenantId, entity.id, roomId, window.endsAt, window.startsAt]);
    if (overlap) throw new AppError(409, "This room is already booked during that time.");
    await tx.run(`INSERT INTO tickyone_room_booking (tenant_id,entity_id,id,room_id,subject_id,title,starts_at,ends_at,created_at)
      VALUES (?,?,?,?,?,?,?,?,?)`, [tenantId, entity.id, id, roomId, subjectId, title, window.startsAt, window.endsAt, now]);
  } else {
    const booking = validId(id) && await tx.get(`SELECT subject_id,cancelled_at,ends_at FROM tickyone_room_booking
      WHERE tenant_id=? AND entity_id=? AND id=?`, [tenantId, entity.id, id]);
    if (!booking) throw new AppError(404, "Booking unavailable.");
    if (role !== "hr" && booking.subject_id !== subjectId) throw new AppError(403, "Only the organizer or company HR can cancel.");
    if (booking.cancelled_at || booking.ends_at <= now) throw new AppError(409, "This booking is no longer open for cancellation.");
    await tx.run("UPDATE tickyone_room_booking SET cancelled_at=? WHERE tenant_id=? AND entity_id=? AND id=?",
      [now, tenantId, entity.id, id]);
  }
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at) VALUES (?,?,?,?,?,?,?,?)`,
    [tenantId, entity.id, crypto.randomUUID(), subjectId, actor, action, id, now]);
  entity.revision = revision;
}

module.exports = { list, change };
