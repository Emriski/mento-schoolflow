// Unified Academics API: Subjects, Teacher Assignments, Timetables (with conflict checks),
// Homework & Student Submissions, Grade Weightings, and School Grading Scales (Zero-Cost)
// - Staff (admin, head_teacher, teacher) manage class academics within strict RBAC boundaries.
// - Parents (100% free) read their linked children's timetables, homework, submission status,
//   class grade weightings, and school grading scale.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";
import {
  DEFAULT_GRADE_WEIGHTING,
  validateGradeWeighting,
} from "../../src/grade-weightings.js";
import {
  NIGERIAN_PRIMARY_SUBJECTS,
  NIGERIAN_SECONDARY_SUBJECTS,
  SUBJECT_CATEGORIES,
  detectTimetableConflicts,
  normalizeHomeworkStatus,
} from "../../src/academics-utils.js";
import {
  DEFAULT_GRADING_SCALE,
  validateGradingScale,
} from "../../src/grading-scales.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_DAYS = new Set(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]);

// In-memory fallbacks strictly used when additive SQL migrations are not yet applied in Staging
const fallbackTimetablesBySchool = new Map();
const fallbackHomeworkBySchool = new Map();
const fallbackWeightingsBySchool = new Map(); // schoolId -> Map<classId, row>
const fallbackSubjectsBySchool = new Map(); // schoolId -> array
const fallbackAssignmentsBySchool = new Map(); // schoolId -> array
const fallbackSubmissionsBySchool = new Map(); // schoolId -> Map<`${hwId}:${studentId}`, row>
const fallbackGradingScaleBySchool = new Map(); // schoolId -> row

function getServiceRoleKey() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
}

function isMissingTableOrColumnError(status, text) {
  if (status === 404) return true;
  const s = String(text || "");
  return (
    s.includes("PGRST205") ||
    s.includes("PGRST204") ||
    s.includes("42P01") ||
    s.includes("42703") ||
    s.includes("Could not find the table") ||
    s.includes("Could not find the")
  );
}

function isRlsOrPermissionError(status, text) {
  if (status === 401 || status === 403) return true;
  const s = String(text || "");
  return (
    s.includes("42501") ||
    /row-level security/i.test(s) ||
    /permission denied/i.test(s)
  );
}

