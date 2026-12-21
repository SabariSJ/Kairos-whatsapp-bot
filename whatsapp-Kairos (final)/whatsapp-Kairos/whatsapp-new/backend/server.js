const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const express = require("express");
const fs = require("fs");
const axios = require("axios");

// Route handlers & controllers
const webhookRoutes = require("./routes/webhook");
const classroomRoutes = require("./routes/classroom");
const videoRoutes = require("./routes/video");
const drmController = require("./controllers/drmController");
const drmService = require("./services/drmService");
const googleSheetService = require("./services/googleSheetService");
const backendStudentService = require("./services/backendStudentService");
const registrationService = require("./services/registrationService");
const reportService = require("./services/reportService");
const paymentService = require("./services/paymentService");
const paymentGatewayService = require("./services/paymentGatewayService");

const app = express();
// PORT: 5001 (local staging) / 10000 (Render default)
const PORT = process.env.BOT_PORT || (process.env.PORT === "5000" ? 5001 : (process.env.PORT || 5001));

// CORS middleware for web registration forms & portals
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, x-service-key");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

// Body parsing middleware (preserve rawBody for payment gateway HMAC webhook verification)
app.use(express.json({
  verify: (req, res, buf) => {
    req.rawBody = buf.toString("utf8");
  }
}));
app.use(express.urlencoded({ extended: true }));

// Serve public static assets (posters, styles, etc.)
const publicDir = path.join(__dirname, "public");
const mediaDir = path.join(publicDir, "media");
if (!fs.existsSync(mediaDir)) {
  fs.mkdirSync(mediaDir, { recursive: true });
}

// DRM SECURITY RULE: Do NOT serve raw video files publicly from /media
app.use("/media/:filename", (req, res, next) => {
  const file = req.params.filename.toLowerCase();
  if (file.startsWith("video") && file.endsWith(".mp4")) {
    return res.status(403).json({
      error: "Direct access to raw video files is strictly forbidden. Course videos are DRM protected and accessible only via single-use /classroom tokens."
    });
  }
  next();
});

// Serve non-video media (posters, images, audio) publicly
app.use("/media", express.static(mediaDir, {
  setHeaders: (res) => {
    res.set("Access-Control-Allow-Origin", "*");
    res.set("Accept-Ranges", "bytes");
  }
}));

// Fallback for poster images
app.get("/media/:filename", (req, res) => {
  const filePath = path.join(mediaDir, req.params.filename);
  if (fs.existsSync(filePath)) {
    return res.sendFile(filePath);
  }
  const fallback = path.join(mediaDir, "class_img_english.jpeg");
  if (fs.existsSync(fallback)) {
    return res.sendFile(fallback);
  }
  const fallbackPoster = path.join(mediaDir, "programme_poster.jpg");
  if (fs.existsSync(fallbackPoster)) {
    return res.sendFile(fallbackPoster);
  }
  res.status(404).json({ error: "Media not found" });
});

// =========================================================================
// ROUTE REGISTRATIONS
// =========================================================================

// 1. Meta WhatsApp Webhook
app.use("/webhook", webhookRoutes);

// 2. DRM Protected Classroom Web Player
app.use("/classroom", classroomRoutes);

// 3. DRM Handshake Endpoint
app.post("/api/classroom/handshake", (req, res) => drmController.handleHandshake(req, res));

// 4. DRM Tokenized Video Stream & Progress APIs
app.use("/api/video", videoRoutes);

// 5. 24/7 Health Check & Status Endpoint
app.get("/health", (req, res) => {
  res.status(200).json({
    status: "healthy",
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
    service: "Kairos WhatsApp Bot & DRM Video Backend",
    phoneRegistered: process.env.WHATSAPP_PHONE_NUMBER || "+919629531891",
    phoneNumberId: process.env.WHATSAPP_PHONE_NUMBER_ID || "1393037967216637",
    activeSessions: drmService.getActiveSessionsCount(),
    memory: process.memoryUsage()
  });
});

// Root welcome & summary endpoint
app.get("/", (req, res) => {
  res.json({
    service: "Kairos WhatsApp Chatbot & DRM Course Delivery Engine",
    version: "2.0.0",
    status: "online",
    healthCheck: "/health",
    webhookUrl: "/webhook",
    phone: process.env.WHATSAPP_PHONE_NUMBER || "+919629531891",
    database: "AWS RDS PostgreSQL (devdb)",
    activeSessions: drmService.getActiveSessionsCount()
  });
});

