"use strict";

const { database } = require("../hr/foundation/store");
const { captureRosters } = require("../hr/foundation/lunch");
const { validId } = require("../hr/foundation/policy");

async function run() {
  const tenant = process.argv[2];
  if (!validId(tenant) || process.argv.length !== 3) throw new Error("Usage: node scripts/tickyone-capture-lunch.cjs tenant-id");
  const db = await database();
  try {
    if (!await db.get("SELECT id FROM tickyone_tenant WHERE id=?", [tenant])) throw new Error("The tenant is not provisioned.");
    console.log(JSON.stringify(await captureRosters(db, tenant)));
  } finally {
    await db.close();
  }
}

run().catch(() => {
  console.error("Could not capture lunch rosters. Check the tenant ID and HR database configuration.");
  process.exitCode = 1;
});
