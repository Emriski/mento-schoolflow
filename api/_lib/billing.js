// Server-side subscription & billing engine for SchoolFlow.
// Enforces:
//   - 14-day free trial (0-day grace; access locks immediately after day 14)
//   - Monthly plan: ₦10,000 / 30 days (5-day grace period after expiry before lockout)
//   - Annual Premium plan: ₦70,000 / 365 days (10-day grace period after expiry before lockout)
//   - Tokenized Paystack card checkout (PCI-DSS safe: raw card numbers/CVVs never touch this server)
//   - Bank transfer proof submission + platform-owner verification workflow

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";

const DAY_MS = 24 * 60 * 60 * 1000;
// Safe rollout anchor so pre-existing live schools get a clean 14-day trial window
// even before the optional SQL migration is applied.
const BILLING_ROLLOUT_ANCHOR_MS = Date.parse("2026-12-04T00:00:00Z");

export const BILLING_PLANS = {
  trial: {
    code: "trial",
    label: "14-Day Free Trial",
    priceNgn: 0,
    amountKobo: 0,
    durationDays: 14,
    graceDays: 0,
  },
  monthly: {
    code: "monthly",
    label: "Monthly Plan",
    priceNgn: 10000,
    amountKobo: 1000000,
    durationDays: 30,
    graceDays: 5,
  },
  annual: {
    code: "annual",
    label: "Annual Premium",
    priceNgn: 70000,
    amountKobo: 7000000,
    durationDays: 365,
    graceDays: 10,
  },
};

const REFERENCE_PATTERN = /^[A-Za-z0-9._-]{6,100}$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// In-memory preview fallback strictly for local/staging testing before the SQL migration is applied.
const fallbackSubscriptions = new Map();
const fallbackPayments = new Map();

function getServiceRoleKey() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
}

function getPaystackSecretKey() {
  return String(process.env.PAYSTACK_SECRET_KEY || "").trim();
}

