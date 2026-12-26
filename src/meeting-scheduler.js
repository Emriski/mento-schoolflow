// Zero-Cost Meeting Scheduler Utilities for Mento SchoolFlow
// - Monthly calendar grid & day-by-day agenda view
// - Smart 30-minute time-slot picker with conflict detection
// - Meeting duration metadata encoding (zero extra DB schema required)
// - RFC-5545 .ics calendar invite downloads & Google Calendar quick-add links
// - Relative countdown badges

const DURATION_TAG_RE = /^\s*\[Duration:\s*(\d{1,3})\s*min\]\s*/i;

export const SCHEDULER_TIME_SLOTS = [
  "08:00",
  "08:30",
  "09:00",
  "09:30",
  "10:00",
  "10:30",
  "11:00",
  "11:30",
  "12:00",
  "12:30",
  "13:00",
  "13:30",
  "14:00",
  "14:30",
  "15:00",
  "15:30",
  "16:00",
  "16:30",
  "17:00",
];

export const MEETING_TEMPLATES = [
  {
    id: "parent-checkin",
    label: "Parent Check-In (15m)",
    title: "Parent–Teacher Progress Check-In",
    audience: "direct_parent",
    callMode: "video",
    duration: 15,
    description: "Quick 1-on-1 check-in on recent classwork, attendance, and upcoming homework.",
  },
  {
    id: "staff-briefing",
    label: "Staff Briefing (30m)",
    title: "Weekly Staff Briefing",
    audience: "staff_only",
    callMode: "audio",
    duration: 30,
    description: "Weekly coordination on timetables, attendance follow-ups, and school notices.",
  },
  {
    id: "class-parents",
    label: "Class Parents (45m)",
    title: "Class Parents Term Update",
    audience: "class_parents",
    callMode: "audio",
    duration: 45,
    description: "Class-level briefing on term milestones, exam dates, and learning support at home.",
  },
  {
    id: "school-pta",
    label: "School PTA (60m)",
    title: "Termly Parent–Teacher Association (PTA) Meeting",
    audience: "school_community",
    callMode: "video",
    duration: 60,
    description: "Whole-school PTA meeting covering academic calendar, campus updates, and parent Q&A.",
    adminOnly: true,
  },
];

function escHtml(v) {
  return String(v ?? "").replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
  );
}

