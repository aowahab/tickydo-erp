"use strict";

const HR = require("../../public/tickyone/model");
const workspaceApps = require("../../public/tickyone/workspace");
const { AppError } = require("../../lib/errors");
const { database } = require("./store");
const { verifyKey } = require("./policy");
const moduleSelection = require("./modules");
const notifications = require("./notifications");
const branding = require("./branding");
const routing = require("./approval-routing");
const deadlines = require("./approval-deadlines");
const escalation = require("./approval-escalation");
const auditHistory = require("./audit-history");
const organization = require("./organization");
const accessKeys = require("./access-keys");
const workspaceSearch = require("./workspace-search");
const notices = require("./notices");
const meetingRooms = require("./meeting-rooms");
const connectedApps = require("./connected-apps");
const noticeAssistant = require("./notice-assistant");
const directory = require("./directory");
const lunch = require("./lunch");
const lunchClaims = require("./lunch-claims");
const seats = require("./seats");
const helpdesk = require("./helpdesk");
const visitors = require("./visitors");
const assets = require("./assets");
const transport = require("./transport");
const workplaceInbox = require("./workplace-inbox");
const workplaceOverview = require("./workplace-overview");
const examBank = require("./exam-bank");
const learning = require("./learning");
const courseCertificates = require("./course-certificates");
const examDrafts = require("./exam-drafts");
const examAIGrading = require("./exam-ai-grading");
const examAttempts = require("./exam-attempts");
const knowledge = require("./knowledge");
const hiring = require("./hiring");
const hiringWorkflow = require("./hiring-workflow");
const hiringHandoffs = require("./hiring-handoffs");

const response = (status, body) => ({ status, body, headers: { "Cache-Control": "no-store" } });
const preferenceRoles = ["hr", "employee", "reviewer"];
const adminActions = ["set-modules", "set-notification-policy", "set-branding", "set-approval-routes", "set-approval-deadlines",
  "set-approval-escalation", "set-lunch-cutoff", "set-lunch-override", "set-ticket-targets", ...connectedApps.actions];

async function access(tx, claims, kind, action) {
  const { tenantId, subjectId, role } = claims;
  const admin = role === "module-admin";
  // Settings changes must wait for decisions using the current entitlements and opt-ins.
  const changingSettings = admin ? adminActions.includes(action)
    : preferenceRoles.includes(role) && action === "set-notification-preference";
  const lock = kind === "pg" ? (changingSettings ? " FOR UPDATE" : " FOR SHARE") : "";
  const tenant = await tx.get("SELECT id,name FROM tickyone_tenant WHERE id=?" + lock, [tenantId]);
  if (!tenant) throw new AppError(403, "Access denied.");
  const actor = await tx.get("SELECT name FROM tickyone_subject WHERE tenant_id=? AND id=? AND enabled=1", [tenantId, subjectId]);
  if (!actor) throw new AppError(403, "Access denied.");
  const workspaces = await tx.all(`SELECT e.id,e.name,w.revision,m.modules,b.display_name,b.theme,s.reviewer_id AS "escalationReviewer"${admin ? "" : ",w.content,g.employee_id"}
    FROM ${admin ? "tickyone_module_admin_grant" : "tickyone_grant"} g
    JOIN tickyone_entity e ON e.tenant_id=g.tenant_id AND e.id=g.entity_id
    JOIN tickyone_company_workspace w ON w.tenant_id=e.tenant_id AND w.entity_id=e.id
    LEFT JOIN tickyone_module_selection m ON m.tenant_id=e.tenant_id AND m.entity_id=e.id
    LEFT JOIN tickyone_company_branding b ON b.tenant_id=e.tenant_id AND b.entity_id=e.id
    LEFT JOIN tickyone_approval_escalation s ON s.tenant_id=e.tenant_id AND s.entity_id=e.id
    WHERE g.tenant_id=? AND g.subject_id=?${admin ? "" : " AND g.role=?"} ORDER BY e.name,e.id`,
  admin ? [tenantId, subjectId] : [tenantId, subjectId, role]);
  if (!workspaces.length) throw new AppError(403, "Access denied.");
  for (const workspace of workspaces) {
    workspace.modules = moduleSelection.selected(workspace.modules);
    workspace.escalationReviewer ??= "";
    workspace.branding = { displayName: workspace.display_name ?? "", theme: workspace.theme ?? "standard" };
    Object.assign(workspace, await routing.read(tx, tenantId, workspace.id));
    workspace.approvalHours = admin || role === "reviewer" ? await deadlines.read(tx, tenantId, workspace.id) : {};
  }
  return { tenant, actor, workspaces };
}

