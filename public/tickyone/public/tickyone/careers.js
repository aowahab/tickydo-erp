"use strict";

const root = document.querySelector("#careers");
const parameters = new URLSearchParams(location.search);
const tenant = parameters.get("tenant");
const sample = parameters.get("sample") === "1";
const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" });
const labelTime = (stamp) => time.format(new Date(stamp)) + " (Dhaka)";
const labels = { received: "Received", shortlisted: "Shortlisted", interview: "Interview scheduled", interviewed: "Interview reviewed",
  "offer-review": "Under review", offered: "Offer available", accepted: "Offer accepted", declined: "Offer declined", rejected: "Application closed", withdrawn: "Withdrawn" };
const sampleApplications = new Map();
const samples = [{
  tenant: "sample", entityId: "delta", id: "sample-job", title: "Operations trainee", department: "Operations", site: "Gazipur",
  company: "Delta Foods · Fictional", deadlineAt: new Date(Date.now() + 7 * 86400000).toISOString(),
  description: "Support a small operations team with reconciliation, reporting, and site coordination. Use the application statement to tell us about one project you worked on.",
}];

const el = (tag, ...children) => {
  const node = document.createElement(tag);
  node.append(...children.filter((value) => value != null));
  return node;
};

function button(label, fn, primary = false) {
  const control = el("button", label);
  control.type = "button";
  control.onclick = fn;
  if (primary) control.className = "primary";
  return control;
}

function actions(...items) {
  const node = el("div", ...items);
  node.className = "actions";
  return node;
}

function screen(title, ...content) {
  const heading = el("h1", title);
  heading.tabIndex = -1;
  root.replaceChildren(el("article", heading, ...content));
  heading.focus();
}

function textInput(name, max, type = "text", required = true) {
  const input = el("input");
  input.name = name;
  input.type = type;
  input.maxLength = max;
  input.required = required;
  return input;
}

