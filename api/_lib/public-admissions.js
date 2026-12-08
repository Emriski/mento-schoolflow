// Public Shareable School Admissions API (Zero-Cost)
// - GET /api/admissions/public-school?school=<uuid>: returns ONLY school name and class names (zero PII).
// - POST /api/admissions/public-apply: rate-limited, honeypot-protected public application submission
//   that creates a pending student + guardian record in the school's Pending Admissions queue.

import crypto from "node:crypto";
import { getSupabaseServerConfig } from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";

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

function generateAdmissionCode() {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString("hex").toUpperCase();
  return `ADM-${year}-${suffix}`;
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
    const [schoolRes, classesRes] = await Promise.all([
      fetch(`${svc.url}/rest/v1/schools?select=id,name&id=eq.${encodeURIComponent(schoolId)}&limit=1`, {
        headers: svc.headers,
      }),
      fetch(
        `${svc.url}/rest/v1/classes?select=id,name&school_id=eq.${encodeURIComponent(schoolId)}&order=name.asc`,
        { headers: svc.headers }
      ),
    ]);
    if (!schoolRes.ok) {
      return sendJson(res, 502, { error: "Unable to load school information." });
    }
    const schools = await schoolRes.json().catch(() => []);
    if (!Array.isArray(schools) || !schools[0]) {
      return sendJson(res, 404, { error: "School not found. Please check your admission link." });
    }
    const classes = classesRes.ok ? await classesRes.json().catch(() => []) : [];
    return sendJson(res, 200, {
      school: { id: schools[0].id, name: schools[0].name },
      classes: Array.isArray(classes) ? classes.map((c) => ({ id: c.id, name: c.name })) : [],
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
    return sendJson(res, 200, { reference: generateAdmissionCode(), status: "pending" });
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
    // Verify school + class ownership strictly on the server
    const [schoolRes, classRes] = await Promise.all([
      fetch(`${svc.url}/rest/v1/schools?select=id,name&id=eq.${encodeURIComponent(schoolId)}&limit=1`, {
        headers: svc.headers,
      }),
      fetch(
        `${svc.url}/rest/v1/classes?select=id,name&id=eq.${encodeURIComponent(classId)}&school_id=eq.${encodeURIComponent(schoolId)}&limit=1`,
        { headers: svc.headers }
      ),
    ]);
    const schools = schoolRes.ok ? await schoolRes.json().catch(() => []) : [];
    const classes = classRes.ok ? await classRes.json().catch(() => []) : [];
    if (!schools[0]) {
      return sendJson(res, 404, { error: "School not found." });
    }
    if (!classes[0]) {
      return sendJson(res, 400, { error: "Selected class does not belong to this school." });
    }

    const admissionCode = generateAdmissionCode();
    const studentPayload = {
      school_id: schoolId,
      class_id: classId,
      full_name: fullName,
      student_code: admissionCode,
      admission_status: "pending",
      active: false,
      ...(dateOfBirth ? { date_of_birth: dateOfBirth } : {}),
    };

    const stRes = await fetch(`${svc.url}/rest/v1/students`, {
      method: "POST",
      headers: { ...svc.headers, Prefer: "return=representation" },
      body: JSON.stringify(studentPayload),
    });
    if (!stRes.ok) {
      return sendJson(res, 502, { error: "Could not submit your application right now. Please try again." });
    }
    const insertedStudents = await stRes.json().catch(() => []);
    const createdStudent = Array.isArray(insertedStudents) ? insertedStudents[0] : null;
    if (!createdStudent?.id) {
      return sendJson(res, 502, { error: "Application could not be confirmed." });
    }

    // Insert guardian record (strictly without id or created_at)
    const guardianPayload = {
      school_id: schoolId,
      student_id: createdStudent.id,
      guardian_name: guardianName,
      guardian_phone: guardianPhone,
      guardian_email: guardianEmail || null,
    };
    await fetch(`${svc.url}/rest/v1/student_guardians`, {
      method: "POST",
      headers: svc.headers,
      body: JSON.stringify(guardianPayload),
    });

    return sendJson(res, 201, {
      reference: createdStudent.student_code || admissionCode,
      studentName: fullName,
      className: classes[0].name,
      schoolName: schools[0].name,
      status: "pending",
    });
  } catch {
    return sendJson(res, 502, { error: "Unable to process admission application right now." });
  }
}
