"use strict";

const HR = require("../../public/tickyone/model");
const workspaceApps = require("../../public/tickyone/workspace");
const moduleSelection = require("./modules");
const routing = require("./approval-routing");
const deadlines = require("./approval-deadlines");
const escalation = require("./approval-escalation");

const key = (entityId, subjectId, noticeId) => JSON.stringify([entityId, subjectId, noticeId]);

async function eligibleAlerts(tx, tenantId, now) {
  const companies = await tx.all(`SELECT e.entity_id AS id,e.reviewer_id AS "escalationReviewer",s.name,w.content,m.modules,
      p.channels AS "enabledChannels",u.channels AS "chosenChannels"
    FROM tickyone_approval_escalation e
    JOIN tickyone_subject s ON s.tenant_id=e.tenant_id AND s.id=e.reviewer_id AND s.enabled=1
    JOIN tickyone_grant g ON g.tenant_id=e.tenant_id AND g.entity_id=e.entity_id AND g.subject_id=e.reviewer_id AND g.role='reviewer'
    JOIN tickyone_company_workspace w ON w.tenant_id=e.tenant_id AND w.entity_id=e.entity_id
    JOIN tickyone_notification_policy p ON p.tenant_id=e.tenant_id AND p.entity_id=e.entity_id
    JOIN tickyone_notification_preference u ON u.tenant_id=e.tenant_id AND u.entity_id=e.entity_id AND u.subject_id=e.reviewer_id
    LEFT JOIN tickyone_module_selection m ON m.tenant_id=e.tenant_id AND m.entity_id=e.entity_id
    WHERE e.tenant_id=? ORDER BY e.entity_id`, [tenantId]);
  const eligible = new Map();
  for (const company of companies) {
    const chosen = JSON.parse(company.chosenChannels);
    const channels = JSON.parse(company.enabledChannels).filter((channel) => chosen.includes(channel));
    if (!channels.length) continue;
    const approvalHours = await deadlines.read(tx, tenantId, company.id);
    if (!Object.keys(approvalHours).length) continue;
    const entity = { ...company, approvalHours, ...(await routing.read(tx, tenantId, company.id)) };
    const user = { role: "reviewer", subjectId: entity.escalationReviewer, name: company.name, company: company.id };
    const data = workspaceApps.project(HR.visible(JSON.parse(company.content), user), moduleSelection.selected(company.modules), user.role);
    const alerts = await escalation.inboxItems(tx, tenantId, entity, user, data, now, true);
    if (!alerts.length) continue;
    const dismissed = await tx.all(`SELECT item_id FROM tickyone_inbox_read
      WHERE tenant_id=? AND entity_id=? AND subject_id=?`, [tenantId, company.id, user.subjectId]);
    const readIds = new Set(dismissed.map(({ item_id }) => item_id));
    for (const item of alerts) {
      if (readIds.has(item.id)) continue;
      const employee = data[item.list].find(({ id }) => id === item.record).employee;
      eligible.set(key(company.id, user.subjectId, item.id), {
        entityId: company.id, subjectId: user.subjectId, noticeId: item.id,
        module: workspaceApps.moduleForData(item.list), employee, channels,
      });
    }
  }
  return eligible;
}

module.exports = { key, eligibleAlerts };
