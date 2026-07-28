const jwt = require("jsonwebtoken");

// User (not Faculty) is the auth table — see models/User.js and seed.js.
// It has a single `role` string plus `institute`/`department` scoping,
// not the `roles` array or bare `institute` field this used to sign.
function signToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      institute: user.institute ? user.institute.toString() : null,
      department: user.department ? user.department.toString() : null,
    },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || "7d" },
  );
}

function verifyToken(token) {
  return jwt.verify(token, process.env.JWT_SECRET);
}

// Generic signer for callers that already have a full JWT payload in hand
// (e.g. SuperAdmin/InstituteAdmin.generateAuthToken, which need a `scope`
// claim signToken() doesn't produce) — signs exactly what's passed in,
// rather than deriving the payload from a User-shaped document.
function signCustomToken(payload) {
  return jwt.sign(payload, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRES_IN || "7d",
  });
}

module.exports = { signToken, verifyToken, signCustomToken };
