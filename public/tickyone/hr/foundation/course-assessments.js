"use strict";

const { AppError } = require("../../lib/errors");
const { validId } = require("./policy");

async function invite(tx, claims, entity, values) {
  if (!entity.modules.includes("learning")) throw new AppError(403, "Enable Learning Hub for this company.");
  if (!values || !validId(values.courseId) || !validId(values.employeeId)) throw new AppError(400, "Choose a course assignment.");
  const row = await tx.get(`SELECT a.employee_name AS name FROM tickyone_course_assignment a
    JOIN tickyone_course c ON c.tenant_id=a.tenant_id AND c.entity_id=a.entity_id AND c.id=a.course_id
    WHERE a.tenant_id=? AND a.entity_id=? AND a.course_id=? AND a.employee_id=? AND c.pass_percent IS NOT NULL AND c.status<>'draft'`,
  [claims.tenantId, entity.id, values.courseId, values.employeeId]);
  if (!row) throw new AppError(404, "Assessment assignment unavailable.");
  return row.name;
}

async function attach(tx, tenant, entity, { courseId, employeeId }, paper, inviteId) {
  const saved = await tx.get(`INSERT INTO tickyone_course_assessment (tenant_id,entity_id,course_id,employee_id,paper_id,invitation_id)
    VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING invitation_id`, [tenant, entity, courseId, employeeId, paper, inviteId]);
  if (!saved) throw new AppError(409, "This paper is already linked to the course assignment.");
}

const maxPoints = `(SELECT COALESCE(SUM(q.points),0) FROM tickyone_exam_paper_question pq
  JOIN tickyone_exam_question q ON q.tenant_id=pq.tenant_id AND q.entity_id=pq.entity_id AND q.id=pq.question_id
  WHERE pq.tenant_id=p.tenant_id AND pq.entity_id=p.entity_id AND pq.paper_id=p.id)`;
const joins = `FROM tickyone_course_assessment l
  JOIN tickyone_exam_invitation i ON i.tenant_id=l.tenant_id AND i.entity_id=l.entity_id AND i.id=l.invitation_id
  JOIN tickyone_exam_paper p ON p.tenant_id=i.tenant_id AND p.entity_id=i.entity_id AND p.id=i.paper_id AND p.id=l.paper_id`;
const attemptJoin = `tickyone_exam_attempt a ON a.tenant_id=i.tenant_id AND a.entity_id=i.entity_id AND a.invitation_id=i.id`;
const scopeFilter = "l.tenant_id=? AND l.entity_id=? AND l.course_id=? AND l.employee_id=?";
const score = "COALESCE(a.mcq_points,0)+COALESCE(a.written_points,0)";

async function attempts(tx, scope, percent) {
  const rows = await tx.all(`SELECT p.title,p.opens_at AS "opensAt",p.closes_at AS "closesAt",i.revoked_at AS "revokedAt",
    a.released_at AS "releasedAt",a.submitted_at AS "submittedAt",${score} AS score,${maxPoints} AS "maxPoints"
    ${joins} LEFT JOIN ${attemptJoin} WHERE ${scopeFilter} ORDER BY p.opens_at DESC,i.id LIMIT 20`, scope);
  return rows.map(({ title, opensAt, closesAt, revokedAt, releasedAt, submittedAt, score: points, maxPoints: maximum }) => ({
    title, opensAt, closesAt,
    status: revokedAt ? "Revoked" : releasedAt ? (points * 100 >= maximum * percent ? "Passed" : "Below pass mark") :
      submittedAt ? "Awaiting result" : "Invited",
    ...(releasedAt && !revokedAt ? { score: points, maxPoints: maximum } : {}),
  }));
}

async function qualifyingResult(tx, kind, scope, percent, invitationId) {
  const row = await tx.get(`SELECT i.id ${joins} JOIN ${attemptJoin} WHERE ${scopeFilter}
    AND i.revoked_at IS NULL AND a.released_at IS NOT NULL
    AND (${score})*100>=${maxPoints}*? ${invitationId ? "AND i.id=?" : ""}
    ORDER BY a.released_at DESC,i.id LIMIT 1` + (kind === "pg" ? " FOR SHARE OF i,a" : ""),
  [...scope, percent, ...(invitationId ? [invitationId] : [])]);
  return row?.id;
}

module.exports = { invite, attach, attempts, qualifyingResult };
