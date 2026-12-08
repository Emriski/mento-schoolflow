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
const verifiedPaymentReferences = new Set();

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

async function isPaymentReferenceAlreadyVerified(req, schoolId, reference) {
  const ref = String(reference || "").trim();
  if (!ref) return false;
  if (verifiedPaymentReferences.has(ref)) return true;

  const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
  if (usedServiceRole) {
    try {
      const [payRes, subRes] = await Promise.all([
        fetch(
          `${url}/rest/v1/school_subscription_payments?reference=eq.${encodeURIComponent(ref)}&status=eq.verified&select=id,reference&limit=1`,
          { method: "GET", headers }
        ),
        fetch(
          `${url}/rest/v1/school_subscriptions?school_id=eq.${encodeURIComponent(schoolId)}&last_payment_reference=eq.${encodeURIComponent(ref)}&select=school_id,last_payment_reference&limit=1`,
          { method: "GET", headers }
        ),
      ]);
      if (payRes.ok) {
        const payRows = await payRes.json().catch(() => []);
        if (Array.isArray(payRows) && payRows.length > 0) {
          verifiedPaymentReferences.add(ref);
          return true;
        }
      }
      if (subRes.ok) {
        const subRows = await subRes.json().catch(() => []);
        if (Array.isArray(subRows) && subRows.length > 0) {
          verifiedPaymentReferences.add(ref);
          return true;
        }
      }
    } catch {
      // Fall through to in-memory checks
    }
  }

  const fallbackSub = fallbackSubscriptions.get(schoolId);
  if (fallbackSub?.last_payment_reference === ref) return true;
  const fallbackList = fallbackPayments.get(schoolId) || [];
  if (fallbackList.some((p) => p.reference === ref && p.status === "verified")) return true;
  return false;
}