function revisions(workspaces) {
  return Object.fromEntries(workspaces.map(({ id, revision }) => [id, revision]));
}

function requireRevision(body, entity) {
  if (!body.revision || !Object.hasOwn(body.revision, entity.id) || body.revision[entity.id] !== entity.revision) {
    throw new AppError(409, "Data changed. Refresh before retrying.");
  }
}

async function recordAudit(tx, claims, entity, event) {
  await tx.run(`INSERT INTO tickyone_audit
    (tenant_id,entity_id,id,subject_id,actor,action,record_id,at) VALUES (?,?,?,?,?,?,?,?)`,
  [claims.tenantId, entity.id, event.id, claims.subjectId, event.actor, event.action, event.record, event.at]);
}

async function manageSettings(tx, claims, context, body) {
  const { tenantId, subjectId, role } = claims;
  const { tenant, actor, workspaces } = context;
  if (body.action) {
    if (!adminActions.includes(body.action)) {
      throw new AppError(403, "Module administration access only.");
    }
    const entity = workspaces.find(({ id }) => id === body.values?.entityId);
    if (!entity) throw new AppError(403, "Company access denied.");
    requireRevision(body, entity);
    if (body.action === "set-modules") {
      const desired = moduleSelection.normalize(body.values.modules);
      const revision = await moduleSelection.update(tx, tenantId, entity, desired);
      if (revision !== null) {
        await tx.run(`INSERT INTO tickyone_module_change
          (tenant_id,entity_id,revision,subject_id,actor,before_modules,after_modules,at) VALUES (?,?,?,?,?,?,?,?)`,
        [tenantId, entity.id, revision, subjectId, actor.name,
          JSON.stringify(entity.modules), JSON.stringify(desired), new Date().toISOString()]);
        Object.assign(entity, { modules: desired, revision });
      }
    } else if (body.action === "set-notification-policy") {
      const channels = notifications.normalize(body.values.channels);
      const revision = await notifications.setPolicy(tx, tenantId, entity, channels);
      if (revision !== null) {
        await recordAudit(tx, claims, entity, {
          id: crypto.randomUUID(), actor: actor.name, action: "notification-channels", record: entity.id, at: new Date().toISOString(),
        });
        entity.revision = revision;
      }
    } else if (body.action === "set-branding") {
      const desired = workspaceApps.normalizeBranding(body.values);
      if (!desired) throw new AppError(400, "Choose a theme and use up to 60 characters on one line.");
      const revision = await branding.update(tx, tenantId, entity, desired);
      if (revision !== null) {
        await recordAudit(tx, claims, entity, {
          id: crypto.randomUUID(), actor: actor.name, action: "company-branding", record: entity.id, at: new Date().toISOString(),
        });
        Object.assign(entity, { branding: desired, revision });
      }
    } else if (body.action === "set-approval-routes") {
      const revision = await routing.update(tx, tenantId, entity, body.values.routes, body.values.finalRoutes);
      if (revision !== null) {
        await recordAudit(tx, claims, entity, {
          id: crypto.randomUUID(), actor: actor.name, action: "approval-routing", record: entity.id, at: new Date().toISOString(),
        });
        entity.revision = revision;
      }
    } else if (body.action === "set-approval-deadlines") {
      const revision = await deadlines.update(tx, tenantId, entity, body.values.hours);
      if (revision !== null) {
        await recordAudit(tx, claims, entity, {
          id: crypto.randomUUID(), actor: actor.name, action: "approval-deadline", record: entity.id, at: new Date().toISOString(),
        });
        entity.revision = revision;
      }
    } else if (body.action === "set-approval-escalation") {
      const reviewer = body.values.reviewerId;
      const revision = await escalation.update(tx, tenantId, entity, reviewer);
      if (revision !== null) {
        await recordAudit(tx, claims, entity, {
          id: crypto.randomUUID(), actor: actor.name, action: "approval-escalation", record: entity.id, at: new Date().toISOString(),
        });
        Object.assign(entity, { escalationReviewer: reviewer, revision });
      }
    } else if (body.action === "set-lunch-cutoff") {
      const revision = await lunch.setCutoff(tx, tenantId, entity, body.values.cutoff);
      if (revision !== null) {
        await recordAudit(tx, claims, entity, {
          id: crypto.randomUUID(), actor: actor.name, action: "lunch-cutoff", record: entity.id, at: new Date().toISOString(),
        });
        entity.revision = revision;
      }
    } else if (body.action === "set-lunch-override") {
      const revision = await lunch.setOverride(tx, tenantId, entity, body.values.enabled);
      if (revision !== null) {
        await recordAudit(tx, claims, entity, {
          id: crypto.randomUUID(), actor: actor.name, action: "lunch-override", record: entity.id, at: new Date().toISOString(),
        });
        entity.revision = revision;
      }
    } else if (body.action === "set-ticket-targets") {
      const revision = await helpdesk.setTargets(tx, tenantId, entity, body.values.hours);
      if (revision !== null) {
        await recordAudit(tx, claims, entity, {
          id: crypto.randomUUID(), actor: actor.name, action: "ticket-targets", record: entity.id, at: new Date().toISOString(),
        });
        entity.revision = revision;
      }
    } else {
      const changed = await connectedApps.change(tx, claims, entity, body.action, body.values);
      if (changed) {
        await recordAudit(tx, claims, entity, {
          id: crypto.randomUUID(), actor: actor.name, action: body.action, record: changed.id, at: new Date().toISOString(),
        });
        entity.revision = changed.revision;
      }
    }
  }
  const entities = [];
  const data = HR.empty();
  for (const { id, name, modules, branding, approvalRoutes, finalApprovalRoutes, approvalHours, escalationReviewer } of workspaces) {
    const latestChange = await tx.get(`SELECT actor,at FROM tickyone_module_change
      WHERE tenant_id=? AND entity_id=? ORDER BY revision DESC LIMIT 1`, [tenantId, id]);
    entities.push({
      id, name, modules, latestChange, branding, notificationChannels: await notifications.policy(tx, tenantId, id),
      deliverySummary: await notifications.deliverySummary(tx, tenantId, id),
      ...(modules.includes("lunch") ? {
        lunchCutoff: await lunch.cutoffFor(tx, tenantId, id), lunchOverride: await lunch.overrideFor(tx, tenantId, id),
      } : {}),
      ...(modules.includes("helpdesk") ? { ticketTargets: await helpdesk.targets(tx, tenantId, id) } : {}),
      approvalRoutes, finalApprovalRoutes, approvalHours, escalationReviewer, reviewers: await routing.reviewers(tx, tenantId, id),
    });
    data.companies.push({ id, company: name });
  }
  return {
    user: { tenant, name: actor.name, role, subjectId, entities },
    revision: revisions(workspaces), data, workspace: { apps: [], inbox: [] },
  };
}