export function toLocalDateKey(dateInput) {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return "";
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, "0");
  const d = String(dt.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getMeetingDateObj(meeting) {
  const iso = meeting?.scheduled_for || meeting?.started_at || meeting?.created_at;
  if (!iso) return null;
  const dt = new Date(iso);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

export function parseMeetingDurationAndDesc(rawDescription) {
  const text = String(rawDescription || "");
  const match = text.match(DURATION_TAG_RE);
  if (!match) {
    return { durationMinutes: 30, cleanDescription: text.trim() };
  }
  const mins = Math.max(10, Math.min(240, Number(match[1]) || 30));
  return {
    durationMinutes: mins,
    cleanDescription: text.slice(match[0].length).trim(),
  };
}

export function encodeMeetingDescription(cleanDescription, durationMinutes) {
  const mins = Math.max(10, Math.min(240, Number(durationMinutes) || 30));
  const clean = String(cleanDescription || "")
    .replace(DURATION_TAG_RE, "")
    .trim();
  const tag = `[Duration: ${mins} min]`;
  return clean ? `${tag} ${clean}`.slice(0, 600) : tag;
}

export function formatSlotLabel(hhmm) {
  const [hStr, mStr] = String(hhmm || "09:00").split(":");
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return hhmm;
  const suffix = h >= 12 ? "PM" : "AM";
  const hr12 = h % 12 === 0 ? 12 : h % 12;
  return `${hr12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function combineDateAndTimeToIso(dateKey, timeHHMM) {
  if (!dateKey || !timeHHMM) return "";
  const [y, m, d] = dateKey.split("-").map(Number);
  const [hh, mm] = timeHHMM.split(":").map(Number);
  if (!y || !m || !d || !Number.isFinite(hh) || !Number.isFinite(mm)) return "";
  const dt = new Date(y, m - 1, d, hh, mm, 0, 0);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toISOString();
}

export function getQuickDateKey(kind) {
  const dt = new Date();
  dt.setHours(0, 0, 0, 0);
  if (kind === "tomorrow") {
    dt.setDate(dt.getDate() + 1);
  } else if (kind === "next-monday") {
    const day = dt.getDay();
    const diff = day === 0 ? 1 : 8 - day;
    dt.setDate(dt.getDate() + diff);
  }
  return toLocalDateKey(dt);
}

export function findConflictingMeetings(meetings, dateKey, timeHHMM, durationMinutes = 30, ignoreMeetingId = "") {
  const startIso = combineDateAndTimeToIso(dateKey, timeHHMM);
  if (!startIso) return [];
  const startMs = new Date(startIso).getTime();
  const endMs = startMs + Math.max(10, Number(durationMinutes) || 30) * 60 * 1000;

  return (Array.isArray(meetings) ? meetings : []).filter((m) => {
    if (!m || m.id === ignoreMeetingId) return false;
    if (m.status === "cancelled" || m.status === "ended") return false;
    const mStart = getMeetingDateObj(m);
    if (!mStart) return false;
    const mStartMs = mStart.getTime();
    const { durationMinutes: mDur } = parseMeetingDurationAndDesc(m.description);
    const mEndMs = mStartMs + mDur * 60 * 1000;
    return startMs < mEndMs && endMs > mStartMs;
  });
}

export function formatRelativeCountdown(meeting) {
  if (!meeting) return "";
  if (meeting.status === "live") return "Live now";
  if (meeting.status === "ended") return "Completed";
  if (meeting.status === "cancelled") return "Cancelled";
  const dt = getMeetingDateObj(meeting);
  if (!dt) return "Scheduled";
  const diffMs = dt.getTime() - Date.now();
  const diffMin = Math.round(diffMs / 60000);
  if (diffMin < -15) return "Starting soon / overdue";
  if (diffMin <= 0) return "Starting now";
  if (diffMin < 60) return `Starts in ${diffMin} min`;
  const diffHrs = Math.floor(diffMin / 60);
  if (diffHrs < 24) return `Starts in ${diffHrs}h ${diffMin % 60}m`;
  const diffDays = Math.ceil(diffHrs / 24);
  return diffDays === 1 ? "Tomorrow" : `In ${diffDays} days`;
}

function toIcsUtcStamp(dt) {
  const pad = (n) => String(n).padStart(2, "0");
  return (
    dt.getUTCFullYear() +
    pad(dt.getUTCMonth() + 1) +
    pad(dt.getUTCDate()) +
    "T" +
    pad(dt.getUTCHours()) +
    pad(dt.getUTCMinutes()) +
    pad(dt.getUTCSeconds()) +
    "Z"
  );
}

function escapeIcsText(str) {
  return String(str || "")
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function buildMeetingIcsContent(meeting, { schoolName = "SchoolFlow", portalUrl = "" } = {}) {
  const start = getMeetingDateObj(meeting) || new Date();
  const { durationMinutes, cleanDescription } = parseMeetingDurationAndDesc(meeting?.description);
  const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
  const location = meeting?.external_url || portalUrl || `${schoolName} · SchoolFlow Meetings`;
  const descLines = [
    cleanDescription || "Scheduled via Mento SchoolFlow.",
    `Host: ${meeting?.host_name || "School Staff"}`,
    meeting?.external_url
      ? `Join link: ${meeting.external_url}`
      : portalUrl
        ? `Join inside SchoolFlow Meetings: ${portalUrl}`
        : "Join inside the SchoolFlow Meetings tab.",
  ];

  const summaryText = meeting?.title || "SchoolFlow Meeting";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Mento SchoolFlow//Meeting Scheduler//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${String(meeting?.id || Date.now())}@mento-schoolflow`,
    `DTSTAMP:${toIcsUtcStamp(new Date())}`,
    `DTSTART:${toIcsUtcStamp(start)}`,
    `DTEND:${toIcsUtcStamp(end)}`,
    `SUMMARY:${escapeIcsText(summaryText)}`,
    `DESCRIPTION:${escapeIcsText(descLines.join("\n"))}`,
    `LOCATION:${escapeIcsText(location)}`,
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(`SchoolFlow meeting starts in 15 minutes: ${summaryText}`)}`,
    "TRIGGER:-PT15M",
    "END:VALARM",
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(`SchoolFlow meeting starts in 5 minutes: ${summaryText}`)}`,
    "TRIGGER:-PT5M",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

export function downloadMeetingIcs(meeting, opts = {}) {
  const content = buildMeetingIcsContent(meeting, opts);
  const blob = new Blob([content], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const slug = String(meeting?.title || "schoolflow-meeting")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${slug || "meeting"}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildGoogleCalendarUrl(meeting, { schoolName = "SchoolFlow", portalUrl = "" } = {}) {
  const start = getMeetingDateObj(meeting) || new Date();
  const { durationMinutes, cleanDescription } = parseMeetingDurationAndDesc(meeting?.description);
  const end = new Date(start.getTime() + durationMinutes * 60 * 1000);
  const details = [
    cleanDescription || "Scheduled via Mento SchoolFlow.",
    `Host: ${meeting?.host_name || "School Staff"}`,
    meeting?.external_url
      ? `Join link: ${meeting.external_url}`
      : portalUrl
        ? `Join in SchoolFlow Meetings: ${portalUrl}`
        : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: meeting?.title || "SchoolFlow Meeting",
    dates: `${toIcsUtcStamp(start)}/${toIcsUtcStamp(end)}`,
    details,
    location: meeting?.external_url || portalUrl || `${schoolName} · SchoolFlow`,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

export function renderSchedulerCalendarHtml({
  meetings = [],
  year,
  month, // 0-indexed
  selectedDateKey = "",
  scopeAttr = "staff",
}) {
  const now = new Date();
  const todayKey = toLocalDateKey(now);
  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const startWeekday = firstDay.getDay(); // 0=Sun

  const byDate = new Map();
  for (const m of meetings) {
    if (!m || m.status === "cancelled") continue;
    const dt = getMeetingDateObj(m);
    if (!dt) continue;
    const key = toLocalDateKey(dt);
    if (!byDate.has(key)) byDate.set(key, []);
    byDate.get(key).push(m);
  }

  const monthLabel = firstDay.toLocaleDateString([], { month: "long", year: "numeric" });
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

  let cellsHtml = "";
  for (let i = 0; i < startWeekday; i++) {
    cellsHtml += '<div class="sf-sched-day is-empty" aria-hidden="true"></div>';
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${year}-${String(month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    const dayItems = byDate.get(key) || [];
    const hasLive = dayItems.some((m) => m.status === "live");
    const hasSched = dayItems.some((m) => m.status === "scheduled");
    const hasPast = dayItems.some((m) => m.status === "ended");
    const isToday = key === todayKey;
    const isSelected = key === selectedDateKey;

    const dots = [];
    if (hasLive) dots.push('<span class="sf-sched-dot is-live" title="Live meeting"></span>');
    if (hasSched) dots.push('<span class="sf-sched-dot is-sched" title="Scheduled meeting"></span>');
    if (!hasLive && !hasSched && hasPast) dots.push('<span class="sf-sched-dot is-past" title="Past meeting"></span>');

    cellsHtml += `
      <button
        type="button"
        class="sf-sched-day${isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}${dayItems.length ? " has-events" : ""}"
        data-sched-date="${escHtml(key)}"
        data-sched-scope="${escHtml(scopeAttr)}"
        aria-pressed="${isSelected ? "true" : "false"}"
        aria-label="${escHtml(key)}${dayItems.length ? `, ${dayItems.length} meeting${dayItems.length === 1 ? "" : "s"}` : ""}"
      >
        <span class="sf-sched-day-num">${d}</span>
        ${dayItems.length ? `<span class="sf-sched-dots">${dots.join("")}${dayItems.length > 1 ? `<span class="sf-sched-day-cnt">${dayItems.length}</span>` : ""}</span>` : ""}
      </button>
    `;
  }

  return `
    <div class="sf-sched-cal">
      <div class="sf-sched-cal-head">
        <strong>${escHtml(monthLabel)}</strong>
        <div class="sf-sched-cal-nav">
          <button type="button" class="secondary btn-sm" data-sched-nav="prev" data-sched-scope="${escHtml(scopeAttr)}" aria-label="Previous month">‹</button>
          <button type="button" class="secondary btn-sm" data-sched-nav="today" data-sched-scope="${escHtml(scopeAttr)}">Today</button>
          <button type="button" class="secondary btn-sm" data-sched-nav="next" data-sched-scope="${escHtml(scopeAttr)}" aria-label="Next month">›</button>
        </div>
      </div>
      <div class="sf-sched-weekdays">
        ${weekdays.map((w) => `<span>${w}</span>`).join("")}
      </div>
      <div class="sf-sched-grid">
        ${cellsHtml}
      </div>
      <div class="sf-sched-legend">
        <span><i class="sf-sched-dot is-live"></i> Live</span>
        <span><i class="sf-sched-dot is-sched"></i> Scheduled</span>
        <span><i class="sf-sched-dot is-past"></i> Past</span>
        ${
          selectedDateKey
            ? `<button type="button" class="sf-sched-clear-date" data-sched-clear="${escHtml(scopeAttr)}">Show all dates</button>`
            : ""
        }
      </div>
    </div>
  `;
}

export function renderTimeSlotGridHtml({
  meetings = [],
  dateKey = "",
  selectedTime = "10:00",
  durationMinutes = 30,
  ignoreMeetingId = "",
}) {
  return SCHEDULER_TIME_SLOTS.map((slot) => {
    const conflicts = dateKey
      ? findConflictingMeetings(meetings, dateKey, slot, durationMinutes, ignoreMeetingId)
      : [];
    const busy = conflicts.length > 0;
    const active = slot === selectedTime;
    return `
      <button
        type="button"
        class="sf-slot-btn${active ? " is-selected" : ""}${busy ? " is-busy" : ""}"
        data-sched-slot="${escHtml(slot)}"
        aria-pressed="${active ? "true" : "false"}"
        title="${busy ? `Overlaps with: ${escHtml(conflicts[0].title)}` : `Select ${formatSlotLabel(slot)}`}"
      >
        <span>${escHtml(formatSlotLabel(slot))}</span>
        ${busy ? '<small class="sf-slot-busy-tag">Booked</small>' : ""}
      </button>
    `;
  }).join("");
}

// ============================================================================
// AUTOMATIC CALENDAR NOTIFICATIONS & LIVE REMINDER ENGINE ($0 Browser + In-App)
// ============================================================================
const ALERTS_STORAGE_PREFIX = "sf-meeting-alerts-enabled:";
const NOTIFIED_SESSION_PREFIX = "sf-meeting-notified:";

export function getBrowserNotificationSupport() {
  const supported = typeof window !== "undefined" && "Notification" in window;
  const permission = supported ? window.Notification.permission : "unsupported";
  return { supported, permission };
}

export function isCalendarAlertsEnabled(portalKey = "staff") {
  try {
    return localStorage.getItem(`${ALERTS_STORAGE_PREFIX}${portalKey}`) === "1";
  } catch {
    return false;
  }
}

export function setCalendarAlertsEnabled(portalKey = "staff", enabled = true) {
  try {
    localStorage.setItem(`${ALERTS_STORAGE_PREFIX}${portalKey}`, enabled ? "1" : "0");
  } catch {}
}

export async function requestCalendarAlertPermission(portalKey = "staff") {
  const { supported, permission } = getBrowserNotificationSupport();
  if (!supported) {
    setCalendarAlertsEnabled(portalKey, true);
    return { enabled: true, browserPermission: "unsupported" };
  }
  if (permission === "granted") {
    setCalendarAlertsEnabled(portalKey, true);
    return { enabled: true, browserPermission: "granted" };
  }
  if (permission === "denied") {
    setCalendarAlertsEnabled(portalKey, true);
    return { enabled: true, browserPermission: "denied" };
  }
  try {
    const result = await window.Notification.requestPermission();
    setCalendarAlertsEnabled(portalKey, true);
    return { enabled: true, browserPermission: result };
  } catch {
    setCalendarAlertsEnabled(portalKey, true);
    return { enabled: true, browserPermission: "default" };
  }
}

export function createMeetingReminderEngine({ portalKey = "staff", getMeetings, onNotify } = {}) {
  let timerId = null;
  const notified = new Set();

  function hasFired(key) {
    if (notified.has(key)) return true;
    try {
      return sessionStorage.getItem(`${NOTIFIED_SESSION_PREFIX}${portalKey}:${key}`) === "1";
    } catch {
      return false;
    }
  }

  function markFired(key) {
    notified.add(key);
    try {
      sessionStorage.setItem(`${NOTIFIED_SESSION_PREFIX}${portalKey}:${key}`, "1");
    } catch {}
  }

  function dispatchAlert(meeting, bucket, title, body) {
    const key = `${meeting.id}:${bucket}`;
    if (hasFired(key)) return;
    markFired(key);

    if (typeof onNotify === "function") {
      try {
        onNotify({ meeting, bucket, title, body });
      } catch {}
    }

    if (
      isCalendarAlertsEnabled(portalKey) &&
      typeof window !== "undefined" &&
      "Notification" in window &&
      window.Notification.permission === "granted"
    ) {
      try {
        new window.Notification(title, {
          body,
          tag: `sf-mtg-${meeting.id}-${bucket}`,
        });
      } catch {}
    }
  }

  function checkNow() {
    const list = typeof getMeetings === "function" ? getMeetings() : [];
    if (!Array.isArray(list) || !list.length) return;
    const nowMs = Date.now();

    for (const m of list) {
      if (!m || !m.id) continue;
      if (m.status === "live") {
        dispatchAlert(
          m,
          "live",
          `Live Meeting: ${m.title || "SchoolFlow Call"}`,
          `${m.host_name || "School Staff"} started this call. Open Meetings to join.`
        );
        continue;
      }
      if (m.status !== "scheduled") continue;
      const dt = getMeetingDateObj(m);
      if (!dt) continue;
      const diffMin = (dt.getTime() - nowMs) / 60000;
      const timeText = dt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

      if (diffMin > 0 && diffMin <= 5) {
        dispatchAlert(
          m,
          "5m",
          `Starts in 5 min: ${m.title || "SchoolFlow Meeting"}`,
          `Scheduled for ${timeText} with ${m.host_name || "School Staff"}.`
        );
      } else if (diffMin > 5 && diffMin <= 15) {
        dispatchAlert(
          m,
          "15m",
          `Starts in 15 min: ${m.title || "SchoolFlow Meeting"}`,
          `Scheduled for ${timeText} with ${m.host_name || "School Staff"}.`
        );
      }
    }
  }

  function start() {
    stop();
    checkNow();
    if (typeof window !== "undefined") {
      timerId = window.setInterval(checkNow, 30000);
    }
  }

  function stop() {
    if (timerId !== null && typeof window !== "undefined") {
      window.clearInterval(timerId);
      timerId = null;
    }
  }

  return { start, stop, checkNow };
}

export function renderUpcomingNotificationStripHtml(meetings = [], { scope = "staff" } = {}) {
  const list = Array.isArray(meetings) ? meetings : [];
  const nowMs = Date.now();

  const liveMeeting = list.find((m) => m && m.status === "live");
  let nextMeeting = liveMeeting || null;

  if (!nextMeeting) {
    const horizonMs = 48 * 60 * 60 * 1000;
    const upcoming = list
      .filter((m) => {
        if (!m || m.status !== "scheduled") return false;
        const dt = getMeetingDateObj(m);
        if (!dt) return false;
        const delta = dt.getTime() - nowMs;
        return delta > -15 * 60 * 1000 && delta <= horizonMs;
      })
      .sort((a, b) => (getMeetingDateObj(a)?.getTime() || 0) - (getMeetingDateObj(b)?.getTime() || 0));
    nextMeeting = upcoming[0] || null;
  }

  if (!nextMeeting) return "";

  const isLive = nextMeeting.status === "live";
  const dt = getMeetingDateObj(nextMeeting);
  const whenText = dt
    ? dt.toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    : "Scheduled";
  const { durationMinutes } = parseMeetingDurationAndDesc(nextMeeting.description);
  const countdown = formatRelativeCountdown(nextMeeting);

  const actionHtml = isLive
    ? nextMeeting.external_url
      ? `<a class="btn btn-sm" href="${escHtml(nextMeeting.external_url)}" target="_blank" rel="noopener noreferrer">Open Live Room</a>`
      : `<button type="button" class="btn-sm" data-alert-join="${escHtml(nextMeeting.id)}" data-alert-scope="${escHtml(scope)}">${nextMeeting.can_rejoin ? "Rejoin Meeting" : "Join Live Call"}</button>`
    : `<button type="button" class="secondary btn-sm" data-alert-ics="${escHtml(nextMeeting.id)}" data-alert-scope="${escHtml(scope)}">Download Calendar Alert (.ics)</button>`;

  return `
    <div class="sf-alert-strip ${isLive ? "is-live" : "is-upcoming"}" role="region" aria-label="Next meeting notification">
      <div class="sf-alert-strip-body">
        <span class="sf-alert-strip-badge">${escHtml(isLive ? "Live Now" : `Next Up · ${countdown}`)}</span>
        <div class="sf-alert-strip-copy">
          <strong>${escHtml(nextMeeting.title || "SchoolFlow Meeting")}</strong>
          <span>${escHtml(whenText)} · ${escHtml(durationMinutes)} min · Host: ${escHtml(nextMeeting.host_name || "School Staff")}</span>
        </div>
      </div>
      <div class="sf-alert-strip-actions">
        ${actionHtml}
      </div>
    </div>
  `;
}

