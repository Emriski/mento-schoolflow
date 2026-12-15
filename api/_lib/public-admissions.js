// Public Shareable School Admissions API (Zero-Cost)
// - GET /api/admissions/public-school?school=<uuid>: returns ONLY school name and class names (zero PII).
// - POST /api/admissions/public-apply: rate-limited, honeypot-protected public application submission
//   that creates a pending student + guardian record in the school's Pending Admissions queue.

import crypto from "node:crypto";
import { getSupabaseServerConfig } from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";
import { getFallbackSchoolLogo, sanitizeLogoDataUrl } from "./school-branding.js";
import { dedupeClassRows } from "../../src/class-utils.js";
import { withPublicSchoolAdmissionCode } from "./admission-numbers.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function getServiceHeaders(req) {
  const { url } = getSupabaseServerConfig(req);
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!serviceKey) return null;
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

function generateHoneypotReference() {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `SF/${year}/${suffix}`;
}

export async function handlePublicSchoolInfoRequest(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  const ip = getClientIp(req);
  try {
    enforceRateLimit({
      bucket: "public-school",
      key: ip,
      limit: 60,
      windowMs: 60 * 60 * 1000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many requests. Please try again later.",
    });
  }

  let schoolId = "";
  try {
    const parsed = new URL(req.url || "/", "http://localhost");
    schoolId = String(parsed.searchParams.get("school") || "").trim();
  } catch {
    return sendJson(res, 400, { error: "Invalid request URL." });
  }
  if (!UUID_RE.test(schoolId)) {
    return sendJson(res, 400, { error: "Missing or invalid school application link." });
  }

  const svc = getServiceHeaders(req);
  if (!svc) {
    return sendJson(res, 503, {
      error: "Online public admissions require SUPABASE_SERVICE_ROLE_KEY to be configured on the server.",
    });
  }

  try {
    const [schoolResWithLogo, classesRes] = await Promise.all([
      fetch(`${svc.url}/rest/v1/schools?select=id,name,logo_data_url&id=eq.${encodeURIComponent(schoolId)}&limit=1`, {
        headers: svc.headers,
      }),
      fetch(
        `${svc.url}/rest/v1/classes?select=id,name&school_id=eq.${encodeURIComponent(schoolId)}&order=name.asc`,
        { headers: svc.headers }
      ),
    ]);
    let schoolRes = schoolResWithLogo;
    if (!schoolRes.ok) {
      schoolRes = await fetch(
        `${svc.url}/rest/v1/schools?select=id,name&id=eq.${encodeURIComponent(schoolId)}&limit=1`,
        { headers: svc.headers }
      );
    }
    if (!schoolRes.ok) {
      return sendJson(res, 502, { error: "Unable to load school information." });
    }
    const schools = await schoolRes.json().catch(() => []);
    if (!Array.isArray(schools) || !schools[0]) {
      return sendJson(res, 404, { error: "School not found. Please check your admission link." });
    }
    const rawClasses = classesRes.ok ? await classesRes.json().catch(() => []) : [];
    const { unique: dedupedClasses } = dedupeClassRows(Array.isArray(rawClasses) ? rawClasses : []);
    const safeLogo =
      sanitizeLogoDataUrl(schools[0].logo_data_url || "") || getFallbackSchoolLogo(schools[0].id);
    return sendJson(res, 200, {
      school: { id: schools[0].id, name: schools[0].name, logoDataUrl: safeLogo || "" },
      classes: dedupedClasses.map((c) => ({ id: c.id, name: c.name })),
    });
  } catch {
    return sendJson(res, 502, { error: "Unable to reach school directory right now." });
  }
}

