// Shared Academics Utilities: Subject Catalogue Seeds, Timetable Conflict Detection,
// Homework Submission Status Helpers & Safe Printable Timetable Template (Zero-Cost)

export const SUBJECT_CATEGORIES = Object.freeze([
  "Core",
  "Science",
  "Arts",
  "Commercial",
  "Vocational",
  "Languages",
  "Other",
]);

export const NIGERIAN_PRIMARY_SUBJECTS = Object.freeze([
  { name: "English Language", code: "ENG", category: "Core" },
  { name: "Mathematics", code: "MTH", category: "Core" },
  { name: "Basic Science & Technology", code: "BST", category: "Science" },
  { name: "National Values (Civic & Social)", code: "NVE", category: "Core" },
  { name: "Quantitative Reasoning", code: "QTR", category: "Core" },
  { name: "Verbal Reasoning", code: "VBR", category: "Languages" },
  { name: "Cultural & Creative Arts", code: "CCA", category: "Arts" },
  { name: "Religious Studies", code: "REL", category: "Arts" },
  { name: "Computer Studies / ICT", code: "ICT", category: "Science" },
  { name: "Handwriting & Phonics", code: "PHX", category: "Languages" },
]);

export const NIGERIAN_SECONDARY_SUBJECTS = Object.freeze([
  { name: "English Language", code: "ENG", category: "Core" },
  { name: "Mathematics", code: "MTH", category: "Core" },
  { name: "Civic Education", code: "CIV", category: "Core" },
  { name: "Biology", code: "BIO", category: "Science" },
  { name: "Physics", code: "PHY", category: "Science" },
  { name: "Chemistry", code: "CHM", category: "Science" },
  { name: "Basic Science", code: "BSC", category: "Science" },
  { name: "Basic Technology", code: "BTC", category: "Vocational" },
  { name: "Agricultural Science", code: "AGR", category: "Science" },
  { name: "Economics", code: "ECO", category: "Commercial" },
  { name: "Financial Accounting", code: "ACC", category: "Commercial" },
  { name: "Commerce", code: "COM", category: "Commercial" },
  { name: "Business Studies", code: "BUS", category: "Commercial" },
  { name: "Literature in English", code: "LIT", category: "Arts" },
  { name: "Government", code: "GOV", category: "Arts" },
  { name: "Geography", code: "GEO", category: "Science" },
  { name: "Computer Studies / Data Processing", code: "ICT", category: "Science" },
  { name: "French", code: "FRN", category: "Languages" },
]);

export const HOMEWORK_STATUSES = Object.freeze([
  "pending",
  "submitted",
  "missing",
  "excused",
]);

export function parseTimeToMinutes(raw) {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(raw || "").trim());
  if (!match) return NaN;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return NaN;
  return h * 60 + m;
}

export function timesOverlap(startA, endA, startB, endB) {
  const a1 = parseTimeToMinutes(startA);
  const a2 = parseTimeToMinutes(endA);
  const b1 = parseTimeToMinutes(startB);
  const b2 = parseTimeToMinutes(endB);
  if (![a1, a2, b1, b2].every(Number.isFinite)) return false;
  return a1 < b2 && b1 < a2;
}

/**
 * Checks a candidate timetable period against all school periods to detect:
 * 1. Invalid time range (end <= start)
 * 2. Same-class time overlap on the same weekday
 * 3. Same-teacher double-booking across different classes on the same weekday
 */
export function detectTimetableConflicts({
  existingPeriods = [],
  candidate = {},
  ignoreId = null,
} = {}) {
  const startMin = parseTimeToMinutes(candidate.start_time ?? candidate.startTime);
  const endMin = parseTimeToMinutes(candidate.end_time ?? candidate.endTime);
  if (!Number.isFinite(startMin) || !Number.isFinite(endMin)) {
    return { ok: false, conflicts: [{ type: "invalid_time", message: "Choose valid start and end times (HH:MM)." }] };
  }
  if (endMin <= startMin) {
    return { ok: false, conflicts: [{ type: "invalid_range", message: "End time must be later than start time." }] };
  }

  const day = String(candidate.day_of_week ?? candidate.dayOfWeek ?? "").trim();
  const classId = String(candidate.class_id ?? candidate.classId ?? "").trim();
  const teacherId = String(candidate.teacher_id ?? candidate.teacherId ?? "").trim();
  const teacherName = String(candidate.teacher_name ?? candidate.teacherName ?? "").trim().toLowerCase();

  const conflicts = [];
  for (const period of Array.isArray(existingPeriods) ? existingPeriods : []) {
    if (!period || (ignoreId && period.id === ignoreId)) continue;
    if (String(period.day_of_week || "").trim() !== day) continue;
    if (!timesOverlap(candidate.start_time ?? candidate.startTime, candidate.end_time ?? candidate.endTime, period.start_time, period.end_time)) {
      continue;
    }
    if (classId && period.class_id === classId) {
      conflicts.push({
        type: "class_overlap",
        periodId: period.id,
        message: `Class time overlap on ${day} (${period.start_time}–${period.end_time}: ${period.subject}).`,
      });
      continue;
    }
    const pTeacherId = String(period.teacher_id || "").trim();
    const pTeacherName = String(period.teacher_name || "").trim().toLowerCase();
    const sameTeacherById = teacherId && pTeacherId && teacherId === pTeacherId;
    const sameTeacherByName = !teacherId && teacherName && pTeacherName && teacherName === pTeacherName;
    if (sameTeacherById || sameTeacherByName) {
      conflicts.push({
        type: "teacher_overlap",
        periodId: period.id,
        message: `Teacher double-booked on ${day} (${period.start_time}–${period.end_time}: ${period.subject} in another class).`,
      });
    }
  }

  return { ok: conflicts.length === 0, conflicts };
}

