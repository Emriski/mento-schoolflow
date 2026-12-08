// Lightweight Weekly Class Timetable & Homework Board API (Zero-Cost)
// - Staff (admin, head_teacher, teacher) manage Mon-Fri timetables and class homework.
// - Parents (100% free) read their linked children's class timetables and homework deadlines.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_DAYS = new Set(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]);

const fallbackTimetablesBySchool = new Map();
const fallbackHomeworkBySchool = new Map();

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

async function resolveParentClassIds(req, auth) {
  if (auth.portal !== "parent") return null;
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const guardRes = await fetch(
    `${url}/rest/v1/student_guardians?select=student_id&school_id=eq.${encodeURIComponent(auth.schoolId)}&guardian_user_id=eq.${encodeURIComponent(auth.userId)}`,
    { headers }
  );
  if (!guardRes.ok) return [];
  const gRows = await guardRes.json().catch(() => []);
  const studentIds = [...new Set((Array.isArray(gRows) ? gRows : []).map((g) => g.student_id).filter(Boolean))];
  if (!studentIds.length) return [];
  const stRes = await fetch(
    `${url}/rest/v1/students?select=id,class_id&id=in.(${studentIds.map(encodeURIComponent).join(",")})&school_id=eq.${encodeURIComponent(auth.schoolId)}&active=eq.true`,
    { headers }
  );
  if (!stRes.ok) return [];
  const stRows = await stRes.json().catch(() => []);
  return [...new Set((Array.isArray(stRows) ? stRows : []).map((s) => s.class_id).filter(Boolean))];
}

