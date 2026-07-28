const mongoose = require('mongoose');
const { testCasesSchema } = require('./schemas/questionContent');
const { ANSWER_STATUSES } = require('../constants');

/**
 * One answer inside a submission, addressed by `questionId` (matches
 * `paperQuestionSchema.questionId`). Shape is deliberately wide/optional so
 * a single schema covers every question type exactly like the frontend's
 * `STUDENT_SUBMISSIONS`/`RESULT_SUBMISSIONS` mock answers do:
 *   - mcq/msq:      selectedOption(s) / correctOption(s)
 *   - fillblank:    answerText / expectedAnswer
 *   - subjective:   answerText (+ teacher marks/feedback)
 *   - image:        answerText or an uploaded image URL, teacher-graded
 *   - coding:       submittedCode + testCaseResults (auto-graded)
 *   - sql:          submittedQuery + testCaseResults (auto-graded)
 *   - devops:       submittedCommand only, no test cases — always routed
 *                   to a teacher to read the scenario/model answer and
 *                   award marks manually, exactly like subjective/image
 *                   (see constants.js TEACHER_EVAL_TYPES/TEST_CASE_TYPES)
 *
 * `status`: 'auto' (mcq/msq/fillblank/coding/sql — never needs a teacher),
 * 'pending' (subjective/image/devops awaiting a mark), 'evaluated' (a
 * teacher has graded it; still editable).
 */
const testCaseResultSchema = new mongoose.Schema(
  {
    input: String,
    output: String,
    dbScript: String,
    expectedOutput: String,
    actualOutput: String,
    passed: { type: Boolean, default: false },
    marks: { type: Number, default: 0 },
  },
  { _id: false }
);

const testCaseResultsSchema = new mongoose.Schema(
  {
    visible: { type: [testCaseResultSchema], default: [] },
    hidden: { type: [testCaseResultSchema], default: [] },
  },
  { _id: false }
);

const answerSchema = new mongoose.Schema(
  {
    questionId: { type: String, required: true },
    type: { type: String, required: true },
    question: { type: String, required: true }, // snapshot of question text at submit time

    // mcq
    options: [String],
    selectedOption: String,
    correctOption: String,
    // msq
    selectedOptions: [String],
    correctOptions: [String],
    // fillblank
    answerText: String,
    expectedAnswer: String,
    // subjective / image also reuse answerText; image may add:
    imageUrl: String,
    // coding
    submittedCode: String,
    starterCode: String,
    // sql
    submittedQuery: String,
    // devops
    submittedCommand: String,

    compiler: String,
    solution: String, // model answer, shown to teacher during evaluation only

    maxMarks: { type: Number, required: true, min: 0 },
    marks: { type: Number, default: null },
    status: { type: String, enum: ANSWER_STATUSES, default: 'auto' },
    feedback: { type: String, default: '' },

    testCaseResults: { type: testCaseResultsSchema, default: undefined },
    caseMarks: { type: [Number], default: undefined }, // per-test-case awarded marks, teacher-adjustable
  },
  { _id: false }
);

const submissionSchema = new mongoose.Schema(
  {
    institute: { type: mongoose.Schema.Types.ObjectId, ref: 'Institute', required: true, index: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true, index: true },
    roll: { type: String, required: true },
    studentName: { type: String, required: true },

    paper: { type: mongoose.Schema.Types.ObjectId, ref: 'Paper', required: true, index: true },
    paperTitle: { type: String, required: true },
    course: { type: String, required: true },

    submittedAt: { type: Date, required: true },
    answers: { type: [answerSchema], default: [] },

    // A submission enters "Results" (as opposed to just "Evaluation") once
    // its paper is completed AND every teacher-eval answer has a mark, and
    // it's explicitly flagged `published` once the teacher hits Publish —
    // see resultsController.
    published: { type: Boolean, default: false },
  },
  { timestamps: true }
);

submissionSchema.index({ institute: 1, paper: 1, student: 1 }, { unique: true });

module.exports = mongoose.model('Submission', submissionSchema);
