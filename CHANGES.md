# Examiner/Student Portal backend — changes made

## Required companion change in `Teacher-Portal-backend`

The Teacher Portal's `Paper` is treated as the single source of truth for
every question paper, per the brief. To make "show relevant assigned exams
for that particular examiner" possible, `Paper` needed two additive fields
that don't exist in the uploaded Teacher Portal backend yet:

```js
// teacher-backend/src/models/Paper.js — add inside paperSchema:
assignedExaminers: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Examiner' }], default: [] },
hall: { type: String, trim: true, default: '—' },
```

Nothing existing is renamed or removed — this is purely additive, so it's
safe to apply to the live Teacher Portal backend. The Paper Builder UI would
also need a small addition (a multi-select to assign examiners to a paper,
and a hall/venue field) for teachers to actually populate these — that's a
Teacher Portal frontend change outside the scope of the two zips analyzed
here, flagging it now so it isn't missed later.

This backend's own copy of `Paper.js` (`src/models/Paper.js`) already
includes both fields and is schema-compatible with everything else in the
Teacher Portal's `Paper.js` — both connect to the same `papers` collection.

## What changed here

1. **No mock data anywhere.** `student_portal.controller.js`'s hardcoded
   `MOCK_QUESTIONS` / `MOCK_RESULTS` / `MOCK_NOTIFICATIONS` are gone. Exams,
   questions, results, and notifications are all derived live from `Paper`
   and `Submission` — the same collections/schemas the Teacher Portal
   itself reads and writes (`src/models/Paper.js`, `src/models/Submission.js`
   are copies of the teacher-backend originals, plus the two additive
   fields above).
2. **Removed `ScheduledExam`**, a separate mock-exam collection that
   duplicated what `Paper` already models. Both the examiner's exam list
   (`exam.controller.js`) and the student's exam list
   (`student_portal.controller.js`) now query `Paper` directly.
3. **Examiner logs are 100% live** (requirement 1) — `LogEvent` was already
   written for real by the socket layer as students report proctoring
   events; nothing there was mock. What changed is `feed.controller.js` and
   `student.controller.js` now scope every query to only the exams the
   requesting examiner is assigned to (requirement 2), via the new
   `Paper.assignedExaminers` field.
4. **Student exam content now comes from the Teacher's question paper**
   (requirement 3) — `getExamQuestions` reads `paper.questions` and strips
   only the answer-key fields (`solution`, hidden test cases) before
   sending them to the student; nothing else is altered.
5. **Screen sharing block** — handled frontend-side (see the frontend
   delivery); the backend accepts a `screen-share` proctoring event kind
   (`PROCTORING_EVENTS['screen-share']` in `constants.js`) which is treated
   as an immediate, server-authoritative termination, same as fullscreen
   exit.
6. **Fullscreen-exit termination is now server-authoritative**
   (requirement 5) — previously only the client decided to auto-submit on
   a violation. `utils/socket.js` now looks up the event kind in
   `PROCTORING_EVENTS`, and for any kind marked `terminates: true`
   (fullscreen-exit, tab-switch, screen-share) the **server** sets
   `sessionStatus: "terminated"` and pushes a `force_submit` event back to
   that student's own socket room — so a tampered/compromised frontend
   can't just skip its own auto-submit call.
7. **A submitted exam can never be reopened** (requirement 6) —
   `getExamQuestions` and `submitExam` both check for an existing
   `Submission` first; `submitExam` also relies on `Submission`'s existing
   unique `(institute, paper, student)` index as a DB-level backstop against
   any race condition. The exam's status is reported as `"completed"` to
   the student from that point on, permanently.

## Issue A — proctoring config was never actually wired up

1. **`ExamSession.monitoringRules` is now read.** `utils/socket.js` looks
   up the student's session by exam code on every `student_log` event and,
   if the toggle for that event's kind is explicitly off, drops the event
   before it's scored, logged, or acted on — server-side, so a tampered
   client can't fabricate events for a disabled check either. Added
   `PATCH /api/exams/:examId/monitoring-rules` (`exam.controller.js`) so an
   examiner can actually set these toggles; previously there was no route
   that could ever write to this field.
2. **`ExamSession.integrityFlags` is now written.** Every processed
   violation is also pushed onto the session's own `integrityFlags` array
   (best-effort, non-blocking), so a session document can answer "what
   flags happened here" instead of only the per-student `LogEvent`
   collection being able to.
3. **One source of truth for point values/thresholds.** `constants.js` now
   exports `THRESHOLDS` (`FLAG_POINTS_LIMIT`, `TOTAL_FLAGS_COUNT_LIMIT`) and
   `EVENT_RULE_MAP` (event kind -> monitoringRules key). `utils/socket.js`
   uses `THRESHOLDS` instead of literal `>= 10` / `> 5` checks.
   `student_portal.controller.js`'s `getExamById` now returns a
   `proctoring` object (`events`, `thresholds`, `monitoringRules`) so the
   frontend reads this instead of maintaining its own hardcoded copy.
4. Added an `internet-disconnect` event kind — `monitoringRules.internetDisconnect`
   existed on the schema but had no corresponding proctoring check at all
   on either side; there's now a real check wired to that toggle.
