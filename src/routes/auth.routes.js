const { Router } = require("express");
const { login, changePassword } = require("../controllers/auth.controller");

const { verifyJWT } = require("../middlewares/auth.middleware");

const router = Router();

// POST /api/auth/login  — public, no JWT required
router.post("/login", login);

// POST /api/auth/change-password
router.post("/change-password", verifyJWT, changePassword);

module.exports = router;
