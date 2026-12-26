// Pure, role-scoped dashboard computation and rendering helpers for Staff Portal:
// - Administrator / Head Teacher Operational Action Centre (pending tasks, alerts, exceptions)
// - Teacher Daily Workspace (today's timetable, assigned classes, pending homework to mark,
//   class performance snapshot, relevant announcements, and parent communication shortcuts).
// All figures come strictly from real authorized records passed in; never fabricates data
// and never exposes admin-only finance/admissions data to teachers.

import { getIsoToday, getWeekdayName, sortTimetablePeriods } from "./student-dashboard-utils.js";

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));

function formatDateShort(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso).slice(0, 10);
  return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

/**
 * Computes real Administrator / Head Teacher operational tasks and attention items.
 * Strictly hides finance/fee metrics if role !== "admin".
 */
export function buildAdminOperationalOverview({
  role = "admin",
  classes = [],
  students = [],
  sessions = [],
  records = [],
  feeSummary = null,
  pendingFeeProofs = [],
  announcements = [],
  meetings = [],
  todayIso = getIsoToday(),
} = {}) {
  const isAdmin = String(role || "").toLowerCase() === "admin";
  const safeClasses = Array.isArray(classes) ? classes : [];
  const safeStudents = Array.isArray(students) ? students : [];
  const safeSessions = Array.isArray(sessions) ? sessions : [];
  const safeRecords = Array.isArray(records) ? records : [];

  const activeStudents = safeStudents.filter(
    (s) => s && s.active !== false && s.admission_status !== "pending" && s.admission_status !== "rejected"
  );
  const pendingAdmissions = safeStudents.filter((s) => s?.admission_status === "pending").length;

  const activeClassIdsWithStudents = new Set(
    activeStudents.map((s) => s.class_id).filter(Boolean)
  );
  const todaySessions = safeSessions.filter(
    (s) => String(s?.attendance_date || "").slice(0, 10) === todayIso
  );
  const markedClassIdsToday = new Set(todaySessions.map((s) => s.class_id).filter(Boolean));
  const unmarkedClassesToday = safeClasses.filter(
    (c) => activeClassIdsWithStudents.has(c.id) && !markedClassIdsToday.has(c.id)
  );

  const todaySessionIds = new Set(todaySessions.map((s) => s.id));
  const todayRecords = safeRecords.filter((r) => todaySessionIds.has(r.session_id));
  const todayAbsent = todayRecords.filter((r) => r.status === "absent").length;
  const todayLate = todayRecords.filter((r) => r.status === "late").length;

  const pendingProofCount = isAdmin
    ? (Array.isArray(pendingFeeProofs) ? pendingFeeProofs : []).filter(
        (p) => String(p?.status || "").toLowerCase() === "pending"
      ).length
    : 0;

  const outstandingBalance =
    isAdmin && feeSummary && Number.isFinite(Number(feeSummary.outstanding))
      ? Number(feeSummary.outstanding)
      : 0;

  const activeAnnouncements = (Array.isArray(announcements) ? announcements : []).filter(
    (a) => a && a.active !== false
  );
  const upcomingMeetings = (Array.isArray(meetings) ? meetings : []).filter(
    (m) => m && (m.status === "live" || m.status === "scheduled")
  );

  const tasks = [];
  if (pendingAdmissions > 0) {
    tasks.push({
      id: "admissions",
      severity: "warning",
      title: `${pendingAdmissions} admission application${pendingAdmissions === 1 ? "" : "s"} awaiting review`,
      detail: "Approve or follow up on pending student applications before joining class registers.",
      tab: "admissions",
      cta: "Review Admissions",
    });
  }
  if (unmarkedClassesToday.length > 0) {
    const names = unmarkedClassesToday
      .slice(0, 3)
      .map((c) => c.name)
      .join(", ");
    tasks.push({
      id: "unmarked_attendance",
      severity: "info",
      title: `${unmarkedClassesToday.length} class${unmarkedClassesToday.length === 1 ? "" : "es"} not marked today`,
      detail: `${names}${unmarkedClassesToday.length > 3 ? ` +${unmarkedClassesToday.length - 3} more` : ""}`,
      tab: "attendance",
      cta: "Open Attendance",
    });
  }
  if (todayAbsent > 0 || todayLate > 0) {
    tasks.push({
      id: "attendance_exceptions",
      severity: todayAbsent >= 5 ? "urgent" : "warning",
      title: `${todayAbsent} absent · ${todayLate} late today`,
      detail: "Review today's attendance exceptions and notify guardians where necessary.",
      tab: "attendance",
      cta: "View Exceptions",
    });
  }
  if (isAdmin && pendingProofCount > 0) {
    tasks.push({
      id: "fee_proofs",
      severity: "warning",
      title: `${pendingProofCount} bank transfer proof${pendingProofCount === 1 ? "" : "s"} awaiting verification`,
      detail: "Parents uploaded fee payment proofs ready for approval and receipt issuance.",
      tab: "fees",
      cta: "Verify Proofs",
    });
  }
  if (isAdmin && outstandingBalance > 0) {
    tasks.push({
      id: "outstanding_fees",
      severity: "info",
      title: "Outstanding school fee balances",
      detail: `${feeSummary?.unpaidCount || 0} unpaid and ${feeSummary?.partCount || 0} part-payment student accounts.`,
      tab: "fees",
      cta: "Open Fees",
    });
  }

  return {
    isAdmin,
    pendingAdmissions,
    unmarkedClassesToday,
    todayAbsent,
    todayLate,
    pendingProofCount,
    outstandingBalance,
    activeAnnouncementsCount: activeAnnouncements.length,
    upcomingMeetingsCount: upcomingMeetings.length,
    tasks,
  };
}

