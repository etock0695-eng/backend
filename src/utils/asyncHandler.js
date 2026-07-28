/**
 * Wraps an async route handler so uncaught promise rejections are forwarded
 * to Express's next(err) middleware instead of crashing the process.
 */
const asyncHandler = (fn) => (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
};

module.exports = { asyncHandler };