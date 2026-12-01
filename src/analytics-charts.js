/* SchoolFlow Analytics Centre — Native SVG Visualization Primitives
 * Zero-dependency, responsive SVG charts matching SchoolFlow's crisp SaaS palette,
 * tabular numerals, floating tooltips (hover + focus + touch), and honest empty states.
 */

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));

export function renderAnalyticsSkeletonHtml() {
  return (
    '<div class="ac-skeleton-wrap" aria-busy="true" aria-label="Loading analytics">' +
    '<div class="ac-kpi-grid">' +
    '<div class="ac-skeleton-card"></div>'.repeat(4) +
    "</div>" +
    '<div class="ac-two-col">' +
    '<div class="ac-skeleton-panel"></div>' +
    '<div class="ac-skeleton-panel"></div>' +
    "</div>" +
    "</div>"
  );
}

export function renderEmptyCardHtml({ title, body, actionLabel = "", actionTab = "", tone = "blue" }) {
  return (
    '<div class="att-chart-empty ac-empty-compact">' +
    `<div class="att-chart-empty-icon att-empty-${esc(tone)}" aria-hidden="true">` +
    '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>' +
    "</div>" +
    `<strong>${esc(title)}</strong>` +
    `<p>${esc(body)}</p>` +
    (actionLabel && actionTab
      ? `<button type="button" class="btn-sm" data-ac-jump="${esc(actionTab)}">${esc(actionLabel)}</button>`
      : "") +
    "</div>"
  );
}

/**
 * Horizontal Ranked Progress Bar Chart (ideal for Class Attendance, Class Fee Collection,
 * Subject Benchmarks, Expense Categories, Guardian Linkage by Class).
 */
export function renderHorizontalRankedBarsHtml(
  items = [],
  {
    maxValue = 100,
    unit = "%",
    formatValue = null,
    colorFn = null,
    emptyTitle = "No data yet",
    emptyBody = "Records will appear here once entered.",
  } = {}
) {
  if (!items.length) {
    return renderEmptyCardHtml({ title: emptyTitle, body: emptyBody });
  }
  const ceiling = maxValue > 0 ? maxValue : Math.max(1, ...items.map((i) => Number(i.value) || 0));

  return (
    '<div class="ac-ranked-list">' +
    items
      .map((item) => {
        const val = Math.max(0, Number(item.value) || 0);
        const pct = Math.max(2, Math.min(100, (val / ceiling) * 100));
        const color = colorFn
          ? colorFn(item)
          : unit === "%"
          ? val >= 80
            ? "#16A34A"
            : val >= 60
            ? "#2563EB"
            : val >= 45
            ? "#D97706"
            : "#DC2626"
          : "#2563EB";
        const displayVal = formatValue ? formatValue(val, item) : `${val}${unit}`;
        return (
          '<div class="ac-ranked-row">' +
          '<div class="ac-ranked-head">' +
          `<span class="ac-ranked-label" title="${esc(item.label)}">${esc(item.label)}</span>` +
          '<span class="ac-ranked-right">' +
          (item.meta ? `<span class="ac-ranked-meta">${esc(item.meta)}</span>` : "") +
          `<strong class="ac-ranked-val tabular">${esc(displayVal)}</strong>` +
          "</span>" +
          "</div>" +
          '<div class="ac-ranked-track">' +
          `<span class="ac-ranked-fill" style="width:${pct.toFixed(1)}%;background:${esc(color)}"></span>` +
          "</div>" +
          "</div>"
        );
      })
      .join("") +
    "</div>"
  );
}

/**
 * Grade Distribution Histogram (A / B / C / D / E / F)
 */
