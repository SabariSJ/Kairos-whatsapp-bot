const fs = require("fs");
const path = require("path");
const db = require("../config/db");
const { getQuizForUnit } = require("../data/unitQuizzes");
const conversationState = require("../utils/conversationState");
const googleSheetService = require("./googleSheetService");
const drmService = require("./drmService");
const whatsappService = require("./whatsappService");

const QUIZ_ATTEMPTS_FILE = path.join(__dirname, "..", "data", "quiz_attempts.json");
const OPTION_LETTERS = ["A", "B", "C", "D"];

let tableInitialized = false;

async function ensureQuizTable() {
  if (tableInitialized) return;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS public.wa_quiz_attempts (
        attempt_id SERIAL PRIMARY KEY,
        phone_e164 VARCHAR(30) NOT NULL,
        student_name VARCHAR(255),
        unit_number INTEGER NOT NULL,
        language VARCHAR(10) NOT NULL DEFAULT 'en',
        score INTEGER NOT NULL,
        total_questions INTEGER NOT NULL,
        percentage INTEGER NOT NULL,
        answers_json JSONB,
        completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    tableInitialized = true;
  } catch (err) {
    console.warn("[QuizService] Could not initialize wa_quiz_attempts table (using local JSON fallback):", err.message);
  }
}

