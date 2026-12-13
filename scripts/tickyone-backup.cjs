"use strict";

const { copy, inspect } = require("../hr/foundation/backup");

async function run() {
  const [mode, source, destination, extra] = process.argv.slice(2);
  const copying = ["create", "restore"].includes(mode) && destination && !extra;
  const verifying = mode === "verify" && !destination;
  if (!source || (!copying && !verifying) || process.env.VERCEL || process.env.NODE_ENV === "production") {
    throw new Error("Usage for local foundation SQLite: tickyone-backup.cjs create|restore source destination OR verify source");
  }
  const report = copying ? await copy(source, destination) : await inspect(source);
  console.log(JSON.stringify(report, null, 2));
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