/**
 * Computes real Teacher Daily Workspace data strictly scoped to the teacher's assigned
 * homeroom/subject classes. Never includes admin fees, admissions, or school-wide billing.
 */
export function buildTeacherDailyWorkspace({
  userId = "",
  teacherName = "",
  classes = [],
  students = [],
  sessions = [],
  results = [],
  timetables = [],
  homework = [],
  homeworkSubmissions = [],
  subjectAssignments = [],
  announcements = [],
  now = new Date(),
  todayIso = getIsoToday(now),
} = {}) {
  const safeClasses = Array.isArray(classes) ? classes : [];
  const safeStudents = Array.isArray(students) ? students : [];
  const safeAssignments = Array.isArray(subjectAssignments) ? subjectAssignments : [];
  const safeTimetables = Array.isArray(timetables) ? timetables : [];
  const safeHomework = Array.isArray(homework) ? homework : [];
  const safeSubs = Array.isArray(homeworkSubmissions) ? homeworkSubmissions : [];
  const safeResults = Array.isArray(results) ? results : [];

  const assignedClassIdSet = new Set();
  for (const c of safeClasses) {
    if (c?.teacher_id === userId) assignedClassIdSet.add(c.id);
  }
  for (const a of safeAssignments) {
    if (a?.teacher_id === userId && a?.class_id) assignedClassIdSet.add(a.class_id);
  }
  // If RLS already scoped classes strictly to this teacher, fall back cleanly to visible classes
  if (!assignedClassIdSet.size && safeClasses.length <= 4) {
    for (const c of safeClasses) if (c?.id) assignedClassIdSet.add(c.id);
  }

  const assignedClasses = safeClasses.filter((c) => assignedClassIdSet.has(c.id));
  const classNameById = new Map(safeClasses.map((c) => [c.id, c.name]));

  const todaySessionClassIds = new Set(
    (Array.isArray(sessions) ? sessions : [])
      .filter((s) => String(s?.attendance_date || "").slice(0, 10) === todayIso)
      .map((s) => s.class_id)
  );

  const classCards = assignedClasses.map((cls) => {
    const roster = safeStudents.filter(
      (s) => s?.class_id === cls.id && s.active !== false && s.admission_status !== "pending"
    );
    const classRes = safeResults
      .filter((r) => r?.class_id === cls.id)
      .map((r) => Number(r.percentage))
      .filter((v) => Number.isFinite(v) && v >= 0 && v <= 100);
    const avgPct = classRes.length
      ? Math.round((classRes.reduce((s, v) => s + v, 0) / classRes.length) * 10) / 10
      : null;

    return {
      id: cls.id,
      name: cls.name,
      studentCount: roster.length,
      markedToday: todaySessionClassIds.has(cls.id),
      avgPct,
    };
  });

  const todayDayName = getWeekdayName(now);
  const normTeacherName = String(teacherName || "").trim().toLowerCase();
  const todaysLessons = sortTimetablePeriods(
    safeTimetables.filter((p) => {
      if (String(p?.day_of_week || "").trim().toLowerCase() !== todayDayName.toLowerCase()) {
        return false;
      }
      if (p?.teacher_id && userId && p.teacher_id === userId) return true;
      if (p?.class_id && assignedClassIdSet.has(p.class_id)) return true;
      if (normTeacherName && String(p?.teacher_name || "").trim().toLowerCase() === normTeacherName) {
        return true;
      }
      return false;
    })
  ).map((p) => ({
    ...p,
    className: classNameById.get(p.class_id) || "Class",
  }));

  const subsByHw = new Map();
  for (const sub of safeSubs) {
    if (!sub?.homework_id) continue;
    if (!subsByHw.has(sub.homework_id)) subsByHw.set(sub.homework_id, []);
    subsByHw.get(sub.homework_id).push(sub);
  }

  const pendingHomeworkToMark = safeHomework
    .filter((hw) => assignedClassIdSet.has(hw.class_id))
    .map((hw) => {
      const rosterCount = safeStudents.filter(
        (s) => s?.class_id === hw.class_id && s.active !== false && s.admission_status !== "pending"
      ).length;
      const subs = subsByHw.get(hw.id) || [];
      const markedCount = subs.filter((s) =>
        ["submitted", "graded", "completed", "late_submitted"].includes(
          String(s.status || "").toLowerCase()
        )
      ).length;
      const ungradedCount = Math.max(0, rosterCount - markedCount);
      return {
        id: hw.id,
        title: hw.title,
        subject: hw.subject || "Subject",
        className: classNameById.get(hw.class_id) || "Class",
        dueDate: String(hw.due_date || "").slice(0, 10),
        rosterCount,
        markedCount,
        ungradedCount,
      };
    })
    .filter((hw) => hw.ungradedCount > 0 || (hw.dueDate && hw.dueDate >= todayIso))
    .slice(0, 5);

  const relevantAnnouncements = (Array.isArray(announcements) ? announcements : [])
    .filter((a) => a && a.active !== false && (a.audience === "all" || a.audience === "staff"))
    .slice(0, 3);

  return {
    todayDayName,
    classCards,
    todaysLessons,
    pendingHomeworkToMark,
    relevantAnnouncements,
  };
}

