// SchoolFlow Report Card & Academic Performance Utilities
// Supports custom school grading scales, CA + Exam breakdown, multi-term history analytics,
// teacher & principal comments, publish state, and clean printable report cards.

import { gradeForPercentage, normalizeGradingScale } from "./grading-scales.js";

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
  );
}

const TERM_INDEX = {
  "first term": 1,
  "second term": 2,
  "third term": 3,
};

function sortKeyForTerm(academicYear, term) {
  const yr = Number(String(academicYear || "").match(/\d{4}/)?.[0] || 0);
  const t = TERM_INDEX[String(term || "").trim().toLowerCase()] || 9;
  return yr * 10 + t;
}

/**
 * Groups student results across all terms into a chronological academic history timeline
 * using the school's configured grading scale.
 */
export function buildMultiTermAcademicHistory(results = [], gradingScale = null) {
  const normScale = normalizeGradingScale(gradingScale);
  const byTerm = new Map();

  for (const r of Array.isArray(results) ? results : []) {
    if (!r) continue;
    const ay = String(r.academic_year || "Session").trim();
    const term = String(r.term || "Term").trim();
    const key = `${ay}::${term}`;
    if (!byTerm.has(key)) {
      byTerm.set(key, {
        key,
        academicYear: ay,
        term,
        sortOrder: sortKeyForTerm(ay, term),
        records: [],
        pctSum: 0,
      });
    }
    const pct = Number(r.percentage);
    const safePct = Number.isFinite(pct) ? pct : 0;
    const computedGrade = gradeForPercentage(safePct, normScale.bands);
    const bucket = byTerm.get(key);
    bucket.records.push({
      ...r,
      percentage: safePct,
      computedGrade,
    });
    bucket.pctSum += safePct;
  }

  return [...byTerm.values()]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((b) => {
      const avgPct = b.records.length ? Math.round((b.pctSum / b.records.length) * 10) / 10 : 0;
      const overallGrade = gradeForPercentage(avgPct, normScale.bands);
      const lowestBand = normScale.bands[normScale.bands.length - 1]?.grade || "F";
      const passCount = b.records.filter((r) => r.computedGrade !== lowestBand).length;
      return {
        ...b,
        subjectCount: b.records.length,
        avgPct,
        overallGrade,
        passCount,
      };
    });
}

/**
 * Renders a compact, accessible multi-term academic average trend bar chart.
 */