export function renderGradeDistributionHtml(distribution = []) {
  const total = distribution.reduce((s, d) => s + (d.count || 0), 0);
  if (!total) {
    return renderEmptyCardHtml({
      title: "No graded scores for this period",
      body: "Enter subject CA and examination scores to view the school grade curve.",
      actionLabel: "Open Results",
      actionTab: "results",
      tone: "indigo",
    });
  }

  const colors = {
    A: "#16A34A",
    B: "#2563EB",
    C: "#4F46E5",
    D: "#D97706",
    E: "#EA580C",
    F: "#DC2626",
  };
  const bands = { A: "70%+", B: "60–69%", C: "50–59%", D: "45–49%", E: "40–44%", F: "<40%" };
  const maxCount = Math.max(1, ...distribution.map((d) => d.count));

  const W = 460;
  const H = 200;
  const padL = 24;
  const padR = 24;
  const padT = 26;
  const padB = 42;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;
  const slotW = plotW / distribution.length;
  const barW = Math.min(44, slotW * 0.56);

  const bars = distribution
    .map((d, i) => {
      const cx = padL + i * slotW + slotW / 2;
      const x = cx - barW / 2;
      const h = d.count > 0 ? Math.max(6, (d.count / maxCount) * plotH) : 2;
      const y = baseY - h;
      const color = colors[d.grade] || "#4F46E5";
      return (
        `<g class="sf-chart-bar-group" tabindex="0" role="graphics-symbol"` +
        ` data-tip-title="Grade ${esc(d.grade)} (${esc(bands[d.grade] || "")})"` +
        ` data-tip-value="${esc(d.count)} score${d.count === 1 ? "" : "s"} (${esc(d.pct)}%)"` +
        ` data-tip-meta="Out of ${esc(total)} recorded subject scores"` +
        ` data-tip-tone="${d.grade === "A" ? "green" : d.grade === "F" ? "amber" : "indigo"}">` +
        `<rect x="${x.toFixed(1)}" y="${padT}" width="${barW.toFixed(1)}" height="${plotH}" rx="7" fill="#F8FAFC"/>` +
        `<rect class="sf-bar-rect" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="7" fill="${color}"/>` +
        `<text x="${cx.toFixed(1)}" y="${Math.max(14, y - 7).toFixed(1)}" text-anchor="middle" fill="#0F172A" font-size="11" font-weight="700" font-family="JetBrains Mono, ui-monospace, monospace">${esc(d.count)}</text>` +
        `<text x="${cx.toFixed(1)}" y="${baseY + 17}" text-anchor="middle" fill="#0F172A" font-size="12" font-weight="700" font-family="Plus Jakarta Sans, sans-serif">${esc(d.grade)}</text>` +
        `<text x="${cx.toFixed(1)}" y="${baseY + 32}" text-anchor="middle" fill="#64748B" font-size="9.5" font-family="DM Sans, sans-serif">${esc(bands[d.grade] || "")}</text>` +
        "</g>"
      );
    })
    .join("");

  return (
    '<div class="sf-tooltip-host">' +
    `<svg class="ac-svg-chart sf-anim-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grade distribution histogram across grades A through F">` +
    `<line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="#DFE6F0" stroke-width="1"/>` +
    bars +
    "</svg>" +
    '<div class="sf-chart-tooltip hidden" role="tooltip" aria-hidden="true"></div>' +
    "</div>"
  );
}

/**
 * Day-of-Week Attendance Heatmap (Mon–Fri)
 */
export function renderWeekdayHeatmapHtml(days = []) {
  const hasAny = days.some((d) => d.total > 0);
  if (!hasAny) {
    return renderEmptyCardHtml({
      title: "No weekday attendance pattern yet",
      body: "Weekday attendance patterns appear automatically once daily registers are saved.",
    });
  }

  return (
    '<div class="ac-heatmap-grid">' +
    days
      .map((d) => {
        let tone = "is-empty";
        if (d.rate !== null) {
          if (d.rate >= 90) tone = "is-high";
          else if (d.rate >= 80) tone = "is-good";
          else if (d.rate >= 70) tone = "is-warn";
          else tone = "is-low";
        }
        return (
          `<div class="ac-heat-cell ${tone}">` +
          `<span class="ac-heat-day">${esc(d.label)}</span>` +
          `<strong class="ac-heat-val tabular">${d.rate !== null ? esc(d.rate.toFixed(1) + "%") : "—"}</strong>` +
          `<span class="ac-heat-sub tabular">${d.total > 0 ? esc(d.total + " marks") : "No sessions"}</span>` +
          "</div>"
        );
      })
      .join("") +
    "</div>"
  );
}

/**
 * Grouped Monthly Cashflow Bar Chart (Cash In vs Cash Out)
 */
