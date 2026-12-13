"use strict";

const { AppError } = require("../../lib/errors");
const { approvalWorkflows, validReviewPair } = require("../../public/tickyone/workspace");
const { advanceCompanyRevision } = require("./store");

async function read(tx, tenantId, entityId) {
  const rows = await tx.all(`SELECT r.module,r.reviewer_id,f.reviewer_id AS final_reviewer_id FROM tickyone_approval_route r
    LEFT JOIN tickyone_final_approval_route f ON f.tenant_id=r.tenant_id AND f.entity_id=r.entity_id AND f.module=r.module
    WHERE r.tenant_id=? AND r.entity_id=?`, [tenantId, entityId]);
  return {
    approvalRoutes: Object.fromEntries(rows.map(({ module, reviewer_id }) => [module, reviewer_id])),
    finalApprovalRoutes: Object.fromEntries(rows.filter((row) => row.final_reviewer_id)
      .map(({ module, final_reviewer_id }) => [module, final_reviewer_id])),
  };
}

async function reviewers(tx, tenantId, entityId) {
  return tx.all(`SELECT s.id,s.name FROM tickyone_grant g
    JOIN tickyone_subject s ON s.tenant_id=g.tenant_id AND s.id=g.subject_id AND s.enabled=1
    WHERE g.tenant_id=? AND g.entity_id=? AND g.role='reviewer' ORDER BY s.name,s.id`, [tenantId, entityId]);
}

function validRoutes(routes) {
  return routes && typeof routes === "object" && !Array.isArray(routes) &&
    Object.keys(routes).every((module) => Object.hasOwn(approvalWorkflows, module) && typeof routes[module] === "string");
}

async function update(tx, tenantId, entity, desired, finalDesired = entity.finalApprovalRoutes) {
  if (!validRoutes(desired) || !validRoutes(finalDesired)) throw new AppError(400, "Invalid approval routing.");
  const choices = new Set((await reviewers(tx, tenantId, entity.id)).map(({ id }) => id));
  const changes = [];
  for (const module of Object.keys(approvalWorkflows)) {
    const previous = entity.approvalRoutes[module] ?? "";
    const previousFinal = entity.finalApprovalRoutes[module] ?? "";
    const reviewer = desired[module] ?? "";
    const finalReviewer = finalDesired[module] ?? "";
    if (!validReviewPair(reviewer, finalReviewer)) {
      throw new AppError(400, "Choose different reviewers for the first and final stages.");
    }
    if ((reviewer && reviewer !== previous && !choices.has(reviewer)) ||
        (finalReviewer && finalReviewer !== previousFinal && !choices.has(finalReviewer))) {
      throw new AppError(400, "Choose an active reviewer with access to this company.");
    }
    if (reviewer !== previous || finalReviewer !== previousFinal) changes.push({ module, reviewer, finalReviewer });
  }
  if (!changes.length) return null;
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  for (const { module, reviewer, finalReviewer } of changes) {
    if (reviewer) {
      await tx.run(`INSERT INTO tickyone_approval_route (tenant_id,entity_id,module,reviewer_id) VALUES (?,?,?,?)
        ON CONFLICT (tenant_id,entity_id,module) DO UPDATE SET reviewer_id=excluded.reviewer_id`, [tenantId, entity.id, module, reviewer]);
      entity.approvalRoutes[module] = reviewer;
    } else {
      await tx.run("DELETE FROM tickyone_approval_route WHERE tenant_id=? AND entity_id=? AND module=?", [tenantId, entity.id, module]);
      delete entity.approvalRoutes[module];
    }
    if (finalReviewer) {
      await tx.run(`INSERT INTO tickyone_final_approval_route (tenant_id,entity_id,module,reviewer_id) VALUES (?,?,?,?)
        ON CONFLICT (tenant_id,entity_id,module) DO UPDATE SET reviewer_id=excluded.reviewer_id`,
      [tenantId, entity.id, module, finalReviewer]);
      entity.finalApprovalRoutes[module] = finalReviewer;
    } else {
      await tx.run("DELETE FROM tickyone_final_approval_route WHERE tenant_id=? AND entity_id=? AND module=?", [tenantId, entity.id, module]);
      delete entity.finalApprovalRoutes[module];
    }
  }
  return revision;
}

module.exports = { read, reviewers, update };
