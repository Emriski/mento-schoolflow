// SchoolFlow Daily Planner — Pure Shared Utilities (Isomorphic: Client + Server + Tests)
// Inspired by the Preach My Gospel missionary daily planner:
// - Structured half-hour time blocks with automatic routine presets (breakfast, lunch, dinner, breaks, study/planning)
// - Accessible, customizable color-coded activity categories (always paired with explicit text labels)
// - Strict role-based defaults & isolation for Student, Staff, and Parent portals

export const PLANNER_PORTALS = Object.freeze(["student", "staff", "parent"]);

export const PLANNER_COLOR_SWATCHES = Object.freeze([
  { name: "Cobalt", hex: "#2563eb" },
  { name: "Emerald", hex: "#0f766e" },
  { name: "Amber", hex: "#b45309" },
  { name: "Crimson", hex: "#be123c" },
  { name: "Indigo", hex: "#4338ca" },
  { name: "Forest", hex: "#15803d" },
  { name: "Plum", hex: "#7e22ce" },
  { name: "Slate", hex: "#475569" },
]);

export const DAY_NAMES_FULL = Object.freeze([
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
]);

export const DAY_NAMES_SHORT = Object.freeze(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizePlannerPortal(portal, role = "") {
  const p = String(portal || "").trim().toLowerCase();
  if (p === "student" || p === "parent" || p === "staff") return p;
  const r = String(role || "").trim().toLowerCase();
  if (r === "student") return "student";
  if (r === "parent" || r === "guardian") return "parent";
  return "staff";
}

export function isValidDateKey(value) {
  if (!DATE_RE.test(String(value || "").trim())) return false;
  const [y, m, d] = String(value).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function toLocalDateKey(date = new Date()) {
  const dt = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function shiftDateKey(dateKey, deltaDays = 0) {
  const base = isValidDateKey(dateKey) ? dateKey : toLocalDateKey();
  const [y, m, d] = base.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(deltaDays || 0)));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(
    dt.getUTCDate()
  ).padStart(2, "0")}`;
}

export function getDayOfWeekFromDateKey(dateKey) {
  const safe = isValidDateKey(dateKey) ? dateKey : toLocalDateKey();
  const [y, m, d] = safe.split("-").map(Number);
  // Returns 0=Sunday .. 6=Saturday
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function getIsoWeekdayFromDateKey(dateKey) {
  // Returns 1=Monday .. 7=Sunday (matches SchoolFlow class_timetables.day_of_week where 1=Mon..5=Fri)
  const dow = getDayOfWeekFromDateKey(dateKey);
  return dow === 0 ? 7 : dow;
}

export function formatPlannerDateHeading(dateKey) {
  const safe = isValidDateKey(dateKey) ? dateKey : toLocalDateKey();
  const [y, m, d] = safe.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  try {
    return new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(dt);
  } catch {
    return safe;
  }
}

export function buildWeekDateKeys(anchorDateKey) {
  const safe = isValidDateKey(anchorDateKey) ? anchorDateKey : toLocalDateKey();
  const isoDay = getIsoWeekdayFromDateKey(safe); // 1=Mon .. 7=Sun
  const mondayKey = shiftDateKey(safe, -(isoDay - 1));
  return Array.from({ length: 7 }, (_, idx) => {
    const key = shiftDateKey(mondayKey, idx);
    const dow = getDayOfWeekFromDateKey(key);
    return {
      dateKey: key,
      dayShort: DAY_NAMES_SHORT[dow],
      dayFull: DAY_NAMES_FULL[dow],
      dayNum: Number(key.slice(8, 10)),
    };
  });
}

export function isValidTimeStr(value) {
  return TIME_RE.test(String(value || "").trim());
}

export function normalizeTimeStr(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  // Accept HH:MM or HH:MM:SS from Postgres time columns
  const match = raw.match(/^([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/);
  if (!match) return null;
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

export function timeToMinutes(timeStr) {
  const norm = normalizeTimeStr(timeStr);
  if (!norm) return null;
  const [hh, mm] = norm.split(":").map(Number);
  return hh * 60 + mm;
}

export function minutesToTime(totalMinutes) {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(Number(totalMinutes) || 0)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, "0");
  const mm = String(clamped % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function formatTimeDisplay(timeStr) {
  const mins = timeToMinutes(timeStr);
  if (mins === null) return "Flexible";
  const h24 = Math.floor(mins / 60);
  const mm = String(mins % 60).padStart(2, "0");
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 || 12;
  return `${h12}:${mm} ${suffix}`;
}

export function formatDurationMinutes(startStr, endStr) {
  const s = timeToMinutes(startStr);
  const e = timeToMinutes(endStr);
  if (s === null || e === null || e <= s) return "";
  const diff = e - s;
  const hrs = Math.floor(diff / 60);
  const rem = diff % 60;
  if (hrs && rem) return `${hrs}h ${rem}m`;
  if (hrs) return `${hrs}h`;
  return `${rem}m`;
}

export function sanitizeHexColor(value, fallback = "#2563eb") {
  const clean = String(value || "").trim();
  return HEX_RE.test(clean) ? clean.toLowerCase() : fallback;
}

export function getDefaultCategoriesForRole(portal, role = "") {
  const scope = normalizePlannerPortal(portal, role);
  if (scope === "student") {
    return [
      { key: "classes", label: "Classes", color: "#2563eb" },
      { key: "study", label: "Personal Study", color: "#4338ca" },
      { key: "assignment", label: "Assignments & Prep", color: "#be123c" },
      { key: "meals", label: "Meals", color: "#b45309" },
      { key: "break", label: "Rest & Breaks", color: "#0f766e" },
      { key: "reflection", label: "Daily Review", color: "#7e22ce" },
    ];
  }
  if (scope === "parent") {
    return [
      { key: "family", label: "Family & School Run", color: "#0f766e" },
      { key: "homework_support", label: "Homework Support", color: "#4338ca" },
      { key: "school_events", label: "School & Meetings", color: "#2563eb" },
      { key: "meals", label: "Family Meals", color: "#b45309" },
      { key: "break", label: "Rest & Personal", color: "#15803d" },
      { key: "reflection", label: "Evening Plan", color: "#7e22ce" },
    ];
  }
  // Staff (Admin, Head Teacher, Teacher, Finance/Bursar, Security, Front Desk, Staff)
  return [
    { key: "teaching", label: "Classes & Instruction", color: "#2563eb" },
    { key: "prep", label: "Lesson Prep & Study", color: "#4338ca" },
    { key: "staff_ops", label: "Staff & Admin Ops", color: "#be123c" },
    { key: "meetings", label: "Briefings & Meetings", color: "#0f766e" },
    { key: "meals", label: "Meals", color: "#b45309" },
    { key: "break", label: "Breaks & Renewal", color: "#15803d" },
    { key: "reflection", label: "Evening Planning", color: "#7e22ce" },
  ];
}

export function getDefaultPresetsForRole(portal, role = "") {
  const scope = normalizePlannerPortal(portal, role);
  const subRole = String(role || "").trim().toLowerCase();

  if (scope === "student") {
    return [
      {
        key: "morning_prep",
        title: "Morning Preparation & Daily Goals",
        start_time: "06:30",
        end_time: "07:00",
        category_key: "reflection",
        color_hex: "#7e22ce",
        enabled: true,
        notes: "Review today's timetable, pack books, and set your top 3 study goals.",
      },
      {
        key: "breakfast",
        title: "Breakfast",
        start_time: "07:00",
        end_time: "07:30",
        category_key: "meals",
        color_hex: "#b45309",
        enabled: true,
        notes: "Healthy morning meal before lessons begin.",
      },
      {
        key: "midday_break",
        title: "Mid-Morning Short Break",
        start_time: "10:30",
        end_time: "10:50",
        category_key: "break",
        color_hex: "#0f766e",
        enabled: true,
        notes: "Stretch, hydrate, and reset focus between classes.",
      },
      {
        key: "lunch",
        title: "Lunch & Midday Rest",
        start_time: "13:00",
        end_time: "13:45",
        category_key: "meals",
        color_hex: "#b45309",
        enabled: true,
        notes: "Refuel and recharge for afternoon learning.",
      },
      {
        key: "homework_study",
        title: "Focused Study & Homework Block",
        start_time: "16:30",
        end_time: "18:00",
        category_key: "study",
        color_hex: "#4338ca",
        enabled: true,
        notes: "Work through upcoming assignments and review class notes.",
      },
      {
        key: "dinner",
        title: "Dinner",
        start_time: "19:00",
        end_time: "19:45",
        category_key: "meals",
        color_hex: "#b45309",
        enabled: true,
        notes: "Evening meal with family.",
      },
      {
        key: "evening_review",
        title: "Evening Review & Tomorrow's Plan",
        start_time: "20:30",
        end_time: "21:00",
        category_key: "reflection",
        color_hex: "#7e22ce",
        enabled: true,
        notes: "Check off completed tasks and preview tomorrow's due dates.",
      },
    ];
  }

  if (scope === "parent") {
    return [
      {
        key: "breakfast",
        title: "Family Breakfast & School Readiness",
        start_time: "06:45",
        end_time: "07:30",
        category_key: "meals",
        color_hex: "#b45309",
        enabled: true,
        notes: "Morning meal, uniform check, and school bag readiness.",
      },
      {
        key: "school_dropoff",
        title: "Morning School Drop-off",
        start_time: "07:30",
        end_time: "08:00",
        category_key: "family",
        color_hex: "#0f766e",
        enabled: true,
        notes: "Confirm arrival and check any urgent morning notices.",
      },
      {
        key: "lunch",
        title: "Lunch Break",
        start_time: "13:00",
        end_time: "13:45",
        category_key: "meals",
        color_hex: "#b45309",
        enabled: true,
        notes: "Midday pause and quick check on school announcements.",
      },
      {
        key: "homework_checkin",
        title: "Children's Homework & Reading Check-in",
        start_time: "17:00",
        end_time: "18:00",
        category_key: "homework_support",
        color_hex: "#4338ca",
        enabled: true,
        notes: "Review due assignments, reading progress, and upcoming tests.",
      },
      {
        key: "dinner",
        title: "Family Dinner",
        start_time: "19:00",
        end_time: "19:45",
        category_key: "meals",
        color_hex: "#b45309",
        enabled: true,
        notes: "Unplugged family time together.",
      },
      {
        key: "evening_review",
        title: "Evening Prep for Tomorrow",
        start_time: "20:30",
        end_time: "21:00",
        category_key: "reflection",
        color_hex: "#7e22ce",
        enabled: true,
        notes: "Confirm tomorrow's timetable, transport, and any school reminders.",
      },
    ];
  }

  // Staff defaults (adapt subtle labels for admin/finance vs teacher)
  const isAdminOrFinance = ["admin", "head_teacher", "finance", "bursar"].includes(subRole);
  return [
    {
      key: "breakfast",
      title: "Breakfast",
      start_time: "06:30",
      end_time: "07:00",
      category_key: "meals",
      color_hex: "#b45309",
      enabled: true,
      notes: "Start the morning fueled and unhurried.",
    },
    {
      key: "morning_prep",
      title: isAdminOrFinance ? "Morning Operations & Priority Review" : "Morning Lesson Prep & Materials",
      start_time: "07:15",
      end_time: "07:50",
      category_key: "prep",
      color_hex: "#4338ca",
      enabled: true,
      notes: isAdminOrFinance
        ? "Review daily priorities, staff coverage, and pending approvals."
        : "Finalize lesson notes, attendance register, and classroom readiness.",
    },
    {
      key: "midday_break",
      title: "Mid-Morning Break",
      start_time: "10:30",
      end_time: "10:50",
      category_key: "break",
      color_hex: "#15803d",
      enabled: true,
      notes: "Brief rest and refreshment between sessions.",
    },
    {
      key: "lunch",
      title: "Lunch Break",
      start_time: "13:00",
      end_time: "13:45",
      category_key: "meals",
      color_hex: "#b45309",
      enabled: true,
      notes: "Step away for lunch and midday renewal.",
    },
    {
      key: "afternoon_admin",
      title: isAdminOrFinance ? "Finance, Parent & Staff Follow-ups" : "Grading & Student Feedback",
      start_time: "15:15",
      end_time: "16:15",
      category_key: "staff_ops",
      color_hex: "#be123c",
      enabled: true,
      notes: isAdminOrFinance
        ? "Follow up on outstanding approvals, parent messages, and action items."
        : "Review student work, update scores, and prepare feedback notes.",
    },
    {
      key: "dinner",
      title: "Dinner",
      start_time: "19:00",
      end_time: "19:45",
      category_key: "meals",
      color_hex: "#b45309",
      enabled: true,
      notes: "Evening meal and personal recharge.",
    },
    {
      key: "evening_review",
      title: "Evening Planning & Reflection",
      start_time: "20:30",
      end_time: "21:00",
      category_key: "reflection",
      color_hex: "#7e22ce",
      enabled: true,
      notes: "Reflect on wins, note follow-ups, and outline tomorrow's key blocks.",
    },
  ];
}

export function sanitizeCategoryList(raw, portal = "staff", role = "") {
  const defaults = getDefaultCategoriesForRole(portal, role);
  if (!Array.isArray(raw) || !raw.length) return defaults;
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const key = String(item.key || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 36);
    const label = String(item.label || "").trim().slice(0, 48);
    if (!key || !label || seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      label,
      color: sanitizeHexColor(item.color, defaults[0]?.color || "#2563eb"),
    });
    if (out.length >= 12) break;
  }
  return out.length ? out : defaults;
}

export function sanitizePresetList(raw, portal = "staff", role = "") {
  const defaults = getDefaultPresetsForRole(portal, role);
  if (!Array.isArray(raw) || !raw.length) return defaults;
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const key = String(item.key || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 44);
    const title = String(item.title || "").trim().slice(0, 120);
    const start = normalizeTimeStr(item.start_time);
    const end = normalizeTimeStr(item.end_time);
    if (!key || !title || !start || !end || timeToMinutes(end) <= timeToMinutes(start)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      key,
      title,
      start_time: start,
      end_time: end,
      category_key:
        String(item.category_key || "break")
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, "")
          .slice(0, 36) || "break",
      color_hex: sanitizeHexColor(item.color_hex, "#0f766e"),
      enabled: item.enabled !== false,
      notes: String(item.notes || "").trim().slice(0, 280),
    });
    if (out.length >= 14) break;
  }
  return out.length ? out : defaults;
}

export function sanitizeDailyGoals(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let i = 0; i < raw.length && out.length < 5; i += 1) {
    const item = raw[i];
    if (!item || typeof item !== "object") continue;
    const text = String(item.text || "").trim().slice(0, 180);
    if (!text) continue;
    out.push({
      id: String(item.id || `goal-${i + 1}`).slice(0, 48),
      text,
      done: Boolean(item.done),
    });
  }
  return out;
}

export function validatePlannerBlockInput(payload, { fallbackCategory = "study", fallbackColor = "#2563eb" } = {}) {
  if (!payload || typeof payload !== "object") {
    return { ok: false, error: "Planner block payload is required." };
  }
  const title = String(payload.title || "").trim();
  if (!title) return { ok: false, error: "Activity title is required." };
  if (title.length > 160) return { ok: false, error: "Activity title must be 160 characters or fewer." };

  const planDate = String(payload.plan_date || payload.planDate || "").trim();
  if (!isValidDateKey(planDate)) {
    return { ok: false, error: "Valid plan_date (YYYY-MM-DD) is required." };
  }

  const rawStart = payload.start_time ?? payload.startTime ?? null;
  const rawEnd = payload.end_time ?? payload.endTime ?? null;
  let startTime = null;
  let endTime = null;
  if (rawStart || rawEnd) {
    startTime = normalizeTimeStr(rawStart);
    endTime = normalizeTimeStr(rawEnd);
    if (!startTime || !endTime) {
      return { ok: false, error: "Start time and end time must use HH:MM (24-hour) format." };
    }
    if (timeToMinutes(endTime) <= timeToMinutes(startTime)) {
      return { ok: false, error: "End time must be later than start time." };
    }
  }

  const rawKind = String(payload.block_kind || payload.blockKind || (startTime ? "custom" : "task"))
    .trim()
    .toLowerCase();
  const blockKind = ["custom", "preset", "task", "linked_school_item"].includes(rawKind)
    ? rawKind
    : startTime
      ? "custom"
      : "task";

  const rawPriority = String(payload.priority || "normal").trim().toLowerCase();
  const priority = ["low", "normal", "high"].includes(rawPriority) ? rawPriority : "normal";

  const categoryKey =
    String(payload.category_key || payload.categoryKey || fallbackCategory)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, "")
      .slice(0, 36) || fallbackCategory;

  const rawSourceType = payload.source_ref_type || payload.sourceRefType || null;
  const sourceRefType = ["timetable", "homework", "assessment", "announcement", "meeting"].includes(
    String(rawSourceType || "").toLowerCase()
  )
    ? String(rawSourceType).toLowerCase()
    : null;

  return {
    ok: true,
    value: {
      plan_date: planDate,
      title,
      notes: String(payload.notes || "").trim().slice(0, 1000),
      start_time: startTime,
      end_time: endTime,
      category_key: categoryKey,
      color_hex: sanitizeHexColor(payload.color_hex || payload.colorHex, fallbackColor),
      block_kind: blockKind,
      preset_key: payload.preset_key ? String(payload.preset_key).trim().slice(0, 48) : null,
      priority,
      is_completed: Boolean(payload.is_completed ?? payload.isCompleted),
      source_ref_type: sourceRefType,
      source_ref_id: payload.source_ref_id ? String(payload.source_ref_id).trim().slice(0, 120) : null,
    },
  };
}

export function isAssessmentLikeText(title = "", instructions = "") {
  const hay = `${title || ""} ${instructions || ""}`.toLowerCase();
  return /\b(exam|exams|test|quiz|midterm|mid-term|assessment|ca\s*1|ca\s*2|c\.a\.|practical|mock|viva|evaluation)\b/.test(
    hay
  );
}

export function sortTimeBlocks(blocks = []) {
  return [...blocks].sort((a, b) => {
    const as = timeToMinutes(a?.start_time);
    const bs = timeToMinutes(b?.start_time);
    if (as === null && bs === null) return String(a?.title || "").localeCompare(String(b?.title || ""));
    if (as === null) return 1;
    if (bs === null) return -1;
    if (as !== bs) return as - bs;
    const ae = timeToMinutes(a?.end_time) ?? as;
    const be = timeToMinutes(b?.end_time) ?? bs;
    if (ae !== be) return ae - be;
    return String(a?.title || "").localeCompare(String(b?.title || ""));
  });
}

export function detectScheduleOverlaps(blocks = []) {
  const timed = sortTimeBlocks(blocks).filter(
    (b) => timeToMinutes(b?.start_time) !== null && timeToMinutes(b?.end_time) !== null
  );
  const overlappingIds = new Set();
  for (let i = 0; i < timed.length; i += 1) {
    const aStart = timeToMinutes(timed[i].start_time);
    const aEnd = timeToMinutes(timed[i].end_time);
    for (let j = i + 1; j < timed.length; j += 1) {
      const bStart = timeToMinutes(timed[j].start_time);
      if (bStart >= aEnd) break;
      const bEnd = timeToMinutes(timed[j].end_time);
      if (aStart < bEnd && bStart < aEnd) {
        overlappingIds.add(String(timed[i].id || i));
        overlappingIds.add(String(timed[j].id || j));
      }
    }
  }
  return overlappingIds;
}

export function isAnnouncementVisibleToPortal(row, portal) {
  if (!row || row.active === false) return false;
  if (row.expires_at) {
    const exp = Date.parse(row.expires_at);
    if (Number.isFinite(exp) && exp <= Date.now()) return false;
  }
  const audience = String(row.audience || "all").trim().toLowerCase();
  const scope = normalizePlannerPortal(portal);
  if (scope === "student") {
    return audience === "all" || audience === "students";
  }
  if (scope === "parent") {
    return audience === "all" || audience === "parents";
  }
  // Staff see all school & staff/teacher announcements
  return audience === "all" || audience === "staff" || audience === "teachers" || audience === "parents" || audience === "students";
}

export function filterStudentOverlayData({
  schoolId,
  classId,
  studentId,
  userId,
  dateKey,
  timetables = [],
  homework = [],
  submissions = [],
  announcements = [],
  meetings = [],
}) {
  const safeSchool = String(schoolId || "");
  const safeClass = String(classId || "");
  const isoWeekday = getIsoWeekdayFromDateKey(dateKey);

  const submissionByHwId = new Map();
  for (const s of Array.isArray(submissions) ? submissions : []) {
    if (!s || (s.school_id && s.school_id !== safeSchool)) continue;
    if (studentId && s.student_id && s.student_id !== studentId) continue;
    submissionByHwId.set(String(s.homework_id), s);
  }

  const timetableBlocks = (Array.isArray(timetables) ? timetables : [])
    .filter((row) => {
      if (!row) return false;
      if (row.school_id && safeSchool && row.school_id !== safeSchool) return false;
      if (!safeClass || String(row.class_id || "") !== safeClass) return false;
      return Number(row.day_of_week) === isoWeekday;
    })
    .map((row) => ({
      id: `school-tt-${row.id}`,
      source_ref_type: "timetable",
      source_ref_id: String(row.id),
      title: String(row.subject || "Class Period"),
      notes: [row.teacher_name ? `Teacher: ${row.teacher_name}` : "", row.room ? `Room: ${row.room}` : ""]
        .filter(Boolean)
        .join(" · "),
      start_time: normalizeTimeStr(row.start_time),
      end_time: normalizeTimeStr(row.end_time),
      category_key: "classes",
      category_label: "Class Timetable",
      color_hex: "#2563eb",
      readonly: true,
      scope: "student",
    }))
    .filter((b) => b.start_time && b.end_time);

  const academicItems = (Array.isArray(homework) ? homework : [])
    .filter((row) => {
      if (!row) return false;
      if (row.school_id && safeSchool && row.school_id !== safeSchool) return false;
      if (!safeClass || String(row.class_id || "") !== safeClass) return false;
      return true;
    })
    .map((row) => {
      const sub = submissionByHwId.get(String(row.id));
      const isAssessment = isAssessmentLikeText(row.title, row.instructions);
      const dueDate = String(row.due_date || "").slice(0, 10);
      return {
        id: String(row.id),
        source_ref_type: isAssessment ? "assessment" : "homework",
        title: String(row.title || "Class Assignment"),
        subject: String(row.subject || ""),
        instructions: String(row.instructions || ""),
        due_date: isValidDateKey(dueDate) ? dueDate : "",
        is_due_today: dueDate === dateKey,
        is_overdue: isValidDateKey(dueDate) && dueDate < dateKey && (!sub || !["submitted", "graded"].includes(String(sub.status || "").toLowerCase())),
        status: sub?.status ? String(sub.status) : "pending",
        posted_by_name: String(row.posted_by_name || ""),
        category_label: isAssessment ? "Assessment" : "Assignment",
        color_hex: isAssessment ? "#be123c" : "#4338ca",
      };
    });

  const relevantAnnouncements = (Array.isArray(announcements) ? announcements : [])
    .filter((row) => {
      if (!row) return false;
      if (row.school_id && safeSchool && row.school_id !== safeSchool) return false;
      return isAnnouncementVisibleToPortal(row, "student");
    })
    .map((row) => ({
      id: String(row.id),
      source_ref_type: "announcement",
      title: String(row.title || "School Notice"),
      body: String(row.body || row.message || ""),
      audience: String(row.audience || "all"),
      priority: String(row.priority || "normal"),
      created_at: row.created_at || null,
    }));

  const studentMeetings = (Array.isArray(meetings) ? meetings : [])
    .filter((m) => {
      if (!m) return false;
      if (m.school_id && safeSchool && m.school_id !== safeSchool) return false;
      const st = String(m.status || "").toLowerCase();
      if (st === "cancelled" || st === "ended") return false;
      const aud = String(m.audience_type || "").toLowerCase();
      // NEVER include staff_only meetings for students
      if (aud === "staff_only") return false;
      if (aud === "direct_student") {
        const matchUser = m.target_user_id && userId && m.target_user_id === userId;
        const matchStu = m.student_id && studentId && m.student_id === studentId;
        if (!matchUser && !matchStu) return false;
      } else if (aud === "class_parents") {
        if (!safeClass || m.class_id !== safeClass) return false;
      } else if (aud !== "school_community" && !m._invited) {
        return false;
      }
      const schedDate = String(m.scheduled_for || m.started_at || "").slice(0, 10);
      return !schedDate || schedDate === dateKey || st === "live";
    })
    .map((m) => {
      const startIso = m.scheduled_for || m.started_at || "";
      let startStr = null;
      let endStr = null;
      if (startIso) {
        const dt = new Date(startIso);
        if (!Number.isNaN(dt.getTime())) {
          const mins = dt.getUTCHours() * 60 + dt.getUTCMinutes();
          startStr = minutesToTime(mins);
          endStr = minutesToTime(Math.min(23 * 60 + 45, mins + 45));
        }
      }
      return {
        id: `school-mtg-${m.id}`,
        source_ref_type: "meeting",
        source_ref_id: String(m.id),
        title: String(m.title || "Classroom Session"),
        notes: [m.host_name ? `Host: ${m.host_name}` : "", m.status === "live" ? "Live now" : "Scheduled"]
          .filter(Boolean)
          .join(" · "),
        start_time: startStr,
        end_time: endStr,
        category_key: "classes",
        category_label: "Classroom Session",
        color_hex: "#0f766e",
        readonly: true,
        scope: "student",
      };
    });

  return {
    scheduledSchoolBlocks: sortTimeBlocks([...timetableBlocks, ...studentMeetings.filter((m) => m.start_time && m.end_time)]),
    assignments: academicItems.filter((i) => i.source_ref_type === "homework"),
    assessments: academicItems.filter((i) => i.source_ref_type === "assessment"),
    dueItems: academicItems,
    announcements: relevantAnnouncements,
  };
}
