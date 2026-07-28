const mongoose = require("mongoose");

/**
 * Mirrors a violation / live-feed event from violationLog in mockData.js.
 * IDs follow two patterns:
 *   - Seeded entries use "V-NNNN" (e.g. "V-8841")
 *   - Simulation-generated entries use "SIM-NNNN" to match the frontend's
 *     counter scheme (`feedIdCounter.current`)
 */
const logEventSchema = new mongoose.Schema(
    {
        id: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },
        studentId: { type: String, required: true, trim: true },
        studentName: { type: String, required: true, trim: true },
        examTitle: { type: String, required: true, trim: true },
        type: { type: String, required: true, trim: true },
        priority: {
            type: String,
            required: true,
            enum: ["high", "medium", "low"],
        },
        timestamp: { type: String, required: true }, // HH:MM:SS string, same as frontend
        note: { type: String, default: "" },
    },
    {
        timestamps: true, // createdAt used for server-side ordering (newest first)
        toJSON: {
            transform(doc, ret) {
                delete ret._id;
                delete ret.__v;
                return ret;
            },
        },
    },
);

// Index for efficient filtering by examTitle or studentId (used by GET /api/feed)
logEventSchema.index({ examTitle: 1 });
logEventSchema.index({ studentId: 1 });
logEventSchema.index({ createdAt: -1 }); // for newest-first ordering

const LogEvent = mongoose.model("LogEvent", logEventSchema);
module.exports = { LogEvent };
