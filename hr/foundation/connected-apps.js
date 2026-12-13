"use strict";

const { AppError } = require("../../lib/errors");
const { validId, safeLabel } = require("./policy");
const { advanceCompanyRevision } = require("./store");
const { connectedProviders, connectedAudiences, connectedUrl } = require("../../public/tickyone/workspace");

const actions = ["connected-app-add", "connected-app-edit", "connected-app-retire"];

function filters(values) {
  const name = safeLabel(values.name);
  const url = connectedUrl(values.url);
  if (!url) throw new AppError(400, "Enter an HTTPS link without a username or password.");
  if (typeof values.provider !== "string" || typeof values.audience !== "string" ||
      !Object.hasOwn(connectedProviders, values.provider) || !Object.hasOwn(connectedAudiences, values.audience)) {
    throw new AppError(400, "Choose a provider and company audience.");
  }
  return { name, url, provider: values.provider, audience: values.audience };
}

async function list(tx, claims, workspaces, values = {}) {
  const admin = claims.role === "module-admin";
  if (!admin && !["hr", "reviewer", "employee"].includes(claims.role)) throw new AppError(403, "Connected apps access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new AppError(400, "Invalid company selection.");
  const selected = workspaces.filter(({ id, modules }) => (admin || modules.includes("links")) && (!values.entityId || id === values.entityId));
  if (!selected.length) throw new AppError(403, "Connected apps are unavailable for this selection.");
  const companies = [];
  for (const { id, name, modules } of selected) {
    const entries = await tx.all(`SELECT id,name,url,provider,audience,retired_at AS "retiredAt" FROM tickyone_connected_app
      WHERE tenant_id=? AND entity_id=?${admin ? "" : " AND retired_at IS NULL AND (audience='all' OR audience=?)"}
      ORDER BY name,id`, admin ? [claims.tenantId, id] : [claims.tenantId, id, claims.role]);
    companies.push({ id, company: name, enabled: modules.includes("links"), entries });
  }
  return { companies };
}

async function change(tx, claims, entity, action, values) {
  const { tenantId } = claims;
  if (!entity.modules.includes("links")) throw new AppError(403, "Enable Connected apps for this company first.");
  const id = action === "connected-app-add" ? crypto.randomUUID() : values.id;
  if (!validId(id)) throw new AppError(404, "Connected app unavailable.");
  const current = action === "connected-app-add" ? null : await tx.get(`SELECT id,name,url,provider,audience FROM tickyone_connected_app
    WHERE tenant_id=? AND entity_id=? AND id=? AND retired_at IS NULL`, [tenantId, entity.id, id]);
  if (action !== "connected-app-add" && !current) throw new AppError(404, "Connected app unavailable.");
  if (action === "connected-app-retire") {
    await tx.run("UPDATE tickyone_connected_app SET retired_at=? WHERE tenant_id=? AND entity_id=? AND id=?",
      [new Date().toISOString(), tenantId, entity.id, id]);
  } else {
    const link = filters(values);
    const nameTaken = await tx.get(`SELECT id FROM tickyone_connected_app WHERE tenant_id=? AND entity_id=? AND name=?
      AND id<>? AND retired_at IS NULL`, [tenantId, entity.id, link.name, id]);
    if (nameTaken) throw new AppError(409, "A connected app with that name is already active.");
    if (current && Object.entries(link).every(([key, value]) => current[key] === value)) return null;
    if (current) {
      await tx.run("UPDATE tickyone_connected_app SET name=?,url=?,provider=?,audience=? WHERE tenant_id=? AND entity_id=? AND id=?",
        [link.name, link.url, link.provider, link.audience, tenantId, entity.id, id]);
    } else {
      await tx.run("INSERT INTO tickyone_connected_app (tenant_id,entity_id,id,name,url,provider,audience) VALUES (?,?,?,?,?,?,?)",
        [tenantId, entity.id, id, link.name, link.url, link.provider, link.audience]);
    }
  }
  const revision = await advanceCompanyRevision(tx, tenantId, entity);
  return { id, revision };
}

module.exports = { actions, list, change };
