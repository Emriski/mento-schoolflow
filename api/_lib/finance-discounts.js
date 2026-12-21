// SchoolFlow Fee Discount, Waiver & Scholarship API
// - GET /api/finance/discounts: Lists recent fee waivers/scholarships for the active school.
// - POST /api/finance/discounts: Applies an audited custom waiver or scholarship to a student fee record.
//   Authorized for School Admin, Head Teacher, or staff with an active `finance.fees.record` permission.
//   Uses the caller's own Supabase JWT so RLS and school ownership are strictly enforced in PostgreSQL.

import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";
import {
  appendDiscountAuditNote,
  calculateFeeDiscount,
} from "../../src/finance-discount-utils.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

function shouldFailClosedOnMissingDiscountStore() {
  const vercelEnv = String(process.env.VERCEL_ENV || "").toLowerCase();
  return process.env.VERCEL === "1" || vercelEnv === "preview" || vercelEnv === "production" || process.env.NODE_ENV === "production";
}

function discountStorageUnavailable(res) {
  return sendJson(res, 503, {
    error: "Fee-discount storage is not ready. Please contact the school administrator.",
    code: "DISCOUNT_STORAGE_UNAVAILABLE",
  });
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

async function hasFinanceFeePermission(req, auth, requiredKeys) {
  if (auth.portal !== "staff") return false;
  if (["admin", "head_teacher"].includes(auth.role)) return true;
  const { url, headers } = buildCallerHeaders(req);
  const keysList = requiredKeys.map((k) => encodeURIComponent(k)).join(",");
  const permRes = await fetch(
    `${url}/rest/v1/school_finance_permissions?select=permission_key&school_id=eq.${encodeURIComponent(
      auth.schoolId
    )}&user_id=eq.${encodeURIComponent(auth.userId)}&revoked_at=is.null&permission_key=in.(${keysList})&limit=1`,
    { headers }
  ).catch(() => null);
  if (!permRes?.ok) return false;
  const rows = await permRes.json().catch(() => []);
  return Array.isArray(rows) && rows.length > 0;
}

export async function handleFinanceDiscountsRequest(req, res) {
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
  if (auth.portal !== "staff") {
    return sendJson(res, 403, { error: "Only authorized school staff can manage fee discounts and waivers." });
  }

  const { url, headers } = buildCallerHeaders(req);
  const schoolEnc = encodeURIComponent(auth.schoolId);

  if (req.method === "GET") {
    const canView = await hasFinanceFeePermission(req, auth, ["finance.fees.view", "finance.fees.record"]);
    if (!canView) {
      return sendJson(res, 403, { error: "You do not have permission to view school fee discounts." });
    }
    try {
      enforceRateLimit({
        bucket: "finance-discounts-get",
        key: `${auth.userId}:${ip}`,
        limit: 60,
        windowMs: 60_000,
      });
    } catch (err) {
      return sendJson(res, err?.statusCode || 429, {
        error: err?.message || "Too many requests. Please wait a moment.",
      });
    }

    const dbRes = await fetch(
      `${url}/rest/v1/school_fee_discounts?select=*&school_id=eq.${schoolEnc}&order=created_at.desc&limit=100`,
      { headers }
    ).catch(() => null);

    if (dbRes?.ok) {
      const rows = await dbRes.json().catch(() => []);
      return sendJson(res, 200, {
        ok: true,
        storage: "supabase",
        discounts: Array.isArray(rows) ? rows : [],
      });
    }

    const errText = dbRes ? await dbRes.text().catch(() => "") : "";
    if (!dbRes || isMissingRpcOrTableError(dbRes.status, errText)) {
      if (shouldFailClosedOnMissingDiscountStore()) {
        return discountStorageUnavailable(res);
      }
      // Local-development fallback before 20261221221448_fee_discounts_audited_rpc.sql is applied: return audit-note waivers from fee records
      const recRes = await fetch(
        `${url}/rest/v1/school_fee_records?select=id,student_id,academic_year,term,amount_due,amount_paid,note,updated_at&school_id=eq.${schoolEnc}&note=ilike.*%5B*:%20-*&order=updated_at.desc&limit=50`,
        { headers }
      ).catch(() => null);
      const recs = recRes?.ok ? await recRes.json().catch(() => []) : [];
      const parsed = (Array.isArray(recs) ? recs : []).map((r) => ({
        id: `note-${r.id}`,
        fee_record_id: r.id,
        student_id: r.student_id,
        discount_type: "fee_waiver",
        reason: r.note || "",
        new_amount_due: r.amount_due,
        created_at: r.updated_at,
        from_note: true,
      }));
      return sendJson(res, 200, {
        ok: true,
        storage: "fee_record_notes",
        discounts: parsed,
      });
    }

    return sendJson(res, 502, { error: "Could not load fee discounts." });
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const canApply = await hasFinanceFeePermission(req, auth, ["finance.fees.record"]);
  if (!canApply) {
    return sendJson(res, 403, {
      error: "Only school administrators, head teachers, or authorized finance staff can apply waivers or scholarships.",
    });
  }

  try {
    enforceRateLimit({
      bucket: "finance-discounts-post",
      key: `${auth.userId}:${ip}`,
      limit: 30,
      windowMs: 15 * 60_000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many discount requests. Please try again shortly.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 16_384);
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || "Invalid JSON payload." });
  }

  const feeRecordId = String(body?.feeRecordId || body?.fee_record_id || "").trim();
  const discountType = String(body?.discountType || body?.discount_type || "scholarship").trim();
  const calcMode = String(body?.calcMode || body?.calc_mode || "fixed").trim().toLowerCase();
  const discountValue = Number(body?.discountValue ?? body?.discount_value);
  const reason = String(body?.reason || "").trim();

  if (!UUID_RE.test(feeRecordId)) {
    return sendJson(res, 400, { error: "Select a valid student fee record." });
  }
  if (reason.length < 5 || reason.length > 240) {
    return sendJson(res, 400, {
      error: "Enter a clear waiver or scholarship reason (5 to 240 characters).",
    });
  }

  // First try atomic database RPC (when 20261221221448_fee_discounts_audited_rpc.sql is applied)
  const rpcRes = await fetch(`${url}/rest/v1/rpc/schoolflow_apply_fee_discount`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      p_fee_record_id: feeRecordId,
      p_discount_type: discountType,
      p_calc_mode: calcMode,
      p_discount_value: discountValue,
      p_reason: reason,
    }),
  }).catch(() => null);

  if (rpcRes?.ok) {
    const rpcData = await rpcRes.json().catch(() => ({}));
    return sendJson(res, 200, {
      ok: true,
      storage: "supabase",
      discount: rpcData,
    });
  }

  const errText = rpcRes ? await rpcRes.text().catch(() => "") : "";
  if (rpcRes && !isMissingRpcOrTableError(rpcRes.status, errText)) {
    let parsedMsg = "";
    try {
      const parsed = JSON.parse(errText);
      parsedMsg = parsed?.message || parsed?.error || "";
    } catch {
      parsedMsg = errText;
    }
    const status = rpcRes.status === 403 ? 403 : 400;
    return sendJson(res, status, {
      error: String(parsedMsg || "Could not apply fee waiver or scholarship.").slice(0, 240),
    });
  }

  if (shouldFailClosedOnMissingDiscountStore()) {
    return discountStorageUnavailable(res);
  }

  // Local-development fallback when the atomic fee discount migration is not applied:
  // Verify fee record belongs strictly to caller's active school and persist a validated audit note.
  const recRes = await fetch(
    `${url}/rest/v1/school_fee_records?select=id,school_id,student_id,academic_year,term,amount_due,amount_paid,note&id=eq.${encodeURIComponent(
      feeRecordId
    )}&school_id=eq.${schoolEnc}&limit=1`,
    { headers }
  ).catch(() => null);

  if (!recRes?.ok) {
    return sendJson(res, 502, { error: "Could not verify the selected fee record." });
  }
  const rows = await recRes.json().catch(() => []);
  const record = Array.isArray(rows) ? rows[0] : null;
  if (!record) {
    return sendJson(res, 404, { error: "Fee record not found in your active school." });
  }

  const calc = calculateFeeDiscount({
    amountDue: record.amount_due,
    amountPaid: record.amount_paid,
    calcMode,
    discountValue,
    discountType,
    reason,
  });
  if (!calc.ok) {
    return sendJson(res, 400, { error: calc.error });
  }

  const preview = calc.preview;
  const updatedNote = appendDiscountAuditNote(record.note, {
    discountLabel: preview.discountLabel,
    discountAmount: preview.discountAmount,
    calcMode: preview.calcMode,
    discountValue: preview.discountValue,
    reason: preview.reason,
  });

  // Prefer atomic schoolflow_save_fee_record RPC if admin & newAmountDue > 0, else scoped PATCH on school_fee_records
  let persisted = false;
  if (auth.role === "admin" && preview.newAmountDue > 0 && record.academic_year && record.term) {
    const saveRpcRes = await fetch(`${url}/rest/v1/rpc/schoolflow_save_fee_record`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        p_student_id: record.student_id,
        p_academic_year: record.academic_year,
        p_term: record.term,
        p_amount_due: preview.newAmountDue,
        p_amount_paid_now: 0,
        p_payment_method: "other",
        p_reference: null,
        p_note: updatedNote,
      }),
    }).catch(() => null);
    if (saveRpcRes?.ok) persisted = true;
  }

  if (!persisted) {
    const patchRes = await fetch(
      `${url}/rest/v1/school_fee_records?id=eq.${encodeURIComponent(feeRecordId)}&school_id=eq.${schoolEnc}`,
      {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({
          amount_due: preview.newAmountDue,
          payment_status: preview.newPaymentStatus,
          note: updatedNote,
          updated_at: new Date().toISOString(),
        }),
      }
    ).catch(() => null);

    if (!patchRes?.ok) {
      const pErr = patchRes ? await patchRes.text().catch(() => "") : "";
      return sendJson(res, patchRes?.status === 403 ? 403 : 502, {
        error: pErr.includes("42501")
          ? "Only a School Administrator can modify fee amounts until the discounts migration is applied."
          : "Could not save the fee discount to the database.",
      });
    }
    const patchedRows = await patchRes.json().catch(() => []);
    if (!Array.isArray(patchedRows) || !patchedRows.length) {
      return sendJson(res, 403, { error: "You do not have permission to update this fee record." });
    }
  }

  return sendJson(res, 200, {
    ok: true,
    storage: "supabase_fee_records",
    discount: {
      fee_record_id: record.id,
      student_id: record.student_id,
      discount_type: preview.discountType,
      calc_mode: preview.calcMode,
      discount_value: preview.discountValue,
      discount_amount: preview.discountAmount,
      previous_amount_due: preview.previousAmountDue,
      new_amount_due: preview.newAmountDue,
      new_balance: preview.newBalance,
      new_payment_status: preview.newPaymentStatus,
      reason: preview.reason,
      note: updatedNote,
    },
  });
}
