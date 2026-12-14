"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { openSqlite } = require("../lib/db");
const { database } = require("../hr/foundation/store");
const handle = require("../hr/service");
const HR = require("../public/tickyone/model");

const baseline = [
  "001-organization", "002-workspace", "003-module-admin", "004-notifications", "005-company-branding",
  "006-approval-routing", "007-final-approval", "008-approval-deadlines", "009-approval-escalation",
];

async function oldFixture(file) {
  const db = openSqlite(file);
  try {
    await db.tx(async (tx) => {
      await tx.run("CREATE TABLE tickyone_migration (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
      for (const id of baseline) {
        for (const sql of require("../hr/foundation/migrations/" + id)) await tx.run(sql);
        await tx.run("INSERT INTO tickyone_migration (id,applied_at) VALUES (?,?)", [id, "2026-01-01T00:00:00.000Z"]);
      }
      await tx.run("INSERT INTO tickyone_tenant (id,name) VALUES ('older','Older Fictional Group')");
      await tx.run("INSERT INTO tickyone_entity (tenant_id,id,name) VALUES ('older','company','Fictional company')");
      await tx.run("INSERT INTO tickyone_subject (tenant_id,id,name,enabled) VALUES ('older','operator','Original operator',1)");
      for (const sql of require("../hr/foundation/migrations/034-policy-library")) await tx.run(sql);
      await tx.run("INSERT INTO tickyone_migration (id,applied_at) VALUES ('034-policy-library','2026-01-01T00:00:00.000Z')");
      for (const sql of require("../hr/foundation/migrations/039-ai-operations")) await tx.run(sql);
      await tx.run("INSERT INTO tickyone_migration (id,applied_at) VALUES ('039-ai-operations','2026-01-01T00:00:00.000Z')");
      for (const sql of require("../hr/foundation/migrations/044-learning-hub")) await tx.run(sql);
      await tx.run("INSERT INTO tickyone_migration (id,applied_at) VALUES ('044-learning-hub','2026-01-01T00:00:00.000Z')");
      await tx.run(`INSERT INTO tickyone_course (tenant_id,entity_id,id,title,description,lessons,lesson_count,status,created_at)
        VALUES ('older','company','older-course','Older fictional course','X','["Lesson"]',1,'archived','2026-01-01T00:00:00.000Z')`);
      await tx.run(`INSERT INTO tickyone_course_assignment
        (tenant_id,entity_id,course_id,employee_id,employee_name,due_on,assigned_at,completed_lessons,completed_at)
        VALUES ('older','company','older-course','staff','Original Fictional Staff','2026-01-03','2026-01-01T00:00:00.000Z',1,'2026-01-02T00:00:00.000Z'),
          ('older','company','older-course','pending','Pending Fictional Staff','2026-01-03','2026-01-01T00:00:00.000Z',0,NULL)`);
      await tx.run(`INSERT INTO tickyone_ai_operation (tenant_id,id,day,feature,source_count,started_at,outcome)
        VALUES ('older','sample-run','2026-01-02','policies',2,'2026-01-02T00:00:00.000Z','answered')`);
      await tx.run("INSERT INTO tickyone_module_selection (tenant_id,entity_id,modules) VALUES ('older','company',?)",
        [JSON.stringify(["people", "knowledge"])]);
      await tx.run(`INSERT INTO tickyone_policy_document (tenant_id,entity_id,id,category,audience,created_by,created_at)
        VALUES ('older','company','legacy-policy','ＳＡＦＥＴＹ','members','operator','2026-01-01T00:00:00.000Z')`);
      await tx.run(`INSERT INTO tickyone_policy_version (tenant_id,entity_id,document_id,version,title,body,proposed_by,proposed_at,status,decided_at)
        VALUES ('older','company','legacy-policy',1,'ＧＵＥＳＴ Admission','অতিথি যাচাই','operator','2026-01-01T00:00:00.000Z','published','2026-01-02T00:00:00.000Z')`);
      await tx.run(`INSERT INTO tickyone_grant (tenant_id,subject_id,entity_id,role)
        VALUES ('older','operator','company','hr')`);
      const content = HR.empty();
      content.staff.push({
        id: "staff", company: "company", code: "SAMPLE", name: "Original Fictional Staff", status: "Active",
        salary: 10000, role: "Clerk", site: "Original site", department: "Original department",
      });
      await tx.run(`INSERT INTO tickyone_company_workspace (tenant_id,entity_id,revision,content)
        VALUES ('older','company',7,?)`, [JSON.stringify(content)]);
      await tx.run(`INSERT INTO tickyone_notification_outbox
        (tenant_id,entity_id,subject_id,notice_id,module,employee_id,channel,status,created_at)
        VALUES ('older','company','operator','pay:sample:Released','payroll','staff','email','queued','2026-01-01T00:00:00.000Z')`);
    });
  } finally {
    await db.close();
  }
}

test("upgrading an existing P1 SQLite database preserves its records, access, and queue state", async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "tickyone-upgrade-"));
  const file = path.join(directory, "existing.sqlite");
  let db;
  try {
    await oldFixture(file);
    process.env.HR_TENANT_SQLITE_FILE = file;
    delete process.env.HR_TENANT_DSN;
    delete process.env.VERCEL;
    const authorization = "Bearer " + "a".repeat(64);
    process.env.HR_TENANT_ACCESS = JSON.stringify({
      [createHash("sha256").update(authorization).digest("hex")]: { tenantId: "older", subjectId: "operator", role: "hr" },
    });
    db = await database();
    const migrations = await db.all("SELECT id,applied_at FROM tickyone_migration ORDER BY id");
    assert.deepEqual(migrations.slice(0, baseline.length).map(({ id }) => id), baseline);
    assert.ok(migrations.slice(0, baseline.length).every(({ applied_at }) => applied_at === "2026-01-01T00:00:00.000Z"));
    assert.ok(migrations.some(({ id }) => id === "018-notice-assistant"));
    assert.ok(migrations.some(({ id }) => id === "019-workplace-lunch"));
    assert.ok(migrations.some(({ id }) => id === "020-workplace-seats"));
    assert.ok(migrations.some(({ id }) => id === "021-seat-availability"));
    assert.ok(migrations.some(({ id }) => id === "022-lunch-history"));
    assert.ok(migrations.some(({ id }) => id === "023-lunch-rosters"));
    assert.ok(migrations.some(({ id }) => id === "024-seat-reports"));
    assert.ok(migrations.some(({ id }) => id === "025-helpdesk"));
    assert.ok(migrations.some(({ id }) => id === "026-helpdesk-ownership"));
    assert.ok(migrations.some(({ id }) => id === "027-visitors"));
    assert.ok(migrations.some(({ id }) => id === "028-assets"));
    assert.ok(migrations.some(({ id }) => id === "029-transport"));
    assert.ok(migrations.some(({ id }) => id === "030-lunch-claims"));
    assert.ok(migrations.some(({ id }) => id === "031-lunch-corrections"));
    assert.ok(migrations.some(({ id }) => id === "032-exam-bank"));
    assert.ok(migrations.some(({ id }) => id === "033-exam-attempts"));
    assert.ok(migrations.some(({ id }) => id === "034-policy-library"));
    assert.ok(migrations.some(({ id }) => id === "035-hiring-intake"));
    assert.ok(migrations.some(({ id }) => id === "036-hiring-workflow"));
    assert.ok(migrations.some(({ id }) => id === "037-hiring-handoffs"));
    assert.ok(migrations.some(({ id }) => id === "038-exam-appeals"));
    assert.ok(migrations.some(({ id }) => id === "039-ai-operations"));
    assert.ok(migrations.some(({ id }) => id === "040-interview-responses"));
    assert.ok(migrations.some(({ id }) => id === "041-policy-search"));
    assert.ok(migrations.some(({ id }) => id === "042-policy-acknowledgements"));
    assert.ok(migrations.some(({ id }) => id === "043-exam-draft-usage"));
    assert.ok(migrations.some(({ id }) => id === "044-learning-hub"));
    assert.ok(migrations.some(({ id }) => id === "045-course-certificates"));
    assert.ok(migrations.some(({ id }) => id === "046-course-assessments"));
    const certificates = await db.all("SELECT employee_id,course_title,completed_at FROM tickyone_course_certificate WHERE tenant_id='older'");
    assert.deepEqual(certificates.map((row) => ({ ...row })), [{
      employee_id: "staff", course_title: "Older fictional course", completed_at: "2026-01-02T00:00:00.000Z",
    }]);
    const aiRun = await db.get("SELECT id,feature,source_count,outcome FROM tickyone_ai_operation WHERE tenant_id='older'");
    assert.deepEqual({ ...aiRun }, { id: "sample-run", feature: "policies", source_count: 2, outcome: "answered" });
    const queue = await db.get("SELECT kind,status,notice_id FROM tickyone_notification_outbox WHERE tenant_id='older'");
    assert.deepEqual({ ...queue }, { kind: "decision", status: "queued", notice_id: "pay:sample:Released" });
    const response = await handle({ method: "POST", headers: { authorization, "content-type": "application/json" }, body: {} });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.revision, { company: 7 });
    assert.deepEqual(response.body.data.staff.map(({ name, salary }) => [name, salary]), [["Original Fictional Staff", 10000]]);
    const search = await handle({ method: "POST", headers: { authorization, "content-type": "application/json" },
      body: { action: "search-workspace", values: { query: "safety guest অতিথি" } } });
    assert.equal(search.status, 200);
    assert.deepEqual(search.body.results.map(({ id }) => id), ["legacy-policy"]);
    assert.equal(response.body.workspace.apps.some(({ id }) =>
      ["notices", "rooms", "links", "directory", "lunch", "seats", "helpdesk", "visitors", "assets", "transport"].includes(id)), false);
  } finally {
    await db?.close();
    await fs.rm(directory, { recursive: true, force: true });
  }
});

