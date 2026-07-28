/**
 * Seed script — run with:  npm run seed
 *
 * Creates a real Institute → Department → Subject hierarchy, an Examiner
 * assigned to a paper, a Student enrolled in that paper's department, and
 * the Paper itself (the question paper — same collection/shape the Teacher
 * Portal writes to). Also seeds one already-submitted paper so you can see
 * requirement 6 (a completed exam can't be retaken) working immediately.
 *
 * Idempotent: re-running wipes and re-inserts everything this backend owns.
 * NOTE: this does not touch a running Teacher Portal's real papers — it's
 * meant for spinning up the Examiner/Student Portal against its own demo
 * database.
 */

require("dotenv").config();

const bcrypt = require("bcrypt");
const mongoose = require("mongoose");

const { Student } = require("./src/models/Student");
const { LogEvent } = require("./src/models/LogEvent");
const { Examiner } = require("./src/models/Examiner");
const User = require("./src/models/User");
const Paper = require("./src/models/Paper");
const Submission = require("./src/models/Submission");

const now = new Date();
const isoDate = (d) => d.toISOString().slice(0, 10);
const todayFormatted = isoDate(now);
const tomorrowFormatted = isoDate(new Date(now.getTime() + 86_400_000));
const yesterdayFormatted = isoDate(new Date(now.getTime() - 86_400_000));

const pad = (n) => String(n).padStart(2, "0");
const startHour = now.getHours() > 0 ? now.getHours() - 1 : 0;
const liveTime = `${pad(startHour)}:00`;

const DEMO_EXAMINER_EMAIL = "rhea.kapoor@institution.edu";
const DEMO_STUDENT_EMAIL = "student@institution.edu";
const DEMO_PASSWORD = "password123";

function rawCollection(name) {
  return mongoose.connection.collection(name);
}

async function upsertOne(collection, filter, doc) {
  const existing = await collection.findOne(filter);
  if (existing) return existing._id;
  const result = await collection.insertOne({ ...doc, createdAt: new Date(), updatedAt: new Date() });
  return result.insertedId;
}

