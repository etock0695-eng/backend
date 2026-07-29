const Paper = require("../models/Paper");
const Subject = require("../models/Subject");
const { ExamSession } = require("../models/ExamSession");
const { Student } = require("../models/Student");
const Submission = require("../models/Submission");
const { ApiError } = require("../utils/apiError");
const { ApiResponse } = require("../utils/apiResponse");
const { asyncHandler } = require("../utils/asyncHandler");
const { gradeAnswer, sanitizeQuestionForStudent } = require("../utils/grading");
const { isLive, hasEnded, parseWindowStart } = require("../utils/examTiming");
const { PROCTORING_EVENTS, THRESHOLDS, ATTENDANCE_STATUSES } = require("../constants");

/**
 * Requirement 5: a student with no entry in ExamSession.attendance for
 * themselves hasn't been looked at yet by an examiner, which reads as
 * "pending" — never "absent" by default. See exam.controller.js's
 * getExamAttendance/markAttendance for how an examiner writes these.
 */
function getAttendanceStatus(session, studentId) {
  if (!session) return ATTENDANCE_STATUSES.PENDING;
  const entry = (session.attendance || []).find((a) => String(a.student) === String(studentId));
  return entry ? entry.status : ATTENDANCE_STATUSES.PENDING;
}

// Falls back to "everything on" when an exam has no ExamSession (or the
// session predates the monitoringRules field) — matches the previous
// always-everything-on behavior for exams that haven't been configured.
const DEFAULT_MONITORING_RULES = Object.freeze({
  tabSwitch: true,
  fullscreenExit: true,
  copyPaste: true,
  devTools: true,
  internetDisconnect: true,
});

/**
 * Requirement A: point values/thresholds used to live hardcoded in three
 * separate places (backend constants, backend socket.js literals, frontend
 * ExamWindow.jsx) with nothing keeping them in sync. This is now the one
 * place the student portal hands that config to the exam window — the
 * frontend reads it instead of maintaining its own copy, and per-exam
 * monitoringRules (also previously never read anywhere) ride along so the
 * exam window can skip listeners for checks this exam has turned off.
 */
function buildProctoringConfig(session) {
  return {
    events: PROCTORING_EVENTS,
    thresholds: THRESHOLDS,
    monitoringRules: session?.monitoringRules || DEFAULT_MONITORING_RULES,
  };
}

/**
 * Every question paper a student can ever see comes straight out of the
 * Teacher Portal's `papers` collection (see models/Paper.js) — there is no
 * separate/mock question set for the student portal. Only teacher-approved
 * papers (`status` scheduled or completed) are ever exposed here; drafts and
 * papers still awaiting coordinator approval are invisible to students,
 * exactly as they are to the rest of the institute.
 */
const VISIBLE_STATUSES = ["scheduled", "completed", "live"];

function paperWindowHasPassed(paper) {
  if (!paper.date || paper.date === "—") return false;
  const dateTime = new Date(`${paper.date}T${(paper.time || "00:00").padStart(5, "0")}:00`);
  if (Number.isNaN(dateTime.getTime())) return false;
  const endsAt = new Date(dateTime.getTime() + (paper.duration || 0) * 60 * 1000);
  return Date.now() > endsAt.getTime();
}

function paperWindowHasStarted(paper) {
  if (!paper.date || paper.date === "—") return true; // no schedule info — treat as open
  const dateTime = new Date(`${paper.date}T${(paper.time || "00:00").padStart(5, "0")}:00`);
  if (Number.isNaN(dateTime.getTime())) return true;
  return Date.now() >= dateTime.getTime();
}

/**
 * Resolves the student-facing status of a paper. A completed Submission
 * always wins — once a student has submitted, the exam is "completed" for
 * them for good, regardless of what happens to the paper's own lifecycle
 * afterwards (requirement 6: a submitted exam is never re-offered).
 */
// The frontend only ever renders three exam-card states — scheduled, live,
// completed — so "the window closed but the student never submitted" is
// reported as `completed` too, just with `missed: true` alongside it, so a
// future UI change can distinguish "completed" from "missed" without another
// backend change.
function examStatusFor(paper, hasSubmission) {
  if (hasSubmission) return "completed";
  
  if (!paperWindowHasStarted(paper)) return "scheduled";
  
  if (paper.status === "completed") return "completed"; // window closed, never submitted → missed
  
  if (paperWindowHasPassed(paper)) return "completed"; // missed
  
  return "live";
}

