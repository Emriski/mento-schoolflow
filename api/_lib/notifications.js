// Server-authoritative Notifications Engine & API (/api/notifications)
// Security & reliability model:
// - Notifications are created ONLY server-side (never via client POST create).
// - Enforces verified Supabase Bearer JWT authentication via authenticateSupabaseRequest(req)
//   for Staff (admin, head_teacher, teacher), Parent, and Student portals.
// - Strictly isolates every read/update by (auth.schoolId, auth.userId).
// - Resolves meeting-start recipients strictly using the meeting's school, audience, class,
//   and participant links, excluding the starter and anyone outside the school/audience.
// - Guarantees idempotency via unique key (school_id, recipient_user_id, event_type, entity_id)
//   so retries, refreshes, and reconnects never create duplicate notifications.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getMatchingServiceRoleKey,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Preview / unit-test in-memory fallback store (keyed by schoolId -> Map<dedupeKey, notificationRow>)
const fallbackNotificationsBySchool = new Map();

export function __resetFallbackNotificationsForTests() {
  fallbackNotificationsBySchool.clear();
}

function isMissingTableOrRpcError(status, text) {
  if (status === 404) return true;
  const s = String(text || "");
  return (
    s.includes("PGRST205") ||
    s.includes("PGRST202") ||
    s.includes("42P01") ||
    s.includes("42883") ||
    s.includes("Could not find the table") ||
    s.includes("Could not find the function")
  );
}

function isRlsOrPermissionError(status, text) {
  if (status === 401 || status === 403) return true;
  const s = String(text || "").toLowerCase();
  return (
    s.includes("42501") ||
    s.includes("row-level security") ||
    s.includes("permission denied") ||
    s.includes("insufficient_privilege")
  );
}

function shouldFallbackFromDbError(status, text) {
  return isMissingTableOrRpcError(status, text) || isRlsOrPermissionError(status, text);
}

