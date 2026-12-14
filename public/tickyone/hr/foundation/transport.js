"use strict";

const { randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { safeLabel, validId } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { localInput, dayWindow, parseLocal } = require("../../public/tickyone/room-time");

const allowedRoles = ["hr", "employee"];
const pageSize = 50;
const departurePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const employee = (entity) => JSON.parse(entity.content).staff
  .find(({ id, company, status }) => id === entity.employee_id && company === entity.id && status === "Active");

function companyFor(claims, workspaces, values) {
  if (!allowedRoles.includes(claims.role)) throw new AppError(403, "Transport access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) {
    throw new AppError(400, "Choose a company.");
  }
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("transport"));
  if (!entity) throw new AppError(403, "Transport is unavailable for this selection.");
  return entity;
}

async function list(tx, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  const now = Date.now();
  const today = localInput(now).slice(0, 10);
  const day = values.day ?? today;
  if (typeof day !== "string" || !dayWindow(day)) throw new AppError(400, "Choose a valid date.");
  const { cursor, siteId } = values;
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.departure !== "string" || !departurePattern.test(cursor.departure))) {
    throw new AppError(400, "Invalid page cursor.");
  }
  const { tenantId, role } = claims;
  const sites = await tx.all("SELECT id,name FROM tickyone_site WHERE tenant_id=? AND entity_id=? ORDER BY name,id", [tenantId, entity.id]);
  if (siteId !== undefined && !sites.some(({ id }) => id === siteId)) throw new AppError(404, "Site unavailable in this company.");
  const currentEmployee = role === "employee" ? employee(entity) : null;
  const rows = await tx.all(`SELECT t.id,t.day,t.departure,t.route,t.pickup,t.capacity,t.cancelled_at AS "cancelledAt",s.name AS site,
      COUNT(b.id) AS reserved,MAX(CASE WHEN b.employee_id=? THEN 1 ELSE 0 END) AS mine
    FROM tickyone_transport_trip t
    JOIN tickyone_site s ON s.tenant_id=t.tenant_id AND s.entity_id=t.entity_id AND s.id=t.site_id
    LEFT JOIN tickyone_transport_reservation b ON b.tenant_id=t.tenant_id AND b.entity_id=t.entity_id AND b.trip_id=t.id AND b.cancelled_at IS NULL
    WHERE t.tenant_id=? AND t.entity_id=? AND t.day=?
      ${siteId ? "AND t.site_id=?" : ""}${cursor ? " AND (t.departure>? OR (t.departure=? AND t.id>?))" : ""}
    GROUP BY t.id,t.day,t.departure,t.route,t.pickup,t.capacity,t.cancelled_at,s.name
    ORDER BY t.departure,t.id LIMIT ?`, [role === "employee" ? entity.employee_id : null, tenantId, entity.id, day,
    ...(siteId ? [siteId] : []), ...(cursor ? [cursor.departure, cursor.departure, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map((row) => {
    const open = !row.cancelledAt && parseLocal(day + "T" + row.departure) > now;
    return {
      ...row, mine: Boolean(row.mine), canReserve: Boolean(open && currentEmployee && !row.mine && row.reserved < row.capacity),
      canRelease: open && Boolean(row.mine), canCancel: open && role === "hr",
    };
  });
  const last = entries.at(-1);
  return { day, today, entries, sites: sites.map((site) => ({ ...site })), next: rows.length > pageSize ? { departure: last.departure, id: last.id } : null };
}

async function passengers(tx, claims, workspaces, values) {
  if (claims.role !== "hr") throw new AppError(403, "Only company HR can read the passenger list.");
  const entity = companyFor(claims, workspaces, values);
  const scope = [claims.tenantId, entity.id, values.id];
  if (!validId(values.id)) throw new AppError(400, "Choose a trip.");
  const trip = await tx.get(`SELECT route,pickup,day,departure,cancelled_at AS "cancelledAt"
    FROM tickyone_transport_trip WHERE tenant_id=? AND entity_id=? AND id=?`, scope);
  if (!trip) throw new AppError(404, "Trip unavailable.");
  const bookings = await tx.all(`SELECT employee_snapshot AS "employeeSnapshot",booked_at AS "bookedAt"
    FROM tickyone_transport_reservation WHERE tenant_id=? AND entity_id=? AND trip_id=? AND cancelled_at IS NULL
    ORDER BY booked_at,id`, scope);
  return { trip: { ...trip }, entries: bookings.map(({ employeeSnapshot, bookedAt }) => ({ ...JSON.parse(employeeSnapshot), bookedAt })) };
}

async function schedule(tx, scope, id, values, now) {
  const { day, departure, siteId, capacity } = values;
  if (typeof day !== "string" || typeof departure !== "string" || (parseLocal(day + "T" + departure) ?? 0) <= now) {
    throw new AppError(400, "Choose a future departure date and time in Dhaka.");
  }
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 200) throw new AppError(400, "Choose a capacity from 1 to 200.");
  if (!validId(siteId) || !await tx.get("SELECT id FROM tickyone_site WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, siteId])) {
    throw new AppError(404, "Site unavailable in this company.");
  }
  const saved = await tx.get(`INSERT INTO tickyone_transport_trip
    (tenant_id,entity_id,id,site_id,route,pickup,day,departure,capacity)
    VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id`,
  [...scope, id, siteId, safeLabel(values.route), safeLabel(values.pickup), day, departure, capacity]);
  if (!saved) throw new AppError(409, "A trip with this route, site and departure already exists.");
}

async function change(tx, claims, actor, entity, action, values) {
  const { tenantId, subjectId, role } = claims;
  if (role !== (["trip-reserve", "trip-release"].includes(action) ? "employee" : "hr")) throw new AppError(403, "Transport change access denied.");
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const now = Date.now();
  const at = new Date(now).toISOString();
  const scope = [tenantId, entity.id];
  const id = action === "trip-schedule" ? randomUUID() : values.id;
  if (action === "trip-schedule") await schedule(tx, scope, id, values, now);
  else {
    const trip = validId(id) && await tx.get("SELECT day,departure,capacity,cancelled_at FROM tickyone_transport_trip WHERE tenant_id=? AND entity_id=? AND id=?",
      [...scope, id]);
    if (!trip) throw new AppError(404, "Trip unavailable.");
    if (trip.cancelled_at || parseLocal(trip.day + "T" + trip.departure) <= now) throw new AppError(409, "This trip is closed for changes.");
    if (action === "trip-cancel") {
      await tx.run("UPDATE tickyone_transport_trip SET cancelled_at=? WHERE tenant_id=? AND entity_id=? AND id=?", [at, ...scope, id]);
    } else if (action === "trip-reserve") {
      const person = employee(entity);
      if (!person) throw new AppError(403, "An active employee assignment is required.");
      const count = await tx.get(`SELECT COUNT(*) AS reserved FROM tickyone_transport_reservation
        WHERE tenant_id=? AND entity_id=? AND trip_id=? AND cancelled_at IS NULL`, [...scope, id]);
      if (count.reserved >= trip.capacity) throw new AppError(409, "This trip is full.");
      const reserved = await tx.get(`INSERT INTO tickyone_transport_reservation
        (tenant_id,entity_id,id,trip_id,employee_id,employee_snapshot,booked_at) VALUES (?,?,?,?,?,?,?)
        ON CONFLICT DO NOTHING RETURNING id`,
      [...scope, randomUUID(), id, person.id, JSON.stringify({ code: person.code, name: person.name }), at]);
      if (!reserved) throw new AppError(409, "You already have a seat on this trip.");
    } else {
      const released = await tx.get(`UPDATE tickyone_transport_reservation SET cancelled_at=?
        WHERE tenant_id=? AND entity_id=? AND trip_id=? AND employee_id=? AND cancelled_at IS NULL RETURNING id`,
      [at, ...scope, id, entity.employee_id]);
      if (!released) throw new AppError(404, "Reservation unavailable.");
    }
  }
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
}

module.exports = { list, passengers, change };
