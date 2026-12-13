"use strict";
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { performance } = require("node:perf_hooks");
const repo = require("node:path").resolve(__dirname, "../..");
const seconds = Number(process.argv[2] ?? 30);
if (!Number.isSafeInteger(seconds) || seconds < 1 || seconds > 300) throw new Error("Use a duration of 1 to 300 seconds.");
const { database } = require(repo + "/hr/foundation/store");
const { provision } = require(repo + "/hr/foundation/provision");
const handle = require(repo + "/hr/service");
const HR = require(repo + "/public/tickyone/model");
process.env.HR_TENANT_SQLITE_FILE = ":memory:";
delete process.env.HR_TENANT_DSN;
delete process.env.VERCEL;
const modules = ["people", "audit", "directory", "notices", "rooms"];
const tenants = Array.from({ length: 4 }, (_, t) => ({
  id: "soak-" + t, name: "Synthetic group " + t,
  entities: Array.from({ length: 3 }, (_, i) => ({ id: "entity-" + i, name: "Company " + i, modules, sites: [
    { id: "main", name: "Dhaka", departments: [{ id: "ops", name: "Operations" }] },
  ] })),
  subjects: [
    { id: "operator", name: "Synthetic operator", grants: Array.from({ length: 3 }, (_, i) => ({ entityId: "entity-" + i, role: "hr" })) },
    { id: "admin", name: "Synthetic settings", grants: [{ entityId: "entity-0", role: "module-admin" }] },
  ],
}));
const keys = {};
for (const [index, tenant] of tenants.entries()) {
  for (const [subjectId, role, offset] of [["operator", "hr", 0], ["admin", "module-admin", 4]]) {
    const auth = "Bearer " + (index + offset).toString(16).repeat(64);
    keys[createHash("sha256").update(auth).digest("hex")] = { tenantId: tenant.id, subjectId, role };
  }
}
process.env.HR_TENANT_ACCESS = JSON.stringify(keys);
const samples = [];
const call = async (i, body = {}, expected = 200) => {
  const start = performance.now();
  const result = await handle({
    method: "POST", headers: { authorization: "Bearer " + i.toString(16).repeat(64), "content-type": "application/json" }, body,
  });
  samples.push(performance.now() - start);
  assert.equal(result.status, expected, JSON.stringify(result.body.error));
  return result.body;
};
const sorted = () => samples.slice().sort((a, b) => a - b);
(async () => {
  const db = await database();
  try {
    await provision(db, { tenants });
    await db.tx(async (tx) => {
      for (const [t, tenant] of tenants.entries()) for (const [c, entity] of tenant.entities.entries()) {
        const snapshot = HR.empty();
        for (let i = 0; i < 400; i++) snapshot.staff.push({
          id: "staff-" + c + "-" + i, company: entity.id, code: "CODE-" + i, name: "Scope" + t + " member " + i,
          role: "Analyst", unit: "Office", site: "Dhaka", department: "Operations", status: "Active", salary: 35000,
        });
        await tx.run("UPDATE tickyone_company_workspace SET content=? WHERE tenant_id=? AND entity_id=?",
          [JSON.stringify(snapshot), tenant.id, entity.id]);
        await tx.run(`INSERT INTO tickyone_notice
          (tenant_id,entity_id,id,author_id,title,body,status,created_at,published_at) VALUES (?,?,?,?,?,?,'published',?,?)`,
          [tenant.id, entity.id, "sample-notice", "operator", "Scope" + t + " announcement", "Fictional operations briefing",
            "2026-12-01T00:00:00.000Z", "2026-12-01T00:00:00.000Z"]);
      }
    });
    const started = Date.now();
    const duration = seconds * 1000;
    let rounds = 0;
    let writes = 0;
    while (Date.now() - started < duration) {
      await Promise.all(tenants.map(async (tenant, t) => {
        const state = await call(t);
        assert.equal(state.user.tenant.id, tenant.id);
        assert.equal(state.data.staff.length, 1200);
        assert.ok(state.data.staff.every((person) => person.name.startsWith("Scope" + t + " ")));
        const searches = await call(t, { action: "search-workspace", values: { query: "CODE-0" } });
        assert.ok(searches.results.length && searches.results.every((result) => result.title.startsWith("Scope" + t + " ")));
        const directory = await call(t, { action: "list-directory", values: { query: "Operations", entityId: "entity-0" } });
        assert.equal(directory.entries.length, 40);
        assert.ok(directory.entries.every((person) => person.name.startsWith("Scope" + t + " ") && !Object.hasOwn(person, "salary")));
        const answers = await call(t, { action: "ask-notices", values: { question: "operations briefing" } });
        assert.ok(answers.sources.length && answers.sources.every((source) => source.title.startsWith("Scope" + t + " ")));
        const admin = await call(t + 4);
        assert.equal(admin.user.entities.length, 1);
        assert.equal(admin.data.staff.length, 0);
        await call(t + 4, { action: "list-audit", values: { entityId: "entity-1" } }, 403);
        if (rounds % 15 === 0) {
          const current = await call(t, { action: "notice-create", revision: state.revision,
            values: { company: "Company 1", title: "Synthetic draft", body: "Scoped concurrent workload" } });
          assert.equal(current.revision["entity-1"], state.revision["entity-1"] + 1);
          await call(t, { action: "notice-create", revision: state.revision,
            values: { company: "Company 1", title: "Stale write", body: "Will be rejected" } }, 409);
          writes++;
        }
      }));
      rounds++;
      if (rounds % 25 === 0) console.log(JSON.stringify({ rounds, requests: samples.length, writes }));
      await delay(500);
    }
    const times = sorted();
    console.log(JSON.stringify({ durationSeconds: Math.round((Date.now() - started) / 1000), groups: 4, companies: 12,
      staff: 4800, rounds, requests: times.length, writes, medianMs: +times[Math.floor(times.length / 2)].toFixed(1),
      p95Ms: +times[Math.floor(times.length * 0.95)].toFixed(1), failedChecks: 0 }));
  } finally {
    await db.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
