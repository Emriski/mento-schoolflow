// SchoolFlow Calendar & Events — Pure Isomorphic Helpers
// Shared by /api/_lib/calendar.js, /api/_lib/daily-planner.js, and /src/school-calendar-ui.js.

export const CALENDAR_EVENT_TYPES = [
  { key: "academic", label: "Academic Calendar", shortLabel: "Academic", color: "#2563eb" },
  { key: "examination", label: "Examination Schedule", shortLabel: "Exam", color: "#dc2626" },
  { key: "holiday", label: "School Holiday", shortLabel: "Holiday", color: "#059669" },
  { key: "pta_meeting", label: "PTA Meeting", shortLabel: "PTA", color: "#7c3aed" },
  { key: "staff_meeting", label: "Staff Meeting", shortLabel: "Staff Only", color: "#475569", staffOnly: true },
  { key: "excursion", label: "Excursion & Trip", shortLabel: "Excursion", color: "#0284c7" },
  { key: "sports", label: "Sports Event", shortLabel: "Sports", color: "#d97706" },
  { key: "special_programme", label: "Special Programme", shortLabel: "Programme", color: "#db2777" },
  { key: "resumption", label: "School Resumption", shortLabel: "Resumption", color: "#0d9488" },
  { key: "closing", label: "Closing / Vacation", shortLabel: "Closing", color: "#ea580c" },
];

export const CALENDAR_EVENT_TYPE_MAP = Object.fromEntries(
  CALENDAR_EVENT_TYPES.map((t) => [t.key, t])
);

export const CALENDAR_AUDIENCES = [
  { key: "all", label: "Whole School (Staff, Parents & Students)" },
  { key: "parents", label: "Parents & Guardians" },
  { key: "students", label: "Students" },
  { key: "class", label: "Specific Class" },
  { key: "staff", label: "All School Staff Only" },
  { key: "teachers", label: "Teachers Only" },
];

const VALID_EVENT_TYPES = new Set(CALENDAR_EVENT_TYPES.map((t) => t.key));
const VALID_AUDIENCES = new Set(CALENDAR_AUDIENCES.map((a) => a.key));
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function getEventTypeMeta(eventType) {
  const key = String(eventType || "academic").trim().toLowerCase();
  return CALENDAR_EVENT_TYPE_MAP[key] || CALENDAR_EVENT_TYPES[0];
}

