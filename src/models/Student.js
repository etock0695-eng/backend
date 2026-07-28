const mongoose = require("mongoose");
const { STATUS } = require("../constants");

/**
 * Student — created by the Department Admin (manually or via bulk sheet
 * upload) into a specific Semester. `email`/`tempPassword` are generated
 * server-side exactly like the frontend mock described:
 * <rollNumber>@<deptDomain> + a random temp password.
 *
 * `tempPasswordHash` backs the real login (student portal);
 * `tempPasswordPlain` is kept ONLY so the HOD can view/export it once
 * right after creation. Clear `tempPasswordPlain` after first login in production.
 *
 * The fields below `mustChangePassword` are live-monitoring extensions
 * specific to the exam proctoring portal and are not part of the canonical
 * formating/Student.js schema. They will migrate to an ExamSession model
 * in a future phase.
 */
const studentSchema = new mongoose.Schema(
    {
        // ── Enrollment / identity fields ──────────────────────────────────────
        department: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Department",
            required: true,
            index: true,
        },
        semester: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Semester",
            required: true,
            index: true,
        },
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },

        roll: { type: String, required: true, trim: true },
        name: { type: String, required: true, trim: true },
        email: { type: String, required: true, trim: true, lowercase: true },

        // Hidden from normal queries (select: false). tempPasswordPlain is shown
        // once to the HOD on account creation and cleared after first login.
        tempPasswordHash: { type: String, select: false },
        tempPasswordPlain: { type: String, select: false }, // shown once to HOD, see note above
        mustChangePassword: { type: Boolean, default: true },

        status: { type: String, enum: Object.values(STATUS), default: STATUS.ACTIVE },

        // ── Exam-session tracking (live monitoring portal) ────────────────────
        // Human-readable session ID (e.g. "STU-2291") used as the lookup key
        // in monitoring controllers and the frontend. Sparse so enrollment-only
        // records without a session can still be created.
        id: { type: String, unique: true, sparse: true, trim: true },

        examId: { type: String, trim: true, default: null },
        examTitle: { type: String, trim: true, default: null },
        hall: { type: String, trim: true, default: null },
        suspicionScore: { type: Number, default: 0, min: 0, max: 99 },
        flagCount: { type: Number, default: 0, min: 0 },
        lastEvent: { type: String, default: "" },
        timeRemaining: { type: String, default: "" },
        terminationReason: { type: String, default: null },
        interruptedAt: { type: String, default: null },
        interruptionReason: { type: String, default: null },
        progressAtInterrupt: { type: String, default: null },
        recoveryCount: { type: Number, default: 0 },

        // Session status extends the account STATUS values with live-monitoring states
        sessionStatus: {
            type: String,
            enum: ["active", "interrupted", "terminated", null],
            default: null,
        },
    },
    {
        timestamps: true,
        toJSON: {
            transform(doc, ret) {
                delete ret._id;
                delete ret.__v;
                delete ret.tempPasswordHash;
                delete ret.tempPasswordPlain;
                return ret;
            },
        },
    },
);

// Composite unique index: one roll number per department
studentSchema.index({ department: 1, roll: 1 }, { unique: true });

const Student = mongoose.model("Student", studentSchema);
module.exports = { Student };
