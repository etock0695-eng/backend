const mongoose = require("mongoose");
const { Schema } = mongoose;

const monitoringRulesSchema = new Schema(
  {
    tabSwitch: { type: Boolean, default: true },
    fullscreenExit: { type: Boolean, default: true },
    copyPaste: { type: Boolean, default: true },
    devTools: { type: Boolean, default: true },
    internetDisconnect: { type: Boolean, default: true },
  },
  { _id: false }
);

const integrityFlagSchema = new Schema(
  {
    type: { type: String, required: true },
    student: { type: Schema.Types.ObjectId, ref: "User" },
    detail: { type: String, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const RUNTIME_STATUSES = ["LIVE", "CANCELLED"];

const examSessionSchema = new Schema(
  {
    paper: { type: Schema.Types.ObjectId, ref: "Paper", required: true, unique: true, index: true },
    examCode: { type: String, required: true, index: true },

    institute: { type: Schema.Types.ObjectId, ref: "Institute", required: true, index: true },
    department: { type: Schema.Types.ObjectId, ref: "Department", required: true, index: true },

    category: { type: String, enum: ["Academic", "Placement", "Other"], default: "Academic" },
    hall: { type: String, default: "" },
    examiner: { type: Schema.Types.ObjectId, ref: "User", default: null },

    questionBreakdown: {
      type: new Schema(
        {
          MCQ: { type: Number, default: 0 },
          Programming: { type: Number, default: 0 },
          Subjective: { type: Number, default: 0 },
          SQL: { type: Number, default: 0 },
          Other: { type: Number, default: 0 },
        },
        { _id: false }
      ),
      default: () => ({}),
    },

    runtimeStatus: { type: String, enum: RUNTIME_STATUSES, default: null },

    enrolledStudents: [{ type: Schema.Types.ObjectId, ref: "User" }],
    monitoringRules: { type: monitoringRulesSchema, default: () => ({}) },
    integrityFlags: [integrityFlagSchema],
  },
  { timestamps: true }
);

const ExamSession = mongoose.model("ExamSession", examSessionSchema);

module.exports = {
  ExamSession,
  RUNTIME_STATUS: RUNTIME_STATUSES,
};
