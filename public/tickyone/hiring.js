"use strict";

const TickyHiring = (() => {
  const jobStages = { pending: "Awaiting review", approved: "Approved", declined: "Declined", posted: "Posted", closed: "Closed" };
  const applicantStages = { received: "Received", shortlisted: "Shortlisted", interview: "Interview scheduled", interviewed: "Interviewed",
    "offer-review": "Offer review", offered: "Offered", accepted: "Accepted", declined: "Declined", rejected: "Rejected", withdrawn: "Withdrawn" };
  const events = {
    "application-shortlist": "Shortlisted", "application-interview": "Interview scheduled", "application-evaluate": "Interview evaluated",
    "application-reject": "Application closed", "application-offer-propose": "Offer proposed", "application-offer-approve": "Offer approved",
    "application-offer-return": "Offer returned", "application-offer-publish": "Offer published", "careers-offer-answer": "Offer answered",
    "careers-withdraw": "Application withdrawn", "careers-interview-answer": "Applicant responded to interview",
  };
  const interviewReply = (value) => ({ confirmed: "Confirmed", reschedule: "New time requested" })[value] || "Awaiting response";
  const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" });
  const dateLabel = (stamp) => time.format(new Date(stamp)) + " Dhaka";
  const sampleJobs = [{
    id: "sample-hiring-job", company: "Delta Foods", title: "Operations trainee", department: "Operations", site: "Gazipur", headcount: 2,
    status: "posted", deadlineAt: new Date(Date.now() + 7 * 86400000).toISOString(),
    description: "Support reconciliation, reporting and site coordination for a fictional operations team.",
  }];
  const sampleApplicants = [{
    id: "sample-hiring-applicant", jobId: "sample-hiring-job", title: "Operations trainee", applicant: "Fictional applicant",
    email: "sample@example.invalid", statement: "I helped review the inventory records for a class project.", stage: "received",
    submittedAt: new Date().toISOString(),
    history: [],
  }, {
    id: "sample-hiring-ready", jobId: "sample-hiring-job", title: "Operations trainee", applicant: "Fictional interviewed applicant",
    email: "interview@example.invalid", statement: "A fictional example of an already evaluated interview.", stage: "interviewed",
    recommendation: "advance", interviewAt: new Date(Date.now() - 3600000).toISOString(), interviewLocation: "Sample reception",
    submittedAt: new Date(Date.now() - 86400000).toISOString(), history: [],
  }, {
    id: "sample-hiring-accepted", jobId: "sample-hiring-job", title: "Operations trainee", applicant: "Fictional accepted applicant",
    email: "accepted@example.invalid", statement: "A sample accepted offer for testing the onboarding handoff.", stage: "accepted",
    submittedAt: new Date(Date.now() - 86400000).toISOString(), history: [],
  }, {
    id: "sample-hiring-interview", jobId: "sample-hiring-job", title: "Operations trainee", applicant: "Fictional scheduled applicant",
    statement: "A fictional interview waiting for a new time.", stage: "interview", interviewResponse: "reschedule",
    interviewAt: new Date(Date.now() + 86400000).toISOString(), interviewLocation: "Sample reception",
    submittedAt: new Date(Date.now() - 86400000).toISOString(), history: [],
  }];
  let state = {};
  const clear = () => { state = {}; };

  function show({ view, el, box, btn, select, modal, role, entities, tenant, request, save }) {
    const operator = role === "hr" || role === "demo";
    const review = role === "reviewer" || role === "demo";
    const company = entities.find(({ id }) => id === state.companyId) || entities[0];
    const output = el("div");
    view.append(output);
    if (!company) {
      output.append(el("p", "Hiring is unavailable for this company."));
      return;
    }
    if (state.companyId !== company.id) state = { companyId: company.id };
    const pick = select(entities.map(({ id, name }) => [id, name]), company.id);
    const careers = el("a", "Careers portal");
    careers.href = tenant ? "careers.html?tenant=" + encodeURIComponent(tenant) : "careers.html?sample=1";
    careers.target = "_blank";
    careers.rel = "noopener noreferrer";
    const nav = box("actions", el("label", "Hiring company", pick), btn("Openings", () => move("jobs")),
      btn("Interview agenda", () => move("interviews")), careers);
    output.before(nav);
    let generation = 0;

    function move(page, fields = {}) {
      state = { companyId: company.id, page, jobStatus: state.jobStatus, interviewDates: state.interviewDates, ...fields };
      load();
    }

    function sample(action, values) {
      const jobs = sampleJobs.filter((job) => job.company === company.name);
      if (action === "hiring-list") {
        return { entries: jobs.filter(({ status }) => !values.status || status === values.status), next: null };
      }
      if (action === "hiring-applications") {
        return {
          job: jobs.find(({ id }) => id === values.jobId),
          entries: sampleApplicants.filter(({ jobId, stage }) => jobId === values.jobId && (!values.stage || values.stage === stage)),
          next: null,
        };
      }
      if (action === "hiring-interviews") {
        if (!TickyRoomTime.dayRange(values.from, values.through, 31)) throw Error("Choose up to 31 consecutive Dhaka calendar days.");
        const [start] = TickyRoomTime.dayWindow(values.from);
        const [, end] = TickyRoomTime.dayWindow(values.through);
        const jobIds = new Set(jobs.map(({ id }) => id));
        return { entries: sampleApplicants.filter((row) => jobIds.has(row.jobId) && row.stage === "interview" &&
          row.interviewAt >= start && row.interviewAt < end).sort((a, b) => a.interviewAt.localeCompare(b.interviewAt)), next: null };
      }
      if (action === "exam-paper-list") {
        return { entries: [{ id: "sample-hiring-exam", title: "Audit entry assessment", opensAt: new Date(Date.now() + 3600000).toISOString(),
          closesAt: new Date(Date.now() + 7200000).toISOString() }], next: null };
      }
      const applicant = sampleApplicants.find(({ id }) => id === values.id);
      return { ...applicant, canReviewOffer: applicant.offer?.status === "pending",
        canEvaluate: ["interview", "interviewed"].includes(applicant.stage) && Date.parse(applicant.interviewAt) <= Date.now(),
        canInviteExam: ["shortlisted", "interview", "interviewed"].includes(applicant.stage),
        canOnboard: applicant.stage === "accepted" && !applicant.onboarding,
        canProposeOffer: applicant.stage === "interviewed" && applicant.recommendation === "advance" };
    }

    function read(action, values = {}) {
      return request ? request({ action, values: { entityId: company.id, ...values } }) : sample(action, values);
    }

    async function change(action, values) {
      if (save) return save(action, { company: company.name, ...values });
      if (action === "exam-invite") {
        const row = sampleApplicants.find(({ id }) => id === values.applicationId);
        if (row.exams?.length) throw Error("This exam is already linked to the application.");
        row.exams = [{ title: "Audit entry assessment", roll: values.roll, status: "Invited" }];
        return { demoInvitation: true };
      }
      if (action === "application-onboard") {
        if (!values.code.trim()) throw Error("Enter an employee ID.");
        const row = sampleApplicants.find(({ id }) => id === values.id);
        row.onboarding = { code: values.code.trim(), createdAt: new Date().toISOString() };
        return;
      }
      if (action.startsWith("application-")) {
        const row = sampleApplicants.find(({ id }) => id === values.id);
        const at = new Date().toISOString();
        if (action === "application-shortlist") row.stage = "shortlisted";
        else if (action === "application-interview") {
          const starts = TickyRoomTime.parseLocal(values.starts);
          if (!starts || starts <= Date.now() || !values.location.trim()) throw Error("Enter a future time and location.");
          Object.assign(row, { stage: "interview", interviewAt: new Date(starts).toISOString(), interviewLocation: values.location.trim(),
            interviewResponse: null });
        } else if (action === "application-evaluate") Object.assign(row, { stage: "interviewed", recommendation: values.recommendation });
        else if (action === "application-reject") row.stage = "rejected";
        else if (action === "application-offer-propose") {
          const reply = TickyRoomTime.parseLocal(values.replyBy);
          const start = TickyRoomTime.dayWindow(values.startOn);
          if (!reply || reply <= Date.now() || !start || reply >= Date.parse(start[0]) || !values.terms.trim()) throw Error("Enter terms and valid offer dates.");
          row.offer = { version: (row.offer?.version || 0) + 1, status: "pending", startOn: values.startOn,
            replyBy: new Date(reply).toISOString(), terms: values.terms.trim() };
          row.stage = "offer-review";
        } else if (action === "application-offer-approve") row.offer.status = "approved";
        else if (action === "application-offer-return") Object.assign(row, { stage: "interviewed", offer: { ...row.offer, status: "returned" } });
        else Object.assign(row, { stage: "offered", offer: { ...row.offer, status: "offered" } });
        row.history.unshift({ actor: "Sample HR", action, note: values.note, at });
        return;
      }
      if (action === "job-propose") {
        const site = company.sites.find(({ id }) => id === values.siteId);
        if (!site || !values.title.trim() || !values.description.trim() || !values.department.trim() ||
            !Number.isInteger(values.headcount) || values.headcount < 1 || values.headcount > 1000) throw Error("Complete the requisition fields.");
        sampleJobs.unshift({ ...values, company: company.name, site: site.name, id: crypto.randomUUID(), status: "pending", canReview: true });
      } else {
        const row = sampleJobs.find(({ id }) => id === values.id);
        if (action === "job-publish") {
          const deadline = TickyRoomTime.parseLocal(values.deadline);
          if (!deadline || deadline <= Date.now()) throw Error("Choose a future application deadline.");
          Object.assign(row, { status: "posted", deadlineAt: new Date(deadline).toISOString() });
        } else {
          if (action === "job-decline" && !values.note.trim()) throw Error("Enter a reason for declining the requisition.");
          Object.assign(row, { status: { "job-approve": "approved", "job-decline": "declined", "job-close": "closed" }[action],
            canReview: false, reviewNote: values.note || row.reviewNote });
        }
      }
    }

    function pagination(cursor, next) {
      return cursor || next ? box("actions", cursor ? btn("First page", () => load()) : null,
        next ? btn("Next page", () => load(next)) : null) : null;
    }

    function interviews({ entries, next }, cursor) {
      const date = (value) => {
        const input = el("input");
        input.type = "date";
        input.required = true;
        input.value = value;
        return input;
      };
      const start = date(state.interviewDates.from);
      const end = date(state.interviewDates.through);
      const notice = el("output");
      notice.setAttribute("role", "status");
      const filters = el("form", el("label", "From (Dhaka)", start), el("label", "Through (Dhaka)", end),
        el("button", "Show interviews"), notice);
      filters.className = "audit-filters";
      filters.onsubmit = (event) => {
        event.preventDefault();
        if (!TickyRoomTime.dayRange(start.value, end.value, 31)) {
          notice.textContent = "Choose up to 31 consecutive Dhaka calendar days.";
          return;
        }
        state.interviewDates = { from: start.value, through: end.value };
        load();
      };
      const rows = entries.map((row) => box("room-card", box("line", el("h3", row.applicant), el("strong", interviewReply(row.interviewResponse))),
        el("p", [row.title, dateLabel(row.interviewAt), row.interviewLocation].join(" · ")),
        btn("Open application", () => move("applicant", { applicantId: row.id, fromAgenda: true }))));
      output.replaceChildren(el("article", el("h2", "Interview agenda"), filters,
        rows.length ? el("div", ...rows) : el("p", "No scheduled interviews in this date range."), pagination(cursor, next)));
    }

    function jobs({ entries, next }, cursor) {
      const status = select([["", "All statuses"], ...Object.entries(jobStages)], state.jobStatus || "");
      status.onchange = () => { state.jobStatus = status.value || undefined; load(); };
      const add = operator && company.sites.length ? btn("Propose opening", () => modal("Propose opening", [
        ["title", "Job title"], ["department", "Department"], ["siteId", "Site", company.sites.map(({ id, name }) => [id, name])],
        ["headcount", "Number of openings", "number", 1], ["description", "Public job description", "textarea"],
      ], async (values) => { await change("job-propose", values); state.jobStatus = "pending"; })) : null;
      const cards = entries.map((job) => {
        const decision = (action, name, fields = []) => btn(name, () => modal(name, fields,
          (values) => change(action, { ...values, id: job.id }), job.title));
        const controls = [];
        if (review && job.canReview) controls.push(decision("job-approve", "Approve opening"),
          decision("job-decline", "Decline opening", [["note", "Review note", "textarea"]]));
        if (operator && job.status === "approved") controls.push(decision("job-publish", "Publish opening", [
          ["deadline", "Application deadline (Dhaka)", "datetime-local", TickyRoomTime.localInput(Date.now() + 7 * 86400000)],
        ]));
        if (operator && job.status === "posted") controls.push(decision("job-close", "Close opening"));
        if (["posted", "closed"].includes(job.status)) controls.push(btn("View applications", () => move("applications", { jobId: job.id })));
        const elapsed = job.status === "posted" && Date.parse(job.deadlineAt) <= Date.now();
        return box("room-card", box("line", el("h3", job.title), el("strong", elapsed ? "Deadline passed" : jobStages[job.status])),
          el("p", [job.department, job.site, job.headcount + " openings"].join(" · ")), box("notice-copy", job.description),
          job.deadlineAt ? el("p", "Application deadline · " + dateLabel(job.deadlineAt)) : null,
          job.reviewNote ? el("p", "Review note · " + job.reviewNote) : null, box("actions", controls));
      });
      output.replaceChildren(el("article", box("line", el("h2", "Openings"), add), el("label", "Opening status", status),
        entries.length ? el("div", ...cards) : el("p", "No requisitions match."), pagination(cursor, next)));
    }

    function applications({ job, entries, next }, cursor) {
      const stage = select([["", "All stages"], ...Object.entries(applicantStages)], state.stage || "");
      stage.onchange = () => { state.stage = stage.value || undefined; load(); };
      const cards = entries.map((row) => box("room-card", box("line", el("h3", row.applicant), el("strong", applicantStages[row.stage])),
        el("p", "Submitted " + dateLabel(row.submittedAt)),
        btn("Open application", () => move("applicant", { jobId: job.id, applicantId: row.id }))));
      output.replaceChildren(el("article", box("line", el("h2", job.title), btn("Back to openings", () => move("jobs"))),
        el("label", "Application stage", stage), cards.length ? el("div", ...cards) : el("p", "No applications match."), pagination(cursor, next)));
    }

    function applicant(record) {
      const handoffStatus = el("output");
      handoffStatus.setAttribute("role", "status");
      const command = (action, title, fields = []) => btn(title, () => modal(title, fields,
        (values) => change(action, { ...values, id: record.id, version: record.offer?.version }), record.applicant));
      const note = [["note", "Reason", "textarea"]];
      const controls = [];
      if (operator && record.canInviteExam) controls.push(btn("Assign exam", async (event) => {
        const control = event.currentTarget;
        control.disabled = true;
        try {
          const data = await read("exam-paper-list");
          if (!handoffStatus.isConnected) return;
          const papers = data.entries.filter(({ closesAt }) => Date.parse(closesAt) > Date.now());
          if (!papers.length) {
            handoffStatus.textContent = "Schedule an upcoming paper in Exam Studio first.";
            return;
          }
          modal("Assign exam", [
            ["paperId", "Scheduled paper", papers.map(({ id, title }) => [id, title])], ["roll", "Candidate roll"],
          ], async (values) => {
            const result = await change("exam-invite", { ...values, applicationId: record.id });
            state.examCode = result?.invitationCode;
            state.demoExam = result?.demoInvitation;
          }, record.applicant);
        } catch (error) {
          if (handoffStatus.isConnected) handoffStatus.textContent = error.message;
        } finally {
          control.disabled = false;
        }
      }));
      if (operator && record.canOnboard) controls.push(btn("Start onboarding", () => modal("Start onboarding", [
        ["company", "Company", [[company.name, company.name]], company.name],
        ["code", "Employee ID"], ["unit", "Workforce", ["Factory", "Retail", "Field", "Corporate"], "Corporate"],
        ["site", "Site / outlet", company.sites.map(({ name }) => name)],
        ["department", "Department", (company.sites[0]?.departments || []).map(({ name }) => name)],
        ["salary", "Monthly base · BDT", "number"], ["rate", "Overtime rate per hour · BDT", "number", 0],
        ["allowance", "Annual leave days", "number"],
      ], (values) => change("application-onboard", { ...values, id: record.id }),
      record.applicant + " · " + record.title + (record.offer?.startOn ? " · Start " + record.offer.startOn : ""))));
      if (operator && record.stage === "received") controls.push(command("application-shortlist", "Shortlist", note));
      if (operator && ["shortlisted", "interview"].includes(record.stage)) controls.push(command("application-interview",
        record.stage === "interview" ? "Reschedule interview" : "Schedule interview", [
        ["starts", "Interview time (Dhaka)", "datetime-local", TickyRoomTime.localInput(Math.max(Date.parse(record.interviewAt) || 0, Date.now() + 3600000))],
        ["location", "Interview location", "text", record.interviewLocation || ""],
      ]));
      if (operator && record.canEvaluate) controls.push(command("application-evaluate", "Record evaluation", [
        ["recommendation", "Recommendation", [["advance", "Advance"], ["hold", "Hold"], ["decline", "Decline"]]],
        ["note", "Interview evidence", "textarea"],
      ]));
      if (operator && ["received", "shortlisted", "interview", "interviewed"].includes(record.stage)) {
        controls.push(command("application-reject", "Close application", note));
      }
      if (operator && record.canProposeOffer) controls.push(command("application-offer-propose", "Propose offer", [
        ["startOn", "Proposed start date", "date", TickyRoomTime.localInput(Date.now() + 14 * 86400000).slice(0, 10)],
        ["replyBy", "Reply by (Dhaka)", "datetime-local", TickyRoomTime.localInput(Date.now() + 7 * 86400000)],
        ["terms", "Offer terms", "textarea"],
      ]));
      if (review && record.canReviewOffer) controls.push(command("application-offer-approve", "Approve offer"),
        command("application-offer-return", "Return offer", note));
      if (operator && record.stage === "offer-review" && record.offer?.status === "approved" && !record.offer.expired) {
        controls.push(command("application-offer-publish", "Release offer"));
      }
      const interview = record.interviewAt ? el("div", el("p", "Interview · " + dateLabel(record.interviewAt) + " · " + record.interviewLocation),
        record.stage === "interview" ? el("p", interviewReply(record.interviewResponse)) : null) : null;
      const offer = record.offer ? box("room-card", el("h3", "Offer version " + record.offer.version),
        el("p", "Start " + record.offer.startOn + " · Reply by " + dateLabel(record.offer.replyBy) + " · " + (record.offer.expired ? "Expired" : record.offer.status)),
        box("notice-copy", record.offer.terms)) : null;
      const history = record.history?.length ? el("details", el("summary", "Application history"), el("ul", ...record.history.map((event) =>
        el("li", events[event.action], " · " + event.actor + " · " + dateLabel(event.at), event.note ? el("p", event.note) : null)))) : null;
      const exams = record.exams?.length ? el("div", el("h3", "Assessments"), el("ul", ...record.exams.map((entry) =>
        el("li", [entry.title, entry.roll, entry.status, entry.score === undefined ? null : entry.score + " of " + entry.maxPoints + " points"]
          .filter(Boolean).join(" · "))))) : null;
      const code = state.examCode || state.demoExam ? el("div", el("h3", "Exam invitation"),
        state.examCode ? el("p", "Copy the invitation before leaving this screen.", el("br"), el("code", state.examCode))
          : el("p", "Sample assignment. Use Try sample exam in the candidate portal."),
        btn("Hide exam code", () => { state.examCode = undefined; state.demoExam = false; load(); })) : null;
      output.replaceChildren(el("article", box("line", el("h2", record.applicant),
        state.fromAgenda ? btn("Back to interview agenda", () => move("interviews")) :
          btn("Back to applications", () => move("applications", { jobId: record.jobId }))),
      el("p", [record.title, applicantStages[record.stage], dateLabel(record.submittedAt)].join(" · ")),
      record.email ? el("p", record.email) : null, interview, box("actions", controls), el("h3", "Application statement"),
      box("notice-copy", record.statement || "No statement supplied."), offer, exams, code, handoffStatus,
      record.onboarding ? el("p", "Onboarding employee · " + record.onboarding.code) : null, history));
    }

    async function load(cursor) {
      const batch = ++generation;
      const screen = state.page || "jobs";
      output.replaceChildren(el("p", "Loading hiring records…"));
      try {
        if (screen === "interviews") {
          state.interviewDates ||= { from: TickyRoomTime.localInput(Date.now()).slice(0, 10),
            through: TickyRoomTime.localInput(Date.now() + 6 * 86400000).slice(0, 10) };
          const data = await read("hiring-interviews", { ...state.interviewDates, cursor });
          if (output.isConnected && batch === generation) interviews(data, cursor);
        } else if (screen === "applications") {
          const data = await read("hiring-applications", { jobId: state.jobId, stage: state.stage, cursor });
          if (output.isConnected && batch === generation) applications(data, cursor);
        } else if (screen === "applicant") {
          const data = await read("hiring-applicant", { id: state.applicantId });
          if (output.isConnected && batch === generation) applicant(data);
        } else {
          const data = await read("hiring-list", { status: state.jobStatus, cursor });
          if (output.isConnected && batch === generation) jobs(data, cursor);
        }
      } catch (error) {
        if (output.isConnected && batch === generation) output.replaceChildren(el("div", el("p", error.message),
          screen !== "jobs" ? btn("Back to openings", () => move("jobs")) : null));
      }
    }
    pick.onchange = () => {
      state = { companyId: pick.value };
      generation++;
      nav.remove();
      output.remove();
      show({ view, el, box, btn, select, modal, role, entities, tenant, request, save });
    };
    load();
  }

  return { show, clear };
})();
