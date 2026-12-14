"use strict";

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const handle = require("../hr/service");
const foundation = require("../hr/foundation/api");
const { openPg } = require("../lib/db");
const { database } = require("../hr/foundation/store");
const { provision } = require("../hr/foundation/provision");
const { queueEscalations, simulate, runCycle, recentRuns } = require("../hr/foundation/notifications");
const { auditCsv, lunchCsv, seatReportCsv } = require("../public/tickyone/workspace");
const noticeAssistant = require("../hr/foundation/notice-assistant");
const knowledge = require("../hr/foundation/knowledge");
const { captureRosters } = require("../hr/foundation/lunch");

const key = (character) => "Bearer " + character.repeat(64);
const digest = (value) => createHash("sha256").update(value).digest("hex");
const claims = (tenantId, subjectId, role) => ({ tenantId, subjectId, role });
const grants = (role, ...entities) => entities.map((entityId) => ({ role, entityId }));
const subject = (id, name, grants, enabled = true) => ({ id, name, enabled, grants });
const entity = (id, name) => ({ id, name, sites: [{ id: "hq", name: "Head Office", departments: [{ id: "ops", name: "Operations" }] }] });
const identity = {
  [digest(key("a"))]: claims("alpha", "operator", "hr"),
  [digest(key("b"))]: claims("beta", "operator", "hr"),
  [digest(key("c"))]: claims("alpha", "review", "reviewer"),
  [digest(key("d"))]: claims("alpha", "operator", "reviewer"),
  [digest(key("e"))]: claims("alpha", "self", "employee"),
  [digest(key("f"))]: claims("alpha", "settings", "module-admin"),
  [digest(key("0"))]: claims("beta", "settings", "module-admin"),
};
const alpha = {
  id: "alpha", name: "Alpha sample group",
  entities: [entity("shared", "Shared Company"), entity("retail", "Retail Company"), entity("hidden", "Unassigned Company")],
  subjects: [
    subject("operator", "Original display", [...grants("hr", "shared", "retail"), ...grants("reviewer", "shared")]),
    subject("review", "Original display", grants("reviewer", "shared", "retail")),
  ],
};
const beta = {
  id: "beta", name: "Beta sample group", entities: [entity("shared", "Shared Company")],
  subjects: [subject("operator", "Second tenant operator", grants("hr", "shared"))],
};

const request = (letter, body = {}, db) => {
  const input = { method: "POST", headers: { "content-type": "application/json", authorization: key(letter) }, body };
  return db ? foundation.handle(input, async () => db) : handle(input);
};
const action = (letter, revision, type, values) => request(letter, { action: type, values, revision });
const overview = (letter, entityId = "shared") => request(letter, { action: "workplace-overview", values: { entityId } });
const employee = (company, name) => ({
  company, name, code: "SAMPLE-01", site: "Head Office", department: "Operations", unit: "Office",
  role: "Analyst", start: "2026-01-01", salary: 50000, allowance: 15, rate: 100,
});

process.env.HR_TENANT_SQLITE_FILE = ":memory:";
delete process.env.HR_TENANT_DSN;
delete process.env.VERCEL;

const postgres = process.env.TICKYONE_TEST_POSTGRES_DSN;
if (postgres) {
  const schema = "tickyone_test_" + randomUUID().replaceAll("-", "");
  let control;
  let created = false;
  before(async () => {
    const dsn = new URL(postgres);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(dsn.hostname)) throw new Error("Use a loopback PostgreSQL test server.");
    control = openPg(postgres);
    await control.run("CREATE SCHEMA " + schema);
    created = true;
    dsn.searchParams.set("options", "-csearch_path=" + schema);
    process.env.HR_TENANT_DSN = dsn.href;
  });
  after(async () => {
    if (!control) return;
    try {
      if (created) {
        const db = await database().catch(() => null);
        await db?.close();
        await control.run("DROP SCHEMA " + schema + " CASCADE");
      }
    } finally {
      await control.close();
    }
  });
}

function secondClient(db, context) {
  if (db.kind !== "pg") return db;
  const second = openPg(process.env.HR_TENANT_DSN);
  context.after(() => second.close());
  return second;
}

test("isolates tenants and company writes, binds identity by ID, and audits approvals", async () => {
  process.env.HR_TENANT_ACCESS = JSON.stringify(identity);
  const db = await database();
  await provision(db, { tenants: [alpha, beta] });
  assert.deepEqual((await db.all("SELECT id FROM tickyone_migration ORDER BY id")).map(({ id }) => id),
    ["001-organization", "002-workspace", "003-module-admin", "004-notifications", "005-company-branding", "006-approval-routing",
      "007-final-approval", "008-approval-deadlines", "009-approval-escalation", "010-escalation-delivery",
      "011-notification-runs", "012-tenant-organization", "013-tenant-member-access", "014-issued-access",
      "015-workplace-notices", "016-meeting-rooms", "017-connected-apps", "018-notice-assistant", "019-workplace-lunch",
      "020-workplace-seats", "021-seat-availability", "022-lunch-history", "023-lunch-rosters", "024-seat-reports", "025-helpdesk",
      "026-helpdesk-ownership", "027-visitors", "028-assets", "029-transport", "030-lunch-claims", "031-lunch-corrections",
      "032-exam-bank", "033-exam-attempts", "034-policy-library", "035-hiring-intake", "036-hiring-workflow", "037-hiring-handoffs", "038-exam-appeals", "039-ai-operations", "040-interview-responses", "041-policy-search", "042-policy-acknowledgements", "043-exam-draft-usage", "044-learning-hub", "045-course-certificates", "046-course-assessments"]);
  if (db.kind === "pg") assert.equal((await db.get("SELECT to_regclass('hr_workspace') AS name")).name, null);
  else assert.equal(await db.get("SELECT name FROM sqlite_master WHERE name='hr_workspace'"), null);
  assert.equal((await request("f")).status, 403);
  const initial = await request("a");
  assert.equal(initial.status, 200);
  assert.equal(initial.body.user.tenant.id, "alpha");
  assert.deepEqual(initial.body.data.companies.map(({ company }) => company), ["Retail Company", "Shared Company"]);
  assert.equal((await action("a", initial.body.revision, "staff", employee("Unassigned Company", "Blocked"))).status, 403);
  assert.equal((await action("a", initial.body.revision, "company", { company: "New Company" })).status, 403);
  assert.equal((await action("a", initial.body.revision, "staff", { ...employee("Shared Company", "Wrong scope"), site: "Other site" })).status, 400);

  const [alphaShared, alphaRetail, betaShared] = await Promise.all([
    action("a", initial.body.revision, "staff", employee("Shared Company", "Alpha employee")),
    action("a", initial.body.revision, "staff", employee("Retail Company", "Retail employee")),
    action("b", { shared: 0 }, "staff", employee("Shared Company", "Beta employee")),
  ]);
  assert.deepEqual([alphaShared.status, alphaRetail.status, betaShared.status], [200, 200, 200]);
  const viewA = (await request("a")).body;
  const viewB = (await request("b")).body;
  const personA = viewA.data.staff.find(({ company }) => company === "Shared Company");
  assert.deepEqual([personA.siteId, personA.departmentId], ["hq", "ops"]);
  assert.equal(viewB.data.staff[0].code, personA.code);
  assert.equal(viewB.data.staff[0].name, "Beta employee");
  assert.equal(viewA.data.staff.some(({ name }) => name === "Beta employee"), false);
  assert.ok(viewB.data.events.every(({ actor }) => actor === "Second tenant operator"));
  assert.equal((await action("a", initial.body.revision, "staff", employee("Shared Company", "Stale"))).status, 409);
  assert.equal((await action("b", viewB.revision, "activate", { company: "Shared Company", id: personA.id, documents: "Blocked" })).status, 400);

  const changed = await action("a", viewA.revision, "activate", { company: "Shared Company", id: personA.id, documents: "Fictional verification" });
  const pay = await action("a", changed.body.revision, "pay", {
    company: "Shared Company", employee: personA.id, month: "2026-10", tax: 500, deductions: 100, benefits: 200,
  });
  assert.equal(pay.status, 200);
  const draft = pay.body.data.pay[0];
  assert.equal(draft.authorId, "operator");
  assert.equal(draft.net, 49600);
  const queue = (await request("c")).body.workspace.inbox;
  assert.deepEqual(queue.map(({ record, company, actions }) => ({ record, company, actions })),
    [{ record: draft.id, company: "Shared Company", actions: [["release", "Release"]] }]);
  assert.equal((await request("d")).body.workspace.inbox.length, 0);
  assert.equal((await action("c", null, "inbox-read", { company: "Shared Company", id: queue[0].id })).status, 404);

  await provision(db, { tenants: [{ ...alpha, entities: [], subjects: [
    { ...alpha.subjects[0], name: "Renamed operator" },
    subject("self", "Linked employee", [{ entityId: "shared", role: "employee", employeeId: personA.id }]),
  ] }] });
  assert.equal((await request("e")).body.data.pay.length, 0);
  const release = { company: "Shared Company", id: draft.id };
  assert.equal((await action("d", pay.body.revision, "release", release)).status, 400);
  const checked = await action("c", pay.body.revision, "release", release);
  assert.equal(checked.status, 200);
  assert.equal(checked.body.data.pay[0].reviewerId, "review");
  assert.equal(checked.body.data.pay[0].status, "Released");
  assert.equal(checked.body.workspace.inbox.length, 0);
  const [notice] = (await request("a")).body.workspace.inbox;
  assert.deepEqual([notice.record, notice.status, notice.read], [draft.id, "Released", false]);
  const mark = { company: "Shared Company", id: notice.id };
  assert.equal((await action("b", null, "inbox-read", mark)).status, 404);
  assert.equal((await action("c", null, "inbox-read", mark)).status, 404);
  assert.equal((await action("a", null, "inbox-read", { ...mark, company: "Retail Company" })).status, 404);
  assert.equal((await action("a", null, "inbox-read", mark)).body.workspace.inbox[0].read, true);
  assert.equal((await action("a", null, "inbox-read", mark)).status, 200);
  assert.equal((await request("d")).body.workspace.inbox[0].read, true);
  const audit = checked.body.data.events.filter(({ action }) => ["pay", "release"].includes(action));
  assert.deepEqual(audit.map(({ subjectId }) => subjectId).sort(), ["operator", "review"]);
  assert.equal(audit.find(({ action }) => action === "pay").actor, "Original display");
  const self = (await request("e")).body;
  assert.deepEqual(self.data.staff.map(({ id }) => id), [personA.id]);
  assert.equal(self.data.pay[0].id, draft.id);
  assert.equal(self.data.events.length, 0);
  assert.deepEqual(self.workspace.apps.map(({ id }) => id), ["attendance", "leave", "payroll", "development"]);
  assert.equal(self.workspace.inbox.length, 0);
  const leave = { company: "Shared Company", employee: personA.id, start: "2026-12-01", end: "2026-12-01", reason: "Fictional request" };
  assert.equal((await action("e", self.revision, "leave", { ...leave, employee: viewB.data.staff[0].id })).status, 400);
  const requested = await action("e", self.revision, "leave", leave);
  assert.equal(requested.status, 200);
  const [pendingLeave] = (await request("c")).body.workspace.inbox;
  assert.equal(pendingLeave.list, "leave");
  assert.equal((await action("c", requested.body.revision, "approve", { company: leave.company, id: pendingLeave.record })).status, 200);
  const [leaveNotice] = (await request("e")).body.workspace.inbox;
  assert.equal(leaveNotice.status, "Approved");
  assert.deepEqual(leaveNotice.actions, []);
  assert.equal((await action("e", null, "inbox-read", { company: leave.company, id: leaveNotice.id })).body.workspace.inbox[0].read, true);

  await provision(db, { tenants: [{ ...alpha, entities: [{ ...alpha.entities[0], modules: ["leave"] }], subjects: [] }] });
  const scoped = (await request("a")).body;
  const restricted = scoped.user.entities.find(({ id }) => id === "shared");
  assert.deepEqual(restricted.modules, ["leave"]);
  assert.ok(scoped.workspace.apps.some(({ id }) => id === "payroll"));
  assert.equal(scoped.data.pay.length, 0);
  assert.equal(scoped.data.events.some(({ company }) => company === "Shared Company"), false);
  const restrictedPerson = scoped.data.staff.find(({ id }) => id === personA.id);
  assert.deepEqual([restrictedPerson.salary, restrictedPerson.documents, restrictedPerson.allowance], [undefined, undefined, 15]);
  assert.equal((await action("a", scoped.revision, "pay", { company: "Shared Company", employee: personA.id })).status, 403);
  assert.equal((await request("d")).body.workspace.apps.some(({ id }) => id === "payroll"), false);
  await provision(db, { tenants: [{ ...alpha, entities: [alpha.entities[0]], subjects: [] }] });
  assert.deepEqual((await request("e")).body.user.entities[0].modules, ["leave"]);
  await provision(db, { tenants: [{ ...alpha, entities: [{ ...alpha.entities[0], modules: [] }], subjects: [] }] });
  assert.deepEqual((await request("e")).body.workspace, { apps: [], inbox: [] });
  await assert.rejects(provision(db, { tenants: [{ ...beta, entities: [{ ...beta.entities[0], modules: ["unknown"] }], subjects: [] }] }), /workspace module/i);

  await assert.rejects(provision(db, { tenants: [{ ...beta, entities: [], subjects: [
    subject("self", "Invalid cross-tenant binding", [{ entityId: "shared", role: "employee", employeeId: personA.id }]),
  ] }] }), /existing staff ID/);
  await provision(db, { tenants: [{ ...alpha, entities: [], subjects: [{ ...alpha.subjects[1], enabled: false }] }] });
  assert.equal((await request("c")).status, 403);
  assert.ok(await db.get("SELECT id FROM tickyone_audit WHERE tenant_id='alpha' AND action='release'"));
});

test("module administration is company-scoped, audited, and revision-checked", async () => {
  const db = await database();
  const settings = subject("settings", "Module manager", grants("module-admin", "shared"));
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("f"))]: claims("settings-alpha", "settings", "module-admin"),
    [digest(key("0"))]: claims("settings-beta", "settings", "module-admin"),
    [digest(key("a"))]: claims("settings-alpha", "operator", "hr"),
  });
  const group = { ...alpha, id: "settings-alpha", subjects: [settings, alpha.subjects[0]] };
  await provision(db, { tenants: [
    group,
    { ...beta, id: "settings-beta", subjects: [{ ...settings, name: "Second tenant manager" }] },
  ] });
  const hired = await action("a", { shared: 0 }, "staff", employee("Shared Company", "Sample employee"));
  assert.equal(hired.status, 200);
  const person = hired.body.data.staff[0];
  const initial = (await request("f")).body;
  assert.deepEqual(initial.user.entities.map(({ id }) => id), ["shared"]);
  assert.deepEqual(initial.workspace, { apps: [], inbox: [] });
  assert.ok(Object.entries(initial.data).every(([type, rows]) => type === "companies" || rows.length === 0));
  const original = initial.user.entities[0].modules;
  assert.ok(original.includes("people"));
  const { revision } = initial;
  const desired = { entityId: "shared", modules: ["people", "payroll"] };
  assert.equal((await action("f", revision, "set-modules", { ...desired, entityId: "retail" })).status, 403);
  assert.equal((await action("f", revision, "set-modules", { ...desired, modules: ["people", "people"] })).status, 400);
  assert.equal((await action("a", revision, "set-modules", desired)).status, 403);
  assert.equal((await action("f", revision, "staff", employee("Shared Company", "Blocked"))).status, 403);
  const changes = await Promise.all([action("f", revision, "set-modules", desired),
    action("f", revision, "set-modules", { ...desired, modules: ["attendance"] })]);
  assert.deepEqual(changes.map(({ status }) => status).sort(), [200, 409]);
  const current = (await request("f")).body;
  assert.equal(current.revision.shared, revision.shared + 1);
  const { modules, latestChange } = current.user.entities[0];
  assert.equal(latestChange.actor, "Module manager");
  const [change] = await db.all("SELECT * FROM tickyone_module_change WHERE tenant_id='settings-alpha' AND entity_id='shared'");
  assert.deepEqual([change.subject_id, JSON.parse(change.before_modules), JSON.parse(change.after_modules)],
    ["settings", original, modules]);
  assert.equal((await action("f", current.revision, "set-modules", { ...desired, modules: [...modules].reverse() }))
    .body.revision.shared, current.revision.shared);
  assert.equal((await db.all("SELECT * FROM tickyone_module_change")).length, 1);

  const disabled = await action("f", current.revision, "set-modules", { ...desired, modules: [] });
  assert.equal(disabled.status, 200);
  assert.equal((await request("a")).body.data.staff.length, 0);
  assert.equal((await action("a", disabled.body.revision, "activate", { company: "Shared Company", id: person.id })).status, 403);
  const restored = await action("f", disabled.body.revision, "set-modules", desired);
  assert.equal(restored.status, 200);
  const hr = (await request("a")).body;
  assert.equal(hr.revision.shared, restored.body.revision.shared);
  assert.equal(hr.data.staff[0].id, person.id);
  assert.equal((await action("a", revision, "staff", { ...employee("Shared Company", "Stale"), code: "OTHER" })).status, 409);
  const otherTenant = (await request("0")).body;
  assert.equal(otherTenant.user.entities[0].latestChange, null);
  assert.ok(otherTenant.user.entities[0].modules.includes("attendance"));

  await provision(db, { tenants: [{ ...group, entities: [], subjects: [{ ...settings, grants: [] }] }] });
  assert.equal((await request("f")).status, 403);
  assert.equal((await request("0")).status, 200);
});

test("decision alerts require company scope and opt-in, and simulations recheck eligibility", { skip: postgres && "SQLite notification simulator" }, async () => {
  const db = await database();
  const group = {
    id: "notify", name: "Notification sample group", entities: [entity("shared", "Shared Company"), entity("other", "Other Company")],
    subjects: [
      subject("settings", "Sample settings", grants("module-admin", "shared")),
      subject("operator", "Sample HR", grants("hr", "shared")),
      subject("review", "Sample reviewer", grants("reviewer", "shared")),
    ],
  };
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims("notify", "operator", "hr"),
    [digest(key("c"))]: claims("notify", "review", "reviewer"),
    [digest(key("e"))]: claims("notify", "employee", "employee"),
    [digest(key("f"))]: claims("notify", "settings", "module-admin"),
  });
  await provision(db, { tenants: [group] });
  const company = "Shared Company";
  const hired = await action("a", { shared: 0 }, "staff", employee(company, "Notification sample"));
  const person = hired.body.data.staff[0];
  const active = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Synthetic verification" });
  await provision(db, { tenants: [{ ...group, entities: [], subjects: [
    subject("employee", "Sample employee", [{ role: "employee", entityId: "shared", employeeId: person.id }]),
  ] }] });
  const channels = { entityId: "shared", channels: ["email", "sms"] };
  assert.equal((await action("e", null, "set-notification-preference", channels)).status, 400);
  assert.equal((await action("a", active.body.revision, "set-notification-policy", channels)).status, 403);
  assert.equal((await action("f", active.body.revision, "set-notification-policy", { ...channels, entityId: "other" })).status, 403);
  const configured = await action("f", active.body.revision, "set-notification-policy", channels);
  assert.equal(configured.status, 200);
  assert.deepEqual((await request("e")).body.user.entities[0].notification, { available: ["email", "sms"], selected: [] });
  assert.equal((await action("e", null, "set-notification-preference", { ...channels, subjectId: "operator" })).status, 200);
  assert.deepEqual((await request("a")).body.user.entities[0].notification.selected, []);
  assert.ok((await request("a")).body.data.events.some(({ action }) => action === "notification-channels"));

  const leave = { company, employee: person.id, start: "2026-12-21", end: "2026-12-21", reason: "Sample request" };
  const submitted = await action("e", configured.body.revision, "leave", leave);
  const decision = { company, id: submitted.body.data.leave[0].id };
  await db.exec([`CREATE TEMP TRIGGER fail_notification_enqueue BEFORE INSERT ON tickyone_notification_outbox
    WHEN NEW.tenant_id='notify' BEGIN SELECT RAISE(ABORT, 'simulated storage failure'); END`]);
  assert.equal((await action("c", submitted.body.revision, "approve", decision)).status, 503);
  assert.equal((await request("e")).body.data.leave[0].status, "Pending");
  await db.exec(["DROP TRIGGER fail_notification_enqueue"]);
  const checked = await action("c", submitted.body.revision, "approve", decision);
  assert.equal(checked.status, 200);
  assert.equal((await action("c", submitted.body.revision, "approve", decision)).status, 409);
  assert.equal((await request("c")).body.workspace.inbox.length, 0);
  const recipient = () => request("e").then(({ body }) => body.workspace.inbox[0].deliveries);
  assert.deepEqual(await recipient(), [{ channel: "email", status: "queued" }, { channel: "sms", status: "queued" }]);
  assert.deepEqual(await simulate(db, "settings-beta"), { simulated: 0, suppressed: 0 });
  assert.equal((await action("e", null, "set-notification-preference", { ...channels, channels: ["email"] })).status, 200);
  assert.deepEqual(await simulate(db, "notify"), { simulated: 1, suppressed: 1 });
  assert.deepEqual(await simulate(db, "notify"), { simulated: 0, suppressed: 0 });
  assert.deepEqual(await recipient(), [{ channel: "email", status: "simulated" }, { channel: "sms", status: "suppressed" }]);

  const hrRequest = await action("a", checked.body.revision, "leave", { ...leave, start: "2026-12-22", end: "2026-12-22" });
  const secondId = hrRequest.body.data.leave[0].id;
  assert.equal((await action("c", hrRequest.body.revision, "reject", { company, id: secondId })).status, 200);
  assert.deepEqual((await request("a")).body.workspace.inbox.find(({ record }) => record === secondId).deliveries, []);
  assert.ok((await request("e")).body.workspace.inbox.some(({ record, status }) => record === secondId && status === "Rejected"));
});

