"use strict";

const { randomUUID } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { selected } = require("./modules");
const { parseLocal, dayWindow } = require("../../public/tickyone/room-time");
const hiring = require("./hiring");
const handoffs = require("./hiring-handoffs");

const publicActions = new Set(["careers-offer-answer", "careers-withdraw", "careers-interview-answer"]);
const reviewActions = ["application-offer-approve", "application-offer-return"];
const terminal = ["accepted", "declined", "rejected", "withdrawn"];
const nowText = () => new Date().toISOString();

function readApplication(tx, scope, kind) {
  return tx.get(`SELECT id,job_id,stage,last_event,interview_at,interview_location,interview_response,interview_version,recommendation
    FROM tickyone_hiring_application WHERE tenant_id=? AND entity_id=? AND id=?` + (kind === "pg" ? " FOR UPDATE" : ""), scope);
}

function currentOffer(tx, scope) {
  return tx.get(`SELECT version,start_on AS "startOn",reply_by AS "replyBy",terms,status,proposed_by AS "proposedBy",
      published_at AS "publishedAt",answered_at AS "answeredAt"
    FROM tickyone_hiring_offer WHERE tenant_id=? AND entity_id=? AND application_id=? ORDER BY version DESC LIMIT 1`, scope);
}

async function updateStage(tx, scope, record, stage, event, note, actor, at) {
  const sequence = record.last_event + 1;
  await tx.run(`UPDATE tickyone_hiring_application SET stage=?,last_event=? WHERE tenant_id=? AND entity_id=? AND id=?`,
    [stage, sequence, ...scope]);
  await tx.run(`INSERT INTO tickyone_hiring_event (tenant_id,entity_id,application_id,seq,action,note,actor_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope, sequence, event, note, actor, at]);
}

async function offerAction(tx, claims, scope, record, offer, action, values, at) {
  if (action === "application-offer-propose") {
    const expired = offer && offer.replyBy <= at && (
      (record.stage === "offered" && offer.status === "offered") ||
      (record.stage === "offer-review" && ["pending", "approved"].includes(offer.status))
    );
    if (!expired && (record.stage !== "interviewed" || record.recommendation !== "advance")) {
      throw new AppError(409, "Record an interview recommendation to advance before proposing an offer.");
    }
    const { startOn } = values;
    const day = typeof startOn === "string" && dayWindow(startOn);
    const reply = parseLocal(values.replyBy);
    if (!day || !reply || reply <= Date.parse(at) || reply >= Date.parse(day[0])) {
      throw new AppError(400, "Choose a future reply deadline before the start date.");
    }
    if (expired) await tx.run("UPDATE tickyone_hiring_offer SET status='expired' WHERE tenant_id=? AND entity_id=? AND application_id=? AND version=?",
      [...scope, offer.version]);
    const version = (offer?.version ?? 0) + 1;
    await tx.run(`INSERT INTO tickyone_hiring_offer
      (tenant_id,entity_id,application_id,version,start_on,reply_by,terms,status,proposed_by,proposed_at)
      VALUES (?,?,?,?,?,?,?,'pending',?,?)`, [...scope, version, startOn, new Date(reply).toISOString(),
      hiring.text(values.terms, 4000, "offer terms"), claims.subjectId, at]);
    return { stage: "offer-review", note: "Offer version " + version };
  }
  if (!offer || values.version !== offer.version || record.stage !== "offer-review") throw new AppError(409, "Refresh and choose the current offer.");
  if (reviewActions.includes(action)) {
    if (offer.status !== "pending") throw new AppError(409, "This version is no longer awaiting review.");
    if (offer.proposedBy === claims.subjectId) throw new AppError(403, "A different reviewer must review the offer.");
    const approved = action === "application-offer-approve";
    if (approved && offer.replyBy <= at) throw new AppError(409, "The offer reply deadline has passed.");
    const note = approved && !values.note ? null : hiring.text(values.note, 1200, "a review reason");
    await tx.run("UPDATE tickyone_hiring_offer SET status=?,reviewed_by=?,reviewed_at=? WHERE tenant_id=? AND entity_id=? AND application_id=? AND version=?",
      [approved ? "approved" : "returned", claims.subjectId, at, ...scope, offer.version]);
    return { stage: approved ? "offer-review" : "interviewed", note };
  }
  if (offer.status !== "approved" || offer.replyBy <= at) throw new AppError(409, "A current approved offer is required.");
  const counts = await tx.get(`SELECT j.headcount,
    (SELECT COUNT(*) FROM tickyone_hiring_application a WHERE a.tenant_id=j.tenant_id AND a.entity_id=j.entity_id AND a.job_id=j.id
      AND (a.stage='accepted' OR (a.stage='offered' AND EXISTS (
        SELECT 1 FROM tickyone_hiring_offer o WHERE o.tenant_id=a.tenant_id AND o.entity_id=a.entity_id AND o.application_id=a.id
          AND o.status='offered' AND o.reply_by>?
      )))) AS reserved FROM tickyone_hiring_job j WHERE j.tenant_id=? AND j.entity_id=? AND j.id=?`,
  [at, ...scope.slice(0, 2), record.job_id]);
  if (counts.reserved >= counts.headcount) throw new AppError(409, "All approved positions already have active or accepted offers.");
  await tx.run(`UPDATE tickyone_hiring_offer SET status='offered',published_at=?
    WHERE tenant_id=? AND entity_id=? AND application_id=? AND version=?`, [at, ...scope, offer.version]);
  return { stage: "offered", note: "Offer version " + offer.version };
}

async function change(tx, kind, claims, actor, entity, action, values) {
  if (claims.role !== (reviewActions.includes(action) ? "reviewer" : "hr")) throw new AppError(403, "Application change access denied.");
  if (!validId(values.id)) throw new AppError(400, "Choose an application.");
  const scope = [claims.tenantId, entity.id, values.id];
  const revision = await advanceCompanyRevision(tx, claims.tenantId, entity);
  const record = await readApplication(tx, scope, kind);
  if (!record) throw new AppError(404, "Application unavailable.");
  if (terminal.includes(record.stage)) throw new AppError(409, "This application is closed.");
  const at = nowText();
  let stage;
  let note;
  if (action.startsWith("application-offer-")) {
    ({ stage, note } = await offerAction(tx, claims, scope, record, await currentOffer(tx, scope), action, values, at));
  } else if (action === "application-shortlist") {
    if (record.stage !== "received") throw new AppError(409, "Only received applications can be shortlisted.");
    stage = "shortlisted";
    note = hiring.text(values.note, 1200, "a shortlist reason");
  } else if (action === "application-interview") {
    if (!["shortlisted", "interview"].includes(record.stage)) throw new AppError(409, "Shortlist the applicant before scheduling an interview.");
    const starts = parseLocal(values.starts);
    if (!starts || starts <= Date.parse(at)) throw new AppError(400, "Choose a future interview time in Dhaka.");
    const location = safeLabel(values.location);
    const interview = new Date(starts).toISOString();
    if (record.stage === "interview" && interview === record.interview_at && location === record.interview_location) {
      throw new AppError(409, "Choose a different time or location for this interview.");
    }
    await tx.run(`UPDATE tickyone_hiring_application SET interview_at=?,interview_location=?,interview_response=NULL,interview_version=interview_version+1
      WHERE tenant_id=? AND entity_id=? AND id=?`, [interview, location, ...scope]);
    stage = "interview";
    note = values.starts.replace("T", " ") + " Dhaka · " + location;
  } else if (action === "application-evaluate") {
    if (!["interview", "interviewed"].includes(record.stage) || !record.interview_at || record.interview_at > at) {
      throw new AppError(409, "Record the evaluation after the scheduled interview.");
    }
    if (!["advance", "hold", "decline"].includes(values.recommendation)) throw new AppError(400, "Choose a human recommendation.");
    const evidence = hiring.text(values.note, 1800, "interview evidence");
    await tx.run("UPDATE tickyone_hiring_application SET recommendation=? WHERE tenant_id=? AND entity_id=? AND id=?",
      [values.recommendation, ...scope]);
    stage = "interviewed";
    note = values.recommendation + " · " + evidence;
  } else {
    if (["offered", "offer-review"].includes(record.stage)) throw new AppError(409, "Resolve the current offer review first.");
    stage = "rejected";
    note = hiring.text(values.note, 1200, "a decision reason");
  }
  await updateStage(tx, scope, record, stage, action, note, claims.subjectId, at);
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`, [...scope.slice(0, 2), randomUUID(), claims.subjectId, actor, action, record.id, at]);
  entity.revision = revision;
}

