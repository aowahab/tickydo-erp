"use strict";

const TickyExamStudio = (() => {
  const questionStatuses = { pending: "Pending review", approved: "Approved", declined: "Declined", retired: "Retired" };
  const sampleQuestions = [
    { id: "sample-exam-mcq", kind: "mcq", category: "Audit", prompt: "Which record supports an account balance?", points: 4,
      choices: ["Supporting ledger", "Cover page", "Team calendar"], correctChoice: 0, status: "approved" },
    { id: "sample-exam-written", kind: "written", category: "Audit",
      prompt: "Explain how to investigate a difference between two totals.", points: 6,
      rubric: "Award points for a reproducible method, evidence and a conclusion.", choices: [], status: "approved" },
    { id: "sample-exam-pending", kind: "written", category: "Communication", prompt: "Write a short request for missing supporting evidence.",
      points: 5, rubric: "Assess clarity, specificity and professional tone.", choices: [], status: "pending", canReview: true },
  ].map((question) => ({ ...question, company: "Delta Foods" }));
  const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" });
  const format = (value) => time.format(new Date(value)) + " Dhaka";
  const opens = new Date(Date.now() - 3600000).toISOString();
  const closes = new Date(Date.now() - 1800000).toISOString();
  const samplePapers = [{ id: "sample-exam-paper", company: "Delta Foods", title: "Audit entry assessment",
    opensAt: opens, closesAt: closes, minutes: 20, questions: 2 }];
  const sampleAttempts = [{ id: "sample-exam-attempt", paperId: "sample-exam-paper", roll: "SAMPLE-01", candidate: "Fictional candidate",
    submittedAt: closes, mcqPoints: 4, maxPoints: 10, written: [
      { id: "sample-exam-written", points: 6, prompt: sampleQuestions[1].prompt, rubric: sampleQuestions[1].rubric,
        answer: "I would compare the source records, document each difference and repeat the reconciliation.", grade: null },
    ] }];
  const sampleGrade = { score: 4, note: "The answer explains how to reconcile the source records." };
  sampleAttempts.push({
    ...sampleAttempts[0], id: "sample-exam-appeal", roll: "SAMPLE-02", candidate: "Fictional candidate two",
    gradedAt: closes, releasedAt: closes, writtenPoints: sampleGrade.score,
    written: sampleAttempts[0].written.map((question) => ({ ...question, grade: sampleGrade })),
    appeal: { status: "pending", reason: "Please review the reconciliation steps in my written answer.", submittedAt: closes },
  });
  const selection = new Map();
  let state = {};

  function clear() {
    state = {};
    selection.clear();
  }

  function show({ view, el, box, btn, modal, select, role, entities, request, save }) {
    const operator = role === "hr" || role === "demo";
    const reviewer = role === "reviewer" || role === "demo";
    const company = entities.find(({ id }) => id === state.companyId) || entities[0];
    const output = el("div");
    view.append(output);
    if (!company) {
      output.append(el("p", "Exam Studio is unavailable for this company."));
      return;
    }
    if (state.companyId !== company.id) {
      if (state.companyId) clear();
      state.companyId = company.id;
    }
    const companyChoice = select(entities.map(({ id, name }) => [id, name]), company.id);
    const filters = box("audit-filters", el("label", "Exam company", companyChoice));
    output.before(filters);
    const portal = el("a", "Candidate portal");
    portal.href = "exam.html";
    portal.target = "_blank";
    portal.rel = "noopener noreferrer";
    const tabs = box("actions", btn("Question bank", () => move("bank")), btn("Exam schedule", () => move("papers")), portal);
    output.before(tabs);
    let generation = 0;

    function read(action, values = {}) {
      return request ? request({ action, values: { entityId: company.id, ...values } }) : sample(action, values);
    }

    function sample(action, values) {
      if (action === "exam-bank-list") return { entries: sampleQuestions.filter((question) =>
        question.company === company.name && (!values.status || question.status === values.status)), next: null };
      if (action === "exam-paper-list") return { entries: samplePapers.filter((paper) => paper.company === company.name), next: null };
      if (action === "exam-roster") return { paper: samplePapers.find(({ id }) => id === values.paperId),
        entries: sampleAttempts.filter(({ paperId, appeal, revokedAt }) => paperId === values.paperId &&
          (!values.appealsOnly || (appeal && !appeal.publishedAt && !revokedAt)))
          .map((attempt) => ({ ...attempt, appealStatus: attempt.appeal?.status, appealPublishedAt: attempt.appeal?.publishedAt })), next: null };
      const attempt = sampleAttempts.find(({ id }) => id === values.id);
      if (!attempt?.submittedAt) throw Error("The exam has not been started.");
      return { ...attempt, title: samplePapers.find(({ id }) => id === attempt.paperId).title,
        canGrade: !attempt.gradedAt && !attempt.releasedAt, canRelease: Boolean(attempt.gradedAt && !attempt.releasedAt),
        canReviewAppeal: !attempt.revokedAt && attempt.appeal?.status === "pending",
        canPublishAppeal: !attempt.revokedAt && Boolean(attempt.appeal?.reviewedAt && !attempt.appeal?.publishedAt) };
    }

    async function change(action, values) {
      if (save) return save(action, { company: company.name, ...values });
      const now = new Date().toISOString();
      if (action === "exam-question-create") {
        if (!values.category.trim() || !values.prompt.trim() || !Number.isInteger(values.points) || values.points < 1 || values.points > 100 ||
            (values.kind === "written" ? !values.rubric.trim() : !values.choices[values.correctChoice])) throw Error("Complete the question and points.");
        sampleQuestions.unshift({ ...values, company: company.name, id: crypto.randomUUID(), status: "pending", canReview: true });
      } else if (action === "exam-paper-schedule") {
        const open = TickyRoomTime.parseLocal(values.opens);
        const close = TickyRoomTime.parseLocal(values.closes);
        if (!open || !close || open <= Date.now() || close - open < values.minutes * 60000 || !Number.isInteger(values.minutes) ||
            values.minutes < 1 || values.minutes > 240 || !values.title.trim()) throw Error("Choose a future window that fits the exam duration.");
        samplePapers.unshift({ company: company.name, title: values.title.trim(), id: crypto.randomUUID(), opensAt: new Date(open).toISOString(),
          closesAt: new Date(close).toISOString(), minutes: values.minutes, questions: values.questions.length });
      } else if (action === "exam-invite") {
        const roll = values.roll.trim().toUpperCase();
        if (!/^[A-Z0-9][A-Z0-9_-]{0,31}$/.test(roll) || !values.candidate.trim()) throw Error("Enter a valid roll and candidate name.");
        if (sampleAttempts.some((attempt) => attempt.paperId === values.paperId && attempt.roll === roll)) throw Error("This roll is already used.");
        sampleAttempts.push({ ...values, roll, id: crypto.randomUUID() });
        return { demoInvitation: true };
      } else if (["exam-appeal-uphold", "exam-appeal-adjust", "exam-appeal-publish"].includes(action)) {
        const attempt = sampleAttempts.find(({ id }) => id === values.id);
        const appeal = attempt.appeal;
        if (action === "exam-appeal-publish") {
          appeal.publishedAt = now;
          if (appeal.revisedGrades) {
            attempt.written = attempt.written.map((item) => ({ ...item, grade: appeal.revisedGrades[item.id] }));
            attempt.writtenPoints = appeal.revisedWrittenPoints;
          }
        } else {
          if (!values.note.trim()) throw Error("Enter the reasoning for the decision.");
          if (action === "exam-appeal-adjust") {
            const grades = attempt.written.map(({ id, points }) => {
              const grade = values.grades[id];
              if (!Number.isInteger(grade.score) || grade.score < 0 || grade.score > points || !grade.note.trim()) {
                throw Error("Use a valid score and write grading evidence.");
              }
              return grade.score;
            });
            if (attempt.written.every(({ grade }, index) => grade.score === grades[index])) throw Error("Change at least one written score.");
            Object.assign(appeal, { revisedGrades: values.grades, revisedWrittenPoints: grades.reduce((total, score) => total + score, 0) });
          }
          Object.assign(appeal, { status: action === "exam-appeal-adjust" ? "adjusted" : "upheld", reviewNote: values.note, reviewedAt: now });
        }
      } else if (["exam-revoke", "exam-grade", "exam-release", "exam-renew-code"].includes(action)) {
        const attempt = sampleAttempts.find(({ id }) => id === values.id);
        if (action === "exam-renew-code") return { demoInvitation: true };
        if (action === "exam-revoke") attempt.revokedAt = now;
        else if (action === "exam-release") attempt.releasedAt = now;
        else {
          let total = 0;
          const graded = attempt.written.map((question) => {
            const grade = values.grades[question.id];
            if (!Number.isInteger(grade.score) || grade.score < 0 || grade.score > question.points || !grade.note.trim()) {
              throw Error("Use a valid score and write grading evidence.");
            }
            total += grade.score;
            return { ...question, grade };
          });
          Object.assign(attempt, { written: graded, writtenPoints: total, gradedAt: now });
        }
      } else {
        const question = sampleQuestions.find(({ id }) => id === values.id);
        if (action === "exam-question-decline" && !values.note.trim()) throw Error("Enter a review note.");
        Object.assign(question, { canReview: false, reviewNote: values.note,
          status: { "exam-question-approve": "approved", "exam-question-decline": "declined", "exam-question-retire": "retired" }[action] });
      }
    }

    function move(tab, extras = {}) {
      state = { companyId: company.id, tab, status: state.status, ...extras };
      load();
    }

    async function load(cursor) {
      const batch = ++generation;
      output.replaceChildren(el("p", "Loading exam records…"));
      try {
        const tab = state.tab || "bank";
        if (tab === "bank") {
          const data = await read("exam-bank-list", { status: state.status, cursor });
          if (output.isConnected && batch === generation) bank(data, cursor);
        } else if (tab === "draft") {
          draftPreview(state.draft);
        } else if (tab === "papers") {
          const data = await read("exam-paper-list", { cursor });
          if (output.isConnected && batch === generation) papers(data, cursor);
        } else if (tab === "roster") {
          const data = await read("exam-roster", { paperId: state.paperId, after: cursor, appealsOnly: Boolean(state.appealsOnly) });
          if (output.isConnected && batch === generation) roster(data, cursor);
        } else {
          const data = await read("exam-review", { id: state.inviteId });
          if (output.isConnected && batch === generation) review(data);
        }
      } catch (error) {
        if (output.isConnected && batch === generation) output.replaceChildren(el("div", el("p", error.message),
          state.paperId ? btn("Back to exam", () => move("roster", { paperId: state.paperId })) : null));
      }
    }

    function newQuestion(kind, draft) {
      const common = [["category", "Category", "text", draft?.category], ["prompt", "Question", "textarea", draft?.prompt],
        ["points", "Points", "number", draft?.points ?? (kind === "mcq" ? 4 : 6)]];
      const fields = kind === "written" ? [...common, ["rubric", "Grading rubric", "textarea", draft?.rubric], ["criteria", "Optional AI criteria (one per line: points | evidence)", "textarea", "", true]] : [
        ...common, ["option1", "Option 1"], ["option2", "Option 2"], ["option3", "Option 3", "text", "", true],
        ["option4", "Option 4", "text", "", true], ["correct", "Correct option number", "number", 1],
      ];
      modal(draft ? "Submit written question for review" : kind === "mcq" ? "New multiple-choice question" : "New written question", fields, async (values) => {
        const { category, prompt, points, rubric, correct } = values;
        if (kind === "mcq" && values.option4.trim() && !values.option3.trim()) throw Error("Fill Option 3 before Option 4.");
        const choices = kind === "mcq" ? [values.option1, values.option2, values.option3, values.option4].filter((value) => value.trim()) : [];
        const structuredRubric = kind === "written" && values.criteria?.trim() ? values.criteria.trim().split(/\r?\n/).map(line => {
          const match = line.match(/^\s*(\d+)\s*\|\s*(.+)$/);
          if (!match) throw Error("Use points | evidence on each criterion line.");
          return {points:Number(match[1]), evidence:match[2]};
        }) : undefined;
        await change("exam-question-create", { kind, category, prompt, points, rubric, structuredRubric, correctChoice: correct - 1, choices });
        state = { companyId: company.id, status: "pending" };
      });
    }

    function startDraft() {
      const fields = [["category", "Topic"], ["language", "Language", ["English", "Bangla"]],
        ["points", "Points", "number", 6]];
      if (request) fields.push(["provider", "Send the topic to the configured AI provider", "checkbox", false]);
      modal("Draft a written question", fields, async ({ category, language, points, provider }) => {
        if (!category.trim() || category.trim().length > 120 || !Number.isSafeInteger(points) || points < 1 || points > 100) {
          throw Error("Enter a topic of up to 120 characters and between 1 and 100 points.");
        }
        const values = { category: category.trim(), language, points };
        const draft = request ? await read("exam-question-draft", { ...values, useProvider: provider === "on" }) :
          { mode: "template", question: examDraftTemplate(values) };
        state = { companyId: company.id, tab: "draft", draft };
      }, "Use a general topic. Review the question and scoring before submitting it.");
    }

    function draftPreview({ mode, question, providerStatus }) {
      const messages = {
        unavailable: "The AI provider is unavailable for this company. A template is ready.",
        quota: "The daily AI allowance has been used. A template is ready.",
        fallback: "The AI provider could not return a valid draft. A template is ready.",
      };
      output.replaceChildren(el("article", box("line", el("h2", mode === "model" ? "AI question draft" : "Question template"),
        btn("Back to question bank", () => move("bank"))),
      providerStatus ? el("p", messages[providerStatus]) : null,
      el("p", question.category + " · " + question.points + " points"), box("notice-copy", question.prompt),
      el("h3", "Grading rubric"), box("notice-copy", question.rubric),
      btn("Edit and submit for review", () => newQuestion("written", question))));
    }

    function pager(cursor, next) {
      return cursor || next ? box("actions", cursor ? btn("First page", () => load()) : null, next ? btn("Next page", () => load(next)) : null) : null;
    }

    function bank({ entries, next }, cursor) {
      const status = select([["", "All statuses"], ...Object.entries(questionStatuses)], state.status || "");
      status.onchange = () => { state.status = status.value || undefined; load(); };
      const chosen = el("span", selection.size + " selected for a paper");
      const clearSelected = btn("Clear selection", () => { selection.clear(); load(cursor); });
      const controls = box("actions", el("label", "Question status", status),
        operator ? btn("New MCQ", () => newQuestion("mcq")) : null,
        operator ? btn("New written question", () => newQuestion("written")) : null,
        operator ? btn("Draft written question", startDraft) : null,
        operator ? chosen : null, operator ? clearSelected : null);
      const rows = entries.map((question) => {
        const options = question.kind === "written" ? el("p", "Rubric · " + question.rubric)
          : el("ol", ...question.choices.map((choice, index) => el("li", choice + (question.correctChoice === index ? " · Correct" : ""))));
        if (question.structuredRubric) options.append(el("p", "AI criteria: " + question.structuredRubric.map(c => c.points + " · " + c.evidence).join("; ")));
        const review = (action, label, note) => btn(label, () => modal(label, note ? [["note", "Review note", "textarea"]] : [],
          (values) => change(action, { id: question.id, ...values }), question.category));
        const pick = operator && question.status === "approved" ? btn(selection.has(question.id) ? "Remove from paper" : "Add to paper", () => {
          if (selection.has(question.id)) selection.delete(question.id);
          else if (selection.size < 40) selection.set(question.id, question.prompt);
          else return;
          load(cursor);
        }) : null;
        return box("room-card", box("line", el("strong", question.category), el("span", questionStatuses[question.status])),
          box("notice-copy", question.prompt), el("p", question.points + " points"), options,
          question.reviewNote ? el("p", "Review note · " + question.reviewNote) : null,
          box("actions", pick, operator && question.status === "approved" ? review("exam-question-retire", "Retire question", false) : null,
            reviewer && question.canReview ? review("exam-question-approve", "Approve question", false) : null,
            reviewer && question.canReview ? review("exam-question-decline", "Decline question", true) : null));
      });
      output.replaceChildren(el("article", el("h2", "Question bank"), controls,
        entries.length ? el("div", ...rows) : el("p", "No questions match."), pager(cursor, next)));
    }

    function schedulePaper() {
      if (!selection.size) {
        move("bank", { status: "approved" });
        return;
      }
      const start = TickyRoomTime.localInput(Date.now() + 3600000);
      const end = TickyRoomTime.localInput(Date.now() + 7200000);
      modal("Schedule paper", [
        ["title", "Exam title"], ["opens", "Opens (Dhaka)", "datetime-local", start], ["closes", "Closes (Dhaka)", "datetime-local", end],
        ["minutes", "Time limit (minutes)", "number", 30],
      ], async (values) => {
        await change("exam-paper-schedule", { ...values, questions: [...selection.keys()] });
        selection.clear();
      }, selection.size + " approved questions in this paper.");
    }

    function papers({ entries, next }, cursor) {
      const action = operator ? btn(selection.size ? "Schedule paper" : "Select questions for a paper", schedulePaper) : null;
      const rows = entries.map((paper) => box("room-card", box("line", el("h3", paper.title),
        btn("Open exam", () => move("roster", { paperId: paper.id }))),
      el("p", format(paper.opensAt) + " to " + format(paper.closesAt)),
      el("p", paper.minutes + " minutes · " + paper.questions + " questions")));
      output.replaceChildren(el("article", box("line", el("h2", "Exam schedule"), action),
        entries.length ? el("div", ...rows) : el("p", "No exams scheduled."), pager(cursor, next)));
    }

    function rememberCode(result) {
      state.code = result?.invitationCode || "";
      state.demoInvitation = Boolean(result?.demoInvitation);
    }

    function roster({ paper, entries, next }, cursor) {
      const invite = operator && Date.parse(paper.closesAt) > Date.now() ? btn("Issue invitation", () => modal("Issue invitation", [
        ["candidate", "Candidate name"], ["roll", "Candidate roll"],
      ], async (values) => rememberCode(await change("exam-invite", { ...values, paperId: paper.id })))) : null;
      const oneTime = state.code || state.demoInvitation ? el("article", el("h3", "New invitation"),
        state.code ? el("p", "Copy the invitation code before leaving this screen.", el("br"), el("code", state.code))
          : el("p", "This is a sample invitation. Use Try sample exam in the candidate portal."),
        btn("Hide code", () => { state.code = ""; state.demoInvitation = false; load(cursor); })) : null;
      const rows = entries.map((row) => {
        const outcome = row.revokedAt ? "Revoked" : row.appealPublishedAt ? "Appeal published"
          : row.appealStatus === "pending" ? "Appeal pending" : row.appealStatus ? "Appeal ready to publish"
          : row.releasedAt ? "Released" : row.gradedAt ? "Graded"
          : row.submittedAt || (row.deadlineAt && Date.parse(row.deadlineAt) <= Date.now()) ? "Ready for review"
            : row.deadlineAt ? "In progress" : "Invited";
        const ready = row.submittedAt || (row.deadlineAt && Date.parse(row.deadlineAt) <= Date.now());
        const revoke = operator && !row.revokedAt ? btn("Revoke", () => modal("Revoke exam invitation", [],
          () => change("exam-revoke", { id: row.id }), row.roll + " · " + row.candidate)) : null;
        const renew = operator && !row.revokedAt ? btn("Replace code", () => modal("Replace invitation code", [],
          async () => rememberCode(await change("exam-renew-code", { id: row.id })), row.roll + " · The previous code stops working.")) : null;
        return box("room-card", box("line", el("h3", row.roll + " · " + row.candidate), el("strong", outcome)),
          box("actions", ready ? btn("Review attempt",
            () => move("review", { paperId: paper.id, inviteId: row.id, appealsOnly: state.appealsOnly })) : null, renew, revoke));
      });
      const filter = btn(state.appealsOnly ? "Show all candidates" : "Open appeals only",
        () => move("roster", { paperId: paper.id, appealsOnly: !state.appealsOnly }));
      output.replaceChildren(el("article", box("line", el("h2", paper.title), btn("Back to schedule", () => move("papers")), invite),
        filter, oneTime, entries.length ? el("div", ...rows) : el("p", state.appealsOnly ? "No open appeals." : "No invitations yet."),
        pager(cursor, next)));
    }

    function review(data) {
      const cards = data.written.map(({ id, points, prompt, answer, rubric, grade, structuredRubric }) => {
        const result = el("div");
        const inviteId = state.inviteId;
        const trigger = request && data.canGrade && structuredRubric && answer.trim() ? btn("Request advisory AI score", async () => {
          if (!window.confirm("Send this question, rubric and answer to the configured AI provider? Do not proceed if the answer contains personal or confidential information. Final grading remains your responsibility.")) return;
          trigger.disabled = true;
          result.replaceChildren(el("p", "Requesting draft…"));
          try {
            const response = await read("exam-ai-grade-draft", {id:inviteId,questionId:id,consent:true});
            if (!result.isConnected) return;
            result.replaceChildren(response.draft ? el("div",
              el("p", "Advisory only: " + response.draft.total + " / " + points),
              ...response.draft.scores.map(s => el("p", s.id + ": " + s.points + " · " + s.evidence)),
              el("p", "Review independently and record your final score and evidence.")) : el("p", "AI draft unavailable. Continue with manual grading."));
          } catch (error) { result.replaceChildren(el("p", error.message)); }
          finally { trigger.disabled = false; }
        }) : null;
        return box("room-card", el("h3", prompt), el("p", points + " points"), box("notice-copy", answer || "Unanswered"),
          el("p", "Rubric · " + rubric), structuredRubric ? el("p", structuredRubric.map(c=>c.id + ": " + c.points + " · " + c.evidence).join("; ")) : null,
          grade ? el("p", grade.score + " points · " + grade.note) : null, trigger, result);
      });
      const grade = data.canGrade ? btn("Record written grades", () => modal("Record written grades",
        data.written.flatMap(({ id, points }, index) => [[id + "-score", "Question " + (index + 1) + " score out of " + points, "number"],
          [id + "-note", "Question " + (index + 1) + " evidence", "textarea"]]),
        (values) => change("exam-grade", { id: state.inviteId, grades: Object.fromEntries(data.written.map(({ id }) =>
          [id, { score: values[id + "-score"], note: values[id + "-note"] }])) }))) : null;
      const release = data.canRelease ? btn("Release result", () => modal("Release exam result", [],
        () => change("exam-release", { id: state.inviteId }), data.roll + " · " + data.candidate)) : null;
      output.replaceChildren(el("article", box("line", el("h2", data.roll + " · " + data.candidate),
        btn("Back to exam", () => move("roster", { paperId: state.paperId, appealsOnly: state.appealsOnly }))),
      el("p", "MCQ points " + data.mcqPoints + " · Written " + (data.writtenPoints ?? "—") + " · Maximum " + data.maxPoints),
      data.releasedAt ? el("p", "Released " + format(data.releasedAt)) : null,
      box("actions", grade, release), ...cards, data.appeal ? reviewAppeal(data) : null));
    }

    function reviewAppeal({ appeal, canReviewAppeal, canPublishAppeal, written }) {
      const labels = { pending: "Awaiting independent review", upheld: "Result upheld", adjusted: "Written scores adjusted" };
      const note = ["note", "Decision reasoning", "textarea"];
      const uphold = canReviewAppeal ? btn("Uphold result", () => modal("Uphold result", [note],
        (values) => change("exam-appeal-uphold", { ...values, id: state.inviteId }))) : null;
      const adjust = canReviewAppeal && written.length ? btn("Adjust written scores", () => modal("Adjust written scores", [
        note, ...written.flatMap(({ id, points, grade }, index) => [
          [id + "-score", "Question " + (index + 1) + " score out of " + points, "number", grade?.score ?? ""],
          [id + "-note", "Question " + (index + 1) + " evidence", "textarea"],
        ]),
      ], (values) => change("exam-appeal-adjust", { id: state.inviteId, note: values.note,
        grades: Object.fromEntries(written.map(({ id }) => [id, { score: values[id + "-score"], note: values[id + "-note"] }])) }))) : null;
      const publish = canPublishAppeal ? btn("Publish appeal decision", () => modal("Publish appeal decision", [],
        () => change("exam-appeal-publish", { id: state.inviteId }), "The candidate will see the decision and any revised score.")) : null;
      return box("room-card", el("h3", "Result appeal"), el("p", appeal.reason), el("strong", labels[appeal.status]),
        appeal.reviewNote ? el("p", appeal.reviewNote) : null,
        appeal.revisedWrittenPoints != null ? el("p", "Revised written points " + appeal.revisedWrittenPoints) : null,
        appeal.publishedAt ? el("p", "Published " + format(appeal.publishedAt)) : null, box("actions", uphold, adjust, publish));
    }

    companyChoice.onchange = () => {
      clear();
      state.companyId = companyChoice.value;
      companyChanged();
    };
    function companyChanged() {
      const tools = { view, el, box, btn, modal, select, role, entities, request, save };
      filters.remove();
      tabs.remove();
      output.remove();
      generation++;
      show(tools);
    }
    load();
  }

  return { show, clear };
})();
