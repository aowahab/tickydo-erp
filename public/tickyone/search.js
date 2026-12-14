"use strict";

const TickySearch = (() => {
  const limit = 40;
  const normalized = (value) => String(value ?? "").normalize("NFKC").toLowerCase().trim();
  function terms(value) {
    if (typeof value !== "string" || value.length > 120) return null;
    const tokens = [...new Set(normalized(value).split(/\s+/u).filter(Boolean))];
    return tokens.length <= 10 ? tokens : null;
  }

  function ranked(results) {
    return results.sort((a, b) => b.score - a.score ||
      Number(b.type === "Employee") - Number(a.type === "Employee") || a.title.localeCompare(b.title) ||
      a.company.localeCompare(b.company) || a.id.localeCompare(b.id)).slice(0, limit);
  }

  const specs = [
    { list: "hire", page: "Recruitment", type: "Candidate", metadata: (row) => [row.role, row.status] },
    { list: "time", page: "Attendance", type: "Attendance", metadata: (row) => [row.start, row.shift] },
    { list: "leave", page: "Leave", type: "Leave request", metadata: (row) => [row.start, row.end, row.status] },
    { list: "pay", page: "Payroll", type: "Payroll", metadata: (row) => [row.month, row.status] },
    { list: "learn", page: "Training", type: "Training", metadata: (row) => [row.due, row.status] },
    { list: "goals", page: "Performance", type: "Performance", metadata: (row) => [row.due, row.status] },
    { list: "exit", page: "Exits", type: "Exit clearance", metadata: (row) => [row.end, row.status] },
  ];

  function find(data, query, { company, pages, role }) {
    if (!query.length) return [];
    const entries = [];
    const people = new Map(data.staff.map((person) => [person.id, person]));
    const canOpen = new Set(pages);
    const phrase = query.join(" ");
    function add(record, page, type, title, fields, code) {
      const heading = normalized(title);
      const detail = fields.filter(Boolean).join(" · ");
      const searchable = normalized([title, detail, company, type, code].join(" "));
      if (!query.every((word) => searchable.includes(word))) return;
      const score = Number(normalized(code) === phrase) * 16 + Number(heading === phrase) * 8 +
        Number(heading.startsWith(phrase)) * 4 + query.filter((word) => heading.includes(word)).length;
      entries.push({ id: record.id, ...(code ? { code } : {}), company, page, type, title, detail, score });
    }
    const peoplePage = role === "employee" ? "Self-service" : "Employees";
    if (canOpen.has(peoplePage)) {
      for (const person of data.staff) {
        add(person, peoplePage, "Employee", person.name, [person.code, person.role, person.site, person.department, person.status], person.code);
      }
    }
    for (const { list, page, type, metadata } of specs) {
      const destination = list === "pay" && role === "employee" ? "Payslips" : page;
      if (!canOpen.has(destination)) continue;
      for (const record of data[list]) {
        const person = people.get(record.employee);
        if (record.employee && !person) continue;
        add(record, destination, type, record.title || record.name || person?.name || type,
          [...(record.title && person ? [person.name] : []), ...metadata(record), person?.code]);
      }
    }
    return ranked(entries);
  }

  function policies(rows, query) {
    if (!query.length) return [];
    const phrase = query.join(" ");
    return rows.flatMap(({ id, entityId, company, title, body, category, version }) => {
      const searchable = normalized([title, category, body, company].join(" "));
      if (!query.every((word) => searchable.includes(word))) return [];
      const heading = normalized(title);
      const score = Number(heading === phrase) * 8 + Number(heading.startsWith(phrase)) * 4 +
        query.filter((word) => heading.includes(word)).length;
      return [{ id, entityId, company, title, version, page: "Policy Library", type: "Policy", detail: category + " · Version " + version, score }];
    });
  }

  return { terms, ranked, find, policies };
})();

if (typeof module !== "undefined") module.exports = TickySearch;
