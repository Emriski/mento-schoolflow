// SchoolFlow Custom Admission Number Configuration & Atomic Student Registration API
// - GET  /api/settings/admission-numbers: Read active school's admission number configuration & live status.
// - PUT  /api/settings/admission-numbers: Save active school's configuration (Admin / Owner only, with conflict validation).
// - POST /api/admissions/register-student: Atomic, concurrency-safe, idempotent student registration
//   that allocates the next unique admission number for the school and writes to public.students (+ optional guardian).
//
// Primary persistence uses PostgreSQL transactional RPCs from migration
// 20261221221942_custom_admission_number_config_secure.sql. If that migration has not yet been applied on
// the target database (PostgREST PGRST202/PGRST205/404), requests automatically use a per-school
// serialized async lock backed by real Supabase queries against public.students so concurrency safety,
// non-reuse, tenant isolation, and idempotency remain intact until the SQL migration is pushed.

import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";
import {
  DEFAULT_ADMISSION_NUMBER_CONFIG,
  computeNextSequenceNumber,
  computeSequenceKey,
  formatAdmissionNumber,
  normalizeAcademicYearLabel,
  normalizeAdmissionNumberConfig,
  validateAdmissionNumberConfig,
} from "../../src/admission-number-utils.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EXPLICIT_CODE_RE = /^[A-Za-z0-9/_-]{2,64}$/;

// Per-school in-process fallback stores (used only when SQL migration is not yet applied)
const fallbackConfigs = new Map(); // schoolId -> normalized config
const fallbackSequences = new Map(); // schoolId -> Map<sequenceKey, number>
const fallbackAllocatedCodes = new Map(); // schoolId -> Set<lowercased code>
const fallbackIdempotency = new Map(); // schoolId -> Map<idempotencyKey, { studentId, studentCode, admissionStatus }>
const schoolLocks = new Map(); // schoolId -> Promise chain

export function clearAdmissionNumberFallbackStateForTests() {
  fallbackConfigs.clear();
  fallbackSequences.clear();
  fallbackAllocatedCodes.clear();
  fallbackIdempotency.clear();
  schoolLocks.clear();
}

