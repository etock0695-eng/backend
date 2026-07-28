const mongoose = require("mongoose");
const bcrypt = require("bcrypt"); // bcrypt and bcryptjs are API-compatible; bcrypt is already in package.json
const { ALL_ROLES } = require("../constants");

/**
 * Single auth table for EVERY portal (super_admin, institute_admin,
 * department_admin, exam_coordinator, subject_coordinator, examiner,
 * teacher, student). Keeping one collection means one login endpoint,
 * one JWT shape, and one place to enforce password hashing/rotation for
 * the whole platform, instead of eight parallel auth systems.
 *
 * `profileRef`/`profileModel` optionally point at the richer role-specific
 * document (e.g. a Faculty or Student record) so a User row can stay thin
 * while Faculty/Student keep the department-admin-facing fields (phone,
 * roll number, designation, etc.).
 */
const userSchema = new mongoose.Schema(
    {
        name: { type: String, required: true, trim: true },
        email: {
            type: String,
            required: true,
            trim: true,
            lowercase: true,
            unique: true,
            index: true,
        },
        password: { type: String, required: true, select: false },
        role: { type: String, enum: ALL_ROLES, required: true, index: true },

        // Scoping — populated depending on role. A super_admin has neither;
        // an institute_admin has only institute; everyone below that has both.
        institute: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Institute",
            default: null,
            index: true,
        },
        department: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Department",
            default: null,
            index: true,
        },

        // Points at the Faculty, Student, Examiner, or ExamCoordinator document
        // with the role-specific profile fields, once those roles get their
        // own portals.
        profileModel: {
            type: String,
            enum: ["Faculty", "Student", "Examiner", "ExamCoordinator", null],
            default: null,
        },
        profileRef: {
            type: mongoose.Schema.Types.ObjectId,
            refPath: "profileModel",
            default: null,
        },

        mustChangePassword: { type: Boolean, default: false },
        status: { type: String, enum: ["Active", "Inactive"], default: "Active" },
        lastLoginAt: { type: Date, default: null },
    },
    { timestamps: true },
);

userSchema.pre("save", async function hashPassword() {
    if (!this.isModified("password")) return;
    this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
    return bcrypt.compare(candidate, this.password);
};

userSchema.methods.toSafeJSON = function toSafeJSON() {
    const obj = this.toObject();
    delete obj.password;
    return obj;
};

const User = mongoose.model("User", userSchema);
module.exports = User;
