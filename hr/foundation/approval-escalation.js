"use strict";

const { AppError } = require("../../lib/errors");
const { advanceCompanyRevision } = require("./store");
const routing = require("./approval-routing");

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

module.exports = { update };
