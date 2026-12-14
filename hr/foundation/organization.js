"use strict";

const HR = require("../../public/tickyone/model");
const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const memberAccess = require("./member-access");
const aiOperations = require("./ai-operations");

const creationActions = {
  "create-entity": "organization-company", "create-site": "organization-site", "create-department": "organization-department",
};

async function sites(tx, tenantId, entityId) {
  const rows = await tx.all(`SELECT s.id,s.name,d.id AS department_id,d.name AS department
    FROM tickyone_site s LEFT JOIN tickyone_department d ON d.tenant_id=s.tenant_id AND d.entity_id=s.entity_id AND d.site_id=s.id
    WHERE s.tenant_id=? AND s.entity_id=? ORDER BY s.name,d.name`, [tenantId, entityId]);
  const byId = new Map();
  for (const row of rows) {
    if (!byId.has(row.id)) byId.set(row.id, { id: row.id, name: row.name, departments: [] });
    if (row.department_id) byId.get(row.id).departments.push({ id: row.department_id, name: row.department });
  }
  return [...byId.values()];
}

async function create(tx, claims, actor, body) {
  const { tenantId, subjectId } = claims;
  const id = crypto.randomUUID();
  const name = safeLabel(body.values?.name);
  const entityId = body.action === "create-entity" ? id : body.values?.entityId;
  let created;
  if (body.action === "create-entity") {
    created = await tx.get(`INSERT INTO tickyone_entity (tenant_id,id,name) VALUES (?,?,?)
      ON CONFLICT DO NOTHING RETURNING id`, [tenantId, id, name]);
    if (created) await tx.run("INSERT INTO tickyone_company_workspace (tenant_id,entity_id,revision,content) VALUES (?,?,0,?)",
      [tenantId, entityId, JSON.stringify(HR.empty())]);
  } else {
    if (!validId(entityId) || !await tx.get("SELECT id FROM tickyone_entity WHERE tenant_id=? AND id=?", [tenantId, entityId])) {
      throw new AppError(404, "Company unavailable in this group.");
    }
    if (body.action === "create-site") {
      created = await tx.get(`INSERT INTO tickyone_site (tenant_id,entity_id,id,name) VALUES (?,?,?,?)
        ON CONFLICT DO NOTHING RETURNING id`, [tenantId, entityId, id, name]);
    } else {
      const siteId = body.values?.siteId;
      if (!validId(siteId) || !await tx.get("SELECT id FROM tickyone_site WHERE tenant_id=? AND entity_id=? AND id=?",
        [tenantId, entityId, siteId])) throw new AppError(404, "Site unavailable in this company.");
      created = await tx.get(`INSERT INTO tickyone_department (tenant_id,entity_id,site_id,id,name) VALUES (?,?,?,?,?)
        ON CONFLICT DO NOTHING RETURNING id`, [tenantId, entityId, siteId, id, name]);
    }
  }
  if (!created) throw new AppError(409, "A record with this name already exists.");
  await tx.run(`INSERT INTO tickyone_audit (tenant_id,entity_id,id,subject_id,actor,action,record_id,at)
    VALUES (?,?,?,?,?,?,?,?)`,
  [tenantId, entityId, crypto.randomUUID(), subjectId, actor, creationActions[body.action], id, new Date().toISOString()]);
  return true;
}

async function manage(tx, kind, claims, body) {
  const { tenantId, subjectId, role } = claims;
  const writing = body.action && !["list-access", "list-ai-operations"].includes(body.action);
  const lock = kind === "pg" ? (writing ? " FOR UPDATE" : " FOR SHARE") : "";
  const tenant = await tx.get("SELECT id,name,org_revision FROM tickyone_tenant WHERE id=?" + lock, [tenantId]);
  if (!tenant) throw new AppError(403, "Access denied.");
  const administrator = await tx.get(`SELECT s.name FROM tickyone_tenant_admin_grant g
    JOIN tickyone_subject s ON s.tenant_id=g.tenant_id AND s.id=g.subject_id
    WHERE g.tenant_id=? AND g.subject_id=? AND s.enabled=1`, [tenantId, subjectId]);
  if (!administrator) throw new AppError(403, "Access denied.");
  if (body.action === "list-access") return memberAccess.list(tx, tenantId, body.values);
  if (body.action === "list-ai-operations") return aiOperations.list(tx, tenantId, body.values);
  let issuedCredential;
  if (writing) {
    const membershipChange = memberAccess.actions.includes(body.action);
    if (!membershipChange && !Object.hasOwn(creationActions, body.action)) throw new AppError(403, "Organization administration access only.");
    if (body.revision?.organization !== tenant.org_revision) throw new AppError(409, "Organization changed. Refresh and retry.");
    const { changed, issuedCredential: issued } = membershipChange
      ? await memberAccess.change(tx, claims, administrator.name, body.action, body.values)
      : { changed: await create(tx, claims, administrator.name, body) };
    issuedCredential = issued;
    if (changed) {
      const updated = await tx.get(`UPDATE tickyone_tenant SET org_revision=org_revision+1
        WHERE id=? AND org_revision=? RETURNING org_revision`, [tenantId, tenant.org_revision]);
      if (!updated) throw new AppError(409, "Organization changed. Refresh and retry.");
      tenant.org_revision = updated.org_revision;
    }
  }
  const entities = await tx.all("SELECT id,name FROM tickyone_entity WHERE tenant_id=? ORDER BY name,id", [tenantId]);
  const data = HR.empty();
  for (const entity of entities) {
    entity.sites = await sites(tx, tenantId, entity.id);
    data.companies.push({ id: entity.id, company: entity.name });
  }
  return { user: { name: administrator.name, role, subjectId, tenant: { id: tenant.id, name: tenant.name }, entities },
    revision: { organization: tenant.org_revision }, data, workspace: { apps: [], inbox: [] },
    ...(issuedCredential ? { issuedCredential } : {}) };
}

module.exports = { sites, manage };
