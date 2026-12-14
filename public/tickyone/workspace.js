"use strict";
const TickyWorkspace = (() => {
  const APPS = [
    { id: "people", name: "People", pages: ["Employees", "Onboarding"], employee: [], actions: ["staff", "activate"], data: [] },
    { id: "recruitment", name: "Recruitment", pages: ["Recruitment", "Examinations"], employee: [], actions: ["hire", "answer", "score"], data: ["hire"] },
    { id: "hiring", name: "Hiring pipeline", pages: ["Hiring pipeline"], employee: [],
      actions: ["job-propose", "job-approve", "job-decline", "job-publish", "job-close", "application-shortlist",
        "application-interview", "application-evaluate", "application-reject", "application-offer-propose", "application-offer-approve",
        "application-offer-return", "application-offer-publish", "application-onboard"], data: [], optional: true },
    { id: "exams", name: "Exam Studio", pages: ["Exam Studio"], employee: [],
      actions: ["exam-question-create", "exam-question-approve", "exam-question-decline", "exam-question-retire", "exam-paper-schedule",
        "exam-invite", "exam-revoke", "exam-renew-code", "exam-grade", "exam-release", "exam-appeal-uphold", "exam-appeal-adjust",
        "exam-appeal-publish"], data: [], optional: true },
    { id: "learning", name: "Learning Hub", pages: ["Learning Hub"], employee: ["Learning Hub"],
      actions: ["course-create", "course-edit", "course-publish", "course-archive", "course-assign", "course-certificate-revoke"], data: [], optional: true },
    { id: "attendance", name: "Attendance", pages: ["Attendance"], employee: ["Attendance"], actions: ["time"], data: ["time"] },
    { id: "leave", name: "Leave", pages: ["Leave"], employee: ["Leave"], actions: ["leave", "approve", "reject"], data: ["leave"] },
    { id: "payroll", name: "Payroll", pages: ["Payroll", "Payslips"], employee: ["Payslips"], actions: ["pay", "release"], data: ["pay"] },
    { id: "development", name: "Development", pages: ["Training", "Performance"], employee: ["Training", "Performance"], actions: ["learn", "complete", "goals", "appraise"], data: ["learn", "goals"] },
    { id: "exits", name: "Exits", pages: ["Exits"], employee: [], actions: ["exit", "settle"], data: ["exit"] },
    { id: "audit", name: "Audit", pages: ["Audit"], employee: [], actions: [], data: ["events"] },
    { id: "notices", name: "Notices", pages: ["Notices"], employee: ["Notices"],
      actions: ["notice-create", "notice-edit", "notice-publish", "notice-archive"], data: [], optional: true },
    { id: "knowledge", name: "Policy Library", pages: ["Policy Library"], employee: ["Policy Library"],
      actions: ["policy-create", "policy-revise", "policy-publish", "policy-decline", "policy-archive"], data: [], optional: true },
    { id: "rooms", name: "Meeting rooms", pages: ["Meeting rooms"], employee: ["Meeting rooms"],
      actions: ["room-create", "room-book", "room-cancel"], data: [], optional: true },
    { id: "links", name: "Connected apps", pages: ["Connected apps"], employee: ["Connected apps"], actions: [], data: [], optional: true },
    { id: "directory", name: "Directory", pages: ["Directory"], employee: ["Directory"], actions: [], data: [], optional: true },
    { id: "lunch", name: "Lunch", pages: ["Lunch"], employee: ["Lunch"],
      actions: ["lunch-respond", "lunch-correct", "lunch-claim-submit", "lunch-claim-confirm", "lunch-claim-decline"], data: [], optional: true },
    { id: "seats", name: "Seat booking", pages: ["Seat booking"], employee: ["Seat booking"],
      actions: ["seat-create", "seat-pause", "seat-resume", "seat-book", "seat-cancel"], data: [], optional: true },
    { id: "helpdesk", name: "Helpdesk", pages: ["Helpdesk"], employee: ["Helpdesk"],
      actions: ["ticket-submit", "ticket-start", "ticket-comment", "ticket-assign", "ticket-resolve", "ticket-reopen"], data: [], optional: true },
    { id: "visitors", name: "Visitors", pages: ["Visitors"], employee: ["Visitors"],
      actions: ["visit-create", "visit-check-in", "visit-check-out", "visit-cancel"], data: [], optional: true },
    { id: "assets", name: "Assets", pages: ["Assets"], employee: ["Assets"],
      actions: ["asset-register", "asset-allocate", "asset-acknowledge", "asset-request-return", "asset-return", "asset-ready", "asset-retire"],
      data: [], optional: true },
    { id: "transport", name: "Transport", pages: ["Transport"], employee: ["Transport"],
      actions: ["trip-schedule", "trip-reserve", "trip-release", "trip-cancel"], data: [], optional: true },
  ];
  const ids = APPS.map(({ id }) => id);
  const defaultIds = APPS.filter(({ optional }) => !optional).map(({ id }) => id);
  const moduleFor = (action) => APPS.find(({ actions }) => actions.includes(action))?.id;
  const moduleForData = (key) => APPS.find(({ data }) => data.includes(key))?.id;
  const channels = { email: "Email", sms: "SMS" };
  const themes = { standard: "TickyOne teal", navy: "Navy", forest: "Forest green", plum: "Plum" };
  const configurationActions = [
    "module-selection", "notification-channels", "company-branding",
    "approval-routing", "approval-deadline", "approval-escalation",
    "organization-company", "organization-site", "organization-department",
    "connected-app-add", "connected-app-edit", "connected-app-retire",
    "lunch-cutoff", "lunch-override", "ticket-targets",
  ];
  const connectedProviders = { microsoft: "Microsoft 365", sap: "SAP", other: "Other" };
  const connectedAudiences = { all: "All company users", hr: "HR operators", reviewer: "Reviewers", employee: "Employees" };
  const ticketCategories = { it: "IT and access", workplace: "Workplace", hr: "HR", other: "Other" };
  const ticketStatuses = { open: "Open", "in-progress": "In progress", resolved: "Resolved" };
  const ticketTransitions = {
    "ticket-start": { from: ["open"], to: "in-progress" },
    "ticket-resolve": { from: ["open", "in-progress"], to: "resolved" },
    "ticket-reopen": { from: ["resolved"], to: "open" },
  };
  function normalizeTicketTargets(hours) {
    if (!hours || typeof hours !== "object" || Array.isArray(hours) ||
        Object.entries(hours).some(([category, value]) => !Object.hasOwn(ticketCategories, category) ||
          !Number.isInteger(value) || value < 0 || value > 720)) return null;
    return Object.fromEntries(Object.keys(ticketCategories).filter((category) => hours[category] > 0).map((category) => [category, hours[category]]));
  }
  const ticketDue = (hours, now) => hours ? new Date(now + hours * 3600000).toISOString() : null;
  const visitStatuses = { planned: "Planned", "checked-in": "Checked in", "checked-out": "Checked out", cancelled: "Cancelled" };
  const lunchClaimStatuses = { pending: "Pending", confirmed: "Confirmed", declined: "Declined" };
  const assetCategories = { laptop: "Laptop", monitor: "Monitor", phone: "Phone", accessory: "Accessory", other: "Other" };
  const assetStates = { available: "Available", assigned: "Assigned", maintenance: "Maintenance", retired: "Retired", returned: "Returned" };
  const assetConditions = { good: "Good", service: "Needs service", damaged: "Damaged" };
  const assetTag = (tag) => typeof tag === "string" && /^[A-Z0-9][A-Z0-9_-]{0,31}$/i.test(tag.trim()) ? tag.trim().toUpperCase() : null;
  const overviewApps = { lunch: "Lunch", seats: "Seat booking", visitors: "Visitors", helpdesk: "Helpdesk", assets: "Assets", transport: "Transport" };
  function connectedUrl(input) {
    if (typeof input !== "string" || input.length > 2048 || !/^https:\/\//i.test(input.trim()) || /[\p{Cc}\\]/u.test(input)) return null;
    try {
      const url = new URL(input.trim());
      return url.protocol === "https:" && url.hostname && !url.username && !url.password ? url.href : null;
    } catch {
      return null;
    }
  }
  function normalizeBranding({ displayName, theme }) {
    if (typeof displayName !== "string" || typeof theme !== "string" || !Object.hasOwn(themes, theme)) return null;
    const name = displayName.trim().normalize("NFC");
    if ([...name].length > 60 || /[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/u.test(displayName)) return null;
    return { displayName: name, theme };
  }
  function auditCsv(entries) {
    return csv([
      ["Time (UTC)", "Company", "Actor", "Subject ID", "Action", "Record ID", "Previous modules", "Selected modules"],
      ...entries.map(({ at, company, actor, subjectId, action, record, beforeModules, afterModules }) =>
        [at, company, actor, subjectId, action, record, beforeModules?.join(", "), afterModules?.join(", ")]),
    ]);
  }
  function lunchCsv(company, printed, entries) {
    return csv([
      ["Serial", "Company", "Lunch date (Dhaka)", "Print date (Dhaka)", "Employee code or ID", "Employee", "Site", "Response", "Employee details", "Correction reason"],
      ...entries.map(({ day, code, name, site, choice, identitySource, correction }, index) =>
        [index + 1, company, day, printed, code, name, site, lunchChoice(choice), identitySource, correction]),
    ]);
  }
  const lunchChoice = (choice) => ({ yes: "Yes", no: "No" })[choice] || "Unanswered";
  function seatReportCsv(company, entries) {
    return csv([
      ["Company", "Booking date (Dhaka)", "Site", "Reserved", "Cancelled"],
      ...entries.map(({ day, site, reserved, cancelled }) => [company, day, site, reserved, cancelled]),
    ]);
  }
  function csv(cells) {
    return "\ufeff" + cells.map((row) => row.map((value) => {
      const raw = String(value ?? "");
      const safe = /^[\s\uFEFF]*[=+@-]/u.test(raw) || /^[\t\r\n]/.test(raw) ? "'" + raw : raw;
      return '"' + safe.replaceAll('"', '""') + '"';
    }).join(",")).join("\r\n") + "\r\n";
  }
  const noticeId = (list, record) => [list, record.id, record.status].join(":");
  function catalogue(role, enabled) {
    return APPS.filter(({ id }) => enabled.includes(id)).flatMap(({ id, name, pages, employee }) => {
      if (id === "lunch" && !["hr", "employee", "demo", "module-admin"].includes(role)) return [];
      if (["helpdesk", "visitors", "assets", "transport", "learning"].includes(id) && !["hr", "employee", "demo", "module-admin"].includes(role)) return [];
      const accessible = role === "employee" ? employee : pages;
      return accessible.length ? [{ id, name, pages: accessible }] : [];
    });
  }

  function project(data, enabled, role) {
    const sets = new Set(APPS.filter(({ id }) => enabled.includes(id)).flatMap(({ data }) => data));
    const people = enabled.includes("people");
    const pay = enabled.includes("payroll");
    const leave = enabled.includes("leave");
    const hasStaff = role === "employee" || ["people", "attendance", "leave", "payroll", "development", "exits"]
      .some((id) => enabled.includes(id));
    return {
      ...Object.fromEntries(Object.entries(data).map(([key, rows]) => [key, sets.has(key) ? rows : []])),
      companies: data.companies,
      staff: (hasStaff ? data.staff : []).map(({ documents, salary, rate, allowance, ...record }) => ({
        ...record,
        ...(people ? { documents } : {}),
        ...(people || pay ? { salary, rate } : {}),
        ...(people || leave ? { allowance } : {}),
      })),
    };
  }

  const REVIEWS = [
    { list: "leave", title: "Leave request", detail: (row) => row.start + " – " + row.end, actions: [["approve", "Approve"], ["reject", "Reject"]] },
    { list: "pay", title: "Payroll", detail: (row) => row.month, actions: [["release", "Release"]] },
    { list: "exit", title: "Exit clearance", detail: (row) => row.end, actions: [["settle", "Settle"]] },
  ];
  const reviewList = (action) => REVIEWS.find(({ actions }) => actions.some(([id]) => action === id))?.list;
  const approvalWorkflows = Object.fromEntries(REVIEWS.map(({ list, title }) => [moduleForData(list), title]));
  const isAuthor = (user, row) => user.subjectId && row.authorId ? user.subjectId === row.authorId : user.name === row.author;
  function reviewStep(reviewerId, finalReviewerId, record) {
    if (!finalReviewerId) return { reviewerId };
    return record?.firstApproval?.reviewerId === reviewerId
      ? { reviewerId: finalReviewerId, stage: "final" }
      : { reviewerId, stage: "first" };
  }
  const reviewLabel = (label, stage) => stage === "first" && label !== "Reject" ? "Complete first review" : label;
  const stageLabel = (stage) => stage === "first" ? "First review" : "Final review";
  const validReviewPair = (first, final) => !final || Boolean(first && first !== final);
  const validApprovalHours = (hours) => Number.isInteger(hours) && hours >= 0 && hours <= 720;
  function approvalDeadline(hours, record, stage, now, originalTimestamp) {
    if (!hours || !record) return null;
    const start = stage === "final" ? record.firstApproval?.at : record.submittedAt ?? originalTimestamp;
    const due = new Date(Date.parse(start) + hours * 3600000);
    return Number.isFinite(due.getTime()) ? { dueAt: due.toISOString(), overdue: due.getTime() <= now } : null;
  }

  function withApprovalDeadline(item, deadline) {
    if (!item.escalation) return { ...item, ...deadline };
    return deadline?.overdue ? { ...item, ...deadline, id: item.id + ":" + deadline.dueAt } : null;
  }

  function inbox(data, user, resolveReview = () => ({}), resolveEscalation = () => "") {
    const review = ["reviewer", "demo"].includes(user.role);
    const employees = new Map(data.staff.map((person) => [person.id, person]));
    return REVIEWS.flatMap(({ list, title, detail, actions }) => data[list].flatMap((row) => {
      const own = isAuthor(user, row);
      const person = employees.get(row.employee);
      if (person?.company !== row.company) return [];
      const { reviewerId, stage } = resolveReview(moduleForData(list), row);
      const canSeeReview = row.status === "Pending" && review && (!own || user.role === "demo");
      const actionable = canSeeReview && (!reviewerId || reviewerId === user.subjectId);
      const escalated = canSeeReview && reviewerId && user.subjectId && reviewerId !== user.subjectId &&
        resolveEscalation(row.company) === user.subjectId;
      const personal = user.role === "employee" && list === "leave";
      const decision = row.status !== "Pending" && (own || personal || user.role === "demo");
      if (!actionable && !decision && !escalated) return [];
      return [{
        id: escalated ? ["escalation", list, row.id, stage || "single", reviewerId, user.subjectId].join(":") : noticeId(list, row),
        list, title, detail: detail(row),
        employee: person.code + " · " + person.name, company: row.company,
        record: row.id, status: row.status, ...((actionable || escalated) && stage ? { stage } : {}),
        ...(escalated ? { escalation: true } : {}),
        actions: actionable ? actions.map(([key, label]) => [key, reviewLabel(label, stage)]) : [],
      }];
    }));
  }

  return { ids, defaultIds, moduleFor, moduleForData, channels, themes, normalizeBranding, noticeId, reviewList, approvalWorkflows,
    isAuthor, reviewStep, reviewLabel, stageLabel, validReviewPair, validApprovalHours, approvalDeadline, withApprovalDeadline,
    configurationActions, connectedProviders, connectedAudiences, ticketCategories, ticketStatuses, ticketTransitions, normalizeTicketTargets, ticketDue, visitStatuses,
    assetCategories, assetStates, assetConditions, assetTag, lunchClaimStatuses, overviewApps,
    connectedUrl, auditCsv, lunchCsv, lunchChoice, seatReportCsv, catalogue, project, inbox };
})();
if (typeof module !== "undefined") module.exports = TickyWorkspace;
