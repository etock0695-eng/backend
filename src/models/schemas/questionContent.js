const mongoose = require("mongoose");
const { QUESTION_TYPES, COMPILERS, DIFFICULTIES } = require("../../constants");

// Coding: { input, output, marks }
const codingTestCaseSchema = new mongoose.Schema(
  {
    input: { type: String, default: "" },
    output: { type: String, default: "" },
    marks: { type: Number, default: 1, min: 0 },
  },
  { _id: false },
);

// SQL: { dbScript, expectedOutput, marks } — dbScript is the DDL/DML that
// builds the scratch database a student's query runs against.
const sqlTestCaseSchema = new mongoose.Schema(
  {
    dbScript: { type: String, default: "" },
    expectedOutput: { type: String, default: "" },
    marks: { type: Number, default: 1, min: 0 },
  },
  { _id: false },
);

// A single test-case sub-schema wide enough for both test-case-backed
// types (coding/sql) — kept as one flexible shape rather than two separate
// arrays-of-arrays so `testCases.visible` / `testCases.hidden` stay a
// single field name across every question type, matching the frontend's
// `testCases: { visible: [...], hidden: [...] }` exactly regardless of type.
// devops is NOT test-case-backed — see questionContentFields' `solution`
// field below; a devops question is just a scenario + a model answer,
// always open for a teacher to evaluate manually (see constants.js
// TEACHER_EVAL_TYPES / TEST_CASE_TYPES).
const testCaseSchema = new mongoose.Schema(
  {
    // coding
    input: String,
    output: String,
    // sql
    dbScript: String,
    expectedOutput: String,
    // shared
    marks: { type: Number, default: 1, min: 0 },
  },
  { _id: false },
);

const testCasesSchema = new mongoose.Schema(
  {
    visible: { type: [testCaseSchema], default: [] },
    hidden: { type: [testCaseSchema], default: [] },
  },
  { _id: false },
);

// The 'image' question type's attached diagram/figure. `dataUrl` holds the
// Cloudinary secure_url once uploaded (kept under this name — rather than
// e.g. `url` — purely so it drops straight into the frontend's existing
// `<img src={question.image.dataUrl}>` with zero frontend changes; see
// utils/images.js for the base64-in/hosted-URL-out swap). `publicId` is
// Cloudinary's asset id, kept so a later replace/remove can clean it up.
const imageSchema = new mongoose.Schema(
  {
    dataUrl: { type: String, required: true },
    publicId: { type: String },
    name: { type: String },
    size: { type: Number },
    width: { type: Number },
    height: { type: Number },
  },
  { _id: false },
);

const commentSchema = new mongoose.Schema(
  {
    author: { type: String, required: true },
    authorRef: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Faculty",
      default: null,
    },
    text: { type: String, required: true },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: false },
);

// The full set of fields a question can carry, shared verbatim between the
// Question bank document and the immutable snapshot embedded in a Paper.
// Every field beyond the always-present ones is optional and only
// meaningful for certain `type`s, mirroring the frontend's single flat
// question object (see mockData.js / questionTypes.js) rather than a
// polymorphic/discriminated shape — this keeps paper snapshots a trivial
// deep-copy of a bank question (see paperController.buildSnapshot).
function questionContentFields() {
  return {
    text: { type: String, required: true, trim: true },
    type: { type: String, enum: QUESTION_TYPES, required: true },
    topic: { type: String, trim: true },
    difficulty: { type: String, enum: DIFFICULTIES, default: "Medium" },
    marks: { type: Number, required: true, min: 0 },

    // mcq / msq
    options: { type: [String], default: undefined },
    solution: { type: String, default: undefined }, // fillblank/subjective/image/sql/devops model answer; mcq/msq correct option(s) as text

    // image — the attached diagram/figure, Cloudinary-hosted (see imageSchema above)
    image: { type: imageSchema, default: undefined },

    // coding / sql / devops
    compiler: { type: String, enum: COMPILERS, default: undefined },
    constraints: { type: String, default: undefined },
    timeLimitMs: { type: Number, default: undefined }, // coding
    memoryLimitMb: { type: Number, default: undefined }, // coding
    starterCode: { type: String, default: undefined }, // coding
    queryTimeoutMs: { type: Number, default: undefined }, // sql
    testCases: { type: testCasesSchema, default: undefined }, // coding/sql only — devops uses `solution` above instead, evaluated manually by a teacher

    // ── Additions for the Examiner/Student Portal (see file-level note) ──────
    // The student portal's SQL sandbox and DevOps terminal simulator widgets
    // need data the original teacher-backend questionContentFields didn't
    // model at all. These are purely additive/optional — a question that
    // doesn't set them behaves exactly as before — and should be mirrored
    // into teacher-backend/src/models/schemas/questionContent.js (plus a
    // small Paper Builder UI addition) so a teacher can author them there.
    description: { type: String, default: undefined }, // sql — the query task description
    schema: { type: mongoose.Schema.Types.Mixed, default: undefined }, // sql — [{ name, columns, rows }]
    expectedResult: { type: mongoose.Schema.Types.Mixed, default: undefined }, // sql — answer key, stripped before sending to students
    hint: { type: String, default: undefined }, // sql
    scenario: { type: String, default: undefined }, // devops — the situation description
    task: { type: String, default: undefined }, // devops — what the student must do
    allowedCommands: { type: Map, of: String, default: undefined }, // devops — command -> canned output
  };
}

module.exports = {
  codingTestCaseSchema,
  sqlTestCaseSchema,
  testCaseSchema,
  testCasesSchema,
  imageSchema,
  commentSchema,
  questionContentFields,
};