const actorFor = (claims, name, workspace) => ({
  name, role: claims.role, subjectId: claims.subjectId, company: workspace.id, employeeId: workspace.employee_id,
});

function contentFor(workspace) {
  const db = JSON.parse(workspace.content);
  db.companies = [{ id: workspace.id, company: workspace.id }];
  db.events = [];
  return db;
}

async function scopedAudit(tx, tenant, entity) {
  return tx.all(`SELECT id,actor,subject_id AS "subjectId",action,record_id AS record,at
    FROM tickyone_audit WHERE tenant_id=? AND entity_id=? ORDER BY at DESC,id DESC LIMIT 100`, [tenant, entity]);
}

function scopedData(claims, context, workspace) {
  const actor = actorFor(claims, context.actor.name, workspace);
  return workspaceApps.project(HR.visible(contentFor(workspace), actor), workspace.modules, claims.role);
}

function reviewStep(workspace, module, record) {
  return workspaceApps.reviewStep(workspace.approvalRoutes[module], workspace.finalApprovalRoutes[module], record);
}

async function inboxItems(tx, claims, context, workspace, now, data = scopedData(claims, context, workspace)) {
  const approvals = await escalation.inboxItems(tx, claims.tenantId, workspace, actorFor(claims, context.actor.name, workspace), data, now);
  return [...approvals, ...await workplaceInbox.inboxItems(tx, claims, workspace, now)];
}