function toStudentExamSummary(paper, hasSubmission, hall, proctoring, attendance) {
  const status = examStatusFor(paper, hasSubmission);
  
  let endTime = null;
  if (paper.date && paper.time && paper.duration) {
    const start = parseWindowStart(paper);
    if (start) {
      endTime = new Date(start.getTime() + paper.duration * 60 * 1000).toISOString();
    }
  }

  return {
    id: paper.examCode,
    title: paper.title,
    course: paper.course,
    date: paper.date,
    time: paper.time,
    duration: paper.duration,
    endTime,
    totalMarks: paper.totalMarks,
    hall: hall || "—",
    questionCount: (paper.questions || []).length,
    status,
    missed: status === "completed" && !hasSubmission,
    // Requirement 5: lets the frontend show "waiting for attendance" /
    // "marked absent" state on the exam-detail/instructions screens instead
    // of only finding out when the (real, server-enforced) gate in
    // getExamQuestions below rejects the start request.
    attendance: attendance || ATTENDANCE_STATUSES.PENDING,
    ...(proctoring ? { proctoring } : {}),
  };
}

async function getEnrolledSubjectIds(student) {
  const subjects = await Subject.find({
    $or: [
      { semester: student.semester, type: "core" },
      { electiveStudents: student._id },
    ],
  }).lean();
  return subjects.map((s) => s._id);
}

/** GET /api/student-portal/exams */
const getMyExams = asyncHandler(async (req, res) => {
  const student = req.student;
  if (!student) throw new ApiError(403, "Student profile not found for this account");

  const subjectIds = await getEnrolledSubjectIds(student);

  const papers = await Paper.find({
    institute: req.user.institute,
    subject: { $in: subjectIds },
    status: { $in: VISIBLE_STATUSES },
  }).lean();

  const sessions = await ExamSession.find({
    institute: req.user.institute,
    department: student.department,
  }).lean();
  const hallMap = new Map();
  const attendanceMap = new Map();
  sessions.forEach((s) => {
    hallMap.set(String(s.paper), s.hall);
    attendanceMap.set(String(s.paper), getAttendanceStatus(s, student._id));
  });

  const mySubmissions = await Submission.find({ institute: req.user.institute, student: student._id })
    .select("paper")
    .lean();
  const submittedPaperIds = new Set(mySubmissions.map((s) => String(s.paper)));

  const exams = papers.map((p) => toStudentExamSummary(
    p,
    submittedPaperIds.has(String(p._id)),
    hallMap.get(String(p._id)),
    null,
    attendanceMap.get(String(p._id)),
  ));
  return res.status(200).json(new ApiResponse(200, exams, "Exams fetched"));
});

/** GET /api/student-portal/exams/:examId */
const getExamById = asyncHandler(async (req, res) => {
  const student = req.student;
  const subjectIds = await getEnrolledSubjectIds(student);
  
  const paper = await Paper.findOne({
    institute: req.user.institute,
    examCode: req.params.examId,
    subject: { $in: subjectIds },
    status: { $in: VISIBLE_STATUSES },
  }).lean();

  if (!paper) throw new ApiError(404, "Exam not found");

  const session = await ExamSession.findOne({ paper: paper._id }).lean();

  const submission = await Submission.findOne({
    institute: req.user.institute,
    student: student._id,
    paper: paper._id,
  }).lean();

  return res.status(200).json(
    new ApiResponse(
      200,
      toStudentExamSummary(
        paper,
        !!submission,
        session?.hall,
        buildProctoringConfig(session),
        getAttendanceStatus(session, student._id),
      ),
      "Exam fetched",
    ),
  );
});