function getPlatformAdminEmails() {
  return new Set(
    String(process.env.BILLING_PLATFORM_ADMIN_EMAILS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

function getBankTransferConfig() {
  const bankName = String(process.env.BILLING_BANK_NAME || "").trim();
  const accountName = String(process.env.BILLING_ACCOUNT_NAME || "").trim();
  const accountNumber = String(process.env.BILLING_ACCOUNT_NUMBER || "").trim();
  const configured = Boolean(bankName && accountName && accountNumber);
  return {
    configured,
    bankName: bankName || "Configure BILLING_BANK_NAME in server settings",
    accountName: accountName || "Mento Solutions (SchoolFlow)",
    accountNumber: accountNumber || "Pending account configuration",
  };
}

function isMissingTableError(status, text) {
  if (status === 404) return true;
  const s = String(text || "");
  return s.includes("PGRST205") || s.includes("42P01") || s.includes("Could not find the table");
}

function buildRestHeaders(req, { useServiceRole = false } = {}) {
  const { url, anonKey } = getSupabaseServerConfig(req);
  const serviceKey = getServiceRoleKey();
  if (useServiceRole && serviceKey) {
    return {
      url,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      usedServiceRole: true,
    };
  }
  const token = extractBearerToken(req);
  return {
    url,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    usedServiceRole: false,
  };
}

export function evaluateSubscriptionState(sub, nowMs = Date.now()) {
  const planCode = BILLING_PLANS[sub?.plan_code] ? sub.plan_code : "trial";
  const plan = BILLING_PLANS[planCode];

  if (planCode === "trial") {
    // An explicitly activated trial subscription is an ongoing school-level
    // access override (used for approved demo schools). Ordinary trialing
    // subscriptions continue to expire after the configured 14-day window.
    if (sub?.status === "active") {
      const startMs = Date.parse(sub?.trial_started_at || "") || nowMs;
      const endMs = Date.parse(sub?.trial_ends_at || "") || startMs + 14 * DAY_MS;
      return {
        planCode: "trial",
        planLabel: "Demo Access",
        priceNgn: 0,
        accessState: "active",
        isLocked: false,
        trialStartedAt: new Date(startMs).toISOString(),
        trialEndsAt: new Date(endMs).toISOString(),
        currentPeriodStart: null,
        currentPeriodEnd: null,
        graceDaysTotal: 0,
        graceEndsAt: new Date(endMs).toISOString(),
        daysRemaining: null,
        graceDaysRemaining: 0,
        statusHeadline: "Demo access active",
        statusDetail: "This school has ongoing access. The standard 14-day trial rules remain in effect for other schools.",
      };
    }

    const startMs = Date.parse(sub?.trial_started_at || "") || nowMs;
    const endMs = Date.parse(sub?.trial_ends_at || "") || startMs + 14 * DAY_MS;
    const msLeft = endMs - nowMs;
    if (msLeft > 0) {
      const daysRemaining = Math.max(1, Math.ceil(msLeft / DAY_MS));
      return {
        planCode: "trial",
        planLabel: plan.label,
        priceNgn: 0,
        accessState: "trialing",
        isLocked: false,
        trialStartedAt: new Date(startMs).toISOString(),
        trialEndsAt: new Date(endMs).toISOString(),
        currentPeriodStart: null,
        currentPeriodEnd: null,
        graceDaysTotal: 0,
        graceEndsAt: new Date(endMs).toISOString(),
        daysRemaining,
        graceDaysRemaining: 0,
        statusHeadline: `14-day free trial · ${daysRemaining} ${daysRemaining === 1 ? "day" : "days"} remaining`,
        statusDetail:
          "Choose the Monthly (₦10,000/month) or Annual Premium (₦70,000/year) plan before your trial ends to avoid losing access.",
      };
    }
    return {
      planCode: "trial",
      planLabel: plan.label,
      priceNgn: 0,
      accessState: "locked",
      isLocked: true,
      trialStartedAt: new Date(startMs).toISOString(),
      trialEndsAt: new Date(endMs).toISOString(),
      currentPeriodStart: null,
      currentPeriodEnd: null,
      graceDaysTotal: 0,
      graceEndsAt: new Date(endMs).toISOString(),
      daysRemaining: 0,
      graceDaysRemaining: 0,
      statusHeadline: "Free trial expired",
      statusDetail:
        "Your 14-day free trial has ended. Subscribe to the Monthly (₦10,000/month) or Annual Premium (₦70,000/year) plan to restore access to SchoolFlow.",
    };
  }

  const periodStartMs = Date.parse(sub?.current_period_start || "") || nowMs;
  const periodEndMs =
    Date.parse(sub?.current_period_end || "") || periodStartMs + plan.durationDays * DAY_MS;
  const graceDays = plan.graceDays;
  const graceEndMs = periodEndMs + graceDays * DAY_MS;

  if (nowMs <= periodEndMs) {
    const daysRemaining = Math.max(1, Math.ceil((periodEndMs - nowMs) / DAY_MS));
    return {
      planCode,
      planLabel: plan.label,
      priceNgn: plan.priceNgn,
      accessState: "active",
      isLocked: false,
      trialStartedAt: sub?.trial_started_at || null,
      trialEndsAt: sub?.trial_ends_at || null,
      currentPeriodStart: new Date(periodStartMs).toISOString(),
      currentPeriodEnd: new Date(periodEndMs).toISOString(),
      graceDaysTotal: graceDays,
      graceEndsAt: new Date(graceEndMs).toISOString(),
      daysRemaining,
      graceDaysRemaining: graceDays,
      statusHeadline: `${plan.label} active · ${daysRemaining} ${daysRemaining === 1 ? "day" : "days"} remaining`,
      statusDetail: `Includes a ${graceDays}-day renewal grace period after expiry.`,
    };
  }

  if (nowMs <= graceEndMs) {
    const graceDaysRemaining = Math.max(1, Math.ceil((graceEndMs - nowMs) / DAY_MS));
    return {
      planCode,
      planLabel: plan.label,
      priceNgn: plan.priceNgn,
      accessState: "grace_period",
      isLocked: false,
      trialStartedAt: sub?.trial_started_at || null,
      trialEndsAt: sub?.trial_ends_at || null,
      currentPeriodStart: new Date(periodStartMs).toISOString(),
      currentPeriodEnd: new Date(periodEndMs).toISOString(),
      graceDaysTotal: graceDays,
      graceEndsAt: new Date(graceEndMs).toISOString(),
      daysRemaining: 0,
      graceDaysRemaining,
      statusHeadline: `Subscription expired · ${graceDaysRemaining} ${graceDaysRemaining === 1 ? "day" : "days"} left in ${graceDays}-day grace period`,
      statusDetail: `Renew your ${plan.label} before ${new Date(graceEndMs).toISOString().slice(0, 10)} to keep uninterrupted access to SchoolFlow.`,
    };
  }

  return {
    planCode,
    planLabel: plan.label,
    priceNgn: plan.priceNgn,
    accessState: "locked",
    isLocked: true,
    trialStartedAt: sub?.trial_started_at || null,
    trialEndsAt: sub?.trial_ends_at || null,
    currentPeriodStart: new Date(periodStartMs).toISOString(),
    currentPeriodEnd: new Date(periodEndMs).toISOString(),
    graceDaysTotal: graceDays,
    graceEndsAt: new Date(graceEndMs).toISOString(),
    daysRemaining: 0,
    graceDaysRemaining: 0,
    statusHeadline: `${plan.label} suspended after ${graceDays}-day grace period`,
    statusDetail: `Your ${plan.label} expired more than ${graceDays} days ago. Complete payment via card or bank transfer to restore SchoolFlow access.`,
  };
}

async function fetchSchoolRecord(req, schoolId) {
  const { url, headers } = buildRestHeaders(req);
  const res = await fetch(
    `${url}/rest/v1/schools?id=eq.${encodeURIComponent(schoolId)}&select=id,name,created_at&limit=1`,
    { method: "GET", headers }
  );
  if (!res.ok) return null;
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function loadSubscriptionFromDb(req, schoolId, schoolRow) {
  const { url, headers } = buildRestHeaders(req);
  const res = await fetch(
    `${url}/rest/v1/school_subscriptions?school_id=eq.${encodeURIComponent(schoolId)}&select=*&limit=1`,
    { method: "GET", headers }
  );
  if (res.ok) {
    const rows = await res.json().catch(() => []);
    if (Array.isArray(rows) && rows[0]) {
      return { row: rows[0], migrationApplied: true };
    }
    const createdMs = Date.parse(schoolRow?.created_at || "") || Date.now();
    const startMs = Math.max(createdMs, BILLING_ROLLOUT_ANCHOR_MS);
    return {
      row: {
        school_id: schoolId,
        plan_code: "trial",
        status: "trialing",
        trial_started_at: new Date(startMs).toISOString(),
        trial_ends_at: new Date(startMs + 14 * DAY_MS).toISOString(),
        grace_days: 0,
      },
      migrationApplied: true,
    };
  }
  const errText = await res.text().catch(() => "");
  if (isMissingTableError(res.status, errText)) {
    let mem = fallbackSubscriptions.get(schoolId);
    if (!mem) {
      const createdMs = Date.parse(schoolRow?.created_at || "") || Date.now();
      const startMs = Math.max(createdMs, BILLING_ROLLOUT_ANCHOR_MS);
      mem = {
        school_id: schoolId,
        plan_code: "trial",
        status: "trialing",
        trial_started_at: new Date(startMs).toISOString(),
        trial_ends_at: new Date(startMs + 14 * DAY_MS).toISOString(),
        grace_days: 0,
      };
      fallbackSubscriptions.set(schoolId, mem);
    }
    return { row: mem, migrationApplied: false };
  }
  const err = new Error("Unable to load school subscription status.");
  err.statusCode = 502;
  throw err;
}

async function loadPaymentsFromDb(req, schoolId, canSeePayments, migrationApplied) {
  if (!canSeePayments) return [];
  if (!migrationApplied) {
    return (fallbackPayments.get(schoolId) || []).slice(0, 20);
  }
  const { url, headers } = buildRestHeaders(req);
  const res = await fetch(
    `${url}/rest/v1/school_subscription_payments?school_id=eq.${encodeURIComponent(
      schoolId
    )}&select=id,plan_code,amount_ngn,payment_method,provider,reference,status,payer_name,payer_bank,transfer_date,notes,created_at,verified_at&order=created_at.desc&limit=20`,
    { method: "GET", headers }
  );
  if (!res.ok) return [];
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

async function activatePaidSubscription(req, { schoolId, planCode, paymentMethod, reference, verifiedBy = null }) {
  const plan = BILLING_PLANS[planCode];
  if (!plan || planCode === "trial" || paymentMethod !== "card") {
    const err = new Error("Invalid card payment activation request.");
    err.statusCode = 400;
    throw err;
  }
  const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
  if (!usedServiceRole) {
    const err = new Error("Billing is not fully configured. A server-side Supabase service role key is required before payments can activate a subscription.");
    err.statusCode = 503;
    throw err;
  }
  const response = await fetch(`${url}/rest/v1/rpc/schoolflow_activate_card_payment`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      p_school_id: schoolId,
      p_reference: reference,
      p_verified_by: verifiedBy,
    }),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    const detail = String(payload?.message || payload?.details || "");
    const conflict = /already marked verified|not pending|already activated/i.test(detail);
    const err = new Error(detail || "Payment activation failed. No subscription change was confirmed.");
    err.statusCode = conflict ? 409 : response.status === 400 ? 400 : 502;
    throw err;
  }
  const result = await response.json().catch(() => null);
  if (
    !result?.subscription ||
    result.subscription.school_id !== schoolId ||
    result.subscription.last_payment_reference !== reference ||
    (!result.already_activated && result.subscription.status !== "active") ||
    !result?.payment ||
    result.payment.reference !== reference ||
    result.payment.status !== "verified"
  ) {
    const err = new Error("The atomic payment activation result could not be confirmed.");
    err.statusCode = 502;
    throw err;
  }
  return {
    persistedToDb: true,
    row: result.subscription,
    payment: result.payment,
    alreadyActivated: Boolean(result.already_activated),
  };
}
function buildSafeSameOriginCallback(req, rawCallback) {
  const rawHost = String(req.headers["x-forwarded-host"] || req.headers.host || "")
    .split(",")[0]
    .trim();
  const proto = String(req.headers["x-forwarded-proto"] || "https")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const safeProto = proto === "http" ? "http" : "https";
  const fallback = `${safeProto}://${rawHost || "localhost:3000"}/portal.html`;
  if (!rawCallback) return fallback;
  try {
    const parsed = new URL(String(rawCallback));
    if (
      (parsed.protocol === "https:" || parsed.protocol === "http:") &&
      rawHost &&
      parsed.host.toLowerCase() === rawHost.toLowerCase()
    ) {
      return `${parsed.origin}/portal.html`;
    }
  } catch {
    // ignore invalid callback URL
  }
  return fallback;
}

function makePaymentReference(schoolId, prefix) {
  const shortSchool = String(schoolId || "sch").replace(/[^a-zA-Z0-9]/g, "").slice(0, 6).toUpperCase();
  const rand = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `${prefix}-${shortSchool}-${rand}`;
}

export async function handleBillingStatusRequest(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const caller = await authenticateSupabaseRequest(req);
    if (caller.portal !== "staff" || !caller.schoolId) {
      return sendJson(res, 403, { error: "Staff workspace access is required." });
    }
    const schoolRow = await fetchSchoolRecord(req, caller.schoolId);
    const { row, migrationApplied } = await loadSubscriptionFromDb(req, caller.schoolId, schoolRow);
    const evaluated = evaluateSubscriptionState(row);
    const canManageBilling = caller.role === "admin";
    const isPlatformOwner = getPlatformAdminEmails().has(String(caller.email || "").toLowerCase());
    const payments = await loadPaymentsFromDb(
      req,
      caller.schoolId,
      canManageBilling || isPlatformOwner,
      migrationApplied
    );

    return sendJson(res, 200, {
      schoolId: caller.schoolId,
      schoolName: schoolRow?.name || "SchoolFlow Workspace",
      role: caller.role,
      canManageBilling,
      isPlatformOwner,
      migrationApplied,
      cardCheckoutConfigured: Boolean(getPaystackSecretKey()),
      bankDetails: getBankTransferConfig(),
      suggestedTransferRef: makePaymentReference(caller.schoolId, "SFTR"),
      plans: [BILLING_PLANS.monthly, BILLING_PLANS.annual],
      subscription: evaluated,
      payments,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "Could not load subscription status.",
    });
  }
}

export async function handleBillingCheckoutRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const caller = await authenticateSupabaseRequest(req);
    if (caller.portal !== "staff" || caller.role !== "admin" || !caller.schoolId) {
      return sendJson(res, 403, { error: "Only school administrators can manage billing payments." });
    }
    try {
      enforceRateLimit({
        bucket: "billing-checkout",
        key: `${caller.userId}:${getClientIp(req)}`,
        limit: 12,
        windowMs: 10 * 60 * 1000,
      });
    } catch (rlErr) {
      return sendJson(
        res,
        rlErr?.statusCode || 429,
        { error: "Too many checkout attempts. Please wait a few minutes and try again." },
        rlErr?.retryAfterSec ? { "Retry-After": String(rlErr.retryAfterSec) } : {}
      );
    }

    const body = await readJsonBody(req, 16 * 1024);
    const planCode = String(body?.planCode || "").trim().toLowerCase();
    const plan = BILLING_PLANS[planCode];
    if (!plan || planCode === "trial") {
      return sendJson(res, 400, { error: "Choose either the Monthly (₦10,000) or Annual Premium (₦70,000) plan." });
    }

    const paystackSecret = getPaystackSecretKey();
    if (!paystackSecret) {
      return sendJson(res, 503, {
        error:
          "Card payments require PAYSTACK_SECRET_KEY in your server environment settings so cards are processed securely via Paystack. You can pay via Bank Transfer right now.",
        cardCheckoutConfigured: false,
      });
    }

    const reference = makePaymentReference(caller.schoolId, "SFCD");
    const callbackUrl = `${buildSafeSameOriginCallback(req, body?.callbackUrl)}?billing_ref=${encodeURIComponent(
      reference
    )}`;

    const initRes = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${paystackSecret}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        email: caller.email,
        amount: plan.amountKobo,
        currency: "NGN",
        reference,
        channels: ["card"],
        callback_url: callbackUrl,
        metadata: {
          school_id: caller.schoolId,
          plan_code: plan.code,
          submitted_by: caller.userId,
          product: "SchoolFlow Subscription",
        },
      }),
    });

    const initJson = await initRes.json().catch(() => null);
    if (!initRes.ok || !initJson?.status || !initJson?.data?.authorization_url) {
      return sendJson(res, 502, {
        error: initJson?.message || "Could not start secure card checkout with Paystack. Please try again.",
      });
    }
    let parsedPaystackUrl;
    try {
      parsedPaystackUrl = new URL(String(initJson.data.authorization_url));
    } catch {
      parsedPaystackUrl = null;
    }
    if (
      !parsedPaystackUrl ||
      parsedPaystackUrl.protocol !== "https:" ||
      !(
        parsedPaystackUrl.hostname === "paystack.com" ||
        parsedPaystackUrl.hostname.endsWith(".paystack.com")
      )
    ) {
      return sendJson(res, 502, {
        error: "Unexpected payment checkout URL returned by Paystack.",
      });
    }

    // Record the pending reference before exposing the Paystack checkout URL.
    const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
    if (!usedServiceRole) {
      return sendJson(res, 503, {
        error: "Card payments are temporarily unavailable because secure billing storage is not configured.",
      });
    }
    const paymentRes = await fetch(`${url}/rest/v1/school_subscription_payments`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=minimal" },
      body: JSON.stringify({
        school_id: caller.schoolId,
        plan_code: plan.code,
        amount_ngn: plan.priceNgn,
        payment_method: "card",
        provider: "paystack",
        reference,
        status: "pending",
        submitted_by: caller.userId,
      }),
    });
    if (!paymentRes.ok) {
      const paymentError = await paymentRes.text().catch(() => "");
      return sendJson(res, 502, {
        error: isMissingTableError(paymentRes.status, paymentError)
          ? "Billing database migration has not been applied. Card checkout cannot start yet."
          : "Could not securely record the payment attempt. Please try again or use bank transfer.",
      });
    }

    return sendJson(res, 200, {
      authorizationUrl: initJson.data.authorization_url,
      reference,
      planCode: plan.code,
      amountNgn: plan.priceNgn,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "Unable to start card checkout.",
    });
  }
}