function withSchoolAllocationLock(schoolId, fn) {
  const key = String(schoolId || "default");
  const prev = schoolLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  const cleanup = next.finally(() => {
    if (schoolLocks.get(key) === cleanup) {
      schoolLocks.delete(key);
    }
  });
  schoolLocks.set(key, cleanup);
  return next;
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

function shouldFailClosedOnMissingAdmissionRpc() {
  const vercelEnv = String(process.env.VERCEL_ENV || "").toLowerCase();
  return process.env.VERCEL === "1" || vercelEnv === "preview" || vercelEnv === "production" || process.env.NODE_ENV === "production";
}

function admissionStorageUnavailable(res) {
  return sendJson(res, 503, {
    error: "Admission-number storage is not ready. Please contact the school administrator.",
    code: "ADMISSION_NUMBER_STORAGE_UNAVAILABLE",
  });
}

function parsePgErrorMessage(errText, fallbackMsg) {
  try {
    const parsed = JSON.parse(errText);
    return String(parsed?.message || parsed?.error || parsed?.details || fallbackMsg).slice(0, 300);
  } catch {
    return String(errText || fallbackMsg).slice(0, 300);
  }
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

async function canManageAdmissionConfig(req, auth) {
  if (!auth || auth.portal !== "staff" || !auth.schoolId) return false;
  if (auth.role === "admin") return true;

  // Also allow verified current school owner from school_ownership_history
  const { url, headers } = buildCallerHeaders(req);
  const res = await fetch(
    `${url}/rest/v1/school_ownership_history?select=id&school_id=eq.${encodeURIComponent(
      auth.schoolId
    )}&owner_user_id=eq.${encodeURIComponent(auth.userId)}&is_current=eq.true&effective_to=is.null&limit=1`,
    { headers }
  ).catch(() => null);
  if (!res?.ok) return false;
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) && rows.length > 0;
}

function getSchoolSeqMap(schoolId) {
  let map = fallbackSequences.get(schoolId);
  if (!map) {
    map = new Map();
    fallbackSequences.set(schoolId, map);
  }
  return map;
}

function getSchoolAllocatedSet(schoolId) {
  let set = fallbackAllocatedCodes.get(schoolId);
  if (!set) {
    set = new Set();
    fallbackAllocatedCodes.set(schoolId, set);
  }
  return set;
}

function getSchoolIdempotencyMap(schoolId) {
  let map = fallbackIdempotency.get(schoolId);
  if (!map) {
    map = new Map();
    fallbackIdempotency.set(schoolId, map);
  }
  return map;
}

function getFallbackConfigForSchool(schoolId) {
  const saved = fallbackConfigs.get(schoolId);
  const base = saved || DEFAULT_ADMISSION_NUMBER_CONFIG;
  const normalized = normalizeAdmissionNumberConfig(base);
  return {
    ...normalized,
    academicYear: normalizeAcademicYearLabel(normalized.academicYear),
  };
}

async function fetchSchoolStudentCodes(url, headers, schoolId) {
  const res = await fetch(
    `${url}/rest/v1/students?select=student_code&school_id=eq.${encodeURIComponent(
      schoolId
    )}&student_code=not.is.null&limit=10000`,
    { headers }
  ).catch(() => null);
  if (!res?.ok) return [];
  const rows = await res.json().catch(() => []);
  if (!Array.isArray(rows)) return [];
  return rows
    .map((r) => String(r?.student_code || "").trim())
    .filter(Boolean);
}

function computeNextAvailableCode(config, lastNumber, usedLowerSet, activeAcademicYear) {
  let nextNum = computeNextSequenceNumber(lastNumber, config.startingNumber);
  let candidate = formatAdmissionNumber(config, nextNum, { academicYear: activeAcademicYear });
  let guard = 0;
  while (usedLowerSet.has(candidate.toLowerCase()) && guard < 100000) {
    nextNum += 1;
    candidate = formatAdmissionNumber(config, nextNum, { academicYear: activeAcademicYear });
    guard += 1;
  }
  return { nextNumber: nextNum, nextCode: candidate };
}

function mapRpcPayloadToResponse(rpcData, canEditFallback) {
  const cfgRaw = rpcData?.config || {};
  const statusRaw = rpcData?.status || {};
  const config = normalizeAdmissionNumberConfig({
    prefix: cfgRaw.prefix,
    includeYear: cfgRaw.include_year,
    yearFormat: cfgRaw.year_format,
    startingNumber: cfgRaw.starting_number,
    numberLength: cfgRaw.number_length,
    separator: cfgRaw.separator,
    resetPolicy: cfgRaw.reset_policy,
    academicYear: cfgRaw.current_academic_year || statusRaw.active_academic_year,
  });
  const activeAcademicYear = normalizeAcademicYearLabel(
    statusRaw.active_academic_year || config.academicYear
  );
  config.academicYear = activeAcademicYear;

  const nextNumber = Number(statusRaw.next_number || config.startingNumber || 1);
  const nextPreview =
    String(statusRaw.next_preview || "").trim() ||
    formatAdmissionNumber(config, nextNumber, { academicYear: activeAcademicYear });

  return {
    canEdit: typeof rpcData?.can_edit === "boolean" ? rpcData.can_edit : canEditFallback,
    config,
    status: {
      sequenceKey: String(statusRaw.sequence_key || computeSequenceKey(config, activeAcademicYear)),
      activeAcademicYear,
      lastNumber: Number(statusRaw.last_number || 0),
      nextNumber,
      nextPreview,
      examples: [0, 1, 2].map((offset) =>
        formatAdmissionNumber(config, nextNumber + offset, { academicYear: activeAcademicYear })
      ),
      totalAllocated: Number(statusRaw.total_allocated || 0),
    },
  };
}

export async function handleAdmissionNumberConfigRequest(req, res) {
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
    return sendJson(res, 403, {
      error: "Only authorized school administrators can access admission number configuration.",
    });
  }

  const canEdit = await canManageAdmissionConfig(req, auth);
  const canView = canEdit || auth.role === "head_teacher";
  const { url, headers } = buildCallerHeaders(req);

  if (req.method === "GET") {
    if (!canView) {
      return sendJson(res, 403, {
        error: "Only authorized school administrators can access admission number configuration.",
      });
    }
    try {
      enforceRateLimit({
        bucket: "adm-num-config-get",
        key: `${auth.userId}:${ip}`,
        limit: 60,
        windowMs: 60_000,
      });
    } catch (err) {
      return sendJson(res, err?.statusCode || 429, {
        error: err?.message || "Too many requests. Please wait a moment.",
      });
    }

    let requestedAy = "";
    try {
      const parsed = new URL(req.url || "/", "http://localhost");
      requestedAy = String(parsed.searchParams.get("academicYear") || "").trim();
    } catch {
      requestedAy = "";
    }

    const rpcRes = await fetch(`${url}/rest/v1/rpc/schoolflow_get_admission_number_config`, {
      method: "POST",
      headers,
      body: JSON.stringify({ p_academic_year: requestedAy || null }),
    }).catch(() => null);

    if (rpcRes?.ok) {
      const rpcData = await rpcRes.json().catch(() => ({}));
      const mapped = mapRpcPayloadToResponse(rpcData, canEdit);
      return sendJson(res, 200, {
        ok: true,
        storage: "supabase",
        ...mapped,
      });
    }

    const errText = rpcRes ? await rpcRes.text().catch(() => "") : "";
    if (rpcRes && !isMissingRpcOrTableError(rpcRes.status, errText)) {
      const status = rpcRes.status === 403 ? 403 : 502;
      return sendJson(res, status, {
        error: parsePgErrorMessage(errText, "Could not load admission number configuration."),
      });
    }

    if (shouldFailClosedOnMissingAdmissionRpc()) {
    return admissionStorageUnavailable(res);
  }

  // Pre-migration fallback: read school's existing students and combine with school-scoped state
    const config = getFallbackConfigForSchool(auth.schoolId);
    const activeAcademicYear = normalizeAcademicYearLabel(requestedAy || config.academicYear);
    const seqKey = computeSequenceKey(config, activeAcademicYear);
    const lastNumber = getSchoolSeqMap(auth.schoolId).get(seqKey) || 0;
    const allocatedSet = getSchoolAllocatedSet(auth.schoolId);
    const existingCodes = await fetchSchoolStudentCodes(url, headers, auth.schoolId);
    const usedLowerSet = new Set([
      ...allocatedSet,
      ...existingCodes.map((c) => c.toLowerCase()),
    ]);
    const { nextNumber, nextCode } = computeNextAvailableCode(
      config,
      lastNumber,
      usedLowerSet,
      activeAcademicYear
    );

    return sendJson(res, 200, {
      ok: true,
      storage: "app_fallback_until_migration",
      canEdit,
      config: { ...config, academicYear: activeAcademicYear },
      status: {
        sequenceKey: seqKey,
        activeAcademicYear,
        lastNumber,
        nextNumber,
        nextPreview: nextCode,
        examples: [0, 1, 2].map((offset) =>
          formatAdmissionNumber(config, nextNumber + offset, { academicYear: activeAcademicYear })
        ),
        totalAllocated: allocatedSet.size,
      },
    });
  }

  if (req.method !== "PUT" && req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  if (!canEdit) {
    return sendJson(res, 403, {
      error: "Only school administrators or owners can update admission number settings.",
    });
  }

  try {
    enforceRateLimit({
      bucket: "adm-num-config-put",
      key: `${auth.userId}:${ip}`,
      limit: 30,
      windowMs: 15 * 60_000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many configuration updates. Please wait a moment.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 16_384);
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || "Invalid JSON payload." });
  }

  const candidate = normalizeAdmissionNumberConfig(body);
  const preCheck = validateAdmissionNumberConfig(candidate);
  if (!preCheck.ok) {
    return sendJson(res, 400, { error: preCheck.error, errors: preCheck.errors });
  }

  // Try native transactional PostgreSQL RPC first
  const rpcRes = await fetch(`${url}/rest/v1/rpc/schoolflow_save_admission_number_config`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      p_prefix: preCheck.config.prefix,
      p_include_year: preCheck.config.includeYear,
      p_year_format: preCheck.config.yearFormat,
      p_starting_number: preCheck.config.startingNumber,
      p_number_length: preCheck.config.numberLength,
      p_separator: preCheck.config.separator,
      p_reset_policy: preCheck.config.resetPolicy,
      p_academic_year: preCheck.config.academicYear,
    }),
  }).catch(() => null);

  if (rpcRes?.ok) {
    const rpcData = await rpcRes.json().catch(() => ({}));
    const mapped = mapRpcPayloadToResponse(rpcData, true);
    return sendJson(res, 200, {
      ok: true,
      storage: "supabase",
      ...mapped,
    });
  }

  const errText = rpcRes ? await rpcRes.text().catch(() => "") : "";
  if (rpcRes && !isMissingRpcOrTableError(rpcRes.status, errText)) {
    const msg = parsePgErrorMessage(errText, "Could not save admission number configuration.");
    const isConflict = rpcRes.status === 409 || errText.includes("23505") || /already assigned/i.test(msg);
    const status = rpcRes.status === 403 ? 403 : isConflict ? 409 : 400;
    return sendJson(res, status, { error: msg, conflict: isConflict });
  }

  if (shouldFailClosedOnMissingAdmissionRpc()) {
    return admissionStorageUnavailable(res);
  }

  // Pre-migration fallback: validate against existing students + permanent allocations under per-school lock
  const result = await withSchoolAllocationLock(auth.schoolId, async () => {
    const allocatedSet = getSchoolAllocatedSet(auth.schoolId);
    const existingCodes = await fetchSchoolStudentCodes(url, headers, auth.schoolId);
    const allUsedCodes = [...new Set([...allocatedSet, ...existingCodes])];
    const activeAcademicYear = normalizeAcademicYearLabel(preCheck.config.academicYear);
    const seqKey = computeSequenceKey(preCheck.config, activeAcademicYear);
    const lastNumber = getSchoolSeqMap(auth.schoolId).get(seqKey) || 0;

    const fullCheck = validateAdmissionNumberConfig(preCheck.config, {
      existingCodes: allUsedCodes,
      lastNumberForSequence: lastNumber,
      activeAcademicYear,
    });
    if (!fullCheck.ok) {
      return {
        statusCode: fullCheck.conflict ? 409 : 400,
        payload: {
          error: fullCheck.error,
          errors: fullCheck.errors,
          conflict: Boolean(fullCheck.conflict),
          conflictCode: fullCheck.conflictCode || "",
        },
      };
    }

    fallbackConfigs.set(auth.schoolId, fullCheck.config);

    return {
      statusCode: 200,
      payload: {
        ok: true,
        storage: "app_fallback_until_migration",
        canEdit: true,
        config: fullCheck.config,
        status: {
          sequenceKey: fullCheck.sequenceKey,
          activeAcademicYear,
          lastNumber,
          nextNumber: fullCheck.nextNumber,
          nextPreview: fullCheck.preview,
          examples: fullCheck.examples,
          totalAllocated: allocatedSet.size,
        },
      },
    };
  });

  return sendJson(res, result.statusCode, result.payload);
}

