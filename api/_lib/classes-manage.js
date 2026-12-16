// SchoolFlow Class Management API (Create, Edit, Delete with Reassignment, Duplicate Cleanup)
// - POST /api/classes/manage
// - Admin & Head Teacher only; enforces canonical duplicate prevention (e.g. JS 1 vs JSS 1 vs JS1, SS 1 vs SSS 1 vs SS1).
// - Uses SUPABASE_SERVICE_ROLE_KEY when available so edit/delete/dedupe works immediately without waiting for RLS migrations,
//   and falls back cleanly to the caller's Supabase bearer token if service key is absent.

import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";
import { assertActiveSchoolSubscription } from "./billing.js";
import {
  canonicalClassKey,
  dedupeClassRows,
  findDuplicateClassMatch,
} from "../../src/class-utils.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getDbConfig(req) {
  const { url, anonKey } = getSupabaseServerConfig(req);
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (serviceKey) {
    return {
      url,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      usingServiceRole: true,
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
    usingServiceRole: false,
  };
}

async function fetchSchoolClasses(cfg, schoolId) {
  const res = await fetch(
    `${cfg.url}/rest/v1/classes?select=id,name,teacher_id&school_id=eq.${encodeURIComponent(schoolId)}&order=name.asc`,
    { headers: cfg.headers }
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.message || "Could not load school classes.");
  }
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}

async function fetchStudentCountsByClass(cfg, schoolId) {
  const res = await fetch(
    `${cfg.url}/rest/v1/students?select=id,class_id&school_id=eq.${encodeURIComponent(schoolId)}`,
    { headers: cfg.headers }
  );
  const counts = new Map();
  if (!res.ok) return counts;
  const rows = await res.json().catch(() => []);
  for (const row of Array.isArray(rows) ? rows : []) {
    if (!row?.class_id) continue;
    counts.set(row.class_id, (counts.get(row.class_id) || 0) + 1);
  }
  return counts;
}

async function reassignClassRecords(cfg, schoolId, fromClassId, toClassId) {
  // 1. Move students to target class
  const moveStudents = await fetch(
    `${cfg.url}/rest/v1/students?school_id=eq.${encodeURIComponent(schoolId)}&class_id=eq.${encodeURIComponent(fromClassId)}`,
    {
      method: "PATCH",
      headers: { ...cfg.headers, Prefer: "return=minimal" },
      body: JSON.stringify({ class_id: toClassId }),
    }
  );
  if (!moveStudents.ok) {
    const err = await moveStudents.json().catch(() => ({}));
    throw new Error(err?.message || "Could not move students to the destination class.");
  }

  // 2. Move non-conflicting attendance sessions; remove leftover duplicate-date sessions
  const [fromSessionsRes, toSessionsRes] = await Promise.all([
    fetch(
      `${cfg.url}/rest/v1/attendance_sessions?select=id,attendance_date&school_id=eq.${encodeURIComponent(schoolId)}&class_id=eq.${encodeURIComponent(fromClassId)}`,
      { headers: cfg.headers }
    ),
    fetch(
      `${cfg.url}/rest/v1/attendance_sessions?select=attendance_date&school_id=eq.${encodeURIComponent(schoolId)}&class_id=eq.${encodeURIComponent(toClassId)}`,
      { headers: cfg.headers }
    ),
  ]);
  if (fromSessionsRes.ok) {
    const fromSessions = await fromSessionsRes.json().catch(() => []);
    const toDates = new Set(
      (toSessionsRes.ok ? await toSessionsRes.json().catch(() => []) : []).map((x) => x.attendance_date)
    );
    for (const sess of Array.isArray(fromSessions) ? fromSessions : []) {
      if (!toDates.has(sess.attendance_date)) {
        await fetch(
          `${cfg.url}/rest/v1/attendance_sessions?id=eq.${encodeURIComponent(sess.id)}&school_id=eq.${encodeURIComponent(schoolId)}`,
          {
            method: "PATCH",
            headers: { ...cfg.headers, Prefer: "return=minimal" },
            body: JSON.stringify({ class_id: toClassId }),
          }
        ).catch(() => {});
      }
    }
  }

  // 3. Reassign meetings, results, timetables, homework & grade weightings referencing this class (best-effort)
  await Promise.all([
    fetch(
      `${cfg.url}/rest/v1/school_meetings?school_id=eq.${encodeURIComponent(schoolId)}&class_id=eq.${encodeURIComponent(fromClassId)}`,
      {
        method: "PATCH",
        headers: { ...cfg.headers, Prefer: "return=minimal" },
        body: JSON.stringify({ class_id: toClassId }),
      }
    ).catch(() => {}),
    fetch(
      `${cfg.url}/rest/v1/student_results?school_id=eq.${encodeURIComponent(schoolId)}&class_id=eq.${encodeURIComponent(fromClassId)}`,
      {
        method: "PATCH",
        headers: { ...cfg.headers, Prefer: "return=minimal" },
        body: JSON.stringify({ class_id: toClassId }),
      }
    ).catch(() => {}),
    fetch(
      `${cfg.url}/rest/v1/class_timetables?school_id=eq.${encodeURIComponent(schoolId)}&class_id=eq.${encodeURIComponent(fromClassId)}`,
      {
        method: "PATCH",
        headers: { ...cfg.headers, Prefer: "return=minimal" },
        body: JSON.stringify({ class_id: toClassId }),
      }
    ).catch(() => {}),
    fetch(
      `${cfg.url}/rest/v1/class_homework?school_id=eq.${encodeURIComponent(schoolId)}&class_id=eq.${encodeURIComponent(fromClassId)}`,
      {
        method: "PATCH",
        headers: { ...cfg.headers, Prefer: "return=minimal" },
        body: JSON.stringify({ class_id: toClassId }),
      }
    ).catch(() => {}),
    fetch(
      `${cfg.url}/rest/v1/class_grade_weightings?school_id=eq.${encodeURIComponent(schoolId)}&class_id=eq.${encodeURIComponent(fromClassId)}`,
      {
        method: "DELETE",
        headers: { ...cfg.headers, Prefer: "return=minimal" },
      }
    ).catch(() => {}),
  ]);
}

