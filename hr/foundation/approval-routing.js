"use strict";

const { AppError } = require("../../lib/errors");
const { approvalWorkflows } = require("../../public/tickyone/workspace");
const { advanceCompanyRevision } = require("./store");

async function read(tx, tenantId, entityId) {
  const rows = await tx.all(`SELECT module,reviewer_id FROM tickyone_approval_route
    WHERE tenant_id=? AND entity_id=?`, [tenantId, entityId]);
  return Object.fromEntries(rows.map(({ module, reviewer_id }) => [module, reviewer_id]));
}

async function reviewers(tx, tenantId, entityId) {
  return tx.all(`SELECT s.id,s.name FROM tickyone_grant g
    JOIN tickyone_subject s ON s.tenant_id=g.tenant_id AND s.id=g.subject_id AND s.enabled=1
    WHERE g.tenant_id=? AND g.entity_id=? AND g.role='reviewer' ORDER BY s.name,s.id`, [tenantId, entityId]);
}

async function update(tx, tenantId, entity, desired) {
  if (!desired || typeof desired !== "object" || Array.isArray(desired) ||
      Object.keys(desired).some((module) => !Object.hasOwn(approvalWorkflows, module))) {
    throw new AppError(400, "Invalid approval routing.");
  }
  const choices = new Set((await reviewers(tx, tenantId, entity.id)).map(({ id }) => id));
  const changes = [];
  for (const module of Object.keys(approvalWorkflows)) {
    const previous = entity.approvalRoutes[module] ?? "";
    const reviewer = Object.hasOwn(desired, module) ? desired[module] : "";
    if (reviewer === previous) continue;
    if (reviewer !== "" && !choices.has(reviewer)) {
      throw new AppError(400, "Choose an active reviewer with access to this company.");
    }
    changes.push({ module, reviewer });
  }
  if (!changes.length) return null;
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  for (const { module, reviewer } of changes) {
    if (reviewer) {
      await tx.run(`INSERT INTO tickyone_approval_route (tenant_id,entity_id,module,reviewer_id) VALUES (?,?,?,?)
        ON CONFLICT (tenant_id,entity_id,module) DO UPDATE SET reviewer_id=excluded.reviewer_id`, [tenantId, entity.id, module, reviewer]);
      entity.approvalRoutes[module] = reviewer;
    } else {
      await tx.run("DELETE FROM tickyone_approval_route WHERE tenant_id=? AND entity_id=? AND module=?", [tenantId, entity.id, module]);
      delete entity.approvalRoutes[module];
    }
  }
  return revision;
}

module.exports = { read, reviewers, update };
