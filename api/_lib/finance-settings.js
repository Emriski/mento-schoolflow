// SchoolFlow Staff Finance Settings & Itemized Fee Structures API (/api/finance/settings)
// Security & Tenant Isolation Model:
// - Verified Supabase JWT via authenticateSupabaseRequest(req).
// - Restricted strictly to authorized staff finance managers (admin, bursar, finance,
//   or active school owner). Parents, students, teachers, and other roles receive 403.
// - Every query is strictly scoped to auth.schoolId; student & class ownership are verified.
// - Never fabricates payments or reduces amount_due below already-confirmed amount_paid.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getMatchingServiceRoleKey,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_TERMS = new Set(["First Term", "Second Term", "Third Term"]);
const FINANCE_STAFF_ROLES = new Set(["admin", "bursar", "finance"]);

export const FEE_ITEM_CATEGORIES = [
  { key: "tuition", label: "Tuition" },
  { key: "examination", label: "Examination Fees" },
  { key: "uniforms", label: "Uniforms" },
  { key: "books", label: "Books & Learning Materials" },
  { key: "transportation", label: "Transportation" },
  { key: "other", label: "Other School Charges" },
];

const FEE_CATEGORY_MAP = new Map(FEE_ITEM_CATEGORIES.map((c) => [c.key, c.label]));

const fallbackBankBySchool = new Map();
const fallbackStructuresBySchool = new Map();
const fallbackFeeMetaBySchool = new Map();

export function __resetFinanceSettingsFallbackForTests() {
  fallbackBankBySchool.clear();
  fallbackStructuresBySchool.clear();
  fallbackFeeMetaBySchool.clear();
}

function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function cleanText(value, maxLen = 200) {
  return String(value ?? "")
    .replace(/\u0000/g, "")
    .trim()
    .slice(0, maxLen);
}

function normalizeDueDate(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (!DATE_RE.test(raw)) return undefined;
  const parsed = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return undefined;
  if (parsed.toISOString().slice(0, 10) !== raw) return undefined;
  return raw;
}

export function sanitizeFeeItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const cleaned = [];
  for (const item of rawItems) {
    if (!item || typeof item !== "object") continue;
    const rawCat = String(item.category || "other").trim().toLowerCase();
    const category = FEE_CATEGORY_MAP.has(rawCat) ? rawCat : "other";
    const amount = roundMoney(item.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const defaultLabel = FEE_CATEGORY_MAP.get(category) || "Other School Charges";
    const label = cleanText(item.label, 80) || defaultLabel;
    cleaned.push({ category, label, amount });
    if (cleaned.length >= 24) break;
  }
  return cleaned;
}

export function sumFeeItems(items = []) {
  return roundMoney(
    (Array.isArray(items) ? items : []).reduce((sum, item) => sum + Math.max(0, Number(item?.amount) || 0), 0)
  );
}

function isMissingSchemaError(status, bodyText = "") {
  if (status === 404) return true;
  const lower = String(bodyText || "").toLowerCase();
  return (
    lower.includes("42p01") ||
    lower.includes("42703") ||
    lower.includes("pgrst204") ||
    lower.includes("pgrst205") ||
    lower.includes("does not exist") ||
    lower.includes("schema cache") ||
    lower.includes("could not find")
  );
}

