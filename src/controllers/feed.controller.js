const { LogEvent } = require("../models/LogEvent");
const { ApiResponse } = require("../utils/apiResponse");
const { ApiError } = require("../utils/apiError");
const { asyncHandler } = require("../utils/asyncHandler");
const { MAX_FEED_ENTRIES } = require("../constants");
const { assignedExamCodes } = require("./student.controller");
const Paper = require("../models/Paper");

/**
 * GET /api/feed
 * Requirement 1: every entry here is a REAL proctoring event, written by
 * the socket layer the instant a student's exam window reports it (see
 * utils/socket.js) — there is no simulated/generated feed data anywhere in
 * this backend. This endpoint additionally scopes the feed to exams the
 * requesting examiner is actually assigned to (requirement 2), so an
 * examiner's live log never leaks another exam's activity.
 *
 * Optional query params: ?examTitle=<title> and/or ?studentId=<id>
 */
const getFeed = asyncHandler(async (req, res) => {
  const examCodes = await assignedExamCodes(req);
  const assignedTitles = (
    await Paper.find({ examCode: { $in: examCodes } }).select("title").lean()
  ).map((p) => p.title);

  const filter = { examTitle: { $in: assignedTitles } };
  if (req.query.examTitle) {
    // Requirement F: previously this line *replaced* filter.examTitle
    // outright, discarding the { $in: assignedTitles } scoping above — so
    // any examiner could pass ?examTitle=<any exam> and read another
    // examiner's live flag feed. The query param must now be intersected
    // with (i.e. validated against) the examiner's own assigned titles,
    // not trusted as-is.
    if (!assignedTitles.includes(req.query.examTitle)) {
      throw new ApiError(403, "You are not authorized to view the feed for this exam");
    }
    filter.examTitle = req.query.examTitle;
  }
  if (req.query.studentId) filter.studentId = req.query.studentId;

  const events = await LogEvent.find(filter)
    .sort({ createdAt: -1 })
    .limit(MAX_FEED_ENTRIES)
    .lean();

  return res.status(200).json(new ApiResponse(200, events, "Feed fetched"));
});

module.exports = { getFeed };
