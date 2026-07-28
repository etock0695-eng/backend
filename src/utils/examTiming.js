/**
 * A paper's `date`/`time` are free-form display strings on the teacher
 * portal (e.g. "2026-07-27" / "14:00"), not a real Date field, so all of
 * this is best-effort: unparsable values are treated as "no schedule info"
 * rather than thrown away.
 */
function parseWindowStart(paper) {
  if (!paper.date || paper.date === "—") return null;
  const time = (paper.time || "00:00").padStart(5, "0");
  const dt = new Date(`${paper.date}T${time}:00`);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

function isLive(paper) {
  const start = parseWindowStart(paper);
  if (!start) return paper.status === "scheduled"; // no timing info — assume open if scheduled
  const end = new Date(start.getTime() + (paper.duration || 0) * 60 * 1000);
  const now = Date.now();
  return now >= start.getTime() && now <= end.getTime();
}

function hasEnded(paper) {
  const start = parseWindowStart(paper);
  if (!start) return false;
  const end = new Date(start.getTime() + (paper.duration || 0) * 60 * 1000);
  return Date.now() > end.getTime();
}

function hasStarted(paper) {
  const start = parseWindowStart(paper);
  if (!start) return true;
  return Date.now() >= start.getTime();
}

module.exports = { parseWindowStart, isLive, hasEnded, hasStarted };
