// Zero-Cost SchoolFlow Meetings API (WebRTC Audio/Video + Optional External PTA Link)
// - Staff (admin, head_teacher, teacher) create, start, end, and cancel meetings.
// - Teachers can host staff_only, class_parents (own class), or direct_parent (own students).
// - Admins / Head Teachers can host any meeting audience including whole-school PTA.
// - Parents can ONLY read and join invited live meetings (cannot create/start/end).

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getMatchingServiceRoleKey,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";
import { assertActiveSchoolSubscription } from "./billing.js";
import { dispatchMeetingStartedNotifications } from "./notifications.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_AUDIENCES = new Set([
  "staff_only",
  "direct_parent",
  "class_parents",
  "school_community",
]);
const VALID_CALL_MODES = new Set(["video", "audio"]);

const ALLOWED_EXTERNAL_HOSTS = new Set([
  "meet.google.com",
  "zoom.us",
  "teams.microsoft.com",
  "teams.live.com",
  "meet.jit.si",
  "whereby.com",
]);

const fallbackMeetingsBySchool = new Map();

export function __resetFallbackMeetingsForTests() {
  fallbackMeetingsBySchool.clear();
}

export function validateExternalMeetingUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > 500) {
    return { ok: false, error: "External meeting link is too long." };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: "Enter a valid HTTPS meeting link (e.g., https://meet.google.com/...)." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "External meeting links must use https://." };
  }
  const host = parsed.hostname.toLowerCase();
  const allowed =
    ALLOWED_EXTERNAL_HOSTS.has(host) ||
    host.endsWith(".zoom.us") ||
    host.endsWith(".webex.com");
  if (!allowed) {
    return {
      ok: false,
      error: "Only trusted meeting links are allowed (Google Meet, Zoom, Microsoft Teams, Jitsi, Webex, or Whereby).",
    };
  }
  return { ok: true, value: parsed.toString() };
}

function getServiceRoleKey(url) {
  return getMatchingServiceRoleKey(url);
}

function isMissingTableError(status, text) {
  if (status === 404) return true;
  const s = String(text || "");
  return s.includes("PGRST205") || s.includes("42P01") || s.includes("Could not find the table");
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
  return isMissingTableError(status, text) || isRlsOrPermissionError(status, text);
}

function mergeMeetingLists(primaryList, fallbackList) {
  const byId = new Map();
  for (const m of Array.isArray(primaryList) ? primaryList : []) {
    if (m?.id) byId.set(m.id, m);
  }
  for (const m of Array.isArray(fallbackList) ? fallbackList : []) {
    if (m?.id && !byId.has(m.id)) byId.set(m.id, m);
  }
  return [...byId.values()];
}