test("company branding is scoped, audited, and independent of company record names", async () => {
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("f"))]: claims("brand-alpha", "settings", "module-admin"),
    [digest(key("a"))]: claims("brand-alpha", "operator", "hr"),
    [digest(key("b"))]: claims("brand-beta", "operator", "hr"),
  });
  const db = await database();
  await provision(db, { tenants: [
    { ...alpha, id: "brand-alpha", subjects: [alpha.subjects[0], subject("settings", "Sample admin", grants("module-admin", "shared"))] },
    { ...beta, id: "brand-beta" },
  ] });
  const expectedDefault = { displayName: "", theme: "standard" };
  const settings = (await request("f")).body;
  assert.deepEqual(settings.user.entities[0].branding, expectedDefault);
  const company = "Shared Company";
  const brand = { entityId: "shared", displayName: "  ডেল্টা পিপল  ", theme: "plum" };
  assert.equal((await action("a", settings.revision, "set-branding", brand)).status, 403);
  assert.equal((await action("f", settings.revision, "set-branding", { ...brand, entityId: "retail" })).status, 403);
  for (const fields of [{ theme: "custom.css" }, { displayName: "A".repeat(61) }, { displayName: "Company\u202e" }]) {
    assert.equal((await action("f", settings.revision, "set-branding", { ...brand, ...fields })).status, 400);
  }
  const result = await action("f", settings.revision, "set-branding", brand);
  assert.equal(result.status, 200);
  assert.deepEqual(result.body.user.entities[0].branding, { displayName: "ডেল্টা পিপল", theme: "plum" });
  const read = (await request("a")).body;
  assert.deepEqual(read.user.entities.find(({ id }) => id === "retail").branding, expectedDefault);
  assert.deepEqual((await request("b")).body.user.entities[0].branding, expectedDefault);
  assert.equal(read.data.companies.find(({ id }) => id === "shared").company, company);
  assert.equal(read.data.events.filter(({ action }) => action === "company-branding").length, 1);
  assert.equal((await action("f", settings.revision, "set-branding", brand)).status, 409);
  assert.deepEqual((await action("f", result.body.revision, "set-branding", brand)).body.revision, result.body.revision);
  assert.equal((await action("a", read.revision, "staff", employee("ডেল্টা পিপল", "Blocked"))).status, 403);
  const staff = await action("a", read.revision, "staff", employee(company, "Sample staff"));
  assert.equal(staff.body.data.staff[0].company, company);
  const reset = await action("f", staff.body.revision, "set-branding", { entityId: "shared", ...expectedDefault });
  assert.deepEqual(reset.body.user.entities[0].branding, expectedDefault);
});

test("approval assignments restrict inbox and writes and never override maker-checker", async () => {
  const group = {
    ...alpha, id: "route-alpha", subjects: [
      subject("settings", "Sample admin", grants("module-admin", "shared")),
      subject("operator", "Same name", [...grants("hr", "shared"), ...grants("reviewer", "shared")]),
      subject("review-a", "Same name", grants("reviewer", "shared", "retail")),
      subject("review-b", "Reviewer B", grants("reviewer", "shared")),
      subject("other", "Retail reviewer", grants("reviewer", "retail")),
    ],
  };
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(group.id, "operator", "hr"),
    [digest(key("b"))]: claims(group.id, "operator", "reviewer"),
    [digest(key("c"))]: claims(group.id, "review-a", "reviewer"),
    [digest(key("d"))]: claims(group.id, "review-b", "reviewer"),
    [digest(key("f"))]: claims(group.id, "settings", "module-admin"),
    [digest(key("0"))]: claims("route-beta", "review-b", "reviewer"),
  });
  const db = await database();
  await provision(db, { tenants: [group, { ...beta, id: "route-beta",
    subjects: [subject("review-b", "Other tenant reviewer", grants("reviewer", "shared"))] }] });
  const company = "Shared Company";
  const hired = await action("a", { shared: 0 }, "staff", employee(company, "Sample employee"));
  const person = hired.body.data.staff[0];
  const activated = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Fictional" });
  const requested = await action("a", activated.body.revision, "leave", {
    company, employee: person.id, start: "2026-12-21", end: "2026-12-21", reason: "Sample leave",
  });
  const decision = { company, id: requested.body.data.leave[0].id };
  const initial = (await request("f")).body;
  assert.deepEqual(initial.user.entities[0].approvalRoutes, {});
  assert.deepEqual(initial.user.entities[0].reviewers.map(({ id }) => id).sort(), ["operator", "review-a", "review-b"]);
  assert.equal((await request("c")).body.workspace.inbox.length, 1);
  assert.equal((await request("d")).body.workspace.inbox.length, 1);
  const policy = (revision, routes, entityId = "shared", role = "f") =>
    action(role, revision, "set-approval-routes", { entityId, routes });
  assert.equal((await policy(initial.revision, { leave: "other" })).status, 400);
  assert.equal((await policy(initial.revision, { recruitment: "review-a" })).status, 400);
  assert.equal((await policy(initial.revision, {}, "retail")).status, 403);
  assert.equal((await policy(initial.revision, { leave: "review-a" }, "shared", "a")).status, 403);
  const maker = await policy(initial.revision, { leave: "operator" });
  assert.equal(maker.status, 200);
  assert.equal((await request("b")).body.workspace.inbox.length, 0);
  assert.equal((await action("b", maker.body.revision, "approve", decision)).status, 400);
  assert.equal((await action("c", maker.body.revision, "approve", decision)).status, 403);
  const routes = { leave: "review-a", payroll: "review-b", exits: "review-a" };
  const assigned = await policy(maker.body.revision, routes);
  assert.equal(assigned.status, 200);
  assert.equal((await policy(maker.body.revision, routes)).status, 409);
  assert.deepEqual((await policy(assigned.body.revision, routes)).body.revision, assigned.body.revision);
  assert.equal((await request("c")).body.workspace.inbox[0].record, decision.id);
  assert.equal((await request("d")).body.workspace.inbox.length, 0);
  assert.equal((await request("0")).body.workspace.inbox.length, 0);
  const review = (await request("c")).body.user.entities;
  assert.deepEqual(review.find(({ id }) => id === "shared").reviewWorkflows, ["leave", "exits"]);
  assert.deepEqual(review.find(({ id }) => id === "retail").reviewWorkflows, ["leave", "payroll", "exits"]);
  const approved = await action("c", assigned.body.revision, "approve", decision);
  assert.equal(approved.status, 200);
  assert.equal((await request("a")).body.workspace.inbox[0].status, "Approved");

  const pay = await action("a", approved.body.revision, "pay", {
    company, employee: person.id, month: "2026-10", tax: 0, deductions: 0, benefits: 0,
  });
  const release = { company, id: pay.body.data.pay[0].id };
  assert.equal((await action("c", pay.body.revision, "release", release)).status, 403);
  await provision(db, { tenants: [{ ...group, entities: [], subjects: [{ ...group.subjects[3], enabled: false }] }] });
  assert.equal((await request("d")).status, 403);
  assert.deepEqual((await request("f")).body.user.entities[0].approvalRoutes, routes);
  assert.equal((await action("c", pay.body.revision, "release", release)).status, 403);
  const repaired = await policy(pay.body.revision, { ...routes, payroll: "" });
  const released = await action("c", repaired.body.revision, "release", release);
  assert.equal(released.status, 200);
  const leaving = await action("a", released.body.revision, "exit", {
    company, employee: person.id, end: "2026-12-31", clearance: "Sample clearance", settlement: 0,
  });
  const settle = { company, id: leaving.body.data.exit[0].id };
  assert.equal((await action("b", leaving.body.revision, "settle", settle)).status, 403);
  const settled = await action("c", leaving.body.revision, "settle", settle);
  assert.equal(settled.status, 200);
  assert.equal(settled.body.data.exit[0].status, "Settled");
  assert.equal(settled.body.data.events.filter(({ action }) => action === "approval-routing").length, 3);
});

test("two-stage approvals hand work to the final reviewer without applying effects early", { skip: postgres && "SQLite notification simulator" }, async () => {
  const tenant = "two-stage";
  const company = "Shared Company";
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review-a", "reviewer"),
    [digest(key("d"))]: claims(tenant, "review-b", "reviewer"),
    [digest(key("e"))]: claims(tenant, "review-c", "reviewer"),
    [digest(key("0"))]: claims(tenant, "escalation", "reviewer"),
    [digest(key("f"))]: claims(tenant, "settings", "module-admin"),
  });
  await provision(db, { tenants: [{
    id: tenant, name: "Sample two-stage group", entities: [entity("shared", company)],
    subjects: [
      subject("operator", "Sample operator", grants("hr", "shared")),
      subject("settings", "Sample settings", grants("module-admin", "shared")),
      subject("review-a", "First reviewer", grants("reviewer", "shared")),
      subject("review-b", "Final reviewer", grants("reviewer", "shared")),
      subject("review-c", "Alternate reviewer", grants("reviewer", "shared")),
      subject("escalation", "Escalation reviewer", grants("reviewer", "shared")),
    ],
  }] });
  const policy = (revision, routes, finalRoutes) =>
    action("f", revision, "set-approval-routes", { entityId: "shared", routes, finalRoutes });
  assert.equal((await policy({ shared: 0 }, {}, { leave: "review-b" })).status, 400);
  assert.equal((await policy({ shared: 0 }, { leave: "review-a" }, { leave: "review-a" })).status, 400);
  const routes = { leave: "review-a", payroll: "review-a", exits: "review-a" };
  const finalRoutes = { leave: "review-b", payroll: "review-b", exits: "review-b" };
  const configured = await policy({ shared: 0 }, routes, finalRoutes);
  assert.deepEqual(configured.body.user.entities[0].finalApprovalRoutes, finalRoutes);
  const setHours = (revision, hours, letter = "f", entityId = "shared") =>
    action(letter, revision, "set-approval-deadlines", { entityId, hours });
  const hourLimits = { leave: 24, payroll: 12, exits: 8 };
  assert.equal((await setHours(configured.body.revision, { leave: 0.5 })).status, 400);
  assert.equal((await setHours(configured.body.revision, { leave: 721 })).status, 400);
  assert.equal((await setHours(configured.body.revision, { leave: "24" })).status, 400);
  assert.equal((await setHours(configured.body.revision, hourLimits, "a")).status, 403);
  assert.equal((await setHours(configured.body.revision, hourLimits, "f", "other")).status, 403);
  const deadlinePolicy = await setHours(configured.body.revision, hourLimits);
  assert.deepEqual(deadlinePolicy.body.user.entities[0].approvalHours, hourLimits);
  assert.equal((await setHours(configured.body.revision, hourLimits)).status, 409);
  assert.deepEqual((await setHours(deadlinePolicy.body.revision, hourLimits)).body.revision, deadlinePolicy.body.revision);
  const escalate = (revision, reviewerId, entityId = "shared", account = "f") =>
    action(account, revision, "set-approval-escalation", { entityId, reviewerId });
  assert.equal(deadlinePolicy.body.user.entities[0].escalationReviewer, "");
  assert.equal((await escalate(deadlinePolicy.body.revision, "operator")).status, 400);
  assert.equal((await escalate(deadlinePolicy.body.revision, "escalation", "other")).status, 403);
  assert.equal((await escalate(deadlinePolicy.body.revision, "escalation", "shared", "a")).status, 403);
  const escalatedPolicy = await escalate(deadlinePolicy.body.revision, "escalation");
  assert.equal(escalatedPolicy.body.user.entities[0].escalationReviewer, "escalation");
  assert.equal((await escalate(deadlinePolicy.body.revision, "escalation")).status, 409);
  assert.deepEqual((await escalate(escalatedPolicy.body.revision, "escalation")).body.revision, escalatedPolicy.body.revision);
  const channels = { entityId: "shared", channels: ["email"] };
  const both = { ...channels, channels: ["email", "sms"] };
  const notifications = await action("f", escalatedPolicy.body.revision, "set-notification-policy", both);
  assert.equal((await action("a", null, "set-notification-preference", channels)).status, 200);
  const hired = await action("a", notifications.body.revision, "staff", employee(company, "Fictional employee"));
  const person = hired.body.data.staff[0];
  const active = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Fictional verification" });
  const submitted = await action("a", active.body.revision, "leave", {
    company, employee: person.id, start: "2026-12-10", end: "2026-12-10", reason: "Sample leave",
  });
  const decision = { company, id: submitted.body.data.leave[0].id, firstReview: false };
  const submittedAt = submitted.body.data.leave[0].submittedAt;
  const originalTask = (await request("c")).body.workspace.inbox[0];
  assert.equal(Date.parse(originalTask.dueAt), Date.parse(submittedAt) + 24 * 3600000);
  assert.equal(originalTask.overdue, false);
  assert.deepEqual((await request("0")).body.workspace.inbox, []);
  const legacyOrigin = "2026-01-02T10:00:00.000Z";
  await db.tx(async (tx) => {
    const saved = await tx.get("SELECT content FROM tickyone_company_workspace WHERE tenant_id=? AND entity_id='shared'", [tenant]);
    const snapshot = JSON.parse(saved.content);
    delete snapshot.leave[0].submittedAt;
    await tx.run("UPDATE tickyone_company_workspace SET content=? WHERE tenant_id=? AND entity_id='shared'",
      [JSON.stringify(snapshot), tenant]);
    await tx.run("UPDATE tickyone_audit SET at=? WHERE tenant_id=? AND entity_id='shared' AND action='leave' AND record_id=?",
      [legacyOrigin, tenant, decision.id]);
  });
  const olderTask = (await request("c")).body.workspace.inbox[0];
  assert.equal(olderTask.dueAt, "2026-01-03T10:00:00.000Z");
  assert.equal(olderTask.overdue, true);
  assert.equal(olderTask.escalation, undefined);
  assert.equal(await queueEscalations(db, tenant), 0);
  assert.equal((await action("0", null, "set-notification-preference", both)).status, 200);
  assert.equal(await queueEscalations(db, "route-beta"), 0);
  assert.deepEqual(await runCycle(db, tenant, { queueOnly: true }), { queuedEscalations: 2 });
  assert.equal(await queueEscalations(db, tenant), 0);
  const [firstAlert] = (await request("0")).body.workspace.inbox;
  assert.deepEqual([firstAlert.escalation, firstAlert.stage, firstAlert.record, firstAlert.overdue, firstAlert.actions],
    [true, "first", decision.id, true, []]);
  assert.equal(firstAlert.dueAt, olderTask.dueAt);
  assert.deepEqual(firstAlert.deliveries, [{ channel: "email", status: "queued" }, { channel: "sms", status: "queued" }]);
  assert.equal((await action("0", null, "set-notification-preference", channels)).status, 200);
  await db.exec([`CREATE TEMP TRIGGER force_worker_failure BEFORE UPDATE ON tickyone_notification_outbox
    WHEN NEW.tenant_id='two-stage' BEGIN SELECT RAISE(ABORT, 'synthetic job failure'); END`]);
  await assert.rejects(runCycle(db, tenant), /synthetic job failure/);
  assert.equal((await request("0")).body.workspace.inbox[0].deliveries[0].status, "queued");
  await db.exec(["DROP TRIGGER force_worker_failure"]);
  assert.deepEqual(await runCycle(db, tenant), { queuedEscalations: 0, simulated: 1, suppressed: 1 });
  const runs = await recentRuns(db, tenant);
  assert.equal(runs.length, 3);
  assert.ok(runs.some(({ status, simulated, suppressed }) => status === "completed" && simulated === 1 && suppressed === 1));
  assert.ok(runs.some(({ status, mode }) => status === "failed" && mode === "simulate"));
  assert.deepEqual(await recentRuns(db, "route-beta"), []);
  const summary = (await request("f")).body.user.entities[0].deliverySummary;
  assert.deepEqual(summary.map(({ kind, channel, status, count }) => [kind, channel, status, count]), [
    ["escalation", "email", "simulated", 1], ["escalation", "sms", "suppressed", 1],
  ]);
  assert.equal((await request("0")).body.user.entities[0].deliverySummary, undefined);
  assert.deepEqual((await request("0")).body.workspace.inbox[0].deliveries,
    [{ channel: "email", status: "simulated" }, { channel: "sms", status: "suppressed" }]);
  assert.equal((await request("0")).body.data.leave[0].reviewAllowed, false);
  assert.deepEqual((await request("a")).body.workspace.inbox, []);
  const dismissal = { id: firstAlert.id, company };
  assert.equal((await action("d", null, "inbox-read", dismissal)).status, 404);
  assert.equal((await action("0", submitted.body.revision, "approve", decision)).status, 403);
  assert.equal((await action("0", null, "inbox-read", dismissal)).body.workspace.inbox[0].read, true);
  assert.equal((await request("0")).body.workspace.inbox[0].read, true);
  await provision(db, { tenants: [{ id: tenant, name: "Sample two-stage group", entities: [], subjects: [
    subject("escalation", "Escalation reviewer", [], false),
  ] }] });
  assert.equal((await request("0")).status, 403);
  assert.equal((await action("0", null, "inbox-read", dismissal)).status, 403);
  await provision(db, { tenants: [{ id: tenant, name: "Sample two-stage group", entities: [], subjects: [
    subject("escalation", "Escalation reviewer", grants("reviewer", "shared")),
  ] }] });
  assert.equal((await request("d")).body.workspace.inbox.length, 0);
  assert.equal((await action("d", submitted.body.revision, "approve", decision)).status, 403);
  const preliminary = await action("c", submitted.body.revision, "approve", decision);
  assert.equal(preliminary.body.data.leave[0].status, "Pending");
  assert.equal(preliminary.body.data.leave[0].firstApproval.reviewerId, "review-a");
  assert.equal(preliminary.body.workspace.inbox.length, 0);
  assert.equal((await request("a")).body.workspace.inbox.length, 0);
  const finalTask = (await request("d")).body.workspace.inbox[0];
  assert.equal(finalTask.stage, "final");
  assert.equal(finalTask.overdue, false);
  assert.equal(Date.parse(finalTask.dueAt), Date.parse(preliminary.body.data.leave[0].firstApproval.at) + 24 * 3600000);
  assert.deepEqual((await request("0")).body.workspace.inbox, []);
  assert.equal((await action("0", null, "inbox-read", dismissal)).status, 404);
  assert.equal((await request("d")).body.data.leave[0].reviewAllowed, true);
  assert.equal((await action("c", preliminary.body.revision, "approve", decision)).status, 403);
  assert.equal((await action("d", submitted.body.revision, "approve", decision)).status, 409);
  const reassigned = await policy(preliminary.body.revision, routes, { ...finalRoutes, leave: "review-c" });
  assert.equal((await request("d")).body.workspace.inbox.length, 0);
  assert.equal((await request("e")).body.workspace.inbox[0].stage, "final");
  await db.tx(async (tx) => {
    const saved = await tx.get("SELECT content FROM tickyone_company_workspace WHERE tenant_id=? AND entity_id='shared'", [tenant]);
    const snapshot = JSON.parse(saved.content);
    snapshot.leave[0].firstApproval.at = legacyOrigin;
    await tx.run("UPDATE tickyone_company_workspace SET content=? WHERE tenant_id=? AND entity_id='shared'",
      [JSON.stringify(snapshot), tenant]);
  });
  const [finalAlert] = (await request("0")).body.workspace.inbox;
  assert.equal(finalAlert.stage, "final");
  assert.equal(finalAlert.read, false);
  assert.notEqual(finalAlert.id, firstAlert.id);
  assert.equal(await queueEscalations(db, tenant), 1);
  const approved = await action("e", reassigned.body.revision, "approve", decision);
  assert.equal(approved.body.data.leave[0].status, "Approved");
  assert.equal(approved.body.data.leave[0].reviewerId, "review-c");
  assert.deepEqual((await request("0")).body.workspace.inbox, []);
  const [notice] = (await request("a")).body.workspace.inbox;
  assert.deepEqual(notice.deliveries, [{ channel: "email", status: "queued" }]);
  assert.equal(notice.dueAt, undefined);
  assert.deepEqual(await simulate(db, tenant), { simulated: 1, suppressed: 1 });

  const payroll = await action("a", approved.body.revision, "pay", {
    company, employee: person.id, month: "2026-10", tax: 0, benefits: 0, deductions: 0,
  });
  const release = { company, id: payroll.body.data.pay[0].id };
  assert.equal(Date.parse((await request("c")).body.workspace.inbox[0].dueAt),
    Date.parse(payroll.body.data.pay[0].submittedAt) + 12 * 3600000);
  const checkedPay = await action("c", payroll.body.revision, "release", release);
  assert.equal(checkedPay.body.data.pay[0].status, "Pending");
  const released = await action("d", checkedPay.body.revision, "release", release);
  assert.equal(released.body.data.pay[0].status, "Released");

  const exit = await action("a", released.body.revision, "exit", {
    company, employee: person.id, end: "2026-12-31", clearance: "Sample clearance", settlement: 0,
  });
  const settle = { company, id: exit.body.data.exit[0].id };
  assert.equal(Date.parse((await request("c")).body.workspace.inbox[0].dueAt),
    Date.parse(exit.body.data.exit[0].submittedAt) + 8 * 3600000);
  const disabledDeadline = await setHours(exit.body.revision, { ...hourLimits, exits: 0 });
  assert.equal((await request("c")).body.workspace.inbox[0].dueAt, undefined);
  const checkedExit = await action("c", disabledDeadline.body.revision, "settle", settle);
  assert.equal(checkedExit.body.data.staff[0].status, "Clearing");
  const settled = await action("d", checkedExit.body.revision, "settle", settle);
  assert.equal(settled.body.data.staff[0].status, "Separated");
  assert.equal(settled.body.data.events.filter(({ action }) => action === "approval-first").length, 3);
  assert.equal(settled.body.data.events.filter(({ action }) => action === "approval-deadline").length, 2);
  assert.equal(settled.body.data.events.filter(({ action }) => action === "approval-escalation").length, 1);
  const off = await escalate(settled.body.revision, "");
  assert.equal(off.body.user.entities[0].escalationReviewer, "");
  const reset = await policy(off.body.revision, {}, {});
  assert.deepEqual(reset.body.user.entities[0].finalApprovalRoutes, {});
});