// Meta App Review & Publishing Policy Pages (/privacy-policy, /terms-of-service, /data-deletion)
function renderLegalPage(title, subtitle, sections) {
  const sectionHtml = sections
    .map(
      ({ heading, body }) => `
      <section style="margin-bottom: 22px;">
        <h2 style="font-size: 18px; color: #0f172a; margin: 0 0 8px 0;">${heading}</h2>
        <p style="font-size: 15px; line-height: 1.65; color: #334155; margin: 0;">${body}</p>
      </section>`
    )
    .join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} - Kairos Academy</title>
</head>
<body style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px 16px;">
  <main style="max-width: 760px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 32px; box-shadow: 0 4px 20px rgba(15, 23, 42, 0.05);">
    <h1 style="font-size: 26px; margin: 0 0 6px 0; color: #0f172a;">${title}</h1>
    <p style="font-size: 14px; color: #64748b; margin: 0 0 28px 0;">${subtitle}</p>
    ${sectionHtml}
    <footer style="margin-top: 32px; padding-top: 16px; border-top: 1px solid #e2e8f0; font-size: 13px; color: #64748b;">
      Kairos Academy &middot; Contact: sjsabari57@gmail.com
    </footer>
  </main>
</body>
</html>`;
}

const LEGAL_PAGES = {
  "/privacy-policy": {
    title: "Privacy Policy",
    subtitle: "Kairos Academy WhatsApp Learning Platform &bull; Effective 2026",
    sections: [
      {
        heading: "1. Information We Collect",
        body: "When you interact with Kairos Academy via WhatsApp or our registration portal, we collect your name, WhatsApp phone number, selected language, course enrollment status, and unit completion progress solely to deliver educational content."
      },
      {
        heading: "2. How We Use Information",
        body: "Your information is used strictly to authenticate classroom access links, personalize course delivery, track unit completion, send automated lesson notifications on WhatsApp, and provide downloadable task sheets."
      },
      {
        heading: "3. Data Protection & Sharing",
        body: "We do not sell, rent, or trade your personal data with third parties. Course records are stored securely in encrypted cloud databases solely for academic program administration."
      },
      {
        heading: "4. Contact Us",
        body: "For privacy questions or requests regarding your data, contact us at sjsabari57@gmail.com."
      }
    ]
  },
  "/terms-of-service": {
    title: "Terms of Service",
    subtitle: "Kairos Academy WhatsApp Learning Platform &bull; Effective 2026",
    sections: [
      {
        heading: "1. Acceptance of Terms",
        body: "By accessing Kairos Academy courses, WhatsApp notifications, classroom video streams, or task sheets, you agree to comply with these Terms of Service."
      },
      {
        heading: "2. Authorized Educational Use",
        body: "All course videos, lesson materials, and downloadable task sheets are protected intellectual property intended solely for enrolled students' personal educational use."
      },
      {
        heading: "3. Prohibited Activities",
        body: "Recording, redistributing, reselling, or sharing private classroom access links, DRM-protected video streams, or course documents without written authorization is strictly prohibited."
      },
      {
        heading: "4. Service Availability",
        body: "Kairos Academy reserves the right to update course materials, verify enrollment eligibility, or suspend access in cases of unauthorized sharing or misuse."
      }
    ]
  },
  "/data-deletion": {
    title: "User Data Deletion Instructions",
    subtitle: "Kairos Academy WhatsApp Learning Platform &bull; Data Removal Guide",
    sections: [
      {
        heading: "1. How to Request Data Deletion",
        body: "You may request deletion of your Kairos Academy profile, WhatsApp conversation state, and course progress records at any time by emailing <strong>sjsabari57@gmail.com</strong> with the subject line <em>Data Deletion Request</em> and including your registered WhatsApp phone number."
      },
      {
        heading: "2. Processing Time",
        body: "All verified deletion requests are processed within 7 business days, permanently removing your enrollment metadata, session tokens, and learning progress from our active databases."
      },
      {
        heading: "3. WhatsApp Opt-Out",
        body: "You may also stop receiving WhatsApp messages at any time by replying STOP or blocking the official business number in WhatsApp."
      }
    ]
  }
};

Object.entries(LEGAL_PAGES).forEach(([routePath, page]) => {
  app.get(routePath, (req, res) => {
    res.status(200).type("html").send(renderLegalPage(page.title, page.subtitle, page.sections));
  });
});

app.post("/data-deletion", (req, res) => {
  const baseUrl = process.env.SERVER_BASE_URL || "https://kairos-whatsapp-bot-cy5w.onrender.com";
  const confirmationCode = `KAIROS_DEL_${Date.now()}`;
  res.status(200).json({
    url: `${baseUrl}/data-deletion?code=${confirmationCode}`,
    confirmation_code: confirmationCode
  });
});

// 6. Student Registration API Endpoint for Web Form: POST /api/registrations
app.post("/api/registrations", async (req, res) => {
  try {
    const student = await registrationService.createRegistration(req.body);

    // Also notify on WhatsApp if possible
    try {
      const cleanPhone = googleSheetService.normalizePhone(student.phoneNumber);
      const whatsappService = require("./services/whatsappService");
      const isFr = student.language === "fr";
      const welcomeMsg = isFr
        ? `👋 *Bienvenue sur Kairos Academy, ${student.fullName} !*\n\nNous avons bien reçu votre inscription pour *${student.courseName}*.\n\nVeuillez finaliser votre paiement pour débloquer votre salle de classe. Répondez avec *Bonjour* pour afficher les options de paiement.`
        : `👋 *Welcome to Kairos Academy, ${student.fullName}!*\n\nWe have received your registration for *${student.courseName}*.\n\nPlease complete your course payment to unlock Unit 1. Reply with *Hi* for payment instructions.`;
      whatsappService.sendTextMessage(cleanPhone, welcomeMsg).catch(() => {});
    } catch (_) {}

    return res.status(201).json({
      success: true,
      message: student.language === "fr" ? "Inscription effectuée avec succès." : "Registration completed successfully.",
      registration: student
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({
        success: false,
        errorType: err.errorType || "ERROR",
        error: err.message
      });
    }
    console.error("[Registration Error]:", err.message);
    return res.status(500).json({ success: false, error: "Internal Server Error" });
  }
});

// =========================================================================
// STAFF PORTAL & REPORT DASHBOARD APIS (PostgreSQL AWS RDS backed)
// =========================================================================

// Staff Authentication Endpoint: POST /api/auth/login
app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) {
    return res.status(400).json({ success: false, error: "Email and password are required." });
  }

  const emailTrim = String(email).trim().toLowerCase();
  const passTrim = String(password).trim();

  let user = null;
  if (
    (emailTrim === "report@sprout.com" && (passTrim === "sprout123" || passTrim === "sprout")) ||
    (emailTrim === "data@sprout.app" && (passTrim === "sprout123" || passTrim === "sprout"))
  ) {
    user = {
      id: "staff-report-001",
      email: emailTrim,
      displayName: "Report Team",
      role: "report_staff"
    };
  } else if (
    (emailTrim === "payment@sprout.com" && (passTrim === "sprout123" || passTrim === "sprout")) ||
    (emailTrim === "admin@sprout.app" && (passTrim === "sprout123" || passTrim === "sprout"))
  ) {
    user = {
      id: "staff-payment-001",
      email: emailTrim,
      displayName: "Payment Team",
      role: "payment_staff"
    };
  }

  if (!user) {
    return res.status(401).json({ success: false, error: "Invalid email or password." });
  }

  const token = `kairos_${user.role}_${Buffer.from(user.email).toString("base64")}_${Date.now()}`;
  return res.status(200).json({
    success: true,
    message: "Login successful",
    user,
    token
  });
});

app.get("/api/auth/me", (req, res) => {
  res.json({
    success: true,
    user: {
      id: "staff-001",
      email: "report@sprout.com",
      displayName: "Report Team",
      role: "report_staff"
    }
  });
});

// Report Dashboard Summary: GET /api/staff/reports/summary & /api/reports/summary
const handleReportSummary = async (req, res) => {
  try {
    const { language = "all", startDate, endDate } = req.query;
    const report = await reportService.getSummaryReport({ language, startDate, endDate });
    return res.status(200).json({
      success: true,
      filters: { language, startDate: startDate || null, endDate: endDate || null },
      report
    });
  } catch (err) {
    console.error("[Report Summary Error]:", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
};
app.get("/api/staff/reports/summary", handleReportSummary);
app.get("/api/reports/summary", handleReportSummary);

// Report Dashboard Export Records: GET /api/staff/reports/records & /api/reports/records
const handleReportRecords = async (req, res) => {
  try {
    const { language = "all", startDate, endDate } = req.query;
    const records = await reportService.getExportRecords({ language, startDate, endDate });
    return res.status(200).json({
      success: true,
      count: records.length,
      filters: { language, startDate: startDate || null, endDate: endDate || null },
      records
    });
  } catch (err) {
    console.error("[Report Records Error]:", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
};
app.get("/api/staff/reports/records", handleReportRecords);
app.get("/api/reports/records", handleReportRecords);

// Payment Staff Listing: GET /api/staff/payments & /api/payments
const handleGetPayments = async (req, res) => {
  try {
    const { language = "all", status, search, date } = req.query;
    const payments = await paymentService.getPayments({ language, status, search, date });
    return res.status(200).json({
      success: true,
      count: payments.length,
      payments
    });
  } catch (err) {
    console.error("[Payment Listing Error]:", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
};
app.get("/api/staff/payments", handleGetPayments);
app.get("/api/payments", handleGetPayments);

// Payment Status Update: PATCH /api/staff/payments/:paymentId/status & /api/payments/:paymentId/status
const handleUpdatePaymentStatus = async (req, res) => {
  try {
    const { paymentId } = req.params;
    const { status, staffEmail } = req.body || {};
    if (!status) {
      return res.status(400).json({ success: false, error: "Payment status is required." });
    }

    const updated = await paymentService.updatePaymentStatus(paymentId, status, staffEmail);
    return res.status(200).json({
      success: true,
      message: "Payment status updated successfully",
      payment: updated
    });
  } catch (err) {
    console.error("[Payment Status Update Error]:", err.message);
    return res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
};
app.patch("/api/staff/payments/:paymentId/status", handleUpdatePaymentStatus);
app.patch("/api/payments/:paymentId/status", handleUpdatePaymentStatus);

// =========================================================================
// PAYMENT GATEWAY WRAPPER & RAZORPAY CHECKOUT ROUTES
// =========================================================================

// Hosted Payment Checkout Page (opened from WhatsApp "Pay Now" CTA URL button)
app.get("/pay/:token", (req, res) => {
  res.sendFile(path.join(publicDir, "checkout.html"));
});

// Initialize Gateway Checkout Session (Creates Razorpay Order or Sandbox session)
app.get("/api/payments/session/:token", async (req, res) => {
  try {
    const tokenPayload = paymentGatewayService.verifyCheckoutToken(req.params.token);
    if (!tokenPayload) {
      return res.status(401).json({
        success: false,
        error: "This payment link has expired or is invalid. Please send Hi on WhatsApp to get a fresh link."
      });
    }

    const gatewaySession = await paymentGatewayService.createCheckoutSession(tokenPayload);
    const cc = String(tokenPayload.countryCode || "").replace(/\D/g, "");
    const localNum = String(tokenPayload.phone || "").replace(/\D/g, "");
    const phoneDisplay = cc ? `+${cc} ${localNum}` : `+${localNum}`;

    return res.status(200).json({
      success: true,
      student: {
        registrationId: tokenPayload.registrationId,
        name: tokenPayload.name,
        email: tokenPayload.email || "",
        phoneDisplay,
        course: tokenPayload.course,
        language: tokenPayload.language
      },
      gateway: gatewaySession
    });
  } catch (err) {
    console.error("[Payment Session Init Error]:", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Dynamic Fixed-Amount UPI QR PNG Endpoint (encodes am=1&cu=INR so user doesn't type amount)
app.get("/api/payments/qr-image/:token", async (req, res) => {
  try {
    const tokenPayload = paymentGatewayService.verifyCheckoutToken(req.params.token);
    if (!tokenPayload) {
      const fallbackPath = path.join(mediaDir, "upi_qr.jpg");
      if (fs.existsSync(fallbackPath)) return res.sendFile(fallbackPath);
      return res.status(404).end();
    }
    const pngBuffer = await paymentGatewayService.generateUpiQrPngBuffer(tokenPayload);
    res.set("Content-Type", "image/png");
    res.set("Cache-Control", "no-store");
    return res.status(200).send(pngBuffer);
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Direct Download Endpoint for Fixed-Amount Merchant UPI QR Code Image
app.get("/api/payments/qr-download", async (req, res) => {
  try {
    const token = req.query.token;
    const tokenPayload = token ? paymentGatewayService.verifyCheckoutToken(token) : null;
    if (tokenPayload) {
      const pngBuffer = await paymentGatewayService.generateUpiQrPngBuffer(tokenPayload);
      const amtLabel = (Number(tokenPayload.amountMinor || 100) / 100).toFixed(0);
      res.set("Content-Type", "image/png");
      res.set("Content-Disposition", `attachment; filename="Kairos_UPI_QR_${amtLabel}INR.png"`);
      return res.status(200).send(pngBuffer);
    }
    const qrPath = path.join(mediaDir, "upi_qr.jpg");
    if (!fs.existsSync(qrPath)) {
      return res.status(404).json({ success: false, error: "QR image not found" });
    }
    return res.download(qrPath, "Kairos_UPI_QR.jpg");
  } catch (err) {
    return res.status(500).json({ success: false, error: err.message });
  }
});

// Poll Payment Status (Auto-updates Checkout UI when Razorpay webhook/API or staff marks Paid)
app.get("/api/payments/status/:token", async (req, res) => {
  try {
    const serverBase = process.env.RENDER_EXTERNAL_URL || process.env.SERVER_BASE_URL || `${req.protocol}://${req.get("host")}`;
    const result = await paymentGatewayService.checkPaymentStatus({
      token: req.params.token,
      orderId: req.query.orderId || null,
      serverBase
    });
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    return res.status(500).json({ success: false, paid: false, error: err.message });
  }
});