test("adding desk availability keeps pre-existing desks active and reservations intact", async () => {
  const db = openSqlite(":memory:");
  try {
    await db.exec(require("../hr/foundation/migrations/001-organization"));
    await db.exec(require("../hr/foundation/migrations/020-workplace-seats"));
    await db.run("INSERT INTO tickyone_tenant (id,name) VALUES ('sample','Sample Group')");
    await db.run("INSERT INTO tickyone_entity (tenant_id,id,name) VALUES ('sample','company','Sample Company')");
    await db.run("INSERT INTO tickyone_site (tenant_id,entity_id,id,name) VALUES ('sample','company','hq','Head Office')");
    await db.run("INSERT INTO tickyone_subject (tenant_id,id,name,enabled) VALUES ('sample','employee','Sample Employee',1)");
    await db.run("INSERT INTO tickyone_seat (tenant_id,entity_id,id,site_id,name) VALUES ('sample','company','desk','hq','A-01')");
    await db.run(`INSERT INTO tickyone_seat_booking (tenant_id,entity_id,id,seat_id,employee_id,subject_id,day,created_at)
      VALUES ('sample','company','booking','desk','staff','employee','2099-05-10','2026-01-01T00:00:00.000Z')`);
    await db.exec(require("../hr/foundation/migrations/021-seat-availability"));
    const desk = await db.get("SELECT id,name,paused_at FROM tickyone_seat");
    assert.deepEqual({ ...desk }, { id: "desk", name: "A-01", paused_at: null });
    const booking = await db.get("SELECT id,seat_id,day,cancelled_at FROM tickyone_seat_booking");
    assert.deepEqual({ ...booking }, { id: "booking", seat_id: "desk", day: "2099-05-10", cancelled_at: null });
  } finally {
    await db.close();
  }
});

