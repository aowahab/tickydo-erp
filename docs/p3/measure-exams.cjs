"use strict";

const assert = require("node:assert/strict");
const { createHash, randomBytes, randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { openPg } = require("../../lib/db");
const { database } = require("../../hr/foundation/store");
const { provision } = require("../../hr/foundation/provision");
const { handle } = require("../../hr/foundation/api");

const durationSeconds = Number(process.argv[2] ?? 60);
if (!Number.isSafeInteger(durationSeconds) || durationSeconds < 1 || durationSeconds > 300) {
  throw new Error("Use an integer duration between 1 and 300 seconds.");
}
const tenants = 4;
const companiesPerTenant = 3;
const candidatesPerCompany = 100;
const workers = 16;
const questionCount = 8;
const fixtures = Array.from({ length: tenants }, (_, tenant) => ({
  id: "exam-group-" + tenant, name: "Fictional group " + tenant,
  entities: Array.from({ length: companiesPerTenant }, (_, company) => ({
    id: "company-" + company, name: "Fictional unit " + company, modules: ["exams"], sites: [],
  })),
  subjects: [
    { id: "author", name: "Fictional examiner", grants: [] },
    { id: "reviewer", name: "Fictional reviewer", grants: [] },
  ],
}));
const paper = "practice-exam";
const digest = (s) => createHash("sha256").update(s).digest("hex");
const metrics = new Map();

async function seed(db) {
  await provision(db, { tenants: fixtures });
  const now = Date.now();
  const stamp = (offset) => new Date(now + offset).toISOString();
  const candidates = [];
  for (const tenant of fixtures) {
    for (const company of tenant.entities) {
      await db.tx(async (tx) => {
        const scope = [tenant.id, company.id];
        await tx.run(`INSERT INTO tickyone_exam_paper
          (tenant_id,entity_id,id,title,opens_at,closes_at,minutes,created_by,created_at) VALUES (?,?,?,?,?,?,30,'author',?)`,
        [...scope, paper, tenant.name + " assessment", stamp(-60000), stamp(3600000), stamp(-120000)]);
        for (let index = 0; index < questionCount; index++) {
          const id = "question-" + index;
          const isWritten = index === questionCount - 1;
          await tx.run(`INSERT INTO tickyone_exam_question
            (tenant_id,entity_id,id,category,kind,prompt,points,choices,correct_choice,rubric,author_id,submitted_at,status,reviewer_id,reviewed_at)
            VALUES (?,?,?,'Practice',?,?,2,?,?,?,'author',?,'approved','reviewer',?)`, [...scope, id, isWritten ? "written" : "mcq",
            tenant.name + " fictional question " + index, JSON.stringify(isWritten ? [] : ["Ledger", "Cover", "Calendar", "Checklist"]),
            isWritten ? null : 0, isWritten ? "Fictional reviewer notes" : null, stamp(-180000), stamp(-150000)]);
          await tx.run("INSERT INTO tickyone_exam_paper_question (tenant_id,entity_id,paper_id,question_id) VALUES (?,?,?,?)",
            [...scope, paper, id]);
        }
        const group = Array.from({ length: candidatesPerCompany }, (_, index) => {
          const roll = "SAMPLE-" + String(index).padStart(3, "0");
          const token = "Bearer exam_" + randomBytes(32).toString("hex");
          return { id: roll.toLowerCase(), roll, token, tenant: tenant.id, company: company.id, title: tenant.name + " assessment",
            name: tenant.name + " " + company.name, companyName: company.name, answer: tenant.id + "/" + company.id + "/" + roll };
        });
        await tx.run(`INSERT INTO tickyone_exam_invitation
          (tenant_id,entity_id,id,paper_id,candidate,roll,digest,issued_at,access_until,issued_by)
          VALUES ${group.map(() => "(?,?,?,?,?,?,?,?,?,'author')").join(",")}`,
        group.flatMap(({ id, roll, name, token }) => [...scope, id, paper, name, roll, digest(token), stamp(-90000), stamp(86400000)]));
        candidates.push(...group);
      });
    }
  }
  return candidates;
}

async function call(db, candidate, action, values, expected = 200) {
  const start = performance.now();
  const response = await handle({ method: "POST", headers: { authorization: candidate.token, "content-type": "application/json" },
    body: { action: "exam-candidate-" + action, values } }, async () => db);
  const key = action + " " + expected;
  const samples = metrics.get(key) ?? [];
  samples.push(performance.now() - start);
  metrics.set(key, samples);
  assert.equal(response.status, expected, response.body.error);
  if (expected === 200) {
    assert.equal(response.body.roll, candidate.roll);
    assert.equal(response.body.company, candidate.companyName);
    assert.equal(response.body.title, candidate.title);
  }
  return response.body;
}

async function attempt(db, candidate) {
  const started = await call(db, candidate, "start");
  assert.equal(started.state, "working");
  assert.equal(started.questions.length, questionCount);
  assert.ok(started.questions.every((question) => question.answer === null &&
    !Object.hasOwn(question, "correctChoice") && !Object.hasOwn(question, "rubric")));
  const edits = started.questions.map(({ id, kind, choices }) => ({ id, answer: kind === "written" ? candidate.answer : choices.indexOf("Ledger") }));
  const saved = await call(db, candidate, "save", { revision: 0, edits });
  assert.equal(saved.revision, 1);
  await call(db, candidate, "save", { revision: 0, edits: [] }, 409);
  const loaded = await call(db, candidate, "status");
  assert.equal(loaded.deadlineAt, started.deadlineAt);
  assert.deepEqual(loaded.questions.map(({ id, answer }) => ({ id, answer })), edits);
  const received = await call(db, candidate, "submit", { revision: 1, edits: [] });
  assert.equal(received.state, "submitted");
  assert.equal(received.result, undefined);
  assert.equal(received.questions, undefined);
  const retry = await call(db, candidate, "submit", { revision: 1, edits });
  assert.equal(retry.submittedAt, received.submittedAt);
  candidate.receipt = received.submittedAt;
}

async function measure(db, clients, candidates) {
  const start = performance.now();
  await Promise.all(clients.map(async (client, worker) => {
    for (let index = worker; index < candidates.length; index += clients.length) await attempt(client, candidates[index]);
  }));
  const submissionSeconds = (performance.now() - start) / 1000;
  await call(clients[0], { token: "Bearer exam_" + randomBytes(32).toString("hex") }, "status", undefined, 403);
  const stored = await db.all(`SELECT a.tenant_id,a.entity_id,a.invitation_id,a.submitted_at,a.mcq_points,a.answers,i.roll
    FROM tickyone_exam_attempt a JOIN tickyone_exam_invitation i
     ON i.tenant_id=a.tenant_id AND i.entity_id=a.entity_id AND i.id=a.invitation_id`);
  assert.equal(stored.length, candidates.length);
  const byScope = new Map(candidates.map((c) => [[c.tenant, c.company, c.id].join("/"), c]));
  for (const row of stored) {
    const candidate = byScope.get([row.tenant_id, row.entity_id, row.invitation_id].join("/"));
    assert.equal(row.roll, candidate.roll);
    assert.equal(row.submitted_at, candidate.receipt);
    assert.equal(row.mcq_points, (questionCount - 1) * 2);
    assert.equal(JSON.parse(row.answers)["question-" + (questionCount - 1)], candidate.answer);
  }
  const readStart = performance.now();
  let offset = 0;
  while (performance.now() - readStart < durationSeconds * 1000) {
    await Promise.all(clients.map(async (client, index) => {
      const candidate = candidates[(offset + index) % candidates.length];
      const read = await call(client, candidate, "status");
      assert.equal(read.submittedAt, candidate.receipt);
      assert.equal(read.result, undefined);
    }));
    offset += clients.length;
    await delay(90);
  }
  const cases = Object.fromEntries([...metrics].map(([name, samples]) => {
    samples.sort((a, b) => a - b);
    const ms = (percentile) => Number(samples[Math.max(0, Math.ceil(samples.length * percentile) - 1)].toFixed(2));
    return [name, { calls: samples.length, medianMs: ms(0.5), p95Ms: ms(0.95) }];
  }));
  console.log(JSON.stringify({ tenants, companies: tenants * companiesPerTenant, candidates: candidates.length, questionCount, workers,
    submitAllSeconds: Number(submissionSeconds.toFixed(2)), receiptCheckSeconds: durationSeconds,
    calls: [...metrics.values()].reduce((total, samples) => total + samples.length, 0), cases }, null, 2));
}

async function main() {
  const dsn = process.env.TICKYONE_TEST_POSTGRES_DSN;
  const host = dsn && new URL(dsn);
  if (!host || !["127.0.0.1", "localhost", "[::1]"].includes(host.hostname)) {
    throw new Error("Set TICKYONE_TEST_POSTGRES_DSN to a disposable loopback PostgreSQL test server.");
  }
  const schema = "tickyone_exam_measure_" + randomUUID().replaceAll("-", "");
  const control = openPg(dsn);
  const clients = [];
  let created = false;
  try {
    await control.run("CREATE SCHEMA " + schema);
    created = true;
    host.searchParams.set("options", "-csearch_path=" + schema);
    process.env.HR_TENANT_DSN = host.href;
    const db = await database();
    clients.push(db);
    const candidates = await seed(db);
    while (clients.length < workers) clients.push(openPg(host.href));
    await measure(db, clients, candidates);
  } finally {
    await Promise.all(clients.map((client) => client.close()));
    if (created) await control.run("DROP SCHEMA " + schema + " CASCADE");
    await control.close();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
