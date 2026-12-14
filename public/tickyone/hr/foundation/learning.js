"use strict";

const { randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const certificates = require("./course-certificates");
const assessments = require("./course-assessments");
const { dayWindow, localInput } = require("../../public/tickyone/room-time");

const pageSize = 30;
const states = ["draft", "published", "archived"];
const utcPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const certificateFields = 'k.id AS "certificateId",k.revoked_at AS "certificateRevokedAt"';
const certificateJoin = `LEFT JOIN tickyone_course_certificate k ON k.tenant_id=a.tenant_id
  AND k.entity_id=a.entity_id AND k.course_id=a.course_id AND k.employee_id=a.employee_id`;
const progressFields = 'a.due_on AS "dueOn",a.completed_lessons AS "completedLessons",a.completed_at AS "completedAt"';

function companyFor(claims, workspaces, values) {
  if (!["hr", "employee"].includes(claims.role)) throw new AppError(403, "Learning Hub access denied.");
  if (!values || !validId(values.entityId)) throw new AppError(400, "Choose a company.");
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("learning"));
  if (!entity || (claims.role === "employee" && !entity.employee_id)) throw new AppError(403, "Learning Hub access denied for this company.");
  return entity;
}

function text(value, max, label) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)) {
    throw new AppError(400, "Enter " + label + " of up to " + max + " characters.");
  }
  return value.trim().replace(/\r\n?/g, "\n").normalize("NFC");
}

function fields(values) {
  if (!Array.isArray(values.lessons) || values.lessons.length < 1 || values.lessons.length > 3) {
    throw new AppError(400, "Enter between one and three lessons.");
  }
  const pass = values.passPercent ?? null;
  if (pass !== null && (!Number.isSafeInteger(pass) || pass < 1 || pass > 100)) throw new AppError(400, "Use a pass mark from 1 to 100 percent.");
  return [safeLabel(values.title), text(values.description, 1000, "a course description"),
    JSON.stringify(values.lessons.map((lesson) => text(lesson, 6000, "a lesson"))), values.lessons.length, pass];
}

async function list(tx, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  const { cursor, status } = values;
  const own = claims.role === "employee";
  if ((status !== undefined && (own || !states.includes(status))) ||
      (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !utcPattern.test(cursor.at)))) {
    throw new AppError(400, "Choose a course status or a valid page.");
  }
  const rows = await tx.all(`SELECT c.id,c.title,c.description,c.lesson_count AS "lessonCount",c.pass_percent AS "passPercent",c.status,c.created_at AS "createdAt"
    ${own ? "," + progressFields : ""}
    FROM tickyone_course c
    ${own ? "JOIN tickyone_course_assignment a ON a.tenant_id=c.tenant_id AND a.entity_id=c.entity_id AND a.course_id=c.id AND a.employee_id=?" : ""}
    WHERE c.tenant_id=? AND c.entity_id=? ${own ? "AND c.status<>'draft'" : status ? "AND c.status=?" : ""}
    ${cursor ? "AND (c.created_at<? OR (c.created_at=? AND c.id<?))" : ""}
    ORDER BY c.created_at DESC,c.id DESC LIMIT ?`, [...(own ? [entity.employee_id] : []), claims.tenantId, entity.id,
    ...(!own && status ? [status] : []), ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row }));
  const last = entries.at(-1);
  return { entries, next: rows.length > pageSize ? { at: last.createdAt, id: last.id } : null };
}

