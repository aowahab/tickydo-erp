"use strict";

const TickyKnowledge = (() => {
  const audiences = { members: "All company members", review: "HR and reviewers", hr: "HR only" };
  const statuses = { pending: "Awaiting review", published: "Published", superseded: "Superseded", declined: "Declined" };
  const sample = [
    { id: "sample-travel-policy", company: "Delta Foods", category: "Travel", audience: "members", versions: [
      { version: 1, title: "Local travel reimbursement", status: "published", acknowledgementRequired: true,
        body: "Local travel for an approved business purpose is reimbursed against receipts. Send the trip date, purpose, and supporting receipts to your company finance team within seven working days." },
    ] },
    { id: "sample-bengali-policy", company: "Delta Foods", category: "Workplace", audience: "members", versions: [
      { version: 1, title: "অফিসে অতিথি প্রবেশ নীতি", status: "published",
        body: "অফিসে অতিথি আসার আগে Visitors অ্যাপে ভিজিট নির্ধারণ করুন। অতিথি এলে রিসেপশনে ভিজিটের রেফারেন্স জানান। রিসেপশন আগমন এবং বের হওয়ার সময় রেকর্ড করবে।" },
    ] },
  ];
  let state = {};

  const clear = () => { state = {}; };
  const open = (entityId, id, version) => { state = { companyId: entityId, page: "detail", id, version }; };
  const searchRows = (company) => sample.filter(({ company: name, archivedAt }) => name === company && !archivedAt)
    .flatMap((doc) => doc.versions.filter(({ status }) => status === "published")
      .map((version) => ({ ...version, id: doc.id, category: doc.category, company, entityId: company })));
  const inbox = () => sample.filter(({ archivedAt, audience }) => !archivedAt && audience === "members")
    .flatMap((doc) => doc.versions.filter((version) => version.status === "published" && version.acknowledgementRequired && !version.acknowledgedAt)
      .map(({ version, title }) => ({ id: "policy:" + doc.id + ":" + version, module: "knowledge", company: doc.company, version,
        title, record: doc.id, status: "Acknowledgement required", destination: "Policy Library", actions: [], requiresAcknowledgement: true })));

  function show({ view, el, box, btn, select, modal, role, entities, request, save }) {
    const operator = role !== "employee";
    const hr = role === "hr" || role === "demo";
    const company = entities.find(({ id }) => id === state.companyId) || entities[0];
    const results = el("div");
    view.append(results);
    if (!company) {
      results.append(el("p", "Policy Library is unavailable for this company."));
      return;
    }
    if (state.companyId !== company.id) state = { companyId: company.id };
    const companyField = select(entities.map(({ id, name }) => [id, name]), company.id);
    const tabs = box("actions", el("label", "Policy company", companyField),
      btn("Browse policies", () => move("list")), btn("Ask policies", () => move("ask")));
    results.before(tabs);
    let generation = 0;

    function move(page, fields = {}) {
      state = { ...state, companyId: company.id, page, id: null, version: null, ...fields };
      load();
    }

    function sampleRead(action, values) {
      const documents = sample.filter((entry) => entry.company === company.name);
      if (action === "policy-list") {
        const query = values.query?.trim().toLowerCase();
        return { entries: documents.filter((entry) => Boolean(entry.archivedAt) === Boolean(values.archived))
          .map(({ versions, ...entry }) => {
            const active = versions.find(({ status }) => status === "published");
            const current = versions.at(-1);
            return { ...entry, title: active?.title || current.title, status: current.status,
              publishedVersion: active?.version, latestVersion: current.version };
          }).filter(({ title }) => !query || title.toLowerCase().includes(query)), next: null };
      }
      if (action === "policy-ask") {
        const rows = documents.filter(({ archivedAt }) => !archivedAt).flatMap((doc) => doc.versions
          .filter(({ status }) => status === "published").map((version) => ({ ...version, company: doc.company, id: doc.id, entityId: company.id })));
        return TickyNoticeAnswers.excerpts(TickyNoticeAnswers.references(rows, values.question));
      }
      const document = documents.find(({ id }) => id === values.id);
      const content = document?.versions.find(({ version }) => version === values.version) || document?.versions.at(-1);
      if (!content) throw Error("Policy version unavailable.");
      if (action === "policy-acknowledge") {
        if (content.status !== "published" || !content.acknowledgementRequired || document.archivedAt) throw Error("Acknowledgement is unavailable.");
        content.acknowledgedAt ||= new Date().toISOString();
        return { acknowledgedAt: content.acknowledgedAt };
      }
      return { document, content, history: [...document.versions].reverse(), acknowledgedAt: content.acknowledgedAt,
        acknowledgementRequired: content.acknowledgementRequired && content.status === "published" && !document.archivedAt,
        canDecide: !document.archivedAt && content.status === "pending", next: null };
    }

    function read(action, values = {}) {
      return request ? request({ action, values: { entityId: company.id, ...values } }) : sampleRead(action, values);
    }

    async function change(action, values) {
      if (save) return save(action, { company: company.name, ...values });
      if (action === "policy-create" || action === "policy-revise") {
        const title = values.title.trim();
        const body = values.body.trim();
        if (!title || title.length > 120 || !body || body.length > 12000) throw Error("Enter a title and policy text.");
        if (action === "policy-create") {
          if (!values.category.trim()) throw Error("Enter a category.");
          sample.unshift({ company: company.name, id: crypto.randomUUID(), audience: values.audience, category: values.category.trim(),
            versions: [{ version: 1, status: "pending", title, body }] });
        } else {
          const document = sample.find(({ id }) => id === values.id);
          if (document.versions.at(-1).status === "pending") throw Error("Review the pending version first.");
          document.versions.push({ version: document.versions.length + 1, status: "pending", title, body });
        }
        return;
      }
      const document = sample.find(({ id }) => id === values.id);
      if (action === "policy-archive") document.archivedAt = new Date().toISOString();
      else {
        const version = document.versions.find(({ version }) => version === values.version);
        if (action === "policy-publish") {
          for (const entry of document.versions) if (entry.status === "published") entry.status = "superseded";
          Object.assign(version, { status: "published", providerAllowed: values.providerAllowed,
            acknowledgementRequired: values.acknowledgementRequired });
        } else {
          if (!values.note.trim()) throw Error("Enter a return note.");
          Object.assign(version, { status: "declined", reviewNote: values.note });
        }
      }
    }

    function editor(entry, content) {
      const revising = Boolean(entry);
      const fields = revising ? [] : [["category", "Category"], ["audience", "Audience", Object.entries(audiences)]];
      fields.push(["title", "Policy title", "text", content?.title], ["body", "Policy text", "textarea", content?.body]);
      modal(revising ? "Propose new version" : "Propose policy", fields, async (values) => {
        await change(revising ? "policy-revise" : "policy-create", { ...values, id: entry?.id });
        state.page = revising ? "detail" : "list";
        state.version = null;
      });
    }

    function renderList({ entries, next }, cursor) {
      const query = el("input");
      query.type = "search";
      query.maxLength = 120;
      query.value = state.query || "";
      const archived = el("input");
      archived.type = "checkbox";
      archived.checked = Boolean(state.archived);
      const form = el("form", el("label", "Find by title", query), operator ? el("label", archived, " Archived policies") : null,
        el("button", "Find policies"));
      form.className = "audit-filters";
      form.onsubmit = (event) => {
        event.preventDefault();
        state.query = query.value.trim() || undefined;
        state.archived = archived.checked;
        load();
      };
      const cards = entries.map((entry) => box("room-card", box("line", el("h3", entry.title),
        btn("Open policy", () => move("detail", { id: entry.id }))),
      el("p", [entry.category, operator ? audiences[entry.audience] : null,
        entry.archivedAt ? "Archived" : operator && entry.status !== "published" ? statuses[entry.status] : "Version " + entry.publishedVersion]
        .filter(Boolean).join(" · "))));
      results.replaceChildren(el("article", box("line", el("h2", "Policies"), hr && !state.archived ? btn("Propose policy", () => editor()) : null),
        form, entries.length ? el("div", ...cards) : el("p", "No policies match."),
        cursor || next ? box("actions", cursor ? btn("First policies", () => load()) : null, next ? btn("Next policies", () => load(next)) : null) : null));
    }

    function renderDetail({ document, content, history, next, canDecide, acknowledgementRequired, acknowledgedAt, acknowledgements }, cursor) {
      const controls = [btn("Back to policies", () => move("list"))];
      if (hr && !document.archivedAt) {
        if (content.status !== "pending") controls.push(btn("Propose new version", () => editor(document, content)));
        controls.push(btn("Archive policy", () => modal("Archive policy", [], () => change("policy-archive", { id: document.id }), content.title)));
      }
      if (canDecide) {
        controls.push(btn("Publish policy", () => modal("Publish policy",
          document.audience === "members" ? [
            ["providerAllowed", "Allow the configured AI provider to receive excerpts", "checkbox", false],
            ["acknowledgementRequired", "Require employee acknowledgement", "checkbox", false],
          ] : [], (values) => change("policy-publish", { id: document.id, version: content.version,
            providerAllowed: values.providerAllowed === "on", acknowledgementRequired: values.acknowledgementRequired === "on" }), content.title)));
        controls.push(btn("Return for changes", () => modal("Return for changes", [["note", "Review note", "textarea"]],
          (values) => change("policy-decline", { ...values, id: document.id, version: content.version }), content.title)));
      }
      const versions = operator ? el("details", el("summary", "Version history"),
        el("ul", ...history.map((version) => el("li", btn("Version " + version.version + " · " + statuses[version.status], () => {
          state.version = version.version;
          load(cursor);
        })))), cursor || next ? box("actions", cursor ? btn("Latest versions", () => load()) : null,
          next ? btn("Older versions", () => load(next)) : null) : null) : null;
      const signoff = acknowledgementRequired ? el("section", el("h3", "Policy acknowledgement"),
        acknowledgements ? el("p", acknowledgements.acknowledged + " of " + acknowledgements.eligible + " enabled employees acknowledged this version.") : null,
        acknowledgedAt ? el("p", "You acknowledged this version.") : null,
        !acknowledgedAt && (role === "employee" || role === "demo") ? btn("Acknowledge this version", () => modal("Acknowledge this version", [],
          () => {
            const fields = { id: document.id, version: content.version, entityId: company.id };
            return save ? save("policy-acknowledge", fields) : read("policy-acknowledge", fields);
          }, content.title + " · Version " + content.version)) : null) : null;
      results.replaceChildren(el("article", el("h2", content.title),
        el("p", [document.category, "Version " + content.version,
          operator ? statuses[content.status] : null, document.archivedAt ? "Archived" : null].filter(Boolean).join(" · ")),
        box("actions", controls), box("notice-copy", content.body), signoff,
        content.reviewNote ? el("p", "Review note · " + content.reviewNote) : null, versions));
    }

    function renderAsk() {
      const form = el("form");
      const prompt = el("input");
      prompt.type = "text";
      prompt.required = true;
      prompt.maxLength = 300;
      const provider = el("input");
      provider.type = "checkbox";
      const submit = el("button", "Find an answer");
      const status = el("div");
      form.className = "audit-filters";
      form.append(el("label", "Question", prompt));
      if (request) form.append(el("label", provider, "Use configured AI for approved excerpts"));
      form.append(submit);
      form.onsubmit = async (event) => {
        event.preventDefault();
        submit.disabled = true;
        status.replaceChildren(el("p", "Finding sources…"));
        try {
          const result = await read("policy-ask", { question: prompt.value.trim(), useProvider: provider.checked });
          if (!status.isConnected) return;
          const cards = result.sources.map((source) => box("room-card", box("line", el("h3", source.title),
            btn("Open source", () => move("detail", { id: source.id, version: source.version }))),
          el("p", source.company + " · Version " + source.version), box("notice-copy", source.excerpt)));
          status.replaceChildren(el("div", result.answer ? el("p", "AI answer · " + result.answer) : null,
            result.allowanceExhausted ? el("p", "The daily AI allowance has been used. Showing source excerpts.") : null,
            cards.length ? el("div", ...cards) : el("p", "No published policy matches this question.")));
        } catch (error) {
          if (status.isConnected) status.replaceChildren(el("p", error.message));
        } finally {
          submit.disabled = false;
        }
      };
      results.replaceChildren(el("article", el("h2", "Ask policies"), form, status));
    }

    async function load(cursor) {
      const batch = ++generation;
      const page = state.page || "list";
      if (page === "ask") {
        renderAsk();
        return;
      }
      results.replaceChildren(el("p", "Loading policies…"));
      try {
        if (page === "detail") {
          const data = await read("policy-detail", { id: state.id, version: state.version || undefined, before: cursor });
          if (results.isConnected && batch === generation) renderDetail(data, cursor);
        } else {
          const data = await read("policy-list", { query: state.query, archived: operator && state.archived ? true : undefined, cursor });
          if (results.isConnected && batch === generation) renderList(data, cursor);
        }
      } catch (error) {
        if (results.isConnected && batch === generation) results.replaceChildren(el("div", el("p", error.message),
          page === "detail" ? btn("Back to policies", () => move("list")) : null));
      }
    }

    companyField.onchange = () => {
      state = { companyId: companyField.value };
      generation++;
      tabs.remove();
      results.remove();
      show({ view, el, box, btn, select, modal, role, entities, request, save });
    };
    load();
  }

  return { show, clear, open, searchRows, inbox };
})();
