const { Student } = require("../models/Student");
const { LogEvent } = require("../models/LogEvent");
const Paper = require("../models/Paper");
const { ExamSession } = require("../models/ExamSession");
const { ApiError } = require("../utils/apiError");
const { ApiResponse } = require("../utils/apiResponse");
const { asyncHandler } = require("../utils/asyncHandler");

/**
 * Resolves the exam codes this examiner has access to, based on ExamSession assignments
 * (or fallback to department if not explicitly assigned).
 * Every students/logs endpoint below is scoped to this set.
 */
async function assignedExamCodes(req) {
  if (!req.examiner) throw new ApiError(403, "Examiner profile not found for this account");
  const sessions = await ExamSession.find({
    institute: req.user.institute,
    $or: [
      { examiner: req.user._id },
      { department: req.examiner.department }
    ]
  })
    .select("examCode")
    .lean();
  return sessions.map((s) => s.examCode);
}

/**
 * GET /api/students
 * Returns only students currently/previously sitting one of THIS examiner's
 * assigned exams — driven by the live exam session fields on Student
 * (examId/sessionStatus/suspicionScore/etc.), which are written for real by
 * the socket layer as students actually connect and get flagged (see
 * utils/socket.js), never seeded/mocked.
 */
const getAllStudents = asyncHandler(async (req, res) => {
  const examCodes = await assignedExamCodes(req);
  const students = await Student.find({
    department: req.examiner.department,
    examId: { $in: examCodes },
    sessionStatus: { $ne: null }, // only students who actually have a live/finished session
  }).lean();

  const mappedStudents = students.map((s) => ({
    ...s,
    id: s._id,
    status: s.sessionStatus,
    sessionStatus: undefined,
  }));
  return res.status(200).json(new ApiResponse(200, mappedStudents, "Students fetched"));
});

/**
 * PATCH /api/students/:id/terminate
 * Body: { reason } — required, 400 if missing or blank.
 * Requirement 5: full-screen exit (or any other proctoring hard-stop) ends
 * the attempt for good — this endpoint is also what the socket layer calls
 * into when a student self-reports a terminating violation (see socket.js),
 * as well as what an examiner can trigger manually from the monitoring UI.
 */
const terminateStudent = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { reason } = req.body;

  if (!reason || !reason.trim()) {
    throw new ApiError(400, "Termination reason is required");
  }

  const examCodes = await assignedExamCodes(req);
  const student = await Student.findOneAndUpdate(
    { _id: id, examId: { $in: examCodes } },
    { sessionStatus: "terminated", terminationReason: reason.trim() },
    { returnDocument: "after", runValidators: true },
  ).lean();

  if (!student) {
    throw new ApiError(404, `Student ${id} not found among your assigned exams`);
  }

  student.status = student.sessionStatus;
  delete student.sessionStatus;

  return res.status(200).json(new ApiResponse(200, student, "Session terminated"));
});

/**
 * PATCH /api/students/:id/resume
 * Clears interruption fields, sets status → "active".
 * Also appends a "Resumed from checkpoint" log entry.
 */
const resumeStudent = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const examCodes = await assignedExamCodes(req);

  const student = await Student.findOne({ _id: id, examId: { $in: examCodes } });
  if (!student) {
    throw new ApiError(404, `Student ${id} not found among your assigned exams`);
  }

  student.sessionStatus = "active";
  student.lastEvent = "Resumed from checkpoint after interruption.";
  student.interruptedAt = null;
  student.interruptionReason = null;
  student.progressAtInterrupt = null;
  student.timeRemaining = "paused";
  student.suspicionScore = 0;
  student.flagCount = 0;
  await student.save();

  const now = new Date();
  const timestamp = now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const eventId = `RES-${id}-${Date.now()}`;
  await LogEvent.create({
    id: eventId,
    studentId: student._id,
    studentName: student.name,
    examTitle: student.examTitle,
    type: "Session resumed",
    priority: "low",
    timestamp,
    note: "Resumed from checkpoint after interruption.",
  });

  const safeStudent = student.toJSON();
  safeStudent.status = safeStudent.sessionStatus;
  delete safeStudent.sessionStatus;

  return res.status(200).json(new ApiResponse(200, safeStudent, "Session resumed successfully"));
});

module.exports = { getAllStudents, terminateStudent, resumeStudent, assignedExamCodes };