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

  function show({ view, el, box, btn, modal, select, role, entities, today, sampleStaff, request, save }) {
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
      const course = courses.find(({ id }) => id === values.id);
      const record = { ...course, lessonCount: course.lessons.length };
      if (employee) return { course: { ...record, ...course.entries[0] } };
      return { course: record, entries: course.entries, totals: {
        assigned: course.entries.length, completed: course.entries.filter(({ completedAt }) => completedAt).length,
      } };
    }

    async function write(action, values) {
      if (save) return save(action, { company: entity.name, ...values });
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

    const progress = (entry, total) => entry.completedAt ? "Completed · " + TickyRoomTime.localInput(Date.parse(entry.completedAt)).slice(0, 10) + " (Dhaka)" :
      entry.completedLessons + " of " + total + " lessons complete · Due " + entry.dueOn + " (Dhaka)" + (entry.dueOn < today ? " · Overdue" : "");
    const pager = (cursor, next) => box("actions", cursor ? btn("First page", () => load()) : null,
      next ? btn("Next page", () => load(next)) : null);

    function catalog({ entries, next }, cursor) {
      const status = select([["", "All statuses"], ...Object.entries(statuses)], state.status || "");
      status.onchange = () => { state.status = status.value; load(); };
      const cards = entries.map((course) => box("room-card", box("line", el("h3", course.title),
        btn("Open course", () => { state.id = course.id; load(); })),
      el("p", employee ? progress(course, course.lessonCount) : statuses[course.status] + " · " + course.lessonCount + " lessons"),
      el("p", course.description)));
      output.replaceChildren(el("article", box("line", el("h2", employee ? "My courses" : "Course catalogue"),
        employee ? null : btn("New course", () => editor(), "primary")),
      employee ? null : el("label", "Course status", status),
      cards.length ? el("div", ...cards) : el("p", employee ? "No courses assigned yet." : "No courses match this selection."),
      cursor || next ? pager(cursor, next) : null));
    }

    function detail({ course, entries, totals, next }, cursor) {
      const transition = (action, caption, summary = course.title) => btn(caption, () =>
        modal(caption, [], () => write(action, { id: course.id }), summary));
      const controls = [];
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
                if (number === course.lessonCount) assignment.completedAt = new Date().toISOString();
              }
            }, course.title)) : null);
      });
      const roster = totals ? el("section", el("h3", "Assignment progress"),
        el("p", totals.completed + " of " + totals.assigned + " completed"),
        entries.length ? el("ul", ...entries.map((entry) => el("li", el("strong", entry.employeeName),
          el("p", progress(entry, course.lessonCount))))) : null, cursor || next ? pager(cursor, next) : null) : null;
      output.replaceChildren(el("article", box("line", el("h2", course.title),
        btn(employee ? "Back to my courses" : "Back to catalogue", () => { state.id = undefined; load(); })),
      el("p", employee ? progress(course, course.lessonCount) : statuses[course.status]), el("p", course.description),
      box("actions", controls), ...lessons, roster));
    }

    async function load(cursor) {
      const key = ++version;
      output.replaceChildren(el("p", "Loading courses…"));
      try {
        if (state.id) {
          const data = await read("course-detail", { id: state.id, after: cursor });
          if (output.isConnected && key === version) detail(data, cursor);
        } else {
          const data = await read("course-list", { cursor, status: employee ? undefined : state.status || undefined });
          if (output.isConnected && key === version) catalog(data, cursor);
        }
      } catch (error) {
        if (output.isConnected && key === version) output.replaceChildren(el("p", error.message),
          state.id ? btn(employee ? "Back to my courses" : "Back to catalogue", () => { state.id = undefined; load(); }) : null);
      }
    }

    function switchView(next) {
      state = next;
      version++;
      filters.remove();
      output.remove();
      show({ view, el, box, btn, modal, select, role, entities, today, sampleStaff, request, save });
    }
    if (role === "demo") filters.append(btn(employee ? "Manage courses" : "Try employee view",
      () => switchView({ companyId: entity.id, employeeDemo: !employee })));
    company.onchange = () => switchView({ companyId: company.value, employeeDemo: state.employeeDemo });
    load();
  }

  return { show, clear, open, inbox };
})();