test("audit history paginates authorized companies and CSV protects spreadsheet cells", async () => {
  const tenant = "audit-group";
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("audit-separate", "operator", "hr"),
    [digest(key("e"))]: claims(tenant, "employee", "employee"),
    [digest(key("f"))]: claims(tenant, "settings", "module-admin"),
  });
  await provision(db, { tenants: [
    { ...alpha, id: tenant, subjects: [
      subject("operator", "Sample operator", grants("hr", "shared", "retail")),
      subject("settings", "Sample admin", grants("module-admin", "shared")),
    ] },
    { ...beta, id: "audit-separate" },
  ] });
  const hired = await action("a", { shared: 0 }, "staff", employee("Shared Company", "Fictional audit employee"));
  await provision(db, { tenants: [{ id: tenant, name: alpha.name, entities: [],
    subjects: [subject("employee", "Fictional employee", [{ role: "employee", entityId: "shared", employeeId: hired.body.data.staff[0].id }])] }] });
  const configured = await action("f", hired.body.revision, "set-modules", { entityId: "shared", modules: ["people", "audit"] });
  assert.equal(configured.status, 200);
  const happenedAt = "2026-12-02T18:00:00.000Z";
  await db.tx(async (tx) => {
    for (let number = 0; number < 81; number++) {
      const entityId = number < 41 ? "shared" : number < 75 ? "retail" : "hidden";
      const id = "00000000-0000-4000-8000-" + number.toString().padStart(12, "0");
      await tx.run(`INSERT INTO tickyone_audit
        (tenant_id,entity_id,id,subject_id,actor,action,record_id,at) VALUES (?,?,?,?,?,?,?,?)`,
      [tenant, entityId, id, "operator", "Sample actor", "approve", "Fictional record", happenedAt]);
    }
  });

  const list = (account, filters) => request(account, { action: "list-audit", values: filters });
  const dates = { from: "2026-12-03", through: "2026-12-03" };
  assert.equal((await list("e", dates)).status, 403);
  assert.equal((await list("a", { ...dates, entityId: "hidden" })).status, 403);
  assert.equal((await list("f", { category: "activity" })).status, 403);
  assert.equal((await list("a", { from: "2026-02-30" })).status, 400);
  assert.equal((await list("a", { from: "2026-12-03", through: "2026-12-02" })).status, 400);
  assert.equal((await list("a", { cursor: { id: "x", at: happenedAt, entityId: "shared" } })).status, 400);
  const [{ body: first }, { body: administrator }, { body: otherTenant }] = await Promise.all([
    list("a", { ...dates, category: "activity" }), list("f"), list("b", dates),
  ]);
  assert.equal(first.entries.length, 40);
  assert.ok(first.next);
  const { body: rest } = await list("a", { ...dates, category: "activity", cursor: first.next });
  assert.equal(rest.entries.length, 35);
  assert.equal(rest.next, null);
  const all = [...first.entries, ...rest.entries];
  assert.equal(new Set(all.map(({ id }) => id)).size, 75);
  assert.deepEqual([...new Set(all.map(({ entityId }) => entityId))].sort(), ["retail", "shared"]);
  assert.deepEqual(otherTenant, { entries: [], next: null });
  assert.equal(administrator.entries.length, 1);
  assert.equal(administrator.entries[0].action, "module-selection");
  assert.deepEqual(administrator.entries[0].afterModules, ["people", "audit"]);
  assert.equal((await list("a", { ...dates, category: "activity", through: "2026-12-04", from: "2026-12-04" })).body.entries.length, 0);
  const off = await action("f", configured.body.revision, "set-modules", { entityId: "shared", modules: ["people"] });
  assert.equal(off.status, 200);
  assert.equal((await list("a", { entityId: "shared" })).status, 403);
  assert.equal((await list("f", { entityId: "shared" })).body.entries.length, 2);
  const csv = auditCsv([{ at: happenedAt, actor: " =1+1", company: 'Sample, "quoted"', record: "\t123" }]);
  assert.match(csv, /"Sample, ""quoted""","' =1\+1"/);
  assert.match(csv, /"'\t123"/);
});

test("tenant administration creates an isolated company, site, and department without workforce access", async () => {
  const tenant = "org-alpha";
  const admin = subject("administrator", "Sample organization administrator", [{ role: "tenant-admin" }]);
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("org-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "operator", "module-admin"),
    [digest(key("f"))]: claims(tenant, "administrator", "tenant-admin"),
  });
  const first = { id: tenant, name: "Sample organization", entities: [], subjects: [admin] };
  await provision(db, { tenants: [
    first, { ...beta, id: "org-beta", entities: [entity("external", "Shared Company")],
      subjects: [subject("operator", "Other group operator", grants("hr", "external"))] },
  ] });
  const initial = (await request("f")).body;
  assert.deepEqual(initial.user.entities, []);
  assert.equal((await action("f", initial.revision, "staff", {})).status, 403);
  const company = "Shared Company";
  const created = await action("f", initial.revision, "create-entity", { name: "  " + company + "  " });
  assert.equal(created.status, 200);
  const [one] = created.body.user.entities;
  assert.equal(one.name, company);
  assert.equal((await action("f", initial.revision, "create-entity", { name: "Stale" })).status, 409);
  assert.equal((await action("f", created.body.revision, "create-entity", { name: company })).status, 409);
  assert.equal((await action("f", created.body.revision, "create-site", { entityId: "external", name: "Cross-tenant" })).status, 404);
  const site = await action("f", created.body.revision, "create-site", { entityId: one.id, name: "Head Office" });
  assert.equal(site.status, 200);
  const [head] = site.body.user.entities[0].sites;
  const department = await action("f", site.body.revision, "create-department", {
    entityId: one.id, siteId: head.id, name: "Operations",
  });
  assert.equal(department.status, 200);
  assert.equal(department.body.user.entities[0].sites[0].departments[0].name, "Operations");
  assert.equal((await action("f", department.body.revision, "create-department", {
    entityId: one.id, siteId: "hq", name: "Foreign site",
  })).status, 404);
  assert.equal((await request("a")).status, 403);
  await provision(db, { tenants: [{ ...first, subjects: [subject("operator", "Scoped operator",
    [...grants("hr", one.id), ...grants("module-admin", one.id)])] }] });
  const adminView = (await request("f")).body;
  assert.equal((await action("f", department.body.revision, "create-entity", { name: "Stale after provisioning" })).status, 409);
  assert.equal((await action("c", adminView.revision, "create-entity", { name: "Unpermitted" })).status, 403);
  const hr = (await request("a")).body;
  const hired = await action("a", hr.revision, "staff", employee(company, "Synthetic locally hired"));
  assert.equal(hired.status, 200);
  assert.deepEqual((await request("f")).body.data.staff, []);
  assert.deepEqual((await request("b")).body.data.staff, []);
  const { body: audit } = await request("c", { action: "list-audit", values: { category: "configuration" } });
  assert.deepEqual(audit.entries.map(({ action }) => action).sort(), ["organization-company", "organization-department", "organization-site"]);
  await provision(db, { tenants: [{ ...first, subjects: [{ ...admin, grants: [] }] }] });
  assert.equal((await request("f")).status, 403);
});

test("tenant administrators provision and revoke scoped company roles while protecting bootstrap administrators", async () => {
  const tenant = "member-alpha";
  const db = await database();
  const keys = {
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("member-beta", "settings", "tenant-admin"),
    [digest(key("f"))]: claims(tenant, "settings", "tenant-admin"),
  };
  process.env.HR_TENANT_ACCESS = JSON.stringify(keys);
  const administrator = subject("settings", "Bootstrap admin", [{ role: "tenant-admin" }]);
  await provision(db, { tenants: [
    { ...alpha, id: tenant, subjects: [...alpha.subjects, administrator] },
    { ...beta, id: "member-beta", subjects: [administrator, subject("foreign", "Foreign member", grants("reviewer", "shared"))] },
  ] });
  const list = (account, values = {}) => request(account, { action: "list-access", values });
  assert.equal((await list("a")).status, 403);
  const initial = (await request("f")).body;
  const created = await action("f", initial.revision, "create-user", { name: "Sample Staff Access" });
  assert.equal(created.status, 200);
  const listing = (await list("f", { query: "STAFF" })).body;
  assert.equal(listing.people.length, 1);
  const [member] = listing.people;
  assert.deepEqual([member.enabled, member.administrator, member.grants], [true, false, []]);
  assert.deepEqual((await list("b", { query: "Staff Access" })).body.people, []);
  assert.equal((await action("f", created.body.revision, "set-user-state", { subjectId: "settings", enabled: false })).status, 403);
  assert.equal((await action("f", created.body.revision, "set-user-state", { subjectId: "foreign", enabled: false })).status, 404);
  const grant = (revision, values) => action("f", revision, "set-company-grants", {
    subjectId: member.id, entityId: "shared", ...values,
  });
  assert.equal((await grant(created.body.revision, { roles: ["tenant-admin"] })).status, 400);
  assert.equal((await grant(created.body.revision, { roles: ["employee"], employeeCode: "NOT-THERE" })).status, 400);
  const hr = (await request("a")).body;
  const hired = await action("a", hr.revision, "staff", employee("Shared Company", "Fictional linked staff"));
  assert.equal(hired.status, 200);
  const first = await grant(created.body.revision, { roles: ["reviewer"], entityId: "retail" });
  assert.equal(first.status, 200);
  const assigned = await grant(first.body.revision, { roles: ["employee", "module-admin"], employeeCode: " sample-01 " });
  assert.equal(assigned.status, 200);
  assert.deepEqual((await list("f", { query: "Staff Access" })).body.people[0].grants, [
    { entityId: "retail", role: "reviewer" }, { entityId: "shared", role: "employee" }, { entityId: "shared", role: "module-admin" },
  ]);
  assert.equal((await grant(first.body.revision, { roles: [] })).status, 409);
  const unchanged = await grant(assigned.body.revision, { roles: ["module-admin", "employee"] });
  assert.deepEqual(unchanged.body.revision, assigned.body.revision);
  keys[digest(key("e"))] = claims(tenant, member.id, "employee");
  process.env.HR_TENANT_ACCESS = JSON.stringify(keys);
  assert.deepEqual((await request("e")).body.data.staff.map(({ name }) => name), ["Fictional linked staff"]);
  const disabled = await action("f", assigned.body.revision, "set-user-state", { subjectId: member.id, enabled: false });
  assert.equal(disabled.status, 200);
  assert.equal((await request("e")).status, 403);
  const enabled = await action("f", disabled.body.revision, "set-user-state", { subjectId: member.id, enabled: true });
  assert.equal(enabled.status, 200);
  assert.equal((await request("e")).status, 200);
  assert.equal((await list("f")).body.recent.filter(({ action }) => action === "company-grants").length, 2);
  assert.deepEqual((await list("b")).body.recent, []);
});

test("issued keys expire, rotate, stay tenant-scoped, and never appear in lists", async () => {
  const tenant = "key-alpha";
  const db = await database();
  const administrator = subject("settings", "Synthetic admin", [{ role: "tenant-admin" }]);
  const operator = subject("operator", "Synthetic operator", grants("hr", "shared"));
  const group = { ...beta, id: tenant, subjects: [administrator, operator] };
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("f"))]: claims(tenant, "settings", "tenant-admin"),
    [digest(key("b"))]: claims("key-beta", "settings", "tenant-admin"),
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
  });
  await provision(db, { tenants: [group, { ...group, id: "key-beta" }] });
  const call = (authorization) => handle({
    method: "POST", headers: { authorization: "Bearer " + authorization, "content-type": "application/json" }, body: {},
  });
  const issue = (revision, fields = {}) => action("f", revision, "issue-access-key", { subjectId: "operator", role: "hr", days: 1, ...fields });
  const initial = (await request("f")).body.revision;
  assert.equal((await issue(initial, { days: 31 })).status, 400);
  assert.equal((await issue(initial, { role: "reviewer" })).status, 400);
  assert.equal((await issue(initial, { subjectId: "settings" })).status, 403);
  const issued = await issue(initial);
  assert.equal(issued.status, 200);
  const first = issued.body.issuedCredential;
  assert.equal(issued.headers["Cache-Control"], "no-store");
  assert.match(first.key, /^tky_[0-9a-f]{64}$/);
  assert.equal((await call(first.key)).body.user.tenant.id, tenant);
  const stored = await db.get("SELECT digest FROM tickyone_access_key WHERE tenant_id=? AND id=?", [tenant, first.id]);
  assert.equal(stored.digest, digest("Bearer " + first.key));
  const listed = (await request("f", { action: "list-access", values: { query: "operator" } })).body;
  assert.deepEqual(listed.people[0].activeKeys, [{ id: first.id, role: first.role, expiresAt: first.expiresAt }]);
  assert.ok(!JSON.stringify(listed).includes(first.key));
  const otherRevision = (await request("b")).body.revision;
  const wrongTenant = await action("b", otherRevision, "revoke-access-key", { subjectId: "operator", keyId: first.id });
  assert.equal(wrongTenant.status, 404);

  const rotated = await issue(issued.body.revision);
  const second = rotated.body.issuedCredential;
  assert.equal((await call(first.key)).status, 403);
  assert.equal((await call(second.key)).status, 200);
  await db.run("UPDATE tickyone_access_key SET expires_at=? WHERE tenant_id=? AND id=?",
    ["2020-01-01T00:00:00.000Z", tenant, second.id]);
  assert.equal((await call(second.key)).status, 403);
  const third = await issue(rotated.body.revision);
  const revoked = await action("f", third.body.revision, "revoke-access-key", { subjectId: "operator", keyId: third.body.issuedCredential.id });
  assert.equal(revoked.status, 200);
  assert.equal((await call(third.body.issuedCredential.key)).status, 403);

  const fourth = await issue(revoked.body.revision);
  const disabled = await action("f", fourth.body.revision, "set-user-state", { subjectId: "operator", enabled: false });
  assert.equal(disabled.status, 200);
  const enabled = await action("f", disabled.body.revision, "set-user-state", { subjectId: "operator", enabled: true });
  assert.equal(enabled.status, 200);
  assert.equal((await call(fourth.body.issuedCredential.key)).status, 403);
  assert.equal((await request("a")).status, 200);
  const audit = await db.all("SELECT details FROM tickyone_access_event WHERE tenant_id=?", [tenant]);
  assert.ok(!JSON.stringify(audit).includes("tky_"));
});

test("workspace search respects company, role and module scope before ranking results", async () => {
  const tenant = "search-alpha";
  const db = await database();
  const group = { ...alpha, id: tenant };
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("search-beta", "operator", "hr"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "search-beta" }] });
  const search = (account, query, entityId) => request(account, { action: "search-workspace", values: { query, entityId } });
  const company = "Shared Company";
  const hired = await action("a", { shared: 0 }, "staff", employee(company, "তানিয়া রহমান"));
  const person = hired.body.data.staff[0];
  const active = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Synthetic verification" });
  const pay = await action("a", active.body.revision, "pay", {
    company, employee: person.id, month: "2026-11", tax: 0, deductions: 0, benefits: 0,
  });
  await action("a", pay.body.revision, "hire", { company, name: "Fictional Search Candidate", role: "Technician", question: "Internal question phrase" });
  await action("a", { retail: 0 }, "staff", employee("Retail Company", "Retail-only employee"));
  await provision(db, { tenants: [{ ...group, entities: [], subjects: [
    subject("self", "Sample self", [{ role: "employee", entityId: "shared", employeeId: person.id }]),
  ] }] });
  const matching = await search("a", "sample-01 shared");
  assert.equal(matching.body.results[0].title, "তানিয়া রহমান");
  assert.ok(matching.body.results.every(({ company }) => company === "Shared Company"));
  assert.equal((await search("a", "রহমান")).body.results[0].code, "SAMPLE-01");
  assert.deepEqual((await search("b", "রহমান")).body.results, []);
  assert.equal((await search("e", "রহমান")).body.results[0].page, "Self-service");
  assert.deepEqual((await search("e", "2026-11")).body.results, []);
  assert.deepEqual((await search("e", "Retail-only")).body.results, []);
  assert.equal((await search("e", "employee", "retail")).status, 403);
  assert.deepEqual((await search("a", "Internal question phrase")).body.results, []);
  assert.equal((await search("a", "Search Candidate")).body.results[0].page, "Recruitment");
  assert.deepEqual((await search("a", "Search Candidate", "retail")).body.results, []);
  assert.equal((await search("a", "x".repeat(121))).status, 400);
  await provision(db, { tenants: [{ ...group, entities: [{ ...group.entities[0], modules: ["people"] }], subjects: [] }] });
  assert.deepEqual((await search("a", "Search Candidate")).body.results, []);
  assert.deepEqual((await search("a", "2026-11")).body.results, []);
});

test("workplace notices publish, expire and archive within the enabled company", async () => {
  const tenant = "notice-alpha";
  const db = await database();
  const group = { ...alpha, id: tenant, subjects: [
    ...alpha.subjects, subject("settings", "Sample settings", grants("module-admin", "shared")),
  ] };
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("f"))]: claims(tenant, "settings", "module-admin"),
    [digest(key("b"))]: claims("notice-beta", "operator", "hr"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "notice-beta", entities: [{ ...beta.entities[0], modules: ["notices"] }] }] });
  const company = "Shared Company";
  const list = (account, values = {}) => request(account, { action: "list-notices", values });
  const publishedValues = { company, title: "নিরাপত্তা সভা", body: "Bring your ID.\nTraining room.", endsOn: "2099-01-01" };
  assert.equal((await list("a")).status, 403);
  assert.equal((await action("a", { shared: 0 }, "notice-create", publishedValues)).status, 403);
  const enabled = await action("f", { shared: 0 }, "set-modules", { entityId: "shared", modules: ["notices", "audit"] });
  assert.equal(enabled.status, 200);
  const draft = await action("a", enabled.body.revision, "notice-create", publishedValues);
  assert.equal(draft.status, 200);
  const [created] = (await list("a")).body.entries;
  assert.equal(created.status, "draft");
  assert.deepEqual((await list("c")).body.entries, []);
  assert.deepEqual((await list("b")).body.entries, []);
  assert.equal((await list("a", { entityId: "retail" })).status, 403);
  const edit = await action("a", draft.body.revision, "notice-edit", { ...publishedValues, id: created.id, body: "Updated message\nSecond line" });
  assert.equal(edit.status, 200);
  assert.equal((await action("a", draft.body.revision, "notice-publish", { company, id: created.id })).status, 409);
  assert.equal((await action("c", edit.body.revision, "notice-publish", { company, id: created.id })).status, 403);
  assert.equal((await action("b", (await request("b")).body.revision, "notice-publish", { company, id: created.id })).status, 404);
  const published = await action("a", edit.body.revision, "notice-publish", { company, id: created.id });
  assert.equal(published.status, 200);
  const [visible] = (await list("c")).body.entries;
  assert.equal(visible.body, "Updated message\nSecond line");
  assert.equal(visible.status, "published");
  assert.equal((await action("a", published.body.revision, "notice-edit", { ...publishedValues, id: created.id })).status, 409);
  await db.run("UPDATE tickyone_notice SET ends_on='2020-01-01' WHERE tenant_id=? AND entity_id='shared' AND id=?", [tenant, created.id]);
  assert.deepEqual((await list("c")).body.entries, []);
  const archived = await action("a", published.body.revision, "notice-archive", { company, id: created.id });
  assert.equal(archived.status, 200);
  assert.equal((await list("a")).body.entries[0].status, "archived");
  assert.equal(archived.body.data.events.filter(({ action }) => action.startsWith("notice-")).length, 4);
});

test("meeting rooms prevent overlap and keep other members' booking titles private", async () => {
  const tenant = "room-alpha";
  const db = await database();
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules: ["people", "rooms", "audit"] }, alpha.entities[1]] };
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("room-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "room-beta", entities: [{ ...beta.entities[0], modules: ["rooms"] }] }] });
  const company = "Shared Company";
  const day = "2099-05-10";
  const list = (account, dayValue = day) => request(account, { action: "list-rooms", values: { day: dayValue } });
  const hr = (await request("a")).body;
  const room = await action("a", hr.revision, "room-create", { company, name: "Training Room", siteId: "hq", capacity: 12 });
  assert.equal(room.status, 200);
  const [created] = (await list("a")).body.companies[0].rooms;
  assert.deepEqual([created.name, created.site, created.capacity], ["Training Room", "Head Office", 12]);
  assert.deepEqual((await list("b")).body.companies[0].rooms, []);
  assert.equal((await list("a", "2099-02-30")).status, 400);
  const hired = await action("a", room.body.revision, "staff", employee(company, "Synthetic organizer"));
  const person = hired.body.data.staff[0];
  await provision(db, { tenants: [{ ...group, entities: [], subjects: [
    subject("self", "Fictional room organizer", [{ role: "employee", entityId: "shared", employeeId: person.id }]),
  ] }] });
  const window = { company, roomId: created.id, title: "Private planning review", starts: day + "T10:00", ends: day + "T11:00" };
  assert.equal((await action("e", hired.body.revision, "room-book", window)).status, 403);
  const active = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Fictional" });
  assert.equal((await action("c", active.body.revision, "room-book", window)).status, 403);
  const competing = await Promise.all([
    action("e", active.body.revision, "room-book", window),
    action("a", active.body.revision, "room-book", window),
  ]);
  assert.deepEqual(competing.map(({ status }) => status).sort(), [200, 409]);
  const saved = competing.find(({ status }) => status === 200).body;
  const [busy] = (await list("c")).body.companies[0].bookings;
  assert.equal(busy.startsAt, "2099-05-10T04:00:00.000Z");
  assert.equal(busy.title, undefined);
  assert.equal(busy.organizer, undefined);
  assert.equal(busy.canCancel, false);
  assert.equal((await list("a")).body.companies[0].bookings[0].title, window.title);
  const overlap = await action("a", saved.revision, "room-book", { ...window, starts: day + "T10:30" });
  assert.equal(overlap.status, 409);
  assert.match(overlap.body.error, /already booked/);
  const adjacent = await action("a", saved.revision, "room-book", { ...window, title: "Adjacent", starts: day + "T11:00", ends: day + "T12:00" });
  assert.equal(adjacent.status, 200);
  assert.equal((await action("c", adjacent.body.revision, "room-cancel", { company, id: busy.id })).status, 403);
  const cancelled = await action("a", adjacent.body.revision, "room-cancel", { company, id: busy.id });
  assert.equal(cancelled.status, 200);
  assert.equal((await list("c")).body.companies[0].bookings.length, 1);
  const replacement = await action("e", cancelled.body.revision, "room-book", window);
  assert.equal(replacement.status, 200);
  const own = (await list("e")).body.companies[0].bookings.find(({ cancelled, title }) => !cancelled && title === window.title);
  assert.equal(own.organizer, "Fictional room organizer");
  assert.equal(own.canCancel, true);
  const other = (await list("e")).body.companies[0].bookings.find(({ startsAt }) => startsAt === "2099-05-10T05:00:00.000Z");
  assert.equal((await action("e", replacement.body.revision, "room-cancel", { company, id: other.id })).status, 403);
  assert.equal((await list("b")).body.companies[0].bookings.length, 0);
});

