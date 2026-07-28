const { Router } = require("express");
const { getAllExams, updateMonitoringRules } = require("../controllers/exam.controller");

const router = Router();

// GET /api/exams
router.get("/", getAllExams);

// PATCH /api/exams/:examId/monitoring-rules
router.patch("/:examId/monitoring-rules", updateMonitoringRules);

module.exports = router;
