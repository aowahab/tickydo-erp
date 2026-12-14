"use strict";

const { createHash, randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { selected } = require("./modules");
const { parseLocal, dayWindow, dayRange } = require("../../public/tickyone/room-time");
const handoffs = require("./hiring-handoffs");

const publicActions = new Set(["careers-list", "careers-apply", "careers-status"]);
const jobActions = new Set(["job-propose", "job-approve", "job-decline", "job-publish", "job-close"]);
const states = ["pending", "approved", "declined", "posted", "closed"];
const stages = ["received", "shortlisted", "interview", "interviewed", "offer-review", "offered", "accepted", "declined", "rejected", "withdrawn"];
const contact = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const secret = /^app_[a-f0-9]{64}$/;
const pageSize = 40;
const isoPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const digest = (token) => createHash("sha256").update(token).digest("hex");

function workspace(claims, workspaces, values) {
  if (!["hr", "reviewer"].includes(claims.role)) throw new AppError(403, "Hiring pipeline access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) throw new AppError(400, "Choose a company.");
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("hiring"));
  if (!entity) throw new AppError(403, "Hiring is unavailable for this selection.");
  return entity;
}

function text(value, max, label, optional = false) {
  if (optional && typeof value === "string" && !value.trim()) return "";
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)) {
    throw new AppError(400, "Enter " + label + " of up to " + max + " characters.");
  }
  return value.trim().replace(/\r\n?/g, "\n").normalize("NFC");
}

function verifyCursor(cursor, withEntity = false) {
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !isoPattern.test(cursor.at) ||
      (withEntity && !validId(cursor.entityId)))) throw new AppError(400, "Invalid page cursor.");
}

async function list(tx, claims, workspaces, values) {
  const entity = workspace(claims, workspaces, values);
  const { status, cursor } = values;
  verifyCursor(cursor);
  if (status !== undefined && !states.includes(status)) throw new AppError(400, "Choose a requisition status.");
  const rows = await tx.all(`SELECT j.id,j.title,j.department,j.description,j.headcount,j.status,j.requested_by AS "requestedBy",
      j.requested_at AS "requestedAt",j.review_note AS "reviewNote",j.deadline_at AS "deadlineAt",s.name AS site
    FROM tickyone_hiring_job j JOIN tickyone_site s ON s.tenant_id=j.tenant_id AND s.entity_id=j.entity_id AND s.id=j.site_id
    WHERE j.tenant_id=? AND j.entity_id=?${status ? " AND j.status=?" : ""}
      ${cursor ? "AND (j.requested_at<? OR (j.requested_at=? AND j.id<?))" : ""}
    ORDER BY j.requested_at DESC,j.id DESC LIMIT ?`, [claims.tenantId, entity.id, ...(status ? [status] : []),
    ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map(({ requestedBy, ...row }) => ({
    ...row, canReview: row.status === "pending" && claims.role === "reviewer" && requestedBy !== claims.subjectId,
  }));
  const last = entries.at(-1);
  return { entries, next: rows.length > pageSize ? { at: last.requestedAt, id: last.id } : null };
}

async function applicants(tx, claims, workspaces, values) {
  const entity = workspace(claims, workspaces, values);
  const { jobId, stage, cursor } = values;
  if (!validId(jobId) || (stage !== undefined && !stages.includes(stage))) throw new AppError(400, "Choose a requisition and a valid application stage.");
  verifyCursor(cursor);
  const scope = [claims.tenantId, entity.id, jobId];
  const job = await tx.get("SELECT id,title,status,headcount FROM tickyone_hiring_job WHERE tenant_id=? AND entity_id=? AND id=?", scope);
  if (!job) throw new AppError(404, "Requisition unavailable.");
  const rows = await tx.all(`SELECT id,applicant,stage,submitted_at AS "submittedAt"
    FROM tickyone_hiring_application WHERE tenant_id=? AND entity_id=? AND job_id=?
      ${stage ? "AND stage=?" : ""}${cursor ? " AND (submitted_at<? OR (submitted_at=? AND id<?))" : ""}
    ORDER BY submitted_at DESC,id DESC LIMIT ?`, [...scope, ...(stage ? [stage] : []),
    ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row }));
  const last = entries.at(-1);
  return { job: { ...job }, entries, next: rows.length > pageSize ? { at: last.submittedAt, id: last.id } : null };
}

async function applicant(tx, claims, workspaces, values) {
  const entity = workspace(claims, workspaces, values);
  if (!validId(values.id)) throw new AppError(400, "Choose an application.");
  const row = await tx.get(`SELECT a.id,a.job_id AS "jobId",a.applicant,a.statement,a.stage,a.submitted_at AS "submittedAt",j.title
      ${claims.role === "hr" ? ",a.email" : ""}
    FROM tickyone_hiring_application a JOIN tickyone_hiring_job j ON j.tenant_id=a.tenant_id AND j.entity_id=a.entity_id AND j.id=a.job_id
    WHERE a.tenant_id=? AND a.entity_id=? AND a.id=?`, [claims.tenantId, entity.id, values.id]);
  if (!row) throw new AppError(404, "Application unavailable.");
  return { ...row };
}

async function interviews(tx, claims, workspaces, values) {
  const entity = workspace(claims, workspaces, values);
  const { from, through, cursor } = values;
  verifyCursor(cursor);
  if (!dayRange(from, through, 31)) {
    throw new AppError(400, "Choose up to 31 consecutive Dhaka calendar days.");
  }
  const [start] = dayWindow(from);
  const [, end] = dayWindow(through);
  const rows = await tx.all(`SELECT a.id,a.applicant,a.interview_at AS "interviewAt",a.interview_location AS "interviewLocation",
      a.interview_response AS "interviewResponse",j.title
    FROM tickyone_hiring_application a JOIN tickyone_hiring_job j ON j.tenant_id=a.tenant_id AND j.entity_id=a.entity_id AND j.id=a.job_id
    WHERE a.tenant_id=? AND a.entity_id=? AND a.stage='interview' AND a.interview_at>=? AND a.interview_at<?
      ${cursor ? "AND (a.interview_at>? OR (a.interview_at=? AND a.id>?))" : ""}
    ORDER BY a.interview_at,a.id LIMIT ?`, [claims.tenantId, entity.id, start, end,
    ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row }));
  const last = entries.at(-1);
  return { entries, next: rows.length > pageSize ? { at: last.interviewAt, id: last.id } : null };
}