async function deleteClassRow(cfg, schoolId, classId) {
  await fetch(
    `${cfg.url}/rest/v1/attendance_sessions?school_id=eq.${encodeURIComponent(schoolId)}&class_id=eq.${encodeURIComponent(classId)}`,
    { method: "DELETE", headers: { ...cfg.headers, Prefer: "return=minimal" } }
  ).catch(() => {});

  const delRes = await fetch(
    `${cfg.url}/rest/v1/classes?id=eq.${encodeURIComponent(classId)}&school_id=eq.${encodeURIComponent(schoolId)}`,
    { method: "DELETE", headers: { ...cfg.headers, Prefer: "return=representation" } }
  );
  if (!delRes.ok) {
    const err = await delRes.json().catch(() => ({}));
    throw new Error(err?.message || "Could not delete this class.");
  }
  const deleted = await delRes.json().catch(() => []);
  if (!Array.isArray(deleted) || !deleted.length) {
    throw new Error(
      "Could not delete this class due to database permissions. Apply the latest class management SQL migration in Supabase."
    );
  }
}

export async function handleClassesManageRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  const ip = getClientIp(req);
  try {
    enforceRateLimit({
      bucket: "classes-manage",
      key: ip,
      limit: 120,
      windowMs: 60 * 60 * 1000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many requests. Please try again later.",
    });
  }

  let auth;
  try {
    auth = await authenticateSupabaseRequest(req, { allowParent: false });
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, {
      error: err?.message || "Sign in required.",
    });
  }

  if (!["admin", "head_teacher"].includes(auth.role)) {
    return sendJson(res, 403, {
      error: "Only school administrators or head teachers can manage classes.",
    });
  }

  const schoolId = auth.schoolId;
  if (!schoolId) {
    return sendJson(res, 400, { error: "Active school workspace not found." });
  }

  const subCheck = await assertActiveSchoolSubscription(req, schoolId);
  if (!subCheck.allowed) {
    return sendJson(res, subCheck.statusCode || 402, { error: subCheck.error });
  }

  let body;
  try {
    body = await readJsonBody(req, 32 * 1024);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, {
      error: err?.message || "Invalid request payload.",
    });
  }

  const action = String(body?.action || "").trim();
  const cfg = getDbConfig(req);

  try {
    if (action === "create") {
      const name = String(body?.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
      const teacherId = String(body?.teacherId || "").trim() || null;
      if (name.length < 1 || !canonicalClassKey(name)) {
        return sendJson(res, 400, { error: "Enter a valid class name." });
      }
      if (teacherId && !UUID_RE.test(teacherId)) {
        return sendJson(res, 400, { error: "Invalid teacher selection." });
      }

      const existing = await fetchSchoolClasses(cfg, schoolId);
      const dup = findDuplicateClassMatch(existing, name);
      if (dup) {
        return sendJson(res, 409, {
          error: `Class "${dup.name}" already exists. Edit it in the list below instead of adding a duplicate.`,
        });
      }

      const insRes = await fetch(`${cfg.url}/rest/v1/classes`, {
        method: "POST",
        headers: { ...cfg.headers, Prefer: "return=representation" },
        body: JSON.stringify({
          school_id: schoolId,
          name,
          teacher_id: teacherId,
        }),
      });
      if (!insRes.ok) {
        const err = await insRes.json().catch(() => ({}));
        if (err?.code === "23505") {
          return sendJson(res, 409, { error: "That class already exists." });
        }
        return sendJson(res, 400, { error: err?.message || "Could not create class." });
      }
      const rows = await insRes.json().catch(() => []);
      return sendJson(res, 201, { class: rows[0] || null });
    }

    if (action === "update") {
      const classId = String(body?.classId || "").trim();
      const name = String(body?.name || "").trim().replace(/\s+/g, " ").slice(0, 80);
      const teacherId = String(body?.teacherId || "").trim() || null;
      if (!UUID_RE.test(classId)) {
        return sendJson(res, 400, { error: "Invalid class ID." });
      }
      if (name.length < 1 || !canonicalClassKey(name)) {
        return sendJson(res, 400, { error: "Enter a valid class name." });
      }
      if (teacherId && !UUID_RE.test(teacherId)) {
        return sendJson(res, 400, { error: "Invalid teacher selection." });
      }

      const existing = await fetchSchoolClasses(cfg, schoolId);
      const target = existing.find((c) => c.id === classId);
      if (!target) {
        return sendJson(res, 404, { error: "Class not found in this school." });
      }
      const dup = findDuplicateClassMatch(existing, name, classId);
      if (dup) {
        return sendJson(res, 409, {
          error: `Another class named "${dup.name}" already represents this level. Choose a distinct name (for example, add an arm like A or B).`,
        });
      }

      const updRes = await fetch(
        `${cfg.url}/rest/v1/classes?id=eq.${encodeURIComponent(classId)}&school_id=eq.${encodeURIComponent(schoolId)}`,
        {
          method: "PATCH",
          headers: { ...cfg.headers, Prefer: "return=representation" },
          body: JSON.stringify({ name, teacher_id: teacherId }),
        }
      );
      if (!updRes.ok) {
        const err = await updRes.json().catch(() => ({}));
        if (err?.code === "23505") {
          return sendJson(res, 409, { error: "Another class with that name already exists." });
        }
        return sendJson(res, 400, { error: err?.message || "Could not update class." });
      }
      const rows = await updRes.json().catch(() => []);
      return sendJson(res, 200, { class: rows[0] || { id: classId, name, teacher_id: teacherId } });
    }

    if (action === "delete") {
      const classId = String(body?.classId || "").trim();
      const reassignClassId = String(body?.reassignClassId || "").trim() || null;
      if (!UUID_RE.test(classId)) {
        return sendJson(res, 400, { error: "Invalid class ID." });
      }
      if (reassignClassId && (!UUID_RE.test(reassignClassId) || reassignClassId === classId)) {
        return sendJson(res, 400, { error: "Choose a different destination class for reassignment." });
      }

      const existing = await fetchSchoolClasses(cfg, schoolId);
      const target = existing.find((c) => c.id === classId);
      if (!target) {
        return sendJson(res, 404, { error: "Class not found in this school." });
      }
      if (reassignClassId && !existing.some((c) => c.id === reassignClassId)) {
        return sendJson(res, 400, { error: "Destination class was not found in this school." });
      }

      const counts = await fetchStudentCountsByClass(cfg, schoolId);
      const studentCount = counts.get(classId) || 0;
      if (studentCount > 0 && !reassignClassId) {
        return sendJson(res, 409, {
          error: `This class still has ${studentCount} student${studentCount === 1 ? "" : "s"}. Select a class to move them to before deleting.`,
          studentCount,
        });
      }

      if (reassignClassId) {
        await reassignClassRecords(cfg, schoolId, classId, reassignClassId);
      }

      await deleteClassRow(cfg, schoolId, classId);
      return sendJson(res, 200, {
        deletedClassId: classId,
        deletedClassName: target.name,
        reassignedStudents: studentCount,
        reassignedTo: reassignClassId,
      });
    }

    if (action === "dedupe") {
      const existing = await fetchSchoolClasses(cfg, schoolId);
      const counts = await fetchStudentCountsByClass(cfg, schoolId);
      const { duplicateGroups } = dedupeClassRows(existing, counts);
      let removedDuplicates = 0;
      let movedStudents = 0;

      for (const group of duplicateGroups) {
        for (const dup of group.duplicates) {
          const cnt = counts.get(dup.id) || 0;
          await reassignClassRecords(cfg, schoolId, dup.id, group.keep.id);
          await deleteClassRow(cfg, schoolId, dup.id);
          removedDuplicates += 1;
          movedStudents += cnt;
        }
      }

      return sendJson(res, 200, {
        removedDuplicates,
        movedStudents,
      });
    }

    return sendJson(res, 400, { error: "Unsupported class action." });
  } catch (err) {
    return sendJson(res, 500, { error: err?.message || "Could not complete class operation." });
  }
}