export async function handleBillingVerifyRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const caller = await authenticateSupabaseRequest(req);
    if (caller.portal !== "staff" || caller.role !== "admin" || !caller.schoolId) {
      return sendJson(res, 403, { error: "Only school administrators can verify card payments." });
    }
    const body = await readJsonBody(req, 8 * 1024);
    const reference = String(body?.reference || "").trim();
    if (!REFERENCE_PATTERN.test(reference)) {
      return sendJson(res, 400, { error: "Provide a valid payment reference." });
    }
    const paystackSecret = getPaystackSecretKey();
    if (!paystackSecret) {
      return sendJson(res, 503, { error: "Paystack verification is not configured on this server." });
    }

    const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
    if (!usedServiceRole) {
      return sendJson(res, 503, {
        error: "Secure payment verification storage is not configured. Please contact support.",
      });
    }

    const paymentRes = await fetch(
      `${url}/rest/v1/school_subscription_payments?reference=eq.${encodeURIComponent(reference)}&school_id=eq.${encodeURIComponent(caller.schoolId)}&select=*`,
      { method: "GET", headers }
    );
    if (!paymentRes.ok) {
      return sendJson(res, 502, { error: "Could not confirm this payment attempt in SchoolFlow records." });
    }
    const paymentRows = await paymentRes.json().catch(() => []);
    const payment = Array.isArray(paymentRows) ? paymentRows[0] : null;
    if (!payment) {
      return sendJson(res, 404, { error: "This payment reference is not registered to your school." });
    }
    if (payment.status === "rejected") {
      return sendJson(res, 409, { error: "This payment was rejected and cannot be activated." });
    }
    if (!["pending", "verified"].includes(payment.status)) {
      return sendJson(res, 409, { error: `This payment is already marked ${payment.status}.` });
    }
    if (
      payment.payment_method !== "card" ||
      payment.provider !== "paystack" ||
      payment.submitted_by !== caller.userId
    ) {
      return sendJson(res, 403, { error: "This payment attempt does not belong to your account." });
    }

    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${paystackSecret}`,
          Accept: "application/json",
        },
      }
    );
    const verifyJson = await verifyRes.json().catch(() => null);
    const tx = verifyJson?.data;
    if (!verifyRes.ok || !verifyJson?.status || !tx) {
      return sendJson(res, 400, { error: verifyJson?.message || "Could not verify that payment reference." });
    }
    if (tx.status !== "success") {
      return sendJson(res, 400, { error: `Payment status is "${tx.status || "unpaid"}" — not completed yet.` });
    }

    const planCode = String(tx.metadata?.plan_code || "").toLowerCase();
    const plan = BILLING_PLANS[planCode];
    if (!plan || planCode === "trial") {
      return sendJson(res, 400, { error: "Payment metadata is missing a valid SchoolFlow plan." });
    }
    if (
      String(tx.reference || "") !== reference ||
      String(tx.metadata?.school_id || "") !== String(caller.schoolId) ||
      String(tx.metadata?.submitted_by || "") !== String(caller.userId) ||
      plan.code !== payment.plan_code ||
      Number(payment.amount_ngn) !== plan.priceNgn
    ) {
      return sendJson(res, 403, { error: "The verified transaction details do not match this SchoolFlow payment attempt." });
    }
    if (
      String(tx.currency || "").toUpperCase() !== "NGN" ||
      Number(tx.amount) !== plan.amountKobo
    ) {
      return sendJson(res, 400, { error: "Verified payment amount must exactly match the selected plan." });
    }
    const customerEmail = String(tx.customer?.email || "").trim().toLowerCase();
    if (customerEmail && caller.email && customerEmail !== String(caller.email).trim().toLowerCase()) {
      return sendJson(res, 403, { error: "The Paystack transaction email does not match the signed-in administrator." });
    }

    const activated = await activatePaidSubscription(req, {
      schoolId: caller.schoolId,
      planCode: plan.code,
      paymentMethod: "card",
      reference,
      verifiedBy: caller.userId,
    });

    return sendJson(res, 200, {
      verified: true,
      reference,
      subscription: evaluateSubscriptionState(activated.row),
      alreadyActivated: activated.alreadyActivated,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "Could not verify payment.",
    });
  }
}

export async function handleBankTransferSubmitRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const caller = await authenticateSupabaseRequest(req);
    if (caller.portal !== "staff" || caller.role !== "admin" || !caller.schoolId) {
      return sendJson(res, 403, { error: "Only school administrators can submit bank transfer details." });
    }
    try {
      enforceRateLimit({
        bucket: "billing-transfer",
        key: `${caller.userId}:${getClientIp(req)}`,
        limit: 10,
        windowMs: 15 * 60 * 1000,
      });
    } catch (rlErr) {
      return sendJson(
        res,
        rlErr?.statusCode || 429,
        { error: "Too many transfer submissions. Please wait a few minutes." },
        rlErr?.retryAfterSec ? { "Retry-After": String(rlErr.retryAfterSec) } : {}
      );
    }

    const body = await readJsonBody(req, 16 * 1024);
    const planCode = String(body?.planCode || "").trim().toLowerCase();
    const plan = BILLING_PLANS[planCode];
    if (!plan || planCode === "trial") {
      return sendJson(res, 400, { error: "Choose either the Monthly (₦10,000) or Annual Premium (₦70,000) plan." });
    }
    const payerName = String(body?.payerName || "").trim().slice(0, 120);
    const payerBank = String(body?.payerBank || "").trim().slice(0, 120);
    const transferReference = String(body?.transferReference || "").trim().slice(0, 100);
    const transferDate = String(body?.transferDate || "").trim();
    const notes = String(body?.notes || "").trim().slice(0, 300);

    if (payerName.length < 2) {
      return sendJson(res, 400, { error: "Enter the sender account name used for the bank transfer." });
    }
    if (payerBank.length < 2) {
      return sendJson(res, 400, { error: "Enter the bank name you transferred from." });
    }
    if (!REFERENCE_PATTERN.test(transferReference)) {
      return sendJson(res, 400, {
        error: "Enter a valid transfer reference / session ID (6–100 letters, numbers, dashes, or dots).",
      });
    }
    if (transferDate && !ISO_DATE_PATTERN.test(transferDate)) {
      return sendJson(res, 400, { error: "Transfer date must be in YYYY-MM-DD format." });
    }

    const record = {
      school_id: caller.schoolId,
      plan_code: plan.code,
      amount_ngn: plan.priceNgn,
      payment_method: "bank_transfer",
      provider: "manual_transfer",
      reference: transferReference,
      status: "pending",
      payer_name: payerName,
      payer_bank: payerBank,
      transfer_date: transferDate || new Date().toISOString().slice(0, 10),
      notes: notes || null,
      submitted_by: caller.userId,
    };

    const { url, headers } = buildRestHeaders(req);
    const insRes = await fetch(`${url}/rest/v1/school_subscription_payments`, {
      method: "POST",
      headers: {
        ...headers,
        Prefer: "return=representation",
      },
      body: JSON.stringify(record),
    });

    if (insRes.ok) {
      const rows = await insRes.json().catch(() => []);
      return sendJson(res, 201, {
        submitted: true,
        payment: Array.isArray(rows) ? rows[0] || record : record,
        message:
          "Bank transfer submitted for verification. Your plan will activate as soon as the transfer is confirmed.",
      });
    }

    const errText = await insRes.text().catch(() => "");
    if (isMissingTableError(insRes.status, errText)) {
      return sendJson(res, 503, {
        error: "Billing database migration has not been applied. Your transfer submission was not saved; please try again later.",
      });
    }
    if (insRes.status === 409 || errText.includes("23505")) {
      return sendJson(res, 409, { error: "This bank transfer reference has already been submitted." });
    }
    return sendJson(res, 502, { error: "Could not save your bank transfer submission. Please try again." });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "Could not submit bank transfer.",
    });
  }
}

export async function handleBankTransferApproveRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const caller = await authenticateSupabaseRequest(req);
    const allowedOwners = getPlatformAdminEmails();
    if (!allowedOwners.size || !allowedOwners.has(String(caller.email || "").toLowerCase())) {
      return sendJson(res, 403, {
        error: "Only authorized SchoolFlow billing administrators can approve bank transfers.",
      });
    }

    const body = await readJsonBody(req, 8 * 1024);
    const reference = String(body?.reference || "").trim();
    const decision = String(body?.decision || "approve").trim().toLowerCase();
    if (!REFERENCE_PATTERN.test(reference)) {
      return sendJson(res, 400, { error: "Provide a valid transfer reference." });
    }
    if (decision !== "approve" && decision !== "reject") {
      return sendJson(res, 400, { error: "Decision must be approve or reject." });
    }

    const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
    if (!usedServiceRole) {
      return sendJson(res, 503, {
        error: "Bank-transfer review is unavailable until the server-side Supabase service role key is configured.",
      });
    }

    const findRes = await fetch(
      `${url}/rest/v1/school_subscription_payments?reference=eq.${encodeURIComponent(reference)}&select=id,school_id,plan_code,amount_ngn,payment_method,provider,reference,status&limit=2`,
      { method: "GET", headers }
    );
    if (!findRes.ok) {
      const errText = await findRes.text().catch(() => "");
      return sendJson(res, isMissingTableError(findRes.status, errText) ? 503 : 502, {
        error: isMissingTableError(findRes.status, errText)
          ? "Billing database migration has not been applied. No transfer was reviewed."
          : "Could not load the bank-transfer record. No changes were made.",
      });
    }

    const rows = await findRes.json().catch(() => []);
    if (!Array.isArray(rows) || rows.length === 0) {
      return sendJson(res, 404, { error: "Bank transfer reference not found." });
    }
    if (rows.length !== 1) {
      return sendJson(res, 409, { error: "This transfer reference is not unique. No changes were made." });
    }

    const payment = rows[0];
    if (payment.payment_method !== "bank_transfer" || payment.provider !== "manual_transfer") {
      return sendJson(res, 400, { error: "This reference is not a submitted bank transfer." });
    }
    if (payment.status !== "pending") {
      return sendJson(res, 409, { error: `This transfer has already been marked ${payment.status}.` });
    }
    const plan = BILLING_PLANS[payment.plan_code];
    if (
      !plan ||
      payment.plan_code === "trial" ||
      Number(payment.amount_ngn) !== plan.priceNgn
    ) {
      return sendJson(res, 409, {
        error: "The transfer record has an invalid plan or amount. No subscription was activated.",
      });
    }

    const nowIso = new Date().toISOString();
    if (decision === "reject") {
      const rejectRes = await fetch(
        `${url}/rest/v1/school_subscription_payments?id=eq.${encodeURIComponent(payment.id)}&status=eq.pending&payment_method=eq.bank_transfer&provider=eq.manual_transfer`,
        {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify({
            status: "rejected",
            verified_by: caller.userId,
            verified_at: nowIso,
          }),
        }
      );
      if (!rejectRes.ok) {
        return sendJson(res, 502, { error: "Could not save the rejection. No changes were confirmed." });
      }
      const rejectedRows = await rejectRes.json().catch(() => []);
      if (!Array.isArray(rejectedRows) || rejectedRows.length !== 1) {
        return sendJson(res, 409, { error: "This transfer was already reviewed. No rejection was applied." });
      }
      return sendJson(res, 200, {
        updated: true,
        status: "rejected",
        reference,
      });
    }

    // The database function locks the pending payment and updates both records atomically.
    const approveRes = await fetch(`${url}/rest/v1/rpc/schoolflow_approve_bank_transfer`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        p_reference: reference,
        p_verified_by: caller.userId,
      }),
    });
    if (!approveRes.ok) {
      const errText = await approveRes.text().catch(() => "");
      const isConflict =
        errText.toLowerCase().includes("not pending") ||
        errText.toLowerCase().includes("not a bank transfer") ||
        errText.toLowerCase().includes("invalid plan or amount");
      return sendJson(res, isMissingTableError(approveRes.status, errText) ? 503 : isConflict ? 409 : 502, {
        error: isMissingTableError(approveRes.status, errText)
          ? "The atomic billing approval function is not installed. No transfer was approved."
          : isConflict
            ? "This transfer is no longer pending or its details are invalid. No subscription was activated."
            : "The bank transfer could not be approved. The database transaction was rolled back.",
      });
    }

    const result = await approveRes.json().catch(() => null);
    const approvedPayment = result?.payment;
    const subscriptionRow = result?.subscription;
    if (
      !approvedPayment ||
      approvedPayment.id !== payment.id ||
      approvedPayment.reference !== reference ||
      approvedPayment.status !== "verified" ||
      !subscriptionRow ||
      subscriptionRow.school_id !== payment.school_id ||
      subscriptionRow.last_payment_reference !== reference
    ) {
      return sendJson(res, 502, {
        error: "The approval result could not be confirmed. Please inspect the billing record before retrying.",
      });
    }

    return sendJson(res, 200, {
      updated: true,
      status: "verified",
      reference,
      subscription: evaluateSubscriptionState(subscriptionRow),
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "Could not process bank transfer review.",
    });
  }
}


const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function readRawBody(req, maxBytes = 128 * 1024) {
  if (Buffer.isBuffer(req.rawBody)) return req.rawBody;
  if (Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === "string") return Buffer.from(req.body, "utf8");
  if (req.body && typeof req.body === "object" && req.readableEnded) {
    return Buffer.from(JSON.stringify(req.body), "utf8");
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      const err = new Error("Webhook payload too large.");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}


export function verifyPaystackSignature(rawBuffer, signatureHeader, secret) {
  if (!secret || !signatureHeader || !Buffer.isBuffer(rawBuffer)) return false;
  const provided = String(signatureHeader).trim().toLowerCase();
  if (!/^[0-9a-f]{128}$/.test(provided)) return false;
  const expected = crypto
    .createHmac("sha512", secret)
    .update(rawBuffer)
    .digest("hex")
    .toLowerCase();
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(provided, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}



export async function handlePaystackWebhookRequest(req, res) {
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed." });
  try {
    const paystackSecret = getPaystackSecretKey();
    if (!paystackSecret) return sendJson(res, 503, { error: "Paystack webhook is not configured on this server." });
    const rawBuffer = await readRawBody(req, 128 * 1024);
    const signature = req.headers["x-paystack-signature"];
    if (!verifyPaystackSignature(rawBuffer, signature, paystackSecret)) {
      return sendJson(res, 401, { error: "Invalid Paystack webhook signature." });
    }
    let eventPayload;
    try { eventPayload = JSON.parse(rawBuffer.toString("utf8")); }
    catch { return sendJson(res, 400, { error: "Invalid JSON payload." }); }
    if (eventPayload?.event !== "charge.success" || eventPayload?.data?.status !== "success") {
      return sendJson(res, 200, { received: true, ignored: true });
    }

    const tx = eventPayload.data;
    const reference = String(tx.reference || "").trim();
    const planCode = String(tx.metadata?.plan_code || "").trim().toLowerCase();
    const schoolId = String(tx.metadata?.school_id || "").trim();
    const submittedBy = String(tx.metadata?.submitted_by || "").trim();
    const plan = BILLING_PLANS[planCode];
    if (!REFERENCE_PATTERN.test(reference) || !plan || planCode === "trial" ||
        !UUID_PATTERN.test(schoolId) || !UUID_PATTERN.test(submittedBy)) {
      return sendJson(res, 200, { received: true, ignored: true, reason: "invalid_schoolflow_metadata" });
    }
    if (String(tx.currency || "").toUpperCase() !== "NGN" || Number(tx.amount) !== plan.amountKobo) {
      return sendJson(res, 200, { received: true, ignored: true, reason: "amount_or_currency_mismatch" });
    }

    const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
    if (!usedServiceRole) return sendJson(res, 503, { error: "Secure billing storage is not configured." });
    const paymentRes = await fetch(
      `${url}/rest/v1/school_subscription_payments?school_id=eq.${encodeURIComponent(schoolId)}&reference=eq.${encodeURIComponent(reference)}&select=school_id,plan_code,amount_ngn,payment_method,provider,reference,status,submitted_by&limit=1`,
      { headers }
    );
    if (!paymentRes.ok) return sendJson(res, 502, { error: "Could not confirm the registered SchoolFlow payment." });
    const paymentRows = await paymentRes.json().catch(() => []);
    const payment = Array.isArray(paymentRows) ? paymentRows[0] : null;
    if (!payment) return sendJson(res, 200, { received: true, ignored: true, reason: "unregistered_payment_reference" });
    if (
      payment.payment_method !== "card" ||
      payment.provider !== "paystack" ||
      payment.plan_code !== plan.code ||
      Number(payment.amount_ngn) !== plan.priceNgn ||
      String(payment.submitted_by || "") !== submittedBy
    ) {
      return sendJson(res, 200, { received: true, ignored: true, reason: "payment_record_mismatch" });
    }
    if (payment.status === "rejected") return sendJson(res, 200, { received: true, ignored: true, reason: "payment_rejected" });
    if (!["pending", "verified"].includes(payment.status)) {
      return sendJson(res, 200, { received: true, ignored: true, reason: "payment_not_pending" });
    }

    let activated;
    try {
      activated = await activatePaidSubscription(req, {
        schoolId,
        planCode: plan.code,
        paymentMethod: "card",
        reference,
        verifiedBy: null,
      });
    } catch (err) {
      if (err?.statusCode === 409) {
        return sendJson(res, 200, { received: true, ignored: true, reason: "verified_payment_requires_review" });
      }
      throw err;
    }
    return sendJson(res, 200, {
      received: true,
      activated: !activated.alreadyActivated,
      alreadyActivated: activated.alreadyActivated,
      reference,
      planCode: plan.code,
      persistedToDb: true,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, { error: err?.message || "Could not process Paystack webhook." });
  }
}

/**
 * Server-side subscription guard for routes that use service-role credentials.
 * Blocks mutations when a school's trial or paid subscription (including grace window)
 * has expired. If the billing migration table is not installed yet, allows the call
 * so pre-migration environments continue working cleanly.
 */
export async function assertActiveSchoolSubscription(req, schoolId) {
  if (!schoolId || !UUID_PATTERN.test(String(schoolId))) {
    return { allowed: true };
  }
  const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
  if (!usedServiceRole) {
    return { allowed: true };
  }
  try {
    const res = await fetch(
      `${url}/rest/v1/school_subscriptions?school_id=eq.${encodeURIComponent(schoolId)}&select=school_id,plan_code,status,trial_started_at,trial_ends_at,current_period_start,current_period_end,grace_days&limit=1`,
      { method: "GET", headers }
    );
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      if (isMissingTableError(res.status, text)) return { allowed: true };
      return { allowed: true };
    }
    const rows = await res.json().catch(() => []);
    if (!Array.isArray(rows) || !rows[0]) {
      return { allowed: true };
    }
    const evaluated = evaluateSubscriptionState(rows[0]);
    if (evaluated.isLocked) {
      return {
        allowed: false,
        statusCode: 402,
        error: "School subscription is inactive. Renew in Subscription & Billing to continue using SchoolFlow.",
        subscription: evaluated,
      };
    }
    return { allowed: true, subscription: evaluated };
  } catch {
    return { allowed: true };
  }
}

/**
 * Platform Owner (Super-Admin) cross-school billing queue & trial management API.
 * Strictly authorized only for emails listed in BILLING_PLATFORM_ADMIN_EMAILS.
 * - GET  /api/billing/platform-queue: cross-school pending transfers, payments, school directory & MRR KPIs
 * - POST /api/billing/platform-queue: extend a school's free trial window (+1 to +60 days)
 */
export async function handlePlatformBillingQueueRequest(req, res) {
  if (req.method !== "GET" && req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const caller = await authenticateSupabaseRequest(req);
    const allowedOwners = getPlatformAdminEmails();
    if (!allowedOwners.size || !allowedOwners.has(String(caller.email || "").toLowerCase())) {
      return sendJson(res, 403, {
        error: "Only authorized SchoolFlow platform administrators can access the platform billing queue.",
      });
    }

    try {
      enforceRateLimit({
        bucket: "billing-platform-queue",
        key: `${caller.userId}:${getClientIp(req)}`,
        limit: 60,
        windowMs: 5 * 60 * 1000,
      });
    } catch (rlErr) {
      return sendJson(
        res,
        rlErr?.statusCode || 429,
        { error: rlErr?.message || "Too many platform billing requests." },
        rlErr?.retryAfterSec ? { "Retry-After": String(rlErr.retryAfterSec) } : {}
      );
    }

    const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
    if (!usedServiceRole) {
      return sendJson(res, 503, {
        error: "Platform billing queue requires SUPABASE_SERVICE_ROLE_KEY in server settings.",
      });
    }

    if (req.method === "POST") {
      const body = await readJsonBody(req, 8 * 1024);
      const action = String(body?.action || "").trim().toLowerCase();
      if (action !== "extend_trial") {
        return sendJson(res, 400, { error: "Unsupported platform billing action." });
      }
      const schoolId = String(body?.schoolId || "").trim();
      const extraDays = Number(body?.extraDays);
      if (!UUID_PATTERN.test(schoolId)) {
        return sendJson(res, 400, { error: "Provide a valid school ID." });
      }
      if (!Number.isInteger(extraDays) || extraDays < 1 || extraDays > 60) {
        return sendJson(res, 400, { error: "Trial extension must be a whole number between 1 and 60 days." });
      }

      const existingRes = await fetch(
        `${url}/rest/v1/school_subscriptions?school_id=eq.${encodeURIComponent(schoolId)}&select=*&limit=1`,
        { method: "GET", headers }
      );
      if (!existingRes.ok) {
        const errText = await existingRes.text().catch(() => "");
        return sendJson(res, isMissingTableError(existingRes.status, errText) ? 503 : 502, {
          error: isMissingTableError(existingRes.status, errText)
            ? "Billing database migration has not been applied."
            : "Could not load the target school subscription.",
        });
      }
      const existingRows = await existingRes.json().catch(() => []);
      const existing = Array.isArray(existingRows) ? existingRows[0] || null : null;
      const nowMs = Date.now();
      const currentTrialEndMs = Date.parse(existing?.trial_ends_at || "") || nowMs;
      const baseMs = Math.max(nowMs, currentTrialEndMs);
      const nextTrialEndIso = new Date(baseMs + extraDays * DAY_MS).toISOString();

      let saveRes;
      if (existing) {
        saveRes = await fetch(
          `${url}/rest/v1/school_subscriptions?school_id=eq.${encodeURIComponent(schoolId)}`,
          {
            method: "PATCH",
            headers: { ...headers, Prefer: "return=representation" },
            body: JSON.stringify({
              plan_code: "trial",
              status: "trialing",
              trial_started_at: existing.trial_started_at || new Date(nowMs).toISOString(),
              trial_ends_at: nextTrialEndIso,
              grace_days: 0,
            }),
          }
        );
      } else {
        saveRes = await fetch(`${url}/rest/v1/school_subscriptions`, {
          method: "POST",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify({
            school_id: schoolId,
            plan_code: "trial",
            status: "trialing",
            trial_started_at: new Date(nowMs).toISOString(),
            trial_ends_at: nextTrialEndIso,
            grace_days: 0,
          }),
        });
      }
      if (!saveRes.ok) {
        return sendJson(res, 502, { error: "Could not update the school trial window." });
      }
      const savedRows = await saveRes.json().catch(() => []);
      const saved = Array.isArray(savedRows) ? savedRows[0] : null;
      return sendJson(res, 200, {
        updated: true,
        schoolId,
        extraDays,
        subscription: evaluateSubscriptionState(saved || { plan_code: "trial", trial_ends_at: nextTrialEndIso }),
      });
    }

    const [schoolsRes, subsRes, paymentsRes] = await Promise.all([
      fetch(`${url}/rest/v1/schools?select=id,name,created_at&order=created_at.desc&limit=500`, {
        method: "GET",
        headers,
      }),
      fetch(`${url}/rest/v1/school_subscriptions?select=*&limit=500`, {
        method: "GET",
        headers,
      }),
      fetch(
        `${url}/rest/v1/school_subscription_payments?select=id,school_id,plan_code,amount_ngn,payment_method,provider,reference,status,payer_name,payer_bank,transfer_date,notes,created_at,verified_at&order=created_at.desc&limit=200`,
        { method: "GET", headers }
      ),
    ]);

    if (!schoolsRes.ok) {
      return sendJson(res, 502, { error: "Could not load registered schools." });
    }
    if (!subsRes.ok || !paymentsRes.ok) {
      const subErr = !subsRes.ok ? await subsRes.text().catch(() => "") : "";
      const payErr = !paymentsRes.ok ? await paymentsRes.text().catch(() => "") : "";
      if (isMissingTableError(subsRes.status, subErr) || isMissingTableError(paymentsRes.status, payErr)) {
        return sendJson(res, 503, {
          error: "Billing database migrations have not been applied on this database yet.",
        });
      }
      return sendJson(res, 502, { error: "Could not load platform subscription data." });
    }

    const schoolsList = (await schoolsRes.json().catch(() => [])) || [];
    const subsList = (await subsRes.json().catch(() => [])) || [];
    const paymentsList = (await paymentsRes.json().catch(() => [])) || [];

    const schoolById = new Map();
    for (const s of schoolsList) {
      if (s?.id) schoolById.set(s.id, s);
    }
    const subBySchool = new Map();
    for (const sub of subsList) {
      if (sub?.school_id) subBySchool.set(sub.school_id, sub);
    }

    let activePaidCount = 0;
    let trialingCount = 0;
    let graceCount = 0;
    let lockedCount = 0;

    const schools = schoolsList.map((s) => {
      const rawSub = subBySchool.get(s.id);
      const createdMs = Date.parse(s.created_at || "") || Date.now();
      const startMs = Math.max(createdMs, BILLING_ROLLOUT_ANCHOR_MS);
      const evaluated = evaluateSubscriptionState(
        rawSub || {
          school_id: s.id,
          plan_code: "trial",
          status: "trialing",
          trial_started_at: new Date(startMs).toISOString(),
          trial_ends_at: new Date(startMs + 14 * DAY_MS).toISOString(),
          grace_days: 0,
        }
      );
      if (evaluated.accessState === "active") activePaidCount += 1;
      else if (evaluated.accessState === "trialing") trialingCount += 1;
      else if (evaluated.accessState === "grace_period") graceCount += 1;
      else if (evaluated.accessState === "locked") lockedCount += 1;

      return {
        schoolId: s.id,
        schoolName: s.name || "Unnamed School",
        createdAt: s.created_at || null,
        subscription: evaluated,
      };
    });

    const enrichedPayments = paymentsList.map((p) => ({
      ...p,
      school_name: schoolById.get(p.school_id)?.name || "School",
    }));
    const pendingTransfers = enrichedPayments.filter(
      (p) => p.payment_method === "bank_transfer" && p.status === "pending"
    );
    const verifiedPayments = enrichedPayments.filter((p) => p.status === "verified");
    const totalVerifiedRevenueNgn = verifiedPayments.reduce(
      (sum, p) => sum + (Number(p.amount_ngn) || 0),
      0
    );

    return sendJson(res, 200, {
      summary: {
        totalSchools: schools.length,
        activePaidCount,
        trialingCount,
        graceCount,
        lockedCount,
        pendingTransfersCount: pendingTransfers.length,
        verifiedPaymentsCount: verifiedPayments.length,
        totalVerifiedRevenueNgn,
      },
      pendingTransfers,
      recentPayments: enrichedPayments.slice(0, 60),
      schools,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "Could not load platform billing queue.",
    });
  }
}
