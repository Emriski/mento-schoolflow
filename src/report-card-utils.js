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

function isSafeLogoUrl(url) {
  const s = String(url || "").trim();
  if (!s) return false;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[a-z0-9+/=]+$/i.test(s)) return true;
  try {
    const parsed = new URL(s);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function formatOrdinalRank(n) {
  const num = Math.floor(Number(n));
  if (!Number.isFinite(num) || num <= 0) return "—";
  const mod100 = num % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
  const suffix = ["th", "st", "nd", "rd"][num % 10] || "th";
  return `${num}${suffix}`;
}

/**
 * Computes tie-aware standard competition class rankings (e.g. 1st, 1st, 3rd)
 * along with class average, highest, and lowest averages.
 */
export function computeClassRankings(studentSummaries = []) {
  const valid = (Array.isArray(studentSummaries) ? studentSummaries : [])
    .filter((s) => s && s.studentId)
    .map((s) => {
      const avg = Number(s.averagePct);
      const roundedAvg = Number.isFinite(avg) ? Math.round(avg * 10) / 10 : 0;
      return {
        ...s,
        studentId: String(s.studentId),
        averagePct: roundedAvg,
      };
    })
    .sort((a, b) => {
      if (b.averagePct !== a.averagePct) return b.averagePct - a.averagePct;
      return String(a.studentName || "").localeCompare(String(b.studentName || ""));
    });

  const totalStudents = valid.length;
  const byStudentId = new Map();
  let lastAvg = null;
  let lastRank = 0;

  const ranked = valid.map((item, idx) => {
    const position = lastAvg !== null && item.averagePct === lastAvg ? lastRank : idx + 1;
    lastAvg = item.averagePct;
    lastRank = position;
    const entry = {
      ...item,
      position,
      positionText: `${formatOrdinalRank(position)} of ${totalStudents}`,
    };
    byStudentId.set(entry.studentId, entry);
    return entry;
  });

  const classAverage = totalStudents
    ? Math.round((ranked.reduce((sum, x) => sum + x.averagePct, 0) / totalStudents) * 10) / 10
    : 0;
  const highestAverage = totalStudents ? ranked[0].averagePct : 0;
  const lowestAverage = totalStudents ? ranked[totalStudents - 1].averagePct : 0;

  return {
    ranked,
    byStudentId,
    classAverage,
    highestAverage,
    lowestAverage,
    totalStudents,
  };
}

function buildReportCardBodyMarkup({
  schoolName = "School",
  schoolAddress = "",
  schoolLogoUrl = "",
  studentName = "Student",
  studentCode = "",
  className = "",
  academicYear = "",
  term = "",
  records = [],
  gradingScale = null,
  reportCard = null,
  attendanceSummary = null,
  classPositionText = "",
  classAveragePct = null,
  signatureLeftLabel = "Class Teacher's Signature",
  signatureRightLabel = "Principal / Head Teacher's Signature",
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
  const logoHtml = isSafeLogoUrl(schoolLogoUrl)
    ? `<img class="logo" src="${esc(schoolLogoUrl)}" alt="School crest" />`
    : "";

  return `
  <div class="sheet">
    <div class="head">
      <div class="head-brand">
        ${logoHtml}
        <div>
          <h1>${esc(schoolName)}</h1>
          ${schoolAddress ? `<p>${esc(schoolAddress)}</p>` : ""}
          <p><strong>Official Academic Report Card</strong></p>
        </div>
      </div>
      <div class="head-term">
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
        classPositionText
          ? `<div><span>Class Position</span><strong>${esc(classPositionText)}</strong></div>`
          : ""
      }
      ${
        Number.isFinite(Number(classAveragePct)) && classAveragePct !== null
          ? `<div><span>Class Average</span><strong>${Number(classAveragePct).toFixed(1)}%</strong></div>`
          : ""
      }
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

    <div class="sigs">
      <div class="sig-line">${esc(signatureLeftLabel)}</div>
      <div class="sig-line">${esc(signatureRightLabel)}</div>
    </div>

    <div class="scale-key">
      <strong>Grading Scale (${esc(normScale.scaleName)}):</strong> ${esc(scaleKeyText)}
    </div>
  </div>`;
}

const PRINT_REPORT_CARD_BASE_CSS = `
  @page { size: A4 portrait; margin: 11mm; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 20px; line-height: 1.4; }
  .sheet { max-width: 860px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; padding: 20px 22px; background: #fff; }
  .head { display: flex; justify-content: space-between; align-items: flex-start; gap: 14px; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 14px; }
  .head-brand { display: flex; align-items: center; gap: 12px; }
  .logo { width: 52px; height: 52px; object-fit: contain; border-radius: 6px; }
  .head h1 { margin: 0; font-size: 19px; line-height: 1.2; }
  .head p { margin: 3px 0 0; color: #475569; font-size: 12.5px; }
  .head-term { text-align: right; font-size: 12.5px; white-space: nowrap; }
  .meta-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px 12px; margin-bottom: 12px; background: #f8fafc; padding: 10px 12px; border-radius: 8px; font-size: 12.5px; }
  .meta-grid span { display: block; color: #64748b; font-size: 10.5px; text-transform: uppercase; letter-spacing: .04em; }
  table { width: 100%; border-collapse: collapse; margin: 10px 0 12px; font-size: 12px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .center { text-align: center; }
  .remarks { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 12px; break-inside: avoid; page-break-inside: avoid; }
  .remark-box { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; font-size: 12.5px; min-height: 58px; }
  .remark-box h4 { margin: 0 0 5px; font-size: 11px; text-transform: uppercase; color: #475569; }
  .sigs { display: grid; grid-template-columns: 1fr 1fr; gap: 36px; margin-top: 28px; font-size: 11.5px; color: #334155; break-inside: avoid; page-break-inside: avoid; }
  .sig-line { border-top: 1px solid #64748b; padding-top: 5px; }
  .scale-key { margin-top: 12px; font-size: 10.5px; color: #475569; border-top: 1px dashed #cbd5e1; padding-top: 8px; }
  .pack-page { margin-bottom: 24px; }
  .cover-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin-bottom: 14px; }
  .cover-kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; font-size: 11.5px; color: #475569; }
  .cover-kpi strong { display: block; font-size: 17px; color: #0f172a; margin-top: 2px; font-variant-numeric: tabular-nums; }
  @media print {
    body { margin: 0; }
    .sheet { border: none; padding: 0; max-width: none; }
    .pack-page { margin-bottom: 0; page-break-after: always; break-after: page; }
    .pack-page:last-child { page-break-after: auto; break-after: auto; }
  }
`;

/**
 * Generates a clean, self-contained printable HTML document for an official Student Report Card.
 */
export function buildPrintableReportCardHtml(options = {}) {
  const { studentName = "Student", academicYear = "", term = "" } = options;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Report Card — ${esc(studentName)} (${esc(term)} ${esc(academicYear)})</title>
<style>${PRINT_REPORT_CARD_BASE_CSS}</style>
</head>
<body>
${buildReportCardBodyMarkup(options)}
</body>
</html>`;
}

/**
 * Generates a self-contained A4 print pack containing an optional Class Summary Cover Sheet
 * followed by one page-broken report card per student, with tie-aware class positions.
 */
export function buildBulkPrintableReportCardsHtml({
  schoolName = "School",
  schoolAddress = "",
  schoolLogoUrl = "",
  className = "Class",
  academicYear = "",
  term = "",
  studentsData = [],
  gradingScale = null,
  includeCoverSheet = true,
  sortBy = "rank",
  compactPrint = true,
} = {}) {
  const normScale = normalizeGradingScale(gradingScale);
  const lowestBand = normScale.bands[normScale.bands.length - 1]?.grade || "F";
  const safeList = Array.isArray(studentsData) ? studentsData : [];

  const summaries = safeList.map((item, idx) => {
    const recs = Array.isArray(item?.records) ? item.records : [];
    const avg = recs.length
      ? Math.round((recs.reduce((s, r) => s + (Number(r.percentage) || 0), 0) / recs.length) * 10) / 10
      : 0;
    const overallGrade = recs.length ? gradeForPercentage(avg, normScale.bands) : "—";
    return {
      studentId: String(item?.studentId || item?.student?.id || `row-${idx}`),
      studentName: String(item?.studentName || item?.student?.full_name || "Student"),
      studentCode: String(item?.studentCode || item?.student?.student_code || ""),
      records: recs,
      reportCard: item?.reportCard || null,
      attendanceSummary: item?.attendanceSummary || null,
      averagePct: avg,
      overallGrade,
      passed: recs.length > 0 && overallGrade !== lowestBand,
    };
  });

  const rankings = computeClassRankings(summaries);
  const ordered =
    sortBy === "name"
      ? [...rankings.ranked].sort((a, b) => a.studentName.localeCompare(b.studentName))
      : rankings.ranked;

  const passCount = rankings.ranked.filter((s) => s.passed).length;
  const passRate = rankings.totalStudents
    ? Math.round((passCount / rankings.totalStudents) * 100)
    : 0;

  const coverHtml = includeCoverSheet
    ? `
  <div class="pack-page">
    <div class="sheet">
      <div class="head">
        <div class="head-brand">
          ${isSafeLogoUrl(schoolLogoUrl) ? `<img class="logo" src="${esc(schoolLogoUrl)}" alt="School crest" />` : ""}
          <div>
            <h1>${esc(schoolName)}</h1>
            ${schoolAddress ? `<p>${esc(schoolAddress)}</p>` : ""}
            <p><strong>Class Report Card Print Pack — ${esc(className)}</strong></p>
          </div>
        </div>
        <div class="head-term">
          <div><strong>${esc(term)}</strong></div>
          <div>${esc(academicYear)}</div>
          <div>${rankings.totalStudents} ${rankings.totalStudents === 1 ? "student" : "students"}</div>
        </div>
      </div>

      <div class="cover-kpis">
        <div class="cover-kpi">Students<strong>${rankings.totalStudents}</strong></div>
        <div class="cover-kpi">Class Average<strong>${rankings.classAverage.toFixed(1)}%</strong></div>
        <div class="cover-kpi">Highest Avg<strong>${rankings.highestAverage.toFixed(1)}%</strong></div>
        <div class="cover-kpi">Pass Rate<strong>${passRate}% (${passCount}/${rankings.totalStudents})</strong></div>
      </div>

      <table>
        <thead>
          <tr>
            <th>Pos</th>
            <th>Student Name</th>
            <th>ID</th>
            <th class="num">Subjects</th>
            <th class="num">Avg %</th>
            <th class="center">Grade</th>
            <th>Conduct</th>
          </tr>
        </thead>
        <tbody>
          ${ordered
            .map(
              (s) => `
            <tr>
              <td><strong>${esc(formatOrdinalRank(s.position))}</strong></td>
              <td>${esc(s.studentName)}</td>
              <td>${esc(s.studentCode || "—")}</td>
              <td class="num">${s.records.length}</td>
              <td class="num"><strong>${s.averagePct.toFixed(1)}%</strong></td>
              <td class="center"><strong>${esc(s.overallGrade)}</strong></td>
              <td>${esc(s.reportCard?.conduct_rating || "—")}</td>
            </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>
  </div>`
    : "";

  const cardsHtml = ordered
    .map(
      (s) => `
  <div class="pack-page">
    ${buildReportCardBodyMarkup({
      schoolName,
      schoolAddress,
      schoolLogoUrl,
      studentName: s.studentName,
      studentCode: s.studentCode,
      className,
      academicYear,
      term,
      records: s.records,
      gradingScale: normScale,
      reportCard: s.reportCard,
      attendanceSummary: s.attendanceSummary,
      classPositionText: s.positionText,
      classAveragePct: rankings.classAverage,
    })}
  </div>`
    )
    .join("");

  const compactCss = compactPrint
    ? `@media print { @page { size: A4 portrait; margin: 9mm; } table { font-size: 11px; margin: 8px 0; } th, td { padding: 4px 7px; } .meta-grid { padding: 8px 10px; margin-bottom: 8px; } .remark-box { padding: 8px 10px; min-height: 46px; font-size: 11.5px; } .sigs { margin-top: 20px; } }`
    : "";

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${esc(className)} Report Cards — ${esc(term)} ${esc(academicYear)} (${rankings.totalStudents} students)</title>
<style>${PRINT_REPORT_CARD_BASE_CSS}${compactCss}</style>
</head>
<body>
${coverHtml}
${cardsHtml}
</body>
</html>`;
}

