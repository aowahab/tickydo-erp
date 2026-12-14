"use strict";

const TickyHiring = (() => {
  const jobStages = { pending: "Awaiting review", approved: "Approved", declined: "Declined", posted: "Posted", closed: "Closed" };
  const applicantStages = { received: "Received", shortlisted: "Shortlisted", interview: "Interview scheduled", interviewed: "Interviewed",
    "offer-review": "Offer review", offered: "Offered", accepted: "Accepted", declined: "Declined", rejected: "Rejected", withdrawn: "Withdrawn" };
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
    const nav = box("actions", el("label", "Hiring company", pick), careers);
    output.before(nav);
    let generation = 0;

    function move(page, fields = {}) {
      state = { companyId: company.id, page, jobStatus: state.jobStatus, ...fields };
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
      return sampleApplicants.find(({ id }) => id === values.id);
    }

    function read(action, values = {}) {
      return request ? request({ action, values: { entityId: company.id, ...values } }) : sample(action, values);
    }

    async function change(action, values) {
      if (save) return save(action, { company: company.name, ...values });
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
      output.replaceChildren(el("article", box("line", el("h2", record.applicant),
        btn("Back to applications", () => move("applications", { jobId: record.jobId }))),
      el("p", [record.title, applicantStages[record.stage], dateLabel(record.submittedAt)].join(" · ")),
      record.email ? el("p", record.email) : null, el("h3", "Application statement"),
      box("notice-copy", record.statement || "No statement supplied.")));
    }

    async function load(cursor) {
      const batch = ++generation;
      const screen = state.page || "jobs";
      output.replaceChildren(el("p", "Loading hiring records…"));
      try {
        if (screen === "applications") {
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
