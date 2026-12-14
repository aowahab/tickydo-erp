"use strict";

const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { performance } = require("node:perf_hooks");
const { database } = require("../../hr/foundation/store");
const { openPg } = require("../../lib/db");
const { provision } = require("../../hr/foundation/provision");
const { handle } = require("../../hr/foundation/api");
const { captureRosters } = require("../../hr/foundation/lunch");
const { localInput } = require("../../public/tickyone/room-time");
const HR = require("../../public/tickyone/model");

const durationSeconds = Number(process.argv[2] ?? 60);
if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 300) {
  throw new Error("Use an integer duration between 1 and 300 seconds.");
}
const tenants = 4;
const companyCount = 3;
const staffCount = 1200;
const historyDays = 4;
const responseCount = staffCount * 3 / 4;
const date = (ago) => localInput(Date.now() - ago * 86400000).slice(0, 10);
const days = Array.from({ length: historyDays }, (_, index) => date(historyDays - index));
const modules = ["lunch", "seats", "assets", "helpdesk", "transport", "visitors"];
const metrics = new Map();
const fixtures = Array.from({ length: tenants }, (_, tenantIndex) => ({
  id: "workplace-" + tenantIndex, name: "Synthetic Group " + tenantIndex,
  entities: Array.from({ length: companyCount }, (_, companyIndex) => ({
    id: "company-" + companyIndex, name: "Synthetic Company " + companyIndex, modules,
    sites: [{ id: "hq", name: "Head Office", departments: [] }],
  })),
  subjects: [{ id: "operator", name: "Synthetic operator " + tenantIndex,
    grants: Array.from({ length: companyCount }, (_, index) => ({ entityId: "company-" + index, role: "hr" })) }],
}));
const keys = fixtures.map((fixture) => "Bearer " + createHash("sha256").update(fixture.id + ":synthetic-test-only").digest("hex"));
process.env.HR_TENANT_ACCESS = JSON.stringify(Object.fromEntries(fixtures.map(({ id }, index) => [
  createHash("sha256").update(keys[index]).digest("hex"), { tenantId: id, subjectId: "operator", role: "hr" },
])));
delete process.env.VERCEL;
delete process.env.HR_TENANT_DSN;
process.env.HR_TENANT_SQLITE_FILE = ":memory:";

async function fill(db) {
  await provision(db, { tenants: fixtures });
  for (const [index, tenant] of fixtures.entries()) {
    for (const company of tenant.entities) {
      await db.tx(async (tx) => {
        const scope = [tenant.id, company.id];
        const content = HR.empty();
        content.staff = Array.from({ length: staffCount }, (_, indexInCompany) => ({
          id: "employee-" + indexInCompany, code: "SAMPLE-" + indexInCompany, name: "Group " + index + " employee " + indexInCompany,
          company: company.id, site: "Head Office", department: "Operations", status: "Active",
        }));
        await tx.run("UPDATE tickyone_company_workspace SET content=? WHERE tenant_id=? AND entity_id=?", [JSON.stringify(content), ...scope]);
        for (const day of days) {
          for (let offset = 0; offset < responseCount; offset += 100) {
            const people = content.staff.slice(offset, Math.min(responseCount, offset + 100));
            await tx.run(`INSERT INTO tickyone_lunch_response (tenant_id,entity_id,day,employee_id,choice,actor_id,updated_at,employee_snapshot)
              VALUES ${people.map(() => "(?,?,?,?,?,'operator',?,?)").join(",")}`,
            people.flatMap(({ id, code, name, site }, index) => [...scope, day, id, index % 2 ? "no" : "yes",
              day + "T03:00:00.000Z", JSON.stringify({ code, name, site })]));
          }
        }
        const desks = Array.from({ length: 100 }, (_, index) => "desk-" + index);
        await tx.run(`INSERT INTO tickyone_seat (tenant_id,entity_id,id,site_id,name) VALUES ${desks.map(() => "(?,?,?,'hq',?)").join(",")}`,
          desks.flatMap((id) => [...scope, id, id]));
        for (const day of days) {
          await tx.run(`INSERT INTO tickyone_seat_booking (tenant_id,entity_id,id,seat_id,employee_id,subject_id,day,created_at)
            VALUES ${desks.map(() => "(?,?,?,?,?,'operator',?,?)").join(",")}`,
          desks.flatMap((id, index) => [...scope, day + "-" + id, id, "employee-" + index, day, day + "T03:00:00.000Z"]));
        }
      });
    }
    for (const day of days) {
      const result = await captureRosters(db, tenant.id, () => Date.parse(day + "T05:05:00.000Z"));
      assert.deepEqual(result.captured.map(({ count }) => count), Array(companyCount).fill(staffCount));
    }
  }
}