async function read(tx, claims, context) {
  const data = HR.empty();
  const entities = [];
  const inbox = [];
  const now = Date.now();
  for (const workspace of context.workspaces) {
    const scoped = scopedData(claims, context, workspace);
    for (const [type, records] of Object.entries(scoped)) {
      const module = workspaceApps.moduleForData(type);
      for (const record of records) {
        const projected = { ...record, company: workspace.name };
        if (Object.hasOwn(workspaceApps.approvalWorkflows, module) && record.status === "Pending") {
          const { stage, reviewerId } = reviewStep(workspace, module, record);
          if (stage) projected.approvalStage = stage;
          if (claims.role === "reviewer") {
            projected.reviewAllowed = (!reviewerId || reviewerId === claims.subjectId) &&
              !workspaceApps.isAuthor(actorFor(claims, context.actor.name, workspace), record);
          }
        }
        data[type].push(projected);
      }
    }
    if (claims.role !== "employee" && workspace.modules.includes("audit")) {
      const audit = await scopedAudit(tx, claims.tenantId, workspace.id);
      data.events.push(...audit.map((record) => ({ ...record, company: workspace.name })));
    }
    const items = await inboxItems(tx, claims, context, workspace, now, scoped);
    if (items.length) {
      const seen = await tx.all("SELECT item_id FROM tickyone_inbox_read WHERE tenant_id=? AND entity_id=? AND subject_id=?",
        [claims.tenantId, workspace.id, claims.subjectId]);
      const readIds = new Set(seen.map(({ item_id }) => item_id));
      const statuses = new Map();
      for (const { noticeId, channel, status } of await notifications.deliveries(tx, claims.tenantId, workspace.id, claims.subjectId)) {
        if (!statuses.has(noticeId)) statuses.set(noticeId, []);
        statuses.get(noticeId).push({ channel, status });
      }
      inbox.push(...items.map((item) => ({
        ...item, company: workspace.name, read: readIds.has(item.id), deliveries: statuses.get(item.id) || [],
      })));
    }
    entities.push({
      id: workspace.id, name: workspace.name, modules: workspace.modules, branding: workspace.branding,
      sites: claims.role === "employee" ? [] : await organization.sites(tx, claims.tenantId, workspace.id),
      ...(claims.role === "reviewer" ? {
        reviewWorkflows: Object.keys(workspaceApps.approvalWorkflows)
          .filter((module) => !workspace.approvalRoutes[module] || workspace.approvalRoutes[module] === claims.subjectId ||
            workspace.finalApprovalRoutes[module] === claims.subjectId),
      } : {}),
      ...(preferenceRoles.includes(claims.role) ? {
        notification: {
          available: await notifications.policy(tx, claims.tenantId, workspace.id),
          selected: await notifications.preference(tx, claims.tenantId, workspace.id, claims.subjectId),
        },
      } : {}),
    });
  }
  data.events.sort((a, b) => b.at.localeCompare(a.at));
  const user = {
    name: context.actor.name, role: claims.role, tenant: context.tenant, subjectId: claims.subjectId,
    company: entities.length === 1 ? entities[0].name : null, entities,
  };
  const apps = workspaceApps.catalogue(claims.role, entities.flatMap(({ modules }) => modules));
  return { user, revision: revisions(context.workspaces), data, workspace: { apps, inbox } };
}

