// CJS wrappers for the three shared utility classes.
// These replace the original ES-module versions.

class ApiError {
    constructor(statusCode = 400, message = "Something went wrong", errors = [], stack = "") {
        this.statusCode = statusCode;
        this.message = message;
        this.errors = errors;
        this.success = false;
        this.data = null;
        if (stack) {
            this.stack = stack;
        } else {
            Error.captureStackTrace(this, this.constructor);
        }
    }
}

module.exports = { ApiError };