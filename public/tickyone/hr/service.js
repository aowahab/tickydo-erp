"use strict";
const { createHash } = require("node:crypto");
const HR = require("../public/tickyone/model");
let pool;
async function store() {
  if (process.env.HR_STORE_DSN) {
    if (!pool)
      pool = new (require("pg").Pool)({
        connectionString: process.env.HR_STORE_DSN,
        max: 2,
      });
    return async (sql, args = []) => (await pool.query(sql, args)).rows[0];
  }
  if (process.env.VERCEL || !process.env.HR_SQLITE_FILE)
    throw Error("Missing HR store");
  if (!pool)
    pool = new (require("node:sqlite").DatabaseSync)(
      process.env.HR_SQLITE_FILE,
    );
  return async (sql, args = []) =>
    pool.prepare(sql.replace(/\$\d/g, "?")).get(...args);
}

module.exports = async function handle({ method, headers, body }) {
  if (Object.hasOwn(process.env, "HR_TENANT_ACCESS")) {
    return require("./foundation/api").handle({ method, headers, body });
  }
  const reply = (status, body) => ({
    status,
    body,
    headers: { "Cache-Control": "no-store" },
  });
  if (method !== "POST") return reply(405, { error: "POST required" });
  if (!process.env.HR_ACCESS)
    return reply(503, {
      error:
        "Private HR access is not configured. Use fictional sandbox data only.",
    });
  try {
    const hash = createHash("sha256")
      .update(headers.authorization || "")
      .digest("hex");
    const user = JSON.parse(process.env.HR_ACCESS)[hash];
    if (
      !user ||
      !user.name ||
      !["hr", "reviewer", "employee"].includes(user.role) ||
      (user.role === "employee" && (!user.company || !user.code)) ||
      !Object.hasOwn(user, "company") ||
      !(
        user.company === null ||
        (typeof user.company === "string" && user.company.trim())
      )
    )
      return reply(403, { error: "Access denied" });
    const query = await store();
    await query(
      "CREATE TABLE IF NOT EXISTS hr_workspace (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL, content TEXT NOT NULL)",
    );
    await query(
      "INSERT INTO hr_workspace VALUES (1,0,$1) ON CONFLICT(id) DO NOTHING",
      [JSON.stringify(HR.empty())],
    );
    const row = await query("SELECT * FROM hr_workspace WHERE id=1");
    const db = JSON.parse(row.content);
    if (body.action) {
      const conflict = () =>
        reply(409, { error: "Data changed. Refresh before retrying." });
      if (body.revision !== row.revision) return conflict();
      try {
        HR.apply(db, user, body.action, body.values);
      } catch (e) {
        return reply(400, {
          error: e instanceof TypeError ? "Invalid fields" : e.message,
        });
      }
      const saved = await query(
        "UPDATE hr_workspace SET content=$1,revision=revision+1 WHERE id=1 AND revision=$2 RETURNING revision",
        [JSON.stringify(db), row.revision],
      );
      if (!saved) return conflict();
      row.revision = saved.revision;
    }
    return reply(200, {
      user,
      revision: row.revision,
      data: HR.visible(db, user),
    });
  } catch {
    return reply(503, { error: "HR storage unavailable" });
  }
};