async function write(tx, kind, claims, context, body) {
  if (adminActions.includes(body.action)) {
    throw new AppError(403, "Module administration access required.");
  }
  if (!body.values || typeof body.values !== "object" || Array.isArray(body.values)) throw new AppError(400, "Invalid fields.");
  if (body.action === "company") throw new AppError(403, "Company setup requires the organization administrator.");
  if (body.action === "set-notification-preference") {
    if (!preferenceRoles.includes(claims.role)) throw new AppError(403, "Notification preferences are unavailable.");
    const entity = context.workspaces.find(({ id }) => id === body.values.entityId);
    if (!entity) throw new AppError(403, "Company access denied.");
    const channels = notifications.normalize(body.values.channels);
    const available = await notifications.policy(tx, claims.tenantId, entity.id);
    if (channels.some((channel) => !available.includes(channel))) {
      throw new AppError(400, "Select channels enabled for this company.");
    }
    await notifications.setPreference(tx, claims.tenantId, entity.id, claims.subjectId, channels);
    return;
  }
  const entity = context.workspaces.find(({ name }) => name === body.values.company);
  if (!entity) throw new AppError(403, "Company access denied.");
  if (body.action === "inbox-read") {
    if (typeof body.values.id !== "string" || body.values.id.length > 240) throw new AppError(404, "Inbox notice unavailable.");
    const items = await inboxItems(tx, claims, context, entity, Date.now());
    const item = items.find(({ id, actions, requiresAcknowledgement, requiresAction }) =>
      id === body.values.id && !actions.length && !requiresAcknowledgement && !requiresAction);
    if (!item) throw new AppError(404, "Inbox notice unavailable.");
    await tx.run(`INSERT INTO tickyone_inbox_read (tenant_id,entity_id,subject_id,item_id,read_at)
      VALUES (?,?,?,?,?) ON CONFLICT (tenant_id,entity_id,subject_id,item_id) DO NOTHING`,
    [claims.tenantId, entity.id, claims.subjectId, item.id, new Date().toISOString()]);
    return;
  }
  if (!entity.modules.includes(workspaceApps.moduleFor(body.action)) ||
      (body.action === "staff" && body.values.id && !entity.modules.includes("recruitment"))) {
    throw new AppError(403, "App unavailable for this company.");
  }
  requireRevision(body, entity);
  const onboarding = body.action === "application-onboard" ? await hiringHandoffs.prepareOnboarding(tx, kind, claims, entity, body.values) : null;
  if (onboarding) body = { ...body, action: "staff", values: onboarding.values };
  if (body.action === "course-certificate-revoke") {
    await courseCertificates.revoke(tx, claims, context.actor.name, entity, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "learning") {
    await learning.change(tx, claims, context.actor.name, entity, body.action, body.values, contentFor(entity).staff);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "exams") {
    if (examAttempts.staffActions.has(body.action)) return examAttempts.change(tx, kind, claims, context.actor.name, entity, body.action, body.values);
    await examBank.change(tx, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "knowledge") {
    await knowledge.change(tx, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "hiring") {
    if (hiring.jobActions.has(body.action)) await hiring.change(tx, claims, context.actor.name, entity, body.action, body.values);
    else await hiringWorkflow.change(tx, kind, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "notices") {
    await notices.change(tx, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  if (body.action === "lunch-respond") {
    await lunch.respond(tx, claims, context.actor.name, entity, body.values);
    return;
  }
  if (body.action === "lunch-correct") {
    await lunch.correct(tx, claims, context.actor.name, entity, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "lunch") {
    await lunchClaims.change(tx, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "seats") {
    await seats.change(tx, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "helpdesk") {
    await helpdesk.change(tx, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "visitors") {
    await visitors.change(tx, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "assets") {
    await assets.change(tx, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "transport") {
    await transport.change(tx, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  if (workspaceApps.moduleFor(body.action) === "rooms") {
    await meetingRooms.change(tx, claims, context.actor.name, entity, body.action, body.values);
    return;
  }
  const snapshot = contentFor(entity);
  const values = { ...body.values, company: entity.id };
  const reviewList = workspaceApps.reviewList(body.action);
  let firstReview = false;
  if (claims.role === "reviewer" && reviewList) {
    const { reviewerId, stage } = reviewStep(entity, workspaceApps.moduleFor(body.action),
      snapshot[reviewList].find(({ id }) => id === values.id));
    if (reviewerId && reviewerId !== claims.subjectId) {
      throw new AppError(403, "This workflow is assigned to another reviewer.");
    }
    firstReview = stage === "first";
  }
  let assignment;
  if (body.action === "staff") {
    const sites = claims.role === "employee" ? [] : await organization.sites(tx, claims.tenantId, entity.id);
    const site = sites.find(({ name }) => name === values.site?.trim?.());
    const department = site?.departments.find(({ name }) => name === values.department?.trim?.());
    if (!site || !department) throw new AppError(400, "Choose a site and department configured for this company.");
    assignment = { siteId: site.id, departmentId: department.id };
  }
  try {
    HR.apply(snapshot, actorFor(claims, context.actor.name, entity), body.action, values, { firstReview });
  } catch (error) {
    throw new AppError(400, error instanceof TypeError ? "Invalid fields." : error.message);
  }
  const [event] = snapshot.events;
  if (assignment) Object.assign(snapshot.staff[0], assignment);
  snapshot.events = [];
  const saved = await tx.get(`UPDATE tickyone_company_workspace SET content=?,revision=revision+1
    WHERE tenant_id=? AND entity_id=? AND revision=? RETURNING revision`,
  [JSON.stringify(snapshot), claims.tenantId, entity.id, entity.revision]);
  if (!saved) throw new AppError(409, "Data changed. Refresh before retrying.");
  await recordAudit(tx, claims, entity, event);
  if (onboarding) {
    await hiringHandoffs.attachOnboarding(tx, claims, entity, onboarding.id, snapshot.staff[0], event.at);
    await recordAudit(tx, claims, entity, {
      id: crypto.randomUUID(), actor: context.actor.name, action: "application-onboard", record: onboarding.id, at: event.at,
    });
  }
  await notifications.enqueueDecision(tx, claims.tenantId, entity.id, snapshot, event);
  Object.assign(entity, { revision: saved.revision, content: JSON.stringify(snapshot) });
}

async function handle({ method, headers = {}, body = {} }, openDatabase = database) {
  if (method !== "POST") return response(405, { error: "POST required" });
  if (!String(headers["content-type"] || "").toLowerCase().startsWith("application/json")) {
    return response(415, { error: "Content-Type must be application/json." });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return response(400, { error: "Invalid request." });
  try {
    if (examAttempts.candidateActions.has(body.action)) {
      const db = await openDatabase();
      const result = await db.tx((tx) => examAttempts.candidate(tx, db.kind, headers.authorization, body.action, body.values));
      return response(200, result);
    }
    if (hiring.publicActions.has(body.action)) {
      const db = await openDatabase();
      const result = await db.tx((tx) => hiring.publicRequest(tx, db.kind, body.action, body.values, headers.authorization));
      return response(200, result);
    }
    if (hiringWorkflow.publicActions.has(body.action)) {
      const db = await openDatabase();
      const result = await db.tx((tx) => hiringWorkflow.publicChange(tx, db.kind, body.action, body.values, headers.authorization));
      return response(200, result);
    }
    const issuedDigest = accessKeys.issuedKeyDigest(headers.authorization);
    const configured = issuedDigest ? null : verifyKey(headers.authorization);
    const db = await openDatabase();
    const result = await db.tx(async (tx) => {
      const claims = configured || await accessKeys.resolve(tx, issuedDigest);
      if (!claims) throw new AppError(403, "Access denied.");
      if (claims.role === "tenant-admin") return organization.manage(tx, db.kind, claims, body);
      const context = await access(tx, claims, db.kind, body.action);
      // Recheck issued credentials after acquiring the tenant lock used by access changes.
      if (issuedDigest && !await accessKeys.resolve(tx, issuedDigest)) throw new AppError(403, "Access denied.");
      if (body.action === "list-audit") return auditHistory.list(tx, claims, context.workspaces, body.values);
      if (body.action === "search-workspace") return workspaceSearch.list(tx, claims, context.workspaces, body.values,
        (workspace) => scopedData(claims, context, workspace));
      if (body.action === "list-notices") return notices.list(tx, claims, context.workspaces, body.values);
      if (body.action === "list-rooms") return meetingRooms.list(tx, claims, context.workspaces, body.values);
      if (body.action === "list-connected-apps") return connectedApps.list(tx, claims, context.workspaces, body.values);
      if (body.action === "ask-notices") return noticeAssistant.prepare(tx, claims, context.workspaces, body.values);
      if (body.action === "list-directory") return directory.list(claims, context.workspaces, body.values);
      if (body.action === "list-lunch") return lunch.list(tx, claims, context.workspaces, body.values);
      if (body.action === "lunch-history") return lunch.history(tx, claims, context.workspaces, body.values);
      if (body.action === "list-lunch-claims") return lunchClaims.list(tx, claims, context.workspaces, body.values);
      if (body.action === "list-seats") return seats.list(tx, claims, context.workspaces, body.values);
      if (body.action === "seat-report") return seats.report(tx, claims, context.workspaces, body.values);
      if (body.action === "list-tickets") return helpdesk.list(tx, claims, context.workspaces, body.values);
      if (body.action === "get-ticket") return helpdesk.detail(tx, claims, context.workspaces, body.values);
      if (body.action === "list-visits") return visitors.list(tx, claims, context.workspaces, body.values);
      if (body.action === "list-assets") return assets.list(tx, claims, context.workspaces, body.values);
      if (body.action === "asset-history") return assets.history(tx, claims, context.workspaces, body.values);
      if (body.action === "list-trips") return transport.list(tx, claims, context.workspaces, body.values);
      if (body.action === "transport-passengers") return transport.passengers(tx, claims, context.workspaces, body.values);
      if (body.action === "workplace-overview") return workplaceOverview.summary(tx, claims, context.workspaces, body.values);
      if (["course-certificate", "course-history"].includes(body.action)) {
        const entity = learning.companyFor(claims, context.workspaces, body.values);
        return body.action === "course-history" ? courseCertificates.history(tx, claims, entity, body.values) :
          courseCertificates.detail(tx, claims, entity, body.values);
      }
      if (body.action === "course-list") return learning.list(tx, claims, context.workspaces, body.values);
      if (body.action === "course-detail") return learning.detail(tx, claims, context.workspaces, body.values);
      if (body.action === "course-certificate-claim") {
        const receipt = await learning.claim(tx, db.kind, claims, context.actor.name, context.workspaces, body.values);
        return { ...await read(tx, claims, context), ...receipt };
      }
      if (body.action === "course-lesson-complete") {
        const progress = await learning.complete(tx, db.kind, claims, context.actor.name, context.workspaces, body.values);
        return { ...await read(tx, claims, context), ...progress };
      }
      if (body.action === "exam-ai-grade-draft") return examAIGrading.prepare(tx, db.kind, claims, context.workspaces, body.values);
      if (body.action === "exam-question-draft") return examDrafts.prepare(tx, claims, context.workspaces, body.values);
      if (body.action === "exam-bank-list") return examBank.list(tx, claims, context.workspaces, body.values);
      if (body.action === "exam-paper-list") return examBank.scheduleList(tx, claims, context.workspaces, body.values);
      if (body.action === "exam-roster") return examAttempts.roster(tx, claims, context.workspaces, body.values);
      if (body.action === "exam-review") return examAttempts.reviewDetail(tx, db.kind, claims, context.workspaces, body.values);
      if (body.action === "policy-list") return knowledge.list(tx, claims, context.workspaces, body.values);
      if (body.action === "policy-detail") return knowledge.detail(tx, claims, context.workspaces, body.values);
      if (body.action === "policy-acknowledge") {
        const receipt = await knowledge.acknowledge(tx, db.kind, claims, context.actor.name, context.workspaces, body.values);
        return { ...await read(tx, claims, context), ...receipt };
      }
      if (body.action === "policy-ask") return knowledge.ask(tx, claims, context.workspaces, body.values);
      if (body.action === "hiring-list") return hiring.list(tx, claims, context.workspaces, body.values);
      if (body.action === "hiring-applications") return hiring.applicants(tx, claims, context.workspaces, body.values);
      if (body.action === "hiring-interviews") return hiring.interviews(tx, claims, context.workspaces, body.values);
      if (body.action === "hiring-applicant") return hiringWorkflow.detail(tx, claims, context.workspaces, body.values);
      if (claims.role === "module-admin") return manageSettings(tx, claims, context, body);
      const change = body.action ? await write(tx, db.kind, claims, context, body) : undefined;
      const workspace = await read(tx, claims, context);
      return change ? { ...workspace, ...change } : workspace;
    });
    if (body.action === "exam-ai-grade-draft") return response(200, await examAIGrading.draft(result, db));
    if (body.action === "exam-question-draft") return response(200, await examDrafts.draft(result, db));
    return response(200, ["ask-notices", "policy-ask"].includes(body.action) ? await noticeAssistant.answer(result, db) : result);
  } catch (error) {
    if (error instanceof AppError) return response(error.status, { error: error.message });
    return response(503, { error: "Tenant HR storage unavailable." });
  }
}

module.exports = { handle };
