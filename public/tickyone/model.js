"use strict";
const HR = (() => {
  const empty = () => ({
    companies: [],
    staff: [],
    hire: [],
    time: [],
    leave: [],
    pay: [],
    goals: [],
    learn: [],
    exit: [],
    events: [],
  });
  function check(ok, message = "Invalid input") {
    if (!ok) throw Error(message);
  }
  const employeeMatches = (user, record) =>
    user.employeeId ? record.id === user.employeeId : record.code === user.code;
  function visible(db, user) {
    return Object.fromEntries(
      Object.entries(db).map(([k, rows]) => [
        k,
        rows.filter((r) => {
          if (user.company && r.company !== user.company) return false;
          if (user.role !== "employee") return true;
          const matches = (s) =>
            s.company === user.company && employeeMatches(user, s);
          if (k === "companies") return true;
          if (k === "staff") return matches(r);
          if (!["leave", "time", "learn", "goals", "pay"].includes(k))
            return false;
          if (k === "pay" && r.status !== "Released") return false;
          return db.staff.some((s) => s.id === r.employee && matches(s));
        }),
      ]),
    );
  }
  function apply(db, user, action, v, { firstReview = false } = {}) {
    const text = (key) => {
      check(
        typeof v[key] === "string" && v[key].trim() && v[key].length <= 1000,
        "Enter " + key,
      );
      return v[key].trim();
    };
    const num = (k, max = 1e8) => {
      check(
        Number.isSafeInteger(v[k]) && v[k] >= 0 && v[k] <= max,
        "Invalid " + k,
      );
      return v[k];
    };
    const date = (k) => {
      const s = text(k);
      check(
        /^\d{4}-\d\d-\d\d$/.test(s) &&
          !isNaN(Date.parse(s)) &&
          new Date(s).toISOString().startsWith(s),
        "Invalid date",
      );
      return s;
    };
    const company = text("company");
    check(!user.company || user.company === company, "Company access denied");
    const rows = (k) => db[k].filter((r) => r.company === company);
    const get = (k, id = v.id) => {
      const r = rows(k).find((x) => x.id === id);
      check(r, "Record unavailable");
      return r;
    };
    const insert = (k, values) => {
      const r = { id: crypto.randomUUID(), company, ...values };
      db[k].unshift(r);
      return r;
    };
    const review = ["approve", "reject", "release", "settle"].includes(action);
    if (user.role === "employee") {
      check(
        action === "leave" &&
          user.company &&
          employeeMatches(user, get("staff", v.employee)),
        "Self-service access denied",
      );
    } else
      check(
        user.role === "demo" || user.role === (review ? "reviewer" : "hr"),
        "Role cannot perform this action",
      );
    let r;
    let auditAction = action;
    if (action === "company") {
      check(
        !user.company && !rows("companies").length,
        "Company already exists or restricted",
      );
      r = insert("companies", {});
    } else {
      check(rows("companies").length, "Select a company");
      if (action === "hire")
        r = insert("hire", {
          name: text("name"),
          role: text("role"),
          question: text("question"),
          status: "Invited",
        });
      else if (action === "answer" || action === "score") {
        r = get("hire");
        if (action === "answer") {
          check(r.status === "Invited");
          Object.assign(r, { answer: text("answer"), status: "Submitted" });
        } else {
          check(r.status === "Submitted");
          Object.assign(r, { score: num("score", 100), status: "Reviewed" });
        }
      } else if (action === "staff") {
        const c = v.id && get("hire");
        if (c) check(c.status === "Reviewed");
        const code = text("code").toUpperCase();
        check(
          !rows("staff").some((s) => s.code === code),
          "Employee code already exists",
        );
        r = insert("staff", {
          code,
          name: c ? c.name : text("name"),
          role: c ? c.role : text("role"),
          site: text("site"),
          department: text("department"),
          unit: text("unit"),
          start: date("start"),
          salary: num("salary"),
          rate: num("rate"),
          allowance: num("allowance", 366),
          status: "Onboarding",
        });
        if (c) c.status = "Hired";
      } else if (action === "activate") {
        r = get("staff");
        check(r.status === "Onboarding");
        Object.assign(r, { documents: text("documents"), status: "Active" });
      } else if (review) {
        const k =
          action === "release" ? "pay" : action === "settle" ? "exit" : "leave";
        r = get(k);
        check(
          r.status === "Pending" &&
            (user.subjectId && r.authorId ? r.authorId !== user.subjectId : r.author !== user.name),
          "Another reviewer is required",
        );
        const s = get("staff", r.employee);
        check(s.status === (k === "exit" ? "Clearing" : "Active"));
        if (firstReview && action !== "reject") {
          check(user.subjectId, "A reviewer identity is required");
          r.firstApproval = { reviewerId: user.subjectId, at: new Date().toISOString() };
          auditAction = "approval-first";
        } else {
          if (k === "exit") s.status = "Separated";
          r.status =
            action === "reject"
              ? "Rejected"
              : k === "pay"
                ? "Released"
                : k === "exit"
                  ? "Settled"
                  : "Approved";
          r.reviewer = user.name;
          if (user.subjectId) r.reviewerId = user.subjectId;
        }
      } else if (action === "complete" || action === "appraise") {
        r = get(action === "complete" ? "learn" : "goals");
        check(
          r.status === "Open" && get("staff", r.employee).status === "Active",
        );
        r.result = text("result");
        r.status = "Completed";
      } else {
        const s = get("staff", v.employee);
        check(s.status === "Active", "Select an active employee");
        const own = (k) => rows(k).filter((x) => x.employee === s.id);
        const add = (values) =>
          insert(action, {
            employee: s.id, author: user.name,
            ...(user.subjectId ? { authorId: user.subjectId } : {}), ...values,
          });
        if (action === "time" || action === "leave") {
          const start = date("start"),
            end = action === "time" ? start : date("end");
          check(
            start >= s.start &&
              end >= start &&
              end.slice(0, 4) === start.slice(0, 4),
            "Check employment dates and calendar year",
          );
          check(
            !own("time").some((t) => t.start >= start && t.start <= end) &&
              !own("leave").some(
                (l) =>
                  l.status !== "Rejected" && l.start <= end && l.end >= start,
              ),
            "Attendance or leave already recorded",
          );
          check(
            !own("pay").some(
              (p) => p.month >= start.slice(0, 7) && p.month <= end.slice(0, 7),
            ),
            "Payroll already prepared",
          );
          if (action === "time") {
            const hours = num("hours", 24),
              ot = num("ot", 24);
            check(hours > 0 && ot <= hours, "Check hours");
            r = add({ start, shift: text("shift"), hours, ot });
          } else {
            const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
            const used = own("leave")
              .filter(
                (l) =>
                  l.status !== "Rejected" &&
                  l.start.slice(0, 4) === start.slice(0, 4),
              )
              .reduce((a, l) => a + l.days, 0);
            check(days + used <= s.allowance, "Annual leave balance exceeded");
            r = add({
              start,
              end,
              days,
              reason: text("reason"),
              status: "Pending",
            });
          }
        } else if (action === "pay") {
          const month = text("month");
          check(
            /^\d{4}-(0[1-9]|1[012])$/.test(month) &&
              month >= s.start.slice(0, 7),
            "Invalid pay period",
          );
          check(
            !own("pay").some((p) => p.month === month),
            "Duplicate payroll",
          );
          check(
            !own("leave").some(
              (l) =>
                l.status === "Pending" &&
                l.start.slice(0, 7) <= month &&
                l.end.slice(0, 7) >= month,
            ),
            "Review leave first",
          );
          const ot = own("time")
            .filter((t) => t.start.startsWith(month))
            .reduce((a, t) => a + t.ot, 0);
          const benefits = num("benefits"),
            tax = num("tax"),
            deductions = num("deductions");
          const net = s.salary + ot * s.rate + benefits - tax - deductions;
          check(net >= 0, "Negative net pay");
          r = add({
            month,
            base: s.salary,
            ot,
            overtime: ot * s.rate,
            benefits,
            tax,
            deductions,
            net,
            status: "Pending",
          });
        } else if (action === "exit") {
          const end = date("end");
          check(
            end >= s.start &&
              !["leave", "pay"].some((k) =>
                own(k).some((x) => x.status === "Pending"),
              ),
            "Check dates and pending approvals",
          );
          check(
            !own("time").some((x) => x.start > end) &&
              !own("leave").some(
                (x) => x.status === "Approved" && x.end > end,
              ) &&
              !own("pay").some((x) => x.month > end.slice(0, 7)),
            "Later records exist",
          );
          r = add({
            end,
            clearance: text("clearance"),
            settlement: num("settlement"),
            status: "Pending",
          });
          s.status = "Clearing";
        } else {
          check(["goals", "learn"].includes(action));
          r = add({
            title: text("title"),
            target: text("target"),
            due: date("due"),
            status: "Open",
          });
        }
      }
    }
    const at = new Date().toISOString();
    if (["leave", "pay", "exit"].includes(action)) r.submittedAt = at;
    insert("events", {
      actor: user.name,
      action: auditAction,
      record: r.id,
      at,
    });
  }
  return { empty, visible, apply };
})();
if (typeof module !== "undefined") module.exports = HR;
