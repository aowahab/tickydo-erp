"use strict";

const { AppError } = require("../../lib/errors");
const workspaceApps = require("../../public/tickyone/workspace");
const search = require("../../public/tickyone/search");

function list(claims, workspaces, values, scopedData) {
  if (!["hr", "reviewer", "employee"].includes(claims.role)) throw new AppError(403, "Workspace search access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new AppError(400, "Invalid search fields.");
  const query = search.terms(values.query);
  if (query === null) throw new AppError(400, "Use up to 120 characters and 10 search terms.");
  const selected = values.entityId ? workspaces.filter(({ id }) => id === values.entityId) : workspaces;
  if (!selected.length) throw new AppError(403, "Company access denied.");
  if (!query.length) return { results: [] };
  const ranked = search.ranked(selected.flatMap((workspace) => {
    const pages = workspaceApps.catalogue(claims.role, workspace.modules).flatMap((app) => app.pages);
    if (claims.role === "employee") pages.push("Self-service");
    return search.find(scopedData(workspace), query, { company: workspace.name, pages, role: claims.role });
  }));
  return { results: ranked.map(({ score, ...entry }) => entry) };
}

module.exports = { list };
