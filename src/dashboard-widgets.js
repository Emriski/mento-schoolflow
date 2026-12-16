/* SchoolFlow Dashboard Analytics & Widgets
 * Pure, dependency-free SVG analytics (Attendance Smooth Area Chart, Student
 * Performance Vertical Bar Chart, School Fees Donut Chart, KPI Sparklines,
 * Interactive Floating Tooltips, and Monthly School Calendar).
 * Renders exclusively from real authorized Supabase records; never invents data.
 */

import { formatCurrency } from "./currency.js";

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));

function isoDate(d) {
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

function shortDateLabel(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

function fullDateLabel(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatMoneyWidget(amount, currencyOptions = {}) {
  return formatCurrency(amount, currencyOptions);
}

function schoolFlowGrade(avg) {
  if (avg >= 70) return "A";
  if (avg >= 60) return "B";
  if (avg >= 50) return "C";
  if (avg >= 45) return "D";
  if (avg >= 40) return "E";
  return "F";
}

function parseAcademicYearStart(yearStr) {
  const match = /\b(19|20)\d{2}\b/.exec(String(yearStr || ""));
  return match ? Number(match[0]) : 0;
}

function parseTermOrder(termStr) {
  const s = String(termStr || "").trim().toLowerCase();
  if (s.includes("first") || /\b1(st)?\b/.test(s)) return 1;
  if (s.includes("second") || /\b2(nd)?\b/.test(s)) return 2;
  if (s.includes("third") || /\b3(rd)?\b/.test(s)) return 3;
  return 4;
}

function shortTermName(termStr) {
  const order = parseTermOrder(termStr);
  if (order === 1) return "1st Term";
  if (order === 2) return "2nd Term";
  if (order === 3) return "3rd Term";
  return String(termStr || "Term").trim().slice(0, 14);
}

function extractValidResultPct(row) {
  if (!row || typeof row !== "object") return null;
  const hasVal = (v) => v !== null && v !== undefined && String(v).trim() !== "";
  if (hasVal(row.percentage)) {
    const pct = Number(row.percentage);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100) return pct;
  }
  if (hasVal(row.total_score) && hasVal(row.total_max)) {
    const total = Number(row.total_score);
    const max = Number(row.total_max);
    if (Number.isFinite(total) && Number.isFinite(max) && max > 0 && total >= 0 && total <= max) {
      return (total / max) * 100;
    }
  }
  return null;
}

/**
 * Generates a monotone cubic Bezier SVG path through points so smooth curves
 * never overshoot 0% or 100% bounds.
 */
function buildMonotoneSmoothPath(coords) {
  if (!coords.length) return "";
  if (coords.length === 1) return `M${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  if (coords.length === 2) {
    return `M${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)} L${coords[1].x.toFixed(1)} ${coords[1].y.toFixed(1)}`;
  }

  const n = coords.length;
  const dx = [];
  const dy = [];
  const slopes = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(coords[i + 1].x - coords[i].x);
    dy.push(coords[i + 1].y - coords[i].y);
    slopes.push(dx[i] !== 0 ? dy[i] / dx[i] : 0);
  }

  const tangents = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }

  // Fritsch-Carlson clamping to prevent overshoot
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slopes[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / slopes[i];
      const b = tangents[i + 1] / slopes[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const t = 3 / h;
        tangents[i] = t * a * slopes[i];
        tangents[i + 1] = t * b * slopes[i];
      }
    }
  }

  let d = `M${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const cp1x = coords[i].x + h;
    const cp1y = coords[i].y + tangents[i] * h;
    const cp2x = coords[i + 1].x - h;
    const cp2y = coords[i + 1].y - tangents[i + 1] * h;
    d += ` C${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${coords[i + 1].x.toFixed(1)} ${coords[i + 1].y.toFixed(1)}`;
  }
  return d;
}

/* ============================================================================
 * 1. ATTENDANCE ANALYTICS (Smooth Area + Interactive Tooltips + Period Delta)
 * ============================================================================ */

function aggregateAttendanceWindow(sessions, records, startIso, endIso) {
  const sessionDateById = new Map();
  const byDate = new Map();

  for (const s of sessions || []) {
    if (!s?.id || !s?.attendance_date) continue;
    const dt = String(s.attendance_date).slice(0, 10);
    if (dt < startIso || dt > endIso) continue;
    sessionDateById.set(s.id, dt);
    if (!byDate.has(dt)) {
      byDate.set(dt, { date: dt, present: 0, late: 0, absent: 0, total: 0, sessions: 0 });
    }
    byDate.get(dt).sessions += 1;
  }

  for (const r of records || []) {
    const dt = sessionDateById.get(r.session_id);
    if (!dt) continue;
    const bucket = byDate.get(dt);
    if (!bucket) continue;
    if (r.status === "present") bucket.present += 1;
    else if (r.status === "late") bucket.late += 1;
    else if (r.status === "absent") bucket.absent += 1;
    bucket.total += 1;
  }

  const points = [...byDate.values()]
    .filter((d) => d.total > 0)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((d) => {
      const attended = d.present + d.late;
      const rate = d.total > 0 ? Math.round((attended / d.total) * 1000) / 10 : 0;
      return {
        ...d,
        attended,
        rate,
        label: shortDateLabel(d.date),
        fullLabel: fullDateLabel(d.date),
      };
    });

  const totals = points.reduce(
    (acc, p) => {
      acc.present += p.present;
      acc.late += p.late;
      acc.absent += p.absent;
      acc.total += p.total;
      return acc;
    },
    { present: 0, late: 0, absent: 0, total: 0 }
  );

  const avgRate =
    totals.total > 0
      ? Math.round(((totals.present + totals.late) / totals.total) * 1000) / 10
      : null;

  return { points, totals, avgRate };
}

/**
 * Computes daily attendance percentages for the selected period (7, 14, or 30 days)
 * plus the immediately preceding window of equal length for real period-over-period change.
 */
export function buildAttendanceSeries(sessions = [], records = [], periodDays = 14) {
  const days = Math.max(7, Math.min(90, Number(periodDays) || 14));
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(end.getDate() - (days - 1));

  const prevEnd = new Date(start);
  prevEnd.setDate(start.getDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setDate(prevEnd.getDate() - (days - 1));

  const startIso = isoDate(start);
  const endIso = isoDate(end);
  const prevStartIso = isoDate(prevStart);
  const prevEndIso = isoDate(prevEnd);

  const current = aggregateAttendanceWindow(sessions, records, startIso, endIso);
  const prior = aggregateAttendanceWindow(sessions, records, prevStartIso, prevEndIso);

  let changeDelta = null;
  let changeBasis = "";
  if (current.avgRate !== null && prior.avgRate !== null) {
    changeDelta = Math.round((current.avgRate - prior.avgRate) * 10) / 10;
    changeBasis = `vs prior ${days}d`;
  } else if (current.points.length >= 2) {
    const firstRate = current.points[0].rate;
    const lastRate = current.points[current.points.length - 1].rate;
    changeDelta = Math.round((lastRate - firstRate) * 10) / 10;
    changeBasis = "start to latest";
  }

  return {
    points: current.points,
    totals: current.totals,
    avgRate: current.avgRate,
    prevAvgRate: prior.avgRate,
    changeDelta,
    changeBasis,
    startIso,
    endIso,
    days,
  };
}

/**
 * Renders the upgraded Attendance Analytics smooth area chart with horizontal
 * and vertical gridlines, gradient fill, summary strip, and interactive tooltips.
 */
export function renderAttendanceOverviewChartHtml(series) {
  if (!series || !series.points || series.points.length === 0) {
    return (
      '<div class="att-chart-empty">' +
      '<div class="att-chart-empty-icon" aria-hidden="true">' +
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 6-6"/></svg>' +
      "</div>" +
      "<strong>No attendance records in the last " +
      esc(series?.days || 14) +
      " days</strong>" +
      "<p>Save daily class registers in the Attendance module to populate smooth attendance trends, averages, and period comparisons.</p>" +
      '<button type="button" class="btn-sm" data-open-tab="attendance">Take attendance</button>' +
      "</div>"
    );
  }

  const pts = series.points;
  const W = 680;
  const H = 248;
  const padL = 46;
  const padR = 20;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const xFor = (i) => {
    if (pts.length === 1) return padL + plotW / 2;
    return padL + (i / (pts.length - 1)) * plotW;
  };
  const yFor = (pct) => {
    const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
    return padT + plotH - (clamped / 100) * plotH;
  };

  const coords = pts.map((p, i) => ({ x: xFor(i), y: yFor(p.rate), p }));
  const labelStep = Math.max(1, Math.ceil(pts.length / 7));

  const hGridLines = [0, 25, 50, 75, 100]
    .map((tick) => {
      const y = yFor(tick);
      const isZero = tick === 0;
      return (
        '<line x1="' +
        padL +
        '" y1="' +
        y.toFixed(1) +
        '" x2="' +
        (W - padR) +
        '" y2="' +
        y.toFixed(1) +
        '" stroke="' +
        (isZero ? "#DFE6F0" : "#EEF2F7") +
        '" stroke-width="1"' +
        (isZero ? "" : ' stroke-dasharray="3 3"') +
        "/>" +
        '<text x="' +
        (padL - 10) +
        '" y="' +
        (y + 4).toFixed(1) +
        '" text-anchor="end" fill="#64748B" font-size="11" font-family="JetBrains Mono, ui-monospace, monospace">' +
        tick +
        "%</text>"
      );
    })
    .join("");

  const vGridLines = coords
    .map((c, i) => {
      if (pts.length > 8 && i !== 0 && i !== coords.length - 1 && i % labelStep !== 0) return "";
      return (
        '<line x1="' +
        c.x.toFixed(1) +
        '" y1="' +
        padT +
        '" x2="' +
        c.x.toFixed(1) +
        '" y2="' +
        baseY +
        '" stroke="#F1F5F9" stroke-width="1" stroke-dasharray="3 4"/>'
      );
    })
    .join("");

  const smoothLine = buildMonotoneSmoothPath(coords);
  const areaPath =
    coords.length > 1
      ? `${smoothLine} L${coords[coords.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L${coords[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
      : "";

  const nodesSvg = coords
    .map((c) => {
      const detail = `${c.p.present} present · ${c.p.late} late · ${c.p.absent} absent (${c.p.total} marked)`;
      return (
        '<g class="sf-chart-point" tabindex="0" role="graphics-symbol"' +
        ' aria-label="' +
        esc(`${c.p.fullLabel}: ${c.p.rate}% attendance, ${detail}`) +
        '" data-tip-title="' +
        esc(c.p.fullLabel) +
        '" data-tip-value="' +
        esc(`${c.p.rate}% attendance`) +
        '" data-tip-meta="' +
        esc(detail) +
        '" data-tip-tone="blue">' +
        '<line class="sf-point-guide" x1="' +
        c.x.toFixed(1) +
        '" y1="' +
        padT +
        '" x2="' +
        c.x.toFixed(1) +
        '" y2="' +
        baseY +
        '" stroke="#93C5FD" stroke-width="1.2" stroke-dasharray="3 3"/>' +
        '<circle class="sf-point-halo" cx="' +
        c.x.toFixed(1) +
        '" cy="' +
        c.y.toFixed(1) +
        '" r="9" fill="#2563EB" fill-opacity="0.16"/>' +
        '<circle class="sf-point-dot" cx="' +
        c.x.toFixed(1) +
        '" cy="' +
        c.y.toFixed(1) +
        '" r="4.6" fill="#2563EB" stroke="#FFFFFF" stroke-width="2.2"/>' +
        '<circle cx="' +
        c.x.toFixed(1) +
        '" cy="' +
        c.y.toFixed(1) +
        '" r="15" fill="transparent"/>' +
        "</g>"
      );
    })
    .join("");

  const xLabels = coords
    .map((c, i) => {
      if (i !== 0 && i !== coords.length - 1 && i % labelStep !== 0) return "";
      return (
        '<text x="' +
        c.x.toFixed(1) +
        '" y="' +
        (H - 8) +
        '" text-anchor="middle" fill="#64748B" font-size="11" font-family="DM Sans, sans-serif">' +
        esc(c.p.label) +
        "</text>"
      );
    })
    .join("");

  let deltaHtml = '<span class="att-delta is-neutral">Single recorded day</span>';
  if (series.changeDelta !== null) {
    if (series.changeDelta > 0) {
      deltaHtml =
        '<span class="att-delta is-up">↑ +' +
        esc(series.changeDelta.toFixed(1)) +
        "% " +
        esc(series.changeBasis) +
        "</span>";
    } else if (series.changeDelta < 0) {
      deltaHtml =
        '<span class="att-delta is-down">↓ ' +
        esc(series.changeDelta.toFixed(1)) +
        "% " +
        esc(series.changeBasis) +
        "</span>";
    } else {
      deltaHtml =
        '<span class="att-delta is-neutral">Steady ' +
        esc(series.changeBasis) +
        "</span>";
    }
  }

  const summaryBar =
    '<div class="att-summary-strip">' +
    '<div class="att-summary-primary">' +
    '<span class="att-summary-label">Period Average</span>' +
    '<div class="att-summary-value-row">' +
    '<strong class="att-summary-value tabular">' +
    esc(series.avgRate !== null ? series.avgRate.toFixed(1) + "%" : "—") +
    "</strong>" +
    deltaHtml +
    "</div>" +
    "</div>" +
    '<div class="att-summary-breakdown">' +
    '<span><i class="att-swatch att-swatch-green"></i>Present <strong class="tabular">' +
    esc(series.totals.present) +
    "</strong></span>" +
    '<span><i class="att-swatch att-swatch-amber"></i>Late <strong class="tabular">' +
    esc(series.totals.late) +
    "</strong></span>" +
    '<span><i class="att-swatch att-swatch-red"></i>Absent <strong class="tabular">' +
    esc(series.totals.absent) +
    "</strong></span>" +
    "</div>" +
    "</div>";

  const svg =
    '<svg class="att-chart-svg sf-anim-chart" viewBox="0 0 ' +
    W +
    " " +
    H +
    '" role="img" aria-label="Attendance analytics chart showing daily attendance rate over the selected period">' +
    "<defs>" +
    '<linearGradient id="sfAttAreaGrad" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0%" stop-color="#2563EB" stop-opacity="0.22"/>' +
    '<stop offset="55%" stop-color="#3B82F6" stop-opacity="0.08"/>' +
    '<stop offset="100%" stop-color="#3B82F6" stop-opacity="0.0"/>' +
    "</linearGradient>" +
    "</defs>" +
    vGridLines +
    hGridLines +
    (areaPath ? '<path class="sf-area-fill" d="' + areaPath + '" fill="url(#sfAttAreaGrad)"/>' : "") +
    (coords.length > 1
      ? '<path class="sf-line-stroke" d="' +
        smoothLine +
        '" fill="none" stroke="#2563EB" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'
      : "") +
    nodesSvg +
    xLabels +
    "</svg>";

  return (
    summaryBar +
    '<div class="sf-tooltip-host">' +
    '<div class="att-chart-canvas">' +
    svg +
    "</div>" +
    '<div class="sf-chart-tooltip hidden" role="tooltip" aria-hidden="true"></div>' +
    "</div>"
  );
}

/* ============================================================================
 * 2. STUDENT PERFORMANCE ANALYTICS (Vertical Bar Chart from student_results)
 * ============================================================================ */

/**
 * Aggregates real authorized student_results rows into bar groups:
 * - mode === "class": compares classes in the selected academic year/term
 *   (or subjects within a single class if classId is specified)
 * - mode === "term": compares chronological academic terms (school-wide or single class)
 */
export function buildPerformanceBarSeries(
  resultRows = [],
  classes = [],
  { mode = "class", academicYear = "", term = "", classId = "" } = {}
) {
  const classNameById = new Map((classes || []).map((c) => [c.id, c.name]));
  const validRows = [];

  for (const row of Array.isArray(resultRows) ? resultRows : []) {
    const pct = extractValidResultPct(row);
    if (pct === null) continue;
    validRows.push({ ...row, _pct: pct });
  }

  let scoped = validRows;
  if (classId) {
    scoped = scoped.filter((r) => r.class_id === classId);
  }

  let subtitleContext = "";
  let groups = [];

  if (mode === "term") {
    subtitleContext = classId
      ? `${classNameById.get(classId) || "Selected class"} · Term-by-term comparison`
      : "School-wide average across recorded terms";

    const byTerm = new Map();
    for (const r of scoped) {
      const yr = String(r.academic_year || "").trim();
      const tm = String(r.term || "").trim();
      if (!yr || !tm) continue;
      const key = `${yr.toLowerCase()}||${tm.toLowerCase()}`;
      if (!byTerm.has(key)) {
        byTerm.set(key, {
          key,
          label: shortTermName(tm),
          sublabel: yr,
          fullLabel: `${tm} (${yr})`,
          yearOrder: parseAcademicYearStart(yr),
          termOrder: parseTermOrder(tm),
          sum: 0,
          count: 0,
          students: new Set(),
        });
      }
      const g = byTerm.get(key);
      g.sum += r._pct;
      g.count += 1;
      if (r.student_id) g.students.add(r.student_id);
    }

    groups = [...byTerm.values()]
      .sort((a, b) => a.yearOrder - b.yearOrder || a.termOrder - b.termOrder || a.sublabel.localeCompare(b.sublabel))
      .slice(-6)
      .map((g) => {
        const avg = Math.round((g.sum / g.count) * 10) / 10;
        return {
          label: g.label,
          sublabel: g.sublabel,
          fullLabel: g.fullLabel,
          average: avg,
          rawSum: g.sum,
          grade: schoolFlowGrade(avg),
          scoreCount: g.count,
          studentCount: g.students.size,
        };
      });
  } else {
    // mode === "class": match selected year & term if results exist, else fall back cleanly to matching year
    let filtered = scoped;
    const classPrefix = classId ? `${classNameById.get(classId) || "Selected class"} · ` : "";
    if (academicYear && term) {
      const exact = scoped.filter(
        (r) =>
          String(r.academic_year || "").trim().toLowerCase() === academicYear.toLowerCase() &&
          String(r.term || "").trim().toLowerCase() === term.toLowerCase()
      );
      if (exact.length) {
        filtered = exact;
        subtitleContext = `${classPrefix}${term} · ${academicYear}`;
      } else {
        const yearOnly = scoped.filter(
          (r) => String(r.academic_year || "").trim().toLowerCase() === academicYear.toLowerCase()
        );
        if (yearOnly.length) {
          filtered = yearOnly;
          subtitleContext = `${classPrefix}All recorded terms in ${academicYear}`;
        } else {
          filtered = [];
          subtitleContext = `${classPrefix}${term} · ${academicYear}`;
        }
      }
    } else if (classPrefix) {
      subtitleContext = `${classPrefix}All recorded results`;
    }

    if (classId) {
      // Single class selected: break down by subject
      const bySubject = new Map();
      for (const r of filtered) {
        const subj = String(r.subject || "").trim();
        if (!subj) continue;
        const key = subj.toLowerCase();
        if (!bySubject.has(key)) {
          bySubject.set(key, {
            label: subj.length > 11 ? subj.slice(0, 10) + "…" : subj,
            fullLabel: subj,
            sum: 0,
            count: 0,
            students: new Set(),
          });
        }
        const g = bySubject.get(key);
        g.sum += r._pct;
        g.count += 1;
        if (r.student_id) g.students.add(r.student_id);
      }

      groups = [...bySubject.values()]
        .map((g) => {
          const avg = Math.round((g.sum / g.count) * 10) / 10;
          return {
            label: g.label,
            sublabel: "",
            fullLabel: g.fullLabel,
            average: avg,
            rawSum: g.sum,
            grade: schoolFlowGrade(avg),
            scoreCount: g.count,
            studentCount: g.students.size,
          };
        })
        .sort((a, b) => b.average - a.average)
        .slice(0, 8);
    } else {
      const byClass = new Map();
      for (const r of filtered) {
        const cid = r.class_id || "unassigned";
        const cname = classNameById.get(cid) || "Class";
        if (!byClass.has(cid)) {
          byClass.set(cid, {
            id: cid,
            label: cname.length > 10 ? cname.slice(0, 9) + "…" : cname,
            fullLabel: cname,
            sum: 0,
            count: 0,
            students: new Set(),
          });
        }
        const g = byClass.get(cid);
        g.sum += r._pct;
        g.count += 1;
        if (r.student_id) g.students.add(r.student_id);
      }

      const classOrder = new Map((classes || []).map((c, idx) => [c.id, idx]));
      groups = [...byClass.values()]
        .sort((a, b) => (classOrder.get(a.id) ?? 999) - (classOrder.get(b.id) ?? 999) || a.fullLabel.localeCompare(b.fullLabel))
        .slice(0, 8)
        .map((g) => {
          const avg = Math.round((g.sum / g.count) * 10) / 10;
          return {
            label: g.label,
            sublabel: "",
            fullLabel: g.fullLabel,
            average: avg,
            rawSum: g.sum,
            grade: schoolFlowGrade(avg),
            scoreCount: g.count,
            studentCount: g.students.size,
          };
        });
    }
  }

  const totalScores = groups.reduce((s, g) => s + g.scoreCount, 0);
  const exactSum = groups.reduce((s, g) => s + (g.rawSum ?? g.average * g.scoreCount), 0);
  const overallAverage = totalScores > 0 ? Math.round((exactSum / totalScores) * 10) / 10 : null;
  const topGroup = groups.length
    ? groups.reduce((best, g) => (g.average > best.average ? g : best), groups[0])
    : null;
  const groupKind = mode === "term" ? "term" : classId ? "subject" : "class";

  return {
    mode,
    groupKind,
    subtitleContext,
    groups,
    totalScores,
    overallAverage,
    overallGrade: overallAverage !== null ? schoolFlowGrade(overallAverage) : null,
    topGroup,
    totalAvailableRows: validRows.length,
  };
}

function performanceBarColor(avg, idx, mode) {
  if (mode === "term") {
    const palette = ["#4F46E5", "#2563EB", "#0EA5E9", "#16A34A", "#7C3AED", "#1D4ED8"];
    return palette[idx % palette.length];
  }
  if (avg >= 70) return "#2563EB";
  if (avg >= 60) return "#4F46E5";
  if (avg >= 50) return "#7C3AED";
  return "#D97706";
}

export function renderPerformanceBarChartHtml(perf) {
  if (!perf || !perf.groups || perf.groups.length === 0) {
    const hasOtherResults = (perf?.totalAvailableRows || 0) > 0;
    return (
      '<div class="att-chart-empty">' +
      '<div class="att-chart-empty-icon att-empty-indigo" aria-hidden="true">' +
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>' +
      "</div>" +
      "<strong>" +
      (hasOtherResults ? "No results match this filter" : "No examination results recorded yet") +
      "</strong>" +
      "<p>" +
      (hasOtherResults
        ? 'Try switching the view to "Across Terms" or selecting another academic term above to inspect saved scores.'
        : "Record student CA and exam scores in Results & Reports to compare class and term performance here.") +
      "</p>" +
      '<button type="button" class="btn-sm" data-open-tab="results">Record results</button>' +
      "</div>"
    );
  }

  const groups = perf.groups;
  const W = 620;
  const H = 248;
  const padL = 44;
  const padR = 16;
  const padT = 24;
  const padB = perf.mode === "term" ? 44 : 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const yFor = (val) => padT + plotH - (Math.max(0, Math.min(100, val)) / 100) * plotH;

  const gridLines = [0, 25, 50, 75, 100]
    .map((tick) => {
      const y = yFor(tick);
      const isZero = tick === 0;
      return (
        '<line x1="' +
        padL +
        '" y1="' +
        y.toFixed(1) +
        '" x2="' +
        (W - padR) +
        '" y2="' +
        y.toFixed(1) +
        '" stroke="' +
        (isZero ? "#DFE6F0" : "#EEF2F7") +
        '" stroke-width="1"' +
        (isZero ? "" : ' stroke-dasharray="3 3"') +
        "/>" +
        '<text x="' +
        (padL - 8) +
        '" y="' +
        (y + 4).toFixed(1) +
        '" text-anchor="end" fill="#64748B" font-size="11" font-family="JetBrains Mono, ui-monospace, monospace">' +
        tick +
        "%</text>"
      );
    })
    .join("");

  const slotW = plotW / groups.length;
  const barW = Math.min(44, Math.max(20, slotW * 0.52));

  const barsSvg = groups
    .map((g, idx) => {
      const cx = padL + idx * slotW + slotW / 2;
      const x = cx - barW / 2;
      const topY = yFor(g.average);
      const barH = Math.max(4, baseY - topY);
      const color = performanceBarColor(g.average, idx, perf.mode);
      const meta = `Grade ${g.grade} · ${g.scoreCount} subject score${g.scoreCount === 1 ? "" : "s"} across ${g.studentCount} student${g.studentCount === 1 ? "" : "s"}`;

      return (
        '<g class="sf-chart-bar-group" tabindex="0" role="graphics-symbol"' +
        ' aria-label="' +
        esc(`${g.fullLabel}: ${g.average.toFixed(1)}% average, ${meta}`) +
        '" data-tip-title="' +
        esc(g.fullLabel) +
        '" data-tip-value="' +
        esc(`${g.average.toFixed(1)}% avg (Grade ${g.grade})`) +
        '" data-tip-meta="' +
        esc(meta) +
        '" data-tip-tone="indigo">' +
        '<rect class="sf-bar-bg" x="' +
        x.toFixed(1) +
        '" y="' +
        padT +
        '" width="' +
        barW.toFixed(1) +
        '" height="' +
        plotH.toFixed(1) +
        '" rx="7" fill="#F8FAFC"/>' +
        '<rect class="sf-bar-rect" x="' +
        x.toFixed(1) +
        '" y="' +
        topY.toFixed(1) +
        '" width="' +
        barW.toFixed(1) +
        '" height="' +
        barH.toFixed(1) +
        '" rx="7" fill="' +
        color +
        '"/>' +
        '<text x="' +
        cx.toFixed(1) +
        '" y="' +
        Math.max(13, topY - 7).toFixed(1) +
        '" text-anchor="middle" fill="#0F172A" font-size="11" font-weight="700" font-family="JetBrains Mono, ui-monospace, monospace">' +
        esc(g.average.toFixed(0)) +
        "%</text>" +
        '<text x="' +
        cx.toFixed(1) +
        '" y="' +
        (baseY + 17).toFixed(1) +
        '" text-anchor="middle" fill="#334155" font-size="11" font-weight="600" font-family="DM Sans, sans-serif">' +
        esc(g.label) +
        "</text>" +
        (g.sublabel
          ? '<text x="' +
            cx.toFixed(1) +
            '" y="' +
            (baseY + 31).toFixed(1) +
            '" text-anchor="middle" fill="#94A3B8" font-size="10" font-family="DM Sans, sans-serif">' +
            esc(g.sublabel) +
            "</text>"
          : "") +
        "</g>"
      );
    })
    .join("");

  const topLabel =
    perf.groupKind === "term" ? "Best Term" : perf.groupKind === "subject" ? "Top Subject" : "Top Class";

  const summaryStrip =
    '<div class="perf-summary-strip">' +
    '<div class="perf-stat">' +
    '<span class="perf-stat-label">Average Score</span>' +
    '<strong class="tabular">' +
    esc(perf.overallAverage !== null ? perf.overallAverage.toFixed(1) + "%" : "—") +
    (perf.overallGrade ? ' <span class="perf-grade-tag">Grade ' + esc(perf.overallGrade) + "</span>" : "") +
    "</strong>" +
    "</div>" +
    '<div class="perf-stat">' +
    '<span class="perf-stat-label">' +
    topLabel +
    "</span>" +
    "<strong>" +
    esc(perf.topGroup ? `${perf.topGroup.fullLabel} (${perf.topGroup.average.toFixed(0)}%)` : "—") +
    "</strong>" +
    "</div>" +
    '<div class="perf-stat">' +
    '<span class="perf-stat-label">Scores Analysed</span>' +
    '<strong class="tabular">' +
    esc(perf.totalScores) +
    "</strong>" +
    "</div>" +
    "</div>";

  const legend =
    perf.mode === "class"
      ? '<div class="chart-inline-legend">' +
        '<span><i style="background:#2563EB"></i>70%+ (A)</span>' +
        '<span><i style="background:#4F46E5"></i>60–69% (B)</span>' +
        '<span><i style="background:#7C3AED"></i>50–59% (C)</span>' +
        '<span><i style="background:#D97706"></i>&lt;50% (D–F)</span>' +
        "</div>"
      : '<div class="chart-inline-legend"><span>' + esc(perf.subtitleContext) + "</span></div>";

  const svg =
    '<svg class="perf-chart-svg sf-anim-chart" viewBox="0 0 ' +
    W +
    " " +
    H +
    '" role="img" aria-label="Student performance vertical bar chart">' +
    gridLines +
    barsSvg +
    "</svg>";

  return (
    summaryStrip +
    '<div class="sf-tooltip-host">' +
    '<div class="perf-chart-canvas">' +
    svg +
    "</div>" +
    '<div class="sf-chart-tooltip hidden" role="tooltip" aria-hidden="true"></div>' +
    "</div>" +
    legend
  );
}

/* ============================================================================
 * 3. SCHOOL FEES ANALYTICS (Polished Donut Chart from school_fee_records)
 * ============================================================================ */

export function buildFeesDonutSummary(
  feeRecords = [],
  { academicYear = "", term = "", scope = "term" } = {}
) {
  const normYear = String(academicYear || "").trim().toLowerCase();
  const normTerm = String(term || "").trim().toLowerCase();
  const rows = (Array.isArray(feeRecords) ? feeRecords : []).filter((r) => {
    const yearOk = !normYear || String(r.academic_year || "").trim().toLowerCase() === normYear;
    const termOk = scope === "year" || !normTerm || String(r.term || "").trim().toLowerCase() === normTerm;
    return yearOk && termOk;
  });

  let expected = 0;
  let collected = 0;
  let outstanding = 0;
  let paidCount = 0;
  let partCount = 0;
  let unpaidCount = 0;

  for (const r of rows) {
    const due = Math.max(0, Number(r.amount_due) || 0);
    const paid = Math.max(0, Number(r.amount_paid) || 0);
    expected += due;
    collected += paid;
    outstanding += Math.max(0, due - paid);
    const status = r.payment_status || (due > 0 && paid >= due ? "paid" : paid > 0 ? "part_payment" : "unpaid");
    if (status === "paid") paidCount += 1;
    else if (status === "part_payment") partCount += 1;
    else unpaidCount += 1;
  }

  const collectionPct = expected > 0 ? Math.min(100, Math.round((collected / expected) * 1000) / 10) : collected > 0 ? 100 : 0;

  return {
    scope,
    scopeLabel: scope === "year" ? `${academicYear || "Selected"} Academic Year` : `${term || "Selected Term"} · ${academicYear || ""}`.trim(),
    recordCount: rows.length,
    expected,
    collected,
    outstanding,
    collectionPct,
    paidCount,
    partCount,
    unpaidCount,
  };
}

export function renderFeesDonutChartHtml(
  summary,
  { authorized = true, currencySymbol = "₦", currencyCode = "NGN" } = {}
) {
  const fmtMoney = (amt) => formatMoneyWidget(amt, { symbol: currencySymbol, code: currencyCode });
  if (!authorized) {
    return (
      '<div class="att-chart-empty">' +
      '<div class="att-chart-empty-icon att-empty-emerald" aria-hidden="true">' +
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>' +
      "</div>" +
      "<strong>Administrator access required</strong>" +
      "<p>School fee totals and collection breakdowns are restricted to school administrators under your workspace permissions.</p>" +
      "</div>"
    );
  }

  if (!summary || summary.recordCount === 0 || (summary.expected <= 0 && summary.collected <= 0)) {
    return (
      '<div class="att-chart-empty">' +
      '<div class="att-chart-empty-icon att-empty-emerald" aria-hidden="true">' +
      '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>' +
      "</div>" +
      "<strong>No fee records for " +
      esc(summary?.scopeLabel || "this period") +
      "</strong>" +
      "<p>Add student fee expectations and payments in Fees &amp; Payments to track live collections and outstanding balances here.</p>" +
      '<button type="button" class="btn-sm" data-open-tab="fees">Record fees</button>' +
      "</div>"
    );
  }

  const size = 188;
  const cx = size / 2;
  const cy = size / 2;
  const r = 68;
  const strokeW = 20;
  const circumference = 2 * Math.PI * r;
  const totalBase = summary.collected + summary.outstanding;
  const collectedRatio = totalBase > 0 ? Math.max(0, Math.min(1, summary.collected / totalBase)) : 0;
  const outstandingRatio = Math.max(0, 1 - collectedRatio);
  const collectedLen = collectedRatio * circumference;
  const outstandingLen = outstandingRatio * circumference;
  const gap = collectedLen > 4 && outstandingLen > 4 ? 3 : 0;

  const collectedTip = `${fmtMoney(summary.collected)} (${summary.collectionPct.toFixed(1)}% of expected)`;
  const outstandingPct = summary.expected > 0 ? Math.max(0, Math.round((summary.outstanding / summary.expected) * 1000) / 10) : 0;
  const outstandingTip = `${fmtMoney(summary.outstanding)} (${outstandingPct.toFixed(1)}% remaining)`;

  const donutSvg =
    '<svg class="fees-donut-svg sf-anim-chart" viewBox="0 0 ' +
    size +
    " " +
    size +
    '" role="img" aria-label="School fees collection donut chart: ' +
    esc(summary.collectionPct.toFixed(1)) +
    '% collected">' +
    '<circle cx="' +
    cx +
    '" cy="' +
    cy +
    '" r="' +
    r +
    '" fill="none" stroke="#EEF2F7" stroke-width="' +
    strokeW +
    '"/>' +
    (outstandingLen > 0
      ? '<circle class="sf-donut-arc" cx="' +
        cx +
        '" cy="' +
        cy +
        '" r="' +
        r +
        '" fill="none" stroke="#F59E0B" stroke-width="' +
        strokeW +
        '" stroke-dasharray="' +
        Math.max(1, outstandingLen - gap).toFixed(1) +
        " " +
        circumference.toFixed(1) +
        '" stroke-dashoffset="' +
        (-collectedLen - gap / 2).toFixed(1) +
        '" stroke-linecap="butt" transform="rotate(-90 ' +
        cx +
        " " +
        cy +
        ')" tabindex="0" role="graphics-symbol" data-tip-title="Outstanding Fees" data-tip-value="' +
        esc(fmtMoney(summary.outstanding)) +
        '" data-tip-meta="' +
        esc(outstandingTip) +
        '" data-tip-tone="amber"/>'
      : "") +
    (collectedLen > 0
      ? '<circle class="sf-donut-arc" cx="' +
        cx +
        '" cy="' +
        cy +
        '" r="' +
        r +
        '" fill="none" stroke="#16A34A" stroke-width="' +
        strokeW +
        '" stroke-dasharray="' +
        Math.max(1, collectedLen - gap).toFixed(1) +
        " " +
        circumference.toFixed(1) +
        '" stroke-dashoffset="0" stroke-linecap="round" transform="rotate(-90 ' +
        cx +
        " " +
        cy +
        ')" tabindex="0" role="graphics-symbol" data-tip-title="Fees Collected" data-tip-value="' +
        esc(fmtMoney(summary.collected)) +
        '" data-tip-meta="' +
        esc(collectedTip) +
        '" data-tip-tone="green"/>'
      : "") +
    '<text x="' +
    cx +
    '" y="' +
    (cy - 3) +
    '" text-anchor="middle" fill="#0F172A" font-size="25" font-weight="700" font-family="Plus Jakarta Sans, sans-serif">' +
    esc(Math.round(summary.collectionPct)) +
    "%</text>" +
    '<text x="' +
    cx +
    '" y="' +
    (cy + 16) +
    '" text-anchor="middle" fill="#64748B" font-size="11.5" font-weight="500" font-family="DM Sans, sans-serif">Collected</text>' +
    "</svg>";

  const breakdown =
    '<div class="fees-ledger">' +
    '<div class="fees-ledger-row">' +
    '<span class="fees-ledger-label"><i class="fees-dot fees-dot-navy"></i>Total Expected</span>' +
    '<strong class="tabular">' +
    esc(fmtMoney(summary.expected)) +
    "</strong>" +
    "</div>" +
    '<div class="fees-ledger-row">' +
    '<span class="fees-ledger-label"><i class="fees-dot fees-dot-green"></i>Total Collected</span>' +
    '<strong class="tabular is-collected">' +
    esc(fmtMoney(summary.collected)) +
    "</strong>" +
    "</div>" +
    '<div class="fees-ledger-row">' +
    '<span class="fees-ledger-label"><i class="fees-dot fees-dot-amber"></i>Outstanding</span>' +
    '<strong class="tabular is-outstanding">' +
    esc(fmtMoney(summary.outstanding)) +
    "</strong>" +
    "</div>" +
    '<div class="fees-ledger-row fees-ledger-foot">' +
    '<span class="fees-ledger-label">Student status</span>' +
    '<span class="fees-status-summary tabular">' +
    esc(summary.paidCount) +
    " paid · " +
    esc(summary.partCount) +
    " part · " +
    esc(summary.unpaidCount) +
    " unpaid</span>" +
    "</div>" +
    "</div>";

  return (
    '<div class="fees-donut-layout">' +
    '<div class="fees-donut-visual sf-tooltip-host">' +
    donutSvg +
    '<div class="sf-chart-tooltip hidden" role="tooltip" aria-hidden="true"></div>' +
    "</div>" +
    breakdown +
    "</div>"
  );
}

/* ============================================================================
 * 4. KPI MINI SPARKLINES & PROGRESS INDICATORS
 * ============================================================================ */

export function renderKpiSparklineHtml(values = [], color = "#2563EB") {
  const nums = (Array.isArray(values) ? values : []).map(Number).filter((n) => Number.isFinite(n));
  if (nums.length < 2) return "";

  const W = 96;
  const H = 26;
  const padX = 3;
  const padY = 4;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = max - min || 1;

  const pts = nums.map((v, i) => ({
    x: padX + (i / (nums.length - 1)) * (W - padX * 2),
    y: padY + (1 - (v - min) / span) * (H - padY * 2),
  }));

  const path = buildMonotoneSmoothPath(pts);
  const last = pts[pts.length - 1];
  const area = `${path} L${last.x.toFixed(1)} ${H} L${pts[0].x.toFixed(1)} ${H} Z`;
  const gradId = "sfSpark" + Math.random().toString(36).slice(2, 7);

  return (
    '<svg class="kpi-sparkline" viewBox="0 0 ' +
    W +
    " " +
    H +
    '" aria-hidden="true">' +
    "<defs>" +
    '<linearGradient id="' +
    gradId +
    '" x1="0" y1="0" x2="0" y2="1">' +
    '<stop offset="0%" stop-color="' +
    esc(color) +
    '" stop-opacity="0.22"/>' +
    '<stop offset="100%" stop-color="' +
    esc(color) +
    '" stop-opacity="0"/>' +
    "</linearGradient>" +
    "</defs>" +
    '<path d="' +
    area +
    '" fill="url(#' +
    gradId +
    ')"/>' +
    '<path d="' +
    path +
    '" fill="none" stroke="' +
    esc(color) +
    '" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<circle cx="' +
    last.x.toFixed(1) +
    '" cy="' +
    last.y.toFixed(1) +
    '" r="2.6" fill="' +
    esc(color) +
    '"/>' +
    "</svg>"
  );
}

export function renderKpiProgressHtml(pct, tone = "blue") {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  return (
    '<div class="kpi-progress-track" aria-hidden="true">' +
    '<span class="kpi-progress-fill kpi-fill-' +
    esc(tone) +
    '" style="width:' +
    clamped.toFixed(1) +
    '%"></span>' +
    "</div>"
  );
}

/* ============================================================================
 * 5. INTERACTIVE FLOATING TOOLTIP CONTROLLER (Hover, Focus & Touch)
 * ============================================================================ */

export function bindDashboardChartTooltips(containerEl) {
  if (!containerEl || containerEl.dataset.sfTooltipsBound === "1") return;
  containerEl.dataset.sfTooltipsBound = "1";

  let activeCol = null;

  const setActiveCol = (target) => {
    const nextCol = target?.closest?.(".sf-wk-col, .sf-chart-point, .sf-chart-bar-group") || null;
    if (activeCol && activeCol !== nextCol) {
      activeCol.classList.remove("is-active");
    }
    if (nextCol) {
      nextCol.classList.add("is-active");
    }
    activeCol = nextCol;
  };

  const showTip = (target, pointerEvent) => {
    const host = target.closest(".sf-tooltip-host");
    const tip = host?.querySelector(".sf-chart-tooltip");
    if (!host || !tip) return;

    setActiveCol(target);

    const title = target.getAttribute("data-tip-title") || "";
    const val = target.getAttribute("data-tip-value") || "";
    const badge = target.getAttribute("data-tip-badge") || "";
    const badgeTone = target.getAttribute("data-tip-badge-tone") || "neutral";
    const meta = target.getAttribute("data-tip-meta") || "";
    const tone = target.getAttribute("data-tip-tone") || "blue";

    tip.innerHTML =
      '<div class="sf-tip-title">' +
      esc(title) +
      "</div>" +
      '<div class="sf-tip-value-row">' +
      '<div class="sf-tip-value sf-tip-' +
      esc(tone) +
      '">' +
      esc(val) +
      "</div>" +
      (badge
        ? '<span class="sf-tip-badge sf-tip-badge-' + esc(badgeTone) + '">' + esc(badge) + "</span>"
        : "") +
      "</div>" +
      (meta ? '<div class="sf-tip-meta">' + esc(meta) + "</div>" : "");

    tip.classList.remove("hidden");
    tip.classList.add("is-visible");
    tip.setAttribute("aria-hidden", "false");

    const hostRect = host.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const anchorX = pointerEvent
      ? pointerEvent.clientX - hostRect.left
      : targetRect.left - hostRect.left + targetRect.width / 2;
    const anchorY = pointerEvent
      ? pointerEvent.clientY - hostRect.top
      : targetRect.top - hostRect.top;

    const tipW = tip.offsetWidth || 196;
    const tipH = tip.offsetHeight || 72;
    const left = Math.max(8, Math.min(hostRect.width - tipW - 8, anchorX - tipW / 2));
    const aboveTop = anchorY - tipH - 14;
    const top = aboveTop >= 4 ? aboveTop : Math.min(Math.max(4, hostRect.height - tipH - 4), anchorY + 16);

    tip.style.left = left.toFixed(0) + "px";
    tip.style.top = top.toFixed(0) + "px";
  };

  const hideAll = () => {
    setActiveCol(null);
    containerEl.querySelectorAll(".sf-chart-tooltip").forEach((tip) => {
      tip.classList.remove("is-visible");
      tip.classList.add("hidden");
      tip.setAttribute("aria-hidden", "true");
    });
  };

  containerEl.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch") return;
    const item = e.target?.closest?.("[data-tip-title]");
    if (item) {
      showTip(item, e);
    } else {
      hideAll();
    }
  });

  containerEl.addEventListener("pointerdown", (e) => {
    const item = e.target?.closest?.("[data-tip-title]");
    if (item) {
      showTip(item, e);
    } else {
      hideAll();
    }
  });

  containerEl.addEventListener("pointerleave", hideAll);

  containerEl.addEventListener("focusin", (e) => {
    const item = e.target?.closest?.("[data-tip-title]");
    if (item) showTip(item, null);
  });

  containerEl.addEventListener("focusout", (e) => {
    if (!containerEl.contains(e.relatedTarget)) hideAll();
  });
}

/* ============================================================================
 * 6. INTERACTIVE SCHOOL CALENDAR
 * ============================================================================ */

export function renderSchoolCalendarHtml({ year, month, recordedDates = new Set(), selectedDate = "" }) {
  const todayDt = new Date();
  const todayIso = isoDate(todayDt);
  const firstOfMonth = new Date(year, month, 1);
  const monthLabel = firstOfMonth.toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
  });
  const startOffset = firstOfMonth.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthLastDay = new Date(year, month, 0).getDate();

  const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  const cells = [];

  for (let i = startOffset - 1; i >= 0; i--) {
    const dayNum = prevMonthLastDay - i;
    cells.push('<span class="cal-cell cal-outside" aria-hidden="true">' + dayNum + "</span>");
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dtStr = [
      year,
      String(month + 1).padStart(2, "0"),
      String(day).padStart(2, "0"),
    ].join("-");
    const isToday = dtStr === todayIso;
    const hasActivity = recordedDates.has(dtStr);
    const isSelected = dtStr === selectedDate;
    const cls = [
      "cal-cell",
      "cal-day",
      isToday ? "is-today" : "",
      hasActivity ? "has-activity" : "",
      isSelected ? "is-selected" : "",
    ]
      .filter(Boolean)
      .join(" ");
    const title = hasActivity
      ? `${dtStr} · Attendance recorded (click to open register)`
      : `${dtStr} · Click to open attendance register`;
    cells.push(
      '<button type="button" class="' +
        cls +
        '" data-cal-date="' +
        esc(dtStr) +
        '" title="' +
        esc(title) +
        '">' +
        "<span>" +
        day +
        "</span>" +
        (hasActivity ? '<span class="cal-mark" aria-hidden="true"></span>' : "") +
        "</button>"
    );
  }

  const trailing = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= trailing; d++) {
    cells.push('<span class="cal-cell cal-outside" aria-hidden="true">' + d + "</span>");
  }

  const activeCount = [...recordedDates].filter((d) =>
    d.startsWith(year + "-" + String(month + 1).padStart(2, "0") + "-")
  ).length;

  return (
    '<div class="sf-calendar">' +
    '<div class="cal-top-bar">' +
    "<h2>Calendar</h2>" +
    '<div class="cal-nav">' +
    '<button type="button" class="cal-nav-btn" data-cal-nav="-1" aria-label="Previous month">' +
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>' +
    "</button>" +
    '<button type="button" class="cal-nav-btn" data-cal-nav="1" aria-label="Next month">' +
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>' +
    "</button>" +
    "</div>" +
    "</div>" +
    '<div class="cal-month-row">' +
    '<button type="button" class="cal-month-btn" data-cal-nav="0" title="Jump to current month">' +
    esc(monthLabel) +
    "</button>" +
    "</div>" +
    '<div class="cal-weekdays">' +
    weekdays.map((w) => "<span>" + w + "</span>").join("") +
    "</div>" +
    '<div class="cal-grid">' +
    cells.join("") +
    "</div>" +
    (activeCount > 0
      ? '<div class="cal-footer"><span>' +
        esc(activeCount) +
        " attendance " +
        (activeCount === 1 ? "day" : "days") +
        " saved this month</span></div>"
      : "") +
    "</div>"
  );
}

/* ============================================================================
 * 7. WEEKLY ATTENDANCE TREND CHART (Date-Range & Term Filterable for Quick Actions)
 * ============================================================================ */

function weekdayShortLabel(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-").map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString("en-GB", { weekday: "short" });
}

function parseIsoLocalDate(raw) {
  const s = String(raw || "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  if (
    Number.isNaN(dt.getTime()) ||
    dt.getFullYear() !== y ||
    dt.getMonth() !== m - 1 ||
    dt.getDate() !== d
  ) {
    return null;
  }
  return dt;
}

function diffCalendarDaysInclusive(startDt, endDt) {
  const utcStart = Date.UTC(startDt.getFullYear(), startDt.getMonth(), startDt.getDate());
  const utcEnd = Date.UTC(endDt.getFullYear(), endDt.getMonth(), endDt.getDate());
  return Math.round((utcEnd - utcStart) / 86400000) + 1;
}

function formatRangeSpanLabel(startIso, endIso) {
  if (!startIso || !endIso) return "";
  if (startIso === endIso) return shortDateLabel(startIso);
  const sYear = startIso.slice(0, 4);
  const eYear = endIso.slice(0, 4);
  if (sYear !== eYear) {
    return `${shortDateLabel(startIso)} ${sYear} – ${shortDateLabel(endIso)} ${eYear}`;
  }
  return `${shortDateLabel(startIso)} – ${shortDateLabel(endIso)}`;
}

function classifyPresenceTone(ratePct, total) {
  if (!total || ratePct === null || ratePct === undefined) return "muted";
  if (ratePct >= 90) return "green";
  if (ratePct >= 75) return "amber";
  return "red";
}

/**
 * Resolves a named preset (last_7d, prev_week, last_14d, this_month, term_1,
 * term_2, term_3, or custom) into validated startDate/endDate ISO strings and
 * human-readable labels for the weekly attendance trend filter.
 */
export function resolveWeeklyTrendDateRange(
  preset = "last_7d",
  { referenceDate = new Date(), startDate = "", endDate = "", academicYear = "" } = {}
) {
  const ref =
    referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())
      ? new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate())
      : new Date();
  const todayIso = isoDate(ref);
  const key = String(preset || "last_7d").trim().toLowerCase();

  // Resolve academic year start (e.g. "2026/2027" -> 2026, or infer from referenceDate)
  const parsedAyStart = parseAcademicYearStart(academicYear);
  const ayStart = parsedAyStart > 0 ? parsedAyStart : ref.getMonth() >= 8 ? ref.getFullYear() : ref.getFullYear() - 1;
  const ayLabel = `${ayStart}/${ayStart + 1}`;

  if (key === "prev_week") {
    const end = new Date(ref);
    end.setDate(ref.getDate() - 7);
    const start = new Date(end);
    start.setDate(end.getDate() - 6);
    const sIso = isoDate(start);
    const eIso = isoDate(end);
    return {
      preset: "prev_week",
      startDate: sIso,
      endDate: eIso,
      rangeLabel: `Previous week · ${formatRangeSpanLabel(sIso, eIso)}`,
      isDefault: false,
      invalidRange: false,
    };
  }

  if (key === "last_14d") {
    const start = new Date(ref);
    start.setDate(ref.getDate() - 13);
    const sIso = isoDate(start);
    return {
      preset: "last_14d",
      startDate: sIso,
      endDate: todayIso,
      rangeLabel: `Last 14 days · ${formatRangeSpanLabel(sIso, todayIso)}`,
      isDefault: false,
      invalidRange: false,
    };
  }

  if (key === "this_month") {
    const start = new Date(ref.getFullYear(), ref.getMonth(), 1);
    const sIso = isoDate(start);
    const monthName = start.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    return {
      preset: "this_month",
      startDate: sIso,
      endDate: todayIso,
      rangeLabel: monthName,
      isDefault: false,
      invalidRange: false,
    };
  }

  if (key === "term_1") {
    const sIso = `${ayStart}-09-01`;
    const eIso = `${ayStart}-12-20`;
    return {
      preset: "term_1",
      startDate: sIso,
      endDate: eIso,
      rangeLabel: `First Term (${ayLabel})`,
      isDefault: false,
      invalidRange: false,
    };
  }

  if (key === "term_2") {
    const sIso = `${ayStart + 1}-01-05`;
    const eIso = `${ayStart + 1}-04-15`;
    return {
      preset: "term_2",
      startDate: sIso,
      endDate: eIso,
      rangeLabel: `Second Term (${ayLabel})`,
      isDefault: false,
      invalidRange: false,
    };
  }

  if (key === "term_3") {
    const sIso = `${ayStart + 1}-04-25`;
    const eIso = `${ayStart + 1}-07-31`;
    return {
      preset: "term_3",
      startDate: sIso,
      endDate: eIso,
      rangeLabel: `Third Term (${ayLabel})`,
      isDefault: false,
      invalidRange: false,
    };
  }

  if (key === "custom") {
    const sDt = parseIsoLocalDate(startDate);
    const eDt = parseIsoLocalDate(endDate);
    if (!sDt || !eDt) {
      const fallbackStart = new Date(ref);
      fallbackStart.setDate(ref.getDate() - 6);
      const sIso = isoDate(fallbackStart);
      return {
        preset: "custom",
        startDate: sIso,
        endDate: todayIso,
        rangeLabel: formatRangeSpanLabel(sIso, todayIso),
        isDefault: false,
        invalidRange: false,
      };
    }
    const sIso = isoDate(sDt);
    const eIso = isoDate(eDt);
    const invalidRange = sIso > eIso;
    return {
      preset: "custom",
      startDate: sIso,
      endDate: eIso,
      rangeLabel: invalidRange ? "Invalid date range" : formatRangeSpanLabel(sIso, eIso),
      isDefault: false,
      invalidRange,
    };
  }

  // Default: last_7d
  const start = new Date(ref);
  start.setDate(ref.getDate() - 6);
  const sIso = isoDate(start);
  return {
    preset: "last_7d",
    startDate: sIso,
    endDate: todayIso,
    rangeLabel: "Last 7 days",
    isDefault: true,
    invalidRange: false,
  };
}

/**
 * Steps a weekly/custom date range backward (direction = -1) or forward (+1)
 * by its current span (capped at today when stepping forward).
 */
export function shiftWeeklyTrendDateRange(
  startIso,
  endIso,
  direction = -1,
  { referenceDate = new Date() } = {}
) {
  const ref =
    referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())
      ? new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate())
      : new Date();
  const sDt = parseIsoLocalDate(startIso);
  const eDt = parseIsoLocalDate(endIso);
  if (!sDt || !eDt || sDt > eDt) {
    return resolveWeeklyTrendDateRange("last_7d", { referenceDate: ref });
  }
  const span = Math.max(1, diffCalendarDaysInclusive(sDt, eDt));
  const step = direction < 0 ? -span : span;

  let nextStart = new Date(sDt);
  let nextEnd = new Date(eDt);
  nextStart.setDate(nextStart.getDate() + step);
  nextEnd.setDate(nextEnd.getDate() + step);

  if (direction > 0 && nextEnd > ref) {
    nextEnd = new Date(ref);
    nextStart = new Date(nextEnd);
    nextStart.setDate(nextEnd.getDate() - (span - 1));
  }

  const nextStartIso = isoDate(nextStart);
  const nextEndIso = isoDate(nextEnd);
  const todayIso = isoDate(ref);
  const default7 = resolveWeeklyTrendDateRange("last_7d", { referenceDate: ref });
  if (nextStartIso === default7.startDate && nextEndIso === todayIso) {
    return default7;
  }
  const prevWeek = resolveWeeklyTrendDateRange("prev_week", { referenceDate: ref });
  if (nextStartIso === prevWeek.startDate && nextEndIso === prevWeek.endDate) {
    return prevWeek;
  }
  return {
    preset: "custom",
    startDate: nextStartIso,
    endDate: nextEndIso,
    rangeLabel: formatRangeSpanLabel(nextStartIso, nextEndIso),
    isDefault: false,
    invalidRange: false,
  };
}

/**
 * Builds a deterministic school presence trend for either the default 7-day
 * window ending on referenceDate or an explicit custom/term date range
 * (startDate..endDate), plus period-over-period comparison against the
 * immediately preceding window of equal length.
 * Ranges > 14 days automatically aggregate into weekly buckets for clarity.
 */
export function buildWeeklyAttendanceTrend(
  sessions,
  records,
  {
    referenceDate = new Date(),
    benchmarkPct = 90,
    startDate = "",
    endDate = "",
    rangeLabel = "",
    preset = "last_7d",
    classId = "",
    className = "",
    students = [],
    classes = [],
  } = {}
) {
  const ref =
    referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime())
      ? new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate())
      : new Date();
  const todayIso = isoDate(ref);

  const selectedClassId = String(classId || "").trim();
  const classNameById = new Map((Array.isArray(classes) ? classes : []).filter((c) => c?.id).map((c) => [c.id, c.name]));
  const scopedSessions = selectedClassId
    ? (Array.isArray(sessions) ? sessions : []).filter((s) => String(s?.class_id || "") === selectedClassId)
    : Array.isArray(sessions)
      ? sessions
      : [];
  let selectedClassName = String(className || "").trim();
  if (selectedClassId && !selectedClassName) {
    selectedClassName = String(classNameById.get(selectedClassId) || "").trim();
    if (!selectedClassName) {
      const sampleSess = scopedSessions.find((s) => s?.classes && typeof s.classes === "object" && s.classes.name);
      if (sampleSess) selectedClassName = String(sampleSess.classes.name || "").trim();
    }
  }

  let startDt;
  let endDt;
  const hasExplicitRange = Boolean(String(startDate || "").trim() && String(endDate || "").trim());

  if (hasExplicitRange) {
    const parsedStart = parseIsoLocalDate(startDate);
    const parsedEnd = parseIsoLocalDate(endDate);
    if (!parsedStart || !parsedEnd || parsedStart > parsedEnd) {
      return {
        startIso: String(startDate || "").trim(),
        endIso: String(endDate || "").trim(),
        prevStartIso: "",
        prevEndIso: "",
        preset,
        classId: selectedClassId,
        className: selectedClassName,
        rangeLabel: rangeLabel || "Invalid date range",
        compareLabel: "vs prior period",
        granularity: "day",
        spanDays: 0,
        benchmarkPct,
        invalidRange: true,
        isCustomRange: true,
        days: [],
        recordedDays: 0,
        avgRate: null,
        prevAvgRate: null,
        deltaPct: null,
        totalPresent: 0,
        totalLate: 0,
        totalAbsent: 0,
        totalMarks: 0,
        bestDay: null,
        lowestDay: null,
      };
    }
    startDt = parsedStart;
    endDt = parsedEnd;
    // Cap span at 366 days to guard against accidental multi-decade ranges
    if (diffCalendarDaysInclusive(startDt, endDt) > 366) {
      endDt = new Date(startDt);
      endDt.setDate(startDt.getDate() + 365);
    }
  } else {
    endDt = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
    startDt = new Date(endDt);
    startDt.setDate(endDt.getDate() - 6);
  }

  const spanDays = diffCalendarDaysInclusive(startDt, endDt);
  const prevEnd = new Date(startDt);
  prevEnd.setDate(startDt.getDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setDate(prevEnd.getDate() - (spanDays - 1));

  const startIso = isoDate(startDt);
  const endIso = isoDate(endDt);
  const prevStartIso = isoDate(prevStart);
  const prevEndIso = isoDate(prevEnd);

  const currAgg = aggregateAttendanceWindow(scopedSessions, records, startIso, endIso);
  const prevAgg = aggregateAttendanceWindow(scopedSessions, records, prevStartIso, prevEndIso);
  const currByDate = new Map((currAgg.points || []).map((p) => [p.date, p]));

  // Map students, classes, and sessions in range so each day/week carries real absent student lists
  const studentById = new Map((Array.isArray(students) ? students : []).filter((s) => s?.id).map((s) => [s.id, s]));
  const sessionMetaById = new Map();
  for (const s of scopedSessions) {
    if (!s?.id || !s?.attendance_date) continue;
    const dt = String(s.attendance_date).slice(0, 10);
    if (dt < startIso || dt > endIso) continue;
    const clsName =
      (s.classes && typeof s.classes === "object" ? s.classes.name : "") ||
      classNameById.get(s.class_id) ||
      "";
    sessionMetaById.set(s.id, { date: dt, classId: s.class_id || "", className: clsName });
  }

  const absentByDate = new Map();
  for (const r of records || []) {
    if (r?.status !== "absent") continue;
    const meta = sessionMetaById.get(r.session_id);
    if (!meta) continue;
    const st = r.student_id ? studentById.get(r.student_id) : null;
    const fullName = String(st?.full_name || r.student_name || "").trim();
    const studentCode = String(st?.student_code || r.student_code || "").trim();
    const className = String(classNameById.get(st?.class_id) || meta.className || "").trim();
    if (!fullName && !r.student_id) continue;
    if (!absentByDate.has(meta.date)) absentByDate.set(meta.date, new Map());
    const dayMap = absentByDate.get(meta.date);
    const key = String(r.student_id || `${fullName}::${className}`);
    if (!dayMap.has(key)) {
      dayMap.set(key, {
        studentId: r.student_id || "",
        fullName: fullName || "Student",
        studentCode,
        className,
        absentDays: 1,
      });
    }
  }

  const sortAbsentList = (list) =>
    list.sort(
      (a, b) =>
        (b.absentDays || 1) - (a.absentDays || 1) ||
        String(a.className || "").localeCompare(String(b.className || "")) ||
        String(a.fullName || "").localeCompare(String(b.fullName || ""))
    );

  const granularity = spanDays > 14 ? "week" : "day";
  const days = [];
  let totalPresent = 0;
  let totalLate = 0;
  let totalAbsent = 0;
  let totalMarks = 0;
  let recordedDays = 0;
  let bestDay = null;
  let lowestDay = null;

  if (granularity === "day") {
    for (let i = 0; i < spanDays; i++) {
      const dt = new Date(startDt);
      dt.setDate(startDt.getDate() + i);
      const iso = isoDate(dt);
      const agg = currByDate.get(iso);
      const present = agg ? agg.present : 0;
      const late = agg ? agg.late : 0;
      const absent = agg ? agg.absent : 0;
      const checkedIn = present + late;
      const total = agg ? agg.total : 0;
      const sessionCount = agg ? agg.sessions : 0;
      const ratePct = total > 0 ? Math.round((checkedIn / total) * 1000) / 10 : null;
      const statusTone = classifyPresenceTone(ratePct, total);
      const absentStudents = absentByDate.has(iso) ? sortAbsentList([...absentByDate.get(iso).values()]) : [];

      const dayRow = {
        date: iso,
        endDate: iso,
        weekdayShort: weekdayShortLabel(iso),
        shortLabel: shortDateLabel(iso),
        fullLabel: fullDateLabel(iso),
        isToday: iso === todayIso,
        checkedIn,
        present,
        late,
        absent,
        total,
        sessions: sessionCount,
        recordedDaysInBucket: total > 0 ? 1 : 0,
        ratePct,
        statusTone,
        absentStudents,
      };
      days.push(dayRow);

      if (total > 0) {
        recordedDays += 1;
        totalPresent += present;
        totalLate += late;
        totalAbsent += absent;
        totalMarks += total;
        if (!bestDay || ratePct > bestDay.ratePct) bestDay = dayRow;
        if (!lowestDay || ratePct < lowestDay.ratePct) lowestDay = dayRow;
      }
    }
  } else {
    // Weekly buckets (7-day chunks starting at startDt, clamped to endDt)
    let weekCursor = new Date(startDt);
    let weekIndex = 1;
    while (weekCursor <= endDt) {
      const bucketStart = new Date(weekCursor);
      const bucketEnd = new Date(weekCursor);
      bucketEnd.setDate(bucketEnd.getDate() + 6);
      if (bucketEnd > endDt) bucketEnd.setTime(endDt.getTime());

      let present = 0;
      let late = 0;
      let absent = 0;
      let total = 0;
      let sessionCount = 0;
      let recordedInWeek = 0;
      let includesToday = false;
      const weekAbsentMap = new Map();

      const dayCursor = new Date(bucketStart);
      while (dayCursor <= bucketEnd) {
        const dIso = isoDate(dayCursor);
        if (dIso === todayIso) includesToday = true;
        const agg = currByDate.get(dIso);
        if (agg && agg.total > 0) {
          present += agg.present;
          late += agg.late;
          absent += agg.absent;
          total += agg.total;
          sessionCount += agg.sessions;
          recordedInWeek += 1;
          recordedDays += 1;
        }
        const dayAbsMap = absentByDate.get(dIso);
        if (dayAbsMap) {
          for (const [k, item] of dayAbsMap.entries()) {
            const existing = weekAbsentMap.get(k);
            if (existing) {
              existing.absentDays += 1;
            } else {
              weekAbsentMap.set(k, { ...item, absentDays: 1 });
            }
          }
        }
        dayCursor.setDate(dayCursor.getDate() + 1);
      }

      const bStartIso = isoDate(bucketStart);
      const bEndIso = isoDate(bucketEnd);
      const checkedIn = present + late;
      const ratePct = total > 0 ? Math.round((checkedIn / total) * 1000) / 10 : null;
      const statusTone = classifyPresenceTone(ratePct, total);
      const spanText = formatRangeSpanLabel(bStartIso, bEndIso);
      const absentStudents = sortAbsentList([...weekAbsentMap.values()]);

      const weekRow = {
        date: bStartIso,
        endDate: bEndIso,
        weekdayShort: `Wk ${weekIndex}`,
        shortLabel: shortDateLabel(bStartIso),
        fullLabel: `Week ${weekIndex} (${spanText})`,
        isToday: includesToday,
        checkedIn,
        present,
        late,
        absent,
        total,
        sessions: sessionCount,
        recordedDaysInBucket: recordedInWeek,
        ratePct,
        statusTone,
        absentStudents,
      };
      days.push(weekRow);

      if (total > 0) {
        totalPresent += present;
        totalLate += late;
        totalAbsent += absent;
        totalMarks += total;
        if (!bestDay || ratePct > bestDay.ratePct) bestDay = weekRow;
        if (!lowestDay || ratePct < lowestDay.ratePct) lowestDay = weekRow;
      }

      weekCursor.setDate(weekCursor.getDate() + 7);
      weekIndex += 1;
    }
  }

  const avgRate = currAgg.avgRate;
  const prevAvgRate = prevAgg.avgRate;
  const deltaPct =
    avgRate !== null && prevAvgRate !== null
      ? Math.round((avgRate - prevAvgRate) * 10) / 10
      : null;

  const isDefault7 =
    !hasExplicitRange || (preset === "last_7d" && spanDays === 7 && endIso === todayIso);
  const resolvedLabel =
    rangeLabel || (isDefault7 ? "Last 7 days" : formatRangeSpanLabel(startIso, endIso));
  const compareLabel = spanDays === 7 ? "vs prior week" : `vs prior ${spanDays}d`;

  return {
    startIso,
    endIso,
    prevStartIso,
    prevEndIso,
    preset: isDefault7 ? "last_7d" : preset,
    classId: selectedClassId,
    className: selectedClassName,
    rangeLabel: resolvedLabel,
    compareLabel,
    granularity,
    spanDays,
    benchmarkPct,
    invalidRange: false,
    isCustomRange: !isDefault7,
    days,
    recordedDays,
    avgRate,
    prevAvgRate,
    deltaPct,
    totalPresent,
    totalLate,
    totalAbsent,
    totalMarks,
    bestDay,
    lowestDay,
  };
}

/**
 * Renders the visual weekly/range attendance trend chart (columns + smooth
 * presence trajectory + 90% school benchmark + interactive hover tooltips)
 * designed for the Dashboard Quick-Actions view.
 */
export function renderWeeklyAttendanceTrendHtml(trend) {
  const days = Array.isArray(trend?.days) ? trend.days : [];
  const recordedDays = Number(trend?.recordedDays) || 0;
  const benchmarkPct = Number(trend?.benchmarkPct) || 90;
  const rangeLabel = String(trend?.rangeLabel || "Last 7 days");
  const compareLabel = String(trend?.compareLabel || "vs prior week");
  const isWeeklyBuckets = trend?.granularity === "week";
  const isCustomRange = Boolean(trend?.isCustomRange);
  const classId = String(trend?.classId || "").trim();
  const className = String(trend?.className || "").trim();
  const isClassFiltered = Boolean(classId);
  const displayClassScope = className || "Selected class";

  const avgText = trend?.avgRate !== null && trend?.avgRate !== undefined ? `${trend.avgRate}% avg` : "No marks yet";
  let deltaHtml = "";
  if (trend?.deltaPct !== null && trend?.deltaPct !== undefined) {
    const sign = trend.deltaPct > 0 ? "+" : "";
    const arrow = trend.deltaPct > 0 ? "↑" : trend.deltaPct < 0 ? "↓" : "→";
    const toneClass =
      trend.deltaPct > 0 ? "is-positive" : trend.deltaPct < 0 ? "is-negative" : "is-neutral";
    deltaHtml =
      '<span aria-hidden="true">·</span>' +
      '<span class="sf-weekly-delta ' +
      toneClass +
      '">' +
      arrow +
      " " +
      sign +
      trend.deltaPct +
      "% " +
      esc(compareLabel) +
      "</span>";
  }

  const chartTitle = isClassFiltered
    ? isWeeklyBuckets
      ? `${displayClassScope} Presence (Weekly)`
      : `${displayClassScope} Presence`
    : isWeeklyBuckets
      ? "School Presence Trend (Weekly)"
      : "Weekly School Presence";

  const headerHtml =
    '<div class="sf-weekly-trend-head">' +
    '<div class="sf-weekly-trend-title-wrap">' +
    '<h3 class="sf-weekly-trend-title">' +
    esc(chartTitle) +
    "</h3>" +
    '<div class="sf-weekly-trend-meta">' +
    "<span>" +
    esc(rangeLabel) +
    "</span>" +
    '<span aria-hidden="true">·</span>' +
    "<span>" +
    esc(recordedDays) +
    " recorded " +
    (recordedDays === 1 ? "day" : "days") +
    "</span>" +
    '<span aria-hidden="true">·</span>' +
    "<strong>" +
    esc(avgText) +
    "</strong>" +
    deltaHtml +
    "</div>" +
    "</div>" +
    '<div class="sf-weekly-trend-actions">' +
    '<div class="sf-weekly-legend" aria-hidden="true">' +
    '<span><i class="sf-wk-swatch is-green"></i>≥' +
    esc(benchmarkPct) +
    "%</span>" +
    '<span><i class="sf-wk-swatch is-amber"></i>75–89%</span>' +
    '<span><i class="sf-wk-swatch is-red"></i>&lt;75%</span>' +
    "</div>" +
    '<button type="button" class="link-action" data-open-tab="attendance">Record today →</button>' +
    "</div>" +
    "</div>";

  if (trend?.invalidRange) {
    return (
      headerHtml +
      '<div class="sf-weekly-empty">' +
      "<p>Start date must be on or before the end date. Adjust the date range filter above or reset to the last 7 days.</p>" +
      '<button type="button" class="secondary btn-sm" data-weekly-reset="1">Reset to last 7 days</button>' +
      "</div>"
    );
  }

  if (!recordedDays) {
    const emptyCopy = isClassFiltered
      ? "No attendance registers were saved for <strong>" +
        esc(displayClassScope) +
        "</strong> during <strong>" +
        esc(rangeLabel) +
        "</strong>. Switch back to all classes, pick another range above, or record a register in the Attendance module."
      : "No attendance registers were saved for <strong>" +
        esc(rangeLabel) +
        "</strong>. Pick another week or term above, or record a register in the Attendance module.";
    return (
      headerHtml +
      '<div class="sf-weekly-empty">' +
      "<p>" +
      emptyCopy +
      "</p>" +
      '<div class="row-tight" style="gap:8px;flex-wrap:wrap">' +
      (isClassFiltered
        ? '<button type="button" class="secondary btn-sm" data-weekly-clear-class="1">All classes</button>'
        : "") +
      (isCustomRange
        ? '<button type="button" class="secondary btn-sm" data-weekly-reset="1">Last 7 days</button>'
        : "") +
      '<button type="button" class="secondary btn-sm" data-open-tab="attendance">Record attendance</button>' +
      "</div>" +
      "</div>"
    );
  }

  const W = 640;
  const H = 176;
  const padLeft = 36;
  const padRight = 18;
  const padTop = 24;
  const padBottom = 40;
  const plotW = W - padLeft - padRight;
  const plotH = H - padTop - padBottom;
  const colCount = Math.max(days.length, 1);
  const slotW = plotW / colCount;
  const barW = Math.min(38, Math.max(12, slotW * (colCount > 12 ? 0.56 : 0.46)));
  const compactMode = colCount > 10;
  const xLabelStep = colCount > 14 ? Math.ceil(colCount / 9) : colCount > 10 ? 2 : 1;
  const yForPct = (pct) => padTop + plotH * (1 - Math.max(0, Math.min(100, pct)) / 100);

  const toneColor = {
    green: "#16a34a",
    amber: "#d97706",
    red: "#dc2626",
    muted: "#cbd5e1",
  };
  const toneSoft = {
    green: "rgba(22, 163, 74, 0.16)",
    amber: "rgba(217, 119, 6, 0.16)",
    red: "rgba(220, 38, 38, 0.14)",
    muted: "rgba(148, 163, 184, 0.12)",
  };

  // Horizontal gridlines (0%, 50%, 100%)
  const gridLines = [0, 50, 100]
    .map((pct) => {
      const y = yForPct(pct).toFixed(1);
      return (
        `<line x1="${padLeft}" y1="${y}" x2="${W - padRight}" y2="${y}" stroke="#e2e8f0" stroke-width="1"/>` +
        `<text x="${padLeft - 8}" y="${(Number(y) + 3.5).toFixed(1)}" text-anchor="end" class="sf-wk-axis-label">${pct}%</text>`
      );
    })
    .join("");

  // 90% school benchmark dashed line
  const benchY = yForPct(benchmarkPct).toFixed(1);
  const benchmarkLine =
    `<line x1="${padLeft}" y1="${benchY}" x2="${W - padRight}" y2="${benchY}" stroke="#16a34a" stroke-opacity="0.45" stroke-width="1.2" stroke-dasharray="4 4"/>` +
    `<text x="${W - padRight}" y="${(Number(benchY) - 4).toFixed(1)}" text-anchor="end" class="sf-wk-bench-label">Target ${benchmarkPct}%</text>`;

  const formatExactPct = (val) => {
    const num = Number(val);
    return Number.isFinite(num) ? `${num.toFixed(1)}%` : "—";
  };

  const recordedCoords = [];
  const columnsHtml = days
    .map((day, idx) => {
      const cx = padLeft + slotW * idx + slotW / 2;
      const bx = cx - barW / 2;
      const baseY = yForPct(0);
      const dayLabelClass = day.isToday ? "sf-wk-day-label is-today" : "sf-wk-day-label";
      const showSubDate = !compactMode || idx === 0 || idx === colCount - 1 || idx % xLabelStep === 0;
      const showPrimaryLabel = colCount <= 16 || idx === 0 || idx === colCount - 1 || idx % xLabelStep === 0;
      const barDelayMs = Math.min(idx * 34, 380);

      if (day.ratePct === null) {
        const tipMeta = isWeeklyBuckets
          ? "No attendance registers saved during this week"
          : "No attendance register saved for this day";
        return (
          `<g class="sf-wk-col is-empty" data-wk-col-idx="${idx}" style="--wk-bar-delay:${barDelayMs}ms">` +
          `<rect class="sf-wk-hover-band" x="${(cx - slotW / 2 + 2).toFixed(1)}" y="${padTop}" width="${Math.max(4, slotW - 4).toFixed(1)}" height="${plotH.toFixed(1)}" rx="6"/>` +
          `<rect x="${bx.toFixed(1)}" y="${(baseY - 10).toFixed(1)}" width="${barW.toFixed(1)}" height="10" rx="4" fill="#f1f5f9" stroke="#cbd5e1" stroke-dasharray="3 2" stroke-width="1"/>` +
          (!compactMode
            ? `<text x="${cx.toFixed(1)}" y="${(baseY - 15).toFixed(1)}" text-anchor="middle" class="sf-wk-val-label is-muted">—</text>`
            : "") +
          (showPrimaryLabel
            ? `<text x="${cx.toFixed(1)}" y="${(baseY + 15).toFixed(1)}" text-anchor="middle" class="${dayLabelClass}">${esc(day.weekdayShort)}</text>`
            : "") +
          (showSubDate
            ? `<text x="${cx.toFixed(1)}" y="${(baseY + 28).toFixed(1)}" text-anchor="middle" class="sf-wk-date-label">${esc(day.shortLabel)}</text>`
            : "") +
          `<rect class="sf-chart-hit" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" data-wk-hit-idx="${idx}" aria-label="${esc(day.fullLabel)}: No register recorded" x="${(cx - slotW / 2).toFixed(1)}" y="${padTop}" width="${slotW.toFixed(1)}" height="${(plotH + 30).toFixed(1)}" fill="transparent" data-tip-title="${esc(day.fullLabel)}" data-tip-value="Not recorded" data-tip-meta="${esc(tipMeta)}" data-tip-tone="blue"/>` +
          `</g>`
        );
      }

      const topY = yForPct(day.ratePct);
      const barH = Math.max(4, baseY - topY);
      const fill = toneColor[day.statusTone] || toneColor.green;
      const bgTrack = toneSoft[day.statusTone] || toneSoft.green;
      recordedCoords.push({ x: cx, y: topY, fill, colIdx: idx, delayMs: Math.min(200 + idx * 38, 640) });

      const exactRate = formatExactPct(day.ratePct);
      const tipValue = `${exactRate} presence`;
      const vsTarget = Math.round((Number(day.ratePct) - benchmarkPct) * 10) / 10;
      const tipBadge =
        vsTarget >= 0
          ? `+${vsTarget.toFixed(1)}% vs ${benchmarkPct}% target`
          : `${vsTarget.toFixed(1)}% vs ${benchmarkPct}% target`;
      const tipBadgeTone = vsTarget >= 0 ? "green" : "red";

      const presentPct = day.total > 0 ? ((day.present / day.total) * 100).toFixed(1) : "0.0";
      const latePct = day.total > 0 ? ((day.late / day.total) * 100).toFixed(1) : "0.0";
      const absentPct = day.total > 0 ? ((day.absent / day.total) * 100).toFixed(1) : "0.0";
      const dayCountNote =
        isWeeklyBuckets && day.recordedDaysInBucket
          ? `${day.recordedDaysInBucket} ${day.recordedDaysInBucket === 1 ? "day" : "days"} · `
          : "";
      const tipMeta = `${dayCountNote}Present ${day.present} (${presentPct}%) · Late ${day.late} (${latePct}%) · Absent ${day.absent} (${absentPct}%) · ${day.total} marked`;
      const displayPct = Math.round(day.ratePct) + "%";
      const valFontAttr = compactMode ? ' style="font-size:9px"' : "";

      return (
        `<g class="sf-wk-col" data-wk-col-idx="${idx}" style="--wk-bar-delay:${barDelayMs}ms">` +
        `<rect class="sf-wk-hover-band" x="${(cx - slotW / 2 + 2).toFixed(1)}" y="${padTop}" width="${Math.max(4, slotW - 4).toFixed(1)}" height="${plotH.toFixed(1)}" rx="6"/>` +
        `<line class="sf-wk-guide" x1="${cx.toFixed(1)}" y1="${padTop}" x2="${cx.toFixed(1)}" y2="${baseY.toFixed(1)}" stroke="${fill}" stroke-width="1.2" stroke-dasharray="3 3"/>` +
        `<rect x="${bx.toFixed(1)}" y="${padTop}" width="${barW.toFixed(1)}" height="${plotH.toFixed(1)}" rx="${compactMode ? 4 : 6}" fill="${bgTrack}" opacity="0.55"/>` +
        `<rect class="sf-wk-bar" x="${bx.toFixed(1)}" y="${topY.toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="${compactMode ? 4 : 6}" fill="${fill}" fill-opacity="0.88"/>` +
        (colCount <= 16
          ? `<text x="${cx.toFixed(1)}" y="${Math.max(padTop - 5, topY - 7).toFixed(1)}" text-anchor="middle" class="sf-wk-val-label sf-wk-val-anim"${valFontAttr}>${esc(displayPct)}</text>`
          : "") +
        (showPrimaryLabel
          ? `<text x="${cx.toFixed(1)}" y="${(baseY + 15).toFixed(1)}" text-anchor="middle" class="${dayLabelClass}">${esc(day.weekdayShort)}</text>`
          : "") +
        (showSubDate
          ? `<text x="${cx.toFixed(1)}" y="${(baseY + 28).toFixed(1)}" text-anchor="middle" class="sf-wk-date-label">${esc(day.shortLabel)}</text>`
          : "") +
        `<rect class="sf-chart-hit" tabindex="0" role="button" aria-haspopup="dialog" aria-expanded="false" data-wk-hit-idx="${idx}" aria-label="${esc(day.fullLabel)}: ${esc(tipValue)} (${esc(tipBadge)}). ${esc(tipMeta)}" x="${(cx - slotW / 2).toFixed(1)}" y="${padTop}" width="${slotW.toFixed(1)}" height="${(plotH + 30).toFixed(1)}" fill="transparent" data-tip-title="${esc(day.fullLabel)}" data-tip-value="${esc(tipValue)}" data-tip-badge="${esc(tipBadge)}" data-tip-badge-tone="${esc(tipBadgeTone)}" data-tip-meta="${esc(tipMeta)}" data-tip-tone="${esc(day.statusTone)}"/>` +
        `</g>`
      );
    })
    .join("");

  // Smooth presence trajectory line across recorded buckets (animated stroke draw)
  const trendLinePath =
    recordedCoords.length >= 2
      ? `<path class="sf-wk-trend-line" pathLength="100" d="${buildMonotoneSmoothPath(recordedCoords)}" fill="none" stroke="#0f2a5c" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>`
      : "";
  const trendDots = recordedCoords
    .map(
      (pt) =>
        `<g class="sf-wk-dot-group" data-wk-dot-idx="${pt.colIdx}" pointer-events="none">` +
        `<circle class="sf-wk-dot-ring" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${compactMode ? "7.5" : "9"}" fill="${pt.fill}" fill-opacity="0.22"/>` +
        `<circle class="sf-wk-dot" style="--wk-dot-delay:${pt.delayMs}ms" cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${compactMode ? "3" : "3.6"}" fill="#ffffff" stroke="#0f2a5c" stroke-width="2"/>` +
        `</g>`
    )
    .join("");

  return (
    headerHtml +
    '<div class="sf-tooltip-host sf-weekly-chart-host">' +
    `<svg class="sf-weekly-svg sf-anim-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(
      isClassFiltered
        ? `${displayClassScope} attendance presence percentages for ${rangeLabel}`
        : `School attendance presence percentages for ${rangeLabel}`
    )}">` +
    gridLines +
    benchmarkLine +
    columnsHtml +
    trendLinePath +
    trendDots +
    "</svg>" +
    '<div class="sf-wk-popover hidden" role="dialog" aria-label="Daily attendance check-in details" aria-hidden="true"></div>' +
    '<div class="sf-chart-tooltip hidden" role="tooltip" aria-hidden="true"></div>' +
    "</div>" +
    '<div class="sf-weekly-chart-hint">Hover or click any bar to inspect exact check-in counts and absent students.</div>'
  );
}

