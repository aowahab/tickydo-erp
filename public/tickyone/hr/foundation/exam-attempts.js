"use strict";

const { createHash, randomBytes, randomInt, randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { selected } = require("./modules");
const { companyFor, text } = require("./exam-bank");
const hiringHandoffs = require("./hiring-handoffs");
const courseAssessments = require("./course-assessments");
const appeals = require("./exam-appeals");

const digest = (value) => createHash("sha256").update(value).digest("hex");
const credential = /^Bearer exam_[a-f0-9]{64}$/;
const candidateActions = new Set(["exam-candidate-status", "exam-candidate-start", "exam-candidate-save", "exam-candidate-submit", "exam-candidate-appeal", "exam-candidate-integrity"]);
const staffActions = new Set(["exam-invite", "exam-revoke", "exam-renew-code", "exam-grade", "exam-release",
  "exam-appeal-uphold", "exam-appeal-adjust", "exam-appeal-publish"]);
const pageSize = 40;
const iso = (now) => new Date(now).toISOString();

function shuffled(values) {
  const result = [...values];
  for (let current = result.length - 1; current > 0; current--) {
    const swap = randomInt(current + 1);
    [result[current], result[swap]] = [result[swap], result[current]];
  }
  return result;
}

async function questionsFor(tx, invitation) {
  const rows = await tx.all(`SELECT q.id,q.kind,q.prompt,q.points,q.choices,q.correct_choice,q.rubric,q.structured_rubric
    FROM tickyone_exam_paper_question p JOIN tickyone_exam_question q ON q.tenant_id=p.tenant_id AND q.entity_id=p.entity_id AND q.id=p.question_id
    WHERE p.tenant_id=? AND p.entity_id=? AND p.paper_id=? ORDER BY q.id`,
  [invitation.tenant_id, invitation.entity_id, invitation.paper_id]);
  return new Map(rows.map((row) => [row.id, { ...row, choices: JSON.parse(row.choices) }]));
}

async function loadInvitation(tx, identifiers, kind) {
  return tx.get(`SELECT i.tenant_id,i.entity_id,i.id,i.paper_id,i.candidate,i.roll,i.digest,i.revoked_at,i.access_until,
      p.title,p.opens_at,p.closes_at,p.minutes,p.created_by,e.name AS company
    FROM tickyone_exam_invitation i
    JOIN tickyone_exam_paper p ON p.tenant_id=i.tenant_id AND p.entity_id=i.entity_id AND p.id=i.paper_id
    JOIN tickyone_entity e ON e.tenant_id=i.tenant_id AND e.id=i.entity_id
    WHERE i.tenant_id=? AND i.entity_id=? AND i.id=?` + (kind === "pg" ? " FOR UPDATE OF i" : ""), identifiers);
}

function loadAttempt(tx, scope) {
  return tx.get(`SELECT started_at,deadline_at,question_order,answers,revision,submitted_at,submission_kind,
      mcq_points,written_points,grades,graded_by,graded_at,released_at
    FROM tickyone_exam_attempt WHERE tenant_id=? AND entity_id=? AND invitation_id=?`, scope);
}

function updateAnswers(current, order, questions, edits) {
  if (!Array.isArray(edits) || edits.length > order.length) throw new AppError(400, "Send a valid set of answer changes.");
  const included = new Map(order.map((slot) => [slot.id, slot]));
  const seen = new Set();
  const answers = { ...current };
  for (const edit of edits) {
    if (!edit || typeof edit !== "object" || !included.has(edit.id) || seen.has(edit.id)) throw new AppError(400, "Invalid question in answer changes.");
    seen.add(edit.id);
    const question = questions.get(edit.id);
    const value = edit.answer;
    if (value === null || (question.kind === "written" && value === "")) {
      delete answers[edit.id];
      continue;
    }
    if (question.kind === "mcq") {
      if (!Number.isSafeInteger(value) || value < 0 || value >= included.get(edit.id).options.length) throw new AppError(400, "Choose a valid answer option.");
      answers[edit.id] = value;
    } else {
      if (typeof value !== "string" || value.length > 4000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/.test(value)) {
        throw new AppError(400, "Use up to 4,000 characters per written answer.");
      }
      answers[edit.id] = value.replace(/\r\n?/g, "\n");
    }
  }
  return answers;
}

async function complete(tx, scope, attempt, questions, kind, at) {
  const answers = JSON.parse(attempt.answers);
  const order = JSON.parse(attempt.question_order);
  let points = 0;
  for (const { id, options } of order) {
    const question = questions.get(id);
    if (question.kind === "mcq" && options[answers[id]] === question.correct_choice) points += question.points;
  }
  await tx.run(`UPDATE tickyone_exam_attempt SET answers=?,submitted_at=?,submission_kind=?,mcq_points=?,revision=revision+1
    WHERE tenant_id=? AND entity_id=? AND invitation_id=?`, [attempt.answers, at, kind, points, ...scope]);
  Object.assign(attempt, { submitted_at: at, submission_kind: kind, mcq_points: points, revision: attempt.revision + 1 });
}

async function expire(tx, scope, attempt, questions, now) {
  if (attempt && !attempt.submitted_at && Date.parse(attempt.deadline_at) <= now) {
    await complete(tx, scope, attempt, questions, "expired", attempt.deadline_at);
  }
}

function maxPoints(questions) {
  return [...questions.values()].reduce((sum, question) => sum + question.points, 0);
}

function candidateView(invitation, attempt, questions, now, saved = undefined, appeal = null) {
  const exam = { title: invitation.title, company: invitation.company, roll: invitation.roll,
    opensAt: invitation.opens_at, closesAt: invitation.closes_at, minutes: invitation.minutes, serverNow: iso(now) };
  if (!attempt) {
    const at = iso(now);
    return { ...exam, state: at < invitation.opens_at ? "waiting" : at >= invitation.closes_at ? "closed" : "ready" };
  }
  if (attempt.submitted_at) return {
    ...exam, state: "submitted", submittedAt: attempt.submitted_at, submittedByTimer: attempt.submission_kind === "expired",
    ...(saved === undefined ? {} : { saved }),
    ...(attempt.released_at ? { result: { score: attempt.mcq_points + (attempt.written_points || 0), maxPoints: maxPoints(questions), releasedAt: attempt.released_at } } : {}),
    ...(appeal ? { appeal: appeals.candidateView(appeal) } : {}),
  };
  const order = JSON.parse(attempt.question_order);
  const answers = JSON.parse(attempt.answers);
  return { ...exam, state: "working", revision: attempt.revision, deadlineAt: attempt.deadline_at,
    ...(saved === undefined ? {} : { saved }),
    questions: order.map(({ id, options }) => {
      const { kind, points, prompt, choices } = questions.get(id);
      return { id, kind, points, prompt, ...(kind === "mcq" ? { choices: options.map((index) => choices[index]) } : {}),
        answer: Object.hasOwn(answers, id) ? answers[id] : null };
    }),
  };
}

async function candidate(tx, kind, authorization, action, values) {
  if (typeof authorization !== "string" || !credential.test(authorization) || !candidateActions.has(action)) {
    throw new AppError(403, "Candidate access denied.");
  }
  const presented = digest(authorization);
  const located = await tx.get("SELECT tenant_id,entity_id,id FROM tickyone_exam_invitation WHERE digest=?", [presented]);
  if (!located) throw new AppError(403, "Candidate access denied.");
  const scope = [located.tenant_id, located.entity_id, located.id];
  // Take the same tenant entitlement lock as workspace requests, then serialize only this invitation.
  await tx.get("SELECT id FROM tickyone_tenant WHERE id=?" + (kind === "pg" ? " FOR SHARE" : ""), [located.tenant_id]);
  const invitation = await loadInvitation(tx, scope, kind);
  const modules = await tx.get("SELECT modules FROM tickyone_module_selection WHERE tenant_id=? AND entity_id=?", scope.slice(0, 2));
  const now = Date.now();
  const at = iso(now);
  if (!invitation || invitation.digest !== presented || invitation.revoked_at || invitation.access_until <= at ||
      !selected(modules?.modules ?? null).includes("exams")) {
    throw new AppError(403, "Candidate access denied.");
  }
  const linked = await tx.get(`SELECT a.stage FROM tickyone_hiring_assessment link JOIN tickyone_hiring_application a
    ON a.tenant_id=link.tenant_id AND a.entity_id=link.entity_id AND a.id=link.application_id
    WHERE link.tenant_id=? AND link.entity_id=? AND link.invitation_id=?`, scope);
  let attempt = await loadAttempt(tx, scope);
  if (linked && ["withdrawn", "rejected"].includes(linked.stage) && !attempt?.submitted_at) throw new AppError(403, "Candidate access denied.");
  if (!attempt && action === "exam-candidate-start") {
    if (at < invitation.opens_at || at >= invitation.closes_at) throw new AppError(409, "The exam is outside its scheduled window.");
    const questions = await questionsFor(tx, invitation);
    const order = shuffled([...questions.values()]).map(({ id, choices }) => ({ id, options: shuffled(choices.map((_, index) => index)) }));
    const deadline = Math.min(Date.parse(invitation.closes_at), now + invitation.minutes * 60000);
    await tx.run(`INSERT INTO tickyone_exam_attempt
      (tenant_id,entity_id,invitation_id,started_at,deadline_at,question_order,answers,revision) VALUES (?,?,?,?,?,?,?,0)`,
    [...scope, at, iso(deadline), JSON.stringify(order), "{}"]);
    attempt = await loadAttempt(tx, scope);
    return candidateView(invitation, attempt, questions, now);
  }
  if (!attempt) {
    if (action !== "exam-candidate-status") throw new AppError(409, "Start the exam first.");
    return candidateView(invitation, null, null, now);
  }
  const questions = await questionsFor(tx, invitation);
  const writing = ["exam-candidate-save", "exam-candidate-submit"].includes(action);
  await expire(tx, scope, attempt, questions, now);
  if (action === "exam-candidate-integrity") {
    if (attempt.submitted_at) return { accepted: false };
    if (!validId(values?.eventId) || !["visibility-hidden", "fullscreen-exit"].includes(values?.eventType))
      throw new AppError(400, "Invalid integrity event.");
    const count = await tx.get("SELECT COUNT(*) AS total FROM tickyone_exam_integrity_event WHERE tenant_id=? AND entity_id=? AND invitation_id=?", scope);
    if (Number(count.total) >= 200) return { accepted: false };
    const recent = await tx.get("SELECT id FROM tickyone_exam_integrity_event WHERE tenant_id=? AND entity_id=? AND invitation_id=? AND event_type=? AND received_at>? LIMIT 1",
      [...scope, values.eventType, iso(now - 2000)]);
    if (recent) return { accepted: false };
    const saved = await tx.get(`INSERT INTO tickyone_exam_integrity_event
      (tenant_id,entity_id,invitation_id,id,event_type,received_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT DO NOTHING RETURNING id`, [...scope, values.eventId, values.eventType, at]);
    return { accepted: Boolean(saved) };
  }
  if (action === "exam-candidate-appeal") await appeals.submit(tx, scope, attempt, values, at);
  if (attempt.submitted_at || !writing) {
    const appeal = attempt.released_at ? await appeals.get(tx, scope) : null;
    return candidateView(invitation, attempt, questions, now, writing ? false : undefined, appeal);
  }
  if (!values || typeof values !== "object" || Array.isArray(values) || values.revision !== attempt.revision) {
    throw new AppError(409, "A newer version exists. Reload your saved answers.");
  }
  const current = JSON.parse(attempt.answers);
  const next = updateAnswers(current, JSON.parse(attempt.question_order), questions, values.edits);
  const serialized = JSON.stringify(next);
  if (action === "exam-candidate-submit") {
    attempt.answers = serialized;
    await complete(tx, scope, attempt, questions, "candidate", at);
  } else if (serialized !== attempt.answers) {
    await tx.run("UPDATE tickyone_exam_attempt SET answers=?,revision=revision+1 WHERE tenant_id=? AND entity_id=? AND invitation_id=?",
      [serialized, ...scope]);
    Object.assign(attempt, { answers: serialized, revision: attempt.revision + 1 });
  }
  return candidateView(invitation, attempt, questions, now, true);
}

async function roster(tx, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  if (!validId(values.paperId) || (values.after !== undefined && !/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(values.after)) ||
      (values.appealsOnly !== undefined && typeof values.appealsOnly !== "boolean")) {
    throw new AppError(400, "Choose a scheduled paper and valid filters.");
  }
  const scope = [claims.tenantId, entity.id, values.paperId];
  const paper = await tx.get(`SELECT id,title,opens_at AS "opensAt",closes_at AS "closesAt" FROM tickyone_exam_paper
    WHERE tenant_id=? AND entity_id=? AND id=?`, scope);
  if (!paper) throw new AppError(404, "Exam unavailable.");
  const rows = await tx.all(`SELECT i.id,i.roll,i.candidate,i.revoked_at AS "revokedAt",
      a.deadline_at AS "deadlineAt",a.submitted_at AS "submittedAt",a.graded_at AS "gradedAt",a.released_at AS "releasedAt",
      appeal.status AS "appealStatus",appeal.published_at AS "appealPublishedAt"
    FROM tickyone_exam_invitation i LEFT JOIN tickyone_exam_attempt a
      ON a.tenant_id=i.tenant_id AND a.entity_id=i.entity_id AND a.invitation_id=i.id
    LEFT JOIN tickyone_exam_appeal appeal
      ON appeal.tenant_id=i.tenant_id AND appeal.entity_id=i.entity_id AND appeal.invitation_id=i.id
    WHERE i.tenant_id=? AND i.entity_id=? AND i.paper_id=?${values.after ? " AND i.roll>?" : ""}
      ${values.appealsOnly ? "AND appeal.status IS NOT NULL AND appeal.published_at IS NULL AND i.revoked_at IS NULL" : ""}
    ORDER BY i.roll LIMIT ?`, [...scope, ...(values.after ? [values.after] : []), pageSize + 1]);
  const entries = rows.slice(0, pageSize).map((row) => ({ ...row }));
  return { paper: { ...paper }, entries, next: rows.length > pageSize ? entries.at(-1).roll : null };
}

async function reviewDetail(tx, kind, claims, workspaces, values) {
  const entity = companyFor(claims, workspaces, values);
  if (!validId(values.id)) throw new AppError(400, "Choose a candidate.");
  const scope = [claims.tenantId, entity.id, values.id];
  const invitation = await loadInvitation(tx, scope, kind);
  if (!invitation) throw new AppError(404, "Candidate unavailable.");
  const attempt = await loadAttempt(tx, scope);
  if (!attempt) throw new AppError(409, "The exam has not been started.");
  const questions = await questionsFor(tx, invitation);
  await expire(tx, scope, attempt, questions, Date.now());
  if (!attempt.submitted_at) throw new AppError(409, "The candidate is still working.");
  const answers = JSON.parse(attempt.answers);
  const grades = JSON.parse(attempt.grades || "{}");
  const written = JSON.parse(attempt.question_order).flatMap(({ id }) => {
    const { kind, points, prompt, rubric, structured_rubric } = questions.get(id);
    return kind === "written" ? [{ id, points, prompt, rubric, structuredRubric: structured_rubric ? JSON.parse(structured_rubric) : null, answer: answers[id] || "", grade: grades[id] ?? null }] : [];
  });
  const appeal = attempt.released_at ? await appeals.get(tx, scope) : null;
  return {
    candidate: invitation.candidate, roll: invitation.roll, title: invitation.title,
    mcqPoints: attempt.mcq_points, writtenPoints: attempt.written_points, maxPoints: maxPoints(questions),
    submittedAt: attempt.submitted_at, releasedAt: attempt.released_at, written,
    canGrade: !invitation.revoked_at && claims.role === "reviewer" && invitation.created_by !== claims.subjectId && !attempt.graded_at && !attempt.released_at && written.length > 0,
    canRelease: claims.role === "hr" && !attempt.released_at && !invitation.revoked_at && (!written.length || attempt.graded_at) && invitation.closes_at <= iso(Date.now()),
    appeal: appeal ? { ...appeal, originalGrades: JSON.parse(appeal.originalGrades),
      revisedGrades: appeal.revisedGrades ? JSON.parse(appeal.revisedGrades) : null } : null,
    canReviewAppeal: appeal?.status === "pending" && !invitation.revoked_at && appeals.separateReviewer(claims, invitation, attempt),
    canPublishAppeal: claims.role === "hr" && Boolean(appeal && appeal.status !== "pending" && !appeal.publishedAt && !invitation.revoked_at),
  };
}

async function change(tx, kind, claims, actor, entity, action, values) {
  const reviewing = ["exam-grade", "exam-appeal-adjust", "exam-appeal-uphold"].includes(action);
  if (claims.role !== (reviewing ? "reviewer" : "hr")) throw new AppError(403, "Exam change access denied.");
  const { tenantId, subjectId } = claims;
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  const now = Date.now();
  const at = iso(now);
  const id = action === "exam-invite" ? randomUUID() : values.id;
  const scope = [tenantId, entity.id, id];
  let invitationCode;
  if (action === "exam-invite") {
    const paper = validId(values.paperId) && await tx.get("SELECT closes_at FROM tickyone_exam_paper WHERE tenant_id=? AND entity_id=? AND id=?",
      [tenantId, entity.id, values.paperId]);
    if (!paper || paper.closes_at <= at) throw new AppError(404, "An open or upcoming exam is required.");
    const roll = safeLabel(values.roll).toUpperCase();
    if (!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(roll)) throw new AppError(400, "Use up to 32 letters, numbers, underscores or dashes for the roll.");
    if (values.applicationId !== undefined && values.courseAssignment !== undefined) throw new AppError(400, "Choose one invitation purpose.");
    let candidate;
    if (values.courseAssignment !== undefined) candidate = await courseAssessments.invite(tx, claims, entity, values.courseAssignment);
    else if (values.applicationId !== undefined) candidate = await hiringHandoffs.inviteCandidate(tx, kind, entity, tenantId, values.applicationId);
    else candidate = safeLabel(values.candidate);
    invitationCode = "exam_" + randomBytes(32).toString("hex");
    const saved = await tx.get(`INSERT INTO tickyone_exam_invitation
      (tenant_id,entity_id,id,paper_id,candidate,roll,digest,issued_by,issued_at,access_until)
      VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id`,
    [...scope, values.paperId, candidate, roll, digest("Bearer " + invitationCode), subjectId, at, iso(Date.parse(paper.closes_at) + 30 * 86400000)]);
    if (!saved) throw new AppError(409, "This roll is already used on the exam.");
    if (values.applicationId !== undefined) await hiringHandoffs.attachExam(tx, tenantId, entity.id, values.applicationId, values.paperId, id);
    if (values.courseAssignment !== undefined) await courseAssessments.attach(tx, tenantId, entity.id, values.courseAssignment, values.paperId, id);
  } else {
    const invitation = validId(id) && await loadInvitation(tx, scope, kind);
    if (!invitation) throw new AppError(404, "Candidate unavailable.");
    if (action === "exam-renew-code") {
      if (invitation.revoked_at || invitation.access_until <= at) throw new AppError(409, "This invitation can no longer be renewed.");
      invitationCode = "exam_" + randomBytes(32).toString("hex");
      await tx.run("UPDATE tickyone_exam_invitation SET digest=? WHERE tenant_id=? AND entity_id=? AND id=?",
        [digest("Bearer " + invitationCode), ...scope]);
    } else if (action === "exam-revoke") {
      if (invitation.revoked_at) throw new AppError(409, "This invitation has already been revoked.");
      await tx.run("UPDATE tickyone_exam_invitation SET revoked_at=? WHERE tenant_id=? AND entity_id=? AND id=?", [at, ...scope]);
    } else {
      const attempt = await loadAttempt(tx, scope);
      if (!attempt) throw new AppError(409, "A submitted attempt is required.");
      const questions = await questionsFor(tx, invitation);
      await expire(tx, scope, attempt, questions, now);
      if (action.startsWith("exam-appeal-")) {
        await appeals.change(tx, scope, claims, invitation, attempt, questions, action, values, at);
      } else {
        if (!attempt.submitted_at || attempt.released_at) throw new AppError(409, "Only submitted, unreleased attempts can be changed.");
        const written = [...questions.values()].filter(({ kind }) => kind === "written");
        if (action === "exam-grade") {
          if (invitation.created_by === subjectId) throw new AppError(403, "A different reviewer must grade this exam.");
          if (attempt.graded_at || !written.length) throw new AppError(409, "No ungraded written questions remain.");
          const { grades, score } = appeals.writtenGrades(written, values.grades);
          await tx.run(`UPDATE tickyone_exam_attempt SET written_points=?,grades=?,graded_by=?,graded_at=?
            WHERE tenant_id=? AND entity_id=? AND invitation_id=?`, [score, JSON.stringify(grades), subjectId, at, ...scope]);
        } else {
          if (invitation.revoked_at || invitation.closes_at > at || (written.length && !attempt.graded_at)) {
            throw new AppError(409, "Release requires a valid invitation, a closed exam and completed grading.");
          }
          await tx.run("UPDATE tickyone_exam_attempt SET released_by=?,released_at=? WHERE tenant_id=? AND entity_id=? AND invitation_id=?",
            [subjectId, at, ...scope]);
        }
      }
    }
  }
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [tenantId, entity.id, randomUUID(), subjectId, actor, action, id, at]);
  entity.revision = revision;
  return invitationCode ? { invitationCode } : undefined;
}

module.exports = { candidateActions, staffActions, candidate, roster, reviewDetail, change };
