"use strict";

const TickyNoticeAnswers = (() => {
  const normalize = (value) => value.normalize("NFKC").toLowerCase();
  const tokens = (value) => [...new Set((normalize(value).match(/[\p{L}\p{M}\p{N}]+/gu) || [])
    .filter((word) => word.length > 1))];
  function references(rows, question) {
    const words = tokens(question);
    const matches = [];
    for (const row of rows) {
      const title = normalize(row.title);
      const body = normalize(row.body);
      const score = words.reduce((total, word) => total + (title.includes(word) ? 3 : body.includes(word) ? 1 : 0), 0);
      if (!score) continue;
      const offset = words.map((word) => body.indexOf(word)).filter((value) => value >= 0);
      const start = offset.length ? Math.max(0, Math.min(...offset) - 120) : 0;
      const excerpt = (start ? "…" : "") + row.body.slice(start, start + 700).trim() +
        (row.body.length > start + 700 ? "…" : "");
      matches.push({ id: row.id, company: row.company, title: row.title, excerpt, aiAllowed: Boolean(row.aiAllowed), score,
        ...(row.version === undefined ? {} : { version: row.version, entityId: row.entityId }) });
    }
    return matches.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title)).slice(0, 3);
  }

  const visible = (sources) => sources.map(({ id, company, title, excerpt, version, entityId }) => ({
    id, company, title, excerpt, ...(version === undefined ? {} : { version, entityId }),
  }));
  const excerpts = (sources) => ({ mode: "sources", sources: visible(sources) });
  return { references, visible, excerpts, tokens, normalize };
})();

if (typeof module !== "undefined") module.exports = TickyNoticeAnswers;