test("connected app links require HTTPS and respect company and audience permissions", async () => {
  const tenant = "link-alpha";
  const db = await database();
  const group = { ...alpha, id: tenant, subjects: [
    ...alpha.subjects, subject("settings", "Sample settings", grants("module-admin", "shared")),
  ] };
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("link-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("f"))]: claims(tenant, "settings", "module-admin"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "link-beta", entities: [{ ...beta.entities[0], modules: ["links"] }] }] });
  const list = (account, entityId) => request(account, { action: "list-connected-apps", values: { entityId } });
  assert.equal((await list("a")).status, 403);
  const initial = (await request("f")).body;
  const values = { entityId: "shared", name: "Sample Microsoft portal", provider: "microsoft", audience: "reviewer",
    url: "https://Example.test/path?view=home" };
  assert.equal((await action("f", initial.revision, "connected-app-add", values)).status, 403);
  const enabled = await action("f", initial.revision, "set-modules", { entityId: "shared", modules: ["links", "audit"] });
  assert.equal(enabled.status, 200);
  for (const url of ["javascript:alert(1)", "http://example.test", "https://user:secret@example.test", "https:\\example.test"]) {
    assert.equal((await action("f", enabled.body.revision, "connected-app-add", { ...values, url })).status, 400);
  }
  assert.equal((await action("f", enabled.body.revision, "connected-app-add", { ...values, entityId: "retail" })).status, 403);
  assert.equal((await action("a", enabled.body.revision, "connected-app-add", values)).status, 403);
  const added = await action("f", enabled.body.revision, "connected-app-add", values);
  assert.equal(added.status, 200);
  assert.deepEqual((await list("a")).body.companies[0].entries, []);
  assert.deepEqual((await list("b")).body.companies[0].entries, []);
  const [link] = (await list("c")).body.companies[0].entries;
  assert.equal(link.url, "https://example.test/path?view=home");
  assert.equal((await action("f", added.body.revision, "connected-app-add", values)).status, 409);
  const edited = await action("f", added.body.revision, "connected-app-edit", { ...values, id: link.id, audience: "all" });
  assert.equal(edited.status, 200);
  assert.equal((await list("a")).body.companies[0].entries[0].id, link.id);
  assert.equal((await action("f", added.body.revision, "connected-app-retire", { ...values, id: link.id })).status, 409);
  const retired = await action("f", edited.body.revision, "connected-app-retire", { ...values, id: link.id });
  assert.equal(retired.status, 200);
  assert.ok((await list("f")).body.companies[0].entries[0].retiredAt);
  assert.deepEqual((await list("c")).body.companies[0].entries, []);
  const audit = (await request("f", { action: "list-audit", values: { category: "configuration" } })).body.entries;
  assert.deepEqual(audit.map(({ action }) => action).filter((name) => name.startsWith("connected-app")).sort(),
    ["connected-app-add", "connected-app-edit", "connected-app-retire"]);
});

test("notice answers use current scoped sources and only approved excerpts reach the mocked model", async (t) => {
  const tenant = "knowledge-alpha";
  const db = await database();
  const admin = subject("ai-admin", "Sample AI administrator", [{ role: "tenant-admin" }]);
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules: ["notices"] }, ...alpha.entities.slice(1)],
    subjects: [...alpha.subjects, admin] };
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("knowledge-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("d"))]: claims(tenant, admin.id, "tenant-admin"),
    [digest(key("e"))]: claims("knowledge-beta", admin.id, "tenant-admin"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "knowledge-beta", entities: [{ ...beta.entities[0], modules: ["notices"] }], subjects: [...beta.subjects, admin] }] });
  const company = "Shared Company";
  const revision = (await request("a")).body.revision;
  const draft = await action("a", revision, "notice-create", {
    company, title: "Safety instruction", body: "Wear your badge for the safety briefing.", allowAi: true,
  });
  const list = async () => (await request("a", { action: "list-notices", values: {} })).body.entries;
  const approved = (await list())[0];
  const published = await action("a", draft.body.revision, "notice-publish", { company, id: approved.id });
  const internal = await action("a", published.body.revision, "notice-create", {
    company, title: "Safety team notes", body: "Safety review internal-only excerpt.",
  });
  const unapproved = (await list()).find(({ title }) => title === "Safety team notes");
  const update = await action("a", internal.body.revision, "notice-publish", { company, id: unapproved.id });
  assert.equal((await action("a", update.body.revision, "notice-create", {
    company, title: "Safety private draft", body: "Private unpublished detail.", allowAi: true,
  })).status, 200);
  const ask = (account, values) => request(account, { action: "ask-notices", values });
  const query = { question: "safety" };
  assert.deepEqual((await ask("c", { ...query, entityId: "retail" })).status, 403);
  assert.deepEqual((await ask("b", query)).body, { mode: "sources", sources: [] });
  const result = await ask("c", query);
  assert.equal(result.body.mode, "sources");
  assert.deepEqual(result.body.sources.map(({ title }) => title).sort(), ["Safety instruction", "Safety team notes"]);
  assert.equal((await ask("a", { question: "x".repeat(301) })).status, 400);

  const usage = (account, values = {}) => request(account, { action: "list-ai-operations", values });
  assert.equal((await usage("c")).status, 403);
  assert.equal((await usage("d", { day: "2026-02-30" })).status, 400);
  assert.deepEqual((await usage("d")).body.entries, []);
  const variables = ["OPENAI_API_KEY", "TICKYONE_NOTICE_AI_MODEL", "TICKYONE_NOTICE_AI_TENANT"];
  const previous = Object.fromEntries(variables.map((name) => [name, process.env[name]]));
  try {
    process.env.OPENAI_API_KEY = "synthetic-test-value";
    process.env.TICKYONE_NOTICE_AI_MODEL = "synthetic-test-model";
    process.env.TICKYONE_NOTICE_AI_TENANT = tenant;
    const workspace = [{ id: "shared", name: company, modules: ["notices"] }];
    const actor = claims(tenant, "review", "reviewer");
    const prepare = (optIn, connection = db) => connection.tx((tx) => noticeAssistant.prepare(tx, actor, workspace, { ...query, useProvider: optIn }));
    assert.equal((await prepare(false)).provider, undefined);
    const prepared = await prepare(true);
    const response = await noticeAssistant.answer(prepared, db, async (url, options) => {
      assert.equal(url, "https://api.openai.com/v1/responses");
      const sent = JSON.parse(options.body);
      const { question, sources } = JSON.parse(sent.input[1].content);
      assert.equal(question, "safety");
      assert.deepEqual(sources.map(({ title }) => title), ["Safety instruction"]);
      assert.equal(sent.store, false);
      assert.equal(sent.max_output_tokens, 400);
      return { ok: true, json: async () => ({ status: "completed", output: [{ type: "message",
        content: [{ type: "output_text", text: JSON.stringify({ answer: "Wear your badge.", sourceIds: ["S1"] }) }] }] }) };
    });
    assert.deepEqual(response, { mode: "model", answer: "Wear your badge.",
      sources: [{ id: approved.id, company, title: "Safety instruction", excerpt: "Wear your badge for the safety briefing." }] });
    const invented = await noticeAssistant.answer(await prepare(true), db, async () => ({ ok: true, json: async () => ({
      status: "completed", output: [{ type: "message",
        content: [{ type: "output_text", text: JSON.stringify({ answer: "Unsupported", sourceIds: ["NONSOURCE"] }) }] }],
    }) }));
    assert.equal(invented.mode, "sources");
    const unavailable = await noticeAssistant.answer(await prepare(true), db, async () => {
      throw new DOMException("Synthetic timeout", "TimeoutError");
    });
    assert.equal(unavailable.mode, "sources");
    const audit = (await usage("d")).body;
    assert.deepEqual([audit.calls, audit.limit], [3, 25]);
    assert.deepEqual(new Set(audit.entries.map(({ outcome }) => outcome)), new Set(["answered", "invalid_response", "timeout"]));
    assert.ok(audit.entries.every(({ feature, sourceCount }) => feature === "notices" && sourceCount === 1));
    assert.ok(!JSON.stringify(audit).includes("Safety instruction") && !JSON.stringify(audit).includes("Wear your badge"));
    assert.deepEqual((await usage("e", { tenantId: tenant })).body.entries, []);
    for (let index = 0; index < 14; index++) assert.ok((await prepare(true)).provider);
    const firstPage = (await usage("d")).body;
    assert.equal(firstPage.calls, 17);
    assert.equal(firstPage.entries.length, 15);
    const secondPage = (await usage("d", { day: firstPage.day, cursor: firstPage.next })).body;
    assert.equal(secondPage.entries.length, 2);
    assert.equal(new Set([...firstPage.entries, ...secondPage.entries].map(({ id }) => id)).size, 17);
    await db.run("UPDATE tickyone_ai_meter SET calls=24 WHERE tenant_id=?", [tenant]);
    const attempts = await Promise.all([prepare(true), prepare(true, secondClient(db, t))]);
    assert.equal(attempts.filter(({ provider }) => Boolean(provider)).length, 1);
    assert.equal(attempts.filter(({ allowanceExhausted }) => allowanceExhausted).length, 1);
    assert.equal((await usage("d")).body.calls, 25);
  } finally {
    for (const name of variables) {
      if (previous[name] === undefined) delete process.env[name];
      else process.env[name] = previous[name];
    }
  }
});

test("directory lists only active colleagues and only directory-safe fields", async () => {
  const tenant = "directory-alpha";
  const db = await database();
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules: ["people", "directory"] }, alpha.entities[1]] };
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("directory-beta", "operator", "hr"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "directory-beta",
    entities: [{ ...beta.entities[0], modules: ["people", "directory"] }] }] });
  const company = "Shared Company";
  const initial = (await request("a")).body;
  const hire = (revision, name, code) => action("a", revision, "staff", { ...employee(company, name), code });
  const first = await hire(initial.revision, "Sample Active Member", "WORK-01");
  const active = await action("a", first.body.revision, "activate", {
    company, id: first.body.data.staff[0].id, documents: "Confidential synthetic document reference",
  });
  const other = await hire(active.body.revision, "রিমা আক্তার", "WORK-02");
  const activated = await action("a", other.body.revision, "activate", {
    company, id: other.body.data.staff[0].id, documents: "Synthetic verification",
  });
  assert.equal((await hire(activated.body.revision, "Sample Pending Member", "WORK-03")).status, 200);
  await provision(db, { tenants: [{ ...group, entities: [], subjects: [
    subject("self", "Sample self", [{ role: "employee", entityId: "shared", employeeId: first.body.data.staff[0].id }]),
  ] }] });
  const directory = (account, values = {}) => request(account, { action: "list-directory", values });
  const { entries } = (await directory("e")).body;
  assert.equal(entries.length, 2);
  const result = (await directory("e", { query: "আক্তার Operations" })).body.entries;
  assert.deepEqual(result, [{ name: "রিমা আক্তার", role: "Analyst", site: "Head Office", department: "Operations", company }]);
  assert.equal((await directory("e", { entityId: "retail" })).status, 403);
  assert.deepEqual((await directory("b")).body.entries, []);
  assert.equal((await request("e")).body.data.staff.length, 1);
  await provision(db, { tenants: [{ ...group, entities: [alpha.entities[0]].map((company) => ({ ...company, modules: ["people"] })), subjects: [] }] });
  assert.equal((await directory("e")).status, 403);
});

test("native lunch separates no from unanswered and enforces the Dhaka cutoff and employee scope", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-15T04:59:00.000Z") });
  const tenant = "lunch-alpha";
  const db = await database();
  const group = { ...alpha, id: tenant, subjects: [
    ...alpha.subjects, subject("settings", "Sample settings", grants("module-admin", "shared")),
  ] };
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("lunch-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
    [digest(key("f"))]: claims(tenant, "settings", "module-admin"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "lunch-beta", entities: [{ ...beta.entities[0], modules: ["lunch"] }] }] });
  const company = "Shared Company";
  const list = (account, entityId) => request(account, { action: "list-lunch", values: { entityId } });
  assert.equal((await list("a")).status, 403);
  const enabled = await action("f", { shared: 0 }, "set-modules", { entityId: "shared", modules: ["people", "audit", "lunch"] });
  assert.equal(enabled.status, 200);
  assert.equal(enabled.body.user.entities[0].lunchCutoff, "11:00");
  const hired = await action("a", enabled.body.revision, "staff", employee(company, "Sample lunch member"));
  const self = hired.body.data.staff[0];
  const second = await action("a", hired.body.revision, "staff", { ...employee(company, "Second lunch member"), code: "SAMPLE-02" });
  const other = second.body.data.staff[0];
  const pending = await action("a", second.body.revision, "staff", { ...employee(company, "Not active"), code: "SAMPLE-03" });
  const activated = await action("a", pending.body.revision, "activate", { company, id: self.id, documents: "Sample" });
  const ready = await action("a", activated.body.revision, "activate", { company, id: other.id, documents: "Sample" });
  await provision(db, { tenants: [{ ...group, entities: [], subjects: [
    subject("self", "Sample member", [{ role: "employee", entityId: "shared", employeeId: self.id }]),
  ] }] });
  const day = (await list("a")).body.day;
  assert.equal(day, "2026-12-15");
  const yesterday = "2026-12-14";
  const history = (account, values = {}) => request(account, {
    action: "lunch-history", values: { entityId: "shared", from: yesterday, through: day, ...values },
  });
  assert.equal((await history("a", { entityId: "retail" })).status, 403);
  assert.equal((await history("a", { from: "2026-11-14" })).status, 400);
  assert.equal((await history("a", { through: "2026-12-16" })).status, 400);
  assert.equal((await history("a", { from: "2026-11-31" })).status, 400);
  for (const account of ["c", "e", "f"]) assert.equal((await history(account)).status, 403);
  assert.deepEqual((await history("a")).body.rows, []);
  assert.deepEqual(await captureRosters(db, tenant), { day, captured: [] });
  assert.deepEqual((await list("a")).body.companies[0].totals, { yes: 0, no: 0, unanswered: 2 });
  assert.equal((await list("c")).status, 403);
  assert.equal((await list("e", "retail")).status, 403);
  assert.deepEqual((await list("b")).body.companies[0].rows, []);
  const personal = (await list("e")).body.companies[0];
  assert.equal(personal.canRespond, true);
  assert.deepEqual(personal.rows.map(({ name, choice }) => [name, choice]), [["Sample lunch member", null]]);
  assert.equal(personal.totals, undefined);
  const values = { company, day, choice: "yes" };
  assert.equal((await action("a", ready.body.revision, "lunch-respond", values)).status, 403);
  assert.equal((await action("e", ready.body.revision, "lunch-respond", { ...values, employeeId: other.id })).status, 403);
  const yes = await action("e", ready.body.revision, "lunch-respond", values);
  assert.equal(yes.status, 200);
  assert.deepEqual((await list("a")).body.companies[0].totals, { yes: 1, no: 0, unanswered: 1 });
  t.mock.timers.setTime(Date.parse("2026-12-15T05:00:00.000Z"));
  const captures = await Promise.all([captureRosters(db, tenant), captureRosters(secondClient(db, t), tenant)]);
  assert.deepEqual(captures.flatMap(({ captured }) => captured), [{ entityId: "shared", count: 2 }]);
  assert.equal((await list("e")).body.companies[0].canRespond, false);
  assert.equal((await action("e", yes.body.revision, "lunch-respond", { ...values, choice: "no" })).status, 409);
  assert.equal((await action("f", yes.body.revision, "set-lunch-cutoff", { entityId: "shared", cutoff: "27:15" })).status, 400);
  const config = await action("f", yes.body.revision, "set-lunch-cutoff", { entityId: "shared", cutoff: "11:30" });
  const no = await action("e", config.body.revision, "lunch-respond", { ...values, choice: "no" });
  assert.equal(no.status, 200);
  assert.deepEqual((await list("a")).body.companies[0].totals, { yes: 0, no: 1, unanswered: 1 });
  const lunchTotals = await overview("a");
  assert.equal(lunchTotals.status, 200);
  assert.deepEqual(lunchTotals.body.companies, [{ company, metrics: { lunch: { yes: 0, no: 1, unanswered: 1 } } }]);
  assert.equal((await overview("a", "retail")).status, 403);
  assert.equal((await overview("c")).status, 403);
  assert.equal((await overview("e")).status, 403);
  assert.deepEqual((await overview("b")).body.companies[0].metrics.lunch, { yes: 0, no: 0, unanswered: 0 });
  const audit = (await request("a")).body.data.events.filter(({ action }) => action.startsWith("lunch-"));
  assert.deepEqual(audit.map(({ action }) => action).sort(), ["lunch-cutoff", "lunch-no", "lunch-yes"]);
  t.mock.timers.setTime(Date.parse("2026-12-16T01:00:00.000Z"));
  assert.equal((await action("e", no.body.revision, "lunch-respond", values)).status, 409);
  assert.deepEqual((await list("a")).body.companies[0].totals, { yes: 0, no: 0, unanswered: 2 });

  await db.run(`INSERT INTO tickyone_lunch_response (tenant_id,entity_id,day,employee_id,choice,actor_id,updated_at)
    VALUES (?,'shared',?,?,'yes','operator','2026-12-14T03:00:00.000Z')`, [tenant, yesterday, other.id]);
  const record = await db.get("SELECT content FROM tickyone_company_workspace WHERE tenant_id=? AND entity_id='shared'", [tenant]);
  const snapshot = JSON.parse(record.content);
  Object.assign(snapshot.staff.find(({ id }) => id === self.id), { name: "Renamed sample", site: "New sample site", status: "Inactive" });
  await db.run("UPDATE tickyone_company_workspace SET content=? WHERE tenant_id=? AND entity_id='shared'", [JSON.stringify(snapshot), tenant]);
  const report = await history("a");
  assert.equal(report.status, 200);
  assert.equal(report.body.company, company);
  const byChoice = Object.fromEntries(report.body.rows.map((row) => [row.choice, row]));
  assert.equal(report.body.rows.length, 3);
  assert.deepEqual(byChoice.no, { day, choice: "no", code: "SAMPLE-01", name: "Sample lunch member", site: "Head Office", identitySource: "recorded" });
  assert.deepEqual(byChoice.yes, { day: yesterday, choice: "yes", code: "SAMPLE-02", name: "Second lunch member", site: "Head Office", identitySource: "current" });
  assert.deepEqual(byChoice.null, { day, choice: null, code: "SAMPLE-02", name: "Second lunch member", site: "Head Office", identitySource: "roster" });
  assert.deepEqual(report.body.rosters, [{ day, capturedAt: "2026-12-15T05:00:00.000Z" }]);
  assert.deepEqual((await history("b")).body.rows, []);
  assert.deepEqual((await history("b")).body.rosters, []);
  assert.deepEqual((await history("a", { from: day })).body.rows, report.body.rows.filter((row) => row.day === day));
  const exported = lunchCsv(company, day, [{ ...byChoice.no, name: '=SAMPLE("Bangla বাংলা")' }, byChoice.null]);
  assert.ok(exported.startsWith("\ufeff"));
  assert.ok(exported.includes('"1","Shared Company","2026-12-15","2026-12-15","SAMPLE-01"'));
  assert.ok(exported.includes(`"'=SAMPLE(""Bangla বাংলা"")","Head Office","No","recorded"`));
  assert.ok(exported.includes('"Unanswered","roster"'));
  assert.deepEqual((await history("a", { employeeCode: "sample-01" })).body.rows, [byChoice.no]);
  assert.deepEqual((await history("a", { employeeCode: "UNKNOWN" })).body.rows, []);
  const correction = { company, day, employeeId: self.id, choice: "yes", reason: "Synthetic paper register verified" };
  const configRevision = (await request("f")).body.revision;
  assert.equal((await action("a", configRevision, "lunch-correct", correction)).status, 403);
  assert.equal((await action("a", configRevision, "set-lunch-override", { entityId: "shared", enabled: true })).status, 403);
  const override = await action("f", configRevision, "set-lunch-override", { entityId: "shared", enabled: true });
  assert.equal(override.status, 200);
  assert.equal(override.body.user.entities[0].lunchOverride, true);
  assert.equal((await action("e", override.body.revision, "lunch-correct", correction)).status, 403);
  assert.equal((await action("a", override.body.revision, "lunch-correct", { ...correction, employeeId: other.id })).status, 404);
  assert.equal((await action("a", override.body.revision, "lunch-correct", { ...correction, reason: "" })).status, 400);
  const corrected = await action("a", override.body.revision, "lunch-correct", correction);
  assert.equal(corrected.status, 200);
  const [edited] = (await history("a", { employeeCode: "SAMPLE-01" })).body.rows;
  assert.equal(edited.choice, "yes");
  assert.equal(edited.correction, correction.reason);
  assert.equal(edited.correctionEmployeeId, self.id);
  const [changeEvent] = corrected.body.data.events.filter(({ action }) => action === "lunch-correct");
  const changeRecord = await db.get(`SELECT before_choice,after_choice,subject_id FROM tickyone_lunch_correction
    WHERE tenant_id=? AND entity_id='shared' AND id=?`, [tenant, changeEvent.record]);
  assert.deepEqual({ ...changeRecord }, { before_choice: "no", after_choice: "yes", subject_id: "operator" });
  const disabled = await action("f", corrected.body.revision, "set-lunch-override", { entityId: "shared", enabled: false });
  assert.equal(disabled.status, 200);
  const [retained] = (await history("a", { employeeCode: "SAMPLE-01" })).body.rows;
  assert.equal(retained.correction, correction.reason);
  assert.equal(retained.correctionEmployeeId, undefined);
});

