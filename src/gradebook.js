/**
 * SchoolFlow Detailed Student Grade Book
 * Computes term-by-term GPAs (5.0 Nigerian & 4.0 International scales),
 * cumulative session GPA (CGPA), letter grade distribution charts, and
 * expandable per-student subject breakdowns from real student_results records.
 */

import { gradeForPercentage, normalizeGradingScale } from "./grading-scales.js";

const TERMS = ["First Term", "Second Term", "Third Term"];
const TERM_SHORT = {
  "First Term": "Term 1",
  "Second Term": "Term 2",
  "Third Term": "Term 3",
};

const GRADE_ORDER = ["A", "B", "C", "D", "E", "F"];

const BAND_PALETTE = [
  { color: "#16a34a", soft: "#dcfce7", text: "#166534" },
  { color: "#2563eb", soft: "#dbeafe", text: "#1e40af" },
  { color: "#0284c7", soft: "#e0f2fe", text: "#075985" },
  { color: "#0891b2", soft: "#cffafe", text: "#155e75" },
  { color: "#0d9488", soft: "#ccfbf1", text: "#115e59" },
  { color: "#d97706", soft: "#fef3c7", text: "#92400e" },
  { color: "#ea580c", soft: "#ffedd5", text: "#9a3412" },
  { color: "#e11d48", soft: "#ffe4e6", text: "#9f1239" },
  { color: "#dc2626", soft: "#fee2e2", text: "#991b1b" },
];

const GRADE_META = {
  A: { label: "A · Distinction", range: "70–100%", color: "#16a34a", soft: "#dcfce7", text: "#166534", gp5: 5.0, gp4: 4.0 },
  B: { label: "B · Very Good", range: "60–69%", color: "#2563eb", soft: "#dbeafe", text: "#1e40af", gp5: 4.0, gp4: 3.0 },
  C: { label: "C · Credit", range: "50–59%", color: "#0891b2", soft: "#cffafe", text: "#155e75", gp5: 3.0, gp4: 2.0 },
  D: { label: "D · Fair", range: "45–49%", color: "#d97706", soft: "#fef3c7", text: "#92400e", gp5: 2.0, gp4: 1.5 },
  E: { label: "E · Pass", range: "40–44%", color: "#ea580c", soft: "#ffedd5", text: "#9a3412", gp5: 1.0, gp4: 1.0 },
  F: { label: "F · Needs Support", range: "0–39%", color: "#dc2626", soft: "#fee2e2", text: "#991b1b", gp5: 0.0, gp4: 0.0 },
};

function buildScaleDescriptor(gradingScale) {
  const norm = normalizeGradingScale(gradingScale);
  const bands = norm.bands || [];
  const order = bands.map((b) => b.grade);
  const metaMap = {};
  const lastIdx = Math.max(1, bands.length - 1);
  bands.forEach((b, idx) => {
    const upper = idx === 0 ? 100 : Math.max(b.minPct, Math.floor(bands[idx - 1].minPct - 1));
    const paletteIdx =
      idx === lastIdx
        ? BAND_PALETTE.length - 1
        : Math.min(BAND_PALETTE.length - 2, Math.round((idx / Math.max(1, lastIdx - 1)) * (BAND_PALETTE.length - 2)));
    const pal = BAND_PALETTE[paletteIdx] || BAND_PALETTE[0];
    const ratio = idx === lastIdx ? 0 : (lastIdx - idx) / lastIdx;
    metaMap[b.grade] = {
      label: `${b.grade} · ${b.remark || b.grade}`,
      range: `${b.minPct}–${upper}%`,
      color: pal.color,
      soft: pal.soft,
      text: pal.text,
      gp5: Math.round(ratio * 5 * 10) / 10,
      gp4: Math.round(ratio * 4 * 10) / 10,
    };
  });
  return { scaleName: norm.scaleName, bands, order, metaMap, failGrade: order[order.length - 1] || "F" };
}

const SCALE_STORAGE_KEY = "schoolflow:gradebook-gpa-scale";

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function normalizeLetterGrade(rawGrade, percentage, gradingScale = null) {
  if (gradingScale) {
    const desc = buildScaleDescriptor(gradingScale);
    const pct = Number(percentage);
    if (Number.isFinite(pct)) return gradeForPercentage(pct, desc.bands);
    const g = String(rawGrade || "").trim().toUpperCase();
    if (desc.order.includes(g)) return g;
    return desc.failGrade;
  }
  const g = String(rawGrade || "").trim().toUpperCase().charAt(0);
  if (GRADE_ORDER.includes(g)) return g;
  const pct = Number(percentage);
  if (!Number.isFinite(pct)) return "F";
  if (pct >= 70) return "A";
  if (pct >= 60) return "B";
  if (pct >= 50) return "C";
  if (pct >= 45) return "D";
  if (pct >= 40) return "E";
  return "F";
}

export function gradePointsFor(letter, scale = 5, scaleDesc = null) {
  const meta = (scaleDesc?.metaMap && scaleDesc.metaMap[letter]) || GRADE_META[letter] || GRADE_META.F;
  return scale === 4 ? meta.gp4 : meta.gp5;
}

