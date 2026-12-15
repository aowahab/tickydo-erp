"use strict";

const root = document.querySelector("#exam");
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
function heading(title) {
  const node = el("h1", title);
  node.tabIndex = -1;
  return node;
}
const dhaka = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" });
const timeLabel = (value) => dhaka.format(new Date(value)) + " (Dhaka)";
let code = "";
let sample;
let screen = 0;
let autosave;
let timer;
let integrityCleanup = () => {};
const iso = (now) => new Date(now).toISOString();

function sampleExam() {
  const now = Date.now();
  return {
    title: "Sample entry assessment", company: "Delta Foods · Fictional", roll: "DEMO-01", minutes: 10,
    opensAt: iso(now - 60000), closesAt: iso(now + 3600000), state: "ready", revision: 0,
    questions: [
      { id: "sample-mcq", kind: "mcq", points: 4, prompt: "Which document usually provides detail supporting an account balance?",
        choices: ["A photo of the office", "A supporting ledger", "A blank cover page"], answer: null },
      { id: "sample-written", kind: "written", points: 6, prompt: "Describe how you would investigate a difference between two totals.", answer: null },
    ],
  };
}

async function request(action, values) {
  if (sample) {
    const now = Date.now();
    if (action === "start" && sample.state === "ready") {
      sample.state = "working";
      sample.deadlineAt = iso(now + 10 * 60000);
    }
    if (sample.state === "working" && Date.parse(sample.deadlineAt) <= now) {
      Object.assign(sample, { state: "submitted", submittedAt: sample.deadlineAt, submittedByTimer: true });
    }
    if (sample.state === "working" && ["save", "submit"].includes(action)) {
      for (const { id, answer } of values.edits) sample.questions.find((item) => item.id === id).answer = answer;
      sample.revision++;
      if (action === "submit") Object.assign(sample, { state: "submitted", submittedAt: iso(now), saved: true });
    }
    return { ...structuredClone(sample), serverNow: iso(now) };
  }
  const response = await fetch("/api/tickyone", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + code },
    body: JSON.stringify({ action: "exam-candidate-" + action, values }), cache: "no-store",
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || "The exam service is temporarily unavailable.");
    error.status = response.status;
    throw error;
  }
  return result;
}

function showLogin() {
  integrityCleanup();
  screen++;
  clearTimeout(autosave);
  clearInterval(timer);
  code = "";
  sample = undefined;
  const title = heading("Open your exam");
  const input = el("input");
  input.type = "password";
  input.autocomplete = "off";
  input.maxLength = 69;
  input.required = true;
  const status = el("output");
  status.setAttribute("role", "status");
  const enter = el("button", "Open exam");
  enter.className = "primary";
  const actions = el("div", enter);
  actions.className = "actions";
  const form = el("form", el("label", "Invitation code", input), actions, status);
  form.onsubmit = async (event) => {
    event.preventDefault();
    code = input.value.trim();
    enter.disabled = true;
    status.textContent = "Checking invitation…";
    try {
      const state = await request("status");
      input.value = "";
      show(state);
    } catch (error) {
      status.textContent = error.message;
      code = "";
    } finally {
      enter.disabled = false;
    }
  };
  const demo = button("Try sample exam", () => {
    sample = sampleExam();
    request("status").then(show);
  });
  root.replaceChildren(el("article", title, form), el("article", el("h2", "Practice with sample data"), demo));
}

