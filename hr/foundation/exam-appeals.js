"use strict";

const { AppError } = require("../../lib/errors");
const { text } = require("./exam-bank");

function get(tx, scope) {
  return tx.get(`SELECT reason,submitted_at AS "submittedAt",original_grades AS "originalGrades",status,review_note AS "reviewNote",
      revised_grades AS "revisedGrades",revised_written_points AS "revisedWrittenPoints",reviewed_at AS "reviewedAt",published_at AS "publishedAt"
    FROM tickyone_exam_appeal WHERE tenant_id=? AND entity_id=? AND invitation_id=?`, scope);
}

async function submit(tx, scope, attempt, values, at) {
  if (!attempt.released_at) throw new AppError(409, "Only a released result can be appealed.");
  if (await get(tx, scope)) return;
  const reason = text(values?.reason, 2000, "an appeal reason");
  await tx.run(`INSERT INTO tickyone_exam_appeal
    (tenant_id,entity_id,invitation_id,reason,submitted_at,original_grades,original_written_points,status)
    VALUES (?,?,?,?,?,?,?,'pending')`, [...scope, reason, at, attempt.grades || "{}", attempt.written_points]);
}

function candidateView(appeal) {
  return appeal ? {
    status: appeal.publishedAt ? appeal.status : "pending", submittedAt: appeal.submittedAt, reason: appeal.reason,
    ...(appeal.publishedAt ? { note: appeal.reviewNote, publishedAt: appeal.publishedAt } : {}),
  } : null;
}

function writtenGrades(written, values) {
  if (!values || typeof values !== "object" || Array.isArray(values) || Object.keys(values).length !== written.length) {
    throw new AppError(400, "Enter a score and evidence for each written answer.");
  }
  const grades = {};
  let score = 0;
  for (const { id, points } of written) {
    const entry = Object.hasOwn(values, id) && values[id];
    if (!entry || !Number.isSafeInteger(entry.score) || entry.score < 0 || entry.score > points) {
      throw new AppError(400, "A written score exceeds the question's allowed points.");
    }
    grades[id] = { score: entry.score, note: text(entry.note, 500, "grading evidence") };
    score += entry.score;
  }
  return { grades, score };
}

function separateReviewer(claims, invitation, attempt) {
  return claims.role === "reviewer" && invitation.created_by !== claims.subjectId && attempt.graded_by !== claims.subjectId;
}

async function change(tx, scope, claims, invitation, attempt, questions, action, values, at) {
  const appeal = await get(tx, scope);
  if (!appeal || appeal.publishedAt || !attempt.released_at || invitation.revoked_at) {
    throw new AppError(409, "An unpublished appeal on a released result is required.");
  }
  if (action === "exam-appeal-publish") {
    if (appeal.status === "pending") throw new AppError(409, "A reviewer must decide the appeal first.");
    if (appeal.status === "adjusted") await tx.run(`UPDATE tickyone_exam_attempt SET written_points=?,grades=?
      WHERE tenant_id=? AND entity_id=? AND invitation_id=?`, [appeal.revisedWrittenPoints, appeal.revisedGrades, ...scope]);
    await tx.run("UPDATE tickyone_exam_appeal SET published_by=?,published_at=? WHERE tenant_id=? AND entity_id=? AND invitation_id=?",
      [claims.subjectId, at, ...scope]);
    return;
  }
  if (!separateReviewer(claims, invitation, attempt)) throw new AppError(403, "An independent reviewer must decide this appeal.");
  if (appeal.status !== "pending") throw new AppError(409, "This appeal has already been decided.");
  const note = text(values.note, 1500, "an appeal decision note");
  const adjust = action === "exam-appeal-adjust";
  let revised = null;
  if (adjust) {
    const written = [...questions.values()].filter(({ kind }) => kind === "written");
    revised = writtenGrades(written, values.grades);
    const original = JSON.parse(appeal.originalGrades);
    if (!written.some(({ id }) => original[id]?.score !== revised.grades[id]?.score)) {
      throw new AppError(400, "An adjustment must change at least one written score.");
    }
  }
  await tx.run(`UPDATE tickyone_exam_appeal SET status=?,reviewed_by=?,reviewed_at=?,review_note=?,revised_grades=?,revised_written_points=?
    WHERE tenant_id=? AND entity_id=? AND invitation_id=?`, [adjust ? "adjusted" : "upheld", claims.subjectId, at, note,
    revised ? JSON.stringify(revised.grades) : null, revised?.score ?? null, ...scope]);
}

module.exports = { get, submit, candidateView, change, writtenGrades, separateReviewer };
