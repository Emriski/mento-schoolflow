// Zero-Cost SchoolFlow Meetings API (WebRTC Audio/Video + Optional External PTA Link)
// Role Permissions (enforced server-side + DB RLS + frontend):
// - Admins / Head Teachers: create, start, host, end, cancel, reschedule; invite staff, teachers,
//   parents, classes, whole school, or verified same-school students (by Student ID / admission number).
// - Teachers: create, start, host, end, cancel, reschedule meetings they host; can invite fellow
//   teachers/staff, parents (assigned class or linked parents), and verified same-school students
//   (by Student ID / admission number). Cannot host whole-school PTA (school_community).
// - Parents: CANNOT create, start, host, cancel, or invite anyone. Can ONLY view, join, leave,
//   and rejoin authorized/invited live meetings.
// - Students: CANNOT create, start, host, or invite anyone. Can ONLY view, join, leave,
//   and rejoin authorized/invited live meetings.
// - Leaving a live meeting NEVER ends the meeting, NEVER cancels the participant's invitation,
//   and NEVER re-triggers start notifications; participants can rejoin while the meeting is live.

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
const SAFE_STUDENT_CODE_RE = /^[a-zA-Z0-9._/-]{2,64}$/;

const VALID_AUDIENCES = new Set([
  "staff_only",
  "direct_parent",
  "class_parents",
  "school_community",
  "direct_student",
  "custom_invitees",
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
// meetingId -> Map<recipientUserId, invitationRow>
const fallbackInvitationsByMeeting = new Map();

export function __resetFallbackMeetingsForTests() {
  fallbackMeetingsBySchool.clear();
  fallbackInvitationsByMeeting.clear();
}

export function getFallbackMeetingsForSchool(schoolId) {
  return [...(fallbackMeetingsBySchool.get(schoolId) || [])];
}

export function getFallbackInvitationsForUser(schoolId, userId) {
  const out = [];
  for (const invMap of fallbackInvitationsByMeeting.values()) {
    const inv = invMap.get(userId);
    if (inv && inv.school_id === schoolId && inv.status === "active") {
      out.push(inv);
    }
  }
  return out;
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

function isCheckConstraintError(status, text) {
  if (status !== 400 && status !== 409) return false;
  const s = String(text || "").toLowerCase();
  return s.includes("23514") || s.includes("check constraint") || s.includes("audience_type");
}

function shouldFallbackFromDbError(status, text) {
  return isMissingTableError(status, text) || isRlsOrPermissionError(status, text) || isCheckConstraintError(status, text);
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

function upsertFallbackInvitation(inv) {
  if (!inv?.meeting_id || !inv?.recipient_user_id) return;
  let mMap = fallbackInvitationsByMeeting.get(inv.meeting_id);
  if (!mMap) {
    mMap = new Map();
    fallbackInvitationsByMeeting.set(inv.meeting_id, mMap);
  }
  const existing = mMap.get(inv.recipient_user_id);
  mMap.set(inv.recipient_user_id, existing ? { ...existing, ...inv } : inv);
}

function getFallbackMeetingInvitations(meetingId, schoolId) {
  const mMap = fallbackInvitationsByMeeting.get(meetingId);
  if (!mMap) return [];
  return [...mMap.values()].filter((inv) => !schoolId || inv.school_id === schoolId);
}

async function saveMeetingInvitations(req, invitations = []) {
  if (!Array.isArray(invitations) || !invitations.length) return [];
  for (const inv of invitations) {
    upsertFallbackInvitation(inv);
  }
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  try {
    const dbRes = await fetch(
      `${url}/rest/v1/school_meeting_invitations?on_conflict=meeting_id,recipient_user_id`,
      {
        method: "POST",
        headers: {
          ...headers,
          Prefer: "resolution=merge-duplicates,return=representation",
        },
        body: JSON.stringify(invitations),
      }
    );
    if (dbRes.ok) {
      const saved = await dbRes.json().catch(() => invitations);
      if (Array.isArray(saved)) {
        for (const s of saved) upsertFallbackInvitation(s);
        return saved;
      }
    }
  } catch {
    // Graceful fallback already stored in fallbackInvitationsByMeeting
  }
  return invitations;
}

async function fetchUserInvitationsMap(req, auth) {
  const byMeeting = new Map();
  // Seed from fallback first
  for (const inv of getFallbackInvitationsForUser(auth.schoolId, auth.userId)) {
    byMeeting.set(inv.meeting_id, inv);
  }
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  try {
    const res = await fetch(
      `${url}/rest/v1/school_meeting_invitations?select=*&school_id=eq.${encodeURIComponent(
        auth.schoolId
      )}&recipient_user_id=eq.${encodeURIComponent(auth.userId)}&limit=200`,
      { headers }
    );
    if (res.ok) {
      const rows = await res.json().catch(() => []);
      for (const r of Array.isArray(rows) ? rows : []) {
        if (r?.meeting_id) {
          byMeeting.set(r.meeting_id, r);
          upsertFallbackInvitation(r);
        }
      }
    }
  } catch {
    // Keep fallback invitations
  }
  return byMeeting;
}

async function fetchMeetingInvitationsList(req, schoolId, meetingId) {
  const byUser = new Map();
  for (const inv of getFallbackMeetingInvitations(meetingId, schoolId)) {
    byUser.set(inv.recipient_user_id, inv);
  }
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  try {
    const res = await fetch(
      `${url}/rest/v1/school_meeting_invitations?select=*&school_id=eq.${encodeURIComponent(
        schoolId
      )}&meeting_id=eq.${encodeURIComponent(meetingId)}&limit=200`,
      { headers }
    );
    if (res.ok) {
      const rows = await res.json().catch(() => []);
      for (const r of Array.isArray(rows) ? rows : []) {
        if (r?.recipient_user_id) {
          byUser.set(r.recipient_user_id, r);
          upsertFallbackInvitation(r);
        }
      }
    }
  } catch {
    // Keep fallback
  }
  return [...byUser.values()];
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

/**
 * Verifies a student by Student ID / admission number (student_code) or UUID strictly within
 * auth.schoolId. Rejects non-existent, inactive, or cross-school students.
 */
async function verifySameSchoolStudent(req, auth, rawIdentifier) {
  const identifier = String(rawIdentifier || "").trim();
  if (!identifier) {
    return { ok: false, status: 400, error: "Enter a student ID or admission number to verify." };
  }
  const isUuid = UUID_RE.test(identifier);
  if (!isUuid && !SAFE_STUDENT_CODE_RE.test(identifier)) {
    return {
      ok: false,
      status: 400,
      error: "Enter a valid student ID or admission number (letters, numbers, -, _, ., /).",
    };
  }

  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const filter = isUuid
    ? `id=eq.${encodeURIComponent(identifier)}`
    : `student_code=ilike.${encodeURIComponent(identifier)}`;
  const stRes = await fetch(
    `${url}/rest/v1/students?select=id,full_name,student_code,class_id,school_id,active&school_id=eq.${encodeURIComponent(
      auth.schoolId
    )}&active=eq.true&${filter}&limit=1`,
    { headers }
  );
  if (!stRes.ok) {
    return { ok: false, status: 502, error: "Could not verify student record right now." };
  }
  const stRows = await stRes.json().catch(() => []);
  const student = Array.isArray(stRows) ? stRows[0] : null;
  if (!student || student.school_id !== auth.schoolId || student.active === false) {
    return {
      ok: false,
      status: 404,
      error: `No active student matching "${identifier}" was found in your school.`,
    };
  }

  const [clsRes, linkRes] = await Promise.all([
    student.class_id
      ? fetch(
          `${url}/rest/v1/classes?select=id,name&id=eq.${encodeURIComponent(
            student.class_id
          )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1`,
          { headers }
        ).catch(() => null)
      : Promise.resolve(null),
    fetch(
      `${url}/rest/v1/student_user_links?select=user_id,student_id,status&school_id=eq.${encodeURIComponent(
        auth.schoolId
      )}&student_id=eq.${encodeURIComponent(student.id)}&status=eq.active&limit=1`,
      { headers }
    ).catch(() => null),
  ]);

  const clsRows = clsRes && clsRes.ok ? await clsRes.json().catch(() => []) : [];
  const linkRows = linkRes && linkRes.ok ? await linkRes.json().catch(() => []) : [];
  const className = (Array.isArray(clsRows) && clsRows[0]?.name) || "";
  const linkedUserId = (Array.isArray(linkRows) && linkRows[0]?.user_id) || null;

  return {
    ok: true,
    student: {
      id: student.id,
      fullName: student.full_name || "Student",
      studentCode: student.student_code || "",
      classId: student.class_id || null,
      className,
      userId: linkedUserId,
      hasPortalAccount: Boolean(linkedUserId),
    },
  };
}

async function verifySameSchoolStaffUser(req, auth, userId) {
  if (!UUID_RE.test(userId)) {
    return { ok: false, status: 400, error: "Invalid staff colleague selected." };
  }
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const [profRes, memRes] = await Promise.all([
    fetch(
      `${url}/rest/v1/profiles?select=id,full_name,email,role,school_id&id=eq.${encodeURIComponent(
        userId
      )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1`,
      { headers }
    ).catch(() => null),
    fetch(
      `${url}/rest/v1/school_memberships?select=user_id,role_key,school_id,status&user_id=eq.${encodeURIComponent(
        userId
      )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&status=eq.active&limit=1`,
      { headers }
    ).catch(() => null),
  ]);
  const pRows = profRes && profRes.ok ? await profRes.json().catch(() => []) : [];
  const mRows = memRes && memRes.ok ? await memRes.json().catch(() => []) : [];
  const prof = Array.isArray(pRows) ? pRows[0] : null;
  const mem = Array.isArray(mRows) ? mRows[0] : null;
  const role = String(mem?.role_key || prof?.role || "").toLowerCase();
  if ((!prof && !mem) || !["admin", "head_teacher", "teacher"].includes(role)) {
    return { ok: false, status: 404, error: "Selected colleague was not found in your school." };
  }
  return {
    ok: true,
    staff: {
      userId,
      role,
      fullName: prof?.full_name || prof?.email || "School Staff",
    },
  };
}

async function canUserViewMeeting(meeting, auth, { parentContext, teacherClassIds, myInvitations }) {
  if (!meeting || meeting.school_id !== auth.schoolId) return false;
  const myInv = myInvitations?.get(meeting.id) || null;
  const hasActiveInvite = Boolean(myInv && myInv.status === "active");

  if (auth.portal === "staff") {
    if (auth.role === "admin" || auth.role === "head_teacher") return true;
    if (meeting.host_user_id === auth.userId || meeting.target_user_id === auth.userId) return true;
    if (hasActiveInvite && meeting.status !== "cancelled") return true;
    if (meeting.audience_type === "staff_only" && !meeting.target_user_id) return true;
    if (meeting.audience_type === "school_community") return true;
    if (meeting.class_id && Array.isArray(teacherClassIds) && teacherClassIds.includes(meeting.class_id)) {
      return true;
    }
    return false;
  }

  if (auth.portal === "student") {
    if (meeting.status === "cancelled") return false;
    if (hasActiveInvite) return true;
    if (meeting.audience_type === "direct_student") {
      if (meeting.target_user_id && meeting.target_user_id === auth.userId) return true;
      if (meeting.student_id && auth.studentId && meeting.student_id === auth.studentId) return true;
    }
    if (meeting.audience_type === "school_community") return true;
    if (meeting.audience_type === "class_parents" && meeting.class_id && auth.classId) {
      return meeting.class_id === auth.classId;
    }
    return false;
  }

  // Parent portal: strictly invited meetings only.
  if (meeting.status === "cancelled") return false;
  if (hasActiveInvite) return true;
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

function enrichMeetingForUser(meeting, auth, myInvitations, meetingInvitesMap = null) {
  const inv = myInvitations?.get(meeting.id) || null;
  const hasJoined = Boolean(inv?.has_joined);
  const isInRoom = Boolean(inv?.is_in_room && meeting.status === "live");
  const canRejoin = meeting.status === "live" && hasJoined && !isInRoom;
  const out = {
    ...meeting,
    my_invitation: inv
      ? {
          status: inv.status,
          has_joined: hasJoined,
          is_in_room: isInRoom,
          joined_at: inv.joined_at || null,
          left_at: inv.left_at || null,
          student_code: inv.student_code || null,
        }
      : null,
    has_joined: hasJoined,
    is_in_room: isInRoom,
    can_rejoin: canRejoin,
  };
  const isHostOrAdmin =
    auth.portal === "staff" &&
    (auth.role === "admin" || auth.role === "head_teacher" || meeting.host_user_id === auth.userId);
  if (isHostOrAdmin && meetingInvitesMap) {
    const list = meetingInvitesMap.get(meeting.id) || [];
    out.invitees = list
      .filter((i) => i.status === "active" && i.recipient_user_id !== meeting.host_user_id)
      .map((i) => ({
        userId: i.recipient_user_id,
        role: i.recipient_role,
        name: i.recipient_name || "",
        studentCode: i.student_code || "",
        hasJoined: Boolean(i.has_joined),
        isInRoom: Boolean(i.is_in_room && meeting.status === "live"),
      }));
  }
  return out;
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

async function findMeetingInSchool(req, schoolId, meetingId) {
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const fallbackList = fallbackMeetingsBySchool.get(schoolId) || [];
  const fallbackMatch = fallbackList.find((m) => m.id === meetingId) || null;
  try {
    const res = await fetch(
      `${url}/rest/v1/school_meetings?select=*&id=eq.${encodeURIComponent(
        meetingId
      )}&school_id=eq.${encodeURIComponent(schoolId)}&limit=1`,
      { headers }
    );
    if (res.ok) {
      const rows = await res.json().catch(() => []);
      if (Array.isArray(rows) && rows[0]) {
        return { meeting: rows[0], storage: "supabase" };
      }
    }
  } catch {
    // Fall through to fallback list
  }
  if (fallbackMatch) return { meeting: fallbackMatch, storage: "preview_fallback" };
  return { meeting: null, storage: "none" };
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
    const [parentContext, teacherClassIds, myInvitations] = await Promise.all([
      auth.portal === "parent" ? resolveParentContext(req, auth) : Promise.resolve({ studentIds: [], classIds: [] }),
      auth.portal === "staff" ? resolveTeacherClassIds(req, auth) : Promise.resolve(null),
      fetchUserInvitationsMap(req, auth),
    ]);
    const fallbackList = fallbackMeetingsBySchool.get(auth.schoolId) || [];

    let rawMeetings = fallbackList;
    let storage = "preview_fallback";
    try {
      const dbRes = await fetch(
        `${url}/rest/v1/school_meetings?select=*&school_id=eq.${encodeURIComponent(
          auth.schoolId
        )}&order=created_at.desc&limit=100`,
        { headers }
      );
      if (dbRes.ok) {
        const rows = await dbRes.json().catch(() => []);
        rawMeetings = mergeMeetingLists(rows, fallbackList);
        storage = fallbackList.length && !(Array.isArray(rows) && rows.length) ? "preview_fallback" : "supabase";
      } else {
        const errText = await dbRes.text().catch(() => "");
        if (!shouldFallbackFromDbError(dbRes.status, errText)) {
          console.warn("[SchoolFlow Meetings] GET unexpected DB status:", dbRes.status, errText.slice(0, 180));
          return sendJson(res, 502, { error: "Could not load school meetings right now." });
        }
      }
    } catch {
      // Fallback already populated
    }

    const visible = [];
    for (const m of rawMeetings) {
      if (await canUserViewMeeting(m, auth, { parentContext, teacherClassIds, myInvitations })) {
        visible.push(m);
      }
    }

    // For staff hosts/admins, attach invitee summaries for their visible meetings
    let meetingInvitesMap = null;
    if (auth.portal === "staff" && visible.length) {
      meetingInvitesMap = new Map();
      const ids = visible.map((m) => m.id);
      for (const id of ids) {
        const fb = getFallbackMeetingInvitations(id, auth.schoolId);
        if (fb.length) meetingInvitesMap.set(id, fb);
      }
      try {
        const invRes = await fetch(
          `${url}/rest/v1/school_meeting_invitations?select=*&school_id=eq.${encodeURIComponent(
            auth.schoolId
          )}&meeting_id=in.(${ids.map(encodeURIComponent).join(",")})&status=eq.active&limit=500`,
          { headers }
        );
        if (invRes.ok) {
          const invRows = await invRes.json().catch(() => []);
          for (const inv of Array.isArray(invRows) ? invRows : []) {
            if (!inv?.meeting_id) continue;
            const list = meetingInvitesMap.get(inv.meeting_id) || [];
            if (!list.some((x) => x.recipient_user_id === inv.recipient_user_id)) {
              list.push(inv);
              meetingInvitesMap.set(inv.meeting_id, list);
            }
          }
        }
      } catch {
        // Fallback already attached
      }
    }

    const enriched = sortMeetings(visible).map((m) =>
      enrichMeetingForUser(m, auth, myInvitations, meetingInvitesMap)
    );
    return sendJson(res, 200, { meetings: enriched, storage });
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
      limit: 60,
      windowMs: 60 * 60 * 1000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many meeting requests. Please wait a moment.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 24 * 1024);
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, {
      error: err?.message || "Invalid JSON payload.",
    });
  }

  const action = String(body?.action || "").trim().toLowerCase();

  // ── Participant Join / Leave (allowed for ALL authorized roles: admin, head_teacher, teacher, parent, student) ──
  // Leaving NEVER ends the meeting, NEVER cancels the invitation, and NEVER sends repeat start notifications.
  if (action === "join" || action === "leave") {
    const meetingId = String(body?.id || body?.meetingId || "").trim();
    if (!UUID_RE.test(meetingId)) {
      return sendJson(res, 400, { error: "Invalid meeting ID." });
    }
    const { meeting } = await findMeetingInSchool(req, auth.schoolId, meetingId);
    if (!meeting) {
      return sendJson(res, 404, { error: "Meeting not found in your school." });
    }

    const [parentContext, teacherClassIds, myInvitations] = await Promise.all([
      auth.portal === "parent" ? resolveParentContext(req, auth) : Promise.resolve({ studentIds: [], classIds: [] }),
      auth.portal === "staff" ? resolveTeacherClassIds(req, auth) : Promise.resolve(null),
      fetchUserInvitationsMap(req, auth),
    ]);

    const allowed = await canUserViewMeeting(meeting, auth, {
      parentContext,
      teacherClassIds,
      myInvitations,
    });
    if (!allowed) {
      return sendJson(res, 403, { error: "You are not an authorized participant for this meeting." });
    }

    const nowIso = new Date().toISOString();
    const existingInv = myInvitations.get(meeting.id) || null;

    if (action === "join") {
      if (meeting.status !== "live") {
        return sendJson(res, 409, {
          error:
            meeting.status === "ended"
              ? "This meeting has already ended."
              : meeting.status === "cancelled"
                ? "This meeting was cancelled."
                : "This meeting has not started yet.",
        });
      }
      const nextInv = {
        id: existingInv?.id || crypto.randomUUID(),
        school_id: auth.schoolId,
        meeting_id: meeting.id,
        recipient_user_id: auth.userId,
        recipient_role:
          auth.portal === "parent"
            ? "parent"
            : auth.portal === "student"
              ? "student"
              : ["admin", "head_teacher", "teacher"].includes(auth.role)
                ? auth.role
                : "teacher",
        student_id: existingInv?.student_id || auth.studentId || null,
        student_code: existingInv?.student_code || null,
        recipient_name: existingInv?.recipient_name || auth.fullName || auth.email || "Participant",
        invited_by_user_id: existingInv?.invited_by_user_id || meeting.host_user_id || null,
        status: "active",
        has_joined: true,
        is_in_room: true,
        joined_at: existingInv?.joined_at || nowIso,
        left_at: existingInv?.left_at || null,
        created_at: existingInv?.created_at || nowIso,
        updated_at: nowIso,
      };
      await saveMeetingInvitations(req, [nextInv]);
      return sendJson(res, 200, {
        ok: true,
        meeting,
        participation: {
          status: "active",
          hasJoined: true,
          isInRoom: true,
          canRejoin: false,
          joinedAt: nextInv.joined_at,
        },
      });
    }

    // action === "leave":
    // Strictly preserve meeting.status (remains live) and invitation status ("active"),
    // set has_joined=true, is_in_room=false, left_at=now, allowing rejoin while live!
    const nextInv = {
      id: existingInv?.id || crypto.randomUUID(),
      school_id: auth.schoolId,
      meeting_id: meeting.id,
      recipient_user_id: auth.userId,
      recipient_role:
        auth.portal === "parent"
          ? "parent"
          : auth.portal === "student"
            ? "student"
            : ["admin", "head_teacher", "teacher"].includes(auth.role)
              ? auth.role
              : "teacher",
      student_id: existingInv?.student_id || auth.studentId || null,
      student_code: existingInv?.student_code || null,
      recipient_name: existingInv?.recipient_name || auth.fullName || auth.email || "Participant",
      invited_by_user_id: existingInv?.invited_by_user_id || meeting.host_user_id || null,
      status: existingInv?.status === "cancelled" ? "cancelled" : "active",
      has_joined: true,
      is_in_room: false,
      joined_at: existingInv?.joined_at || nowIso,
      left_at: nowIso,
      created_at: existingInv?.created_at || nowIso,
      updated_at: nowIso,
    };
    await saveMeetingInvitations(req, [nextInv]);
    return sendJson(res, 200, {
      ok: true,
      meeting,
      participation: {
        status: nextInv.status,
        hasJoined: true,
        isInRoom: false,
        canRejoin: meeting.status === "live" && nextInv.status === "active",
        leftAt: nowIso,
      },
    });
  }

  // Explicitly block parents & students from creating, booking, starting, hosting, cancelling, or inviting
  if (action === "book_parent_appointment" || action === "cancel_parent_appointment") {
    return sendJson(res, 403, {
      error: "Parents cannot create, start, cancel, or host meetings. You can only join meetings you are invited to.",
    });
  }

  // Remaining POST actions — Staff hosts only (Admin, Head Teacher, Teacher)
  if (auth.portal !== "staff" || !["admin", "head_teacher", "teacher"].includes(auth.role)) {
    return sendJson(res, 403, {
      error:
        auth.portal === "parent"
          ? "Parents cannot create, start, host, or invite participants to meetings."
          : "Only authorized teachers and school administrators can create or manage meetings.",
    });
  }

  // ── Verify student by Student ID / Admission Number (same school only) ──
  if (action === "verify_student") {
    const rawCode = body?.studentCode || body?.studentId || body?.identifier || "";
    const verified = await verifySameSchoolStudent(req, auth, rawCode);
    if (!verified.ok) {
      return sendJson(res, verified.status || 404, { error: verified.error });
    }
    return sendJson(res, 200, { ok: true, student: verified.student });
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

  async function verifyStudentOwnershipForParentMeeting(studentId) {
    if (!UUID_RE.test(studentId)) return { ok: false, status: 400, error: "Choose a valid student." };
    const stRes = await fetch(
      `${url}/rest/v1/students?select=id,school_id,class_id,full_name,student_code&id=eq.${encodeURIComponent(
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
    const studentCodeRaw = String(body?.studentCode || "").trim();
    const targetUserIdRaw = String(body?.targetUserId || "").trim();
    const scheduledForRaw = String(body?.scheduledFor || "").trim();

    const rawInvitedStudentIdentifiers = Array.isArray(body?.invitedStudents)
      ? body.invitedStudents
          .map((item) => (typeof item === "string" ? item : item?.studentCode || item?.studentId || item?.id || ""))
          .filter(Boolean)
          .slice(0, 30)
      : [];
    const rawInvitedStaffIds = Array.isArray(body?.invitedStaffUserIds)
      ? [...new Set(body.invitedStaffUserIds.map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 30)
      : [];
    const rawInvitedParentIds = Array.isArray(body?.invitedParentUserIds)
      ? [...new Set(body.invitedParentUserIds.map((x) => String(x || "").trim()).filter(Boolean))].slice(0, 30)
      : [];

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
    const nowIso = new Date().toISOString();
    const meetingId = crypto.randomUUID();
    const invitationsToPersist = new Map(); // recipientUserId -> invitationRow
    const unlinkedStudents = [];

    const addInvitation = ({
      recipientUserId,
      recipientRole,
      recipientName = "",
      invStudentId = null,
      invStudentCode = null,
    }) => {
      if (!recipientUserId || recipientUserId === auth.userId) return;
      if (invitationsToPersist.has(recipientUserId)) return;
      invitationsToPersist.set(recipientUserId, {
        id: crypto.randomUUID(),
        school_id: auth.schoolId,
        meeting_id: meetingId,
        recipient_user_id: recipientUserId,
        recipient_role: recipientRole,
        student_id: invStudentId,
        student_code: invStudentCode,
        recipient_name: recipientName || null,
        invited_by_user_id: auth.userId,
        status: "active",
        has_joined: false,
        is_in_room: false,
        joined_at: null,
        left_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      });
    };

    if (audienceType === "class_parents") {
      const clsCheck = await verifyClassOwnership(classIdRaw);
      if (!clsCheck.ok) return sendJson(res, clsCheck.status, { error: clsCheck.error });
      classId = classIdRaw;
    } else if (audienceType === "direct_parent") {
      if (studentIdRaw) {
        const stCheck = await verifyStudentOwnershipForParentMeeting(studentIdRaw);
        if (!stCheck.ok) return sendJson(res, stCheck.status, { error: stCheck.error });
        studentId = studentIdRaw;
        classId = stCheck.row.class_id || null;
      }
      if (targetUserIdRaw) {
        if (!UUID_RE.test(targetUserIdRaw)) {
          return sendJson(res, 400, { error: "Invalid parent recipient selected." });
        }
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
        addInvitation({
          recipientUserId: targetUserId,
          recipientRole: "parent",
          invStudentId: studentId || gRows[0].student_id || null,
        });
      }
      if (studentId && !targetUserId) {
        const gRes = await fetch(
          `${url}/rest/v1/student_guardians?select=guardian_user_id,student_id&school_id=eq.${encodeURIComponent(
            auth.schoolId
          )}&student_id=eq.${encodeURIComponent(studentId)}&guardian_user_id=not.is.null`,
          { headers }
        );
        const gRows = gRes.ok ? await gRes.json().catch(() => []) : [];
        for (const g of Array.isArray(gRows) ? gRows : []) {
          if (g?.guardian_user_id) {
            addInvitation({
              recipientUserId: g.guardian_user_id,
              recipientRole: "parent",
              invStudentId: studentId,
            });
          }
        }
      }
      if (!studentId && !targetUserId) {
        return sendJson(res, 400, {
          error: "Select a student or parent for a direct parent meeting.",
        });
      }
    } else if (audienceType === "direct_student") {
      const identifiers = [
        ...rawInvitedStudentIdentifiers,
        ...(studentCodeRaw ? [studentCodeRaw] : []),
        ...(studentIdRaw ? [studentIdRaw] : []),
      ];
      if (!identifiers.length) {
        return sendJson(res, 400, {
          error: "Enter and verify at least one student ID or admission number.",
        });
      }
      const seenStudentIds = new Set();
      for (const ident of identifiers) {
        const verified = await verifySameSchoolStudent(req, auth, ident);
        if (!verified.ok) {
          return sendJson(res, verified.status || 404, { error: verified.error });
        }
        const st = verified.student;
        if (seenStudentIds.has(st.id)) continue;
        seenStudentIds.add(st.id);
        if (!studentId) {
          studentId = st.id;
          classId = st.classId || null;
        }
        if (st.userId) {
          if (!targetUserId) targetUserId = st.userId;
          addInvitation({
            recipientUserId: st.userId,
            recipientRole: "student",
            recipientName: st.fullName,
            invStudentId: st.id,
            invStudentCode: st.studentCode,
          });
        } else {
          unlinkedStudents.push({ id: st.id, fullName: st.fullName, studentCode: st.studentCode });
        }
      }
    } else if (audienceType === "staff_only" && targetUserIdRaw) {
      const verifiedStaff = await verifySameSchoolStaffUser(req, auth, targetUserIdRaw);
      if (!verifiedStaff.ok) {
        return sendJson(res, verifiedStaff.status || 400, { error: verifiedStaff.error });
      }
      targetUserId = verifiedStaff.staff.userId;
      addInvitation({
        recipientUserId: verifiedStaff.staff.userId,
        recipientRole: verifiedStaff.staff.role,
        recipientName: verifiedStaff.staff.fullName,
      });
    }

    // Additional explicit invitees (supported on custom_invitees AND as add-on invitees on any staff/class/parent/student meeting)
    if (audienceType !== "direct_student" && rawInvitedStudentIdentifiers.length) {
      for (const ident of rawInvitedStudentIdentifiers) {
        const verified = await verifySameSchoolStudent(req, auth, ident);
        if (!verified.ok) {
          return sendJson(res, verified.status || 404, { error: verified.error });
        }
        const st = verified.student;
        if (st.userId) {
          addInvitation({
            recipientUserId: st.userId,
            recipientRole: "student",
            recipientName: st.fullName,
            invStudentId: st.id,
            invStudentCode: st.studentCode,
          });
        } else {
          unlinkedStudents.push({ id: st.id, fullName: st.fullName, studentCode: st.studentCode });
        }
      }
    }

    for (const staffUid of rawInvitedStaffIds) {
      const verifiedStaff = await verifySameSchoolStaffUser(req, auth, staffUid);
      if (!verifiedStaff.ok) {
        return sendJson(res, verifiedStaff.status || 400, { error: verifiedStaff.error });
      }
      addInvitation({
        recipientUserId: verifiedStaff.staff.userId,
        recipientRole: verifiedStaff.staff.role,
        recipientName: verifiedStaff.staff.fullName,
      });
    }

    for (const parentUid of rawInvitedParentIds) {
      if (!UUID_RE.test(parentUid)) {
        return sendJson(res, 400, { error: "Invalid invited parent selected." });
      }
      const gRes = await fetch(
        `${url}/rest/v1/student_guardians?select=guardian_user_id,student_id&school_id=eq.${encodeURIComponent(
          auth.schoolId
        )}&guardian_user_id=eq.${encodeURIComponent(parentUid)}&limit=1`,
        { headers }
      );
      const gRows = gRes.ok ? await gRes.json().catch(() => []) : [];
      if (!gRows[0]) {
        return sendJson(res, 404, { error: "Invited parent is not linked to any student in your school." });
      }
      addInvitation({
        recipientUserId: parentUid,
        recipientRole: "parent",
        invStudentId: gRows[0].student_id || null,
      });
    }

    if (audienceType === "custom_invitees" && !invitationsToPersist.size && !unlinkedStudents.length) {
      return sendJson(res, 400, {
        error: "Add at least one teacher, parent, or verified student to invite.",
      });
    }

    let scheduledFor = null;
    if (scheduledForRaw) {
      const dt = new Date(scheduledForRaw);
      if (Number.isNaN(dt.getTime())) {
        return sendJson(res, 400, { error: "Enter a valid schedule date and time." });
      }
      scheduledFor = dt.toISOString();
    }

    const row = {
      id: meetingId,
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

    const invitationsList = [...invitationsToPersist.values()];
    const explicitRecipientIds = invitationsList.map((i) => i.recipient_user_id);

    try {
      const dbRes = await fetch(`${url}/rest/v1/school_meetings`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(row),
      });
      if (dbRes.ok) {
        const inserted = await dbRes.json().catch(() => [row]);
        const savedMeeting = inserted[0] || row;
        if (invitationsList.length) {
          await saveMeetingInvitations(req, invitationsList);
        }
        const notifications = startNow
          ? await dispatchMeetingStartedNotifications({
              req,
              auth,
              meeting: savedMeeting,
              storage: "supabase",
              explicitRecipientIds,
            })
          : { recipientsNotified: 0, storage: "not_live" };
        return sendJson(res, 201, {
          meeting: savedMeeting,
          invitationsCount: invitationsList.length,
          unlinkedStudents,
          storage: "supabase",
          notifications,
        });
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
    if (invitationsList.length) {
      await saveMeetingInvitations(req, invitationsList);
    }
    const notifications = startNow
      ? await dispatchMeetingStartedNotifications({
          req,
          auth,
          meeting: row,
          storage: "preview_fallback",
          explicitRecipientIds,
        })
      : { recipientsNotified: 0, storage: "not_live" };
    return sendJson(res, 201, {
      meeting: row,
      invitationsCount: invitationsList.length,
      unlinkedStudents,
      storage: "preview_fallback",
      notifications,
    });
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

    const syncInvitationsAfterTransition = async (targetMeetingId) => {
      if (action === "cancel") {
        const mMap = fallbackInvitationsByMeeting.get(targetMeetingId);
        if (mMap) {
          for (const [uid, inv] of mMap.entries()) {
            mMap.set(uid, { ...inv, status: "cancelled", is_in_room: false, updated_at: nowIso });
          }
        }
        try {
          await fetch(
            `${url}/rest/v1/school_meeting_invitations?meeting_id=eq.${encodeURIComponent(
              targetMeetingId
            )}&school_id=eq.${encodeURIComponent(auth.schoolId)}`,
            {
              method: "PATCH",
              headers,
              body: JSON.stringify({ status: "cancelled", is_in_room: false, updated_at: nowIso }),
            }
          );
        } catch {}
      } else if (action === "end") {
        const mMap = fallbackInvitationsByMeeting.get(targetMeetingId);
        if (mMap) {
          for (const [uid, inv] of mMap.entries()) {
            mMap.set(uid, { ...inv, is_in_room: false, updated_at: nowIso });
          }
        }
        try {
          await fetch(
            `${url}/rest/v1/school_meeting_invitations?meeting_id=eq.${encodeURIComponent(
              targetMeetingId
            )}&school_id=eq.${encodeURIComponent(auth.schoolId)}`,
            {
              method: "PATCH",
              headers,
              body: JSON.stringify({ is_in_room: false, updated_at: nowIso }),
            }
          );
        } catch {}
      }
    };

    const existingInvitations =
      action === "start" ? await fetchMeetingInvitationsList(req, auth.schoolId, meetingId) : [];
    const explicitRecipientIds = existingInvitations
      .filter((i) => i.status === "active")
      .map((i) => i.recipient_user_id);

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
            await syncInvitationsAfterTransition(meetingId);
            const notifications = transitionedToLive
              ? await dispatchMeetingStartedNotifications({
                  req,
                  auth,
                  meeting: savedMeeting,
                  storage: "supabase",
                  explicitRecipientIds,
                })
              : { recipientsNotified: 0, skippedDuplicate: action === "start" };
            return sendJson(res, 200, { meeting: savedMeeting, storage: "supabase", notifications });
          }
          const errText = await upRes.text().catch(() => "");
          if (!shouldFallbackFromDbError(upRes.status, errText)) {
            console.warn("[SchoolFlow Meetings] PATCH unexpected DB status:", upRes.status, errText.slice(0, 180));
            return sendJson(res, 502, { error: "Could not update meeting status." });
          }
          const updatedFallback = { ...existing, ...patch };
          if (fallbackIdx !== -1) {
            fallbackList[fallbackIdx] = updatedFallback;
          } else {
            fallbackList.unshift(updatedFallback);
          }
          fallbackMeetingsBySchool.set(auth.schoolId, fallbackList);
          await syncInvitationsAfterTransition(meetingId);
          const notifications = transitionedToLive
            ? await dispatchMeetingStartedNotifications({
                req,
                auth,
                meeting: updatedFallback,
                storage: "preview_fallback",
                explicitRecipientIds,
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
    await syncInvitationsAfterTransition(meetingId);
    const notifications = transitionedToLive
      ? await dispatchMeetingStartedNotifications({
          req,
          auth,
          meeting: fallbackList[fallbackIdx],
          storage: "preview_fallback",
          explicitRecipientIds,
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
