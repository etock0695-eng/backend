const { Server } = require("socket.io");
const { verifyToken } = require("./tokens");
const User = require("../models/User");
// Must be required so Mongoose registers schemas before User.populate("profileRef")
const { Examiner } = require("../models/Examiner"); // eslint-disable-line no-unused-vars
const { Student } = require("../models/Student");
const { LogEvent } = require("../models/LogEvent");
const { ExamSession } = require("../models/ExamSession");
const {
  PROCTORING_EVENTS,
  THRESHOLDS,
  EVENT_RULE_MAP,
} = require("../constants");

let io;

function initSocket(server) {
  io = new Server(server, {
    cors: {
      origin: process.env.CORS_ORIGIN || "http://localhost:5173",
      methods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    const token =
      socket.handshake.auth.token ||
      socket.handshake.headers.authorization?.split(" ")[1];
    if (!token)
      return next(new Error("Authentication error: No token provided"));
    try {
      const decoded = verifyToken(token);
      const user = await User.findById(decoded.sub).populate("profileRef");
      if (!user) return next(new Error("Authentication error: User not found"));
      socket.user = {
        _id: user._id,
        name: user.name,
        role: user.role,
        profileRef: user.profileRef ? user.profileRef._id : null,
      };
      next();
    } catch (err) {
      next(new Error("Authentication error: Invalid token"));
    }
  });

  io.on("connection", (socket) => {
    const { role, profileRef, name } = socket.user;
    console.log(`🔌 Socket connected: ${name} (${role})`);

    if (role === "examiner") {
      socket.join("examiners");
    } else if (role === "student") {
      socket.join(`student_${profileRef}`);

      (async () => {
        try {
          const student = await Student.findByIdAndUpdate(
            profileRef,
            { sessionStatus: "active", lastEvent: "Entered exam hall" },
            { returnDocument: "after" },
          ).lean();
          if (student) {
            student.status = student.sessionStatus;
            student.id = student._id;
            delete student.sessionStatus;
            io.to("examiners").emit("student_updated", student);
          }
        } catch (err) {
          console.error("Failed to update sessionStatus on connect:", err);
        }
      })();

      // Requirement 1 & 5: every violation the student's exam window
      // reports (tab-switch, fullscreen-exit, screen-share, copy/paste,
      // devtools, ...) is logged here in real time and, for the event
      // kinds flagged as `terminates` in PROCTORING_EVENTS, the server —
      // not just the client — ends the student's session immediately.
      // Trusting only the client for termination would let a tampered
      // frontend ignore the rule; this makes the server authoritative.
      socket.on("student_log", async (data) => {
        try {
          const student = await Student.findById(profileRef);
          if (!student) return;
          if (student.sessionStatus === "terminated") return; // already over

          const kind = PROCTORING_EVENTS[data?.kind] ? data.kind : null;
          const meta = kind
            ? PROCTORING_EVENTS[kind]
            : {
                label: data?.type || "Violation",
                priority: data?.priority || "medium",
                scoreDelta: 5,
                terminates: false,
              };

          // Requirement A: ExamSession.monitoringRules exists so a
          // specific exam can turn a check off (e.g. no fullscreen lock),
          // but nothing previously read it — every rule ran identically
          // for every exam. Look up this student's session by exam code
          // and, if the toggle for this event kind is explicitly off,
          // drop the event before it's scored/logged/acted on at all.
          // Checked server-side (not just skipped client-side) so a
          // tampered frontend can't fabricate events for a disabled check
          // either.
          const session = student.examId
            ? await ExamSession.findOne({ examCode: student.examId }).lean()
            : null;
          const ruleKey = kind ? EVENT_RULE_MAP[kind] : null;
          if (
            ruleKey &&
            session?.monitoringRules &&
            session.monitoringRules[ruleKey] === false
          ) {
            return;
          }

          const now = new Date();
          const timestamp = [now.getHours(), now.getMinutes(), now.getSeconds()]
            .map((n) => String(n).padStart(2, "0"))
            .join(":");
          const eventId = `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

          const logEvent = await LogEvent.create({
            id: eventId,
            studentId: student._id,
            studentName: student.name,
            examTitle: student.examTitle || data.examTitle || "Unknown Exam",
            type: meta.label,
            priority: meta.priority,
            timestamp,
            note: data.note || "",
          });

          let willTerminate = meta.terminates;
          let terminationReason = meta.label;

          const newScore = student.suspicionScore + meta.scoreDelta;
          const newFlagCount = student.flagCount + 1;

          // Checked first (and separately) because it's the more specific rule
          // for this event type. Fullscreen exits carry scoreDelta 4, so by the
          // 3rd exit the generic score check below (newScore >= 10) would always
          // fire first and report a generic reason — masking this rule and
          // making it effectively dead code. Evaluating it first ensures a
          // student who exceeds the fullscreen-exit limit sees the accurate
          // "exceeded fullscreen exit limit" reason instead.
          if (!willTerminate && meta.label === "Exited full-screen") {
            // IMPORTANT: scoped to studentId + examTitle so this only counts
            // fullscreen exits from the student's *current* exam attempt.
            // Without the examTitle filter this would count every
            // "Exited full-screen" LogEvent the student has ever generated,
            // including past exams/sessions — causing a student who exited
            // fullscreen 3+ times cumulatively across unrelated past exams
            // to be terminated on their very first exit in a brand-new exam,
            // bypassing the 5s client-side grace period entirely.
            const pastExits = await LogEvent.countDocuments({
              studentId: student._id,
              type: "Exited full-screen",
              examTitle: student.examTitle,
            });
            // Since we already created logEvent above, pastExits includes this latest one.
            if (pastExits > 2) {
              willTerminate = true;
              terminationReason =
                "Exceeded fullscreen exit limit (more than 2 exits)";
            }
          }

          if (!willTerminate && newScore >= THRESHOLDS.FLAG_POINTS_LIMIT) {
            willTerminate = true;
            terminationReason = `Accumulated ${THRESHOLDS.FLAG_POINTS_LIMIT} or more flag points`;
          }

          if (
            !willTerminate &&
            newFlagCount > THRESHOLDS.TOTAL_FLAGS_COUNT_LIMIT
          ) {
            willTerminate = true;
            terminationReason = `Accumulated more than ${THRESHOLDS.TOTAL_FLAGS_COUNT_LIMIT} flags`;
          }

          // Requirement A: ExamSession.integrityFlags existed but nothing
          // ever wrote to it — every violation went only to the separate
          // LogEvent collection keyed by student, so a session document
          // could never answer "what flags happened in this session."
          // Record it here too, best-effort (a failure here shouldn't
          // block the student's own session from progressing).
          if (session) {
            ExamSession.updateOne(
              { _id: session._id },
              {
                $push: {
                  integrityFlags: {
                    type: kind || meta.label,
                    student: student.user || student._id,
                    detail: data.note || meta.label,
                    at: now,
                  },
                },
              },
            ).catch((err) =>
              console.error("Failed to record integrity flag on session:", err),
            );
          }

          const updates = {
            suspicionScore: Math.min(99, newScore),
            flagCount: newFlagCount,
            lastEvent: data.note || meta.label,
          };
          if (willTerminate) {
            const currentRecoveryCount = student.recoveryCount || 0;
            if (currentRecoveryCount < 3) {
              // Interruption Recovery Flow
              updates.sessionStatus = "interrupted";
              updates.interruptionReason = terminationReason;
              updates.interruptedAt = new Date().toISOString();
              updates.recoveryCount = currentRecoveryCount + 1;
              updates.terminationReason = null; // Clear it since it's an interruption
              willTerminate = false; // Prevent force_submit

              // We will emit force_interrupt later
              const updatedStudent = await Student.findByIdAndUpdate(
                student._id,
                updates,
                {
                  returnDocument: "after",
                  runValidators: true,
                },
              ).lean();

              updatedStudent.status = updatedStudent.sessionStatus;
              updatedStudent.id = updatedStudent._id;
              delete updatedStudent.sessionStatus;

              io.to("examiners").emit("new_log", logEvent.toJSON());
              io.to("examiners").emit("student_updated", updatedStudent);
              io.to(`student_${profileRef}`).emit("force_interrupt", {
                reason: terminationReason,
              });

              // Set 2-minute timer for auto-submit if not resumed
              setTimeout(async () => {
                try {
                  const checkStudent = await Student.findById(
                    student._id,
                  ).lean();
                  if (
                    checkStudent &&
                    checkStudent.sessionStatus === "interrupted"
                  ) {
                    const finalUpdates = {
                      sessionStatus: "terminated",
                      terminationReason:
                        "Failed to resume session within 2 minutes",
                      interruptionReason: null,
                      interruptedAt: null,
                      lastEvent: "Auto-terminated (recovery timeout)",
                    };
                    const finalStudent = await Student.findByIdAndUpdate(
                      student._id,
                      finalUpdates,
                      { returnDocument: "after" },
                    ).lean();
                    finalStudent.status = finalStudent.sessionStatus;
                    finalStudent.id = finalStudent._id;
                    delete finalStudent.sessionStatus;

                    const timeoutLog = await LogEvent.create({
                      id: `LOG-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                      studentId: finalStudent.id,
                      studentName: finalStudent.name,
                      examTitle: finalStudent.examTitle,
                      type: "Session terminated",
                      priority: "high",
                      timestamp: [
                        new Date().getHours(),
                        new Date().getMinutes(),
                        new Date().getSeconds(),
                      ]
                        .map((n) => String(n).padStart(2, "0"))
                        .join(":"),
                      note: "Failed to resume session within 2 minutes",
                    });

                    io.to("examiners").emit("new_log", timeoutLog.toJSON());
                    io.to("examiners").emit("student_updated", finalStudent);
                    io.to(`student_${profileRef}`).emit("force_submit", {
                      reason: finalUpdates.terminationReason,
                    });
                  }
                } catch (e) {
                  console.error("Recovery timeout error:", e);
                }
              }, 120000);

              return; // We handled the interruption flow, exit the event handler early
            } else {
              // Proceed with termination if max recoveries exceeded
              updates.sessionStatus = "terminated";
              updates.terminationReason = terminationReason;
            }
          }

          const updatedStudent = await Student.findByIdAndUpdate(
            student._id,
            updates,
            {
              returnDocument: "after",
              runValidators: true,
            },
          ).lean();

          updatedStudent.status = updatedStudent.sessionStatus;
          updatedStudent.id = updatedStudent._id;
          delete updatedStudent.sessionStatus;

          io.to("examiners").emit("new_log", logEvent.toJSON());
          io.to("examiners").emit("student_updated", updatedStudent);

          if (willTerminate) {
            // Server-authoritative termination: tell the student's own
            // exam window to submit-and-lock immediately, independent of
            // whatever the client-side handler for this event does.
            io.to(`student_${profileRef}`).emit("force_submit", {
              reason: terminationReason,
            });
          }
        } catch (error) {
          console.error("Socket error on student_log:", error);
        }
      });
    }

    socket.on("disconnect", () => {
      console.log(`🔌 Socket disconnected: ${name}`);
    });
  });
}

function getIO() {
  if (!io) throw new Error("Socket.io not initialized!");
  return io;
}

module.exports = { initSocket, getIO };
