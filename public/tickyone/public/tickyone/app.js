"use strict";
const $ = (q) => document.querySelector(q);
const el = (tag, ...items) => {
  const n = document.createElement(tag);
  n.append(...items.flat().filter((x) => x != null));
  return n;
};
const box = (cls, ...items) => {
  const n = el("div", ...items);
  n.className = cls;
  return n;
};
const btn = (label, fn, cls = "") => {
  const b = el("button", label);
  b.type = "button";
  b.onclick = fn;
  b.className = cls;
  return b;
};
function select(values, value) {
  const s = el("select");
  for (const item of values) {
    const [id, label] = Array.isArray(item) ? item : [item, item];
    s.add(new Option(label, id));
  }
  if (value != null) s.value = value;
  return s;
}
const money = (x) => x == null ? "—" : "৳" + x.toLocaleString("en-IN");
const today = new Date().toLocaleDateString("sv-SE", {
  timeZone: "Asia/Dhaka",
});
const month = today.slice(0, 7);
const demo = { name: "Sandbox HR", role: "demo" };
const key = "tickyone.group.v2";
function seed() {
  const d = HR.empty();
  ["Delta Foods", "River Retail", "Orchid Health"].forEach((company, i) => {
    const add = (a, v) => HR.apply(d, demo, a, { company, ...v });
    add("company");
    for (let j = 0; j < 4; j++) {
      const unit = ["Factory", "Retail", "Field", "Corporate"][j];
      add("staff", {
        code: "BD-" + (101 + i * 4 + j),
        name: [
          "Nadia Islam",
          "Karim Ali",
          "Muna Akter",
          "Hasan Ahmed",
          "Sumaiya Noor",
          "Tariq Khan",
          "Rafi Das",
          "Sara Rahman",
          "Fahim Alam",
          "Lina Roy",
          "Sadia Haque",
          "Anik Saha",
        ][i * 4 + j],
        role: ["Supervisor", "Associate", "Representative", "Analyst"][j],
        unit,
        department: ["Production", "Operations", "Sales", "Finance"][j],
        site: ["Gazipur", "Dhaka", "Sylhet", "Banani"][j],
        start: "2025-01-01",
        salary: 30000 + j * 7000 + i * 1500,
        rate: 150,
        allowance: 16,
      });
      const employee = d.staff[0].id;
      if (i === 1 && j === 3) continue;
      add("activate", { id: employee, documents: "Sample verification" });
      if (j === 2) {
        add("leave", {
          employee,
          start: today,
          end: today,
          reason: "Personal",
        });
        d.leave[0].submittedAt = new Date(Date.now() - (i === 0 ? 30 : 5) * 3600000).toISOString();
      } else
        add("time", {
          employee,
          start: today,
          hours: 8 + j,
          ot: j,
          shift: "Day",
        });
      if (j === 0)
        add("learn", {
          employee,
          title: "Site induction",
          target: "Safety checklist",
          due: today,
        });
      if (j === 1)
        add("goals", {
          employee,
          title: "Inventory accuracy",
          target: "99%",
          due: today,
        });
    }
    add("hire", {
      name: ["Naila Khan", "Bijoy Sen", "Dia Islam"][i],
      role: "Officer",
      question: "How would you handle an incorrect timesheet?",
    });
  });
  return d;
}
let db = JSON.parse(sessionStorage.getItem(key)) || seed(),
  user = demo,
  token = "",
  revision,
  workspace,
  company = "",
  page = "Apps",
  search = "",
  overdueOnly = false;
const dialog = $("dialog"),
  view = $("section");
const sandboxRead = new Set();
const demoModules = new Map();
const demoChannels = new Map();
const demoPreferences = new Map();
const demoAlertPreferences = new Map();
const demoDeliveries = new Map();
const demoBranding = new Map();
const demoApprovalRoutes = new Map();
const demoFinalRoutes = new Map();
const demoApprovalHours = new Map();
const demoEscalation = new Map();
const demoConfigurationEvents = [];
const demoSites = new Map();
const demoMembers = [
  { id: "sample-operator", name: "Sample HR operator", enabled: true, administrator: false, grants: [] },
  { id: "sample-reviewer", name: "Sample reviewer", enabled: true, administrator: false, grants: [] },
];
const demoAccessEvents = [];
const demoNotices = [{
  id: "sample-notice", company: "Delta Foods", title: "Dhaka office safety briefing",
  body: "The next safety briefing is in the training room. Please bring your employee badge.",
  status: "published", createdAt: new Date().toISOString(), publishedAt: new Date().toISOString(), endsOn: null,
}];
const demoRooms = [{ id: "sample-room", company: "Delta Foods", site: "Gazipur", name: "Training room", capacity: 12 }];
const demoRoomBookings = [];
const demoDesks = ["A-01", "A-02", "A-03"].map((name) => ({
  id: "sample-desk-" + name, name, company: "Delta Foods", site: "Gazipur",
}));
const demoSeatBookings = [
  { id: "sample-seat-booking", seatId: demoDesks[1].id, company: "Delta Foods", day: today, mine: false },
  { id: "sample-seat-cancelled", seatId: demoDesks[0].id, company: "Delta Foods", day: today, mine: false, cancelled: true },
];
const demoLunchCutoffs = new Map();
const demoLunchChoices = new Map();
const demoLunchOverrides = new Map();
const demoLunchCorrections = new Map();
let lunchHistoryFilters = null;
const demoLunchClaims = [];
let lunchClaimFilters = null;
const demoTicketTargets = new Map();
const demoTicketOperators = [{ id: "sample-desk-operator", name: "Sandbox HR" }, { id: "sample-support", name: "Sample support operator" }];
const demoTickets = [{
  id: "sample-helpdesk", company: "Delta Foods", title: "Training room display",
  description: "The display in the training room does not detect the meeting laptop.",
  category: "workplace", status: "open", requester: "Sample employee",
  createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
  history: [{ seq: 1, action: "ticket-submit", actor: "Sample employee", at: new Date().toISOString() }],
}];
let ticketSelection = null;
const demoVisits = [{
  id: "sample-visit", company: "Delta Foods", site: "Gazipur", visitor: "Sample guest",
  host: "Sample host", purpose: "Supplier introduction", reference: "5A6B7C8D1234ABCD", day: today, status: "planned",
}];
let visitFilters = null;
const demoAssets = [
  { id: "sample-asset-laptop", company: "Delta Foods", site: "Gazipur", tag: "DF-LAP-01", name: "Sample laptop",
    category: "laptop", state: "available", history: [] },
  { id: "sample-asset-monitor", company: "Delta Foods", site: "Gazipur", tag: "DF-MON-01", name: "Sample monitor",
    category: "monitor", state: "available", history: [{
      assignedAt: new Date().toISOString(), employee: { code: "SAMPLE", name: "Sample employee" },
    }] },
];
let assetFilters = null;
const sampleDeparture = TickyRoomTime.localInput(Date.now() + 3600000);
const demoTrips = [{
  id: "sample-route", company: "Delta Foods", site: "Gazipur", route: "Gazipur staff shuttle",
  pickup: "Main reception", day: sampleDeparture.slice(0, 10), departure: sampleDeparture.slice(11),
  capacity: 3, passengers: [{ code: "SAMPLE-01", name: "Sample passenger" }],
}];
let tripFilters = null;

const demoConnectedApps = [{
  id: "sample-office", company: "Delta Foods", name: "Microsoft 365 portal", provider: "microsoft",
  audience: "all", url: "https://www.microsoft365.com/", retiredAt: null,
}];
let roomDay = today;
let seatDay = today;
const companyRoleNames = { "module-admin": "Module administrator", hr: "HR operator", reviewer: "Reviewer", employee: "Employee self-service" };
let accessQuery = "";
let issuedPreview = null;
let workspaceQuery = "";
const demoHoursFor = (name) => demoApprovalHours.get(name) || { leave: 24 };
const deadlineFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka",
});
const demoReviewers = [
  { id: "sample-reviewer-a", name: "Sample reviewer A" },
  { id: "sample-reviewer-b", name: "Sample reviewer B" },
];
let demoReviewer = demoReviewers[0];
let demoRecipient = "";
const defaultBranding = { displayName: "", theme: "standard" };
const themeLabels = TickyWorkspace.themes;
const channelLabels = TickyWorkspace.channels;
const channelIds = Object.keys(channelLabels);
const demoAvailable = (name) => demoChannels.get(name) || channelIds;
const demoPreferenceKey = (name, recipient) => JSON.stringify([name, recipient]);
const demoChosen = (name, recipient = "") =>
  ((recipient ? demoAlertPreferences.get(demoPreferenceKey(name, recipient)) : demoPreferences.get(name)) || [])
    .filter((channel) => demoAvailable(name).includes(channel));
const enabled = (module, entity) => {
  const modules = workspace ? user.entities.find(({ name }) => name === entity)?.modules
    : user.role === "demo" ? demoModules.get(entity)?.modules || TickyWorkspace.ids : TickyWorkspace.defaultIds;
  return Boolean(modules?.includes(module));
};
const rows = (k) => {
  const module = TickyWorkspace.moduleForData(k);
  return db[k].filter((x) => (!company || x.company === company) && (!module || enabled(module, x.company)));
};
const person = (id) => db.staff.find((x) => x.id === id);
const identity = (s) => s.code + " · " + s.name;
function demoReviewStep(module, record) {
  return TickyWorkspace.reviewStep(demoApprovalRoutes.get(record.company)?.[module],
    demoFinalRoutes.get(record.company)?.[module], record);
}
function demoInboxItems(reviewer) {
  const now = Date.now();
  return TickyWorkspace.inbox(db, { ...demo, subjectId: reviewer.id }, demoReviewStep, (name) => demoEscalation.get(name))
    .filter((item) => (!company || item.company === company) && enabled(TickyWorkspace.moduleForData(item.list), item.company))
    .map((item) => {
      if (!item.actions.length && !item.escalation) return item;
      const module = TickyWorkspace.moduleForData(item.list);
      const record = db[item.list].find(({ id, company }) => id === item.record && company === item.company);
      const submitted = db.events.find(({ action, record }) => action === item.list && record === item.record)?.at;
      return TickyWorkspace.withApprovalDeadline(item,
        TickyWorkspace.approvalDeadline(demoHoursFor(item.company)[module], record, item.stage, now, submitted));
    }).filter((item) => item && !sandboxRead.has(item.id));
}

function sampleWorkplaceInbox() {
  const ticketItems = demoTickets.filter(({ status }) => status === "open").map(({ company, id, history }) => ({
    id: "ticket:" + id + ":" + history[0].seq, company, module: "helpdesk", destination: "Helpdesk", record: id,
    title: "Helpdesk ticket needs review", status: "Open", at: history[0].at, actions: [],
  }));
  const mealItems = demoLunchClaims.filter(({ status }) => status === "pending").map(({ company, day, id }) => ({
    id: "meal:" + id, company, day, module: "lunch", destination: "Lunch", record: id,
    title: "Meal claim needs review", status: "Pending", actions: [],
  }));
  return [...ticketItems, ...mealItems, ...TickyKnowledge.inbox(), ...TickyLearning.inbox()];
}

function openWorkplaceNotice(item) {
  company = item.company;
  const entityId = workspace ? user.entities.find(({ name }) => name === company)?.id : company;
  if (item.destination === "Helpdesk") ticketSelection = { entityId, id: item.record };
  if (item.destination === "Lunch") lunchClaimFilters = { entityId, from: item.day, through: item.day };
  if (item.destination === "Assets") assetFilters = { entityId, tag: item.tag };
  if (item.destination === "Transport") tripFilters = { entityId, day: item.day };
  if (item.destination === "Policy Library") TickyKnowledge.open(entityId, item.record, item.version);
  if (item.destination === "Learning Hub") TickyLearning.open(entityId, item.record, user.role === "demo");
  go(item.destination);
}
function canReview(module, record) {
  if (user.role === "demo") {
    const { reviewerId } = demoReviewStep(module, record);
    return !reviewerId || reviewerId === demoReviewer.id;
  }
  return user.role === "reviewer" && (workspace ? record.reviewAllowed : !TickyWorkspace.isAuthor(user, record));
}
const approvalStage = (module, record) => record.status === "Pending" &&
  (user.role === "demo" && module ? demoReviewStep(module, record).stage : record.approvalStage);
const canWrite = () => ["hr", "demo"].includes(user.role);
async function privateRequest(secret, body) {
  const res = await fetch("/api/tickyone", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + secret,
    },
    body: JSON.stringify(body),
  });
  const result = await res.json().catch(() => ({}));
  if (!res.ok) throw Error(result.error || "The private workspace is unavailable.");
  return result;
}
async function request(secret, body) {
  const result = await privateRequest(secret, body);
  ({ data: db, user, revision, workspace } = result);
  token = secret;
  issuedPreview = null;
  return result;
}

