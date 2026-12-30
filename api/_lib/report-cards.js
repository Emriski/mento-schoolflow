// SchoolFlow Report Cards & Term Publishing API (/api/report-cards)
// Security & Tenant Isolation Model:
// - Verified Supabase JWT via authenticateSupabaseRequest(req) for Staff, Parent, and Student portals.
// - Strictly partitioned by auth.schoolId.
// - Staff (admin, head_teacher, teacher) read all report card metadata for their school.
// - Parents read ONLY published (is_published = true) report cards for their verified linked children.
// - Students read ONLY their own published (is_published = true) report cards.
// - Teachers can update teacher_comment & conduct_rating; only admin / head_teacher can update
//   principal_comment, next_term_begins, and publish/unpublish report cards.
// - Publishing a report card dispatches server-side notifications to the student and linked parents.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getMatchingServiceRoleKey,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { dispatchSchoolNotifications, normalizeNotificationEntityId } from "./notifications.js";
import { enforceRateLimit } from "./rate-limit.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fallbackReportCardsBySchool = new Map();

export function __resetFallbackReportCardsForTests() {
  fallbackReportCardsBySchool.clear();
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
  return { url, headers };
}

function isMissingReportCardsRelation(status, bodyText = "") {
  if (status === 404) return true;
  const text = String(bodyText || "").toLowerCase();
  return (
    text.includes("42p01") ||
    text.includes("pgrst205") ||
    (text.includes("student_report_cards") &&
      (text.includes("does not exist") || text.includes("schema cache") || text.includes("could not find")))
  );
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

function cardKey(studentId, academicYear, term) {
  return `${String(studentId)}::${String(academicYear)}::${String(term)}`;
}

function getFallbackMap(schoolId) {
  let map = fallbackReportCardsBySchool.get(schoolId);
  if (!map) {
    map = new Map();
    fallbackReportCardsBySchool.set(schoolId, map);
  }
  return map;
}

async function resolveStudentAndParentUserIds(req, schoolId, studentIds = []) {
  const cleanIds = [...new Set((studentIds || []).filter(Boolean).map(String))];
  if (!cleanIds.length) return [];
  const { url, headers } = buildRestHeaders(req, { useServiceRole: true });
  const inList = cleanIds.map((id) => encodeURIComponent(id)).join(",");
  const schoolFilter = `school_id=eq.${encodeURIComponent(schoolId)}`;

  const [guardiansOut, studentUsersOut] = await Promise.all([
    safeSelect(
      `${url}/rest/v1/student_guardians?select=guardian_user_id&${schoolFilter}&student_id=in.(${inList})&limit=200`,
      headers
    ),
    safeSelect(
      `${url}/rest/v1/student_user_links?select=user_id&${schoolFilter}&student_id=in.(${inList})&status=eq.active&limit=200`,
      headers
    ),
  ]);

  return [
    ...new Set([
      ...(guardiansOut.rows || []).map((r) => r.guardian_user_id).filter(Boolean),
      ...(studentUsersOut.rows || []).map((r) => r.user_id).filter(Boolean),
    ]),
  ];
}

export async function getPublishedReportCardsForStudentServer(req, schoolId, studentId) {
  if (!schoolId || !studentId) return [];
  const { url, headers } = buildRestHeaders(req, { useServiceRole: true });
  const out = await safeSelect(
    `${url}/rest/v1/student_report_cards?select=*&school_id=eq.${encodeURIComponent(
      schoolId
    )}&student_id=eq.${encodeURIComponent(studentId)}&is_published=eq.true&order=academic_year.desc,term.asc&limit=30`,
    headers
  );
  if (out.ok) return out.rows;
  if (isMissingReportCardsRelation(out.status, out.text)) {
    const map = getFallbackMap(schoolId);
    return [...map.values()].filter(
      (c) => String(c.student_id) === String(studentId) && c.is_published === true
    );
  }
  return [];
}

export async function handleReportCardsRequest(req, res) {
  let auth;
  try {
    auth = await authenticateSupabaseRequest(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, {
      error: err?.message || "Sign in is required to access report cards.",
    });
  }

  if (!auth?.userId || !auth?.schoolId) {
    return sendJson(res, 403, { error: "Active school membership is required." });
  }

  const portal = String(auth.portal || "").toLowerCase();
  const role = String(auth.role || "").toLowerCase();
  const isLeadership = portal === "staff" && (role === "admin" || role === "head_teacher");
  const isStaff = portal === "staff" && (isLeadership || role === "teacher");

  const { url, headers: userHeaders } = buildRestHeaders(req, { useServiceRole: false });
  const { headers: readHeaders } = buildRestHeaders(req, { useServiceRole: true });
  const schoolFilter = `school_id=eq.${encodeURIComponent(auth.schoolId)}`;

  // ── GET: Fetch report cards strictly scoped by role & publish status ──
  if (req.method === "GET") {
    let reqUrl;
    try {
      reqUrl = new URL(req.url || "/", "http://localhost");
    } catch {
      return sendJson(res, 400, { error: "Invalid request URL." });
    }
    const academicYear = String(reqUrl.searchParams.get("academic_year") || "").trim();
    const term = String(reqUrl.searchParams.get("term") || "").trim();
    const studentIdParam = String(reqUrl.searchParams.get("student_id") || "").trim();
    const classIdParam = String(reqUrl.searchParams.get("class_id") || "").trim();

    let allowedStudentIds = null;
    if (portal === "student" || role === "student") {
      allowedStudentIds = auth.studentId ? [auth.studentId] : [];
    } else if (portal === "parent" || role === "parent") {
      const linksOut = await safeSelect(
        `${url}/rest/v1/student_guardians?select=student_id&guardian_user_id=eq.${encodeURIComponent(
          auth.userId
        )}&${schoolFilter}&limit=25`,
        readHeaders
      );
      allowedStudentIds = [...new Set(linksOut.rows.map((r) => r.student_id).filter(Boolean))];
    } else if (!isStaff) {
      return sendJson(res, 403, { error: "Only academic staff, linked parents, or students can access report cards." });
    }

    if (studentIdParam && !UUID_RE.test(studentIdParam)) {
      return sendJson(res, 400, { error: "Invalid student_id filter." });
    }
    if (classIdParam && !UUID_RE.test(classIdParam)) {
      return sendJson(res, 400, { error: "Invalid class_id filter." });
    }

    if (Array.isArray(allowedStudentIds) && !allowedStudentIds.length) {
      return sendJson(res, 200, { ok: true, storageMode: "supabase", reportCards: [] });
    }

    const filters = [schoolFilter];
    if (academicYear) filters.push(`academic_year=eq.${encodeURIComponent(academicYear)}`);
    if (term) filters.push(`term=eq.${encodeURIComponent(term)}`);
    if (!isStaff) {
      filters.push("is_published=eq.true");
      const targetIds =
        studentIdParam && allowedStudentIds.includes(studentIdParam)
          ? [studentIdParam]
          : allowedStudentIds;
      filters.push(`student_id=in.(${targetIds.map((id) => encodeURIComponent(id)).join(",")})`);
    } else {
      if (studentIdParam) filters.push(`student_id=eq.${encodeURIComponent(studentIdParam)}`);
      if (classIdParam) filters.push(`class_id=eq.${encodeURIComponent(classIdParam)}`);
    }

    const out = await safeSelect(
      `${url}/rest/v1/student_report_cards?select=*&${filters.join("&")}&order=academic_year.desc,term.asc&limit=500`,
      readHeaders
    );

    if (out.ok) {
      return sendJson(res, 200, {
        ok: true,
        storageMode: "supabase",
        canPublish: isLeadership,
        reportCards: out.rows,
      });
    }

    if (isMissingReportCardsRelation(out.status, out.text)) {
      let rows = [...getFallbackMap(auth.schoolId).values()];
      if (academicYear) rows = rows.filter((r) => r.academic_year === academicYear);
      if (term) rows = rows.filter((r) => r.term === term);
      if (!isStaff) {
        const set = new Set(allowedStudentIds || []);
        rows = rows.filter((r) => r.is_published === true && set.has(String(r.student_id)));
      } else {
        if (studentIdParam) rows = rows.filter((r) => String(r.student_id) === studentIdParam);
        if (classIdParam) rows = rows.filter((r) => String(r.class_id || "") === classIdParam);
      }
      return sendJson(res, 200, {
        ok: true,
        storageMode: "fallback",
        canPublish: isLeadership,
        reportCards: rows,
      });
    }

    return sendJson(res, 502, { error: "Could not load report card records." });
  }

  // ── POST / PATCH: Staff-only mutations ──
  if (!["POST", "PATCH"].includes(req.method)) {
    return sendJson(res, 405, { error: "Method not allowed on Report Cards API." });
  }
  if (!isStaff) {
    return sendJson(res, 403, { error: "Only authorized school staff can edit or publish report cards." });
  }

  try {
    enforceRateLimit({ bucket: "report-cards-write", key: `${auth.schoolId}:${auth.userId}`, limit: 60, windowMs: 60_000 });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, { error: err?.message || "Too many requests." });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || "Invalid JSON request body." });
  }

  const action = String(body?.action || "").trim().toLowerCase();

  // 1) Save individual report card remarks / publishing state
  if (action === "save_card" || action === "set_published") {
    const studentId = String(body?.student_id || "").trim();
    const academicYear = String(body?.academic_year || "").trim().slice(0, 20);
    const term = String(body?.term || "").trim().slice(0, 40);
    if (!UUID_RE.test(studentId) || !academicYear || !term) {
      return sendJson(res, 400, { error: "Valid student_id, academic_year, and term are required." });
    }

    if (action === "set_published" && !isLeadership) {
      return sendJson(res, 403, { error: "Only administrators or head teachers can publish or unpublish report cards." });
    }

    // Verify student belongs to caller's school
    const stuOut = await safeSelect(
      `${url}/rest/v1/students?select=id,class_id,full_name&${schoolFilter}&id=eq.${encodeURIComponent(studentId)}&limit=1`,
      readHeaders
    );
    const student = stuOut.rows[0];
    if (!student) {
      return sendJson(res, 404, { error: "Student not found in your school." });
    }

    const nowIso = new Date().toISOString();
    const record = {
      school_id: auth.schoolId,
      student_id: studentId,
      class_id: student.class_id || null,
      academic_year: academicYear,
      term,
      updated_by: auth.userId,
      updated_at: nowIso,
    };

    if (body?.teacher_comment !== undefined) {
      record.teacher_comment = String(body.teacher_comment || "").trim().slice(0, 500);
    }
    if (body?.conduct_rating !== undefined) {
      record.conduct_rating = String(body.conduct_rating || "").trim().slice(0, 60);
    }
    if (isLeadership) {
      if (body?.principal_comment !== undefined) {
        record.principal_comment = String(body.principal_comment || "").trim().slice(0, 500);
      }
      if (body?.next_term_begins !== undefined) {
        const dt = String(body.next_term_begins || "").trim();
        record.next_term_begins = /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : null;
      }
      if (body?.is_published !== undefined) {
        record.is_published = Boolean(body.is_published);
        record.published_at = record.is_published ? nowIso : null;
        record.published_by = record.is_published ? auth.userId : null;
      }
    }

    const upsertRes = await fetch(
      `${url}/rest/v1/student_report_cards?on_conflict=school_id,student_id,academic_year,term`,
      {
        method: "POST",
        headers: { ...userHeaders, Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify(record),
      }
    ).catch(() => null);

    let saved = null;
    let storageMode = "supabase";
    if (upsertRes?.ok) {
      const rows = await upsertRes.json().catch(() => []);
      saved = rows?.[0] || record;
    } else {
      const errText = upsertRes ? await upsertRes.text().catch(() => "") : "network_error";
      if (!upsertRes || isMissingReportCardsRelation(upsertRes.status, errText)) {
        storageMode = "fallback";
        const map = getFallbackMap(auth.schoolId);
        const key = cardKey(studentId, academicYear, term);
        const prev = map.get(key) || {
          id: crypto.randomUUID(),
          teacher_comment: "",
          principal_comment: "",
          conduct_rating: "",
          next_term_begins: null,
          is_published: false,
          created_at: nowIso,
        };
        saved = { ...prev, ...record };
        map.set(key, saved);
      } else {
        return sendJson(res, 400, { error: "Could not save report card record." });
      }
    }

    // Notify student & parents when newly published
    if (isLeadership && body?.is_published === true) {
      const recipients = await resolveStudentAndParentUserIds(req, auth.schoolId, [studentId]);
      if (recipients.length) {
        await dispatchSchoolNotifications({
          req,
          schoolId: auth.schoolId,
          actorUserId: auth.userId,
          eventType: "exam_reminder",
          entityType: "student_report_card",
          entityId: normalizeNotificationEntityId(saved?.id || `${auth.schoolId}:${studentId}:${academicYear}:${term}`),
          title: `Report Card Published: ${term} (${academicYear})`,
          body: `${student.full_name || "Student"}'s ${term} report card is now available to view and print.`,
          priority: "high",
          actionTab: "results",
          audience: "explicit",
          recipientUserIds: recipients,
          metadata: { student_id: studentId, academic_year: academicYear, term },
        }).catch(() => {});
      }
    }

    return sendJson(res, 200, { ok: true, storageMode, reportCard: saved });
  }

  // 2) Bulk publish / unpublish report cards for a class or student list (admin / head_teacher only)
  if (action === "bulk_publish") {
    if (!isLeadership) {
      return sendJson(res, 403, { error: "Only administrators or head teachers can bulk publish report cards." });
    }
    const academicYear = String(body?.academic_year || "").trim().slice(0, 20);
    const term = String(body?.term || "").trim().slice(0, 40);
    const classId = String(body?.class_id || "").trim();
    const publish = body?.is_published !== false;
    const nextTermBegins = /^\d{4}-\d{2}-\d{2}$/.test(String(body?.next_term_begins || "").trim())
      ? String(body.next_term_begins).trim()
      : null;

    if (!academicYear || !term) {
      return sendJson(res, 400, { error: "academic_year and term are required." });
    }
    if (classId && !UUID_RE.test(classId)) {
      return sendJson(res, 400, { error: "Invalid class_id." });
    }

    const stuFilter = classId
      ? `${schoolFilter}&class_id=eq.${encodeURIComponent(classId)}&active=eq.true`
      : `${schoolFilter}&active=eq.true`;
    const stuOut = await safeSelect(
      `${url}/rest/v1/students?select=id,class_id,full_name&${stuFilter}&limit=500`,
      readHeaders
    );
    const students = stuOut.rows || [];
    if (!students.length) {
      return sendJson(res, 404, { error: "No active students found for the selected scope." });
    }

    const nowIso = new Date().toISOString();
    const rows = students.map((s) => ({
      school_id: auth.schoolId,
      student_id: s.id,
      class_id: s.class_id || null,
      academic_year: academicYear,
      term,
      ...(nextTermBegins ? { next_term_begins: nextTermBegins } : {}),
      is_published: publish,
      published_at: publish ? nowIso : null,
      published_by: publish ? auth.userId : null,
      updated_by: auth.userId,
      updated_at: nowIso,
    }));

    const upsertRes = await fetch(
      `${url}/rest/v1/student_report_cards?on_conflict=school_id,student_id,academic_year,term`,
      {
        method: "POST",
        headers: { ...userHeaders, Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify(rows),
      }
    ).catch(() => null);

    let storageMode = "supabase";
    let savedRows = [];
    if (upsertRes?.ok) {
      savedRows = await upsertRes.json().catch(() => []);
    } else {
      const errText = upsertRes ? await upsertRes.text().catch(() => "") : "network_error";
      if (!upsertRes || isMissingReportCardsRelation(upsertRes.status, errText)) {
        storageMode = "fallback";
        const map = getFallbackMap(auth.schoolId);
        savedRows = rows.map((r) => {
          const key = cardKey(r.student_id, academicYear, term);
          const prev = map.get(key) || {
            id: crypto.randomUUID(),
            teacher_comment: "",
            principal_comment: "",
            conduct_rating: "",
            created_at: nowIso,
          };
          const merged = { ...prev, ...r };
          map.set(key, merged);
          return merged;
        });
      } else {
        return sendJson(res, 400, { error: "Could not bulk update report card publishing status." });
      }
    }

    if (publish) {
      const recipients = await resolveStudentAndParentUserIds(
        req,
        auth.schoolId,
        students.map((s) => s.id)
      );
      if (recipients.length) {
        await dispatchSchoolNotifications({
          req,
          schoolId: auth.schoolId,
          actorUserId: auth.userId,
          eventType: "exam_reminder",
          entityType: "student_report_card",
          entityId: normalizeNotificationEntityId(`bulk:${auth.schoolId}:${classId || "school"}:${academicYear}:${term}`),
          title: `${term} Report Cards Published`,
          body: `${term} (${academicYear}) official report cards have been published and are ready to view.`,
          priority: "high",
          actionTab: "results",
          audience: "explicit",
          recipientUserIds: recipients,
          metadata: { class_id: classId || null, academic_year: academicYear, term },
        }).catch(() => {});
      }
    }

    return sendJson(res, 200, {
      ok: true,
      storageMode,
      count: savedRows.length,
      is_published: publish,
      reportCards: savedRows,
    });
  }

  // 3) Bulk save class report card remarks & conduct ratings in one round-trip (zero N+1 queries)
  if (action === "bulk_save_cards") {
    const academicYear = String(body?.academic_year || "").trim().slice(0, 20);
    const term = String(body?.term || "").trim().slice(0, 40);
    const classId = String(body?.class_id || "").trim();
    const rawCards = Array.isArray(body?.cards) ? body.cards : [];

    if (!academicYear || !term) {
      return sendJson(res, 400, { error: "academic_year and term are required." });
    }
    if (classId && !UUID_RE.test(classId)) {
      return sendJson(res, 400, { error: "Invalid class_id." });
    }
    if (!rawCards.length) {
      return sendJson(res, 400, { error: "At least one student report card entry is required." });
    }
    if (rawCards.length > 200) {
      return sendJson(res, 400, { error: "A maximum of 200 student report cards can be saved per batch." });
    }

    const dedupedByStudent = new Map();
    for (const item of rawCards) {
      const sid = String(item?.student_id || "").trim();
      if (!UUID_RE.test(sid)) {
        return sendJson(res, 400, { error: "Every entry must include a valid student_id." });
      }
      dedupedByStudent.set(sid, item);
    }

    const requestedIds = [...dedupedByStudent.keys()];
    const inList = requestedIds.map((id) => encodeURIComponent(id)).join(",");
    const stuQuery = `${url}/rest/v1/students?select=id,class_id,full_name&${schoolFilter}&id=in.(${inList})${
      classId ? `&class_id=eq.${encodeURIComponent(classId)}` : ""
    }&limit=250`;
    const stuOut = await safeSelect(stuQuery, readHeaders);
    const validStudents = new Map((stuOut.rows || []).map((s) => [s.id, s]));

    if (validStudents.size !== requestedIds.length) {
      return sendJson(res, 403, {
        error: "One or more selected students do not belong to your school or selected class.",
      });
    }

    const nowIso = new Date().toISOString();
    const rows = requestedIds.map((sid) => {
      const item = dedupedByStudent.get(sid);
      const stu = validStudents.get(sid);
      const record = {
        school_id: auth.schoolId,
        student_id: sid,
        class_id: stu.class_id || classId || null,
        academic_year: academicYear,
        term,
        updated_by: auth.userId,
        updated_at: nowIso,
      };
      if (item?.teacher_comment !== undefined) {
        record.teacher_comment = String(item.teacher_comment || "").trim().slice(0, 500);
      }
      if (item?.conduct_rating !== undefined) {
        record.conduct_rating = String(item.conduct_rating || "").trim().slice(0, 60);
      }
      if (isLeadership) {
        if (item?.principal_comment !== undefined) {
          record.principal_comment = String(item.principal_comment || "").trim().slice(0, 500);
        }
        if (item?.next_term_begins !== undefined) {
          const dt = String(item.next_term_begins || "").trim();
          record.next_term_begins = /^\d{4}-\d{2}-\d{2}$/.test(dt) ? dt : null;
        }
      }
      return record;
    });

    const upsertRes = await fetch(
      `${url}/rest/v1/student_report_cards?on_conflict=school_id,student_id,academic_year,term`,
      {
        method: "POST",
        headers: { ...userHeaders, Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify(rows),
      }
    ).catch(() => null);

    let storageMode = "supabase";
    let savedRows = [];
    if (upsertRes?.ok) {
      savedRows = await upsertRes.json().catch(() => []);
    } else {
      const errText = upsertRes ? await upsertRes.text().catch(() => "") : "network_error";
      if (!upsertRes || isMissingReportCardsRelation(upsertRes.status, errText)) {
        storageMode = "fallback";
        const map = getFallbackMap(auth.schoolId);
        savedRows = rows.map((r) => {
          const key = cardKey(r.student_id, academicYear, term);
          const prev = map.get(key) || {
            id: crypto.randomUUID(),
            teacher_comment: "",
            principal_comment: "",
            conduct_rating: "",
            next_term_begins: null,
            is_published: false,
            created_at: nowIso,
          };
          const merged = { ...prev, ...r };
          map.set(key, merged);
          return merged;
        });
      } else {
        return sendJson(res, 400, { error: "Could not bulk save report card remarks." });
      }
    }

    return sendJson(res, 200, {
      ok: true,
      storageMode,
      count: savedRows.length,
      reportCards: savedRows,
    });
  }

  return sendJson(res, 400, { error: "Unsupported Report Cards action." });
}
