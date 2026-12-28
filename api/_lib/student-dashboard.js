// Read-only Student Dashboard API (/api/student/dashboard)
// Security model:
// - Requires a verified Supabase Bearer JWT via authenticateSupabaseRequest(req)
//   with portal === "student" and an active student_user_links row.
// - Every single query is strictly scoped to auth.schoolId, auth.studentId, and auth.classId.
// - Never exposes other students' records, staff-only data, or financial/billing tables.
// - Never mutates database records (GET only).

import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getMatchingServiceRoleKey,
  getSupabaseServerConfig,
} from "./auth.js";
import { sendJson } from "./gemini.js";
import { getFallbackInvitationsForUser, getFallbackMeetingsForSchool } from "./meetings.js";
import { getPublishedReportCardsForStudentServer } from "./report-cards.js";

function buildHeaders(req, { useServiceRole = false } = {}) {
  const { url, anonKey } = getSupabaseServerConfig(req);
  const serviceKey = useServiceRole ? getMatchingServiceRoleKey(url) : "";
  if (useServiceRole && serviceKey) {
    return {
      url,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: "application/json",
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
    },
  };
}

async function safeSelect(url, headers) {
  try {
    const res = await fetch(url, { method: "GET", headers });
    if (!res.ok) {
      return { ok: false, status: res.status, rows: [] };
    }
    const data = await res.json().catch(() => []);
    return { ok: true, status: res.status, rows: Array.isArray(data) ? data : [] };
  } catch {
    return { ok: false, status: 503, rows: [] };
  }
}

function isStudentAnnouncementVisible(row) {
  if (!row || row.active === false) return false;
  if (row.expires_at) {
    const exp = Date.parse(row.expires_at);
    if (Number.isFinite(exp) && exp <= Date.now()) return false;
  }
  const audience = String(row.audience || "all").trim().toLowerCase();
  return audience === "all" || audience === "students";
}

function isStudentMeetingVisible(meeting, { schoolId, classId, studentId, userId, invitedMeetingIds }) {
  if (!meeting || meeting.school_id !== schoolId) return false;
  const st = String(meeting.status || "").toLowerCase();
  if (st === "cancelled" || st === "ended") return false;
  if (invitedMeetingIds && invitedMeetingIds.has(meeting.id)) return true;
  if (meeting.audience_type === "direct_student") {
    if (meeting.target_user_id && userId && meeting.target_user_id === userId) return true;
    if (meeting.student_id && studentId && meeting.student_id === studentId) return true;
  }
  if (meeting.audience_type === "school_community") return true;
  if (meeting.audience_type === "class_parents" && meeting.class_id && classId) {
    return meeting.class_id === classId;
  }
  return false;
}

