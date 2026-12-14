"use strict";

const TickyDirectory = (() => {
  const normalize = (value) => String(value ?? "").normalize("NFKC").toLowerCase();
  const size = 40;

  function cards(staff, company) {
    return staff.filter((person) => person.status === "Active")
      .map(({ name, role, site, department }) => ({ name, role, site, department, company }));
  }

  function page(cards, query, number) {
    const words = normalize(query).trim().split(/\s+/u).filter(Boolean);
    const matches = cards.filter(({ name, company, role, site, department }) => {
      const text = normalize([name, company, role, site, department].join(" "));
      return words.every((word) => text.includes(word));
    }).sort((a, b) => a.company.localeCompare(b.company) || a.name.localeCompare(b.name) ||
      a.department.localeCompare(b.department) || a.site.localeCompare(b.site) || a.role.localeCompare(b.role));
    const offset = number * size;
    return { entries: matches.slice(offset, offset + size), page: number, more: matches.length > offset + size };
  }

  return { cards, page };
})();

if (typeof module !== "undefined") module.exports = TickyDirectory;
