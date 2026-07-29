// ─── Domain / auth constants ──────────────────────────────────────────────────

const ROLES = Object.freeze({
    SUPER_ADMIN: "super_admin",
    INSTITUTE_ADMIN: "institute_admin",
    DEPARTMENT_ADMIN: "department_admin",
    EXAM_COORDINATOR: "exam_coordinator",
    SUBJECT_COORDINATOR: "subject_coordinator",
    EXAMINER: "examiner",
    TEACHER: "teacher",
    STUDENT: "student",
});

const ALL_ROLES = Object.values(ROLES);

const FACULTY_DESIGNATIONS = Object.freeze([
    "Professor",
    "Associate Professor",
    "Assistant Professor",
    "Lecturer",
    "Head of Department",
]);

const STATUS = Object.freeze({
    ACTIVE: "Active",
    INACTIVE: "Inactive",
});

const SUBJECT_TYPES = Object.freeze({
    CORE: "core",
    ELECTIVE: "elective",
});

// An Examiner record either wraps an existing Faculty member being given
// Examiner-portal access, or is a brand new examiner (typically a PhD
// scholar) who isn't on the Faculty list at all.
const EXAMINER_SOURCES = Object.freeze({
    FACULTY: "faculty",
    PHD_SCHOLAR: "phd_scholar",
});

// ─── Question / paper constants (from formating/constants.js) ─────────────────

// Question types, mirrored 1:1 from the frontend's questionTypes.js so the
// bank/paper schemas validate against exactly what the UI can author.
const QUESTION_TYPES = [
    "mcq",
    "msq",
    "fillblank",
    "subjective",
    "image",
    "coding",
    "sql",
    "devops",
];

const AUTO_GRADED_TYPES = ["mcq", "msq", "fillblank", "coding", "sql"];
const TEACHER_EVAL_TYPES = ["subjective", "image", "devops"];
const TEST_CASE_TYPES = ["coding", "sql"];

const COMPILERS = [
    "C",
    "Java",
    "Python",
    "C++",
    "JavaScript",
    "DevOps Script",
    "SQL",
];

const DIFFICULTIES = ["Easy", "Medium", "Hard"];

// Paper lifecycle. 'draft' -> 'awaiting_approval' -> 'scheduled' -> 'completed'.
const PAPER_STATUSES = ["draft", "awaiting_approval", "scheduled", "completed"];
const APPROVAL_STATUSES = ["Pending", "Approved", "Changes Requested"];

const ANSWER_STATUSES = ["auto", "pending", "evaluated"];

function needsTeacherEvaluation(type) {
    return TEACHER_EVAL_TYPES.includes(type);
}

function isTestCaseType(type) {
    return TEST_CASE_TYPES.includes(type);
}

// Server-side ceiling on how many log events a single feed query can return
// (the examiner UI paginates/virtualizes on top of this).
const MAX_FEED_ENTRIES = 200;

// Proctoring event kinds the student portal can report via the
// `student_log` socket event (see utils/socket.js). Used to validate/score
// incoming events instead of trusting whatever `type`/`priority` the client
// sends — every one of these is a REAL signal captured live in the exam
// window (ExamWindow.jsx), never a simulated/mock one.
const PROCTORING_EVENTS = Object.freeze({
    'tab-switch':      { label: 'Tab switch / app switch',   priority: 'high',   scoreDelta: 0, terminates: true },
    'fullscreen-exit': { label: 'Exited full-screen',        priority: 'high',   scoreDelta: 4, terminates: false },
    'fullscreen-timeout': { label: 'Failed to return to full-screen', priority: 'high', scoreDelta: 10, terminates: true },
    'screen-share':    { label: 'Screen sharing detected',   priority: 'high',   scoreDelta: 0, terminates: true },
    'window-blur':     { label: 'Window lost focus',         priority: 'high',   scoreDelta: 0, terminates: true },
    copy:              { label: 'Copy attempt',              priority: 'medium', scoreDelta: 1, terminates: false },
    cut:               { label: 'Cut attempt',               priority: 'medium', scoreDelta: 1, terminates: false },
    paste:             { label: 'Paste attempt',             priority: 'medium', scoreDelta: 1, terminates: false },
    'right-click':     { label: 'Right-click / context menu',priority: 'low',    scoreDelta: 1, terminates: false },
    devtools:          { label: 'Developer tools detected',  priority: 'high',   scoreDelta: 0, terminates: true },
    'internet-disconnect': { label: 'Internet connection lost', priority: 'high', scoreDelta: 0, terminates: true },
});

// Single source of truth for the score/flag-count ceilings that decide when
// a session gets interrupted/terminated. Previously duplicated as literal
// `>= 10` / `> 5` checks in utils/socket.js and as separate
// FLAG_POINTS_LIMIT/TOTAL_FLAGS_COUNT_LIMIT constants in the frontend's
// ExamWindow.jsx — all three could silently drift apart. Now the backend
// exposes this object (see student_portal.controller.js's
// `proctoring.thresholds`) and the frontend reads it instead of
// hardcoding its own copy.
const THRESHOLDS = Object.freeze({
    FLAG_POINTS_LIMIT: 10,
    TOTAL_FLAGS_COUNT_LIMIT: 5,
});

// Maps a PROCTORING_EVENTS kind to the ExamSession.monitoringRules toggle
// that governs whether it's enforced for a given exam/session. A kind with
// no entry here isn't configurable per exam — it's always enforced
// (currently window-blur, screen-share, right-click). Adding a new
// configurable check means adding one line here, not touching every place
// that scores/handles proctoring events.
const EVENT_RULE_MAP = Object.freeze({
    'tab-switch': 'tabSwitch',
    'fullscreen-exit': 'fullscreenExit',
    'fullscreen-timeout': 'fullscreenExit',
    copy: 'copyPaste',
    cut: 'copyPaste',
    paste: 'copyPaste',
    devtools: 'devTools',
    'internet-disconnect': 'internetDisconnect',
});

// Requirement 5: per-exam, per-student attendance gate. An examiner must
// mark a student "present" before that student's exam-start endpoint will
// let them in — see ExamSession.attendance / exam.controller.js's
// getExamAttendance/markAttendance, and student_portal.controller.js's
// getExamQuestions gate.
const ATTENDANCE_STATUSES = Object.freeze({
    PENDING: "pending",
    PRESENT: "present",
    ABSENT: "absent",
});

module.exports = {
    ROLES,
    ALL_ROLES,
    FACULTY_DESIGNATIONS,
    STATUS,
    SUBJECT_TYPES,
    EXAMINER_SOURCES,
    QUESTION_TYPES,
    AUTO_GRADED_TYPES,
    TEACHER_EVAL_TYPES,
    TEST_CASE_TYPES,
    COMPILERS,
    DIFFICULTIES,
    PAPER_STATUSES,
    APPROVAL_STATUSES,
    ANSWER_STATUSES,
    needsTeacherEvaluation,
    isTestCaseType,
    MAX_FEED_ENTRIES,
    PROCTORING_EVENTS,
    THRESHOLDS,
    EVENT_RULE_MAP,
    ATTENDANCE_STATUSES,
};