async function call(db, index, action, values, verify) {
  if (!metrics.has(action)) metrics.set(action, { samples: [], largestResponse: 0 });
  const metric = metrics.get(action);
  const start = performance.now();
  const response = await handle({
    method: "POST", headers: { "content-type": "application/json", authorization: keys[index] }, body: { action, values },
  }, async () => db);
  const bytes = Buffer.byteLength(JSON.stringify(response.body));
  metric.samples.push(performance.now() - start);
  metric.largestResponse = Math.max(metric.largestResponse, bytes);
  assert.equal(response.status, 200, response.body.error);
  verify(response.body);
}

async function measure(clients) {
  const started = performance.now();
  let rounds = 0;
  while (performance.now() - started < durationSeconds * 1000) {
    const entityId = "company-" + (rounds % companyCount);
    await Promise.all(clients.map(async (db, index) => {
      const filters = { entityId, from: days[0], through: days.at(-1) };
      await call(db, index, "lunch-history", filters, ({ rows, rosters }) => {
        assert.equal(rows.length, staffCount * historyDays);
        assert.equal(rosters.length, historyDays);
        assert.equal(rows.filter(({ choice }) => choice === null).length, (staffCount - responseCount) * historyDays);
        assert.ok(rows.every(({ name }) => name.startsWith("Group " + index + " ")));
      });
      await call(db, index, "seat-report", filters, ({ entries }) => {
        assert.equal(entries.length, historyDays);
        assert.ok(entries.every(({ reserved, cancelled }) => reserved === 100 && cancelled === 0));
      });
      await call(db, index, "list-trips", { entityId, day: days[0] }, ({ entries }) => assert.deepEqual(entries, []));
      await call(db, index, "workplace-overview", { entityId }, ({ companies }) => {
        assert.equal(companies.length, 1);
        assert.deepEqual(companies[0].metrics.lunch, { yes: 0, no: 0, unanswered: staffCount });
        assert.deepEqual(companies[0].metrics.seats, { available: 100, reserved: 0, paused: 0 });
      });
    }));
    rounds++;
    await delay(100);
  }
  const results = Object.fromEntries([...metrics].map(([action, { samples, largestResponse }]) => {
    samples.sort((a, b) => a - b);
    const at = (percentile) => +samples[Math.min(samples.length - 1, Math.floor(samples.length * percentile))].toFixed(1);
    return [action, { calls: samples.length, medianMs: at(0.5), p95Ms: at(0.95), largestResponse }];
  }));
  console.log(JSON.stringify({ database: clients[0].kind, tenants, companies: tenants * companyCount, staff: tenants * companyCount * staffCount,
    historyDays, elapsedSeconds: +(performance.now() - started).toFixed(0) / 1000, results }, null, 2));
}

async function main() {
  const original = process.env.TICKYONE_TEST_POSTGRES_DSN;
  const schema = "tickyone_workplace_" + randomUUID().replaceAll("-", "");
  const clients = [];
  let db;
  let control;
  let created = false;
  try {
    if (original) {
      const url = new URL(original);
      if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) throw new Error("Use a loopback PostgreSQL test server.");
      control = openPg(original);
      await control.run("CREATE SCHEMA " + schema);
      created = true;
      url.searchParams.set("options", "-csearch_path=" + schema);
      process.env.HR_TENANT_DSN = url.href;
    }
    db = await database();
    await fill(db);
    clients.push(db);
    for (let index = 1; index < tenants; index++) clients.push(original ? openPg(process.env.HR_TENANT_DSN) : db);
    await measure(clients);
  } finally {
    await Promise.all([...new Set([...clients, db])].filter(Boolean).map((client) => client.close()));
    if (control) {
      if (created) await control.run("DROP SCHEMA " + schema + " CASCADE");
      await control.close();
    }
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
