const crypto = require("crypto");
const axios = require("axios");

const RAZORPAY_API_BASE = "https://api.razorpay.com/v1";

/**
 * Razorpay Gateway Adapter
 * Implements the unified PaymentGatewayAdapter interface so another provider
 * (e.g., Paystack, CinetPay, Stripe, Flutterwave) can be swapped via PAYMENT_GATEWAY_PROVIDER.
 */
class RazorpayAdapter {
  constructor() {
    this.providerName = "razorpay";
  }

  getCredentials() {
    return {
      keyId: (process.env.RAZORPAY_KEY_ID || "").trim(),
      keySecret: (process.env.RAZORPAY_KEY_SECRET || "").trim(),
      webhookSecret: (process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET || "").trim()
    };
  }

  isConfigured() {
    const { keyId, keySecret } = this.getCredentials();
    return Boolean(keyId && keySecret);
  }

  getAuthHeader() {
    const { keyId, keySecret } = this.getCredentials();
    const encoded = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
    return `Basic ${encoded}`;
  }

  /**
   * Create a Razorpay Order for Embedded Razorpay Checkout.
   */
  async createOrder({ amountMinor, currency = "INR", receipt, notes = {} }) {
    if (!this.isConfigured()) {
      throw new Error("Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.");
    }

    const response = await axios.post(
      `${RAZORPAY_API_BASE}/orders`,
      {
        amount: Number(amountMinor),
        currency: String(currency || "INR").toUpperCase(),
        receipt: String(receipt || `kairos_${Date.now()}`).slice(0, 40),
        notes
      },
      {
        headers: {
          Authorization: this.getAuthHeader(),
          "Content-Type": "application/json"
        },
        timeout: 15000
      }
    );

    const data = response.data || {};
    return {
      provider: this.providerName,
      orderId: data.id,
      amountMinor: data.amount,
      currency: data.currency,
      receipt: data.receipt,
      status: data.status,
      keyId: this.getCredentials().keyId,
      raw: data
    };
  }

  /**
   * Create a Razorpay Hosted Payment Link (rzp.io short URL) via Payment Links API.
   */
  async createPaymentLink({
    amountMinor,
    currency = "INR",
    description,
    referenceId,
    customer = {},
    callbackUrl,
    notes = {}
  }) {
    if (!this.isConfigured()) {
      throw new Error("Razorpay credentials (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured.");
    }

    const payload = {
      amount: Number(amountMinor),
      currency: String(currency || "INR").toUpperCase(),
      accept_partial: false,
      description: String(description || "Kairos Course Enrollment").slice(0, 200),
      reference_id: String(referenceId || `kairos_ref_${Date.now()}`).slice(0, 40),
      customer: {
        name: customer.name || "Student",
        email: customer.email || undefined,
        contact: customer.phone ? `+${String(customer.phone).replace(/\D/g, "")}` : undefined
      },
      notify: {
        sms: false,
        email: Boolean(customer.email)
      },
      reminder_enable: false,
      notes,
      callback_url: callbackUrl || undefined,
      callback_method: callbackUrl ? "get" : undefined
    };

    const response = await axios.post(`${RAZORPAY_API_BASE}/payment_links`, payload, {
      headers: {
        Authorization: this.getAuthHeader(),
        "Content-Type": "application/json"
      },
      timeout: 15000
    });

    const data = response.data || {};
    return {
      provider: this.providerName,
      providerLinkId: data.id,
      checkoutUrl: data.short_url,
      amountMinor: data.amount,
      currency: data.currency,
      status: data.status,
      raw: data
    };
  }

  /**
   * Verify Razorpay Standard Checkout callback signature:
   * HMAC-SHA256(razorpay_order_id + "|" + razorpay_payment_id, RAZORPAY_KEY_SECRET)
   */
  verifyCheckoutSignature({ razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
    const { keySecret } = this.getCredentials();
    if (!keySecret || !razorpay_order_id || !razorpay_payment_id || !razorpay_signature) {
      return false;
    }
    const expected = crypto
      .createHmac("sha256", keySecret)
      .update(`${razorpay_order_id}|${razorpay_payment_id}`)
      .digest("hex");

    const sigBuf = Buffer.from(String(razorpay_signature), "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }

  /**
   * Verify Razorpay Payment Link redirect signature:
   * HMAC-SHA256(payment_link_id|reference_id|status|payment_id, RAZORPAY_KEY_SECRET)
   */
  verifyPaymentLinkSignature({
    razorpay_payment_link_id,
    razorpay_payment_link_reference_id,
    razorpay_payment_link_status,
    razorpay_payment_id,
    razorpay_signature
  }) {
    const { keySecret } = this.getCredentials();
    if (!keySecret || !razorpay_payment_link_id || !razorpay_payment_id || !razorpay_signature) {
      return false;
    }
    const message = `${razorpay_payment_link_id}|${razorpay_payment_link_reference_id || ""}|${razorpay_payment_link_status || ""}|${razorpay_payment_id}`;
    const expected = crypto.createHmac("sha256", keySecret).update(message).digest("hex");

    const sigBuf = Buffer.from(String(razorpay_signature), "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }

  /**
   * Verify Razorpay Webhook signature (X-Razorpay-Signature header against raw JSON body).
   */
  verifyWebhookSignature(rawBody, signatureHeader) {
    const { webhookSecret } = this.getCredentials();
    if (!webhookSecret || !rawBody || !signatureHeader) {
      return false;
    }
    const expected = crypto
      .createHmac("sha256", webhookSecret)
      .update(rawBody)
      .digest("hex");

    const sigBuf = Buffer.from(String(signatureHeader), "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  }

  /**
   * Normalize Razorpay webhook payload into a provider-agnostic event object.
   */
  parseWebhookEvent(payload = {}) {
    const eventName = payload.event || "";
    const paymentEntity = payload.payload?.payment?.entity || {};
    const orderEntity = payload.payload?.order?.entity || {};
    const linkEntity = payload.payload?.payment_link?.entity || {};

    const notes = {
      ...(orderEntity.notes || {}),
      ...(linkEntity.notes || {}),
      ...(paymentEntity.notes || {})
    };

    const isPaid =
      eventName === "payment.captured" ||
      eventName === "order.paid" ||
      eventName === "payment_link.paid";

    return {
      provider: this.providerName,
      eventName,
      isPaid,
      registrationId: notes.registrationId || null,
      phone: notes.phone || paymentEntity.contact || null,
      providerOrderId: paymentEntity.order_id || orderEntity.id || linkEntity.order_id || null,
      providerPaymentId: paymentEntity.id || null,
      providerLinkId: linkEntity.id || null,
      amountMinor: paymentEntity.amount || orderEntity.amount || linkEntity.amount || null,
      currency: paymentEntity.currency || orderEntity.currency || linkEntity.currency || "INR",
      raw: payload
    };
  }

  /**
   * Fetch captured/paid payment for a Razorpay Order (GET /v1/orders/:orderId/payments)
   */
  async fetchCapturedOrderPayment(orderId) {
    if (!this.isConfigured() || !orderId || String(orderId).startsWith("order_sandbox_")) {
      return null;
    }
    try {
      const response = await axios.get(`${RAZORPAY_API_BASE}/orders/${encodeURIComponent(orderId)}/payments`, {
        headers: { Authorization: this.getAuthHeader() },
        timeout: 10000
      });
      const items = response.data?.items || [];
      return items.find(p => p && (p.status === "captured" || p.status === "authorized")) || null;
    } catch {
      return null;
    }
  }
}

module.exports = new RazorpayAdapter();
