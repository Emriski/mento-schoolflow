import { createClient } from "@supabase/supabase-js";
import { schoolFlowSupabaseClientOptions } from "./supabase-preview-guard.js";
import { showToast } from "./toast.js";
import { mountSchoolFlowLearn } from "./learn-library.jsx";
import {
  buildContinueLearningList,
  buildLearnReadingStorageKey,
  getLearnFirstName,
} from "./learn-utils.js";
import {
  buildStudentAssignmentsList,
  getTodaysTimetable,
  groupWeeklyTimetable,
  summarizeStudentAttendance,
  summarizeStudentResults,
} from "./student-dashboard-utils.js";
import { openMeetingRoom, closeActiveMeetingRoom } from "./webrtc-meetings.js";
import { mountNotificationCenter, sanitizeMeetingExternalUrl } from "./notifications-center.js";
import { mountDailyPlanner } from "./daily-planner-ui.js";
import { filterStudentOverlayData } from "./daily-planner-utils.js";
import { mountSchoolCalendar } from "./school-calendar-ui.js";
import { gradeForPercentage, normalizeGradingScale } from "./grading-scales.js";
import {
  buildMultiTermAcademicHistory,
  buildPrintableReportCardHtml,
  renderAcademicHistoryTrendHtml,
} from "./report-card-utils.js";
import { initThemeToggle } from "./theme-toggle.js";

initThemeToggle();

const PROD_HOSTS = [
  "mento-schoolflow.vercel.app",
  "mento-schoolflow-mento-solutions.vercel.app",
  "mento-schoolflow-git-main-mento-solutions.vercel.app",
];
const currentHostname = String(window.location.hostname || "").toLowerCase();
const isKnownProdHost = PROD_HOSTS.includes(currentHostname);
const isReadOnlyProdPreview =
  typeof __SCHOOLFLOW_READ_ONLY_PREVIEW__ !== "undefined" && __SCHOOLFLOW_READ_ONLY_PREVIEW__;
const isStagingOrLocalHost =
  !isKnownProdHost &&
  (currentHostname === "localhost" ||
    currentHostname === "127.0.0.1" ||
    currentHostname.endsWith(".run.app") ||
    currentHostname.endsWith(".vercel.app") ||
    currentHostname.includes("staging") ||
    currentHostname.includes("preview") ||
    currentHostname.includes("-git-"));
const isProductionHost =
  !isStagingOrLocalHost &&
  (__SCHOOLFLOW_ENV__ === "production" ||
    (__SCHOOLFLOW_ENV__ !== "preview" && isKnownProdHost));
const rawConfiguredUrl =
  typeof __SCHOOLFLOW_SUPABASE_URL__ === "string" ? __SCHOOLFLOW_SUPABASE_URL__.trim() : "";
const rawConfiguredKey =
  typeof __SCHOOLFLOW_SUPABASE_ANON_KEY__ === "string"
    ? __SCHOOLFLOW_SUPABASE_ANON_KEY__.trim()
    : "";
const blockLeakedProdConfig =
  !isReadOnlyProdPreview &&
  (isStagingOrLocalHost || __SCHOOLFLOW_ENV__ === "preview") &&
  rawConfiguredUrl.includes("rkwcfkkckfitcgvstekr.supabase.co");
const SUPABASE_URL =
  (blockLeakedProdConfig ? "" : rawConfiguredUrl) ||
  (isProductionHost
    ? "https://rkwcfkkckfitcgvstekr.supabase.co"
    : "https://jzrxzbejnudzkhbjyxai.supabase.co");
const SUPABASE_PUBLISHABLE_KEY =
  (blockLeakedProdConfig ? "" : rawConfiguredKey) ||
  (isProductionHost
    ? "sb_publishable_eFBNcaDH6ZtRBo2lIRORug_BDmCDFyC"
    : "sb_publishable_nzT3M1YesKsa451fkW3Q5g_F5TPW19o");

const db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  ...schoolFlowSupabaseClientOptions(SUPABASE_URL),
  auth: { storageKey: "schoolflow-student-auth-token" },
});

const $ = (id) => document.getElementById(id);
const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));

const STUDENT_TAB_LABELS = {
  home: "Home Dashboard",
  planner: "Daily Planner",
  calendar: "School Calendar",
  timetable: "Class Timetable",
  assignments: "Assignments",
  results: "Published Results",
  attendance: "Attendance",
  learn: "SchoolFlow Learn",
  notices: "Notices & Classroom",
  profile: "My Profile",
};

const STUDENT_TABS = Object.keys(STUDENT_TAB_LABELS);

let currentUser = null;
let studentMemberships = [];
let activeSchoolId = "";
let activeStudentTab = "home";
let dashboardData = null;
let dashboardLoading = false;
let dashboardError = "";
let learnBootstrapResources = [];
let assignmentsFilter = "all";
let assignmentsQuery = "";
let attendanceQuery = "";
let unmountLearn = null;
let learnMountedForSchool = "";

async function getAccessToken() {
  const {
    data: { session },
  } = await db.auth.getSession();
  return session?.access_token || "";
}

function getInitials(name) {
  const parts = String(name || "ST")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "ST";
  return parts
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
}