/**
 * Renders the interactive popover card HTML for a selected day/week column in
 * the weekly attendance trend chart, showing exact check-in counts and the
 * scrollable list of absent students.
 */
export function renderWeeklyAttendancePopoverHtml(
  day,
  { benchmarkPct = 90, isWeeklyBuckets = false, isPinned = false, className = "" } = {}
) {
  if (!day) return "";
  const checkedIn = Number(day.checkedIn ?? (Number(day.present) || 0) + (Number(day.late) || 0));
  const present = Number(day.present) || 0;
  const late = Number(day.late) || 0;
  const absent = Number(day.absent) || 0;
  const total = Number(day.total) || 0;
  const sessions = Number(day.sessions) || 0;
  const hasData = total > 0 && day.ratePct !== null && day.ratePct !== undefined;
  const exactRate = hasData ? `${Number(day.ratePct).toFixed(1)}%` : "Not recorded";
  const scopeClassName = String(className || "").trim();

  let targetBadgeHtml = "";
  if (hasData) {
    const diff = Math.round((Number(day.ratePct) - benchmarkPct) * 10) / 10;
    const badgeTone = diff >= 0 ? "is-good" : "is-low";
    targetBadgeHtml =
      '<span class="sf-wk-pop-delta ' +
      badgeTone +
      '">' +
      (diff >= 0 ? "+" : "") +
      esc(diff.toFixed(1)) +
      "% vs " +
      esc(benchmarkPct) +
      "% target</span>";
  }

  const toneClass = hasData ? `is-${day.statusTone || "green"}` : "is-muted";
  const headHtml =
    '<div class="sf-wk-pop-head">' +
    '<div class="sf-wk-pop-title-block">' +
    '<div class="sf-wk-pop-date">' +
    esc(day.fullLabel || day.date || "") +
    (scopeClassName ? ' <span class="sf-wk-pop-class-tag">' + esc(scopeClassName) + "</span>" : "") +
    "</div>" +
    '<div class="sf-wk-pop-rate-row">' +
    '<strong class="sf-wk-pop-rate ' +
    toneClass +
    '">' +
    esc(exactRate) +
    "</strong>" +
    targetBadgeHtml +
    "</div>" +
    "</div>" +
    '<button type="button" class="sf-wk-pop-close" data-wk-pop-close="1" aria-label="Close attendance breakdown">' +
    (isPinned ? "×" : "×") +
    "</button>" +
    "</div>";

  if (!hasData) {
    return (
      headHtml +
      '<div class="sf-wk-pop-empty">' +
      "<p>No attendance register was submitted for this " +
      (isWeeklyBuckets ? "week" : "day") +
      ".</p>" +
      '<button type="button" class="secondary btn-sm" data-wk-open-date="' +
      esc(day.date || "") +
      '">Take attendance →</button>' +
      "</div>"
    );
  }

  const metricsHtml =
    '<div class="sf-wk-pop-metrics">' +
    '<div class="sf-wk-pop-metric is-checkin">' +
    '<span class="sf-wk-pop-metric-label">Checked in</span>' +
    '<strong class="sf-wk-pop-metric-val">' +
    esc(checkedIn) +
    '<small>/' +
    esc(total) +
    "</small></strong>" +
    "</div>" +
    '<div class="sf-wk-pop-metric">' +
    '<span class="sf-wk-pop-metric-label">On time</span>' +
    '<strong class="sf-wk-pop-metric-val is-green">' +
    esc(present) +
    "</strong>" +
    "</div>" +
    '<div class="sf-wk-pop-metric">' +
    '<span class="sf-wk-pop-metric-label">Late</span>' +
    '<strong class="sf-wk-pop-metric-val is-amber">' +
    esc(late) +
    "</strong>" +
    "</div>" +
    '<div class="sf-wk-pop-metric">' +
    '<span class="sf-wk-pop-metric-label">Absent</span>' +
    '<strong class="sf-wk-pop-metric-val ' +
    (absent > 0 ? "is-red" : "is-muted") +
    '">' +
    esc(absent) +
    "</strong>" +
    "</div>" +
    "</div>";

  const absentList = Array.isArray(day.absentStudents) ? day.absentStudents : [];
  let absentSectionHtml = "";
  if (absent === 0) {
    absentSectionHtml =
      '<div class="sf-wk-pop-all-present">' +
      '<span class="sf-wk-pop-check" aria-hidden="true">✓</span>' +
      "<span>All " +
      esc(total) +
      " marked students checked in — 0 absences.</span>" +
      "</div>";
  } else if (absentList.length > 0) {
    const maxVisible = 20;
    const shown = absentList.slice(0, maxVisible);
    const remaining = absentList.length - shown.length;
    absentSectionHtml =
      '<div class="sf-wk-pop-absent-wrap">' +
      '<div class="sf-wk-pop-absent-head">' +
      "<span>Absent students</span>" +
      '<strong class="sf-wk-pop-absent-count">' +
      esc(absentList.length) +
      (isWeeklyBuckets && absent > absentList.length ? " students (" + esc(absent) + " marks)" : "") +
      "</strong>" +
      "</div>" +
      '<ul class="sf-wk-pop-absent-list">' +
      shown
        .map((st) => {
          const subMeta = [st.className, st.studentCode].filter(Boolean).join(" · ");
          const multiDayBadge =
            isWeeklyBuckets && Number(st.absentDays) > 1
              ? '<span class="sf-wk-pop-days-tag">' + esc(st.absentDays) + "d</span>"
              : "";
          return (
            '<li class="sf-wk-pop-absent-item">' +
            '<div class="sf-wk-pop-student-main">' +
            '<span class="sf-wk-pop-student-name">' +
            esc(st.fullName || "Student") +
            "</span>" +
            (subMeta ? '<span class="sf-wk-pop-student-meta">' + esc(subMeta) + "</span>" : "") +
            "</div>" +
            multiDayBadge +
            "</li>"
          );
        })
        .join("") +
      "</ul>" +
      (remaining > 0
        ? '<div class="sf-wk-pop-more">+' + esc(remaining) + " more absent — open register for full list</div>"
        : "") +
      "</div>";
  } else {
    absentSectionHtml =
      '<div class="sf-wk-pop-absent-wrap">' +
      '<div class="sf-wk-pop-absent-head">' +
      "<span>Absent students</span>" +
      '<strong class="sf-wk-pop-absent-count">' +
      esc(absent) +
      "</strong>" +
      "</div>" +
      '<p class="sf-wk-pop-absent-note">' +
      esc(absent) +
      " " +
      (absent === 1 ? "student" : "students") +
      " marked absent across " +
      esc(sessions) +
      " " +
      (sessions === 1 ? "register" : "registers") +
      ".</p>" +
      "</div>";
  }

  const footerHtml =
    '<div class="sf-wk-pop-foot">' +
    '<span class="sf-wk-pop-foot-meta">' +
    esc(sessions) +
    " " +
    (sessions === 1 ? "register" : "registers") +
    (isPinned ? " · Pinned" : " · Click bar to pin") +
    "</span>" +
    '<button type="button" class="link-action sf-wk-pop-action" data-wk-open-date="' +
    esc(day.date || "") +
    '">Open register →</button>' +
    "</div>";

  return headHtml + metricsHtml + absentSectionHtml + footerHtml;
}

