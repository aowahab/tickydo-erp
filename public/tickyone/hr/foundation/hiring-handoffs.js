"use strict";

const { AppError } = require("../../lib/errors");
const { validId } = require("./policy");

async function inviteCandidate(tx, kind, entity, tenantId, applicationId) {
  if (!entity.modules.includes("hiring")) throw new AppError(403, "Enable Hiring pipeline for this company.");
  if (!validId(applicationId)) throw new AppError(400, "Choose an application.");
  const row = await tx.get("SELECT applicant,stage FROM tickyone_hiring_application WHERE tenant_id=? AND entity_id=? AND id=?" +
    (kind === "pg" ? " FOR UPDATE" : ""),
    [tenantId, entity.id, applicationId]);
  if (!row) throw new AppError(404, "Application unavailable.");
  if (!["shortlisted", "interview", "interviewed"].includes(row.stage)) {
    throw new AppError(409, "Shortlist an active applicant before assigning an exam.");
  }
  return row.applicant;
}

async function attachExam(tx, tenantId, entityId, applicationId, paperId, invitationId) {
  const linked = await tx.get(`INSERT INTO tickyone_hiring_assessment (tenant_id,entity_id,application_id,paper_id,invitation_id)
    VALUES (?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING invitation_id`, [tenantId, entityId, applicationId, paperId, invitationId]);
  if (!linked) throw new AppError(409, "This exam is already linked to the application.");
}

async function exams(tx, scope, applicantView = false) {
  const rows = await tx.all(`SELECT p.title,p.opens_at AS "opensAt",p.closes_at AS "closesAt",i.roll,i.revoked_at AS "revokedAt",
      a.started_at AS "startedAt",a.submitted_at AS "submittedAt",a.released_at AS "releasedAt",a.mcq_points AS "mcqPoints",
      a.written_points AS "writtenPoints",
      (SELECT COALESCE(SUM(q.points),0) FROM tickyone_exam_paper_question pq
        JOIN tickyone_exam_question q ON q.tenant_id=pq.tenant_id AND q.entity_id=pq.entity_id AND q.id=pq.question_id
        WHERE pq.tenant_id=p.tenant_id AND pq.entity_id=p.entity_id AND pq.paper_id=p.id) AS "maxPoints"
    FROM tickyone_hiring_assessment link
    JOIN tickyone_exam_paper p ON p.tenant_id=link.tenant_id AND p.entity_id=link.entity_id AND p.id=link.paper_id
    JOIN tickyone_exam_invitation i ON i.tenant_id=link.tenant_id AND i.entity_id=link.entity_id AND i.id=link.invitation_id
    LEFT JOIN tickyone_exam_attempt a ON a.tenant_id=i.tenant_id AND a.entity_id=i.entity_id AND a.invitation_id=i.id
    WHERE link.tenant_id=? AND link.entity_id=? AND link.application_id=? ORDER BY p.opens_at DESC,i.id LIMIT 50`, scope);
  return rows.map(({ title, opensAt, closesAt, roll, revokedAt, startedAt, submittedAt, releasedAt, mcqPoints, writtenPoints, maxPoints }) => ({
    title, opensAt, closesAt, roll,
    status: revokedAt ? "Revoked" : releasedAt ? "Released" : submittedAt ? "Submitted" : startedAt ? "Started" : "Invited",
    ...(releasedAt && (!applicantView || !revokedAt) ? { score: mcqPoints + (writtenPoints || 0), maxPoints } : {}),
  }));
}

async function onboardingRecord(tx, scope) {
  const row = await tx.get(`SELECT employee_id AS "employeeId",employee_code AS "code",created_at AS "createdAt"
    FROM tickyone_hiring_onboarding WHERE tenant_id=? AND entity_id=? AND application_id=?`, scope);
  return row ? { ...row } : null;
}

async function prepareOnboarding(tx, kind, claims, entity, values) {
  if (claims.role !== "hr" || !entity.modules.includes("people")) throw new AppError(403, "Company HR needs the People app to start onboarding.");
  if (!validId(values.id)) throw new AppError(400, "Choose an accepted application.");
  const company = await tx.get("SELECT revision FROM tickyone_company_workspace WHERE tenant_id=? AND entity_id=?" +
    (kind === "pg" ? " FOR UPDATE" : ""), [claims.tenantId, entity.id]);
  if (!company || company.revision !== entity.revision) throw new AppError(409, "Data changed. Refresh before retrying.");
  const scope = [claims.tenantId, entity.id, values.id];
  const accepted = await tx.get(`SELECT a.applicant,j.title,o.start_on
    FROM tickyone_hiring_application a
    JOIN tickyone_hiring_job j ON j.tenant_id=a.tenant_id AND j.entity_id=a.entity_id AND j.id=a.job_id
    JOIN tickyone_hiring_offer o ON o.tenant_id=a.tenant_id AND o.entity_id=a.entity_id AND o.application_id=a.id AND o.status='accepted'
    WHERE a.tenant_id=? AND a.entity_id=? AND a.id=? AND a.stage='accepted'`, scope);
  if (!accepted) throw new AppError(409, "An accepted company offer is required.");
  if (await onboardingRecord(tx, scope)) throw new AppError(409, "This applicant already has an onboarding record.");
  return { id: values.id, values: { ...values, id: undefined, company: entity.name,
    name: accepted.applicant, role: accepted.title, start: accepted.start_on } };
}

async function attachOnboarding(tx, claims, entity, applicationId, person, at) {
  await tx.run(`INSERT INTO tickyone_hiring_onboarding (tenant_id,entity_id,application_id,employee_id,employee_code,created_at)
    VALUES (?,?,?,?,?,?)`, [claims.tenantId, entity.id, applicationId, person.id, person.code, at]);
}

module.exports = { inviteCandidate, attachExam, exams, onboardingRecord, prepareOnboarding, attachOnboarding };