async function detail(tx, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  if (!validId(values.id) || (values.after !== undefined && !validId(values.after))) throw new AppError(400, "Choose a course.");
  const own = claims.role === "employee";
  const scope = [claims.tenantId, entity.id, values.id];
  const course = await tx.get(`SELECT c.id,c.title,c.description,c.status,c.lessons,c.lesson_count AS "lessonCount",c.pass_percent AS "passPercent"
    ${own ? "," + progressFields + "," + certificateFields : ""}
    FROM tickyone_course c
    ${own ? "JOIN tickyone_course_assignment a ON a.tenant_id=c.tenant_id AND a.entity_id=c.entity_id AND a.course_id=c.id AND a.employee_id=?" : ""}
    ${own ? certificateJoin : ""}
    WHERE c.tenant_id=? AND c.entity_id=? AND c.id=? ${own ? "AND c.status<>'draft'" : ""}`,
  [...(own ? [entity.employee_id] : []), ...scope]);
  if (!course) throw new AppError(404, "Course unavailable.");
  const record = { ...course, lessons: JSON.parse(course.lessons) };
  if (own) {
    if (record.passPercent !== null) {
      const ownScope = [...scope, entity.employee_id];
      record.assessments = await assessments.attempts(tx, ownScope, record.passPercent);
      record.canClaim = Boolean(!record.certificateId && record.completedAt &&
        await assessments.qualifyingResult(tx, null, ownScope, record.passPercent));
    }
    return { course: record };
  }
  const totals = await tx.get(`SELECT COUNT(*) AS assigned,COUNT(completed_at) AS completed FROM tickyone_course_assignment
    WHERE tenant_id=? AND entity_id=? AND course_id=?`, scope);
  const roster = await tx.all(`SELECT a.employee_id AS "employeeId",a.employee_name AS "employeeName",${progressFields},${certificateFields}
    FROM tickyone_course_assignment a ${certificateJoin} WHERE a.tenant_id=? AND a.entity_id=? AND a.course_id=?
    ${values.after ? "AND a.employee_id>?" : ""} ORDER BY a.employee_id LIMIT ?`, [...scope, ...(values.after ? [values.after] : []), pageSize + 1]);
  const entries = roster.slice(0, pageSize).map((row) => ({ ...row }));
  return { course: record, totals: { ...totals }, entries, next: roster.length > pageSize ? entries.at(-1).employeeId : null };
}

async function audit(tx, claims, entityId, actor, action, record, at) {
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [claims.tenantId, entityId, randomUUID(), claims.subjectId, actor, action, record, at]);
}

async function change(tx, claims, actor, entity, action, values, staff) {
  if (claims.role !== "hr") throw new AppError(403, "Course management requires HR access.");
  const creating = action === "course-create";
  const id = creating ? randomUUID() : values.id;
  if (!validId(id)) throw new AppError(400, "Choose a course.");
  const revision = await advanceCompanyRevision(tx, claims.tenantId, entity);
  const scope = [claims.tenantId, entity.id, id];
  const at = new Date().toISOString();
  if (creating) {
    await tx.run(`INSERT INTO tickyone_course (tenant_id,entity_id,id,title,description,lessons,lesson_count,pass_percent,status,created_at)
      VALUES (?,?,?,?,?,?,?,?,'draft',?)`, [...scope, ...fields(values), at]);
  } else {
    const course = await tx.get("SELECT status FROM tickyone_course WHERE tenant_id=? AND entity_id=? AND id=?", scope);
    if (!course) throw new AppError(404, "Course unavailable.");
    const required = ["course-edit", "course-publish"].includes(action) ? "draft" : "published";
    if (course.status !== required) throw new AppError(409, "The course is no longer in the required state.");
    switch (action) {
      case "course-edit":
        await tx.run("UPDATE tickyone_course SET title=?,description=?,lessons=?,lesson_count=?,pass_percent=? WHERE tenant_id=? AND entity_id=? AND id=?",
          [...fields(values), ...scope]);
        break;
      case "course-publish":
        await tx.run("UPDATE tickyone_course SET status='published',published_at=? WHERE tenant_id=? AND entity_id=? AND id=?", [at, ...scope]);
        break;
      case "course-archive":
        await tx.run("UPDATE tickyone_course SET status='archived',archived_at=? WHERE tenant_id=? AND entity_id=? AND id=?", [at, ...scope]);
        break;
      case "course-assign": {
        const code = typeof values.employeeCode === "string" && values.employeeCode.trim().toUpperCase();
        const person = code && staff.find(({ code: employeeCode, status, company }) => company === entity.id && employeeCode === code && status === "Active");
        if (!person) throw new AppError(404, "Choose an active employee from this company.");
        const due = values.dueOn;
        if (typeof due !== "string" || !dayWindow(due) || due < localInput(Date.parse(at)).slice(0, 10)) {
          throw new AppError(400, "Choose a due date on or after today in Dhaka.");
        }
        const enrolled = await tx.get(`INSERT INTO tickyone_course_assignment
          (tenant_id,entity_id,course_id,employee_id,employee_name,due_on,assigned_at) VALUES (?,?,?,?,?,?,?)
          ON CONFLICT DO NOTHING RETURNING employee_id`, [...scope, person.id, person.name, due, at]);
        if (!enrolled) throw new AppError(409, "This employee already has the course.");
        break;
      }
    }
  }
  await audit(tx, claims, entity.id, actor, action, id, at);
  entity.revision = revision;
}

