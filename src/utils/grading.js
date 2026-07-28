const { AUTO_GRADED_TYPES, TEST_CASE_TYPES } = require("../constants");

/**
 * Builds one graded answer sub-document (matching Submission's answerSchema)
 * from a paper question snapshot + whatever the student submitted for it.
 *
 * Objective types (mcq/msq/fillblank) are graded immediately against the
 * question snapshot's `solution` (never trust a client-supplied "correct"
 * value). coding/sql/subjective/image/devops are left `pending` — this
 * backend has no sandboxed code/SQL judge, so honest grading for those
 * means routing them to a teacher/examiner rather than fabricating a result.
 */
function gradeAnswer(question, submitted) {
  const base = {
    questionId: question.questionId,
    type: question.type,
    question: question.text,
    maxMarks: question.marks,
    marks: null,
    status: "pending",
    feedback: "",
  };

  switch (question.type) {
    case "mcq": {
      const selectedOption = submitted?.selectedOption ?? null;
      const correct = String(question.solution ?? "").trim();
      const isCorrect = selectedOption != null && String(selectedOption).trim() === correct;
      return {
        ...base,
        options: question.options,
        selectedOption,
        status: "auto",
        marks: isCorrect ? question.marks : 0,
      };
    }
    case "msq": {
      const selectedOptions = Array.isArray(submitted?.selectedOptions) ? submitted.selectedOptions : [];
      const correctOptions = String(question.solution ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const normalizedSelected = selectedOptions.map((s) => String(s).trim()).sort();
      const normalizedCorrect = [...correctOptions].sort();
      const isCorrect =
        normalizedSelected.length === normalizedCorrect.length &&
        normalizedSelected.every((v, i) => v === normalizedCorrect[i]);
      return {
        ...base,
        options: question.options,
        selectedOptions,
        status: "auto",
        marks: isCorrect ? question.marks : 0,
      };
    }
    case "fillblank": {
      const answerText = submitted?.answerText ?? "";
      const expected = String(question.solution ?? "").trim().toLowerCase();
      const isCorrect = String(answerText).trim().toLowerCase() === expected;
      return {
        ...base,
        answerText,
        status: "auto",
        marks: isCorrect ? question.marks : 0,
      };
    }
    case "coding":
      return {
        ...base,
        submittedCode: submitted?.submittedCode ?? "",
        starterCode: question.starterCode,
        compiler: submitted?.compiler ?? question.compiler,
        status: "pending", // no sandboxed judge available — routed to examiner
      };
    case "sql":
      return {
        ...base,
        submittedQuery: submitted?.submittedQuery ?? "",
        status: "pending", // no query engine available — routed to examiner
      };
    case "devops":
      return {
        ...base,
        submittedCommand: submitted?.submittedCommand ?? "",
        status: "pending",
      };
    case "image":
      return {
        ...base,
        answerText: submitted?.answerText ?? "",
        imageUrl: submitted?.imageUrl ?? "",
        status: "pending",
      };
    case "subjective":
    default:
      return {
        ...base,
        answerText: submitted?.answerText ?? "",
        status: "pending",
      };
  }
}

/**
 * Strips everything an answer key would reveal from a paper's question
 * snapshot before it's sent to a student — the model-answer field, and any
 * hidden test cases. Never send this over the wire un-sanitized.
 */
function sanitizeQuestionForStudent(q) {
  const {
    solution, // eslint-disable-line no-unused-vars
    expectedResult, // eslint-disable-line no-unused-vars
    questionRef, // eslint-disable-line no-unused-vars
    testCases,
    ...rest
  } = q.toObject ? q.toObject() : q;

  const sanitized = { ...rest };
  if (sanitized.allowedCommands instanceof Map) {
    sanitized.allowedCommands = Object.fromEntries(sanitized.allowedCommands);
  }
  if (testCases) {
    sanitized.testCases = {
      visible: (testCases.visible || []).map(({ marks, ...tc }) => tc), // eslint-disable-line no-unused-vars
      hiddenCount: (testCases.hidden || []).length,
    };
  }
  return sanitized;
}

function isAutoGraded(type) {
  return AUTO_GRADED_TYPES.includes(type) && !TEST_CASE_TYPES.includes(type);
}

module.exports = { gradeAnswer, sanitizeQuestionForStudent, isAutoGraded };
