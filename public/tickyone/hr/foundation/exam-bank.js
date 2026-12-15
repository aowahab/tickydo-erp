"use strict";

const { randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { parseLocal } = require("../../public/tickyone/room-time");

const roles = ["hr", "reviewer"];
const statuses = ["pending", "approved", "declined", "retired"];
const pageSize = 40;
const utcPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function companyFor(claims, workspaces, values) {
  if (!roles.includes(claims.role)) throw new AppError(403, "Exam Studio access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values) || !validId(values.entityId)) {
    throw new AppError(400, "Choose a company.");
  }
  const entity = workspaces.find(({ id, modules }) => id === values.entityId && modules.includes("exams"));
  if (!entity) throw new AppError(403, "Exam Studio is unavailable for this selection.");
  return entity;
}

function text(value, max, label) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)) {
    throw new AppError(400, "Enter " + label + " of up to " + max + " characters.");
  }
  return value.trim().replace(/\r\n?/g, "\n").normalize("NFC");
}

async function list(tx, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  const { status, cursor } = values;
  if (status !== undefined && !statuses.includes(status)) throw new AppError(400, "Choose a valid question status.");
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !utcPattern.test(cursor.at))) {
    throw new AppError(400, "Invalid page cursor.");
  }
  const rows = await tx.all(`SELECT id,category,kind,prompt,points,choices,correct_choice AS "correctChoice",rubric,structured_rubric AS "structuredRubric",status,
      author_id AS "authorId",review_note AS "reviewNote",submitted_at AS "submittedAt"
    FROM tickyone_exam_question WHERE tenant_id=? AND entity_id=?${status ? " AND status=?" : ""}
    ${cursor ? "AND (submitted_at<? OR (submitted_at=? AND id<?))" : ""}
    ORDER BY submitted_at DESC,id DESC LIMIT ?`, [claims.tenantId, entity.id, ...(status ? [status] : []),
    ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map(({ choices, authorId, ...row }) => ({
    ...row, structuredRubric: row.structuredRubric ? JSON.parse(row.structuredRubric) : null, choices: JSON.parse(choices), canReview: claims.role === "reviewer" && authorId !== claims.subjectId && row.status === "pending",
  }));
  const last = entries.at(-1);
  return { company: entity.name, entries, next: rows.length > pageSize ? { at: last.submittedAt, id: last.id } : null };
}

async function scheduleList(tx, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  const { cursor } = values;
  if (cursor !== undefined && (!cursor || !validId(cursor.id) || typeof cursor.at !== "string" || !utcPattern.test(cursor.at))) {
    throw new AppError(400, "Invalid page cursor.");
  }
  const rows = await tx.all(`SELECT p.id,p.title,p.opens_at AS "opensAt",p.closes_at AS "closesAt",p.minutes,
      (SELECT COUNT(*) FROM tickyone_exam_paper_question q WHERE q.tenant_id=p.tenant_id AND q.entity_id=p.entity_id AND q.paper_id=p.id) AS questions
    FROM tickyone_exam_paper p WHERE p.tenant_id=? AND p.entity_id=?
      ${cursor ? "AND (p.opens_at<? OR (p.opens_at=? AND p.id<?))" : ""}
    ORDER BY p.opens_at DESC,p.id DESC LIMIT ?`, [claims.tenantId, entity.id, ...(cursor ? [cursor.at, cursor.at, cursor.id] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row }));
  const last = entries.at(-1);
  return { company: entity.name, entries, next: rows.length > pageSize ? { at: last.opensAt, id: last.id } : null };
}

function structuredRubric(value, points) {
  if (value === undefined || value === null) return null;
  if (!Array.isArray(value) || !value.length || value.length > 20 ||
      value.some(c => !c || !Number.isSafeInteger(c.points) || c.points < 1 || c.points > points) ||
      value.reduce((sum,c) => sum + c.points, 0) !== points) {
    throw new AppError(400, "Structured rubric criteria must total the question points.");
  }
  return value.map((c,i) => ({ id: "c" + (i+1), points: c.points, evidence: text(c.evidence, 500, "criterion evidence") }));
}

function questionFields(values) {
  const { kind, points, correctChoice } = values;
  if (!["mcq", "written"].includes(kind) || !Number.isSafeInteger(points) || points < 1 || points > 100) {
    throw new AppError(400, "Choose a question type and between 1 and 100 points.");
  }
  const category = safeLabel(values.category);
  const prompt = text(values.prompt, 3000, "a question");
  if (kind === "written") return { category, prompt, kind, points, choices: [], correctChoice: null, rubric: text(values.rubric, 3000, "a grading rubric"), structuredRubric: structuredRubric(values.structuredRubric, points) };
  if (!Array.isArray(values.choices) || values.choices.length < 2 || values.choices.length > 5 ||
      !Number.isSafeInteger(correctChoice) || correctChoice < 0 || correctChoice >= values.choices.length) {
    throw new AppError(400, "Enter two to five options and select the correct one.");
  }
  const choices = values.choices.map((choice) => text(choice, 500, "an option"));
  if (new Set(choices.map((choice) => choice.toLowerCase())).size !== choices.length) throw new AppError(400, "Options must be distinct.");
  return { category, prompt, kind, points, choices, correctChoice, rubric: null };
}

async function change(tx, claims, actor, entity, action, values) {
  const review = ["exam-question-approve", "exam-question-decline"].includes(action);
  if (claims.role !== (review ? "reviewer" : "hr")) throw new AppError(403, "Exam Studio change access denied.");
  const { tenantId, subjectId } = claims;
  const scope = [tenantId, entity.id];
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const now = Date.now();
  const at = new Date(now).toISOString();
  const creating = ["exam-question-create", "exam-paper-schedule"].includes(action);
  const id = creating ? randomUUID() : values.id;
  if (action === "exam-question-create") {
    const row = questionFields(values);
    await tx.run(`INSERT INTO tickyone_exam_question
      (tenant_id,entity_id,id,category,kind,prompt,points,choices,correct_choice,rubric,structured_rubric,author_id,submitted_at,status)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'pending')`,
    [...scope, id, row.category, row.kind, row.prompt, row.points, JSON.stringify(row.choices), row.correctChoice, row.rubric, row.structuredRubric ? JSON.stringify(row.structuredRubric) : null, subjectId, at]);
  } else if (action === "exam-paper-schedule") {
    const { opens, closes, minutes, questions } = values;
    const open = parseLocal(opens);
    const close = parseLocal(closes);
    if (open === null || close === null || open < now || close <= open ||
        !Number.isSafeInteger(minutes) || minutes < 1 || minutes > 240 || close - open < minutes * 60000) {
      throw new AppError(400, "Choose a future Dhaka window that fits the duration of 1 to 240 minutes.");
    }
    if (!Array.isArray(questions) || !questions.length || questions.length > 40 ||
        new Set(questions).size !== questions.length || !questions.every(validId)) {
      throw new AppError(400, "Select between 1 and 40 distinct approved questions.");
    }
    const approved = await tx.get(`SELECT COUNT(*) AS total FROM tickyone_exam_question
      WHERE tenant_id=? AND entity_id=? AND status='approved' AND id IN (${questions.map(() => "?").join(",")})`, [...scope, ...questions]);
    if (approved.total !== questions.length) throw new AppError(409, "One or more questions are unavailable or awaiting approval.");
    await tx.run(`INSERT INTO tickyone_exam_paper
      (tenant_id,entity_id,id,title,opens_at,closes_at,minutes,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
    [...scope, id, safeLabel(values.title), new Date(open).toISOString(), new Date(close).toISOString(), minutes, subjectId, at]);
    await tx.run(`INSERT INTO tickyone_exam_paper_question (tenant_id,entity_id,paper_id,question_id)
      VALUES ${questions.map(() => "(?,?,?,?)").join(",")}`, questions.flatMap((question) => [...scope, id, question]));
  } else {
    const row = validId(id) && await tx.get("SELECT status,author_id FROM tickyone_exam_question WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, id]);
    if (!row) throw new AppError(404, "Question unavailable.");
    if (review) {
      if (row.author_id === subjectId) throw new AppError(403, "A different reviewer must review the question.");
      if (row.status !== "pending") throw new AppError(409, "This question has already been reviewed.");
      const approved = action === "exam-question-approve";
      const note = approved && !values.note ? null : text(values.note, 500, "a review note");
      await tx.run(`UPDATE tickyone_exam_question SET status=?,reviewer_id=?,review_note=?,reviewed_at=?
        WHERE tenant_id=? AND entity_id=? AND id=?`, [approved ? "approved" : "declined", subjectId, note, at, ...scope, id]);
    } else {
      if (row.status !== "approved") throw new AppError(409, "Only approved questions can be retired.");
      await tx.run("UPDATE tickyone_exam_question SET status='retired' WHERE tenant_id=? AND entity_id=? AND id=?", [...scope, id]);
    }
  }
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
}

module.exports = { list, scheduleList, change, companyFor, text, questionFields, structuredRubric };
