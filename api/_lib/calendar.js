// SchoolFlow Shared School Calendar & Events API (/api/calendar)
// Security & Tenant Isolation Model:
// - Verified Supabase JWT via authenticateSupabaseRequest(req) for Staff, Parent, and Student portals.
// - Strictly partitioned by auth.schoolId.
// - Server-side audience filtering ensures parents and students NEVER see staff_meeting or staff/teachers events.
// - Only authorized staff (admin, head_teacher, and class-scoped teachers) can create/update/delete events.
// - Dispatches server-side notifications when new school calendar / exam events are published.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getMatchingServiceRoleKey,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { dispatchSchoolNotifications } from "./notifications.js";
import { enforceRateLimit } from "./rate-limit.js";
import {
  eventOccursOnDate,
  filterCalendarEventsForRole,
  getEventTypeMeta,
  isValidCalendarDateKey,
  validateCalendarEventInput,
} from "../../src/school-calendar-utils.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const fallbackEventsBySchool = new Map();

export function __resetFallbackCalendarForTests() {
  fallbackEventsBySchool.clear();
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

function isMissingCalendarRelation(status, bodyText = "") {
  if (status === 404) return true;
  const text = String(bodyText || "").toLowerCase();
  return (
    text.includes("42p01") ||
    text.includes("pgrst205") ||
    (text.includes("school_calendar_events") &&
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

async function resolveCallerClassIds(req, auth) {
  const portal = String(auth.portal || "").toLowerCase();
  const role = String(auth.role || "").toLowerCase();
  const { url, headers } = buildRestHeaders(req, { useServiceRole: true });
  const schoolFilter = `school_id=eq.${encodeURIComponent(auth.schoolId)}`;

  if (portal === "student" || role === "student") {
    return auth.classId ? [auth.classId] : [];
  }

  if (portal === "parent" || role === "parent") {
    const links = await safeSelect(
      `${url}/rest/v1/student_guardians?select=student_id&guardian_user_id=eq.${encodeURIComponent(
        auth.userId
      )}&${schoolFilter}&limit=25`,
      headers
    );
    const studentIds = [...new Set(links.rows.map((r) => r.student_id).filter(Boolean))];
    if (!studentIds.length) return [];
    const inList = studentIds.map((id) => encodeURIComponent(id)).join(",");
    const stuOut = await safeSelect(
      `${url}/rest/v1/students?select=class_id&${schoolFilter}&id=in.(${inList})&active=eq.true&limit=25`,
      headers
    );
    return [...new Set(stuOut.rows.map((s) => s.class_id).filter(Boolean))];
  }

  if (role === "teacher") {
    const clsOut = await safeSelect(
      `${url}/rest/v1/classes?select=id&${schoolFilter}&teacher_id=eq.${encodeURIComponent(auth.userId)}&limit=50`,
      headers
    );
    return clsOut.rows.map((c) => c.id).filter(Boolean);
  }

  return [];
}

/**
 * Reusable server helper for Daily Planner overlays.
 * Returns role-filtered school calendar events occurring on `dateKey` for `auth.schoolId`.
 */
export async function getCalendarEventsForDateServer(req, auth, dateKey, precomputedClassIds = null) {
  if (!auth?.schoolId || !isValidCalendarDateKey(dateKey)) return [];
  const { url, headers } = buildRestHeaders(req, { useServiceRole: true });
  const schoolFilter = `school_id=eq.${encodeURIComponent(auth.schoolId)}`;
  const dateFilter = `start_date=lte.${encodeURIComponent(dateKey)}&end_date=gte.${encodeURIComponent(dateKey)}`;
  const out = await safeSelect(
    `${url}/rest/v1/school_calendar_events?select=*&${schoolFilter}&${dateFilter}&order=is_all_day.desc,start_time.asc.nullslast&limit=40`,
    headers
  );

  let rawRows = [];
  if (out.ok) {
    rawRows = out.rows;
  } else if (isMissingCalendarRelation(out.status, out.text)) {
    const list = fallbackEventsBySchool.get(auth.schoolId) || [];
    rawRows = list.filter((ev) => eventOccursOnDate(ev, dateKey));
  } else {
    return [];
  }

  const classIds = Array.isArray(precomputedClassIds)
    ? precomputedClassIds
    : await resolveCallerClassIds(req, auth);

  return filterCalendarEventsForRole(rawRows, {
    portal: auth.portal,
    role: auth.role,
    classIds,
  });
}

function mapCalendarAudienceToNotificationAudience(audience) {
  if (audience === "staff" || audience === "teachers") return "staff";
  if (audience === "parents") return "parents";
  if (audience === "students") return "students";
  if (audience === "class") return "class";
  return "all";
}

export async function handleCalendarRequest(req, res) {
  let auth;
  try {
    auth = await authenticateSupabaseRequest(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, {
      error: err?.message || "Sign in is required to access the School Calendar.",
    });
  }

  if (!auth?.userId || !auth?.schoolId) {
    return sendJson(res, 403, { error: "Active school membership is required." });
  }

  const portal = String(auth.portal || "").toLowerCase();
  const role = String(auth.role || "").toLowerCase();
  const canManageAll = portal === "staff" && (role === "admin" || role === "head_teacher");
  const canManageClass = portal === "staff" && role === "teacher";
  const canManage = canManageAll || canManageClass;

  const { url, headers: userHeaders } = buildRestHeaders(req, { useServiceRole: false });
  const { headers: readHeaders } = buildRestHeaders(req, { useServiceRole: true });
  const schoolFilter = `school_id=eq.${encodeURIComponent(auth.schoolId)}`;

  // ── GET: Fetch school calendar events strictly filtered for caller's role & classes ──
  if (req.method === "GET") {
    let reqUrl;
    try {
      reqUrl = new URL(req.url || "/", "http://localhost");
    } catch {
      return sendJson(res, 400, { error: "Invalid request URL." });
    }
    const fromDate = String(reqUrl.searchParams.get("from") || "").trim();
    const toDate = String(reqUrl.searchParams.get("to") || "").trim();
    const typeFilter = String(reqUrl.searchParams.get("type") || "").trim().toLowerCase();

    const filters = [schoolFilter];
    if (isValidCalendarDateKey(fromDate)) filters.push(`end_date=gte.${encodeURIComponent(fromDate)}`);
    if (isValidCalendarDateKey(toDate)) filters.push(`start_date=lte.${encodeURIComponent(toDate)}`);
    if (typeFilter && typeFilter !== "all") filters.push(`event_type=eq.${encodeURIComponent(typeFilter)}`);

    const [eventsOut, classesOut, classIds] = await Promise.all([
      safeSelect(
        `${url}/rest/v1/school_calendar_events?select=*&${filters.join("&")}&order=start_date.asc,start_time.asc.nullslast&limit=250`,
        readHeaders
      ),
      safeSelect(`${url}/rest/v1/classes?select=id,name,teacher_id&${schoolFilter}&order=name.asc&limit=100`, readHeaders),
      resolveCallerClassIds(req, auth),
    ]);

    const classNameById = new Map((classesOut.rows || []).map((c) => [String(c.id), c.name]));

    let storageMode = "supabase";
    let rawEvents = [];
    if (eventsOut.ok) {
      rawEvents = eventsOut.rows;
    } else if (isMissingCalendarRelation(eventsOut.status, eventsOut.text)) {
      storageMode = "fallback";
      rawEvents = [...(fallbackEventsBySchool.get(auth.schoolId) || [])];
      if (isValidCalendarDateKey(fromDate)) rawEvents = rawEvents.filter((e) => e.end_date >= fromDate);
      if (isValidCalendarDateKey(toDate)) rawEvents = rawEvents.filter((e) => e.start_date <= toDate);
      if (typeFilter && typeFilter !== "all") rawEvents = rawEvents.filter((e) => e.event_type === typeFilter);
      rawEvents.sort((a, b) => String(a.start_date).localeCompare(String(b.start_date)));
    } else {
      return sendJson(res, 502, { error: "Could not load school calendar events." });
    }

    const filtered = filterCalendarEventsForRole(rawEvents, { portal, role, classIds }).map((ev) => ({
      ...ev,
      class_name: ev.class_id ? classNameById.get(String(ev.class_id)) || "" : "",
    }));

    const manageableClasses = canManageAll
      ? classesOut.rows.map((c) => ({ id: c.id, name: c.name }))
      : canManageClass
        ? classesOut.rows.filter((c) => c.teacher_id === auth.userId).map((c) => ({ id: c.id, name: c.name }))
        : [];

    return sendJson(res, 200, {
      ok: true,
      storageMode,
      portal,
      role,
      canManage,
      canManageAll,
      manageableClasses,
      events: filtered,
    });
  }

  // ── POST / PATCH / DELETE: Staff-only Calendar Event Management ──
  if (!["POST", "PATCH", "DELETE"].includes(req.method)) {
    return sendJson(res, 405, { error: "Method not allowed on Calendar API." });
  }
  if (!canManage) {
    return sendJson(res, 403, { error: "Only authorized school staff can modify school calendar events." });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || "Invalid JSON request body." });
  }

  const action = String(body?.action || "").trim().toLowerCase();
  try {
    enforceRateLimit({ bucket: "calendar-write", key: `${auth.schoolId}:${auth.userId}`, limit: 40, windowMs: 60_000 });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, { error: err?.message || "Too many requests." });
  }
  const teacherClassIds = canManageClass ? await resolveCallerClassIds(req, auth) : [];

  if (action === "create") {
    const validated = validateCalendarEventInput(body, {
      role,
      allowedTeacherClassIds: teacherClassIds,
    });
    if (!validated.ok) return sendJson(res, 400, { error: validated.error });

    const row = {
      school_id: auth.schoolId,
      ...validated.value,
      created_by: auth.userId,
      created_by_name: auth.fullName || auth.email || "School Staff",
    };

    const postRes = await fetch(`${url}/rest/v1/school_calendar_events`, {
      method: "POST",
      headers: { ...userHeaders, Prefer: "return=representation" },
      body: JSON.stringify(row),
    }).catch(() => null);

    let savedEvent = null;
    let storageMode = "supabase";

    if (postRes?.ok) {
      const inserted = await postRes.json().catch(() => []);
      savedEvent = inserted?.[0] || row;
    } else {
      const errText = postRes ? await postRes.text().catch(() => "") : "network_error";
      if (!postRes || isMissingCalendarRelation(postRes.status, errText)) {
        storageMode = "fallback";
        const nowIso = new Date().toISOString();
        savedEvent = { id: crypto.randomUUID(), ...row, created_at: nowIso, updated_at: nowIso };
        const list = [...(fallbackEventsBySchool.get(auth.schoolId) || []), savedEvent];
        fallbackEventsBySchool.set(auth.schoolId, list);
      } else {
        return sendJson(res, 400, { error: "Could not save school calendar event." });
      }
    }

    // Dispatch non-blocking role-scoped notification to eligible school members
    if (body?.notify !== false && savedEvent?.id) {
      const typeMeta = getEventTypeMeta(savedEvent.event_type);
      const isExam = savedEvent.event_type === "examination";
      await dispatchSchoolNotifications({
        req,
        schoolId: auth.schoolId,
        actorUserId: auth.userId,
        eventType: isExam ? "exam_reminder" : "calendar_event",
        entityType: "school_calendar_event",
        entityId: savedEvent.id,
        title: `${typeMeta.shortLabel}: ${savedEvent.title}`,
        body: [
          savedEvent.start_date === savedEvent.end_date
            ? `Date: ${savedEvent.start_date}`
            : `Dates: ${savedEvent.start_date} to ${savedEvent.end_date}`,
          savedEvent.location ? `Location: ${savedEvent.location}` : "",
          savedEvent.description ? savedEvent.description.slice(0, 140) : "",
        ]
          .filter(Boolean)
          .join(" · "),
        priority: isExam || savedEvent.event_type === "resumption" ? "high" : "normal",
        actionTab: "calendar",
        audience: mapCalendarAudienceToNotificationAudience(savedEvent.audience),
        classId: savedEvent.class_id || null,
        metadata: {
          event_type: savedEvent.event_type,
          start_date: savedEvent.start_date,
          end_date: savedEvent.end_date,
        },
      }).catch(() => {});
    }

    return sendJson(res, 201, { ok: true, storageMode, event: savedEvent });
  }

  if (action === "update") {
    const eventId = String(body?.id || "").trim();
    if (!UUID_RE.test(eventId)) return sendJson(res, 400, { error: "Valid event ID is required." });

    const validated = validateCalendarEventInput(body, {
      role,
      allowedTeacherClassIds: teacherClassIds,
    });
    if (!validated.ok) return sendJson(res, 400, { error: validated.error });

    const patch = {
      ...validated.value,
      updated_at: new Date().toISOString(),
    };

    const ownerScope = canManageAll ? "" : `&created_by=eq.${encodeURIComponent(auth.userId)}`;
    const patchRes = await fetch(
      `${url}/rest/v1/school_calendar_events?id=eq.${encodeURIComponent(eventId)}&${schoolFilter}${ownerScope}`,
      {
        method: "PATCH",
        headers: { ...userHeaders, Prefer: "return=representation" },
        body: JSON.stringify(patch),
      }
    ).catch(() => null);

    if (patchRes?.ok) {
      const updated = await patchRes.json().catch(() => []);
      if (!updated?.length) return sendJson(res, 404, { error: "Calendar event not found or not editable." });
      return sendJson(res, 200, { ok: true, storageMode: "supabase", event: updated[0] });
    }
    const errText = patchRes ? await patchRes.text().catch(() => "") : "network_error";
    if (!patchRes || isMissingCalendarRelation(patchRes.status, errText)) {
      const list = [...(fallbackEventsBySchool.get(auth.schoolId) || [])];
      const idx = list.findIndex(
        (ev) => ev.id === eventId && (canManageAll || ev.created_by === auth.userId)
      );
      if (idx < 0) return sendJson(res, 404, { error: "Calendar event not found or not editable." });
      list[idx] = { ...list[idx], ...patch };
      fallbackEventsBySchool.set(auth.schoolId, list);
      return sendJson(res, 200, { ok: true, storageMode: "fallback", event: list[idx] });
    }
    return sendJson(res, 400, { error: "Could not update calendar event." });
  }

  if (action === "delete") {
    const eventId = String(body?.id || "").trim();
    if (!UUID_RE.test(eventId)) return sendJson(res, 400, { error: "Valid event ID is required." });

    const ownerScope = canManageAll ? "" : `&created_by=eq.${encodeURIComponent(auth.userId)}`;
    const delRes = await fetch(
      `${url}/rest/v1/school_calendar_events?id=eq.${encodeURIComponent(eventId)}&${schoolFilter}${ownerScope}`,
      {
        method: "DELETE",
        headers: { ...userHeaders, Prefer: "return=representation" },
      }
    ).catch(() => null);

    if (delRes?.ok) {
      const deleted = await delRes.json().catch(() => []);
      if (!deleted?.length) return sendJson(res, 404, { error: "Calendar event not found or cannot be deleted." });
      return sendJson(res, 200, { ok: true, storageMode: "supabase", deletedId: eventId });
    }
    const errText = delRes ? await delRes.text().catch(() => "") : "network_error";
    if (!delRes || isMissingCalendarRelation(delRes.status, errText)) {
      const prev = fallbackEventsBySchool.get(auth.schoolId) || [];
      const next = prev.filter(
        (ev) => !(ev.id === eventId && (canManageAll || ev.created_by === auth.userId))
      );
      if (next.length === prev.length) {
        return sendJson(res, 404, { error: "Calendar event not found or cannot be deleted." });
      }
      fallbackEventsBySchool.set(auth.schoolId, next);
      return sendJson(res, 200, { ok: true, storageMode: "fallback", deletedId: eventId });
    }
    return sendJson(res, 400, { error: "Could not delete calendar event." });
  }

  return sendJson(res, 400, { error: "Unsupported Calendar action." });
}
