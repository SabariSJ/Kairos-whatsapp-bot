const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const QRCode = require("qrcode");
const db = require("../config/db");
const razorpayAdapter = require("./gateways/razorpayAdapter");
const paymentService = require("./paymentService");
const googleSheetService = require("./googleSheetService");
const drmService = require("./drmService");
const whatsappService = require("./whatsappService");

const TRANSACTIONS_FILE = path.join(__dirname, "..", "data", "payment_transactions.json");

// Adapter Registry: Add future providers (paystack, stripe, cinetpay, flutterwave) here
const GATEWAY_ADAPTERS = {
  razorpay: razorpayAdapter
};

let txTableReady = false;

function getTokenSecret() {
  return process.env.PAYMENT_TOKEN_SECRET || process.env.DRM_SECRET_KEY || "kairos_payment_secret_2026";
}

function getActiveProviderName() {
  const configured = String(process.env.PAYMENT_GATEWAY_PROVIDER || "razorpay").trim().toLowerCase();
  return GATEWAY_ADAPTERS[configured] ? configured : "razorpay";
}

function getAdapter(providerName = null) {
  const name = String(providerName || getActiveProviderName()).trim().toLowerCase();
  return GATEWAY_ADAPTERS[name] || razorpayAdapter;
}

function getDefaultCoursePricing(language = "en") {
  const amountMinor = parseInt(process.env.PAYMENT_COURSE_AMOUNT || "100", 10);
  const currency = String(process.env.PAYMENT_CURRENCY || "INR").trim().toUpperCase();
  return {
    amountMinor: Number.isFinite(amountMinor) && amountMinor > 0 ? amountMinor : 100,
    currency
  };
}

function formatMoneyDisplay(amountMinor, currency = "INR") {
  const major = (Number(amountMinor || 0) / 100).toFixed(2).replace(/\.00$/, "");
  if (currency === "INR") return `₹${major}`;
  return `${major} ${currency}`;
}

/**
 * Create a tamper-proof HMAC-SHA256 signed checkout token for an unpaid student.
 */
function signCheckoutToken(student, expiresInMs = 5 * 60 * 1000) {
  const { amountMinor, currency } = getDefaultCoursePricing(student.languageCode || student.language);
  const payload = {
    registrationId: student.registrationId || null,
    phone: student.phone || "",
    countryCode: student.countryCode || "",
    name: student.name || "Student",
    email: student.email || "",
    course: student.course || "Business Success Class",
    language: (student.languageCode === "fr" || googleSheetService.isFrench(student.language)) ? "fr" : "en",
    amountMinor,
    currency,
    iat: Date.now(),
    exp: Date.now() + expiresInMs
  };

  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getTokenSecret()).update(payloadB64).digest("base64url");
  return `${payloadB64}.${sig}`;
}

function verifyCheckoutToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [payloadB64, sig] = token.split(".");
  if (!payloadB64 || !sig) return null;

  const expectedSig = crypto.createHmac("sha256", getTokenSecret()).update(payloadB64).digest("base64url");
  const sigBuf = Buffer.from(sig, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(Buffer.from(payloadB64, "base64url").toString("utf8"));
    if (payload.exp && Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Build the direct payment link sent inside WhatsApp when a student has not paid.
 */
function buildStudentPaymentUrl(student, serverBase) {
  const base = (serverBase || process.env.RENDER_EXTERNAL_URL || process.env.SERVER_BASE_URL || "https://kairos-whatsapp-bot-cy5w.onrender.com").replace(/\/+$/, "");
  const token = signCheckoutToken(student);
  return `${base}/pay/${token}`;
}

async function ensureTransactionsTable() {
  if (txTableReady) return;
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS public.wa_payment_transactions (
        transaction_id SERIAL PRIMARY KEY,
        registration_id BIGINT,
        phone_e164 VARCHAR(30) NOT NULL,
        provider VARCHAR(40) NOT NULL,
        provider_order_id VARCHAR(120),
        provider_payment_id VARCHAR(120) UNIQUE,
        provider_signature VARCHAR(255),
        amount_minor INTEGER NOT NULL,
        currency VARCHAR(10) NOT NULL DEFAULT 'INR',
        status VARCHAR(30) NOT NULL DEFAULT 'created',
        raw_payload JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    txTableReady = true;
  } catch (err) {
    console.warn("[PaymentGateway] Could not initialize wa_payment_transactions table:", err.message);
  }
}

function readLocalTransactions() {
  try {
    if (!fs.existsSync(TRANSACTIONS_FILE)) return [];
    const data = JSON.parse(fs.readFileSync(TRANSACTIONS_FILE, "utf8") || "[]");
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function saveLocalTransaction(tx) {
  try {
    const dir = path.dirname(TRANSACTIONS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const list = readLocalTransactions();
    const idx = tx.providerPaymentId
      ? list.findIndex(item => item.providerPaymentId === tx.providerPaymentId)
      : -1;
    if (idx >= 0) {
      list[idx] = { ...list[idx], ...tx, updatedAt: new Date().toISOString() };
    } else {
      list.push({ ...tx, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    }
    fs.writeFileSync(TRANSACTIONS_FILE, JSON.stringify(list.slice(-1000), null, 2), "utf8");
  } catch (err) {
    console.warn("[PaymentGateway] Local transaction log warning:", err.message);
  }
}

async function isPaymentAlreadyProcessed(providerPaymentId) {
  if (!providerPaymentId) return false;
  const local = readLocalTransactions();
  if (local.some(t => t.providerPaymentId === providerPaymentId && t.status === "paid")) {
    return true;
  }
  try {
    await ensureTransactionsTable();
    const res = await db.query(
      `SELECT 1 FROM public.wa_payment_transactions WHERE provider_payment_id = $1 AND status = 'paid' LIMIT 1`,
      [providerPaymentId]
    );
    return res.rowCount > 0;
  } catch {
    return false;
  }
}

async function recordTransaction(tx) {
  saveLocalTransaction(tx);
  try {
    await ensureTransactionsTable();
    await db.query(
      `INSERT INTO public.wa_payment_transactions
        (registration_id, phone_e164, provider, provider_order_id, provider_payment_id, provider_signature, amount_minor, currency, status, raw_payload)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (provider_payment_id) DO UPDATE SET
         status = EXCLUDED.status,
         provider_signature = COALESCE(EXCLUDED.provider_signature, wa_payment_transactions.provider_signature),
         raw_payload = COALESCE(EXCLUDED.raw_payload, wa_payment_transactions.raw_payload),
         updated_at = NOW()`,
      [
        tx.registrationId || null,
        tx.phone || "",
        tx.provider || getActiveProviderName(),
        tx.providerOrderId || null,
        tx.providerPaymentId || null,
        tx.providerSignature || null,
        tx.amountMinor || 0,
        tx.currency || "INR",
        tx.status || "created",
        JSON.stringify(tx.rawPayload || {})
      ]
    );
  } catch (err) {
    console.warn("[PaymentGateway] DB transaction insert skipped:", err.message);
  }
}

/**
 * Initialize a gateway checkout session (Razorpay Order when keys exist,
 * or safe Sandbox/Demo Checkout mode when RAZORPAY_KEY_ID is not yet set).
 */
async function createCheckoutSession(tokenPayload) {
  const providerName = getActiveProviderName();
  const adapter = getAdapter(providerName);
  const fullPhone = buildFullPhone(tokenPayload.countryCode, tokenPayload.phone);

  if (adapter.isConfigured()) {
    const order = await adapter.createOrder({
      amountMinor: tokenPayload.amountMinor,
      currency: tokenPayload.currency,
      receipt: `kairos_reg_${tokenPayload.registrationId || tokenPayload.phone}_${Date.now()}`.slice(0, 40),
      notes: {
        registrationId: String(tokenPayload.registrationId || ""),
        phone: fullPhone,
        studentName: tokenPayload.name || "Student",
        course: tokenPayload.course || "Business Success Class",
        language: tokenPayload.language || "en"
      }
    });

    await recordTransaction({
      registrationId: tokenPayload.registrationId,
      phone: fullPhone,
      provider: providerName,
      providerOrderId: order.orderId,
      providerPaymentId: null,
      amountMinor: order.amountMinor,
      currency: order.currency,
      status: "created",
      rawPayload: order.raw
    });

    return {
      mode: "live_gateway",
      provider: providerName,
      keyId: order.keyId,
      orderId: order.orderId,
      amountMinor: order.amountMinor,
      currency: order.currency,
      amountFormatted: formatMoneyDisplay(order.amountMinor, order.currency),
      expiresAt: tokenPayload.exp || (Date.now() + 5 * 60 * 1000)
    };
  }

  // Fallback Sandbox mode if Razorpay keys are not yet configured in .env / Render
  const sandboxAllowed = process.env.PAYMENT_SANDBOX_FALLBACK !== "false";
  if (!sandboxAllowed) {
    throw new Error(`${providerName} gateway keys are missing and sandbox fallback is disabled.`);
  }

  return {
    mode: "sandbox",
    provider: providerName,
    keyId: null,
    orderId: `order_sandbox_${Date.now()}`,
    amountMinor: tokenPayload.amountMinor,
    currency: tokenPayload.currency,
    amountFormatted: formatMoneyDisplay(tokenPayload.amountMinor, tokenPayload.currency),
    expiresAt: tokenPayload.exp || (Date.now() + 5 * 60 * 1000)
  };
}

function buildFullPhone(countryCode, phone) {
  const cc = String(countryCode || "").replace(/\D/g, "");
  const num = String(phone || "").replace(/\D/g, "");
  if (!num) return "";
  if (cc && num.startsWith(cc) && num.length > 10) return num;
  if (cc) return `${cc}${num}`;
  if (num.length === 10 && ["6", "7", "8", "9"].includes(num[0])) return `91${num}`;
  return num;
}

/**
 * Resolve registration_id from token payload or phone number in PostgreSQL.
 */
async function resolveRegistrationId({ registrationId, phone }) {
  if (registrationId) return registrationId;
  const cleanDigits = String(phone || "").replace(/\D/g, "");
  const phone10 = googleSheetService.normalizePhone(cleanDigits);
  if (!cleanDigits && !phone10) return null;

  try {
    const res = await db.query(
      `SELECT r.registration_id
       FROM public.wa_registrations r
       WHERE REPLACE(r.country_code, '+', '') || r.phone_number = $1
          OR r.phone_number = $2
          OR (LENGTH($2) >= 8 AND r.phone_number LIKE '%' || $2)
       ORDER BY r.registered_at DESC
       LIMIT 1`,
      [cleanDigits, phone10]
    );
    return res.rowCount > 0 ? res.rows[0].registration_id : null;
  } catch {
    return null;
  }
}

/**
 * Finalize a verified payment:
 * 1. Check idempotency so duplicate webhook/callback calls don't double-notify
 * 2. Record payment in wa_payment_transactions
 * 3. Mark wa_payments = 'Paid' & activate wa_enrollments (transactional via paymentService)
 * 4. Sync local cache & create Unit 1 classroom session
 * 5. Send Unit 1 Classroom CTA button directly on WhatsApp
 */
async function finalizeSuccessfulPayment({
  provider = "razorpay",
  registrationId,
  phone,
  countryCode = "",
  studentName = "Student",
  courseName = "Business Success Class",
  language = "en",
  providerOrderId,
  providerPaymentId,
  providerSignature = null,
  amountMinor = 100,
  currency = "INR",
  rawPayload = {},
  serverBase = null
}) {
  const fullPhone = buildFullPhone(countryCode, phone);
  const phone10 = googleSheetService.normalizePhone(fullPhone || phone);

  if (providerPaymentId && await isPaymentAlreadyProcessed(providerPaymentId)) {
    const classroomSession = drmService.createSession({
      phone: fullPhone || phone10,
      name: studentName,
      course: courseName,
      module: 1,
      progressSeconds: 0,
      language: language === "fr" ? "fr" : "en"
    });
    const base = (serverBase || process.env.RENDER_EXTERNAL_URL || process.env.SERVER_BASE_URL || "https://kairos-whatsapp-bot-cy5w.onrender.com").replace(/\/+$/, "");
    return {
      alreadyProcessed: true,
      classroomUrl: `${base}/classroom/${classroomSession.sessionId}`
    };
  }

  const resolvedRegId = await resolveRegistrationId({ registrationId, phone: fullPhone || phone10 });

  await recordTransaction({
    registrationId: resolvedRegId,
    phone: fullPhone || phone10,
    provider,
    providerOrderId,
    providerPaymentId,
    providerSignature,
    amountMinor,
    currency,
    status: "paid",
    rawPayload
  });

  if (resolvedRegId) {
    try {
      await paymentService.updatePaymentStatusByRegistrationId(resolvedRegId, "Paid", `gateway:${provider}`);
    } catch (err) {
      console.warn("[PaymentGateway] updatePaymentStatusByRegistrationId warning:", err.message);
    }
  }

  // Clear cached student & update local cache so chatbot reflects Paid immediately
  try {
    const backendStudentService = require("./backendStudentService");
    backendStudentService.clearCache();
  } catch (_) {}

  try {
    await googleSheetService.updateProgress(phone10, {
      name: studentName,
      course: courseName,
      paymentStatus: "yes",
      currentModule: 1,
      progressSeconds: 0
    });
  } catch (_) {}

  const isFr = language === "fr" || googleSheetService.isFrench(language);
  const base = (serverBase || process.env.RENDER_EXTERNAL_URL || process.env.SERVER_BASE_URL || "https://kairos-whatsapp-bot-cy5w.onrender.com").replace(/\/+$/, "");

  const session = drmService.createSession({
    phone: fullPhone || phone10,
    name: studentName,
    course: courseName,
    module: 1,
    progressSeconds: 0,
    language: isFr ? "fr" : "en"
  });
  const classroomUrl = `${base}/classroom/${session.sessionId}`;

  // Send the Paid Student Welcome & Course Menu (Image 1 flow: Poster + Start Class / Start from 00:00 / Course Details)
  const { buildPaidStudentMenu } = require("./chatbotService");
  const paidMenuMessages = buildPaidStudentMenu(
    {
      name: studentName,
      phone: phone10,
      course: courseName,
      paymentStatus: "yes",
      language: isFr ? "français" : "english",
      languageCode: isFr ? "fr" : "en"
    },
    fullPhone || phone10,
    base,
    isFr ? "fr" : "en"
  );

  whatsappService
    .sendMessageSequence(fullPhone || phone10, paidMenuMessages)
    .catch(err => console.warn("[PaymentGateway] WhatsApp paid menu warning:", err.message));

  return {
    alreadyProcessed: false,
    registrationId: resolvedRegId,
    providerPaymentId,
    classroomUrl
  };
}

/**
 * Validate manual UPI Transaction ID / 12-digit UTR so payment cannot be bypassed with blank or dummy text.
 */
function validateTransactionId(rawTxId) {
  const txId = String(rawTxId || "").trim().replace(/\s+/g, "");
  if (!txId) {
    return { valid: false, error: "Transaction ID / UTR is required. Please complete the payment and enter your Transaction ID." };
  }
  if (txId.includes("@")) {
    return { valid: false, error: "Please enter the UPI Transaction ID / 12-digit UTR from your payment receipt, not a UPI ID." };
  }
  if (!/^[A-Za-z0-9]{10,35}$/.test(txId) || (txId.match(/\d/g) || []).length < 6) {
    return { valid: false, error: "Invalid Transaction ID / UTR format. Please enter a valid 10–35 character Transaction ID (e.g. 12-digit UTR)." };
  }
  if (/^(.)\1+$/.test(txId) || txId === "1234567890" || txId === "123456789012" || txId === "012345678901") {
    return { valid: false, error: "Please enter a genuine Transaction ID / UTR from your UPI payment receipt." };
  }
  return { valid: true, txId };
}

/**
 * Verify a Checkout payment submission from /pay/:token
 */
async function verifyCheckoutCallback(providerName, body = {}, serverBase = null) {
  const provider = String(providerName || getActiveProviderName()).toLowerCase();
  const adapter = getAdapter(provider);
  const tokenPayload = verifyCheckoutToken(body.token);

  if (!tokenPayload) {
    const err = new Error("Invalid or expired checkout link. Please request a fresh payment link on WhatsApp.");
    err.statusCode = 401;
    throw err;
  }

  // Handle UPI QR / Sandbox Verification cleanly when gateway keys are not yet configured
  if (body.sandbox === true && !adapter.isConfigured() && process.env.PAYMENT_SANDBOX_FALLBACK !== "false") {
    const txCheck = validateTransactionId(body.transactionId || body.utr || body.upiId);
    if (!txCheck.valid) {
      const err = new Error(txCheck.error);
      err.statusCode = 400;
      throw err;
    }

    if (await isPaymentAlreadyProcessed(txCheck.txId)) {
      const err = new Error("This Transaction ID / UTR has already been used. Please enter a new payment Transaction ID.");
      err.statusCode = 409;
      throw err;
    }

    return finalizeSuccessfulPayment({
      provider,
      registrationId: tokenPayload.registrationId,
      phone: tokenPayload.phone,
      countryCode: tokenPayload.countryCode,
      studentName: tokenPayload.name,
      courseName: tokenPayload.course,
      language: tokenPayload.language,
      providerOrderId: body.razorpay_order_id || `order_qr_${Date.now()}`,
      providerPaymentId: txCheck.txId,
      amountMinor: tokenPayload.amountMinor,
      currency: tokenPayload.currency,
      rawPayload: {
        mode: "upi_qr_manual_ref",
        paymentMethod: body.paymentMethod || "upi_qr",
        transactionId: txCheck.txId,
        verifiedAt: new Date().toISOString()
      },
      serverBase
    });
  }

  const isValid = adapter.verifyCheckoutSignature({
    razorpay_order_id: body.razorpay_order_id,
    razorpay_payment_id: body.razorpay_payment_id,
    razorpay_signature: body.razorpay_signature
  });

  if (!isValid) {
    const err = new Error("Payment signature verification failed.");
    err.statusCode = 400;
    throw err;
  }

  return finalizeSuccessfulPayment({
    provider,
    registrationId: tokenPayload.registrationId,
    phone: tokenPayload.phone,
    countryCode: tokenPayload.countryCode,
    studentName: tokenPayload.name,
    courseName: tokenPayload.course,
    language: tokenPayload.language,
    providerOrderId: body.razorpay_order_id,
    providerPaymentId: body.razorpay_payment_id,
    providerSignature: body.razorpay_signature,
    amountMinor: tokenPayload.amountMinor,
    currency: tokenPayload.currency,
    rawPayload: body,
    serverBase
  });
}

/**
 * Process a Payment Gateway Webhook event (e.g. Razorpay payment.captured / order.paid / payment_link.paid)
 */
async function processGatewayWebhook(providerName, rawBody, payload, headers = {}, serverBase = null) {
  const provider = String(providerName || getActiveProviderName()).toLowerCase();
  const adapter = getAdapter(provider);

  const sigHeader = headers["x-razorpay-signature"] || headers["X-Razorpay-Signature"] || "";
  if (!adapter.verifyWebhookSignature(rawBody, sigHeader)) {
    const err = new Error("Invalid gateway webhook signature.");
    err.statusCode = 401;
    throw err;
  }

  const event = adapter.parseWebhookEvent(payload);
  if (!event.isPaid) {
    return { handled: true, ignored: true, event: event.eventName };
  }

  const notes = payload?.payload?.payment?.entity?.notes || payload?.payload?.order?.entity?.notes || {};
  return finalizeSuccessfulPayment({
    provider,
    registrationId: event.registrationId,
    phone: event.phone,
    studentName: notes.studentName || "Student",
    courseName: notes.course || "Business Success Class",
    language: notes.language || "en",
    providerOrderId: event.providerOrderId,
    providerPaymentId: event.providerPaymentId,
    providerSignature: sigHeader,
    amountMinor: event.amountMinor,
    currency: event.currency,
    rawPayload: payload,
    serverBase
  });
}

/**
 * Poll real-time payment status for /pay/:token:
 * Checks RDS wa_payments (e.g. webhook or staff confirmation) and live Razorpay Order payments.
 */
async function checkPaymentStatus({ token, orderId = null, serverBase = null }) {
  const tokenPayload = verifyCheckoutToken(token);
  if (!tokenPayload) {
    return { valid: false, paid: false, expired: true };
  }

  const fullPhone = buildFullPhone(tokenPayload.countryCode, tokenPayload.phone);
  const resolvedRegId = await resolveRegistrationId({
    registrationId: tokenPayload.registrationId,
    phone: fullPhone || tokenPayload.phone
  });

  if (resolvedRegId) {
    try {
      const payRes = await db.query(
        `SELECT payment_id, status FROM public.wa_payments WHERE registration_id = $1 ORDER BY payment_id DESC LIMIT 1`,
        [resolvedRegId]
      );
      if (payRes.rowCount > 0 && payRes.rows[0].status === "Paid") {
        const txRes = await db.query(
          `SELECT provider_payment_id FROM public.wa_payment_transactions WHERE registration_id = $1 AND status = 'paid' ORDER BY transaction_id DESC LIMIT 1`,
          [resolvedRegId]
        ).catch(() => ({ rowCount: 0, rows: [] }));

        return {
          valid: true,
          paid: true,
          providerPaymentId: txRes.rowCount > 0 ? txRes.rows[0].provider_payment_id : `pay_rds_${payRes.rows[0].payment_id}`
        };
      }
    } catch (_) {}
  }

  const provider = getActiveProviderName();
  const adapter = getAdapter(provider);
  if (adapter.isConfigured() && orderId && typeof adapter.fetchCapturedOrderPayment === "function") {
    const captured = await adapter.fetchCapturedOrderPayment(orderId);
    if (captured) {
      const finalized = await finalizeSuccessfulPayment({
        provider,
        registrationId: resolvedRegId,
        phone: tokenPayload.phone,
        countryCode: tokenPayload.countryCode,
        studentName: tokenPayload.name,
        courseName: tokenPayload.course,
        language: tokenPayload.language,
        providerOrderId: orderId,
        providerPaymentId: captured.id,
        amountMinor: captured.amount || tokenPayload.amountMinor,
        currency: captured.currency || tokenPayload.currency,
        rawPayload: captured,
        serverBase
      });
      return {
        valid: true,
        paid: true,
        providerPaymentId: finalized.providerPaymentId || captured.id
      };
    }
  }

  return { valid: true, paid: false };
}

/**
 * Build a standard UPI QR URI with prefilled fixed amount (am=...) so scanning never asks the user to type the fee.
 */
function buildUpiPaymentUri(tokenPayload = {}) {
  const upiId = (process.env.PAYMENT_UPI_ID || "9500406150@hdfc").trim();
  const payeeName = encodeURIComponent((process.env.PAYMENT_UPI_NAME || "Kairos").trim());
  const currency = encodeURIComponent(String(tokenPayload.currency || "INR").trim().toUpperCase());
  const amountMajor = (Number(tokenPayload.amountMinor || 100) / 100).toFixed(2);
  const note = encodeURIComponent(`Kairos Course Reg ${tokenPayload.registrationId || ""}`.trim());
  return `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${payeeName}&am=${amountMajor}&cu=${currency}&tn=${note}`;
}

async function generateUpiQrPngBuffer(tokenPayload = {}) {
  const upiUri = buildUpiPaymentUri(tokenPayload);
  return QRCode.toBuffer(upiUri, {
    type: "png",
    width: 360,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#0f172a",
      light: "#ffffff"
    }
  });
}

module.exports = {
  getActiveProviderName,
  getAdapter,
  getDefaultCoursePricing,
  formatMoneyDisplay,
  signCheckoutToken,
  verifyCheckoutToken,
  buildStudentPaymentUrl,
  createCheckoutSession,
  verifyCheckoutCallback,
  processGatewayWebhook,
  finalizeSuccessfulPayment,
  checkPaymentStatus,
  buildUpiPaymentUri,
  generateUpiQrPngBuffer
};
