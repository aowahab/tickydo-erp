"use strict";

const fs = require("node:fs/promises");
const { database } = require("../hr/foundation/store");
const { provision } = require("../hr/foundation/provision");

async function run() {
  const file = process.argv[2];
  if (!file || !process.env.HR_TENANT_SQLITE_FILE || process.env.HR_TENANT_DSN ||
      process.env.VERCEL || process.env.NODE_ENV === "production") {
    throw new Error("Usage with a local SQLite file only: node scripts/tickyone-provision.cjs path/to/manifest.json");
  }
  const manifest = JSON.parse(await fs.readFile(file, "utf8"));
  const db = await database();
  try {
    const result = await provision(db, manifest);
    console.log("Provisioned " + result.tenants + " tenant(s) in the local workspace.");
  } finally {
    await db.close();
  }
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
