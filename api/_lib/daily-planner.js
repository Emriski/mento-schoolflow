// SchoolFlow Daily Planner API (/api/daily-planner)
// Security & Tenant Isolation Model:
// - Every request requires a verified Supabase Bearer JWT via authenticateSupabaseRequest(req).
// - Role and portal scope (student / parent / staff) are derived strictly server-side from verified DB tables.
// - Personal planner blocks, daily goals/reflections, and color/preset preferences are strictly scoped to
//   (auth.schoolId, auth.userId) — no user can read or modify another user's planner or cross school boundaries.
// - Student overlay data is strictly limited to the student's own class timetable, assignments, assessments,
//   due dates, and student-relevant announcements/classroom sessions. Staff-only blocks & notices are never returned.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getMatchingServiceRoleKey,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import {
  filterStudentOverlayData,
  getDefaultCategoriesForRole,
  getDefaultPresetsForRole,
  getIsoWeekdayFromDateKey,
  isAnnouncementVisibleToPortal,
  isAssessmentLikeText,
  isValidDateKey,
  minutesToTime,
  normalizePlannerPortal,
  normalizeTimeStr,
  sanitizeCategoryList,
  sanitizeDailyGoals,
  sanitizePresetList,
  sortTimeBlocks,
  toLocalDateKey,
  validatePlannerBlockInput,
  validateRepositionBlockInput,
} from "../../src/daily-planner-utils.js";
import { getEventTypeMeta } from "../../src/school-calendar-utils.js";
import { getCalendarEventsForDateServer } from "./calendar.js";
import { enforceRateLimit } from "./rate-limit.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// In-memory fallback store used ONLY when the additive planner tables have not yet been migrated on Supabase.
// Strictly partitioned by `${schoolId}:${userId}` so cross-user & cross-school isolation still holds.
const fallbackBlocksByKey = new Map();
const fallbackDaysByKey = new Map();
const fallbackPrefsByKey = new Map();

export function __resetFallbackDailyPlannerForTests() {
  fallbackBlocksByKey.clear();
  fallbackDaysByKey.clear();
  fallbackPrefsByKey.clear();
}

function tenantUserKey(schoolId, userId) {
  return `${String(schoolId)}::${String(userId)}`;
}

function dayKey(schoolId, userId, planDate) {
  return `${String(schoolId)}::${String(userId)}::${String(planDate)}`;
}

function buildUserRestHeaders(req, { prefer = "" } = {}) {
  const { url, anonKey } = getSupabaseServerConfig(req);
  const token = extractBearerToken(req);
  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  };
  if (prefer) headers.Prefer = prefer;
  return { url, headers };
}