async function complete(tx, kind, claims, actor, workspaces, values) {
  if (claims.role !== "employee") throw new AppError(403, "Employees record their own lesson progress.");
  const entity = companyFor(claims, workspaces, values);
  if (!validId(values.id) || !Number.isSafeInteger(values.lesson) || values.lesson < 1 || values.lesson > 3) {
    throw new AppError(400, "Choose a lesson.");
  }
  const scope = [claims.tenantId, entity.id, values.id, entity.employee_id];
  const current = await tx.get(`SELECT c.lesson_count AS "lessonCount",c.pass_percent AS "passPercent",c.title,a.employee_name AS "employeeName",${progressFields} FROM tickyone_course_assignment a
    JOIN tickyone_course c ON c.tenant_id=a.tenant_id AND c.entity_id=a.entity_id AND c.id=a.course_id AND c.status<>'draft'
    WHERE a.tenant_id=? AND a.entity_id=? AND a.course_id=? AND a.employee_id=?` + (kind === "pg" ? " FOR UPDATE OF a" : ""), scope);
  if (!current) throw new AppError(404, "Course unavailable.");
  const { lesson } = values;
  if (lesson <= current.completedLessons) return { completedLessons: current.completedLessons, completedAt: current.completedAt };
  if (lesson !== current.completedLessons + 1 || lesson > current.lessonCount) throw new AppError(409, "Finish the preceding lesson first.");
  const at = new Date().toISOString();
  const completedAt = lesson === current.lessonCount ? at : null;
  await tx.run(`UPDATE tickyone_course_assignment SET completed_lessons=?,completed_at=?
    WHERE tenant_id=? AND entity_id=? AND course_id=? AND employee_id=?`, [lesson, completedAt, ...scope]);
  if (completedAt && current.passPercent === null) await certificates.issue(tx, scope, { title: current.title, employeeName: current.employeeName, company: entity.name, at });
  await audit(tx, claims, entity.id, actor, completedAt ? "course-complete" : "course-lesson-complete", values.id, at);
  return { completedLessons: lesson, completedAt };
}

async function claim(tx, kind, claims, actor, workspaces, values) {
  if (claims.role !== "employee") throw new AppError(403, "Employees can claim their own certificate.");
  const entity = companyFor(claims, workspaces, values);
  if (!validId(values.id)) throw new AppError(400, "Choose a course.");
  const scope = [claims.tenantId, entity.id, values.id, entity.employee_id];
  const row = await tx.get(`SELECT c.title,c.pass_percent AS "passPercent",a.employee_name AS "employeeName",a.completed_at AS "completedAt"
    FROM tickyone_course_assignment a JOIN tickyone_course c ON c.tenant_id=a.tenant_id AND c.entity_id=a.entity_id AND c.id=a.course_id
    WHERE a.tenant_id=? AND a.entity_id=? AND a.course_id=? AND a.employee_id=? AND c.pass_percent IS NOT NULL`
      + (kind === "pg" ? " FOR UPDATE OF a" : ""), scope);
  if (!row) throw new AppError(404, "Assessed course unavailable.");
  if (!row.completedAt) throw new AppError(409, "Complete all lessons first.");
  const issued = await tx.get("SELECT id FROM tickyone_course_certificate WHERE tenant_id=? AND entity_id=? AND course_id=? AND employee_id=?", scope);
  if (issued) return { certificateId: issued.id };
  const invitationId = await assessments.qualifyingResult(tx, kind, scope, row.passPercent);
  if (!invitationId) throw new AppError(409, "A released passing result is required.");
  const at = new Date().toISOString();
  const certificateId = await certificates.issue(tx, scope, { ...row, at, company: entity.name, invitationId });
  await audit(tx, claims, entity.id, actor, "course-certificate-claim", certificateId, at);
  return { certificateId };
}

module.exports = { companyFor, list, detail, change, complete, claim };