export function renderAcademicHistoryTrendHtml(termHistory = []) {
  if (!termHistory.length) {
    return `<p class="muted" style="margin:6px 0 0">Multi-term performance history will appear as term results are published.</p>`;
  }
  return `
    <div class="sf-rc-history-grid" role="list" aria-label="Multi-term academic performance history">
      ${termHistory
        .map((t, idx) => {
          const prev = idx > 0 ? termHistory[idx - 1] : null;
          const delta = prev ? Math.round((t.avgPct - prev.avgPct) * 10) / 10 : null;
          const deltaText =
            delta === null
              ? ""
              : delta > 0
                ? `<span class="sf-rc-delta is-up">+${delta.toFixed(1)}%</span>`
                : delta < 0
                  ? `<span class="sf-rc-delta is-down">${delta.toFixed(1)}%</span>`
                  : `<span class="sf-rc-delta is-flat">0.0%</span>`;
          return `
            <div class="sf-rc-history-item" role="listitem">
              <div class="sf-rc-history-head">
                <strong>${esc(t.term)} · ${esc(t.academicYear)}</strong>
                <span class="sf-num"><strong>${t.avgPct.toFixed(1)}%</strong> (${esc(t.overallGrade)}) ${deltaText}</span>
              </div>
              <div class="sf-rc-history-bar-track" aria-hidden="true">
                <div class="sf-rc-history-bar-fill" style="width:${Math.max(4, Math.min(100, t.avgPct))}%"></div>
              </div>
              <div class="sf-rc-history-meta">
                <span>${t.subjectCount} ${t.subjectCount === 1 ? "subject" : "subjects"}</span>
                <span>${t.passCount}/${t.subjectCount} passed</span>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

/**
 * Generates a clean, self-contained printable HTML document for an official Student Report Card.
 */
export function buildPrintableReportCardHtml({
  schoolName = "School",
  schoolAddress = "",
  studentName = "Student",
  studentCode = "",
  className = "",
  academicYear = "",
  term = "",
  records = [],
  gradingScale = null,
  reportCard = null,
  attendanceSummary = null,
} = {}) {
  const normScale = normalizeGradingScale(gradingScale);
  const safeRecords = Array.isArray(records) ? records : [];
  const totalPct = safeRecords.reduce((s, r) => s + (Number(r.percentage) || 0), 0);
  const avgPct = safeRecords.length ? Math.round((totalPct / safeRecords.length) * 10) / 10 : 0;
  const overallGrade = safeRecords.length ? gradeForPercentage(avgPct, normScale.bands) : "—";

  const rowsHtml = safeRecords
    .map((r) => {
      const pct = Number(r.percentage) || 0;
      const grade = gradeForPercentage(pct, normScale.bands);
      const band = normScale.bands.find((b) => b.grade === grade);
      return `
        <tr>
          <td>${esc(r.subject || "Subject")}</td>
          <td class="num">${esc(r.ca_score ?? 0)} / ${esc(r.ca_max ?? 40)}</td>
          <td class="num">${esc(r.exam_score ?? 0)} / ${esc(r.exam_max ?? 60)}</td>
          <td class="num"><strong>${esc(r.total_score ?? 0)}</strong> / ${esc(r.total_max ?? 100)}</td>
          <td class="num">${pct.toFixed(1)}%</td>
          <td class="center"><strong>${esc(grade)}</strong></td>
          <td>${esc(r.remarks || band?.remark || "")}</td>
        </tr>
      `;
    })
    .join("");

  const scaleKeyText = normScale.bands.map((b) => `${b.grade}: ${b.minPct}%+ (${b.remark})`).join(" · ");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Report Card — ${esc(studentName)} (${esc(term)} ${esc(academicYear)})</title>
<style>
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 24px; line-height: 1.45; }
  .sheet { max-width: 860px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; padding: 24px; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 14px; margin-bottom: 16px; }
  .head h1 { margin: 0; font-size: 20px; }
  .head p { margin: 4px 0 0; color: #475569; font-size: 13px; }
  .meta-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; background: #f8fafc; padding: 12px; border-radius: 8px; font-size: 13px; }
  .meta-grid span { display: block; color: #64748b; font-size: 11px; text-transform: uppercase; letter-spacing: .04em; }
  table { width: 100%; border-collapse: collapse; margin: 14px 0; font-size: 13px; }
  th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .center { text-align: center; }
  .remarks { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 16px; }
  .remark-box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 12px; font-size: 13px; min-height: 70px; }
  .remark-box h4 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; color: #475569; }
  .scale-key { margin-top: 14px; font-size: 11px; color: #475569; border-top: 1px dashed #cbd5e1; padding-top: 10px; }
  @media print { body { margin: 0; } .sheet { border: none; padding: 0; } }
</style>
</head>
<body>
  <div class="sheet">
    <div class="head">
      <div>
        <h1>${esc(schoolName)}</h1>
        ${schoolAddress ? `<p>${esc(schoolAddress)}</p>` : ""}
        <p><strong>Official Academic Report Card</strong></p>
      </div>
      <div style="text-align:right;font-size:13px">
        <div><strong>${esc(term)}</strong></div>
        <div>${esc(academicYear)}</div>
        ${reportCard?.next_term_begins ? `<div>Next term: <strong>${esc(reportCard.next_term_begins)}</strong></div>` : ""}
      </div>
    </div>

    <div class="meta-grid">
      <div><span>Student Name</span><strong>${esc(studentName)}</strong></div>
      <div><span>Admission / ID</span><strong>${esc(studentCode || "—")}</strong></div>
      <div><span>Class</span><strong>${esc(className || "—")}</strong></div>
      <div><span>Subjects Graded</span><strong>${safeRecords.length}</strong></div>
      <div><span>Term Average</span><strong>${avgPct.toFixed(1)}%</strong></div>
      <div><span>Overall Grade</span><strong>${esc(overallGrade)}</strong></div>
      ${
        attendanceSummary
          ? `<div><span>Attendance</span><strong>${esc(attendanceSummary)}</strong></div>`
          : ""
      }
      ${
        reportCard?.conduct_rating
          ? `<div><span>Conduct</span><strong>${esc(reportCard.conduct_rating)}</strong></div>`
          : ""
      }
    </div>

    <table>
      <thead>
        <tr>
          <th>Subject</th>
          <th class="num">CA</th>
          <th class="num">Exam</th>
          <th class="num">Total</th>
          <th class="num">%</th>
          <th class="center">Grade</th>
          <th>Remark</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml || `<tr><td colspan="7" class="center">No subject results recorded for this term.</td></tr>`}
      </tbody>
    </table>

    <div class="remarks">
      <div class="remark-box">
        <h4>Class Teacher's Comment</h4>
        <div>${esc(reportCard?.teacher_comment || "No teacher remark recorded yet.")}</div>
      </div>
      <div class="remark-box">
        <h4>Principal's / Head Teacher's Comment</h4>
        <div>${esc(reportCard?.principal_comment || "No principal remark recorded yet.")}</div>
      </div>
    </div>

    <div class="scale-key">
      <strong>Grading Scale (${esc(normScale.scaleName)}):</strong> ${esc(scaleKeyText)}
    </div>
  </div>
</body>
</html>`;
}