export function renderCashflowGroupedBarsHtml(months = [], currencySymbol = "₦") {
  if (!months.length) {
    return renderEmptyCardHtml({
      title: "No posted cashflow entries yet",
      body: "Posted fee payments, other income, paid expenses, and salary disbursements will plot here by month.",
      actionLabel: "Open Finance Ledger",
      actionTab: "finance",
      tone: "emerald",
    });
  }

  const fmtCompact = (n) => {
    const abs = Math.abs(n);
    if (abs >= 1e6) return currencySymbol + (n / 1e6).toFixed(1) + "M";
    if (abs >= 1e3) return currencySymbol + (n / 1e3).toFixed(0) + "k";
    return currencySymbol + Math.round(n).toLocaleString("en-NG");
  };
  const fmtFull = (n) =>
    (n < 0 ? "-" : "") + currencySymbol + Math.abs(Math.round(n)).toLocaleString("en-NG");

  const maxVal = Math.max(1, ...months.flatMap((m) => [m.inflow, m.outflow]));
  const W = 580;
  const H = 232;
  const padL = 62;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;

  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const grid = ticks
    .map((t) => {
      const y = baseY - t * plotH;
      return (
        `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${W - padR}" y2="${y.toFixed(1)}" stroke="${t === 0 ? "#DFE6F0" : "#EEF2F7"}" stroke-width="1"${t === 0 ? "" : ' stroke-dasharray="3 3"'}/>` +
        `<text x="${padL - 8}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#64748B" font-size="10.5" font-family="JetBrains Mono, ui-monospace, monospace">${esc(fmtCompact(maxVal * t))}</text>`
      );
    })
    .join("");

  const slotW = plotW / months.length;
  const pairGap = 5;
  const barW = Math.min(24, Math.max(10, (slotW * 0.62 - pairGap) / 2));

  const groups = months
    .map((m, idx) => {
      const cx = padL + idx * slotW + slotW / 2;
      const inH = m.inflow > 0 ? Math.max(3, (m.inflow / maxVal) * plotH) : 0;
      const outH = m.outflow > 0 ? Math.max(3, (m.outflow / maxVal) * plotH) : 0;
      const xIn = cx - pairGap / 2 - barW;
      const xOut = cx + pairGap / 2;
      const netLabel = (m.net >= 0 ? "+" : "") + fmtFull(m.net);

      return (
        `<g class="sf-chart-bar-group" tabindex="0" role="graphics-symbol"` +
        ` data-tip-title="${esc(m.label)}"` +
        ` data-tip-value="Net ${esc(netLabel)}"` +
        ` data-tip-meta="Inflow ${esc(fmtFull(m.inflow))} · Outflow ${esc(fmtFull(m.outflow))}"` +
        ` data-tip-tone="${m.net >= 0 ? "green" : "amber"}">` +
        `<rect x="${(cx - slotW / 2 + 4).toFixed(1)}" y="${padT}" width="${(slotW - 8).toFixed(1)}" height="${plotH}" rx="6" fill="transparent"/>` +
        (inH > 0
          ? `<rect class="sf-bar-rect" x="${xIn.toFixed(1)}" y="${(baseY - inH).toFixed(1)}" width="${barW.toFixed(1)}" height="${inH.toFixed(1)}" rx="5" fill="#16A34A"/>`
          : "") +
        (outH > 0
          ? `<rect class="sf-bar-rect" x="${xOut.toFixed(1)}" y="${(baseY - outH).toFixed(1)}" width="${barW.toFixed(1)}" height="${outH.toFixed(1)}" rx="5" fill="#DC2626"/>`
          : "") +
        `<text x="${cx.toFixed(1)}" y="${baseY + 18}" text-anchor="middle" fill="#334155" font-size="11" font-weight="600" font-family="DM Sans, sans-serif">${esc(m.label)}</text>` +
        "</g>"
      );
    })
    .join("");

  return (
    '<div class="sf-tooltip-host">' +
    `<svg class="ac-svg-chart sf-anim-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly cashflow inflows versus outflows chart">` +
    grid +
    groups +
    "</svg>" +
    '<div class="sf-chart-tooltip hidden" role="tooltip" aria-hidden="true"></div>' +
    "</div>" +
    '<div class="chart-inline-legend">' +
    '<span><i style="background:#16A34A"></i>Cash Inflows (Fees &amp; Income)</span>' +
    '<span><i style="background:#DC2626"></i>Cash Outflows (Paid Expenses &amp; Payroll)</span>' +
    "</div>"
  );
}

/**
 * Multi-Segment Donut Chart (Payment Method Mix, Staff Role Composition, Message Split)
 */