function logDemoConfiguration(company, action, beforeModules, afterModules) {
  demoConfigurationEvents.unshift({
    id: crypto.randomUUID(), company, actor: demo.name, action, at: new Date().toISOString(), record: company,
    beforeModules, afterModules,
  });
}
async function save(action, values) {
  if (action === "inbox-read" && !workspace) sandboxRead.add(values.id);
  else if (token) return request(token, { action, values, revision });
  else {
    const module = TickyWorkspace.moduleFor(action);
    if (module && !enabled(module, values.company)) throw Error("App unavailable for this company.");
    const list = TickyWorkspace.reviewList(action);
    const pending = list && db[list].find(({ id, company }) => id === values.id && company === values.company);
    if (pending && !canReview(module, pending)) throw Error("This workflow is assigned to another reviewer.");
    const next = structuredClone(db);
    HR.apply(
      next,
      list
        ? { ...demo, name: demoReviewer.name, subjectId: demoReviewer.id }
        : demo,
      action,
      values,
      { firstReview: pending && approvalStage(module, pending) === "first" },
    );
    if (list) {
      const record = next[list].find(({ id }) => id === values.id);
      const channels = demoChosen(values.company);
      if (channels.length && record.status !== "Pending") demoDeliveries.set(TickyWorkspace.noticeId(list, record), {
        company: values.company, module,
        deliveries: channels.map((channel) => ({ channel, status: "queued", createdAt: new Date().toISOString() })),
      });
    }
    sessionStorage.setItem(key, JSON.stringify(next));
    db = next;
  }
}
function connectLocationFields(form) {
  const entity = form.elements.namedItem("company");
  const site = form.elements.namedItem("site");
  const department = form.elements.namedItem("department");
  if (!user.tenant || !entity || !site || !department) return;
  const sites = () => user.entities.find((row) => row.name === entity.value)?.sites || [];
  const updateDepartments = () => {
    const selected = sites().find((row) => row.name === site.value);
    department.replaceChildren(...(selected?.departments || []).map(({ name }) => new Option(name)));
  };
  const updateSites = () => {
    site.replaceChildren(...sites().map(({ name }) => new Option(name)));
    updateDepartments();
  };
  site.addEventListener("change", updateDepartments);
  entity.addEventListener("change", updateSites);
  updateSites();
}
function modal(title, fields, submit, summary = "") {
  dialog.setAttribute("aria-label", title);
  const form = el("form", el("h2", title), el("p", summary));
  const error = el("output");
  for (const [name, label, type = "text", value, optional = false] of fields) {
    const input = Array.isArray(type) ? select(type, value) : el(type === "textarea" ? "textarea" : "input");
    if (!Array.isArray(type)) {
      if (type !== "textarea") input.type = type;
      if (type === "checkbox") {
        input.checked = value;
        input.value = "on";
      } else input.value = value ?? "";
      if (type === "number") input.min = 0;
    }
    input.name = name;
    input.required = type !== "checkbox" && !optional;
    const field = type === "checkbox" ? el("label", input, label) : el("label", label, input);
    if (type === "checkbox") field.className = "checkbox-field";
    form.append(field);
  }
  connectLocationFields(form);
  const ok = el("button", "Confirm");
  ok.className = "primary";
  form.append(
    error,
    box(
      "actions",
      btn("Cancel", () => dialog.close()),
      ok,
    ),
  );
  form.onsubmit = async (e) => {
    e.preventDefault();
    ok.disabled = true;
    const v = Object.fromEntries(new FormData(form));
    for (const n of form.elements)
      if (n.type === "number") v[n.name] = n.valueAsNumber;
    try {
      await submit(v);
      dialog.close();
      render();
    } catch (err) {
      error.textContent = err.message;
    } finally {
      ok.disabled = false;
    }
  };
  dialog.replaceChildren(form);
  dialog.showModal();
}
const companies = () => rows("companies").map((c) => c.company);
const active = () => rows("staff").filter((s) => s.status === "Active");
function edit(label, action, fields = [], record = null, employee = false) {
  const permitted = (entity) => enabled(TickyWorkspace.moduleFor(action), entity);
  const extra = record
    ? []
    : employee
      ? [
          [
            "employee",
            "Employee",
            active().filter((s) => permitted(s.company)).map((s) => [s.id, identity(s) + " · " + s.company]),
          ],
        ]
      : [["company", "Company", companies().filter(permitted)]];
  const formFields = user.tenant && action === "staff"
    ? fields.map(([name, caption, ...rest]) => ["site", "department"].includes(name) ? [name, caption, []] : [name, caption, ...rest])
    : fields;
  modal(
    label,
    [...extra, ...formFields],
    (v) =>
      save(action, {
        ...v,
        id: record?.id,
        company: record?.company || person(v.employee)?.company || v.company,
      }),
    record
      ? [
          record.company,
          record.employee ? identity(person(record.employee)) : record.name,
          record.question,
          record.answer,
          record.net != null ? money(record.net) : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : "",
  );
}
function table(title, headers, records) {
  return el(
    "article",
    el("h2", title + " · " + records.length),
    records.length
      ? box(
          "scroll",
          el(
            "table",
            el(
              "thead",
              el(
                "tr",
                headers.map((x) => el("th", x)),
              ),
            ),
            el(
              "tbody",
              records.map((row) =>
                el(
                  "tr",
                  row.map((x) => el("td", x)),
                ),
              ),
            ),
          ),
        )
      : el("p", "No records in this view."),
  );
}
function go(next) {
  page = next;
  search = "";
  render();
  view.querySelector("h1")?.focus({ preventScroll: true });
}
const groups = {
  GROUP: ["Overview", "Companies", "Employees", "Onboarding"],
  TALENT: ["Recruitment", "Examinations", "Performance", "Training"],
  OPERATIONS: [
    "Self-service",
    "Attendance",
    "Leave",
    "Payroll",
    "Payslips",
    "Exits",
  ],
  CONTROL: ["Audit"],
};
const staffFields = [
  ["code", "Employee ID"],
  ["unit", "Workforce", ["Factory", "Retail", "Field", "Corporate"]],
  ["site", "Site / outlet"],
  ["department", "Department"],
  ["start", "Joining date", "date", today],
  ["salary", "Monthly base · BDT", "number"],
  ["rate", "Overtime rate per hour · BDT", "number"],
  ["allowance", "Annual leave days", "number"],
];
const names = [
  ["name", "Full name"],
  ["role", "Position"],
];
const amount = (key, label) => [key, label, "number", 0];
const day = (key, label) => [key, label, "date", today];
function slip(p) {
  const s = person(p.employee);
  dialog.setAttribute("aria-label", "Payslip for " + s.name);
  dialog.replaceChildren(
    el("h2", p.company + " · Payslip"),
    el("p", identity(s) + " · " + p.month),
    ...["base", "overtime", "benefits", "tax", "deductions", "net"].map((k) =>
      box("line", k, money(p[k])),
    ),
    btn("Print", () => window.print()),
    btn("Close", () => dialog.close()),
  );
  dialog.showModal();
}

function moduleSettings() {
  const catalog = TickyWorkspace.catalogue("hr", TickyWorkspace.ids);
  const entities = workspace ? user.entities : db.companies.map(({ company: name }) => ({
    id: name, name, branding: demoBranding.get(name) || defaultBranding,
    notificationChannels: demoAvailable(name), lunchCutoff: demoLunchCutoffs.get(name) || "11:00", ticketTargets: demoTicketTargets.get(name) || {},
    lunchOverride: demoLunchOverrides.get(name) || false,
    ...(demoModules.get(name) || { modules: TickyWorkspace.ids }),
  }));
  for (const { id, name, modules, latestChange, notificationChannels, branding, lunchCutoff, ticketTargets, lunchOverride } of entities) {
    if (company && company !== name) continue;
    const change = btn("Edit apps", () => modal(
      "Apps for " + name,
      catalog.map((app) => [app.id, app.name, "checkbox", modules.includes(app.id)]),
      async (fields) => {
        const selected = TickyWorkspace.ids.filter((module) => fields[module] === "on");
        if (token) await save("set-modules", { entityId: id, modules: selected });
        else if (selected.length !== modules.length || selected.some((id) => !modules.includes(id))) {
          demoModules.set(name, { modules: selected, latestChange: { actor: demo.name, at: new Date().toISOString() } });
          logDemoConfiguration(name, "module-selection", modules, selected);
        }
      },
      "Clearing a checkbox hides the app and preserves its records.",
    ));
    const channels = btn("Edit notification channels", () => editChannels(
      "Notification channels for " + name, channelIds, notificationChannels, async (selected) => {
        if (token) await save("set-notification-policy", { entityId: id, channels: selected });
        else if (selected.some((channel) => !notificationChannels.includes(channel)) || selected.length !== notificationChannels.length) {
          demoChannels.set(name, selected);
          logDemoConfiguration(name, "notification-channels");
        }
      },
      "Members choose whether to queue decision alerts. Delivery is simulated in this build.",
    ));
    const editBranding = btn("Edit branding", () => modal(
      "Branding for " + name,
      [
        ["displayName", "Workspace display name", "text", branding.displayName, true],
        ["theme", "Color theme", Object.entries(themeLabels), branding.theme],
      ],
      async (fields) => {
        const desired = TickyWorkspace.normalizeBranding(fields);
        if (!desired) throw Error("Choose a theme and use up to 60 characters on one line.");
        if (token) await save("set-branding", { entityId: id, ...desired });
        else if (desired.displayName !== branding.displayName || desired.theme !== branding.theme) {
          demoBranding.set(name, desired);
          logDemoConfiguration(name, "company-branding");
        }
        company = name;
      },
      "Leave the display name blank to use the company name.",
    ));
    const editLunch = modules.includes("lunch") ? btn("Edit lunch cutoff", () => modal(
      "Lunch cutoff for " + name, [["cutoff", "Cutoff (Dhaka)", "time", lunchCutoff]],
      async ({ cutoff }) => {
        if (token) await save("set-lunch-cutoff", { entityId: id, cutoff });
        else {
          demoLunchCutoffs.set(name, cutoff);
          if (cutoff !== lunchCutoff) logDemoConfiguration(name, "lunch-cutoff");
        }
      },
    )) : null;
    const editTickets = modules.includes("helpdesk") ? btn("Edit Helpdesk targets", () => modal(
      "Helpdesk resolution targets for " + name,
      Object.entries(TickyWorkspace.ticketCategories).map(([id, label]) => [id, label + " (hours)", "number", ticketTargets[id] || 0]),
      async (hours) => {
        const desired = TickyWorkspace.normalizeTicketTargets(hours);
        if (!desired) throw Error("Use whole hours from 0 to 720 for each ticket category.");
        if (token) await save("set-ticket-targets", { entityId: id, hours: desired });
        else if (JSON.stringify(desired) !== JSON.stringify(ticketTargets)) {
          demoTicketTargets.set(name, desired);
          logDemoConfiguration(name, "ticket-targets");
        }
      }, "Use 0 to turn off a target. Changes apply to new and reopened tickets.",
    )) : null;
    const editOverride = modules.includes("lunch") ? btn("Lunch corrections policy", () => modal(
      "Lunch corrections for " + name, [["enabled", "Allow HR to correct closed lunch responses", "checkbox", lunchOverride]],
      async (fields) => {
        const enabled = fields.enabled === "on";
        if (token) await save("set-lunch-override", { entityId: id, enabled });
        else if (enabled !== lunchOverride) {
          demoLunchOverrides.set(name, enabled);
          logDemoConfiguration(name, "lunch-override");
        }
      },
    )) : null;
    view.append(el("article", box("line", el("h2", name), box("actions", change, channels, editBranding, editLunch, editOverride, editTickets)),
      el("p", catalog.filter((app) => modules.includes(app.id)).map((app) => app.name).join(" · ") || "No apps enabled."),
      el("p", "Notification channels · " + (notificationChannels.map((id) => channelLabels[id]).join(", ") || "Off")),
      el("p", "Branding · " + (branding.displayName || name) + " · " + themeLabels[branding.theme]),
      latestChange ? el("p", "Last admin change by " + latestChange.actor + " · " + new Date(latestChange.at).toLocaleString()) : null));
  }
}

function editChannels(title, available, selected, submit, summary) {
  modal(title, available.map((id) => [id, channelLabels[id], "checkbox", selected.includes(id)]),
    (fields) => submit(available.filter((id) => fields[id] === "on")), summary);
}

function approvalSettings() {
  const workflows = Object.entries(TickyWorkspace.approvalWorkflows);
  const entities = workspace ? user.entities : db.companies.map(({ company: name }) => ({
    id: name, name, approvalRoutes: demoApprovalRoutes.get(name) || {},
    finalApprovalRoutes: demoFinalRoutes.get(name) || {}, approvalHours: demoHoursFor(name),
    escalationReviewer: demoEscalation.get(name) || "", reviewers: demoReviewers,
  }));
  for (const { id, name, approvalRoutes, finalApprovalRoutes, approvalHours, escalationReviewer, reviewers } of entities) {
    if (company && company !== name) continue;
    const names = new Map(reviewers.map((reviewer) => [reviewer.id, reviewer.name]));
    const choices = reviewers.map(({ id, name }) => [id, name + " · " + id]);
    const options = (defaultLabel, assigned) => [
      ["", defaultLabel], ...choices,
      ...(assigned && !names.has(assigned) ? [[assigned, "Unavailable reviewer · " + assigned]] : []),
    ];
    const edit = btn("Edit routing", () => modal(
      "Approval routing for " + name,
      workflows.flatMap(([module, title]) => {
        const assigned = approvalRoutes[module] || "";
        const final = finalApprovalRoutes[module] || "";
        return [
          [module, title, options("Any company reviewer", assigned), assigned, true],
          ["final-" + module, "Final reviewer for " + title, options("One review", final), final, true],
        ];
      }),
      async (fields) => {
        const routes = Object.fromEntries(workflows.map(([module]) => [module, fields[module]]));
        const finalRoutes = Object.fromEntries(workflows.map(([module]) => [module, fields["final-" + module]]));
        if (!workflows.every(([module]) => TickyWorkspace.validReviewPair(routes[module], finalRoutes[module]))) {
          throw Error("Choose different reviewers for the first and final stages.");
        }
        if (token) await save("set-approval-routes", { entityId: id, routes, finalRoutes });
        else {
          demoApprovalRoutes.set(name, routes);
          demoFinalRoutes.set(name, finalRoutes);
          if (workflows.some(([module]) => routes[module] !== (approvalRoutes[module] || "") ||
            finalRoutes[module] !== (finalApprovalRoutes[module] || ""))) logDemoConfiguration(name, "approval-routing");
        }
      },
      "Routing applies to pending and future requests.",
    ));
    const editDeadlines = btn("Edit deadlines", () => modal(
      "Approval deadlines for " + name,
      workflows.map(([module, title]) => [module, title + " hours", "number", approvalHours[module] || 0]),
      async (hours) => {
        if (!Object.values(hours).every(TickyWorkspace.validApprovalHours)) {
          throw Error("Use whole hours from 0 to 720 for each workflow.");
        }
        if (token) await save("set-approval-deadlines", { entityId: id, hours });
        else if (workflows.some(([module]) => hours[module] !== (approvalHours[module] || 0))) {
          demoApprovalHours.set(name, hours);
          logDemoConfiguration(name, "approval-deadline");
        }
      },
      "Hours are counted separately for each review stage. Enter 0 to turn a deadline off.",
    ));
    const editEscalation = btn("Edit escalation", () => modal(
      "Approval escalation for " + name,
      [["reviewerId", "Escalation reviewer", options("Off", escalationReviewer), escalationReviewer, true]],
      async ({ reviewerId }) => {
        if (token) await save("set-approval-escalation", { entityId: id, reviewerId });
        else if (reviewerId !== escalationReviewer) {
          demoEscalation.set(name, reviewerId);
          logDemoConfiguration(name, "approval-escalation");
        }
      },
      "This reviewer sees overdue assigned requests in their Inbox. The assigned reviewer still decides.",
    ));
    view.append(el("article", box("line", el("h2", name), box("actions", edit, editDeadlines, editEscalation)),
      ...workflows.map(([module, title]) => {
        const assigned = approvalRoutes[module];
        const final = finalApprovalRoutes[module];
        const firstLabel = assigned ? names.get(assigned) || "Unavailable reviewer" : "Any company reviewer";
        const routing = firstLabel + (final ? " → " + (names.get(final) || "Unavailable reviewer") : "");
        return el("p", title + " · " + routing + (approvalHours[module] ? " · " + approvalHours[module] + " h per review" : ""));
      }),
      el("p", "Escalation · " + (escalationReviewer ? names.get(escalationReviewer) || "Unavailable reviewer" : "Off"))));
  }
}

function notificationPreferences() {
  if (user.role === "demo") {
    const pick = select([["", "Sandbox HR"], ...demoReviewers.map(({ id, name }) => [id, name])], demoRecipient);
    pick.onchange = () => {
      demoRecipient = pick.value;
      render();
    };
    view.append(el("label", "Demo notification recipient", pick));
  }
  const entities = workspace ? user.entities : db.companies.map(({ company: name }) => ({
    id: name, name, notification: { available: demoAvailable(name), selected: demoChosen(name, demoRecipient) },
  }));
  view.append(el("p", user.role === "reviewer" || (user.role === "demo" && demoRecipient)
    ? "Choose channels for overdue approval alerts. This build simulates delivery."
    : "Choose channels for decisions on your requests. This build simulates delivery."));
  for (const { id, name, notification: { available, selected } } of entities) {
    if (company && company !== name) continue;
    const active = available.filter((channel) => selected.includes(channel));
    const edit = btn("Edit preferences", () => editChannels("Notifications for " + name, available, active, async (channels) => {
      if (token) await save("set-notification-preference", { entityId: id, channels });
      else if (demoRecipient) demoAlertPreferences.set(demoPreferenceKey(name, demoRecipient), channels);
      else demoPreferences.set(name, channels);
    }));
    view.append(el("article", box("line", el("h2", name), available.length ? edit : null),
      el("p", available.length ? active.map((channel) => channelLabels[channel]).join(", ") || "Off" : "Company channels are off.")));
  }
}

function demoDeliverySummary(name) {
  const groups = new Map();
  for (const job of demoDeliveries.values()) {
    if (job.company !== name) continue;
    const kind = job.recipient ? "escalation" : "decision";
    for (const { channel, status, createdAt } of job.deliveries) {
      const key = [kind, channel, status].join(":");
      const group = groups.get(key) || { kind, channel, status, count: 0, firstQueuedAt: createdAt };
      group.count++;
      if (createdAt < group.firstQueuedAt) group.firstQueuedAt = createdAt;
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((left, right) =>
    [left.kind, left.channel, left.status].join(":").localeCompare([right.kind, right.channel, right.status].join(":")));
}

function deliveryMonitor() {
  const entities = workspace ? user.entities : db.companies.map(({ company: name }) => ({
    name, deliverySummary: demoDeliverySummary(name),
  }));
  for (const { name, deliverySummary } of entities) {
    if (company && company !== name) continue;
    view.append(table(name, ["Type", "Channel", "Status", "Jobs", "Oldest queued (Dhaka)"],
      deliverySummary.map(({ kind, channel, status, count, firstQueuedAt }) => [
        kind === "escalation" ? "Escalation" : "Decision", channelLabels[channel],
        status[0].toUpperCase() + status.slice(1), count,
        status === "queued" && firstQueuedAt ? deadlineFormat.format(new Date(firstQueuedAt)) : "—",
      ])));
  }
}

function sandboxAudit({ from, through, category, cursor }) {
  const records = [...db.events, ...demoConfigurationEvents].filter((entry) => {
    if ((company && entry.company !== company) || !enabled("audit", entry.company)) return false;
    const isConfiguration = TickyWorkspace.configurationActions.includes(entry.action);
    if (category === "configuration" && !isConfiguration || category === "activity" && isConfiguration) return false;
    const date = new Date(Date.parse(entry.at) + 6 * 3600000).toISOString().slice(0, 10);
    return (!from || date >= from) && (!through || date <= through);
  }).sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
  const offset = cursor ?? 0;
  return { entries: records.slice(offset, offset + 40), next: records.length > offset + 40 ? offset + 40 : null };
}

function downloadAudit(entries) {
  downloadCsv("tickyone-audit.csv", TickyWorkspace.auditCsv(entries));
}

function downloadCsv(filename, content) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const link = el("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function auditBrowser() {
  const admin = user.role === "module-admin";
  const form = el("form");
  form.className = "audit-filters";
  const dates = [["from", "From (Dhaka)"], ["through", "Through (Dhaka)"]].map(([name, label]) => {
    const field = el("input");
    field.name = name;
    field.type = "date";
    return el("label", label, field);
  });
  const category = select([["all", "All events"], ["configuration", "Configuration"], ["activity", "Operational activity"]]);
  category.name = "category";
  form.append(...dates, admin ? "" : el("label", "Event type", category), el("button", "Apply filters"));
  const results = el("div");
  view.append(form, results);
  const fields = () => ({
    ...Object.fromEntries(new FormData(form)),
    category: admin ? "configuration" : category.value,
    entityId: workspace && company ? user.entities.find(({ name }) => name === company)?.id : undefined,
  });
  let requestId = 0;
  async function load(filters, cursors) {
    const id = ++requestId;
    const loading = el("p", "Loading audit history…");
    loading.setAttribute("role", "status");
    results.replaceChildren(loading);
    try {
      if (filters.from && filters.through && filters.from > filters.through) throw Error("Choose an end date on or after the start date.");
      const values = { ...filters, cursor: cursors.at(-1) };
      const { entries, next } = token
        ? await privateRequest(token, { action: "list-audit", values }) : sandboxAudit(values);
      if (id !== requestId || !results.isConnected) return;
      const rows = entries.map((entry) => [
        deadlineFormat.format(new Date(entry.at)), entry.company,
        entry.subjectId ? entry.actor + " · " + entry.subjectId : entry.actor,
        entry.action, entry.record,
        entry.beforeModules ? entry.beforeModules.join(", ") + " → " + entry.afterModules.join(", ") : "",
      ]);
      results.replaceChildren(
        table("Events", ["Time (Dhaka)", "Company", "Actor", "Action", "Record", "Module changes"], rows),
        box("actions",
          cursors.length > 1 ? btn("Previous page", () => load(filters, cursors.slice(0, -1))) : null,
          next !== null ? btn("Next page", () => load(filters, [...cursors, next])) : null,
          entries.length ? btn("Download page CSV", () => downloadAudit(entries)) : null),
      );
    } catch (error) {
      if (id !== requestId || !results.isConnected) return;
      const status = el("p", error.message);
      status.setAttribute("role", "alert");
      results.replaceChildren(status);
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    load(fields(), [null]);
  };
  load(fields(), [null]);
}

function sandboxSites(companyName) {
  if (!demoSites.has(companyName)) {
    const sites = new Map();
    for (const staff of db.staff.filter((person) => person.company === companyName)) {
      if (!sites.has(staff.site)) sites.set(staff.site, { id: staff.site, name: staff.site, departments: [] });
      const site = sites.get(staff.site);
      if (!site.departments.some(({ name }) => name === staff.department)) {
        site.departments.push({ id: staff.department, name: staff.department });
      }
    }
    demoSites.set(companyName, [...sites.values()]);
  }
  return demoSites.get(companyName);
}

function organizationAdmin(tools) {
  const entities = workspace ? user.entities : db.companies.map(({ id, company: name }) => ({ id, name, sites: sandboxSites(name) }));
  const create = (caption, action, fields = {}, demoCreate) => btn(caption, () => modal(caption, [["name", "Name"]],
    async ({ name }) => {
      const clean = name.trim().normalize("NFC");
      if (!clean || clean.length > 120 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(clean)) throw Error("Use a name of 1 to 120 characters on a single line.");
      if (token) await save(action, { ...fields, name: clean });
      else await demoCreate(clean);
      if (action === "create-entity") company = clean;
    }), "primary");
  tools.append(create("Add company", "create-entity", {}, async (name) => {
    await save("company", { company: name });
    logDemoConfiguration(name, "organization-company");
  }));
  if (!entities.length) view.append(el("article", el("p", "Add a company to set up its sites and departments.")));
  for (const entity of entities) {
    if (company && company !== entity.name) continue;
    const addSite = create("Add site", "create-site", { entityId: entity.id }, (name) => {
      if (entity.sites.some((site) => site.name === name)) throw Error("A site with this name already exists.");
      entity.sites.push({ id: crypto.randomUUID(), name, departments: [] });
      logDemoConfiguration(entity.name, "organization-site");
    });
    view.append(el("article", box("line", el("h2", entity.name), addSite),
      entity.sites.length ? el("ul", entity.sites.map((site) => {
        const addDepartment = create("Add department", "create-department", { entityId: entity.id, siteId: site.id }, (name) => {
          if (site.departments.some((department) => department.name === name)) throw Error("A department with this name already exists.");
          site.departments.push({ id: crypto.randomUUID(), name });
          logDemoConfiguration(entity.name, "organization-department");
        });
        return el("li", box("line", el("strong", site.name), addDepartment), el("p",
          site.departments.map(({ name }) => name).join(" · ") || "No departments yet."));
      })) : el("p", "No sites yet.")));
  }
}

function peopleAccess(tools) {
  const entities = (workspace ? user.entities : db.companies.map(({ id, company }) => ({ id, name: company })))
    .filter(({ name }) => !company || company === name);
  const companyNames = new Map(entities.map(({ id, name }) => [id, name]));
  const accessEvent = (subject, action, entityId) => demoAccessEvents.unshift({
    subject, action, entityId, actor: demo.name, at: new Date().toISOString(),
  });
  tools.append(btn("Add user", () => modal("Add user", [["name", "Name"]], async ({ name }) => {
    const clean = name.trim().normalize("NFC");
    if (!clean || clean.length > 120) throw Error("Use a name of 1 to 120 characters.");
    if (token) await save("create-user", { name: clean });
    else {
      demoMembers.unshift({ id: crypto.randomUUID(), name: clean, enabled: true, administrator: false, grants: [] });
      accessEvent(clean, "user-created");
    }
    accessQuery = clean;
  }), "primary"));
  if (issuedPreview) {
    const { key, name, role, expiresAt } = issuedPreview;
    const input = el("input");
    input.value = key;
    input.readOnly = true;
    const status = el("output");
    view.append(el("article", el("h2", "New access key for " + name),
      el("p", companyRoleNames[role] + " · Expires " + deadlineFormat.format(new Date(expiresAt)) + " (Dhaka)"),
      el("label", "Copy this key now. It is shown once.", input),
      box("actions", btn("Copy key", async () => {
        try {
          await navigator.clipboard.writeText(key);
          status.textContent = "Key copied.";
        } catch {
          input.select();
          status.textContent = "Key selected. Use your device's copy action.";
        }
      }), btn("Dismiss key", () => {
        issuedPreview = null;
        render();
      })), status));
  }

  const query = el("input");
  query.type = "search";
  query.value = accessQuery;
  query.maxLength = 120;
  const form = el("form", el("label", "Find a user", query), el("button", "Search"));
  form.className = "audit-filters";
  const results = el("div");
  view.append(form, results);
  const card = (person) => {
    const changeState = btn(person.enabled ? "Disable user" : "Enable user", async () => {
      try {
        if (token) await save("set-user-state", { subjectId: person.id, enabled: !person.enabled });
        else {
          person.enabled = !person.enabled;
          accessEvent(person.name, person.enabled ? "user-enabled" : "user-disabled");
        }
        render();
      } catch (error) {
        alert(error.message);
      }
    });
    const pick = select(entities.map(({ id, name }) => [id, name]));
    const editRoles = btn("Edit company access", () => {
      const entityId = pick.value;
      const selected = person.grants.filter((grant) => grant.entityId === entityId).map(({ role }) => role);
      modal("Access for " + person.name,
        [
          ...Object.entries(companyRoleNames).map(([id, name]) => [id, name, "checkbox", selected.includes(id)]),
          ["employeeCode", "Employee code for self-service", "text", "", true],
        ],
        async (fields) => {
          const roles = Object.keys(companyRoleNames).filter((id) => fields[id] === "on");
          if (token) {
            await save("set-company-grants", { subjectId: person.id, entityId, roles, employeeCode: fields.employeeCode });
          } else {
            if (roles.includes("employee") && !selected.includes("employee") &&
                !db.staff.some((employee) => employee.company === companyNames.get(entityId) &&
                  employee.code === fields.employeeCode.trim().toUpperCase())) throw Error("Enter an employee code from this company.");
            person.grants = person.grants.filter((grant) => grant.entityId !== entityId).concat(roles.map((role) => ({ entityId, role })));
            accessEvent(person.name, "company-grants", entityId);
          }
        }, companyNames.get(entityId) + " · Leave the employee code blank to keep an existing link.");
    });
    const roles = [...new Set(person.grants.map(({ role }) => role))];
    const issue = token && person.enabled && roles.length ? btn("Issue access key", () => modal(
      "Issue access key for " + person.name,
      [
        ["role", "Role", roles.map((id) => [id, companyRoleNames[id]])],
        ["days", "Expires in", [["1", "1 day"], ["7", "7 days"], ["30", "30 days"]], "7"],
      ],
      async ({ role, days }) => {
        const result = await save("issue-access-key", { subjectId: person.id, role, days: Number(days) });
        issuedPreview = { ...result.issuedCredential, name: person.name };
      },
      "Issuing a new key for this role revokes any previous issued key for the same role.",
    )) : null;
    const keys = (person.activeKeys || []).map((credential) => el("li", box("line",
      el("p", companyRoleNames[credential.role] + " key · Expires " + deadlineFormat.format(new Date(credential.expiresAt)) + " (Dhaka)"),
      btn("Revoke key", async () => {
        try {
          await save("revoke-access-key", { subjectId: person.id, keyId: credential.id });
          render();
        } catch (error) {
          alert(error.message);
        }
      }))));
    return el("article",
      box("line", el("h2", person.name), el("em", person.administrator ? "Tenant administrator" : person.enabled ? "Enabled" : "Disabled")),
      el("p", person.grants.filter(({ entityId }) => companyNames.has(entityId))
        .map(({ entityId, role }) => companyNames.get(entityId) + " · " + companyRoleNames[role]).join(" / ") ||
        (person.administrator ? "Managed through provisioning." : "No company access in this selection.")),
      person.administrator ? null : box("actions", changeState,
        entities.length ? [el("label", "Company for " + person.name, pick), editRoles] : null, issue),
      keys.length ? el("ul", keys) : null);
  };
  let sequence = 0;
  async function load(cursors) {
    const id = ++sequence;
    results.replaceChildren(el("p", "Loading users…"));
    try {
      const { people, next, recent } = workspace
        ? await privateRequest(token, { action: "list-access", values: { query: accessQuery, cursor: cursors.at(-1) } })
        : { people: demoMembers.filter((user) => user.name.toLowerCase().includes(accessQuery.toLowerCase())), next: null, recent: demoAccessEvents };
      if (id !== sequence || !results.isConnected) return;
      results.replaceChildren(...(people.length ? people.map(card) : [el("p", "No users match this search.")]));
      if (cursors.length > 1 || next) results.append(box("actions",
        cursors.length > 1 ? btn("Previous page", () => load(cursors.slice(0, -1))) : null,
        next ? btn("Next page", () => load([...cursors, next])) : null));
      const names = new Map((workspace ? user.entities : entities).map(({ id, name }) => [id, name]));
      if (recent.length) results.append(table("Recent access changes", ["Time (Dhaka)", "User", "Action", "Company", "Changed by"],
        recent.map((entry) => [deadlineFormat.format(new Date(entry.at)), entry.subject, entry.action, names.get(entry.entityId) || "", entry.actor])));
    } catch (error) {
      if (id === sequence && results.isConnected) results.replaceChildren(el("p", error.message));
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    accessQuery = query.value.trim();
    load([null]);
  };
  load([null]);
}

function aiUsage() {
  const now = new Date();
  const day = el("input");
  day.type = "date";
  day.required = true;
  day.value = now.toISOString().slice(0, 10);
  const today = day.value;
  const form = el("form", el("label", "Date (UTC)", day), el("button", "Show usage"));
  form.className = "audit-filters";
  const output = el("div");
  view.append(form, output);
  const kinds = { notices: "Notices", policies: "Policy Library", "exam-drafts": "Exam Studio" };
  const outcomes = {
    reserved: "Outcome pending", answered: "Answered", timeout: "Timed out",
    provider_error: "Provider unavailable", invalid_response: "Invalid response",
  };
  const mockEntries = [
    { feature: "policies", sourceCount: 2, startedAt: now.toISOString(), outcome: "answered" },
    { feature: "notices", sourceCount: 1, startedAt: now.toISOString(), outcome: "timeout" },
  ];
  const utcTime = new Intl.DateTimeFormat("en-GB", { timeStyle: "medium", timeZone: "UTC" });
  let sequence = 0;
  async function load(selectedDay, cursors) {
    const id = ++sequence;
    output.replaceChildren(el("p", "Loading AI usage…"));
    try {
      const data = token ? await privateRequest(token, { action: "list-ai-operations", values: { day: selectedDay, cursor: cursors.at(-1) } }) :
        { calls: selectedDay === today ? mockEntries.length : 0, limit: 25, entries: selectedDay === today ? mockEntries : [], next: null };
      if (id !== sequence || !output.isConnected) return;
      const rows = data.entries.map((entry) => [
        utcTime.format(new Date(entry.startedAt)), kinds[entry.feature], entry.sourceCount, outcomes[entry.outcome],
      ]);
      output.replaceChildren(
        el("p", data.calls + " of " + data.limit + " provider requests reserved for " + selectedDay + " UTC."),
        rows.length ? table("Tenant provider requests", ["Time (UTC)", "Feature", "Approved excerpts", "Outcome"], rows) :
          el("p", "No provider requests recorded for this date."),
        box("actions",
          cursors.length > 1 ? btn("Previous page", () => load(selectedDay, cursors.slice(0, -1))) : null,
          data.next ? btn("Next page", () => load(selectedDay, [...cursors, data.next])) : null),
      );
    } catch (error) {
      if (id === sequence && output.isConnected) output.replaceChildren(el("p", error.message));
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    load(day.value, [undefined]);
  };
  load(today, [undefined]);
}

function workspaceSearch() {
  const input = el("input");
  input.type = "search";
  input.maxLength = 120;
  input.value = workspaceQuery;
  const form = el("form", el("label", "Search workspace", input), el("button", "Search"));
  form.className = "audit-filters";
  const results = el("div");
  view.append(form, results);
  let sequence = 0;
  async function load() {
    const id = ++sequence;
    workspaceQuery = input.value.trim();
    if (!workspaceQuery) {
      results.replaceChildren(el("p", "Search employees, published policies, and workspace records."));
      return;
    }
    results.replaceChildren(el("p", "Searching…"));
    try {
      const terms = TickySearch.terms(workspaceQuery);
      if (!terms) throw Error("Use up to 120 characters and 10 search terms.");
      let matches;
      if (workspace) {
        const entityId = company ? user.entities.find(({ name }) => name === company)?.id : undefined;
        ({ results: matches } = await privateRequest(token, { action: "search-workspace", values: { query: workspaceQuery, entityId } }));
      } else {
        matches = TickySearch.ranked(companies().flatMap((name) => {
          const modules = TickyWorkspace.ids.filter((module) => enabled(module, name));
          const pages = TickyWorkspace.catalogue(user.role, modules).flatMap((app) => app.pages);
          if (user.role === "employee") pages.push("Self-service");
          const source = Object.fromEntries(Object.entries(db).map(([type, records]) =>
            [type, records.filter((record) => record.company === name)]));
          return [
            ...TickySearch.find(TickyWorkspace.project(source, modules, user.role), terms, { company: name, pages, role: user.role }),
            ...(modules.includes("knowledge") ? TickySearch.policies(TickyKnowledge.searchRows(name), terms) : []),
          ];
        }));
      }
      if (id !== sequence || !results.isConnected) return;
      results.replaceChildren(matches.length ? table("Matches", ["Result", "Type", "Company", "Details", "App"],
        matches.map((entry) => [entry.title, entry.type, entry.company, entry.detail, btn("Open " + entry.page, () => {
          company = entry.company;
          if (entry.page === "Policy Library") {
            TickyKnowledge.open(entry.entityId, entry.id, entry.version);
            go(entry.page);
            return;
          }
          page = entry.page;
          search = entry.code || "";
          render();
        })])) : el("p", "No matching records in this selection."));
    } catch (error) {
      if (id === sequence && results.isConnected) results.replaceChildren(el("p", error.message));
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    load();
  };
  load();
}

function noticeBoard(tools) {
  const manage = ["hr", "demo"].includes(user.role);
  const companyOptions = companies().filter((name) => enabled("notices", name));
  const results = el("div");
  const assistantPanel = el("div");
  tools.append(btn("Ask notices", () => {
    if (assistantPanel.childElementCount) assistantPanel.replaceChildren();
    else noticeAssistant(assistantPanel);
  }));
  view.append(assistantPanel, results);
  const changed = async (action, values) => {
    if (token) return save(action, values);
    const record = demoNotices.find(({ id }) => id === values.id);
    const fields = { title: values.title?.trim(), body: values.body?.trim(), endsOn: values.endsOn || null, allowAi: values.allowAi };
    if (["notice-create", "notice-edit"].includes(action) &&
      (!fields.title || fields.title.length > 120 || !fields.body || fields.body.length > 3000)) {
      throw Error("Enter a title and a message of up to 3,000 characters.");
    }
    if (action === "notice-create") demoNotices.unshift({
      ...fields, id: crypto.randomUUID(), status: "draft", company: values.company, createdAt: new Date().toISOString(),
    });
    else if (action === "notice-edit") Object.assign(record, fields);
    else if (action === "notice-archive") record.status = "archived";
    else {
      if (record.endsOn && record.endsOn < today) throw Error("Choose an end date that has not passed.");
      Object.assign(record, { status: "published", publishedAt: new Date().toISOString() });
    }
  };
  const edit = (record) => modal(record ? "Edit notice" : "Draft notice", [
    ...(!record ? [["company", "Company", companyOptions]] : []),
    ["title", "Title", "text", record?.title],
    ["body", "Message", "textarea", record?.body],
    ["endsOn", "Last day to display (Dhaka)", "date", record?.endsOn, true],
    ["allowAi", "Allow AI to use excerpts after publication", "checkbox", Boolean(record?.allowAi)],
  ], (fields) => changed(record ? "notice-edit" : "notice-create", { ...fields, allowAi: fields.allowAi === "on",
    ...(record ? { id: record.id, company: record.company } : {}) }));
  if (manage && companyOptions.length) tools.append(btn("Draft notice", () => edit(), "primary"));

  const card = (record) => {
    const description = [record.company];
    if (record.publishedAt) description.push(deadlineFormat.format(new Date(record.publishedAt)) + " (Dhaka)");
    if (record.endsOn) description.push("Through " + record.endsOn);
    const badge = record.status === "published" && record.endsOn && record.endsOn < today ? "expired" : record.status;
    const transition = (label, action) => btn(label, () => modal(label, [],
      () => changed(action, { id: record.id, company: record.company }), record.title));
    const message = el("p", record.body);
    message.className = "notice-copy";
    return el("article", box("line", el("h2", record.title), manage ? el("em", badge) : null),
      el("p", description.join(" · ")), message,
      manage && record.allowAi ? el("p", "Approved for AI excerpts") : null,
      manage ? box("actions",
        record.status === "draft" ? [btn("Edit notice", () => edit(record)), transition("Publish", "notice-publish")] : null,
        record.status !== "archived" ? transition("Archive", "notice-archive") : null) : null);
  };
  async function load(cursors) {
    results.replaceChildren(el("p", "Loading notices…"));
    try {
      const cursor = cursors.at(-1);
      const entityId = workspace && company ? user.entities.find(({ name }) => name === company)?.id : undefined;
      const { entries, next } = token
        ? await privateRequest(token, { action: "list-notices", values: { entityId, cursor } })
        : { entries: demoNotices.filter((record) => companyOptions.includes(record.company)), next: null };
      if (!results.isConnected) return;
      results.replaceChildren(...(entries.length ? entries.map(card) : [el("p", "No notices in this selection.")]));
      if (next || cursors.length > 1) results.append(box("actions",
        cursors.length > 1 ? btn("Previous page", () => load(cursors.slice(0, -1))) : null,
        next ? btn("Next page", () => load([...cursors, next])) : null));
    } catch (error) {
      if (results.isConnected) results.replaceChildren(el("p", error.message));
    }
  }
  load([null]);
}

function noticeAssistant(panel) {
  const question = el("textarea");
  question.maxLength = 300;
  question.required = true;
  const share = el("input");
  share.type = "checkbox";
  const permission = el("label", share, "Send my question and approved notice excerpts to the configured AI provider");
  permission.className = "checkbox-field";
  const submit = el("button", "Find answer");
  const form = el("form", el("label", "Question about published notices", question),
    token ? permission : null, submit);
  const results = el("div");
  panel.append(el("article", el("h2", "Ask about notices"), form, results));
  form.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    results.replaceChildren(el("p", "Checking notices…"));
    try {
      const text = question.value.trim();
      if (!text) throw Error("Enter a question.");
      const entityId = company ? user.entities?.find(({ name }) => name === company)?.id : undefined;
      const data = token
        ? await privateRequest(token, { action: "ask-notices", values: { question: text, entityId, useProvider: share.checked } })
        : TickyNoticeAnswers.excerpts(TickyNoticeAnswers.references(demoNotices.filter((notice) => notice.status === "published" &&
          (!notice.endsOn || notice.endsOn >= today) && (!company || notice.company === company) && enabled("notices", notice.company)), text));
      if (!results.isConnected) return;
      if (!data.sources.length) {
        results.replaceChildren(el("p", "No matching published notices."));
        return;
      }
      const summary = data.mode === "model" ? data.answer : data.allowanceExhausted ? "Daily AI allowance reached. Here are the source excerpts."
        : share.checked ? "AI generation is unavailable. Here are the source excerpts." : "";
      results.replaceChildren(
        summary ? el("p", summary) : "",
        el("h3", "Published sources"),
        ...data.sources.map((source) => box("room-card", el("strong", source.title + " · " + source.company),
          Object.assign(el("p", source.excerpt), { className: "notice-copy" }))),
      );
    } catch (error) {
      if (results.isConnected) results.replaceChildren(el("p", error.message));
    } finally {
      submit.disabled = false;
    }
  };
  question.focus();
}

function meetingRooms(tools) {
  const results = el("div");
  view.append(results);
  const day = el("input");
  day.type = "date";
  day.value = roomDay;
  day.onchange = () => {
    if (!TickyRoomTime.dayWindow(day.value)) return;
    roomDay = day.value;
    render();
  };
  tools.append(el("label", "Schedule date (Dhaka)", day));
  const canBook = ["hr", "employee", "demo"].includes(user.role);
  const canCreate = ["hr", "demo"].includes(user.role);

  async function change(action, values) {
    if (token) return save(action, values);
    if (action === "room-create") {
      const name = values.name.trim();
      const site = sandboxSites(values.company).find(({ id }) => id === values.siteId);
      if (!name || !site || !Number.isSafeInteger(values.capacity) || values.capacity <= 0) throw Error("Enter a room name, site, and positive capacity.");
      if (demoRooms.some((room) => room.company === values.company && room.site === site.name && room.name === name)) {
        throw Error("A room with that name already exists at this site.");
      }
      demoRooms.push({ id: crypto.randomUUID(), name, company: values.company, capacity: values.capacity, site: site.name });
    } else if (action === "room-book") {
      const window = TickyRoomTime.bookingWindow(values.starts, values.ends);
      if (!window || !values.title.trim()) throw Error("Enter a title, a future start, and a later end.");
      if (demoRoomBookings.some((booking) => booking.roomId === values.roomId && !booking.cancelled &&
          booking.startsAt < window.endsAt && booking.endsAt > window.startsAt)) {
        throw Error("This room is already booked during that time.");
      }
      demoRoomBookings.push({ ...window, id: crypto.randomUUID(), roomId: values.roomId, company: values.company,
        title: values.title.trim(), organizer: demo.name, cancelled: false });
    } else {
      demoRoomBookings.find(({ id }) => id === values.id).cancelled = true;
    }
  }

  function reserve(companyName, room) {
    const upcoming = Math.ceil((Date.now() + 60000) / 900000) * 900000;
    const start = roomDay === today ? TickyRoomTime.localInput(upcoming) : roomDay + "T10:00";
    const end = roomDay === today ? TickyRoomTime.localInput(upcoming + 3600000) : roomDay + "T11:00";
    modal("Book " + room.name, [
      ["title", "Meeting title"], ["starts", "Start (Dhaka)", "datetime-local", start],
      ["ends", "End (Dhaka)", "datetime-local", end],
    ], (values) => change("room-book", { ...values, company: companyName, roomId: room.id }));
  }

  function roomCard(companyName, room, bookings) {
    const items = bookings.filter(({ roomId }) => roomId === room.id).map((booking) => {
      const time = deadlineFormat.format(new Date(booking.startsAt)) + " – " + deadlineFormat.format(new Date(booking.endsAt));
      const label = booking.title ? booking.title + " · " + booking.organizer : "Reserved";
      const cancel = booking.canCancel ? btn("Cancel booking", () => modal("Cancel booking", [],
        () => change("room-cancel", { id: booking.id, company: companyName }), booking.title)) : null;
      return el("li", box("line", el("span", time + " · " + label + (booking.cancelled ? " · Cancelled" : "")), cancel));
    });
    return box("room-card", box("line", el("h3", room.name), canBook ? btn("Book room", () => reserve(companyName, room)) : null),
      el("p", room.site + " · " + room.capacity + " seats"), items.length ? el("ul", items) : null);
  }

  function companySchedule({ id, company: companyName, rooms, bookings }) {
    const sites = workspace ? user.entities.find((entity) => entity.id === id)?.sites || [] : sandboxSites(companyName);
    const add = canCreate && sites.length ? btn("Add room", () => modal("Add room", [
      ["name", "Room name"], ["siteId", "Site", sites.map((site) => [site.id, site.name])], ["capacity", "Seats", "number"],
    ], (values) => change("room-create", { ...values, company: companyName }))) : null;
    return el("article", box("line", el("h2", companyName), add),
      rooms.length ? rooms.map((room) => roomCard(companyName, room, bookings)) : el("p", "No meeting rooms at this company yet."));
  }

  async function load() {
    results.replaceChildren(el("p", "Loading rooms…"));
    try {
      const entityId = company ? user.entities?.find(({ name }) => name === company)?.id : undefined;
      const [start, end] = TickyRoomTime.dayWindow(roomDay);
      const { companies: schedule } = token
        ? await privateRequest(token, { action: "list-rooms", values: { entityId, day: roomDay } })
        : { companies: companies().filter((name) => enabled("rooms", name)).map((companyName) => ({
          company: companyName, rooms: demoRooms.filter((room) => room.company === companyName),
          bookings: demoRoomBookings.filter((booking) => booking.company === companyName &&
            booking.startsAt < end && booking.endsAt > start).map((booking) => ({
            ...booking, canCancel: !booking.cancelled && booking.endsAt > new Date().toISOString(),
          })),
        })) };
      if (results.isConnected) results.replaceChildren(...schedule.map(companySchedule));
    } catch (error) {
      if (results.isConnected) results.replaceChildren(el("p", error.message));
    }
  }
  load();
}

function seatBoard(tools) {
  const results = el("div");
  view.append(results);
  const date = el("input");
  date.type = "date";
  date.value = seatDay;
  date.onchange = () => {
    if (!TickyRoomTime.dayWindow(date.value)) return;
    seatDay = date.value;
    render();
  };
  tools.append(el("label", "Booking date (Dhaka)", date));

  function sandboxBoard(name) {
    const bookings = demoSeatBookings.filter((booking) => booking.company === name && booking.day === seatDay && !booking.cancelled);
    const hasBooking = bookings.some(({ mine }) => mine);
    const desks = demoDesks.filter((desk) => desk.company === name).map((desk) => {
      const booking = bookings.find(({ seatId }) => seatId === desk.id);
      return {
        ...desk, booked: Boolean(booking), mine: Boolean(booking?.mine),
        bookingId: booking?.mine && seatDay >= today ? booking.id : undefined,
      };
    });
    return { company: name, desks, hasBooking, canBook: seatDay >= today && !hasBooking };
  }

  async function change(action, values) {
    if (token) return save(action, values);
    if (action === "seat-create") {
      const name = values.name.trim().normalize("NFC");
      const site = sandboxSites(values.company).find(({ id }) => id === values.siteId);
      if (!site || !name || name.length > 120) throw Error("Enter a desk name of up to 120 characters and select its site.");
      if (demoDesks.some((desk) => desk.company === values.company && desk.site === site.name && desk.name === name)) {
        throw Error("A desk with that name already exists at this site.");
      }
      demoDesks.push({ id: crypto.randomUUID(), name, company: values.company, site: site.name });
    } else if (action === "seat-book") {
      const { desks, canBook } = sandboxBoard(values.company);
      const desk = desks.find(({ id }) => id === values.seatId);
      if (desk?.paused) throw Error("This desk is paused for new bookings.");
      if (!canBook || !desk || desk.booked) {
        throw Error("This desk is taken or you already have a desk for this date.");
      }
      demoSeatBookings.push({ ...values, id: crypto.randomUUID(), mine: true });
    } else if (action === "seat-pause" || action === "seat-resume") {
      const desk = demoDesks.find(({ id, company }) => id === values.id && company === values.company);
      if (!desk) throw Error("Desk unavailable in this company.");
      desk.paused = action === "seat-pause";
    } else {
      const booking = demoSeatBookings.find(({ id, mine, cancelled }) => id === values.id && mine && !cancelled);
      if (!booking) throw Error("Booking unavailable.");
      booking.cancelled = true;
    }
  }

  function sandboxReport(name, sites, { from, through, siteId }) {
    const entries = new Map();
    const byId = new Map(demoDesks.filter((desk) => desk.company === name).map((desk) => [desk.id, desk.site]));
    const siteFilter = sites.find(({ id }) => id === siteId)?.name;
    for (const { company, day, seatId, cancelled } of demoSeatBookings) {
      if (company !== name || day < from || day > through) continue;
      const site = byId.get(seatId);
      if (!site || (siteFilter && site !== siteFilter)) continue;
      const key = JSON.stringify([day, site]);
      const entry = entries.get(key) || { day, site, reserved: 0, cancelled: 0 };
      entry[cancelled ? "cancelled" : "reserved"]++;
      entries.set(key, entry);
    }
    return [...entries.values()].sort((a, b) => b.day.localeCompare(a.day) || a.site.localeCompare(b.site));
  }

  function reportBoard(entityId, name, sites) {
    const form = el("form");
    form.className = "audit-filters";
    const from = el("input");
    const through = el("input");
    for (const field of [from, through]) {
      field.type = "date";
      field.required = true;
    }
    from.value = today.slice(0, 7) + "-01";
    through.value = today;
    const site = select([["", "All sites"], ...sites.map(({ id, name }) => [id, name])]);
    const submit = el("button", "View booking report");
    const report = el("div");
    form.append(el("label", "From (Dhaka)", from), el("label", "Through (Dhaka)", through), el("label", "Report site", site), submit);
    form.onsubmit = async (event) => {
      event.preventDefault();
      const range = { from: from.value, through: through.value, siteId: site.value || undefined };
      if (!TickyRoomTime.dayRange(range.from, range.through, 31)) {
        report.replaceChildren(el("p", "Choose a date range of up to 31 days (Dhaka)."));
        return;
      }
      submit.disabled = true;
      report.replaceChildren(el("p", "Loading booking report…"));
      try {
        const entries = token ? (await privateRequest(token, { action: "seat-report", values: { entityId, ...range } })).entries
          : sandboxReport(name, sites, range);
        if (!report.isConnected) return;
        if (!entries.length) {
          report.replaceChildren(el("p", "No booking activity for these dates and site."));
          return;
        }
        const totals = entries.reduce((sum, row) => ({ reserved: sum.reserved + row.reserved, cancelled: sum.cancelled + row.cancelled }),
          { reserved: 0, cancelled: 0 });
        const download = btn("Download CSV", () => downloadCsv("tickyone-seat-bookings-" + range.from + "-to-" + range.through + ".csv",
          TickyWorkspace.seatReportCsv(name, entries)));
        report.replaceChildren(el("p", range.from + " to " + range.through),
          box("line", el("p", "Reserved " + totals.reserved + " · Cancelled " + totals.cancelled), download),
          table("Booking activity", ["Date", "Site", "Reserved", "Cancelled"], entries.map(({ day, site, reserved, cancelled }) =>
            [day, site, String(reserved), String(cancelled)])));
      } catch (error) {
        if (report.isConnected) report.replaceChildren(el("p", error.message));
      } finally {
        submit.disabled = false;
      }
    };
    return el("details", el("summary", "Booking report"), el("p", "Counts reservations by booking date and site."), form, report);
  }

  function companyBoard({ id, company: name, desks, canBook, hasBooking }) {
    const sites = workspace ? user.entities.find((entity) => entity.id === id)?.sites || [] : sandboxSites(name);
    const manage = ["hr", "demo"].includes(user.role);
    const add = manage && sites.length ? btn("Add desk", () => modal("Add desk", [
      ["name", "Desk name"], ["siteId", "Site", sites.map((site) => [site.id, site.name])],
    ], (values) => change("seat-create", { ...values, company: name }))) : null;
    const summary = hasBooking ? "You have a desk for this date." : desks.filter(({ booked, paused }) => !booked && !paused).length + " available";
    return el("article", box("line", el("h2", name), add), desks.length ? el("p", summary) : null,
      manage ? reportBoard(id, name, sites) : null,
      desks.length ? desks.map((desk) => {
        const note = desk.site + " · " + seatDay;
        const status = [desk.mine ? "Your booking" : desk.booked ? "Booked" : "", desk.paused ? "Paused" : ""]
          .filter(Boolean).join(" · ") || "Available";
        const cancel = desk.bookingId ? btn("Cancel booking", () => modal("Cancel " + desk.name, [],
          () => change("seat-cancel", { company: name, id: desk.bookingId }), note)) : null;
        const book = canBook && !desk.booked && !desk.paused ? btn("Book desk", () => modal("Book " + desk.name, [],
          () => change("seat-book", { company: name, seatId: desk.id, day: seatDay }), note)) : null;
        const availability = desk.paused ? "Resume" : "Pause";
        const toggle = manage ? btn(availability + " desk", () => modal(availability + " " + desk.name, [],
          () => change(desk.paused ? "seat-resume" : "seat-pause", { company: name, id: desk.id }),
          desk.paused ? "Employees can book this desk again." : "New bookings will be blocked. Existing bookings will stay active.")) : null;
        return box("room-card", box("line", el("h3", desk.name), box("actions", cancel || book, toggle)), el("p", desk.site + " · " + status));
      }) : el("p", "No desks have been added at this company."));
  }

  async function load() {
    results.replaceChildren(el("p", "Loading desks…"));
    try {
      const entityId = workspace && company ? user.entities.find(({ name }) => name === company)?.id : undefined;
      const schedule = token ? (await privateRequest(token, { action: "list-seats", values: { entityId, day: seatDay } })).companies
        : companies().filter((name) => enabled("seats", name)).map(sandboxBoard);
      if (results.isConnected) results.replaceChildren(...schedule.map(companyBoard));
    } catch (error) {
      if (results.isConnected) results.replaceChildren(el("p", error.message));
    }
  }
  load();
}

function connectedAppsBoard() {
  const manage = ["demo", "module-admin"].includes(user.role);
  const results = el("div");
  view.append(results);

  const change = async (action, values) => {
    if (token) return save(action, values);
    const link = demoConnectedApps.find(({ id }) => id === values.id);
    if (action === "connected-app-retire") {
      link.retiredAt = new Date().toISOString();
      return;
    }
    const url = TickyWorkspace.connectedUrl(values.url);
    const name = values.name.trim();
    if (!url || !name || name.length > 120) throw Error("Enter a name and an HTTPS link without a username or password.");
    if (demoConnectedApps.some((entry) => entry.company === values.company && entry.id !== values.id &&
        !entry.retiredAt && entry.name === name)) throw Error("A connected app with that name is already active.");
    const row = { name, url, provider: values.provider, audience: values.audience };
    if (link) Object.assign(link, row);
    else demoConnectedApps.push({ ...row, id: crypto.randomUUID(), company: values.company, retiredAt: null });
  };

  const edit = (id, companyName, entry) => modal(entry ? "Edit connected app" : "Add connected app", [
    ["name", "Name", "text", entry?.name], ["url", "HTTPS link", "url", entry?.url],
    ["provider", "Provider", Object.entries(TickyWorkspace.connectedProviders), entry?.provider],
    ["audience", "Audience", Object.entries(TickyWorkspace.connectedAudiences), entry?.audience],
  ], (values) => change(entry ? "connected-app-edit" : "connected-app-add",
    { ...values, entityId: id, company: companyName, ...(entry ? { id: entry.id } : {}) }));

  function renderCompany({ id, company: companyName, enabled, entries }) {
    return el("article",
      box("line", el("h2", companyName), manage && enabled ? btn("Add connected app", () => edit(id, companyName)) : null),
      !enabled ? el("p", "Enable Connected apps in Module settings.") : null,
      entries.length ? entries.map((entry) => {
        const url = !entry.retiredAt && enabled ? TickyWorkspace.connectedUrl(entry.url) : null;
        const label = url ? el("a", entry.name) : el("strong", entry.name);
        if (url) {
          label.href = url;
          label.target = "_blank";
          label.rel = "noopener noreferrer";
        }
        const subtitle = [TickyWorkspace.connectedProviders[entry.provider], ...(url ? [new URL(url).hostname] : []),
          ...(manage ? [TickyWorkspace.connectedAudiences[entry.audience]] : [])].join(" · ");
        return box("room-card", box("line", el("h3", label), entry.retiredAt ? el("em", "Retired") : null), el("p", subtitle),
          manage && enabled && !entry.retiredAt ? box("actions",
            btn("Edit link", () => edit(id, companyName, entry)),
            btn("Retire link", () => modal("Retire link", [],
              () => change("connected-app-retire", { entityId: id, company: companyName, id: entry.id }), entry.name))) : null);
      }) : el("p", "No links for this company."));
  }

  async function load() {
    results.replaceChildren(el("p", "Loading connected apps…"));
    try {
      const entityId = company ? user.entities?.find(({ name }) => name === company)?.id : undefined;
      const { companies: links } = token
        ? await privateRequest(token, { action: "list-connected-apps", values: { entityId } })
        : { companies: companies().map((companyName) => ({
          company: companyName, enabled: enabled("links", companyName),
          entries: demoConnectedApps.filter((entry) => entry.company === companyName),
        })) };
      if (results.isConnected) results.replaceChildren(...links.map(renderCompany));
    } catch (error) {
      if (results.isConnected) results.replaceChildren(el("p", error.message));
    }
  }
  load();
}

function workplaceDirectory() {
  const query = el("input");
  query.type = "search";
  query.maxLength = 120;
  const form = el("form", el("label", "Find a colleague", query), el("button", "Search"));
  form.className = "audit-filters";
  const results = el("div");
  view.append(form, results);
  let sequence = 0;
  async function load(page, text) {
    const id = ++sequence;
    results.replaceChildren(el("p", "Loading directory…"));
    try {
      const entityId = workspace && company ? user.entities.find(({ name }) => name === company)?.id : undefined;
      const data = token ? await privateRequest(token, { action: "list-directory", values: { entityId, query: text, page } })
        : TickyDirectory.page(companies().filter((name) => enabled("directory", name))
          .flatMap((name) => TickyDirectory.cards(db.staff.filter((person) => person.company === name), name)), text, page);
      if (!results.isConnected || id !== sequence) return;
      results.replaceChildren(table("Colleagues", ["Name", "Position", "Company", "Site", "Department"],
        data.entries.map(({ name, role, company, site, department }) => [name, role, company, site, department])));
      if (data.more || data.page > 0) results.append(box("actions",
        data.page > 0 ? btn("Previous page", () => load(data.page - 1, text)) : null,
        data.more ? btn("Next page", () => load(data.page + 1, text)) : null));
    } catch (error) {
      if (results.isConnected && id === sequence) results.replaceChildren(el("p", error.message));
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    load(0, query.value.trim());
  };
  load(0, "");
}

function workplaceOverview() {
  const results = el("div", el("p", "Loading workplace totals…"));
  view.append(results);
  const fields = {
    lunch: { yes: "Yes", no: "No", unanswered: "Unanswered" },
    seats: { available: "Available", reserved: "Reserved", paused: "Paused and unreserved" },
    visitors: { planned: "Planned", arrived: "Checked in", departed: "Checked out" },
    helpdesk: { active: "Active", overdue: "Overdue" },
    assets: { returnRequested: "Returns requested", maintenance: "In maintenance" },
    transport: { trips: "Trips", reserved: "Reserved seats", capacity: "Total seats" },
  };

  function sampleTotals(name) {
    const lunch = { yes: 0, no: 0, unanswered: 0 };
    const active = db.staff.filter(({ company, status }) => company === name && status === "Active");
    for (let index = 0; index < active.length; index++) {
      const choice = [demoLunchChoices.get(name), "yes", "no"][index];
      lunch[choice || "unanswered"]++;
    }
    const seats = { available: 0, reserved: 0, paused: 0 };
    const held = new Set(demoSeatBookings.filter(({ company, day, cancelled }) => company === name && day === today && !cancelled)
      .map(({ seatId }) => seatId));
    for (const desk of demoDesks.filter(({ company }) => company === name)) {
      seats[held.has(desk.id) ? "reserved" : desk.paused ? "paused" : "available"]++;
    }
    const guests = demoVisits.filter(({ company, day }) => company === name && day === today);
    const tickets = demoTickets.filter(({ company, status }) => company === name && status !== "resolved");
    const assets = demoAssets.filter(({ company }) => company === name);
    const trips = demoTrips.filter(({ company, day, cancelledAt }) => company === name && day === today && !cancelledAt);
    const now = new Date().toISOString();
    const all = {
      lunch, seats, visitors: {
        planned: guests.filter(({ status }) => status === "planned").length,
        arrived: guests.filter(({ status }) => status === "checked-in").length,
        departed: guests.filter(({ status }) => status === "checked-out").length,
      },
      helpdesk: { active: tickets.length, overdue: tickets.filter(({ dueAt }) => dueAt && dueAt < now).length },
      assets: {
        returnRequested: assets.filter(({ history: [assignment] }) => assignment?.returnRequestedAt && !assignment.returnedAt).length,
        maintenance: assets.filter(({ state }) => state === "maintenance").length,
      },
      transport: { trips: trips.length, reserved: trips.reduce((sum, trip) => sum + trip.passengers.length, 0),
        capacity: trips.reduce((sum, trip) => sum + trip.capacity, 0) },
    };
    return Object.fromEntries(Object.entries(all).filter(([module]) => enabled(module, name)));
  }

  function companySummary({ company: name, metrics }) {
    return el("div", el("h2", name), box("app-grid", Object.entries(metrics).map(([module, counts]) => {
      const page = TickyWorkspace.overviewApps[module];
      const definitions = el("dl");
      definitions.className = "workplace-counts";
      definitions.append(...Object.entries(fields[module]).map(([field, label]) =>
        el("div", el("dt", label), el("dd", String(counts[field])))));
      return el("article", el("h3", page), definitions, btn("Open " + page, () => {
        company = name;
        go(page);
      }));
    })));
  }

  async function load() {
    try {
      const entityId = token && company ? user.entities.find(({ name }) => name === company)?.id : undefined;
      const data = token ? await privateRequest(token, { action: "workplace-overview", values: { entityId } }) : {
        day: today,
        companies: companies().map((name) => ({ company: name, metrics: sampleTotals(name) })).filter(({ metrics }) => Object.keys(metrics).length),
      };
      if (results.isConnected) results.replaceChildren(el("p", data.day + " · Dhaka"), ...data.companies.map(companySummary));
    } catch (error) {
      if (results.isConnected) results.replaceChildren(el("p", error.message));
    }
  }
  load();
}

function transportBoard() {
  const operator = ["hr", "demo"].includes(user.role);
  const entities = companies().filter((name) => enabled("transport", name)).map((name) => ({
    id: token ? user.entities.find((entity) => entity.name === name).id : name, name,
  }));
  const chosen = entities.find(({ id }) => id === tripFilters?.entityId) || entities[0];
  const results = el("div");
  view.append(results);
  if (!chosen) {
    results.append(el("p", "Transport is unavailable for this company."));
    return;
  }
  const initial = tripFilters?.entityId === chosen.id ? tripFilters : { entityId: chosen.id, day: token ? today : sampleDeparture.slice(0, 10) };
  const form = el("form");
  form.className = "audit-filters";
  const entity = select(entities.map(({ id, name }) => [id, name]), chosen.id);
  const date = el("input");
  date.type = "date";
  date.value = initial.day;
  date.required = true;
  const site = select([["", "All sites"]]);
  form.append(el("label", "Transport company", entity), el("label", "Trip date (Dhaka)", date), el("label", "Transport site", site),
    el("button", "Find trips"));
  results.before(form);
  let generation = 0;

  function sandbox(entry, values) {
    const sites = sandboxSites(entry.name);
    const location = sites.find(({ id }) => id === values.siteId);
    return { sites, today, next: null, entries: demoTrips.filter(({ company, day, site }) =>
      company === entry.name && day === values.day && (!location || site === location.name)).map((trip) => {
      const open = !trip.cancelledAt && TickyRoomTime.parseLocal(trip.day + "T" + trip.departure) > Date.now();
      const mine = trip.passengers.some(({ mine }) => mine);
      return { ...trip, mine, reserved: trip.passengers.length, canReserve: open && !mine && trip.passengers.length < trip.capacity,
        canRelease: open && mine, canCancel: open };
    }).sort((a, b) => a.departure.localeCompare(b.departure)) };
  }

  function change(action, values) {
    if (token) return save(action, values);
    if (action === "trip-schedule") {
      const site = sandboxSites(values.company).find(({ id }) => id === values.siteId);
      if (!site || !values.route.trim() || !values.pickup.trim() || !Number.isInteger(values.capacity) || values.capacity < 1 ||
          values.capacity > 200 || (TickyRoomTime.parseLocal(values.day + "T" + values.departure) ?? 0) <= Date.now()) {
        throw Error("Enter a route, pickup, future departure and capacity from 1 to 200.");
      }
      if (demoTrips.some((trip) => trip.company === values.company && trip.site === site.name && trip.day === values.day &&
          trip.departure === values.departure && trip.route === values.route.trim() && !trip.cancelledAt)) {
        throw Error("This trip already exists.");
      }
      demoTrips.push({ ...values, id: crypto.randomUUID(), route: values.route.trim(), pickup: values.pickup.trim(), site: site.name, passengers: [] });
    } else {
      const trip = demoTrips.find(({ id, company }) => id === values.id && company === values.company);
      if (!trip || trip.cancelledAt || TickyRoomTime.parseLocal(trip.day + "T" + trip.departure) <= Date.now()) {
        throw Error("This trip is closed for changes.");
      }
      if (action === "trip-reserve") {
        if (trip.passengers.length >= trip.capacity || trip.passengers.some(({ mine }) => mine)) throw Error("This seat is unavailable.");
        trip.passengers.push({ code: "SAMPLE-DEMO", name: "Demo employee", mine: true });
      } else if (action === "trip-release") trip.passengers = trip.passengers.filter(({ mine }) => !mine);
      else trip.cancelledAt = new Date().toISOString();
    }
  }

  async function passengers(entry, trip) {
    const batch = ++generation;
    results.replaceChildren(el("p", "Loading passengers…"));
    try {
      const data = token ? await privateRequest(token, { action: "transport-passengers", values: { entityId: entry.id, id: trip.id } })
        : { trip, entries: demoTrips.find(({ id }) => id === trip.id).passengers };
      if (!results.isConnected || batch !== generation) return;
      results.replaceChildren(el("article", box("line", el("h2", data.trip.route), btn("Back to trips", () => load())),
        el("p", data.trip.day + " · " + data.trip.departure + " Dhaka" + (data.trip.cancelledAt ? " · Cancelled" : "")),
        data.entries.length ? table("Passengers", ["Employee code", "Employee"], data.entries.map(({ code, name }) => [code, name]))
          : el("p", "No passenger reservations.")));
    } catch (error) {
      if (results.isConnected && batch === generation) results.replaceChildren(el("p", error.message), btn("Back to trips", () => load()));
    }
  }

  function card(entry, trip) {
    const button = (action, label) => btn(label, () => modal(label, [],
      () => change(action, { company: entry.name, id: trip.id }),
      trip.route + " · " + trip.departure + " Dhaka" + (action === "trip-cancel" ? " · " + trip.reserved + " affected reservations" : "")));
    const state = trip.cancelledAt ? "Cancelled" : trip.mine ? "Your reservation" : trip.reserved === trip.capacity ? "Full" : "";
    return box("room-card", box("line", el("h3", trip.route), state ? el("strong", state) : null),
      el("p", [trip.departure + " Dhaka", trip.site, "Pickup " + trip.pickup].join(" · ")),
      el("p", trip.cancelledAt ? trip.reserved + " reservations before cancellation" : trip.reserved + " of " + trip.capacity + " seats reserved"),
      box("actions", trip.canReserve ? button("trip-reserve", "Reserve seat") : null,
        trip.canRelease ? button("trip-release", "Release seat") : null,
        operator ? btn("Passenger list", () => passengers(entry, trip)) : null,
        trip.canCancel ? button("trip-cancel", "Cancel trip") : null));
  }

  async function load(cursor, values = { day: date.value, siteId: site.value || undefined }) {
    const batch = ++generation;
    const entry = entities.find(({ id }) => id === entity.value);
    const filters = { entityId: entry.id, ...values };
    tripFilters = filters;
    results.replaceChildren(el("p", "Loading trips…"));
    try {
      const data = token ? await privateRequest(token, { action: "list-trips", values: { ...filters, cursor } }) : sandbox(entry, filters);
      if (!results.isConnected || batch !== generation) return;
      site.replaceChildren(new Option("All sites", ""), ...data.sites.map(({ name, id }) => new Option(name, id)));
      site.value = filters.siteId || "";
      const schedule = operator && data.sites.length ? btn("Schedule trip", () => {
        const nextHour = TickyRoomTime.localInput(Date.now() + 3600000);
        modal("Schedule trip", [
          ["route", "Route"], ["pickup", "Pickup point"], ["siteId", "Site", data.sites.map(({ id, name }) => [id, name])],
          ["day", "Departure date (Dhaka)", "date", filters.day < nextHour.slice(0, 10) ? nextHour.slice(0, 10) : filters.day],
          ["departure", "Departure time (Dhaka)", "time", nextHour.slice(11)], ["capacity", "Capacity", "number", 12],
        ], async (values) => {
          await change("trip-schedule", { ...values, company: entry.name });
          tripFilters = { entityId: entry.id, day: values.day, siteId: values.siteId };
        });
      }) : null;
      results.replaceChildren(el("article", box("line", el("h2", entry.name), schedule),
        data.entries.length ? data.entries.map((trip) => card(entry, trip)) : el("p", "No trips match."),
        cursor || data.next ? box("actions", cursor ? btn("First trips", () => load()) : null,
          data.next ? btn("Next trips", () => load(data.next)) : null) : null));
    } catch (error) {
      if (results.isConnected && batch === generation) results.replaceChildren(el("p", error.message));
    }
  }

  form.onsubmit = (event) => {
    event.preventDefault();
    load();
  };
  entity.onchange = () => load(undefined, { day: date.value });
  load(undefined, { day: initial.day, siteId: initial.siteId });
}

function assetBoard() {
  const { assetCategories, assetStates, assetConditions, assetTag } = TickyWorkspace;
  const operator = ["hr", "demo"].includes(user.role);
  const entities = companies().filter((name) => enabled("assets", name)).map((name) => ({
    id: token ? user.entities.find((entity) => entity.name === name).id : name, name,
  }));
  const chosen = entities.find(({ id }) => id === assetFilters?.entityId) || entities[0];
  const results = el("div");
  view.append(results);
  if (!chosen) {
    results.append(el("p", "Assets are unavailable for this company."));
    return;
  }
  const initial = assetFilters?.entityId === chosen.id ? assetFilters : { entityId: chosen.id };
  const form = el("form");
  form.className = "audit-filters";
  const entity = select(entities.map(({ id, name }) => [id, name]), chosen.id);
  const statuses = Object.entries(assetStates).filter(([status]) => operator ? status !== "returned" : ["assigned", "returned"].includes(status));
  const state = select([["", "All statuses"], ...statuses], initial.state || "");
  const tag = el("input");
  tag.type = "search";
  tag.value = initial.tag || "";
  form.append(el("label", "Asset company", entity), el("label", "Asset status", state), el("label", "Filter by tag", tag),
    el("button", "Find assets"));
  results.before(form);
  let generation = 0;

  function change(action, values) {
    if (token) return save(action, values);
    const at = new Date().toISOString();
    if (action === "asset-register") {
      const name = values.name.trim();
      const tag = assetTag(values.tag);
      const site = sandboxSites(values.company).find(({ id }) => id === values.siteId);
      if (!tag || !name || name.length > 120 || !site) throw Error("Enter a valid asset tag, name and site.");
      if (demoAssets.some((asset) => asset.company === values.company && asset.tag === tag)) throw Error("This asset tag already exists.");
      demoAssets.push({ ...values, id: crypto.randomUUID(), tag, name, site: site.name, state: "available", history: [] });
      return;
    }
    const asset = demoAssets.find(({ id, company }) => id === values.id && company === values.company);
    if (!asset) throw Error("Asset unavailable.");
    const current = asset.history[0];
    if (action === "asset-allocate") {
      const code = values.employeeCode.trim().toUpperCase();
      const person = db.staff.find((person) => person.company === values.company && person.code === code && person.status === "Active");
      if (!person) throw Error("Active employee unavailable in this company.");
      asset.history.unshift({ employee: { code: person.code, name: person.name }, assignedAt: at });
    } else if (action === "asset-acknowledge") current.acknowledgedAt = at;
    else if (action === "asset-request-return") current.returnRequestedAt = at;
    else if (action === "asset-return") {
      Object.assign(current, { returnedAt: at, condition: values.condition });
      asset.state = values.condition === "good" ? "available" : "maintenance";
    } else asset.state = action === "asset-retire" ? "retired" : "available";
  }

  function summary(item) {
    return el("p", [
      item.employee ? item.employee.code + " · " + item.employee.name : null,
      item.assignedAt ? "Assigned " + deadlineFormat.format(new Date(item.assignedAt)) : null,
      item.acknowledgedAt ? "Receipt confirmed" : null,
      item.returnRequestedAt ? "Return requested" : null,
      item.returnedAt ? "Returned " + deadlineFormat.format(new Date(item.returnedAt)) : null,
      item.condition ? assetConditions[item.condition] : null,
    ].filter(Boolean).join(" · "));
  }

  async function history(entry, asset, cursor) {
    const batch = ++generation;
    results.replaceChildren(el("p", "Loading asset history…"));
    try {
      const data = token ? await privateRequest(token, { action: "asset-history", values: { entityId: entry.id, id: asset.id, cursor } })
        : { asset, entries: demoAssets.find(({ id }) => id === asset.id).history, next: null };
      if (!results.isConnected || batch !== generation) return;
      results.replaceChildren(el("article", box("line", el("h2", data.asset.tag + " · " + data.asset.name),
        btn("Back to assets", () => load())),
      data.entries.length ? el("ul", data.entries.map((row) => el("li", summary(row)))) : el("p", "No allocations recorded."),
      cursor || data.next ? box("actions", cursor ? btn("First allocations", () => history(entry, asset)) : null,
        data.next ? btn("Next allocations", () => history(entry, asset, data.next)) : null) : null));
    } catch (error) {
      if (results.isConnected && batch === generation) results.replaceChildren(el("p", error.message), btn("Back to assets", () => load()));
    }
  }

  function card(entry, asset) {
    const modify = (action, title, fields = [], detail = "") => btn(title, () => modal(title, fields,
      (values) => change(action, { ...values, id: asset.id, company: entry.name }), asset.tag + (detail ? " · " + detail : "")));
    const actions = [btn("Allocation history", () => history(entry, asset))];
    const assigned = asset.state === "assigned";
    const demoEmployeeCode = !token && db.staff.find((person) => person.company === entry.name && person.status === "Active")?.code;
    if (operator && asset.state === "available") actions.push(modify("asset-allocate", "Assign asset",
      [["employeeCode", "Employee code", "text", demoEmployeeCode || ""]]));
    if (operator && assigned) actions.push(modify("asset-return", "Record return", [["condition", "Return condition", Object.entries(assetConditions)]]));
    if (operator && asset.state === "maintenance") actions.push(modify("asset-ready", "Mark available"));
    if (operator && ["available", "maintenance"].includes(asset.state)) actions.push(modify("asset-retire", "Retire asset", [], "Removes the asset from future allocation."));
    if ((!operator || user.role === "demo") && assigned && !asset.acknowledgedAt) actions.push(modify("asset-acknowledge", "Confirm receipt"));
    if ((!operator || user.role === "demo") && assigned && !asset.returnRequestedAt) actions.push(modify("asset-request-return", "Request return"));
    return box("room-card", box("line", el("h3", asset.tag + " · " + asset.name), el("strong", assetStates[asset.state])),
      el("p", assetCategories[asset.category] + " · " + asset.site), asset.employee ? summary(asset) : null, box("actions", actions));
  }

  async function load(after) {
    const batch = ++generation;
    const entry = entities.find(({ id }) => id === entity.value);
    const filters = { entityId: entry.id, state: state.value || undefined, tag: tag.value.trim() || undefined };
    assetFilters = filters;
    if (filters.tag && !assetTag(filters.tag)) {
      results.replaceChildren(el("p", "Use letters, numbers, dashes or underscores to find an asset tag."));
      return;
    }
    results.replaceChildren(el("p", "Loading assets…"));
    try {
      const entries = token ? await privateRequest(token, { action: "list-assets", values: { ...filters, after } }) : {
        next: null, entries: demoAssets.filter((asset) => asset.company === entry.name && (!filters.tag || asset.tag.startsWith(assetTag(filters.tag))))
          .sort((a, b) => a.tag.localeCompare(b.tag))
          .map((asset) => {
            const active = asset.history[0] && !asset.history[0].returnedAt ? asset.history[0] : null;
            return { ...asset, ...active, state: active ? "assigned" : asset.state };
          }).filter((asset) => !filters.state || asset.state === filters.state),
      };
      if (!results.isConnected || batch !== generation) return;
      const sites = token ? user.entities.find(({ id }) => id === entry.id).sites : sandboxSites(entry.name);
      const register = operator && sites.length ? btn("Register asset", () => modal("Register asset", [
        ["tag", "Asset tag"], ["name", "Asset name"], ["category", "Asset category", Object.entries(assetCategories)],
        ["siteId", "Site", sites.map(({ id, name }) => [id, name])],
      ], async (values) => {
        await change("asset-register", { ...values, company: entry.name });
        assetFilters = { entityId: entry.id, tag: assetTag(values.tag) };
      })) : null;
      results.replaceChildren(el("article", box("line", el("h2", entry.name), register),
        entries.entries.length ? entries.entries.map((asset) => card(entry, asset)) : el("p", "No assets match."),
        after || entries.next ? box("actions", after ? btn("First assets", () => load()) : null,
          entries.next ? btn("Next assets", () => load(entries.next)) : null) : null));
    } catch (error) {
      if (results.isConnected && batch === generation) results.replaceChildren(el("p", error.message));
    }
  }

  form.onsubmit = (event) => {
    event.preventDefault();
    load();
  };
  entity.onchange = () => {
    tag.value = "";
    load();
  };
  load();
}

function visitorsBoard() {
  const receptionist = ["hr", "demo"].includes(user.role);
  const entities = companies().filter((name) => enabled("visitors", name)).map((name) => ({
    id: token ? user.entities.find((entity) => entity.name === name).id : name, name,
  }));
  const chosen = entities.find(({ id }) => id === visitFilters?.entityId) || entities[0];
  const results = el("div");
  view.append(results);
  if (!chosen) {
    results.append(el("p", "Visitors are unavailable for this company."));
    return;
  }
  const selection = visitFilters?.entityId === chosen.id ? visitFilters : { entityId: chosen.id, day: today };
  const form = el("form");
  form.className = "audit-filters";
  const entity = select(entities.map(({ id, name }) => [id, name]), chosen.id);
  const date = el("input");
  date.type = "date";
  date.value = selection.day;
  date.required = true;
  const site = select([["", "All sites"]]);
  const reference = el("input");
  reference.type = "search";
  reference.placeholder = "16-character reference";
  reference.value = selection.reference || "";
  const apply = el("button", "Find visits");
  form.append(el("label", "Visit company", entity), el("label", "Visit date (Dhaka)", date), el("label", "Visit site", site),
    el("label", "Find by reference", reference), apply);
  results.before(form);
  let generation = 0;

  function change(action, values) {
    if (token) return save(action, values);
    if (action === "visit-create") {
      const { company, day, siteId } = values;
      const location = sandboxSites(company).find(({ id }) => id === siteId);
      const visitor = values.visitor.trim();
      const purpose = values.purpose.trim();
      if (!location || !visitor || visitor.length > 120 || !purpose || purpose.length > 120 || !TickyRoomTime.dayWindow(day) || day < today) {
        throw Error("Enter a visitor, purpose, and site with a date from today onward.");
      }
      demoVisits.unshift({
        id: crypto.randomUUID(), company, site: location.name, visitor, purpose, host: "Sample host", day, status: "planned",
        reference: crypto.randomUUID().replaceAll("-", "").slice(0, 16).toUpperCase(),
      });
    } else {
      const visit = demoVisits.find(({ id, company }) => id === values.id && company === values.company);
      if (!visit) throw Error("Visit unavailable.");
      const at = new Date().toISOString();
      if (action === "visit-check-in") Object.assign(visit, { status: "checked-in", checkedInAt: at });
      else if (action === "visit-check-out") Object.assign(visit, { status: "checked-out", checkedOutAt: at });
      else Object.assign(visit, { status: "cancelled", cancelledAt: at });
    }
  }

  function card(entry, visit, businessDay) {
    const button = (action, label) => btn(label, () => modal(label, [],
      () => change(action, { company: entry.name, id: visit.id }), visit.visitor + " · " + visit.site));
    const plan = visit.status === "planned";
    const time = [
      visit.checkedInAt ? "In " + deadlineFormat.format(new Date(visit.checkedInAt)) : null,
      visit.checkedOutAt ? "Out " + deadlineFormat.format(new Date(visit.checkedOutAt)) : null,
    ].filter(Boolean).join(" · ");
    return box("room-card", box("line", el("h3", visit.visitor), el("strong", TickyWorkspace.visitStatuses[visit.status])),
      el("p", [visit.day, visit.site, visit.host].join(" · ")), el("p", visit.purpose),
      el("p", "Reference ", el("code", visit.reference)), time ? el("p", time) : null,
      box("actions", receptionist && plan && visit.day === businessDay ? button("visit-check-in", "Check in") : null,
        receptionist && visit.status === "checked-in" ? button("visit-check-out", "Check out") : null,
        plan ? button("visit-cancel", "Cancel visit") : null));
  }

  function sandbox(entry, filters) {
    const sites = sandboxSites(entry.name);
    const location = sites.find(({ id }) => id === filters.siteId);
    return {
      day: filters.day, today, sites, canPlan: true, next: null,
      entries: demoVisits.filter((visit) => visit.company === entry.name && (!location || location.name === visit.site) &&
        (filters.reference ? visit.reference === filters.reference.toUpperCase() : visit.day === filters.day)),
    };
  }

  async function load(entry, values, cursor) {
    const batch = ++generation;
    const filters = { entityId: entry.id, ...values };
    visitFilters = filters;
    results.replaceChildren(el("p", "Loading visits…"));
    apply.disabled = true;
    try {
      const data = token ? await privateRequest(token, { action: "list-visits", values: { ...filters, cursor } }) : sandbox(entry, filters);
      if (!results.isConnected || batch !== generation) return;
      site.replaceChildren(new Option("All sites", ""), ...data.sites.map(({ name, id }) => new Option(name, id)));
      site.value = filters.siteId || "";
      const plan = data.canPlan && data.sites.length ? btn("Schedule visit", () => modal("Schedule visit", [
        ["visitor", "Visitor name"], ["purpose", "Purpose"], ["siteId", "Site", data.sites.map(({ id, name }) => [id, name])],
        ["day", "Scheduled date (Dhaka)", "date", filters.day < data.today ? data.today : filters.day],
      ], async (values) => {
        await change("visit-create", { ...values, company: entry.name });
        visitFilters = { entityId: entry.id, day: values.day, siteId: values.siteId };
      })) : null;
      results.replaceChildren(el("article", box("line", el("h2", entry.name), plan),
        data.entries.length ? data.entries.map((visit) => card(entry, visit, data.today)) : el("p", "No visits match."),
        cursor || data.next ? box("actions", cursor ? btn("First visits", () => load(entry, values)) : null,
          data.next ? btn("Next visits", () => load(entry, values, data.next)) : null) : null));
    } catch (error) {
      if (results.isConnected && batch === generation) results.replaceChildren(el("p", error.message));
    } finally {
      if (batch === generation) apply.disabled = false;
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    load(entities.find(({ id }) => id === entity.value), {
      day: date.value, siteId: site.value || undefined, reference: reference.value.trim() || undefined,
    });
  };
  entity.onchange = () => {
    reference.value = "";
    load(entities.find(({ id }) => id === entity.value), { day: date.value });
  };
  const { entityId, ...initial } = selection;
  load(chosen, initial);
}

function helpdeskBoard() {
  const { ticketCategories, ticketStatuses, ticketTransitions, ticketDue } = TickyWorkspace;
  const isOperator = user.role === "hr" || user.role === "demo";
  const entities = companies().filter((name) => enabled("helpdesk", name)).map((name) => ({
    id: token ? user.entities.find((entity) => entity.name === name).id : name, name,
  }));
  const chosen = entities.find(({ id }) => id === ticketSelection?.entityId) || entities[0];
  const results = el("div");
  view.append(results);
  if (!chosen) {
    results.append(el("p", "Helpdesk is unavailable for this company."));
    return;
  }
  const entity = select(entities.map(({ id, name }) => [id, name]), chosen.id);
  const status = select([["", "All statuses"], ...Object.entries(ticketStatuses)]);
  const category = select([["", "All categories"], ...Object.entries(ticketCategories)]);
  const assignment = select([["", "Any assignment"], ["mine", "Assigned to me"], ["unassigned", "Unassigned"]]);
  const overdue = el("input");
  overdue.type = "checkbox";
  const filters = box("audit-filters", el("label", "Ticket company", entity),
    el("label", "Status", status), el("label", "Category", category), isOperator ? el("label", "Assignment", assignment) : null,
    isOperator ? el("label", overdue, " Overdue only") : null);
  results.before(filters);
  let loadId = 0;
  const dateLabel = (at) => deadlineFormat.format(new Date(at));
  const isOverdue = ({ status, dueAt }) => status !== "resolved" && dueAt && dueAt < new Date().toISOString();
  const targetLabel = ({ dueAt, resolvedAt }) => dueAt ? resolvedAt ? (
    resolvedAt <= dueAt ? "Resolved within target" : "Resolved after target"
  ) : "Due " + dateLabel(dueAt) : null;
  const actions = { "ticket-submit": "Submitted", "ticket-start": "Work started", "ticket-comment": "Reply",
    "ticket-resolve": "Resolved", "ticket-reopen": "Reopened", "ticket-assign": "Assignment changed" };

  function demoChange(action, values) {
    const now = Date.now();
    const at = new Date(now).toISOString();
    const goals = demoTicketTargets.get(values.company) || {};
    if (action === "ticket-submit") {
      const { title, description, category } = values;
      if (!title.trim() || title.trim().length > 120 || !description.trim() || description.trim().length > 3000) {
        throw Error("Enter a subject up to 120 characters and a message up to 3,000 characters.");
      }
      demoTickets.unshift({
        ...values, id: crypto.randomUUID(), title: title.trim(), description: description.trim(), category,
        status: "open", requester: "Sample employee", createdAt: at, updatedAt: at,
        dueAt: ticketDue(goals[category], now), history: [{ seq: 1, at, action, actor: "Sample employee", dueAt: ticketDue(goals[category], now) }],
      });
      return;
    }
    const ticket = demoTickets.find(({ id, company }) => id === values.id && company === values.company);
    if (!ticket) throw Error("Ticket unavailable.");
    let note = values.message?.trim();
    if (action === "ticket-assign") {
      const assigned = demoTicketOperators.find(({ id }) => id === values.assigneeId);
      ticket.assigneeId = assigned?.id;
      ticket.assignee = assigned?.name;
      note = assigned ? "Assigned to " + assigned.name : "Assignment cleared";
    } else if (action !== "ticket-start" && (!note || note.length > 3000)) {
      throw Error("Enter a message of up to 3,000 characters.");
    }
    if (action === "ticket-reopen") ticket.dueAt = ticketDue(goals[ticket.category], now);
    ticket.resolvedAt = action === "ticket-resolve" ? at : null;
    ticket.status = ticketTransitions[action]?.to || ticket.status;
    ticket.updatedAt = at;
    ticket.history.unshift({
      seq: ticket.history.length + 1, at, action, actor: isOperator ? "Sandbox HR" : "Sample employee", message: note,
      dueAt: ["ticket-resolve", "ticket-reopen"].includes(action) ? ticket.dueAt : null,
    });
  }

  function submit(action, values) {
    return token ? save(action, values) : demoChange(action, values);
  }

  function showTicket(entry, data) {
    const { ticket } = data;
    const history = el("ul");
    const older = el("div");
    function showEvents(items) {
      for (const { action, message, actor, at, dueAt } of items) {
        history.append(el("li", el("strong", actions[action]), el("small", " · " + actor + " · " + dateLabel(at)),
          message ? box("notice-copy", message) : null,
          dueAt ? el("p", targetLabel({ dueAt, resolvedAt: action === "ticket-resolve" ? at : null })) : null));
      }
    }
    function earlier(cursor) {
      older.replaceChildren();
      if (!cursor) return;
      const load = btn("Older updates", async () => {
        load.disabled = true;
        try {
          const result = await privateRequest(token, { action: "get-ticket", values: { entityId: entry.id, id: ticket.id, before: cursor } });
          if (!history.isConnected) return;
          showEvents(result.history);
          earlier(result.next);
        } catch (error) {
          if (older.isConnected) older.append(el("p", error.message));
          load.disabled = false;
        }
      });
      older.append(load);
    }
    const button = (action, label, field) => btn(label, () => modal(label, field ? [["message", field, "textarea"]] : [],
      (values) => submit(action, { ...values, company: entry.name, id: ticket.id }), ticket.title));
    const command = [];
    if (ticket.status !== "resolved") command.push(button("ticket-comment", "Reply", "Message"));
    if (isOperator && ticket.status !== "resolved") command.push(btn("Assign ticket", () => modal("Assign ticket", [
      ["assigneeId", "Operator", [["", "Unassigned"], ...data.operators.map(({ id, name }) => [id, name])], ticket.assigneeId || "", true],
    ], ({ assigneeId }) => submit("ticket-assign", { company: entry.name, id: ticket.id, assigneeId }), ticket.title)));
    if (isOperator && ticket.status === "open") command.push(button("ticket-start", "Start work"));
    if (isOperator && ticket.status !== "resolved") command.push(button("ticket-resolve", "Resolve ticket", "Resolution"));
    if (ticket.status === "resolved") command.push(button("ticket-reopen", "Reopen ticket", "Reason"));
    results.replaceChildren(el("article", box("line", el("h2", ticket.title), btn("Back to tickets", () => load())),
      el("p", [ticketStatuses[ticket.status], ticketCategories[ticket.category], ticket.requester, dateLabel(ticket.createdAt)].join(" · ")),
      el("p", [ticket.assignee ? "Assigned to " + ticket.assignee : "Unassigned", targetLabel(ticket)].filter(Boolean).join(" · ")),
      box("notice-copy", ticket.description), box("actions", command), el("h3", "Updates"), history, older));
    showEvents(data.history);
    earlier(data.next);
  }

  async function openTicket(entry, id) {
    const generation = ++loadId;
    ticketSelection = { entityId: entry.id, id };
    results.replaceChildren(el("p", "Loading ticket…"));
    try {
      const sample = !token && demoTickets.find(({ id: rowId, company }) => rowId === id && company === entry.name);
      const data = token ? await privateRequest(token, { action: "get-ticket", values: { entityId: entry.id, id } })
        : { ticket: sample, history: sample.history, next: null, operators: demoTicketOperators };
      if (results.isConnected && generation === loadId) showTicket(entry, data);
    } catch (error) {
      if (results.isConnected && generation === loadId) results.replaceChildren(el("p", error.message), btn("Back to tickets", () => load()));
    }
  }

  async function load(cursor) {
    const generation = ++loadId;
    const entry = entities.find(({ id }) => id === entity.value);
    ticketSelection = { entityId: entry.id };
    const newTicket = btn("New ticket", () => modal("New ticket", [
      ["category", "Ticket category", Object.entries(ticketCategories)], ["title", "Subject"], ["description", "Description", "textarea"],
    ], (values) => submit("ticket-submit", { ...values, company: entry.name })));
    results.replaceChildren(el("p", "Loading tickets…"));
    try {
      const selected = { entityId: entry.id, status: status.value || undefined, category: category.value || undefined,
        assignment: isOperator && assignment.value ? assignment.value : undefined, overdue: isOperator && overdue.checked ? true : undefined, cursor };
      const data = token ? await privateRequest(token, { action: "list-tickets", values: selected }) : {
        canSubmit: true, next: null,
        entries: demoTickets.filter((ticket) => ticket.company === entry.name &&
          (!selected.status || ticket.status === selected.status) && (!selected.category || ticket.category === selected.category) &&
          (!selected.overdue || isOverdue(ticket)) && (!selected.assignment ||
            (selected.assignment === "mine" ? ticket.assigneeId === demoTicketOperators[0].id : !ticket.assigneeId))),
      };
      if (!results.isConnected || generation !== loadId) return;
      results.replaceChildren(el("article", box("line", el("h2", entry.name), data.canSubmit ? newTicket : null),
        data.entries.length ? data.entries.map((ticket) => box("room-card", box("line",
          el("h3", ticket.title), btn("View ticket", () => openTicket(entry, ticket.id))),
        el("p", [ticketStatuses[ticket.status], ticketCategories[ticket.category], isOperator ? ticket.requester : null].filter(Boolean).join(" · ")),
        el("p", [ticket.assignee || "Unassigned", isOverdue(ticket) ? "Overdue" : targetLabel(ticket)].filter(Boolean).join(" · "))))
          : el("p", "No tickets match."),
        cursor || data.next ? box("actions", cursor ? btn("First tickets", () => load()) : null,
          data.next ? btn("Next tickets", () => load(data.next)) : null) : null));
    } catch (error) {
      if (results.isConnected && generation === loadId) results.replaceChildren(el("p", error.message));
    }
  }

  entity.onchange = status.onchange = category.onchange = assignment.onchange = overdue.onchange = () => load();
  if (ticketSelection?.id && ticketSelection.entityId === chosen.id) openTicket(chosen, ticketSelection.id);
  else load();
}

function lunchClaimBoard(companies, currentDay) {
  const { lunchClaimStatuses } = TickyWorkspace;
  if (!companies.length) return null;
  const operator = ["hr", "demo"].includes(user.role);
  const panel = el("details", el("summary", "Missing meals"));
  const filters = lunchClaimFilters || {};
  const company = select(companies.map(({ id, name }) => [id, name]), companies.some(({ id }) => id === filters.entityId) ? filters.entityId : undefined);
  const from = el("input");
  const through = el("input");
  for (const field of [from, through]) {
    field.type = "date";
    field.required = true;
    field.max = currentDay;
  }
  from.value = filters.from || new Date(Date.parse(currentDay) - 6 * 86400000).toISOString().slice(0, 10);
  through.value = filters.through || currentDay;
  const status = select([["", "Any status"], ...Object.entries(lunchClaimStatuses)], filters.status || "");
  const form = el("form", el("label", "Claim company", company), el("label", "Claims from (Dhaka)", from),
    el("label", "Claims through (Dhaka)", through), el("label", "Claim status", status), el("button", "View meal claims"));
  form.className = "audit-filters";
  const results = el("div");
  panel.append(form, results);
  panel.open = Boolean(lunchClaimFilters);
  let generation = 0;

  function change(action, values) {
    if (token) return save(action, values);
    const text = values.message.trim();
    if (!text || text.length > 1200) throw Error("Enter a message of up to 1,200 characters.");
    if (action === "lunch-claim-submit") {
      demoLunchClaims.unshift({ id: crypto.randomUUID(), company: values.company, day: values.day, status: "pending",
        employee: { name: "Sample employee", code: "SAMPLE-01" }, message: text });
    } else {
      const item = demoLunchClaims.find(({ id, company }) => id === values.id && company === values.company);
      Object.assign(item, { status: action === "lunch-claim-confirm" ? "confirmed" : "declined", decisionNote: text,
        decidedBy: "Sandbox HR" });
    }
  }

  async function load(cursor) {
    const batch = ++generation;
    const entity = companies.find(({ id }) => id === company.value);
    const range = { entityId: entity.id, from: from.value, through: through.value, status: status.value || undefined };
    if (!TickyRoomTime.dayRange(range.from, range.through, 31) || range.through > currentDay) {
      results.replaceChildren(el("p", "Choose up to 31 days ending today or earlier (Dhaka)."));
      return;
    }
    lunchClaimFilters = range;
    results.replaceChildren(el("p", "Loading meal claims…"));
    try {
      const referenceDay = TickyRoomTime.localInput(Date.now() - 86400000).slice(0, 10);
      const demoEntries = !token ? demoLunchClaims.filter((row) => row.company === entity.name && row.day >= range.from && row.day <= range.through) : [];
      const data = token ? await privateRequest(token, { action: "list-lunch-claims", values: { ...range, cursor } }) : {
        entries: demoEntries.filter((row) => !range.status || row.status === range.status),
        eligibleDays: referenceDay >= range.from && referenceDay <= range.through && !demoEntries.some(({ day }) => day === referenceDay)
          ? [referenceDay] : [],
        next: null,
      };
      if (!results.isConnected || batch !== generation) return;
      const report = data.eligibleDays.length ? btn("Report missing meal", () => modal("Report missing meal", [
        ["day", "Lunch date", data.eligibleDays], ["message", "What happened?", "textarea"],
      ], (values) => change("lunch-claim-submit", { ...values, company: entity.name }))) : null;
      const cards = data.entries.map((claim) => {
        const decision = (action, label) => btn(label, () => modal(label, [["message", "Decision note", "textarea"]],
          (values) => change(action, { ...values, company: entity.name, id: claim.id }), claim.day + " · " + claim.employee.name));
        return box("room-card", box("line", el("h3", claim.day + " · " + claim.employee.name), el("strong", lunchClaimStatuses[claim.status])),
          box("notice-copy", claim.message), claim.decisionNote ? box("notice-copy", claim.decidedBy + " · " + claim.decisionNote) : null,
          operator && claim.status === "pending" ? box("actions", decision("lunch-claim-confirm", "Confirm claim"),
            decision("lunch-claim-decline", "Decline claim")) : null);
      });
      results.replaceChildren(el("div", report, cards.length ? cards : el("p", "No meal claims match."),
        !operator && !report ? el("p", "A submitted Yes response is required for the meal date.") : null,
        cursor || data.next ? box("actions", cursor ? btn("First claims", () => load()) : null,
          data.next ? btn("Next claims", () => load(data.next)) : null) : null));
    } catch (error) {
      if (results.isConnected && batch === generation) results.replaceChildren(el("p", error.message));
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    load();
  };
  panel.ontoggle = () => {
    if (panel.open && !results.childElementCount) load();
  };
  return el("article", panel);
}

function lunchHistory(reportCompanies, currentDay, sandboxReport) {
  if (!reportCompanies.length) return null;
  const preview = el("div");
  const form = el("form");
  form.className = "audit-filters";
  const prior = reportCompanies.some(({ id }) => id === lunchHistoryFilters?.entityId) ? lunchHistoryFilters : null;
  const companySelect = select(reportCompanies.map(({ id, name }) => [id, name]), prior?.entityId);
  const from = el("input");
  const through = el("input");
  for (const field of [from, through]) {
    field.type = "date";
    field.max = currentDay;
    field.required = true;
  }
  from.value = prior?.from || currentDay.slice(0, 7) + "-01";
  through.value = prior?.through || currentDay;
  const employeeCode = el("input");
  employeeCode.type = "search";
  employeeCode.value = prior?.employeeCode || "";
  const submit = el("button", "View history");
  form.append(el("label", "Report company", companySelect), el("label", "From (Dhaka)", from),
    el("label", "Through (Dhaka)", through), el("label", "Employee code (optional)", employeeCode), submit);

  function correction(report, row) {
    const control = row.correctionEmployeeId ? btn("Correct", () => modal("Correct lunch response", [
      ["choice", "Corrected response", row.choice === "yes" ? [["no", "No"]] : [["yes", "Yes"]]],
      ["reason", "Reason"],
    ], async ({ choice, reason }) => {
      const why = reason.trim();
      if (!why || why.length > 120) throw Error("Enter a reason of up to 120 characters.");
      if (token) await save("lunch-correct", { company: report.company, day: row.day, employeeId: row.correctionEmployeeId, choice, reason: why });
      else demoLunchCorrections.set(JSON.stringify([report.company, row.day, row.code]), { choice, correction: why });
    }, row.day + " · " + row.name)) : null;
    return el("div", row.correction ? el("p", row.correction) : null, control);
  }

  function show(report) {
    const query = el("input");
    query.type = "search";
    const rows = el("div");
    const labels = { recorded: "At response", roster: "Captured roster", current: "Current staff record", "id-only": "Employee ID only" };
    const pageSize = 50;
    function renderRows(offset = 0) {
      const search = query.value.trim().toLocaleLowerCase();
      const filtered = report.rows.filter(({ code, name }) => [code, name].some((value) => value?.toLocaleLowerCase().includes(search)));
      const totals = { yes: 0, no: 0, unanswered: 0 };
      for (const { choice } of filtered) totals[choice ?? "unanswered"]++;
      const page = filtered.slice(offset, offset + pageSize);
      const csv = filtered.length ? btn("Download CSV", () => downloadCsv(
        "tickyone-lunch-" + report.from + "-to-" + report.through + ".csv",
        TickyWorkspace.lunchCsv(report.company, TickyRoomTime.localInput(Date.now()).slice(0, 10), filtered),
      )) : null;
      rows.replaceChildren(el("div", box("line", el("p", "Yes " + totals.yes + " · No " + totals.no + " · Unanswered " + totals.unanswered), csv),
        page.length ? table("Lunch records", ["Date", "Employee code or ID", "Employee", "Site", "Response", "Employee details", "Last correction"],
          page.map((row) => [row.day, row.code, row.name || "—", row.site || "—", TickyWorkspace.lunchChoice(row.choice), labels[row.identitySource], correction(report, row)]))
          : el("p", "No lunch records match."),
        filtered.length > pageSize ? box("actions",
          offset ? btn("Previous responses", () => renderRows(offset - pageSize)) : null,
          el("span", (offset + 1) + "–" + (offset + page.length) + " of " + filtered.length),
          offset + pageSize < filtered.length ? btn("Next responses", () => renderRows(offset + pageSize)) : null) : null));
    }
    query.oninput = () => renderRows();
    const days = (Date.parse(report.through) - Date.parse(report.from)) / 86400000 + 1;
    const coverage = el("details", el("summary", "Roster captured on " + report.rosters.length + " of " + days + " days"),
      el("p", "Unanswered appears only for employees on a captured roster."),
      report.rosters.length ? el("ul", report.rosters.map(({ day, capturedAt }) =>
        el("li", day + " · " + TickyRoomTime.localInput(Date.parse(capturedAt)).slice(11) + " Dhaka"))) : null);
    preview.replaceChildren(el("h3", report.company + " · " + report.from + " to " + report.through),
      coverage, el("label", "Find by employee name or code", query), rows);
    renderRows();
  }

  async function load() {
    const range = { from: from.value, through: through.value, employeeCode: employeeCode.value.trim() || undefined };
    if (!TickyRoomTime.dayRange(range.from, range.through, 31) || range.through > currentDay) {
      preview.replaceChildren(el("p", "Choose up to 31 days ending today or earlier (Dhaka)."));
      return;
    }
    submit.disabled = true;
    preview.replaceChildren(el("p", "Loading history…"));
    try {
      const entityId = companySelect.value;
      lunchHistoryFilters = { ...range, entityId };
      const report = token ? await privateRequest(token, { action: "lunch-history", values: { ...range, entityId } }) : sandboxReport(entityId, range);
      if (preview.isConnected) show(report);
    } catch (error) {
      if (preview.isConnected) preview.replaceChildren(el("p", error.message));
    } finally {
      submit.disabled = false;
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    load();
  };
  const panel = el("details", el("summary", "Lunch history"), form, preview);
  panel.open = Boolean(prior);
  panel.ontoggle = () => {
    if (panel.open && prior && !preview.childElementCount) load();
  };
  return el("article", panel);
}

function lunchBoard() {
  const results = el("div");
  view.append(results);
  const labels = { yes: "Yes", no: "No" };

  function showResponse(companyName, row, day, canRespond) {
    if (!row) return el("p", "An active employee assignment is required.");
    return box("lunch-response",
      el("p", row.name + " · " + TickyWorkspace.lunchChoice(row.choice)),
      canRespond ? box("actions", Object.entries(labels).map(([choice, label]) => btn(label, () => modal(
        "Confirm lunch response", [], async () => {
          if (token) await save("lunch-respond", { company: companyName, day, choice });
          else demoLunchChoices.set(companyName, choice);
        }, companyName + " · " + label,
      ), choice === row.choice ? "primary" : ""))) : el("p", "The response window has closed."));
  }

  async function load() {
    results.replaceChildren(el("p", "Loading lunch responses…"));
    try {
      const entityId = workspace && company ? user.entities.find(({ name }) => name === company)?.id : undefined;
      const data = token ? await privateRequest(token, { action: "list-lunch", values: { entityId } }) : {
        day: today,
        companies: companies().filter((name) => enabled("lunch", name)).map((name) => {
          const rows = db.staff.filter((row) => row.company === name && row.status === "Active").map((row, index) => ({
            code: row.code, name: row.name, site: row.site,
            choice: index === 0 ? demoLunchChoices.get(name) : index === 1 ? "yes" : index === 2 ? "no" : null,
          }));
          const totals = { yes: 0, no: 0, unanswered: 0 };
          for (const row of rows) totals[row.choice || "unanswered"]++;
          return { company: name, cutoff: demoLunchCutoffs.get(name) || "11:00", rows, totals, canRespond: true };
        }),
      };
      if (!results.isConnected) return;
      const reportCompanies = data.companies.map(({ company: name }) => ({
        id: token ? user.entities.find((entity) => entity.name === name).id : name, name,
      }));
      const claims = lunchClaimBoard(reportCompanies, data.day);
      const reports = user.role === "hr" || user.role === "demo" ? lunchHistory(reportCompanies, data.day, (name, range) => {
        const roster = data.companies.find((entry) => entry.company === name).rows;
        const yesterday = TickyRoomTime.localInput(Date.now() - 86400000).slice(0, 10);
        const submitted = roster.filter(({ choice }) => choice).map((row) => ({ ...row, day: data.day, identitySource: "recorded" }));
        const samples = roster.map((row, index) => ({
          ...row, day: yesterday, choice: ["yes", "no"][index] ?? null, identitySource: index < 2 ? "recorded" : "roster",
        }));
        const includes = ({ day }) => day >= range.from && day <= range.through;
        const rows = [...submitted, ...samples].filter((row) => includes(row) &&
          (!range.employeeCode || row.code === range.employeeCode.toUpperCase())).map((row) => ({
          ...row, ...demoLunchCorrections.get(JSON.stringify([name, row.day, row.code])),
          ...(row.choice && demoLunchOverrides.get(name) && row.day < today ? { correctionEmployeeId: row.code } : {}),
        }));
        return {
          company: name, ...range, rows,
          rosters: [{ day: yesterday, capturedAt: yesterday + "T05:00:00Z" }].filter(includes),
        };
      }) : null;
      results.replaceChildren(...[reports, claims].filter(Boolean), ...data.companies.map(({ company: name, cutoff, rows, canRespond, totals }) => {
        const response = user.role === "employee" || user.role === "demo" ? showResponse(name, rows[0], data.day, canRespond) : null;
        const roster = totals ? [
          el("p", "Yes " + totals.yes + " · No " + totals.no + " · Unanswered " + totals.unanswered),
          table("Roster", ["Employee", "Site", "Response"], rows.map((row) =>
            [row.code + " · " + row.name, row.site, TickyWorkspace.lunchChoice(row.choice)])),
        ] : null;
        return el("article", el("h2", name), el("p", data.day + " · Cutoff " + cutoff + " (Dhaka)"),
          user.role === "demo" ? el("p", "Sample responses can be changed at any time.") : null,
          response, roster);
      }));
      if (claims?.firstElementChild.open) claims.firstElementChild.ontoggle();
      if (reports?.firstElementChild.open) reports.firstElementChild.ontoggle();
    } catch (error) {
      if (results.isConnected) results.replaceChildren(el("p", error.message));
    }
  }
  load();
}

function render() {
  const tenantAdmin = user.role === "tenant-admin";
  const admin = tenantAdmin || user.role === "module-admin";
  const demoSettings = user.role === "demo";
  const canSetNotifications = demoSettings || (workspace && ["hr", "employee", "reviewer"].includes(user.role));
  const scopedApps = workspace || (demoSettings && demoModules.size > 0);
  const allCompanies = db.companies.map((entry) => entry.company);
  const brandingFor = (name) => (workspace ? user.entities.find((entity) => entity.name === name)?.branding
    : demoSettings ? demoBranding.get(name) : null) || defaultBranding;
  const brandCompany = company || (workspace && allCompanies.length === 1 ? allCompanies[0] : "");
  const branding = brandingFor(brandCompany);
  const brandTitle = branding.displayName || (branding.theme !== defaultBranding.theme ? brandCompany : "") || "TickyOne";
  $("#workspace-brand").textContent = "◈ " + brandTitle;
  document.body.dataset.brand = branding.theme;
  document.title = brandTitle === "TickyOne" ? "TickyOne · Group HR" : brandTitle + " · TickyOne";
  const companiesInView = company ? [company] : allCompanies;
  const apps = (workspace?.apps || TickyWorkspace.catalogue(user.role, demoSettings ? TickyWorkspace.ids : TickyWorkspace.defaultIds))
    .filter(({ id }) => !scopedApps || companiesInView.some((name) => enabled(id, name)));
  const workplaceIds = ["notices", "knowledge", "learning", "rooms", "links", "directory", "lunch", "seats", "helpdesk", "visitors", "assets", "transport"];
  const workplaceApps = apps.filter(({ id }) => workplaceIds.includes(id));
  const hrApps = apps.filter(({ id }) => !workplaceIds.includes(id));
  const showWorkplaceOverview = (demoSettings || user.role === "hr") && workplaceApps.some(({ id }) => Object.hasOwn(TickyWorkspace.overviewApps, id));
  const workplacePages = [...(showWorkplaceOverview ? ["Workplace overview"] : []), ...workplaceApps.flatMap(({ pages }) => pages)];
  const fullCompanyView = !admin && allCompanies.filter((name) => !company || name === company)
    .every((name) => TickyWorkspace.defaultIds.every((id) => enabled(id, name)));
  const navigation = tenantAdmin ? { ADMINISTRATION: ["Organization", "People & access", "AI usage"] }
    : admin ? { ADMINISTRATION: ["Module settings", "Approval routing", "Delivery monitor", "Audit history", "Connected apps"] }
    : scopedApps
    ? {
        WORKSPACE: ["Apps", "Inbox", ...(user.role === "employee" ? ["Self-service"] : []), ...(demoSettings ? ["Module settings"] : [])],
        WORKPLACE: workplacePages,
        GROUP: user.role !== "employee" && fullCompanyView ? ["Overview", "Companies", "Self-service"] : [],
        "HR APPS": hrApps.flatMap(({ pages }) => pages),
      }
    : user.role === "employee"
      ? { PERSONAL: ["Apps", "Inbox", "Self-service", "Leave", "Attendance", "Payslips", "Training", "Performance"] }
      : { WORKSPACE: ["Apps", "Inbox", ...(demoSettings ? ["Module settings"] : [])],
        WORKPLACE: workplacePages, ...groups };
  if (canSetNotifications) navigation.WORKSPACE.push("Notifications");
  if (!admin) (navigation.WORKSPACE || navigation.PERSONAL).push("Search");
  if (demoSettings) navigation.WORKSPACE.push("Approval routing", "Delivery monitor", "Organization", "People & access");
  if (!scopedApps && demoSettings) navigation.TALENT = [...navigation.TALENT,
    ...hrApps.filter(({ id }) => ["exams", "hiring"].includes(id)).flatMap(({ pages }) => pages)];
  if (demoSettings || (workspace && ["hr", "reviewer"].includes(user.role) && apps.some(({ id }) => id === "audit"))) {
    navigation.CONTROL = [...(navigation.CONTROL || []), "Audit history"];
  }
  if (demoSettings) navigation.CONTROL.push("AI usage");
  if (!Object.values(navigation).flat().includes(page)) page = tenantAdmin ? "Organization" : admin ? "Module settings" : "Apps";
  if (page !== "People & access") issuedPreview = null;
  if (page !== "Helpdesk") ticketSelection = null;
  if (page !== "Visitors") visitFilters = null;
  if (page !== "Assets") assetFilters = null;
  if (page !== "Transport") tripFilters = null;
  if (page !== "Lunch") lunchClaimFilters = null;
  if (page !== "Lunch") lunchHistoryFilters = null;
  if (page !== "Exam Studio") TickyExamStudio.clear();
  if (page !== "Learning Hub") TickyLearning.clear();
  if (page !== "Policy Library") TickyKnowledge.clear();
  if (page !== "Hiring pipeline") TickyHiring.clear();
  const nav = $("nav");
  nav.replaceChildren();
  for (const [group, pages] of Object.entries(navigation)) {
    if (!pages.length) continue;
    nav.append(el("small", group), ...pages.map((p) => {
      const current = page === p;
      const link = btn(p, () => go(p), current ? "active" : "");
      if (current) link.setAttribute("aria-current", "page");
      return link;
    }));
  }
  nav
    .querySelector(".active")
    ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  const filter = select([["", "All companies"], ...allCompanies.map((name) => {
    const alias = brandingFor(name).displayName;
    return [name, alias && alias !== name ? alias + " · " + name : name];
  })], company);
  filter.setAttribute("aria-label", "Company filter");
  filter.onchange = () => {
    company = filter.value;
    render();
  };
  $("header").replaceChildren(
    ...(page === "AI usage" ? [] : [filter]),
    el(
      "p",
      token
        ? [user.tenant?.name, user.name, tenantAdmin ? "Tenant administrator" : admin ? "Module administrator" : user.role].filter(Boolean).join(" · ")
        : "Sandbox · Fictional data only · This tab",
    ),
    token
      ? box(
          "actions",
          btn("Refresh", async () => {
            try {
              await request(token, {});
              if (!db.companies.some((entry) => entry.company === company)) company = "";
              render();
            } catch (e) {
              alert(e.message);
            }
          }),
          btn("Sign out", () => location.reload()),
        )
      : btn("Private workspace", () =>
          modal(
            "HR access",
            [["secret", "Access key", "password"]],
            async (v) => {
              await request(v.secret, {});
              company = "";
              overdueOnly = false;
              workspaceQuery = "";
              page = user.role === "employee" ? "Self-service" : workspace ? "Apps" : "Overview";
            },
          ),
        ),
  );
  const tools = box("actions");
  if (!admin && page !== "Apps") tools.append(btn("Back to Apps", () => go("Apps")));
  const heading = el("h1", page);
  heading.tabIndex = -1;
  view.replaceChildren(box("line", heading, tools));
  const add = (...args) => {
    if (canWrite() || (user.role === "employee" && args[1] === "leave"))
      tools.append(btn("+ " + args[0], () => edit(...args), "primary"));
  };
  const action = (label, key, r, fields = []) =>
    btn(label, () => edit(label, key, fields, r));
  const currentApp = apps.find(({ pages }) => pages.includes(page));
  const staff = rows("staff").filter((s) => !currentApp || enabled(currentApp.id, s.company));
  const pending = (k) => rows(k).filter((r) => r.status === "Pending");
  const sum = (all, k) => all.reduce((n, r) => n + r[k], 0);
  const who = (r) => identity(person(r.employee));
  const status = (r, module) => {
    const stage = approvalStage(module, r);
    return el("em", stage ? TickyWorkspace.stageLabel(stage) : r.status);
  };
  const list = (...args) => view.append(table(...args));
  const directory = page === "Employees";
  if (page === "Module settings") {
    moduleSettings();
  } else if (page === "Organization") {
    organizationAdmin(tools);
  } else if (page === "People & access") {
    peopleAccess(tools);
  } else if (page === "AI usage") {
    aiUsage();
  } else if (page === "Search") {
    workspaceSearch();
  } else if (page === "Notices") {
    noticeBoard(tools);
  } else if (page === "Meeting rooms") {
    meetingRooms(tools);
  } else if (page === "Connected apps") {
    connectedAppsBoard();
  } else if (page === "Directory") {
    workplaceDirectory();
  } else if (page === "Lunch") {
    lunchBoard();
  } else if (page === "Seat booking") {
    seatBoard(tools);
  } else if (page === "Helpdesk") {
    helpdeskBoard();
  } else if (page === "Visitors") {
    visitorsBoard();
  } else if (page === "Assets") {
    assetBoard();
  } else if (page === "Workplace overview") {
    workplaceOverview();
  } else if (page === "Transport") {
    transportBoard();
  } else if (page === "Approval routing") {
    if (demoSettings) {
      const result = el("output");
      tools.append(btn("Scan overdue approvals", () => {
        let queued = 0;
        for (const reviewer of demoReviewers) {
          for (const item of demoInboxItems(reviewer)) {
            if (!item.escalation) continue;
            const job = demoDeliveries.get(item.id) || { company: item.company, recipient: reviewer.id, deliveries: [] };
            for (const channel of demoChosen(item.company, reviewer.id)) {
              if (job.deliveries.some((delivery) => delivery.channel === channel)) continue;
              job.deliveries.push({ channel, status: "queued", createdAt: new Date().toISOString() });
              queued++;
            }
            if (job.deliveries.length) demoDeliveries.set(item.id, job);
          }
        }
        result.textContent = queued + " escalation " + (queued === 1 ? "delivery" : "deliveries") + " queued.";
      }), result);
    }
    approvalSettings();
  } else if (page === "Notifications") {
    notificationPreferences();
  } else if (page === "Delivery monitor") {
    deliveryMonitor();
  } else if (page === "Audit history") {
    auditBrowser();
  } else if (page === "Apps") {
    for (const [heading, entries] of [["Workplace", workplaceApps], ["HR apps", hrApps]]) {
      if (entries.length) view.append(el("h2", heading), box("app-grid", entries.map(({ name, pages }) => {
        const links = pages.map((destination) => btn(destination, () => go(destination)));
        return el("article", pages.length > 1 || name !== pages[0] ? el("h3", name) : null, box("actions", links));
      })));
    }
    if (!apps.length) view.append(el("article", el("p", "No apps available for this selection.")));
  } else if (page === "Inbox") {
    const demoItems = demoSettings ? demoInboxItems(demoReviewer) : [];
    if (demoSettings) {
      const pick = select(demoReviewers.map(({ id, name }) => [id, name]), demoReviewer.id);
      pick.onchange = () => {
        demoReviewer = demoReviewers.find(({ id }) => id === pick.value);
        render();
      };
      tools.append(el("label", "Demo reviewer", pick));
      const jobs = [...demoDeliveries.entries()].filter(([, job]) =>
        (!company || job.company === company) && (!job.recipient || job.recipient === demoReviewer.id));
      if (jobs.some(([, job]) => job.deliveries.some(({ status }) => status === "queued"))) {
        tools.append(btn("Simulate delivery", () => {
          const activeAlerts = new Set(demoInboxItems(demoReviewer).filter((item) => item.escalation).map(({ id }) => id));
          for (const [id, job] of jobs) {
            const eligible = job.recipient ? activeAlerts.has(id) : enabled(job.module, job.company);
            const chosen = eligible ? demoChosen(job.company, job.recipient) : [];
            for (const delivery of job.deliveries) {
              if (delivery.status === "queued") {
                delivery.status = chosen.includes(delivery.channel) ? "simulated" : "suppressed";
              }
            }
          }
          render();
        }));
      }
    }
    const items = (workspace?.inbox || (demoSettings ? [...demoItems, ...sampleWorkplaceInbox()] : TickyWorkspace.inbox(db, user)))
      .filter((item) => (!company || item.company === company) && enabled(item.module || TickyWorkspace.moduleForData(item.list), item.company) &&
        !item.read)
      .filter((item) => !sandboxRead.has(item.id))
      .sort((a, b) => Number(Boolean(b.overdue)) - Number(Boolean(a.overdue)) ||
        Number(Boolean(b.actions.length)) - Number(Boolean(a.actions.length)) ||
        (a.dueAt || "9999").localeCompare(b.dueAt || "9999") || (b.at || "").localeCompare(a.at || ""));
    if (overdueOnly || items.some((item) => item.dueAt)) {
      const filter = select([["all", "All inbox items"], ["overdue", "Overdue only"]], overdueOnly ? "overdue" : "all");
      filter.setAttribute("aria-label", "Inbox filter");
      filter.onchange = () => {
        overdueOnly = filter.value === "overdue";
        render();
      };
      tools.append(filter);
    }
    const visibleItems = overdueOnly ? items.filter(({ overdue }) => overdue) : items;
    if (!visibleItems.length) view.append(el("article", el("p", overdueOnly ? "No overdue items." : "You're all caught up.")));
    for (const item of visibleItems) {
      const record = db[item.list]?.find(({ id, company }) => id === item.record && company === item.company);
      const deliveries = item.deliveries || (demoSettings ? demoDeliveries.get(item.id)?.deliveries : null);
      const controls = item.actions.length
        ? item.actions.map(([key, label]) => action(label, key, record))
        : item.requiresAcknowledgement || item.requiresAction ? [] : [btn("Mark read", async (event) => {
          event.currentTarget.disabled = true;
          const button = event.currentTarget;
          try {
            await save("inbox-read", { id: item.id, company: item.company });
            render();
          } catch (error) {
            alert(error.message);
            button.disabled = false;
          }
        })];
      if (item.destination) controls.unshift(btn("Open " + item.destination, () => openWorkplaceNotice(item)));
      const due = item.dueAt ? el("time", deadlineFormat.format(new Date(item.dueAt)) + " (Dhaka)") : null;
      if (due) due.dateTime = item.dueAt;
      const deadline = due ? el("p", item.overdue ? "Overdue since " : "Due ", due) : null;
      if (deadline && item.overdue) deadline.className = "approval-overdue";
      const stage = item.stage ? TickyWorkspace.stageLabel(item.stage) : "";
      const badge = item.escalation ? ["Escalated", stage].filter(Boolean).join(" · ") : stage || item.status;
      view.append(el("article", box("line", el("h2", item.title), el("em", badge)),
        el("p", [item.employee, item.company, item.day, item.tag, item.detail].filter(Boolean).join(" · ")),
        deadline,
        deliveries?.length ? el("p", deliveries.map(({ channel, status }) => channelLabels[channel] + " · " + status).join(" / ")) : null,
        box("actions", controls)));
    }
  } else if (page === "Self-service") {
    const pick = select(
      staff.map((s) => [s.id, identity(s) + " · " + s.company]),
    );
    pick.setAttribute("aria-label", "Employee profile");
    tools.append(pick);
    const body = el("div");
    view.append(body);
    function profile() {
      const s = person(pick.value);
      if (!s) {
        body.replaceChildren(el("p", "No assigned employee."));
        return;
      }
      const own = (k) => db[k].filter((r) => r.employee === s.id);
      const card = el(
        "article",
        el("h2", s.name),
        el(
          "p",
          [s.role, s.company, s.department, s.site, s.status].join(" · "),
        ),
      );
      const used = sum(
        own("leave").filter(
          (r) =>
            r.status !== "Rejected" &&
            r.start.slice(0, 4) === today.slice(0, 4),
        ),
        "days",
      );
      if (enabled("leave", s.company)) card.append(
        el("p", "Available leave · " + (s.allowance - used) + " calendar days"),
      );
      if (s.status === "Active" && user.role !== "reviewer" && enabled("leave", s.company))
        card.append(
          btn("Request leave", () =>
            modal(
              "Annual leave",
              [
                day("start", "From"),
                day("end", "Through"),
                ["reason", "Reason"],
              ],
              (v) =>
                save("leave", { ...v, employee: s.id, company: s.company }),
            ),
          ),
        );
      body.replaceChildren(
        card,
        ...(enabled("leave", s.company) ? [table(
          "My leave",
          ["From", "Through", "Status"],
          own("leave").map((l) => [l.start, l.end, status(l)]),
        )] : []),
        ...(enabled("payroll", s.company) ? [table(
          "My payslips",
          ["Period", "Net", "Document"],
          own("pay")
            .filter((p) => p.status === "Released")
            .map((p) => [p.month, money(p.net), btn("Payslip", () => slip(p))]),
        )] : []),
      );
    }
    pick.onchange = profile;
    profile();
  } else if (page === "Overview") {
    const metrics = [
      ["Active employees", active().length],
      ["Present today", rows("time").filter((x) => x.start === today).length],
      [
        "Pending reviews",
        ["pay", "leave", "exit"].reduce((a, k) => a + pending(k).length, 0),
      ],
      ["Monthly base", money(sum(active(), "salary"))],
    ];
    view.append(
      box(
        "metrics",
        metrics.map(([k, v]) => box("metric", k, el("b", v))),
      ),
    );
    const chart = el("article", el("h2", "Workforce mix"));
    for (const unit of ["Factory", "Retail", "Field", "Corporate"]) {
      const n = active().filter((s) => s.unit === unit).length;
      const bar = el("progress");
      bar.max = active().length || 1;
      bar.value = n;
      chart.append(box("line", unit, n), bar);
    }
    const queue = el("article", el("h2", "Needs attention"));
    for (const [label, n] of [
      ["Onboarding", staff.filter((s) => s.status === "Onboarding").length],
      ["Leave", pending("leave").length],
      ["Payroll", pending("pay").length],
      ["Exits", pending("exit").length],
      ["Training", rows("learn").filter((x) => x.status === "Open").length],
    ]) {
      queue.append(
        box(
          "line",
          label,
          btn(n + " →", () => go(label)),
        ),
      );
    }
    view.append(box("grid", chart, queue));
    const keys = [
      ...new Set(
        active().map((s) => JSON.stringify([s.company, s.department])),
      ),
    ];
    list(
      "Department costs",
      [
        "Company",
        "Department",
        "Active",
        "Monthly base",
        "Released this month",
      ],
      keys.map((k) => {
        const [c, d] = JSON.parse(k);
        const team = active().filter(
          (s) => s.company === c && s.department === d,
        );
        return [
          c,
          d,
          team.length,
          money(sum(team, "salary")),
          money(
            sum(
              rows("pay").filter(
                (p) =>
                  p.company === c &&
                  person(p.employee).department === d &&
                  p.month === month &&
                  p.status === "Released",
              ),
              "net",
            ),
          ),
        ];
      }),
    );
  } else if (page === "Companies") {
    if (canWrite() && !user.company && !user.tenant)
      tools.append(
        btn(
          "+ Company",
          () =>
            modal("New company", [["company", "Company name"]], async (v) => {
              await save("company", v);
              company = "";
            }),
          "primary",
        ),
      );
    list(
      "Legal entities",
      ["Company", "Sites", "Active", "Monthly base"],
      companies().map((c) => {
        const team = active().filter((x) => x.company === c);
        return [
          btn(c, () => {
            company = c;
            go("Employees");
          }),
          user.entities?.find(({ name }) => name === c)?.sites.length ?? new Set(team.map((x) => x.site)).size,
          team.length,
          money(sum(team, "salary")),
        ];
      }),
    );
  } else if (directory || page === "Onboarding") {
    add("Employee", "staff", [...names, ...staffFields]);
    const input = el("input");
    input.placeholder = "Search name, ID, site";
    input.value = search;
    const results = el("div");
    const update = () => {
      search = input.value;
      results.replaceChildren(
        table(
          "Directory",
          [
            "Employee",
            "Company",
            "Role",
            "Site",
            "Department",
            "Joined",
            "Base",
            "Status",
            "Action",
          ],
          staff
            .filter(
              (s) =>
                (directory || s.status === "Onboarding") &&
                [s.name, s.code, s.site, s.department]
                  .join(" ")
                  .toLowerCase()
                  .includes(search.toLowerCase()),
            )
            .map((s) => [
              identity(s),
              s.company,
              s.role,
              s.site,
              s.department,
              s.start,
              money(s.salary),
              status(s),
              s.status === "Onboarding" && canWrite()
                ? action("Activate", "activate", s, [
                    ["documents", "Verified document references"],
                  ])
                : s.documents,
            ]),
        ),
      );
    };
    input.oninput = update;
    tools.prepend(input);
    update();
    view.append(results);
  } else if (page === "Hiring pipeline") {
    const entities = companies().filter((name) => enabled("hiring", name)).map((name) => {
      const entity = token ? user.entities.find((entry) => entry.name === name) : null;
      return { id: entity?.id || name, name, sites: entity?.sites || sandboxSites(name) };
    });
    TickyHiring.show({ view, el, box, btn, modal, select, role: user.role, entities, tenant: user.tenant?.id,
      request: token ? (body) => privateRequest(token, body) : null, save: token ? save : null });
  } else if (page === "Policy Library") {
    const entities = companies().filter((name) => enabled("knowledge", name)).map((name) => ({
      id: token ? user.entities.find((entity) => entity.name === name)?.id : name, name,
    }));
    TickyKnowledge.show({ view, el, box, btn, modal, select, role: user.role, entities,
      request: token ? (body) => privateRequest(token, body) : null, save: token ? save : null });
  } else if (page === "Learning Hub") {
    const entities = companies().filter((name) => enabled("learning", name)).map((name) => ({
      id: token ? user.entities.find((entity) => entity.name === name)?.id : name, name, examsEnabled: enabled("exams", name),
    }));
    TickyLearning.show({ view, el, box, btn, modal, select, role: user.role, entities, today,
      sampleStaff: token ? [] : db.staff, request: token ? (body) => privateRequest(token, body) : null, save: token ? save : null,
      printDocument: (document) => {
        dialog.setAttribute("aria-label", "Print course certificate");
        dialog.replaceChildren(document, box("actions", btn("Print or save as PDF", () => window.print()), btn("Close", () => dialog.close())));
        dialog.showModal();
      } });
  } else if (page === "Exam Studio") {
    const entities = companies().filter((name) => enabled("exams", name)).map((name) => ({
      id: token ? user.entities.find((entity) => entity.name === name)?.id : name, name,
    }));
    TickyExamStudio.show({ view, el, box, btn, modal, select, role: user.role, entities,
      request: token ? (body) => privateRequest(token, body) : null, save: token ? save : null });
  } else if (["Recruitment", "Examinations"].includes(page)) {
    if (page === "Recruitment")
      add("Candidate", "hire", [...names, ["question", "Written question"]]);
    if (page === "Examinations") {
      list(
        "Written assessment queue",
        ["Candidate", "Question", "Response", "Score", "Action"],
        rows("hire").map((r) => [
          r.name,
          r.question,
          r.answer,
          r.score,
          !canWrite()
            ? status(r)
            : r.status === "Invited"
              ? action("Record answer", "answer", r, [
                  ["answer", "Written answer"],
                ])
              : r.status === "Submitted"
                ? action("Review", "score", r, [
                    ["score", "Human score / 100", "number"],
                  ])
                : status(r),
        ]),
      );
      return;
    }
    list(
      "Applications",
      [
        "Company",
        "Candidate",
        "Position",
        "Question",
        "Response",
        "Score",
        "Stage",
        "Next step",
      ],
      rows("hire").map((r) => [
        r.company,
        r.name,
        r.role,
        r.question,
        r.answer,
        r.score,
        status(r),
        !canWrite()
          ? null
          : r.status === "Invited"
            ? action("Record answer", "answer", r, [
                ["answer", "Written answer"],
              ])
            : r.status === "Submitted"
              ? action("Review", "score", r, [
                  ["score", "Human score / 100", "number"],
                ])
              : r.status === "Reviewed" && enabled("people", r.company)
                ? action("Onboard", "staff", r, staffFields)
                : null,
      ]),
    );
  } else if (page === "Attendance") {
    add(
      "Attendance",
      "time",
      [
        day("start", "Work date"),
        ["shift", "Shift", ["Day", "Evening", "Night", "Field"]],
        ["hours", "Total hours", "number", 8],
        amount("ot", "Overtime hours included"),
      ],
      null,
      true,
    );
    list(
      "Daily register",
      ["Employee", "Company", "Site", "Date", "Shift", "Hours", "OT"],
      rows("time").map((r) => [
        who(r),
        r.company,
        person(r.employee).site,
        r.start,
        r.shift,
        r.hours,
        r.ot,
      ]),
    );
  } else if (page === "Leave") {
    add(
      "Leave request",
      "leave",
      [day("start", "From"), day("end", "Through"), ["reason", "Reason"]],
      null,
      true,
    );
    list(
      "Annual leave",
      [
        "Employee",
        "Company",
        "From",
        "Through",
        "Days",
        "Reason",
        "Status",
        "Review",
      ],
      rows("leave").map((r) => [
        who(r),
        r.company,
        r.start,
        r.end,
        r.days,
        r.reason,
        status(r, "leave"),
        r.status === "Pending" && canReview("leave", r)
          ? box(
              "actions",
              action(TickyWorkspace.reviewLabel("Approve", approvalStage("leave", r)), "approve", r),
              action("Reject", "reject", r),
            )
          : r.reviewer,
      ]),
    );
    list(
      "Calendar year · " + today.slice(0, 4),
      ["Employee", "Entitlement", "Available after reservations"],
      staff.filter((s) => s.status === "Active").map((s) => [
        identity(s),
        s.allowance,
        s.allowance -
          sum(
            rows("leave").filter(
              (r) =>
                r.employee === s.id &&
                r.status !== "Rejected" &&
                r.start.slice(0, 4) === today.slice(0, 4),
            ),
            "days",
          ),
      ]),
    );
  } else if (page === "Payroll" || page === "Payslips") {
    const payroll = page === "Payroll";
    if (payroll) {
      add(
        "Prepare pay",
        "pay",
        [
          ["month", "Pay period", "month", month],
          amount("benefits", "Benefits"),
          amount("tax", "Tax withheld"),
          amount("deductions", "Other deductions"),
        ],
        null,
        true,
      );
      view.append(
        el(
          "article",
          "Whole BDT · Full monthly base + recorded OT × employee rate + benefits − manual tax − deductions. No automatic proration. Preparing pay locks attendance and leave for the month.",
        ),
      );
    }
    list(
      "Pay register",
      [
        "Employee",
        "Company",
        "Month",
        "Base",
        "OT pay",
        "Benefits",
        "Tax",
        "Deductions",
        "Net",
        "Status",
        "Action",
      ],
      rows("pay")
        .filter((p) => payroll || p.status === "Released")
        .map((p) => [
          who(p),
          p.company,
          p.month,
          ...["base", "overtime", "benefits", "tax", "deductions", "net"].map(
            (k) => money(p[k]),
          ),
          status(p, "payroll"),
          p.status === "Released"
            ? btn("Payslip", () => slip(p))
            : canReview("payroll", p)
              ? action(TickyWorkspace.reviewLabel("Release", approvalStage("payroll", p)), "release", p)
              : "Awaiting reviewer",
        ]),
    );
  } else if (page === "Exits") {
    add(
      "Clearance",
      "exit",
      [
        day("end", "Last working day"),
        ["clearance", "Asset and handover confirmation"],
        amount("settlement", "Final settlement · BDT"),
      ],
      null,
      true,
    );
    list(
      "Separations",
      [
        "Employee",
        "Company",
        "Last day",
        "Clearance",
        "Settlement",
        "Status",
        "Review",
      ],
      rows("exit").map((r) => [
        who(r),
        r.company,
        r.end,
        r.clearance,
        money(r.settlement),
        status(r, "exits"),
        r.status === "Pending" && canReview("exits", r)
          ? action(TickyWorkspace.reviewLabel("Settle", approvalStage("exits", r)), "settle", r)
          : r.reviewer,
      ]),
    );
  } else if (page === "Audit") {
    list(
      "Monthly overtime above 40 hours",
      ["Employee", "Company", "Month", "OT hours"],
      rows("pay")
        .filter((r) => r.ot > 40)
        .map((r) => [who(r), r.company, r.month, r.ot]),
    );
    list(
      "Activity history",
      ["Time · Dhaka", "Company", "Actor", "Action", "Record"],
      rows("events").map((r) => [
        new Date(r.at).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" }),
        r.company,
        r.actor,
        r.action,
        r.record,
      ]),
    );
  } else {
    const goal = page === "Performance",
      key = goal ? "goals" : "learn";
    add(
      goal ? "KPI" : "Training",
      key,
      [
        ["title", goal ? "Objective" : "Course"],
        ["target", goal ? "Target" : "Skill gap"],
        day("due", "Due"),
      ],
      null,
      true,
    );
    list(
      page,
      [
        "Employee",
        "Company",
        "Title",
        goal ? "Target" : "Skill gap",
        "Due",
        "Status",
        "Outcome",
      ],
      rows(key).map((r) => [
        who(r),
        r.company,
        r.title,
        r.target,
        r.due,
        status(r),
        r.result ||
          (canWrite()
            ? action(
                goal ? "Appraise" : "Complete",
                goal ? "appraise" : "complete",
                r,
                [["result", "Result and feedback"]],
              )
            : null),
      ]),
    );
  }
}
render();
