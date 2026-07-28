const Paper = require("../models/Paper");
const { ExamSession } = require("../models/ExamSession");
const { Student } = require("../models/Student");
const { ApiResponse } = require("../utils/apiResponse");
const { ApiError } = require("../utils/apiError");
const { asyncHandler } = require("../utils/asyncHandler");
const { isLive, hasEnded, parseWindowStart } = require("../utils/examTiming");

function windowLabel(paper) {
  const start = parseWindowStart(paper);
  if (!start) return paper.time || "—";
  const end = new Date(start.getTime() + (paper.duration || 0) * 60 * 1000);
  const fmt = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  return `${fmt(start)} - ${fmt(end)}`;
}

function toExaminerExamSummary(paper, hall) {
  let status = "scheduled";
  if (hasEnded(paper) || paper.status === "completed") status = "completed";
  else if (isLive(paper)) status = "live";

  return {
    id: paper.examCode,
    title: paper.title,
    date: paper.date,
    window: windowLabel(paper),
    hall: hall || "—",
    assignedStudents: paper.students || 0,
    status,
  };
}

/**
 * GET /api/exams — Returns relevant exams for the examiner.
 * This looks up ExamSessions where the examiner is either explicitly assigned
 * or belongs to the same department as a fallback.
 */
const getAllExams = asyncHandler(async (req, res) => {
  if (!req.examiner) throw new ApiError(403, "Examiner profile not found for this account");

  const sessions = await ExamSession.find({
    institute: req.user.institute,
    $or: [
      { examiner: req.user._id },
      { department: req.examiner.department }
    ]
  }).populate("paper").lean();

  let exams = await Promise.all(
    sessions
      .filter(s => s.paper && ["scheduled", "completed"].includes(s.paper.status))
      .map(async (s) => {
        const summary = toExaminerExamSummary(s.paper, s.hall);
        if (summary.status === "live") {
          summary.assignedStudents = await Student.countDocuments({
            examId: s.paper.examCode,
            sessionStatus: "active"
          });
        }
        return summary;
      })
  );

  exams.sort((a, b) => new Date(b.date) - new Date(a.date));

  return res.status(200).json(new ApiResponse(200, exams, "Exams fetched"));
});

const MONITORING_RULE_KEYS = ["tabSwitch", "fullscreenExit", "copyPaste", "devTools", "internetDisconnect"];

/**
 * PATCH /api/exams/:examId/monitoring-rules — Requirement A: monitoringRules
 * existed on ExamSession but there was no controller/route that could ever
 * write to it, so "disable fullscreen lock for this exam" was impossible
 * despite the schema supporting it. This lets an examiner assigned to the
 * session toggle any subset of the rules; unlisted keys are left untouched.
 */
const updateMonitoringRules = asyncHandler(async (req, res) => {
  if (!req.examiner) throw new ApiError(403, "Examiner profile not found for this account");

  const updates = {};
  for (const key of MONITORING_RULE_KEYS) {
    if (typeof req.body?.[key] === "boolean") {
      updates[`monitoringRules.${key}`] = req.body[key];
    }
  }
  if (Object.keys(updates).length === 0) {
    throw new ApiError(400, `No valid monitoringRules fields provided (expected one of: ${MONITORING_RULE_KEYS.join(", ")})`);
  }

  const session = await ExamSession.findOneAndUpdate(
    {
      examCode: req.params.examId,
      institute: req.user.institute,
      $or: [{ examiner: req.user._id }, { department: req.examiner.department }],
    },
    { $set: updates },
    { new: true },
  ).lean();

  if (!session) throw new ApiError(404, "Exam session not found or not accessible to this examiner");

  return res.status(200).json(new ApiResponse(200, session.monitoringRules, "Monitoring rules updated"));
});

module.exports = { getAllExams, toExaminerExamSummary, updateMonitoringRules };
