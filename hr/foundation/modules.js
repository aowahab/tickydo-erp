"use strict";

const { ids } = require("../../public/tickyone/workspace");
const { AppError } = require("../../lib/errors");

function normalize(modules) {
  if (!Array.isArray(modules) || modules.some((id) => !ids.includes(id)) ||
      new Set(modules).size !== modules.length) {
    throw new AppError(400, "Invalid or duplicate workspace module.");
  }
  return ids.filter((id) => modules.includes(id));
}

const selected = (serialized) => serialized === null ? ids : normalize(JSON.parse(serialized));

async function update(tx, tenantId, entity, desired) {
  if (desired.length === entity.modules.length && desired.every((id) => entity.modules.includes(id))) {
    return null;
  }
  const saved = await tx.get(`UPDATE tickyone_company_workspace SET revision=revision+1
    WHERE tenant_id=? AND entity_id=? AND revision=? RETURNING revision`, [tenantId, entity.id, entity.revision]);
  if (!saved) throw new AppError(409, "Data changed. Refresh before retrying.");
  await tx.run(`INSERT INTO tickyone_module_selection (tenant_id,entity_id,modules) VALUES (?,?,?)
    ON CONFLICT (tenant_id,entity_id) DO UPDATE SET modules=excluded.modules`,
  [tenantId, entity.id, JSON.stringify(desired)]);
  return saved.revision;
}

module.exports = { normalize, selected, update };