export async function handleRegisterStudentRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const ip = getClientIp(req);
  let auth;
  try {
    auth = await authenticateSupabaseRequest(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, {
      error: err?.message || "Authentication required.",
    });
  }

  if (!auth?.schoolId || auth.portal !== "staff") {
    return sendJson(res, 403, { error: "Only school administrators can register students." });
  }

  const canRegister = await canManageAdmissionConfig(req, auth);
  if (!canRegister) {
    return sendJson(res, 403, { error: "Only school administrators or owners can register students." });
  }

  try {
    enforceRateLimit({
      bucket: "admissions-register-student",
      key: `${auth.userId}:${ip}`,
      limit: 120,
      windowMs: 15 * 60_000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many student registrations right now. Please wait a moment.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 16_384);
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || "Invalid JSON payload." });
  }

  const classId = String(body?.classId || body?.class_id || "").trim();
  const fullName = String(body?.fullName || body?.full_name || "").trim();
  const rawStatus = String(body?.admissionStatus || body?.admission_status || "admitted")
    .trim()
    .toLowerCase();
  const admissionStatus = rawStatus === "pending" ? "pending" : "admitted";
  const admissionDate = String(body?.admissionDate || body?.admission_date || "").trim();
  const dateOfBirth = String(body?.dateOfBirth || body?.date_of_birth || "").trim();
  const guardianName = String(body?.guardianName || body?.guardian_name || "").trim().slice(0, 160);
  const guardianPhone = String(body?.guardianPhone || body?.guardian_phone || "").trim().slice(0, 40);
  const guardianEmail = String(body?.guardianEmail || body?.guardian_email || "")
    .trim()
    .toLowerCase()
    .slice(0, 254);
  const explicitStudentCode = String(
    body?.explicitStudentCode || body?.explicit_student_code || ""
  ).trim();
  const academicYear = String(body?.academicYear || body?.academic_year || "").trim();
  const idempotencyKey = String(body?.idempotencyKey || body?.idempotency_key || "")
    .trim()
    .slice(0, 120);

  if (!UUID_RE.test(classId)) {
    return sendJson(res, 400, { error: "Please select a valid class." });
  }
  if (fullName.length < 2 || fullName.length > 160) {
    return sendJson(res, 400, { error: "Enter a valid student full name (2 to 160 characters)." });
  }
  if (admissionDate && !ISO_DATE_RE.test(admissionDate)) {
    return sendJson(res, 400, { error: "Enter a valid admission date (YYYY-MM-DD)." });
  }
  if (dateOfBirth && !ISO_DATE_RE.test(dateOfBirth)) {
    return sendJson(res, 400, { error: "Enter a valid date of birth (YYYY-MM-DD)." });
  }
  if (guardianEmail && !EMAIL_RE.test(guardianEmail)) {
    return sendJson(res, 400, { error: "Enter a valid guardian email address or leave it blank." });
  }
  if (explicitStudentCode && !EXPLICIT_CODE_RE.test(explicitStudentCode)) {
    return sendJson(res, 400, {
      error: "Provided admission number must be 2 to 64 letters, numbers, '/', '-', or '_'.",
    });
  }

  const { url, headers } = buildCallerHeaders(req);

  // 1. Try single-transaction atomic PostgreSQL RPC first
  const rpcRes = await fetch(
    `${url}/rest/v1/rpc/schoolflow_register_student_with_admission_number`,
    {
      method: "POST",
      headers,
      body: JSON.stringify({
        p_class_id: classId,
        p_full_name: fullName,
        p_admission_status: admissionStatus,
        p_admission_date: admissionDate || new Date().toISOString().slice(0, 10),
        p_date_of_birth: dateOfBirth || null,
        p_guardian_name: guardianName || null,
        p_guardian_phone: guardianPhone || null,
        p_guardian_email: guardianEmail || null,
        p_explicit_student_code: explicitStudentCode || null,
        p_academic_year: academicYear || null,
        p_idempotency_key: idempotencyKey || null,
      }),
    }
  ).catch(() => null);

  if (rpcRes?.ok) {
    const created = await rpcRes.json().catch(() => ({}));
    return sendJson(res, created?.idempotent_replay ? 200 : 201, {
      ok: true,
      storage: "supabase",
      studentId: created?.student_id,
      studentCode: created?.student_code,
      admissionStatus: created?.admission_status || admissionStatus,
      idempotentReplay: Boolean(created?.idempotent_replay),
    });
  }

  const errText = rpcRes ? await rpcRes.text().catch(() => "") : "";
  if (rpcRes && !isMissingRpcOrTableError(rpcRes.status, errText)) {
    const msg = parsePgErrorMessage(errText, "Could not register student right now.");
    const isConflict = rpcRes.status === 409 || errText.includes("23505");
    const status = rpcRes.status === 403 ? 403 : isConflict ? 409 : 400;
    return sendJson(res, status, { error: msg });
  }

  if (shouldFailClosedOnMissingAdmissionRpc()) {
    return admissionStorageUnavailable(res);
  }

  // 2. Pre-migration serialized per-school atomic fallback
  const result = await withSchoolAllocationLock(auth.schoolId, async () => {
    const idemMap = getSchoolIdempotencyMap(auth.schoolId);
    if (idempotencyKey && idemMap.has(idempotencyKey)) {
      const cached = idemMap.get(idempotencyKey);
      return {
        statusCode: 200,
        payload: {
          ok: true,
          storage: "app_fallback_until_migration",
          ...cached,
          idempotentReplay: true,
        },
      };
    }

    // Verify class belongs to caller's active school
    const clsRes = await fetch(
      `${url}/rest/v1/classes?select=id&id=eq.${encodeURIComponent(
        classId
      )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1`,
      { headers }
    ).catch(() => null);
    if (!clsRes?.ok) {
      return { statusCode: 502, payload: { error: "Could not verify selected class." } };
    }
    const clsRows = await clsRes.json().catch(() => []);
    if (!Array.isArray(clsRows) || !clsRows.length) {
      return {
        statusCode: 400,
        payload: { error: "Selected class does not belong to your active school." },
      };
    }

    const allocatedSet = getSchoolAllocatedSet(auth.schoolId);
    const existingCodes = await fetchSchoolStudentCodes(url, headers, auth.schoolId);
    const usedLowerSet = new Set([
      ...allocatedSet,
      ...existingCodes.map((c) => c.toLowerCase()),
    ]);

    const config = getFallbackConfigForSchool(auth.schoolId);
    const activeAcademicYear = normalizeAcademicYearLabel(academicYear || config.academicYear);
    const seqKey = computeSequenceKey(config, activeAcademicYear);
    const seqMap = getSchoolSeqMap(auth.schoolId);
    const lastNumber = seqMap.get(seqKey) || 0;

    let assignedCode = "";
    let nextSequenceNum = null;

    if (explicitStudentCode) {
      if (usedLowerSet.has(explicitStudentCode.toLowerCase())) {
        return {
          statusCode: 409,
          payload: { error: `Admission number "${explicitStudentCode}" is already in use in this school.` },
        };
      }
      assignedCode = explicitStudentCode;
    } else {
      const nextAlloc = computeNextAvailableCode(config, lastNumber, usedLowerSet, activeAcademicYear);
      assignedCode = nextAlloc.nextCode;
      nextSequenceNum = nextAlloc.nextNumber;
    }

    // Persist student row first. Only advance sequence & record permanent allocation AFTER insert succeeds!
    const insertRes = await fetch(`${url}/rest/v1/students`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=representation" },
      body: JSON.stringify({
        school_id: auth.schoolId,
        class_id: classId,
        full_name: fullName,
        student_code: assignedCode,
        admission_date: admissionDate || new Date().toISOString().slice(0, 10),
        admission_status: admissionStatus,
        active: admissionStatus === "admitted",
      }),
    }).catch(() => null);

    if (!insertRes?.ok) {
      const insErr = insertRes ? await insertRes.text().catch(() => "") : "";
      const isConflict = insertRes?.status === 409 || insErr.includes("23505");
      return {
        statusCode: insertRes?.status === 403 ? 403 : isConflict ? 409 : 502,
        payload: {
          error: parsePgErrorMessage(insErr, "Could not save the student record. No admission number was consumed."),
        },
      };
    }

    const insertedRows = await insertRes.json().catch(() => []);
    const createdStudent = Array.isArray(insertedRows) ? insertedRows[0] : insertedRows;
    const studentId = createdStudent?.id;
    if (!studentId) {
      return {
        statusCode: 502,
        payload: { error: "Student creation response was empty. No admission number was consumed." },
      };
    }

    // Commit sequence + permanent non-reuse record + idempotency cache strictly after DB insert succeeds
    if (nextSequenceNum !== null) {
      seqMap.set(seqKey, nextSequenceNum);
    }
    allocatedSet.add(assignedCode.toLowerCase());
    const outcome = {
      studentId,
      studentCode: assignedCode,
      admissionStatus,
    };
    if (idempotencyKey) {
      idemMap.set(idempotencyKey, outcome);
    }

    // Optional guardian insert
    if (guardianName && guardianPhone) {
      await fetch(`${url}/rest/v1/student_guardians`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          school_id: auth.schoolId,
          student_id: studentId,
          date_of_birth: dateOfBirth || null,
          guardian_name: guardianName,
          guardian_phone: guardianPhone,
          guardian_email: guardianEmail || null,
        }),
      }).catch(() => null);
    }

    return {
      statusCode: 201,
      payload: {
        ok: true,
        storage: "app_fallback_until_migration",
        ...outcome,
        idempotentReplay: false,
      },
    };
  });

  return sendJson(res, result.statusCode, result.payload);
}

