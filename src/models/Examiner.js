const mongoose = require("mongoose");
const { STATUS, EXAMINER_SOURCES } = require("../constants");
const bcrypt = require("bcrypt");

const examinerSchema = new mongoose.Schema(
    {
        department: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Department",
            required: true,
            index: true,
        },
        user: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },

        source: { type: String, enum: Object.values(EXAMINER_SOURCES), required: true },
        facultyRef: { type: mongoose.Schema.Types.ObjectId, ref: 'Faculty', default: null },

        name: { type: String, required: true, trim: true },
        email: { type: String, required: true, trim: true, lowercase: true },
        phone: { type: String, trim: true, default: "—" },
        qualification: { type: String, trim: true, default: "PhD Scholar" },

        // tempPasswordHash / tempPasswordPlain are hidden from normal queries
        // (select: false). tempPasswordPlain is shown once to the HOD on
        // account creation and cleared after the examiner's first login.
        tempPasswordHash: { type: String, select: false },
        tempPasswordPlain: { type: String, select: false },
        mustChangePassword: { type: Boolean, default: true },

        status: { type: String, enum: Object.values(STATUS), default: STATUS.ACTIVE },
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

// Composite unique index: one email per department
examinerSchema.index({ department: 1, email: 1 }, { unique: true });

/**
 * Verify a plain-text password against the stored bcrypt hash.
 * Fetches tempPasswordHash explicitly since the field has select:false.
 */
examinerSchema.methods.verifyPassword = async function (plainPassword) {
    const doc = await this.constructor
        .findById(this._id)
        .select("+tempPasswordHash")
        .lean();
    if (!doc || !doc.tempPasswordHash) return false;
    return bcrypt.compare(plainPassword, doc.tempPasswordHash);
};

const Examiner = mongoose.model("Examiner", examinerSchema);
module.exports = { Examiner };
