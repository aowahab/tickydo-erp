"use strict";

const { AppError } = require("../../lib/errors");
const { validId, safeLabel, companyRoles } = require("./policy");
const accessKeys = require("./access-keys");

const actions = ["create-user", "set-user-state", "set-company-grants", "issue-access-key", "revoke-access-key"];
const pageSize = 30;

async function audit(tx, claims, actorName, subject, entityId, action, details) {
  await tx.run(`INSERT INTO tickyone_access_event
    (tenant_id,id,subject_id,actor_id,actor_name,entity_id,action,details,at) VALUES (?,?,?,?,?,?,?,?,?)`,
  [claims.tenantId, crypto.randomUUID(), subject, claims.subjectId, actorName, entityId, action,
    JSON.stringify(details), new Date().toISOString()]);
}

async function target(tx, tenant, subjectId) {
  if (!validId(subjectId)) throw new AppError(400, "Choose a user in this group.");
  const user = await tx.get(`SELECT s.id,s.enabled,a.subject_id AS administrator FROM tickyone_subject s
    LEFT JOIN tickyone_tenant_admin_grant a ON a.tenant_id=s.tenant_id AND a.subject_id=s.id
    WHERE s.tenant_id=? AND s.id=?`, [tenant, subjectId]);
  if (!user) throw new AppError(404, "User unavailable in this group.");
  if (user.administrator) throw new AppError(403, "Tenant administrator access is managed during provisioning.");
  return user;
}

async function changeGrants(tx, claims, actor, user, values) {
  const { tenantId } = claims;
  const { entityId, employeeCode } = values;
  const selected = values.roles;
  if (!Array.isArray(selected) || selected.some((role) => !companyRoles.includes(role)) || new Set(selected).size !== selected.length) {
    throw new AppError(400, "Choose valid company roles.");
  }
  const entity = validId(entityId) && await tx.get(`SELECT 1 AS found FROM tickyone_company_workspace
    WHERE tenant_id=? AND entity_id=?`, [tenantId, entityId]);
  if (!entity) throw new AppError(404, "Company unavailable in this group.");
  const current = await tx.all(`SELECT role,employee_id FROM tickyone_grant WHERE tenant_id=? AND subject_id=? AND entity_id=?
    UNION ALL SELECT 'module-admin',NULL FROM tickyone_module_admin_grant WHERE tenant_id=? AND subject_id=? AND entity_id=?`,
  [tenantId, user.id, entityId, tenantId, user.id, entityId]);
  const before = current.map(({ role }) => role);
  const existingEmployee = current.find(({ role }) => role === "employee")?.employee_id;
  let employeeId = null;
  if (selected.includes("employee")) {
    if (employeeCode !== undefined && (typeof employeeCode !== "string" || employeeCode.length > 1000)) {
      throw new AppError(400, "Enter an employee code from this company.");
    }
    const code = employeeCode?.trim().toUpperCase();
    if (code) {
      const saved = await tx.get("SELECT content FROM tickyone_company_workspace WHERE tenant_id=? AND entity_id=?",
        [tenantId, entityId]);
      employeeId = JSON.parse(saved.content).staff.find((employee) => employee.company === entityId && employee.code === code)?.id;
    } else employeeId = existingEmployee;
    if (!employeeId) throw new AppError(400, "Enter an employee code from this company.");
  }
  if (selected.length === before.length && selected.every((role) => before.includes(role)) &&
      (existingEmployee ?? null) === employeeId) return false;
  await tx.run("DELETE FROM tickyone_grant WHERE tenant_id=? AND entity_id=? AND subject_id=?", [tenantId, entityId, user.id]);
  await tx.run("DELETE FROM tickyone_module_admin_grant WHERE tenant_id=? AND entity_id=? AND subject_id=?", [tenantId, entityId, user.id]);
  for (const role of selected) {
    if (role === "module-admin") {
      await tx.run("INSERT INTO tickyone_module_admin_grant (tenant_id,entity_id,subject_id) VALUES (?,?,?)", [tenantId, entityId, user.id]);
    } else {
      await tx.run(`INSERT INTO tickyone_grant (tenant_id,entity_id,subject_id,role,employee_id) VALUES (?,?,?,?,?)`,
        [tenantId, entityId, user.id, role, role === "employee" ? employeeId : null]);
    }
  }
  if (existingEmployee && existingEmployee !== employeeId) await accessKeys.revokeRole(tx, tenantId, user.id, "employee");
  await accessKeys.revokeUnused(tx, tenantId, user.id, Boolean(user.enabled));
  await audit(tx, claims, actor, user.id, entityId, "company-grants", {
    before: before.sort(), after: [...selected].sort(), employeeLinkChanged: (existingEmployee ?? null) !== employeeId,
  });
  return true;
}