// Verify Razorpay Checkout Callback & Unlock Course Immediately
app.post("/api/payments/verify/:provider", async (req, res) => {
  try {
    const serverBase = process.env.RENDER_EXTERNAL_URL || process.env.SERVER_BASE_URL || `${req.protocol}://${req.get("host")}`;
    const result = await paymentGatewayService.verifyCheckoutCallback(req.params.provider, req.body || {}, serverBase);
    return res.status(200).json({
      success: true,
      ...result
    });
  } catch (err) {
    console.error("[Payment Verify Error]:", err.message);
    return res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

// Gateway Webhook Receiver (e.g. Razorpay POST /api/payments/webhook/razorpay)
app.post("/api/payments/webhook/:provider", async (req, res) => {
  try {
    const serverBase = process.env.RENDER_EXTERNAL_URL || process.env.SERVER_BASE_URL || `${req.protocol}://${req.get("host")}`;
    const result = await paymentGatewayService.processGatewayWebhook(
      req.params.provider,
      req.rawBody || JSON.stringify(req.body || {}),
      req.body || {},
      req.headers,
      serverBase
    );
    return res.status(200).json({ success: true, ...result });
  } catch (err) {
    console.error("[Payment Gateway Webhook Error]:", err.message);
    return res.status(err.statusCode || 500).json({ success: false, error: err.message });
  }
});

// 7. Student CRM & External Registration Webhook Endpoints
// Instant Lead Ingestion from Web Form: POST /api/webhook/student-registered
app.post("/api/webhook/student-registered", async (req, res) => {
  try {
    const authKey = req.headers["x-service-key"] || (req.headers["authorization"]?.startsWith("Bearer ") ? req.headers["authorization"].split(" ")[1] : null);
    const expectedKey = process.env.INTERNAL_SERVICE_KEY || "kairos_internal_service_key_2026_bot_auth_secret";
    if (authKey && authKey !== expectedKey) {
      return res.status(401).json({ error: "Unauthorized: Invalid service key" });
    }

    const { name, phone, course, paymentStatus, language, eventId } = req.body;
    if (!phone) {
      return res.status(400).json({ error: "Phone number is required" });
    }

    // Idempotent duplicate event prevention
    const eventResult = backendStudentService.processRegistrationEvent({
      eventId,
      phone,
      ...req.body
    });

    if (eventResult.duplicate) {
      return res.status(200).json({
        success: true,
        message: "Duplicate registration event ignored",
        duplicate: true
      });
    }

    const cleanPhone = googleSheetService.normalizePhone(phone);
    const student = await googleSheetService.updateProgress(cleanPhone, {
      name: name || "Student",
      course: course || "Business Success Class",
      paymentStatus: (String(paymentStatus || "").toLowerCase() === "yes" || paymentStatus === "Paid") ? "yes" : "no",
      currentModule: 1,
      progressSeconds: 0,
      completedModules: []
    });

    // In staging or mock mode, we don't spam live WhatsApp
    if (process.env.MOCK_WHATSAPP === "true") {
      console.log(`[Event Mock] Onboarding notification staged for: +${cleanPhone}`);
    } else {
      const whatsappService = require("./services/whatsappService");
      const welcomeMsg = `👋 *Welcome to Kairos Academy, ${student.name}!* \n\nWe have received your registration for *${student.course}*.\n\n${student.paymentStatus === 'yes' ? 'Your enrollment is active! Reply with *Hi* to access your classroom.' : 'Please complete your course payment to unlock Unit 1. Reply with *Hi* for payment instructions.'}`;
      whatsappService.sendTextMessage(cleanPhone, welcomeMsg).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: "Student successfully enrolled & synced to Google Sheets CRM",
      student
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Instant Payment Confirmation Webhook: POST /api/webhook/payment-confirmed
app.post("/api/webhook/payment-confirmed", async (req, res) => {
  try {
    const { phone, transactionId, amount } = req.body;
    if (!phone) {
      return res.status(400).json({ error: "Phone number is required" });
    }

    const cleanPhone = googleSheetService.normalizePhone(phone);
    const updated = await googleSheetService.updateProgress(cleanPhone, {
      paymentStatus: "yes"
    });

    // Automatically send payment confirmation & start class button on WhatsApp
    const whatsappService = require("./services/whatsappService");
    const serverBase = process.env.RENDER_EXTERNAL_URL || process.env.SERVER_BASE_URL || "https://kairos-whatsapp-bot-cy5w.onrender.com";
    
    const isFr = googleSheetService.isFrench(updated?.language);
    
    // Generate classroom session for Module
    const session = drmService.createSession({
      phone: cleanPhone,
      name: updated?.name || "Student",
      course: updated?.course || (isFr ? "Cours de Réussite Commerciale" : "Business Success Class"),
      module: updated?.currentModule || 1,
      progressSeconds: 0,
      language: isFr ? "fr" : "en"
    });
    const classroomUrl = `${serverBase}/classroom/${session.sessionId}`;

    const confirmTitle = isFr ? "Paiement Confirmé ✅" : "Payment Verified ✅";
    const confirmBody = isFr
      ? `🎉 *Paiement Confirmé !* Merci pour votre règlement.\n\nVotre accès à la salle de classe pour l'*Unité ${session.module}* est désormais actif ! Appuyez ci-dessous pour démarrer votre cours :`
      : `🎉 *Payment Confirmed!* Thank you for your payment.\n\nYour classroom access for *Unit ${session.module}* is now active! Tap below to start your class:`;
    const confirmBtn = isFr ? "▶️ Accéder au cours" : "▶️ Enter Class";

    whatsappService.sendCtaUrlButton(
      cleanPhone,
      confirmTitle,
      confirmBody,
      confirmBtn,
      classroomUrl,
      isFr ? "Flux Sécurisé DRM Kairos" : "Kairos DRM Protected"
    ).catch(() => {});

    return res.status(200).json({
      success: true,
      message: "Payment confirmed, student unlocked & WhatsApp notified",
      student: updated
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// Internal Automatic Payment Confirmation Notification API
// POST /api/internal/send-payment-notification
// Protected by service-to-service key
app.post("/api/internal/send-payment-notification", async (req, res) => {
  try {
    const serviceKey = req.headers["x-service-key"] || (req.headers.authorization && req.headers.authorization.split(" ")[1]);
    const expectedKey = process.env.INTERNAL_SERVICE_KEY || "kairos_internal_service_key_2026_bot_auth_secret";

    if (!serviceKey || serviceKey !== expectedKey) {
      return res.status(401).json({ error: "Unauthorized: Invalid or missing service key" });
    }

    const { phone, templateName, parameters, languageCode, paymentId, studentName, courseName, language } = req.body;
    if (!phone) {
      return res.status(400).json({ error: "Phone number is required." });
    }

    const whatsappService = require("./services/whatsappService");
    const isFrench = String(language || languageCode || '').toLowerCase().startsWith('fr');
    const sName = (studentName || parameters?.[0] || 'Student').trim();
    const cName = (courseName || parameters?.[1] || (isFrench ? 'Cours de Réussite Commerciale' : 'Business Success Class')).trim();

    let confirmationText = '';
    if (isFrench) {
      confirmationText = 
`Bonjour ${sName} ! 🎉

Votre paiement pour ${cName} a été confirmé avec succès.

Votre inscription est maintenant active. Vous pouvez accéder à votre formation via la plateforme d’apprentissage WhatsApp Kairos.

Bonne formation ! 📚✨

— L’équipe Kairos`;
    } else {
      confirmationText = 
`Hello ${sName}! 🎉

Your payment for ${cName} has been confirmed successfully.

Your enrolment is now active. You can access your course through the Kairos WhatsApp Learning Platform.

Happy Learning! 📚✨

— Team Kairos`;
    }

    let result = await whatsappService.sendTextMessage(phone, confirmationText);
    if (!result && templateName) {
      result = await whatsappService.sendTemplateMessage(
        phone,
        templateName,
        parameters || [sName, cName],
        languageCode || (isFrench ? "fr" : "en_US")
      );
    }

    if (result && result.messages && result.messages.length > 0) {
      const messageId = result.messages[0].id;
      console.log(`[Automatic Notification Success] Sent ${templateName} to +${phone} (Payment #${paymentId}) | msgId: ${messageId}`);
      return res.status(200).json({
        success: true,
        messageId,
        recipient: phone,
        templateName
      });
    }

    return res.status(502).json({
      success: false,
      error: "Meta API rejected message or returned no message ID"
    });
  } catch (err) {
    console.error("[Automatic Notification Error]:", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// 7. Student CRM / Leads Inspection API
app.get("/students", (req, res) => {
  try {
    const list = googleSheetService.readLocalStudents();
    res.json({
      totalStudents: list.length,
      students: list
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to read students database" });
  }
});

// Leads compatibility endpoint
app.get("/leads", (req, res) => {
  try {
    const leadsPath = path.join(__dirname, "data", "leads.json");
    if (fs.existsSync(leadsPath)) {
      const data = JSON.parse(fs.readFileSync(leadsPath, "utf8"));
      return res.json({ totalLeads: data.length, leads: data });
    }
    return res.json({ totalLeads: 0, leads: [] });
  } catch (err) {
    return res.status(500).json({ error: "Failed to read leads store" });
  }
});

// 404 Route Handler
app.use((req, res) => {
  res.status(404).json({
    error: "Route not found.",
    availableEndpoints: [
      "/webhook (Meta WhatsApp Webhook)",
      "/classroom/:sessionId (Classroom Web Player)",
      "/api/video/stream/:token (DRM Video Stream)",
      "/health (24/7 Cloud Uptime Healthcheck)",
      "/students (Student CRM List)"
    ]
  });
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error("[Internal Server Error]:", err.message);
  res.status(500).json({ error: "Internal Server Error" });
});

// =========================================================================
// 24/7 CLOUD HOST RELIABILITY (Render / Railway Keep-Alive Background Ping)
// =========================================================================
const KEEP_ALIVE_INTERVAL = 10 * 60 * 1000; // 10 minutes

function startKeepAlivePing() {
  setInterval(async () => {
    const serverUrl = process.env.RENDER_EXTERNAL_URL || process.env.SERVER_BASE_URL;
    if (serverUrl && serverUrl.startsWith("http") && !serverUrl.includes("localhost")) {
      try {
        const pingUrl = `${serverUrl.replace(/\/+$/, "")}/health`;
        const res = await axios.get(pingUrl, { timeout: 8000 });
        console.log(`[Keep-Alive 24/7] Pinged ${pingUrl} - Status: ${res.status} OK at ${new Date().toISOString()}`);
      } catch (err) {
        console.warn(`[Keep-Alive Ping Warning] Cloud self-ping to ${serverUrl} failed: ${err.message}`);
      }
    }
  }, KEEP_ALIVE_INTERVAL);
}

// Start Server
app.listen(PORT, "0.0.0.0", () => {
  console.log("==================================================");
  console.log("🚀 Kairos 24/7 WhatsApp Chatbot & DRM Backend is LIVE");
  console.log(`📡 Server running on: http://localhost:${PORT}`);
  console.log(`🔗 Webhook GET/POST endpoint: http://localhost:${PORT}/webhook`);
  console.log(`🔒 DRM Classroom player base: http://localhost:${PORT}/classroom/:sessionId`);
  console.log(`📱 WhatsApp Number: ${process.env.WHATSAPP_PHONE_NUMBER || "+919629531891"}`);
  console.log(`🗄️ Database: AWS RDS PostgreSQL (${process.env.DB_HOST || "kairos-dev-db.cstyogquglrh.us-east-1.rds.amazonaws.com"})`);
  console.log("==================================================");

  startKeepAlivePing();
});
