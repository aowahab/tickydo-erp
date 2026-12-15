"use strict";

// Pure validation boundary for advisory AI grading. No persistence or provider access.
function validateDraft(criteria, output, maximum) {
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 100 ||
      !Array.isArray(criteria) || !criteria.length || criteria.length > 20 ||
      criteria.some(c => !c || typeof c.id !== "string" || !c.id.trim() ||
        !Number.isSafeInteger(c.points) || c.points < 1 || c.points > maximum) ||
      new Set(criteria.map(c => c.id)).size !== criteria.length ||
      criteria.reduce((sum,c) => sum + c.points, 0) !== maximum) throw new Error("Invalid approved rubric");
  if (!output || !Array.isArray(output.scores) || output.scores.length !== criteria.length)
    throw new Error("Invalid draft scores");
  const seen = new Set();
  const scores = output.scores.map(s => {
    const c = s && criteria.find(c => c.id === s.id);
    if (!c || seen.has(s.id) || !Number.isSafeInteger(s.points) || s.points < 0 ||
        s.points > c.points || typeof s.evidence !== "string" ||
        !s.evidence.trim() || s.evidence.length > 2000) throw new Error("Invalid criterion score");
    seen.add(s.id);
    return { id: c.id, points: s.points, evidence: s.evidence.trim() };
  });
  return { advisory: true, scores, total: scores.reduce((sum,s) => sum + s.points, 0), maximum };
}
module.exports = { validateDraft };