function formatDate(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso).slice(0, 10);
  return dt.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatDateTime(iso) {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function sanitizeHttpsUrl(raw) {
  try {
    const u = new URL(String(raw || "").trim());
    return u.protocol === "https:" ? u.toString() : "";
  } catch {
    return "";
  }
}

function setBanner(text, type = "") {
  const el = $("studentStatusBanner");
  if (!el) return;
  if (!text) {
    el.classList.add("hidden");
    el.textContent = "";
    return;
  }
  el.textContent = text;
  el.className = `message ${type}`.trim();
  el.classList.remove("hidden");
}

function closeStudentMobileSidebar() {
  $("studentSidebar")?.classList.remove("is-open");
  $("studentSidebarOverlay")?.classList.add("hidden");
  $("studentMenuBtn")?.setAttribute("aria-expanded", "false");
}

function toggleStudentMobileSidebar() {
  const sidebar = $("studentSidebar");
  if (!sidebar) return;
  const open = !sidebar.classList.contains("is-open");
  sidebar.classList.toggle("is-open", open);
  $("studentSidebarOverlay")?.classList.toggle("hidden", !open);
  $("studentMenuBtn")?.setAttribute("aria-expanded", open ? "true" : "false");
}

function showWorkspace(signedIn) {
  $("studentAuthView")?.classList.toggle("hidden", signedIn);
  $("studentAppView")?.classList.toggle("hidden", !signedIn);
  $("studentSignOutBtn")?.classList.toggle("hidden", !signedIn);
  $("studentUserBadge")?.classList.toggle("hidden", !signedIn);
  $("studentNotificationsBtn")?.classList.toggle("hidden", !signedIn);
  $("studentMenuBtn")?.classList.toggle("hidden", !signedIn);
  $("studentActiveCrumb")?.classList.toggle("hidden", !signedIn);
  if (!signedIn) {
    closeStudentMobileSidebar();
    closeActiveMeetingRoom();
    if (typeof studentNotificationCenter !== "undefined") {
      studentNotificationCenter.stop();
    }
    if (typeof studentDailyPlannerController !== "undefined") {
      studentDailyPlannerController.reset();
    }
    if (typeof studentCalendarController !== "undefined") {
      studentCalendarController.reset();
    }
    $("studentSchoolSwitcher")?.classList.add("hidden");
    dashboardData = null;
    learnBootstrapResources = [];
    learnMountedForSchool = "";
    if (typeof unmountLearn === "function") {
      unmountLearn();
      unmountLearn = null;
    }
  }
}

function formatStudentGreeting(name) {
  const first = getLearnFirstName(name, "student");
  const hour = new Date().getHours();
  if (hour < 12) return `Good morning, ${first}`;
  if (hour < 17) return `Good afternoon, ${first}`;
  return `Good evening, ${first}`;
}

function readLocalContinueLearning() {
  if (!activeSchoolId || !currentUser?.id || !learnBootstrapResources.length) return [];
  try {
    const key = buildLearnReadingStorageKey(activeSchoolId, currentUser.id);
    const raw = window.localStorage.getItem(key);
    const state = raw ? JSON.parse(raw) : {};
    return buildContinueLearningList(learnBootstrapResources, state, 4);
  } catch {
    return [];
  }
}

function setStudentTab(tab) {
  const nextTab = STUDENT_TABS.includes(tab) ? tab : "home";
  activeStudentTab = nextTab;
  closeStudentMobileSidebar();

  const crumbStrong = $("studentActiveCrumb")?.querySelector("strong");
  if (crumbStrong) crumbStrong.textContent = STUDENT_TAB_LABELS[nextTab] || "Home";

  document.querySelectorAll("[data-student-tab]").forEach((btn) => {
    const isActive = btn.dataset.studentTab === nextTab;
    btn.classList.toggle("active", isActive);
    if (isActive) btn.setAttribute("aria-current", "page");
    else btn.removeAttribute("aria-current");
  });

  for (const t of STUDENT_TABS) {
    $(`student-tab-${t}`)?.classList.toggle("hidden", t !== nextTab);
  }

  if (nextTab === "learn") {
    ensureLearnMounted();
  } else if (nextTab === "planner") {
    if (typeof studentDailyPlannerController !== "undefined") {
      studentDailyPlannerController.refresh().catch(() => {});
    }
  } else if (nextTab === "calendar") {
    if (typeof studentCalendarController !== "undefined") {
      studentCalendarController.refresh().catch(() => {});
    }
  } else if (nextTab === "home") {
    renderStudentHome();
  }
}

function renderSchoolSwitcher() {
  const sel = $("studentSchoolSwitcher");
  if (!sel) return;
  if (studentMemberships.length <= 1) {
    sel.classList.add("hidden");
    sel.innerHTML = "";
    return;
  }
  sel.innerHTML = "";
  for (const m of studentMemberships) {
    const opt = document.createElement("option");
    opt.value = m.school_id;
    opt.textContent = m.school_name || "School Workspace";
    if (m.school_id === activeSchoolId) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.classList.remove("hidden");
}

function updateStudentIdentityChrome() {
  const student = dashboardData?.student;
  const school = dashboardData?.school;
  const membership = studentMemberships.find((m) => m.school_id === activeSchoolId);

  const schoolName = school?.name || membership?.school_name || "SchoolFlow";
  const fullName =
    student?.fullName || currentUser?.user_metadata?.full_name || currentUser?.email || "Student";
  const className = student?.className || "Student";

  if ($("studentSchoolBrandName")) $("studentSchoolBrandName").textContent = schoolName;
  if ($("studentUserName")) $("studentUserName").textContent = fullName;
  if ($("studentUserClass")) $("studentUserClass").textContent = className;
  if ($("studentSidebarName")) $("studentSidebarName").textContent = fullName;
  if ($("studentSidebarMeta")) {
    $("studentSidebarMeta").textContent = [className, student?.studentCode].filter(Boolean).join(" · ");
  }
  if ($("studentSidebarAvatar")) {
    $("studentSidebarAvatar").textContent = getInitials(fullName);
  }
}

function renderStudentLoadingSkeleton() {
  return (
    '<div class="sf-skeleton-grid" aria-busy="true" aria-label="Loading student dashboard">' +
    '<div class="sf-skeleton-card"></div>' +
    '<div class="sf-skeleton-card"></div>' +
    '<div class="sf-skeleton-card"></div>' +
    '<div class="sf-skeleton-card"></div>' +
    "</div>"
  );
}

function renderStudentHome() {
  const el = $("student-tab-home");
  if (!el) return;

  if (dashboardLoading && !dashboardData) {
    el.innerHTML = renderStudentLoadingSkeleton();
    return;
  }

  const student = dashboardData?.student || {};
  const school = dashboardData?.school || {};
  const todaySchedule = getTodaysTimetable(dashboardData?.timetables || []);
  const assignments = buildStudentAssignmentsList({
    homework: dashboardData?.homework || [],
    submissions: dashboardData?.homeworkSubmissions || [],
  });
  const pendingAssignments = assignments.filter((a) => !a.isSubmitted);
  const overdueCount = pendingAssignments.filter((a) => a.isOverdue).length;
  const attSummary = summarizeStudentAttendance(dashboardData?.attendance || []);
  const resSummary = summarizeStudentResults(dashboardData?.results || []);
  const announcements = dashboardData?.announcements || [];
  const meetings = dashboardData?.meetings || [];
  const continueItems = readLocalContinueLearning();

  const assignBadge = $("studentPendingAssignBadge");
  if (assignBadge) {
    assignBadge.textContent = String(pendingAssignments.length);
    assignBadge.classList.toggle("hidden", pendingAssignments.length === 0);
  }
  const noticeBadge = $("studentNoticesBadge");
  if (noticeBadge) {
    const noticeCount = announcements.length + meetings.length;
    noticeBadge.textContent = String(noticeCount);
    noticeBadge.classList.toggle("hidden", noticeCount === 0);
  }

  const firstName = String(student.fullName || currentUser?.user_metadata?.full_name || "Student")
    .trim()
    .split(/\s+/)[0];
  const todayFormatted = new Date().toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const errorNotice = dashboardError
    ? `<div class="message warning" role="status">${esc(dashboardError)} <button type="button" class="secondary btn-sm" data-student-refresh="1">Retry</button></div>`
    : "";

  const continueHtml = continueItems.length
    ? '<div class="sf-student-continue-grid">' +
      continueItems
        .map(
          ({ resource, lastPage, totalPages, percent }) =>
            `<article class="sf-student-continue-card">` +
            `<div class="sf-student-continue-meta"><span>${esc(resource.subject_name || "Digital Library")}</span><strong class="tabular">${esc(percent)}%</strong></div>` +
            `<h4>${esc(resource.title)}</h4>` +
            `<p class="muted">Page ${esc(lastPage)}${totalPages ? ` of ${esc(totalPages)}` : ""}</p>` +
            `<div class="sf-fee-bar"><div class="sf-fee-bar-fill" style="width:${Math.max(4, percent)}%"></div></div>` +
            `<button type="button" class="secondary btn-sm" data-student-tab="learn">Continue reading →</button>` +
            `</article>`
        )
        .join("") +
      "</div>"
    : `<div class="sf-student-inline-empty">
        <p>Start reading textbooks, class notes, or past examination papers in SchoolFlow Learn and your reading progress will appear here automatically.</p>
        <button type="button" class="btn-sm" data-student-tab="learn">Browse SchoolFlow Learn</button>
      </div>`;

  const todayLessonsHtml = todaySchedule.periods.length
    ? '<div class="sf-dash-list">' +
      todaySchedule.periods
        .map(
          (p) =>
            `<div class="sf-dash-list-row">` +
            `<div><strong>${esc(p.subject || "Class Period")}</strong><span>${esc([p.teacher_name, p.room ? `Room ${p.room}` : ""].filter(Boolean).join(" · ") || "Scheduled period")}</span></div>` +
            `<div class="sf-dash-list-end"><strong class="sf-mono">${esc(String(p.start_time || "").slice(0, 5))}–${esc(String(p.end_time || "").slice(0, 5))}</strong></div>` +
            `</div>`
        )
        .join("") +
      "</div>"
    : `<div class="sf-student-inline-empty"><p>${
        todaySchedule.isWeekend
          ? `It is ${esc(todaySchedule.dayName)} — no classes scheduled today. Review your weekly timetable or revise in SchoolFlow Learn.`
          : `No timetable periods are scheduled for ${esc(todaySchedule.dayName)} yet.`
      }</p></div>`;

  const upcomingAssignmentsHtml = assignments.length
    ? '<div class="sf-dash-list">' +
      assignments
        .slice(0, 4)
        .map((a) => {
          const tone =
            a.state === "overdue"
              ? "unpaid"
              : a.state === "submitted" || a.state === "graded"
                ? "paid"
                : "part_payment";
          return (
            `<div class="sf-dash-list-row">` +
            `<div><strong>${esc(a.title)}</strong><span>${esc(a.subject)}${a.dueDate ? ` · Due ${esc(formatDate(a.dueDate))}` : ""}</span></div>` +
            `<div class="sf-dash-list-end"><span class="fee-status fee-${tone}">${esc(a.stateLabel)}</span></div>` +
            `</div>`
          );
        })
        .join("") +
      "</div>"
    : '<div class="sf-student-inline-empty"><p>No class assignments have been posted yet.</p></div>';

  const latestResultsHtml =
    resSummary.latestTerm && resSummary.latestTerm.rows.length
      ? '<div class="sf-dash-list">' +
        resSummary.latestTerm.rows
          .slice(0, 4)
          .map(
            (r) =>
              `<div class="sf-dash-list-row">` +
              `<div><strong>${esc(r.subject || "Subject")}</strong><span>${esc(resSummary.latestTerm.label)}</span></div>` +
              `<div class="sf-dash-list-end"><strong class="tabular">${Number.isFinite(Number(r.percentage)) ? `${esc(r.percentage)}%` : "—"}</strong>${r.grade ? `<br><span class="sf-meta-quiet">Grade ${esc(r.grade)}</span>` : ""}</div>` +
              `</div>`
          )
          .join("") +
        "</div>"
      : '<div class="sf-student-inline-empty"><p>Your published term results will appear here once released by your school.</p></div>';

  const noticesHtml = announcements.length
    ? '<div class="sf-dash-list">' +
      announcements
        .slice(0, 3)
        .map(
          (a) =>
            `<div class="sf-dash-list-row">` +
            `<div><strong>${esc(a.title)}</strong><span>${esc(String(a.body || "").slice(0, 100))}${String(a.body || "").length > 100 ? "…" : ""}</span></div>` +
            `<div class="sf-dash-list-end"><span class="sf-meta-quiet">${esc(formatDate(a.created_at))}</span></div>` +
            `</div>`
        )
        .join("") +
      "</div>"
    : '<div class="sf-student-inline-empty"><p>No active school announcements right now.</p></div>';

  const meetingsHtml = meetings.length
    ? '<div class="sf-dash-list">' +
      meetings
        .slice(0, 3)
        .map((m) => {
          const safeLink = sanitizeHttpsUrl(m.external_url);
          return (
            `<div class="sf-dash-list-row">` +
            `<div><strong>${esc(m.title)}</strong><span>${esc(m.host_name || "School Staff")} · ${esc(formatDateTime(m.started_at || m.scheduled_for || m.created_at))}</span></div>` +
            `<div class="sf-dash-list-end">` +
            (safeLink
              ? `<a href="${esc(safeLink)}" target="_blank" rel="noopener noreferrer" class="secondary btn-sm">Join</a>`
              : m.status === "live"
                ? `<button type="button" class="btn-sm" data-student-join-meeting="${esc(m.id)}">Join Live Call</button>`
                : `<span class="sf-meeting-status is-${esc(m.status || "scheduled")}">Scheduled</span>`) +
            `</div></div>`
          );
        })
        .join("") +
      "</div>"
    : '<div class="sf-student-inline-empty"><p>No class meetings or live sessions are scheduled right now.</p></div>';

  el.innerHTML =
    errorNotice +
    `<section class="sf-student-hero">` +
    `<div>` +
    `<span class="sf-learn-kicker">${esc(school.name || "SchoolFlow")} · ${esc(student.className || "Student Workspace")}</span>` +
    `<h1>${esc(formatStudentGreeting(firstName))}</h1>` +
    `<p class="muted">${esc(todayFormatted)}${student.studentCode ? ` · Admission ID <span class="sf-mono">${esc(student.studentCode)}</span>` : ""}</p>` +
    `</div>` +
    `<div class="sf-student-hero-actions">` +
    `<button type="button" class="sf-learn-btn-primary" data-student-tab="learn">Open SchoolFlow Learn</button>` +
    `<button type="button" class="secondary" data-student-tab="assignments">My Assignments</button>` +
    `</div>` +
    `</section>` +
    `<div class="sf-student-kpi-grid">` +
    `<article class="kpi-card"><div class="kpi-card-body"><div class="kpi-card-label">Today's Lessons</div><strong class="kpi-card-value tabular">${esc(todaySchedule.periods.length)}</strong><div class="kpi-card-note">${esc(todaySchedule.dayName)}</div></div></article>` +
    `<article class="kpi-card"><div class="kpi-card-body"><div class="kpi-card-label">Pending Assignments</div><strong class="kpi-card-value tabular">${esc(pendingAssignments.length)}</strong><div class="kpi-card-note${overdueCount > 0 ? " is-negative" : ""}">${overdueCount > 0 ? `${esc(overdueCount)} overdue` : assignments.length ? `${esc(assignments.length)} total posted` : "All caught up"}</div></div></article>` +
    `<article class="kpi-card"><div class="kpi-card-body"><div class="kpi-card-label">Attendance Rate</div><strong class="kpi-card-value tabular">${attSummary.rate !== null ? `${esc(attSummary.rate)}%` : "—"}</strong><div class="kpi-card-note">${attSummary.total ? `${esc(attSummary.attended)} of ${esc(attSummary.total)} days` : "No roll calls recorded"}</div></div></article>` +
    `<article class="kpi-card"><div class="kpi-card-body"><div class="kpi-card-label">Published Average</div><strong class="kpi-card-value tabular">${resSummary.overallAverage !== null ? `${esc(resSummary.overallAverage)}%` : "—"}</strong><div class="kpi-card-note">${resSummary.totalSubjects ? `${esc(resSummary.totalSubjects)} subject scores` : "Awaiting term results"}</div></div></article>` +
    `</div>` +
    `<article class="sf-dash-card sf-student-continue-card-wrap">` +
    `<div class="sf-dash-card-head"><div><h3>Continue Learning — SchoolFlow Learn</h3><p class="sf-meta-line">Pick up right where you left off in your digital textbooks and study guides.</p></div><button type="button" class="secondary btn-sm" data-student-tab="learn">Full Library →</button></div>` +
    continueHtml +
    `</article>` +
    `<div class="sf-dash-bento">` +
    `<article class="sf-dash-card"><div class="sf-dash-card-head"><div><h3>Today's Timetable (${esc(todaySchedule.dayName)})</h3><p class="sf-meta-line">${esc(student.className || "Your class")} scheduled periods</p></div><button type="button" class="secondary btn-sm" data-student-tab="timetable">Weekly View</button></div>${todayLessonsHtml}</article>` +
    `<article class="sf-dash-card"><div class="sf-dash-card-head"><div><h3>Upcoming Assignments</h3><p class="sf-meta-line">Deadlines and teacher submission status</p></div><button type="button" class="secondary btn-sm" data-student-tab="assignments">View All</button></div>${upcomingAssignmentsHtml}</article>` +
    `<article class="sf-dash-card"><div class="sf-dash-card-head"><div><h3>Latest Published Results</h3><p class="sf-meta-line">${esc(resSummary.latestTerm?.label || "Term examination scores")}</p></div><button type="button" class="secondary btn-sm" data-student-tab="results">All Results</button></div>${latestResultsHtml}</article>` +
    `<article class="sf-dash-card"><div class="sf-dash-card-head"><div><h3>School Announcements</h3><p class="sf-meta-line">Official updates from your school</p></div><button type="button" class="secondary btn-sm" data-student-tab="notices">All Notices</button></div>${noticesHtml}</article>` +
    `<article class="sf-dash-card"><div class="sf-dash-card-head"><div><h3>Digital Classroom &amp; Meetings</h3><p class="sf-meta-line">Live or scheduled school and class sessions</p></div><button type="button" class="secondary btn-sm" data-student-tab="notices">Classroom</button></div>${meetingsHtml}</article>` +
    `</div>`;
}

function renderStudentTimetable() {
  const el = $("student-tab-timetable");
  if (!el) return;
  const weekly = groupWeeklyTimetable(dashboardData?.timetables || []);
  const todayName = getTodaysTimetable([]).dayName;
  const totalPeriods = weekly.reduce((sum, d) => sum + d.periods.length, 0);

  el.innerHTML =
    `<div class="section-bar"><div><h2>Weekly Class Timetable</h2><p class="muted">${esc(dashboardData?.student?.className || "Your class")} Monday–Friday lesson schedule.</p></div>` +
    `<button type="button" class="secondary btn-sm" data-student-refresh="1">Refresh Schedule</button></div>` +
    (totalPeriods
      ? `<div class="sf-student-week-grid">` +
        weekly
          .map(
            (day) =>
              `<article class="sf-dash-card${day.day === todayName ? " is-today-col" : ""}">` +
              `<div class="sf-dash-card-head"><h3>${esc(day.day)}${day.day === todayName ? ' <span class="sf-today-tag">Today</span>' : ""}</h3><span class="sf-meta-quiet tabular">${esc(day.periods.length)}</span></div>` +
              (day.periods.length
                ? `<div class="sf-dash-list">` +
                  day.periods
                    .map(
                      (p) =>
                        `<div class="sf-dash-list-row"><div><strong>${esc(p.subject)}</strong><span>${esc([p.teacher_name, p.room ? `Room ${p.room}` : ""].filter(Boolean).join(" · ") || "Class period")}</span></div><div class="sf-dash-list-end"><span class="sf-mono">${esc(String(p.start_time || "").slice(0, 5))}–${esc(String(p.end_time || "").slice(0, 5))}</span></div></div>`
                    )
                    .join("") +
                  `</div>`
                : `<p class="muted" style="margin:0;font-size:13px">No periods scheduled.</p>`) +
              `</article>`
          )
          .join("") +
        `</div>`
      : `<div class="sf-empty-state"><strong>No timetable published yet</strong><p class="muted">When your school publishes periods for ${esc(dashboardData?.student?.className || "your class")}, your full weekly schedule will appear here.</p></div>`);
}

function renderStudentAssignments() {
  const el = $("student-tab-assignments");
  if (!el) return;
  const all = buildStudentAssignmentsList({
    homework: dashboardData?.homework || [],
    submissions: dashboardData?.homeworkSubmissions || [],
  });
  const q = assignmentsQuery.trim().toLowerCase();
  const filtered = all.filter((a) => {
    if (assignmentsFilter === "pending" && (a.isSubmitted || a.isOverdue)) return false;
    if (assignmentsFilter === "overdue" && !a.isOverdue) return false;
    if (assignmentsFilter === "submitted" && !a.isSubmitted) return false;
    if (q) {
      const hay = `${a.subject} ${a.title} ${a.instructions} ${a.postedBy}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  el.innerHTML =
    `<div class="section-bar"><div><h2>Assignments &amp; Homework</h2><p class="muted">Track due dates, instructions, teacher feedback, and submission status for ${esc(dashboardData?.student?.className || "your class")}.</p></div>` +
    `<div class="row-tight"><button type="button" class="secondary btn-sm" data-student-tab="learn">Study in SchoolFlow Learn</button></div></div>` +
    `<div class="sf-table-toolbar">` +
    `<div class="segmented-tabs" style="margin:0" role="tablist" aria-label="Filter assignments">` +
    `<button type="button" class="${assignmentsFilter === "all" ? "active" : ""}" data-assign-filter="all">All (${all.length})</button>` +
    `<button type="button" class="${assignmentsFilter === "pending" ? "active" : ""}" data-assign-filter="pending">Upcoming (${all.filter((a) => !a.isSubmitted && !a.isOverdue).length})</button>` +
    `<button type="button" class="${assignmentsFilter === "overdue" ? "active" : ""}" data-assign-filter="overdue">Overdue (${all.filter((a) => a.isOverdue).length})</button>` +
    `<button type="button" class="${assignmentsFilter === "submitted" ? "active" : ""}" data-assign-filter="submitted">Submitted (${all.filter((a) => a.isSubmitted).length})</button>` +
    `</div>` +
    `<input id="studentAssignSearch" type="search" value="${esc(assignmentsQuery)}" placeholder="Search subject or title…" aria-label="Search assignments" class="sf-table-search">` +
    `</div>` +
    (filtered.length
      ? `<div class="sf-student-assign-list">` +
        filtered
          .map((a) => {
            const tone =
              a.state === "overdue"
                ? "unpaid"
                : a.state === "submitted" || a.state === "graded"
                  ? "paid"
                  : "part_payment";
            return (
              `<article class="sf-dash-card sf-student-assign-card">` +
              `<div class="sf-dash-card-head">` +
              `<div><span class="sf-meta-quiet">${esc(a.subject)}${a.postedBy ? ` · ${esc(a.postedBy)}` : ""}</span><h3>${esc(a.title)}</h3></div>` +
              `<div class="sf-dash-list-end"><span class="fee-status fee-${tone}">${esc(a.stateLabel)}</span>${a.score !== null ? `<div class="sf-meta-quiet tabular" style="margin-top:4px">Score: ${esc(a.score)}</div>` : ""}</div>` +
              `</div>` +
              (a.instructions ? `<p class="sf-student-assign-body">${esc(a.instructions)}</p>` : "") +
              `<div class="sf-student-assign-foot">` +
              `<span>Due: <strong>${esc(a.dueDate ? formatDate(a.dueDate) : "No due date")}</strong></span>` +
              (a.teacherNote ? `<span class="sf-student-teacher-note">Teacher note: ${esc(a.teacherNote)}</span>` : "") +
              `</div>` +
              `</article>`
            );
          })
          .join("") +
        `</div>`
      : `<div class="sf-empty-state"><strong>${all.length ? "No matching assignments" : "No assignments posted yet"}</strong><p class="muted">${all.length ? "Try clearing your search or switching the status filter above." : "Homework and class tasks posted by your teachers will appear here automatically."}</p></div>`);
}

function printHtmlDocument(htmlContent) {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(htmlContent);
  doc.close();
  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => iframe.remove(), 1200);
    }
  }, 250);
}

function renderStudentResults() {
  const el = $("student-tab-results");
  if (!el) return;
  const rawResults = Array.isArray(dashboardData?.results) ? dashboardData.results : [];
  const gradingScale = normalizeGradingScale(dashboardData?.gradingScale || null);
  const reportCards = Array.isArray(dashboardData?.reportCards) ? dashboardData.reportCards : [];
  const summary = summarizeStudentResults(rawResults);
  const history = buildMultiTermAcademicHistory(rawResults, gradingScale);

  const cardByTermKey = new Map(
    reportCards.map((c) => [`${String(c.academic_year || "").trim()}::${String(c.term || "").trim()}`, c])
  );

  el.innerHTML =
    `<div class="section-bar"><div><h2>Published Results &amp; Report Cards</h2><p class="muted">Verified Continuous Assessment (CA) and examination scores calculated with ${esc(gradingScale.scaleName)}.</p></div>` +
    (summary.overallAverage !== null
      ? `<div class="sf-result-avg-box"><span>Overall Average</span><strong class="tabular">${esc(summary.overallAverage)}% (${esc(gradeForPercentage(summary.overallAverage, gradingScale.bands))})</strong></div>`
      : "") +
    `</div>` +
    (history.length > 1
      ? `<article class="sf-dash-card" style="margin-bottom:16px"><div class="sf-dash-card-head"><div><h3>Multi-Term Academic History</h3><p class="sf-meta-line">Term-by-term average progression across academic sessions</p></div></div>${renderAcademicHistoryTrendHtml(history)}</article>`
      : "") +
    (summary.terms.length
      ? summary.terms
          .map((termGroup, idx) => {
            const firstRow = termGroup.rows[0] || {};
            const ay = String(firstRow.academic_year || "").trim();
            const tm = String(firstRow.term || "").trim();
            const publishedCard = cardByTermKey.get(`${ay}::${tm}`) || null;
            const termGrade =
              termGroup.average !== null ? gradeForPercentage(termGroup.average, gradingScale.bands) : "—";
            return (
              `<article class="sf-dash-card" style="margin-bottom:16px">` +
              `<div class="sf-dash-card-head"><div><h3>${esc(termGroup.label)}</h3><p class="sf-meta-line">${esc(termGroup.rows.length)} subject${termGroup.rows.length === 1 ? "" : "s"}${publishedCard ? " · Official Published Report Card" : ""}</p></div>` +
              `<div class="row-tight" style="gap:10px;align-items:center">` +
              (termGroup.average !== null
                ? `<strong class="tabular">Term Avg: ${esc(termGroup.average)}% (${esc(termGrade)})</strong>`
                : "") +
              `<button type="button" class="secondary btn-sm" data-student-print-rc="${idx}">Print Report Card</button>` +
              `</div></div>` +
              `<div class="table-wrap"><table class="sf-data-table"><thead><tr><th>Subject</th><th class="num">CA</th><th class="num">Exam</th><th class="num">Total</th><th class="num">%</th><th>Grade</th><th>Remark</th></tr></thead><tbody>` +
              termGroup.rows
                .map((r) => {
                  const pct = Number(r.percentage);
                  const computedGrade = Number.isFinite(pct)
                    ? gradeForPercentage(pct, gradingScale.bands)
                    : r.grade || "—";
                  return (
                    `<tr>` +
                    `<td><strong>${esc(r.subject || "Subject")}</strong></td>` +
                    `<td class="num tabular">${r.ca_score !== null && r.ca_score !== undefined ? esc(r.ca_score) : "—"}</td>` +
                    `<td class="num tabular">${r.exam_score !== null && r.exam_score !== undefined ? esc(r.exam_score) : "—"}</td>` +
                    `<td class="num tabular">${r.total_score !== null && r.total_score !== undefined ? `${esc(r.total_score)}${r.total_max ? ` / ${esc(r.total_max)}` : ""}` : "—"}</td>` +
                    `<td class="num tabular"><strong>${Number.isFinite(pct) ? `${esc(pct)}%` : "—"}</strong></td>` +
                    `<td><strong>${esc(computedGrade)}</strong></td>` +
                    `<td class="muted">${esc(r.remark || r.remarks || "—")}</td>` +
                    `</tr>`
                  );
                })
                .join("") +
              `</tbody></table></div>` +
              (publishedCard
                ? `<div class="sf-rc-remarks-grid">` +
                  `<div class="sf-rc-remark-card"><span>Class Teacher's Comment</span><p>${esc(publishedCard.teacher_comment || "No teacher comment added yet.")}</p></div>` +
                  `<div class="sf-rc-remark-card"><span>Principal's Comment</span><p>${esc(publishedCard.principal_comment || "No principal comment added yet.")}</p></div>` +
                  `</div>` +
                  (publishedCard.next_term_begins
                    ? `<p class="muted" style="margin:10px 0 0;font-size:12px">Next term resumes: <strong>${esc(formatDate(publishedCard.next_term_begins))}</strong></p>`
                    : "")
                : "") +
              `</article>`
            );
          })
          .join("")
      : `<div class="sf-empty-state"><strong>No published results yet</strong><p class="muted">When your teachers publish Continuous Assessment or Term Examination scores, they will appear here.</p></div>`);
}