function buildHeaders(req, { useServiceRole = false } = {}) {
  const { url, anonKey } = getSupabaseServerConfig(req);
  const serviceKey = useServiceRole ? getMatchingServiceRoleKey(url) : "";
  if (useServiceRole && serviceKey) {
    return {
      url,
      usingServiceRole: true,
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
    usingServiceRole: false,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
  };
}

async function safeSelectRows(fetchUrl, headers) {
  try {
    const res = await fetch(fetchUrl, { method: "GET", headers });
    if (!res.ok) return { ok: false, status: res.status, rows: [] };
    const data = await res.json().catch(() => []);
    return { ok: true, status: res.status, rows: Array.isArray(data) ? data : [] };
  } catch {
    return { ok: false, status: 503, rows: [] };
  }
}

/**
 * Pure helper: computes the exact set of eligible recipient user IDs for a meeting that just
 * transitioned to `live`, strictly enforcing school, audience, class, and participant boundaries.
 */
export function resolveEligibleMeetingRecipientIds({
  meeting,
  actorUserId = "",
  staffUsers = [], // [{ user_id, role, school_id }]
  classTeacherIds = [], // [user_id]
  guardians = [], // [{ guardian_user_id, student_id, class_id, school_id, active }]
  studentUsers = [], // [{ user_id, student_id, class_id, school_id, active }]
  explicitRecipientIds = [], // [user_id] from school_meeting_invitations
} = {}) {
  if (!meeting || !meeting.school_id || meeting.status !== "live") return [];
  const schoolId = meeting.school_id;
  const audience = String(meeting.audience_type || "").trim().toLowerCase();
  const recipients = new Set();

  for (const uid of Array.isArray(explicitRecipientIds) ? explicitRecipientIds : []) {
    if (uid && typeof uid === "string") recipients.add(uid);
  }

  const schoolStaff = (Array.isArray(staffUsers) ? staffUsers : []).filter(
    (s) =>
      s &&
      s.user_id &&
      (!s.school_id || s.school_id === schoolId) &&
      ["admin", "head_teacher", "teacher"].includes(String(s.role || "").toLowerCase())
  );

  const schoolGuardians = (Array.isArray(guardians) ? guardians : []).filter(
    (g) =>
      g &&
      g.guardian_user_id &&
      (!g.school_id || g.school_id === schoolId) &&
      g.active !== false
  );

  const schoolStudents = (Array.isArray(studentUsers) ? studentUsers : []).filter(
    (st) =>
      st &&
      st.user_id &&
      (!st.school_id || st.school_id === schoolId) &&
      st.active !== false
  );

  if (audience === "staff_only") {
    if (meeting.target_user_id) {
      if (schoolStaff.some((s) => s.user_id === meeting.target_user_id)) {
        recipients.add(meeting.target_user_id);
      }
    } else {
      for (const s of schoolStaff) recipients.add(s.user_id);
    }
  } else if (audience === "school_community") {
    for (const s of schoolStaff) recipients.add(s.user_id);
    for (const g of schoolGuardians) recipients.add(g.guardian_user_id);
    for (const st of schoolStudents) recipients.add(st.user_id);
  } else if (audience === "class_parents" && meeting.class_id) {
    // Leadership in school
    for (const s of schoolStaff) {
      const r = String(s.role || "").toLowerCase();
      if (r === "admin" || r === "head_teacher") recipients.add(s.user_id);
    }
    // Homeroom + subject teachers assigned to this class
    for (const tid of Array.isArray(classTeacherIds) ? classTeacherIds : []) {
      if (tid) recipients.add(tid);
    }
    if (meeting.host_user_id) recipients.add(meeting.host_user_id);
    // Parents of active students in this class
    for (const g of schoolGuardians) {
      if (g.class_id && g.class_id === meeting.class_id) {
        recipients.add(g.guardian_user_id);
      }
    }
    // Active linked students in this class
    for (const st of schoolStudents) {
      if (st.class_id && st.class_id === meeting.class_id) {
        recipients.add(st.user_id);
      }
    }
  } else if (audience === "direct_parent") {
    if (meeting.target_user_id) {
      if (schoolGuardians.some((g) => g.guardian_user_id === meeting.target_user_id)) {
        recipients.add(meeting.target_user_id);
      }
    }
    if (meeting.student_id) {
      for (const g of schoolGuardians) {
        if (g.student_id === meeting.student_id) {
          recipients.add(g.guardian_user_id);
        }
      }
    }
    if (meeting.host_user_id) {
      recipients.add(meeting.host_user_id);
    }
  } else if (audience === "direct_student") {
    if (meeting.target_user_id) {
      if (
        !schoolStudents.length ||
        schoolStudents.some((st) => st.user_id === meeting.target_user_id)
      ) {
        recipients.add(meeting.target_user_id);
      }
    }
    if (meeting.student_id) {
      for (const st of schoolStudents) {
        if (st.student_id === meeting.student_id) {
          recipients.add(st.user_id);
        }
      }
    }
    if (meeting.host_user_id) {
      recipients.add(meeting.host_user_id);
    }
  } else if (audience === "custom_invitees") {
    if (meeting.target_user_id) {
      recipients.add(meeting.target_user_id);
    }
    if (meeting.host_user_id) {
      recipients.add(meeting.host_user_id);
    }
  }

  // Never notify the person who just pressed Start
  if (actorUserId) {
    recipients.delete(actorUserId);
  }

  return [...recipients];
}

export function buildMeetingStartedNotificationPayload(meeting, recipientUserId) {
  const titleText = `Meeting started: ${String(meeting?.title || "SchoolFlow Meeting").trim()}`.slice(
    0,
    200
  );
  const hostName = String(meeting?.host_name || "School Staff").trim();
  const modeWord = meeting?.call_mode === "audio" ? "audio" : "video";
  const bodyText = `${hostName} started a live ${modeWord} meeting. Tap Join Meeting to enter now.`.slice(
    0,
    600
  );
  const nowIso = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    school_id: meeting.school_id,
    recipient_user_id: recipientUserId,
    event_type: "meeting_started",
    entity_type: "school_meeting",
    entity_id: meeting.id,
    title: titleText,
    body: bodyText,
    metadata: {
      meetingId: meeting.id,
      meetingTitle: meeting.title || "SchoolFlow Meeting",
      hostUserId: meeting.host_user_id || null,
      hostName,
      hostRole: meeting.host_role || "staff",
      audienceType: meeting.audience_type || "staff_only",
      classId: meeting.class_id || null,
      studentId: meeting.student_id || null,
      targetUserId: meeting.target_user_id || null,
      callMode: meeting.call_mode || "video",
      externalUrl: meeting.external_url || null,
      startedAt: meeting.started_at || nowIso,
    },
    is_read: false,
    read_at: null,
    dismissed_at: null,
    created_at: nowIso,
  };
}

