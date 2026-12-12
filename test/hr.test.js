const test = require("node:test");
const assert = require("node:assert/strict");
const handle = require("../hr/service");
const HR = require("../public/tickyone/model");
const hash = (x) =>
  require("crypto").createHash("sha256").update(x).digest("hex");
process.env.HR_ACCESS = JSON.stringify({
  [hash("a")]: { role: "hr", name: "Admin", company: null },
  [hash("b")]: { role: "hr", name: "B", company: "B" },
});
process.env.HR_SQLITE_FILE = ":memory:";
delete process.env.HR_STORE_DSN;
delete process.env.VERCEL;
test("private HR store scopes records and prevents stale writes", async () => {
  const call = (authorization, body = {}) =>
    handle({ method: "POST", headers: { authorization }, body });
  assert.equal((await call("x")).status, 403);
  const write = { action: "company", revision: 0, values: { company: "A" } };
  assert.equal((await call("a", write)).status, 200);
  assert.equal((await call("a", write)).status, 409);
  assert.equal((await call("b")).body.data.companies.length, 0);
  assert.equal((await call("b", { ...write, revision: 1 })).status, 400);
});
test("employee through settlement with separate approval", () => {
  const d = HR.empty();
  const act = (a, v = {}, role = "hr") =>
    HR.apply(d, { role, name: role }, a, { company: "A", ...v });
  act("company");
  act("staff", {
    code: "1",
    name: "A",
    role: "HR",
    site: "HQ",
    unit: "Office",
    department: "HR",
    salary: 50000,
    allowance: 14,
    rate: 100,
    start: "2026-01-01",
  });
  const employee = d.staff[0].id;
  act("activate", { id: employee, documents: "verified" });
  const start = "2026-01-02";
  act("time", { employee, start, hours: 10, ot: 2, shift: "Day" });
  assert.throws(() =>
    act("leave", { employee, start, end: start, reason: "Holiday" }),
  );
  const pay = {
    employee,
    month: "2026-01",
    tax: 500,
    deductions: 100,
    benefits: 200,
  };
  act("pay", pay);
  assert.equal(d.pay[0].net, 49800);
  assert.throws(() => act("pay", pay));
  const id = d.pay[0].id;
  assert.throws(() => act("release", { id }));
  act("release", { id }, "reviewer");
  act("exit", {
    employee,
    end: "2026-01-31",
    settlement: 1000,
    clearance: "returned",
  });
  act("settle", { id: d.exit[0].id }, "reviewer");
  assert.equal(d.staff[0].status, "Separated");
  assert.throws(() => act("pay", { ...pay, month: "2026-02" }));
});
test("self-service limits reads and leave submissions to the linked employee", () => {
  const d = HR.empty();
  const user = { role: "employee", name: "Self", company: "A", code: "1" };
  d.companies.push({ company: "A" });
  d.staff = ["1", "2"].map((code) => ({
    id: code,
    company: "A",
    code,
    status: "Active",
    allowance: 10,
    start: "2026-01-01",
  }));
  d.pay = ["Pending", "Released"].map((status) => ({
    status,
    employee: "1",
    company: "A",
    month: "2026-01",
  }));
  assert.equal(HR.visible(d, user).staff.length, 1);
  assert.equal(HR.visible(d, user).pay.length, 1);
  const values = {
    company: "A",
    start: "2026-02-01",
    end: "2026-02-02",
    reason: "Personal",
  };
  assert.throws(() => HR.apply(d, user, "leave", { ...values, employee: "2" }));
  HR.apply(d, user, "leave", { ...values, employee: "1" });
  assert.equal(d.leave[0].days, 2);
  assert.throws(() =>
    HR.apply(d, user, "approve", { company: "A", id: d.leave[0].id }),
  );
});
