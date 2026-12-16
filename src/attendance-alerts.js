// Pure client helpers for automated absent-student Push notifications

export const DEFAULT_ABSENT_ALERT_TEMPLATE =
  "Dear {guardian}, {student} ({class}) was marked ABSENT on {date}. Please contact {school} if this is unexpected.";

export const DEFAULT_ABSENT_ALERT_SETTINGS = Object.freeze({
  enabled: false,
  pushEnabled: true,
  triggerMode: "on_submit", // "on_submit" | "on_mark"
  messageTemplate: DEFAULT_ABSENT_ALERT_TEMPLATE,
});

export function normalizeAbsentAlertSettings(raw = {}) {
  const triggerMode = raw?.triggerMode === "on_mark" ? "on_mark" : "on_submit";
  const pushEnabled = raw?.pushEnabled !== undefined ? Boolean(raw.pushEnabled) : true;
  const tpl = String(raw?.messageTemplate || "").trim().slice(0, 320);
  return {
    enabled: Boolean(raw?.enabled),
    pushEnabled,
    triggerMode,
    messageTemplate: tpl || DEFAULT_ABSENT_ALERT_TEMPLATE,
  };
}

export function renderAbsentAlertMessage(
  template,
  { guardianName = "", studentName = "", className = "", date = "", schoolName = "" } = {}
) {
  const base = String(template || DEFAULT_ABSENT_ALERT_TEMPLATE).trim() || DEFAULT_ABSENT_ALERT_TEMPLATE;
  const replacements = {
    "{guardian}": String(guardianName || "Parent/Guardian").trim() || "Parent/Guardian",
    "{student}": String(studentName || "your child").trim() || "your child",
    "{class}": String(className || "their class").trim() || "their class",
    "{date}": String(date || "").trim() || "today",
    "{school}": String(schoolName || "SchoolFlow").trim() || "SchoolFlow",
  };
  let out = base;
  for (const [token, val] of Object.entries(replacements)) {
    out = out.split(token).join(val);
  }
  return out.replace(/\s+/g, " ").trim().slice(0, 460);
}

function getStorageKey(schoolId) {
  return `schoolflow-absent-alert-settings:${schoolId || "default"}`;
}

export function loadLocalAbsentAlertSettings(schoolId) {
  if (typeof localStorage === "undefined") return { ...DEFAULT_ABSENT_ALERT_SETTINGS };
  try {
    const raw = localStorage.getItem(getStorageKey(schoolId));
    if (!raw) return { ...DEFAULT_ABSENT_ALERT_SETTINGS };
    return normalizeAbsentAlertSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_ABSENT_ALERT_SETTINGS };
  }
}

export function saveLocalAbsentAlertSettings(schoolId, settings) {
  const normalized = normalizeAbsentAlertSettings(settings);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(getStorageKey(schoolId), JSON.stringify(normalized));
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

export function buildAbsentAlertDispatchSummary(summary = {}) {
  const parts = [];
  const pushTotal = (summary.pushDelivered || 0) + (summary.pushInAppOnly || 0);
  if (pushTotal > 0) parts.push(`${pushTotal} push alert${pushTotal === 1 ? "" : "s"} delivered`);
  if (summary.pushSkippedNoAccount > 0) parts.push(`${summary.pushSkippedNoAccount} unlinked parent`);
  if (!parts.length && summary.deduplicated > 0) {
    return "Parents were already notified for these absences today.";
  }
  if (!parts.length) return "No parent absence alerts were dispatched.";
  return `Absence alerts processed: ${parts.join(" · ")}.`;
}
