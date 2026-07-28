const { verifyToken } = require("../utils/tokens");
const { ApiError } = require("../utils/apiError");
const User = require("../models/User");
// Must require these so Mongoose registers their schemas before
// User.populate("profileRef") resolves the refPath to "Examiner"/"Student".
require("../models/Examiner");
require("../models/Student");

/**
 * Protects routes by verifying a Bearer JWT in the Authorization header.
 *
 * Token payload shape (see utils/tokens.js signToken):
 *   { sub: userId, role, institute, department }
 *
 * Attaches the full User document (with profileRef populated) to req.user.
 * Also sets req.examiner / req.student as shortcuts for role-specific code.
 */
const verifyJWT = async (req, res, next) => {
    try {
        const authHeader = req.headers.authorization || "";
        const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

        if (!token) {
            return next(new ApiError(401, "Authentication token missing"));
        }

        let decoded;
        try {
            decoded = verifyToken(token);
        } catch {
            return next(new ApiError(401, "Invalid or expired token"));
        }

        // sub is the User._id (set by signToken)
        const user = await User.findById(decoded.sub).populate("profileRef");
        if (!user) {
            return next(new ApiError(401, "Account not found"));
        }

        req.user = user;
        if (user.role === "examiner") {
            req.examiner = user.profileRef;
        } else if (user.role === "student") {
            req.student = user.profileRef;
        }
        next();
    } catch (err) {
        next(err);
    }
};

module.exports = { verifyJWT };
