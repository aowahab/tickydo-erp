"use strict";

const { randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const assessments = require("./course-assessments");

const fields = `id,course_id AS "courseId",course_title AS title,employee_name AS "employeeName",company_name AS company,
  completed_at AS "completedAt",issued_at AS "issuedAt",revoked_at AS "revokedAt"`;
const timePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const pageSize = 30;

async function issue(tx, scope, { title, employeeName, company, at, invitationId = null }) {
  const id = randomUUID();
  await tx.run(`INSERT INTO tickyone_course_certificate
    (tenant_id,entity_id,course_id,employee_id,id,course_title,employee_name,company_name,completed_at,issued_at,assessment_invitation_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [...scope, id, title, employeeName, company, at, at, invitationId]);
  return id;
}

async function history(tx, claims, entity, { cursor }) {
  if (claims.role !== "employee") throw new AppError(403, "Employees can view their own learning record.");
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !timePattern.test(cursor.at))) {
    throw new AppError(400, "Choose a valid page.");
  }
  const rows = await tx.all(`SELECT ${fields} FROM tickyone_course_certificate
    WHERE tenant_id=? AND entity_id=? AND employee_id=?
    ${cursor ? "AND (completed_at<? OR (completed_at=? AND id<?))" : ""}
    ORDER BY completed_at DESC,id DESC LIMIT ?`, [claims.tenantId, entity.id, entity.employee_id,
    ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row }));
  const last = entries.at(-1);
  return { entries, next: rows.length > pageSize ? { id: last.id, at: last.completedAt } : null };
}

async function detail(tx, claims, entity, { id }) {
  if (!validId(id)) throw new AppError(400, "Enter a valid certificate reference.");
  const own = claims.role === "employee";
  const row = await tx.get(`SELECT ${fields},assessment_invitation_id,employee_id${own ? "" : ',revocation_reason AS "revocationReason"'}
    FROM tickyone_course_certificate WHERE tenant_id=? AND entity_id=? AND id=?${own ? " AND employee_id=?" : ""}`,
  [claims.tenantId, entity.id, id, ...(own ? [entity.employee_id] : [])]);
  if (!row) throw new AppError(404, "Certificate unavailable.");
  const { assessment_invitation_id, employee_id, ...certificate } = row;
  if (assessment_invitation_id && !certificate.revokedAt) {
    const courseScope = [claims.tenantId, entity.id, certificate.courseId];
    const course = await tx.get("SELECT pass_percent FROM tickyone_course WHERE tenant_id=? AND entity_id=? AND id=?", courseScope);
    certificate.assessmentValid = Boolean(await assessments.qualifyingResult(tx, null, [...courseScope, employee_id],
      course.pass_percent, assessment_invitation_id));
  }
  return { certificate };
}

async function revoke(tx, claims, actor, entity, { id, reason }) {
  if (claims.role !== "hr") throw new AppError(403, "Certificate revocation requires HR access.");
  if (!validId(id)) throw new AppError(400, "Choose a certificate.");
  const note = safeLabel(reason);
  const revision = await advanceCompanyRevision(tx, claims.tenantId, entity);
  const at = new Date().toISOString();
  const revoked = await tx.get(`UPDATE tickyone_course_certificate SET revoked_at=?,revocation_reason=?
    WHERE tenant_id=? AND entity_id=? AND id=? AND revoked_at IS NULL RETURNING id`, [at, note, claims.tenantId, entity.id, id]);
  if (!revoked) throw new AppError(409, "The certificate is unavailable or already revoked.");
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,'course-certificate-revoke',?,?)`, [claims.tenantId, entity.id, randomUUID(), claims.subjectId, actor, id, at]);
  entity.revision = revision;
}

module.exports = { issue, detail, history, revoke };
