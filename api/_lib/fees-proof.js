// Parent Bank-Transfer Proof Upload & Admin Verification API (Zero-Cost)
// - Parents (free of charge) submit bank transfer proof against their linked child's unpaid fee record.
// - School admins review proofs in #tab-fees and approve/reject in 1 click.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// In-memory fallback strictly until migration 20261208100000_schoolflow_roadmap_tables.sql is applied
const fallbackProofsBySchool = new Map();

function getServiceRoleKey() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
}

function isMissingTableError(status, text) {
  if (status === 404) return true;
  const s = String(text || "");
  return s.includes("PGRST205") || s.includes("42P01") || s.includes("Could not find the table");
}

function buildHeaders(req, { useServiceRole = false } = {}) {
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
  };
}

async function resolveParentStudentIds(req, auth) {
  if (auth.portal !== "parent") return [];
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const guardRes = await fetch(
    `${url}/rest/v1/student_guardians?select=student_id,school_id&school_id=eq.${encodeURIComponent(auth.schoolId)}&guardian_user_id=eq.${encodeURIComponent(auth.userId)}`,
    { headers }
  );
  if (!guardRes.ok) return [];
  const guardRows = await guardRes.json().catch(() => []);
  if (!Array.isArray(guardRows)) return [];
  return [...new Set(guardRows.map((g) => g.student_id).filter(Boolean))];
}

function getFallbackList(schoolId) {
  return fallbackProofsBySchool.get(schoolId) || [];
}

function saveFallbackProof(schoolId, item) {
  const list = getFallbackList(schoolId).filter((x) => x.id !== item.id);
  list.unshift(item);
  fallbackProofsBySchool.set(schoolId, list.slice(0, 200));
}