/**
 * Binds smooth hover states and interactive popover cards (hover to preview,
 * glide into card to inspect absent students, click/Enter to pin, Escape or
 * outside click to close) for the weekly attendance trend chart.
 */
export function bindWeeklyAttendancePopovers(containerEl, trend, { onOpenRegister } = {}) {
  if (!containerEl || !trend) return;

  // Store latest trend & callback on container so re-renders reuse one clean listener set
  containerEl._sfWeeklyTrend = trend;
  containerEl._sfWeeklyOnOpen = onOpenRegister || null;

  if (containerEl.dataset.sfWeeklyPopBound === "1") return;
  containerEl.dataset.sfWeeklyPopBound = "1";

  let activeIdx = null;
  let isPinned = false;
  let closeTimer = null;

  const clearCloseTimer = () => {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
  };

  const setHighlightedIdx = (idx) => {
    containerEl.querySelectorAll(".sf-wk-col.is-active").forEach((el) => el.classList.remove("is-active"));
    containerEl.querySelectorAll(".sf-wk-dot-group.is-active").forEach((el) => el.classList.remove("is-active"));
    containerEl.querySelectorAll("[data-wk-hit-idx]").forEach((el) => el.setAttribute("aria-expanded", "false"));
    if (idx === null || idx === undefined) return;
    const col = containerEl.querySelector(`.sf-wk-col[data-wk-col-idx="${idx}"]`);
    const dot = containerEl.querySelector(`.sf-wk-dot-group[data-wk-dot-idx="${idx}"]`);
    const hit = containerEl.querySelector(`[data-wk-hit-idx="${idx}"]`);
    col?.classList.add("is-active");
    dot?.classList.add("is-active");
    hit?.setAttribute("aria-expanded", "true");
  };

  const closePopover = () => {
    clearCloseTimer();
    activeIdx = null;
    isPinned = false;
    setHighlightedIdx(null);
    const pop = containerEl.querySelector(".sf-wk-popover");
    if (pop) {
      pop.classList.remove("is-open", "is-pinned");
      pop.classList.add("hidden");
      pop.setAttribute("aria-hidden", "true");
    }
  };

  const positionPopover = (host, pop, hitEl) => {
    const hostRect = host.getBoundingClientRect();
    const targetRect = hitEl.getBoundingClientRect();
    const popW = pop.offsetWidth || 284;
    const popH = pop.offsetHeight || 200;
    const centerX = targetRect.left - hostRect.left + targetRect.width / 2;
    const left = Math.max(4, Math.min(Math.max(4, hostRect.width - popW - 4), centerX - popW / 2));

    // Prefer floating cleanly above the column; if not enough room above host, position below top edge
    const spaceAbove = targetRect.top - hostRect.top;
    let top;
    if (spaceAbove >= popH + 10) {
      top = spaceAbove - popH - 10;
    } else if (hostRect.top > popH + 24) {
      top = -popH - 8;
    } else {
      top = Math.min(hostRect.height + 6, Math.max(4, targetRect.bottom - hostRect.top + 6));
    }
    pop.style.left = left.toFixed(0) + "px";
    pop.style.top = top.toFixed(0) + "px";
  };

  const openPopoverFor = (idx, hitEl, { pin = false } = {}) => {
    const curTrend = containerEl._sfWeeklyTrend;
    const host = containerEl.querySelector(".sf-weekly-chart-host");
    const pop = host?.querySelector(".sf-wk-popover");
    const day = curTrend?.days?.[idx];
    if (!host || !pop || !day) return;

    clearCloseTimer();
    activeIdx = idx;
    if (pin) isPinned = true;
    setHighlightedIdx(idx);

    pop.innerHTML = renderWeeklyAttendancePopoverHtml(day, {
      benchmarkPct: Number(curTrend.benchmarkPct) || 90,
      isWeeklyBuckets: curTrend.granularity === "week",
      isPinned,
      className: curTrend.className || "",
    });
    pop.classList.remove("hidden");
    pop.classList.toggle("is-pinned", isPinned);
    pop.setAttribute("aria-hidden", "false");
    positionPopover(host, pop, hitEl);
    requestAnimationFrame(() => pop.classList.add("is-open"));
  };

  const scheduleClose = () => {
    if (isPinned) return;
    clearCloseTimer();
    closeTimer = setTimeout(() => {
      if (!isPinned) closePopover();
    }, 170);
  };

  containerEl.addEventListener("pointerover", (e) => {
    if (e.pointerType === "touch") return;
    if (e.target?.closest?.(".sf-wk-popover")) {
      clearCloseTimer();
      return;
    }
    const hit = e.target?.closest?.("[data-wk-hit-idx]");
    if (!hit) return;
    if (isPinned) return;
    const idx = Number(hit.dataset.wkHitIdx);
    if (!Number.isFinite(idx)) return;
    if (activeIdx !== idx) {
      openPopoverFor(idx, hit, { pin: false });
    } else {
      clearCloseTimer();
    }
  });

  containerEl.addEventListener("pointerout", (e) => {
    if (e.pointerType === "touch" || isPinned) return;
    const related = e.relatedTarget;
    if (related && (related.closest?.(".sf-wk-popover") || related.closest?.("[data-wk-hit-idx]"))) {
      return;
    }
    scheduleClose();
  });

  containerEl.addEventListener("click", (e) => {
    const closeBtn = e.target?.closest?.("[data-wk-pop-close]");
    if (closeBtn) {
      e.preventDefault();
      closePopover();
      return;
    }
    const openDateBtn = e.target?.closest?.("[data-wk-open-date]");
    if (openDateBtn) {
      const dateStr = openDateBtn.dataset.wkOpenDate || "";
      closePopover();
      if (typeof containerEl._sfWeeklyOnOpen === "function") {
        containerEl._sfWeeklyOnOpen(dateStr);
      }
      return;
    }
    const hit = e.target?.closest?.("[data-wk-hit-idx]");
    if (hit) {
      const idx = Number(hit.dataset.wkHitIdx);
      if (!Number.isFinite(idx)) return;
      if (isPinned && activeIdx === idx) {
        closePopover();
      } else {
        openPopoverFor(idx, hit, { pin: true });
      }
    }
  });

  containerEl.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closePopover();
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      const hit = e.target?.closest?.("[data-wk-hit-idx]");
      if (hit) {
        e.preventDefault();
        const idx = Number(hit.dataset.wkHitIdx);
        if (Number.isFinite(idx)) {
          openPopoverFor(idx, hit, { pin: true });
        }
      }
    }
  });

  containerEl.addEventListener("focusin", (e) => {
    if (isPinned) return;
    const hit = e.target?.closest?.("[data-wk-hit-idx]");
    if (!hit) return;
    const idx = Number(hit.dataset.wkHitIdx);
    if (Number.isFinite(idx)) {
      openPopoverFor(idx, hit, { pin: false });
    }
  });

  document.addEventListener("click", (e) => {
    if (activeIdx === null) return;
    if (!containerEl.contains(e.target)) {
      closePopover();
    }
  });
}