function buildRestHeaders(req, { useServiceRole = false, prefer = "" } = {}) {
  const { url, anonKey } = getSupabaseServerConfig(req);
  const serviceKey = useServiceRole ? getMatchingServiceRoleKey(url) : "";
  const token = extractBearerToken(req);
  const headers = {
    apikey: serviceKey || anonKey,
    Authorization: `Bearer ${serviceKey || token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (prefer) headers.Prefer = prefer;
  return { url, headers, hasServiceRole: Boolean(serviceKey) };
}

async function safeSelect(fetchUrl, headers) {
  try {
    const res = await fetch(fetchUrl, { method: "GET", headers });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, status: res.status, text, rows: [] };
    }
    const data = await res.json().catch(() => []);
    return { ok: true, status: res.status, text: "", rows: Array.isArray(data) ? data : [] };
  } catch {
    return { ok: false, status: 503, text: "network_error", rows: [] };
  }
}

async function authorizeFinanceManager(req, auth) {
  if (!auth || auth.portal !== "staff" || !auth.schoolId) {
    return { allowed: false, reason: "Only authorized school finance staff can access Finance Settings." };
  }
  if (FINANCE_STAFF_ROLES.has(String(auth.role || "").toLowerCase())) {
    return { allowed: true };
  }
  const { url, headers } = buildRestHeaders(req, { useServiceRole: false });
  const ownerOut = await safeSelect(
    `${url}/rest/v1/school_ownership_history?select=id&school_id=eq.${encodeURIComponent(
      auth.schoolId
    )}&owner_user_id=eq.${encodeURIComponent(auth.userId)}&is_current=eq.true&limit=1`,
    headers
  );
  if (ownerOut.ok && ownerOut.rows.length > 0) {
    return { allowed: true };
  }
  const grantOut = await safeSelect(
    `${url}/rest/v1/school_finance_permissions?select=id,permission_key&school_id=eq.${encodeURIComponent(
      auth.schoolId
    )}&user_id=eq.${encodeURIComponent(
      auth.userId
    )}&revoked_at=is.null&permission_key=in.(finance.fees.manage,finance.manage)&limit=1`,
    headers
  );
  if (grantOut.ok && grantOut.rows.length > 0) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason: "Only school administrators and authorized bursar/finance staff can manage Finance Settings.",
  };
}

function getFallbackStructures(schoolId) {
  let map = fallbackStructuresBySchool.get(schoolId);
  if (!map) {
    map = new Map();
    fallbackStructuresBySchool.set(schoolId, map);
  }
  return map;
}

function getFallbackFeeMeta(schoolId) {
  let map = fallbackFeeMetaBySchool.get(schoolId);
  if (!map) {
    map = new Map();
    fallbackFeeMetaBySchool.set(schoolId, map);
  }
  return map;
}

async function loadBankDetails(req, schoolId) {
  const { url, headers } = buildRestHeaders(req, { useServiceRole: true });
  const out = await safeSelect(
    `${url}/rest/v1/schools?select=id,name,bank_name,bank_account_name,bank_account_number,payment_instructions&id=eq.${encodeURIComponent(
      schoolId
    )}&limit=1`,
    headers
  );
  if (out.ok && out.rows[0]) {
    const row = out.rows[0];
    return {
      bankDetails: {
        bank_name: row.bank_name || "",
        bank_account_name: row.bank_account_name || "",
        bank_account_number: row.bank_account_number || "",
        payment_instructions: row.payment_instructions || "",
      },
      storageMode: "database",
    };
  }
  if (!out.ok && isMissingSchemaError(out.status, out.text)) {
    const fallback = fallbackBankBySchool.get(schoolId) || {
      bank_name: "",
      bank_account_name: "",
      bank_account_number: "",
      payment_instructions: "",
    };
    return { bankDetails: fallback, storageMode: "fallback" };
  }
  // Fallback to caller JWT if service role unavailable
  const caller = buildRestHeaders(req, { useServiceRole: false });
  const callerOut = await safeSelect(
    `${caller.url}/rest/v1/schools?select=id,name,bank_name,bank_account_name,bank_account_number,payment_instructions&id=eq.${encodeURIComponent(
      schoolId
    )}&limit=1`,
    caller.headers
  );
  if (callerOut.ok && callerOut.rows[0]) {
    const row = callerOut.rows[0];
    return {
      bankDetails: {
        bank_name: row.bank_name || "",
        bank_account_name: row.bank_account_name || "",
        bank_account_number: row.bank_account_number || "",
        payment_instructions: row.payment_instructions || "",
      },
      storageMode: "database",
    };
  }
  return {
    bankDetails: fallbackBankBySchool.get(schoolId) || {
      bank_name: "",
      bank_account_name: "",
      bank_account_number: "",
      payment_instructions: "",
    },
    storageMode: "fallback",
  };
}

async function loadFeeStructures(req, schoolId) {
  const { url, headers } = buildRestHeaders(req, { useServiceRole: true });
  const out = await safeSelect(
    `${url}/rest/v1/school_fee_structures?select=id,school_id,name,academic_year,term,class_id,due_date,fee_items,total_amount,notes,is_active,created_at,updated_at&school_id=eq.${encodeURIComponent(
      schoolId
    )}&is_active=eq.true&order=updated_at.desc&limit=100`,
    headers
  );
  if (out.ok) {
    return { feeStructures: out.rows, storageMode: "database" };
  }
  if (isMissingSchemaError(out.status, out.text)) {
    return {
      feeStructures: [...getFallbackStructures(schoolId).values()].sort((a, b) =>
        String(b.updated_at || "").localeCompare(String(a.updated_at || ""))
      ),
      storageMode: "fallback",
    };
  }
  return { feeStructures: [], storageMode: "database", error: out.text };
}

async function verifyClassBelongsToSchool(req, schoolId, classId) {
  if (!classId) return true;
  if (!UUID_RE.test(classId)) return false;
  const { url, headers } = buildRestHeaders(req, { useServiceRole: true });
  const out = await safeSelect(
    `${url}/rest/v1/classes?select=id&id=eq.${encodeURIComponent(classId)}&school_id=eq.${encodeURIComponent(
      schoolId
    )}&limit=1`,
    headers
  );
  return out.ok && out.rows.length > 0;
}

async function verifyStudentBelongsToSchool(req, schoolId, studentId) {
  if (!UUID_RE.test(String(studentId || ""))) return false;
  const { url, headers } = buildRestHeaders(req, { useServiceRole: true });
  const out = await safeSelect(
    `${url}/rest/v1/students?select=id&id=eq.${encodeURIComponent(studentId)}&school_id=eq.${encodeURIComponent(
      schoolId
    )}&limit=1`,
    headers
  );
  return out.ok && out.rows.length > 0;
}

function computeFeeStatus(amountDue, amountPaid) {
  const due = Math.max(0, roundMoney(amountDue));
  const paid = Math.max(0, roundMoney(amountPaid));
  if (due > 0 && paid >= due) return "paid";
  if (paid > 0) return "part_payment";
  return "unpaid";
}

export async function handleFinanceSettingsRequest(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  let auth;
  try {
    auth = await authenticateSupabaseRequest(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, { error: err?.message || "Authentication required." });
  }

  const access = await authorizeFinanceManager(req, auth);
  if (!access.allowed) {
    return sendJson(res, 403, { error: access.reason });
  }

  const rateKey = `finance-settings:${auth.schoolId}:${auth.userId}:${getClientIp(req)}`;
  if (!enforceRateLimit(rateKey, { limit: 90, windowMs: 60_000 })) {
    return sendJson(res, 429, { error: "Too many finance settings requests. Please wait a moment." });
  }

  if (method === "GET") {
    const [bankOut, structuresOut] = await Promise.all([
      loadBankDetails(req, auth.schoolId),
      loadFeeStructures(req, auth.schoolId),
    ]);
    return sendJson(res, 200, {
      bankDetails: bankOut.bankDetails,
      feeStructures: structuresOut.feeStructures,
      categories: FEE_ITEM_CATEGORIES,
      storageMode:
        bankOut.storageMode === "fallback" || structuresOut.storageMode === "fallback"
          ? "fallback"
          : "database",
    });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, { error: err?.message || "Invalid JSON payload." });
  }

  const action = String(body?.action || "").trim();

  // 1) Save school bank details & parent payment instructions
  if (action === "save_bank_details") {
    const bankName = cleanText(body.bank_name, 120);
    const bankAccountName = cleanText(body.bank_account_name, 140);
    const bankAccountNumber = cleanText(body.bank_account_number, 40);
    const paymentInstructions = cleanText(body.payment_instructions, 800);

    if ((bankName || bankAccountName || bankAccountNumber) && (!bankName || !bankAccountName || !bankAccountNumber)) {
      return sendJson(res, 400, {
        error: "Please enter Bank Name, Account Name, and Account Number together (or leave all bank fields blank to clear).",
      });
    }

    const payload = {
      bank_name: bankName || null,
      bank_account_name: bankAccountName || null,
      bank_account_number: bankAccountNumber || null,
      payment_instructions: paymentInstructions || null,
    };

    const { url, headers } = buildRestHeaders(req, {
      useServiceRole: true,
      prefer: "return=representation",
    });

    const patchRes = await fetch(
      `${url}/rest/v1/schools?id=eq.${encodeURIComponent(auth.schoolId)}`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify(payload),
      }
    );

    if (!patchRes.ok) {
      const errText = await patchRes.text().catch(() => "");
      if (isMissingSchemaError(patchRes.status, errText)) {
        fallbackBankBySchool.set(auth.schoolId, {
          bank_name: bankName,
          bank_account_name: bankAccountName,
          bank_account_number: bankAccountNumber,
          payment_instructions: paymentInstructions,
        });
        return sendJson(res, 200, {
          ok: true,
          bankDetails: fallbackBankBySchool.get(auth.schoolId),
          storageMode: "fallback",
          message: "Bank details saved in preview mode. Apply the Staging migration to persist permanently.",
        });
      }
      return sendJson(res, 502, {
        error: "Could not save school bank details. Confirm you have finance permissions.",
      });
    }

    const rows = await patchRes.json().catch(() => []);
    const saved = rows[0] || payload;
    return sendJson(res, 200, {
      ok: true,
      bankDetails: {
        bank_name: saved.bank_name || "",
        bank_account_name: saved.bank_account_name || "",
        bank_account_number: saved.bank_account_number || "",
        payment_instructions: saved.payment_instructions || "",
      },
      storageMode: "database",
    });
  }

  // 2) Create or update a reusable itemized fee structure
  if (action === "save_fee_structure") {
    const id = body.id ? String(body.id).trim() : "";
    if (id && !UUID_RE.test(id)) {
      return sendJson(res, 400, { error: "Invalid fee structure ID." });
    }
    const name = cleanText(body.name, 120);
    if (name.length < 2) {
      return sendJson(res, 400, { error: "Enter a fee structure name (at least 2 characters)." });
    }
    const academicYear = cleanText(body.academic_year, 20);
    if (!academicYear) {
      return sendJson(res, 400, { error: "Academic year is required." });
    }
    const term = cleanText(body.term, 30);
    if (!ALLOWED_TERMS.has(term)) {
      return sendJson(res, 400, { error: "Select a valid term (First, Second, or Third Term)." });
    }
    const classId = body.class_id && body.class_id !== "all" ? String(body.class_id).trim() : null;
    if (classId && !(await verifyClassBelongsToSchool(req, auth.schoolId, classId))) {
      return sendJson(res, 400, { error: "Selected class does not belong to this school." });
    }
    const dueDate = normalizeDueDate(body.due_date);
    if (dueDate === undefined) {
      return sendJson(res, 400, { error: "Enter a valid payment due date (YYYY-MM-DD)." });
    }
    const feeItems = sanitizeFeeItems(body.fee_items);
    if (!feeItems.length) {
      return sendJson(res, 400, {
        error: "Add at least one fee category amount greater than ₦0.",
      });
    }
    const totalAmount = sumFeeItems(feeItems);
    const notes = cleanText(body.notes, 400) || null;
    const nowIso = new Date().toISOString();

    const rowPayload = {
      school_id: auth.schoolId,
      name,
      academic_year: academicYear,
      term,
      class_id: classId,
      due_date: dueDate,
      fee_items: feeItems,
      total_amount: totalAmount,
      notes,
      is_active: true,
      updated_by: auth.userId,
      updated_at: nowIso,
    };

    const { url, headers } = buildRestHeaders(req, {
      useServiceRole: true,
      prefer: "return=representation",
    });

    const endpoint = id
      ? `${url}/rest/v1/school_fee_structures?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(auth.schoolId)}`
      : `${url}/rest/v1/school_fee_structures`;

    const writeRes = await fetch(endpoint, {
      method: id ? "PATCH" : "POST",
      headers,
      body: JSON.stringify(id ? rowPayload : { ...rowPayload, created_by: auth.userId }),
    });

    if (!writeRes.ok) {
      const errText = await writeRes.text().catch(() => "");
      if (isMissingSchemaError(writeRes.status, errText)) {
        const map = getFallbackStructures(auth.schoolId);
        const fallbackRow = {
          id: id || crypto.randomUUID(),
          ...rowPayload,
          created_by: auth.userId,
          created_at: nowIso,
        };
        map.set(fallbackRow.id, fallbackRow);
        return sendJson(res, 200, {
          ok: true,
          feeStructure: fallbackRow,
          storageMode: "fallback",
          message: "Fee structure saved in preview mode. Apply Staging migration 20261228131000 to persist to database.",
        });
      }
      return sendJson(res, 502, { error: "Could not save fee structure." });
    }

    const savedRows = await writeRes.json().catch(() => []);
    return sendJson(res, 200, {
      ok: true,
      feeStructure: savedRows[0] || { id, ...rowPayload },
      storageMode: "database",
    });
  }

  // 3) Delete a reusable fee structure
  if (action === "delete_fee_structure") {
    const id = String(body.id || "").trim();
    if (!UUID_RE.test(id)) {
      return sendJson(res, 400, { error: "Invalid fee structure ID." });
    }
    const { url, headers } = buildRestHeaders(req, { useServiceRole: true });
    const delRes = await fetch(
      `${url}/rest/v1/school_fee_structures?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(
        auth.schoolId
      )}`,
      { method: "DELETE", headers }
    );
    if (!delRes.ok) {
      const errText = await delRes.text().catch(() => "");
      if (isMissingSchemaError(delRes.status, errText)) {
        getFallbackStructures(auth.schoolId).delete(id);
        return sendJson(res, 200, { ok: true, id, storageMode: "fallback" });
      }
      return sendJson(res, 502, { error: "Could not delete fee structure." });
    }
    return sendJson(res, 200, { ok: true, id, storageMode: "database" });
  }

  // 4) Update due_date & structured fee_items (and optional amount_due/note) on student fee record(s)
  // Supports single entry or batch entries (e.g. after bulk class assignment). Never fabricates payments.
  if (action === "update_fee_record_meta" || action === "upsert_fee_record") {
    const entries = Array.isArray(body.records)
      ? body.records.slice(0, 250)
      : [body];

    if (!entries.length) {
      return sendJson(res, 400, { error: "No fee record updates provided." });
    }

    const { url, headers } = buildRestHeaders(req, {
      useServiceRole: true,
      prefer: "return=representation",
    });

    let updatedCount = 0;
    let fallbackUsed = false;
    const errors = [];

    for (const entry of entries) {
      const studentId = String(entry?.student_id || "").trim();
      const academicYear = cleanText(entry?.academic_year, 20);
      const term = cleanText(entry?.term, 30);
      if (!UUID_RE.test(studentId) || !academicYear || !ALLOWED_TERMS.has(term)) {
        errors.push("Invalid student, academic year, or term in fee update.");
        continue;
      }

      const belongs = await verifyStudentBelongsToSchool(req, auth.schoolId, studentId);
      if (!belongs) {
        errors.push("Student does not belong to this school.");
        continue;
      }

      const dueDate = entry.due_date !== undefined ? normalizeDueDate(entry.due_date) : undefined;
      if (entry.due_date !== undefined && dueDate === undefined) {
        errors.push("Invalid payment due date.");
        continue;
      }

      const hasItemsField = entry.fee_items !== undefined;
      const feeItems = hasItemsField ? sanitizeFeeItems(entry.fee_items) : undefined;
      const hasAmountDue = entry.amount_due !== undefined && entry.amount_due !== null && entry.amount_due !== "";
      const nextAmountDue = hasAmountDue ? roundMoney(entry.amount_due) : null;
      if (hasAmountDue && (!Number.isFinite(nextAmountDue) || nextAmountDue <= 0)) {
        errors.push("Total fee amount due must be greater than ₦0.");
        continue;
      }
      const nextNote = entry.note !== undefined ? cleanText(entry.note, 240) || null : undefined;

      // Load existing record first to protect real payments
      const existingOut = await safeSelect(
        `${url}/rest/v1/school_fee_records?select=id,amount_due,amount_paid,payment_status&school_id=eq.${encodeURIComponent(
          auth.schoolId
        )}&student_id=eq.${encodeURIComponent(studentId)}&academic_year=eq.${encodeURIComponent(
          academicYear
        )}&term=eq.${encodeURIComponent(term)}&limit=1`,
        headers
      );
      const existing = existingOut.ok ? existingOut.rows[0] || null : null;

      if (existing) {
        const currentPaid = Math.max(0, roundMoney(existing.amount_paid));
        if (nextAmountDue !== null && nextAmountDue < currentPaid) {
          errors.push(
            `Total fees due (₦${nextAmountDue.toLocaleString()}) cannot be less than already-confirmed payments (₦${currentPaid.toLocaleString()}).`
          );
          continue;
        }
        const patch = {};
        if (dueDate !== undefined) patch.due_date = dueDate;
        if (hasItemsField) patch.fee_items = feeItems;
        if (nextAmountDue !== null) {
          patch.amount_due = nextAmountDue;
          patch.payment_status = computeFeeStatus(nextAmountDue, currentPaid);
        }
        if (nextNote !== undefined) patch.note = nextNote;

        if (!Object.keys(patch).length) {
          updatedCount += 1;
          continue;
        }

        const patchRes = await fetch(
          `${url}/rest/v1/school_fee_records?id=eq.${encodeURIComponent(existing.id)}&school_id=eq.${encodeURIComponent(
            auth.schoolId
          )}`,
          {
            method: "PATCH",
            headers,
            body: JSON.stringify(patch),
          }
        );

        if (!patchRes.ok) {
          const errText = await patchRes.text().catch(() => "");
          if (isMissingSchemaError(patchRes.status, errText)) {
            // Retry without new columns if amount_due/note was requested, and store meta in fallback
            fallbackUsed = true;
            const metaKey = `${studentId}::${academicYear}::${term}`;
            getFallbackFeeMeta(auth.schoolId).set(metaKey, {
              due_date: dueDate ?? null,
              fee_items: feeItems || [],
            });
            const legacyPatch = {};
            if (nextAmountDue !== null) {
              legacyPatch.amount_due = nextAmountDue;
              legacyPatch.payment_status = computeFeeStatus(nextAmountDue, currentPaid);
            }
            if (nextNote !== undefined) legacyPatch.note = nextNote;
            if (Object.keys(legacyPatch).length) {
              await fetch(
                `${url}/rest/v1/school_fee_records?id=eq.${encodeURIComponent(
                  existing.id
                )}&school_id=eq.${encodeURIComponent(auth.schoolId)}`,
                {
                  method: "PATCH",
                  headers,
                  body: JSON.stringify(legacyPatch),
                }
              );
            }
            updatedCount += 1;
            continue;
          }
          errors.push("Could not update fee record metadata.");
          continue;
        }
        updatedCount += 1;
      } else if (action === "upsert_fee_record") {
        // Create new unpaid fee bill (amount_paid is ALWAYS 0 — never fabricated!)
        if (!nextAmountDue || nextAmountDue <= 0) {
          errors.push("Enter a valid total fee amount greater than ₦0.");
          continue;
        }
        const insertPayload = {
          school_id: auth.schoolId,
          student_id: studentId,
          academic_year: academicYear,
          term,
          amount_due: nextAmountDue,
          amount_paid: 0,
          payment_status: "unpaid",
          note: nextNote ?? null,
          due_date: dueDate ?? null,
          fee_items: feeItems || [],
        };
        const insRes = await fetch(`${url}/rest/v1/school_fee_records`, {
          method: "POST",
          headers,
          body: JSON.stringify(insertPayload),
        });
        if (!insRes.ok) {
          const errText = await insRes.text().catch(() => "");
          if (isMissingSchemaError(insRes.status, errText)) {
            fallbackUsed = true;
            const legacyInsert = {
              school_id: auth.schoolId,
              student_id: studentId,
              academic_year: academicYear,
              term,
              amount_due: nextAmountDue,
              amount_paid: 0,
              payment_status: "unpaid",
              note: nextNote ?? null,
            };
            const retryRes = await fetch(`${url}/rest/v1/school_fee_records`, {
              method: "POST",
              headers,
              body: JSON.stringify(legacyInsert),
            });
            if (retryRes.ok) {
              getFallbackFeeMeta(auth.schoolId).set(`${studentId}::${academicYear}::${term}`, {
                due_date: dueDate ?? null,
                fee_items: feeItems || [],
              });
              updatedCount += 1;
              continue;
            }
          }
          errors.push("Could not create fee record.");
          continue;
        }
        updatedCount += 1;
      }
    }

    if (updatedCount === 0 && errors.length > 0) {
      return sendJson(res, 400, { error: errors[0], errors });
    }

    return sendJson(res, 200, {
      ok: true,
      updatedCount,
      errors,
      storageMode: fallbackUsed ? "fallback" : "database",
    });
  }

  return sendJson(res, 400, { error: "Unsupported finance settings action." });
}
