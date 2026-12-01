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

  const showTip = (target, pointerEvent) => {
    const host = target.closest(".sf-tooltip-host");
    const tip = host?.querySelector(".sf-chart-tooltip");
    if (!host || !tip) return;

    const title = target.getAttribute("data-tip-title") || "";
    const val = target.getAttribute("data-tip-value") || "";
    const meta = target.getAttribute("data-tip-meta") || "";
    const tone = target.getAttribute("data-tip-tone") || "blue";

    tip.innerHTML =
      '<div class="sf-tip-title">' +
      esc(title) +
      "</div>" +
      '<div class="sf-tip-value sf-tip-' +
      esc(tone) +
      '">' +
      esc(val) +
      "</div>" +
      (meta ? '<div class="sf-tip-meta">' + esc(meta) + "</div>" : "");

    tip.classList.remove("hidden");
    tip.setAttribute("aria-hidden", "false");

    const hostRect = host.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    const anchorX = pointerEvent
      ? pointerEvent.clientX - hostRect.left
      : targetRect.left - hostRect.left + targetRect.width / 2;
    const anchorY = pointerEvent
      ? pointerEvent.clientY - hostRect.top
      : targetRect.top - hostRect.top;

    const tipW = tip.offsetWidth || 180;
    const tipH = tip.offsetHeight || 64;
    const left = Math.max(8, Math.min(hostRect.width - tipW - 8, anchorX - tipW / 2));
    const aboveTop = anchorY - tipH - 14;
    const top = aboveTop >= 4 ? aboveTop : Math.min(Math.max(4, hostRect.height - tipH - 4), anchorY + 16);

    tip.style.left = left.toFixed(0) + "px";
    tip.style.top = top.toFixed(0) + "px";
  };

  const hideAll = () => {
    containerEl.querySelectorAll(".sf-chart-tooltip").forEach((tip) => {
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