function renderStudentAttendance() {
  const el = $("student-tab-attendance");
  if (!el) return;
  const rows = Array.isArray(dashboardData?.attendance) ? dashboardData.attendance : [];
  const summary = summarizeStudentAttendance(rows);
  const q = attendanceQuery.trim().toLowerCase();
  const filtered = rows.filter((r) => {
    if (!q) return true;
    const dt = String(r.session?.attendance_date || r.marked_at || "");
    return `${dt} ${r.status || ""} ${r.note || ""}`.toLowerCase().includes(q);
  });

  el.innerHTML =
    `<div class="section-bar"><div><h2>Attendance Summary</h2><p class="muted">Your daily roll-call attendance record for the last 90 recorded school days.</p></div></div>` +
    `<div class="sf-student-kpi-grid">` +
    `<article class="kpi-card"><div class="kpi-card-body"><div class="kpi-card-label">Attendance Rate</div><strong class="kpi-card-value tabular">${summary.rate !== null ? `${esc(summary.rate)}%` : "—"}</strong><div class="kpi-card-note">${summary.total ? `${esc(summary.total)} days recorded` : "No days recorded"}</div></div></article>` +
    `<article class="kpi-card"><div class="kpi-card-body"><div class="kpi-card-label">Present</div><strong class="kpi-card-value tabular">${esc(summary.present)}</strong><div class="kpi-card-note is-positive">On time</div></div></article>` +
    `<article class="kpi-card"><div class="kpi-card-body"><div class="kpi-card-label">Late</div><strong class="kpi-card-value tabular">${esc(summary.late)}</strong><div class="kpi-card-note">Counted attended</div></div></article>` +
    `<article class="kpi-card"><div class="kpi-card-body"><div class="kpi-card-label">Absent</div><strong class="kpi-card-value tabular">${esc(summary.absent)}</strong><div class="kpi-card-note${summary.absent > 0 ? " is-negative" : ""}">Missed school days</div></div></article>` +
    `</div>` +
    `<article class="sf-dash-card">` +
    `<div class="sf-table-toolbar"><h3 style="margin:0">Attendance History</h3><input id="studentAttendanceSearch" type="search" value="${esc(attendanceQuery)}" placeholder="Filter by date or status…" aria-label="Filter attendance history" class="sf-table-search"></div>` +
    (filtered.length
      ? `<div class="table-wrap"><table class="sf-data-table"><thead><tr><th>Date</th><th>Status</th><th>Note</th></tr></thead><tbody>` +
        filtered
          .map((r) => {
            const dt = r.session?.attendance_date || String(r.marked_at || "").slice(0, 10);
            const st = String(r.status || "").toLowerCase();
            const tone = st === "present" ? "paid" : st === "late" ? "part_payment" : "unpaid";
            return `<tr><td class="tabular">${esc(formatDate(dt) || dt || "—")}</td><td><span class="fee-status fee-${tone}">${esc(st || "Recorded")}</span></td><td class="muted">${esc(r.note || "—")}</td></tr>`;
          })
          .join("") +
        `</tbody></table></div>`
      : `<div class="sf-empty-state"><strong>${rows.length ? "No matching attendance rows" : "No attendance recorded yet"}</strong><p class="muted">Daily roll call submitted by your class teacher will appear here automatically.</p></div>`) +
    `</article>`;
}