export async function handlePublicApplyRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  const ip = getClientIp(req);
  try {
    enforceRateLimit({
      bucket: "public-apply",
      key: ip,
      limit: 8,
      windowMs: 60 * 60 * 1000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many applications submitted from this network. Please wait before trying again.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 16 * 1024);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, { error: err?.message || "Invalid submission payload." });
  }

  // Honeypot anti-spam check
  if (String(body?.website || "").trim().length > 0) {
    return sendJson(res, 200, { reference: generateHoneypotReference(), status: "pending" });
  }

  const schoolId = String(body?.schoolId || "").trim();
  const classId = String(body?.classId || "").trim();
  const fullName = String(body?.fullName || "").trim().slice(0, 160);
  const dateOfBirth = String(body?.dateOfBirth || "").trim();
  const guardianName = String(body?.guardianName || "").trim().slice(0, 160);
  const guardianPhone = String(body?.guardianPhone || "").trim().slice(0, 40);
  const guardianEmail = String(body?.guardianEmail || "").trim().toLowerCase().slice(0, 254);

  if (!UUID_RE.test(schoolId)) {
    return sendJson(res, 400, { error: "Invalid school reference." });
  }
  if (!UUID_RE.test(classId)) {
    return sendJson(res, 400, { error: "Please select a class to apply for." });
  }
  if (fullName.length < 2) {
    return sendJson(res, 400, { error: "Enter the student's full name." });
  }
  if (dateOfBirth && !ISO_DATE_RE.test(dateOfBirth)) {
    return sendJson(res, 400, { error: "Enter a valid date of birth (YYYY-MM-DD)." });
  }
  if (guardianName.length < 2) {
    return sendJson(res, 400, { error: "Enter the parent or guardian's full name." });
  }
  if (guardianPhone.replace(/\D/g, "").length < 7) {
    return sendJson(res, 400, { error: "Enter a valid parent or guardian phone number." });
  }
  if (guardianEmail && !EMAIL_RE.test(guardianEmail)) {
    return sendJson(res, 400, { error: "Enter a valid email address or leave it blank." });
  }

  const svc = getServiceHeaders(req);
  if (!svc) {
    return sendJson(res, 503, {
      error: "Online public admissions require SUPABASE_SERVICE_ROLE_KEY to be configured on the server.",
    });
  }

  try {
    // Allocate using the school's unified admission number configuration (DB RPC allocates natively
    // once 20261214160000 migration is applied; pre-migration uses the serialized school allocator).
    const outcome = await withPublicSchoolAdmissionCode(svc, schoolId, async (candidateCode) => {
      const applyRes = await fetch(`${svc.url}/rest/v1/rpc/schoolflow_submit_public_admission`, {
        method: "POST",
        headers: svc.headers,
        body: JSON.stringify({
          p_school_id: schoolId,
          p_class_id: classId,
          p_full_name: fullName,
          p_date_of_birth: dateOfBirth || null,
          p_student_code: candidateCode,
          p_guardian_name: guardianName,
          p_guardian_phone: guardianPhone,
          p_guardian_email: guardianEmail || null,
        }),
      });
      if (!applyRes.ok) {
        const payload = await applyRes.json().catch(() => ({}));
        const detail = String(payload?.message || "");
        const status = /does not belong|valid parent|student name|required/i.test(detail) ? 400 : 502;
        return {
          ok: false,
          statusCode: status,
          error: detail || "Could not submit your application right now. Please try again.",
        };
      }
      const createdRows = await applyRes.json().catch(() => []);
      const created = Array.isArray(createdRows) ? createdRows[0] : null;
      if (!created?.student_id) {
        return {
          ok: false,
          statusCode: 502,
          error: "Application could not be confirmed.",
        };
      }
      return {
        ok: true,
        statusCode: 201,
        assignedCode: created.student_code || candidateCode,
        created,
      };
    });

    if (!outcome.ok) {
      return sendJson(res, outcome.statusCode || 502, { error: outcome.error });
    }

    return sendJson(res, 201, {
      reference: outcome.assignedCode,
      studentName: fullName,
      className: outcome.created.class_name,
      schoolName: outcome.created.school_name,
      status: "pending",
    });
  } catch {
    return sendJson(res, 502, { error: "Unable to process admission application right now." });
  }
}