export async function handleStudentDashboardRequest(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Only GET requests are allowed on the Student Dashboard API." });
  }

  // Enforce student portal resolution on auth
  const studentReq = {
    ...req,
    headers: {
      ...(req.headers || {}),
      "x-schoolflow-portal": "student",
    },
  };

  let auth;
  try {
    auth = await authenticateSupabaseRequest(studentReq);
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, {
      error: err?.message || "Student sign-in is required.",
    });
  }

  if (auth?.portal !== "student" || auth?.role !== "student" || !auth?.schoolId || !auth?.studentId) {
    return sendJson(res, 403, {
      error: "This endpoint is restricted to verified student accounts.",
    });
  }

  // Use matching service role key when configured for server-scoped reads strictly filtered by auth.schoolId & auth.studentId,
  // otherwise fall back seamlessly to the caller's own Supabase JWT (RLS).
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const schoolFilter = `school_id=eq.${encodeURIComponent(auth.schoolId)}`;
  const studentFilter = `student_id=eq.${encodeURIComponent(auth.studentId)}`;
  const classFilter = auth.classId ? `class_id=eq.${encodeURIComponent(auth.classId)}` : "";

  const [
    schoolOut,
    studentOut,
    classOut,
    timetableOut,
    homeworkOut,
    submissionsOut,
    resultsOut,
    attendanceOut,
    announcementsOut,
    meetingsOut,
    guardiansOut,
    meetingInvitesOut,
    gradingScaleOut,
    publishedReportCards,
  ] = await Promise.all([
    safeSelect(
      `${url}/rest/v1/schools?select=id,name,logo_url,motto,phone,email,address&id=eq.${encodeURIComponent(
        auth.schoolId
      )}&limit=1`,
      headers
    ),
    safeSelect(
      `${url}/rest/v1/students?select=id,school_id,class_id,full_name,student_code,gender,admission_date,photo_url,active,admission_status&id=eq.${encodeURIComponent(
        auth.studentId
      )}&${schoolFilter}&limit=1`,
      headers
    ),
    auth.classId
      ? safeSelect(
          `${url}/rest/v1/classes?select=id,name,teacher_id&id=eq.${encodeURIComponent(
            auth.classId
          )}&${schoolFilter}&limit=1`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    classFilter
      ? safeSelect(
          `${url}/rest/v1/class_timetables?select=id,class_id,day_of_week,start_time,end_time,subject,teacher_name,room&${schoolFilter}&${classFilter}&order=start_time.asc&limit=120`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    classFilter
      ? safeSelect(
          `${url}/rest/v1/class_homework?select=id,class_id,subject,title,instructions,due_date,posted_by_name,created_at&${schoolFilter}&${classFilter}&order=due_date.asc,created_at.desc&limit=80`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    safeSelect(
      `${url}/rest/v1/homework_submissions?select=id,homework_id,student_id,status,score,teacher_note,updated_at&${schoolFilter}&${studentFilter}&order=updated_at.desc&limit=120`,
      headers
    ),
    safeSelect(
      `${url}/rest/v1/student_results?select=id,student_id,class_id,subject,academic_year,term,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,remark,remarks,created_at&${schoolFilter}&${studentFilter}&order=created_at.desc&limit=120`,
      headers
    ),
    safeSelect(
      `${url}/rest/v1/attendance_records?select=id,student_id,session_id,status,note,marked_at,session:attendance_sessions(id,attendance_date,class_id)&${schoolFilter}&${studentFilter}&order=marked_at.desc&limit=90`,
      headers
    ),
    safeSelect(
      `${url}/rest/v1/announcements?select=id,school_id,title,body,severity,audience,active,expires_at,created_at,created_by_name&${schoolFilter}&active=eq.true&order=created_at.desc&limit=30`,
      headers
    ),
    safeSelect(
      `${url}/rest/v1/school_meetings?select=id,school_id,title,description,audience_type,class_id,student_id,target_user_id,status,call_mode,scheduled_for,started_at,host_user_id,host_name,host_role,external_url,created_at&${schoolFilter}&order=scheduled_for.asc,created_at.desc&limit=40`,
      headers
    ),
    safeSelect(
      `${url}/rest/v1/student_guardians?select=id,guardian_name,relationship&${schoolFilter}&${studentFilter}&limit=10`,
      headers
    ),
    safeSelect(
      `${url}/rest/v1/school_meeting_invitations?select=meeting_id,status,has_joined,is_in_room,joined_at,left_at,student_code&${schoolFilter}&recipient_user_id=eq.${encodeURIComponent(
        auth.userId
      )}&status=eq.active&limit=100`,
      headers
    ),
    safeSelect(
      `${url}/rest/v1/school_grading_scales?select=scale_name,bands_json,updated_at&${schoolFilter}&limit=1`,
      headers
    ),
    getPublishedReportCardsForStudentServer(req, auth.schoolId, auth.studentId),
  ]);

  const schoolRow = schoolOut.rows[0] || null;
  const studentRow = studentOut.rows[0] || null;
  const classRow = classOut.rows[0] || null;

  let classTeacherName = "";
  if (classRow?.teacher_id) {
    const teacherOut = await safeSelect(
      `${url}/rest/v1/profiles?select=id,full_name&id=eq.${encodeURIComponent(
        classRow.teacher_id
      )}&limit=1`,
      headers
    );
    classTeacherName = teacherOut.rows[0]?.full_name || "";
  }

  const announcements = announcementsOut.rows
    .filter(isStudentAnnouncementVisible)
    .slice(0, 15);

  const inviteByMeetingId = new Map();
  for (const inv of getFallbackInvitationsForUser(auth.schoolId, auth.userId)) {
    if (inv?.meeting_id) inviteByMeetingId.set(inv.meeting_id, inv);
  }
  for (const inv of meetingInvitesOut?.rows || []) {
    if (inv?.meeting_id && inv.status === "active") inviteByMeetingId.set(inv.meeting_id, inv);
  }
  const invitedMeetingIds = new Set(inviteByMeetingId.keys());

  const mergedMeetingMap = new Map();
  for (const m of meetingsOut.rows) {
    if (m?.id) mergedMeetingMap.set(m.id, m);
  }
  for (const m of getFallbackMeetingsForSchool(auth.schoolId)) {
    if (m?.id && !mergedMeetingMap.has(m.id)) mergedMeetingMap.set(m.id, m);
  }

  const meetings = [...mergedMeetingMap.values()]
    .filter((m) =>
      isStudentMeetingVisible(m, {
        schoolId: auth.schoolId,
        studentId: auth.studentId,
        classId: auth.classId,
        userId: auth.userId,
        invitedMeetingIds,
      })
    )
    .map((m) => {
      const inv = inviteByMeetingId.get(m.id) || null;
      const hasJoined = Boolean(inv?.has_joined);
      const isInRoom = Boolean(inv?.is_in_room && m.status === "live");
      return {
        ...m,
        has_joined: hasJoined,
        is_in_room: isInRoom,
        can_rejoin: m.status === "live" && hasJoined && !isInRoom,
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
      };
    })
    .slice(0, 15);

  const unavailableSections = [];
  if (!timetableOut.ok) unavailableSections.push("timetable");
  if (!homeworkOut.ok) unavailableSections.push("homework");
  if (!resultsOut.ok) unavailableSections.push("results");
  if (!attendanceOut.ok) unavailableSections.push("attendance");
  if (!announcementsOut.ok) unavailableSections.push("announcements");
  if (!meetingsOut.ok) unavailableSections.push("meetings");

  return sendJson(res, 200, {
    school: {
      id: auth.schoolId,
      name: schoolRow?.name || "SchoolFlow",
      logoUrl: schoolRow?.logo_url || "",
      motto: schoolRow?.motto || "",
      phone: schoolRow?.phone || "",
      email: schoolRow?.email || "",
      address: schoolRow?.address || "",
    },
    student: {
      id: auth.studentId,
      userId: auth.userId,
      email: auth.email,
      fullName: studentRow?.full_name || auth.fullName || "Student",
      studentCode: studentRow?.student_code || auth.studentCode || "",
      classId: studentRow?.class_id || auth.classId || null,
      className: classRow?.name || "",
      classTeacherName,
      gender: studentRow?.gender || "",
      admissionDate: studentRow?.admission_date || "",
      photoUrl: studentRow?.photo_url || "",
      guardians: guardiansOut.rows.map((g) => ({
        name: g.guardian_name || "Guardian",
        relationship: g.relationship || "Parent / Guardian",
      })),
    },
    timetables: timetableOut.rows,
    homework: homeworkOut.rows,
    homeworkSubmissions: submissionsOut.rows,
    results: resultsOut.rows,
    gradingScale: gradingScaleOut?.rows?.[0] || null,
    reportCards: Array.isArray(publishedReportCards) ? publishedReportCards : [],
    attendance: attendanceOut.rows,
    announcements,
    meetings,
    unavailableSections,
    fetchedAt: new Date().toISOString(),
  });
}