function renderStudentNotices() {
  const el = $("student-tab-notices");
  if (!el) return;
  const announcements = dashboardData?.announcements || [];
  const meetings = dashboardData?.meetings || [];

  el.innerHTML =
    `<div class="section-bar"><div><h2>Announcements, Meetings &amp; Digital Classroom</h2><p class="muted">Official school notices, scheduled class sessions, and digital learning activities.</p></div></div>` +
    `<div class="sf-dash-bento">` +
    `<article class="sf-dash-card">` +
    `<div class="sf-dash-card-head"><div><h3>School Announcements</h3><p class="sf-meta-line">Visible to all students and school members</p></div><span class="sf-meta-quiet tabular">${esc(announcements.length)}</span></div>` +
    (announcements.length
      ? `<div class="sf-ann-feed">` +
        announcements
          .map(
            (a) =>
              `<div class="sf-ann-card is-${esc(a.severity || "info")}">` +
              `<div class="sf-ann-meta-line"><strong class="sf-ann-sev is-${esc(a.severity || "info")}">${esc(a.severity === "urgent" ? "Urgent" : a.severity === "warning" ? "Important" : "Notice")}</strong><span>·</span><span>${esc(formatDate(a.created_at))}</span></div>` +
              `<h4>${esc(a.title)}</h4><p>${esc(a.body)}</p></div>`
          )
          .join("") +
        `</div>`
      : `<div class="sf-student-inline-empty"><p>No active school announcements at the moment.</p></div>`) +
    `</article>` +
    `<article class="sf-dash-card">` +
    `<div class="sf-dash-card-head"><div><h3>Meetings &amp; Digital Classroom</h3><p class="sf-meta-line">Scheduled class meetings and online study sessions</p></div><span class="sf-meta-quiet tabular">${esc(meetings.length)}</span></div>` +
    (meetings.length
      ? `<div class="sf-dash-list">` +
        meetings
          .map((m) => {
            const safeLink = sanitizeHttpsUrl(m.external_url);
            return (
              `<div class="sf-dash-list-row">` +
              `<div><strong>${esc(m.title)}</strong><span>${esc(m.host_name || "School Staff")} · ${esc(formatDateTime(m.started_at || m.scheduled_for || m.created_at))}${m.description ? ` — ${esc(m.description)}` : ""}</span></div>` +
              `<div class="sf-dash-list-end">` +
              (safeLink
                ? `<a href="${esc(safeLink)}" target="_blank" rel="noopener noreferrer" class="btn-sm">Join Session</a>`
                : m.status === "live"
                  ? `<button type="button" class="btn-sm" data-student-join-meeting="${esc(m.id)}">${m.can_rejoin ? "Rejoin Meeting" : "Join Meeting"}</button>`
                  : `<span class="sf-meeting-status is-${esc(m.status || "scheduled")}">Scheduled</span>`) +
              `</div></div>`
            );
          })
          .join("") +
        `</div>`
      : `<div class="sf-student-inline-empty"><p>No live meetings or digital classroom sessions are currently scheduled. When your teacher posts a Google Meet, Zoom, or school session link, it will appear here.</p></div>`) +
    `<div class="sf-student-classroom-callout">` +
    `<strong>Interactive Classroom Discussions</strong>` +
    `<p class="muted">Real-time student discussion forums are not yet enabled on the backend. Use SchoolFlow Learn for study materials and check Assignments for teacher instructions.</p>` +
    `<button type="button" class="secondary btn-sm" data-student-tab="learn">Open SchoolFlow Learn</button>` +
    `</div>` +
    `</article>` +
    `</div>`;
}