function show(state) {
  integrityCleanup();
  const generation = ++screen;
  clearTimeout(autosave);
  clearInterval(timer);
  const title = heading(state.title);
  const meta = el("p", state.company + " · Roll " + state.roll);
  meta.className = "meta";
  const section = el("article", title, meta);
  root.replaceChildren(section);
  if (state.state === "working") {
    working(section, state, generation);
  } else {
    const status = el("output");
    status.setAttribute("role", "status");
    async function open(action, control) {
      control.disabled = true;
      try {
        const result = await request(action);
        if (generation === screen) show(result);
      } catch (error) {
        if (generation === screen) status.textContent = error.message;
      } finally {
        control.disabled = false;
      }
    }
    if (state.state === "submitted") {
      section.append(el("h2", "Submission received"), el("p", timeLabel(state.submittedAt)));
      if (state.submittedByTimer) section.append(el("p", "The time limit was reached. Your last saved answers were submitted."));
      if (state.result) {
        section.append(el("h2", "Result"), el("p", state.result.score + " of " + state.result.maxPoints + " points"));
        section.append(state.appeal ? appealReceipt(state.appeal) : appealForm(generation));
      } else if (!sample) section.append(el("p", "Your result will appear when the exam team releases it."));
    } else if (state.state === "waiting") {
      section.append(el("p", "Opens " + timeLabel(state.opensAt)));
    } else if (state.state === "closed") section.append(el("p", "The exam window has closed."));
    else section.append(el("p", state.minutes + " minutes · Closes " + timeLabel(state.closesAt)),
      el("p", "The timer starts when you begin. Answers save while you work."));
    const next = state.state === "ready" ? "start" : "status";
    const control = button(next === "start" ? "Start exam" : "Check status", () => open(next, control), true);
    const actions = el("div", control, button("Return to invitation", showLogin));
    actions.className = "actions";
    section.append(actions, status);
  }
  title.focus();
}

function appealReceipt(appeal) {
  const labels = { pending: "Review request received", upheld: "Result upheld", adjusted: "Result adjusted" };
  return el("section", el("h3", labels[appeal.status]), el("p", appeal.reason), appeal.note ? el("p", appeal.note) : null);
}

function appealForm(generation) {
  const reason = el("textarea");
  reason.required = true;
  reason.maxLength = 2000;
  const submit = el("button", "Submit appeal");
  const status = el("output");
  status.setAttribute("role", "status");
  const form = el("form", el("label", "Appeal reason", reason), submit, status);
  form.hidden = true;
  const open = button("Request result review", () => {
    open.hidden = true;
    form.hidden = false;
    reason.focus();
  });
  form.onsubmit = async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const result = await request("appeal", { reason: reason.value });
      if (generation === screen) show(result);
    } catch (error) {
      if (generation === screen) status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  };
  return el("section", open, form);
}

