// Pure, database-agnostic helpers for the SchoolFlow Student Portal Dashboard.
// Used by src/student.js and verified directly by tests/schoolflow.test.mjs.

const WEEKDAY_NAMES = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const SCHOOL_DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];

export function getWeekdayName(dateInput = new Date()) {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return "Monday";
  return WEEKDAY_NAMES[dt.getDay()] || "Monday";
}

export function getIsoToday(dateInput = new Date()) {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return "";
  return [
    dt.getFullYear(),
    String(dt.getMonth() + 1).padStart(2, "0"),
    String(dt.getDate()).padStart(2, "0"),
  ].join("-");
}

/**
 * Sorts timetable rows chronologically by start_time (HH:MM).
 */
export function sortTimetablePeriods(periods = []) {
  return (Array.isArray(periods) ? periods : [])
    .slice()
    .sort((a, b) => String(a?.start_time || "").localeCompare(String(b?.start_time || "")));
}

/**
 * Returns the student's periods for today's weekday (or empty array on weekends / unscheduled days).
 */
export function getTodaysTimetable(timetables = [], now = new Date()) {
  const todayName = getWeekdayName(now);
  const periods = (Array.isArray(timetables) ? timetables : []).filter(
    (p) => String(p?.day_of_week || "").trim().toLowerCase() === todayName.toLowerCase()
  );
  return {
    dayName: todayName,
    isWeekend: !SCHOOL_DAYS.includes(todayName),
    periods: sortTimetablePeriods(periods),
  };
}

/**
 * Groups weekly timetable periods across Monday..Friday.
 */
export function groupWeeklyTimetable(timetables = []) {
  const safe = Array.isArray(timetables) ? timetables : [];
  return SCHOOL_DAYS.map((day) => ({
    day,
    periods: sortTimetablePeriods(
      safe.filter((p) => String(p?.day_of_week || "").trim().toLowerCase() === day.toLowerCase())
    ),
  }));
}

/**
 * Combines class_homework with the student's own homework_submissions rows and
 * classifies each item as submitted | graded | overdue | upcoming.
 */
export function buildStudentAssignmentsList({
  homework = [],
  submissions = [],
  todayIso = getIsoToday(),
} = {}) {
  const subByHw = new Map();
  for (const sub of Array.isArray(submissions) ? submissions : []) {
    if (sub?.homework_id) subByHw.set(sub.homework_id, sub);
  }

  return (Array.isArray(homework) ? homework : [])
    .map((hw) => {
      const sub = subByHw.get(hw.id) || null;
      const rawStatus = String(sub?.status || "").trim().toLowerCase();
      const dueDate = String(hw.due_date || "").slice(0, 10);
      const isSubmitted =
        rawStatus === "submitted" ||
        rawStatus === "graded" ||
        rawStatus === "completed" ||
        rawStatus === "late_submitted";
      const isGraded = rawStatus === "graded" || (sub && sub.score !== null && sub.score !== undefined);
      const isOverdue = !isSubmitted && Boolean(dueDate && todayIso && dueDate < todayIso);

      let state = "pending";
      let stateLabel = "Upcoming";
      if (isGraded) {
        state = "graded";
        stateLabel = "Graded";
      } else if (isSubmitted) {
        state = "submitted";
        stateLabel = rawStatus === "late_submitted" ? "Submitted late" : "Submitted";
      } else if (isOverdue) {
        state = "overdue";
        stateLabel = "Overdue";
      } else if (dueDate && todayIso && dueDate === todayIso) {
        state = "pending";
        stateLabel = "Due today";
      }

      return {
        id: hw.id,
        subject: hw.subject || "General",
        title: hw.title || "Untitled assignment",
        instructions: hw.instructions || "",
        dueDate,
        postedBy: hw.posted_by_name || "",
        createdAt: hw.created_at || "",
        state,
        stateLabel,
        isSubmitted,
        isOverdue,
        score: sub?.score ?? null,
        teacherNote: sub?.teacher_note || "",
        submissionUpdatedAt: sub?.updated_at || "",
      };
    })
    .sort((a, b) => {
      // Overdue & pending first, then submitted/graded; within each group sort by due date
      const rank = { overdue: 0, pending: 1, submitted: 2, graded: 3 };
      const ra = rank[a.state] ?? 4;
      const rb = rank[b.state] ?? 4;
      if (ra !== rb) return ra - rb;
      return String(a.dueDate || "9999-99-99").localeCompare(String(b.dueDate || "9999-99-99"));
    });
}

