// Shared helper to aggregate actual student_results records across the last three
// chronological terms using SchoolFlow's exact grading rules (A 70%+, B 60%+, C 50%+,
// D 45%+, E 40%+, F <40%) and render a clean, responsive SVG line chart.

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

function parseAcademicYearStart(yearStr) {
  const match = /\b(19|20)\d{2}\b/.exec(String(yearStr || ""));
  return match ? Number(match[0]) : 0;
}

function parseTermOrder(termStr) {
  const normalized = String(termStr || "").trim().toLowerCase();
  if (normalized.includes("first") || /\b1(st)?\b/.test(normalized)) return 1;
  if (normalized.includes("second") || /\b2(nd)?\b/.test(normalized)) return 2;
  if (normalized.includes("third") || /\b3(rd)?\b/.test(normalized)) return 3;
  return 4;
}

function shortTermLabel(termStr) {
  const order = parseTermOrder(termStr);
  if (order === 1) return "First Term";
  if (order === 2) return "Second Term";
  if (order === 3) return "Third Term";
  return String(termStr || "Term").trim().slice(0, 16);
}

/**
 * Matches SchoolFlow's report-card grade bands exactly:
 * A 70%+, B 60%+, C 50%+, D 45%+, E 40%+, F below 40%.
 */
export function schoolFlowGradeBand(average) {
  if (average >= 70) return "A";
  if (average >= 60) return "B";
  if (average >= 50) return "C";
  if (average >= 45) return "D";
  if (average >= 40) return "E";
  return "F";
}

/**
 * Validates that a student_results row represents a complete, valid recorded score.
 * Never invents missing scores or coerces null/blank fields into 0.
 */
