// SchoolFlow Financial Reconciliation & Admin-Only Payment Reversal API
// - GET /api/finance/reconciliation: Admin & Head Teacher summary of billed, collected, reversed,
//   payment method breakdown, transfer proof queue, and audit trail.
// - POST /api/finance/reconciliation (action: "reverse_payment"):
//   Strictly School Administrator only (role === "admin"), requires mandatory written audit reason
//   (>= 10 characters), calls atomic RPC schoolflow_reverse_fee_payment(p_payment_id, p_reason)
//   with the caller's own Supabase JWT so auth.uid() and tenant checks run inside PostgreSQL.
//   Falls back safely to clearly marked preview_fallback state if the Staging migration is not yet pushed.

import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KNOWN_METHODS = ["cash", "bank_transfer", "pos", "online", "cheque", "other"];

const fallbackReversalsBySchool = new Map();

function getFallbackReversals(schoolId) {
  if (!fallbackReversalsBySchool.has(schoolId)) {
    fallbackReversalsBySchool.set(schoolId, new Map());
  }
  return fallbackReversalsBySchool.get(schoolId);
}

function isMissingRpcOrTableError(status, text) {
  if (status === 404) return true;
  const s = String(text || "");
  return (
    s.includes("PGRST202") ||
    s.includes("PGRST205") ||
    s.includes("42P01") ||
    s.includes("42883") ||
    s.includes("Could not find the function") ||
    s.includes("Could not find the table")
  );
}

function buildCallerHeaders(req) {
  const { url, anonKey } = getSupabaseServerConfig(req);
  const token = extractBearerToken(req);
  return {
    url,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
  };
}

function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

export function normalizePaymentMethod(method) {
  const clean = String(method || "other")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (clean === "transfer" || clean === "wire") return "bank_transfer";
  if (clean === "card" || clean === "paystack") return "online";
  if (KNOWN_METHODS.includes(clean)) return clean;
  return "other";
}

export function computeReconciliationSummary({
  feeRecords = [],
  payments = [],
  transferProofs = [],
} = {}) {
  const safeRecords = Array.isArray(feeRecords) ? feeRecords : [];
  const safePayments = Array.isArray(payments) ? payments : [];
  const safeProofs = Array.isArray(transferProofs) ? transferProofs : [];

  const totalBilled = roundMoney(
    safeRecords.reduce((sum, r) => sum + Math.max(0, Number(r?.amount_due) || 0), 0)
  );
  const totalFeeRecordsPaid = roundMoney(
    safeRecords.reduce((sum, r) => sum + Math.max(0, Number(r?.amount_paid) || 0), 0)
  );

  const byMethod = {};
  for (const m of KNOWN_METHODS) {
    byMethod[m] = { count: 0, amount: 0 };
  }

  let activePaymentsAmount = 0;
  let reversedPaymentsAmount = 0;
  let activePaymentsCount = 0;
  let reversedPaymentsCount = 0;

  for (const p of safePayments) {
    const amount = Math.max(0, Number(p?.amount) || 0);
    if (p?.is_reversed) {
      reversedPaymentsAmount += amount;
      reversedPaymentsCount += 1;
    } else {
      activePaymentsAmount += amount;
      activePaymentsCount += 1;
      const methodKey = normalizePaymentMethod(p?.payment_method || p?.method);
      byMethod[methodKey].count += 1;
      byMethod[methodKey].amount = roundMoney(byMethod[methodKey].amount + amount);
    }
  }

  const totalCollected = roundMoney(
    safePayments.length > 0 ? activePaymentsAmount : totalFeeRecordsPaid
  );
  const totalReversed = roundMoney(reversedPaymentsAmount);
  const grossCollected = roundMoney(totalCollected + totalReversed);
  const outstandingBalance = roundMoney(Math.max(0, totalBilled - totalCollected));
  const collectionRatePct =
    totalBilled > 0 ? Math.min(100, Math.round((totalCollected / totalBilled) * 1000) / 10) : 0;

  const proofsSummary = {
    pending: 0,
    approved: 0,
    rejected: 0,
    pendingAmount: 0,
  };
  for (const proof of safeProofs) {
    const status = String(proof?.status || "pending").toLowerCase();
    if (status === "approved") {
      proofsSummary.approved += 1;
    } else if (status === "rejected") {
      proofsSummary.rejected += 1;
    } else {
      proofsSummary.pending += 1;
      proofsSummary.pendingAmount = roundMoney(
        proofsSummary.pendingAmount + Math.max(0, Number(proof?.amount) || 0)
      );
    }
  }

  return {
    totalBilled,
    grossCollected,
    totalCollected,
    totalReversed,
    netCollected: totalCollected,
    outstandingBalance,
    collectionRatePct,
    activePaymentsCount,
    reversedPaymentsCount,
    byMethod,
    proofsSummary,
    recordsCount: safeRecords.length,
  };
}

