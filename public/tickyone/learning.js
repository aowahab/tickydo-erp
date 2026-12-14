"use strict";

const TickyLearning = (() => {
  const statuses = { draft: "Draft", published: "Published", archived: "Archived" };
  const sample = [{
    id: "sample-inventory", company: "Delta Foods", title: "Inventory handover",
    description: "Practice a stock handover with fictional records.", status: "published",
    lessons: [
      "Compare the stock count with the handover sheet. Record any differences before the next shift starts.",
      "Agree on who will investigate each difference and when it will be reviewed. Keep the signed handover with the shift records.",
    ],
    entries: [{ employeeName: "Sample teammate", employeeId: "sample-learner", dueOn: "2099-12-31", completedLessons: 0 }],
  }];
  let state = {};
  const clear = () => { state = {}; };
  const open = (companyId, id, employeeDemo) => { state = { companyId, id, employeeDemo }; };
  const inbox = () => sample.filter((course) => course.entries.length && !course.entries[0].completedAt)
    .map((course) => ({ id: "course:" + course.id, company: course.company, module: "learning", destination: "Learning Hub",
      record: course.id, title: course.title, status: "Course assigned", requiresAction: true, actions: [] }));

  function show({ view, el, box, btn, modal, select, role, entities, today, sampleStaff, request, save, printDocument }) {
    const entity = entities.find(({ id }) => id === state.companyId) || entities[0];
    if (!entity) return;
    if (state.companyId !== entity.id) state = { companyId: entity.id };
    const employee = role === "employee" || state.employeeDemo === true;
    const company = select(entities.map(({ id, name }) => [id, name]), entity.id);
    const filters = box("actions", el("label", "Learning company", company));
    const output = el("div");
    view.append(filters, output);
    let version = 0;

    async function read(action, values = {}) {
      if (request) return request({ action, values: { entityId: entity.id, ...values } });
      const courses = sample.filter((course) => course.company === entity.name);
      if (action === "course-list") {
        return { entries: courses.filter((course) => employee ? course.entries.length : !values.status || course.status === values.status)
          .map((course) => ({ ...course, lessonCount: course.lessons.length, ...(employee ? course.entries[0] : {}) })) };
      }
      if (action === "course-history" || action === "course-certificate") {
        const certificates = courses.flatMap((course) => (employee ? course.entries.slice(0, 1) : course.entries)
          .flatMap((entry) => entry.certificate ? [entry.certificate] : []));
        if (action === "course-history") return { entries: certificates.sort((a, b) => b.completedAt.localeCompare(a.completedAt)) };
        const certificate = certificates.find(({ id }) => id === values.id);
        if (!certificate) throw Error("Certificate unavailable.");
        return { certificate };
      }
      const course = courses.find(({ id }) => id === values.id);
      const record = { ...course, lessonCount: course.lessons.length };
      if (employee) return { course: { ...record, ...course.entries[0] } };
      return { course: record, entries: course.entries, totals: {
        assigned: course.entries.length, completed: course.entries.filter(({ completedAt }) => completedAt).length,
      } };
    }

    async function write(action, values) {
      if (save) return save(action, { company: entity.name, ...values });
      if (action === "course-certificate-revoke") {
        const { certificate } = await read("course-certificate", { id: values.id });
        if (!values.reason.trim() || values.reason.trim().length > 120) throw Error("Enter a reason of up to 120 characters.");
        Object.assign(certificate, { revokedAt: new Date().toISOString(), revocationReason: values.reason.trim() });
        return;
      }
      const course = sample.find(({ id }) => id === values.id);
      if (["course-create", "course-edit"].includes(action)) {
        const { title, description, lessons } = values;
        if (!title.trim() || title.length > 120 || !description.trim() || description.length > 1000 ||
            !lessons.length || lessons.some((lesson) => !lesson.trim() || lesson.length > 6000)) {
          throw Error("Enter a title, description and up to three lessons.");
        }
        if (course) Object.assign(course, { title, description, lessons });
        else sample.unshift({ id: crypto.randomUUID(), company: entity.name, title, description, lessons, status: "draft", entries: [] });
      } else if (action === "course-assign") {
        const person = sampleStaff.find(({ code, company, status }) =>
          code === values.employeeCode.trim().toUpperCase() && company === entity.name && status === "Active");
        if (!person) throw Error("Choose an active employee ID from this company.");
        if (values.dueOn < today) throw Error("Choose today or a future date.");
        if (course.entries.some(({ employeeId }) => employeeId === person.id)) throw Error("This employee already has the course.");
        course.entries.push({ employeeId: person.id, employeeName: person.name, dueOn: values.dueOn, completedLessons: 0 });
      } else course.status = action === "course-publish" ? "published" : "archived";
    }

    function editor(course) {
      const fields = [["title", "Course title", "text", course?.title], ["description", "Course description", "textarea", course?.description]];
      for (let index = 0; index < 3; index++) fields.push(["lesson" + index, "Lesson " + (index + 1), "textarea", course?.lessons[index], index > 0]);
      modal(course ? "Edit draft course" : "New course", fields, async ({ title, description, lesson0, lesson1, lesson2 }) => {
        if (lesson2.trim() && !lesson1.trim()) throw Error("Enter Lesson 2 before Lesson 3.");
        await write(course ? "course-edit" : "course-create", {
          id: course?.id, title, description, lessons: [lesson0, lesson1, lesson2].filter((lesson) => lesson.trim()),
        });
        if (!course) state.status = "draft";
      });
    }

    const date = (stamp) => TickyRoomTime.localInput(Date.parse(stamp)).slice(0, 10) + " (Dhaka)";
    const progress = (entry, total) => entry.completedAt ? "Completed · " + date(entry.completedAt) :
      entry.completedLessons + " of " + total + " lessons complete · Due " + entry.dueOn + " (Dhaka)" + (entry.dueOn < today ? " · Overdue" : "");
    const pager = (cursor, next) => box("actions", cursor ? btn("First page", () => load()) : null,
      next ? btn("Next page", () => load(next)) : null);

    function openCertificate(id) {
      state.certificateId = id;
      load();
    }

    function checkCertificate() {
      modal("Check certificate", [["reference", "Certificate reference"]], async ({ reference }) => {
        const id = reference.trim().toLowerCase();
        await read("course-certificate", { id });
        state.certificateId = id;
      }, "Enter the reference for a certificate issued by this company.");
    }

    function history({ entries, next }, cursor) {
      const records = entries.map((record) => box("room-card",
        box("line", el("h3", record.title), btn("View certificate", () => openCertificate(record.id))),
        el("p", "Completed " + date(record.completedAt) + (record.revokedAt ? " · Certificate revoked" : ""))));
      output.replaceChildren(el("article", el("h2", "Learning record"),
        records.length ? el("div", ...records) : el("p", "Your completed courses will appear here."),
        cursor || next ? pager(cursor, next) : null));
    }

    function credential(certificate) {
      return box("course-credential", el("h2", "Course completion certificate"),
        role === "demo" ? el("p", "Sample certificate · Fictional data") : null,
        el("p", certificate.company), el("h3", certificate.employeeName), el("p", "Completed"),
        el("h3", certificate.title), el("p", date(certificate.completedAt)),
        el("p", "Issued " + date(certificate.issuedAt)), el("p", "Certificate reference · " + certificate.id));
    }

    function backFromCertificate() {
      state.certificateId = undefined;
      load();
    }

    function certificateView(certificate) {
      const status = el("output");
      status.setAttribute("role", "status");
      const print = btn("Open printable certificate", async (event) => {
        const control = event.currentTarget;
        control.disabled = true;
        try {
          const latest = await read("course-certificate", { id: certificate.id });
          if (!control.isConnected) return;
          if (latest.certificate.revokedAt) load();
          else printDocument(credential(latest.certificate));
        } catch (error) {
          status.textContent = error.message;
        } finally {
          control.disabled = false;
        }
      });
      const revoke = !employee && !certificate.revokedAt ? btn("Revoke certificate", () => modal("Revoke certificate", [
        ["reason", "Reason"],
      ], (values) => write("course-certificate-revoke", { ...values, id: certificate.id }), certificate.title)) : null;
      output.replaceChildren(el("article",
        box("actions", btn("Back to learning", backFromCertificate), certificate.revokedAt ? null : print, revoke),
        certificate.revokedAt ? el("div", el("h2", "Certificate revoked"), el("p", certificate.title),
          el("p", "Revoked " + date(certificate.revokedAt)), certificate.revocationReason && !employee ? el("p", certificate.revocationReason) : null)
          : credential(certificate), status));
    }

    function catalog({ entries, next }, cursor) {
      const status = select([["", "All statuses"], ...Object.entries(statuses)], state.status || "");
      status.onchange = () => { state.status = status.value; load(); };
      const cards = entries.map((course) => box("room-card", box("line", el("h3", course.title),
        btn("Open course", () => { state.id = course.id; load(); })),
      el("p", employee ? progress(course, course.lessonCount) : statuses[course.status] + " · " + course.lessonCount + " lessons"),
      el("p", course.description)));
      output.replaceChildren(el("article", box("line", el("h2", employee ? "My courses" : "Course catalogue"),
        employee ? null : box("actions", btn("New course", () => editor(), "primary"), btn("Check certificate", checkCertificate))),
      employee ? null : el("label", "Course status", status),
      cards.length ? el("div", ...cards) : el("p", employee ? "No courses assigned yet." : "No courses match this selection."),
      cursor || next ? pager(cursor, next) : null));
    }

    function detail({ course, entries, totals, next }, cursor) {
      const transition = (action, caption, summary = course.title) => btn(caption, () =>
        modal(caption, [], () => write(action, { id: course.id }), summary));
      const controls = [];
      if (employee && course.certificateId) controls.push(btn("View certificate", () => openCertificate(course.certificateId)));
      if (!employee && course.status === "draft") controls.push(btn("Edit draft", () => editor(course)),
        transition("course-publish", "Publish course", "Published lessons are fixed for all learners."));
      if (!employee && course.status === "published") {
        const hints = sampleStaff.filter(({ company, status }) => company === entity.name && status === "Active").slice(0, 4);
        controls.push(btn("Assign course", () => modal("Assign course", [
          ["employeeCode", "Employee ID"], ["dueOn", "Due date (Dhaka)", "date", today],
        ], (values) => write("course-assign", { ...values, id: course.id }),
        hints.length ? "Sample employee IDs · " + hints.map(({ code }) => code).join(", ") : course.title)),
        transition("course-archive", "Archive course", "Assigned employees can finish this course after archiving."));
      }
      const lessons = course.lessons.map((lesson, index) => {
        const number = index + 1;
        const complete = employee && course.completedLessons >= number;
        const active = employee && number === course.completedLessons + 1;
        return box("room-card", box("line", el("h3", "Lesson " + number), complete ? el("span", "Complete") : null),
          box("notice-copy", lesson), active ? btn("Mark lesson " + number + " complete", () => modal("Complete lesson " + number, [],
            async () => {
              if (save) await save("course-lesson-complete", { entityId: entity.id, id: course.id, lesson: number });
              else {
                const assignment = sample.find(({ id }) => id === course.id).entries[0];
                assignment.completedLessons = number;
                if (number === course.lessonCount) {
                  assignment.completedAt = new Date().toISOString();
                  assignment.certificateId = crypto.randomUUID();
                  assignment.certificate = { id: assignment.certificateId, title: course.title, company: entity.name,
                    employeeName: assignment.employeeName, completedAt: assignment.completedAt, issuedAt: assignment.completedAt };
                }
              }
            }, course.title)) : null);
      });
      const roster = totals ? el("section", el("h3", "Assignment progress"),
        el("p", totals.completed + " of " + totals.assigned + " completed"),
        entries.length ? el("ul", ...entries.map((entry) => el("li", el("strong", entry.employeeName),
          el("p", progress(entry, course.lessonCount)), entry.certificateId ? btn("View certificate", () => openCertificate(entry.certificateId)) : null)))
          : null, cursor || next ? pager(cursor, next) : null) : null;
      output.replaceChildren(el("article", box("line", el("h2", course.title),
        btn(employee ? "Back to my courses" : "Back to catalogue", () => { state.id = undefined; load(); })),
      el("p", employee ? progress(course, course.lessonCount) : statuses[course.status]), el("p", course.description),
      box("actions", controls), ...lessons, roster));
    }

    async function load(cursor) {
      const key = ++version;
      output.replaceChildren(el("p", "Loading courses…"));
      try {
        if (state.certificateId) {
          const { certificate } = await read("course-certificate", { id: state.certificateId });
          if (output.isConnected && key === version) certificateView(certificate);
        } else if (state.history) {
          const data = await read("course-history", { cursor });
          if (output.isConnected && key === version) history(data, cursor);
        } else if (state.id) {
          const data = await read("course-detail", { id: state.id, after: cursor });
          if (output.isConnected && key === version) detail(data, cursor);
        } else {
          const data = await read("course-list", { cursor, status: employee ? undefined : state.status || undefined });
          if (output.isConnected && key === version) catalog(data, cursor);
        }
      } catch (error) {
        if (output.isConnected && key === version) output.replaceChildren(el("p", error.message),
          state.certificateId ? btn("Back to learning", backFromCertificate) :
          state.id ? btn(employee ? "Back to my courses" : "Back to catalogue", () => { state.id = undefined; load(); }) : null);
      }
    }

    function switchView(next) {
      state = next;
      version++;
      filters.remove();
      output.remove();
      show({ view, el, box, btn, modal, select, role, entities, today, sampleStaff, request, save, printDocument });
    }
    if (employee) filters.append(btn(state.history ? "My courses" : "Learning record",
      () => switchView({ companyId: entity.id, employeeDemo: state.employeeDemo, history: !state.history })));
    if (role === "demo") filters.append(btn(employee ? "Manage courses" : "Try employee view",
      () => switchView({ companyId: entity.id, employeeDemo: !employee })));
    company.onchange = () => switchView({ companyId: company.value, employeeDemo: state.employeeDemo });
    load();
  }

  return { show, clear, open, inbox };
})();
