"use strict";

const TickyRoomTime = (() => {
  const dhaka = 6 * 3600000;
  const localInput = (utc) => new Date(utc + dhaka).toISOString().slice(0, 16);

  function parseLocal(input) {
    if (typeof input !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(input)) return null;
    const utc = Date.parse(input + ":00+06:00");
    return Number.isFinite(utc) && localInput(utc) === input ? utc : null;
  }

  function dayWindow(day) {
    const start = parseLocal(day + "T00:00");
    return start === null ? null : [new Date(start).toISOString(), new Date(start + 86400000).toISOString()];
  }

  function bookingWindow(start, end, now = Date.now()) {
    const from = parseLocal(start);
    const through = parseLocal(end);
    if (from === null || through === null || from < now || through <= from) return null;
    return { startsAt: new Date(from).toISOString(), endsAt: new Date(through).toISOString() };
  }

  function dayRange(from, through, maxDays) {
    if (typeof from !== "string" || typeof through !== "string") return false;
    const start = dayWindow(from);
    const end = dayWindow(through);
    return Boolean(start && end && from <= through && Date.parse(end[1]) - Date.parse(start[0]) <= maxDays * 86400000);
  }

  return { localInput, dayWindow, bookingWindow, dayRange, parseLocal };
})();

if (typeof module !== "undefined") module.exports = TickyRoomTime;
