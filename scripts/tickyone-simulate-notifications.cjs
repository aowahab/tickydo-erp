"use strict";

const { database } = require("../hr/foundation/store");
const { queueEscalations, simulate } = require("../hr/foundation/notifications");
const { validId } = require("../hr/foundation/policy");

async function run() {
  const tenant = process.argv[2];
  const mode = process.argv[3];
  if (!validId(tenant) || (mode !== undefined && mode !== "--queue-only") || process.argv.length > 4 ||
      !process.env.HR_TENANT_SQLITE_FILE || process.env.HR_TENANT_DSN ||
      process.env.VERCEL || process.env.NODE_ENV === "production") {
    throw new Error("Use a synthetic local SQLite file: node scripts/tickyone-simulate-notifications.cjs tenant-id [--queue-only]");
  }
  const db = await database();
  try {
    const queuedEscalations = await queueEscalations(db, tenant);
    console.log(JSON.stringify({ queuedEscalations, ...(mode === "--queue-only" ? {} : await simulate(db, tenant)) }));
  } finally {
    await db.close();
  }
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
