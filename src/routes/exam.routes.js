const { Router } = require("express");
const { getAllExams, updateMonitoringRules, getExamAttendance, markAttendance } = require("../controllers/exam.controller");

const router = Router();

// GET /api/exams
router.get("/", getAllExams);

// PATCH /api/exams/:examId/monitoring-rules
router.patch("/:examId/monitoring-rules", updateMonitoringRules);

// GET /api/exams/:examId/attendance — roster + current attendance status
router.get("/:examId/attendance", getExamAttendance);

// PATCH /api/exams/:examId/attendance — body: { studentId | studentIds, status }
router.patch("/:examId/attendance", markAttendance);

module.exports = router;