export function standingForGpa(gpa, scale = 5) {
  if (!Number.isFinite(gpa)) return { label: "No grades", tone: "neutral" };
  const ratio = gpa / (scale === 4 ? 4 : 5);
  if (ratio >= 0.88) return { label: "Honours", tone: "honours" };
  if (ratio >= 0.72) return { label: "Strong", tone: "strong" };
  if (ratio >= 0.55) return { label: "Satisfactory", tone: "satisfactory" };
  if (ratio >= 0.4) return { label: "Watchlist", tone: "watch" };
  return { label: "At Risk", tone: "risk" };
}

function emptyDistribution(order = GRADE_ORDER) {
  const counts = {};
  for (const g of order) counts[g] = 0;
  return counts;
}

function formatOrdinal(n) {
  const v = Number(n);
  if (!Number.isFinite(v) || v <= 0) return "—";
  const mod100 = v % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${v}th`;
  const last = v % 10;
  if (last === 1) return `${v}st`;
  if (last === 2) return `${v}nd`;
  if (last === 3) return `${v}rd`;
  return `${v}th`;
}

/**
 * Pure computation engine for the Student Grade Book.
 * Computes term-by-term GPAs, CGPA, deltas, rankings, and grade distributions.
 */
export function computeGradeBookModel({
  yearRecords = [],
  classStudents = [],
  activeTerm = "First Term",
  scale = 5,
  gradingScale = null,
} = {}) {
  const effectiveScale = scale === 4 ? 4 : 5;
  const scaleDesc = buildScaleDescriptor(gradingScale);
  const studentMap = new Map();
  for (const s of classStudents) {
    studentMap.set(s.id, s);
  }

  const byStudent = new Map();
  const ensureStudent = (sid) => {
    if (!byStudent.has(sid)) {
      const st = studentMap.get(sid);
      byStudent.set(sid, {
        studentId: sid,
        fullName: st?.full_name || `Student (${String(sid).slice(0, 8)})`,
        studentCode: st?.student_code || "",
        terms: {
          "First Term": { records: [], pctSum: 0, gpSum: 0, count: 0, gpa: null, avgPct: null, letter: "—" },
          "Second Term": { records: [], pctSum: 0, gpSum: 0, count: 0, gpa: null, avgPct: null, letter: "—" },
          "Third Term": { records: [], pctSum: 0, gpSum: 0, count: 0, gpa: null, avgPct: null, letter: "—" },
        },
        totalSubjects: 0,
        cumulativeGpa: null,
        cumulativeAvgPct: null,
        overallLetter: "—",
        gpaDelta: null,
        rank: 0,
        standing: { label: "No grades", tone: "neutral" },
      });
    }
    return byStudent.get(sid);
  };

  // Distribution trackers: overall + per-term
  const sessionDistribution = emptyDistribution(scaleDesc.order);
  const termDistributions = {
    "First Term": emptyDistribution(scaleDesc.order),
    "Second Term": emptyDistribution(scaleDesc.order),
    "Third Term": emptyDistribution(scaleDesc.order),
  };

  for (const r of yearRecords) {
    if (!r || !r.student_id) continue;
    const termName = TERMS.includes(r.term) ? r.term : "First Term";
    const pct = Number(r.percentage);
    const validPct = Number.isFinite(pct) ? pct : 0;
    const letter = normalizeLetterGrade(r.grade, validPct, gradingScale);
    const gp = gradePointsFor(letter, effectiveScale, scaleDesc);

    const entry = ensureStudent(r.student_id);
    const tBucket = entry.terms[termName];
    tBucket.records.push({
      id: r.id,
      subject: String(r.subject || "Subject").trim(),
      caScore: Number(r.ca_score ?? 0),
      caMax: Number(r.ca_max ?? 20),
      examScore: Number(r.exam_score ?? 0),
      examMax: Number(r.exam_max ?? 80),
      totalScore: Number(r.total_score ?? 0),
      totalMax: Number(r.total_max ?? 100),
      percentage: validPct,
      letter,
      gradePoints: gp,
      remarks: r.remarks || "",
    });
    tBucket.pctSum += validPct;
    tBucket.gpSum += gp;
    tBucket.count += 1;

    sessionDistribution[letter] = (sessionDistribution[letter] || 0) + 1;
    termDistributions[termName][letter] = (termDistributions[termName][letter] || 0) + 1;
  }

  // Finalize per-student term GPAs, CGPA, and trend delta
  const rows = [];
  for (const entry of byStudent.values()) {
    let totalGp = 0;
    let totalPct = 0;
    let totalCount = 0;
    const completedTermGpas = [];

    for (const t of TERMS) {
      const tb = entry.terms[t];
      if (tb.count > 0) {
        tb.records.sort((a, b) => a.subject.localeCompare(b.subject));
        tb.gpa = Math.round((tb.gpSum / tb.count) * 100) / 100;
        tb.avgPct = Math.round((tb.pctSum / tb.count) * 10) / 10;
        tb.letter = normalizeLetterGrade(null, tb.avgPct, gradingScale);
        totalGp += tb.gpSum;
        totalPct += tb.pctSum;
        totalCount += tb.count;
        completedTermGpas.push(tb.gpa);
      }
    }

    entry.totalSubjects = totalCount;
    if (totalCount > 0) {
      entry.cumulativeGpa = Math.round((totalGp / totalCount) * 100) / 100;
      entry.cumulativeAvgPct = Math.round((totalPct / totalCount) * 10) / 10;
      entry.overallLetter = normalizeLetterGrade(null, entry.cumulativeAvgPct, gradingScale);
      entry.standing = standingForGpa(entry.cumulativeGpa, effectiveScale);
      if (completedTermGpas.length >= 2) {
        const last = completedTermGpas[completedTermGpas.length - 1];
        const prev = completedTermGpas[completedTermGpas.length - 2];
        entry.gpaDelta = Math.round((last - prev) * 100) / 100;
      }
      rows.push(entry);
    }
  }

  // Rank students by Cumulative GPA then Cumulative Avg %
  rows.sort(
    (a, b) =>
      (b.cumulativeGpa ?? -1) - (a.cumulativeGpa ?? -1) ||
      (b.cumulativeAvgPct ?? -1) - (a.cumulativeAvgPct ?? -1) ||
      a.fullName.localeCompare(b.fullName)
  );
  let lastKey = null;
  let lastRank = 0;
  rows.forEach((row, idx) => {
    const key = `${(row.cumulativeGpa ?? 0).toFixed(2)}:${(row.cumulativeAvgPct ?? 0).toFixed(1)}`;
    if (lastKey !== null && key === lastKey) {
      row.rank = lastRank;
    } else {
      row.rank = idx + 1;
      lastRank = row.rank;
      lastKey = key;
    }
  });

  // Term-level summary statistics across all students
  const termSummaries = TERMS.map((t) => {
    const withTerm = rows.filter((r) => r.terms[t].count > 0);
    const dist = termDistributions[t];
    const totalGrades = scaleDesc.order.reduce((sum, g) => sum + (dist[g] || 0), 0);
    const avgGpa = withTerm.length
      ? Math.round((withTerm.reduce((s, r) => s + r.terms[t].gpa, 0) / withTerm.length) * 100) / 100
      : null;
    const avgPct = withTerm.length
      ? Math.round((withTerm.reduce((s, r) => s + r.terms[t].avgPct, 0) / withTerm.length) * 10) / 10
      : null;
    const passCount = totalGrades - (dist[scaleDesc.failGrade] || 0);
    const passRate = totalGrades > 0 ? Math.round((passCount / totalGrades) * 1000) / 10 : null;
    return {
      term: t,
      shortLabel: TERM_SHORT[t],
      studentCount: withTerm.length,
      subjectRecords: totalGrades,
      avgGpa,
      avgPct,
      passRate,
      distribution: dist,
    };
  });

  const classCgpa = rows.length
    ? Math.round((rows.reduce((s, r) => s + (r.cumulativeGpa || 0), 0) / rows.length) * 100) / 100
    : null;
  const activeSummary = termSummaries.find((ts) => ts.term === activeTerm) || termSummaries[0];
  const sessionTotalGrades = scaleDesc.order.reduce((sum, g) => sum + (sessionDistribution[g] || 0), 0);
  const honoursCount = rows.filter((r) => r.standing.tone === "honours").length;
  const atRiskCount = rows.filter((r) => r.standing.tone === "risk" || r.standing.tone === "watch").length;

  return {
    scale: effectiveScale,
    scaleDesc,
    activeTerm,
    rows,
    termSummaries,
    activeSummary,
    sessionDistribution,
    sessionTotalGrades,
    classCgpa,
    honoursCount,
    atRiskCount,
  };
}

function renderGradeDistributionChartHtml(distribution, total, selectedGrade = "all", scaleDesc = null) {
  const order = scaleDesc?.order || GRADE_ORDER;
  const metaMap = scaleDesc?.metaMap || GRADE_META;
  const maxCount = Math.max(1, ...order.map((g) => distribution[g] || 0));

  const barsHtml = order.map((g) => {
    const meta = metaMap[g] || GRADE_META.F;
    const count = distribution[g] || 0;
    const sharePct = total > 0 ? Math.round((count / total) * 1000) / 10 : 0;
    const heightPct = count > 0 ? Math.max(8, Math.round((count / maxCount) * 100)) : 2;
    const isSelected = selectedGrade === g;
    return `
      <button
        type="button"
        class="sf-gb-dist-col ${isSelected ? "is-selected" : ""} ${count === 0 ? "is-zero" : ""}"
        data-gb-grade-filter="${esc(g)}"
        title="${esc(meta.label)} (${esc(meta.range)}): ${count} subject ${count === 1 ? "grade" : "grades"} (${sharePct}%)"
        aria-pressed="${isSelected ? "true" : "false"}"
      >
        <span class="sf-gb-dist-count">${count}</span>
        <div class="sf-gb-dist-bar-slot">
          <span class="sf-gb-dist-bar" style="height:${heightPct}%;background:${meta.color}"></span>
        </div>
        <span class="sf-gb-dist-letter" style="background:${meta.soft};color:${meta.text}">${esc(g)}</span>
        <span class="sf-gb-dist-pct">${sharePct}%</span>
      </button>
    `;
  }).join("");

  return `
    <div class="sf-gb-dist-chart" role="group" aria-label="Letter grade distribution chart">
      ${barsHtml}
    </div>
    <div class="sf-gb-dist-legend">
      ${order
        .map(
          (g) =>
            `<span><i style="background:${(metaMap[g] || GRADE_META.F).color}"></i><strong>${esc(g)}</strong> ${esc((metaMap[g] || GRADE_META.F).range)}</span>`
        )
        .join("")}
    </div>
  `;
}

function renderTermGpaComparisonHtml(termSummaries, scale, activeTerm, scaleDesc = null) {
  const order = scaleDesc?.order || GRADE_ORDER;
  const metaMap = scaleDesc?.metaMap || GRADE_META;
  return `
    <div class="sf-gb-term-compare">
      ${termSummaries
        .map((ts) => {
          const hasData = ts.avgGpa !== null;
          const fillPct = hasData ? Math.min(100, Math.round((ts.avgGpa / scale) * 100)) : 0;
          const isCurrent = ts.term === activeTerm;
          const total = ts.subjectRecords;
          const stackedHtml =
            total > 0
              ? order
                  .filter((g) => (ts.distribution[g] || 0) > 0)
                  .map((g) => {
                    const w = ((ts.distribution[g] / total) * 100).toFixed(2);
                    const c = (metaMap[g] || GRADE_META.F).color;
                    return `<span style="width:${w}%;background:${c}" title="${esc(g)}: ${ts.distribution[g]} (${Math.round((ts.distribution[g] / total) * 100)}%)"></span>`;
                  })
                  .join("")
              : "";
          return `
            <div class="sf-gb-term-row ${isCurrent ? "is-active-term" : ""}">
              <div class="sf-gb-term-row-head">
                <div class="sf-gb-term-name">
                  <strong>${esc(ts.term)}</strong>
                  <small>${hasData ? `${ts.studentCount} ${ts.studentCount === 1 ? "student" : "students"} · ${ts.subjectRecords} grades` : "No scores recorded"}</small>
                </div>
                <div class="sf-gb-term-score">
                  <strong>${hasData ? `${ts.avgGpa.toFixed(2)} <small>/ ${scale.toFixed(1)}</small>` : "—"}</strong>
                  <span>${hasData ? `${ts.avgPct.toFixed(1)}% avg · ${ts.passRate}% pass` : "Pending"}</span>
                </div>
              </div>
              <div class="sf-gb-term-bar-track" aria-hidden="true">
                <div class="sf-gb-term-bar-fill" style="width:${fillPct}%"></div>
              </div>
              ${
                total > 0
                  ? `<div class="sf-gb-stacked-mix" title="Letter grade mix for ${esc(ts.term)}">${stackedHtml}</div>`
                  : ""
              }
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}

function renderStudentBreakdownDrawer(row, scale, scaleDesc = null) {
  const metaMap = scaleDesc?.metaMap || GRADE_META;
  const termCards = TERMS.map((t) => {
    const tb = row.terms[t];
    if (!tb.count) {
      return `
        <div class="sf-gb-detail-term is-empty">
          <div class="sf-gb-detail-term-head">
            <strong>${esc(t)}</strong>
            <span class="muted">No records</span>
          </div>
          <p class="muted" style="margin:6px 0 0;font-size:12px">Scores entered for ${esc(t)} will calculate this term's GPA automatically.</p>
        </div>
      `;
    }
    const subjRows = tb.records
      .map((rec) => {
        const meta = metaMap[rec.letter] || GRADE_META.F;
        return `
          <tr>
            <td>${esc(rec.subject)}</td>
            <td class="sf-num">${esc(rec.caScore)}/${esc(rec.caMax)}</td>
            <td class="sf-num">${esc(rec.examScore)}/${esc(rec.examMax)}</td>
            <td class="sf-num"><strong>${esc(rec.totalScore)}</strong>/${esc(rec.totalMax)}</td>
            <td class="sf-num">${rec.percentage.toFixed(1)}%</td>
            <td><span class="sf-gb-grade-chip" style="background:${meta.soft};color:${meta.text}">${esc(rec.letter)}</span></td>
            <td class="sf-num sf-mono">${rec.gradePoints.toFixed(1)}</td>
            <td><button type="button" class="secondary btn-sm sf-gb-edit-btn" data-gb-edit-result="${esc(rec.id)}">Edit</button></td>
          </tr>
        `;
      })
      .join("");
    return `
      <div class="sf-gb-detail-term">
        <div class="sf-gb-detail-term-head">
          <div>
            <strong>${esc(t)}</strong>
            <small class="muted">${tb.count} ${tb.count === 1 ? "subject" : "subjects"} · ${tb.avgPct.toFixed(1)}% average</small>
          </div>
          <div class="sf-gb-detail-term-gpa">
            <span>Term GPA</span>
            <strong>${tb.gpa.toFixed(2)} / ${scale.toFixed(1)}</strong>
          </div>
        </div>
        <div class="report-table-wrap">
          <table class="report-table sf-gb-sub-table">
            <thead>
              <tr>
                <th>Subject</th>
                <th class="sf-num">CA</th>
                <th class="sf-num">Exam</th>
                <th class="sf-num">Total</th>
                <th class="sf-num">%</th>
                <th>Grade</th>
                <th class="sf-num">GP</th>
                <th></th>
              </tr>
            </thead>
            <tbody>${subjRows}</tbody>
          </table>
        </div>
      </div>
    `;
  }).join("");

  return `
    <tr class="sf-gb-detail-row">
      <td colspan="9">
        <div class="sf-gb-detail-panel">
          <div class="sf-gb-detail-top">
            <div>
              <strong>${esc(row.fullName)}</strong>
              <span class="muted">${row.studentCode ? ` · ${esc(row.studentCode)}` : ""} · Term-by-Term Academic Transcript</span>
            </div>
            <div class="sf-gb-detail-summary">
              <span>Cumulative GPA: <strong>${row.cumulativeGpa.toFixed(2)} / ${scale.toFixed(1)}</strong></span>
              <span>Session Avg: <strong>${row.cumulativeAvgPct.toFixed(1)}%</strong></span>
            </div>
          </div>
          <div class="sf-gb-detail-grid">${termCards}</div>
        </div>
      </td>
    </tr>
  `;
}

/**
 * Stateful Grade Book UI controller bound to #studentGradeBookSection.
 */
export function createGradeBookController({
  container,
  onEditResult,
  onFocusScoreEntry,
  onExportCsv,
}) {
  let savedScale = 5;
  try {
    const raw = window.localStorage?.getItem(SCALE_STORAGE_KEY);
    if (raw === "4") savedScale = 4;
  } catch {
    // Ignore storage issues
  }

  const uiState = {
    scale: savedScale,
    chartScope: "active", // "active" | "session"
    search: "",
    gradeFilter: "all",
    sortBy: "cgpa_desc",
    expandedStudentId: null,
  };

  let lastData = {
    className: "",
    academicYear: "",
    activeTerm: "First Term",
    yearRecords: [],
    classStudents: [],
    gradingScale: null,
  };

  function getFilteredRows(model) {
    let list = model.rows.slice();
    const q = uiState.search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (r) =>
          r.fullName.toLowerCase().includes(q) ||
          r.studentCode.toLowerCase().includes(q)
      );
    }
    if (uiState.gradeFilter !== "all") {
      list = list.filter((r) => {
        if (uiState.chartScope === "active") {
          const tb = r.terms[model.activeTerm];
          return tb && tb.count > 0 && tb.letter === uiState.gradeFilter;
        }
        return r.overallLetter === uiState.gradeFilter;
      });
    }
    const activeTerm = model.activeTerm;
    if (uiState.sortBy === "cgpa_asc") {
      list.sort((a, b) => (a.cumulativeGpa ?? 0) - (b.cumulativeGpa ?? 0) || a.fullName.localeCompare(b.fullName));
    } else if (uiState.sortBy === "active_term") {
      list.sort((a, b) => (b.terms[activeTerm]?.gpa ?? -1) - (a.terms[activeTerm]?.gpa ?? -1) || a.fullName.localeCompare(b.fullName));
    } else if (uiState.sortBy === "name_asc") {
      list.sort((a, b) => a.fullName.localeCompare(b.fullName));
    } else {
      list.sort((a, b) => (b.cumulativeGpa ?? -1) - (a.cumulativeGpa ?? -1) || (b.cumulativeAvgPct ?? -1) - (a.cumulativeAvgPct ?? -1));
    }
    return list;
  }

  function render() {
    if (!container) return;
    const model = computeGradeBookModel({
      yearRecords: lastData.yearRecords,
      classStudents: lastData.classStudents,
      activeTerm: lastData.activeTerm,
      scale: uiState.scale,
      gradingScale: lastData.gradingScale,
    });

    const scaleStr = `${model.scale}.0`;
    const activeGpaText =
      model.activeSummary?.avgGpa !== null && model.activeSummary?.avgGpa !== undefined
        ? `${model.activeSummary.avgGpa.toFixed(2)} / ${scaleStr}`
        : "—";
    const classCgpaText = model.classCgpa !== null ? `${model.classCgpa.toFixed(2)} / ${scaleStr}` : "—";

    const activeDist =
      uiState.chartScope === "session"
        ? model.sessionDistribution
        : model.activeSummary?.distribution || emptyDistribution(model.scaleDesc.order);
    const activeDistTotal =
      uiState.chartScope === "session"
        ? model.sessionTotalGrades
        : model.activeSummary?.subjectRecords || 0;

    if (!model.rows.length) {
      container.innerHTML = `
        <div class="sf-gb-header">
          <div>
            <h3>Student grade book &amp; GPA analytics</h3>
            <p class="muted">Track term-by-term GPA, cumulative session standing, and letter grade distributions for ${esc(lastData.className || "your selected class")} (${esc(lastData.academicYear || "current session")}).</p>
          </div>
          <div class="sf-gb-header-controls">
            <div class="sf-seg-control" role="group" aria-label="GPA scale">
              <button type="button" class="sf-seg-btn ${uiState.scale === 5 ? "is-active" : ""}" data-gb-scale="5">5.0 Scale</button>
              <button type="button" class="sf-seg-btn ${uiState.scale === 4 ? "is-active" : ""}" data-gb-scale="4">4.0 Scale</button>
            </div>
          </div>
        </div>
        <div class="sf-gb-empty">
          <strong>No grades recorded for ${esc(lastData.className || "this class")} in ${esc(lastData.academicYear || "this session")} yet</strong>
          <p class="muted">Once you save subject scores below (or import via CSV), each student's First, Second, and Third Term GPAs, cumulative session GPA, and letter grade distribution charts will calculate automatically.</p>
          <button type="button" class="btn-sm" data-gb-jump-entry="1">Enter first subject score</button>
        </div>
      `;
      bindEvents(model);
      return;
    }

    const filteredRows = getFilteredRows(model);

    const tableRowsHtml = filteredRows.length
      ? filteredRows
          .map((r) => {
            const t1 = r.terms["First Term"];
            const t2 = r.terms["Second Term"];
            const t3 = r.terms["Third Term"];
            const isExpanded = uiState.expandedStudentId === r.studentId;
            const letterMeta = model.scaleDesc.metaMap[r.overallLetter] || GRADE_META.F;

            const fmtTermCell = (tb, isCur) => {
              if (!tb.count) return `<td class="sf-num muted ${isCur ? "sf-gb-cur-col" : ""}">—</td>`;
              return `<td class="sf-num ${isCur ? "sf-gb-cur-col" : ""}"><strong>${tb.gpa.toFixed(2)}</strong><br><small class="muted">${tb.avgPct.toFixed(0)}% · ${tb.count}s</small></td>`;
            };

            let deltaHtml = '<span class="muted">—</span>';
            if (r.gpaDelta !== null) {
              if (r.gpaDelta > 0) deltaHtml = `<span class="sf-gb-delta is-up">+${r.gpaDelta.toFixed(2)}</span>`;
              else if (r.gpaDelta < 0) deltaHtml = `<span class="sf-gb-delta is-down">${r.gpaDelta.toFixed(2)}</span>`;
              else deltaHtml = `<span class="sf-gb-delta is-flat">0.00</span>`;
            }

            return `
              <tr class="sf-gb-row ${isExpanded ? "is-expanded" : ""}" data-gb-student="${esc(r.studentId)}">
                <td class="sf-num"><strong>${esc(formatOrdinal(r.rank))}</strong></td>
                <td>
                  <button type="button" class="sf-gb-student-btn" data-gb-toggle-student="${esc(r.studentId)}" aria-expanded="${isExpanded ? "true" : "false"}">
                    <span class="sf-gb-caret" aria-hidden="true">${isExpanded ? "▾" : "▸"}</span>
                    <span>
                      <strong>${esc(r.fullName)}</strong>
                      ${r.studentCode ? `<small class="sf-mono muted">${esc(r.studentCode)}</small>` : ""}
                    </span>
                  </button>
                </td>
                ${fmtTermCell(t1, model.activeTerm === "First Term")}
                ${fmtTermCell(t2, model.activeTerm === "Second Term")}
                ${fmtTermCell(t3, model.activeTerm === "Third Term")}
                <td class="sf-num sf-gb-cgpa-cell">
                  <strong>${r.cumulativeGpa.toFixed(2)}</strong>
                  <small class="muted">/ ${scaleStr}</small>
                </td>
                <td class="sf-num">${deltaHtml}</td>
                <td>
                  <span class="sf-gb-grade-chip" style="background:${letterMeta.soft};color:${letterMeta.text}">${esc(r.overallLetter)}</span>
                  <small class="muted" style="margin-left:4px">${r.cumulativeAvgPct.toFixed(1)}%</small>
                </td>
                <td><span class="sf-gb-standing is-${esc(r.standing.tone)}">${esc(r.standing.label)}</span></td>
              </tr>
              ${isExpanded ? renderStudentBreakdownDrawer(r, model.scale, model.scaleDesc) : ""}
            `;
          })
          .join("")
      : `<tr><td colspan="9" class="muted" style="text-align:center;padding:22px">No students match the current search or letter grade filter.</td></tr>`;

    container.innerHTML = `
      <div class="sf-gb-header">
        <div>
          <h3>Student grade book &amp; GPA analytics</h3>
          <p class="muted">${esc(lastData.className || "Selected class")} · ${esc(lastData.academicYear)} · Click any student row to inspect subject-by-subject scores across all three terms.</p>
        </div>
        <div class="sf-gb-header-controls">
          <div class="sf-seg-control" role="group" aria-label="GPA grading scale">
            <button type="button" class="sf-seg-btn ${uiState.scale === 5 ? "is-active" : ""}" data-gb-scale="5">5.0 Scale</button>
            <button type="button" class="sf-seg-btn ${uiState.scale === 4 ? "is-active" : ""}" data-gb-scale="4">4.0 Scale</button>
          </div>
          <button type="button" class="secondary btn-sm" data-gb-export="1">Export Grade Book CSV</button>
        </div>
      </div>

      <div class="sf-gb-kpi-strip">
        <div class="sf-gb-kpi">
          <span>Session Class CGPA</span>
          <strong>${esc(classCgpaText)}</strong>
          <small>${model.rows.length} graded ${model.rows.length === 1 ? "student" : "students"}</small>
        </div>
        <div class="sf-gb-kpi">
          <span>${esc(model.activeTerm)} Avg GPA</span>
          <strong>${esc(activeGpaText)}</strong>
          <small>${model.activeSummary?.subjectRecords || 0} subject grades</small>
        </div>
        <div class="sf-gb-kpi">
          <span>Honours Standing</span>
          <strong>${model.honoursCount}</strong>
          <small>${Math.round((model.honoursCount / Math.max(1, model.rows.length)) * 100)}% of class</small>
        </div>
        <div class="sf-gb-kpi">
          <span>Needs Support</span>
          <strong>${model.atRiskCount}</strong>
          <small>Watchlist &amp; at-risk students</small>
        </div>
      </div>

      <div class="sf-gb-charts-grid">
        <div class="sf-gb-chart-card">
          <div class="sf-gb-chart-head">
            <div>
              <h4>Letter grade distribution</h4>
              <small class="muted">Click any bar to filter students · ${activeDistTotal} total ${activeDistTotal === 1 ? "grade" : "grades"}</small>
            </div>
            <div class="sf-seg-control" role="group" aria-label="Grade distribution scope">
              <button type="button" class="sf-seg-btn ${uiState.chartScope === "active" ? "is-active" : ""}" data-gb-scope="active">${esc(TERM_SHORT[model.activeTerm] || "Active")}</button>
              <button type="button" class="sf-seg-btn ${uiState.chartScope === "session" ? "is-active" : ""}" data-gb-scope="session">Full Year</button>
            </div>
          </div>
          ${renderGradeDistributionChartHtml(activeDist, activeDistTotal, uiState.gradeFilter, model.scaleDesc)}
        </div>

        <div class="sf-gb-chart-card">
          <div class="sf-gb-chart-head">
            <div>
              <h4>Term-by-term GPA progression</h4>
              <small class="muted">Class GPA &amp; grade band mix across First, Second &amp; Third Term (${esc(model.scaleDesc.scaleName)})</small>
            </div>
          </div>
          ${renderTermGpaComparisonHtml(model.termSummaries, model.scale, model.activeTerm, model.scaleDesc)}
        </div>
      </div>

      <div class="sf-gb-toolbar">
        <div class="sf-gb-search-wrap">
          <label for="gbSearchInput" class="sr-only">Search students in grade book</label>
          <input id="gbSearchInput" type="search" value="${esc(uiState.search)}" placeholder="Search student name or ID…">
        </div>
        <div class="sf-gb-toolbar-right">
          <label class="sf-gb-inline-select">
            <span>Grade</span>
            <select data-gb-grade-select="1">
              <option value="all" ${uiState.gradeFilter === "all" ? "selected" : ""}>All grades</option>
              ${model.scaleDesc.order
                .map((g) => `<option value="${esc(g)}" ${uiState.gradeFilter === g ? "selected" : ""}>Grade ${esc(g)} (${esc((model.scaleDesc.metaMap[g] || GRADE_META.F).range)})</option>`)
                .join("")}
            </select>
          </label>
          <label class="sf-gb-inline-select">
            <span>Sort</span>
            <select data-gb-sort-select="1">
              <option value="cgpa_desc" ${uiState.sortBy === "cgpa_desc" ? "selected" : ""}>Highest CGPA</option>
              <option value="cgpa_asc" ${uiState.sortBy === "cgpa_asc" ? "selected" : ""}>Lowest CGPA</option>
              <option value="active_term" ${uiState.sortBy === "active_term" ? "selected" : ""}>${esc(model.activeTerm)} GPA</option>
              <option value="name_asc" ${uiState.sortBy === "name_asc" ? "selected" : ""}>Student Name (A–Z)</option>
            </select>
          </label>
          ${uiState.gradeFilter !== "all" || uiState.search ? '<button type="button" class="secondary btn-sm" data-gb-clear-filters="1">Clear filters</button>' : ""}
        </div>
      </div>

      <div class="report-table-wrap">
        <table class="report-table sf-gb-table">
          <thead>
            <tr>
              <th class="sf-num">Rank</th>
              <th>Student</th>
              <th class="sf-num ${model.activeTerm === "First Term" ? "sf-gb-cur-col" : ""}">Term 1 GPA</th>
              <th class="sf-num ${model.activeTerm === "Second Term" ? "sf-gb-cur-col" : ""}">Term 2 GPA</th>
              <th class="sf-num ${model.activeTerm === "Third Term" ? "sf-gb-cur-col" : ""}">Term 3 GPA</th>
              <th class="sf-num">CGPA</th>
              <th class="sf-num">Trend</th>
              <th>Avg &amp; Grade</th>
              <th>Standing</th>
            </tr>
          </thead>
          <tbody>
            ${tableRowsHtml}
          </tbody>
        </table>
      </div>
    `;

    bindEvents(model);
  }

  function bindEvents(model) {
    container.querySelectorAll("[data-gb-scale]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = Number(btn.dataset.gbScale) === 4 ? 4 : 5;
        if (next === uiState.scale) return;
        uiState.scale = next;
        try {
          window.localStorage?.setItem(SCALE_STORAGE_KEY, String(next));
        } catch {
          // Ignore
        }
        render();
      });
    });

    container.querySelectorAll("[data-gb-scope]").forEach((btn) => {
      btn.addEventListener("click", () => {
        uiState.chartScope = btn.dataset.gbScope === "session" ? "session" : "active";
        render();
      });
    });

    container.querySelectorAll("[data-gb-grade-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const g = btn.dataset.gbGradeFilter;
        uiState.gradeFilter = uiState.gradeFilter === g ? "all" : g;
        render();
      });
    });

    const searchInput = container.querySelector("#gbSearchInput");
    if (searchInput) {
      searchInput.addEventListener("input", (e) => {
        uiState.search = e.target.value || "";
        const pos = e.target.selectionStart ?? uiState.search.length;
        render();
        const refreshed = container.querySelector("#gbSearchInput");
        if (refreshed) {
          refreshed.focus();
          try {
            refreshed.setSelectionRange(pos, pos);
          } catch {
            // Ignore
          }
        }
      });
    }

    const gradeSel = container.querySelector("[data-gb-grade-select]");
    if (gradeSel) {
      gradeSel.addEventListener("change", (e) => {
        uiState.gradeFilter = e.target.value || "all";
        render();
      });
    }

    const sortSel = container.querySelector("[data-gb-sort-select]");
    if (sortSel) {
      sortSel.addEventListener("change", (e) => {
        uiState.sortBy = e.target.value || "cgpa_desc";
        render();
      });
    }

    container.querySelector("[data-gb-clear-filters]")?.addEventListener("click", () => {
      uiState.search = "";
      uiState.gradeFilter = "all";
      render();
    });

    container.querySelector("[data-gb-jump-entry]")?.addEventListener("click", () => {
      if (typeof onFocusScoreEntry === "function") onFocusScoreEntry();
    });

    container.querySelectorAll("[data-gb-toggle-student]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sid = btn.dataset.gbToggleStudent;
        uiState.expandedStudentId = uiState.expandedStudentId === sid ? null : sid;
        render();
      });
    });

    container.querySelectorAll("[data-gb-edit-result]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rid = btn.dataset.gbEditResult;
        if (typeof onEditResult === "function") onEditResult(rid);
      });
    });

    container.querySelector("[data-gb-export]")?.addEventListener("click", () => {
      if (typeof onExportCsv !== "function") return;
      const scaleStr = `${model.scale}.0`;
      const headers = [
        "Rank",
        "Student Name",
        "Student ID",
        `Term 1 GPA (/${scaleStr})`,
        `Term 2 GPA (/${scaleStr})`,
        `Term 3 GPA (/${scaleStr})`,
        `Cumulative GPA (/${scaleStr})`,
        "Session Avg %",
        "Letter Grade",
        "Standing",
        "Total Graded Subjects",
      ];
      const csvRows = model.rows.map((r) => [
        r.rank,
        r.fullName,
        r.studentCode || "",
        r.terms["First Term"].gpa !== null ? r.terms["First Term"].gpa.toFixed(2) : "",
        r.terms["Second Term"].gpa !== null ? r.terms["Second Term"].gpa.toFixed(2) : "",
        r.terms["Third Term"].gpa !== null ? r.terms["Third Term"].gpa.toFixed(2) : "",
        r.cumulativeGpa !== null ? r.cumulativeGpa.toFixed(2) : "",
        r.cumulativeAvgPct !== null ? `${r.cumulativeAvgPct.toFixed(1)}%` : "",
        r.overallLetter,
        r.standing.label,
        r.totalSubjects,
      ]);
      onExportCsv({
        className: lastData.className,
        academicYear: lastData.academicYear,
        headers,
        rows: csvRows,
      });
    });
  }

  return {
    update(data) {
      lastData = { ...lastData, ...data };
      if (
        uiState.expandedStudentId &&
        !lastData.yearRecords.some((r) => r.student_id === uiState.expandedStudentId)
      ) {
        uiState.expandedStudentId = null;
      }
      render();
    },
  };
}