export function renderSegmentedDonutHtml(
  segments = [],
  { centerValue = "0", centerLabel = "Total", formatValue = (v) => String(v), emptyTitle = "No data yet", emptyBody = "Data will appear once records exist." } = {}
) {
  const valid = (segments || []).filter((s) => Number(s.value) > 0);
  const total = valid.reduce((sum, s) => sum + Number(s.value), 0);
  if (!valid.length || total <= 0) {
    return renderEmptyCardHtml({ title: emptyTitle, body: emptyBody });
  }

  const palette = ["#2563EB", "#16A34A", "#7C3AED", "#D97706", "#0EA5E9", "#DC2626"];
  const size = 168;
  const cx = size / 2;
  const cy = size / 2;
  const r = 60;
  const strokeW = 18;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const arcs = valid
    .map((seg, i) => {
      const ratio = Number(seg.value) / total;
      const len = ratio * circ;
      const gap = valid.length > 1 ? 2.5 : 0;
      const color = seg.color || palette[i % palette.length];
      const pct = Math.round(ratio * 1000) / 10;
      const arc =
        `<circle class="sf-donut-arc" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${esc(color)}" stroke-width="${strokeW}"` +
        ` stroke-dasharray="${Math.max(1, len - gap).toFixed(1)} ${circ.toFixed(1)}"` +
        ` stroke-dashoffset="${(-offset).toFixed(1)}" transform="rotate(-90 ${cx} ${cy})" tabindex="0" role="graphics-symbol"` +
        ` data-tip-title="${esc(seg.label)}" data-tip-value="${esc(formatValue(seg.value))}" data-tip-meta="${esc(pct + "% of total")}" data-tip-tone="blue"/>`;
      offset += len;
      return { arc, seg, color, pct };
    });

  const legend = arcs
    .map(
      ({ seg, color, pct }) =>
        '<div class="ac-donut-row">' +
        `<span class="ac-donut-label"><i style="background:${esc(color)}"></i>${esc(seg.label)}</span>` +
        `<strong class="tabular">${esc(formatValue(seg.value))} <span>(${esc(pct)}%)</span></strong>` +
        "</div>"
    )
    .join("");

  return (
    '<div class="ac-donut-split">' +
    '<div class="sf-tooltip-host ac-donut-wrap">' +
    `<svg class="ac-donut-svg sf-anim-chart" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(centerLabel)}: ${esc(centerValue)}">` +
    `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#EEF2F7" stroke-width="${strokeW}"/>` +
    arcs.map((a) => a.arc).join("") +
    `<text x="${cx}" y="${cy - 2}" text-anchor="middle" fill="#0F172A" font-size="21" font-weight="700" font-family="Plus Jakarta Sans, sans-serif">${esc(centerValue)}</text>` +
    `<text x="${cx}" y="${cy + 15}" text-anchor="middle" fill="#64748B" font-size="10.5" font-family="DM Sans, sans-serif">${esc(centerLabel)}</text>` +
    "</svg>" +
    '<div class="sf-chart-tooltip hidden" role="tooltip" aria-hidden="true"></div>' +
    "</div>" +
    `<div class="ac-donut-legend">${legend}</div>` +
    "</div>"
  );
}

/**
 * Simple Vertical Count Bar Chart (e.g. Monthly Intake Growth, Age Cohorts)
 */
export function renderVerticalCountBarsHtml(
  items = [],
  { color = "#4F46E5", unitLabel = "students", emptyTitle = "No records yet", emptyBody = "Entries will appear here automatically." } = {}
) {
  if (!items.length || items.every((i) => (Number(i.value) || 0) === 0)) {
    return renderEmptyCardHtml({ title: emptyTitle, body: emptyBody });
  }

  const maxVal = Math.max(1, ...items.map((i) => Number(i.value) || 0));
  const W = 520;
  const H = 204;
  const padL = 34;
  const padR = 14;
  const padT = 24;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const baseY = padT + plotH;
  const slotW = plotW / items.length;
  const barW = Math.min(40, Math.max(16, slotW * 0.54));

  const bars = items
    .map((item, idx) => {
      const val = Math.max(0, Number(item.value) || 0);
      const cx = padL + idx * slotW + slotW / 2;
      const x = cx - barW / 2;
      const h = val > 0 ? Math.max(5, (val / maxVal) * plotH) : 2;
      const y = baseY - h;
      return (
        `<g class="sf-chart-bar-group" tabindex="0" role="graphics-symbol"` +
        ` data-tip-title="${esc(item.fullLabel || item.label)}"` +
        ` data-tip-value="${esc(val)} ${esc(unitLabel)}"` +
        ` data-tip-meta="${esc(item.meta || "")}" data-tip-tone="indigo">` +
        `<rect x="${x.toFixed(1)}" y="${padT}" width="${barW.toFixed(1)}" height="${plotH}" rx="6" fill="#F8FAFC"/>` +
        `<rect class="sf-bar-rect" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="6" fill="${esc(item.color || color)}"/>` +
        `<text x="${cx.toFixed(1)}" y="${Math.max(14, y - 6).toFixed(1)}" text-anchor="middle" fill="#0F172A" font-size="11" font-weight="700" font-family="JetBrains Mono, ui-monospace, monospace">${esc(val)}</text>` +
        `<text x="${cx.toFixed(1)}" y="${baseY + 18}" text-anchor="middle" fill="#334155" font-size="10.5" font-weight="600" font-family="DM Sans, sans-serif">${esc(item.label)}</text>` +
        "</g>"
      );
    })
    .join("");

  return (
    '<div class="sf-tooltip-host">' +
    `<svg class="ac-svg-chart sf-anim-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Vertical distribution chart">` +
    `<line x1="${padL}" y1="${baseY}" x2="${W - padR}" y2="${baseY}" stroke="#DFE6F0" stroke-width="1"/>` +
    bars +
    "</svg>" +
    '<div class="sf-chart-tooltip hidden" role="tooltip" aria-hidden="true"></div>' +
    "</div>"
  );
}