/**
 * Helper for public shareable admissions (POST /api/admissions/public-apply).
 * Generates a school-formatted admission code under the per-school lock and executes `submitFn(code)`.
 * If the upgraded SQL RPC is live, the database itself allocates natively inside the transaction and
 * returns `created.student_code`. If the pre-migration SQL RPC is still live, our serialized school
 * allocator provides the exact configured format and only commits the counter when `submitFn` succeeds.
 */
export async function withPublicSchoolAdmissionCode(svc, schoolId, submitFn) {
  return withSchoolAllocationLock(schoolId, async () => {
    const config = getFallbackConfigForSchool(schoolId);
    const activeAcademicYear = normalizeAcademicYearLabel(config.academicYear);
    const seqKey = computeSequenceKey(config, activeAcademicYear);
    const seqMap = getSchoolSeqMap(schoolId);
    const allocatedSet = getSchoolAllocatedSet(schoolId);
    const existingCodes = await fetchSchoolStudentCodes(svc.url, svc.headers, schoolId);
    const usedLowerSet = new Set([
      ...allocatedSet,
      ...existingCodes.map((c) => c.toLowerCase()),
    ]);
    const lastNumber = seqMap.get(seqKey) || 0;
    const { nextNumber, nextCode } = computeNextAvailableCode(
      config,
      lastNumber,
      usedLowerSet,
      activeAcademicYear
    );

    const submitResult = await submitFn(nextCode);
    if (submitResult?.ok && submitResult?.assignedCode) {
      if (String(submitResult.assignedCode).toLowerCase() === nextCode.toLowerCase()) {
        seqMap.set(seqKey, nextNumber);
      }
      allocatedSet.add(String(submitResult.assignedCode).toLowerCase());
    }
    return submitResult;
  });
}