async function seed() {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log("✅  Connected to MongoDB");

  await Promise.all([
    User.deleteMany({}),
    Student.deleteMany({}),
    LogEvent.deleteMany({}),
    Examiner.deleteMany({}),
    Paper.deleteMany({}),
    Submission.deleteMany({}),
    rawCollection("institutes").deleteMany({}),
    rawCollection("departments").deleteMany({}),
    rawCollection("subjects").deleteMany({}),
    rawCollection("faculties").deleteMany({}),
  ]);
  console.log("🗑   Cleared existing collections");

  // ── Hierarchy (Institute → Department → Subject → Faculty) ────────────────
  const instituteId = await upsertOne(
    rawCollection("institutes"),
    { code: "DEMO-INST" },
    { name: "Demo Institute", code: "DEMO-INST", status: "Active" },
  );

  const departmentId = await upsertOne(
    rawCollection("departments"),
    { institute: instituteId, code: "CS" },
    { institute: instituteId, name: "Computer Science", code: "CS", emailDomain: "cs.demo.edu", status: "Active" },
  );

  const subjectId = await upsertOne(
    rawCollection("subjects"),
    { department: departmentId, code: "CS301" },
    { department: departmentId, name: "Data Structures", code: "CS301", type: "core" },
  );

  // Placeholder Faculty doc so Paper.createdBy has something real to point at.
  const facultyId = await upsertOne(
    rawCollection("faculties"),
    { department: departmentId, email: "teacher@institution.edu" },
    { department: departmentId, name: "Demo Teacher", email: "teacher@institution.edu", designation: "Assistant Professor", status: "Active" },
  );

  console.log("🏫  Seeded Institute → Department → Subject → Faculty hierarchy");

  // ── Examiner ────────────────────────────────────────────────────────────
  const tempPasswordHash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const examiner = await Examiner.create({
    email: DEMO_EXAMINER_EMAIL,
    tempPasswordHash,
    name: "Rhea Kapoor",
    source: "faculty",
    qualification: "PhD",
    mustChangePassword: false,
    department: departmentId,
  });
  console.log("👤  Seeded Examiner account");

  // ── Papers (the question paper — Teacher Portal's own collection/shape) ──
  const livePaper = await Paper.create({
    institute: instituteId,
    department: departmentId,
    subject: subjectId,
    course: "CS301",
    examCode: "EX-1042",
    title: "Data Structures - Mid Term",
    status: "scheduled",
    duration: 60,
    totalMarks: 15,
    instructions: "Answer all questions. No negative marking.",
    date: todayFormatted,
    time: liveTime,
    students: 1,
    createdBy: facultyId,
    questions: [
      {
        questionId: "EX-1042-Q1",
        text: "Which data structure uses FIFO order?",
        type: "mcq",
        marks: 5,
        options: ["Stack", "Queue", "Tree", "Graph"],
        solution: "Queue",
      },
      {
        questionId: "EX-1042-Q2",
        text: "Select all data structures that provide O(1) average-case insertion:",
        type: "msq",
        marks: 5,
        options: ["Hash Table", "Sorted Array", "Linked List (at head)", "Balanced BST"],
        solution: "Hash Table, Linked List (at head)",
      },
      {
        questionId: "EX-1042-Q3",
        text: "Explain the difference between a stack and a queue, with one real-world example of each.",
        type: "subjective",
        marks: 5,
      },
    ],
  });

  const pastPaper = await Paper.create({
    institute: instituteId,
    department: departmentId,
    subject: subjectId,
    course: "CS301",
    examCode: "EX-1000",
    title: "Data Structures - Quiz 1",
    status: "completed",
    duration: 30,
    totalMarks: 5,
    date: yesterdayFormatted,
    time: "10:00",
    time: "10:00",
    students: 1,
    createdBy: facultyId,
    publishedAt: new Date(),
    questions: [
      {
        questionId: "EX-1000-Q1",
        text: "A binary search tree guarantees O(log n) lookup regardless of insertion order.",
        type: "mcq",
        marks: 5,
        options: ["True", "False"],
        solution: "False",
      },
    ],
  });

  console.log("📝  Seeded 2 papers (1 live/scheduled, 1 completed)");

  // ── Demo Student ────────────────────────────────────────────────────────
  const [insertedStudent] = await Student.insertMany([{
    department: departmentId,
    semester: subjectId, // placeholder ref — Semester model isn't part of this backend bundle
    id: "STU-9999",
    roll: "STU-9999",
    name: "Demo Student",
    email: DEMO_STUDENT_EMAIL,
    examId: livePaper.examCode,
    examTitle: livePaper.title,
    hall: livePaper.hall,
    sessionStatus: null,
    status: "Active",
    suspicionScore: 0,
    flagCount: 0,
    lastEvent: "",
    timeRemaining: `${livePaper.duration} min`,
  }]);
  console.log("👨‍🎓  Seeded 1 real student account");

  // A Submission for the already-completed quiz — demonstrates requirement
  // 6: this paper will show as "completed" for this student and can't be
  // reopened, because a Submission already exists for it.
  await Submission.create({
    institute: instituteId,
    student: insertedStudent._id,
    roll: insertedStudent.roll,
    studentName: insertedStudent.name,
    paper: pastPaper._id,
    paperTitle: pastPaper.title,
    course: pastPaper.course,
    submittedAt: new Date(now.getTime() - 20 * 60 * 60 * 1000),
    published: true,
    answers: [
      {
        questionId: "EX-1000-Q1",
        type: "mcq",
        question: pastPaper.questions[0].text,
        options: pastPaper.questions[0].options,
        selectedOption: "False",
        maxMarks: 5,
        marks: 5,
        status: "auto",
      },
    ],
  });
  console.log("📄  Seeded 1 past Submission (already completed — can't retake)");

  // ── User records (for login) ───────────────────────────────────────────
  await User.create({
    email: DEMO_EXAMINER_EMAIL,
    password: DEMO_PASSWORD,
    name: "Rhea Kapoor",
    role: "examiner",
    profileModel: "Examiner",
    profileRef: examiner._id,
    institute: instituteId,
    department: departmentId,
  });

  await User.create({
    email: DEMO_STUDENT_EMAIL,
    password: DEMO_PASSWORD,
    name: "Demo Student",
    role: "student",
    profileModel: "Student",
    profileRef: insertedStudent._id,
    institute: instituteId,
    department: departmentId,
  });
  console.log("👤  Seeded User accounts for authentication");

  console.log("\n═══════════════════════════════════════════");
  console.log("  🎓  ExamSphere — Seeded Login Credentials");
  console.log("═══════════════════════════════════════════");
  console.log(`  Examiner  : ${DEMO_EXAMINER_EMAIL} / ${DEMO_PASSWORD}`);
  console.log(`  Student   : ${DEMO_STUDENT_EMAIL} / ${DEMO_PASSWORD}`);
  console.log("═══════════════════════════════════════════\n");

  await mongoose.disconnect();
  console.log("✅  Seed complete. MongoDB connection closed.");
  process.exit(0);
}

seed().catch((err) => {
  console.error("❌  Seed failed:", err);
  process.exit(1);
});