function buildHeaders(req, { useServiceRole = false } = {}) {
  const { url, anonKey } = getSupabaseServerConfig(req);
  const serviceKey = useServiceRole ? getServiceRoleKey(url) : "";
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

async function resolveParentContext(req, auth) {
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const guardRes = await fetch(
    `${url}/rest/v1/student_guardians?select=student_id&school_id=eq.${encodeURIComponent(
      auth.schoolId
    )}&guardian_user_id=eq.${encodeURIComponent(auth.userId)}`,
    { headers }
  );
  if (!guardRes.ok) return { studentIds: [], classIds: [] };
  const gRows = await guardRes.json().catch(() => []);
  const studentIds = [
    ...new Set((Array.isArray(gRows) ? gRows : []).map((g) => g.student_id).filter(Boolean)),
  ];
  if (!studentIds.length) return { studentIds: [], classIds: [] };

  const stRes = await fetch(
    `${url}/rest/v1/students?select=id,class_id&id=in.(${studentIds
      .map(encodeURIComponent)
      .join(",")})&school_id=eq.${encodeURIComponent(auth.schoolId)}&active=eq.true`,
    { headers }
  );
  if (!stRes.ok) return { studentIds, classIds: [] };
  const stRows = await stRes.json().catch(() => []);
  const classIds = [
    ...new Set((Array.isArray(stRows) ? stRows : []).map((s) => s.class_id).filter(Boolean)),
  ];
  return { studentIds, classIds };
}

async function resolveTeacherClassIds(req, auth) {
  if (auth.role !== "teacher") return null;
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const clsRes = await fetch(
    `${url}/rest/v1/classes?select=id&school_id=eq.${encodeURIComponent(
      auth.schoolId
    )}&teacher_id=eq.${encodeURIComponent(auth.userId)}`,
    { headers }
  );
  if (!clsRes.ok) return [];
  const rows = await clsRes.json().catch(() => []);
  return [...new Set((Array.isArray(rows) ? rows : []).map((c) => c.id).filter(Boolean))];
}

function canUserViewMeeting(meeting, auth, { parentContext, teacherClassIds }) {
  if (!meeting || meeting.school_id !== auth.schoolId) return false;
  if (auth.portal === "staff") {
    if (auth.role === "admin" || auth.role === "head_teacher") return true;
    if (meeting.host_user_id === auth.userId || meeting.target_user_id === auth.userId) return true;
    if (meeting.audience_type === "staff_only" || meeting.audience_type === "school_community") {
      return true;
    }
    if (meeting.class_id && Array.isArray(teacherClassIds) && teacherClassIds.includes(meeting.class_id)) {
      return true;
    }
    return false;
  }

  if (auth.portal === "student") {
    if (meeting.status === "cancelled") return false;
    if (meeting.audience_type === "school_community") return true;
    if (meeting.audience_type === "class_parents" && meeting.class_id && auth.classId) {
      return meeting.class_id === auth.classId;
    }
    return false;
  }

  // Parent portal: strictly invited meetings only.
  if (meeting.status === "cancelled") return false;
  if (meeting.audience_type === "school_community") return true;
  if (
    meeting.audience_type === "class_parents" &&
    meeting.class_id &&
    parentContext.classIds.includes(meeting.class_id)
  ) {
    return true;
  }
  if (
    meeting.audience_type === "direct_parent" &&
    (meeting.target_user_id === auth.userId ||
      (meeting.student_id && parentContext.studentIds.includes(meeting.student_id)))
  ) {
    return true;
  }
  return false;
}

function sortMeetings(list) {
  const rank = { live: 0, scheduled: 1, ended: 2, cancelled: 3 };
  return [...list].sort((a, b) => {
    const r = (rank[a.status] ?? 9) - (rank[b.status] ?? 9);
    if (r !== 0) return r;
    const ta = new Date(a.started_at || a.scheduled_for || a.created_at || 0).getTime();
    const tb = new Date(b.started_at || b.scheduled_for || b.created_at || 0).getTime();
    return a.status === "scheduled" ? ta - tb : tb - ta;
  });
}

export async function handleMeetingsRequest(req, res) {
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

  const { url, headers } = buildHeaders(req, { useServiceRole: true });

  if (req.method === "GET") {
    const parentContext =
      auth.portal === "parent" ? await resolveParentContext(req, auth) : { studentIds: [], classIds: [] };
    const teacherClassIds = auth.portal === "staff" ? await resolveTeacherClassIds(req, auth) : null;
    const fallbackList = fallbackMeetingsBySchool.get(auth.schoolId) || [];

    try {
      const dbRes = await fetch(
        `${url}/rest/v1/school_meetings?select=*&school_id=eq.${encodeURIComponent(
          auth.schoolId
        )}&order=created_at.desc&limit=100`,
        { headers }
      );
      if (dbRes.ok) {
        const rows = await dbRes.json().catch(() => []);
        const merged = mergeMeetingLists(rows, fallbackList);
        const visible = merged.filter((m) =>
          canUserViewMeeting(m, auth, { parentContext, teacherClassIds })
        );
        return sendJson(res, 200, {
          meetings: sortMeetings(visible),
          storage: fallbackList.length && !(Array.isArray(rows) && rows.length) ? "preview_fallback" : "supabase",
        });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        console.warn("[SchoolFlow Meetings] GET unexpected DB status:", dbRes.status, errText.slice(0, 180));
        return sendJson(res, 502, { error: "Could not load school meetings right now." });
      }
    } catch {
      // Fallback below
    }

    const fallback = fallbackList.filter((m) =>
      canUserViewMeeting(m, auth, { parentContext, teacherClassIds })
    );
    return sendJson(res, 200, {
      meetings: sortMeetings(fallback),
      storage: "preview_fallback",
    });
  }

  const subCheck = await assertActiveSchoolSubscription(req, auth.schoolId);
  if (!subCheck.allowed) {
    return sendJson(res, subCheck.statusCode || 402, { error: subCheck.error });
  }

  const ip = getClientIp(req);
  try {
    enforceRateLimit({
      bucket: "meetings",
      key: `${auth.userId}:${ip}`,
      limit: 40,
      windowMs: 60 * 60 * 1000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many meeting requests. Please wait a moment.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 16 * 1024);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, {
      error: err?.message || "Invalid JSON payload.",
    });
  }

  const action = String(body?.action || "").trim().toLowerCase();

  // Parent appointment booking & cancellation (strictly scoped to child's class teacher or school admin)
  if (action === "book_parent_appointment") {
    if (auth.portal !== "parent") {
      return sendJson(res, 403, { error: "Use the staff scheduler to create staff meetings." });
    }
    const studentId = String(body?.studentId || "").trim();
    const hostUserId = String(body?.hostUserId || "").trim();
    const recipientRole = String(body?.recipientRole || "teacher").trim().toLowerCase();
    const title = String(body?.title || "").trim().slice(0, 160);
    const description = String(body?.description || "").trim().slice(0, 600);
    const callMode = String(body?.callMode || "video").trim().toLowerCase();
    const scheduledForRaw = String(body?.scheduledFor || "").trim();

    if (!UUID_RE.test(studentId)) {
      return sendJson(res, 400, { error: "Choose your linked child for this appointment." });
    }
    if (!UUID_RE.test(hostUserId)) {
      return sendJson(res, 400, { error: "Choose a teacher or school administrator to book with." });
    }
    if (!["teacher", "admin"].includes(recipientRole)) {
      return sendJson(res, 400, { error: "Parents can only book with their child's teacher or a school admin." });
    }
    if (title.length < 2) {
      return sendJson(res, 400, { error: "Enter a short appointment topic (at least 2 characters)." });
    }
    if (!VALID_CALL_MODES.has(callMode)) {
      return sendJson(res, 400, { error: "Choose Video or Audio-Only mode." });
    }
    const dt = new Date(scheduledForRaw);
    if (!scheduledForRaw || Number.isNaN(dt.getTime())) {
      return sendJson(res, 400, { error: "Choose a valid appointment date and time." });
    }

    // Verify parent is linked to this student in auth.schoolId
    const parentContext = await resolveParentContext(req, auth);
    if (!parentContext.studentIds.includes(studentId)) {
      return sendJson(res, 403, { error: "You can only book appointments for children linked to your account." });
    }

    // Look up student's class
    const stRes = await fetch(
      `${url}/rest/v1/students?select=id,class_id,full_name&id=eq.${encodeURIComponent(
        studentId
      )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&active=eq.true&limit=1`,
      { headers }
    );
    const stRows = stRes.ok ? await stRes.json().catch(() => []) : [];
    const studentRow = Array.isArray(stRows) ? stRows[0] : null;
    if (!studentRow) {
      return sendJson(res, 404, { error: "Linked student record was not found." });
    }

    // Verify hostUserId via the strict recipient RPC (enforces child's class teacher or school admin)
    let eligibleRecipients = [];
    try {
      const rpcRes = await fetch(
        `${url}/rest/v1/rpc/schoolflow_parent_message_recipients_for_student`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            p_role: recipientRole,
            p_student_id: studentId,
            p_school_id: auth.schoolId,
          }),
        }
      );
      if (rpcRes.ok) {
        const rows = await rpcRes.json().catch(() => []);
        if (Array.isArray(rows)) eligibleRecipients = rows;
      }
    } catch {
      // Fallback check below
    }

    let matchedHost = eligibleRecipients.find((r) => r?.id === hostUserId) || null;
    if (!matchedHost && !eligibleRecipients.length) {
      // Fallback verification against legacy RPC / classes table if new RPC not applied yet
      if (recipientRole === "teacher") {
        if (!studentRow.class_id) {
          return sendJson(res, 400, { error: "Your child is not assigned to a class teacher yet." });
        }
        const clsRes = await fetch(
          `${url}/rest/v1/classes?select=id,teacher_id&id=eq.${encodeURIComponent(
            studentRow.class_id
          )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1`,
          { headers }
        );
        const clsRows = clsRes.ok ? await clsRes.json().catch(() => []) : [];
        if (!clsRows[0] || clsRows[0].teacher_id !== hostUserId) {
          return sendJson(res, 403, {
            error: "Parents can only book appointments with teachers assigned to their child's class.",
          });
        }
      }
      const legacyRpcRes = await fetch(`${url}/rest/v1/rpc/schoolflow_parent_message_recipients`, {
        method: "POST",
        headers,
        body: JSON.stringify({ p_role: recipientRole }),
      });
      const legacyRows = legacyRpcRes.ok ? await legacyRpcRes.json().catch(() => []) : [];
      matchedHost = (Array.isArray(legacyRows) ? legacyRows : []).find((r) => r?.id === hostUserId) || null;
    }

    if (!matchedHost) {
      return sendJson(res, 403, {
        error:
          recipientRole === "teacher"
            ? "Parents can only book video appointments with teachers assigned to their child's class."
            : "Selected school administrator was not found in your school.",
      });
    }

    const hostRole = ["admin", "head_teacher", "teacher"].includes(String(matchedHost.role || "").toLowerCase())
      ? String(matchedHost.role).toLowerCase()
      : recipientRole === "admin"
        ? "admin"
        : "teacher";
    const hostName = String(matchedHost.full_name || (hostRole === "teacher" ? "Class Teacher" : "School Admin")).trim();
    const nowIso = new Date().toISOString();
    const bookedByNote = auth.fullName || auth.email || "Parent";
    const fullDescription = description
      ? `${description} (Requested by ${bookedByNote})`.slice(0, 600)
      : `Requested by ${bookedByNote}`.slice(0, 600);

    const row = {
      id: crypto.randomUUID(),
      school_id: auth.schoolId,
      title,
      description: fullDescription,
      host_user_id: hostUserId,
      host_name: hostName,
      host_role: hostRole,
      audience_type: "direct_parent",
      class_id: studentRow.class_id || null,
      student_id: studentId,
      target_user_id: auth.userId,
      call_mode: callMode,
      status: "scheduled",
      scheduled_for: dt.toISOString(),
      started_at: null,
      ended_at: null,
      external_url: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    // 1) Try direct table insert (succeeds with service-role key or updated RLS policy)
    try {
      const dbRes = await fetch(`${url}/rest/v1/school_meetings`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(row),
      });
      if (dbRes.ok) {
        const inserted = await dbRes.json().catch(() => [row]);
        return sendJson(res, 201, { meeting: inserted[0] || row, storage: "supabase" });
      }
      const errText = await dbRes.text().catch(() => "");
      const isRlsDenied = dbRes.status === 403 || errText.includes("42501") || errText.includes("row-level security");
      if (isRlsDenied) {
        // 2) Try dedicated SECURITY DEFINER RPC for parent booking
        const bookRpcRes = await fetch(`${url}/rest/v1/rpc/schoolflow_book_parent_appointment`, {
          method: "POST",
          headers,
          body: JSON.stringify({
            p_school_id: auth.schoolId,
            p_student_id: studentId,
            p_host_user_id: hostUserId,
            p_recipient_role: recipientRole,
            p_title: title,
            p_description: fullDescription,
            p_call_mode: callMode,
            p_scheduled_for: dt.toISOString(),
          }),
        });
        if (bookRpcRes.ok) {
          const booked = await bookRpcRes.json().catch(() => null);
          const meetingObj = Array.isArray(booked) ? booked[0] : booked;
          if (meetingObj?.id) {
            return sendJson(res, 201, { meeting: meetingObj, storage: "supabase" });
          }
        }
        // Graceful fallback until parent booking SQL migration is applied
        const list = fallbackMeetingsBySchool.get(auth.schoolId) || [];
        list.unshift(row);
        fallbackMeetingsBySchool.set(auth.schoolId, list);
        return sendJson(res, 201, { meeting: row, storage: "preview_fallback" });
      }
      if (!isMissingTableError(dbRes.status, errText)) {
        return sendJson(res, 502, { error: "Could not save your appointment right now." });
      }
    } catch {
      // Fallback below
    }

    const list = fallbackMeetingsBySchool.get(auth.schoolId) || [];
    list.unshift(row);
    fallbackMeetingsBySchool.set(auth.schoolId, list);
    return sendJson(res, 201, { meeting: row, storage: "preview_fallback" });
  }

  if (action === "cancel_parent_appointment") {
    if (auth.portal !== "parent") {
      return sendJson(res, 403, { error: "Only parents can use this cancellation endpoint." });
    }
    const meetingId = String(body?.id || "").trim();
    if (!UUID_RE.test(meetingId)) {
      return sendJson(res, 400, { error: "Invalid appointment ID." });
    }
    const nowIso = new Date().toISOString();
    try {
      const upRes = await fetch(
        `${url}/rest/v1/school_meetings?id=eq.${encodeURIComponent(
          meetingId
        )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&target_user_id=eq.${encodeURIComponent(
          auth.userId
        )}&status=eq.scheduled`,
        {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify({ status: "cancelled", updated_at: nowIso }),
        }
      );
      if (upRes.ok) {
        const rows = await upRes.json().catch(() => []);
        if (Array.isArray(rows) && rows[0]) {
          return sendJson(res, 200, { meeting: rows[0], storage: "supabase" });
        }
      }
    } catch {
      // Fallback below
    }
    const list = fallbackMeetingsBySchool.get(auth.schoolId) || [];
    const idx = list.findIndex(
      (m) => m.id === meetingId && m.target_user_id === auth.userId && m.status === "scheduled"
    );
    if (idx !== -1) {
      list[idx] = { ...list[idx], status: "cancelled", updated_at: nowIso };
      fallbackMeetingsBySchool.set(auth.schoolId, list);
      return sendJson(res, 200, { meeting: list[idx], storage: "preview_fallback" });
    }
    return sendJson(res, 404, { error: "Scheduled appointment not found or already started." });
  }

  // Remaining POST mutations — Staff only (Admin, Head Teacher, Teacher)
  if (auth.portal !== "staff" || !["admin", "head_teacher", "teacher"].includes(auth.role)) {
    return sendJson(res, 403, {
      error: "Only school staff and administrators can create or manage staff/school meetings.",
    });
  }

  async function verifyClassOwnership(classId) {
    if (!UUID_RE.test(classId)) return { ok: false, status: 400, error: "Choose a valid class." };
    const clsRes = await fetch(
      `${url}/rest/v1/classes?select=id,school_id,teacher_id&id=eq.${encodeURIComponent(
        classId
      )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1`,
      { headers }
    );
    const rows = clsRes.ok ? await clsRes.json().catch(() => []) : [];
    if (!rows[0]) return { ok: false, status: 404, error: "Class not found in your school." };
    if (auth.role === "teacher" && rows[0].teacher_id !== auth.userId) {
      return {
        ok: false,
        status: 403,
        error: "Teachers can only schedule class meetings for their assigned class.",
      };
    }
    return { ok: true, row: rows[0] };
  }

  async function verifyStudentOwnership(studentId) {
    if (!UUID_RE.test(studentId)) return { ok: false, status: 400, error: "Choose a valid student." };
    const stRes = await fetch(
      `${url}/rest/v1/students?select=id,school_id,class_id&id=eq.${encodeURIComponent(
        studentId
      )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1`,
      { headers }
    );
    const rows = stRes.ok ? await stRes.json().catch(() => []) : [];
    if (!rows[0]) return { ok: false, status: 404, error: "Student not found in your school." };
    if (auth.role === "teacher") {
      if (!rows[0].class_id) {
        return {
          ok: false,
          status: 403,
          error: "Teachers can only meet parents of students in their assigned class.",
        };
      }
      const clsCheck = await verifyClassOwnership(rows[0].class_id);
      if (!clsCheck.ok) {
        return {
          ok: false,
          status: 403,
          error: "Teachers can only meet parents of students in their assigned class.",
        };
      }
    }
    return { ok: true, row: rows[0] };
  }

  if (action === "create") {
    const title = String(body?.title || "").trim().slice(0, 160);
    const description = String(body?.description || "").trim().slice(0, 600);
    const audienceType = String(body?.audienceType || "staff_only").trim().toLowerCase();
    const callMode = String(body?.callMode || "video").trim().toLowerCase();
    const startNow = Boolean(body?.startNow);
    const classIdRaw = String(body?.classId || "").trim();
    const studentIdRaw = String(body?.studentId || "").trim();
    const targetUserIdRaw = String(body?.targetUserId || "").trim();
    const scheduledForRaw = String(body?.scheduledFor || "").trim();

    if (title.length < 2) {
      return sendJson(res, 400, { error: "Enter a meeting title (at least 2 characters)." });
    }
    if (!VALID_AUDIENCES.has(audienceType)) {
      return sendJson(res, 400, { error: "Choose a valid meeting audience." });
    }
    if (!VALID_CALL_MODES.has(callMode)) {
      return sendJson(res, 400, { error: "Choose Video or Audio-Only mode." });
    }
    if (audienceType === "school_community" && auth.role === "teacher") {
      return sendJson(res, 403, {
        error: "Only School Admins or Head Teachers can create whole-school PTA meetings.",
      });
    }

    const urlCheck = validateExternalMeetingUrl(body?.externalUrl);
    if (!urlCheck.ok) {
      return sendJson(res, 400, { error: urlCheck.error });
    }

    let classId = null;
    let studentId = null;
    let targetUserId = null;

    if (audienceType === "class_parents") {
      const clsCheck = await verifyClassOwnership(classIdRaw);
      if (!clsCheck.ok) return sendJson(res, clsCheck.status, { error: clsCheck.error });
      classId = classIdRaw;
    } else if (audienceType === "direct_parent") {
      if (studentIdRaw) {
        const stCheck = await verifyStudentOwnership(studentIdRaw);
        if (!stCheck.ok) return sendJson(res, stCheck.status, { error: stCheck.error });
        studentId = studentIdRaw;
        classId = stCheck.row.class_id || null;
      }
      if (targetUserIdRaw) {
        if (!UUID_RE.test(targetUserIdRaw)) {
          return sendJson(res, 400, { error: "Invalid parent recipient selected." });
        }
        // Verify target parent is linked to this school (and to studentId if provided).
        let gUrl = `${url}/rest/v1/student_guardians?select=guardian_user_id,student_id&school_id=eq.${encodeURIComponent(
          auth.schoolId
        )}&guardian_user_id=eq.${encodeURIComponent(targetUserIdRaw)}`;
        if (studentId) gUrl += `&student_id=eq.${encodeURIComponent(studentId)}`;
        gUrl += "&limit=1";
        const gRes = await fetch(gUrl, { headers });
        const gRows = gRes.ok ? await gRes.json().catch(() => []) : [];
        if (!gRows[0]) {
          return sendJson(res, 400, {
            error: "Selected parent is not linked to that student in your school.",
          });
        }
        targetUserId = targetUserIdRaw;
      }
      if (!studentId && !targetUserId) {
        return sendJson(res, 400, {
          error: "Select a student or parent for a direct parent meeting.",
        });
      }
    } else if (audienceType === "staff_only" && targetUserIdRaw) {
      if (!UUID_RE.test(targetUserIdRaw)) {
        return sendJson(res, 400, { error: "Invalid colleague selected." });
      }
      targetUserId = targetUserIdRaw;
    }

    let scheduledFor = null;
    if (scheduledForRaw) {
      const dt = new Date(scheduledForRaw);
      if (Number.isNaN(dt.getTime())) {
        return sendJson(res, 400, { error: "Enter a valid schedule date and time." });
      }
      scheduledFor = dt.toISOString();
    }

    const nowIso = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      school_id: auth.schoolId,
      title,
      description: description || null,
      host_user_id: auth.userId,
      host_name: auth.fullName || auth.email || "School Staff",
      host_role: auth.role,
      audience_type: audienceType,
      class_id: classId,
      student_id: studentId,
      target_user_id: targetUserId,
      call_mode: callMode,
      status: startNow ? "live" : "scheduled",
      scheduled_for: scheduledFor || nowIso,
      started_at: startNow ? nowIso : null,
      ended_at: null,
      external_url: urlCheck.value,
      created_at: nowIso,
      updated_at: nowIso,
    };

    try {
      const dbRes = await fetch(`${url}/rest/v1/school_meetings`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(row),
      });
      if (dbRes.ok) {
        const inserted = await dbRes.json().catch(() => [row]);
        const savedMeeting = inserted[0] || row;
        const notifications = startNow
          ? await dispatchMeetingStartedNotifications({
              req,
              auth,
              meeting: savedMeeting,
              storage: "supabase",
            })
          : { recipientsNotified: 0, storage: "not_live" };
        return sendJson(res, 201, { meeting: savedMeeting, storage: "supabase", notifications });
      }
      const errText = await dbRes.text().catch(() => "");
      if (!shouldFallbackFromDbError(dbRes.status, errText)) {
        console.warn("[SchoolFlow Meetings] POST create unexpected DB status:", dbRes.status, errText.slice(0, 180));
        return sendJson(res, 502, { error: "Could not save meeting right now." });
      }
    } catch {
      // Fallback below
    }

    const list = fallbackMeetingsBySchool.get(auth.schoolId) || [];
    list.unshift(row);
    fallbackMeetingsBySchool.set(auth.schoolId, list);
    const notifications = startNow
      ? await dispatchMeetingStartedNotifications({
          req,
          auth,
          meeting: row,
          storage: "preview_fallback",
        })
      : { recipientsNotified: 0, storage: "not_live" };
    return sendJson(res, 201, { meeting: row, storage: "preview_fallback", notifications });
  }

  if (["start", "end", "cancel", "reschedule"].includes(action)) {
    const meetingId = String(body?.id || "").trim();
    if (!UUID_RE.test(meetingId)) {
      return sendJson(res, 400, { error: "Invalid meeting ID." });
    }

    const nowIso = new Date().toISOString();
    let patch;
    if (action === "start") {
      patch = { status: "live", started_at: nowIso, ended_at: null, updated_at: nowIso };
    } else if (action === "end") {
      patch = { status: "ended", ended_at: nowIso, updated_at: nowIso };
    } else if (action === "cancel") {
      patch = { status: "cancelled", updated_at: nowIso };
    } else {
      const scheduledForRaw = String(body?.scheduledFor || "").trim();
      if (!scheduledForRaw) {
        return sendJson(res, 400, { error: "Choose a new date and time to reschedule." });
      }
      const dt = new Date(scheduledForRaw);
      if (Number.isNaN(dt.getTime())) {
        return sendJson(res, 400, { error: "Enter a valid reschedule date and time." });
      }
      patch = {
        scheduled_for: dt.toISOString(),
        status: "scheduled",
        started_at: null,
        ended_at: null,
        updated_at: nowIso,
      };
      if (typeof body?.title === "string" && body.title.trim().length >= 2) {
        patch.title = body.title.trim().slice(0, 160);
      }
      if (typeof body?.description === "string") {
        patch.description = body.description.trim().slice(0, 600) || null;
      }
      if (typeof body?.callMode === "string" && VALID_CALL_MODES.has(body.callMode.trim().toLowerCase())) {
        patch.call_mode = body.callMode.trim().toLowerCase();
      }
    }

    const fallbackList = fallbackMeetingsBySchool.get(auth.schoolId) || [];
    const fallbackIdx = fallbackList.findIndex((m) => m.id === meetingId);

    try {
      const findRes = await fetch(
        `${url}/rest/v1/school_meetings?select=*&id=eq.${encodeURIComponent(
          meetingId
        )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1`,
        { headers }
      );
      if (findRes.ok) {
        const rows = await findRes.json().catch(() => []);
        const existing = Array.isArray(rows) ? rows[0] : null;
        if (existing) {
          if (auth.role === "teacher" && existing.host_user_id !== auth.userId) {
            return sendJson(res, 403, { error: "Only the meeting host or a school admin can manage this meeting." });
          }

          const transitionedToLive = action === "start" && existing.status !== "live";
          const upRes = await fetch(
            `${url}/rest/v1/school_meetings?id=eq.${encodeURIComponent(
              meetingId
            )}&school_id=eq.${encodeURIComponent(auth.schoolId)}`,
            {
              method: "PATCH",
              headers: { ...headers, Prefer: "return=representation" },
              body: JSON.stringify(patch),
            }
          );
          if (upRes.ok) {
            const updated = await upRes.json().catch(() => [{ ...existing, ...patch }]);
            const savedMeeting = updated[0] || { ...existing, ...patch };
            const notifications = transitionedToLive
              ? await dispatchMeetingStartedNotifications({
                  req,
                  auth,
                  meeting: savedMeeting,
                  storage: "supabase",
                })
              : { recipientsNotified: 0, skippedDuplicate: action === "start" };
            return sendJson(res, 200, { meeting: savedMeeting, storage: "supabase", notifications });
          }
          const errText = await upRes.text().catch(() => "");
          if (!shouldFallbackFromDbError(upRes.status, errText)) {
            console.warn("[SchoolFlow Meetings] PATCH unexpected DB status:", upRes.status, errText.slice(0, 180));
            return sendJson(res, 502, { error: "Could not update meeting status." });
          }
          // Fall through to in-memory update if RLS denied updating an existing meeting
          const updatedFallback = { ...existing, ...patch };
          if (fallbackIdx !== -1) {
            fallbackList[fallbackIdx] = updatedFallback;
          } else {
            fallbackList.unshift(updatedFallback);
          }
          fallbackMeetingsBySchool.set(auth.schoolId, fallbackList);
          const notifications = transitionedToLive
            ? await dispatchMeetingStartedNotifications({
                req,
                auth,
                meeting: updatedFallback,
                storage: "preview_fallback",
              })
            : { recipientsNotified: 0, skippedDuplicate: action === "start" };
          return sendJson(res, 200, { meeting: updatedFallback, storage: "preview_fallback", notifications });
        }
        if (fallbackIdx === -1) {
          return sendJson(res, 404, { error: "Meeting not found in your school." });
        }
      } else {
        const errText = await findRes.text().catch(() => "");
        if (!shouldFallbackFromDbError(findRes.status, errText)) {
          console.warn("[SchoolFlow Meetings] FIND unexpected DB status:", findRes.status, errText.slice(0, 180));
          return sendJson(res, 502, { error: "Could not verify meeting ownership." });
        }
      }
    } catch {
      // Fallback below
    }

    if (fallbackIdx === -1) return sendJson(res, 404, { error: "Meeting not found." });
    if (auth.role === "teacher" && fallbackList[fallbackIdx].host_user_id !== auth.userId) {
      return sendJson(res, 403, { error: "Only the meeting host or a school admin can manage this meeting." });
    }
    const prevFallbackStatus = fallbackList[fallbackIdx].status;
    const transitionedToLive = action === "start" && prevFallbackStatus !== "live";
    fallbackList[fallbackIdx] = { ...fallbackList[fallbackIdx], ...patch };
    fallbackMeetingsBySchool.set(auth.schoolId, fallbackList);
    const notifications = transitionedToLive
      ? await dispatchMeetingStartedNotifications({
          req,
          auth,
          meeting: fallbackList[fallbackIdx],
          storage: "preview_fallback",
        })
      : { recipientsNotified: 0, skippedDuplicate: action === "start" };
    return sendJson(res, 200, {
      meeting: fallbackList[fallbackIdx],
      storage: "preview_fallback",
      notifications,
    });
  }

  return sendJson(res, 400, { error: "Unsupported meetings action." });
}