function renderStudentProfile() {
  const el = $("student-tab-profile");
  if (!el) return;
  const student = dashboardData?.student || {};
  const school = dashboardData?.school || {};
  const guardians = Array.isArray(student.guardians) ? student.guardians : [];

  el.innerHTML =
    `<div class="section-bar"><div><h2>My Student Profile</h2><p class="muted">Verified school enrolment details. Contact your school office if any information needs updating.</p></div></div>` +
    `<div class="sf-dash-bento">` +
    `<article class="sf-dash-card">` +
    `<div class="sf-student-profile-head">` +
    `<div class="sf-student-profile-avatar" aria-hidden="true">${esc(getInitials(student.fullName || currentUser?.email))}</div>` +
    `<div><h3>${esc(student.fullName || "Student")}</h3><p class="muted">${esc(student.className || "Class pending")}${student.studentCode ? ` · <span class="sf-mono">${esc(student.studentCode)}</span>` : ""}</p></div>` +
    `</div>` +
    `<dl class="sf-student-profile-dl">` +
    `<div><dt>Account Email</dt><dd>${esc(student.email || currentUser?.email || "—")}</dd></div>` +
    `<div><dt>School</dt><dd>${esc(school.name || "—")}</dd></div>` +
    `<div><dt>Class</dt><dd>${esc(student.className || "Not assigned yet")}</dd></div>` +
    `<div><dt>Class Teacher</dt><dd>${esc(student.classTeacherName || "Not assigned yet")}</dd></div>` +
    `<div><dt>Admission Date</dt><dd>${esc(student.admissionDate ? formatDate(student.admissionDate) : "—")}</dd></div>` +
    `</dl>` +
    `</article>` +
    `<article class="sf-dash-card">` +
    `<div class="sf-dash-card-head"><div><h3>School &amp; Linked Guardians</h3><p class="sf-meta-line">Read-only contact summary</p></div></div>` +
    `<dl class="sf-student-profile-dl">` +
    `<div><dt>School Contact</dt><dd>${esc([school.phone, school.email].filter(Boolean).join(" · ") || "Available from school office")}</dd></div>` +
    `<div><dt>School Address</dt><dd>${esc(school.address || "—")}</dd></div>` +
    `<div><dt>Linked Guardians</dt><dd>${guardians.length ? esc(guardians.map((g) => `${g.name} (${g.relationship})`).join(", ")) : "Managed by school office"}</dd></div>` +
    `</dl>` +
    `</article>` +
    `</div>`;
}

