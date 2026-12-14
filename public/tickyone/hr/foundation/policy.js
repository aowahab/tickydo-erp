"use strict";

const { createHash } = require("node:crypto");
const { AppError } = require("../../lib/errors");

const companyRoles = ["module-admin", "hr", "reviewer", "employee"];
const ROLES = [...companyRoles, "tenant-admin"];
const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const roleIsValid = (role) => ROLES.includes(role);
const validId = (id) => typeof id === "string" && ID.test(id);
function safeLabel(input) {
  if (typeof input !== "string" || !input.trim() || input.trim().length > 120 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(input)) {
    throw new AppError(400, "Use a name of 1 to 120 characters on a single line.");
  }
  return input.trim().normalize("NFC");
}

function verifyKey(authorization) {
  if (typeof authorization !== "string" || !/^Bearer [a-f0-9]{64}$/.test(authorization)) {
    throw new AppError(403, "Access denied.");
  }
  const keys = JSON.parse(process.env.HR_TENANT_ACCESS || "{}");
  const digest = createHash("sha256").update(authorization).digest("hex");
  const entry = Object.hasOwn(keys, digest) && keys[digest];
  if (!entry || !validId(entry.tenantId) || !validId(entry.subjectId) || !roleIsValid(entry.role)) {
    throw new AppError(403, "Access denied.");
  }
  return { tenantId: entry.tenantId, subjectId: entry.subjectId, role: entry.role };
}

module.exports = { validId, safeLabel, companyRoles, roleIsValid, verifyKey };