export async function handleFinanceReconciliationRequest(req, res) {
  const ip = getClientIp(req);
  let auth;
  try {
    auth = await authenticateSupabaseRequest(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, {
      error: err?.message || "Authentication required.",
    });
  }
  if (!auth?.schoolId) {
    return sendJson(res, 403, { error: "No active school workspace found for this account." });
  }

  if (req.method === "GET") {
    if (auth.portal !== "staff" || !["admin", "head_teacher"].includes(auth.role)) {
      return sendJson(res, 403, {
        error: "Only school administrators and head teachers can view financial reconciliation.",
      });
    }
    try {
      enforceRateLimit({
        bucket: "finance-reconcile-get",
        key: `${auth.userId}:${ip}`,
        limit: 60,
        windowMs: 60_000,
      });
    } catch (err) {
      return sendJson(res, err?.statusCode || 429, {
        error: err?.message || "Too many requests. Please wait a moment.",
      });
    }

    const { url, headers } = buildCallerHeaders(req);
    const schoolEnc = encodeURIComponent(auth.schoolId);

    const [feeRes, payRes, proofRes, studentRes] = await Promise.all([
      fetch(
        `${url}/rest/v1/school_fee_records?select=id,student_id,term,academic_year,amount_due,amount_paid,status,created_at&school_id=eq.${schoolEnc}&order=created_at.desc&limit=1000`,
        { headers }
      ),
      fetch(
        `${url}/rest/v1/school_fee_payments?select=*&school_id=eq.${schoolEnc}&order=paid_at.desc&limit=500`,
        { headers }
      ),
      fetch(
        `${url}/rest/v1/student_fee_transfer_proofs?select=id,status,amount,created_at&school_id=eq.${schoolEnc}&limit=500`,
        { headers }
      ),
      fetch(
        `${url}/rest/v1/students?select=id,full_name,student_code,class_name&school_id=eq.${schoolEnc}&limit=1000`,
        { headers }
      ),
    ]);

    const feeRecords = feeRes.ok ? await feeRes.json().catch(() => []) : [];
    const rawPayments = payRes.ok ? await payRes.json().catch(() => []) : [];
    const transferProofs = proofRes.ok ? await proofRes.json().catch(() => []) : [];
    const students = studentRes.ok ? await studentRes.json().catch(() => []) : [];

    const studentMap = new Map(
      (Array.isArray(students) ? students : []).map((s) => [s.id, s])
    );
    const feeMap = new Map(
      (Array.isArray(feeRecords) ? feeRecords : []).map((f) => [f.id, f])
    );
    const fallbackReversals = getFallbackReversals(auth.schoolId);

    const enrichedPayments = (Array.isArray(rawPayments) ? rawPayments : []).map((p) => {
      const fallbackRev = fallbackReversals.get(p.id);
      const feeRec = feeMap.get(p.fee_record_id);
      const student = studentMap.get(p.student_id || feeRec?.student_id);
      const isReversed = Boolean(p.is_reversed || fallbackRev);
      return {
        ...p,
        is_reversed: isReversed,
        reversed_at: p.reversed_at || fallbackRev?.reversed_at || null,
        reversed_by: p.reversed_by || fallbackRev?.reversed_by || null,
        reversal_reason: p.reversal_reason || fallbackRev?.reversal_reason || null,
        student_name: student?.full_name || "Student",
        student_code: student?.student_code || "",
        class_name: student?.class_name || "",
        term: feeRec?.term || "",
        academic_year: feeRec?.academic_year || "",
        preview_fallback_reversal: Boolean(fallbackRev && !p.is_reversed),
      };
    });

    // Adjust fee record paid figures locally if any preview_fallback reversals exist in memory
    const adjustedFeeRecords = (Array.isArray(feeRecords) ? feeRecords : []).map((rec) => {
      let deducted = 0;
      for (const p of enrichedPayments) {
        if (p.preview_fallback_reversal && p.fee_record_id === rec.id) {
          deducted += Math.max(0, Number(p.amount) || 0);
        }
      }
      if (!deducted) return rec;
      return {
        ...rec,
        amount_paid: roundMoney(Math.max(0, (Number(rec.amount_paid) || 0) - deducted)),
      };
    });

    const summary = computeReconciliationSummary({
      feeRecords: adjustedFeeRecords,
      payments: enrichedPayments,
      transferProofs: Array.isArray(transferProofs) ? transferProofs : [],
    });

    return sendJson(res, 200, {
      ok: true,
      canReverse: auth.role === "admin",
      storage: fallbackReversals.size > 0 ? "preview_fallback" : "supabase",
      summary,
      payments: enrichedPayments.slice(0, 150),
    });
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  // Strictly School Administrator only — Head Teachers, Teachers, and Parents cannot reverse payments.
  if (auth.portal !== "staff" || auth.role !== "admin") {
    return sendJson(res, 403, {
      error: "Only a School Administrator can reverse recorded fee payments.",
    });
  }

  try {
    enforceRateLimit({
      bucket: "finance-reconcile-post",
      key: `${auth.userId}:${ip}`,
      limit: 20,
      windowMs: 15 * 60_000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many financial adjustment attempts. Please wait a moment.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 16_384);
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || "Invalid JSON payload." });
  }

  const action = String(body?.action || "").trim().toLowerCase();
  if (action !== "reverse_payment") {
    return sendJson(res, 400, { error: "Unsupported finance reconciliation action." });
  }

  const paymentId = String(body?.paymentId || body?.payment_id || "").trim();
  const reason = String(body?.reason || "").trim();

  if (!UUID_RE.test(paymentId)) {
    return sendJson(res, 400, { error: "Invalid payment ID." });
  }
  if (reason.length < 10 || reason.length > 300) {
    return sendJson(res, 400, {
      error: "A written audit reason between 10 and 300 characters is required to reverse a payment.",
    });
  }

  const { url, headers } = buildCallerHeaders(req);
  const rpcRes = await fetch(`${url}/rest/v1/rpc/schoolflow_reverse_fee_payment`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      p_payment_id: paymentId,
      p_reason: reason,
    }),
  });

  if (rpcRes.ok) {
    const rpcData = await rpcRes.json().catch(() => ({}));
    return sendJson(res, 200, {
      ok: true,
      storage: "supabase",
      reversal: rpcData,
    });
  }

  const errText = await rpcRes.text().catch(() => "");
  if (isMissingRpcOrTableError(rpcRes.status, errText)) {
    // Verify the payment exists inside the admin's own school before recording a preview fallback
    const verifyRes = await fetch(
      `${url}/rest/v1/school_fee_payments?select=id,fee_record_id,amount,school_id&id=eq.${encodeURIComponent(
        paymentId
      )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1`,
      { headers }
    );
    if (!verifyRes.ok) {
      return sendJson(res, 502, {
        error: "Could not verify payment record before reversal.",
      });
    }
    const foundRows = await verifyRes.json().catch(() => []);
    const payment = Array.isArray(foundRows) ? foundRows[0] : null;
    if (!payment) {
      return sendJson(res, 404, { error: "Payment record not found in your school." });
    }
    const schoolRevMap = getFallbackReversals(auth.schoolId);
    if (schoolRevMap.has(paymentId)) {
      return sendJson(res, 409, { error: "This payment has already been reversed." });
    }
    const fallbackEntry = {
      payment_id: paymentId,
      fee_record_id: payment.fee_record_id,
      reversed_amount: Number(payment.amount) || 0,
      reversed_at: new Date().toISOString(),
      reversed_by: auth.userId,
      reversal_reason: reason,
    };
    schoolRevMap.set(paymentId, fallbackEntry);
    return sendJson(res, 200, {
      ok: true,
      storage: "preview_fallback",
      notice:
        "Reversal recorded in session preview. Push the Staging SQL migration (20261210140000_announcement_reads_scales_and_reversals.sql) to persist payment reversals permanently in PostgreSQL.",
      reversal: fallbackEntry,
    });
  }

  let parsedErr = "";
  try {
    const parsed = JSON.parse(errText);
    parsedErr = parsed?.message || parsed?.error || "";
  } catch {
    parsedErr = errText;
  }
  const cleanMsg = String(parsedErr || "Could not reverse payment.").slice(0, 240);
  const status =
    rpcRes.status === 400 || rpcRes.status === 403 || rpcRes.status === 409
      ? rpcRes.status
      : cleanMsg.toLowerCase().includes("already been reversed")
      ? 409
      : cleanMsg.toLowerCase().includes("only school administrators")
      ? 403
      : 400;
  return sendJson(res, status, { error: cleanMsg });
}
