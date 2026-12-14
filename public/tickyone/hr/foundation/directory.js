"use strict";

const { AppError } = require("../../lib/errors");
const directory = require("../../public/tickyone/directory");

function list(claims, workspaces, values = {}) {
  if (!["hr", "reviewer", "employee"].includes(claims.role)) throw new AppError(403, "Directory access denied.");
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new AppError(400, "Invalid directory filters.");
  const query = values.query ?? "";
  const number = values.page ?? 0;
  if (typeof query !== "string" || query.length > 120 || !Number.isSafeInteger(number) || number < 0) {
    throw new AppError(400, "Invalid directory filters.");
  }
  const companies = workspaces.filter(({ id, modules }) => modules.includes("directory") && (!values.entityId || id === values.entityId));
  if (!companies.length) throw new AppError(403, "Directory is unavailable for this selection.");
  const records = companies.flatMap(({ id, name, content }) => directory.cards(
    JSON.parse(content).staff.filter((record) => record.company === id), name));
  return directory.page(records, query, number);
}

module.exports = { list };