function working(section, state, generation) {
  if (!sample) {
    const notice = el("p", "Exam integrity: leaving this tab or exiting optional fullscreen may be logged for human review. These events do not automatically affect your score.");
    const fullscreen = button("Enter fullscreen (optional)", async () => {
      try { await document.documentElement.requestFullscreen(); }
      catch { notice.textContent = "Fullscreen unavailable. You may continue the exam; tab visibility changes may be logged."; }
    });
    if (!document.fullscreenEnabled) fullscreen.hidden = true;
    section.append(notice, fullscreen);
    let wasFullscreen = Boolean(document.fullscreenElement);
    const last = new Map();
    function report(eventType) {
      if (screen !== generation || sample || !code || !globalThis.crypto?.randomUUID) return;
      const now = performance.now();
      if (now - (last.get(eventType) ?? -Infinity) < 2000) return;
      last.set(eventType, now);
      request("integrity", { eventType, eventId: crypto.randomUUID() }).catch(() => {});
    }
    function visibility() { if (document.hidden) report("visibility-hidden"); }
    function fullscreenChange() {
      const active = Boolean(document.fullscreenElement);
      if (wasFullscreen && !active) report("fullscreen-exit");
      wasFullscreen = active;
    }
    document.addEventListener("visibilitychange", visibility);
    document.addEventListener("fullscreenchange", fullscreenChange);
    integrityCleanup = () => {
      document.removeEventListener("visibilitychange", visibility);
      document.removeEventListener("fullscreenchange", fullscreenChange);
      integrityCleanup = () => {};
    };
  }
  const draft = new Map();
  const expires = performance.now() + Math.max(0, Date.parse(state.deadlineAt) - Date.parse(state.serverNow));
  const time = el("p");
  time.className = "timer";
  const status = el("output", "Answers saved.");
  status.setAttribute("role", "status");
  const form = el("form");
  const submit = button("Submit exam", () => {
    if (window.confirm("Submit your exam now?")) flush("submit");
  }, true);
  const save = button("Save answers", () => flush("save"));
  const reload = button("Reload saved answers", async () => {
    if (draft.size && !window.confirm("Load the saved version? Unsaved changes in this tab will be cleared.")) return;
    try {
      const result = await request("status");
      if (screen === generation) show(result);
    } catch (error) {
      status.textContent = error.message;
    }
  });
  reload.hidden = true;
  const bar = el("div", save, submit, reload);
  bar.className = "actions";
  let busy = false;
  let blocked = false;

  function edit(id, answer) {
    draft.set(id, answer);
    status.textContent = "Changes waiting to save…";
    if (blocked) return;
    clearTimeout(autosave);
    autosave = setTimeout(() => flush("save"), 650);
  }

  for (const [index, question] of state.questions.entries()) {
    const field = el("fieldset", el("legend", "Question " + (index + 1) + " · " + question.points + " points"), el("p", question.prompt));
    if (question.kind === "mcq") {
      for (const [option, label] of question.choices.entries()) {
        const select = el("input");
        select.type = "radio";
        select.name = question.id;
        select.checked = question.answer === option;
        select.onchange = () => edit(question.id, option);
        const row = el("label", select, label);
        row.className = "option";
        field.append(row);
      }
      field.append(button("Clear selection", () => {
        field.querySelectorAll("input").forEach((item) => { item.checked = false; });
        edit(question.id, null);
      }));
    } else {
      const answer = el("textarea");
      answer.maxLength = 4000;
      answer.value = question.answer || "";
      answer.oninput = () => edit(question.id, answer.value);
      field.append(el("label", "Your answer", answer));
    }
    form.append(field);
  }
  form.onsubmit = (event) => event.preventDefault();
  section.append(time);
  root.append(form, el("article", status, bar));

  async function flush(action) {
    if (busy || blocked || screen !== generation || (action === "save" && !draft.size)) return;
    clearTimeout(autosave);
    busy = true;
    submit.disabled = save.disabled = true;
    if (action === "submit") form.querySelectorAll("fieldset").forEach((field) => { field.disabled = true; });
    const edits = [...draft].map(([id, answer]) => ({ id, answer }));
    status.textContent = action === "submit" ? "Submitting exam…" : "Saving answers…";
    let failed = false;
    try {
      const result = await request(action, { revision: state.revision, edits });
      if (screen !== generation) return;
      if (result.state !== "working") {
        show(result);
        return;
      }
      state.revision = result.revision;
      for (const { id, answer } of edits) if (draft.get(id) === answer) draft.delete(id);
      status.textContent = draft.size ? "Changes waiting to save…" : "Answers saved.";
    } catch (error) {
      failed = true;
      if (screen !== generation) return;
      status.textContent = error.message;
      if ([403, 409].includes(error.status)) {
        blocked = true;
        reload.hidden = false;
      }
    } finally {
      busy = false;
      if (screen === generation) {
        submit.disabled = save.disabled = blocked;
        if (action === "submit" && !blocked) form.querySelectorAll("fieldset").forEach((field) => { field.disabled = false; });
        if (!failed && draft.size && !blocked) autosave = setTimeout(() => flush("save"), 650);
      }
    }
  }

  async function tick() {
    const remaining = Math.max(0, Math.ceil((expires - performance.now()) / 1000));
    time.textContent = "Time left · " + Math.floor(remaining / 60) + ":" + String(remaining % 60).padStart(2, "0");
    if (remaining || busy || screen !== generation) return;
    clearTimeout(autosave);
    clearInterval(timer);
    blocked = true;
    save.disabled = submit.disabled = true;
    form.querySelectorAll("fieldset").forEach((field) => { field.disabled = true; });
    status.textContent = "Time ended. Checking your submission…";
    try {
      const result = await request("status");
      if (screen === generation) show(result);
    } catch (error) {
      if (screen === generation) {
        status.textContent = error.message;
        reload.hidden = false;
      }
    }
  }
  timer = setInterval(tick, 250);
  tick();
}

showLogin();
