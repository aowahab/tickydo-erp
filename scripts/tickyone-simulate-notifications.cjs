"use strict";

const { database } = require("../hr/foundation/store");
const { simulate } = require("../hr/foundation/notifications");
const { validId } = require("../hr/foundation/policy");

async function run() {
  const tenant = process.argv[2];
  if (!validId(tenant) || !process.env.HR_TENANT_SQLITE_FILE || process.env.HR_TENANT_DSN ||
      process.env.VERCEL || process.env.NODE_ENV === "production") {
    throw new Error("Use a synthetic local SQLite file: node scripts/tickyone-simulate-notifications.cjs tenant-id");
  }
  const db = await database();
  try {
    console.log(JSON.stringify(await simulate(db, tenant)));
  } finally {
    await db.close();
  }
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
