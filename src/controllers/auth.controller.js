const { signToken } = require("../utils/tokens");
const User = require("../models/User");
// Must be required so Mongoose registers schemas before User.populate("profileRef")
require("../models/Examiner");
require("../models/Student");
const { ApiError } = require("../utils/apiError");
const { ApiResponse } = require("../utils/apiResponse");
const { asyncHandler } = require("../utils/asyncHandler");

/**
 * POST /api/auth/login
 * Body: { email, password }
 * Returns: { token, user }
 *
 * Token payload (from tokens.js / signToken):
 *   { sub, role, institute, department }
 *
 * The middleware (auth.middleware.js) resolves the User from `sub`
 * and attaches it to req.user on every protected request.
 * Socket.io auth also accepts this token — socket.js reads `role` and
 * the full User document to get name/profileRef.
 */
const login = asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        throw new ApiError(400, "Email and password are required");
    }

    // Include password explicitly — it's select:false in the schema
    const user = await User.findOne({ email: email.toLowerCase().trim() })
        .select("+password")
        .populate("profileRef");

    if (!user) throw new ApiError(401, "Invalid credentials");

    const isValid = await user.comparePassword(password);
    if (!isValid) throw new ApiError(401, "Invalid credentials");

    const token = signToken(user);

    const safeUser = user.toSafeJSON();

    return res.status(200).json(
        new ApiResponse(200, {
            token,
            user: safeUser,
            // Backward-compat: some examiner frontend pages look for data.examiner
            examiner: safeUser.profileRef || safeUser,
        }, "Login successful"),
    );
});

const changePassword = asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
        throw new ApiError(400, "Current and new password are required");
    }

    const user = await User.findById(req.user._id).select("+password");
    if (!user) throw new ApiError(404, "User not found");

    const isValid = await user.comparePassword(currentPassword);
    if (!isValid) throw new ApiError(401, "Invalid current password");

    user.password = newPassword;
    user.mustChangePassword = false;
    await user.save();

    return res.status(200).json(new ApiResponse(200, {}, "Password changed successfully"));
});

module.exports = { login, changePassword };
