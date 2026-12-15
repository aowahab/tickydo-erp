"use strict";

const { openSqlite, openPg } = require("../../lib/db");
const { AppError } = require("../../lib/errors");

const MIGRATIONS = [
  { id: "001-organization", statements: require("./migrations/001-organization") },
  { id: "002-workspace", statements: require("./migrations/002-workspace") },
  { id: "003-module-admin", statements: require("./migrations/003-module-admin") },
  { id: "004-notifications", statements: require("./migrations/004-notifications") },
  { id: "005-company-branding", statements: require("./migrations/005-company-branding") },
  { id: "006-approval-routing", statements: require("./migrations/006-approval-routing") },
  { id: "007-final-approval", statements: require("./migrations/007-final-approval") },
  { id: "008-approval-deadlines", statements: require("./migrations/008-approval-deadlines") },
  { id: "009-approval-escalation", statements: require("./migrations/009-approval-escalation") },
  { id: "010-escalation-delivery", statements: require("./migrations/010-escalation-delivery") },
  { id: "011-notification-runs", statements: require("./migrations/011-notification-runs") },
  { id: "012-tenant-organization", statements: require("./migrations/012-tenant-organization") },
  { id: "013-tenant-member-access", statements: require("./migrations/013-tenant-member-access") },
  { id: "014-issued-access", statements: require("./migrations/014-issued-access") },
  { id: "015-workplace-notices", statements: require("./migrations/015-workplace-notices") },
  { id: "016-meeting-rooms", statements: require("./migrations/016-meeting-rooms") },
  { id: "017-connected-apps", statements: require("./migrations/017-connected-apps") },
  { id: "018-notice-assistant", statements: require("./migrations/018-notice-assistant") },
  { id: "019-workplace-lunch", statements: require("./migrations/019-workplace-lunch") },
  { id: "020-workplace-seats", statements: require("./migrations/020-workplace-seats") },
  { id: "021-seat-availability", statements: require("./migrations/021-seat-availability") },
  { id: "022-lunch-history", statements: require("./migrations/022-lunch-history") },
  { id: "023-lunch-rosters", statements: require("./migrations/023-lunch-rosters") },
  { id: "024-seat-reports", statements: require("./migrations/024-seat-reports") },
  { id: "025-helpdesk", statements: require("./migrations/025-helpdesk") },
  { id: "026-helpdesk-ownership", statements: require("./migrations/026-helpdesk-ownership") },
  { id: "027-visitors", statements: require("./migrations/027-visitors") },
  { id: "028-assets", statements: require("./migrations/028-assets") },
  { id: "029-transport", statements: require("./migrations/029-transport") },
  { id: "030-lunch-claims", statements: require("./migrations/030-lunch-claims") },
  { id: "031-lunch-corrections", statements: require("./migrations/031-lunch-corrections") },
  { id: "032-exam-bank", statements: require("./migrations/032-exam-bank") },
  { id: "033-exam-attempts", statements: require("./migrations/033-exam-attempts") },
  { id: "034-policy-library", statements: require("./migrations/034-policy-library") },
  { id: "035-hiring-intake", statements: require("./migrations/035-hiring-intake") },
  { id: "036-hiring-workflow", statements: require("./migrations/036-hiring-workflow") },
  { id: "037-hiring-handoffs", statements: require("./migrations/037-hiring-handoffs") },
  { id: "038-exam-appeals", statements: require("./migrations/038-exam-appeals") },
  { id: "039-ai-operations", statements: require("./migrations/039-ai-operations") },
  { id: "040-interview-responses", statements: require("./migrations/040-interview-responses") },
  { id: "041-policy-search", ...require("./migrations/041-policy-search") },
  { id: "042-policy-acknowledgements", statements: require("./migrations/042-policy-acknowledgements") },
  { id: "043-exam-draft-usage", statements: require("./migrations/043-exam-draft-usage") },
  { id: "044-learning-hub", statements: require("./migrations/044-learning-hub") },
  { id: "045-course-certificates", ...require("./migrations/045-course-certificates") },
  { id: "046-course-assessments", statements: require("./migrations/046-course-assessments") },
  { id: "047-exam-structured-rubric", statements: require("./migrations/047-exam-structured-rubric") },
  { id: "048-exam-grading-usage", statements: require("./migrations/048-exam-grading-usage") },
  { id: "049-exam-ai-provenance", statements: require("./migrations/049-exam-ai-provenance") },
  { id: "050-exam-integrity", statements: require("./migrations/050-exam-integrity") },
];
let ready;

async function migrate(db) {
  await db.tx(async (tx) => {
    if (db.kind === "pg") await tx.get("SELECT pg_advisory_xact_lock(7218061)");
    await tx.run("CREATE TABLE IF NOT EXISTS tickyone_migration (id TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
    for (const { id, statements, backfill } of MIGRATIONS) {
      if (await tx.get("SELECT id FROM tickyone_migration WHERE id=?", [id])) continue;
      for (const sql of statements) await tx.run(sql);
      if (backfill) await backfill(tx);
      await tx.run("INSERT INTO tickyone_migration (id,applied_at) VALUES (?,?)", [id, new Date().toISOString()]);
    }
  });
}

function database() {
  if (!ready) {
    ready = (async () => {
      const dsn = process.env.HR_TENANT_DSN;
      const file = process.env.HR_TENANT_SQLITE_FILE;
      if (!dsn && (!file || process.env.VERCEL || process.env.NODE_ENV === "production")) {
        throw new AppError(503, "Tenant HR storage is not configured.");
      }
      const db = dsn ? openPg(dsn) : openSqlite(file, { busyTimeout: 1500 });
      try {
        await migrate(db);
        return db;
      } catch (error) {
        await db.close();
        throw error;
      }
    })().catch((error) => { ready = null; throw error; });
  }
  return ready;
}

async function advanceCompanyRevision(tx, tenantId, entity) {
  const updated = await tx.get(`UPDATE tickyone_company_workspace SET revision=revision+1
    WHERE tenant_id=? AND entity_id=? AND revision=? RETURNING revision`, [tenantId, entity.id, entity.revision]);
  if (!updated) throw new AppError(409, "Data changed. Refresh before retrying.");
  return updated.revision;
}

module.exports = { database, advanceCompanyRevision };