async function request(action, values, code) {
  if (sample) {
    if (action === "list") return { jobs: samples, next: null };
    if (action === "apply") {
      if (!sampleApplications.has(values.tracking)) sampleApplications.set(values.tracking, {
        title: samples[0].title, company: samples[0].company, stage: "received", submittedAt: new Date().toISOString(), canWithdraw: true,
      });
      return { received: true };
    }
    const tracked = sampleApplications.get(code);
    if (!tracked) throw Error("Tracking access denied.");
    if (action === "withdraw") Object.assign(tracked, { stage: "withdrawn", canWithdraw: false, interviewAt: null });
    if (action === "interview-answer") tracked.interviewResponse = values.choice;
    return tracked;
  }
  const response = await fetch("/api/tickyone", {
    method: "POST", cache: "no-store", headers: { "content-type": "application/json",
      ...(code ? { authorization: "Bearer " + code } : {}) },
    body: JSON.stringify({ action: "careers-" + action, values }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(result.error || "Careers is temporarily unavailable.");
  return result;
}

function trackingCode() {
  return "app_" + Array.from(crypto.getRandomValues(new Uint8Array(32)), (value) => value.toString(16).padStart(2, "0")).join("");
}

async function openings(cursor) {
  const result = el("div", el("p", "Loading openings…"));
  const practice = sample ? button("Try sample interview", () => {
    const code = trackingCode();
    sampleApplications.set(code, { title: samples[0].title, company: samples[0].company, stage: "interview", canWithdraw: true,
      submittedAt: new Date().toISOString(), interviewAt: new Date(Date.now() + 86400000).toISOString(),
      interviewLocation: "Sample reception", interviewVersion: 1, canRespondToInterview: true });
    track(code, true);
  }) : null;
  screen("Open positions", actions(button("Track application", () => track()), practice), result);
  try {
    if (!sample && !tenant) {
      const demo = el("a", "Try sample careers");
      demo.href = "careers.html?sample=1";
      result.replaceChildren(el("p", "Open a company careers link to see its positions."), demo);
      return;
    }
    const data = await request("list", { tenant, cursor });
    if (!result.isConnected) return;
    const cards = data.jobs.map((job) => el("article", el("h2", job.title),
      el("p", [job.company, job.department, job.site].join(" · ")),
      el("p", "Apply by " + labelTime(job.deadlineAt)),
      actions(button("View and apply", () => application(job), true))));
    result.replaceChildren(el("div", cards.length ? el("div", ...cards) : el("p", "No open positions."),
      cursor || data.next ? actions(cursor ? button("First openings", () => openings()) : null,
        data.next ? button("More openings", () => openings(data.next)) : null) : null));
  } catch (error) {
    if (result.isConnected) result.replaceChildren(el("p", error.message));
  }
}

function application(job) {
  const name = textInput("applicant", 120);
  name.autocomplete = "name";
  const email = textInput("email", 254, "email");
  email.autocomplete = "email";
  const statement = el("textarea");
  statement.name = "statement";
  statement.maxLength = 2000;
  const submit = el("button", "Submit application");
  submit.className = "primary";
  const result = el("output");
  result.setAttribute("role", "status");
  const form = el("form", el("label", "Full name", name), el("label", "Email", email),
    el("label", "Application statement (optional)", statement), actions(submit, button("Back to openings", () => openings())), result);
  const tracking = trackingCode();
  form.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    result.textContent = "Submitting your application…";
    try {
      await request("apply", { tenant, entityId: job.entityId, jobId: job.id, tracking, applicant: name.value,
        email: email.value, statement: statement.value });
      if (form.isConnected) receipt(tracking);
    } catch (error) {
      result.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
  screen(job.title, el("p", [job.company, job.department, job.site].join(" · ")), el("p", job.description), form);
}

function receipt(code) {
  const message = el("output");
  message.setAttribute("role", "status");
  screen("Application received", el("p", "Save this private tracking code to check your application later."),
    el("p", el("code", code)), actions(button("Copy tracking code", async () => {
      try {
        await navigator.clipboard.writeText(code);
        message.textContent = "Tracking code copied.";
      } catch {
        message.textContent = "Select the tracking code above to copy it.";
      }
    }), button("Track application", () => track(code), true)), message);
}

function track(existing = "", openImmediately = false) {
  const code = textInput("code", 68, "password");
  code.autocomplete = "off";
  code.value = existing;
  const submit = el("button", "Check application");
  submit.className = "primary";
  const result = el("div");
  result.setAttribute("role", "status");
  const form = el("form", el("label", "Private tracking code", code), actions(submit, button("Back to openings", () => openings())));
  async function showStatus(tracking) {
    submit.disabled = true;
    result.replaceChildren(el("p", "Checking application…"));
    try {
      const data = await request("status", undefined, tracking);
      if (!result.isConnected) return;
      const error = el("output");
      error.setAttribute("role", "status");
      const act = (action, caption, values) => button(caption, async () => {
        if (!window.confirm(caption + "?")) return;
        const controls = [submit, ...result.querySelectorAll("button")];
        controls.forEach((control) => { control.disabled = true; });
        try {
          await request(action, values, tracking);
          if (result.isConnected) await showStatus(tracking);
        } catch (failure) {
          error.textContent = failure.message;
        } finally {
          controls.forEach((control) => { control.disabled = false; });
        }
      });
      const responses = { confirmed: "Interview confirmed", reschedule: "New time requested" };
      const interview = data.interviewAt ? el("div",
        el("p", "Interview · " + labelTime(data.interviewAt) + " · " + data.interviewLocation),
        data.interviewResponse ? el("p", responses[data.interviewResponse]) : null,
        data.canRespondToInterview ? actions(
          data.interviewResponse !== "confirmed" ? act("interview-answer", "Confirm interview",
            { version: data.interviewVersion, choice: "confirmed" }) : null,
          data.interviewResponse !== "reschedule" ? act("interview-answer", "Request a new time",
            { version: data.interviewVersion, choice: "reschedule" }) : null) : null) : null;
      const offer = data.offer ? el("div", el("h3", "Offer version " + data.offer.version),
        el("p", "Proposed start " + data.offer.startOn + " · Reply by " + labelTime(data.offer.replyBy)),
        el("p", data.offer.terms), data.stage === "offered" && !data.offer.canRespond ? el("p", "The reply deadline has passed.") : null,
        data.offer.canRespond ? actions(
          act("offer-answer", "Accept offer", { version: data.offer.version, choice: "accept" }),
          act("offer-answer", "Decline offer", { version: data.offer.version, choice: "decline" })) : null) : null;
      const exams = data.exams?.length ? el("div", el("h3", "Assessments"), el("ul", ...data.exams.map((entry) =>
        el("li", [entry.title, "Roll " + entry.roll, entry.status,
          entry.score === undefined ? null : entry.score + " of " + entry.maxPoints + " points"].filter(Boolean).join(" · ")))),
        el("p", "Use the invitation code provided by the exam team.")) : null;
      result.replaceChildren(el("div", el("h2", data.title), el("p", data.company),
        el("strong", labels[data.stage]), el("p", "Submitted " + labelTime(data.submittedAt)), interview, offer, exams,
        data.canWithdraw ? actions(act("withdraw", "Withdraw application")) : null, error));
    } catch (error) {
      if (result.isConnected) result.replaceChildren(el("p", error.message));
    } finally {
      submit.disabled = false;
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    showStatus(code.value.trim());
  };
  screen("Track application", form, result);
  if (openImmediately) showStatus(existing);
}

openings();