/** GET /api/student-portal/exams/:examId/questions */
const getExamQuestions = asyncHandler(async (req, res) => {
  const student = req.student;
  const subjectIds = await getEnrolledSubjectIds(student);

  const paper = await Paper.findOne({
    institute: req.user.institute,
    examCode: req.params.examId,
    subject: { $in: subjectIds },
    status: { $in: VISIBLE_STATUSES },
  }).lean();

  if (!paper) throw new ApiError(404, "Exam not found");

  // Requirement 6: an exam that's already been submitted can never be
  // (re)started — this blocks the question paper itself, not just the
  // submit endpoint, so a student can't even re-enter the exam window.
  const alreadySubmitted = await Submission.exists({
    institute: req.user.institute,
    student: student._id,
    paper: paper._id,
  });
  if (alreadySubmitted) {
    throw new ApiError(409, "You have already submitted this exam. It cannot be attempted again.");
  }

  // Reset student live monitoring fields on new exam start
  const session = await ExamSession.findOne({ paper: paper._id }).lean();

  // Requirement 5: the actual enforcement point — an examiner must have
  // explicitly marked this student "present" for this exam (see
  // exam.controller.js's markAttendance) before the question paper is
  // handed over. "pending" and "absent" are both blocked, with distinct
  // messages so the student knows whether to go find their invigilator or
  // that they've already been marked absent.
  const attendanceStatus = getAttendanceStatus(session, student._id);
  if (attendanceStatus === ATTENDANCE_STATUSES.ABSENT) {
    throw new ApiError(403, "You have been marked absent for this exam. Contact your examiner if you believe this is a mistake.");
  }
  if (attendanceStatus !== ATTENDANCE_STATUSES.PRESENT) {
    throw new ApiError(403, "Your attendance hasn't been marked yet. Please check in with your examiner/invigilator before starting the exam.");
  }

  const updates = {
    examId: paper.examCode,
    examTitle: paper.title,
    hall: session?.hall || "—"
  };

  if (student.examId !== paper.examCode) {
    updates.flagCount = 0;
    updates.suspicionScore = 0;
    updates.sessionStatus = "active";
    updates.interruptedAt = null;
    updates.interruptionReason = null;
    updates.progressAtInterrupt = null;
    updates.lastEvent = "Session started";
    
    // Create LogEvent for started exam
    const now = new Date();
    const timestamp = [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, "0")).join(":");
    
    const LogEvent = require('../models/LogEvent').LogEvent;
    const logEvent = await LogEvent.create({
      id: `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      studentId: student._id,
      studentName: student.name,
      examTitle: paper.title,
      type: "Session started",
      priority: "low",
      timestamp,
      note: "Student entered the exam hall"
    });
    
    const { getIO } = require('../utils/socket');
    getIO().to("examiners").emit("new_log", logEvent.toJSON());
  }

  await Student.findByIdAndUpdate(student._id, updates);

  // Deterministic question scrambling based on student ID and exam ID
  function stringToSeed(str) {
      let h = 0;
      for (let i = 0; i < str.length; i++) h = Math.imul(31, h) + str.charCodeAt(i) | 0;
      return h;
  }
  function mulberry32(a) {
      return function() {
        var t = a += 0x6D2B79F5;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      }
  }

  const seed = stringToSeed(student._id.toString() + paper.examCode);
  const random = mulberry32(seed);

  let questions = (paper.questions || []).map(sanitizeQuestionForStudent);
  
  for (let i = questions.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [questions[i], questions[j]] = [questions[j], questions[i]];
  }
  return res.status(200).json(new ApiResponse(200, questions, "Questions fetched"));
});

/** POST /api/student-portal/exams/:examId/submit */
const submitExam = asyncHandler(async (req, res) => {
  const student = req.student;
  const { answers } = req.body; // { [questionId]: submittedValue }

  const subjectIds = await getEnrolledSubjectIds(student);

  const paper = await Paper.findOne({
    institute: req.user.institute,
    examCode: req.params.examId,
    subject: { $in: subjectIds },
    status: { $in: VISIBLE_STATUSES },
  }).lean();
  if (!paper) throw new ApiError(404, "Exam not found");

  const gradedAnswers = (paper.questions || []).map((q) =>
    gradeAnswer(q, (answers || {})[q.questionId]),
  );

  try {
    const submission = await Submission.create({
      institute: req.user.institute,
      student: student._id,
      roll: student.roll,
      studentName: student.name,
      paper: paper._id,
      paperTitle: paper.title,
      course: paper.course,
      submittedAt: new Date(),
      answers: gradedAnswers,
    });

    const LogEvent = require('../models/LogEvent').LogEvent;
    const now = new Date();
    const timestamp = [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, "0")).join(":");
    
    const logEvent = await LogEvent.create({
      id: `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      studentId: student._id,
      studentName: student.name,
      examTitle: paper.title,
      type: "Session submitted",
      priority: "low",
      timestamp,
      note: "Student successfully submitted the exam"
    });
    
    const { getIO } = require('../utils/socket');
    getIO().to("examiners").emit("new_log", logEvent.toJSON());

    // Also update student status to completed
    const updatedStudent = await Student.findByIdAndUpdate(student._id, {
      sessionStatus: null,
      lastEvent: "Session submitted",
    }, { returnDocument: "after" }).lean();
    
    updatedStudent.status = "completed"; // Mock status for frontend
    updatedStudent.id = updatedStudent._id;
    getIO().to("examiners").emit("student_updated", updatedStudent);

    return res.status(201).json(
      new ApiResponse(
        201,
        { ok: true, submittedAt: submission.submittedAt, status: "completed" },
        "Exam submitted",
      ),
    );
  } catch (err) {
    // Submission has a unique (institute, paper, student) index — this is
    // the DB-enforced backstop for requirement 6, in case of a race between
    // two tabs/devices both trying to submit at once.
    if (err.code === 11000) {
      throw new ApiError(409, "You have already submitted this exam. It cannot be attempted again.");
    }
    throw err;
  }
});