async function change(tx, claims, actor, entity, action, values) {
  const decision = ["job-approve", "job-decline"].includes(action);
  if (claims.role !== (decision ? "reviewer" : "hr")) throw new AppError(403, "Requisition change access denied.");
  const { tenantId, subjectId } = claims;
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const now = Date.now();
  const at = new Date(now).toISOString();
  const id = action === "job-propose" ? randomUUID() : values.id;
  const scope = [tenantId, entity.id];
  if (action === "job-propose") {
    const { siteId, headcount } = values;
    if (!validId(siteId) || !await tx.get("SELECT id FROM tickyone_site WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, siteId])) {
      throw new AppError(404, "Site unavailable in this company.");
    }
    if (!Number.isSafeInteger(headcount) || headcount < 1 || headcount > 1000) throw new AppError(400, "Enter between 1 and 1,000 openings.");
    await tx.run(`INSERT INTO tickyone_hiring_job (tenant_id,entity_id,id,site_id,title,department,description,headcount,status,requested_by,requested_at)
      VALUES (?,?,?,?,?,?,?,?,'pending',?,?)`, [...scope, id, siteId, safeLabel(values.title), safeLabel(values.department),
      text(values.description, 6000, "a job description"), headcount, subjectId, at]);
  } else {
    const job = validId(id) && await tx.get("SELECT status,requested_by FROM tickyone_hiring_job WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, id]);
    if (!job) throw new AppError(404, "Requisition unavailable.");
    if (decision) {
      if (job.requested_by === subjectId) throw new AppError(403, "A different reviewer must review the requisition.");
      if (job.status !== "pending") throw new AppError(409, "This requisition has already been reviewed.");
      const approved = action === "job-approve";
      const note = approved && !values.note ? null : text(values.note, 800, "a review note");
      await tx.run(`UPDATE tickyone_hiring_job SET status=?,reviewed_by=?,reviewed_at=?,review_note=?
        WHERE tenant_id=? AND entity_id=? AND id=?`, [approved ? "approved" : "declined", subjectId, at, note, ...scope, id]);
    } else if (action === "job-publish") {
      if (job.status !== "approved") throw new AppError(409, "Approve the requisition before publishing.");
      const deadline = parseLocal(values.deadline);
      if (!deadline || deadline <= now) throw new AppError(400, "Choose a future application deadline in Dhaka.");
      await tx.run(`UPDATE tickyone_hiring_job SET status='posted',published_at=?,deadline_at=?
        WHERE tenant_id=? AND entity_id=? AND id=?`, [at, new Date(deadline).toISOString(), ...scope, id]);
    } else {
      if (job.status !== "posted") throw new AppError(409, "Only a posted job can be closed.");
      await tx.run("UPDATE tickyone_hiring_job SET status='closed',closed_at=? WHERE tenant_id=? AND entity_id=? AND id=?", [at, ...scope, id]);
    }
  }
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
}

async function publicList(tx, kind, values) {
  const { tenant, cursor } = values;
  if (!validId(tenant)) throw new AppError(400, "Choose a careers workspace.");
  verifyCursor(cursor, true);
  if (!await tx.get("SELECT id FROM tickyone_tenant WHERE id=?" + (kind === "pg" ? " FOR SHARE" : ""), [tenant])) {
    return { jobs: [], next: null };
  }
  const configurations = await tx.all("SELECT entity_id,modules FROM tickyone_module_selection WHERE tenant_id=? ORDER BY entity_id", [tenant]);
  const entities = configurations.filter(({ modules }) => selected(modules).includes("hiring")).map(({ entity_id }) => entity_id);
  if (!entities.length) return { jobs: [], next: null };
  const rows = await tx.all(`SELECT j.id,j.entity_id AS "entityId",j.title,j.department,j.description,j.deadline_at AS "deadlineAt",
      j.published_at AS "publishedAt",e.name AS company,s.name AS site
    FROM tickyone_hiring_job j
    JOIN tickyone_entity e ON e.tenant_id=j.tenant_id AND e.id=j.entity_id
    JOIN tickyone_site s ON s.tenant_id=j.tenant_id AND s.entity_id=j.entity_id AND s.id=j.site_id
    WHERE j.tenant_id=? AND j.entity_id IN (${entities.map(() => "?").join(",")}) AND j.status='posted' AND j.deadline_at>?
      ${cursor ? "AND (j.published_at<? OR (j.published_at=? AND j.entity_id<?) OR (j.published_at=? AND j.entity_id=? AND j.id<?))" : ""}
    ORDER BY j.published_at DESC,j.entity_id DESC,j.id DESC LIMIT ?`, [tenant, ...entities, new Date().toISOString(),
    ...(cursor ? [cursor.at, cursor.at, cursor.entityId, cursor.at, cursor.entityId, cursor.id] : []), pageSize + 1]);
  const jobs = rows.slice(0, pageSize).map((row) => ({ ...row }));
  const last = jobs.at(-1);
  return { jobs, next: rows.length > pageSize ? { at: last.publishedAt, entityId: last.entityId, id: last.id } : null };
}

async function publicApply(tx, kind, values) {
  const { tenant, entityId, jobId, tracking } = values;
  if (![tenant, entityId, jobId].every(validId) || typeof tracking !== "string" || !secret.test(tracking)) {
    throw new AppError(400, "Choose a valid opening.");
  }
  const actor = await tx.get("SELECT id FROM tickyone_tenant WHERE id=?" + (kind === "pg" ? " FOR SHARE" : ""), [tenant]);
  const scope = [tenant, entityId, jobId];
  const config = actor && await tx.get("SELECT modules FROM tickyone_module_selection WHERE tenant_id=? AND entity_id=?", [tenant, entityId]);
  if (!config || !selected(config.modules).includes("hiring")) throw new AppError(404, "Opening unavailable.");
  const existing = await tx.get("SELECT tenant_id,entity_id,job_id FROM tickyone_hiring_application WHERE tracking_digest=?", [digest(tracking)]);
  if (existing) {
    if (existing.tenant_id !== tenant || existing.entity_id !== entityId || existing.job_id !== jobId) {
      throw new AppError(409, "Create a new tracking code for this opening.");
    }
    return { received: true };
  }
  const job = await tx.get("SELECT status,deadline_at FROM tickyone_hiring_job WHERE tenant_id=? AND entity_id=? AND id=?" +
    (kind === "pg" ? " FOR SHARE" : ""), scope);
  const now = new Date().toISOString();
  if (!job || job.status !== "posted" || job.deadline_at <= now) throw new AppError(404, "Opening unavailable.");
  const email = typeof values.email === "string" ? values.email.trim().toLowerCase() : "";
  if (email.length > 254 || !contact.test(email)) throw new AppError(400, "Enter a valid email address.");
  const name = safeLabel(values.applicant);
  const statement = text(values.statement ?? "", 2000, "an application statement", true);
  const bucket = now.slice(0, 16);
  const allowed = await tx.get(`INSERT INTO tickyone_careers_rate (tenant_id,entity_id,job_id,bucket,calls) VALUES (?,?,?,?,1)
    ON CONFLICT (tenant_id,entity_id,job_id) DO UPDATE SET bucket=excluded.bucket,
      calls=CASE WHEN tickyone_careers_rate.bucket=excluded.bucket THEN tickyone_careers_rate.calls+1 ELSE 1 END
    WHERE tickyone_careers_rate.bucket<>excluded.bucket OR tickyone_careers_rate.calls<120 RETURNING calls`, [...scope, bucket]);
  if (!allowed) throw new AppError(429, "Many applications are arriving. Retry in one minute with the same tracking code.");
  const saved = await tx.get(`INSERT INTO tickyone_hiring_application
    (tenant_id,entity_id,id,job_id,applicant,email,statement,tracking_digest,submitted_at,stage)
    VALUES (?,?,?,?,?,?,?,?,?,'received') ON CONFLICT DO NOTHING RETURNING id`,
  [tenant, entityId, randomUUID(), jobId, name, email, statement, digest(tracking), now]);
  if (!saved && !await tx.get(`SELECT id FROM tickyone_hiring_application WHERE tenant_id=? AND entity_id=? AND job_id=? AND tracking_digest=?`,
    [...scope, digest(tracking)])) throw new AppError(409, "Create a new tracking code for this opening.");
  return { received: true };
}

async function publicStatus(tx, authorization) {
  if (typeof authorization !== "string" || !authorization.startsWith("Bearer ") || !secret.test(authorization.slice(7))) {
    throw new AppError(403, "Tracking access denied.");
  }
  const token = authorization.slice(7);
  const row = await tx.get(`SELECT a.tenant_id,a.entity_id,a.id,a.stage,a.submitted_at AS "submittedAt",j.title,e.name AS company,m.modules,
      a.interview_at AS "interviewAt",a.interview_location AS "interviewLocation",
      a.interview_response AS "interviewResponse",a.interview_version AS "interviewVersion",
      o.version,o.start_on AS "startOn",o.reply_by AS "replyBy",o.terms
    FROM tickyone_hiring_application a JOIN tickyone_hiring_job j ON j.tenant_id=a.tenant_id AND j.entity_id=a.entity_id AND j.id=a.job_id
    JOIN tickyone_entity e ON e.tenant_id=a.tenant_id AND e.id=a.entity_id
    JOIN tickyone_module_selection m ON m.tenant_id=a.tenant_id AND m.entity_id=a.entity_id
    LEFT JOIN tickyone_hiring_offer o ON o.tenant_id=a.tenant_id AND o.entity_id=a.entity_id AND o.application_id=a.id
      AND o.version=(SELECT MAX(item.version) FROM tickyone_hiring_offer item
        WHERE item.tenant_id=a.tenant_id AND item.entity_id=a.entity_id AND item.application_id=a.id)
    WHERE a.tracking_digest=?`, [digest(token)]);
  if (!row || !selected(row.modules).includes("hiring")) throw new AppError(403, "Tracking access denied.");
  const { tenant_id, entity_id, id, modules, interviewAt, interviewLocation, interviewResponse, interviewVersion, version, startOn, replyBy, terms, ...result } = row;
  const offer = ["offered", "accepted", "declined"].includes(result.stage) && version ? {
    version, startOn, replyBy, terms, canRespond: result.stage === "offered" && replyBy > new Date().toISOString(),
  } : null;
  const exams = selected(modules).includes("exams") ? await handoffs.exams(tx, [tenant_id, entity_id, id], true) : [];
  const interview = result.stage === "interview" && interviewAt ?
    { interviewAt, interviewLocation, interviewResponse, interviewVersion, canRespondToInterview: interviewAt > new Date().toISOString() } : null;
  return { ...result, ...(exams.length ? { exams } : {}), ...interview,
    ...(offer ? { offer } : {}), canWithdraw: !["accepted", "declined", "rejected", "withdrawn"].includes(result.stage) };
}

async function publicRequest(tx, kind, action, values, authorization) {
  if (action === "careers-status") return publicStatus(tx, authorization);
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new AppError(400, "Invalid careers request.");
  return action === "careers-list" ? publicList(tx, kind, values) : publicApply(tx, kind, values);
}

module.exports = { list, applicants, applicant, interviews, change, publicActions, publicRequest, jobActions, workspace, text, digest, secret };
