"use strict";

const { AppError } = require("../../lib/errors");
const { validId } = require("./policy");
const { configurationActions } = require("../../public/tickyone/workspace");
const uniquePlaceholders = (values) => values.map(() => "?").join(",");
const pageSize = 40;
const invalid = () => new AppError(400, "Invalid audit filters.");

function dayBoundary(value, end = false) {
  if (value === undefined || value === "") return "";
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid();
  const midnight = new Date(value + "T00:00:00.000Z");
  if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== value || !/^[1-9]/.test(value)) {
    throw invalid();
  }
  const local = midnight.getTime() - 6 * 3600000;
  return new Date(local + (end ? 86400000 - 1 : 0)).toISOString();
}

function checkedCursor(cursor) {
  if (cursor == null) return null;
  if (typeof cursor !== "object" || !validId(cursor.entityId) || typeof cursor.id !== "string" ||
      !/^(event:[a-f0-9-]{36}|module:\d+)$/.test(cursor.id) || typeof cursor.at !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cursor.at) ||
      !Number.isFinite(Date.parse(cursor.at)) || new Date(cursor.at).toISOString() !== cursor.at) throw invalid();
  return cursor;
}

async function list(tx, claims, workspaces, filters = {}) {
  if (!["module-admin", "hr", "reviewer"].includes(claims.role)) throw new AppError(403, "Audit access denied.");
  if (!filters || typeof filters !== "object" || Array.isArray(filters)) throw invalid();
  const admin = claims.role === "module-admin";
  const category = filters.category ?? (admin ? "configuration" : "all");
  if (!["all", "configuration", "activity"].includes(category)) throw invalid();
  if (admin && category !== "configuration") throw new AppError(403, "Configuration audit access only.");
  const from = dayBoundary(filters.from);
  const through = dayBoundary(filters.through, true);
  if (from && through && from > through) throw invalid();
  const cursor = checkedCursor(filters.cursor);
  const available = workspaces.filter(({ modules }) => admin || modules.includes("audit"));
  const selected = filters.entityId ? available.filter(({ id }) => id === filters.entityId) : available;
  if (!selected.length) throw new AppError(403, "Audit access denied for this selection.");
  const names = new Map(selected.map(({ id, name }) => [id, name]));
  const args = [...names.keys(), claims.tenantId, claims.tenantId];
  const where = [];
  if (category !== "all") {
    where.push(`action ${category === "activity" ? "NOT " : ""}IN (${uniquePlaceholders(configurationActions)})`);
    args.push(...configurationActions);
  }
  if (from) {
    where.push("at>=?");
    args.push(from);
  }
  if (through) {
    where.push("at<=?");
    args.push(through);
  }
  if (cursor) {
    where.push("(at<? OR (at=? AND entity_id<?) OR (at=? AND entity_id=? AND entry_id<?))");
    args.push(cursor.at, cursor.at, cursor.entityId, cursor.at, cursor.entityId, cursor.id);
  }
  const rows = await tx.all(`WITH allowed(id) AS (VALUES ${[...names].map(() => "(?)").join(",")}), events AS (
      SELECT 'event:' || e.id AS entry_id,e.entity_id,e.actor,e.subject_id,e.action,e.record_id,e.at,
        NULL AS before_modules,NULL AS after_modules
      FROM tickyone_audit e JOIN allowed a ON a.id=e.entity_id WHERE e.tenant_id=?
      UNION ALL
      SELECT 'module:' || CAST(m.revision AS TEXT),m.entity_id,m.actor,m.subject_id,'module-selection',m.entity_id,m.at,
        m.before_modules,m.after_modules
      FROM tickyone_module_change m JOIN allowed a ON a.id=m.entity_id WHERE m.tenant_id=?
    )
    SELECT * FROM events ${where.length ? "WHERE " + where.join(" AND ") : ""}
    ORDER BY at DESC,entity_id DESC,entry_id DESC LIMIT ${pageSize + 1}`, args);
  const entries = rows.slice(0, pageSize).map((row) => ({
    id: row.entry_id, entityId: row.entity_id, company: names.get(row.entity_id),
    actor: row.actor, subjectId: row.subject_id, action: row.action, record: row.record_id, at: row.at,
    ...(row.before_modules ? { beforeModules: JSON.parse(row.before_modules), afterModules: JSON.parse(row.after_modules) } : {}),
  }));
  const last = entries.at(-1);
  return { entries, next: rows.length > pageSize ? { at: last.at, entityId: last.entityId, id: last.id } : null };
}

module.exports = { list };