function gradeFor(score, total) {
  if (!total) return "—";
  const pct = (score / total) * 100;
  if (pct >= 90) return "A";
  if (pct >= 80) return "A-";
  if (pct >= 70) return "B+";
  if (pct >= 60) return "B";
  if (pct >= 50) return "C";
  return "F";
}

/** GET /api/student-portal/results */
const getMyResults = asyncHandler(async (req, res) => {
  const student = req.student;
  const submissions = await Submission.find({ institute: req.user.institute, student: student._id })
    .populate("paper", "examCode title totalMarks publishedAt")
    .sort({ submittedAt: -1 })
    .lean();

  const results = submissions
    .filter((s) => s.paper && s.published)
    .map((s) => {
      const score = s.answers.reduce((sum, a) => sum + (a.marks ?? 0), 0);
      const pendingCount = s.answers.filter((a) => a.status === "pending").length;
      return {
        examId: s.paper.examCode,
        title: s.paperTitle,
        score,
        total: s.paper.totalMarks,
        grade: gradeFor(score, s.paper.totalMarks),
        pendingEvaluation: pendingCount > 0,
        date: s.paper.publishedAt || s.submittedAt,
      };
    });

  return res.status(200).json(new ApiResponse(200, results, "Results fetched"));
});

/**
 * GET /api/student-portal/notifications
 * Derived live from real paper/submission state — never a static mock list.
 */
const getMyNotifications = asyncHandler(async (req, res) => {
  const student = req.student;
  const notifications = [];

  const recentlyScheduled = await Paper.find({
    institute: req.user.institute,
    department: student.department,
    status: "scheduled",
  })
    .sort({ updatedAt: -1 })
    .limit(5)
    .lean();
  for (const p of recentlyScheduled) {
    notifications.push({
      id: `sched-${p._id}`,
      type: "info",
      title: `${p.title} is scheduled for ${p.date} at ${p.time}.`,
      time: p.updatedAt,
      unread: true,
    });
  }

  const publishedSubmissions = await Submission.find({
    institute: req.user.institute,
    student: student._id,
    published: true,
  })
    .populate("paper", "title")
    .sort({ updatedAt: -1 })
    .limit(5)
    .lean();
  for (const s of publishedSubmissions) {
    notifications.push({
      id: `result-${s._id}`,
      type: "success",
      title: `Results for ${s.paperTitle} have been published.`,
      time: s.updatedAt,
      unread: true,
    });
  }

  notifications.sort((a, b) => new Date(b.time) - new Date(a.time));
  return res.status(200).json(new ApiResponse(200, notifications, "Notifications fetched"));
});

module.exports = {
  getMyExams,
  getExamById,
  getExamQuestions,
  submitExam,
  getMyResults,
  getMyNotifications,
};