export function normalizeHomeworkStatus(raw) {
  const s = String(raw || "").trim().toLowerCase();
  return HOMEWORK_STATUSES.includes(s) ? s : "pending";
}

export function isHomeworkOverdue(dueDate, todayIso = new Date().toISOString().slice(0, 10)) {
  const d = String(dueDate || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  return d < todayIso;
}

export function computeHomeworkProgress(submissions = [], totalStudents = 0) {
  const counts = { submitted: 0, missing: 0, excused: 0, pending: 0 };
  for (const row of Array.isArray(submissions) ? submissions : []) {
    const st = normalizeHomeworkStatus(row?.status);
    counts[st] = (counts[st] || 0) + 1;
  }
  const tracked = counts.submitted + counts.missing + counts.excused + counts.pending;
  const total = Math.max(Number(totalStudents) || 0, tracked);
  const unmarked = Math.max(0, total - tracked);
  counts.pending += unmarked;
  const pct = total > 0 ? Math.round((counts.submitted / total) * 100) : 0;
  return { ...counts, total, completionPct: pct };
}

function escapeHtml(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

export function buildPrintableTimetableHtml({
  title = "Weekly Timetable",
  subtitle = "",
  schoolName = "SchoolFlow",
  schoolLogoUrl = "",
  periods = [],
  classNameById = null,
} = {}) {
  const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"];
  const safeLogo = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(String(schoolLogoUrl || ""))
    ? `<img src="${schoolLogoUrl}" alt="" style="width:42px;height:42px;object-fit:contain;border-radius:8px;border:1px solid #e2e8f0;padding:3px">`
    : "";

  const colsHtml = days
    .map((day) => {
      const items = (Array.isArray(periods) ? periods : [])
        .filter((p) => p.day_of_week === day)
        .sort((a, b) => String(a.start_time || "").localeCompare(String(b.start_time || "")));
      const slots = items.length
        ? items
            .map((it) => {
              const clsTag = classNameById && it.class_id && classNameById.get(it.class_id)
                ? `<div class="meta">${escapeHtml(classNameById.get(it.class_id))}</div>`
                : "";
              const roomTag = it.room ? ` · Room ${escapeHtml(it.room)}` : "";
              return `<div class="slot"><div class="time">${escapeHtml(it.start_time)} – ${escapeHtml(it.end_time)}</div><div class="subj">${escapeHtml(it.subject)}</div>${clsTag}<div class="meta">${escapeHtml(it.teacher_name || "")}${roomTag}</div></div>`;
            })
            .join("")
        : `<div class="empty">No periods</div>`;
      return `<div class="col"><h3>${escapeHtml(day)}</h3>${slots}</div>`;
    })
    .join("");

  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
    @page{size:A4 landscape;margin:12mm}
    body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0f172a;margin:0;padding:16px}
    .hdr{display:flex;align-items:center;gap:14px;border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:14px}
    .hdr h1{font-size:18px;margin:0}
    .hdr p{margin:3px 0 0;font-size:12px;color:#475569}
    .grid{display:grid;grid-template-columns:repeat(5,1fr);gap:10px}
    .col{border:1px solid #cbd5e1;border-radius:8px;padding:8px;background:#f8fafc}
    .col h3{margin:0 0 8px;font-size:13px;border-bottom:1px solid #e2e8f0;padding-bottom:5px;text-transform:uppercase;letter-spacing:.04em}
    .slot{background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:7px;margin-bottom:6px;page-break-inside:avoid}
    .time{font-size:11px;font-weight:700;color:#1d4ed8;font-variant-numeric:tabular-nums}
    .subj{font-size:12.5px;font-weight:700;margin-top:2px}
    .meta{font-size:11px;color:#475569;margin-top:2px}
    .empty{font-size:11.5px;color:#94a3b8;padding:8px 0}
    .foot{margin-top:12px;font-size:11px;color:#64748b;display:flex;justify-content:space-between}
  </style></head><body>
    <div class="hdr">${safeLogo}<div><h1>${escapeHtml(schoolName)} — ${escapeHtml(title)}</h1>${subtitle ? `<p>${escapeHtml(subtitle)}</p>` : ""}</div></div>
    <div class="grid">${colsHtml}</div>
    <div class="foot"><span>Generated by SchoolFlow</span><span>Printed ${escapeHtml(new Date().toLocaleDateString())}</span></div>
  </body></html>`;
}
