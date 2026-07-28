const mongoose = require('mongoose');
const { FACULTY_DESIGNATIONS, STATUS } = require('../constants');

/**
 * Faculty — mirrors MOCK_FACULTY in the frontend exactly (name, email,
 * designation, phone, joinedOn, status) plus the department scoping the
 * mock data didn't need. A faculty member can be assigned to subjects as
 * `teacherId` or `coordinatorId`.
 *
 * `user` is left nullable: the Department Admin can add a faculty record
 * today without necessarily provisioning a login for the future Teacher /
 * Subject Coordinator / Examiner / Exam Coordinator portals — that gets
 * filled in whenever that faculty member is first given portal access.
 */
const facultySchema = new mongoose.Schema(
    {
        department: { type: mongoose.Schema.Types.ObjectId, ref: 'Department', required: true, index: true },
        user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },

        name: { type: String, required: true, trim: true },
        email: { type: String, required: true, trim: true, lowercase: true },
        designation: { type: String, enum: FACULTY_DESIGNATIONS, default: 'Assistant Professor' },
        phone: { type: String, trim: true, default: '—' },
        joinedOn: { type: String, default: () => new Date().toISOString().slice(0, 10) },
        status: { type: String, enum: Object.values(STATUS), default: STATUS.ACTIVE },

        // Auto-generated the moment the Department Admin adds this faculty
        // member, exactly like Student's credentials (see utils/credentials.js).
        // `tempPasswordHash` backs real login once the Teacher/Coordinator/
        // Examiner portals exist; `tempPasswordPlain` is kept ONLY so the HOD
        // can view/export it (select: false — never returned by normal
        // res.json(), only pulled explicitly by the credentials export route).
        tempPasswordHash: { type: String, select: false },
        tempPasswordPlain: { type: String, select: false },
        mustChangePassword: { type: Boolean, default: true },
    },
    { timestamps: true }
);

facultySchema.index({ department: 1, email: 1 }, { unique: true });

module.exports = mongoose.model('Faculty', facultySchema);