test("seat booking scopes desks, enforces one per day, and releases cancelled desks", async (t) => {
  const tenant = "seat-alpha";
  const company = "Shared Company";
  const day = "2099-05-10";
  const tomorrow = "2099-05-11";
  const deskModules = ["people", "seats", "audit"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules: deskModules }, alpha.entities[1]] };
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("seat-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
    [digest(key("f"))]: claims(tenant, "second", "employee"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "seat-beta", entities: [{ ...beta.entities[0], modules: deskModules }] }] });

  const list = (account, date = day, entityId = "shared") => request(account, { action: "list-seats", values: { day: date, entityId } });
  const report = (account, values = {}) => request(account, {
    action: "seat-report", values: { entityId: "shared", from: day, through: tomorrow, ...values },
  });
  assert.equal((await list("a", day, "retail")).status, 403);
  assert.equal((await list("a", "2099-02-30")).status, 400);
  let revision = (await request("a")).body.revision;
  const addDesk = (name, siteId = "hq") => action("a", revision, "seat-create", { company, name, siteId });
  assert.equal((await addDesk("A-01", "missing-site")).status, 404);
  for (const name of ["A-01", "A-02"]) {
    const created = await addDesk(name);
    assert.equal(created.status, 200);
    revision = created.body.revision;
  }
  assert.equal((await addDesk("A-01")).status, 409);
  const [first, second] = (await list("a")).body.companies[0].desks;
  assert.deepEqual([first.name, first.site, first.booked], ["A-01", "Head Office", false]);
  assert.deepEqual((await list("b")).body.companies[0].desks, []);

  const employees = [];
  for (const [account, subjectId] of [["e", "self"], ["f", "second"]]) {
    const hired = await action("a", revision, "staff", { ...employee(company, subjectId), code: "SEAT-" + account });
    assert.equal(hired.status, 200);
    const person = hired.body.data.staff.find(({ name }) => name === subjectId);
    employees.push(person.id);
    await provision(db, { tenants: [{ ...group, entities: [], subjects: [
      subject(subjectId, "Sample desk user " + account, [{ role: "employee", entityId: "shared", employeeId: person.id }]),
    ] }] });
    assert.equal((await action(account, hired.body.revision, "seat-book", { company, seatId: first.id, day })).status, 403);
    const activated = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Fictional" });
    assert.equal(activated.status, 200);
    revision = activated.body.revision;
  }

  const book = (account, seatId = first.id, date = day) => action(account, revision, "seat-book", { company, seatId, day: date });
  assert.equal((await book("c")).status, 403);
  assert.equal((await book("a")).status, 403);
  assert.equal((await book("e", first.id, "2020-01-01")).status, 400);
  assert.equal((await action("e", revision, "seat-book", { company, seatId: first.id, day, employeeId: employees[1] })).status, 403);
  assert.equal((await action("e", revision, "seat-create", { company, name: "A-03", siteId: "hq" })).status, 403);

  const competing = await Promise.all([book("e"), request("f", {
    action: "seat-book", revision, values: { company, seatId: first.id, day },
  }, secondClient(db, t))]);
  assert.deepEqual(competing.map(({ status }) => status).sort(), [200, 409]);
  const [winner, other] = competing[0].status === 200 ? ["e", "f"] : ["f", "e"];
  revision = competing.find(({ status }) => status === 200).body.revision;
  const [mine] = (await list(winner)).body.companies[0].desks;
  assert.equal(mine.mine, true);
  assert.ok(mine.bookingId);
  for (const account of [other, "c"]) {
    const [visible] = (await list(account)).body.companies[0].desks;
    assert.deepEqual(visible, { ...first, booked: true });
  }
  assert.equal((await book(other)).status, 409);
  assert.equal((await book(winner, second.id)).status, 409);
  const separateDay = await book(winner, second.id, tomorrow);
  assert.equal(separateDay.status, 200);
  revision = separateDay.body.revision;

  const cancel = (account, id) => action(account, revision, "seat-cancel", { company, id });
  const setAvailability = (account, type) => action(account, revision, type, { company, id: first.id });
  assert.equal((await cancel(other, mine.bookingId)).status, 403);
  const betaRevision = (await request("b")).body.revision;
  assert.equal((await action("b", betaRevision, "seat-cancel", { company, id: mine.bookingId })).status, 404);
  assert.equal((await action("b", betaRevision, "seat-pause", { company, id: first.id })).status, 404);
  assert.equal((await setAvailability(other, "seat-pause")).status, 403);
  assert.equal((await setAvailability("c", "seat-pause")).status, 403);
  const paused = await setAvailability("a", "seat-pause");
  assert.equal(paused.status, 200);
  const staleRevision = revision;
  revision = paused.body.revision;
  assert.equal((await action(other, staleRevision, "seat-book", { company, seatId: first.id, day: tomorrow })).status, 409);
  assert.equal((await setAvailability("a", "seat-pause")).status, 409);
  assert.deepEqual((await list(winner)).body.companies[0].desks[0], { ...mine, paused: true });
  assert.deepEqual((await list("c")).body.companies[0].desks[0], { ...first, booked: true, paused: true });
  const released = await cancel(winner, mine.bookingId);
  assert.equal(released.status, 200);
  revision = released.body.revision;
  assert.equal((await cancel(winner, mine.bookingId)).status, 409);
  const blocked = await book(other);
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error, /paused/);
  assert.equal((await setAvailability(other, "seat-resume")).status, 403);
  const resumed = await setAvailability("a", "seat-resume");
  assert.equal(resumed.status, 200);
  revision = resumed.body.revision;
  assert.deepEqual((await list("c")).body.companies[0].desks[0], first);
  const replacement = await book(other);
  assert.equal(replacement.status, 200);
  revision = replacement.body.revision;
  const [replacementDesk] = (await list("a")).body.companies[0].desks;
  assert.equal((await cancel("a", replacementDesk.bookingId)).status, 200);
  assert.equal((await list("a")).body.companies[0].desks[0].booked, false);
  const summary = await report("a", { siteId: "hq" });
  assert.equal(summary.status, 200);
  assert.deepEqual(summary.body.entries, [
    { day: tomorrow, site: "Head Office", reserved: 1, cancelled: 0 },
    { day, site: "Head Office", reserved: 0, cancelled: 2 },
  ]);
  assert.deepEqual((await report("a")).body.entries, summary.body.entries);
  assert.deepEqual((await report("b")).body.entries, []);
  for (const account of [winner, "c"]) assert.equal((await report(account)).status, 403);
  assert.equal((await report("a", { entityId: "retail" })).status, 403);
  assert.equal((await report("a", { siteId: "offsite" })).status, 404);
  assert.equal((await report("a", { through: "2099-07-01" })).status, 400);
  assert.ok(seatReportCsv(company, summary.body.entries).includes('"Shared Company","2099-05-10","Head Office","0","2"'));
  const { data } = (await request("a")).body;
  assert.equal(data.events.filter(({ action }) => action === "seat-book").length, 3);
  assert.equal(data.events.filter(({ action }) => action === "seat-cancel").length, 2);
  for (const action of ["seat-pause", "seat-resume"]) {
    assert.deepEqual(data.events.filter((event) => event.action === action).map(({ record }) => record), [first.id]);
  }
});

test("helpdesk protects private tickets and records the employee-to-HR workflow", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T04:00:00.000Z") });
  const tenant = "helpdesk-alpha";
  const company = "Shared Company";
  const modules = ["people", "audit", "helpdesk"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]], subjects: [
    ...alpha.subjects, subject("settings", "Sample helpdesk admin", grants("module-admin", "shared")),
    subject("support", "Sample support operator", grants("hr", "shared")),
    subject("retail-support", "Retail-only operator", grants("hr", "retail")),
  ] };
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("helpdesk-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("d"))]: claims(tenant, "support", "hr"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
    [digest(key("f"))]: claims(tenant, "peer", "employee"),
    [digest(key("0"))]: claims(tenant, "settings", "module-admin"),
  });
  await provision(db, { tenants: [
    group, { ...beta, id: "helpdesk-beta", entities: [{ ...beta.entities[0], modules }] },
  ] });
  const list = (account, values = {}) => request(account, { action: "list-tickets", values: { entityId: "shared", ...values } });
  const detail = (account, id, values = {}) => request(account, { action: "get-ticket", values: { entityId: "shared", id, ...values } });
  const submitted = { company, title: "Private sample access issue", category: "it", description: "Second line follows.\nSample details." };
  assert.equal((await list("a", { entityId: "retail" })).status, 403);
  assert.equal((await list("a", { status: ["open"] })).status, 400);
  assert.equal((await list("c")).status, 403);
  assert.ok(!(await request("c")).body.workspace.apps.some(({ id }) => id === "helpdesk"));

  const target = (account, revision, hours) => action(account, revision, "set-ticket-targets", { entityId: "shared", hours });
  let revision = (await request("a")).body.revision;
  assert.equal((await target("a", revision, { it: 2 })).status, 403);
  assert.equal((await target("0", revision, { it: -2 })).status, 400);
  const hours = await target("0", revision, { it: 2 });
  assert.equal(hours.status, 200);
  assert.deepEqual(hours.body.user.entities[0].ticketTargets, { it: 2 });
  revision = hours.body.revision;
  for (const [key, subjectId] of [["e", "self"], ["f", "peer"]]) {
    const hired = await action("a", revision, "staff", { ...employee(company, subjectId), code: "HELP-" + key });
    assert.equal(hired.status, 200);
    const person = hired.body.data.staff.find(({ name }) => name === subjectId);
    await provision(db, { tenants: [{ ...group, entities: [], subjects: [
      subject(subjectId, subjectId === "self" ? "Sample requester" : "Sample colleague", [{ role: "employee", entityId: "shared", employeeId: person.id }]),
    ] }] });
    assert.equal((await list(key)).body.canSubmit, false);
    assert.equal((await action(key, hired.body.revision, "ticket-submit", submitted)).status, 403);
    const ready = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Sample" });
    assert.equal(ready.status, 200);
    revision = ready.body.revision;
  }

  assert.equal((await list("e")).body.canSubmit, true);
  assert.equal((await action("a", revision, "ticket-submit", submitted)).status, 403);
  assert.equal((await action("e", revision, "ticket-submit", { ...submitted, description: "\u0000bad" })).status, 400);
  const entered = await action("e", revision, "ticket-submit", submitted);
  assert.equal(entered.status, 200);
  revision = entered.body.revision;
  const [ticket] = (await list("a", { category: "it", status: "open" })).body.entries;
  const [alert] = (await request("a")).body.workspace.inbox.filter(({ module }) => module === "helpdesk");
  assert.equal(alert.record, ticket.id);
  assert.equal(alert.destination, "Helpdesk");
  assert.ok(!Object.hasOwn(alert, "detail"));
  assert.equal((await action("f", null, "inbox-read", { company, id: alert.id })).status, 404);
  const read = await action("a", null, "inbox-read", { company, id: alert.id });
  assert.equal(read.status, 200);
  assert.equal(read.body.workspace.inbox.some(({ id }) => id === alert.id), false);
  assert.equal(ticket.title, submitted.title);
  assert.equal(ticket.dueAt, "2026-12-14T06:00:00.000Z");
  assert.equal(ticket.assignee, null);
  assert.ok(!Object.hasOwn(ticket, "description"));
  assert.deepEqual((await list("f")).body.entries, []);
  assert.deepEqual((await list("b")).body.entries, []);
  for (const peer of ["f", "b"]) assert.equal((await detail(peer, ticket.id)).status, 404);
  assert.equal((await detail("e", ticket.id)).body.ticket.description, submitted.description);
  assert.equal((await detail("e", ticket.id)).body.operators, undefined);
  const assign = (account, assigneeId) => action(account, revision, "ticket-assign", { company, id: ticket.id, assigneeId });
  assert.equal((await assign("e", "operator")).status, 403);
  assert.equal((await assign("a", "retail-support")).status, 404);
  const assigned = await assign("a", "support");
  assert.equal(assigned.status, 200);
  revision = assigned.body.revision;
  assert.equal((await assign("a", "support")).status, 409);
  const employeeView = (await detail("e", ticket.id)).body.ticket;
  assert.equal(employeeView.assignee, "Sample support operator");
  assert.ok(!Object.hasOwn(employeeView, "assigneeId"));
  assert.deepEqual((await list("a", { assignment: "unassigned" })).body.entries, []);
  assert.deepEqual((await list("a", { assignment: "mine" })).body.entries, []);
  assert.equal((await list("d", { assignment: "mine" })).body.entries[0].id, ticket.id);
  assert.ok((await request("e")).body.workspace.inbox.some(({ record, status }) => record === ticket.id && status === "Assigned"));
  assert.deepEqual((await request("f")).body.workspace.inbox, []);
  assert.deepEqual((await list("a", { overdue: true })).body.entries, []);

  const update = (account, type, message) => action(account, revision, type, { company, id: ticket.id, message });
  assert.equal((await update("f", "ticket-comment", "Sample snoop")).status, 404);
  assert.equal((await update("e", "ticket-start")).status, 403);
  const started = await update("a", "ticket-start");
  assert.equal(started.status, 200);
  revision = started.body.revision;
  const concurrent = await Promise.all([update("e", "ticket-comment", "Still blocked"), update("a", "ticket-comment", "Checking access")]);
  assert.deepEqual(concurrent.map(({ status }) => status).sort(), [200, 409]);
  revision = concurrent.find(({ status }) => status === 200).body.revision;
  const adjusted = await target("0", revision, { it: 4 });
  assert.equal(adjusted.status, 200);
  revision = adjusted.body.revision;
  t.mock.timers.setTime(Date.parse("2026-12-14T06:05:00.000Z"));
  assert.equal((await list("a", { overdue: true })).body.entries[0].dueAt, ticket.dueAt);
  assert.ok((await request("d")).body.workspace.inbox.some(({ record, overdue }) => record === ticket.id && overdue === true));
  assert.ok(!(await request("a")).body.workspace.inbox.some(({ record, overdue }) => record === ticket.id && overdue === true));
  assert.deepEqual((await overview("a")).body.companies[0].metrics.helpdesk, { active: 1, overdue: 1 });
  assert.equal((await update("a", "ticket-resolve", "")).status, 400);
  const resolved = await update("a", "ticket-resolve", "Sample permissions restored.");
  assert.equal(resolved.status, 200);
  revision = resolved.body.revision;
  assert.deepEqual((await list("a", { overdue: true })).body.entries, []);
  assert.ok(!(await request("d")).body.workspace.inbox.some(({ record, overdue }) => record === ticket.id && overdue === true));
  assert.equal((await detail("e", ticket.id)).body.ticket.resolvedAt, "2026-12-14T06:05:00.000Z");
  assert.equal((await update("e", "ticket-comment", "Please recheck")).status, 409);
  assert.deepEqual((await list("e", { status: "open" })).body.entries, []);
  assert.equal((await list("e", { status: "resolved" })).body.entries.length, 1);
  const reopened = await update("e", "ticket-reopen", "The issue returned.");
  assert.equal(reopened.status, 200);
  const record = (await detail("a", ticket.id)).body;
  assert.equal(record.ticket.status, "open");
  assert.equal(record.ticket.dueAt, "2026-12-14T10:05:00.000Z");
  assert.equal(record.ticket.resolvedAt, null);
  assert.deepEqual(record.history.map(({ action }) => action),
    ["ticket-reopen", "ticket-resolve", "ticket-comment", "ticket-start", "ticket-assign", "ticket-submit"]);
  assert.deepEqual((await detail("e", ticket.id, { before: 3 })).body.history.map(({ seq }) => seq), [2, 1]);
  assert.equal(record.history[0].message, "The issue returned.");
  assert.equal(record.history[0].actor, "Sample requester");
  assert.equal((await request("a")).body.data.events.filter(({ record }) => record === ticket.id).length, 6);
  assert.ok((await request("a")).body.data.events.some(({ action }) => action === "ticket-targets"));
  await db.run("DELETE FROM tickyone_grant WHERE tenant_id=? AND entity_id='shared' AND subject_id='support' AND role='hr'", [tenant]);
  assert.equal((await list("a", { assignment: "unassigned" })).body.entries[0].id, ticket.id);
});

test("visitor scheduling scopes guest records and enforces reception transitions", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T04:00:00.000Z") });
  const tenant = "visitor-alpha";
  const company = "Shared Company";
  const modules = ["people", "audit", "visitors"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]] };
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("visitor-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
    [digest(key("f"))]: claims(tenant, "peer", "employee"),
  });
  await provision(db, { tenants: [
    group, { ...beta, id: "visitor-beta", entities: [{ ...beta.entities[0], modules }] },
  ] });

  const list = (account, values = {}) => request(account, { action: "list-visits", values: { entityId: "shared", ...values } });
  const plannedDay = "2026-12-15";
  const planningValues = { company, siteId: "hq", day: plannedDay, visitor: "Fictional supplier", purpose: "Visit sample production site" };
  assert.equal((await list("c")).status, 403);
  assert.equal((await list("a", { entityId: "retail" })).status, 403);
  assert.equal((await list("a", { day: "2026-12-32" })).status, 400);
  assert.equal((await list("a", { reference: "bad" })).status, 400);
  assert.deepEqual((await list("a")).body.sites, [{ id: "hq", name: "Head Office" }]);
  let revision = (await request("a")).body.revision;
  for (const [account, subjectId] of [["e", "self"], ["f", "peer"]]) {
    const hired = await action("a", revision, "staff", { ...employee(company, subjectId), code: "VISIT-" + account });
    assert.equal(hired.status, 200);
    const person = hired.body.data.staff.find(({ name }) => name === subjectId);
    await provision(db, { tenants: [{ ...group, entities: [], subjects: [
      subject(subjectId, "Sample host " + account, [{ role: "employee", entityId: "shared", employeeId: person.id }]),
    ] }] });
    assert.equal((await action(account, hired.body.revision, "visit-create", planningValues)).status, 403);
    const ready = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Sample" });
    assert.equal(ready.status, 200);
    revision = ready.body.revision;
  }

  const plan = (account, values = {}) => action(account, revision, "visit-create", { ...planningValues, ...values });
  assert.equal((await plan("a")).status, 403);
  assert.equal((await plan("e", { day: "2026-12-13" })).status, 400);
  assert.equal((await plan("e", { siteId: "missing" })).status, 404);
  const saved = await plan("e");
  assert.equal(saved.status, 200);
  revision = saved.body.revision;
  assert.deepEqual((await list("a")).body.entries, []);
  const [visit] = (await list("a", { day: plannedDay, siteId: "hq" })).body.entries;
  assert.match(visit.reference, /^[0-9A-F]{16}$/);
  assert.equal(visit.visitor, planningValues.visitor);
  assert.equal(visit.host, "Sample host e");
  assert.deepEqual((await list("e", { reference: visit.reference.toLowerCase() })).body.entries, [visit]);
  assert.deepEqual((await list("f", { reference: visit.reference })).body.entries, []);
  assert.deepEqual((await list("b", { reference: visit.reference })).body.entries, []);

  const update = (account, type, id = visit.id, atRevision = revision) => action(account, atRevision, type, { company, id });
  assert.equal((await update("f", "visit-cancel")).status, 404);
  assert.equal((await update("e", "visit-check-in")).status, 403);
  assert.equal((await update("b", "visit-check-in", visit.id, (await request("b")).body.revision)).status, 404);
  assert.equal((await update("a", "visit-check-in")).status, 409);
  t.mock.timers.setTime(Date.parse("2026-12-15T00:00:00.000Z"));
  const competing = await Promise.all([update("a", "visit-check-in"), request("a", {
    action: "visit-check-in", revision, values: { company, id: visit.id },
  }, secondClient(db, t))]);
  assert.deepEqual(competing.map(({ status }) => status).sort(), [200, 409]);
  revision = competing.find(({ status }) => status === 200).body.revision;
  assert.equal((await update("e", "visit-cancel")).status, 409);
  assert.deepEqual((await overview("a")).body.companies[0].metrics.visitors, { planned: 0, arrived: 1, departed: 0 });
  const cancelPlan = await plan("e", { visitor: "Fictional second visitor" });
  revision = cancelPlan.body.revision;
  const pending = (await list("a", { day: plannedDay })).body.entries.find(({ status }) => status === "planned");
  const cancelled = await update("e", "visit-cancel", pending.id);
  assert.equal(cancelled.status, 200);
  revision = cancelled.body.revision;
  assert.equal((await update("a", "visit-check-in", pending.id)).status, 409);
  t.mock.timers.setTime(Date.parse("2026-12-16T00:00:00.000Z"));
  assert.equal((await update("a", "visit-check-out")).status, 200);
  const [record] = (await list("a", { reference: visit.reference })).body.entries;
  assert.deepEqual([record.status, record.checkedInAt, record.checkedOutAt],
    ["checked-out", "2026-12-15T00:00:00.000Z", "2026-12-16T00:00:00.000Z"]);
  const audit = (await request("a")).body.data.events.filter(({ record }) => record === visit.id).map(({ action }) => action);
  assert.deepEqual(audit.sort(), ["visit-check-in", "visit-check-out", "visit-create"]);
});

