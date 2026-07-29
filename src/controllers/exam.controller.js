const Paper = require("../models/Paper");
const Subject = require("../models/Subject");
const { ExamSession } = require("../models/ExamSession");
const { Student } = require("../models/Student");
const { ApiResponse } = require("../utils/apiResponse");
const { ApiError } = require("../utils/apiError");
const { asyncHandler } = require("../utils/asyncHandler");
const { isLive, hasEnded, parseWindowStart } = require("../utils/examTiming");
const { ATTENDANCE_STATUSES } = require("../constants");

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

/**
 * Resolves the ExamSession for :examId scoped to this examiner (explicitly
 * assigned, or same department as fallback — matches every other endpoint
 * in this file/student.controller.js). Returns the paper's subject alongside
 * so attendance handlers can compute the enrolled-student roster without a
 * second round trip for access-checking.
 */
async function findAccessibleSession(req) {
  if (!req.examiner) throw new ApiError(403, "Examiner profile not found for this account");

  // Resolve via the Paper first (examCode -> paper._id -> session), the same
  // path student_portal.controller.js uses for getExamById/getExamQuestions.
  // ExamSession.examCode is only `index: true`, not `unique: true` (neither
  // is Paper.examCode) — matching on the examCode string directly, like this
  // used to, could in principle resolve a *different* ExamSession than the
  // one the student's own attendance check reads (which always goes through
  // paper._id), so an examiner's attendance write could silently land on the
  // wrong document and never be visible to the student. Anchoring both sides
  // on paper._id guarantees they always agree.
  const paper = await Paper.findOne({
    examCode: req.params.examId,
    institute: req.user.institute,
  }).lean();
  if (!paper) {
    throw new ApiError(404, "Exam session not found or not accessible to this examiner");
  }

  const session = await ExamSession.findOne({
    paper: paper._id,
    $or: [{ examiner: req.user._id }, { department: req.examiner.department }],
  }).populate("paper");

  if (!session || !session.paper) {
    throw new ApiError(404, "Exam session not found or not accessible to this examiner");
  }
  return session;
}

/**
 * Requirement 5: computes the roster of students eligible to sit this exam,
 * the same way the student portal decides who can even see the paper
 * (Subject.type === 'core' → everyone in that semester, 'elective' → the
 * explicit electiveStudents list) — so the attendance sheet an examiner
 * marks against is never a stale/hand-maintained list.
 */
async function resolveRoster(paper) {
  const subject = await Subject.findById(paper.subject).lean();
  if (!subject) throw new ApiError(404, "Subject for this exam could not be resolved");

  if (subject.type === "elective") {
    return Student.find({ _id: { $in: subject.electiveStudents } })
      .select("name roll email")
      .sort({ roll: 1 })
      .lean();
  }
  return Student.find({ department: paper.department, semester: subject.semester })
    .select("name roll email")
    .sort({ roll: 1 })
    .lean();
}

/**
 * GET /api/exams/:examId/attendance — roster + each student's current
 * attendance status for this exam. A student with no entry in
 * ExamSession.attendance yet reads as "pending" (nobody has marked them),
 * never "absent" by default — an examiner has to make that call explicitly.
 */
const getExamAttendance = asyncHandler(async (req, res) => {
  const session = await findAccessibleSession(req);
  const roster = await resolveRoster(session.paper);

  const statusByStudent = new Map(
    (session.attendance || []).map((a) => [String(a.student), a.status]),
  );

  const data = roster.map((s) => ({
    studentId: String(s._id),
    name: s.name,
    roll: s.roll,
    status: statusByStudent.get(String(s._id)) || ATTENDANCE_STATUSES.PENDING,
  }));

  return res.status(200).json(new ApiResponse(200, data, "Attendance fetched"));
});

/**
 * PATCH /api/exams/:examId/attendance
 * Body: { studentId, status } for a single student, or { studentIds: [...],
 * status } to mark several at once (e.g. "mark all present"). This is the
 * gate `getExamQuestions` (student_portal.controller.js) checks before
 * letting a student start — see that file for the enforcement side.
 */
const markAttendance = asyncHandler(async (req, res) => {
  const { studentId, studentIds, status } = req.body;

  if (!Object.values(ATTENDANCE_STATUSES).includes(status)) {
    throw new ApiError(400, `status must be one of: ${Object.values(ATTENDANCE_STATUSES).join(", ")}`);
  }

  const ids = Array.isArray(studentIds) && studentIds.length ? studentIds : (studentId ? [studentId] : []);
  if (!ids.length) {
    throw new ApiError(400, "studentId or studentIds is required");
  }

  const session = await findAccessibleSession(req);

  // Only allow marking students who are actually on this exam's roster —
  // stops an examiner from writing an attendance row for an arbitrary
  // student id that has nothing to do with this exam/subject.
  const roster = await resolveRoster(session.paper);
  const rosterIds = new Set(roster.map((s) => String(s._id)));
  const invalid = ids.filter((id) => !rosterIds.has(String(id)));
  if (invalid.length) {
    throw new ApiError(400, `Student(s) not enrolled in this exam: ${invalid.join(", ")}`);
  }

  const now = new Date();
  for (const id of ids) {
    const existing = session.attendance.find((a) => String(a.student) === String(id));
    if (existing) {
      existing.status = status;
      existing.markedAt = now;
    } else {
      session.attendance.push({ student: id, status, markedAt: now });
    }
  }
  await session.save();

  const statusByStudent = new Map(session.attendance.map((a) => [String(a.student), a.status]));
  const data = roster.map((s) => ({
    studentId: String(s._id),
    name: s.name,
    roll: s.roll,
    status: statusByStudent.get(String(s._id)) || ATTENDANCE_STATUSES.PENDING,
  }));

  return res.status(200).json(new ApiResponse(200, data, "Attendance updated"));
});

module.exports = { getAllExams, toExaminerExamSummary, updateMonitoringRules, getExamAttendance, markAttendance };