function renderAllStudentSections() {
  updateStudentIdentityChrome();
  renderStudentHome();
  renderStudentTimetable();
  renderStudentAssignments();
  renderStudentResults();
  renderStudentAttendance();
  renderStudentNotices();
  renderStudentProfile();
}

async function fetchStudentDashboardData() {
  if (!activeSchoolId || !currentUser) return;
  dashboardLoading = true;
  dashboardError = "";
  renderStudentHome();

  try {
    const token = await getAccessToken();
    const res = await fetch("/api/student/dashboard", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "x-schoolflow-portal": "student",
        "x-schoolflow-school-id": activeSchoolId,
      },
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(payload?.error || "Could not load your student dashboard.");
    }
    dashboardData = payload;
    dashboardError = "";
    if (Array.isArray(payload?.meetings)) {
      studentNotificationCenter.setLiveMeetings(payload.meetings);
    }
  } catch (err) {
    dashboardError = err?.message || "Could not load your student dashboard.";
  } finally {
    dashboardLoading = false;
    renderAllStudentSections();
  }
}

async function postStudentMeetingParticipation(action, meetingId) {
  if (!meetingId || !activeSchoolId) return;
  try {
    const token = await getAccessToken();
    if (!token) return;
    await fetch("/api/meetings", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "x-schoolflow-portal": "student",
        "x-schoolflow-school-id": activeSchoolId,
      },
      body: JSON.stringify({ action, id: meetingId }),
    });
  } catch {}
}