test("assets enforce company allocation, employee receipt, and maintenance before reuse", async (t) => {
  const tenant = "asset-alpha";
  const company = "Shared Company";
  const modules = ["people", "audit", "assets"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]] };
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("asset-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
    [digest(key("f"))]: claims(tenant, "peer", "employee"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "asset-beta", entities: [{ ...beta.entities[0], modules }] }] });
  const list = (account, values = {}) => request(account, { action: "list-assets", values: { entityId: "shared", ...values } });
  const history = (account, id) => request(account, { action: "asset-history", values: { entityId: "shared", id } });
  assert.equal((await list("c")).status, 403);
  assert.equal((await list("a", { entityId: "retail" })).status, 403);

  let revision = (await request("a")).body.revision;
  for (const [account, subjectId] of [["e", "self"], ["f", "peer"]]) {
    const hired = await action("a", revision, "staff", { ...employee(company, subjectId), code: "ASSET-" + account });
    assert.equal(hired.status, 200);
    const person = hired.body.data.staff.find(({ name }) => name === subjectId);
    await provision(db, { tenants: [{ ...group, entities: [], subjects: [
      subject(subjectId, "Sample asset user " + account, [{ role: "employee", entityId: "shared", employeeId: person.id }]),
    ] }] });
    const ready = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Sample" });
    assert.equal(ready.status, 200);
    revision = ready.body.revision;
  }

  const device = { company, tag: "df_lap-01", category: "laptop", name: "Synthetic laptop", siteId: "hq" };
  const register = (account, values = {}) => action(account, revision, "asset-register", { ...device, ...values });
  assert.equal((await register("e")).status, 403);
  assert.equal((await register("a", { siteId: "missing" })).status, 404);
  const saved = await register("a");
  assert.equal(saved.status, 200);
  revision = saved.body.revision;
  assert.equal((await register("a", { tag: "DF_LAP-01" })).status, 409);
  const otherTag = await register("a", { tag: "DFXLAP-01", name: "Different asset" });
  assert.equal(otherTag.status, 200);
  revision = otherTag.body.revision;
  const { entries } = (await list("a", { tag: "DF_lap" })).body;
  assert.equal(entries.length, 1);
  const [asset] = entries;
  assert.deepEqual([asset.tag, asset.state, asset.site], ["DF_LAP-01", "available", "Head Office"]);
  assert.deepEqual((await list("b")).body.entries, []);
  assert.equal((await history("b", asset.id)).status, 404);
  assert.equal((await history("e", asset.id)).status, 404);

  const update = (account, type, fields = {}, db) => request(account, {
    action: type, revision, values: { company, id: asset.id, ...fields },
  }, db);
  assert.equal((await update("a", "asset-allocate", { employeeCode: "missing" })).status, 404);
  const choices = ["asset-e", "asset-f"];
  const attempts = await Promise.all([
    update("a", "asset-allocate", { employeeCode: choices[0] }),
    update("a", "asset-allocate", { employeeCode: choices[1] }, secondClient(db, t)),
  ]);
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409]);
  const [holder, other] = attempts[0].status === 200 ? ["e", "f"] : ["f", "e"];
  revision = attempts.find(({ status }) => status === 200).body.revision;
  assert.equal((await list(holder)).body.entries[0].state, "assigned");
  assert.ok((await request(holder)).body.workspace.inbox.some(({ record, status }) => record === asset.id && status === "Assigned"));
  assert.deepEqual((await request(other)).body.workspace.inbox, []);
  assert.deepEqual((await list(other)).body.entries, []);
  assert.equal((await update(other, "asset-acknowledge")).status, 404);
  assert.equal((await update("a", "asset-retire")).status, 409);
  const accepted = await update(holder, "asset-acknowledge");
  assert.equal(accepted.status, 200);
  revision = accepted.body.revision;
  assert.equal((await update(holder, "asset-acknowledge")).status, 409);
  const requested = await update(holder, "asset-request-return");
  assert.equal(requested.status, 200);
  revision = requested.body.revision;
  assert.ok((await request("a")).body.workspace.inbox.some(({ record, status }) => record === asset.id && status === "Return requested"));
  assert.deepEqual((await request(holder)).body.workspace.inbox, []);
  assert.equal((await update(holder, "asset-return", { condition: "good" })).status, 403);
  const returned = await update("a", "asset-return", { condition: "damaged" });
  assert.equal(returned.status, 200);
  revision = returned.body.revision;
  assert.equal((await list("a", { state: "maintenance" })).body.entries[0].id, asset.id);
  assert.deepEqual((await overview("a")).body.companies[0].metrics.assets, { returnRequested: 0, maintenance: 1 });
  assert.equal((await list(holder)).body.entries[0].state, "returned");
  assert.equal((await update("a", "asset-allocate", { employeeCode: "ASSET-" + other })).status, 409);
  const repaired = await update("a", "asset-ready");
  assert.equal(repaired.status, 200);
  revision = repaired.body.revision;
  const allocated = await update("a", "asset-allocate", { employeeCode: "ASSET-" + other });
  assert.equal(allocated.status, 200);
  assert.equal((await list(holder)).body.entries[0].state, "returned");
  const employeeHistory = (await history(holder, asset.id)).body.entries;
  assert.equal(employeeHistory.length, 1);
  assert.equal(employeeHistory[0].condition, "damaged");
  assert.ok(employeeHistory[0].acknowledgedAt);
  assert.ok(employeeHistory[0].returnRequestedAt);
  const companyHistory = (await history("a", asset.id)).body.entries;
  assert.deepEqual(companyHistory.map(({ employee }) => employee.code), ["ASSET-" + other.toUpperCase(), "ASSET-" + holder.toUpperCase()]);
  assert.equal((await request("a")).body.data.events.filter(({ record }) => record === asset.id).length, 7);
});

test("transport enforces trip capacity, passenger privacy, and departure cutoffs", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T03:00:00.000Z") });
  const tenant = "transport-alpha";
  const company = "Shared Company";
  const modules = ["people", "audit", "transport"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]] };
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("transport-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
    [digest(key("f"))]: claims(tenant, "peer", "employee"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "transport-beta", entities: [{ ...beta.entities[0], modules }] }] });
  const list = (account, values = {}) => request(account, { action: "list-trips", values: { entityId: "shared", ...values } });
  const passengers = (account, id) => request(account, { action: "transport-passengers", values: { entityId: "shared", id } });
  assert.equal((await list("a", { entityId: "retail" })).status, 403);
  assert.equal((await list("c")).status, 403);
  const day = "2026-12-14";
  const template = { company, siteId: "hq", day, departure: "10:00", route: "Fictional shuttle", pickup: "Sample reception", capacity: 1 };
  let revision = (await request("a")).body.revision;
  const schedule = (values = {}) => action("a", revision, "trip-schedule", { ...template, ...values });
  assert.equal((await schedule({ capacity: 0 })).status, 400);
  assert.equal((await schedule({ departure: "09:00" })).status, 400);
  assert.equal((await schedule({ day: "2026-12-32" })).status, 400);
  assert.equal((await schedule({ siteId: "elsewhere" })).status, 404);
  const trip = await schedule();
  assert.equal(trip.status, 200);
  revision = trip.body.revision;
  assert.equal((await schedule()).status, 409);
  const secondTrip = await schedule({ departure: "11:00", capacity: 2 });
  assert.equal(secondTrip.status, 200);
  revision = secondTrip.body.revision;
  const [first, second] = (await list("a")).body.entries;
  assert.deepEqual([first.route, first.pickup, first.site, first.reserved], [template.route, template.pickup, "Head Office", 0]);
  assert.deepEqual((await list("b")).body.entries, []);
  assert.equal((await passengers("b", first.id)).status, 404);

  for (const [account, subjectId] of [["e", "self"], ["f", "peer"]]) {
    const hired = await action("a", revision, "staff", { ...employee(company, subjectId), code: "TRIP-" + account });
    assert.equal(hired.status, 200);
    const person = hired.body.data.staff.find(({ name }) => name === subjectId);
    await provision(db, { tenants: [{ ...group, entities: [], subjects: [
      subject(subjectId, "Sample shuttle user " + account, [{ role: "employee", entityId: "shared", employeeId: person.id }]),
    ] }] });
    assert.equal((await action(account, hired.body.revision, "trip-reserve", { company, id: first.id })).status, 403);
    const ready = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Sample" });
    assert.equal(ready.status, 200);
    revision = ready.body.revision;
  }

  const change = (account, action, id = first.id, connection) => request(account, {
    action, revision, values: { company, id },
  }, connection);
  const competing = await Promise.all([change("e", "trip-reserve"), change("f", "trip-reserve", first.id, secondClient(db, t))]);
  assert.deepEqual(competing.map(({ status }) => status).sort(), [200, 409]);
  const [holder, other] = competing[0].status === 200 ? ["e", "f"] : ["f", "e"];
  revision = competing.find(({ status }) => status === 200).body.revision;
  const [otherTrip] = (await list(other)).body.entries;
  assert.equal(otherTrip.canReserve, false);
  assert.equal(otherTrip.reserved, 1);
  assert.equal(otherTrip.mine, false);
  assert.ok(!Object.hasOwn(otherTrip, "passengers"));
  const [myTrip] = (await list(holder)).body.entries;
  assert.equal(myTrip.canRelease, true);
  assert.equal((await passengers(holder, first.id)).status, 403);
  assert.deepEqual((await passengers("a", first.id)).body.entries.map(({ code }) => code), ["TRIP-" + holder.toUpperCase()]);
  assert.equal((await change(other, "trip-release")).status, 404);
  assert.equal((await change(holder, "trip-cancel")).status, 403);
  assert.equal((await change(other, "trip-reserve")).status, 409);
  const released = await change(holder, "trip-release");
  revision = released.body.revision;
  assert.equal((await list(other)).body.entries[0].canReserve, true);
  const reserved = await change(other, "trip-reserve", second.id);
  revision = reserved.body.revision;
  assert.equal((await change(other, "trip-reserve", second.id)).status, 409);
  const cancelled = await change("a", "trip-cancel", second.id);
  assert.equal(cancelled.status, 200);
  revision = cancelled.body.revision;
  const cancelledTrip = (await list(other)).body.entries[1];
  assert.ok(cancelledTrip.cancelledAt);
  assert.equal(cancelledTrip.canRelease, false);
  assert.ok((await request(other)).body.workspace.inbox.some(({ record, destination }) => record === second.id && destination === "Transport"));
  assert.deepEqual((await request(holder)).body.workspace.inbox, []);
  assert.equal((await change(holder, "trip-reserve", second.id)).status, 409);
  assert.equal((await passengers("a", second.id)).body.entries.length, 1);
  assert.deepEqual((await overview("a")).body.companies[0].metrics.transport, { trips: 1, capacity: 1, reserved: 0 });
  t.mock.timers.setTime(Date.parse("2026-12-14T04:00:00.000Z"));
  assert.equal((await change(holder, "trip-reserve")).status, 409);
});

test("missing meal claims require a recorded Yes and keep decisions company-scoped", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T04:00:00.000Z") });
  const tenant = "meals-alpha";
  const company = "Shared Company";
  const modules = ["people", "audit", "lunch"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]] };
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("meals-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
    [digest(key("f"))]: claims(tenant, "peer", "employee"),
  });
  await provision(db, { tenants: [
    group, { ...beta, id: "meals-beta", entities: [{ ...beta.entities[0], modules }] },
  ] });
  const day = "2026-12-14";
  const previous = "2026-12-13";
  const list = (account, values = {}) => request(account, {
    action: "list-lunch-claims", values: { entityId: "shared", from: previous, through: day, ...values },
  });
  assert.equal((await list("c")).status, 403);
  assert.equal((await list("a", { entityId: "retail" })).status, 403);
  assert.equal((await list("a", { through: "2026-12-15" })).status, 400);

  let revision = (await request("a")).body.revision;
  for (const [account, subjectId] of [["e", "self"], ["f", "peer"]]) {
    const hired = await action("a", revision, "staff", { ...employee(company, subjectId), code: "MEAL-" + account });
    assert.equal(hired.status, 200);
    const person = hired.body.data.staff.find(({ name }) => name === subjectId);
    await provision(db, { tenants: [{ ...group, entities: [], subjects: [
      subject(subjectId, "Sample meal user " + account, [{ role: "employee", entityId: "shared", employeeId: person.id }]),
    ] }] });
    const ready = await action("a", hired.body.revision, "activate", { company, id: person.id, documents: "Sample" });
    assert.equal(ready.status, 200);
    revision = ready.body.revision;
  }
  const submit = (account, date = day) => action(account, revision, "lunch-claim-submit", { company, day: date, message: "Synthetic meal missing" });
  const yes = await action("e", revision, "lunch-respond", { company, day, choice: "yes" });
  const no = await action("f", yes.body.revision, "lunch-respond", { company, day, choice: "no" });
  revision = no.body.revision;
  assert.deepEqual((await list("e")).body.eligibleDays, []);
  assert.equal((await submit("e")).status, 409);
  t.mock.timers.setTime(Date.parse("2026-12-14T05:00:00.000Z"));
  assert.deepEqual((await list("e")).body.eligibleDays, [day]);
  assert.deepEqual((await list("f")).body.eligibleDays, []);
  assert.equal((await submit("f")).status, 409);
  assert.equal((await submit("e", previous)).status, 409);
  assert.equal((await submit("a")).status, 403);
  const filed = await submit("e");
  assert.equal(filed.status, 200);
  revision = filed.body.revision;
  assert.equal((await submit("e")).status, 409);
  assert.deepEqual((await list("e")).body.eligibleDays, []);
  assert.deepEqual((await list("f")).body.entries, []);
  assert.deepEqual((await list("b")).body.entries, []);
  const [claim] = (await list("a", { status: "pending" })).body.entries;
  assert.ok((await request("a")).body.workspace.inbox.some(({ record, status }) => record === claim.id && status === "Pending"));
  assert.deepEqual((await request("e")).body.workspace.inbox, []);

  const review = (account, action, db, atRevision = revision) => request(account, {
    action, revision: atRevision, values: { company, id: claim.id, message: "Fictional kitchen register checked" },
  }, db);
  assert.equal((await review("e", "lunch-claim-confirm")).status, 403);
  assert.equal((await review("b", "lunch-claim-confirm", undefined, (await request("b")).body.revision)).status, 404);
  const outcomes = await Promise.all([review("a", "lunch-claim-confirm"), review("a", "lunch-claim-decline", secondClient(db, t))]);
  assert.deepEqual(outcomes.map(({ status }) => status).sort(), [200, 409]);
  revision = outcomes.find(({ status }) => status === 200).body.revision;
  const [personal] = (await list("e")).body.entries;
  assert.equal(personal.status, outcomes[0].status === 200 ? "confirmed" : "declined");
  assert.equal(personal.decisionNote, "Fictional kitchen register checked");
  assert.ok((await request("e")).body.workspace.inbox.some(({ record, destination, day: date }) =>
    record === claim.id && destination === "Lunch" && date === day));
  assert.deepEqual((await request("f")).body.workspace.inbox, []);
  assert.equal((await review("a", "lunch-claim-confirm")).status, 409);
  const events = (await request("a")).body.data.events.filter(({ record }) => record === claim.id);
  assert.equal(events.length, 2);
});

test("Learning Hub publishes immutable courses and records company-scoped employee completion", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T08:00:00.000Z") });
  const tenant = "learning-alpha";
  const company = "Shared Company";
  const modules = ["people", "learning", "audit"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]] };
  const db = await database();
  await provision(db, { tenants: [group, { ...beta, id: "learning-beta", entities: [{ ...beta.entities[0], modules }] }] });
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("learning-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("e"))]: claims(tenant, "learner", "employee"),
    [digest(key("f"))]: claims(tenant, "peer", "employee"),
  });
  let revision = (await request("a")).body.revision;
  const change = async (name, fields) => {
    const result = await action("a", revision, name, { company, ...fields });
    if (result.status === 200) revision = result.body.revision;
    return result;
  };
  const people = [];
  for (const [index, subjectId] of ["learner", "peer"].entries()) {
    const code = "LEARN-0" + (index + 1);
    const hired = await change("staff", { ...employee(company, "Fictional " + subjectId), code });
    assert.equal(hired.status, 200);
    const person = hired.body.data.staff.find((entry) => entry.code === code);
    assert.equal((await change("activate", { id: person.id, documents: "Synthetic" })).status, 200);
    people.push(subject(subjectId, person.name, [{ role: "employee", entityId: "shared", employeeId: person.id }]));
  }
  await provision(db, { tenants: [{ ...group, entities: [], subjects: people }] });
  const read = (account, name, values = {}, connection) => request(account, { action: name, values: { entityId: "shared", ...values } }, connection);
  const content = { title: "Fictional stock handover", description: "Practice with fictional stock records.", lessons: ["Count inventory.", "Check receipts."] };
  assert.equal((await change("course-create", { ...content, lessons: [] })).status, 400);
  assert.equal((await change("course-create", content)).status, 200);
  const [draft] = (await read("a", "course-list", { status: "draft" })).body.entries;
  const id = draft.id;
  assert.equal((await read("c", "course-list")).status, 403);
  assert.deepEqual((await read("e", "course-list")).body.entries, []);
  assert.equal((await read("e", "course-detail", { id })).status, 404);
  assert.equal((await read("b", "course-detail", { id })).status, 404);
  const assignment = { id, employeeCode: "LEARN-01", dueOn: "2026-12-15" };
  assert.equal((await change("course-assign", assignment)).status, 409);
  assert.equal((await change("course-edit", { ...content, id, title: "Updated fictional course" })).status, 200);
  assert.equal((await change("course-publish", { id })).status, 200);
  assert.equal((await change("course-edit", { ...content, id })).status, 409);
  assert.equal((await change("course-assign", { ...assignment, dueOn: "2026-12-13" })).status, 400);
  assert.equal((await change("course-assign", { ...assignment, employeeCode: "UNKNOWN" })).status, 404);
  assert.equal((await change("course-assign", assignment)).status, 200);
  const reminder = (await request("e")).body.workspace.inbox.find(({ record }) => record === id);
  assert.deepEqual([reminder.destination, reminder.requiresAction, reminder.dueAt], ["Learning Hub", true, "2026-12-15T17:59:59.999Z"]);
  assert.equal((await request("f")).body.workspace.inbox.some(({ record }) => record === id), false);
  assert.equal((await action("e", revision, "inbox-read", { id: reminder.id, company })).status, 404);
  assert.equal((await change("course-assign", assignment)).status, 409);
  const mine = await read("e", "course-detail", { id });
  assert.deepEqual(mine.body.course.lessons, content.lessons);
  assert.equal(mine.body.entries, undefined);
  assert.equal((await read("f", "course-detail", { id })).status, 404);
  assert.equal((await read("f", "course-lesson-complete", { id, lesson: 1, employeeId: people[0].grants[0].employeeId })).status, 404);
  assert.equal((await read("a", "course-lesson-complete", { id, lesson: 1 })).status, 403);
  assert.deepEqual((await read("e", "course-history")).body.entries, []);
  assert.equal((await read("a", "course-history")).status, 403);
  assert.equal((await read("e", "course-lesson-complete", { id, lesson: 2 })).status, 409);
  const mark = (lesson, connection) => read("e", "course-lesson-complete", { id, lesson }, connection);
  const [first, repeated] = await Promise.all([mark(1), mark(1, secondClient(db, t))]);
  assert.deepEqual([first.body.completedLessons, first.body.completedAt], [1, null]);
  assert.deepEqual(repeated.body, first.body);
  assert.equal((await change("course-archive", { id })).status, 200);
  assert.equal((await change("course-assign", { ...assignment, employeeCode: "LEARN-02" })).status, 409);
  t.mock.timers.setTime(Date.parse("2026-12-16T08:00:00.000Z"));
  assert.equal((await request("e")).body.workspace.inbox.find(({ record }) => record === id).overdue, true);
  const completed = (await mark(2)).body;
  assert.equal(completed.completedLessons, 2);
  assert.equal(completed.completedAt, "2026-12-16T08:00:00.000Z");
  assert.equal(completed.workspace.inbox.some(({ record }) => record === id), false);
  assert.deepEqual((await mark(2)).body, completed);
  assert.equal((await read("e", "course-list")).body.entries[0].status, "archived");
  const roster = (await read("a", "course-detail", { id })).body;
  assert.deepEqual(roster.totals, { assigned: 1, completed: 1 });
  assert.deepEqual(roster.entries.map(({ employeeName, completedAt }) => [employeeName, completedAt]), [["Fictional learner", completed.completedAt]]);
  const certificateId = roster.entries[0].certificateId;
  assert.match(certificateId, /^[a-f0-9-]{36}$/);
  const certificate = (await read("e", "course-certificate", { id: certificateId })).body.certificate;
  assert.deepEqual([certificate.employeeName, certificate.title, certificate.company, certificate.completedAt, certificate.issuedAt],
    ["Fictional learner", "Updated fictional course", company, completed.completedAt, completed.completedAt]);
  assert.deepEqual((await read("e", "course-history")).body.entries.map(({ id }) => id), [certificateId]);
  assert.equal((await read("f", "course-certificate", { id: certificateId })).status, 404);
  assert.equal((await read("b", "course-certificate", { id: certificateId })).status, 404);
  assert.equal((await read("c", "course-certificate", { id: certificateId })).status, 403);
  assert.equal((await read("a", "course-certificate", { id: certificateId })).status, 200);

  await db.tx(async (tx) => {
    await tx.run(`INSERT INTO tickyone_course (tenant_id,entity_id,id,title,description,lessons,lesson_count,status,created_at)
      VALUES (?,'shared','legacy-course','Older sample course','Fixture','["Sample"]',1,'published','2026-01-01T00:00:00.000Z')`, [tenant]);
    await tx.run(`INSERT INTO tickyone_course_assignment
      (tenant_id,entity_id,course_id,employee_id,employee_name,due_on,assigned_at,completed_lessons,completed_at)
      VALUES (?,'shared','legacy-course',?,'Fictional peer','2026-01-03','2026-01-01T00:00:00.000Z',1,'2026-01-02T00:00:00.000Z')`,
    [tenant, people[1].grants[0].employeeId]);
    const { backfill } = require("../hr/foundation/migrations/045-course-certificates");
    await backfill(tx);
    await backfill(tx);
  });
  const [oldCertificate] = (await read("f", "course-history")).body.entries;
  assert.equal(oldCertificate.completedAt, "2026-01-02T00:00:00.000Z");
  assert.equal(oldCertificate.issuedAt, completed.completedAt);
  assert.equal((await read("e", "course-history")).body.entries[0].id, certificateId);

  assert.equal((await change("course-certificate-revoke", { id: certificateId, reason: "Fictional issuance correction" })).status, 200);
  assert.equal((await change("course-certificate-revoke", { id: certificateId, reason: "Retry" })).status, 409);
  const revoked = (await read("e", "course-certificate", { id: certificateId })).body.certificate;
  assert.equal(revoked.revokedAt, completed.completedAt);
  assert.equal(revoked.revocationReason, undefined);
  assert.equal((await read("a", "course-certificate", { id: certificateId })).body.certificate.revocationReason, "Fictional issuance correction");
  assert.equal((await mark(2)).body.completedAt, completed.completedAt);
  assert.equal((await read("e", "course-history")).body.entries[0].revokedAt, completed.completedAt);
  const audit = await db.all("SELECT action FROM tickyone_audit WHERE tenant_id=? AND action LIKE 'course-%complete' ORDER BY action", [tenant]);
  assert.deepEqual(audit.map(({ action }) => action), ["course-complete", "course-lesson-complete"]);
});

