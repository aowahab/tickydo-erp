"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const { openSqlite } = require("../lib/db");
const { database } = require("../hr/foundation/store");
const { provision } = require("../hr/foundation/provision");
const { copy, inspect } = require("../hr/foundation/backup");
const handle = require("../hr/service");
const { handle: handleFoundation } = require("../hr/foundation/api");

test("an isolated backup includes committed WAL data and restores authorization boundaries", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "tickyone-recovery-"));
  const source = path.join(directory, "source.sqlite");
  const snapshot = path.join(directory, "backup.sqlite");
  const restored = path.join(directory, "restored.sqlite");
  process.env.HR_TENANT_SQLITE_FILE = source;
  delete process.env.HR_TENANT_DSN;
  delete process.env.VERCEL;
  const bearer = "Bearer " + "a".repeat(64);
  const other = "Bearer " + "b".repeat(64);
  const keys = { [createHash("sha256").update(bearer).digest("hex")]: { tenantId: "first", subjectId: "operator", role: "hr" } };
  keys[createHash("sha256").update(other).digest("hex")] = { tenantId: "second", subjectId: "operator", role: "hr" };
  process.env.HR_TENANT_ACCESS = JSON.stringify(keys);
  const db = await database();
  try {
    await provision(db, { tenants: ["first", "second"].map((id) => ({
      id, name: "Group " + id,
      entities: [{ id: "company", name: "Shared sample company",
        sites: [{ id: "site", name: "Synthetic Site", departments: [{ id: "team", name: "Synthetic Team" }] }] }],
      subjects: [{ id: "operator", name: "Synthetic Operator", grants: [{ entityId: "company", role: "hr" }] }],
    })) });
    const created = await handle({
      method: "POST", headers: { authorization: bearer, "content-type": "application/json" },
      body: { action: "staff", revision: { company: 0 }, values: {
        company: "Shared sample company", name: "Synthetic employee", code: "SAMPLE",
        site: "Synthetic Site", department: "Synthetic Team", unit: "Office", role: "Analyst",
        start: "2026-01-01", salary: 50000, allowance: 15, rate: 100,
      } },
    });
    assert.equal(created.status, 200);
    assert.ok((await fs.stat(source + "-wal")).size > 0);
    const expected = await inspect(source);
    assert.deepEqual(await copy(source, snapshot), expected);
    assert.equal((await fs.stat(snapshot)).mode & 0o777, 0o600);
    assert.deepEqual(await copy(snapshot, restored), expected);
    await assert.rejects(copy(source, restored), /Destination already exists/);
    assert.deepEqual(await inspect(restored), expected);
    assert.equal(expected.counts.tickyone_tenant, 2);
    assert.equal(expected.counts.tickyone_audit, 1);
    assert.ok(!JSON.stringify(expected).includes("Synthetic employee"));

    const restoredDb = openSqlite(restored);
    try {
      const results = await Promise.all([bearer, other].map((authorization) => handleFoundation({
        method: "POST", headers: { authorization, "content-type": "application/json" }, body: {},
      }, () => restoredDb)));
      assert.deepEqual(results.map(({ status, body }) => [status, body.data.staff.length]), [[200, 1], [200, 0]]);
    } finally {
      await restoredDb.close();
    }
    const unrelated = path.join(directory, "unrelated.sqlite");
    const unrelatedDb = new DatabaseSync(unrelated);
    unrelatedDb.exec("CREATE TABLE other (value TEXT)");
    unrelatedDb.close();
    const rejected = path.join(directory, "rejected.sqlite");
    await assert.rejects(copy(unrelated, rejected), /not a TickyOne foundation database/);
    await assert.rejects(fs.stat(rejected), { code: "ENOENT" });
  } finally {
    await db.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});
