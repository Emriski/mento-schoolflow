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
import { enforceRateLimit } from "./rate-limit.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeNotificationEntityId(raw) {
  const value = String(raw || "").trim();
  if (!value) return crypto.randomUUID();
  if (UUID_RE.test(value)) return value.toLowerCase();
  const hex = crypto.createHash("sha256").update(`schoolflow-notif:${value}`).digest("hex").slice(0, 32);
  const variantNibble = ((parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-${variantNibble}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export const NOTIFICATION_CATEGORY_MAP = {
  meeting_started: "meetings",
  meeting_invited: "meetings",
  assignment: "assignments",
  exam_reminder: "exams",
  attendance: "attendance",
  fee_reminder: "fees",
  announcement: "announcements",
  message: "messages",
  timetable_change: "timetable",
  calendar_event: "events",
  radio_broadcast: "radio",
};

export const DEFAULT_NOTIFICATION_PREFERENCES = {
  assignments: true,
  exams: true,
  attendance: true,
  fees: true,
  announcements: true,
  messages: true,
  timetable: true,
  events: true,
  meetings: true,
  in_app_alerts: true,
};

export function sanitizeNotificationPreferences(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const key of Object.keys(DEFAULT_NOTIFICATION_PREFERENCES)) {
    out[key] = src[key] === undefined ? DEFAULT_NOTIFICATION_PREFERENCES[key] : Boolean(src[key]);
  }
  return out;
}

export function categoryForEventType(eventType) {
  return NOTIFICATION_CATEGORY_MAP[String(eventType || "").trim().toLowerCase()] || "general";
}

// Preview / unit-test in-memory fallback store (keyed by schoolId -> Map<dedupeKey, notificationRow>)
const fallbackNotificationsBySchool = new Map();
const fallbackPreferencesByUser = new Map();

export function __resetFallbackNotificationsForTests() {
  fallbackNotificationsBySchool.clear();
  fallbackPreferencesByUser.clear();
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

/**
 * Server-side multi-category school notification dispatcher.
 * Safely resolves recipients inside `schoolId` (by audience/class/explicit users),
 * respects each user's saved notification category preferences, and persists
 * idempotently to `public.school_notifications` (with fallback memory store).
 */
export async function dispatchSchoolNotifications({
  req,
  schoolId,
  actorUserId = "",
  eventType = "announcement",
  entityType = "school_announcement",
  entityId,
  title,
  body,
  priority = "normal",
  actionTab = "",
  audience = "all", // 'all' | 'staff' | 'parents' | 'students' | 'class' | 'explicit'
  classId = null,
  recipientUserIds = [],
  metadata = {},
} = {}) {
  if (!schoolId || !entityId || !title) {
    return { recipientsNotified: 0, storage: "skipped" };
  }

  const safeEventType = Object.prototype.hasOwnProperty.call(NOTIFICATION_CATEGORY_MAP, eventType)
    ? eventType
    : "announcement";
  const category = categoryForEventType(safeEventType);
  const safePriority = ["low", "normal", "high", "urgent"].includes(priority) ? priority : "normal";
  const cleanTitle = String(title).trim().slice(0, 200);
  const cleanBody = String(body || title).trim().slice(0, 600);

  const { url, headers, usingServiceRole } = buildHeaders(req, { useServiceRole: true });
  let resolvedIds = new Set(
    (Array.isArray(recipientUserIds) ? recipientUserIds : []).filter((id) => UUID_RE.test(String(id || "")))
  );

  if (audience !== "explicit" && !resolvedIds.size) {
    try {
      const universe = await loadSchoolParticipantUniverse(url, headers, schoolId, {
        classId: audience === "class" ? classId : null,
      });
      if (audience === "all") {
        for (const s of universe.staffRows || []) if (s.user_id) resolvedIds.add(s.user_id);
        for (const g of universe.guardianRows || []) if (g.guardian_user_id) resolvedIds.add(g.guardian_user_id);
        for (const st of universe.studentLinkRows || []) if (st.user_id) resolvedIds.add(st.user_id);
      } else if (audience === "staff" || audience === "teachers") {
        for (const s of universe.staffRows || []) if (s.user_id) resolvedIds.add(s.user_id);
      } else if (audience === "parents") {
        for (const g of universe.guardianRows || []) if (g.guardian_user_id) resolvedIds.add(g.guardian_user_id);
      } else if (audience === "students") {
        for (const st of universe.studentLinkRows || []) if (st.user_id) resolvedIds.add(st.user_id);
      } else if (audience === "class" && classId) {
        const activeInClass = new Set(
          (universe.studentRows || []).filter((st) => st.class_id === classId && st.active !== false).map((st) => st.id)
        );
        for (const g of universe.guardianRows || []) {
          if (g.guardian_user_id && activeInClass.has(g.student_id)) resolvedIds.add(g.guardian_user_id);
        }
        for (const sl of universe.studentLinkRows || []) {
          if (sl.user_id && activeInClass.has(sl.student_id)) resolvedIds.add(sl.user_id);
        }
      }
    } catch {
      // Non-fatal: continue with explicit recipients only
    }
  }

  if (actorUserId) resolvedIds.delete(actorUserId);
  if (!resolvedIds.size) return { recipientsNotified: 0, storage: "empty" };

  // Filter out recipients who explicitly muted this notification category
  const mutedUsers = new Set();
  for (const uid of resolvedIds) {
    const memPref = fallbackPreferencesByUser.get(`${schoolId}:${uid}`);
    if (memPref && memPref[category] === false) mutedUsers.add(uid);
  }
  if (usingServiceRole && resolvedIds.size > 0 && Object.prototype.hasOwnProperty.call(DEFAULT_NOTIFICATION_PREFERENCES, category)) {
    try {
      const idList = [...resolvedIds];
      for (let i = 0; i < idList.length; i += 200) {
        const idsParam = idList.slice(i, i + 200).map(encodeURIComponent).join(",");
        const prefRes = await fetch(
          `${url}/rest/v1/school_notification_preferences?select=user_id,${encodeURIComponent(
            category
          )}&school_id=eq.${encodeURIComponent(schoolId)}&user_id=in.(${idsParam})`,
          { method: "GET", headers }
        ).catch(() => null);
        if (prefRes?.ok) {
          const prefRows = await prefRes.json().catch(() => []);
          for (const pr of Array.isArray(prefRows) ? prefRows : []) {
            if (pr?.user_id && pr[category] === false) mutedUsers.add(pr.user_id);
          }
        }
      }
    } catch {
      // Preference table migration may be pending
    }
  }

  const finalRecipientIds = [...resolvedIds].filter((uid) => !mutedUsers.has(uid));
  if (!finalRecipientIds.length) return { recipientsNotified: 0, storage: "muted" };

  const safeEntityId = normalizeNotificationEntityId(entityId);
  const nowIso = new Date().toISOString();
  const rows = finalRecipientIds.map((uid) => ({
    id: crypto.randomUUID(),
    school_id: schoolId,
    recipient_user_id: uid,
    event_type: safeEventType,
    entity_type: entityType,
    entity_id: safeEntityId,
    category,
    priority: safePriority,
    action_tab: actionTab || null,
    title: cleanTitle,
    body: cleanBody,
    metadata: metadata && typeof metadata === "object" ? metadata : {},
    is_read: false,
    read_at: null,
    dismissed_at: null,
    created_at: nowIso,
  }));

  if (usingServiceRole) {
    try {
      const insRes = await fetch(
        `${url}/rest/v1/school_notifications?on_conflict=school_id,recipient_user_id,event_type,entity_id`,
        {
          method: "POST",
          headers: { ...headers, Prefer: "resolution=ignore-duplicates,return=representation" },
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
    } catch {
      // Fall through to memory fallback
    }
  }

  const stored = storeFallbackNotifications(schoolId, rows);
  return { recipientsNotified: stored, storage: "preview_fallback" };
}

function getAllFallbackNotificationsForUser(schoolId, userId) {
  const schoolMap = fallbackNotificationsBySchool.get(schoolId);
  if (!schoolMap) return [];
  const out = [];
  for (const row of schoolMap.values()) {
    if (row.recipient_user_id === userId) out.push(row);
  }
  return out.sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0));
}

function mergeNotificationLists(dbRows, fallbackRows, { includeDismissed = false } = {}) {
  const byKey = new Map();
  for (const row of Array.isArray(dbRows) ? dbRows : []) {
    if (!row?.id) continue;
    const key = `${row.school_id}:${row.recipient_user_id}:${row.event_type}:${row.entity_id}`;
    byKey.set(key, {
      ...row,
      category: row.category || categoryForEventType(row.event_type),
      priority: row.priority || "normal",
    });
  }
  for (const row of Array.isArray(fallbackRows) ? fallbackRows : []) {
    if (!row?.id) continue;
    const key = `${row.school_id}:${row.recipient_user_id}:${row.event_type}:${row.entity_id}`;
    if (!byKey.has(key)) {
      byKey.set(key, {
        ...row,
        category: row.category || categoryForEventType(row.event_type),
        priority: row.priority || "normal",
      });
    }
  }
  return [...byKey.values()]
    .filter((n) => (includeDismissed ? true : !n.dismissed_at))
    .sort((a, b) => Date.parse(b.created_at || 0) - Date.parse(a.created_at || 0))
    .slice(0, includeDismissed ? 80 : 50);
}

async function fetchUserNotificationPreferences(url, headers, schoolId, userId) {
  const memKey = `${schoolId}:${userId}`;
  const fallback = fallbackPreferencesByUser.get(memKey);
  try {
    const res = await fetch(
      `${url}/rest/v1/school_notification_preferences?select=*&school_id=eq.${encodeURIComponent(
        schoolId
      )}&user_id=eq.${encodeURIComponent(userId)}&limit=1`,
      { method: "GET", headers }
    );
    if (res.ok) {
      const rows = await res.json().catch(() => []);
      if (Array.isArray(rows) && rows[0]) {
        return sanitizeNotificationPreferences(rows[0]);
      }
    }
  } catch {
    // Fallback to memory/default
  }
  return sanitizeNotificationPreferences(fallback || DEFAULT_NOTIFICATION_PREFERENCES);
}

/**
 * HTTP handler for GET / POST /api/notifications
 * - GET: returns authenticated user's persistent notifications in auth.schoolId,
 *   optional history list, unreadCount, and per-user category preferences.
 * - POST: supports read/unread/dismiss state transitions, saving own preferences,
 *   and staff-authorized targeted reminder dispatch (`send_reminder`).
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
    let includeHistory = false;
    try {
      const parsed = new URL(req.url || "/", "http://localhost");
      includeHistory = parsed.searchParams.get("includeHistory") === "1";
    } catch {}

    const fallbackList = includeHistory
      ? getAllFallbackNotificationsForUser(auth.schoolId, auth.userId)
      : getFallbackNotificationsForUser(auth.schoolId, auth.userId);

    let dbRows = [];
    let storage = "supabase";

    const selectColsNew =
      "id,school_id,recipient_user_id,event_type,entity_type,entity_id,category,priority,action_tab,title,body,metadata,is_read,read_at,dismissed_at,created_at";
    const selectColsLegacy =
      "id,school_id,recipient_user_id,event_type,entity_type,entity_id,title,body,metadata,is_read,read_at,dismissed_at,created_at";
    const dismissFilter = includeHistory ? "" : "&dismissed_at=is.null";

    const [notifResult, preferences] = await Promise.all([
      (async () => {
        try {
          let dbRes = await fetch(
            `${url}/rest/v1/school_notifications?select=${selectColsNew}&school_id=eq.${encodeURIComponent(
              auth.schoolId
            )}&recipient_user_id=eq.${encodeURIComponent(auth.userId)}${dismissFilter}&order=created_at.desc&limit=${
              includeHistory ? 80 : 50
            }`,
            { method: "GET", headers }
          );
          if (!dbRes.ok) {
            const errText = await dbRes.text().catch(() => "");
            // Graceful downgrade if new category/priority/action_tab columns are not migrated yet
            if (errText.includes("42703") || errText.includes("PGRST204") || /category|priority|action_tab/i.test(errText)) {
              dbRes = await fetch(
                `${url}/rest/v1/school_notifications?select=${selectColsLegacy}&school_id=eq.${encodeURIComponent(
                  auth.schoolId
                )}&recipient_user_id=eq.${encodeURIComponent(auth.userId)}${dismissFilter}&order=created_at.desc&limit=${
                  includeHistory ? 80 : 50
                }`,
                { method: "GET", headers }
              );
            } else if (shouldFallbackFromDbError(dbRes.status, errText)) {
              return { rows: [], storage: "preview_fallback", fatal: false };
            } else {
              return { rows: [], storage: "error", fatal: true };
            }
          }
          if (dbRes.ok) {
            const rows = await dbRes.json().catch(() => []);
            return { rows: Array.isArray(rows) ? rows : [], storage: "supabase", fatal: false };
          }
          const errText2 = await dbRes.text().catch(() => "");
          if (shouldFallbackFromDbError(dbRes.status, errText2)) {
            return { rows: [], storage: "preview_fallback", fatal: false };
          }
          return { rows: [], storage: "error", fatal: true };
        } catch {
          return { rows: [], storage: "preview_fallback", fatal: false };
        }
      })(),
      fetchUserNotificationPreferences(url, headers, auth.schoolId, auth.userId),
    ]);

    if (notifResult.fatal) {
      return sendJson(res, 502, { error: "Could not load notifications right now." });
    }
    dbRows = notifResult.rows;
    storage = notifResult.storage;

    const allMerged = mergeNotificationLists(dbRows, fallbackList, { includeDismissed: includeHistory });
    const notifications = allMerged.filter((n) => !n.dismissed_at);
    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return sendJson(res, 200, {
      notifications,
      history: includeHistory ? allMerged : notifications,
      unreadCount,
      preferences,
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

  if (action === "save_preferences") {
    const cleanPrefs = sanitizeNotificationPreferences(body?.preferences || body);
    const memKey = `${auth.schoolId}:${auth.userId}`;
    fallbackPreferencesByUser.set(memKey, cleanPrefs);

    try {
      const upRes = await fetch(
        `${url}/rest/v1/school_notification_preferences?on_conflict=school_id,user_id`,
        {
          method: "POST",
          headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify({
            school_id: auth.schoolId,
            user_id: auth.userId,
            ...cleanPrefs,
            updated_at: nowIso,
          }),
        }
      );
      if (upRes.ok) {
        const rows = await upRes.json().catch(() => []);
        const saved = Array.isArray(rows) && rows[0] ? sanitizeNotificationPreferences(rows[0]) : cleanPrefs;
        return sendJson(res, 200, { ok: true, preferences: saved, storage: "supabase" });
      }
    } catch {
      // Fallback saved in memory
    }
    return sendJson(res, 200, { ok: true, preferences: cleanPrefs, storage: "preview_fallback" });
  }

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

  if (action === "mark_read" || action === "mark_unread" || action === "dismiss") {
    const notificationId = String(body?.id || body?.notificationId || "").trim();
    if (!UUID_RE.test(notificationId)) {
      return sendJson(res, 400, { error: "Invalid notification ID." });
    }
    const patch =
      action === "dismiss"
        ? { is_read: true, read_at: nowIso, dismissed_at: nowIso }
        : action === "mark_unread"
          ? { is_read: false, read_at: null }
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

  // Staff-only authorized reminder dispatch (fee reminders, exam reminders, attendance notices)
  if (action === "send_reminder") {
    const role = String(auth.role || "").toLowerCase();
    const isFinanceRole = role === "bursar" || role === "finance";
    if (auth.portal !== "staff" || !["admin", "head_teacher", "teacher", "bursar", "finance"].includes(role)) {
      return sendJson(res, 403, { error: "Only authorized school staff can send school reminders." });
    }
    const eventType = String(body?.eventType || "announcement").trim().toLowerCase();
    if (eventType === "fee_reminder") {
      if (!["admin", "head_teacher", "bursar", "finance"].includes(role)) {
        return sendJson(res, 403, { error: "Only school administrators, head teachers, or finance staff can send fee payment reminders." });
      }
    } else if (isFinanceRole) {
      return sendJson(res, 403, { error: "Finance staff can only dispatch fee payment reminders." });
    }
    try {
      enforceRateLimit({ bucket: "notifications-reminder", key: `${auth.schoolId}:${auth.userId}`, limit: 20, windowMs: 60_000 });
    } catch (err) {
      return sendJson(res, err?.statusCode || 429, { error: err?.message || "Too many requests." });
    }
    const title = String(body?.title || "").trim().slice(0, 180);
    const text = String(body?.body || "").trim().slice(0, 500);
    if (title.length < 3 || text.length < 3) {
      return sendJson(res, 400, { error: "Provide a clear title and message for the reminder." });
    }
    const audience = ["all", "staff", "parents", "students", "class"].includes(String(body?.audience || ""))
      ? String(body.audience)
      : eventType === "fee_reminder"
        ? "parents"
        : "all";
    const classId = UUID_RE.test(String(body?.classId || "")) ? String(body.classId) : null;
    if (audience === "class" && !classId) {
      return sendJson(res, 400, { error: "Select a valid class when sending a class-scoped reminder." });
    }
    const entityTypeMap = {
      fee_reminder: "school_fee_record",
      exam_reminder: "school_calendar_event",
      attendance: "attendance_record",
      assignment: "class_homework",
      timetable_change: "class_timetable",
      calendar_event: "school_calendar_event",
      announcement: "school_announcement",
      message: "school_message",
    };
    const tabMap = {
      fee_reminder: "fees",
      exam_reminder: "results",
      attendance: "attendance",
      assignment: "academics",
      timetable_change: "academics",
      calendar_event: "calendar",
      announcement: "announcements",
      message: "messages",
    };

    const dispatchRes = await dispatchSchoolNotifications({
      req,
      schoolId: auth.schoolId,
      actorUserId: auth.userId,
      eventType,
      entityType: entityTypeMap[eventType] || "school_announcement",
      entityId: crypto.randomUUID(),
      title,
      body: text,
      priority: eventType === "fee_reminder" || eventType === "exam_reminder" ? "high" : "normal",
      actionTab: tabMap[eventType] || "",
      audience,
      classId,
      metadata: {
        sentByName: auth.fullName || auth.email || "School Staff",
        sentByRole: auth.role,
      },
    });
    return sendJson(res, 200, { ok: true, ...dispatchRes });
  }

  return sendJson(res, 400, { error: "Unsupported notifications action." });
}
