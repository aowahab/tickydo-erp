"use strict";

const { database } = require("../hr/foundation/store");
const { runCycle, recentRuns } = require("../hr/foundation/notifications");
const { validId } = require("../hr/foundation/policy");
const { setTimeout: delay } = require("node:timers/promises");

async function watch(db, tenant, seconds) {
  if (!await db.get("SELECT id FROM tickyone_tenant WHERE id=?", [tenant])) throw new Error("The tenant is not provisioned.");
  const stop = new AbortController();
  const shutdown = () => stop.abort();
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  try {
    while (!stop.signal.aborted) {
      try {
        console.log(JSON.stringify(await runCycle(db, tenant)));
      } catch {
        console.error(JSON.stringify({ status: "failed", at: new Date().toISOString() }));
      }
      if (!stop.signal.aborted) {
        try {
          await delay(seconds * 1000, undefined, { signal: stop.signal });
        } catch (error) {
          if (error.name !== "AbortError") throw error;
        }
      }
    }
  } finally {
    process.off("SIGINT", shutdown);
    process.off("SIGTERM", shutdown);
  }
}

async function run() {
  const tenant = process.argv[2];
  const mode = process.argv[3];
  const seconds = Number(process.argv[4]);
  const periodic = mode === "--watch" && process.argv.length === 5 &&
    Number.isInteger(seconds) && seconds >= 5 && seconds <= 3600;
  const oneShot = [undefined, "--queue-only", "--history"].includes(mode) && process.argv.length <= 4;
  if (!validId(tenant) || (!oneShot && !periodic) ||
      !process.env.HR_TENANT_SQLITE_FILE || process.env.HR_TENANT_DSN ||
      process.env.VERCEL || process.env.NODE_ENV === "production") {
    throw new Error("Use a synthetic local SQLite file: node scripts/tickyone-simulate-notifications.cjs tenant-id [--queue-only | --history | --watch seconds]");
  }
  const db = await database();
  try {
    if (periodic) await watch(db, tenant, seconds);
    else if (mode === "--history") console.log(JSON.stringify(await recentRuns(db, tenant)));
    else console.log(JSON.stringify(await runCycle(db, tenant, { queueOnly: mode === "--queue-only" })));
  } finally {
    await db.close();
  }
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