async function change(tx, claims, actor, action, values = {}) {
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new AppError(400, "Invalid user settings.");
  const { tenantId } = claims;
  if (action === "create-user") {
    const id = crypto.randomUUID();
    const name = safeLabel(values.name);
    await tx.run("INSERT INTO tickyone_subject (tenant_id,id,name,enabled) VALUES (?,?,?,1)", [tenantId, id, name]);
    await audit(tx, claims, actor, id, null, "user-created", {});
    return { changed: true };
  }
  const user = await target(tx, tenantId, values.subjectId);
  if (action === "set-company-grants") return { changed: await changeGrants(tx, claims, actor, user, values) };
  if (action === "issue-access-key") {
    const issuedCredential = await accessKeys.issue(tx, claims, user, values);
    await audit(tx, claims, actor, user.id, null, "key-issued", {
      id: issuedCredential.id, role: issuedCredential.role, expiresAt: issuedCredential.expiresAt,
    });
    return { changed: true, issuedCredential };
  }
  if (action === "revoke-access-key") {
    const revoked = await accessKeys.revoke(tx, tenantId, user.id, values.keyId);
    await audit(tx, claims, actor, user.id, null, "key-revoked", revoked);
    return { changed: true };
  }
  if (typeof values.enabled !== "boolean") throw new AppError(400, "Choose whether the user is enabled.");
  if (Boolean(user.enabled) === values.enabled) return { changed: false };
  await tx.run("UPDATE tickyone_subject SET enabled=? WHERE tenant_id=? AND id=?", [values.enabled ? 1 : 0, tenantId, user.id]);
  if (!values.enabled) await accessKeys.revokeUnused(tx, tenantId, user.id, false);
  await audit(tx, claims, actor, user.id, null, values.enabled ? "user-enabled" : "user-disabled", {});
  return { changed: true };
}

async function list(tx, tenantId, values = {}) {
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new AppError(400, "Invalid user filters.");
  const query = values.query ?? "";
  const cursor = values.cursor;
  if (typeof query !== "string" || query.length > 120 ||
      (cursor && (!validId(cursor.id) || typeof cursor.name !== "string" || cursor.name.length > 120))) {
    throw new AppError(400, "Invalid user filters.");
  }
  const filter = query.trim().toLowerCase().replaceAll("=", "==").replaceAll("%", "=%").replaceAll("_", "=_");
  const args = [tenantId, "%" + filter + "%"];
  if (cursor) args.push(cursor.name, cursor.name, cursor.id);
  const rows = await tx.all(`SELECT s.id,s.name,s.enabled,a.subject_id AS administrator FROM tickyone_subject s
    LEFT JOIN tickyone_tenant_admin_grant a ON a.tenant_id=s.tenant_id AND a.subject_id=s.id
    WHERE s.tenant_id=? AND LOWER(s.name) LIKE ? ESCAPE '='
    ${cursor ? "AND (s.name>? OR (s.name=? AND s.id>?))" : ""}
    ORDER BY s.name,s.id LIMIT ${pageSize + 1}`, args);
  const people = rows.slice(0, pageSize).map((user) => ({
    id: user.id, name: user.name, enabled: Boolean(user.enabled), administrator: Boolean(user.administrator), grants: [], activeKeys: [],
  }));
  if (people.length) {
    const ids = people.map(({ id }) => id);
    const inList = ids.map(() => "?").join(",");
    const memberships = await tx.all(`SELECT subject_id,entity_id,role FROM tickyone_grant
      WHERE tenant_id=? AND subject_id IN (${inList})
      UNION ALL SELECT subject_id,entity_id,'module-admin' FROM tickyone_module_admin_grant
      WHERE tenant_id=? AND subject_id IN (${inList}) ORDER BY entity_id,role`, [tenantId, ...ids, tenantId, ...ids]);
    const byId = new Map(people.map((user) => [user.id, user]));
    for (const grant of memberships) byId.get(grant.subject_id).grants.push({ entityId: grant.entity_id, role: grant.role });
    const keys = await tx.all(`SELECT id,role,expires_at AS "expiresAt",subject_id FROM tickyone_access_key
      WHERE tenant_id=? AND subject_id IN (${inList}) AND revoked_at IS NULL AND expires_at>? ORDER BY role`,
    [tenantId, ...ids, new Date().toISOString()]);
    for (const { subject_id, ...key } of keys) byId.get(subject_id).activeKeys.push(key);
  }
  const recent = await tx.all(`SELECT e.action,e.entity_id AS "entityId",e.at,e.actor_name AS actor,s.name AS subject
    FROM tickyone_access_event e JOIN tickyone_subject s ON s.tenant_id=e.tenant_id AND s.id=e.subject_id
    WHERE e.tenant_id=? ORDER BY e.at DESC,e.id DESC LIMIT 20`, [tenantId]);
  const last = people.at(-1);
  return { people, next: rows.length > pageSize ? { id: last.id, name: last.name } : null, recent };
}

module.exports = { actions, change, list };
