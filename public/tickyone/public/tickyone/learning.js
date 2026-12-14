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
  }, {
    id: "sample-audited-course", company: "Delta Foods", title: "Audit evidence practice", status: "published", passPercent: 70,
    description: "Practice claiming a certificate for a course with a released exam result.",
    lessons: ["Compare each fictional transaction with its source document and record discrepancies."],
    entries: [{ employeeName: "Sample teammate", employeeId: "sample-learner", dueOn: "2099-12-31", completedLessons: 0,
      assessments: [{ title: "Sample evidence exam", status: "Passed", score: 8, maxPoints: 10 }] }],
  }];
  let state = {};
  const clear = () => { state = {}; };
  const open = (companyId, id, employeeDemo) => { state = { companyId, id, employeeDemo }; };
  const inbox = () => sample.filter((course) => course.entries.length &&
    (!course.entries[0].completedAt || (course.passPercent && !course.entries[0].certificateId)))
    .map((course) => ({ id: "course:" + course.id, company: course.company, module: "learning", destination: "Learning Hub",
      record: course.id, title: course.title, status: course.entries[0].completedAt ? "Assessment required" : "Course assigned",
      requiresAction: true, actions: [] }));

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
      if (action === "exam-paper-list") {
        return { entries: [{ id: "sample-learning-paper", title: "Sample evidence exam",
          closesAt: new Date(Date.now() + 86400000).toISOString() }] };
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
      if (employee) {
        const entry = course.entries[0];
        return { course: { ...record, ...entry, canClaim: Boolean(course.passPercent && entry.completedAt && !entry.certificateId &&
          entry.assessments?.some(({ status }) => status === "Passed")) } };
      }
      return { course: record, entries: course.entries, totals: {
        assigned: course.entries.length, completed: course.entries.filter(({ completedAt }) => completedAt).length,
      } };
    }

    async function write(action, values) {
      if (save) return save(action, { company: entity.name, ...values });
      if (action === "exam-invite") return { demoInvitation: true };
      if (action === "course-certificate-revoke") {
        const { certificate } = await read("course-certificate", { id: values.id });
        if (!values.reason.trim() || values.reason.trim().length > 120) throw Error("Enter a reason of up to 120 characters.");
        Object.assign(certificate, { revokedAt: new Date().toISOString(), revocationReason: values.reason.trim() });
        return;
      }
      const course = sample.find(({ id }) => id === values.id);
      if (["course-create", "course-edit"].includes(action)) {
        const { title, description, lessons, passPercent } = values;
        if (!title.trim() || title.length > 120 || !description.trim() || description.length > 1000 ||
            !lessons.length || lessons.some((lesson) => !lesson.trim() || lesson.length > 6000)) {
          throw Error("Enter a title, description and up to three lessons.");
        }
        if (passPercent !== null && (!Number.isSafeInteger(passPercent) || passPercent < 1 || passPercent > 100)) throw Error("Use a pass mark from 1 to 100 percent.");
        if (course) Object.assign(course, { title, description, lessons, passPercent });
        else sample.unshift({ id: crypto.randomUUID(), company: entity.name, title, description, lessons, passPercent, status: "draft", entries: [] });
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
      fields.push(["passPercent", "Exam pass mark (%) (optional)", "number", course?.passPercent, true]);
      for (let index = 0; index < 3; index++) fields.push(["lesson" + index, "Lesson " + (index + 1), "textarea", course?.lessons[index], index > 0]);
      modal(course ? "Edit draft course" : "New course", fields, async ({ title, description, lesson0, lesson1, lesson2, passPercent }) => {
        if (lesson2.trim() && !lesson1.trim()) throw Error("Enter Lesson 2 before Lesson 3.");
        await write(course ? "course-edit" : "course-create", {
          id: course?.id, title, description, lessons: [lesson0, lesson1, lesson2].filter((lesson) => lesson.trim()),
          passPercent: Number.isNaN(passPercent) ? null : passPercent,
        });
        if (!course) state.status = "draft";
      });
    }

    const date = (stamp) => TickyRoomTime.localInput(Date.parse(stamp)).slice(0, 10) + " (Dhaka)";
    const progress = (entry, total, assessed = false) => entry.completedAt ? (assessed ? "Lessons complete · " : "Completed · ") + date(entry.completedAt) :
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
        certificate.assessmentValid ? el("p", "Includes a passing exam result.") : null,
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
          if (latest.certificate.revokedAt || latest.certificate.assessmentValid === false) load();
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
        box("actions", btn("Back to learning", backFromCertificate), certificate.revokedAt || certificate.assessmentValid === false ? null : print, revoke),
        certificate.revokedAt ? el("div", el("h2", "Certificate revoked"), el("p", certificate.title),
          el("p", "Revoked " + date(certificate.revokedAt)), certificate.revocationReason && !employee ? el("p", certificate.revocationReason) : null)
          : certificate.assessmentValid === false ? el("div", el("h2", "Certificate on hold"), el("p", certificate.title),
            el("p", "The linked exam result no longer meets the pass requirement. Contact HR.")) : credential(certificate), status));
    }

    function catalog({ entries, next }, cursor) {
      const status = select([["", "All statuses"], ...Object.entries(statuses)], state.status || "");
      status.onchange = () => { state.status = status.value; load(); };
      const cards = entries.map((course) => box("room-card", box("line", el("h3", course.title),
        btn("Open course", () => { state.id = course.id; load(); })),
      el("p", employee ? progress(course, course.lessonCount, Boolean(course.passPercent)) : statuses[course.status] + " · " + course.lessonCount + " lessons"),
      el("p", course.description)));
      output.replaceChildren(el("article", box("line", el("h2", employee ? "My courses" : "Course catalogue"),
        employee ? null : box("actions", btn("New course", () => editor(), "primary"), btn("Check certificate", checkCertificate))),
      employee ? null : el("label", "Course status", status),
      cards.length ? el("div", ...cards) : el("p", employee ? "No courses assigned yet." : "No courses match this selection."),
      cursor || next ? pager(cursor, next) : null));
    }

    function sampleCertificate(course, assignment, assessed) {
      const at = new Date().toISOString();
      assignment.certificateId = crypto.randomUUID();
      assignment.certificate = { id: assignment.certificateId, title: course.title, company: entity.name,
        employeeName: assignment.employeeName, completedAt: at, issuedAt: at, ...(assessed ? { assessmentValid: true } : {}) };
      return assignment.certificateId;
    }

    function assessmentButton(course, entry, status) {
      return btn("Assign assessment", async (event) => {
        const control = event.currentTarget;
        control.disabled = true;
        try {
          const { entries } = await read("exam-paper-list", {});
          if (!control.isConnected) return;
          const papers = entries.filter(({ closesAt }) => Date.parse(closesAt) > Date.now());
          if (!papers.length) {
            status.textContent = "Schedule an open or upcoming Exam Studio paper first.";
            return;
          }
          modal("Assign assessment", [["paperId", "Scheduled paper", papers.map(({ id, title }) => [id, title])],
            ["roll", "Candidate roll"]], async (values) => {
            const result = await write("exam-invite", { ...values, courseAssignment: { courseId: course.id, employeeId: entry.employeeId } });
            state.assessmentCode = result?.invitationCode;
            state.demoAssessment = result?.demoInvitation;
          }, entry.employeeName);
        } catch (error) {
          if (control.isConnected) status.textContent = error.message;
        } finally {
          control.disabled = false;
        }
      });
    }

    function detail({ course, entries, totals, next }, cursor) {
      const transition = (action, caption, summary = course.title) => btn(caption, () =>
        modal(caption, [], () => write(action, { id: course.id }), summary));
      const controls = [];
      if (employee && course.certificateId) controls.push(btn("View certificate", () => openCertificate(course.certificateId)));
      if (employee && course.canClaim) controls.push(btn("Claim certificate", () => modal("Claim certificate", [], async () => {
        if (save) {
          const result = await save("course-certificate-claim", { entityId: entity.id, id: course.id });
          state.certificateId = result.certificateId;
        } else state.certificateId = sampleCertificate(course, sample.find(({ id }) => id === course.id).entries[0], true);
      }, course.title)));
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
                  if (!course.passPercent) sampleCertificate(course, assignment, false);
                }
              }
            }, course.title)) : null);
      });
      const status = el("output");
      status.setAttribute("role", "status");
      const roster = totals ? el("section", el("h3", "Assignment progress"),
        el("p", totals.completed + " of " + totals.assigned + (course.passPercent ? " finished all lessons" : " completed")),
        entries.length ? el("ul", ...entries.map((entry) => el("li", el("strong", entry.employeeName),
          el("p", progress(entry, course.lessonCount, Boolean(course.passPercent))),
          entry.certificateId ? btn("View certificate", () => openCertificate(entry.certificateId)) : null,
          course.passPercent && entity.examsEnabled && !entry.certificateId ? assessmentButton(course, entry, status) : null)))
          : null, cursor || next ? pager(cursor, next) : null, status) : null;
      const portal = el("a", "Open candidate exam portal");
      portal.href = "exam.html";
      portal.target = "_blank";
      portal.rel = "noopener noreferrer";
      const assessment = course.passPercent ? el("section", el("h3", "Required exam"),
        el("p", "Pass mark " + course.passPercent + "%"),
        employee ? el("div", course.assessments?.length ? el("ul", ...course.assessments.map((attempt) => el("li",
          el("p", attempt.title + " · " + attempt.status + (attempt.score === undefined ? "" : " · " + attempt.score + " of " + attempt.maxPoints + " points")),
          attempt.opensAt && attempt.closesAt ? el("p", [attempt.opensAt, attempt.closesAt]
            .map((stamp) => TickyRoomTime.localInput(Date.parse(stamp)).replace("T", " ")).join(" to ") + " (Dhaka)") : null)))
          : el("p", "Your exam invitation will appear here after HR assigns a paper."),
        portal, course.completedAt && !course.certificateId && !course.canClaim ? el("p", "A released passing result is required for your certificate.") : null)
          : !entity.examsEnabled ? el("p", "Enable Exam Studio to assign an assessment.") : null,
        state.assessmentCode ? box("room-card", el("h4", "Private invitation code"), el("p", el("code", state.assessmentCode)),
          btn("Hide invitation code", () => { state.assessmentCode = undefined; load(); })) : null,
        state.demoAssessment ? el("p", "Sample assessment assigned.") : null) : null;
      output.replaceChildren(el("article", box("line", el("h2", course.title),
        btn(employee ? "Back to my courses" : "Back to catalogue", () => {
          state.id = state.assessmentCode = state.demoAssessment = undefined;
          load();
        })),
      el("p", employee ? progress(course, course.lessonCount, Boolean(course.passPercent)) : statuses[course.status]), el("p", course.description),
      box("actions", controls), ...lessons, assessment, roster));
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
