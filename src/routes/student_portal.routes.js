const express = require("express");
const {
    getMyExams,
    getExamById,
    getExamQuestions,
    submitExam,
    getMyResults,
    getMyNotifications
} = require("../controllers/student_portal.controller");

const router = express.Router();

router.get("/exams", getMyExams);
router.get("/exams/:examId", getExamById);
router.get("/exams/:examId/questions", getExamQuestions);
router.post("/exams/:examId/submit", submitExam);

router.get("/results", getMyResults);
router.get("/notifications", getMyNotifications);

module.exports = router;
