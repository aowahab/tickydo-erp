"use strict";

const { createHash, randomBytes } = require("node:crypto");
const { AppError } = require("../../lib/errors");
const { companyRoles, validId } = require("./policy");

const digest = (authorization) => createHash("sha256").update(authorization).digest("hex");
const issuedKeyDigest = (authorization) => typeof authorization === "string" && /^Bearer tky_[a-f0-9]{64}$/.test(authorization)
  ? digest(authorization) : null;

function resolve(tx, hash) {
  return tx.get(`SELECT tenant_id AS "tenantId",subject_id AS "subjectId",role FROM tickyone_access_key
    WHERE digest=? AND revoked_at IS NULL AND expires_at>?`, [hash, new Date().toISOString()]);
}

async function rolesFor(tx, tenantId, subjectId) {
  const rows = await tx.all(`SELECT DISTINCT role FROM tickyone_grant WHERE tenant_id=? AND subject_id=?
    UNION SELECT 'module-admin' FROM tickyone_module_admin_grant WHERE tenant_id=? AND subject_id=?`,
  [tenantId, subjectId, tenantId, subjectId]);
  return rows.map(({ role }) => role);
}

async function issue(tx, claims, user, { role, days }) {
  if (!user.enabled) throw new AppError(400, "Enable the user before issuing an access key.");
  if (!companyRoles.includes(role) || ![1, 7, 30].includes(days)) throw new AppError(400, "Choose a role and an available expiry.");
  if (!(await rolesFor(tx, claims.tenantId, user.id)).includes(role)) {
    throw new AppError(400, "Assign the user this role before issuing a key.");
  }
  const now = new Date();
  const key = "tky_" + randomBytes(32).toString("hex");
  const id = crypto.randomUUID();
  const expiresAt = new Date(now.getTime() + days * 86400000).toISOString();
  await revokeRole(tx, claims.tenantId, user.id, role, now.toISOString());
  await tx.run(`INSERT INTO tickyone_access_key
    (tenant_id,id,subject_id,issued_by,role,digest,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)`,
  [claims.tenantId, id, user.id, claims.subjectId, role, digest("Bearer " + key), now.toISOString(), expiresAt]);
  return { id, key, role, expiresAt };
}

function revokeRole(tx, tenantId, subjectId, role, timestamp = new Date().toISOString()) {
  return tx.run(`UPDATE tickyone_access_key SET revoked_at=?
    WHERE tenant_id=? AND subject_id=? AND role=? AND revoked_at IS NULL`, [timestamp, tenantId, subjectId, role]);
}

async function revoke(tx, tenantId, subjectId, keyId) {
  if (!validId(keyId)) throw new AppError(400, "Choose an access key.");
  const revoked = await tx.get(`UPDATE tickyone_access_key SET revoked_at=?
    WHERE tenant_id=? AND subject_id=? AND id=? AND revoked_at IS NULL RETURNING id,role`,
  [new Date().toISOString(), tenantId, subjectId, keyId]);
  if (!revoked) throw new AppError(404, "Active key unavailable for this user.");
  return revoked;
}

async function revokeUnused(tx, tenantId, subjectId, enabled) {
  const kept = enabled ? await rolesFor(tx, tenantId, subjectId) : [];
  const conditions = kept.length ? ` AND role NOT IN (${kept.map(() => "?").join(",")})` : "";
  await tx.run(`UPDATE tickyone_access_key SET revoked_at=? WHERE tenant_id=? AND subject_id=? AND revoked_at IS NULL${conditions}`,
    [new Date().toISOString(), tenantId, subjectId, ...kept]);
}

module.exports = { issuedKeyDigest, resolve, issue, revoke, revokeRole, revokeUnused };