async function detail(tx, claims, workspaces, values) {
  const data = await hiring.applicant(tx, claims, workspaces, values);
  const entity = workspaces.find(({ id }) => id === values.entityId);
  const scope = [claims.tenantId, values.entityId, values.id];
  const record = await readApplication(tx, scope);
  const offer = await currentOffer(tx, scope);
  const rows = await tx.all(`SELECT e.seq,e.action,e.note,e.at,s.name AS actor FROM tickyone_hiring_event e
    LEFT JOIN tickyone_subject s ON s.tenant_id=e.tenant_id AND s.id=e.actor_id
    WHERE e.tenant_id=? AND e.entity_id=? AND e.application_id=? ORDER BY e.seq DESC LIMIT 30`, scope);
  const ready = nowText();
  const { proposedBy, ...displayOffer } = offer || {};
  const expired = offer?.replyBy <= ready && ["offered", "approved", "pending"].includes(offer?.status);
  const exams = entity.modules.includes("exams") ? await handoffs.exams(tx, scope) : [];
  const onboarding = entity.modules.includes("people") && claims.role === "hr" ? await handoffs.onboardingRecord(tx, scope) : null;
  return {
    ...data, interviewAt: record.interview_at, interviewLocation: record.interview_location, interviewResponse: record.interview_response,
    recommendation: record.recommendation,
    offer: offer ? { ...displayOffer, expired } : null,
    canReviewOffer: claims.role === "reviewer" && record.stage === "offer-review" && offer?.status === "pending" && proposedBy !== claims.subjectId,
    canEvaluate: claims.role === "hr" && ["interview", "interviewed"].includes(record.stage) && record.interview_at && record.interview_at <= ready,
    canProposeOffer: claims.role === "hr" && ((record.stage === "interviewed" && record.recommendation === "advance") ||
      (expired && ["offer-review", "offered"].includes(record.stage))),
    exams, onboarding,
    canInviteExam: claims.role === "hr" && entity.modules.includes("exams") && ["shortlisted", "interview", "interviewed"].includes(record.stage),
    canOnboard: claims.role === "hr" && entity.modules.includes("people") && record.stage === "accepted" && !onboarding,
    history: rows.map((row) => ({ ...row, actor: row.actor || "Applicant" })),
  };
}