/**
 * Renders the HTML for the role-specific dashboard strip on #tab-overview.
 */
export function renderRoleWorkspacePanelHtml({
  role = "admin",
  adminData = null,
  teacherData = null,
  formatMoney = (v) => String(v),
} = {}) {
  const normRole = String(role || "").toLowerCase();

  if (normRole === "teacher") {
    const td = teacherData || {
      todayDayName: getWeekdayName(),
      classCards: [],
      todaysLessons: [],
      pendingHomeworkToMark: [],
      relevantAnnouncements: [],
    };

    const lessonsHtml = td.todaysLessons.length
      ? `<div class="sf-dash-list">` +
        td.todaysLessons
          .map(
            (l) =>
              `<div class="sf-dash-list-row">` +
              `<div><strong>${esc(l.subject || "Lesson")} · ${esc(l.className)}</strong><span>${esc(l.room ? `Room ${l.room}` : "Scheduled class period")}</span></div>` +
              `<div class="sf-dash-list-end"><strong class="sf-mono">${esc(String(l.start_time || "").slice(0, 5))}–${esc(String(l.end_time || "").slice(0, 5))}</strong></div>` +
              `</div>`
          )
          .join("") +
        `</div>`
      : `<p class="muted" style="margin:0;font-size:13px">No timetable periods scheduled for ${esc(td.todayDayName)}. Manage your class timetable in Academics.</p>`;

    const classesHtml = td.classCards.length
      ? `<div class="sf-role-class-list">` +
        td.classCards
          .map(
            (c) =>
              `<div class="sf-role-class-row">` +
              `<div><strong>${esc(c.name)}</strong><span>${esc(c.studentCount)} student${c.studentCount === 1 ? "" : "s"}${c.avgPct !== null ? ` · Avg ${esc(c.avgPct)}%` : ""} · ${c.markedToday ? "Attendance marked today" : "Attendance pending today"}</span></div>` +
              `<div class="sf-role-row-actions">` +
              `<button type="button" class="secondary btn-sm" data-open-tab="attendance">Attendance</button>` +
              `<button type="button" class="secondary btn-sm" data-open-tab="results">Scores</button>` +
              `</div></div>`
          )
          .join("") +
        `</div>`
      : `<p class="muted" style="margin:0;font-size:13px">No assigned classes found yet. Ask your school administrator to assign your homeroom or teaching subjects.</p>`;

    const homeworkHtml = td.pendingHomeworkToMark.length
      ? `<div class="sf-dash-list">` +
        td.pendingHomeworkToMark
          .map(
            (hw) =>
              `<div class="sf-dash-list-row">` +
              `<div><strong>${esc(hw.title)}</strong><span>${esc(hw.className)} · ${esc(hw.subject)}${hw.dueDate ? ` · Due ${esc(formatDateShort(hw.dueDate))}` : ""}</span></div>` +
              `<div class="sf-dash-list-end"><span class="sf-meta-quiet tabular">${esc(hw.markedCount)}/${esc(hw.rosterCount)} marked</span></div>` +
              `</div>`
          )
          .join("") +
        `</div>`
      : `<p class="muted" style="margin:0;font-size:13px">No pending assignments awaiting review across your assigned classes.</p>`;

    const noticesHtml = td.relevantAnnouncements.length
      ? `<div class="sf-dash-list">` +
        td.relevantAnnouncements
          .map(
            (a) =>
              `<div class="sf-dash-list-row"><div><strong>${esc(a.title)}</strong><span>${esc(String(a.body || "").slice(0, 90))}${String(a.body || "").length > 90 ? "…" : ""}</span></div><div class="sf-dash-list-end"><span class="sf-meta-quiet">${esc(formatDateShort(a.created_at))}</span></div></div>`
          )
          .join("") +
        `</div>`
      : `<p class="muted" style="margin:0;font-size:13px">No active staff or school-wide announcements right now.</p>`;

    return (
      `<section class="sf-role-workspace-grid" aria-label="Teacher daily workspace">` +
      `<article class="dash-card">` +
      `<div class="dash-card-head dash-card-head-tight"><div><h2>Today's Teaching Schedule (${esc(td.todayDayName)})</h2><p class="muted">Upcoming lessons for your assigned classes</p></div><button type="button" class="link-action" data-open-tab="academics">Full Timetable →</button></div>` +
      lessonsHtml +
      `</article>` +
      `<article class="dash-card">` +
      `<div class="dash-card-head dash-card-head-tight"><div><h2>My Assigned Classes</h2><p class="muted">Direct attendance, scoring, and performance summary</p></div><button type="button" class="link-action" data-open-tab="messages">Message Parents →</button></div>` +
      classesHtml +
      `</article>` +
      `<article class="dash-card">` +
      `<div class="dash-card-head dash-card-head-tight"><div><h2>Assignments to Mark</h2><p class="muted">Homework tracking across your classes</p></div><button type="button" class="link-action" data-open-tab="academics">Open Homework →</button></div>` +
      homeworkHtml +
      `</article>` +
      `<article class="dash-card">` +
      `<div class="dash-card-head dash-card-head-tight"><div><h2>School Announcements &amp; Parent Outreach</h2><p class="muted">Relevant notices and quick communication</p></div><button type="button" class="link-action" data-open-tab="meetings">Book Parent Call →</button></div>` +
      noticesHtml +
      `</article>` +
      `</section>`
    );
  }

  // Administrator / Head Teacher Operational Attention Panel
  const ad = adminData || {
    isAdmin: normRole === "admin",
    pendingAdmissions: 0,
    unmarkedClassesToday: [],
    todayAbsent: 0,
    todayLate: 0,
    pendingProofCount: 0,
    outstandingBalance: 0,
    activeAnnouncementsCount: 0,
    upcomingMeetingsCount: 0,
    tasks: [],
  };

  const taskRowsHtml = ad.tasks.length
    ? `<div class="sf-admin-task-list">` +
      ad.tasks
        .map(
          (t) =>
            `<div class="sf-admin-task-row is-${esc(t.severity)}">` +
            `<div class="sf-admin-task-copy"><strong>${esc(t.title)}</strong><span>${esc(t.detail)}</span></div>` +
            `<button type="button" class="secondary btn-sm" data-open-tab="${esc(t.tab)}">${esc(t.cta)}</button>` +
            `</div>`
        )
        .join("") +
      `</div>`
    : `<div class="sf-admin-all-clear"><strong>All daily operations are on track</strong><span>No pending admissions, unmarked classes, or unresolved alerts right now.</span></div>`;

  return (
    `<section class="dash-card sf-admin-ops-card" aria-label="Operational priorities and pending tasks">` +
    `<div class="dash-card-head dash-card-head-tight">` +
    `<div><h2>Operational Priorities &amp; Alerts</h2><p class="muted">Live pending tasks calculated from your school's current records</p></div>` +
    `<div class="sf-admin-ops-pills">` +
    `<span class="sf-ops-stat tabular"><strong>${esc(ad.pendingAdmissions)}</strong> Admissions pending</span>` +
    `<span class="sf-ops-stat tabular"><strong>${esc(ad.unmarkedClassesToday.length)}</strong> Unmarked today</span>` +
    (ad.isAdmin
      ? `<span class="sf-ops-stat tabular"><strong>${esc(formatMoney(ad.outstandingBalance))}</strong> Fees balance</span>`
      : "") +
    `<span class="sf-ops-stat tabular"><strong>${esc(ad.upcomingMeetingsCount)}</strong> Upcoming meetings</span>` +
    `</div>` +
    `</div>` +
    taskRowsHtml +
    `</section>`
  );
}