async function joinStudentMeeting(meeting) {
  if (!meeting) return;
  const safeUrl = sanitizeMeetingExternalUrl(meeting.external_url);
  if (safeUrl) {
    postStudentMeetingParticipation("join", meeting.id).catch(() => {});
    window.open(safeUrl, "_blank", "noopener,noreferrer");
    return;
  }
  const studentName =
    dashboardData?.student?.fullName ||
    currentUser?.user_metadata?.full_name ||
    currentUser?.email ||
    "Student";
  const membership = studentMemberships.find((m) => m.school_id === activeSchoolId);
  const schoolName = dashboardData?.school?.name || membership?.school_name || "SchoolFlow";
  try {
    await openMeetingRoom({
      db,
      meeting,
      participant: {
        userId: currentUser?.id || "",
        name: studentName,
        role: "student",
      },
      isHost: false,
      isRejoin: Boolean(meeting.can_rejoin),
      schoolName,
      onJoinedRoom: () => {
        studentNotificationCenter.setActiveRoomMeetingId(meeting.id);
        postStudentMeetingParticipation("join", meeting.id).catch(() => {});
      },
      onLeave: ({ endedByHost, joinedRoom } = {}) => {
        studentNotificationCenter.setActiveRoomMeetingId("");
        if (!endedByHost && joinedRoom) {
          studentNotificationCenter.markLeftLiveMeeting(meeting.id);
          postStudentMeetingParticipation("leave", meeting.id)
            .catch(() => {})
            .finally(() => fetchStudentDashboardData().catch(() => {}));
        } else {
          fetchStudentDashboardData().catch(() => {});
        }
      },
    });
  } catch (err) {
    studentNotificationCenter.setActiveRoomMeetingId("");
    showToast(err?.message || "Could not join live meeting.", { type: "error" });
  }
}

const studentNotificationCenter = mountNotificationCenter({
  db,
  portal: "student",
  bellBtnEl: $("studentNotificationsBtn"),
  badgeEl: $("studentNotificationCount"),
  dropdownEl: $("studentNotificationPanel"),
  bannerHostEl: $("studentLiveMeetingBannerHost"),
  getSchoolId: () => activeSchoolId || "",
  getUserId: () => currentUser?.id || "",
  getAccessToken,
  onNavigateToMeetings: () => setStudentTab("notices"),
  onNavigateTab: (tabKey) => {
    const map = {
      academics: "assignments",
      assignments: "assignments",
      timetable: "timetable",
      results: "results",
      attendance: "attendance",
      announcements: "notices",
      meetings: "notices",
      calendar: "calendar",
      planner: "planner",
    };
    setStudentTab(map[String(tabKey || "").toLowerCase()] || "home");
  },
  onMeetingsChanged: () => {
    fetchStudentDashboardData().catch(() => {});
  },
  onJoinMeeting: async (meetingPayload) => {
    const existing = (dashboardData?.meetings || []).find((m) => m.id === meetingPayload.id);
    await joinStudentMeeting(existing || meetingPayload);
  },
});

function ensureLearnMounted(force = false) {
  const rootEl = $("studentLearnRoot");
  if (!rootEl || !activeSchoolId) return;
  if (!force && learnMountedForSchool === activeSchoolId && typeof unmountLearn === "function") {
    return;
  }
  if (typeof unmountLearn === "function") {
    unmountLearn();
    unmountLearn = null;
  }
  learnMountedForSchool = activeSchoolId;
  unmountLearn = mountSchoolFlowLearn(rootEl, {
    portalMode: "student",
    getAccessToken,
    getSchoolId: () => activeSchoolId,
    getUserName: () =>
      dashboardData?.student?.fullName ||
      currentUser?.user_metadata?.full_name ||
      currentUser?.email ||
      "",
    getUserId: () => currentUser?.id || "",
    onNotify: (msg, type) => showToast(msg, { type: type || "info" }),
    onOpenAssignments: () => setStudentTab("assignments"),
    onBootstrapData: (payload) => {
      if (Array.isArray(payload?.resources)) {
        learnBootstrapResources = payload.resources;
        if (activeStudentTab === "home") renderStudentHome();
      }
      if (payload?.schoolName && $("studentSchoolBrandName") && !dashboardData?.school?.name) {
        $("studentSchoolBrandName").textContent = payload.schoolName;
      }
      if ($("studentUserClass") && !dashboardData?.student?.className) {
        $("studentUserClass").textContent = payload?.studentClassName || "Student";
      }
    },
  });
}

async function prefetchLearnResourcesForContinueShelf() {
  if (!activeSchoolId || !currentUser) return;
  try {
    const token = await getAccessToken();
    const res = await fetch("/api/learn?view=bootstrap", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "x-schoolflow-portal": "student",
        "x-schoolflow-school-id": activeSchoolId,
      },
    });
    if (!res.ok) return;
    const payload = await res.json().catch(() => null);
    if (Array.isArray(payload?.resources)) {
      learnBootstrapResources = payload.resources;
      if (activeStudentTab === "home") renderStudentHome();
    }
  } catch {
    // Non-blocking prefetch for Continue Learning shelf
  }
}

async function loadStudentWorkspace() {
  setBanner("");
  const {
    data: { session },
  } = await db.auth.getSession();
  currentUser = session?.user || null;
  if (!currentUser) {
    showWorkspace(false);
    return;
  }

  let memberships = [];
  try {
    const { data: rows } = await db.rpc("schoolflow_my_school_memberships");
    if (Array.isArray(rows)) {
      memberships = rows.filter(
        (r) => String(r?.school_role || r?.role_key || "").toLowerCase() === "student"
      );
    }
  } catch {
    memberships = [];
  }

  if (!memberships.length) {
    const { data: links } = await db
      .from("student_user_links")
      .select("school_id,student_id,status")
      .eq("user_id", currentUser.id)
      .eq("status", "active");
    if (Array.isArray(links) && links.length) {
      memberships = links.map((l) => ({
        school_id: l.school_id,
        school_name: "School Workspace",
        role_key: "student",
      }));
    }
  }

  if (!memberships.length) {
    showWorkspace(false);
    setBanner(
      "This account is not linked to an active student profile yet. Ask your school administrator to activate your student account.",
      "error"
    );
    return;
  }

  studentMemberships = memberships;
  if (!activeSchoolId || !studentMemberships.some((m) => m.school_id === activeSchoolId)) {
    activeSchoolId = studentMemberships[0].school_id;
  }

  renderSchoolSwitcher();
  showWorkspace(true);
  updateStudentIdentityChrome();
  setStudentTab(activeStudentTab || "home");
  studentNotificationCenter.start();

  await Promise.all([
    fetchStudentDashboardData(),
    prefetchLearnResourcesForContinueShelf(),
  ]);
  if (activeStudentTab === "learn") {
    ensureLearnMounted(true);
  } else if (activeStudentTab === "planner" && typeof studentDailyPlannerController !== "undefined") {
    studentDailyPlannerController.refresh().catch(() => {});
  }
}

