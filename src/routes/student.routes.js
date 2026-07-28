const { Router } = require("express");
const {
    getAllStudents,
    terminateStudent,
    resumeStudent,
} = require("../controllers/student.controller");

const router = Router();

// GET  /api/students
router.get("/", getAllStudents);

// PATCH /api/students/:id/terminate  — body: { reason }
router.patch("/:id/terminate", terminateStudent);

// PATCH /api/students/:id/resume
router.patch("/:id/resume", resumeStudent);

module.exports = router;