test("assessed courses require lessons and a released passing Exam Studio result", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T10:00:00.000Z") });
  const tenant = "assessment-alpha";
  const company = "Shared Company";
  const modules = ["people", "learning", "exams"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]],
    subjects: [...alpha.subjects, subject("second-review", "Fictional appeals reviewer", grants("reviewer", "shared"))] };
  const db = await database();
  await provision(db, { tenants: [group] });
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("e"))]: claims(tenant, "learner", "employee"),
    [digest(key("f"))]: claims(tenant, "second-review", "reviewer"),
  });
  let revision = (await request("a")).body.revision;
  const change = async (name, values, account = "a") => {
    const response = await action(account, revision, name, { company, ...values });
    if (response.status === 200) revision = response.body.revision;
    return response;
  };
  const read = (account, name, values = {}, connection) => request(account, { action: name, values: { entityId: "shared", ...values } }, connection);
  const hired = await change("staff", { ...employee(company, "Fictional trainee"), code: "ASSESS-01" });
  const person = hired.body.data.staff[0];
  assert.equal((await change("activate", { id: person.id, documents: "Synthetic" })).status, 200);
  await provision(db, { tenants: [{ ...group, entities: [], subjects: [
    subject("learner", person.name, [{ role: "employee", entityId: "shared", employeeId: person.id }]),
  ] }] });
  const draft = { title: "Sample required assessment", description: "Fictional company course.", lessons: ["Review the sample."], passPercent: 75 };
  assert.equal((await change("course-create", { ...draft, passPercent: 101 })).status, 400);
  assert.equal((await change("course-create", draft)).status, 200);
  const [{ id }] = (await read("a", "course-list")).body.entries;
  assert.equal((await change("course-publish", { id })).status, 200);
  assert.equal((await change("course-assign", { id, employeeCode: person.code, dueOn: "2026-12-15" })).status, 200);
  const claimCertificate = (connection) => read("e", "course-certificate-claim", { id }, connection);
  assert.equal((await claimCertificate()).status, 409);
  assert.equal((await read("e", "course-lesson-complete", { id, lesson: 1 })).status, 200);
  assert.equal((await claimCertificate()).status, 409);
  assert.equal((await read("e", "course-history")).body.entries.length, 0);
  assert.equal((await request("e")).body.workspace.inbox.find(({ record }) => record === id).status, "Assessment required");

  assert.equal((await change("exam-question-create", { category: "Audit", kind: "mcq", prompt: "Which fictional source is correct?",
    points: 4, choices: ["Validated ledger", "Blank slip"], correctChoice: 0 })).status, 200);
  assert.equal((await change("exam-question-create", { category: "Audit", kind: "written", prompt: "Describe the sample evidence.",
    rubric: "Award points for checkable evidence.", points: 4 })).status, 200);
  const questions = (await read("a", "exam-bank-list")).body.entries;
  const written = questions.find(({ kind }) => kind === "written");
  for (const question of questions) assert.equal((await change("exam-question-approve", { id: question.id }, "c")).status, 200);
  for (const title of ["Sample first paper", "Sample repeat paper"]) {
    assert.equal((await change("exam-paper-schedule", { title, opens: "2026-12-14T16:10", closes: "2026-12-14T16:30",
      minutes: 10, questions: questions.map(({ id }) => id) })).status, 200);
  }
  const papers = (await read("a", "exam-paper-list")).body.entries;
  const courseAssignment = { courseId: id, employeeId: person.id };
  assert.equal((await change("exam-invite", { paperId: papers[0].id, roll: "INVALID", courseAssignment: { ...courseAssignment, employeeId: "missing" } })).status, 404);
  const invites = [];
  for (const [index, paper] of papers.entries()) {
    const invitation = await change("exam-invite", { paperId: paper.id, roll: "COURSE-" + index, courseAssignment });
    assert.equal(invitation.status, 200);
    const [enrolled] = (await read("a", "exam-roster", { paperId: paper.id })).body.entries;
    assert.equal(enrolled.candidate, person.name);
    invites.push({ code: invitation.body.invitationCode, id: enrolled.id });
    assert.equal((await change("exam-invite", { paperId: paper.id, roll: "DUPLICATE", courseAssignment })).status, 409);
  }
  const course = async () => (await read("e", "course-detail", { id })).body.course;
  assert.ok(!(await course()).assessments.some((entry) => Object.hasOwn(entry, "score")));
  assert.ok(!JSON.stringify(await course()).includes(invites[0].code));
  const candidate = (code, name, values) => handle({ method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + code }, body: { action: "exam-candidate-" + name, values } });
  t.mock.timers.setTime(Date.parse("2026-12-14T10:10:00.000Z"));
  for (const [index, { code }] of invites.entries()) {
    const started = await candidate(code, "start");
    const entry = started.body.questions.find(({ kind }) => kind === "mcq");
    const choice = entry.choices.indexOf(index ? "Validated ledger" : "Blank slip");
    assert.equal((await candidate(code, "submit", { revision: 0,
      edits: [{ id: entry.id, answer: choice }, { id: written.id, answer: "Sample evidence." }] })).status, 200);
  }
  assert.equal((await claimCertificate()).status, 409);
  t.mock.timers.setTime(Date.parse("2026-12-14T10:31:00.000Z"));
  for (const invitation of invites) assert.equal((await change("exam-grade", { id: invitation.id,
    grades: { [written.id]: { score: 4, note: "Fictional evidence was reviewed." } } }, "c")).status, 200);
  assert.equal((await change("exam-release", { id: invites[0].id })).status, 200);
  assert.equal((await claimCertificate()).status, 409);
  assert.ok((await course()).assessments.some(({ status }) => status === "Below pass mark"));
  assert.equal((await change("exam-release", { id: invites[1].id })).status, 200);
  assert.equal((await course()).canClaim, true);
  const results = await Promise.all([claimCertificate(), claimCertificate(secondClient(db, t))]);
  assert.deepEqual(results.map(({ status }) => status), [200, 200]);
  const [result] = results;
  assert.equal(result.body.certificateId, results[1].body.certificateId);
  assert.ok(!result.body.workspace.inbox.some(({ record }) => record === id));
  assert.equal((await read("e", "course-history")).body.entries.length, 1);
  const verify = () => read("e", "course-certificate", { id: result.body.certificateId });
  assert.equal((await verify()).body.certificate.assessmentValid, true);
  assert.equal((await candidate(invites[1].code, "appeal", { reason: "Review the fictional evidence." })).status, 200);
  assert.equal((await change("exam-appeal-adjust", { id: invites[1].id, note: "A source was missing.",
    grades: { [written.id]: { score: 1, note: "Only one fictional source could be verified." } } }, "f")).status, 200);
  assert.equal((await verify()).body.certificate.assessmentValid, true);
  assert.equal((await change("exam-appeal-publish", { id: invites[1].id })).status, 200);
  assert.equal((await verify()).body.certificate.assessmentValid, false);
  assert.equal((await change("exam-revoke", { id: invites[1].id })).status, 200);
  assert.equal((await verify()).body.certificate.assessmentValid, false);
});

test("written exam drafts send only topic settings and stay out of the question bank until submitted", async (t) => {
  const tenant = "draft-alpha";
  const db = await database();
  const modules = ["exams"];
  const operator = claims(tenant, "operator", "hr");
  const administrator = subject("draft-admin", "Draft usage admin", [{ role: "tenant-admin" }]);
  await provision(db, { tenants: [
    { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]], subjects: [...alpha.subjects, administrator] },
    { ...beta, id: "draft-beta", entities: [{ ...beta.entities[0], modules }] },
  ] });
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: operator,
    [digest(key("b"))]: claims("draft-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("d"))]: claims(tenant, "operator", "reviewer"),
    [digest(key("f"))]: claims(tenant, "draft-admin", "tenant-admin"),
  });
  const values = { entityId: "shared", category: "Audit evidence", language: "Bangla", points: 6, useProvider: false };
  const draft = (account, patch = {}) => request(account, { action: "exam-question-draft", values: { ...values, ...patch } });
  const usage = () => request("f", { action: "list-ai-operations" });
  const list = () => request("a", { action: "exam-bank-list", values: { entityId: "shared" } });
  const before = await list();
  assert.equal((await draft("c")).status, 403);
  assert.equal((await draft("a", { entityId: "retail" })).status, 403);
  assert.equal((await draft("a", { points: 0 })).status, 400);
  const local = await draft("a");
  assert.equal(local.status, 200);
  assert.equal(local.body.mode, "template");
  assert.match(local.body.question.prompt, /কাল্পনিক/);
  assert.equal((await usage()).body.calls, 0);

  for (const [name, value] of Object.entries({
    TICKYONE_EXAM_AI_TENANT: tenant, TICKYONE_EXAM_AI_MODEL: "synthetic-draft-model", OPENAI_API_KEY: "synthetic-value",
  })) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => { if (previous === undefined) delete process.env[name]; else process.env[name] = previous; });
  }
  assert.equal((await draft("b", { useProvider: true })).body.providerStatus, "unavailable");
  const { prepare, draft: generate } = require("../hr/foundation/exam-drafts");
  const prepareMock = () => db.tx((tx) => prepare(tx, operator, [{ id: "shared", modules }], { ...values, useProvider: true }));
  const result = await generate(await prepareMock(), db, async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const payload = JSON.parse(options.body);
    assert.deepEqual(JSON.parse(payload.input[1].content), { category: values.category, language: "Bangla", points: 6 });
    assert.equal(payload.store, false);
    return { ok: true, json: async () => ({ status: "completed", output: [{ type: "message", content: [
      { type: "output_text", text: JSON.stringify({ prompt: "কাল্পনিক ভাউচার যাচাইয়ের ধাপ লিখুন।",
        criteria: [{ evidence: "ধাপ", points: 3 }, { evidence: "প্রমাণ", points: 3 }] }) },
    ] }] }) };
  });
  assert.equal(result.mode, "model");
  assert.equal(result.question.rubric, "3 নম্বর · ধাপ\n3 নম্বর · প্রমাণ");
  assert.deepEqual((await list()).body.entries, before.body.entries);
  const fallback = await generate(await prepareMock(), db, async () => ({
    ok: true, json: async () => ({ status: "completed", output: [{ type: "message", content: [{ type: "output_text",
      text: JSON.stringify({ prompt: "Synthetic question", criteria: [{ evidence: "Wrong total", points: 4 }] }) }] }] }),
  }));
  assert.deepEqual([fallback.mode, fallback.providerStatus], ["template", "fallback"]);
  const runs = (await usage()).body;
  assert.equal(runs.calls, 2);
  assert.deepEqual(new Set(runs.entries.map(({ feature, sourceCount, outcome }) => [feature, sourceCount, outcome].join(":"))),
    new Set(["exam-drafts:0:answered", "exam-drafts:0:invalid_response"]));

  const initial = await request("a");
  const submitted = await action("a", initial.body.revision, "exam-question-create", { ...result.question, company: "Shared Company" });
  assert.equal(submitted.status, 200);
  const [question] = (await list()).body.entries;
  assert.equal(question.status, "pending");
  const confirm = (account) => action(account, submitted.body.revision, "exam-question-approve", { id: question.id, company: "Shared Company" });
  assert.equal((await confirm("d")).status, 403);
  assert.equal((await confirm("c")).status, 200);
});

test("exam papers use moderated questions and isolate timed candidate attempts and results", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T05:00:00.000Z") });
  const tenant = "exam-alpha";
  const company = "Shared Company";
  const modules = ["audit", "exams"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]],
    subjects: [...alpha.subjects, subject("appeals", "Sample appeals reviewer", grants("reviewer", "shared"))] };
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("exam-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("d"))]: claims(tenant, "operator", "reviewer"),
    [digest(key("f"))]: claims(tenant, "appeals", "reviewer"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "exam-beta", entities: [{ ...beta.entities[0], modules }] }] });
  const reader = (account, action, values = {}) => request(account, { action, values: { entityId: "shared", ...values } });
  let revision = (await request("a")).body.revision;
  const change = async (account, name, values, updateRevision = true) => {
    const result = await action(account, revision, name, { company, ...values });
    if (result.status === 200 && updateRevision) revision = result.body.revision;
    return result;
  };
  const mcq = { category: "Audit", kind: "mcq", prompt: "Which record supports the balance?", points: 4,
    choices: ["Supporting ledger", "Cover page"], correctChoice: 0 };
  const written = { category: "Audit", kind: "written", prompt: "Explain how you would reconcile two totals.", points: 6,
    rubric: "Allocate points for a checkable method, supporting evidence and a conclusion." };
  assert.equal((await reader("a", "exam-bank-list", { entityId: "retail" })).status, 403);
  assert.equal((await change("a", "exam-question-create", { ...mcq, choices: ["A", "a"] })).status, 400);
  assert.equal((await change("a", "exam-question-create", mcq)).status, 200);
  assert.equal((await change("a", "exam-question-create", written)).status, 200);
  const questions = (await reader("a", "exam-bank-list")).body.entries;
  const ids = questions.map(({ id }) => id);
  assert.deepEqual((await reader("b", "exam-bank-list")).body.entries, []);
  const paper = { title: "Fictional audit exam", opens: "2026-12-14T11:10", closes: "2026-12-14T11:40", minutes: 15, questions: ids };
  assert.equal((await change("a", "exam-paper-schedule", paper)).status, 409);
  assert.equal((await change("d", "exam-question-approve", { id: ids[0] })).status, 403);
  for (const id of ids) assert.equal((await change("c", "exam-question-approve", { id })).status, 200);
  assert.equal((await change("a", "exam-paper-schedule", paper)).status, 200);
  assert.equal((await change("a", "exam-question-retire", { id: ids[0] })).status, 200);
  const [scheduled] = (await reader("a", "exam-paper-list")).body.entries;
  assert.equal(scheduled.questions, 2);
  assert.equal((await change("a", "exam-paper-schedule", paper)).status, 409);
  const invite = (roll, candidate) => change("a", "exam-invite", { paperId: scheduled.id, candidate, roll });
  const first = await invite("SAMPLE-1", "Fictional candidate one");
  const second = await invite("SAMPLE-2", "Fictional candidate two");
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.match(first.body.invitationCode, /^exam_[a-f0-9]{64}$/);
  assert.equal((await invite("sample-1", "Duplicate roll")).status, 409);
  const roster = (await reader("a", "exam-roster", { paperId: scheduled.id })).body.entries;
  assert.equal(roster.length, 2);
  assert.ok(!JSON.stringify(roster).includes(first.body.invitationCode));
  assert.equal((await reader("b", "exam-roster", { paperId: scheduled.id })).status, 404);
  const candidate = (code, action = "exam-candidate-status", values, db = undefined) => {
    const input = { method: "POST", headers: { authorization: "Bearer " + code, "content-type": "application/json" }, body: { action, values } };
    return db ? foundation.handle(input, async () => db) : handle(input);
  };
  const code = first.body.invitationCode;
  const secondCode = second.body.invitationCode;
  assert.equal((await candidate(code)).body.state, "waiting");
  assert.equal((await candidate(code, "exam-candidate-start")).status, 409);
  assert.equal((await candidate(code, "exam-bank-list", { entityId: "shared" })).status, 403);
  assert.equal((await request("a", { action: "exam-candidate-status" })).status, 403);
  t.mock.timers.setTime(Date.parse("2026-12-14T05:10:00.000Z"));
  const starts = await Promise.all([candidate(code, "exam-candidate-start"),
    candidate(code, "exam-candidate-start", undefined, secondClient(db, t))]);
  assert.deepEqual(starts.map(({ status }) => status), [200, 200]);
  const started = starts[0].body;
  assert.deepEqual(starts[1].body.questions, started.questions);
  assert.equal(started.deadlineAt, "2026-12-14T05:25:00.000Z");
  assert.ok(!JSON.stringify(started).includes(written.rubric));
  assert.ok(started.questions.every((question) => !Object.hasOwn(question, "correctChoice")));
  const multiple = started.questions.find(({ kind }) => kind === "mcq");
  const essay = started.questions.find(({ kind }) => kind === "written");
  const edits = [{ id: multiple.id, answer: multiple.choices.indexOf("Supporting ledger") }, { id: essay.id, answer: "Synthetic explanation." }];
  const saves = await Promise.all([candidate(code, "exam-candidate-save", { revision: 0, edits }),
    candidate(code, "exam-candidate-save", { revision: 0, edits }, secondClient(db, t))]);
  assert.deepEqual(saves.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(saves.find(({ status }) => status === 200).body.revision, 1);
  assert.equal((await candidate(code)).body.revision, 1);
  assert.equal((await candidate(secondCode)).body.state, "ready");
  const secondStarted = await candidate(secondCode, "exam-candidate-start");
  assert.ok(secondStarted.body.questions.every(({ answer }) => answer === null));
  const replacement = await change("a", "exam-renew-code", { id: roster[1].id });
  assert.equal(replacement.status, 200);
  assert.equal((await candidate(secondCode)).status, 403);
  assert.equal((await candidate(replacement.body.invitationCode)).body.state, "working");
  const submitted = await candidate(code, "exam-candidate-submit", { revision: 1, edits: [] });
  assert.equal(submitted.body.state, "submitted");
  assert.equal(submitted.body.result, undefined);
  assert.equal((await candidate(code, "exam-candidate-appeal", { reason: "Synthetic review request." })).status, 409);
  assert.equal((await candidate(code, "exam-candidate-submit", { revision: 1, edits })).body.submittedAt, submitted.body.submittedAt);
  const review = (await reader("c", "exam-review", { id: roster[0].id })).body;
  assert.equal(review.mcqPoints, 4);
  assert.equal(review.written[0].answer, "Synthetic explanation.");
  const grades = { [essay.id]: { score: 5, note: "A reproducible check and reasoned conclusion." } };
  assert.equal((await change("d", "exam-grade", { id: roster[0].id, grades })).status, 403);
  assert.equal((await change("c", "exam-grade", { id: roster[0].id, grades })).status, 200);
  assert.equal((await change("a", "exam-release", { id: roster[0].id })).status, 409);
  t.mock.timers.setTime(Date.parse("2026-12-14T05:27:00.000Z"));
  const expired = await candidate(replacement.body.invitationCode, "exam-candidate-save", { revision: 0, edits });
  assert.equal(expired.body.submittedByTimer, true);
  assert.equal(expired.body.submittedAt, "2026-12-14T05:25:00.000Z");
  assert.equal(expired.body.saved, false);
  t.mock.timers.setTime(Date.parse("2026-12-14T05:41:00.000Z"));
  assert.equal((await change("a", "exam-release", { id: roster[0].id })).status, 200);
  const released = (await candidate(code)).body;
  assert.deepEqual([released.result.score, released.result.maxPoints], [9, 10]);
  assert.equal(released.questions, undefined);
  const id = roster[0].id;
  const reason = "Please review the reconciliation steps.";
  const appeal = await candidate(code, "exam-candidate-appeal", { reason });
  assert.deepEqual([appeal.status, appeal.body.appeal.status, appeal.body.appeal.reason], [200, "pending", reason]);
  assert.equal((await candidate(code, "exam-candidate-appeal", { reason: "Retry" })).body.appeal.reason, reason);
  const pendingRows = await reader("f", "exam-roster", { paperId: scheduled.id, appealsOnly: true });
  assert.deepEqual(pendingRows.body.entries.map(({ roll, appealStatus }) => [roll, appealStatus]), [["SAMPLE-1", "pending"]]);
  assert.equal((await candidate(replacement.body.invitationCode)).body.appeal, undefined);
  assert.equal((await change("c", "exam-appeal-uphold", { id, note: "Reason" })).status, 403);
  assert.equal((await change("d", "exam-appeal-uphold", { id, note: "Reason" })).status, 403);
  assert.equal((await change("a", "exam-appeal-publish", { id })).status, 409);
  assert.equal((await reader("b", "exam-review", { id })).status, 404);
  const pending = (await reader("f", "exam-review", { id })).body;
  assert.equal(pending.canReviewAppeal, true);
  assert.deepEqual(pending.appeal.originalGrades, grades);
  assert.equal((await change("f", "exam-appeal-adjust", { id, note: "No score change.", grades })).status, 400);
  const note = "The method omits a reconciliation step.";
  const revised = { [essay.id]: { score: 3, note: "Check the opening balance." } };
  assert.equal((await change("f", "exam-appeal-adjust", { id, note, grades: revised })).status, 200);
  const withheld = (await candidate(code)).body;
  assert.deepEqual([withheld.result.score, withheld.appeal.status, withheld.appeal.note], [9, "pending", undefined]);
  assert.equal((await change("a", "exam-appeal-publish", { id })).status, 200);
  const adjusted = (await candidate(code)).body;
  assert.deepEqual([adjusted.result.score, adjusted.appeal.status, adjusted.appeal.note], [7, "adjusted", note]);
  const recorded = (await reader("a", "exam-review", { id })).body.appeal;
  assert.deepEqual([recorded.originalGrades, recorded.revisedGrades], [grades, revised]);
  assert.equal((await change("a", "exam-appeal-publish", { id })).status, 409);
  assert.deepEqual((await reader("a", "exam-roster", { paperId: scheduled.id, appealsOnly: true })).body.entries, []);
  assert.equal((await change("a", "exam-revoke", { id: roster[1].id })).status, 200);
  assert.equal((await candidate(replacement.body.invitationCode)).status, 403);
});

