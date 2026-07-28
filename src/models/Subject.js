const mongoose = require("mongoose");
const { SUBJECT_TYPES } = require("../constants");

/**
 * Subject — belongs to a Semester. `type: 'core'` subjects implicitly
 * cover every student in the semester (computed at read time, same as
 * the frontend mock comment specifies, so it never goes stale as
 * students are added/removed). `type: 'elective'` subjects store an
 * explicit roster in `electiveStudents`.
 *
 * `teacher`/`coordinator` point at Faculty today. Later, the Exam
 * Coordinator / Subject Coordinator / Teacher / Examiner portals will
 * hang exam papers, evaluations, and monitoring sessions off this same
 * Subject document.
 */
const subjectSchema = new mongoose.Schema(
  {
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

    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    credits: { type: Number, default: 3, min: 1, max: 10 },
    type: {
      type: String,
      enum: Object.values(SUBJECT_TYPES),
      default: SUBJECT_TYPES.CORE,
    },

    teacher: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Faculty",
      default: null,
    },
    coordinator: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Faculty",
      default: null,
    },

    electiveStudents: [
      { type: mongoose.Schema.Types.ObjectId, ref: "Student" },
    ],
  },
  { timestamps: true },
);

subjectSchema.index({ semester: 1, code: 1 }, { unique: true });

module.exports = mongoose.model("Subject", subjectSchema);
