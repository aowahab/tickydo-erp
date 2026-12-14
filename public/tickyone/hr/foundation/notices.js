"use strict";

const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");

const pageSize = 30;
const today = () => new Date(Date.now() + 6 * 3600000).toISOString().slice(0, 10);

function fields(values, current = 0) {
  const title = safeLabel(values.title);
  if (typeof values.body !== "string" || !values.body.trim() || values.body.trim().length > 3000) {
    throw new AppError(400, "Enter a message of up to 3,000 characters.");
  }
  const endsOn = values.endsOn || null;
  if (values.endsOn != null && typeof values.endsOn !== "string") throw new AppError(400, "Choose a valid end date.");
  if (endsOn) {
    const parsed = /^\d{4}-\d{2}-\d{2}$/.test(endsOn) && new Date(endsOn + "T00:00:00.000Z");
    if (!parsed || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== endsOn) {
      throw new AppError(400, "Choose a valid end date.");
    }
  }
  if (values.allowAi !== undefined && typeof values.allowAi !== "boolean") throw new AppError(400, "Choose a valid AI sharing setting.");
  return { title, body: values.body.trim(), endsOn, allowAi: values.allowAi === undefined ? current : Number(values.allowAi) };
}

async function list(tx, claims, workspaces, values = {}) {
  if (!["hr", "reviewer", "employee"].includes(claims.role)) throw new AppError(403, "Notice access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new AppError(400, "Invalid notice filters.");
  const companies = new Map(workspaces.filter(({ id, modules }) => modules.includes("notices") && (!values.entityId || id === values.entityId))
    .map(({ id, name }) => [id, name]));
  if (!companies.size) throw new AppError(403, "Notices are unavailable for this selection.");
  const cursor = values.cursor;
  if (cursor && (!validId(cursor.id) || !validId(cursor.entityId) || typeof cursor.at !== "string" ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(cursor.at))) throw new AppError(400, "Invalid page cursor.");
  const conditions = [];
  const args = [claims.tenantId, ...companies.keys()];
  if (claims.role !== "hr") {
    conditions.push("status='published' AND (ends_on IS NULL OR ends_on>=?)");
    args.push(today());
  }
  if (cursor) {
    conditions.push("(created_at<? OR (created_at=? AND entity_id<?) OR (created_at=? AND entity_id=? AND id<?))");
    args.push(cursor.at, cursor.at, cursor.entityId, cursor.at, cursor.entityId, cursor.id);
  }
  const rows = await tx.all(`SELECT id,entity_id AS "entityId",title,body,status,ends_on AS "endsOn"${claims.role === "hr" ? ',ai_allowed AS "allowAi"' : ""},
    created_at AS "createdAt",published_at AS "publishedAt" FROM tickyone_notice
    WHERE tenant_id=? AND entity_id IN (${[...companies].map(() => "?").join(",")})
    ${conditions.map((condition) => "AND " + condition).join(" ")}
    ORDER BY created_at DESC,entity_id DESC,id DESC LIMIT ${pageSize + 1}`, args);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row, company: companies.get(row.entityId) }));
  const last = entries.at(-1);
  return { entries, next: rows.length > pageSize ? { id: last.id, entityId: last.entityId, at: last.createdAt } : null };
}

async function change(tx, claims, actor, entity, action, values) {
  if (claims.role !== "hr") throw new AppError(403, "Only company HR may manage notices.");
  const { tenantId, subjectId } = claims;
  const id = action === "notice-create" ? crypto.randomUUID() : values.id;
  const at = new Date().toISOString();
  if (action === "notice-create") {
    const { title, body, endsOn, allowAi } = fields(values);
    await tx.run(`INSERT INTO tickyone_notice
      (tenant_id,entity_id,id,author_id,title,body,ends_on,status,created_at,ai_allowed) VALUES (?,?,?,?,?,?,?,'draft',?,?)`,
    [tenantId, entity.id, id, subjectId, title, body, endsOn, at, allowAi]);
  } else {
    const notice = validId(id) && await tx.get("SELECT status,ends_on,ai_allowed FROM tickyone_notice WHERE tenant_id=? AND entity_id=? AND id=?",
      [tenantId, entity.id, id]);
    if (!notice) throw new AppError(404, "Notice unavailable.");
    if (notice.status === "archived" || (action !== "notice-archive" && notice.status !== "draft")) {
      throw new AppError(409, "This notice has already moved past that step.");
    }
    if (action === "notice-edit") {
      const { title, body, endsOn, allowAi } = fields(values, notice.ai_allowed);
      await tx.run("UPDATE tickyone_notice SET title=?,body=?,ends_on=?,ai_allowed=? WHERE tenant_id=? AND entity_id=? AND id=?",
        [title, body, endsOn, allowAi, tenantId, entity.id, id]);
    } else if (action === "notice-publish") {
      if (notice.ends_on && notice.ends_on < today()) throw new AppError(400, "Choose an end date that has not passed.");
      await tx.run("UPDATE tickyone_notice SET status='published',published_at=? WHERE tenant_id=? AND entity_id=? AND id=?",
        [at, tenantId, entity.id, id]);
    } else {
      await tx.run("UPDATE tickyone_notice SET status='archived' WHERE tenant_id=? AND entity_id=? AND id=?", [tenantId, entity.id, id]);
    }
  }
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at) VALUES (?,?,?,?,?,?,?,?)`,
    [tenantId, entity.id, crypto.randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
}

module.exports = { list, change };
