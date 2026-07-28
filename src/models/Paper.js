const mongoose = require('mongoose');
const { questionContentFields } = require('./schemas/questionContent');
const { PAPER_STATUSES, APPROVAL_STATUSES } = require('../constants');

/**
 * A question as it sits inside a Paper — an immutable SNAPSHOT of the
 * content (same fields as Question) taken at the moment it was added to
 * the paper, plus:
 *   - `questionId`   a short human id scoped to the paper (e.g. "EX2201-Q5"),
 *                     which is what Submissions/Evaluation/Results address
 *                     answers by — matches the frontend's `answer.questionId`.
 *   - `questionRef`  ObjectId back to the Question bank document this was
 *                     copied from, or null if it was authored directly in
 *                     the Paper Builder / parsed from an uploaded PDF/DOCX.
 *
 * Snapshotting (rather than just storing questionRef and populating) is
 * deliberate: a paper that's already scheduled/completed must never change
 * just because a teacher later edits the bank question it came from — exam
 * fairness depends on every enrolled student seeing byte-identical content,
 * and a submission's grading needs the exact wording/marks/test cases that
 * were live at exam time, not whatever the bank looks like today.
 */
const paperQuestionSchema = new mongoose.Schema(
  {
    questionId: { type: String, required: true }, // "EX2201-Q5"
    questionRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Question', default: null },
    ...questionContentFields(),
  },
  { _id: false }
);

const paperSchema = new mongoose.Schema(
  {
    institute: { type: mongoose.Schema.Types.ObjectId, ref: 'Institute', required: true, index: true },
    department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true },
    subject: { type: mongoose.Schema.Types.ObjectId, ref: 'Subject', required: true, index: true },
    course: { type: String, required: true, trim: true, uppercase: true }, // denormalized Subject.code

    examCode: { type: String, required: true, index: true }, // human-facing "EX-2201"
    title: { type: String, required: true, trim: true },

    status: { type: String, enum: PAPER_STATUSES, default: 'draft', index: true },
    duration: { type: Number, required: true, min: 1 }, // minutes
    totalMarks: { type: Number, required: true, min: 0 },
    instructions: { type: String, default: '' },

    date: { type: String, default: '—' }, // kept as display string, e.g. "2026-07-14"
    time: { type: String, default: '—' },
    students: { type: Number, default: 0 },

    subCoordinatorStatus: { type: String, enum: APPROVAL_STATUSES, default: 'Pending' },
    subCoordinatorComment: { type: String, default: null },
    subCoordinatorCommentAt: { type: Date, default: null },

    examCoordinatorStatus: { type: String, enum: APPROVAL_STATUSES, default: 'Pending' },
    examCoordinatorComment: { type: String, default: null },
    examCoordinatorCommentAt: { type: Date, default: null },

    questions: { type: [paperQuestionSchema], default: [] },

    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'Faculty', required: true },
    publishedAt: { type: Date, default: null }, // results-published timestamp
  },
  { timestamps: true }
);

paperSchema.index({ institute: 1, examCode: 1 }, { unique: true });

module.exports = mongoose.model('Paper', paperSchema);