function storeFallbackNotifications(schoolId, rows) {
  if (!schoolId || !Array.isArray(rows) || !rows.length) return 0;
  let schoolMap = fallbackNotificationsBySchool.get(schoolId);
  if (!schoolMap) {
    schoolMap = new Map();
    fallbackNotificationsBySchool.set(schoolId, schoolMap);
  }
  let inserted = 0;
  for (const row of rows) {
    const dedupeKey = `${row.school_id}:${row.recipient_user_id}:${row.event_type}:${row.entity_id}`;
    if (schoolMap.has(dedupeKey)) continue;
    schoolMap.set(dedupeKey, row);
    inserted += 1;
  }
  return inserted;
}

function getFallbackNotificationsForUser(schoolId, userId) {
  const schoolMap = fallbackNotificationsBySchool.get(schoolId);
  if (!schoolMap) return [];
  return [...schoolMap.values()]
    .filter((n) => n.school_id === schoolId && n.recipient_user_id === userId && !n.dismissed_at)
    .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));
}

async function fetchSchoolRecipientUniverse(req, meeting) {
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const schoolFilter = `school_id=eq.${encodeURIComponent(meeting.school_id)}`;
  const audience = String(meeting.audience_type || "").toLowerCase();

  const needsStaff =
    audience === "staff_only" || audience === "school_community" || audience === "class_parents";
  const needsClassTeachers = audience === "class_parents" && Boolean(meeting.class_id);
  const needsGuardians =
    audience === "school_community" ||
    audience === "class_parents" ||
    audience === "direct_parent";
  const needsStudents =
    audience === "school_community" ||
    audience === "direct_student" ||
    (audience === "class_parents" && Boolean(meeting.class_id));

  const [memOut, profOut, clsOut, csaOut, studentsOut, guardOut, linksOut, invOut] = await Promise.all([
    needsStaff
      ? safeSelectRows(
          `${url}/rest/v1/school_memberships?select=user_id,role_key,school_id,status&${schoolFilter}&status=eq.active`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    needsStaff
      ? safeSelectRows(
          `${url}/rest/v1/profiles?select=id,role,school_id&${schoolFilter}`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    needsClassTeachers
      ? safeSelectRows(
          `${url}/rest/v1/classes?select=id,teacher_id&id=eq.${encodeURIComponent(
            meeting.class_id
          )}&${schoolFilter}&limit=1`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    needsClassTeachers
      ? safeSelectRows(
          `${url}/rest/v1/class_subject_assignments?select=teacher_id&class_id=eq.${encodeURIComponent(
            meeting.class_id
          )}&${schoolFilter}`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    needsGuardians || needsStudents
      ? safeSelectRows(
          `${url}/rest/v1/students?select=id,class_id,active,school_id&${schoolFilter}&active=eq.true${
            audience === "class_parents" && meeting.class_id
              ? `&class_id=eq.${encodeURIComponent(meeting.class_id)}`
              : audience === "direct_parent" && meeting.student_id
                ? `&id=eq.${encodeURIComponent(meeting.student_id)}`
                : ""
          }&limit=1000`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    needsGuardians
      ? safeSelectRows(
          `${url}/rest/v1/student_guardians?select=guardian_user_id,student_id,school_id&${schoolFilter}&guardian_user_id=not.is.null${
            audience === "direct_parent" && meeting.student_id
              ? `&student_id=eq.${encodeURIComponent(meeting.student_id)}`
              : ""
          }&limit=1000`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    needsStudents
      ? safeSelectRows(
          `${url}/rest/v1/student_user_links?select=user_id,student_id,school_id,status&${schoolFilter}&status=eq.active${
            audience === "direct_student" && meeting.student_id
              ? `&student_id=eq.${encodeURIComponent(meeting.student_id)}`
              : ""
          }&limit=1000`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    meeting.id
      ? safeSelectRows(
          `${url}/rest/v1/school_meeting_invitations?select=recipient_user_id,status&${schoolFilter}&meeting_id=eq.${encodeURIComponent(
            meeting.id
          )}&status=eq.active&limit=1000`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
  ]);

  const staffUsers = [];
  for (const m of memOut.rows) {
    if (m?.user_id) {
      staffUsers.push({ user_id: m.user_id, role: m.role_key, school_id: m.school_id || meeting.school_id });
    }
  }
  for (const p of profOut.rows) {
    if (p?.id) {
      staffUsers.push({ user_id: p.id, role: p.role, school_id: p.school_id || meeting.school_id });
    }
  }

  const classTeacherIds = [
    ...clsOut.rows.map((c) => c?.teacher_id).filter(Boolean),
    ...csaOut.rows.map((a) => a?.teacher_id).filter(Boolean),
  ];

  const studentById = new Map();
  for (const st of studentsOut.rows) {
    if (st?.id) studentById.set(st.id, st);
  }

  const guardians = guardOut.rows
    .filter((g) => g?.guardian_user_id)
    .map((g) => {
      const st = studentById.get(g.student_id) || null;
      return {
        guardian_user_id: g.guardian_user_id,
        student_id: g.student_id,
        class_id: st?.class_id || null,
        school_id: g.school_id || meeting.school_id,
        active: st ? st.active !== false : audience !== "class_parents",
      };
    });

  const studentUsers = linksOut.rows
    .filter((l) => l?.user_id && l.status === "active")
    .map((l) => {
      const st = studentById.get(l.student_id) || null;
      if (!st) return null;
      return {
        user_id: l.user_id,
        student_id: l.student_id,
        class_id: st.class_id || null,
        school_id: l.school_id || meeting.school_id,
        active: st.active !== false,
      };
    })
    .filter(Boolean);

  const explicitRecipientIds = (invOut?.rows || [])
    .filter((r) => r?.recipient_user_id && r.status !== "cancelled")
    .map((r) => r.recipient_user_id);

  return { staffUsers, classTeacherIds, guardians, studentUsers, explicitRecipientIds };
}

/**
 * Server-side fan-out invoked ONLY when a meeting transitions into `live` status.
 * Strategy:
 * 1) Try SECURITY DEFINER RPC `schoolflow_dispatch_meeting_started_notifications` (atomic in Postgres,
 *    works with both user JWT and service_role, triggers Supabase Realtime `postgres_changes` immediately).
 * 2) If RPC is unavailable or meeting lives in preview_fallback, resolve eligible recipients server-side
 *    and insert via PostgREST (with `resolution=ignore-duplicates` on the unique key), falling back to
 *    in-memory multi-user store if `school_notifications` table is not yet installed.
 */
export async function dispatchMeetingStartedNotifications({
  req,
  auth,
  meeting,
  storage = "supabase",
  explicitRecipientIds = [],
} = {}) {
  if (!meeting || !meeting.id || !meeting.school_id || meeting.status !== "live") {
    return { recipientsNotified: 0, storage: "skipped" };
  }

  const { url, headers, usingServiceRole } = buildHeaders(req, { useServiceRole: true });
  const passedExplicitIds = Array.isArray(explicitRecipientIds)
    ? explicitRecipientIds.filter((uid) => typeof uid === "string" && uid && uid !== auth?.userId)
    : [];

  // Path 1: Atomic DB RPC (preferred when meeting is persisted in Supabase)
  if (storage === "supabase" && !passedExplicitIds.length) {
    try {
      const rpcRes = await fetch(
        `${url}/rest/v1/rpc/schoolflow_dispatch_meeting_started_notifications`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({ p_meeting_id: meeting.id }),
        }
      );
      if (rpcRes.ok) {
        const count = await rpcRes.json().catch(() => 0);
        return {
          recipientsNotified: Number.isFinite(Number(count)) ? Number(count) : 0,
          storage: "supabase_rpc",
        };
      }
      const errText = await rpcRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(rpcRes.status, errText)) {
        console.warn("[SchoolFlow Notifications] Dispatch RPC unexpected status:", rpcRes.status, errText.slice(0, 180));
      }
    } catch {
      // Fall through to server-side resolution below
    }
  }

  // Path 2: Server-side recipient resolution + idempotent upsert / fallback store
  const universe = await fetchSchoolRecipientUniverse(req, meeting);
  const mergedExplicitIds = [
    ...new Set([
      ...(Array.isArray(universe.explicitRecipientIds) ? universe.explicitRecipientIds : []),
      ...passedExplicitIds,
    ]),
  ];
  const recipientIds = resolveEligibleMeetingRecipientIds({
    meeting,
    actorUserId: auth?.userId || "",
    ...universe,
    explicitRecipientIds: mergedExplicitIds,
  });

  if (!recipientIds.length) {
    return { recipientsNotified: 0, storage };
  }

  const rows = recipientIds.map((uid) => buildMeetingStartedNotificationPayload(meeting, uid));

  // If service-role key is available and table exists, persist to Supabase with ON CONFLICT DO NOTHING
  if (usingServiceRole && storage === "supabase") {
    try {
      const insRes = await fetch(
        `${url}/rest/v1/school_notifications?on_conflict=school_id,recipient_user_id,event_type,entity_id`,
        {
          method: "POST",
          headers: {
            ...headers,
            Prefer: "resolution=ignore-duplicates,return=representation",
          },
          body: JSON.stringify(rows),
        }
      );
      if (insRes.ok) {
        const inserted = await insRes.json().catch(() => []);
        return {
          recipientsNotified: Array.isArray(inserted) ? inserted.length : rows.length,
          storage: "supabase",
        };
      }
      const errText = await insRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(insRes.status, errText)) {
        console.warn("[SchoolFlow Notifications] Direct insert unexpected status:", insRes.status, errText.slice(0, 180));
      }
    } catch {
      // Fall through to fallback memory store
    }
  }

  // Store in fallback multi-user memory store (preview / unmigrated staging / tests)
  const stored = storeFallbackNotifications(meeting.school_id, rows);
  return { recipientsNotified: stored, storage: "preview_fallback" };
}

function mergeNotificationLists(dbRows, fallbackRows) {
  const byKey = new Map();
  for (const row of Array.isArray(dbRows) ? dbRows : []) {
    if (!row?.id) continue;
    const key = `${row.school_id}:${row.recipient_user_id}:${row.event_type}:${row.entity_id}`;
    byKey.set(key, row);
  }
  for (const row of Array.isArray(fallbackRows) ? fallbackRows : []) {
    if (!row?.id) continue;
    const key = `${row.school_id}:${row.recipient_user_id}:${row.event_type}:${row.entity_id}`;
    if (!byKey.has(key)) byKey.set(key, row);
  }
  return [...byKey.values()]
    .filter((n) => !n.dismissed_at)
    .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0))
    .slice(0, 50);
}

/**
 * HTTP handler for GET / POST /api/notifications
 * - GET: returns authenticated user's persistent notifications in auth.schoolId + unreadCount.
 * - POST: supports ONLY read/dismiss state transitions (`mark_read`, `mark_all_read`, `dismiss`).
 *   Never allows clients to fabricate/insert notifications.
 */
export async function handleNotificationsRequest(req, res) {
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

  if (!auth?.schoolId || !auth?.userId) {
    return sendJson(res, 403, { error: "No linked school workspace found." });
  }

  // Use caller's own JWT by default so Supabase RLS is always enforced on reads/updates
  const { url, headers } = buildHeaders(req, { useServiceRole: false });

  if (req.method === "GET") {
    const fallbackList = getFallbackNotificationsForUser(auth.schoolId, auth.userId);
    let dbRows = [];
    let storage = "supabase";

    try {
      const dbRes = await fetch(
        `${url}/rest/v1/school_notifications?select=id,school_id,recipient_user_id,event_type,entity_type,entity_id,title,body,metadata,is_read,read_at,dismissed_at,created_at&school_id=eq.${encodeURIComponent(
          auth.schoolId
        )}&recipient_user_id=eq.${encodeURIComponent(
          auth.userId
        )}&dismissed_at=is.null&order=created_at.desc&limit=50`,
        { method: "GET", headers }
      );
      if (dbRes.ok) {
        const rows = await dbRes.json().catch(() => []);
        dbRows = Array.isArray(rows) ? rows : [];
      } else {
        const errText = await dbRes.text().catch(() => "");
        if (shouldFallbackFromDbError(dbRes.status, errText)) {
          storage = "preview_fallback";
        } else {
          return sendJson(res, 502, { error: "Could not load notifications right now." });
        }
      }
    } catch {
      storage = "preview_fallback";
    }

    const notifications = mergeNotificationLists(dbRows, fallbackList);
    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return sendJson(res, 200, {
      notifications,
      unreadCount,
      storage: fallbackList.length && !dbRows.length ? "preview_fallback" : storage,
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 8 * 1024);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, {
      error: err?.message || "Invalid JSON payload.",
    });
  }

  const action = String(body?.action || "").trim().toLowerCase();
  const nowIso = new Date().toISOString();

  if (action === "mark_all_read") {
    // Update fallback store if present
    const schoolMap = fallbackNotificationsBySchool.get(auth.schoolId);
    if (schoolMap) {
      for (const [k, row] of schoolMap.entries()) {
        if (row.recipient_user_id === auth.userId && !row.is_read) {
          schoolMap.set(k, { ...row, is_read: true, read_at: nowIso });
        }
      }
    }
    try {
      await fetch(
        `${url}/rest/v1/school_notifications?school_id=eq.${encodeURIComponent(
          auth.schoolId
        )}&recipient_user_id=eq.${encodeURIComponent(auth.userId)}&is_read=eq.false`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify({ is_read: true, read_at: nowIso }),
        }
      );
    } catch {
      // Non-fatal if fallback store is active
    }
    return sendJson(res, 200, { ok: true });
  }

  if (action === "mark_read" || action === "dismiss") {
    const notificationId = String(body?.id || body?.notificationId || "").trim();
    if (!UUID_RE.test(notificationId)) {
      return sendJson(res, 400, { error: "Invalid notification ID." });
    }
    const patch =
      action === "dismiss"
        ? { is_read: true, read_at: nowIso, dismissed_at: nowIso }
        : { is_read: true, read_at: nowIso };

    let updatedInFallback = false;
    const schoolMap = fallbackNotificationsBySchool.get(auth.schoolId);
    if (schoolMap) {
      for (const [k, row] of schoolMap.entries()) {
        if (row.id === notificationId && row.recipient_user_id === auth.userId) {
          schoolMap.set(k, { ...row, ...patch });
          updatedInFallback = true;
          break;
        }
      }
    }

    try {
      const dbRes = await fetch(
        `${url}/rest/v1/school_notifications?id=eq.${encodeURIComponent(
          notificationId
        )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&recipient_user_id=eq.${encodeURIComponent(
          auth.userId
        )}`,
        {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify(patch),
        }
      );
      if (dbRes.ok) {
        const rows = await dbRes.json().catch(() => []);
        if (Array.isArray(rows) && rows[0]) {
          return sendJson(res, 200, { ok: true, notification: rows[0] });
        }
      }
    } catch {
      // Fallback handled below
    }

    if (updatedInFallback) {
      return sendJson(res, 200, { ok: true });
    }
    return sendJson(res, 404, { error: "Notification not found." });
  }

  return sendJson(res, 400, { error: "Unsupported notifications action." });
}