/**
 * CA vs Exam Dual Comparison Rows (Highlights continuous assessment vs exam performance gap)
 */
export function renderCaVsExamBarsHtml(subjects = []) {
  const valid = (subjects || []).filter((s) => s.caAvg !== null && s.examAvg !== null).slice(0, 8);
  if (!valid.length) {
    return renderEmptyCardHtml({
      title: "No CA vs Exam breakdown yet",
      body: "Subject scores with both CA and Exam entries will show comparative readiness here.",
    });
  }

  return (
    '<div class="ac-dual-list">' +
    valid
      .map(
        (s) =>
          '<div class="ac-dual-row">' +
          '<div class="ac-dual-head">' +
          `<strong>${esc(s.subject)}</strong>` +
          `<span class="ac-dual-meta tabular">CA ${esc(s.caAvg)}% · Exam ${esc(s.examAvg)}%` +
          (s.gap !== null && Math.abs(s.gap) >= 10
            ? ` <em class="${s.gap > 0 ? "is-warn" : "is-good"}">(${s.gap > 0 ? "−" : "+"}${esc(Math.abs(s.gap).toFixed(0))}pt exam)</em>`
            : "") +
          "</span>" +
          "</div>" +
          '<div class="ac-dual-bars">' +
          `<div class="ac-dual-track"><span style="width:${Math.min(100, s.caAvg)}%;background:#4F46E5"></span></div>` +
          `<div class="ac-dual-track"><span style="width:${Math.min(100, s.examAvg)}%;background:#0EA5E9"></span></div>` +
          "</div>" +
          "</div>"
      )
      .join("") +
    '<div class="chart-inline-legend">' +
    '<span><i style="background:#4F46E5"></i>CA Score %</span>' +
    '<span><i style="background:#0EA5E9"></i>Exam Score %</span>' +
    "</div>" +
    "</div>"
  );
}

/**
 * Pipeline / Funnel Tiles (Admissions funnel, Expense approval stages)
 */
export function renderPipelineStripHtml(stages = []) {
  return (
    '<div class="ac-pipeline-grid">' +
    stages
      .map(
        (st) =>
          `<div class="ac-pipe-card ac-pipe-${esc(st.tone || "neutral")}">` +
          `<span class="ac-pipe-label">${esc(st.label)}</span>` +
          `<strong class="ac-pipe-val tabular">${esc(st.value)}</strong>` +
          (st.sub ? `<span class="ac-pipe-sub">${esc(st.sub)}</span>` : "") +
          "</div>"
      )
      .join("") +
    "</div>"
  );
}

/**
 * Compact Embedded Mini-Analytics Strip (reused across Attendance, Results, Fees, Finance, Admissions, Classes, Staff, Parents)
 */
export function renderMiniStripHtml(metrics = [], { analyticsSection = "", analyticsLabel = "Deep dive in Analytics →" } = {}) {
  if (!metrics.length) return "";
  return (
    '<div class="ac-mini-strip">' +
    '<div class="ac-mini-metrics">' +
    metrics
      .map(
        (m) =>
          `<div class="ac-mini-item${m.tone ? " is-" + esc(m.tone) : ""}">` +
          `<span class="ac-mini-label">${esc(m.label)}</span>` +
          `<strong class="ac-mini-value tabular">${esc(m.value)}</strong>` +
          (m.sub ? `<span class="ac-mini-sub">${esc(m.sub)}</span>` : "") +
          "</div>"
      )
      .join("") +
    "</div>" +
    (analyticsSection
      ? `<button type="button" class="ac-mini-link" data-open-analytics="${esc(analyticsSection)}">${esc(analyticsLabel)}</button>`
      : "") +
    "</div>"
  );
}
