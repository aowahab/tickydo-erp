"use strict";

const { AppError } = require("../../lib/errors");
const { advanceCompanyRevision } = require("./store");
const routing = require("./approval-routing");
const deadlines = require("./approval-deadlines");
const workspaceApps = require("../../public/tickyone/workspace");

async function inboxItems(tx, tenantId, entity, actor, data, now, escalationOnly = false) {
  const candidates = workspaceApps.inbox(data, actor, (module, record) =>
    workspaceApps.reviewStep(entity.approvalRoutes[module], entity.finalApprovalRoutes[module], record),
  () => entity.escalationReviewer).filter((item) => !escalationOnly || item.escalation);
  if (!candidates.length) return [];
  const due = await deadlines.dueDates(tx, tenantId, entity, candidates, data, now);
  return candidates.map((item) => workspaceApps.withApprovalDeadline(item, due.get(item.id))).filter(Boolean);
}

async function update(tx, tenantId, entity, reviewer) {
  if (typeof reviewer !== "string") throw new AppError(400, "Choose a reviewer or turn escalation off.");
  if (reviewer === entity.escalationReviewer) return null;
  if (reviewer && !(await routing.reviewers(tx, tenantId, entity.id)).some(({ id }) => id === reviewer)) {
    throw new AppError(400, "Choose an active reviewer with access to this company.");
  }
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  if (reviewer) {
    await tx.run(`INSERT INTO tickyone_approval_escalation (tenant_id,entity_id,reviewer_id) VALUES (?,?,?)
      ON CONFLICT (tenant_id,entity_id) DO UPDATE SET reviewer_id=excluded.reviewer_id`, [tenantId, entity.id, reviewer]);
  } else {
    await tx.run("DELETE FROM tickyone_approval_escalation WHERE tenant_id=? AND entity_id=?", [tenantId, entity.id]);
  }
  return revision;
}

module.exports = { update, inboxItems };