function buildOverlayReadHeaders(req) {
  const { url, anonKey } = getSupabaseServerConfig(req);
  const serviceKey = getMatchingServiceRoleKey(url);
  if (serviceKey) {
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

function isMissingPlannerRelation(status, bodyText = "") {
  if (status === 404) return true;
  const text = String(bodyText || "").toLowerCase();
  return (
    text.includes("42p01") ||
    text.includes("pgrst205") ||
    (text.includes("daily_planner_") && (text.includes("does not exist") || text.includes("schema cache")))
  );
}

function isMissingAllDayColumn(bodyText = "") {
  const text = String(bodyText || "").toLowerCase();
  return text.includes("is_all_day") && (text.includes("42703") || text.includes("pgrst204") || text.includes("schema cache") || text.includes("does not exist"));
}

function stripLegacyAllDayFields(obj) {
  const copy = { ...obj };
  delete copy.is_all_day;
  if (copy.block_kind === "all_day") copy.block_kind = "task";
  return copy;
}

async function safeSelect(url, headers) {
  try {
    const res = await fetch(url, { method: "GET", headers });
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

function buildDefaultPreferences(portal, role) {
  return {
    portal_role: role || portal,
    auto_apply_presets: true,
    day_start_hour: 6,
    day_end_hour: 22,
    categories: getDefaultCategoriesForRole(portal, role),
    presets: getDefaultPresetsForRole(portal, role),
  };
}

async function loadSchoolOverlays(req, auth, planDate, requestedChildId = "") {
  const { url, headers } = buildOverlayReadHeaders(req);
  const portal = normalizePlannerPortal(auth.portal, auth.role);
  const schoolFilter = `school_id=eq.${encodeURIComponent(auth.schoolId)}`;
  const isoWeekday = getIsoWeekdayFromDateKey(planDate);

  // 1) STUDENT PORTAL — strictly scoped to auth.studentId & auth.classId, ZERO staff-only items
  if (portal === "student") {
    const classFilter = auth.classId ? `class_id=eq.${encodeURIComponent(auth.classId)}` : "";
    const studentFilter = auth.studentId ? `student_id=eq.${encodeURIComponent(auth.studentId)}` : "";

    const [ttOut, hwOut, subOut, annOut, mtgOut, calEvents] = await Promise.all([
      classFilter
        ? safeSelect(
            `${url}/rest/v1/class_timetables?select=id,school_id,class_id,day_of_week,start_time,end_time,subject,teacher_name,room&${schoolFilter}&${classFilter}&order=start_time.asc&limit=100`,
            headers
          )
        : Promise.resolve({ ok: true, rows: [] }),
      classFilter
        ? safeSelect(
            `${url}/rest/v1/class_homework?select=id,school_id,class_id,subject,title,instructions,due_date,posted_by_name,created_at&${schoolFilter}&${classFilter}&order=due_date.asc,created_at.desc&limit=60`,
            headers
          )
        : Promise.resolve({ ok: true, rows: [] }),
      studentFilter
        ? safeSelect(
            `${url}/rest/v1/homework_submissions?select=id,school_id,homework_id,student_id,status,submitted_at&${schoolFilter}&${studentFilter}&limit=100`,
            headers
          )
        : Promise.resolve({ ok: true, rows: [] }),
      safeSelect(
        `${url}/rest/v1/school_announcements?select=id,school_id,title,body,audience,priority,active,expires_at,created_at&${schoolFilter}&active=eq.true&order=created_at.desc&limit=25`,
        headers
      ),
      safeSelect(
        `${url}/rest/v1/school_meetings?select=id,school_id,title,host_name,audience_type,class_id,student_id,target_user_id,status,scheduled_for,started_at&${schoolFilter}&order=scheduled_for.asc&limit=30`,
        headers
      ),
      getCalendarEventsForDateServer(req, auth, planDate, auth.classId ? [auth.classId] : []),
    ]);

    const base = filterStudentOverlayData({
      schoolId: auth.schoolId,
      classId: auth.classId,
      studentId: auth.studentId,
      userId: auth.userId,
      dateKey: planDate,
      timetables: ttOut.rows,
      homework: hwOut.rows,
      submissions: subOut.rows,
      announcements: annOut.rows,
      meetings: mtgOut.rows,
    });
    const timedCal = [];
    const allDayCal = [];
    for (const ev of calEvents || []) {
      const meta = getEventTypeMeta(ev.event_type);
      if (!ev.is_all_day && ev.start_time && ev.end_time) {
        timedCal.push({
          id: `student-cal-${ev.id}`,
          source_ref_type: "calendar_event",
          source_ref_id: String(ev.id),
          title: String(ev.title || "School Event"),
          notes: [ev.location, ev.description].filter(Boolean).join(" · ").slice(0, 180),
          start_time: normalizeTimeStr(ev.start_time),
          end_time: normalizeTimeStr(ev.end_time),
          category_key: "school_events",
          category_label: meta.shortLabel,
          color_hex: ev.color_hex || meta.color,
          readonly: true,
          scope: "student",
        });
      } else {
        allDayCal.push({
          id: `student-cal-${ev.id}`,
          title: String(ev.title || "School Event"),
          event_type: ev.event_type,
          category_label: meta.shortLabel,
          color_hex: ev.color_hex || meta.color,
          location: ev.location || "",
          description: ev.description || "",
          start_date: ev.start_date,
          end_date: ev.end_date,
          readonly: true,
        });
      }
    }
    return {
      ...base,
      scheduledSchoolBlocks: sortTimeBlocks([...(base.scheduledSchoolBlocks || []), ...timedCal.filter((b) => b.start_time && b.end_time)]),
      calendarEvents: allDayCal,
    };
  }

  // 2) PARENT PORTAL — strictly scoped to guardian's verified linked children in auth.schoolId
  if (portal === "parent") {
    const guardianLinksOut = await safeSelect(
      `${url}/rest/v1/student_guardians?select=student_id,school_id&guardian_user_id=eq.${encodeURIComponent(
        auth.userId
      )}&${schoolFilter}&limit=25`,
      headers
    );
    const linkedStudentIds = [...new Set(guardianLinksOut.rows.map((r) => r.student_id).filter(Boolean))];
    const scopedStudentIds =
      requestedChildId && linkedStudentIds.includes(requestedChildId) ? [requestedChildId] : linkedStudentIds;

    let childRecords = [];
    if (scopedStudentIds.length) {
      const inList = scopedStudentIds.map((id) => encodeURIComponent(id)).join(",");
      const stuOut = await safeSelect(
        `${url}/rest/v1/students?select=id,school_id,class_id,full_name&${schoolFilter}&id=in.(${inList})&limit=25`,
        headers
      );
      childRecords = stuOut.rows;
    }

    const classIds = [...new Set(childRecords.map((c) => c.class_id).filter(Boolean))];
    const classNameById = new Map();
    const childNamesByClassId = new Map();
    for (const c of childRecords) {
      if (!c.class_id) continue;
      if (!childNamesByClassId.has(c.class_id)) childNamesByClassId.set(c.class_id, []);
      childNamesByClassId.get(c.class_id).push(c.full_name || "Child");
    }

    const classInList = classIds.map((id) => encodeURIComponent(id)).join(",");
    const [clsOut, ttOut, hwOut, annOut, mtgOut, invOut, calEvents] = await Promise.all([
      classIds.length
        ? safeSelect(
            `${url}/rest/v1/classes?select=id,name&${schoolFilter}&id=in.(${classInList})&limit=25`,
            headers
          )
        : Promise.resolve({ ok: true, rows: [] }),
      classIds.length
        ? safeSelect(
            `${url}/rest/v1/class_timetables?select=id,school_id,class_id,day_of_week,start_time,end_time,subject,teacher_name,room&${schoolFilter}&class_id=in.(${classInList})&day_of_week=eq.${isoWeekday}&order=start_time.asc&limit=80`,
            headers
          )
        : Promise.resolve({ ok: true, rows: [] }),
      classIds.length
        ? safeSelect(
            `${url}/rest/v1/class_homework?select=id,school_id,class_id,subject,title,instructions,due_date,posted_by_name,created_at&${schoolFilter}&class_id=in.(${classInList})&order=due_date.asc,created_at.desc&limit=50`,
            headers
          )
        : Promise.resolve({ ok: true, rows: [] }),
      safeSelect(
        `${url}/rest/v1/school_announcements?select=id,school_id,title,body,audience,priority,active,expires_at,created_at&${schoolFilter}&active=eq.true&order=created_at.desc&limit=25`,
        headers
      ),
      safeSelect(
        `${url}/rest/v1/school_meetings?select=id,school_id,title,host_name,audience_type,class_id,student_id,target_user_id,status,scheduled_for,started_at&${schoolFilter}&order=scheduled_for.asc&limit=30`,
        headers
      ),
      safeSelect(
        `${url}/rest/v1/school_meeting_invitations?select=meeting_id&${schoolFilter}&recipient_user_id=eq.${encodeURIComponent(
          auth.userId
        )}&status=eq.active&limit=100`,
        headers
      ),
      getCalendarEventsForDateServer(req, auth, planDate, classIds),
    ]);

    for (const c of clsOut.rows) classNameById.set(c.id, c.name);
    const invitedMeetingIds = new Set((invOut.rows || []).map((r) => r?.meeting_id).filter(Boolean));
    const scopedStudentIdSet = new Set(scopedStudentIds);

    const ttBlocks = ttOut.rows
      .map((row) => {
        const who = (childNamesByClassId.get(row.class_id) || []).join(", ");
        const clsName = classNameById.get(row.class_id) || "";
        return {
          id: `parent-tt-${row.id}`,
          source_ref_type: "timetable",
          source_ref_id: String(row.id),
          title: `${row.subject || "Class"}${who ? ` (${who})` : ""}`,
          notes: [clsName, row.teacher_name ? `Teacher: ${row.teacher_name}` : ""].filter(Boolean).join(" · "),
          start_time: normalizeTimeStr(row.start_time),
          end_time: normalizeTimeStr(row.end_time),
          category_key: "school_events",
          category_label: "Child Timetable",
          color_hex: "#2563eb",
          readonly: true,
          scope: "parent",
        };
      })
      .filter((b) => b.start_time && b.end_time);

    const parentMeetings = mtgOut.rows
      .filter((m) => {
        if (!m || m.school_id !== auth.schoolId) return false;
        const st = String(m.status || "").toLowerCase();
        if (st === "cancelled" || st === "ended") return false;
        const aud = String(m.audience_type || "").toLowerCase();
        const isExplicitlyInvited = invitedMeetingIds.has(m.id);
        if (aud === "staff_only") return false;
        if (aud === "class_parents") {
          if (!isExplicitlyInvited && (!m.class_id || !classIds.includes(m.class_id))) return false;
        } else if (aud === "direct_parent") {
          const matchesTarget = Boolean(m.target_user_id && m.target_user_id === auth.userId);
          const matchesChild = Boolean(!m.target_user_id && m.student_id && scopedStudentIdSet.has(m.student_id));
          if (!isExplicitlyInvited && !matchesTarget && !matchesChild) return false;
        } else if (aud === "direct_student") {
          const matchesChild = Boolean(m.student_id && scopedStudentIdSet.has(m.student_id));
          if (!isExplicitlyInvited && !matchesChild) return false;
        } else if (aud === "custom_invitees") {
          if (!isExplicitlyInvited) return false;
        } else if (aud !== "school_community") {
          if (!isExplicitlyInvited) return false;
        }
        const schedDate = String(m.scheduled_for || m.started_at || "").slice(0, 10);
        return !schedDate || schedDate === planDate || st === "live";
      })
      .map((m) => {
        const dt = new Date(m.scheduled_for || m.started_at || "");
        const hasTime = !Number.isNaN(dt.getTime());
        const mins = hasTime ? dt.getUTCHours() * 60 + dt.getUTCMinutes() : null;
        return {
          id: `parent-mtg-${m.id}`,
          source_ref_type: "meeting",
          source_ref_id: String(m.id),
          title: String(m.title || "School Meeting"),
          notes: [m.host_name ? `Host: ${m.host_name}` : "", m.status === "live" ? "Live now" : "Scheduled"]
            .filter(Boolean)
            .join(" · "),
          start_time: mins !== null ? minutesToTime(mins) : null,
          end_time: mins !== null ? minutesToTime(Math.min(23 * 60 + 45, mins + 45)) : null,
          category_key: "school_events",
          category_label: "School Meeting",
          color_hex: "#0f766e",
          readonly: true,
          scope: "parent",
        };
      })
      .filter((b) => b.start_time && b.end_time);

    const dueItems = hwOut.rows.map((row) => {
      const isAssessment = isAssessmentLikeText(row.title, row.instructions);
      const dueDate = String(row.due_date || "").slice(0, 10);
      const who = (childNamesByClassId.get(row.class_id) || []).join(", ");
      return {
        id: String(row.id),
        source_ref_type: isAssessment ? "assessment" : "homework",
        title: String(row.title || "Assignment"),
        subject: [row.subject || "", who].filter(Boolean).join(" · "),
        instructions: String(row.instructions || ""),
        due_date: isValidDateKey(dueDate) ? dueDate : "",
        is_due_today: dueDate === planDate,
        is_overdue: isValidDateKey(dueDate) && dueDate < planDate,
        status: "assigned",
        category_label: isAssessment ? "Assessment" : "Homework",
        color_hex: isAssessment ? "#be123c" : "#4338ca",
      };
    });

    const announcements = annOut.rows
      .filter((row) => isAnnouncementVisibleToPortal(row, "parent"))
      .map((row) => ({
        id: String(row.id),
        source_ref_type: "announcement",
        title: String(row.title || "School Announcement"),
        body: String(row.body || ""),
        audience: String(row.audience || "all"),
        priority: String(row.priority || "normal"),
        created_at: row.created_at || null,
      }));

    const timedCal = [];
    const allDayCal = [];
    for (const ev of calEvents || []) {
      const meta = getEventTypeMeta(ev.event_type);
      if (!ev.is_all_day && ev.start_time && ev.end_time) {
        timedCal.push({
          id: `parent-cal-${ev.id}`,
          source_ref_type: "calendar_event",
          source_ref_id: String(ev.id),
          title: String(ev.title || "School Event"),
          notes: [ev.location, ev.description].filter(Boolean).join(" · ").slice(0, 180),
          start_time: normalizeTimeStr(ev.start_time),
          end_time: normalizeTimeStr(ev.end_time),
          category_key: "school_events",
          category_label: meta.shortLabel,
          color_hex: ev.color_hex || meta.color,
          readonly: true,
          scope: "parent",
        });
      } else {
        allDayCal.push({
          id: `parent-cal-${ev.id}`,
          title: String(ev.title || "School Event"),
          event_type: ev.event_type,
          category_label: meta.shortLabel,
          color_hex: ev.color_hex || meta.color,
          location: ev.location || "",
          description: ev.description || "",
          start_date: ev.start_date,
          end_date: ev.end_date,
          readonly: true,
        });
      }
    }

    return {
      scheduledSchoolBlocks: sortTimeBlocks([...ttBlocks, ...parentMeetings, ...timedCal.filter((b) => b.start_time && b.end_time)]),
      calendarEvents: allDayCal,
      assignments: dueItems.filter((i) => i.source_ref_type === "homework"),
      assessments: dueItems.filter((i) => i.source_ref_type === "assessment"),
      dueItems,
      announcements,
    };
  }

  // 3) STAFF PORTAL — scoped to auth.schoolId (teachers see their assigned classes; admins/leadership see school schedule)
  const isTeacher = String(auth.role || "").toLowerCase() === "teacher";
  let teacherClassIds = [];
  if (isTeacher) {
    const [clsOut, csaOut] = await Promise.all([
      safeSelect(
        `${url}/rest/v1/classes?select=id,name&${schoolFilter}&teacher_id=eq.${encodeURIComponent(auth.userId)}&limit=50`,
        headers
      ),
      safeSelect(
        `${url}/rest/v1/class_subject_assignments?select=class_id&${schoolFilter}&teacher_id=eq.${encodeURIComponent(
          auth.userId
        )}&limit=80`,
        headers
      ),
    ]);
    teacherClassIds = [
      ...new Set([
        ...clsOut.rows.map((c) => c.id).filter(Boolean),
        ...csaOut.rows.map((a) => a.class_id).filter(Boolean),
      ]),
    ];
  }
  const teacherClassIn = teacherClassIds.map((id) => encodeURIComponent(id)).join(",");

  const [classesOut, ttOut, hwOut, annOut, mtgOut, calEvents] = await Promise.all([
    safeSelect(`${url}/rest/v1/classes?select=id,name&${schoolFilter}&limit=100`, headers),
    !isTeacher || teacherClassIds.length
      ? safeSelect(
          `${url}/rest/v1/class_timetables?select=id,school_id,class_id,day_of_week,start_time,end_time,subject,teacher_name,room&${schoolFilter}${
            isTeacher ? `&class_id=in.(${teacherClassIn})` : ""
          }&day_of_week=eq.${isoWeekday}&order=start_time.asc&limit=60`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    !isTeacher || teacherClassIds.length
      ? safeSelect(
          `${url}/rest/v1/class_homework?select=id,school_id,class_id,subject,title,instructions,due_date,posted_by_name,created_at&${schoolFilter}${
            isTeacher ? `&class_id=in.(${teacherClassIn})` : ""
          }&order=due_date.asc,created_at.desc&limit=40`,
          headers
        )
      : Promise.resolve({ ok: true, rows: [] }),
    safeSelect(
      `${url}/rest/v1/school_announcements?select=id,school_id,title,body,audience,priority,active,expires_at,created_at&${schoolFilter}&active=eq.true&order=created_at.desc&limit=25`,
      headers
    ),
    safeSelect(
      `${url}/rest/v1/school_meetings?select=id,school_id,title,host_name,audience_type,class_id,status,scheduled_for,started_at&${schoolFilter}&order=scheduled_for.asc&limit=30`,
      headers
    ),
    getCalendarEventsForDateServer(req, auth, planDate, teacherClassIds),
  ]);

  const classNameById = new Map(classesOut.rows.map((c) => [c.id, c.name]));

  const ttBlocks = ttOut.rows
    .map((row) => ({
      id: `staff-tt-${row.id}`,
      source_ref_type: "timetable",
      source_ref_id: String(row.id),
      title: `${row.subject || "Class Period"}${classNameById.get(row.class_id) ? ` · ${classNameById.get(row.class_id)}` : ""}`,
      notes: [row.teacher_name ? `Teacher: ${row.teacher_name}` : "", row.room ? `Room: ${row.room}` : ""]
        .filter(Boolean)
        .join(" · "),
      start_time: normalizeTimeStr(row.start_time),
      end_time: normalizeTimeStr(row.end_time),
      category_key: "teaching",
      category_label: "School Timetable",
      color_hex: "#2563eb",
      readonly: true,
      scope: "staff",
    }))
    .filter((b) => b.start_time && b.end_time);

  const staffMeetings = mtgOut.rows
    .filter((m) => {
      if (!m || m.school_id !== auth.schoolId) return false;
      const st = String(m.status || "").toLowerCase();
      if (st === "cancelled" || st === "ended") return false;
      const schedDate = String(m.scheduled_for || m.started_at || "").slice(0, 10);
      return !schedDate || schedDate === planDate || st === "live";
    })
    .map((m) => {
      const dt = new Date(m.scheduled_for || m.started_at || "");
      const hasTime = !Number.isNaN(dt.getTime());
      const mins = hasTime ? dt.getUTCHours() * 60 + dt.getUTCMinutes() : null;
      return {
        id: `staff-mtg-${m.id}`,
        source_ref_type: "meeting",
        source_ref_id: String(m.id),
        title: String(m.title || "Staff Meeting"),
        notes: [
          m.audience_type === "staff_only" ? "Staff-only briefing" : "School meeting",
          m.host_name ? `Host: ${m.host_name}` : "",
        ]
          .filter(Boolean)
          .join(" · "),
        start_time: mins !== null ? minutesToTime(mins) : null,
        end_time: mins !== null ? minutesToTime(Math.min(23 * 60 + 45, mins + 45)) : null,
        category_key: "meetings",
        category_label: m.audience_type === "staff_only" ? "Staff Briefing" : "School Meeting",
        color_hex: "#0f766e",
        readonly: true,
        scope: "staff",
      };
    })
    .filter((b) => b.start_time && b.end_time);

  const dueItems = hwOut.rows.map((row) => {
    const isAssessment = isAssessmentLikeText(row.title, row.instructions);
    const dueDate = String(row.due_date || "").slice(0, 10);
    const clsName = classNameById.get(row.class_id) || "";
    return {
      id: String(row.id),
      source_ref_type: isAssessment ? "assessment" : "homework",
      title: String(row.title || "Class Assignment"),
      subject: [row.subject || "", clsName].filter(Boolean).join(" · "),
      instructions: String(row.instructions || ""),
      due_date: isValidDateKey(dueDate) ? dueDate : "",
      is_due_today: dueDate === planDate,
      is_overdue: isValidDateKey(dueDate) && dueDate < planDate,
      status: "active",
      category_label: isAssessment ? "Assessment" : "Assignment",
      color_hex: isAssessment ? "#be123c" : "#4338ca",
    };
  });

  const announcements = annOut.rows
    .filter((row) => isAnnouncementVisibleToPortal(row, "staff"))
    .map((row) => ({
      id: String(row.id),
      source_ref_type: "announcement",
      title: String(row.title || "Announcement"),
      body: String(row.body || ""),
      audience: String(row.audience || "all"),
      priority: String(row.priority || "normal"),
      created_at: row.created_at || null,
    }));

  const timedCal = [];
  const allDayCal = [];
  for (const ev of calEvents || []) {
    const meta = getEventTypeMeta(ev.event_type);
    if (!ev.is_all_day && ev.start_time && ev.end_time) {
      timedCal.push({
        id: `staff-cal-${ev.id}`,
        source_ref_type: "calendar_event",
        source_ref_id: String(ev.id),
        title: String(ev.title || "School Event"),
        notes: [ev.location, ev.description].filter(Boolean).join(" · ").slice(0, 180),
        start_time: normalizeTimeStr(ev.start_time),
        end_time: normalizeTimeStr(ev.end_time),
        category_key: "meetings",
        category_label: meta.shortLabel,
        color_hex: ev.color_hex || meta.color,
        readonly: true,
        scope: "staff",
      });
    } else {
      allDayCal.push({
        id: `staff-cal-${ev.id}`,
        title: String(ev.title || "School Event"),
        event_type: ev.event_type,
        category_label: meta.shortLabel,
        color_hex: ev.color_hex || meta.color,
        location: ev.location || "",
        description: ev.description || "",
        start_date: ev.start_date,
        end_date: ev.end_date,
        readonly: true,
      });
    }
  }

  return {
    scheduledSchoolBlocks: sortTimeBlocks([...ttBlocks, ...staffMeetings, ...timedCal.filter((b) => b.start_time && b.end_time)]),
    calendarEvents: allDayCal,
    assignments: dueItems.filter((i) => i.source_ref_type === "homework"),
    assessments: dueItems.filter((i) => i.source_ref_type === "assessment"),
    dueItems,
    announcements,
  };
}

function getFallbackDayState(auth, planDate, portal) {
  const tuKey = tenantUserKey(auth.schoolId, auth.userId);
  const dKey = dayKey(auth.schoolId, auth.userId, planDate);
  const prefs = fallbackPrefsByKey.get(tuKey) || buildDefaultPreferences(portal, auth.role);
  const day = fallbackDaysByKey.get(dKey) || {
    school_id: auth.schoolId,
    user_id: auth.userId,
    plan_date: planDate,
    daily_focus: "",
    goals: [],
    reflection: "",
    presets_applied: false,
  };
  const allBlocks = fallbackBlocksByKey.get(tuKey) || [];
  const blocks = sortTimeBlocks(allBlocks.filter((b) => b.plan_date === planDate));
  return { prefs, day, blocks };
}

function applyPresetsIntoFallback(auth, planDate, portal, prefs, { force = false } = {}) {
  const tuKey = tenantUserKey(auth.schoolId, auth.userId);
  const dKey = dayKey(auth.schoolId, auth.userId, planDate);
  const existingDay = fallbackDaysByKey.get(dKey) || {
    school_id: auth.schoolId,
    user_id: auth.userId,
    plan_date: planDate,
    daily_focus: "",
    goals: [],
    reflection: "",
    presets_applied: false,
  };
  if (existingDay.presets_applied && !force) {
    return getFallbackDayState(auth, planDate, portal);
  }
  const allBlocks = [...(fallbackBlocksByKey.get(tuKey) || [])];
  const existingPresetKeys = new Set(
    allBlocks.filter((b) => b.plan_date === planDate && b.preset_key).map((b) => b.preset_key)
  );
  const nowIso = new Date().toISOString();
  for (const preset of prefs.presets || []) {
    if (!preset.enabled) continue;
    if (existingPresetKeys.has(preset.key)) continue;
    allBlocks.push({
      id: crypto.randomUUID(),
      school_id: auth.schoolId,
      user_id: auth.userId,
      portal_role: auth.role || portal,
      plan_date: planDate,
      title: preset.title,
      notes: preset.notes || "",
      start_time: preset.start_time,
      end_time: preset.end_time,
      category_key: preset.category_key,
      color_hex: preset.color_hex,
      block_kind: "preset",
      preset_key: preset.key,
      priority: "normal",
      is_completed: false,
      source_ref_type: null,
      source_ref_id: null,
      created_at: nowIso,
      updated_at: nowIso,
    });
  }
  fallbackBlocksByKey.set(tuKey, allBlocks);
  fallbackDaysByKey.set(dKey, { ...existingDay, presets_applied: true, updated_at: nowIso });
  return getFallbackDayState(auth, planDate, portal);
}

export async function handleDailyPlannerRequest(req, res) {
  let auth;
  try {
    auth = await authenticateSupabaseRequest(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, {
      error: err?.message || "Sign in is required to access your Daily Planner.",
    });
  }

  if (!auth?.userId || !auth?.schoolId) {
    return sendJson(res, 403, { error: "Active school membership is required to access Daily Planner." });
  }

  const portal = normalizePlannerPortal(auth.portal, auth.role);
  let reqUrl;
  try {
    reqUrl = new URL(req.url || "/", "http://localhost");
  } catch {
    return sendJson(res, 400, { error: "Invalid request URL." });
  }

  const requestedDate = String(reqUrl.searchParams.get("date") || "").trim();
  const planDate = isValidDateKey(requestedDate) ? requestedDate : toLocalDateKey();
  // Students cannot override childId/classId; only verified parents can filter among their own linked children
  const requestedChildId = portal === "parent" ? String(reqUrl.searchParams.get("childId") || "").trim() : "";

  const { url, headers } = buildUserRestHeaders(req);
  const schoolFilter = `school_id=eq.${encodeURIComponent(auth.schoolId)}`;
  const userFilter = `user_id=eq.${encodeURIComponent(auth.userId)}`;

  // ── GET: Load planner blocks, day goals/reflection, user preferences, and role-scoped school overlays ──
  if (req.method === "GET") {
    const [prefsOut, dayOut, blocksOut, overlays] = await Promise.all([
      safeSelect(
        `${url}/rest/v1/daily_planner_preferences?select=*&${schoolFilter}&${userFilter}&limit=1`,
        headers
      ),
      safeSelect(
        `${url}/rest/v1/daily_planner_days?select=*&${schoolFilter}&${userFilter}&plan_date=eq.${encodeURIComponent(
          planDate
        )}&limit=1`,
        headers
      ),
      safeSelect(
        `${url}/rest/v1/daily_planner_blocks?select=*&${schoolFilter}&${userFilter}&plan_date=eq.${encodeURIComponent(
          planDate
        )}&order=start_time.asc.nullslast,created_at.asc&limit=150`,
        headers
      ),
      loadSchoolOverlays(req, auth, planDate, requestedChildId),
    ]);

    const useFallback =
      (!prefsOut.ok && isMissingPlannerRelation(prefsOut.status, prefsOut.text)) ||
      (!blocksOut.ok && isMissingPlannerRelation(blocksOut.status, blocksOut.text)) ||
      (!dayOut.ok && isMissingPlannerRelation(dayOut.status, dayOut.text));

    if (useFallback) {
      let state = getFallbackDayState(auth, planDate, portal);
      if (state.prefs.auto_apply_presets && !state.day.presets_applied && state.blocks.length === 0) {
        state = applyPresetsIntoFallback(auth, planDate, portal, state.prefs, { force: false });
      }
      return sendJson(res, 200, {
        ok: true,
        storageMode: "fallback",
        portal,
        role: auth.role,
        schoolId: auth.schoolId,
        planDate,
        preferences: state.prefs,
        day: state.day,
        blocks: state.blocks,
        overlays,
      });
    }

    const rawPref = prefsOut.rows[0] || null;
    const preferences = rawPref
      ? {
          portal_role: rawPref.portal_role || auth.role || portal,
          auto_apply_presets: rawPref.auto_apply_presets !== false,
          day_start_hour: Number(rawPref.day_start_hour) || 6,
          day_end_hour: Number(rawPref.day_end_hour) || 22,
          categories: sanitizeCategoryList(rawPref.categories, portal, auth.role),
          presets: sanitizePresetList(rawPref.presets, portal, auth.role),
        }
      : buildDefaultPreferences(portal, auth.role);

    let dayRecord = dayOut.rows[0] || {
      school_id: auth.schoolId,
      user_id: auth.userId,
      plan_date: planDate,
      daily_focus: "",
      goals: [],
      reflection: "",
      presets_applied: false,
    };
    let blocks = sortTimeBlocks(blocksOut.rows || []);

    // Auto-apply routine presets (breakfast, lunch, dinner, breaks, planning) on first visit to a day if enabled
    if (preferences.auto_apply_presets && !dayRecord.presets_applied && blocks.length === 0) {
      const enabledPresets = (preferences.presets || []).filter((p) => p.enabled);
      if (enabledPresets.length) {
        const rowsToInsert = enabledPresets.map((p) => ({
          school_id: auth.schoolId,
          user_id: auth.userId,
          portal_role: auth.role || portal,
          plan_date: planDate,
          title: p.title,
          notes: p.notes || "",
          start_time: p.start_time,
          end_time: p.end_time,
          category_key: p.category_key,
          color_hex: p.color_hex,
          block_kind: "preset",
          preset_key: p.key,
          priority: "normal",
          is_completed: false,
        }));
        const insertRes = await fetch(`${url}/rest/v1/daily_planner_blocks`, {
          method: "POST",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify(rowsToInsert),
        }).catch(() => null);
        if (insertRes?.ok) {
          const inserted = await insertRes.json().catch(() => []);
          if (Array.isArray(inserted)) blocks = sortTimeBlocks(inserted);
        }
      }
      const dayUpsertRes = await fetch(
        `${url}/rest/v1/daily_planner_days?on_conflict=school_id,user_id,plan_date`,
        {
          method: "POST",
          headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
          body: JSON.stringify({
            school_id: auth.schoolId,
            user_id: auth.userId,
            plan_date: planDate,
            daily_focus: dayRecord.daily_focus || "",
            goals: sanitizeDailyGoals(dayRecord.goals),
            reflection: dayRecord.reflection || "",
            presets_applied: true,
            updated_at: new Date().toISOString(),
          }),
        }
      ).catch(() => null);
      if (dayUpsertRes?.ok) {
        const rows = await dayUpsertRes.json().catch(() => []);
        if (rows?.[0]) dayRecord = rows[0];
        else dayRecord = { ...dayRecord, presets_applied: true };
      }
    }

    return sendJson(res, 200, {
      ok: true,
      storageMode: "supabase",
      portal,
      role: auth.role,
      schoolId: auth.schoolId,
      planDate,
      preferences,
      day: {
        plan_date: planDate,
        daily_focus: String(dayRecord.daily_focus || ""),
        goals: sanitizeDailyGoals(dayRecord.goals),
        reflection: String(dayRecord.reflection || ""),
        presets_applied: Boolean(dayRecord.presets_applied),
      },
      blocks,
      overlays,
    });
  }

  // ── POST / PATCH / DELETE Mutations ──
  if (!["POST", "PATCH", "DELETE"].includes(req.method)) {
    return sendJson(res, 405, { error: "Method not allowed on Daily Planner API." });
  }

  try {
    enforceRateLimit({ bucket: "daily-planner-write", key: `${auth.schoolId}:${auth.userId}`, limit: 120, windowMs: 60_000 });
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
  const tuKey = tenantUserKey(auth.schoolId, auth.userId);

  // 1) CREATE BLOCK (quick add, scheduled time block, or linked school study block)
  if (action === "create_block") {
    const defaultCats = getDefaultCategoriesForRole(portal, auth.role);
    const validated = validatePlannerBlockInput(body, {
      fallbackCategory: defaultCats[0]?.key || "study",
      fallbackColor: defaultCats[0]?.color || "#2563eb",
    });
    if (!validated.ok) return sendJson(res, 400, { error: validated.error });

    const row = {
      school_id: auth.schoolId,
      user_id: auth.userId,
      portal_role: auth.role || portal,
      ...validated.value,
    };

    let resPost = await fetch(`${url}/rest/v1/daily_planner_blocks`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=representation" },
      body: JSON.stringify(row),
    }).catch(() => null);

    if (resPost?.ok) {
      const inserted = await resPost.json().catch(() => []);
      return sendJson(res, 201, { ok: true, storageMode: "supabase", block: inserted?.[0] || row });
    }
    let errText = resPost ? await resPost.text().catch(() => "") : "network_error";
    if (resPost && isMissingAllDayColumn(errText)) {
      resPost = await fetch(`${url}/rest/v1/daily_planner_blocks`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(stripLegacyAllDayFields(row)),
      }).catch(() => null);
      if (resPost?.ok) {
        const inserted = await resPost.json().catch(() => []);
        const saved = inserted?.[0] ? { ...inserted[0], is_all_day: Boolean(row.is_all_day) } : row;
        return sendJson(res, 201, { ok: true, storageMode: "supabase", block: saved });
      }
      errText = resPost ? await resPost.text().catch(() => "") : "network_error";
    }
    if (!resPost || isMissingPlannerRelation(resPost.status, errText)) {
      const nowIso = new Date().toISOString();
      const created = { id: crypto.randomUUID(), ...row, created_at: nowIso, updated_at: nowIso };
      const list = [...(fallbackBlocksByKey.get(tuKey) || []), created];
      fallbackBlocksByKey.set(tuKey, list);
      return sendJson(res, 201, { ok: true, storageMode: "fallback", block: created });
    }
    return sendJson(res, 400, { error: "Could not save planner activity." });
  }

  // 2) UPDATE / REPOSITION BLOCK (full edit, drag-and-drop move/resize, or toggle completion)
  if (action === "update_block" || action === "toggle_complete" || action === "reposition_block") {
    let blockId = String(body?.id || "").trim();
    if (!UUID_RE.test(blockId)) return sendJson(res, 400, { error: "Valid activity id is required." });

    let patch = { updated_at: new Date().toISOString() };
    if (action === "toggle_complete") {
      patch.is_completed = Boolean(body?.is_completed);
    } else if (action === "reposition_block") {
      const validated = validateRepositionBlockInput(body);
      if (!validated.ok) return sendJson(res, 400, { error: validated.error });
      blockId = validated.id;
      patch = { ...validated.value, updated_at: patch.updated_at };
    } else {
      const validated = validatePlannerBlockInput(body);
      if (!validated.ok) return sendJson(res, 400, { error: validated.error });
      patch = { ...validated.value, updated_at: patch.updated_at };
    }

    let resPatch = await fetch(
      `${url}/rest/v1/daily_planner_blocks?id=eq.${encodeURIComponent(blockId)}&${schoolFilter}&${userFilter}`,
      {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(patch),
      }
    ).catch(() => null);

    if (resPatch?.ok) {
      const updated = await resPatch.json().catch(() => []);
      if (!updated?.length) return sendJson(res, 404, { error: "Planner activity not found." });
      return sendJson(res, 200, { ok: true, storageMode: "supabase", block: updated[0] });
    }
    let errText = resPatch ? await resPatch.text().catch(() => "") : "network_error";
    if (resPatch && isMissingAllDayColumn(errText)) {
      resPatch = await fetch(
        `${url}/rest/v1/daily_planner_blocks?id=eq.${encodeURIComponent(blockId)}&${schoolFilter}&${userFilter}`,
        {
          method: "PATCH",
          headers: { ...headers, Prefer: "return=representation" },
          body: JSON.stringify(stripLegacyAllDayFields(patch)),
        }
      ).catch(() => null);
      if (resPatch?.ok) {
        const updated = await resPatch.json().catch(() => []);
        if (!updated?.length) return sendJson(res, 404, { error: "Planner activity not found." });
        return sendJson(res, 200, {
          ok: true,
          storageMode: "supabase",
          block: { ...updated[0], is_all_day: Boolean(patch.is_all_day) },
        });
      }
      errText = resPatch ? await resPatch.text().catch(() => "") : "network_error";
    }
    if (!resPatch || isMissingPlannerRelation(resPatch.status, errText)) {
      const list = [...(fallbackBlocksByKey.get(tuKey) || [])];
      const idx = list.findIndex((b) => b.id === blockId && b.user_id === auth.userId && b.school_id === auth.schoolId);
      if (idx < 0) return sendJson(res, 404, { error: "Planner activity not found." });
      list[idx] = { ...list[idx], ...patch };
      fallbackBlocksByKey.set(tuKey, list);
      return sendJson(res, 200, { ok: true, storageMode: "fallback", block: list[idx] });
    }
    return sendJson(res, 400, { error: "Could not update planner activity." });
  }

  // 3) DELETE BLOCK
  if (action === "delete_block") {
    const blockId = String(body?.id || "").trim();
    if (!UUID_RE.test(blockId)) return sendJson(res, 400, { error: "Valid activity id is required." });

    const resDel = await fetch(
      `${url}/rest/v1/daily_planner_blocks?id=eq.${encodeURIComponent(blockId)}&${schoolFilter}&${userFilter}`,
      { method: "DELETE", headers: { ...headers, Prefer: "return=representation" } }
    ).catch(() => null);

    if (resDel?.ok) {
      const deleted = await resDel.json().catch(() => []);
      if (!Array.isArray(deleted) || !deleted.length) {
        return sendJson(res, 404, { error: "Planner activity not found." });
      }
      return sendJson(res, 200, { ok: true, storageMode: "supabase", deletedId: blockId });
    }
    const errText = resDel ? await resDel.text().catch(() => "") : "network_error";
    if (!resDel || isMissingPlannerRelation(resDel.status, errText)) {
      const prev = fallbackBlocksByKey.get(tuKey) || [];
      const list = prev.filter(
        (b) => !(b.id === blockId && b.user_id === auth.userId && b.school_id === auth.schoolId)
      );
      if (list.length === prev.length) {
        return sendJson(res, 404, { error: "Planner activity not found." });
      }
      fallbackBlocksByKey.set(tuKey, list);
      return sendJson(res, 200, { ok: true, storageMode: "fallback", deletedId: blockId });
    }
    return sendJson(res, 400, { error: "Could not delete planner activity." });
  }

  // 4) SAVE DAY FOCUS, TOP GOALS & EVENING REFLECTION
  if (action === "save_day_journal") {
    const targetDate = isValidDateKey(body?.plan_date) ? body.plan_date : planDate;
    const record = {
      school_id: auth.schoolId,
      user_id: auth.userId,
      plan_date: targetDate,
      daily_focus: String(body?.daily_focus || "").trim().slice(0, 220),
      goals: sanitizeDailyGoals(body?.goals),
      reflection: String(body?.reflection || "").trim().slice(0, 2000),
      presets_applied: body?.presets_applied !== undefined ? Boolean(body.presets_applied) : true,
      updated_at: new Date().toISOString(),
    };

    const resUpsert = await fetch(
      `${url}/rest/v1/daily_planner_days?on_conflict=school_id,user_id,plan_date`,
      {
        method: "POST",
        headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify(record),
      }
    ).catch(() => null);

    if (resUpsert?.ok) {
      const rows = await resUpsert.json().catch(() => []);
      return sendJson(res, 200, { ok: true, storageMode: "supabase", day: rows?.[0] || record });
    }
    const errText = resUpsert ? await resUpsert.text().catch(() => "") : "network_error";
    if (!resUpsert || isMissingPlannerRelation(resUpsert.status, errText)) {
      fallbackDaysByKey.set(dayKey(auth.schoolId, auth.userId, targetDate), record);
      return sendJson(res, 200, { ok: true, storageMode: "fallback", day: record });
    }
    return sendJson(res, 400, { error: "Could not save daily goals and reflection." });
  }

  // 5) SAVE CUSTOM COLORS, CATEGORIES & AUTOMATIC ROUTINE PRESETS
  if (action === "save_preferences") {
    const startHr = Math.max(4, Math.min(9, Number(body?.day_start_hour) || 6));
    const endHr = Math.max(18, Math.min(23, Number(body?.day_end_hour) || 22));
    const record = {
      school_id: auth.schoolId,
      user_id: auth.userId,
      portal_role: auth.role || portal,
      auto_apply_presets: body?.auto_apply_presets !== false,
      day_start_hour: startHr,
      day_end_hour: endHr,
      categories: sanitizeCategoryList(body?.categories, portal, auth.role),
      presets: sanitizePresetList(body?.presets, portal, auth.role),
      updated_at: new Date().toISOString(),
    };

    const resPref = await fetch(
      `${url}/rest/v1/daily_planner_preferences?on_conflict=school_id,user_id`,
      {
        method: "POST",
        headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify(record),
      }
    ).catch(() => null);

    if (resPref?.ok) {
      const rows = await resPref.json().catch(() => []);
      return sendJson(res, 200, { ok: true, storageMode: "supabase", preferences: rows?.[0] || record });
    }
    const errText = resPref ? await resPref.text().catch(() => "") : "network_error";
    if (!resPref || isMissingPlannerRelation(resPref.status, errText)) {
      fallbackPrefsByKey.set(tuKey, record);
      return sendJson(res, 200, { ok: true, storageMode: "fallback", preferences: record });
    }
    return sendJson(res, 400, { error: "Could not save planner preferences." });
  }

  // 6) APPLY DAILY ROUTINE PRESETS MANUALLY (Breakfast, Lunch, Dinner, Breaks, etc.)
  if (action === "apply_presets") {
    const targetDate = isValidDateKey(body?.plan_date) ? body.plan_date : planDate;
    const prefsOut = await safeSelect(
      `${url}/rest/v1/daily_planner_preferences?select=*&${schoolFilter}&${userFilter}&limit=1`,
      headers
    );
    const useFallback = !prefsOut.ok && isMissingPlannerRelation(prefsOut.status, prefsOut.text);

    if (useFallback) {
      const prefs = fallbackPrefsByKey.get(tuKey) || buildDefaultPreferences(portal, auth.role);
      const state = applyPresetsIntoFallback(auth, targetDate, portal, prefs, { force: true });
      return sendJson(res, 200, { ok: true, storageMode: "fallback", blocks: state.blocks, day: state.day });
    }

    const rawPref = prefsOut.rows[0] || null;
    const presets = rawPref
      ? sanitizePresetList(rawPref.presets, portal, auth.role)
      : getDefaultPresetsForRole(portal, auth.role);

    const existingOut = await safeSelect(
      `${url}/rest/v1/daily_planner_blocks?select=*&${schoolFilter}&${userFilter}&plan_date=eq.${encodeURIComponent(
        targetDate
      )}&limit=150`,
      headers
    );
    const existingPresetKeys = new Set(
      existingOut.rows.filter((b) => b.preset_key).map((b) => String(b.preset_key))
    );
    const toInsert = presets
      .filter((p) => p.enabled && !existingPresetKeys.has(p.key))
      .map((p) => ({
        school_id: auth.schoolId,
        user_id: auth.userId,
        portal_role: auth.role || portal,
        plan_date: targetDate,
        title: p.title,
        notes: p.notes || "",
        start_time: p.start_time,
        end_time: p.end_time,
        category_key: p.category_key,
        color_hex: p.color_hex,
        block_kind: "preset",
        preset_key: p.key,
        priority: "normal",
        is_completed: false,
      }));

    let inserted = [];
    if (toInsert.length) {
      const insertRes = await fetch(`${url}/rest/v1/daily_planner_blocks`, {
        method: "POST",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify(toInsert),
      }).catch(() => null);
      if (insertRes?.ok) {
        inserted = await insertRes.json().catch(() => []);
      }
    }
    return sendJson(res, 200, {
      ok: true,
      storageMode: "supabase",
      addedCount: inserted.length,
      blocks: sortTimeBlocks([...existingOut.rows, ...(Array.isArray(inserted) ? inserted : [])]),
    });
  }

  return sendJson(res, 400, { error: "Unsupported Daily Planner action." });
}