export function isValidCalendarDateKey(value) {
  const str = String(value || "").trim();
  if (!DATE_KEY_RE.test(str)) return false;
  const [y, m, d] = str.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function normalizeCalendarTime(value) {
  const raw = String(value || "").trim().slice(0, 5);
  return TIME_RE.test(raw) ? raw : null;
}

export function sanitizeCalendarColor(hex, fallback = "#2563eb") {
  const s = String(hex || "").trim();
  return HEX_COLOR_RE.test(s) ? s.toLowerCase() : fallback;
}

export function toCalendarDateKey(dateObj = new Date()) {
  const dt = dateObj instanceof Date ? dateObj : new Date(dateObj);
  if (Number.isNaN(dt.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  }
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

export function formatCalendarDateRange(startDate, endDate) {
  if (!isValidCalendarDateKey(startDate)) return "";
  const parse = (k) => {
    const [y, m, d] = k.split("-").map(Number);
    return new Date(y, m - 1, d);
  };
  const s = parse(startDate);
  const sLabel = s.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", year: "numeric" });
  if (!isValidCalendarDateKey(endDate) || endDate === startDate) return sLabel;
  const e = parse(endDate);
  const sameYear = s.getFullYear() === e.getFullYear();
  const eLabel = e.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  });
  return `${sLabel} – ${eLabel}`;
}

export function formatCalendarTimeRange(event) {
  if (!event || event.is_all_day || !event.start_time || !event.end_time) return "All day";
  const fmt = (t) => {
    const [hh, mm] = String(t).split(":").map(Number);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return t;
    const suffix = hh >= 12 ? "PM" : "AM";
    const h12 = hh % 12 || 12;
    return `${h12}:${String(mm).padStart(2, "0")} ${suffix}`;
  };
  return `${fmt(event.start_time)} – ${fmt(event.end_time)}`;
}

/**
 * Strictly filters calendar events by verified portal, role, and class membership.
 * Guarantees parents & students NEVER receive `staff_meeting` or `staff`/`teachers` audience events.
 */
export function filterCalendarEventsForRole(events = [], { portal = "staff", role = "", classIds = [] } = {}) {
  const p = String(portal || "").trim().toLowerCase();
  const r = String(role || "").trim().toLowerCase();
  const allowedClasses = new Set((Array.isArray(classIds) ? classIds : []).filter(Boolean).map(String));

  return (Array.isArray(events) ? events : []).filter((ev) => {
    if (!ev || !ev.id) return false;
    const type = String(ev.event_type || "academic").trim().toLowerCase();
    const audience = String(ev.audience || "all").trim().toLowerCase();

    if (p === "student" || r === "student") {
      if (type === "staff_meeting") return false;
      if (audience === "staff" || audience === "teachers" || audience === "parents") return false;
      if (audience === "class" && ev.class_id && !allowedClasses.has(String(ev.class_id))) return false;
      return true;
    }

    if (p === "parent" || r === "parent") {
      if (type === "staff_meeting") return false;
      if (audience === "staff" || audience === "teachers") return false;
      if (audience === "class" && ev.class_id && !allowedClasses.has(String(ev.class_id))) return false;
      return true;
    }

    // Staff roles (admin, head_teacher, teacher, bursar, finance, etc.) see all school events
    return true;
  });
}

export function validateCalendarEventInput(payload = {}, { role = "admin", allowedTeacherClassIds = [] } = {}) {
  const title = String(payload.title || "").trim();
  if (title.length < 2 || title.length > 160) {
    return { ok: false, error: "Event title must be between 2 and 160 characters." };
  }

  const eventType = String(payload.event_type || "academic").trim().toLowerCase();
  if (!VALID_EVENT_TYPES.has(eventType)) {
    return { ok: false, error: "Select a valid school event category." };
  }

  let audience = String(payload.audience || "all").trim().toLowerCase();
  if (!VALID_AUDIENCES.has(audience)) {
    return { ok: false, error: "Select a valid target audience." };
  }

  // Enforce staff_meeting privacy rule: staff meetings can NEVER target parents or students
  if (eventType === "staff_meeting" && !["staff", "teachers"].includes(audience)) {
    audience = "staff";
  }

  const normalizedRole = String(role || "").trim().toLowerCase();
  let classId = payload.class_id ? String(payload.class_id).trim() : null;

  if (normalizedRole === "teacher") {
    if (eventType === "staff_meeting") {
      return { ok: false, error: "Only school administrators or head teachers can schedule staff meetings." };
    }
    audience = "class";
    if (!classId) {
      return { ok: false, error: "Teachers must assign class events to one of their classes." };
    }
    const allowed = new Set((allowedTeacherClassIds || []).map(String));
    if (allowed.size && !allowed.has(classId)) {
      return { ok: false, error: "You can only create calendar events for your assigned classes." };
    }
  } else if (audience === "class" && !classId) {
    return { ok: false, error: "Select the target class for a class-specific event." };
  } else if (audience !== "class") {
    classId = null;
  }

  const startDate = String(payload.start_date || "").trim();
  const endDate = String(payload.end_date || startDate).trim();
  if (!isValidCalendarDateKey(startDate)) {
    return { ok: false, error: "Provide a valid start date (YYYY-MM-DD)." };
  }
  if (!isValidCalendarDateKey(endDate)) {
    return { ok: false, error: "Provide a valid end date (YYYY-MM-DD)." };
  }
  if (endDate < startDate) {
    return { ok: false, error: "End date cannot be earlier than start date." };
  }

  const isAllDay = payload.is_all_day !== false && payload.is_all_day !== "false";
  let startTime = null;
  let endTime = null;
  if (!isAllDay) {
    startTime = normalizeCalendarTime(payload.start_time);
    endTime = normalizeCalendarTime(payload.end_time);
    if (!startTime || !endTime) {
      return { ok: false, error: "Provide valid start and end times for timed events." };
    }
    if (endTime <= startTime) {
      return { ok: false, error: "End time must be later than start time." };
    }
  }

  const meta = getEventTypeMeta(eventType);
  const colorHex = sanitizeCalendarColor(payload.color_hex, meta.color);
  const description = String(payload.description || "").trim().slice(0, 1000);
  const location = String(payload.location || "").trim().slice(0, 160);
  const term = String(payload.term || "").trim().slice(0, 40);
  const academicYear = String(payload.academic_year || "").trim().slice(0, 20);

  return {
    ok: true,
    value: {
      title,
      description,
      event_type: eventType,
      audience,
      class_id: classId,
      start_date: startDate,
      end_date: endDate,
      start_time: startTime,
      end_time: endTime,
      is_all_day: isAllDay,
      location,
      color_hex: colorHex,
      term,
      academic_year: academicYear,
    },
  };
}

export function eventOccursOnDate(event, dateKey) {
  if (!event || !isValidCalendarDateKey(dateKey)) return false;
  const s = String(event.start_date || "").slice(0, 10);
  const e = String(event.end_date || s).slice(0, 10);
  return s <= dateKey && dateKey <= e;
}

export function getEventsForDate(events = [], dateKey) {
  return (Array.isArray(events) ? events : [])
    .filter((ev) => eventOccursOnDate(ev, dateKey))
    .sort((a, b) => {
      if (Boolean(a.is_all_day) !== Boolean(b.is_all_day)) return a.is_all_day ? -1 : 1;
      return String(a.start_time || "").localeCompare(String(b.start_time || ""));
    });
}

export function buildMonthGridDays(year, monthIndex) {
  const firstDay = new Date(year, monthIndex, 1);
  const startDow = firstDay.getDay(); // 0=Sun..6=Sat
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const cells = [];

  const prevMonthDays = new Date(year, monthIndex, 0).getDate();
  for (let i = startDow - 1; i >= 0; i -= 1) {
    const d = new Date(year, monthIndex - 1, prevMonthDays - i);
    cells.push({ dateKey: toCalendarDateKey(d), dayNum: d.getDate(), inMonth: false });
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const d = new Date(year, monthIndex, day);
    cells.push({ dateKey: toCalendarDateKey(d), dayNum: day, inMonth: true });
  }
  while (cells.length % 7 !== 0 || cells.length < 35) {
    const offset = cells.length - (startDow + daysInMonth) + 1;
    const d = new Date(year, monthIndex + 1, offset);
    cells.push({ dateKey: toCalendarDateKey(d), dayNum: d.getDate(), inMonth: false });
  }
  return cells;
}

function escapeIcsText(val) {
  return String(val || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function buildCalendarEventIcs(event, schoolName = "SchoolFlow") {
  if (!event) return "";
  const uid = `${event.id || Date.now()}@schoolflow`;
  const stamp = new Date().toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
  const startCompact = String(event.start_date || "").replace(/-/g, "");
  let dtStartLine = `DTSTART;VALUE=DATE:${startCompact}`;
  let dtEndLine = `DTEND;VALUE=DATE:${startCompact}`;

  if (event.is_all_day || !event.start_time || !event.end_time) {
    const [y, m, d] = String(event.end_date || event.start_date).split("-").map(Number);
    const nextDay = new Date(Date.UTC(y, m - 1, d + 1));
    const endCompact = `${nextDay.getUTCFullYear()}${String(nextDay.getUTCMonth() + 1).padStart(2, "0")}${String(
      nextDay.getUTCDate()
    ).padStart(2, "0")}`;
    dtEndLine = `DTEND;VALUE=DATE:${endCompact}`;
  } else {
    const endCompact = String(event.end_date || event.start_date).replace(/-/g, "");
    dtStartLine = `DTSTART:${startCompact}T${event.start_time.replace(":", "")}00`;
    dtEndLine = `DTEND:${endCompact}T${event.end_time.replace(":", "")}00`;
  }

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${escapeIcsText(schoolName)}//SchoolFlow Calendar//EN`,
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    dtStartLine,
    dtEndLine,
    `SUMMARY:${escapeIcsText(event.title)}`,
    event.description ? `DESCRIPTION:${escapeIcsText(event.description)}` : "",
    event.location ? `LOCATION:${escapeIcsText(event.location)}` : "",
    "END:VEVENT",
    "END:VCALENDAR",
  ]
    .filter(Boolean)
    .join("\r\n");
}
