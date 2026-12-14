import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  ComposedChart,
  Area,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";

const rootCache = new WeakMap();

function formatMoneyShort(value, symbol = "₦") {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return `${symbol}0`;
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return `${symbol}${(num / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${symbol}${Math.round(num / 1_000)}k`;
  return `${symbol}${Math.round(num).toLocaleString("en-NG")}`;
}

function formatMoneyFull(value, symbol = "₦") {
  const num = Number(value || 0);
  if (!Number.isFinite(num)) return `${symbol}0.00`;
  return `${symbol}${num.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function CustomTooltip({ active, payload, label, symbol }) {
  if (!active || !Array.isArray(payload) || !payload.length) return null;
  const rowPayload = payload[0]?.payload || null;
  return (
    <div className="sf-recharts-tooltip">
      {label ? <div className="sf-recharts-tooltip-title">{label}</div> : null}
      {payload.map((entry, idx) => (
        <div key={`${entry.name}-${idx}`} className="sf-recharts-tooltip-row">
          <span className="sf-recharts-dot" style={{ background: entry.color || "#1d4ed8" }} />
          <span>{entry.name}:</span>
          <strong>
            {entry.dataKey === "count"
              ? `${entry.value} ${Number(entry.value) === 1 ? "receipt" : "receipts"}`
              : formatMoneyFull(entry.value, symbol)}
          </strong>
        </div>
      ))}
      {rowPayload && typeof rowPayload.count === "number" && !payload.some((p) => p.dataKey === "count") ? (
        <div className="sf-recharts-tooltip-sub">
          {rowPayload.count} {rowPayload.count === 1 ? "receipt" : "receipts"}
          {rowPayload.avgReceipt > 0 ? ` · Avg ${formatMoneyFull(rowPayload.avgReceipt, symbol)}` : ""}
        </div>
      ) : null}
    </div>
  );
}

function FinanceCollectionCharts({ stats, currencySymbol = "₦", canExport = false, onExportCsv, onExportPdf }) {
  const defaultBreakdown =
    stats?.byChannel?.length
      ? "channel"
      : stats?.byClass?.length
      ? "class"
      : "term";
  const [breakdownMode, setBreakdownMode] = useState(defaultBreakdown);
  const [trendGranularity, setTrendGranularity] = useState("monthly");

  if (!stats || !stats.hasData) {
    return (
      <div className="sf-finance-charts-shell">
        <div className="sf-finance-charts-empty">
          <strong>Fee collection statistics &amp; trends</strong>
          <p className="muted">
            Visual collection breakdowns and monthly/weekly trends will appear here automatically once school fee bills or payment receipts are recorded.
          </p>
        </div>
      </div>
    );
  }

  const byTerm = Array.isArray(stats.byTerm) ? stats.byTerm : [];
  const byWeek = Array.isArray(stats.byWeek) ? stats.byWeek : [];
  const byMonth = Array.isArray(stats.byMonth) ? stats.byMonth : [];
  const trendSummary = stats.trendSummary || {};

  const activeBreakdown =
    breakdownMode === "channel" && !stats.byChannel.length && stats.byClass.length
      ? "class"
      : breakdownMode === "term" && !byTerm.length && stats.byClass.length
      ? "class"
      : breakdownMode;

  const activeTrendSeries =
    trendGranularity === "weekly" && byWeek.length > 0
      ? byWeek
      : byMonth.length > 0
      ? byMonth
      : byWeek;

  const isWeeklyActive = trendGranularity === "weekly" && byWeek.length > 0;

  const donutData =
    stats.totalBilled > 0
      ? stats.byStatus
      : [{ name: "Collected", value: Math.max(1, stats.postedPaymentSum), color: "#059669" }];

  const changePct = typeof trendSummary.changePct === "number" ? trendSummary.changePct : null;
  const changeTone = changePct === null ? "" : changePct >= 0 ? "is-good" : "is-warn";

  return (
    <div className="sf-finance-charts-shell">
      <div className="sf-finance-charts-header">
        <div>
          <h3>School fee collection statistics &amp; trends</h3>
          <p className="muted">
            Live analytics across {stats.recordCount} fee {stats.recordCount === 1 ? "bill" : "bills"} and{" "}
            {stats.postedReceipts} posted {stats.postedReceipts === 1 ? "receipt" : "receipts"}
            {stats.reversedCount > 0 ? ` (${stats.reversedCount} reversed excluded)` : ""}.
          </p>
        </div>
        {canExport ? (
          <div className="sf-export-btn-group">
            <button type="button" className="secondary btn-sm" onClick={onExportCsv}>
              Export Payments CSV
            </button>
            <button type="button" className="secondary btn-sm" onClick={onExportPdf}>
              Export Payments PDF
            </button>
          </div>
        ) : null}
      </div>

      {/* Row 1: Collection Progress Donut + Interactive Breakdown Bar Chart */}
      <div className="sf-finance-charts-grid">
        <div className="sf-finance-chart-card">
          <div className="sf-chart-card-head">
            <div>
              <h4>Collection progress</h4>
              <span className="muted">Collected vs. outstanding balance</span>
            </div>
            <strong className="sf-chart-rate-badge">{stats.collectionRatePct}%</strong>
          </div>

          <div className="sf-chart-donut-wrap">
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie
                  data={donutData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={64}
                  outerRadius={88}
                  paddingAngle={2}
                  stroke="none"
                >
                  {donutData.map((entry, idx) => (
                    <Cell key={`cell-${idx}`} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip content={<CustomTooltip symbol={currencySymbol} />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="sf-chart-donut-center" aria-hidden="true">
              <span>Collected</span>
              <strong>{formatMoneyShort(stats.totalCollected, currencySymbol)}</strong>
              <small>of {formatMoneyShort(stats.totalBilled, currencySymbol)}</small>
            </div>
          </div>

          <div className="sf-chart-status-rows">
            <div className="sf-chart-balance-pair">
              <div>
                <span>Net collected</span>
                <strong className="is-good">{formatMoneyFull(stats.totalCollected, currencySymbol)}</strong>
              </div>
              <div>
                <span>Outstanding</span>
                <strong className="is-warn">{formatMoneyFull(stats.totalOutstanding, currencySymbol)}</strong>
              </div>
            </div>
            <div className="sf-chart-legend-list">
              {stats.statusCounts.map((s) => (
                <div key={s.key} className="sf-chart-legend-item">
                  <span className="sf-recharts-dot" style={{ background: s.color }} />
                  <span>{s.label}</span>
                  <strong>{s.count}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="sf-finance-chart-card">
          <div className="sf-chart-card-head">
            <div>
              <h4>
                {activeBreakdown === "channel"
                  ? "Collections by payment channel"
                  : activeBreakdown === "class"
                  ? "Collection breakdown by class"
                  : "Collection breakdown by term"}
              </h4>
              <span className="muted">
                {activeBreakdown === "channel"
                  ? "Net posted receipts grouped by channel"
                  : activeBreakdown === "class"
                  ? "Collected vs. outstanding per class"
                  : "Collected vs. outstanding per academic term"}
              </span>
            </div>
            <div className="sf-chart-mode-tabs" role="tablist" aria-label="Fee breakdown view">
              <button
                type="button"
                role="tab"
                aria-selected={activeBreakdown === "channel"}
                className={activeBreakdown === "channel" ? "is-active" : ""}
                onClick={() => setBreakdownMode("channel")}
              >
                Channel
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeBreakdown === "class"}
                className={activeBreakdown === "class" ? "is-active" : ""}
                onClick={() => setBreakdownMode("class")}
              >
                Class
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeBreakdown === "term"}
                className={activeBreakdown === "term" ? "is-active" : ""}
                onClick={() => setBreakdownMode("term")}
              >
                Term
              </button>
            </div>
          </div>

          <div className="sf-chart-bar-wrap">
            {activeBreakdown === "channel" && stats.byChannel.length > 0 ? (
              <ResponsiveContainer width="100%" height={270}>
                <BarChart data={stats.byChannel} margin={{ top: 10, right: 12, left: 4, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 12, fill: "#475569" }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={(v) => formatMoneyShort(v, currencySymbol)}
                    tick={{ fontSize: 11.5, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <Tooltip content={<CustomTooltip symbol={currencySymbol} />} />
                  <Bar dataKey="amount" name="Net Collected" fill="#1e3a8a" radius={[6, 6, 0, 0]} maxBarSize={44} />
                </BarChart>
              </ResponsiveContainer>
            ) : activeBreakdown === "class" && stats.byClass.length > 0 ? (
              <ResponsiveContainer width="100%" height={270}>
                <BarChart data={stats.byClass} margin={{ top: 10, right: 12, left: 4, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11.5, fill: "#475569" }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={(v) => formatMoneyShort(v, currencySymbol)}
                    tick={{ fontSize: 11.5, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <Tooltip content={<CustomTooltip symbol={currencySymbol} />} />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar dataKey="collected" name="Collected" stackId="a" fill="#059669" radius={[0, 0, 0, 0]} maxBarSize={38} />
                  <Bar dataKey="outstanding" name="Outstanding" stackId="a" fill="#cbd5e1" radius={[6, 6, 0, 0]} maxBarSize={38} />
                </BarChart>
              </ResponsiveContainer>
            ) : activeBreakdown === "term" && byTerm.length > 0 ? (
              <ResponsiveContainer width="100%" height={270}>
                <BarChart data={byTerm} margin={{ top: 10, right: 12, left: 4, bottom: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11.5, fill: "#475569" }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={(v) => formatMoneyShort(v, currencySymbol)}
                    tick={{ fontSize: 11.5, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <Tooltip content={<CustomTooltip symbol={currencySymbol} />} />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Bar dataKey="collected" name="Collected" stackId="t" fill="#0f766e" radius={[0, 0, 0, 0]} maxBarSize={42} />
                  <Bar dataKey="outstanding" name="Outstanding" stackId="t" fill="#cbd5e1" radius={[6, 6, 0, 0]} maxBarSize={42} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="sf-chart-no-series">
                <p className="muted">No posted receipts recorded for this breakdown view yet.</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: Dedicated Full-Width Fee Collection Trends Chart (Period + Cumulative Trajectory) */}
      <div className="sf-finance-chart-card sf-finance-trend-card">
        <div className="sf-chart-card-head">
          <div>
            <h4>Fee collection trends</h4>
            <span className="muted">
              {isWeeklyActive
                ? "Weekly net fee inflows paired with cumulative collection trajectory"
                : "Monthly net fee inflows paired with cumulative collection trajectory"}
            </span>
          </div>
          <div className="sf-chart-mode-tabs" role="tablist" aria-label="Trend granularity">
            <button
              type="button"
              role="tab"
              aria-selected={!isWeeklyActive}
              className={!isWeeklyActive ? "is-active" : ""}
              onClick={() => setTrendGranularity("monthly")}
            >
              Monthly
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isWeeklyActive}
              className={isWeeklyActive ? "is-active" : ""}
              onClick={() => setTrendGranularity("weekly")}
            >
              Weekly
            </button>
          </div>
        </div>

        {activeTrendSeries.length > 0 ? (
          <>
            <div className="sf-trend-metrics-strip">
              <div className="sf-trend-metric">
                <span>Latest month{trendSummary.latestPeriodLabel ? ` (${trendSummary.latestPeriodLabel})` : ""}</span>
                <strong>{formatMoneyFull(trendSummary.latestPeriodAmount || 0, currencySymbol)}</strong>
              </div>
              <div className="sf-trend-metric">
                <span>Peak month{trendSummary.peakPeriodLabel ? ` (${trendSummary.peakPeriodLabel})` : ""}</span>
                <strong>{formatMoneyFull(trendSummary.peakPeriodAmount || 0, currencySymbol)}</strong>
              </div>
              <div className="sf-trend-metric">
                <span>Average receipt</span>
                <strong>{formatMoneyFull(trendSummary.avgReceiptAmount || 0, currencySymbol)}</strong>
              </div>
              <div className="sf-trend-metric">
                <span>Month-over-month</span>
                <strong className={changeTone}>
                  {changePct === null
                    ? "Single period"
                    : `${changePct >= 0 ? "+" : ""}${changePct}% vs prev`}
                </strong>
              </div>
            </div>

            <div className="sf-chart-trend-wrap">
              <ResponsiveContainer width="100%" height={275}>
                <ComposedChart data={activeTrendSeries} margin={{ top: 12, right: 16, left: 6, bottom: 6 }}>
                  <defs>
                    <linearGradient id="sfCumulativeGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1e3a8a" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="#1e3a8a" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 12, fill: "#475569" }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    tickFormatter={(v) => formatMoneyShort(v, currencySymbol)}
                    tick={{ fontSize: 11.5, fill: "#64748b" }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tickFormatter={(v) => formatMoneyShort(v, currencySymbol)}
                    tick={{ fontSize: 11.5, fill: "#1e3a8a" }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <Tooltip content={<CustomTooltip symbol={currencySymbol} />} />
                  <Legend wrapperStyle={{ fontSize: "12px" }} />
                  <Area
                    yAxisId="right"
                    type="monotone"
                    dataKey="cumulative"
                    name="Cumulative Collected"
                    stroke="#1e3a8a"
                    strokeWidth={2}
                    fill="url(#sfCumulativeGrad)"
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="amount"
                    name={isWeeklyActive ? "Weekly Collected" : "Monthly Collected"}
                    fill="#0f766e"
                    radius={[5, 5, 0, 0]}
                    maxBarSize={36}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="cumulative"
                    legendType="none"
                    tooltipType="none"
                    stroke="#1e3a8a"
                    strokeWidth={2}
                    dot={{ r: 3.5, fill: "#ffffff", stroke: "#1e3a8a", strokeWidth: 2 }}
                    activeDot={{ r: 5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </>
        ) : (
          <div className="sf-chart-no-series">
            <p className="muted">Record at least one posted fee payment receipt to view monthly and weekly collection trends.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function mountFinanceCollectionChart(containerEl, props) {
  if (!containerEl) return;
  let root = rootCache.get(containerEl);
  if (!root) {
    root = createRoot(containerEl);
    rootCache.set(containerEl, root);
  }
  root.render(React.createElement(FinanceCollectionCharts, props));
}