function saveAttemptToDisk(attempt) {
  try {
    const dir = path.dirname(QUIZ_ATTEMPTS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    let existing = [];
    if (fs.existsSync(QUIZ_ATTEMPTS_FILE)) {
      existing = JSON.parse(fs.readFileSync(QUIZ_ATTEMPTS_FILE, "utf8") || "[]");
    }
    if (!Array.isArray(existing)) existing = [];
    existing.push(attempt);
    fs.writeFileSync(QUIZ_ATTEMPTS_FILE, JSON.stringify(existing.slice(-1000), null, 2), "utf8");
  } catch (err) {
    console.warn("[QuizService] Failed saving attempt to disk:", err.message);
  }
}

async function persistQuizAttempt(attempt) {
  saveAttemptToDisk(attempt);
  try {
    await ensureQuizTable();
    await db.query(
      `INSERT INTO public.wa_quiz_attempts
        (phone_e164, student_name, unit_number, language, score, total_questions, percentage, answers_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        attempt.phone,
        attempt.studentName,
        attempt.unit,
        attempt.lang,
        attempt.score,
        attempt.totalQuestions,
        attempt.percentage,
        JSON.stringify(attempt.answers)
      ]
    );
  } catch (err) {
    console.warn("[QuizService] DB quiz attempt insert skipped:", err.message);
  }
}

/**
 * Build a WhatsApp Interactive List Message payload for a single MCQ question.
 * Keeps row titles <= 24 chars and descriptions <= 72 chars per Meta API constraints.
 */
function buildQuestionMessage(unit, qIndex, lang = "en") {
  const quiz = getQuizForUnit(unit, lang);
  if (!quiz || !quiz.questions[qIndex]) return null;

  const q = quiz.questions[qIndex];
  const total = quiz.questions.length;
  const isFr = lang === "fr";

  const optionLines = q.options
    .map((opt, idx) => `*${OPTION_LETTERS[idx]})* ${opt}`)
    .join("\n");

  const header = isFr
    ? `📝 Quiz Unité ${unit} (${qIndex + 1}/${total})`
    : `📝 Unit ${unit} Quiz (${qIndex + 1}/${total})`;

  const body = `${q.question}\n\n${optionLines}\n\n` +
    (isFr
      ? `Appuyez sur *Choisir* ci-dessous pour sélectionner votre réponse.`
      : `Tap *Select Answer* below to choose your answer.`);

  const rows = q.options.map((opt, idx) => ({
    id: `mcq_${unit}_${qIndex}_${idx}`,
    title: isFr ? `Option ${OPTION_LETTERS[idx]}` : `Option ${OPTION_LETTERS[idx]}`,
    description: String(opt).slice(0, 72)
  }));

  return {
    type: "list",
    header,
    body,
    buttonText: isFr ? "Choisir" : "Select Answer",
    sections: [
      {
        title: isFr ? `Question ${qIndex + 1} sur ${total}` : `Question ${qIndex + 1} of ${total}`,
        rows
      }
    ],
    footer: "Kairos Assessment"
  };
}

/**
 * Build the WhatsApp notification to unlock the next unit or graduate after Unit 6.
 */
function buildUnlockMessages({ phone, targetPhone, studentName, courseName, completedUnit, lang, serverBase, existingNextUrl = null }) {
  const isFr = lang === "fr";
  const isGraduated = completedUnit >= 6;

  if (isGraduated) {
    const gradText = isFr
      ? `🎓 *FÉLICITATIONS, ${(studentName || "Étudiant").toUpperCase()} !* 🏆\n\nVous avez officiellement terminé *LES 6 UNITÉS* et l'évaluation finale du cours *${courseName}* !\n\nVotre certificat de réussite a été enregistré. Notre coordinateur académique vous contactera très prochainement pour vos attestations officielles.\n\nMerci d'avoir choisi Kairos Academy !`
      : `🎓 *CONGRATULATIONS, ${(studentName || "Student").toUpperCase()}!* 🏆\n\nYou have officially completed *ALL 6 UNITS* and the final assessment of *${courseName}*!\n\nYour certificate of completion has been registered. Our academic coordinator will contact you shortly regarding your graduation credentials.\n\nThank you for choosing Kairos Academy!`;

    return [{ type: "text", text: gradText }];
  }

  const nextUnit = completedUnit + 1;
  let nextClassroomUrl = existingNextUrl;

  if (!nextClassroomUrl) {
    const nextSession = drmService.createSession({
      phone: targetPhone || phone,
      name: studentName,
      course: courseName,
      module: nextUnit,
      progressSeconds: 0,
      language: isFr ? "fr" : "en"
    });
    nextClassroomUrl = `${serverBase}/classroom/${nextSession.sessionId}`;
  }

  const advanceTitle = isFr ? `Unité ${nextUnit} Débloquée !` : `Unit ${nextUnit} Unlocked!`;
  const advanceMessage = isFr
    ? `🎉 *Unité ${nextUnit} prête !* Appuyez sur le bouton ci-dessous pour démarrer votre prochaine leçon :`
    : `🎉 *Unit ${nextUnit} is now unlocked!* Tap the button below to continue your journey:`;
  const advanceBtn = isFr ? `▶️ Commencer Unité ${nextUnit}` : `▶️ Start Unit ${nextUnit}`;

  return [
    {
      type: "cta_url",
      header: advanceTitle,
      body: advanceMessage,
      buttonText: advanceBtn,
      url: nextClassroomUrl,
      footer: isFr ? "Flux Sécurisé DRM Kairos" : "Kairos DRM Protected Stream"
    }
  ];
}

/**
 * Start post-video MCQ quiz for a student on WhatsApp.
 */
async function startUnitQuiz({ rawPhone, targetPhone, studentName, courseName, completedUnit, lang = "en", serverBase, nextClassroomUrl = null }) {
  const phone10 = googleSheetService.normalizePhone(targetPhone || rawPhone);
  const quiz = getQuizForUnit(completedUnit, lang);
  if (!quiz || !quiz.questions.length) {
    const fallbackMsgs = buildUnlockMessages({
      phone: rawPhone,
      targetPhone,
      studentName,
      courseName,
      completedUnit,
      lang,
      serverBase,
      existingNextUrl: nextClassroomUrl
    });
    await whatsappService.sendMessageSequence(targetPhone, fallbackMsgs);
    return;
  }

  const activeQuiz = {
    unit: completedUnit,
    courseName,
    studentName: studentName || "Student",
    targetPhone,
    lang: lang === "fr" ? "fr" : "en",
    questionIndex: 0,
    answers: [],
    nextClassroomUrl,
    startedAt: Date.now()
  };

  conversationState.updateConversationState(phone10, { activeQuiz });

  const isFr = activeQuiz.lang === "fr";
  const introText = isFr
    ? `🎉 *Bravo ${activeQuiz.studentName} !* Vous avez terminé la vidéo de l'*Unité ${completedUnit}*.\n\nRépondez à *${quiz.questions.length} rapides questions à choix multiples* pour obtenir votre score et débloquer ${completedUnit >= 6 ? "votre certificat" : `l'*Unité ${completedUnit + 1}*`} :`
    : `🎉 *Well done, ${activeQuiz.studentName}!* You finished watching the *Unit ${completedUnit}* video.\n\nAnswer *${quiz.questions.length} quick multiple-choice questions* to get your score and unlock ${completedUnit >= 6 ? "your completion status" : `*Unit ${completedUnit + 1}*`}:`;

  const q1Msg = buildQuestionMessage(completedUnit, 0, activeQuiz.lang);
  await whatsappService.sendMessageSequence(targetPhone, [
    { type: "text", text: introText },
    q1Msg
  ]);
}

/**
 * Parse an incoming button/list ID or typed letter (A/B/C/D or 1/2/3/4) for the active quiz.
 * Returns { unit, qIndex, selectedIndex } or null if input is not a quiz answer.
 */
function parseQuizSelection(activeQuiz, userText = "", buttonId = null) {
  if (!activeQuiz) return null;

  if (buttonId && typeof buttonId === "string" && buttonId.startsWith("mcq_")) {
    const parts = buttonId.split("_");
    if (parts.length === 4) {
      const unit = parseInt(parts[1], 10);
      const qIndex = parseInt(parts[2], 10);
      const selectedIndex = parseInt(parts[3], 10);
      if (!Number.isNaN(unit) && !Number.isNaN(qIndex) && !Number.isNaN(selectedIndex)) {
        return { unit, qIndex, selectedIndex };
      }
    }
  }

  const clean = String(userText || "").trim().toLowerCase();
  const textToIdx = {
    a: 0, "option a": 0, "1": 0,
    b: 1, "option b": 1, "2": 1,
    c: 2, "option c": 2, "3": 2,
    d: 3, "option d": 3, "4": 3
  };
  if (Object.prototype.hasOwnProperty.call(textToIdx, clean)) {
    return {
      unit: activeQuiz.unit,
      qIndex: activeQuiz.questionIndex,
      selectedIndex: textToIdx[clean]
    };
  }

  return null;
}

/**
 * Handle a student's MCQ answer and return the WhatsApp reply sequence.
 */
async function handleQuizAnswer(phone10, activeQuiz, selection, serverBase) {
  const lang = activeQuiz.lang === "fr" ? "fr" : "en";
  const isFr = lang === "fr";
  const quiz = getQuizForUnit(activeQuiz.unit, lang);
  if (!quiz) {
    conversationState.updateConversationState(phone10, { activeQuiz: null });
    return null;
  }

  // Guard against stale clicks on an earlier question
  if (selection.unit !== activeQuiz.unit || selection.qIndex !== activeQuiz.questionIndex) {
    const currentMsg = buildQuestionMessage(activeQuiz.unit, activeQuiz.questionIndex, lang);
    return [
      {
        type: "text",
        text: isFr
          ? `⏳ Veuillez répondre à la question actuelle (${activeQuiz.questionIndex + 1}/${quiz.questions.length}) :`
          : `⏳ Please answer the current question (${activeQuiz.questionIndex + 1}/${quiz.questions.length}):`
      },
      currentMsg
    ];
  }

  const currentQ = quiz.questions[activeQuiz.questionIndex];
  const selectedIdx = Math.max(0, Math.min(currentQ.options.length - 1, selection.selectedIndex));
  const isCorrect = selectedIdx === currentQ.correctIndex;

  const updatedAnswers = [
    ...(activeQuiz.answers || []),
    {
      questionId: currentQ.id,
      selectedIndex: selectedIdx,
      correctIndex: currentQ.correctIndex,
      isCorrect
    }
  ];

  const nextIndex = activeQuiz.questionIndex + 1;

  // More questions remain: send the next question directly without revealing answers yet
  if (nextIndex < quiz.questions.length) {
    const updatedQuiz = {
      ...activeQuiz,
      questionIndex: nextIndex,
      answers: updatedAnswers
    };
    conversationState.updateConversationState(phone10, { activeQuiz: updatedQuiz });

    const nextQMsg = buildQuestionMessage(activeQuiz.unit, nextIndex, lang);
    return [nextQMsg];
  }

  // Final question answered: compute score, save attempt, clear activeQuiz, show score + full answer key, and unlock next Unit
  const totalQuestions = quiz.questions.length;
  const score = updatedAnswers.filter(a => a.isCorrect).length;
  const percentage = Math.round((score / totalQuestions) * 100);

  conversationState.updateConversationState(phone10, { activeQuiz: null });

  await persistQuizAttempt({
    phone: activeQuiz.targetPhone || phone10,
    studentName: activeQuiz.studentName,
    unit: activeQuiz.unit,
    lang,
    score,
    totalQuestions,
    percentage,
    answers: updatedAnswers,
    completedAt: new Date().toISOString()
  });

  let ratingLabel;
  if (percentage === 100) {
    ratingLabel = isFr ? "🌟 Excellent !" : "🌟 Excellent!";
  } else if (percentage >= 60) {
    ratingLabel = isFr ? "👍 Très bien !" : "👍 Great job!";
  } else {
    ratingLabel = isFr ? "📘 Continuez à pratiquer !" : "📘 Keep practicing!";
  }

  const answerReview = quiz.questions
    .map((qItem, idx) => {
      const ans = updatedAnswers[idx] || {};
      const selIdx = typeof ans.selectedIndex === "number" ? ans.selectedIndex : 0;
      const corrIdx = qItem.correctIndex;
      const selLabel = `${OPTION_LETTERS[selIdx]}) ${qItem.options[selIdx]}`;
      const corrLabel = `${OPTION_LETTERS[corrIdx]}) ${qItem.options[corrIdx]}`;
      const icon = ans.isCorrect ? "✅" : "❌";

      if (isFr) {
        return `${icon} *Q${idx + 1} :* ${qItem.question}\n   • Votre réponse : ${selLabel}\n   • Bonne réponse : *${corrLabel}*`;
      }
      return `${icon} *Q${idx + 1}:* ${qItem.question}\n   • Your answer: ${selLabel}\n   • Correct answer: *${corrLabel}*`;
    })
    .join("\n\n");

  const scoreSummary = isFr
    ? `📊 *Résultat du Quiz — Unité ${activeQuiz.unit}*\n\n` +
      `👤 *Étudiant :* ${activeQuiz.studentName}\n` +
      `✅ *Score :* ${score} / ${totalQuestions} (${percentage}%)\n` +
      `${ratingLabel}\n\n` +
      `📝 *Correction détaillée :*\n\n${answerReview}`
    : `📊 *Unit ${activeQuiz.unit} Assessment Complete!*\n\n` +
      `👤 *Student:* ${activeQuiz.studentName}\n` +
      `✅ *Score:* ${score} / ${totalQuestions} (${percentage}%)\n` +
      `${ratingLabel}\n\n` +
      `📝 *Answer Review:*\n\n${answerReview}`;

  const unlockMsgs = buildUnlockMessages({
    phone: phone10,
    targetPhone: activeQuiz.targetPhone || phone10,
    studentName: activeQuiz.studentName,
    courseName: activeQuiz.courseName,
    completedUnit: activeQuiz.unit,
    lang,
    serverBase,
    existingNextUrl: activeQuiz.nextClassroomUrl
  });

  return [
    { type: "text", text: scoreSummary },
    ...unlockMsgs
  ];
}

module.exports = {
  startUnitQuiz,
  parseQuizSelection,
  handleQuizAnswer,
  buildQuestionMessage
};