export async function handleFeeTransferProofRequest(req, res) {
  if (!["GET", "POST"].includes(req.method)) {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  let auth;
  try {
    auth = await authenticateSupabaseRequest(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, {
      error: err?.message || "Authentication required.",
    });
  }

  if (!auth?.schoolId) {
    return sendJson(res, 403, { error: "No linked school or child account found for this user." });
  }

  const actor = {
    type: auth.portal === "parent" ? "parent" : "staff",
    role: auth.role,
    schoolId: auth.schoolId,
    fullName: auth.fullName || auth.email || "User",
    studentIds: auth.portal === "parent" ? await resolveParentStudentIds(req, auth) : [],
  };

  const { url, headers } = buildHeaders(req, { useServiceRole: true });

  if (req.method === "GET") {
    if (actor.type === "staff" && !["admin", "head_teacher"].includes(actor.role)) {
      return sendJson(res, 403, { error: "Only school administrators can review parent transfer proofs." });
    }
    if (actor.type === "parent" && !actor.studentIds.length) {
      return sendJson(res, 200, { proofs: [], storage: "empty" });
    }
    const queryFilter =
      actor.type === "parent"
        ? `school_id=eq.${encodeURIComponent(actor.schoolId)}&student_id=in.(${actor.studentIds.map(encodeURIComponent).join(",")})`
        : `school_id=eq.${encodeURIComponent(actor.schoolId)}`;

    try {
      const dbRes = await fetch(
        `${url}/rest/v1/student_fee_transfer_proofs?select=*&${queryFilter}&order=created_at.desc&limit=100`,
        { headers }
      );
      if (dbRes.ok) {
        const rows = await dbRes.json().catch(() => []);
        return sendJson(res, 200, { proofs: Array.isArray(rows) ? rows : [], storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!isMissingTableError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not load transfer proofs." });
      }
    } catch {
      // Fallback below
    }
    const all = getFallbackList(actor.schoolId);
    const filtered =
      actor.type === "parent" ? all.filter((p) => actor.studentIds.includes(p.student_id)) : all;
    return sendJson(res, 200, { proofs: filtered, storage: "preview_fallback" });
  }

  // POST: submit (parent) or review (admin)
  const ip = getClientIp(req);
  try {
    enforceRateLimit({
      bucket: "fee-proof",
      key: `${auth.userId}:${ip}`,
      limit: 30,
      windowMs: 60 * 60 * 1000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many transfer proof requests. Please try again later.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 16 * 1024);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, { error: err?.message || "Invalid JSON payload." });
  }

  const action = String(body?.action || "submit").trim().toLowerCase();

  if (action === "submit") {
    if (actor.type !== "parent") {
      return sendJson(res, 403, { error: "Only linked parents can submit bank transfer proofs here." });
    }
    const studentId = String(body?.studentId || "").trim();
    const feeRecordId = String(body?.feeRecordId || "").trim() || null;
    const academicYear = String(body?.academicYear || "").trim().slice(0, 20);
    const term = String(body?.term || "").trim().slice(0, 30);
    const amountNgn = Number(body?.amountNgn);
    const senderName = String(body?.senderName || "").trim().slice(0, 140);
    const senderBank = String(body?.senderBank || "").trim().slice(0, 100);
    const transferReference = String(body?.transferReference || "").trim().slice(0, 120);
    const transferDate = String(body?.transferDate || "").trim();
    const note = String(body?.note || "").trim().slice(0, 240);

    if (!UUID_RE.test(studentId) || !actor.studentIds.includes(studentId)) {
      return sendJson(res, 403, { error: "You can only submit payment proof for your linked child." });
    }
    if (!feeRecordId || !UUID_RE.test(feeRecordId)) {
      return sendJson(res, 400, { error: "Select the outstanding fee record this transfer is paying." });
    }
    const feeCheckRes = await fetch(
      `${url}/rest/v1/school_fee_records?select=id,amount_due,amount_paid&id=eq.${encodeURIComponent(feeRecordId)}&school_id=eq.${encodeURIComponent(actor.schoolId)}&student_id=eq.${encodeURIComponent(studentId)}&limit=1`,
      { headers }
    ).catch(() => null);
    if (!feeCheckRes?.ok) {
      return sendJson(res, 502, { error: "Could not verify the selected fee record. Please try again." });
    }
    const feeRows = await feeCheckRes.json().catch(() => []);
    const feeRow = Array.isArray(feeRows) ? feeRows[0] : null;
    if (!feeRow) {
      return sendJson(res, 404, { error: "The selected fee record does not belong to this child and school." });
    }
    const outstanding = Number(feeRow.amount_due || 0) - Number(feeRow.amount_paid || 0);
    if (!Number.isFinite(outstanding) || outstanding <= 0 || amountNgn > outstanding) {
      return sendJson(res, 400, { error: "The transfer amount exceeds the outstanding balance for this fee." });
    }
    if (!academicYear || !term) {
      return sendJson(res, 400, { error: "Academic year and term are required." });
    }
    if (!Number.isFinite(amountNgn) || amountNgn <= 0 || amountNgn > 50000000) {
      return sendJson(res, 400, { error: "Enter a valid transfer amount in Naira." });
    }
    if (senderName.length < 2 || senderBank.length < 2 || transferReference.length < 4) {
      return sendJson(res, 400, {
        error: "Enter sender name, sender bank, and a valid transfer reference / session ID.",
      });
    }
    if (!ISO_DATE_RE.test(transferDate)) {
      return sendJson(res, 400, { error: "Choose a valid transfer date (YYYY-MM-DD)." });
    }

    const record = {
      id: crypto.randomUUID(),
      school_id: actor.schoolId,
      student_id: studentId,
      fee_record_id: feeRecordId,
      academic_year: academicYear,
      term,
      amount_ngn: Math.round(amountNgn * 100) / 100,
      sender_name: senderName,
      sender_bank: senderBank,
      transfer_reference: transferReference,
      transfer_date: transferDate,
      note: note || null,
      status: "pending",
      submitted_by: auth.userId,
      submitted_by_email: auth.email || null,
      created_at: new Date().toISOString(),
    };

    try {
      const insertRes = await fetch(`${url}/rest/v1/student_fee_transfer_proofs`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(record),
      });
      if (insertRes.ok) {
        const inserted = await insertRes.json().catch(() => [record]);
        return sendJson(res, 201, {
          proof: Array.isArray(inserted) ? inserted[0] || record : record,
          storage: "supabase",
        });
      }
      const errText = await insertRes.text().catch(() => "");
      if (isMissingTableError(insertRes.status, errText)) {
        return sendJson(res, 503, { error: "Bank-transfer proof storage is not installed yet. Please contact the school administrator." });
      }
      return sendJson(res, 502, { error: "Could not save bank transfer proof." });
    } catch {
      return sendJson(res, 502, { error: "Could not reach the payment database. No proof was submitted." });
    }
  }

  if (action === "review") {
    if (actor.type !== "staff" || actor.role !== "admin") {
      return sendJson(res, 403, { error: "Only the school administrator can approve or reject transfer proofs." });
    }
    const proofId = String(body?.proofId || "").trim();
    const decision = String(body?.decision || "").trim().toLowerCase();
    const reviewNote = String(body?.reviewNote || "").trim().slice(0, 240) || null;
    if (!UUID_RE.test(proofId)) {
      return sendJson(res, 400, { error: "Invalid transfer proof ID." });
    }
    if (!["approved", "rejected"].includes(decision)) {
      return sendJson(res, 400, { error: "Decision must be approved or rejected." });
    }

    const patch = {
      status: decision,
      review_note: reviewNote,
      reviewed_by: auth.userId,
      reviewed_at: new Date().toISOString(),
    };

    // The database RPC performs the status transition and fee-ledger posting atomically.
    // Use the caller JWT (not the service-role key) so auth.uid() and membership checks apply.
    const caller = buildHeaders(req);
    const reviewRes = await fetch(`${caller.url}/rest/v1/rpc/schoolflow_review_fee_transfer_proof`, {
      method: "POST",
      headers: { ...caller.headers, Prefer: "return=representation" },
      body: JSON.stringify({
        p_proof_id: proofId,
        p_decision: decision,
        p_review_note: reviewNote,
      }),
    }).catch(() => null);

    if (!reviewRes) {
      return sendJson(res, 502, { error: "Could not reach the payment database. No review was recorded." });
    }
    if (!reviewRes.ok) {
      const payload = await reviewRes.json().catch(() => ({}));
      const detail = String(payload?.message || payload?.details || payload?.hint || "");
      const message = detail || "Could not review this transfer proof.";
      const status = /already been reviewed|already reviewed/i.test(message) ? 409
        : /only an administrator|not authorized/i.test(message) ? 403
        : /not found/i.test(message) ? 404
        : /linked to a fee record|outstanding fee balance|fee record does not match/i.test(message) ? 400
        : 502;
      return sendJson(res, status, { error: message });
    }

    const result = await reviewRes.json().catch(() => null);
    const proofRes = await fetch(
      `${url}/rest/v1/student_fee_transfer_proofs?select=*&id=eq.${encodeURIComponent(proofId)}&school_id=eq.${encodeURIComponent(actor.schoolId)}&limit=1`,
      { headers }
    ).catch(() => null);
    const proofRows = proofRes?.ok ? await proofRes.json().catch(() => []) : [];
    if (!Array.isArray(proofRows) || !proofRows[0]) {
      return sendJson(res, 200, { result, storage: "supabase" });
    }
    return sendJson(res, 200, { proof: proofRows[0], result, storage: "supabase" });
  }

  return sendJson(res, 400, { error: "Unsupported transfer proof action." });
}