async function activatePaidSubscription(req, { schoolId, planCode, paymentMethod, reference, verifiedBy = null }) {
  const plan = BILLING_PLANS[planCode];
  if (!plan || planCode === "trial") {
    const err = new Error("Invalid paid plan selected.");
    err.statusCode = 400;
    throw err;
  }
  const now = new Date();
  const periodStart = now.toISOString();
  const periodEnd = new Date(now.getTime() + plan.durationDays * DAY_MS).toISOString();

  const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
  const payload = {
    school_id: schoolId,
    plan_code: plan.code,
    status: "active",
    current_period_start: periodStart,
    current_period_end: periodEnd,
    grace_days: plan.graceDays,
    last_payment_method: paymentMethod,
    last_payment_reference: reference,
    updated_at: periodStart,
  };

  if (usedServiceRole) {
    const upsertRes = await fetch(`${url}/rest/v1/school_subscriptions?on_conflict=school_id`, {
      method: "POST",
      headers: {
        ...headers,
        Prefer: "resolution=merge-duplicates,return=representation",
      },
      body: JSON.stringify(payload),
    });
    if (upsertRes.ok) {
      const rows = await upsertRes.json().catch(() => []);
      return { persistedToDb: true, row: Array.isArray(rows) ? rows[0] || payload : payload };
    }
    const errText = await upsertRes.text().catch(() => "");
    if (!isMissingTableError(upsertRes.status, errText)) {
      const err = new Error("Payment verified, but saving the subscription record failed.");
      err.statusCode = 502;
      throw err;
    }
  }

  // Fallback for preview environments without SUPABASE_SERVICE_ROLE_KEY or before SQL migration.
  fallbackSubscriptions.set(schoolId, {
    ...(fallbackSubscriptions.get(schoolId) || {}),
    ...payload,
    verified_by: verifiedBy,
  });
  return { persistedToDb: false, row: fallbackSubscriptions.get(schoolId) };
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
      webhookPath: "/api/billing/webhook",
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
    enforceRateLimit({
      bucket: "billing-checkout",
      key: `${caller.userId}:${getClientIp(req)}`,
      limit: 12,
      windowMs: 10 * 60 * 1000,
    });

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

    // Record pending tokenized payment reference (never stores any card details).
    const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
    if (usedServiceRole) {
      await fetch(`${url}/rest/v1/school_subscription_payments`, {
        method: "POST",
        headers,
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
      }).catch(() => {});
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
    enforceRateLimit({
      bucket: "billing-verify",
      key: `${caller.userId}:${getClientIp(req)}`,
      limit: 20,
      windowMs: 15 * 60 * 1000,
    });
    const body = await readJsonBody(req, 8 * 1024);
    const reference = String(body?.reference || "").trim();
    if (!REFERENCE_PATTERN.test(reference)) {
      return sendJson(res, 400, { error: "Provide a valid payment reference." });
    }
    const paystackSecret = getPaystackSecretKey();
    if (!paystackSecret) {
      return sendJson(res, 503, { error: "Paystack verification is not configured on this server." });
    }

    // Prevent replay attacks: if this reference was already redeemed, return existing subscription without re-extending.
    if (await isPaymentReferenceAlreadyVerified(req, caller.schoolId, reference)) {
      const schoolRow = await fetchSchoolRecord(req, caller.schoolId);
      const { row } = await loadSubscriptionFromDb(req, caller.schoolId, schoolRow);
      return sendJson(res, 200, {
        verified: true,
        alreadyVerified: true,
        reference,
        subscription: evaluateSubscriptionState(row),
      });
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
    if (String(tx.metadata?.school_id || "") !== String(caller.schoolId)) {
      return sendJson(res, 403, { error: "This payment reference belongs to a different school." });
    }
    if (String(tx.currency || "").toUpperCase() !== "NGN" || Number(tx.amount) < plan.amountKobo) {
      return sendJson(res, 400, { error: "Verified payment amount does not match the selected plan." });
    }

    const activated = await activatePaidSubscription(req, {
      schoolId: caller.schoolId,
      planCode: plan.code,
      paymentMethod: "card",
      reference,
      verifiedBy: caller.userId,
    });
    verifiedPaymentReferences.add(reference);

    const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
    if (usedServiceRole) {
      const nowIso = new Date().toISOString();
      const patchRes = await fetch(
        `${url}/rest/v1/school_subscription_payments?reference=eq.${encodeURIComponent(reference)}`,
        {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify({
            status: "verified",
            verified_at: nowIso,
            verified_by: caller.userId,
          }),
        }
      ).catch(() => null);
      const patched = patchRes?.ok ? await patchRes.json().catch(() => []) : [];
      if (!Array.isArray(patched) || patched.length === 0) {
        await fetch(`${url}/rest/v1/school_subscription_payments`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            school_id: caller.schoolId,
            plan_code: plan.code,
            amount_ngn: plan.priceNgn,
            payment_method: "card",
            provider: "paystack",
            reference,
            status: "verified",
            submitted_by: caller.userId,
            verified_by: caller.userId,
            verified_at: nowIso,
          }),
        }).catch(() => {});
      }
    }

    return sendJson(res, 200, {
      verified: true,
      reference,
      subscription: evaluateSubscriptionState(activated.row),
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
    enforceRateLimit({
      bucket: "billing-transfer",
      key: `${caller.userId}:${getClientIp(req)}`,
      limit: 10,
      windowMs: 15 * 60 * 1000,
    });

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
      const list = fallbackPayments.get(caller.schoolId) || [];
      if (list.some((p) => p.reference === transferReference)) {
        return sendJson(res, 409, { error: "This bank transfer reference has already been submitted." });
      }
      const saved = {
        id: crypto.randomUUID(),
        ...record,
        created_at: new Date().toISOString(),
        verified_at: null,
      };
      list.unshift(saved);
      fallbackPayments.set(caller.schoolId, list);
      return sendJson(res, 201, {
        submitted: true,
        payment: saved,
        message:
          "Bank transfer recorded for verification. Apply the subscription SQL migration to persist billing history in Supabase.",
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
    enforceRateLimit({
      bucket: "billing-approve",
      key: `${caller.userId}:${getClientIp(req)}`,
      limit: 30,
      windowMs: 15 * 60 * 1000,
    });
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
    let payment = null;
    let usingDb = false;

    if (usedServiceRole) {
      const findRes = await fetch(
        `${url}/rest/v1/school_subscription_payments?reference=eq.${encodeURIComponent(reference)}&select=*&limit=1`,
        { method: "GET", headers }
      );
      if (findRes.ok) {
        const rows = await findRes.json().catch(() => []);
        payment = Array.isArray(rows) ? rows[0] || null : null;
        usingDb = true;
      }
    }

    if (!payment) {
      for (const list of fallbackPayments.values()) {
        const hit = list.find((p) => p.reference === reference);
        if (hit) {
          payment = hit;
          break;
        }
      }
    }

    if (!payment) {
      return sendJson(res, 404, { error: "Bank transfer reference not found." });
    }
    if (payment.status !== "pending") {
      return sendJson(res, 409, { error: `This transfer has already been marked ${payment.status}.` });
    }

    const nextStatus = decision === "approve" ? "verified" : "rejected";
    const nowIso = new Date().toISOString();

    if (usingDb && usedServiceRole) {
      const updRes = await fetch(
        `${url}/rest/v1/school_subscription_payments?reference=eq.${encodeURIComponent(reference)}&status=eq.pending`,
        {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify({
            status: nextStatus,
            verified_by: caller.userId,
            verified_at: nowIso,
          }),
        }
      );
      if (!updRes.ok) {
        return sendJson(res, 502, { error: "Could not update transfer payment status." });
      }
      const updatedRows = await updRes.json().catch(() => []);
      if (!Array.isArray(updatedRows) || updatedRows.length === 0) {
        return sendJson(res, 409, { error: "This bank transfer has already been processed." });
      }
    } else {
      if (payment.status !== "pending") {
        return sendJson(res, 409, { error: `This transfer has already been marked ${payment.status}.` });
      }
      payment.status = nextStatus;
      payment.verified_at = nowIso;
    }
    if (decision === "approve") {
      verifiedPaymentReferences.add(payment.reference);
    }

    let evaluatedSub = null;
    if (decision === "approve") {
      const activated = await activatePaidSubscription(req, {
        schoolId: payment.school_id,
        planCode: payment.plan_code,
        paymentMethod: "bank_transfer",
        reference: payment.reference,
        verifiedBy: caller.userId,
      });
      evaluatedSub = evaluateSubscriptionState(activated.row);
    }

    return sendJson(res, 200, {
      updated: true,
      status: nextStatus,
      reference,
      subscription: evaluatedSub,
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
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const paystackSecret = getPaystackSecretKey();
    if (!paystackSecret) {
      return sendJson(res, 503, { error: "Paystack webhook is not configured on this server." });
    }
    const rawBuffer = await readRawBody(req, 128 * 1024);
    const sigHeader = req.headers["x-paystack-signature"];
    if (!verifyPaystackSignature(rawBuffer, sigHeader, paystackSecret)) {
      return sendJson(res, 401, { error: "Invalid Paystack webhook signature." });
    }

    let eventPayload;
    try {
      eventPayload = JSON.parse(rawBuffer.toString("utf8"));
    } catch {
      return sendJson(res, 400, { error: "Invalid JSON payload." });
    }

    if (eventPayload?.event !== "charge.success") {
      return sendJson(res, 200, { received: true, ignored: true });
    }

    const tx = eventPayload?.data;
    if (!tx || tx.status !== "success") {
      return sendJson(res, 200, { received: true, ignored: true });
    }

    const reference = String(tx.reference || "").trim();
    const planCode = String(tx.metadata?.plan_code || "").trim().toLowerCase();
    const schoolId = String(tx.metadata?.school_id || "").trim();
    const plan = BILLING_PLANS[planCode];

    if (!REFERENCE_PATTERN.test(reference) || !plan || planCode === "trial" || !UUID_PATTERN.test(schoolId)) {
      return sendJson(res, 200, { received: true, ignored: true, reason: "non_schoolflow_charge" });
    }
    if (String(tx.currency || "").toUpperCase() !== "NGN" || Number(tx.amount) < plan.amountKobo) {
      return sendJson(res, 400, { error: "Charge amount or currency does not match the selected plan." });
    }

    // Idempotency / replay protection: if Paystack retries or a webhook is replayed, do not extend again.
    if (await isPaymentReferenceAlreadyVerified(req, schoolId, reference)) {
      return sendJson(res, 200, {
        received: true,
        alreadyVerified: true,
        activated: false,
        reference,
        planCode: plan.code,
      });
    }

    const activated = await activatePaidSubscription(req, {
      schoolId,
      planCode: plan.code,
      paymentMethod: "card",
      reference,
      verifiedBy: null,
    });
    verifiedPaymentReferences.add(reference);

    const { url, headers, usedServiceRole } = buildRestHeaders(req, { useServiceRole: true });
    if (usedServiceRole) {
      const nowIso = new Date().toISOString();
      const patchRes = await fetch(
        `${url}/rest/v1/school_subscription_payments?reference=eq.${encodeURIComponent(reference)}`,
        {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify({
            status: "verified",
            verified_at: nowIso,
          }),
        }
      ).catch(() => null);
      const patched = patchRes?.ok ? await patchRes.json().catch(() => []) : [];
      if (!Array.isArray(patched) || patched.length === 0) {
        await fetch(`${url}/rest/v1/school_subscription_payments`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            school_id: schoolId,
            plan_code: plan.code,
            amount_ngn: plan.priceNgn,
            payment_method: "card",
            provider: "paystack",
            reference,
            status: "verified",
            verified_at: nowIso,
          }),
        }).catch(() => {});
      }
    }

    return sendJson(res, 200, {
      received: true,
      activated: true,
      reference,
      planCode: plan.code,
      persistedToDb: Boolean(activated?.persistedToDb),
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 500, {
      error: err?.message || "Could not process Paystack webhook.",
    });
  }
}

