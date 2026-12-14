"use strict";

const { randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { validId } = require("./policy");

const dailyLimit = 25;
const pageSize = 15;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

async function reserve(tx, tenantId, feature, sourceCount) {
  const startedAt = new Date().toISOString();
  const day = startedAt.slice(0, 10);
  const reserved = await tx.get(`INSERT INTO tickyone_ai_meter (tenant_id,day,calls) VALUES (?,?,1)
    ON CONFLICT (tenant_id,day) DO UPDATE SET calls=tickyone_ai_meter.calls+1
    WHERE tickyone_ai_meter.calls<? RETURNING calls`, [tenantId, day, dailyLimit]);
  if (!reserved) return null;
  const id = randomUUID();
  await tx.run(`INSERT INTO tickyone_ai_operation (tenant_id,id,day,feature,source_count,started_at,outcome)
    VALUES (?,?,?,?,?,?,'reserved')`, [tenantId, id, day, feature, sourceCount, startedAt]);
  return { tenantId, id };
}

async function finish(db, { tenantId, id }, outcome) {
  await db.tx((tx) => tx.run(`UPDATE tickyone_ai_operation SET outcome=?,finished_at=? WHERE tenant_id=? AND id=? AND outcome='reserved'`,
    [outcome, new Date().toISOString(), tenantId, id]));
}

async function list(tx, tenantId, values = {}) {
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new AppError(400, "Choose a UTC date.");
  const { day = new Date().toISOString().slice(0, 10), cursor } = values;
  if (typeof day !== "string" || !datePattern.test(day) || !Number.isFinite(Date.parse(day)) ||
      new Date(day).toISOString().slice(0, 10) !== day) throw new AppError(400, "Choose a valid UTC date.");
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !timePattern.test(cursor.at) ||
      cursor.at.slice(0, 10) !== day)) throw new AppError(400, "Invalid operations cursor.");
  const rows = await tx.all(`SELECT id,feature,source_count AS "sourceCount",started_at AS "startedAt",finished_at AS "finishedAt",outcome
    FROM tickyone_ai_operation WHERE tenant_id=? AND day=?
    ${cursor ? "AND (started_at<? OR (started_at=? AND id<?))" : ""}
    ORDER BY started_at DESC,id DESC LIMIT ?`,
  [tenantId, day, ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const meter = await tx.get("SELECT calls FROM tickyone_ai_meter WHERE tenant_id=? AND day=?", [tenantId, day]);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row }));
  const last = entries.at(-1);
  return { day, calls: meter?.calls ?? 0, limit: dailyLimit, entries,
    next: rows.length > pageSize ? { at: last.startedAt, id: last.id } : null };
}

module.exports = { reserve, finish, list };
