"use strict";

const fs = require("node:fs/promises");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { DatabaseSync, backup } = require("node:sqlite");

async function openSource(file) {
  if (!(await fs.stat(file)).isFile()) throw new Error("Choose an existing SQLite file.");
  const db = new DatabaseSync(file, { readOnly: true });
  db.exec("PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2000");
  return db;
}

function assertFoundation(db) {
  const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name GLOB 'tickyone_*' ORDER BY name").all();
  const required = ["tickyone_migration", "tickyone_tenant", "tickyone_company_workspace", "tickyone_subject", "tickyone_audit"];
  if (!required.every((name) => tables.some((row) => row.name === name)) ||
      !db.prepare("SELECT 1 AS applied FROM tickyone_migration WHERE id='001-organization'").get()) {
    throw new Error("The file is not a TickyOne foundation database.");
  }
  return tables.map(({ name }) => name);
}

async function inspect(file) {
  const db = await openSource(file);
  try {
    db.exec("BEGIN");
    const tables = assertFoundation(db);
    const integrity = db.prepare("PRAGMA integrity_check").all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") throw new Error("SQLite integrity check failed.");
    if (db.prepare("PRAGMA foreign_key_check").get()) throw new Error("Foreign-key validation failed.");
    const migrations = db.prepare("SELECT id FROM tickyone_migration ORDER BY id").all().map(({ id }) => id);
    const digest = createHash("sha256");
    const counts = {};
    for (const table of tables) {
      const columns = db.prepare("SELECT name FROM pragma_table_info(?) WHERE pk>0 ORDER BY pk").all(table);
      if (!/^tickyone_[a-z_]+$/.test(table) || !columns.length || columns.some(({ name }) => !/^[a-z_]+$/.test(name))) {
        throw new Error("Unexpected table structure in the foundation database.");
      }
      const sort = columns.map(({ name }) => `"${name}"`).join(",");
      digest.update(table + "\n");
      let count = 0;
      for (const row of db.prepare(`SELECT * FROM "${table}" ORDER BY ${sort}`).iterate()) {
        digest.update(JSON.stringify(row) + "\n");
        count++;
      }
      counts[table] = count;
    }
    db.exec("COMMIT");
    return { migrations, counts, sha256: digest.digest("hex") };
  } finally {
    db.close();
  }
}

async function copy(source, destination) {
  const target = path.resolve(destination);
  const directory = await fs.mkdtemp(path.join(path.dirname(target), ".tickyone-copy-"));
  const temporaryFile = path.join(directory, "snapshot.sqlite");
  try {
    const db = await openSource(source);
    try {
      assertFoundation(db);
      await backup(db, temporaryFile);
    } finally {
      db.close();
    }
    const report = await inspect(temporaryFile);
    await fs.chmod(temporaryFile, 0o600);
    try {
      await fs.link(temporaryFile, target);
    } catch (error) {
      if (error.code === "EEXIST") throw new Error("Destination already exists. Choose a new file.");
      throw error;
    }
    return report;
  } finally {
    await fs.rm(directory, { recursive: true, force: true });
  }
}

module.exports = { copy, inspect };