test("policy versions and cited answers enforce document audiences and provider consent", async (t) => {
  const tenant = "policy-alpha";
  const company = "Shared Company";
  const modules = ["people", "knowledge", "audit"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]], subjects: [
    ...alpha.subjects, subject("second", "Sample second HR reviewer", grants("hr", "shared")),
  ] };
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("policy-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("d"))]: claims(tenant, "operator", "reviewer"),
    [digest(key("e"))]: claims(tenant, "self", "employee"),
    [digest(key("f"))]: claims(tenant, "second", "hr"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "policy-beta", entities: [{ ...beta.entities[0], modules }] }] });
  const reader = (account, type, values = {}) => request(account, { action: type, values: { entityId: "shared", ...values } });
  let revision = (await request("a")).body.revision;
  const hired = await action("a", revision, "staff", employee(company, "Sample policy reader"));
  const person = hired.body.data.staff[0];
  revision = hired.body.revision;
  await provision(db, { tenants: [{ ...group, entities: [], subjects: [
    subject("self", "Sample policy reader", [{ role: "employee", entityId: "shared", employeeId: person.id }]),
  ] }] });
  const change = async (account, type, values) => {
    const result = await action(account, revision, type, { company, ...values });
    if (result.status === 200) revision = result.body.revision;
    return result;
  };
  const create = (title, body, audience) => change("a", "policy-create", { title, body, audience, category: "Sample policies" });
  assert.equal((await create("Guest safety handbook", "Guest safety requires a visitor badge.", "members")).status, 200);
  assert.equal((await create("Guest safety HR review", "Guest safety internal sample memo.", "hr")).status, 200);
  assert.equal((await create("অফিসে অতিথি প্রবেশ", "অতিথি এলে রিসেপশনে তথ্য দিন।", "members")).status, 200);
  const policies = (await reader("a", "policy-list")).body.entries;
  const open = policies.find(({ audience, title }) => audience === "members" && title.startsWith("Guest")).id;
  const restricted = policies.find(({ audience }) => audience === "hr").id;
  const bengali = policies.find(({ title }) => title.startsWith("অফিসে")).id;
  assert.deepEqual((await reader("e", "policy-list")).body.entries, []);
  assert.equal((await reader("c", "policy-detail", { id: restricted })).status, 404);
  assert.equal((await reader("e", "policy-detail", { id: open })).status, 404);
  assert.equal((await reader("b", "policy-detail", { id: open })).status, 404);
  assert.equal((await reader("a", "policy-list", { entityId: "retail" })).status, 403);
  const publish = (account, id, version = 1, providerAllowed = false, acknowledgementRequired = false) =>
    change(account, "policy-publish", { id, version, providerAllowed, acknowledgementRequired });
  const acknowledge = (account, id, version, connection) => request(account,
    { action: "policy-acknowledge", values: { entityId: "shared", id, version } }, connection);
  assert.equal((await publish("d", open)).status, 403);
  assert.equal((await publish("a", open)).status, 403);
  assert.equal((await acknowledge("e", open, 1)).status, 404);
  assert.equal((await publish("c", open, 1, true, true)).status, 200);
  const toAcknowledge = (await request("e")).body.workspace.inbox.find(({ record }) => record === open);
  assert.deepEqual([toAcknowledge.version, toAcknowledge.requiresAcknowledgement], [1, true]);
  assert.equal((await action("e", revision, "inbox-read", { id: toAcknowledge.id, company })).status, 404);
  assert.deepEqual((await reader("a", "policy-detail", { id: open })).body.acknowledgements, { eligible: 1, acknowledged: 0 });
  assert.equal((await acknowledge("a", open, 1)).status, 403);
  const acknowledgements = await Promise.all([acknowledge("e", open, 1), acknowledge("e", open, 1, secondClient(db, t))]);
  assert.deepEqual(acknowledgements.map(({ status }) => status), [200, 200]);
  assert.deepEqual(acknowledgements[0].body, acknowledgements[1].body);
  assert.equal(acknowledgements[0].body.workspace.inbox.some(({ record }) => record === open), false);
  assert.deepEqual((await reader("a", "policy-detail", { id: open })).body.acknowledgements, { eligible: 1, acknowledged: 1 });
  assert.equal((await reader("e", "policy-detail", { id: open })).body.acknowledgedAt, acknowledgements[0].body.acknowledgedAt);
  assert.equal((await reader("c", "policy-detail", { id: open })).body.acknowledgedAt, undefined);
  assert.equal((await acknowledge("e", restricted, 1)).status, 404);
  assert.equal((await publish("c", bengali)).status, 200);
  assert.equal((await publish("a", restricted)).status, 403);
  assert.equal((await publish("f", restricted, 1, true)).status, 403);
  assert.equal((await publish("f", restricted, 1, false, true)).status, 403);
  assert.equal((await publish("f", restricted)).status, 200);

  const ask = (account, question) => reader(account, "policy-ask", { question });
  assert.deepEqual((await reader("e", "policy-list", { query: "Guest safety" })).body.entries.map(({ id }) => id), [open]);
  assert.deepEqual((await ask("e", "অতিথি")).body.sources.map(({ id, version }) => [id, version]), [[bengali, 1]]);
  const HR = (await ask("a", "guest safety")).body.sources;
  assert.deepEqual(new Set(HR.map(({ id }) => id)), new Set([open, restricted]));
  assert.deepEqual((await ask("c", "guest safety")).body.sources.map(({ id }) => id), [open]);
  assert.deepEqual((await ask("b", "guest safety")).body.sources, []);
  const search = async (account, query) => (await reader(account, "search-workspace", { query })).body.results
    .filter(({ type }) => type === "Policy");
  assert.deepEqual((await search("e", "guest safety")).map(({ id, version }) => [id, version]), [[open, 1]]);
  assert.deepEqual(new Set((await search("a", "guest safety")).map(({ id }) => id)), new Set([open, restricted]));
  assert.deepEqual(await search("b", "guest safety"), []);
  assert.deepEqual((await search("e", "অতিথি")).map(({ id }) => id), [bengali]);
  await db.tx(async (tx) => {
    await tx.run(`UPDATE tickyone_policy_version SET decided_at='2025-01-01T00:00:00.000Z' WHERE tenant_id=?`, [tenant]);
    for (let offset = 0; offset < 520; offset += 100) {
      const batch = Array.from({ length: Math.min(100, 520 - offset) }, (_, index) => "sample-new-" + (offset + index));
      await tx.run(`INSERT INTO tickyone_policy_document (tenant_id,entity_id,id,category,audience,created_by,created_at,search_category)
        VALUES ${batch.map(() => "(?,'shared',?,'Archive sample','members','operator','2025-05-01T00:00:00.000Z','archive sample')").join(",")}`,
      batch.flatMap((id) => [tenant, id]));
      await tx.run(`INSERT INTO tickyone_policy_version (tenant_id,entity_id,document_id,version,title,body,proposed_by,proposed_at,status,
        decided_at,search_title,search_body)
        VALUES ${batch.map(() => "(?,'shared',?,1,'Travel memo','Travel sample text','operator','2025-05-01T00:00:00.000Z','published','2025-05-02T00:00:00.000Z','travel memo','travel sample text')").join(",")}`,
      batch.flatMap((id) => [tenant, id]));
    }
  });
  assert.deepEqual((await search("e", "অতিথি")).map(({ id }) => id), [bengali]);
  assert.deepEqual((await ask("e", "অতিথি")).body.sources.map(({ id }) => id), [bengali]);
  assert.deepEqual((await search("e", "shared guest")).map(({ id }) => id), [open]);
  assert.deepEqual(await search("e", "travel %"), []);
  await db.tx(async (tx) => {
    await tx.run("UPDATE tickyone_policy_version SET search_title='',search_body='' WHERE tenant_id=? AND document_id=?", [tenant, bengali]);
    await require("../hr/foundation/migrations/041-policy-search").backfill(tx);
  });
  assert.deepEqual((await ask("e", "অতিথি")).body.sources.map(({ id }) => id), [bengali]);

  assert.equal((await change("a", "policy-revise", { id: open, title: "Guest safety handbook", body: "Guest safety requires a new fictional check-in procedure." })).status, 200);
  assert.equal((await reader("e", "policy-detail", { id: open })).body.content.version, 1);
  assert.equal((await reader("e", "policy-detail", { id: open, version: 2 })).status, 404);
  assert.equal((await publish("c", open, 2, true, true)).status, 200);
  assert.equal((await acknowledge("e", open, 1)).status, 404);
  assert.equal((await reader("e", "policy-detail", { id: open })).body.acknowledgedAt, undefined);
  assert.equal((await request("e")).body.workspace.inbox.find(({ record }) => record === open).version, 2);
  assert.deepEqual((await reader("a", "policy-detail", { id: open })).body.acknowledgements, { eligible: 1, acknowledged: 0 });
  assert.equal((await reader("e", "policy-detail", { id: open, version: 1 })).status, 404);
  assert.deepEqual((await reader("a", "policy-detail", { id: open })).body.history.map(({ status }) => status), ["published", "superseded"]);
  assert.equal((await ask("e", "guest safety")).body.sources[0].version, 2);
  assert.equal((await search("e", "guest safety"))[0].version, 2);

  const variables = ["OPENAI_API_KEY", "TICKYONE_KNOWLEDGE_AI_MODEL", "TICKYONE_KNOWLEDGE_AI_TENANT"];
  const prior = Object.fromEntries(variables.map((name) => [name, process.env[name]]));
  t.after(() => { for (const name of variables) {
    if (prior[name] === undefined) delete process.env[name];
    else process.env[name] = prior[name];
  } });
  process.env.OPENAI_API_KEY = "synthetic-mock-key";
  process.env.TICKYONE_KNOWLEDGE_AI_MODEL = "synthetic-mock-model";
  process.env.TICKYONE_KNOWLEDGE_AI_TENANT = tenant;
  const workspaces = [{ id: "shared", name: company, modules: ["knowledge"] }];
  const actor = claims(tenant, "operator", "hr");
  const prepare = (useProvider) => db.tx((tx) => knowledge.ask(tx, actor, workspaces, { entityId: "shared", question: "guest safety", useProvider }));
  assert.equal((await prepare(false)).provider, undefined);
  const prepared = await prepare(true);
  const result = await noticeAssistant.answer(prepared, db, async (url, options) => {
    assert.equal(url, "https://api.openai.com/v1/responses");
    const payload = JSON.parse(options.body);
    const sources = JSON.parse(payload.input[1].content).sources;
    assert.equal(payload.store, false);
    assert.deepEqual(sources.map(({ excerpt }) => excerpt), ["Guest safety requires a new fictional check-in procedure."]);
    return { ok: true, json: async () => ({ status: "completed", output: [{ type: "message", content: [
      { type: "output_text", text: JSON.stringify({ answer: "Check in the guest.", sourceIds: ["S1"] }) },
    ] }] }) };
  });
  assert.deepEqual([result.mode, result.sources[0].id, result.sources[0].version], ["model", open, 2]);
  const usage = await db.get("SELECT feature,outcome,source_count FROM tickyone_ai_operation WHERE tenant_id=?", [tenant]);
  assert.deepEqual([usage.feature, usage.outcome, usage.source_count], ["policies", "answered", 1]);
  assert.equal((await change("a", "policy-archive", { id: open })).status, 200);
  assert.equal((await reader("e", "policy-detail", { id: open })).status, 404);
  assert.deepEqual((await ask("e", "guest safety")).body.sources, []);
  assert.deepEqual(await search("e", "guest safety"), []);
  assert.equal((await acknowledge("e", open, 2)).status, 404);
  assert.equal((await db.get("SELECT COUNT(*) AS count FROM tickyone_policy_acknowledgement WHERE tenant_id=?", [tenant])).count, 1);
  assert.equal((await prepare(true)).provider, undefined);
});

test("approved requisitions collect scoped applications with private tracking and retry protection", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-14T04:00:00.000Z") });
  const tenant = "hiring-alpha";
  const company = "Shared Company";
  const modules = ["hiring", "exams", "people", "audit"];
  const group = { ...alpha, id: tenant, entities: [{ ...alpha.entities[0], modules }, alpha.entities[1]] };
  const db = await database();
  process.env.HR_TENANT_ACCESS = JSON.stringify({
    [digest(key("a"))]: claims(tenant, "operator", "hr"),
    [digest(key("b"))]: claims("hiring-beta", "operator", "hr"),
    [digest(key("c"))]: claims(tenant, "review", "reviewer"),
    [digest(key("d"))]: claims(tenant, "operator", "reviewer"),
  });
  await provision(db, { tenants: [group, { ...beta, id: "hiring-beta", entities: [{ ...beta.entities[0], modules }] }] });
  const reader = (account, type, values = {}) => request(account, { action: type, values: { entityId: "shared", ...values } });
  const careers = (type, values, tracking, connection) => {
    const input = { method: "POST", headers: {
      "content-type": "application/json", ...(tracking ? { authorization: "Bearer " + tracking } : {}),
    }, body: { action: "careers-" + type, values } };
    return connection ? foundation.handle(input, async () => connection) : handle(input);
  };
  let revision = (await request("a")).body.revision;
  const change = async (account, type, values) => {
    const result = await action(account, revision, type, { company, ...values });
    if (result.status === 200) revision = result.body.revision;
    return result;
  };
  const job = { title: "Fictional analyst", department: "Operations", siteId: "hq", headcount: 1, description: "Reconcile fictional operational records." };
  assert.equal((await change("a", "job-propose", { ...job, headcount: 0 })).status, 400);
  assert.equal((await change("a", "job-propose", job)).status, 200);
  const [pending] = (await reader("a", "hiring-list")).body.entries;
  assert.deepEqual((await careers("list", { tenant })).body.jobs, []);
  assert.equal((await change("a", "job-publish", { id: pending.id, deadline: "2026-12-14T11:00" })).status, 409);
  assert.equal((await change("d", "job-approve", { id: pending.id })).status, 403);
  assert.equal((await change("c", "job-approve", { id: pending.id })).status, 200);
  assert.equal((await change("a", "job-publish", { id: pending.id, deadline: "2026-12-14T09:00" })).status, 400);
  assert.equal((await change("a", "job-publish", { id: pending.id, deadline: "2026-12-14T11:00" })).status, 200);
  const [posted] = (await careers("list", { tenant })).body.jobs;
  assert.equal(posted.title, job.title);
  assert.ok(!Object.hasOwn(posted, "headcount"));
  assert.ok(!Object.hasOwn(posted, "reviewNote"));
  assert.deepEqual((await careers("list", { tenant: "hiring-beta" })).body.jobs, []);

  const tracking = "app_" + "1".repeat(64);
  const values = { tenant, jobId: pending.id, entityId: "shared", tracking,
    applicant: "Fictional candidate", email: "Sample@Example.Invalid", statement: "Sample supporting experience." };
  assert.equal((await careers("apply", { ...values, entityId: "retail" })).status, 404);
  assert.equal((await careers("apply", { ...values, email: "invalid" })).status, 400);
  const entered = await Promise.all([careers("apply", values), careers("apply", values, undefined, secondClient(db, t))]);
  assert.deepEqual(entered.map(({ status }) => status), [200, 200]);
  assert.deepEqual(entered[0].body, { received: true });
  const applicationList = (await reader("a", "hiring-applications", { jobId: pending.id })).body.entries;
  assert.equal(applicationList.length, 1);
  const [application] = applicationList;
  assert.equal((await reader("a", "hiring-applicant", { id: application.id })).body.email, "sample@example.invalid");
  assert.ok(!Object.hasOwn((await reader("c", "hiring-applicant", { id: application.id })).body, "email"));
  assert.equal((await reader("b", "hiring-applicant", { id: application.id })).status, 404);
  assert.equal((await careers("status", undefined, "app_" + "2".repeat(64))).status, 403);
  const receipt = await careers("status", undefined, tracking);
  assert.deepEqual(receipt.body, { title: job.title, company, stage: "received", submittedAt: "2026-12-14T04:00:00.000Z", canWithdraw: true });
  const otherTracking = "app_" + "4".repeat(64);
  assert.equal((await careers("apply", { ...values, tracking: otherTracking, applicant: "Other sample applicant" })).status, 200);
  const other = (await reader("a", "hiring-applications", { jobId: pending.id })).body.entries.find(({ id }) => id !== application.id);
  t.mock.timers.setTime(Date.parse("2026-12-14T05:00:00.000Z"));
  assert.deepEqual((await careers("list", { tenant })).body.jobs, []);
  assert.equal((await careers("apply", { ...values, tracking: "app_" + "3".repeat(64) })).status, 404);
  assert.equal((await careers("apply", values)).status, 200);
  assert.equal((await careers("status", undefined, tracking)).status, 200);
  assert.equal((await change("a", "job-close", { id: pending.id })).status, 200);

  const update = (account, type, fields = {}, id = application.id) => change(account, type, { id, ...fields });
  const interview = { starts: "2026-12-14T11:20", location: "Fictional reception" };
  assert.equal((await update("a", "application-interview", interview)).status, 409);
  for (const { id } of [application, other]) {
    assert.equal((await update("a", "application-shortlist", { note: "Meets documented sample criteria." }, id)).status, 200);
    assert.equal((await update("a", "application-interview", interview, id)).status, 200);
  }
  assert.equal((await change("a", "exam-question-create", { category: "Audit", kind: "mcq", prompt: "Sample hiring assessment question",
    points: 4, choices: ["First answer", "Second answer"], correctChoice: 0 })).status, 200);
  const [question] = (await reader("a", "exam-bank-list")).body.entries;
  assert.equal((await change("c", "exam-question-approve", { id: question.id })).status, 200);
  assert.equal((await change("a", "exam-paper-schedule", { title: "Fictional applicant assessment", opens: "2026-12-14T11:25",
    closes: "2026-12-14T11:55", minutes: 10, questions: [question.id] })).status, 200);
  const [paper] = (await reader("a", "exam-paper-list")).body.entries;
  const exam = await change("a", "exam-invite", { paperId: paper.id, roll: "HIRING-01", applicationId: application.id, candidate: "Do not trust this name" });
  assert.equal(exam.status, 200);
  assert.equal((await change("a", "exam-invite", { paperId: paper.id, roll: "HIRING-02", applicationId: application.id })).status, 409);
  const peerExam = await change("a", "exam-invite", { paperId: paper.id, roll: "HIRING-02", applicationId: other.id });
  assert.equal(peerExam.status, 200);
  const examRoster = (await reader("a", "exam-roster", { paperId: paper.id })).body.entries;
  assert.equal(examRoster[0].candidate, values.applicant);
  const candidateExams = (await careers("status", undefined, tracking)).body.exams;
  assert.deepEqual(candidateExams.map(({ title, roll, status }) => [title, roll, status]), [[paper.title, "HIRING-01", "Invited"]]);
  assert.ok(!JSON.stringify(candidateExams).includes(exam.body.invitationCode));
  const scheduled = (await careers("status", undefined, tracking)).body;
  assert.deepEqual([scheduled.interviewAt, scheduled.interviewLocation], ["2026-12-14T05:20:00.000Z", interview.location]);
  const dateRange = { from: "2026-12-14", through: "2026-12-14" };
  const agenda = (account, fields = dateRange) => reader(account, "hiring-interviews", fields);
  assert.equal((await agenda("a", { ...dateRange, through: "2027-01-20" })).status, 400);
  assert.deepEqual((await agenda("b")).body.entries, []);
  const initialAgenda = (await agenda("c")).body.entries;
  assert.equal(initialAgenda.length, 2);
  assert.ok(initialAgenda.every((row) => !Object.hasOwn(row, "email") && !Object.hasOwn(row, "statement")));
  const reply = (choice, version) => careers("interview-answer", { choice, version }, tracking);
  assert.equal((await reply("confirmed", 999)).status, 409);
  assert.deepEqual((await reply("reschedule", scheduled.interviewVersion)).body, { choice: "reschedule" });
  assert.equal((await reply("reschedule", scheduled.interviewVersion)).status, 200);
  assert.equal((await agenda("a")).body.entries.find(({ id }) => id === application.id).interviewResponse, "reschedule");
  assert.equal((await update("a", "application-interview", interview)).status, 409);
  assert.equal((await update("a", "application-interview", { ...interview, location: "Second reception" })).status, 200);
  const moved = (await careers("status", undefined, tracking)).body;
  assert.equal(moved.interviewResponse, null);
  assert.equal(moved.interviewVersion, scheduled.interviewVersion + 1);
  assert.equal((await reply("confirmed", scheduled.interviewVersion)).status, 409);
  assert.equal((await reply("confirmed", moved.interviewVersion)).status, 200);
  assert.equal((await careers("status", undefined, tracking)).body.interviewResponse, "confirmed");
  assert.equal((await careers("status", undefined, otherTracking)).body.interviewResponse, null);

  const evaluation = { recommendation: "advance", note: "The fictional checklist and source evidence were reviewed by HR." };
  assert.equal((await update("a", "application-evaluate", evaluation)).status, 409);
  t.mock.timers.setTime(Date.parse("2026-12-14T05:20:00.000Z"));
  assert.equal((await reply("reschedule", moved.interviewVersion)).status, 409);
  const offer = { startOn: "2026-12-20", replyBy: "2026-12-16T12:00", terms: "Fictional role with the standard onboarding terms." };
  for (const { id } of [application, other]) {
    assert.equal((await update("a", "application-evaluate", evaluation, id)).status, 200);
    assert.equal((await update("a", "application-offer-propose", offer, id)).status, 200);
  }
  assert.equal((await careers("status", undefined, tracking)).body.offer, undefined);
  assert.equal((await update("d", "application-offer-approve", { version: 1 })).status, 403);
  assert.equal((await update("a", "application-offer-publish", { version: 1 })).status, 409);
  for (const { id } of [application, other]) {
    assert.equal((await update("c", "application-offer-approve", { version: 1 }, id)).status, 200);
  }
  assert.equal((await update("a", "application-offer-publish", { version: 1 })).status, 200);
  assert.equal((await update("a", "application-offer-publish", { version: 1 }, other.id)).status, 409);
  assert.equal((await careers("offer-answer", { choice: "accept", version: 1 }, otherTracking)).status, 409);
  const receivedOffer = (await careers("status", undefined, tracking)).body;
  assert.deepEqual([receivedOffer.stage, receivedOffer.offer.terms, receivedOffer.offer.canRespond], ["offered", offer.terms, true]);
  assert.equal((await careers("offer-answer", { choice: "accept", version: 2 }, tracking)).status, 409);
  for (let i = 0; i < 2; i++) assert.deepEqual((await careers("offer-answer", { choice: "accept", version: 1 }, tracking)).body, { stage: "accepted" });
  assert.equal((await careers("withdraw", undefined, tracking)).status, 409);
  assert.equal((await update("a", "application-offer-publish", { version: 1 }, other.id)).status, 409);
  assert.deepEqual((await careers("withdraw", undefined, otherTracking)).body, { stage: "withdrawn" });
  assert.equal((await handle({ method: "POST", headers: { "content-type": "application/json", authorization: "Bearer " + peerExam.body.invitationCode },
    body: { action: "exam-candidate-status" } })).status, 403);
  assert.equal((await update("c", "application-onboard", employee(company, "Ignored name"))).status, 403);
  assert.equal((await update("a", "application-onboard", employee(company, "Ignored name"), other.id)).status, 409);
  const started = await update("a", "application-onboard", { ...employee(company, "Ignored name"), role: "Ignored role", start: "2020-01-01" });
  assert.equal(started.status, 200);
  assert.deepEqual(started.body.data.staff.map(({ name, role, start, status }) => [name, role, start, status]),
    [[values.applicant, job.title, offer.startOn, "Onboarding"]]);
  assert.equal((await update("a", "application-onboard", employee(company, "Ignored name"))).status, 409);
  const record = (await reader("a", "hiring-applicant", { id: application.id })).body;
  assert.deepEqual(record.history.map(({ action }) => action), ["careers-offer-answer", "application-offer-publish",
    "application-offer-approve", "application-offer-propose", "application-evaluate", "careers-interview-answer",
    "application-interview", "careers-interview-answer", "application-interview", "application-shortlist"]);
  assert.equal(record.history[0].actor, "Applicant");
  assert.equal(record.onboarding.code, "SAMPLE-01");
  assert.equal((await reader("c", "hiring-applicant", { id: application.id })).body.onboarding, null);
  assert.equal((await careers("status", undefined, tracking)).body.onboarding, undefined);
});
