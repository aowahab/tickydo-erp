"use strict";

const HR = require("../../public/tickyone/model");
const { roleIsValid, validId } = require("./policy");
const moduleSelection = require("./modules");
const accessKeys = require("./access-keys");

function id(value, description) {
  if (!validId(value)) throw new Error("Invalid " + description + " ID");
  return value;
}

function label(value) {
  if (typeof value !== "string" || !value.trim() || value.length > 120) throw new Error("Invalid organization label");
  return value.trim();
}

function list(items, description) {
  if (!Array.isArray(items)) throw new Error("Expected a list of " + description);
  return items;
}

async function organization(tx, tenant, entity) {
  const entityId = id(entity.id, "entity");
  await tx.run(`INSERT INTO tickyone_entity (tenant_id,id,name) VALUES (?,?,?)
    ON CONFLICT (tenant_id,id) DO UPDATE SET name=excluded.name`, [tenant, entityId, label(entity.name)]);
  await tx.run(`INSERT INTO tickyone_company_workspace (tenant_id,entity_id,revision,content) VALUES (?,?,0,?)
    ON CONFLICT (tenant_id,entity_id) DO NOTHING`, [tenant, entityId, JSON.stringify(HR.empty())]);
  if (entity.modules !== undefined) {
    const { revision, modules } = await tx.get(`SELECT w.revision,m.modules FROM tickyone_company_workspace w
      LEFT JOIN tickyone_module_selection m ON m.tenant_id=w.tenant_id AND m.entity_id=w.entity_id
      WHERE w.tenant_id=? AND w.entity_id=?`, [tenant, entityId]);
    await moduleSelection.update(tx, tenant, { id: entityId, revision, modules: moduleSelection.selected(modules) },
      moduleSelection.normalize(entity.modules));
  }
  for (const site of list(entity.sites, "sites")) {
    const siteId = id(site.id, "site");
    await tx.run(`INSERT INTO tickyone_site (tenant_id,entity_id,id,name) VALUES (?,?,?,?)
      ON CONFLICT (tenant_id,entity_id,id) DO UPDATE SET name=excluded.name`, [tenant, entityId, siteId, label(site.name)]);
    for (const department of list(site.departments, "departments")) {
      await tx.run(`INSERT INTO tickyone_department (tenant_id,entity_id,site_id,id,name) VALUES (?,?,?,?,?)
        ON CONFLICT (tenant_id,entity_id,site_id,id) DO UPDATE SET name=excluded.name`,
      [tenant, entityId, siteId, id(department.id, "department"), label(department.name)]);
    }
  }
}

async function membership(tx, tenant, person) {
  const subjectId = id(person.id, "subject");
  if (person.enabled !== undefined && typeof person.enabled !== "boolean") throw new Error("Invalid subject enabled flag");
  const grants = list(person.grants, "grants");
  const formerLinks = await tx.all(`SELECT entity_id,employee_id FROM tickyone_grant
    WHERE tenant_id=? AND subject_id=? AND role='employee'`, [tenant, subjectId]);
  await tx.run(`INSERT INTO tickyone_subject (tenant_id,id,name,enabled) VALUES (?,?,?,?)
    ON CONFLICT (tenant_id,id) DO UPDATE SET name=excluded.name,enabled=excluded.enabled`,
  [tenant, subjectId, label(person.name), person.enabled === false ? 0 : 1]);
  await tx.run("DELETE FROM tickyone_grant WHERE tenant_id=? AND subject_id=?", [tenant, subjectId]);
  await tx.run("DELETE FROM tickyone_module_admin_grant WHERE tenant_id=? AND subject_id=?", [tenant, subjectId]);
  await tx.run("DELETE FROM tickyone_tenant_admin_grant WHERE tenant_id=? AND subject_id=?", [tenant, subjectId]);
  for (const grant of grants) {
    if (!roleIsValid(grant.role)) throw new Error("Invalid grant role");
    if (grant.role === "tenant-admin") {
      if (grant.entityId !== undefined || grant.employeeId !== undefined) throw new Error("Tenant administrators use a tenant-level grant");
      await tx.run("INSERT INTO tickyone_tenant_admin_grant (tenant_id,subject_id) VALUES (?,?)", [tenant, subjectId]);
      continue;
    }
    const entityId = id(grant.entityId, "grant entity");
    const workspace = await tx.get(`SELECT ${grant.role === "employee" ? "content" : "revision"}
      FROM tickyone_company_workspace WHERE tenant_id=? AND entity_id=?`, [tenant, entityId]);
    if (!workspace) throw new Error("Grant entity is not in this tenant");
    if (grant.role === "employee") {
      if (!JSON.parse(workspace.content).staff.some((staff) => staff.id === grant.employeeId && staff.company === entityId)) {
        throw new Error("Employee grant requires an existing staff ID in this entity");
      }
    } else if (grant.employeeId !== undefined) {
      throw new Error("Only an employee grant can include a staff ID");
    }
    if (grant.role === "module-admin") {
      await tx.run("INSERT INTO tickyone_module_admin_grant (tenant_id,subject_id,entity_id) VALUES (?,?,?)",
        [tenant, subjectId, entityId]);
      continue;
    }
    await tx.run("INSERT INTO tickyone_grant (tenant_id,subject_id,entity_id,role,employee_id) VALUES (?,?,?,?,?)",
      [tenant, subjectId, entityId, grant.role, grant.employeeId || null]);
  }
  if (formerLinks.some(({ entity_id, employee_id }) => !grants.some((grant) =>
    grant.role === "employee" && grant.entityId === entity_id && grant.employeeId === employee_id))) {
    await accessKeys.revokeRole(tx, tenant, subjectId, "employee");
  }
  await accessKeys.revokeUnused(tx, tenant, subjectId, person.enabled !== false);
}

async function provision(db, manifest) {
  return db.tx(async (tx) => {
    const tenants = list(manifest.tenants, "tenants");
    for (const tenant of tenants) {
      const tenantId = id(tenant.id, "tenant");
      // The tenant row locks changes to grants against requests using those grants.
      await tx.run(`INSERT INTO tickyone_tenant (id,name) VALUES (?,?)
        ON CONFLICT (id) DO UPDATE SET name=excluded.name,org_revision=tickyone_tenant.org_revision+1`, [tenantId, label(tenant.name)]);
      for (const entity of list(tenant.entities, "entities")) await organization(tx, tenantId, entity);
      for (const person of list(tenant.subjects, "subjects")) await membership(tx, tenantId, person);
    }
    return { tenants: tenants.length };
  });
}

module.exports = { provision };
