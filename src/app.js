const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");

// ─── Register all Mongoose models upfront ────────────────────────────────────
// This ensures refPath-based populate() (e.g. User.profileRef → "Examiner")
// never throws MissingSchemaError regardless of which route runs first.
require("./models/User");
require("./models/Examiner");
require("./models/Student");
require("./models/LogEvent");
require("./models/Paper");
require("./models/Submission");

const { verifyJWT } = require("./middlewares/auth.middleware");
const { ApiError } = require("./utils/apiError");

// Route modules
const authRoutes = require("./routes/auth.routes");
const studentRoutes = require("./routes/student.routes");
const studentPortalRoutes = require("./routes/student_portal.routes");
const feedRoutes = require("./routes/feed.routes");
const examRoutes = require("./routes/exam.routes");


const app = express();

// ─── CORS ────────────────────────────────────────────────────────────────────
app.use(
    cors({
        origin: process.env.CORS_ORIGIN || "http://localhost:5174",
        methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allowedHeaders: ["Content-Type", "Authorization"],
        credentials: true,
    }),
);

// ─── Body parsers ─────────────────────────────────────────────────────────────
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: true, limit: "16kb" }));
app.use(cookieParser());

// ─── Health check ─────────────────────────────────────────────────────────────
app.get("/health", (req, res) => {
    res.status(200).json({ status: "ok", service: "ExamSphere API" });
});

// ─── Public routes ────────────────────────────────────────────────────────────
app.use("/api/auth", authRoutes);

// ─── Protected routes (JWT required) ─────────────────────────────────────────
app.use("/api/students", verifyJWT, studentRoutes);
app.use("/api/student-portal", verifyJWT, studentPortalRoutes);
app.use("/api/feed", verifyJWT, feedRoutes);
app.use("/api/exams", verifyJWT, examRoutes);

// ─── 404 handler ─────────────────────────────────────────────────────────────
app.use((req, res, next) => {
    next(new ApiError(404, `Route ${req.method} ${req.path} not found`));
});

// ─── Global error handler ─────────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
    const statusCode = err.statusCode || 500;
    const message = err.message || "Internal server error";

    if (process.env.NODE_ENV !== "production") {
        console.error(`[${req.method} ${req.path}]`, err);
    }

    res.status(statusCode).json({
        success: false,
        statusCode,
        message,
        errors: err.errors || [],
    });
});

module.exports = app;