export async function handleAcademicsBoardRequest(req, res) {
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
    return sendJson(res, 403, { error: "No linked school account found." });
  }

  const actor = {
    type: auth.portal === "parent" ? "parent" : "staff",
    role: auth.role,
    schoolId: auth.schoolId,
    fullName: auth.fullName || auth.email || "Staff",
    allowedClassIds: auth.portal === "parent" ? await resolveParentClassIds(req, auth) : null,
  };

  const { url, headers } = buildHeaders(req, { useServiceRole: true });

  if (req.method === "GET") {
    let classId = "";
    try {
      const parsed = new URL(req.url || "/", "http://localhost");
      classId = String(parsed.searchParams.get("classId") || "").trim();
    } catch {
      classId = "";
    }
    if (classId && !UUID_RE.test(classId)) {
      return sendJson(res, 400, { error: "Invalid class ID." });
    }

    if (actor.type === "parent" && (!actor.allowedClassIds || !actor.allowedClassIds.length)) {
      return sendJson(res, 200, { timetables: [], homework: [], storage: "empty" });
    }

    const filterParts = [`school_id=eq.${encodeURIComponent(actor.schoolId)}`];
    if (actor.type === "parent") {
      filterParts.push(`class_id=in.(${actor.allowedClassIds.map(encodeURIComponent).join(",")})`);
    } else if (classId) {
      filterParts.push(`class_id=eq.${encodeURIComponent(classId)}`);
    }
    const q = filterParts.join("&");

    try {
      const [ttRes, hwRes] = await Promise.all([
        fetch(`${url}/rest/v1/class_timetables?select=*&${q}&order=start_time.asc&limit=300`, { headers }),
        fetch(`${url}/rest/v1/class_homework?select=*&${q}&order=due_date.asc,created_at.desc&limit=200`, {
          headers,
        }),
      ]);
      if (ttRes.ok && hwRes.ok) {
        const [timetables, homework] = await Promise.all([
          ttRes.json().catch(() => []),
          hwRes.json().catch(() => []),
        ]);
        return sendJson(res, 200, {
          timetables: Array.isArray(timetables) ? timetables : [],
          homework: Array.isArray(homework) ? homework : [],
          storage: "supabase",
        });
      }
      const err1 = !ttRes.ok ? await ttRes.text().catch(() => "") : "";
      const err2 = !hwRes.ok ? await hwRes.text().catch(() => "") : "";
      if (!isMissingTableError(ttRes.status, err1) && !isMissingTableError(hwRes.status, err2)) {
        return sendJson(res, 502, { error: "Could not load timetable and homework records." });
      }
    } catch {
      // Fallback below
    }

    const filterFallback = (arr) =>
      arr.filter((item) => {
        if (actor.type === "parent") return actor.allowedClassIds.includes(item.class_id);
        if (classId) return item.class_id === classId;
        return true;
      });
    return sendJson(res, 200, {
      timetables: filterFallback(fallbackTimetablesBySchool.get(actor.schoolId) || []),
      homework: filterFallback(fallbackHomeworkBySchool.get(actor.schoolId) || []),
      storage: "preview_fallback",
    });
  }

  // POST mutations — Staff only
  if (actor.type !== "staff" || !["admin", "head_teacher", "teacher"].includes(actor.role)) {
    return sendJson(res, 403, { error: "Only school staff can manage class timetables and homework." });
  }

  const ip = getClientIp(req);
  try {
    enforceRateLimit({
      bucket: "academics",
      key: `${auth.userId}:${ip}`,
      limit: 60,
      windowMs: 60 * 60 * 1000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many updates. Please wait a moment.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 16 * 1024);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, { error: err?.message || "Invalid JSON payload." });
  }

  const action = String(body?.action || "").trim().toLowerCase();

  // Verify class belongs to school (and teacher owns it if teacher)
  async function assertClassAccess(classId) {
    if (!UUID_RE.test(classId)) return { ok: false, status: 400, error: "Choose a valid class." };
    const clsRes = await fetch(
      `${url}/rest/v1/classes?select=id,school_id,teacher_id&id=eq.${encodeURIComponent(classId)}&school_id=eq.${encodeURIComponent(actor.schoolId)}&limit=1`,
      { headers }
    );
    const rows = clsRes.ok ? await clsRes.json().catch(() => []) : [];
    if (!rows[0]) return { ok: false, status: 404, error: "Class not found in your school." };
    if (actor.role === "teacher" && rows[0].teacher_id !== auth.userId) {
      return { ok: false, status: 403, error: "Teachers can only edit their assigned class." };
    }
    return { ok: true };
  }

  if (action === "add_timetable") {
    const classId = String(body?.classId || "").trim();
    const dayOfWeek = String(body?.dayOfWeek || "").trim();
    const startTime = String(body?.startTime || "").trim().slice(0, 10);
    const endTime = String(body?.endTime || "").trim().slice(0, 10);
    const subject = String(body?.subject || "").trim().slice(0, 100);
    const teacherName = String(body?.teacherName || actor.fullName || "").trim().slice(0, 120);

    const check = await assertClassAccess(classId);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });
    if (!VALID_DAYS.has(dayOfWeek)) {
      return sendJson(res, 400, { error: "Day of week must be Monday through Friday." });
    }
    if (!startTime || !endTime || !subject) {
      return sendJson(res, 400, { error: "Start time, end time, and subject are required." });
    }

    const row = {
      id: crypto.randomUUID(),
      school_id: actor.schoolId,
      class_id: classId,
      day_of_week: dayOfWeek,
      start_time: startTime,
      end_time: endTime,
      subject,
      teacher_name: teacherName || null,
      created_by: auth.userId,
      created_at: new Date().toISOString(),
    };

    try {
      const dbRes = await fetch(`${url}/rest/v1/class_timetables`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(row),
      });
      if (dbRes.ok) {
        const inserted = await dbRes.json().catch(() => [row]);
        return sendJson(res, 201, { item: inserted[0] || row, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!isMissingTableError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not save timetable period." });
      }
    } catch {
      // Fallback below
    }

    const list = fallbackTimetablesBySchool.get(actor.schoolId) || [];
    list.push(row);
    fallbackTimetablesBySchool.set(actor.schoolId, list);
    return sendJson(res, 201, { item: row, storage: "preview_fallback" });
  }

  if (action === "delete_timetable") {
    const id = String(body?.id || "").trim();
    if (!UUID_RE.test(id)) return sendJson(res, 400, { error: "Invalid timetable period ID." });
    try {
      const findRes = await fetch(
        `${url}/rest/v1/class_timetables?select=id,class_id&id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(actor.schoolId)}&limit=1`,
        { headers }
      );
      if (findRes.ok) {
        const existingRows = await findRes.json().catch(() => []);
        if (!Array.isArray(existingRows) || !existingRows[0]) {
          return sendJson(res, 404, { error: "Timetable period not found in your school." });
        }
        const check = await assertClassAccess(existingRows[0].class_id);
        if (!check.ok) return sendJson(res, check.status, { error: check.error });

        const dbRes = await fetch(
          `${url}/rest/v1/class_timetables?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(actor.schoolId)}`,
          { method: "DELETE", headers }
        );
        if (dbRes.ok) return sendJson(res, 200, { deleted: true, storage: "supabase" });
        const errText = await dbRes.text().catch(() => "");
        if (!isMissingTableError(dbRes.status, errText)) {
          return sendJson(res, 502, { error: "Could not delete timetable period." });
        }
      } else {
        const errText = await findRes.text().catch(() => "");
        if (!isMissingTableError(findRes.status, errText)) {
          return sendJson(res, 502, { error: "Could not verify timetable period ownership." });
        }
      }
    } catch {
      // Fallback
    }
    const current = fallbackTimetablesBySchool.get(actor.schoolId) || [];
    const target = current.find((x) => x.id === id);
    if (!target) return sendJson(res, 404, { error: "Timetable period not found." });
    const check = await assertClassAccess(target.class_id);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });
    fallbackTimetablesBySchool.set(actor.schoolId, current.filter((x) => x.id !== id));
    return sendJson(res, 200, { deleted: true, storage: "preview_fallback" });
  }

  if (action === "add_homework") {
    const classId = String(body?.classId || "").trim();
    const subject = String(body?.subject || "").trim().slice(0, 100);
    const title = String(body?.title || "").trim().slice(0, 160);
    const instructions = String(body?.instructions || "").trim().slice(0, 800);
    const dueDate = String(body?.dueDate || "").trim();

    const check = await assertClassAccess(classId);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });
    if (!subject || !title) {
      return sendJson(res, 400, { error: "Subject and homework title are required." });
    }
    if (!ISO_DATE_RE.test(dueDate)) {
      return sendJson(res, 400, { error: "Choose a valid due date (YYYY-MM-DD)." });
    }

    const row = {
      id: crypto.randomUUID(),
      school_id: actor.schoolId,
      class_id: classId,
      subject,
      title,
      instructions: instructions || null,
      due_date: dueDate,
      posted_by: auth.userId,
      posted_by_name: actor.fullName || null,
      created_at: new Date().toISOString(),
    };

    try {
      const dbRes = await fetch(`${url}/rest/v1/class_homework`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(row),
      });
      if (dbRes.ok) {
        const inserted = await dbRes.json().catch(() => [row]);
        return sendJson(res, 201, { item: inserted[0] || row, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!isMissingTableError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not post homework assignment." });
      }
    } catch {
      // Fallback
    }

    const list = fallbackHomeworkBySchool.get(actor.schoolId) || [];
    list.unshift(row);
    fallbackHomeworkBySchool.set(actor.schoolId, list);
    return sendJson(res, 201, { item: row, storage: "preview_fallback" });
  }

  if (action === "delete_homework") {
    const id = String(body?.id || "").trim();
    if (!UUID_RE.test(id)) return sendJson(res, 400, { error: "Invalid homework ID." });
    try {
      const findRes = await fetch(
        `${url}/rest/v1/class_homework?select=id,class_id&id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(actor.schoolId)}&limit=1`,
        { headers }
      );
      if (findRes.ok) {
        const existingRows = await findRes.json().catch(() => []);
        if (!Array.isArray(existingRows) || !existingRows[0]) {
          return sendJson(res, 404, { error: "Homework assignment not found in your school." });
        }
        const check = await assertClassAccess(existingRows[0].class_id);
        if (!check.ok) return sendJson(res, check.status, { error: check.error });

        const dbRes = await fetch(
          `${url}/rest/v1/class_homework?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(actor.schoolId)}`,
          { method: "DELETE", headers }
        );
        if (dbRes.ok) return sendJson(res, 200, { deleted: true, storage: "supabase" });
        const errText = await dbRes.text().catch(() => "");
        if (!isMissingTableError(dbRes.status, errText)) {
          return sendJson(res, 502, { error: "Could not delete homework assignment." });
        }
      } else {
        const errText = await findRes.text().catch(() => "");
        if (!isMissingTableError(findRes.status, errText)) {
          return sendJson(res, 502, { error: "Could not verify homework ownership." });
        }
      }
    } catch {
      // Fallback
    }
    const current = fallbackHomeworkBySchool.get(actor.schoolId) || [];
    const target = current.find((x) => x.id === id);
    if (!target) return sendJson(res, 404, { error: "Homework assignment not found." });
    const check = await assertClassAccess(target.class_id);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });
    fallbackHomeworkBySchool.set(actor.schoolId, current.filter((x) => x.id !== id));
    return sendJson(res, 200, { deleted: true, storage: "preview_fallback" });
  }

  return sendJson(res, 400, { error: "Unsupported academics board action." });
}