function extractValidPercentage(row) {
  if (!row || typeof row !== "object") return null;
  const year = String(row.academic_year || "").trim();
  const term = String(row.term || "").trim();
  const subject = String(row.subject || "").trim();
  if (!year || !term || !subject) return null;

  const hasVal = (v) => v !== null && v !== undefined && String(v).trim() !== "";

  if (hasVal(row.percentage)) {
    const pct = Number(row.percentage);
    if (Number.isFinite(pct) && pct >= 0 && pct <= 100) {
      return pct;
    }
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
 * Computes average percentage scores grouped by (academic_year, term)
 * from valid recorded subject results and returns the last three terms
 * in chronological order.
 */
export function computeLastThreeTermTrends(resultRows) {
  const groups = new Map();

  for (const row of Array.isArray(resultRows) ? resultRows : []) {
    const pct = extractValidPercentage(row);
    if (pct === null) continue;

    const year = String(row.academic_year).trim();
    const term = String(row.term).trim();
    const key = `${year.toLowerCase()}||${term.toLowerCase()}`;

    if (!groups.has(key)) {
      groups.set(key, {
        academicYear: year,
        term,
        shortLabel: shortTermLabel(term),
        yearOrder: parseAcademicYearStart(year),
        termOrder: parseTermOrder(term),
        latestCreatedAt: String(row.created_at || row.updated_at || ""),
        sum: 0,
        count: 0,
      });
    }

    const entry = groups.get(key);
    entry.sum += pct;
    entry.count += 1;
    const stamp = String(row.created_at || row.updated_at || "");
    if (stamp > entry.latestCreatedAt) entry.latestCreatedAt = stamp;
  }

  const ordered = [...groups.values()]
    .map((g) => {
      const average = Math.round((g.sum / g.count) * 10) / 10;
      return {
        academicYear: g.academicYear,
        term: g.term,
        shortLabel: g.shortLabel,
        yearOrder: g.yearOrder,
        termOrder: g.termOrder,
        latestCreatedAt: g.latestCreatedAt,
        average,
        grade: schoolFlowGradeBand(average),
        subjectCount: g.count,
      };
    })
    .sort((a, b) => {
      if (a.yearOrder !== b.yearOrder) return a.yearOrder - b.yearOrder;
      if (a.termOrder !== b.termOrder) return a.termOrder - b.termOrder;
      if (a.academicYear !== b.academicYear) {
        return a.academicYear.localeCompare(b.academicYear);
      }
      return a.latestCreatedAt.localeCompare(b.latestCreatedAt);
    });

  return ordered.slice(-3);
}

/**
 * Renders a responsive SVG line chart showing a student's average score
 * trends over the last three recorded terms.
 */
export function renderTermScoreTrendHtml(resultRows, { studentName = "Student", compact = false } = {}) {
  const terms = computeLastThreeTermTrends(resultRows);

  if (!terms.length) {
    return (
      '<div class="score-trend-empty">' +
        '<strong>No recorded term scores yet</strong>' +
        '<p class="muted">Once subject results are entered for this student, their average percentage across the last three terms will appear here.</p>' +
      "</div>"
    );
  }

  const latest = terms[terms.length - 1];
  const previous = terms.length > 1 ? terms[terms.length - 2] : null;
  let deltaText = "1 term recorded";
  let deltaClass = "trend-neutral";

  if (previous) {
    const diff = Math.round((latest.average - previous.average) * 10) / 10;
    if (diff > 0) {
      deltaText = `↑ +${diff.toFixed(1)}% vs prior term`;
      deltaClass = "trend-up";
    } else if (diff < 0) {
      deltaText = `↓ ${diff.toFixed(1)}% vs prior term`;
      deltaClass = "trend-down";
    } else {
      deltaText = "Steady vs prior term";
      deltaClass = "trend-neutral";
    }
  }

  const width = 560;
  const height = compact ? 176 : 200;
  const padLeft = 44;
  const padRight = 36;
  const padTop = 26;
  const padBottom = 46;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;
  const yFor = (val) => padTop + plotH - (Math.max(0, Math.min(100, val)) / 100) * plotH;

  const xPositions =
    terms.length === 1
      ? [padLeft + plotW / 2]
      : terms.map((_, idx) => padLeft + (idx / (terms.length - 1)) * plotW);

  const coords = terms.map((t, idx) => ({
    ...t,
    x: Math.round(xPositions[idx] * 10) / 10,
    y: Math.round(yFor(t.average) * 10) / 10,
  }));

  const gradId = "trendGrad-" + Math.random().toString(36).slice(2, 8);

  const ticks = [0, 25, 50, 75, 100];
  const gridLines = ticks
    .map((tick) => {
      const y = Math.round(yFor(tick) * 10) / 10;
      const dash = tick === 0 ? "" : ' stroke-dasharray="3 3"';
      return (
        `<line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="#e4e7ec" stroke-width="1"${dash} />` +
        `<text x="${padLeft - 8}" y="${y + 3.5}" text-anchor="end" fill="#667085" font-size="10.5" font-family="JetBrains Mono, ui-monospace, monospace" style="font-variant-numeric:tabular-nums">${tick}%</text>`
      );
    })
    .join("");

  let lineAndArea = "";
  if (coords.length >= 2) {
    const linePoints = coords.map((c) => `${c.x},${c.y}`).join(" ");
    const baselineY = Math.round(yFor(0) * 10) / 10;
    const areaPath =
      `M ${coords[0].x} ${baselineY} ` +
      coords.map((c) => `L ${c.x} ${c.y}`).join(" ") +
      ` L ${coords[coords.length - 1].x} ${baselineY} Z`;

    lineAndArea =
      `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">` +
      `<stop offset="0%" stop-color="#241e5c" stop-opacity="0.12" />` +
      `<stop offset="100%" stop-color="#241e5c" stop-opacity="0.01" />` +
      `</linearGradient></defs>` +
      `<path d="${areaPath}" fill="url(#${gradId})" />` +
      `<polyline points="${linePoints}" fill="none" stroke="#241e5c" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />`;
  }

  const pointsSvg = coords
    .map((c) => {
      const labelY = c.y < padTop + 20 ? c.y + 19 : c.y - 12;
      const tooltip = `${c.term} (${c.academicYear}): ${c.average.toFixed(1)}% (Grade ${c.grade}) across ${c.subjectCount} subject${c.subjectCount === 1 ? "" : "s"}`;
      return (
        `<g>` +
          `<circle cx="${c.x}" cy="${c.y}" r="5" fill="#ffffff" stroke="#241e5c" stroke-width="2.5"><title>${esc(tooltip)}</title></circle>` +
          `<text x="${c.x}" y="${labelY}" text-anchor="middle" fill="#101828" font-size="11.5" font-weight="700" font-family="JetBrains Mono, ui-monospace, monospace" style="font-variant-numeric:tabular-nums">${c.average.toFixed(1)}%</text>` +
          `<text x="${c.x}" y="${height - 22}" text-anchor="middle" fill="#101828" font-size="11" font-weight="600">${esc(c.shortLabel)}</text>` +
          `<text x="${c.x}" y="${height - 7}" text-anchor="middle" fill="#667085" font-size="10" style="font-variant-numeric:tabular-nums">${esc(c.academicYear)} · ${c.subjectCount} subj · ${esc(c.grade)}</text>` +
        `</g>`
      );
    })
    .join("");

  const ariaSummary = coords
    .map((c) => `${c.term} ${c.academicYear}: ${c.average.toFixed(1)}% (Grade ${c.grade})`)
    .join(", ");

  const footerNote =
    coords.length === 1
      ? '<p class="score-trend-note">One term recorded so far. Results entered in additional terms will connect automatically as a trend line.</p>'
      : "";

  return (
    '<div class="score-trend-box">' +
      '<div class="score-trend-head">' +
        '<div>' +
          '<strong>Academic score trend (last 3 terms)</strong>' +
          '<span class="score-trend-sub">Average percentage from recorded subject scores</span>' +
        '</div>' +
        '<div class="score-trend-meta">' +
          `<span class="score-trend-latest">Latest: ${latest.average.toFixed(1)}% (${esc(latest.grade)})</span>` +
          '<span aria-hidden="true">·</span>' +
          `<span class="${deltaClass}">${esc(deltaText)}</span>` +
        '</div>' +
      '</div>' +
      `<svg class="score-trend-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(studentName)} average score trend over last ${coords.length} term(s): ${esc(ariaSummary)}">` +
        gridLines +
        lineAndArea +
        pointsSvg +
      "</svg>" +
      footerNote +
    "</div>"
  );
}