async function publicChange(tx, kind, action, values, authorization) {
  const token = typeof authorization === "string" && authorization.startsWith("Bearer ") ? authorization.slice(7) : null;
  if (!token || !hiring.secret.test(token)) throw new AppError(403, "Tracking access denied.");
  const found = await tx.get("SELECT tenant_id,entity_id,id FROM tickyone_hiring_application WHERE tracking_digest=?", [hiring.digest(token)]);
  if (!found) throw new AppError(403, "Tracking access denied.");
  const scope = [found.tenant_id, found.entity_id, found.id];
  await tx.get("SELECT id FROM tickyone_tenant WHERE id=?" + (kind === "pg" ? " FOR SHARE" : ""), [found.tenant_id]);
  const module = await tx.get("SELECT modules FROM tickyone_module_selection WHERE tenant_id=? AND entity_id=?", scope.slice(0, 2));
  if (!module || !selected(module.modules).includes("hiring")) throw new AppError(403, "Tracking access denied.");
  const record = await readApplication(tx, scope, kind);
  if (!record) throw new AppError(403, "Tracking access denied.");
  const choice = values?.choice;
  const at = nowText();
  if (action === "careers-interview-answer") {
    if (!["confirmed", "reschedule"].includes(choice)) throw new AppError(400, "Choose an interview response.");
    if (record.stage !== "interview" || record.interview_at <= at || values.version !== record.interview_version) {
      throw new AppError(409, "Refresh and choose the current upcoming interview.");
    }
    if (record.interview_response === choice) return { choice };
    await tx.run(`UPDATE tickyone_hiring_application SET interview_response=? WHERE tenant_id=? AND entity_id=? AND id=?`,
      [choice, ...scope]);
    await updateStage(tx, scope, record, "interview", action, choice, null, at);
    return { choice };
  }
  const stage = action === "careers-withdraw" ? "withdrawn" : choice === "accept" ? "accepted" : choice === "decline" ? "declined" : null;
  if (!stage) throw new AppError(400, "Choose an offer response.");
  if (record.stage === stage) return { stage };
  if (terminal.includes(record.stage)) throw new AppError(409, "This application is closed.");
  const offer = await currentOffer(tx, scope);
  if (action === "careers-offer-answer" && (record.stage !== "offered" || offer?.status !== "offered" ||
      offer.replyBy <= at || values?.version !== offer.version)) throw new AppError(409, "A current offer is required.");
  if (offer && ["pending", "approved", "offered"].includes(offer.status)) {
    await tx.run("UPDATE tickyone_hiring_offer SET status=?,answered_at=? WHERE tenant_id=? AND entity_id=? AND application_id=? AND version=?",
      [stage, at, ...scope, offer.version]);
  }
  await updateStage(tx, scope, record, stage, action, null, null, at);
  return { stage };
}

module.exports = { change, detail, publicActions, publicChange };
