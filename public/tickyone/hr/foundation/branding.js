"use strict";

const { advanceCompanyRevision } = require("./store");

async function update(tx, tenantId, entity, desired) {
  if (desired.displayName === entity.branding.displayName && desired.theme === entity.branding.theme) return null;
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  await tx.run(`INSERT INTO tickyone_company_branding (tenant_id,entity_id,display_name,theme) VALUES (?,?,?,?)
    ON CONFLICT (tenant_id,entity_id) DO UPDATE SET display_name=excluded.display_name,theme=excluded.theme`,
  [tenantId, entity.id, desired.displayName, desired.theme]);
  return revision;
}

module.exports = { update };