function shouldFallbackFromDbError(status, text) {
  return isMissingTableOrColumnError(status, text) || isRlsOrPermissionError(status, text);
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

function getFallbackMap(rootMap, schoolId) {
  let map = rootMap.get(schoolId);
  if (!map) {
    map = new Map();
    rootMap.set(schoolId, map);
  }
  return map;
}

function mergeById(primaryRows, fallbackRows) {
  const seen = new Set();
  const out = [];
  for (const r of primaryRows || []) {
    if (!r?.id || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  for (const r of fallbackRows || []) {
    if (!r?.id || seen.has(r.id)) continue;
    seen.add(r.id);
    out.push(r);
  }
  return out;
}

function mergeWeightingsByClass(primaryRows, fallbackMap) {
  const byClass = new Map();
  for (const r of primaryRows || []) {
    if (r?.class_id) byClass.set(r.class_id, r);
  }
  if (fallbackMap) {
    for (const [cid, row] of fallbackMap.entries()) {
      if (!byClass.has(cid)) byClass.set(cid, row);
    }
  }
  return [...byClass.values()];
}

function mergeSubmissions(primaryRows, fallbackMap) {
  const byKey = new Map();
  for (const r of primaryRows || []) {
    if (r?.homework_id && r?.student_id) {
      byKey.set(`${r.homework_id}:${r.student_id}`, r);
    }
  }
  if (fallbackMap) {
    for (const [k, row] of fallbackMap.entries()) {
      if (!byKey.has(k)) byKey.set(k, row);
    }
  }
  return [...byKey.values()];
}

async function resolveParentContext(req, auth) {
  if (auth.portal !== "parent") return { classIds: null, studentIds: null };
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const guardRes = await fetch(
    `${url}/rest/v1/student_guardians?select=student_id&school_id=eq.${encodeURIComponent(auth.schoolId)}&guardian_user_id=eq.${encodeURIComponent(auth.userId)}`,
    { headers }
  ).catch(() => null);
  if (!guardRes?.ok) return { classIds: [], studentIds: [] };
  const gRows = await guardRes.json().catch(() => []);
  const studentIds = [
    ...new Set((Array.isArray(gRows) ? gRows : []).map((g) => g.student_id).filter(Boolean)),
  ];
  if (!studentIds.length) return { classIds: [], studentIds: [] };
  const stRes = await fetch(
    `${url}/rest/v1/students?select=id,class_id&id=in.(${studentIds.map(encodeURIComponent).join(",")})&school_id=eq.${encodeURIComponent(auth.schoolId)}&active=eq.true`,
    { headers }
  ).catch(() => null);
  if (!stRes?.ok) return { classIds: [], studentIds };
  const stRows = await stRes.json().catch(() => []);
  const classIds = [
    ...new Set((Array.isArray(stRows) ? stRows : []).map((s) => s.class_id).filter(Boolean)),
  ];
  return { classIds, studentIds };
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

  const parentCtx = await resolveParentContext(req, auth);
  const actor = {
    type: auth.portal === "parent" ? "parent" : "staff",
    role: auth.role,
    schoolId: auth.schoolId,
    fullName: auth.fullName || auth.email || "Staff",
    allowedClassIds: parentCtx.classIds,
    allowedStudentIds: parentCtx.studentIds,
  };

  const { url, headers } = buildHeaders(req, { useServiceRole: true });

  async function fetchAllSchoolTimetables() {
    const fb = fallbackTimetablesBySchool.get(actor.schoolId) || [];
    try {
      const r = await fetch(
        `${url}/rest/v1/class_timetables?select=*&school_id=eq.${encodeURIComponent(actor.schoolId)}&order=start_time.asc&limit=500`,
        { headers }
      );
      if (r.ok) {
        const dbRows = await r.json().catch(() => []);
        return mergeById(Array.isArray(dbRows) ? dbRows : [], fb);
      }
    } catch {
      // ignore
    }
    return fb;
  }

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

    if (actor.type === "staff" && classId) {
      const access = await assertClassAccess(classId);
      if (!access.ok) return sendJson(res, access.status, { error: access.error });
    }

    let teacherClassIds = [];
    if (actor.type === "staff" && actor.role === "teacher") {
      const [homeroomRes, subjectRes] = await Promise.all([
        fetch(
          `${url}/rest/v1/classes?select=id&school_id=eq.${encodeURIComponent(actor.schoolId)}&teacher_id=eq.${encodeURIComponent(auth.userId)}&limit=500`,
          { headers }
        ).catch(() => null),
        fetch(
          `${url}/rest/v1/class_subject_assignments?select=class_id&school_id=eq.${encodeURIComponent(actor.schoolId)}&teacher_id=eq.${encodeURIComponent(auth.userId)}&limit=1000`,
          { headers }
        ).catch(() => null),
      ]);
      const homeroomRows = homeroomRes?.ok ? await homeroomRes.json().catch(() => []) : [];
      const subjectRows = subjectRes?.ok ? await subjectRes.json().catch(() => []) : [];
      const fallbackAssignments = fallbackAssignmentsBySchool.get(actor.schoolId) || [];
      teacherClassIds = [...new Set([
        ...(Array.isArray(homeroomRows) ? homeroomRows.map((row) => row.id) : []),
        ...(Array.isArray(subjectRows) ? subjectRows.map((row) => row.class_id) : []),
        ...fallbackAssignments.filter((row) => row.teacher_id === auth.userId).map((row) => row.class_id),
      ].filter(Boolean))];
      if (classId && !teacherClassIds.includes(classId)) teacherClassIds.push(classId);
    }

    if (actor.type === "parent" && (!actor.allowedClassIds || !actor.allowedClassIds.length)) {
      return sendJson(res, 200, {
        timetables: [],
        allTimetables: [],
        homework: [],
        homeworkSubmissions: [],
        weightings: [],
        subjects: [],
        subjectAssignments: [],
        gradingScale: null,
        storage: "empty",
        weightingsStorage: "empty",
      });
    }

    const schoolFilter = `school_id=eq.${encodeURIComponent(actor.schoolId)}`;
    const filterParts = [schoolFilter];
    if (actor.type === "parent") {
      filterParts.push(`class_id=in.(${actor.allowedClassIds.map(encodeURIComponent).join(",")})`);
    } else if (classId) {
      filterParts.push(`class_id=eq.${encodeURIComponent(classId)}`);
    } else if (actor.type === "staff" && actor.role === "teacher") {
      const allowed = teacherClassIds.length ? teacherClassIds : ["00000000-0000-0000-0000-000000000000"];
      filterParts.push(`class_id=in.(${allowed.map(encodeURIComponent).join(",")})`);
    }
    const q = filterParts.join("&");

    const weightingsFilter =
      actor.type === "parent"
        ? `${schoolFilter}&class_id=in.(${actor.allowedClassIds.map(encodeURIComponent).join(",")})`
        : actor.type === "staff" && actor.role === "teacher"
          ? `${schoolFilter}&class_id=in.(${(teacherClassIds.length ? teacherClassIds : ["00000000-0000-0000-0000-000000000000"]).map(encodeURIComponent).join(",")})`
          : schoolFilter;

    const submissionsFilter =
      actor.type === "parent"
        ? `${schoolFilter}&student_id=in.(${(actor.allowedStudentIds || []).map(encodeURIComponent).join(",")})`
        : schoolFilter;

    const filterFallbackByClass = (arr) =>
      arr.filter((item) => {
        if (actor.type === "parent") return actor.allowedClassIds.includes(item.class_id);
        if (actor.type === "staff" && actor.role === "teacher") return teacherClassIds.includes(item.class_id);
        if (classId) return item.class_id === classId;
        return true;
      });

    const [ttOut, allTtOut, hwOut, gwOut, subjOut, assignOut, subOut, scaleOut] = await Promise.all([
      fetch(`${url}/rest/v1/class_timetables?select=*&${q}&order=start_time.asc&limit=300`, {
        headers,
      }).catch(() => null),
      actor.type === "staff"
        ? fetch(
            `${url}/rest/v1/class_timetables?select=*&${actor.role === "teacher" ? `${schoolFilter}&class_id=in.(${(teacherClassIds.length ? teacherClassIds : ["00000000-0000-0000-0000-000000000000"]).map(encodeURIComponent).join(",")})` : schoolFilter}&order=start_time.asc&limit=500`,
            { headers }
          ).catch(() => null)
        : Promise.resolve(null),
      fetch(
        `${url}/rest/v1/class_homework?select=*&${q}&order=due_date.asc,created_at.desc&limit=200`,
        { headers }
      ).catch(() => null),
      fetch(
        `${url}/rest/v1/class_grade_weightings?select=*&${weightingsFilter}&order=updated_at.desc&limit=200`,
        { headers }
      ).catch(() => null),
      fetch(
        `${url}/rest/v1/school_subjects?select=*&${schoolFilter}&active=eq.true&order=name.asc&limit=200`,
        { headers }
      ).catch(() => null),
      fetch(
        `${url}/rest/v1/class_subject_assignments?select=*&${weightingsFilter}&order=created_at.asc&limit=400`,
        { headers }
      ).catch(() => null),
      actor.type === "parent" && !(actor.allowedStudentIds || []).length
        ? Promise.resolve(null)
        : fetch(
            `${url}/rest/v1/homework_submissions?select=*&${submissionsFilter}&order=updated_at.desc&limit=600`,
            { headers }
          ).catch(() => null),
      fetch(`${url}/rest/v1/school_grading_scales?select=*&${schoolFilter}&limit=1`, {
        headers,
      }).catch(() => null),
    ]);

    const fbTtAll = fallbackTimetablesBySchool.get(actor.schoolId) || [];
    const fbTt = filterFallbackByClass(fbTtAll);
    const fbHw = filterFallbackByClass(fallbackHomeworkBySchool.get(actor.schoolId) || []);
    const fbGwMap = getFallbackMap(fallbackWeightingsBySchool, actor.schoolId);
    const fbSubj = fallbackSubjectsBySchool.get(actor.schoolId) || [];
    const fbAssign = fallbackAssignmentsBySchool.get(actor.schoolId) || [];
    const fbSubsMap = getFallbackMap(fallbackSubmissionsBySchool, actor.schoolId);

    let timetables = [];
    let allTimetables = [];
    let homework = [];
    let storage = "supabase";

    if (ttOut?.ok && hwOut?.ok) {
      const [dbTt, dbHw] = await Promise.all([
        ttOut.json().catch(() => []),
        hwOut.json().catch(() => []),
      ]);
      timetables = mergeById(Array.isArray(dbTt) ? dbTt : [], fbTt);
      homework = mergeById(Array.isArray(dbHw) ? dbHw : [], fbHw);
    } else {
      const err1 = ttOut && !ttOut.ok ? await ttOut.text().catch(() => "") : "";
      const err2 = hwOut && !hwOut.ok ? await hwOut.text().catch(() => "") : "";
      const ttOkOrFb = !ttOut || ttOut.ok || shouldFallbackFromDbError(ttOut.status, err1);
      const hwOkOrFb = !hwOut || hwOut.ok || shouldFallbackFromDbError(hwOut.status, err2);
      if (!ttOkOrFb && !hwOkOrFb) {
        return sendJson(res, 502, { error: "Could not load timetable and homework records." });
      }
      timetables = fbTt;
      homework = fbHw;
      storage = "preview_fallback";
    }

    if (actor.type === "staff") {
      if (allTtOut?.ok) {
        const dbAllTt = await allTtOut.json().catch(() => []);
        allTimetables = mergeById(Array.isArray(dbAllTt) ? dbAllTt : [], fbTtAll);
      } else {
        allTimetables = fbTtAll;
      }
    }

    const filterByParentClasses = (arr) => {
      if (actor.type === "parent") return arr.filter((x) => actor.allowedClassIds.includes(x.class_id));
      if (actor.type === "staff" && actor.role === "teacher") return arr.filter((x) => teacherClassIds.includes(x.class_id));
      return arr;
    };

    let weightings = [];
    let weightingsStorage = "supabase";
    if (gwOut?.ok) {
      const dbGw = await gwOut.json().catch(() => []);
      weightings = filterByParentClasses(
        mergeWeightingsByClass(Array.isArray(dbGw) ? dbGw : [], fbGwMap)
      );
    } else {
      weightings = filterByParentClasses([...fbGwMap.values()]);
      weightingsStorage = "preview_fallback";
    }

    let subjects = [];
    if (subjOut?.ok) {
      const dbSubj = await subjOut.json().catch(() => []);
      subjects = mergeById(Array.isArray(dbSubj) ? dbSubj : [], fbSubj);
    } else {
      subjects = fbSubj;
    }

    let subjectAssignments = [];
    if (assignOut?.ok) {
      const dbAssign = await assignOut.json().catch(() => []);
      subjectAssignments = filterByParentClasses(
        mergeById(Array.isArray(dbAssign) ? dbAssign : [], fbAssign)
      );
    } else {
      subjectAssignments = filterByParentClasses(fbAssign);
    }

    let homeworkSubmissions = [];
    const filterSubsForActor = (arr) => {
      if (actor.type === "parent") {
        return arr.filter((s) => (actor.allowedStudentIds || []).includes(s.student_id));
      }
      const hwIds = new Set(homework.map((h) => h.id));
      return actor.type === "staff" && actor.role === "teacher"
        ? arr.filter((s) => hwIds.has(s.homework_id))
        : classId ? arr.filter((s) => hwIds.has(s.homework_id)) : arr;
    };
    if (subOut?.ok) {
      const dbSubs = await subOut.json().catch(() => []);
      homeworkSubmissions = filterSubsForActor(
        mergeSubmissions(Array.isArray(dbSubs) ? dbSubs : [], fbSubsMap)
      );
    } else {
      homeworkSubmissions = filterSubsForActor([...fbSubsMap.values()]);
    }

    let gradingScale = fallbackGradingScaleBySchool.get(actor.schoolId) || null;
    if (scaleOut?.ok) {
      const rows = await scaleOut.json().catch(() => []);
      if (Array.isArray(rows) && rows[0]) gradingScale = rows[0];
    }

    return sendJson(res, 200, {
      timetables,
      allTimetables,
      homework,
      homeworkSubmissions,
      weightings,
      subjects,
      subjectAssignments,
      gradingScale,
      storage,
      weightingsStorage,
    });
  }

  // POST mutations — Staff only
  if (actor.type !== "staff" || !["admin", "head_teacher", "teacher"].includes(actor.role)) {
    return sendJson(res, 403, {
      error: "Only school staff can manage academics records.",
    });
  }

  const ip = getClientIp(req);
  try {
    enforceRateLimit({
      bucket: "academics",
      key: `${auth.userId}:${ip}`,
      limit: 120,
      windowMs: 60 * 60 * 1000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many updates. Please wait a moment.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 32 * 1024);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, {
      error: err?.message || "Invalid JSON payload.",
    });
  }

  const action = String(body?.action || "").trim().toLowerCase();
  const isLeader = actor.role === "admin" || actor.role === "head_teacher";

  async function assertClassAccess(classId) {
    if (!UUID_RE.test(classId)) return { ok: false, status: 400, error: "Choose a valid class." };
    const clsRes = await fetch(
      `${url}/rest/v1/classes?select=id,school_id,teacher_id&id=eq.${encodeURIComponent(classId)}&school_id=eq.${encodeURIComponent(actor.schoolId)}&limit=1`,
      { headers }
    ).catch(() => null);
    const rows = clsRes?.ok ? await clsRes.json().catch(() => []) : [];
    if (!rows[0]) return { ok: false, status: 404, error: "Class not found in your school." };
    if (actor.role === "teacher" && rows[0].teacher_id !== auth.userId) {
      // Also allow subject teachers assigned to this class
      const fbAssign = fallbackAssignmentsBySchool.get(actor.schoolId) || [];
      const hasFallbackAssign = fbAssign.some(
        (a) => a.class_id === classId && a.teacher_id === auth.userId
      );
      if (hasFallbackAssign) return { ok: true };
      const assignRes = await fetch(
        `${url}/rest/v1/class_subject_assignments?select=id&school_id=eq.${encodeURIComponent(actor.schoolId)}&class_id=eq.${encodeURIComponent(classId)}&teacher_id=eq.${encodeURIComponent(auth.userId)}&limit=1`,
        { headers }
      ).catch(() => null);
      const assignRows = assignRes?.ok ? await assignRes.json().catch(() => []) : [];
      if (!Array.isArray(assignRows) || !assignRows[0]) {
        return {
          ok: false,
          status: 403,
          error: "Teachers can only edit their assigned class or subjects.",
        };
      }
    }
    return { ok: true };
  }

  // --- SUBJECT CATALOGUE & TEACHER ASSIGNMENTS (Admin / Head Teacher) ---
  if (action === "add_subject") {
    if (!isLeader) {
      return sendJson(res, 403, { error: "Only school administrators or head teachers can manage the subject catalogue." });
    }
    const name = String(body?.name || "").trim().slice(0, 100);
    const code = String(body?.code || "").trim().toUpperCase().slice(0, 20) || null;
    const rawCategory = String(body?.category || "Core").trim();
    const category = SUBJECT_CATEGORIES.includes(rawCategory) ? rawCategory : "Core";
    if (name.length < 2) return sendJson(res, 400, { error: "Enter a subject name (at least 2 characters)." });

    const existingFb = fallbackSubjectsBySchool.get(actor.schoolId) || [];
    if (existingFb.some((s) => s.name.toLowerCase() === name.toLowerCase())) {
      return sendJson(res, 409, { error: `"${name}" already exists in your subject catalogue.` });
    }

    const row = {
      id: crypto.randomUUID(),
      school_id: actor.schoolId,
      name,
      code,
      category,
      active: true,
      created_by: auth.userId,
      created_at: new Date().toISOString(),
    };

    try {
      const dbRes = await fetch(`${url}/rest/v1/school_subjects`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(row),
      });
      if (dbRes.ok) {
        const inserted = await dbRes.json().catch(() => [row]);
        return sendJson(res, 201, { subject: inserted[0] || row, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (dbRes.status === 409 || errText.includes("23505")) {
        return sendJson(res, 409, { error: `"${name}" already exists in your subject catalogue.` });
      }
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not add subject." });
      }
    } catch {
      // Fallback
    }

    existingFb.push(row);
    fallbackSubjectsBySchool.set(actor.schoolId, existingFb);
    return sendJson(res, 201, { subject: row, storage: "preview_fallback" });
  }

  if (action === "seed_subjects") {
    if (!isLeader) {
      return sendJson(res, 403, { error: "Only administrators or head teachers can seed school subjects." });
    }
    const preset = String(body?.preset || "secondary").trim().toLowerCase();
    const list = preset === "primary" ? NIGERIAN_PRIMARY_SUBJECTS : NIGERIAN_SECONDARY_SUBJECTS;
    const now = new Date().toISOString();
    const existingFb = fallbackSubjectsBySchool.get(actor.schoolId) || [];
    const existingNames = new Set(existingFb.map((s) => s.name.toLowerCase()));
    let existingDb = [];
    try {
      const checkRes = await fetch(
        `${url}/rest/v1/school_subjects?select=name&school_id=eq.${encodeURIComponent(actor.schoolId)}`,
        { headers }
      );
      if (checkRes.ok) {
        existingDb = await checkRes.json().catch(() => []);
        for (const r of existingDb) if (r?.name) existingNames.add(String(r.name).toLowerCase());
      }
    } catch {
      // ignore
    }

    const toInsert = list
      .filter((item) => !existingNames.has(item.name.toLowerCase()))
      .map((item) => ({
        id: crypto.randomUUID(),
        school_id: actor.schoolId,
        name: item.name,
        code: item.code,
        category: item.category,
        active: true,
        created_by: auth.userId,
        created_at: now,
      }));

    if (!toInsert.length) {
      return sendJson(res, 200, { added: 0, message: "All subjects in this preset are already in your catalogue." });
    }

    try {
      const dbRes = await fetch(`${url}/rest/v1/school_subjects`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(toInsert),
      });
      if (dbRes.ok) {
        const inserted = await dbRes.json().catch(() => toInsert);
        return sendJson(res, 201, { added: inserted.length, subjects: inserted, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not seed subjects." });
      }
    } catch {
      // Fallback
    }

    fallbackSubjectsBySchool.set(actor.schoolId, [...existingFb, ...toInsert]);
    return sendJson(res, 201, { added: toInsert.length, subjects: toInsert, storage: "preview_fallback" });
  }

  if (action === "delete_subject") {
    if (!isLeader) {
      return sendJson(res, 403, { error: "Only administrators or head teachers can delete subjects." });
    }
    const id = String(body?.id || "").trim();
    if (!UUID_RE.test(id)) return sendJson(res, 400, { error: "Invalid subject ID." });
    try {
      const dbRes = await fetch(
        `${url}/rest/v1/school_subjects?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(actor.schoolId)}`,
        { method: "DELETE", headers }
      );
      if (dbRes.ok) {
        const fb = fallbackSubjectsBySchool.get(actor.schoolId) || [];
        fallbackSubjectsBySchool.set(actor.schoolId, fb.filter((s) => s.id !== id));
        return sendJson(res, 200, { deleted: true, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not delete subject." });
      }
    } catch {
      // Fallback
    }
    const fb = fallbackSubjectsBySchool.get(actor.schoolId) || [];
    fallbackSubjectsBySchool.set(actor.schoolId, fb.filter((s) => s.id !== id));
    const fbAssign = fallbackAssignmentsBySchool.get(actor.schoolId) || [];
    fallbackAssignmentsBySchool.set(actor.schoolId, fbAssign.filter((a) => a.subject_id !== id));
    return sendJson(res, 200, { deleted: true, storage: "preview_fallback" });
  }

  if (action === "assign_subject_teacher") {
    if (!isLeader) {
      return sendJson(res, 403, { error: "Only administrators or head teachers can assign subject teachers." });
    }
    const classId = String(body?.classId || "").trim();
    const subjectId = String(body?.subjectId || "").trim();
    const teacherId = String(body?.teacherId || "").trim() || null;
    const teacherName = String(body?.teacherName || "").trim().slice(0, 120) || null;
    const check = await assertClassAccess(classId);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });
    if (!UUID_RE.test(subjectId)) return sendJson(res, 400, { error: "Choose a valid subject." });
    if (teacherId && !UUID_RE.test(teacherId)) return sendJson(res, 400, { error: "Choose a valid teacher." });

    const now = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      school_id: actor.schoolId,
      class_id: classId,
      subject_id: subjectId,
      teacher_id: teacherId,
      teacher_name: teacherName,
      created_at: now,
      updated_at: now,
    };

    try {
      const dbRes = await fetch(
        `${url}/rest/v1/class_subject_assignments?on_conflict=school_id,class_id,subject_id`,
        {
          method: "POST",
          headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify(row),
        }
      );
      if (dbRes.ok) {
        const saved = await dbRes.json().catch(() => [row]);
        return sendJson(res, 200, { assignment: saved[0] || row, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not save subject teacher assignment." });
      }
    } catch {
      // Fallback
    }

    const fb = (fallbackAssignmentsBySchool.get(actor.schoolId) || []).filter(
      (a) => !(a.class_id === classId && a.subject_id === subjectId)
    );
    fb.push(row);
    fallbackAssignmentsBySchool.set(actor.schoolId, fb);
    return sendJson(res, 200, { assignment: row, storage: "preview_fallback" });
  }

  if (action === "remove_subject_assignment") {
    if (!isLeader) {
      return sendJson(res, 403, { error: "Only administrators or head teachers can remove subject assignments." });
    }
    const id = String(body?.id || "").trim();
    if (!UUID_RE.test(id)) return sendJson(res, 400, { error: "Invalid assignment ID." });
    try {
      const dbRes = await fetch(
        `${url}/rest/v1/class_subject_assignments?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(actor.schoolId)}`,
        { method: "DELETE", headers }
      );
      if (dbRes.ok) {
        const fb = fallbackAssignmentsBySchool.get(actor.schoolId) || [];
        fallbackAssignmentsBySchool.set(actor.schoolId, fb.filter((a) => a.id !== id));
        return sendJson(res, 200, { deleted: true, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not remove subject assignment." });
      }
    } catch {
      // Fallback
    }
    const fb = fallbackAssignmentsBySchool.get(actor.schoolId) || [];
    fallbackAssignmentsBySchool.set(actor.schoolId, fb.filter((a) => a.id !== id));
    return sendJson(res, 200, { deleted: true, storage: "preview_fallback" });
  }

  // --- SCHOOL GRADING SCALE (Admin / Head Teacher) ---
  if (action === "save_grading_scale") {
    if (!isLeader) {
      return sendJson(res, 403, { error: "Only administrators or head teachers can update the school grading scale." });
    }
    const validated = validateGradingScale({
      scaleName: body?.scaleName,
      bands: body?.bands,
    });
    if (!validated.ok) return sendJson(res, 400, { error: validated.error });

    const row = {
      id: crypto.randomUUID(),
      school_id: actor.schoolId,
      scale_name: validated.scaleName,
      bands_json: validated.bands,
      updated_by: auth.userId,
      updated_by_name: actor.fullName || null,
      updated_at: new Date().toISOString(),
    };

    try {
      const dbRes = await fetch(
        `${url}/rest/v1/school_grading_scales?on_conflict=school_id`,
        {
          method: "POST",
          headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify(row),
        }
      );
      if (dbRes.ok) {
        const saved = await dbRes.json().catch(() => [row]);
        const item = saved[0] || row;
        fallbackGradingScaleBySchool.set(actor.schoolId, item);
        return sendJson(res, 200, { gradingScale: item, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not save school grading scale." });
      }
    } catch {
      // Fallback
    }

    fallbackGradingScaleBySchool.set(actor.schoolId, row);
    return sendJson(res, 200, { gradingScale: row, storage: "preview_fallback" });
  }

  if (action === "reset_grading_scale") {
    if (!isLeader) {
      return sendJson(res, 403, { error: "Only administrators or head teachers can reset the school grading scale." });
    }
    fallbackGradingScaleBySchool.delete(actor.schoolId);
    try {
      await fetch(
        `${url}/rest/v1/school_grading_scales?school_id=eq.${encodeURIComponent(actor.schoolId)}`,
        { method: "DELETE", headers }
      );
    } catch {
      // ignore
    }
    return sendJson(res, 200, { reset: true, gradingScale: DEFAULT_GRADING_SCALE });
  }

  // --- GRADE WEIGHTINGS ---
  if (action === "save_grade_weighting") {
    const classId = String(body?.classId || "").trim();
    const check = await assertClassAccess(classId);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });

    const validated = validateGradeWeighting({
      testsPct: body?.testsPct,
      homeworkPct: body?.homeworkPct,
      examsPct: body?.examsPct,
    });
    if (!validated.ok) return sendJson(res, 400, { error: validated.error });

    const now = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      school_id: actor.schoolId,
      class_id: classId,
      tests_pct: validated.testsPct,
      homework_pct: validated.homeworkPct,
      exams_pct: validated.examsPct,
      updated_by: auth.userId,
      updated_by_name: actor.fullName || null,
      updated_at: now,
    };

    try {
      const dbRes = await fetch(
        `${url}/rest/v1/class_grade_weightings?on_conflict=school_id,class_id`,
        {
          method: "POST",
          headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify(row),
        }
      );
      if (dbRes.ok) {
        const savedRows = await dbRes.json().catch(() => [row]);
        const saved = Array.isArray(savedRows) && savedRows[0] ? savedRows[0] : row;
        getFallbackMap(fallbackWeightingsBySchool, actor.schoolId).set(classId, saved);
        return sendJson(res, 200, { weighting: saved, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not save class grade weightings." });
      }
    } catch {
      // Fallback
    }

    getFallbackMap(fallbackWeightingsBySchool, actor.schoolId).set(classId, row);
    return sendJson(res, 200, { weighting: row, storage: "preview_fallback" });
  }

  if (action === "reset_grade_weighting") {
    const classId = String(body?.classId || "").trim();
    const check = await assertClassAccess(classId);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });

    getFallbackMap(fallbackWeightingsBySchool, actor.schoolId).delete(classId);
    const defaultRow = {
      school_id: actor.schoolId,
      class_id: classId,
      tests_pct: DEFAULT_GRADE_WEIGHTING.testsPct,
      homework_pct: DEFAULT_GRADE_WEIGHTING.homeworkPct,
      exams_pct: DEFAULT_GRADE_WEIGHTING.examsPct,
      is_default: true,
    };

    try {
      const dbRes = await fetch(
        `${url}/rest/v1/class_grade_weightings?school_id=eq.${encodeURIComponent(actor.schoolId)}&class_id=eq.${encodeURIComponent(classId)}`,
        { method: "DELETE", headers }
      );
      if (dbRes.ok) return sendJson(res, 200, { reset: true, weighting: defaultRow, storage: "supabase" });
      const errText = await dbRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not reset class grade weightings." });
      }
    } catch {
      // Fallback
    }
    return sendJson(res, 200, { reset: true, weighting: defaultRow, storage: "preview_fallback" });
  }

  // --- TIMETABLE (Add, Update, Delete with Overlap Conflict Detection) ---
  if (action === "add_timetable" || action === "update_timetable") {
    const isUpdate = action === "update_timetable";
    const id = isUpdate ? String(body?.id || "").trim() : crypto.randomUUID();
    if (isUpdate && !UUID_RE.test(id)) return sendJson(res, 400, { error: "Invalid timetable period ID." });

    const classId = String(body?.classId || "").trim();
    const dayOfWeek = String(body?.dayOfWeek || "").trim();
    const startTime = String(body?.startTime || "").trim().slice(0, 10);
    const endTime = String(body?.endTime || "").trim().slice(0, 10);
    const subject = String(body?.subject || "").trim().slice(0, 100);
    const teacherName = String(body?.teacherName || actor.fullName || "").trim().slice(0, 120);
    const teacherIdRaw = String(body?.teacherId || "").trim();
    const teacherId = UUID_RE.test(teacherIdRaw) ? teacherIdRaw : null;
    const room = String(body?.room || "").trim().slice(0, 60) || null;

    const check = await assertClassAccess(classId);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });
    if (!VALID_DAYS.has(dayOfWeek)) {
      return sendJson(res, 400, { error: "Day of week must be Monday through Friday." });
    }
    if (!startTime || !endTime || !subject) {
      return sendJson(res, 400, { error: "Start time, end time, and subject are required." });
    }

    const existingPeriods = await fetchAllSchoolTimetables();
    const conflictCheck = detectTimetableConflicts({
      existingPeriods,
      ignoreId: isUpdate ? id : null,
      candidate: {
        class_id: classId,
        day_of_week: dayOfWeek,
        start_time: startTime,
        end_time: endTime,
        teacher_id: teacherId,
        teacher_name: teacherName,
      },
    });
    if (!conflictCheck.ok) {
      return sendJson(res, 409, {
        error: conflictCheck.conflicts[0]?.message || "Timetable conflict detected.",
        conflicts: conflictCheck.conflicts,
      });
    }

    const baseRow = {
      school_id: actor.schoolId,
      class_id: classId,
      day_of_week: dayOfWeek,
      start_time: startTime,
      end_time: endTime,
      subject,
      teacher_name: teacherName || null,
    };
    const fullRow = {
      ...baseRow,
      room,
      teacher_id: teacherId,
      ...(isUpdate ? {} : { id, created_by: auth.userId, created_at: new Date().toISOString() }),
    };

    try {
      const endpoint = isUpdate
        ? `${url}/rest/v1/class_timetables?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(actor.schoolId)}`
        : `${url}/rest/v1/class_timetables`;
      const method = isUpdate ? "PATCH" : "POST";

      let dbRes = await fetch(endpoint, {
        method,
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(fullRow),
      });

      // Retry without room/teacher_id if new columns haven't been migrated yet
      if (!dbRes.ok) {
        const errText1 = await dbRes.text().catch(() => "");
        if (errText1.includes("PGRST204") || errText1.includes("42703") || /room|teacher_id/i.test(errText1)) {
          const retryPayload = isUpdate
            ? baseRow
            : { ...baseRow, id, created_by: auth.userId, created_at: fullRow.created_at };
          dbRes = await fetch(endpoint, {
            method,
            headers: { ...headers, Prefer: "return=representation" },
            body: JSON.stringify(retryPayload),
          });
        } else if (!shouldFallbackFromDbError(dbRes.status, errText1)) {
          return sendJson(res, 502, { error: "Could not save timetable period." });
        }
      }

      if (dbRes.ok) {
        const rows = await dbRes.json().catch(() => []);
        if (Array.isArray(rows) && rows[0]) {
          return sendJson(res, isUpdate ? 200 : 201, { item: rows[0], storage: "supabase" });
        }
      }
    } catch {
      // Fallback
    }

    const list = fallbackTimetablesBySchool.get(actor.schoolId) || [];
    const saved = { ...fullRow, id };
    const nextList = isUpdate ? list.map((x) => (x.id === id ? { ...x, ...saved } : x)) : [...list, saved];
    if (isUpdate && !list.some((x) => x.id === id)) nextList.push(saved);
    fallbackTimetablesBySchool.set(actor.schoolId, nextList);
    return sendJson(res, isUpdate ? 200 : 201, { item: saved, storage: "preview_fallback" });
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
        if (Array.isArray(existingRows) && existingRows[0]) {
          const check = await assertClassAccess(existingRows[0].class_id);
          if (!check.ok) return sendJson(res, check.status, { error: check.error });
          const dbRes = await fetch(
            `${url}/rest/v1/class_timetables?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(actor.schoolId)}`,
            { method: "DELETE", headers }
          );
          if (dbRes.ok) return sendJson(res, 200, { deleted: true, storage: "supabase" });
          const errText = await dbRes.text().catch(() => "");
          if (!shouldFallbackFromDbError(dbRes.status, errText)) {
            return sendJson(res, 502, { error: "Could not delete timetable period." });
          }
        }
      } else {
        const errText = await findRes.text().catch(() => "");
        if (!shouldFallbackFromDbError(findRes.status, errText)) {
          return sendJson(res, 502, { error: "Could not verify timetable period ownership." });
        }
      }
    } catch {
      // Fallback
    }

    const current = fallbackTimetablesBySchool.get(actor.schoolId) || [];
    const target = current.find((x) => x.id === id);
    if (!target) return sendJson(res, 404, { error: "Timetable period not found in your school." });
    const check = await assertClassAccess(target.class_id);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });
    fallbackTimetablesBySchool.set(actor.schoolId, current.filter((x) => x.id !== id));
    return sendJson(res, 200, { deleted: true, storage: "preview_fallback" });
  }

  // --- HOMEWORK (Add, Update, Delete & Student Submission Tracking) ---
  if (action === "add_homework" || action === "update_homework") {
    const isUpdate = action === "update_homework";
    const id = isUpdate ? String(body?.id || "").trim() : crypto.randomUUID();
    if (isUpdate && !UUID_RE.test(id)) return sendJson(res, 400, { error: "Invalid homework ID." });

    const classId = String(body?.classId || "").trim();
    const subject = String(body?.subject || "").trim().slice(0, 100);
    const title = String(body?.title || "").trim().slice(0, 160);
    const instructions = String(body?.instructions || "").trim().slice(0, 800);
    const dueDate = String(body?.dueDate || "").trim();

    const check = await assertClassAccess(classId);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });
    if (!subject || !title) return sendJson(res, 400, { error: "Subject and homework title are required." });
    if (!ISO_DATE_RE.test(dueDate)) return sendJson(res, 400, { error: "Choose a valid due date (YYYY-MM-DD)." });

    const patch = {
      subject,
      title,
      instructions: instructions || null,
      due_date: dueDate,
    };
    const row = {
      id,
      school_id: actor.schoolId,
      class_id: classId,
      ...patch,
      posted_by: auth.userId,
      posted_by_name: actor.fullName || null,
      created_at: new Date().toISOString(),
    };

    try {
      const endpoint = isUpdate
        ? `${url}/rest/v1/class_homework?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(actor.schoolId)}`
        : `${url}/rest/v1/class_homework`;
      const dbRes = await fetch(endpoint, {
        method: isUpdate ? "PATCH" : "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(isUpdate ? patch : row),
      });
      if (dbRes.ok) {
        const rows = await dbRes.json().catch(() => []);
        if (Array.isArray(rows) && rows[0]) {
          return sendJson(res, isUpdate ? 200 : 201, { item: rows[0], storage: "supabase" });
        }
      } else {
        const errText = await dbRes.text().catch(() => "");
        if (!shouldFallbackFromDbError(dbRes.status, errText)) {
          return sendJson(res, 502, { error: "Could not save homework assignment." });
        }
      }
    } catch {
      // Fallback
    }

    const list = fallbackHomeworkBySchool.get(actor.schoolId) || [];
    if (isUpdate) {
      const updated = list.map((x) => (x.id === id ? { ...x, ...patch } : x));
      fallbackHomeworkBySchool.set(actor.schoolId, updated);
      return sendJson(res, 200, { item: updated.find((x) => x.id === id) || row, storage: "preview_fallback" });
    }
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
        if (Array.isArray(existingRows) && existingRows[0]) {
          const check = await assertClassAccess(existingRows[0].class_id);
          if (!check.ok) return sendJson(res, check.status, { error: check.error });
          const dbRes = await fetch(
            `${url}/rest/v1/class_homework?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(actor.schoolId)}`,
            { method: "DELETE", headers }
          );
          if (dbRes.ok) return sendJson(res, 200, { deleted: true, storage: "supabase" });
          const errText = await dbRes.text().catch(() => "");
          if (!shouldFallbackFromDbError(dbRes.status, errText)) {
            return sendJson(res, 502, { error: "Could not delete homework assignment." });
          }
        }
      } else {
        const errText = await findRes.text().catch(() => "");
        if (!shouldFallbackFromDbError(findRes.status, errText)) {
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

  if (action === "save_homework_submission" || action === "bulk_homework_submissions") {
    const classId = String(body?.classId || "").trim();
    const homeworkId = String(body?.homeworkId || "").trim();
    const check = await assertClassAccess(classId);
    if (!check.ok) return sendJson(res, check.status, { error: check.error });
    if (!UUID_RE.test(homeworkId)) return sendJson(res, 400, { error: "Invalid homework ID." });

    const homeworkRes = await fetch(
      `${url}/rest/v1/class_homework?select=id,school_id,class_id&id=eq.${encodeURIComponent(homeworkId)}&school_id=eq.${encodeURIComponent(actor.schoolId)}&class_id=eq.${encodeURIComponent(classId)}&limit=1`,
      { headers }
    ).catch(() => null);
    const homeworkRows = homeworkRes?.ok ? await homeworkRes.json().catch(() => []) : [];
    if (!Array.isArray(homeworkRows) || !homeworkRows[0]) {
      return sendJson(res, 404, { error: "Homework assignment not found in the selected class." });
    }

    const singleEntry = {
      studentId: body?.studentId,
      status: body?.status,
    };
    if (Object.prototype.hasOwnProperty.call(body || {}, "score")) {
      singleEntry.score = body.score;
    }
    if (Object.prototype.hasOwnProperty.call(body || {}, "teacherNote")) {
      singleEntry.teacherNote = body.teacherNote;
    }

    const rawEntries =
      action === "bulk_homework_submissions"
        ? Array.isArray(body?.entries)
          ? body.entries.slice(0, 150)
          : Array.isArray(body?.studentIds)
            ? body.studentIds.slice(0, 150).map((studentId) => ({
                studentId,
                status: body?.status,
              }))
            : []
        : [singleEntry];

    const now = new Date().toISOString();
    const records = [];
    for (const entry of rawEntries) {
      const studentId = String(entry?.studentId || "").trim();
      if (!UUID_RE.test(studentId)) continue;
      const record = {
        school_id: actor.schoolId,
        homework_id: homeworkId,
        student_id: studentId,
        status: normalizeHomeworkStatus(entry?.status),
        marked_by: auth.userId,
        updated_at: now,
      };
      if (Object.prototype.hasOwnProperty.call(entry || {}, "score")) {
        const numScore = entry.score === "" || entry.score === null || entry.score === undefined
          ? null
          : Number(entry.score);
        record.score = Number.isFinite(numScore) && numScore >= 0
          ? Math.round(numScore * 100) / 100
          : null;
      }
      if (Object.prototype.hasOwnProperty.call(entry || {}, "teacherNote")) {
        record.teacher_note = String(entry.teacherNote || "").trim().slice(0, 300) || null;
      }
      records.push(record);
    }
    if (!records.length) return sendJson(res, 400, { error: "Provide at least one valid student submission status." });

    const fbMap = getFallbackMap(fallbackSubmissionsBySchool, actor.schoolId);
    try {
      const dbRes = await fetch(
        `${url}/rest/v1/homework_submissions?on_conflict=homework_id,student_id`,
        {
          method: "POST",
          headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify(records),
        }
      );
      if (dbRes.ok) {
        const saved = await dbRes.json().catch(() => records);
        for (const r of Array.isArray(saved) ? saved : records) {
          fbMap.set(`${r.homework_id}:${r.student_id}`, r);
        }
        return sendJson(res, 200, { submissions: saved, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not save homework submission statuses." });
      }
    } catch {
      // Fallback
    }

    for (const r of records) fbMap.set(`${r.homework_id}:${r.student_id}`, r);
    return sendJson(res, 200, { submissions: records, storage: "preview_fallback" });
  }

  return sendJson(res, 400, { error: "Unsupported academics board action." });
}