const studentDailyPlannerController = mountDailyPlanner({
  containerEl: $("studentDailyPlannerMount"),
  portal: "student",
  getRole: () => "student",
  getSchoolId: () => activeSchoolId || "",
  getUserId: () => currentUser?.id || "",
  getAccessToken,
  onOpenCalendar: () => setStudentTab("calendar"),
  getFallbackOverlays: (dateKey) => {
    if (!dashboardData?.student) return null;
    return filterStudentOverlayData({
      dateKey,
      schoolId: activeSchoolId || dashboardData.school?.id || "",
      classId: dashboardData.student.classId || "",
      studentId: dashboardData.student.id || "",
      userId: currentUser?.id || "",
      timetables: dashboardData.timetables || [],
      homework: dashboardData.homework || [],
      submissions: dashboardData.homeworkSubmissions || [],
      announcements: dashboardData.announcements || [],
      meetings: dashboardData.meetings || [],
    });
  },
  onToast: (text, opts) => showToast(text, opts),
});

const studentCalendarController = mountSchoolCalendar({
  containerEl: $("studentCalendarMount"),
  portal: "student",
  getSchoolId: () => activeSchoolId || "",
  getSchoolName: () => dashboardData?.school?.name || "SchoolFlow",
  getUserId: () => currentUser?.id || "",
  getRole: () => "student",
  getAccessToken,
  onOpenDateInPlanner: (dateKey) => {
    setStudentTab("planner");
    studentDailyPlannerController.setDate(dateKey);
  },
  onToast: (text, opts) => showToast(text, opts),
});

document.addEventListener("click", (e) => {
  const tabBtn = e.target.closest("[data-student-tab]");
  if (tabBtn) {
    setStudentTab(tabBtn.dataset.studentTab);
    return;
  }
  const printRcBtn = e.target.closest("[data-student-print-rc]");
  if (printRcBtn) {
    const idx = Number(printRcBtn.dataset.studentPrintRc);
    const summary = summarizeStudentResults(dashboardData?.results || []);
    const group = summary.terms[idx];
    if (group) {
      const firstRow = group.rows[0] || {};
      const ay = String(firstRow.academic_year || "").trim();
      const tm = String(firstRow.term || "").trim();
      const rc = (dashboardData?.reportCards || []).find(
        (c) => String(c.academic_year || "").trim() === ay && String(c.term || "").trim() === tm
      );
      const att = summarizeStudentAttendance(dashboardData?.attendance || []);
      const html = buildPrintableReportCardHtml({
        schoolName: dashboardData?.school?.name || "SchoolFlow",
        schoolAddress: dashboardData?.school?.address || "",
        studentName: dashboardData?.student?.fullName || "Student",
        studentCode: dashboardData?.student?.studentCode || "",
        className: dashboardData?.student?.className || "",
        academicYear: ay,
        term: tm,
        records: group.rows,
        gradingScale: dashboardData?.gradingScale || null,
        reportCard: rc || null,
        attendanceSummary: att.total ? `${att.attended}/${att.total} days (${att.rate}%)` : "",
      });
      printHtmlDocument(html);
    }
    return;
  }
  const assignFilterBtn = e.target.closest("[data-assign-filter]");
  if (assignFilterBtn) {
    assignmentsFilter = assignFilterBtn.dataset.assignFilter || "all";
    renderStudentAssignments();
    return;
  }
  const joinMeetingBtn = e.target.closest("[data-student-join-meeting]");
  if (joinMeetingBtn) {
    const meetingId = joinMeetingBtn.dataset.studentJoinMeeting;
    const match = (dashboardData?.meetings || []).find((m) => m.id === meetingId);
    if (match) joinStudentMeeting(match).catch(() => {});
    return;
  }
  if (e.target.closest("[data-student-refresh]")) {
    fetchStudentDashboardData().catch(() => {});
  }
});

document.addEventListener("input", (e) => {
  if (e.target?.id === "studentAssignSearch") {
    assignmentsQuery = e.target.value || "";
    renderStudentAssignments();
    const input = $("studentAssignSearch");
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  } else if (e.target?.id === "studentAttendanceSearch") {
    attendanceQuery = e.target.value || "";
    renderStudentAttendance();
    const input = $("studentAttendanceSearch");
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }
});

$("studentMenuBtn")?.addEventListener("click", toggleStudentMobileSidebar);
$("studentMobileMoreBtn")?.addEventListener("click", toggleStudentMobileSidebar);
$("studentSidebarOverlay")?.addEventListener("click", closeStudentMobileSidebar);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeStudentMobileSidebar();
});

$("studentSchoolSwitcher")?.addEventListener("change", async (e) => {
  const nextSchoolId = String(e.target.value || "").trim();
  if (!nextSchoolId || nextSchoolId === activeSchoolId) return;
  try {
    await db.rpc("schoolflow_set_active_school", { p_school_id: nextSchoolId }).catch(() => {});
    activeSchoolId = nextSchoolId;
    dashboardData = null;
    learnBootstrapResources = [];
    learnMountedForSchool = "";
    const match = studentMemberships.find((m) => m.school_id === activeSchoolId);
    updateStudentIdentityChrome();
    studentNotificationCenter.start();
    await Promise.all([
      fetchStudentDashboardData(),
      prefetchLearnResourcesForContinueShelf(),
    ]);
    if (typeof studentDailyPlannerController !== "undefined") {
      studentDailyPlannerController.reset();
    }
    if (activeStudentTab === "learn") {
      ensureLearnMounted(true);
    } else if (activeStudentTab === "planner" && typeof studentDailyPlannerController !== "undefined") {
      studentDailyPlannerController.refresh().catch(() => {});
    }
    showToast(`Switched to ${match?.school_name || "selected school"}.`, { type: "info" });
  } catch (err) {
    showToast(err?.message || "Could not switch school workspace.", { type: "error" });
  }
});

$("studentLoginForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = String($("studentEmail")?.value || "").trim();
  const password = String($("studentPassword")?.value || "");
  if (!email) {
    setBanner("Enter your student email address to sign in.", "error");
    $("studentEmail")?.focus();
    return;
  }
  if (!password) {
    setBanner("Enter your password to sign in.", "error");
    $("studentPassword")?.focus();
    return;
  }
  const btn = $("studentSignInBtn");
  const prevLabel = btn?.textContent || "Sign in to Student Portal";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Signing in…";
  }
  setBanner("Signing in…");
  try {
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) throw error;
    setBanner("");
    await loadStudentWorkspace();
  } catch (err) {
    setBanner(err?.message || "Invalid email or password.", "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = prevLabel;
    }
  }
});

$("studentResetBtn")?.addEventListener("click", async () => {
  const email = String($("studentEmail")?.value || "").trim();
  if (!email) {
    setBanner("Enter your student email address above first, then tap Forgot password.", "error");
    $("studentEmail")?.focus();
    return;
  }
  try {
    const { error } = await db.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/student.html`,
    });
    if (error) throw error;
    setBanner("Password reset instructions have been sent to your email address.", "success");
  } catch (err) {
    setBanner(err?.message || "Could not send password reset email.", "error");
  }
});

$("studentSignOutBtn")?.addEventListener("click", async () => {
  await db.auth.signOut();
  activeSchoolId = "";
  studentMemberships = [];
  activeStudentTab = "home";
  showWorkspace(false);
  setBanner("You have signed out.", "info");
});

db.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_IN") {
    loadStudentWorkspace().catch((err) =>
      setBanner(err?.message || "Could not load Student Portal.", "error")
    );
  } else if (event === "SIGNED_OUT") {
    showWorkspace(false);
  }
});

loadStudentWorkspace().catch((err) =>
  setBanner(err?.message || "Unable to initialize Student Portal.", "error")
);
