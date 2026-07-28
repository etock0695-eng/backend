const mongoose = require("mongoose");

/**
 * Mirrors scheduledExams from mockData.js.
 * IDs use the "EX-NNNN" scheme already present in mock data.
 */
const scheduledExamSchema = new mongoose.Schema(
    {
        id: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },
        title: { type: String, required: true, trim: true },
        date: { type: String, required: true },
        window: { type: String, required: true },
        hall: { type: String, required: true, trim: true },
        assignedStudents: { type: Number, required: true, min: 0 },
        status: {
            type: String,
            required: true,
            enum: ["live", "scheduled"],
            default: "scheduled",
        },
    },
    {
        timestamps: true,
        toJSON: {
            transform(doc, ret) {
                delete ret._id;
                delete ret.__v;
                return ret;
            },
        },
    },
);

const ScheduledExam = mongoose.model("ScheduledExam", scheduledExamSchema);
module.exports = { ScheduledExam };
