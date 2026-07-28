const { Router } = require("express");
const { getFeed } = require("../controllers/feed.controller");

const router = Router();

// GET /api/feed  — optional ?examTitle= and ?studentId= query params
router.get("/", getFeed);

module.exports = router;
