"use strict";

const { ids, defaultIds } = require("../../public/tickyone/workspace");
const { AppError } = require("../../lib/errors");
const { advanceCompanyRevision } = require("./store");

function normalize(modules) {
  if (!Array.isArray(modules) || modules.some((id) => !ids.includes(id)) ||
      new Set(modules).size !== modules.length) {
    throw new AppError(400, "Invalid or duplicate workspace module.");
  }
  return ids.filter((id) => modules.includes(id));
}

const selected = (serialized) => serialized === null ? defaultIds : normalize(JSON.parse(serialized));

async function update(tx, tenantId, entity, desired) {
  if (desired.length === entity.modules.length && desired.every((id) => entity.modules.includes(id))) {
    return null;
  }
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  await tx.run(`INSERT INTO tickyone_module_selection (tenant_id,entity_id,modules) VALUES (?,?,?)
    ON CONFLICT (tenant_id,entity_id) DO UPDATE SET modules=excluded.modules`,
  [tenantId, entity.id, JSON.stringify(desired)]);
  return revision;
}

module.exports = { normalize, selected, update };