/**
 * Summarizes the student's attendance records (present / late / absent / rate).
 */
export function summarizeStudentAttendance(records = []) {
  const safe = Array.isArray(records) ? records : [];
  let present = 0;
  let late = 0;
  let absent = 0;
  for (const r of safe) {
    const st = String(r?.status || "").trim().toLowerCase();
    if (st === "present") present += 1;
    else if (st === "late") late += 1;
    else if (st === "absent") absent += 1;
  }
  const total = present + late + absent;
  const attended = present + late;
  const rate = total > 0 ? Math.round((attended / total) * 1000) / 10 : null;
  return {
    total,
    present,
    late,
    absent,
    attended,
    rate,
  };
}

/**
 * Summarizes published student results grouped by Academic Year + Term.
 */
export function summarizeStudentResults(results = []) {
  const safe = Array.isArray(results) ? results : [];
  const byTerm = new Map();
  let overallSum = 0;
  let overallCount = 0;

  for (const row of safe) {
    const yr = String(row?.academic_year || "Current Session").trim();
    const tm = String(row?.term || "Current Term").trim();
    const key = `${yr}||${tm}`;
    const pct = Number(row?.percentage);
    const hasPct = Number.isFinite(pct) && pct >= 0 && pct <= 100;
    if (hasPct) {
      overallSum += pct;
      overallCount += 1;
    }
    if (!byTerm.has(key)) {
      byTerm.set(key, {
        academicYear: yr,
        term: tm,
        label: `${tm} · ${yr}`,
        rows: [],
        sum: 0,
        count: 0,
      });
    }
    const group = byTerm.get(key);
    group.rows.push(row);
    if (hasPct) {
      group.sum += pct;
      group.count += 1;
    }
  }

  const terms = [...byTerm.values()].map((g) => ({
    academicYear: g.academicYear,
    term: g.term,
    label: g.label,
    rows: g.rows,
    average: g.count > 0 ? Math.round((g.sum / g.count) * 10) / 10 : null,
  }));

  return {
    totalSubjects: safe.length,
    overallAverage: overallCount > 0 ? Math.round((overallSum / overallCount) * 10) / 10 : null,
    latestTerm: terms[0] || null,
    terms,
  };
}

/**
 * Validates that a student dashboard payload contains zero foreign-student rows.
 * Useful as both a defensive filter and a test assertion.
 */
export function filterPayloadToStudent(payload = {}, expectedStudentId = "", expectedSchoolId = "") {
  const sid = String(expectedStudentId || "").trim();
  const scid = String(expectedSchoolId || "").trim();
  const matchSchool = (r) => !scid || !r?.school_id || r.school_id === scid;
  const matchStudent = (r) => !sid || !r?.student_id || r.student_id === sid;

  return {
    ...payload,
    results: (Array.isArray(payload.results) ? payload.results : []).filter(
      (r) => matchSchool(r) && matchStudent(r)
    ),
    attendance: (Array.isArray(payload.attendance) ? payload.attendance : []).filter(
      (r) => matchSchool(r) && matchStudent(r)
    ),
    homeworkSubmissions: (Array.isArray(payload.homeworkSubmissions) ? payload.homeworkSubmissions : []).filter(
      (r) => matchSchool(r) && matchStudent(r)
    ),
  };
}
