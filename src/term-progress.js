const MS_PER_DAY = 86400000;
const STORAGE_PREFIX = "schoolflow:term-window:v1:";

const MONTH_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function toUtcDayMs(year, monthIndex, day) {
  return Date.UTC(year, monthIndex, day);
}

function parseIsoToUtcMs(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || "").trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const ms = Date.UTC(year, month, day);
  const dt = new Date(ms);
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return ms;
}

function formatIso(utcMs) {
  const d = new Date(utcMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatShortDate(utcMs, includeYear = false) {
  const d = new Date(utcMs);
  const base = `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}`;
  return includeYear ? `${base} ${d.getUTCFullYear()}` : base;
}

function getTodayUtcMs(now = new Date()) {
  return toUtcDayMs(now.getFullYear(), now.getMonth(), now.getDate());
}

function normalizeTermName(term) {
  const t = String(term || "").trim().toLowerCase();
  if (t.includes("second") || t === "2" || t === "term 2") return "Second Term";
  if (t.includes("third") || t === "3" || t === "term 3") return "Third Term";
  return "First Term";
}

function parseAcademicYearStart(academicYear, now = new Date()) {
  const match = /(\d{4})/.exec(String(academicYear || ""));
  if (match) return Number(match[1]);
  const y = now.getFullYear();
  return now.getMonth() >= 8 ? y : y - 1;
}

export function getActiveTermForDate(now = new Date()) {
  const month = now.getMonth(); // 0..11
  const year = now.getFullYear();
  if (month >= 8) {
    return { academicYear: `${year}/${year + 1}`, term: "First Term" };
  }
  if (month <= 3) {
    return { academicYear: `${year - 1}/${year}`, term: "Second Term" };
  }
  return { academicYear: `${year - 1}/${year}`, term: "Third Term" };
}

/**
 * Standard Nigerian school term calendar defaults for any "YYYY/YYYY" academic year.
 * Schools can override exact start/end dates inline per school & term.
 */
export function getDefaultTermWindow(academicYear, term, now = new Date()) {
  const startYear = parseAcademicYearStart(academicYear, now);
  const endYear = startYear + 1;
  const normalizedTerm = normalizeTermName(term);

  if (normalizedTerm === "Second Term") {
    return {
      startMs: toUtcDayMs(endYear, 0, 11), // Jan 11
      endMs: toUtcDayMs(endYear, 3, 9),    // Apr 9 (~13 weeks)
    };
  }
  if (normalizedTerm === "Third Term") {
    return {
      startMs: toUtcDayMs(endYear, 3, 26), // Apr 26
      endMs: toUtcDayMs(endYear, 6, 24),   // Jul 24 (~13 weeks)
    };
  }
  return {
    startMs: toUtcDayMs(startYear, 8, 14), // Sep 14
    endMs: toUtcDayMs(startYear, 11, 18),  // Dec 18 (~14 weeks)
  };
}

function storageKey(schoolId, academicYear, term) {
  const sid = String(schoolId || "default").trim();
  const yr = String(academicYear || "").trim().toLowerCase();
  const tm = normalizeTermName(term).toLowerCase();
  return `${STORAGE_PREFIX}${sid}:${yr}:${tm}`;
}

export function loadCustomTermWindow(schoolId, academicYear, term) {
  try {
    const raw = window.localStorage?.getItem(storageKey(schoolId, academicYear, term));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const startMs = parseIsoToUtcMs(parsed?.start);
    const endMs = parseIsoToUtcMs(parsed?.end);
    if (startMs === null || endMs === null || endMs <= startMs) return null;
    return { startMs, endMs };
  } catch {
    return null;
  }
}

export function saveCustomTermWindow(schoolId, academicYear, term, startIso, endIso) {
  const startMs = parseIsoToUtcMs(startIso);
  const endMs = parseIsoToUtcMs(endIso);
  if (startMs === null || endMs === null) {
    throw new Error("Please select valid start and end dates.");
  }
  if (endMs <= startMs) {
    throw new Error("Term closing date must be after the resumption date.");
  }
  const spanDays = Math.round((endMs - startMs) / MS_PER_DAY) + 1;
  if (spanDays > 260) {
    throw new Error("Term length cannot exceed 260 days.");
  }
  try {
    window.localStorage?.setItem(
      storageKey(schoolId, academicYear, term),
      JSON.stringify({ start: formatIso(startMs), end: formatIso(endMs) })
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
  return { startMs, endMs };
}

export function clearCustomTermWindow(schoolId, academicYear, term) {
  try {
    window.localStorage?.removeItem(storageKey(schoolId, academicYear, term));
  } catch {
    // Ignore
  }
}

export function computeTermProgress({
  academicYear,
  term,
  schoolId = "default",
  now = new Date(),
} = {}) {
  const fallback = getActiveTermForDate(now);
  const effectiveYear = String(academicYear || fallback.academicYear).trim();
  const effectiveTerm = normalizeTermName(term || fallback.term);

  const custom = loadCustomTermWindow(schoolId, effectiveYear, effectiveTerm);
  const windowRange = custom || getDefaultTermWindow(effectiveYear, effectiveTerm, now);
  const { startMs, endMs } = windowRange;
  const todayMs = getTodayUtcMs(now);

  const totalDays = Math.max(1, Math.round((endMs - startMs) / MS_PER_DAY) + 1);
  const totalWeeks = Math.max(1, Math.ceil(totalDays / 7));

  let status = "active";
  let elapsedDays = 0;
  let remainingDays = 0;
  let daysUntilStart = 0;
  let currentWeek = 1;
  let percent = 0;

  if (todayMs < startMs) {
    status = "upcoming";
    daysUntilStart = Math.max(1, Math.round((startMs - todayMs) / MS_PER_DAY));
    elapsedDays = 0;
    remainingDays = totalDays;
    currentWeek = 0;
    percent = 0;
  } else if (todayMs > endMs) {
    status = "completed";
    elapsedDays = totalDays;
    remainingDays = 0;
    currentWeek = totalWeeks;
    percent = 100;
  } else {
    status = "active";
    elapsedDays = Math.max(1, Math.round((todayMs - startMs) / MS_PER_DAY) + 1);
    remainingDays = Math.max(0, Math.round((endMs - todayMs) / MS_PER_DAY));
    currentWeek = Math.min(totalWeeks, Math.floor((elapsedDays - 1) / 7) + 1);
    percent = Math.min(100, Math.max(1, Math.round((elapsedDays / totalDays) * 100)));
  }

  const startYear = new Date(startMs).getUTCFullYear();
  const endYear = new Date(endMs).getUTCFullYear();
  const dateRangeLabel =
    startYear === endYear
      ? `${formatShortDate(startMs)} – ${formatShortDate(endMs, true)}`
      : `${formatShortDate(startMs, true)} – ${formatShortDate(endMs, true)}`;

  let weekSummary = "";
  let remainingSummary = "";

  if (status === "upcoming") {
    weekSummary = `${totalWeeks} weeks scheduled`;
    remainingSummary =
      daysUntilStart === 1 ? "Starts tomorrow" : `Starts in ${daysUntilStart} days`;
  } else if (status === "completed") {
    weekSummary = `Week ${totalWeeks} of ${totalWeeks} · Completed`;
    remainingSummary = "0 days left";
  } else {
    weekSummary = `Week ${currentWeek} of ${totalWeeks}`;
    remainingSummary =
      remainingDays === 0
        ? "Final day of term"
        : remainingDays === 1
          ? "1 day remaining"
          : `${remainingDays} days remaining`;
  }

  return {
    academicYear: effectiveYear,
    term: effectiveTerm,
    startIso: formatIso(startMs),
    endIso: formatIso(endMs),
    dateRangeLabel,
    totalDays,
    elapsedDays,
    remainingDays,
    daysUntilStart,
    totalWeeks,
    currentWeek,
    percent,
    status,
    isCustom: Boolean(custom),
    weekSummary,
    remainingSummary,
  };
}

/**
 * Renders the visual term progress bar inside a dashboard header container.
 */
export function renderTermProgressWidget(
  container,
  {
    academicYear,
    term,
    schoolId = "default",
    editable = false,
    onFeedback = null,
  } = {}
) {
  if (!container) return null;

  const state = computeTermProgress({ academicYear, term, schoolId });
  const editing = container.dataset.editingTermDates === "1";

  // Generate subtle week milestone tick marks across the track (excluding 0% and 100%)
  const tickCount = Math.min(16, Math.max(0, state.totalWeeks - 1));
  const ticksHtml = Array.from({ length: tickCount }, (_, i) => {
    const leftPct = (((i + 1) / state.totalWeeks) * 100).toFixed(2);
    return `<span class="sf-term-tick" style="left:${leftPct}%"></span>`;
  }).join("");

  const statusToneClass =
    state.status === "completed"
      ? "is-completed"
      : state.status === "upcoming"
        ? "is-upcoming"
        : state.remainingDays <= 14
          ? "is-closing"
          : "is-active";

  const editButtonHtml = editable
    ? `<button type="button" class="sf-term-edit-btn" data-term-action="toggle-edit" aria-expanded="${editing ? "true" : "false"}" title="Set exact term start and closing dates">${editing ? "Close" : "Set dates"}</button>`
    : "";

  const editorHtml =
    editable && editing
      ? `<form class="sf-term-editor" data-term-form="1">
          <div class="sf-term-editor-fields">
            <label>
              <span>Resumption date</span>
              <input type="date" name="termStart" value="${esc(state.startIso)}" required>
            </label>
            <label>
              <span>Closing date</span>
              <input type="date" name="termEnd" value="${esc(state.endIso)}" required>
            </label>
          </div>
          <div class="sf-term-editor-actions">
            <button type="submit" class="btn-sm">Save dates</button>
            ${state.isCustom ? '<button type="button" class="secondary btn-sm" data-term-action="reset-dates">Reset default</button>' : ""}
          </div>
        </form>`
      : "";

  container.classList.remove("hidden");
  container.innerHTML = `
    <div class="sf-term-progress-card ${statusToneClass}">
      <div class="sf-term-progress-top">
        <div class="sf-term-progress-title-group">
          <span class="sf-term-progress-label">${esc(state.term)} · ${esc(state.academicYear)}</span>
          <span class="sf-term-progress-sep" aria-hidden="true">·</span>
          <strong class="sf-term-progress-week">${esc(state.weekSummary)}</strong>
        </div>
        <div class="sf-term-progress-metrics">
          <span class="sf-term-progress-remaining">${esc(state.remainingSummary)}</span>
          <span class="sf-term-progress-pct">${esc(String(state.percent))}%</span>
          ${editButtonHtml}
        </div>
      </div>

      <div
        class="sf-term-track"
        role="progressbar"
        aria-label="${esc(state.term)} ${esc(state.academicYear)} progress: ${esc(state.weekSummary)}, ${esc(state.remainingSummary)}"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow="${esc(String(state.percent))}"
      >
        <div class="sf-term-fill" style="width:${state.percent}%"></div>
        <div class="sf-term-ticks" aria-hidden="true">${ticksHtml}</div>
      </div>

      <div class="sf-term-progress-foot">
        <span class="sf-term-dates">${esc(state.dateRangeLabel)}${state.isCustom ? " · Custom calendar" : ""}</span>
        <span class="sf-term-days-meta">${state.status === "upcoming" ? `${state.totalDays} calendar days in term` : `Day ${state.elapsedDays} of ${state.totalDays}`}</span>
      </div>
      ${editorHtml}
    </div>
  `;

  if (editable) {
    const toggleBtn = container.querySelector('[data-term-action="toggle-edit"]');
    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        container.dataset.editingTermDates = editing ? "0" : "1";
        renderTermProgressWidget(container, { academicYear, term, schoolId, editable, onFeedback });
      });
    }

    const resetBtn = container.querySelector('[data-term-action="reset-dates"]');
    if (resetBtn) {
      resetBtn.addEventListener("click", () => {
        clearCustomTermWindow(schoolId, state.academicYear, state.term);
        container.dataset.editingTermDates = "0";
        renderTermProgressWidget(container, { academicYear, term, schoolId, editable, onFeedback });
        if (typeof onFeedback === "function") {
          onFeedback("Term dates reset to default academic calendar.", "info");
        }
      });
    }

    const form = container.querySelector('[data-term-form="1"]');
    if (form) {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const startVal = form.querySelector('input[name="termStart"]')?.value || "";
        const endVal = form.querySelector('input[name="termEnd"]')?.value || "";
        try {
          saveCustomTermWindow(schoolId, state.academicYear, state.term, startVal, endVal);
          container.dataset.editingTermDates = "0";
          renderTermProgressWidget(container, { academicYear, term, schoolId, editable, onFeedback });
          if (typeof onFeedback === "function") {
            onFeedback(`Saved ${state.term} dates (${state.academicYear}).`, "success");
          }
        } catch (err) {
          if (typeof onFeedback === "function") {
            onFeedback(err?.message || "Could not save term dates.", "error");
          }
        }
      });
    }
  }

  return state;
}