test("lunch history and corrections preserve legacy responses and submitted claims", async () => {
  const db = openSqlite(":memory:");
  try {
    const apply = (id) => db.exec(require("../hr/foundation/migrations/" + id));
    await apply("001-organization");
    await apply("019-workplace-lunch");
    await db.run("INSERT INTO tickyone_tenant (id,name) VALUES ('sample','Sample Group')");
    await db.run("INSERT INTO tickyone_entity (tenant_id,id,name) VALUES ('sample','company','Sample Company')");
    await db.run("INSERT INTO tickyone_subject (tenant_id,id,name,enabled) VALUES ('sample','employee','Sample Employee',1)");
    await db.run(`INSERT INTO tickyone_lunch_response (tenant_id,entity_id,day,employee_id,choice,actor_id,updated_at)
      VALUES ('sample','company','2026-12-12','staff','yes','employee','2026-12-12T04:00:00.000Z')`);
    for (const id of ["022-lunch-history", "023-lunch-rosters", "030-lunch-claims"]) await apply(id);
    await db.run(`INSERT INTO tickyone_lunch_claim
      (tenant_id,entity_id,id,day,employee_id,employee_snapshot,submitted_by,message,submitted_at,status)
      VALUES ('sample','company','claim','2026-12-12','staff','{}','employee','Fictional claim','2026-12-12T05:00:00.000Z','pending')`);
    await apply("031-lunch-corrections");
    const answer = await db.get("SELECT choice,employee_snapshot FROM tickyone_lunch_response");
    assert.deepEqual({ ...answer }, { choice: "yes", employee_snapshot: null });
    const claim = await db.get("SELECT day,status FROM tickyone_lunch_claim");
    assert.deepEqual({ ...claim }, { day: "2026-12-12", status: "pending" });
    assert.equal(await db.get("SELECT enabled FROM tickyone_lunch_override"), null);
  } finally {
    await db.close();
  }
});
