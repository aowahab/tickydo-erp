"use strict";

const { AppError } = require("../../lib/errors");
const { validId } = require("./policy");
const { dailyCounts } = require("./lunch");
const { localInput } = require("../../public/tickyone/room-time");
const { overviewApps } = require("../../public/tickyone/workspace");

const counts = {
  seats: `SELECT COUNT(CASE WHEN b.id IS NULL AND d.paused_at IS NULL THEN 1 END) AS available,
      COUNT(b.id) AS reserved,COUNT(CASE WHEN b.id IS NULL AND d.paused_at IS NOT NULL THEN 1 END) AS paused
    FROM tickyone_seat d
    LEFT JOIN tickyone_seat_booking b ON b.tenant_id=d.tenant_id AND b.entity_id=d.entity_id
      AND b.seat_id=d.id AND b.day=? AND b.cancelled_at IS NULL
    WHERE d.tenant_id=? AND d.entity_id=?`,
  visitors: `SELECT COUNT(CASE WHEN status='planned' THEN 1 END) AS planned,
      COUNT(CASE WHEN status='checked-in' THEN 1 END) AS arrived,COUNT(CASE WHEN status='checked-out' THEN 1 END) AS departed
    FROM tickyone_visit WHERE day=? AND tenant_id=? AND entity_id=?`,
  assets: `SELECT COUNT(CASE WHEN h.return_requested_at IS NOT NULL THEN 1 END) AS "returnRequested",
      COUNT(CASE WHEN a.state='maintenance' THEN 1 END) AS maintenance
    FROM tickyone_asset a
    LEFT JOIN tickyone_asset_assignment h ON h.tenant_id=a.tenant_id AND h.entity_id=a.entity_id AND h.asset_id=a.id AND h.returned_at IS NULL
    WHERE a.tenant_id=? AND a.entity_id=?`,
  transport: `SELECT COUNT(*) AS trips,COALESCE(SUM(t.capacity),0) AS capacity,
      (SELECT COUNT(*) FROM tickyone_transport_reservation r
        JOIN tickyone_transport_trip trip ON trip.tenant_id=r.tenant_id AND trip.entity_id=r.entity_id AND trip.id=r.trip_id
        WHERE trip.day=? AND trip.tenant_id=? AND trip.entity_id=? AND trip.cancelled_at IS NULL AND r.cancelled_at IS NULL) AS reserved
    FROM tickyone_transport_trip t WHERE t.day=? AND t.tenant_id=? AND t.entity_id=? AND t.cancelled_at IS NULL`,
  helpdesk: `SELECT COUNT(*) AS active,COUNT(CASE WHEN due_at<? THEN 1 END) AS overdue
    FROM tickyone_ticket WHERE tenant_id=? AND entity_id=? AND status<>'resolved'`,
};

async function summary(tx, claims, workspaces, values = {}) {
  if (claims.role !== "hr") throw new AppError(403, "Only company HR can view workplace totals.");
  if (!values || typeof values !== "object" || Array.isArray(values) ||
      (values.entityId !== undefined && !validId(values.entityId))) throw new AppError(400, "Choose a valid company.");
  const selected = workspaces.filter(({ id, modules }) =>
    (!values.entityId || id === values.entityId) && modules.some((module) => Object.hasOwn(overviewApps, module)));
  if (!selected.length) throw new AppError(403, "Workplace totals are unavailable for this selection.");
  const now = new Date();
  const day = localInput(now.getTime()).slice(0, 10);
  const companies = [];
  for (const entity of selected) {
    const scope = [claims.tenantId, entity.id];
    const daily = [day, ...scope];
    const args = { seats: daily, visitors: daily, assets: scope, transport: [...daily, ...daily], helpdesk: [now.toISOString(), ...scope] };
    const metrics = {};
    for (const module of Object.keys(overviewApps)) {
      if (!entity.modules.includes(module)) continue;
      metrics[module] = module === "lunch" ? await dailyCounts(tx, claims.tenantId, entity, day)
        : { ...await tx.get(counts[module], args[module]) };
    }
    companies.push({ company: entity.name, metrics });
  }
  return { day, companies };
}

module.exports = { summary };
