/* SchoolFlow Analytics Centre — Role-Based Workspace Controller, 8 Sections,
 * Embedded Module Mini-Analytics, CSV/Print Export, and Parent Family Insights.
 * Renders exclusively from verified authorized Supabase records.
 */

import {
  ANALYTICS_SECTIONS,
  AnalyticsDataStore,
  addDaysIso,
  computeAcademicAnalytics,
  computeAttendanceAnalytics,
  computeCommunicationAnalytics,
  computeEnrolmentAnalytics,
  computeFinancialAnalytics,
  computeOperationsAnalytics,
  computeStaffAnalytics,
  exportAnalyticsCsv,
  extractValidPercentage,
  fetchAllRows,
  fetchByChunkedIn,
  formatCurrency,
  getAccessibleClasses,
  getActiveAdmittedStudents,
  getAnalyticsPermissions,
  isoDateLocal,
  round1,
  schoolFlowGrade,
} from "./analytics-data.js";
import {
  renderCaVsExamBarsHtml,
  renderCashflowGroupedBarsHtml,
  renderEmptyCardHtml,
  renderGradeDistributionHtml,
  renderHorizontalRankedBarsHtml,
  renderMiniStripHtml,
  renderPipelineStripHtml,
  renderSegmentedDonutHtml,
  renderAnalyticsSkeletonHtml,
  renderVerticalCountBarsHtml,
  renderWeekdayHeatmapHtml,
} from "./analytics-charts.js";
import {
  bindDashboardChartTooltips,
  buildAttendanceSeries,
  buildFeesDonutSummary,
  buildPerformanceBarSeries,
  renderAttendanceOverviewChartHtml,
  renderFeesDonutChartHtml,
  renderPerformanceBarChartHtml,
} from "./dashboard-widgets.js";

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));

function kpiCard(label, value, sub = "", tone = "default") {
  return (
    `<article class="ac-kpi-card ac-kpi-${esc(tone)}">` +
    `<span class="ac-kpi-label">${esc(label)}</span>` +
    `<strong class="ac-kpi-value tabular">${esc(value)}</strong>` +
    (sub ? `<span class="ac-kpi-sub">${esc(sub)}</span>` : "") +
    "</article>"
  );
}

function panelCard(title, subtitle, bodyHtml, { badge = "", actionHtml = "", full = false } = {}) {
  return (
    `<section class="dash-card ac-card${full ? " ac-card-full" : ""}">` +
    '<div class="dash-card-head ac-card-head">' +
    "<div>" +
    `<h3>${esc(title)}</h3>` +
    (subtitle ? `<p class="muted ac-card-sub">${esc(subtitle)}</p>` : "") +
    "</div>" +
    '<div class="ac-card-head-right">' +
    (badge ? `<span class="ac-scope-tag">${esc(badge)}</span>` : "") +
    actionHtml +
    "</div>" +
    "</div>" +
    `<div class="ac-card-body">${bodyHtml}</div>` +
    "</section>"
  );
}

export function createAnalyticsCentre(ctx) {
  const store = new AnalyticsDataStore();
  const state = {
    activeSection: "overview",
    academicYear: "",
    term: "First Term",
    rangeDays: 30,
    classId: "",
    feeScope: "term",
    perfMode: "class",
    searchQuery: "",
    lastExport: null,
    truncatedNotice: false,
    renderSeq: 0,
    debounceTimer: null,
  };

  const $ = (id) => document.getElementById(id);

  function getContext() {
    const raw = ctx();
    const perms = getAnalyticsPermissions({
      profile: raw.profile,
      user: raw.user,
      financeOwner: raw.financeOwner,
      financeGrants: raw.financeGrants,
    });
    const scopedClasses = getAccessibleClasses(raw.classes, raw.profile, raw.user);
    return { ...raw, perms, scopedClasses };
  }

  function defaultAcademicYear() {
    const d = new Date();
    const start = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
    return `${start}/${start + 1}`;
  }

  function populateFilterControls(c) {
    const yearSel = $("acYearSelect");
    const termSel = $("acTermSelect");
    const rangeSel = $("acRangeSelect");
    const classSel = $("acClassSelect");

    if (!state.academicYear) {
      state.academicYear = $("overviewYearSelect")?.value || c.feeRecords?.[0]?.academic_year || defaultAcademicYear();
    }
    if ($("overviewTermSelect")?.value && !state.termSynced) {
      state.term = $("overviewTermSelect").value;
      state.termSynced = true;
    }
    if (yearSel) {
      const curStart = new Date().getFullYear();
      const yearSet = new Set([
        `${curStart - 1}/${curStart}`,
        `${curStart}/${curStart + 1}`,
        `${curStart + 1}/${curStart + 2}`,
      ]);
      for (const f of c.feeRecords || []) {
        if (f?.academic_year) yearSet.add(String(f.academic_year).trim());
      }
      if (state.academicYear) yearSet.add(state.academicYear);
      const years = [...yearSet].filter(Boolean).sort((a, b) => a.localeCompare(b));
      const opts = years.map((y) => `<option value="${esc(y)}">${esc(y)}</option>`).join("");
      if (yearSel.innerHTML !== opts) yearSel.innerHTML = opts;
      yearSel.value = state.academicYear;
    }
    if (termSel) {
      termSel.value = state.term;
    }
    if (rangeSel) {
      rangeSel.value = String(state.rangeDays);
    }
    if (classSel) {
      const opts =
        '<option value="">' +
        (c.perms.isTeacher ? "All My Classes" : "All Classes") +
        "</option>" +
        c.scopedClasses.map((cl) => `<option value="${esc(cl.id)}">${esc(cl.name)}</option>`).join("");
      if (classSel.innerHTML !== opts) classSel.innerHTML = opts;
      if (state.classId && !c.scopedClasses.some((cl) => cl.id === state.classId)) state.classId = "";
      classSel.value = state.classId;
    }
  }

  function renderSubtabNav(perms) {
    const nav = $("acSubtabs");
    if (!nav) return;
    if (!perms.allowedSections.includes(state.activeSection)) {
      state.activeSection = perms.allowedSections[0] || "overview";
    }
    nav.innerHTML = ANALYTICS_SECTIONS.filter((sec) => perms.allowedSections.includes(sec.id))
      .map(
        (sec) =>
          `<button type="button" role="tab" aria-selected="${sec.id === state.activeSection ? "true" : "false"}"` +
          ` class="${sec.id === state.activeSection ? "active" : ""}" data-ac-section="${esc(sec.id)}">${esc(sec.label)}</button>`
      )
      .join("");

    const tierEl = $("acRoleScopeBadge");
    if (tierEl) tierEl.textContent = perms.tierLabel;
  }

  /* ---- Scoped, Pagination-Safe Domain Fetchers ---- */

  async function loadAttendanceDomain(c, daysWindow) {
    const endIso = isoDateLocal();
    // Fetch 2x window so prior-period delta is exact
    const fetchStart = addDaysIso(endIso, -(Math.max(daysWindow * 2, 60) - 1));
    const key = `${c.profile.school_id}|${fetchStart}|${endIso}`;
    return store.getOrLoad("attendance", key, async () => {
      const sessRes = await fetchAllRows(() =>
        c.db
          .from("attendance_sessions")
          .select("id,attendance_date,class_id,marked_by,status,submitted_at")
          .eq("school_id", c.profile.school_id)
          .gte("attendance_date", fetchStart)
          .lte("attendance_date", endIso)
          .order("attendance_date", { ascending: false })
      );
      const sessIds = sessRes.rows.map((s) => s.id);
      const recRes = sessIds.length
        ? await fetchByChunkedIn(
            c.db,
            "attendance_records",
            "id,session_id,student_id,status,marked_by,marked_at",
            "session_id",
            sessIds
          )
        : { rows: [], truncated: false };
      return {
        sessions: sessRes.rows,
        records: recRes.rows,
        truncated: sessRes.truncated || recRes.truncated,
      };
    });
  }

  async function loadResultsDomain(c) {
    const key = `${c.profile.school_id}|all-recent`;
    return store.getOrLoad("results", key, async () => {
      const res = await fetchAllRows(() =>
        c.db
          .from("student_results")
          .select(
            "id,student_id,class_id,subject,academic_year,term,ca_score,ca_max,exam_score,exam_max,total_score,total_max,percentage,grade,entered_by,created_at,updated_at"
          )
          .eq("school_id", c.profile.school_id)
          .order("updated_at", { ascending: false })
      );
      return { results: res.rows, truncated: res.truncated };
    });
  }

  async function loadGuardiansDomain(c) {
    if (!c.perms.canGuardians) return { guardians: [], truncated: false };
    const key = `${c.profile.school_id}|guardians`;
    return store.getOrLoad("guardians", key, async () => {
      const res = await fetchAllRows(() =>
        c.db
          .from("student_guardians")
          .select("student_id,date_of_birth,guardian_name,guardian_email,guardian_phone,guardian_user_id")
          .eq("school_id", c.profile.school_id)
          .order("guardian_name")
          .order("student_id")
      );
      return { guardians: res.rows, truncated: res.truncated };
    });
  }

  async function loadFeeRecordsDomain(c) {
    if (!c.perms.canFeeRecords) return { feeRecords: [], truncated: false };
    const key = `${c.profile.school_id}|all`;
    return store.getOrLoad("fees", key, async () => {
      const res = await fetchAllRows(() =>
        c.db
          .from("school_fee_records")
          .select("id,student_id,academic_year,term,amount_due,amount_paid,payment_status,updated_at")
          .eq("school_id", c.profile.school_id)
          .order("updated_at", { ascending: false })
      );
      return { feeRecords: res.rows, truncated: res.truncated };
    });
  }

  async function loadFinanceLedgerDomain(c) {
    if (!c.perms.canAnyLedger) {
      return {
        feePayments: [],
        incomeRecords: [],
        expenses: [],
        salaryRecords: [],
        salaryPayments: [],
        auditLogs: [],
        truncated: false,
      };
    }
    const key = `${c.profile.school_id}|ledger`;
    return store.getOrLoad("finance", key, async () => {
      const [fp, inc, exp, salRec, salPay, aud] = await Promise.all([
        c.perms.canFeePayments
          ? fetchAllRows(() =>
              c.db
                .from("school_fee_payments")
                .select("id,fee_record_id,amount,paid_at,payment_method,status,reversed_at,received_by")
                .eq("school_id", c.profile.school_id)
                .order("paid_at", { ascending: false })
            )
          : { rows: [], truncated: false },
        c.perms.canIncome
          ? fetchAllRows(() =>
              c.db
                .from("school_income_records")
                .select("id,category,amount,received_at,source,status")
                .eq("school_id", c.profile.school_id)
                .order("received_at", { ascending: false })
            )
          : { rows: [], truncated: false },
        c.perms.canExpenses
          ? fetchAllRows(() =>
              c.db
                .from("school_expenses")
                .select("id,category,description,amount,expense_date,supplier,status,requested_by,approved_by,approved_at,paid_at,created_at")
                .eq("school_id", c.profile.school_id)
                .order("expense_date", { ascending: false })
            )
          : { rows: [], truncated: false },
        c.perms.canPayroll
          ? fetchAllRows(() =>
              c.db
                .from("school_salary_records")
                .select("id,staff_user_id,pay_period_start,pay_period_end,gross_amount,deductions,net_amount,status")
                .eq("school_id", c.profile.school_id)
                .order("pay_period_end", { ascending: false })
            )
          : { rows: [], truncated: false },
        c.perms.canPayroll
          ? fetchAllRows(() =>
              c.db
                .from("school_salary_payments")
                .select("id,salary_record_id,amount,paid_at,payment_method,status")
                .eq("school_id", c.profile.school_id)
                .order("paid_at", { ascending: false })
            )
          : { rows: [], truncated: false },
        c.perms.canAudit
          ? fetchAllRows(() =>
              c.db
                .from("school_finance_audit_log")
                .select("id,action,entity_type,actor_user_id,reason,created_at")
                .eq("school_id", c.profile.school_id)
                .order("created_at", { ascending: false })
            , { maxRows: 2000 })
          : { rows: [], truncated: false },
      ]);
      return {
        feePayments: fp.rows,
        incomeRecords: inc.rows,
        expenses: exp.rows,
        salaryRecords: salRec.rows,
        salaryPayments: salPay.rows,
        auditLogs: aud.rows,
        truncated: fp.truncated || inc.truncated || exp.truncated || salRec.truncated || salPay.truncated,
      };
    });
  }

  async function loadCommunicationDomain(c, daysWindow) {
    const cutoffIso = addDaysIso(isoDateLocal(), -(Math.max(daysWindow, 30) - 1)) + "T00:00:00Z";
    const key = `${c.profile.school_id}|${cutoffIso}`;
    return store.getOrLoad("communication", key, async () => {
      const convRes = await fetchAllRows(() =>
        c.db
          .from("school_conversations")
          .select("id,subject,conversation_type,student_id,updated_at")
          .eq("school_id", c.profile.school_id)
          .order("updated_at", { ascending: false })
      , { maxRows: 2000 });
      const convIds = convRes.rows.map((x) => x.id);
      const msgRes = convIds.length
        ? await fetchByChunkedIn(
            c.db,
            "school_messages",
            "id,conversation_id,sender_id,created_at",
            "conversation_id",
            convIds,
            (q) => q.gte("created_at", cutoffIso)
          )
        : { rows: [], truncated: false };
      return {
        conversations: convRes.rows,
        messages: msgRes.rows,
        truncated: convRes.truncated || msgRes.truncated,
      };
    });
  }

  /* ---- Section Renderers (1 through 8) ---- */

  async function renderOverviewSection(c) {
    const endIso = isoDateLocal();
    const startIso = addDaysIso(endIso, -(state.rangeDays - 1));
    const [attData, resData, guardData, feeData, finData] = await Promise.all([
      loadAttendanceDomain(c, state.rangeDays),
      loadResultsDomain(c),
      loadGuardiansDomain(c),
      loadFeeRecordsDomain(c, state.academicYear),
      c.perms.canExpenses ? loadFinanceLedgerDomain(c) : Promise.resolve({ expenses: [], truncated: false }),
    ]);

    state.truncatedNotice = Boolean(
      attData.truncated || resData.truncated || guardData.truncated || feeData.truncated || finData.truncated
    );

    const att = computeAttendanceAnalytics({
      sessions: attData.sessions,
      records: attData.records,
      classes: c.scopedClasses,
      students: c.students,
      startIso,
      endIso,
      classId: state.classId,
    });
    const acad = computeAcademicAnalytics({
      results: resData.results,
      classes: c.scopedClasses,
      students: c.students,
      academicYear: state.academicYear,
      term: state.term,
      classId: state.classId,
    });
    const feeSummary = c.perms.canFeeRecords
      ? buildFeesDonutSummary(feeData.feeRecords, {
          academicYear: state.academicYear,
          term: state.term,
          scope: state.feeScope,
        })
      : null;

    const activeStudents = getActiveAdmittedStudents(c.students, state.classId || null);
    const pendingAdmissions = c.perms.canAdmissions
      ? c.students.filter((s) => s.admission_status === "pending").length
      : 0;
    const pendingExpenses = c.perms.canExpenses
      ? (finData.expenses || []).filter((e) => e.status === "submitted").length
      : 0;

    // Unified Exception / Attention Queue (100% real records)
    const alerts = [];
    const missingToday = Math.max(0, att.activeClassCount - att.todaySubmittedCount);
    if (missingToday > 0) {
      alerts.push({
        tone: "amber",
        title: `${missingToday} ${missingToday === 1 ? "class has" : "classes have"} not submitted today's register`,
        meta: `${att.todaySubmittedCount} of ${att.activeClassCount} active classes submitted today`,
        tab: "attendance",
        cta: "Open Register",
      });
    }
    if (att.chronicWatchlist.length > 0) {
      alerts.push({
        tone: "red",
        title: `${att.chronicWatchlist.length} ${att.chronicWatchlist.length === 1 ? "student" : "students"} on attendance watchlist (<80%)`,
        meta: `Evaluated across students with ≥${att.minDaysThreshold} marked days in the last ${state.rangeDays} days`,
        section: "attendance",
        cta: "View Watchlist",
      });
    }
    if (acad.atRiskStudents.length > 0) {
      alerts.push({
        tone: "red",
        title: `${acad.atRiskStudents.length} ${acad.atRiskStudents.length === 1 ? "student" : "students"} below 50% or failing ≥2 subjects`,
        meta: acad.scopeNote,
        section: "academics",
        cta: "Review Cohort",
      });
    }
    if (c.perms.canAdmissions && pendingAdmissions > 0) {
      alerts.push({
        tone: "blue",
        title: `${pendingAdmissions} pending admission ${pendingAdmissions === 1 ? "application" : "applications"}`,
        meta: "Awaiting leadership approval before entering active class registers",
        tab: "admissions",
        cta: "Review Queue",
      });
    }
    if (c.perms.canExpenses && pendingExpenses > 0) {
      alerts.push({
        tone: "amber",
        title: `${pendingExpenses} submitted ${pendingExpenses === 1 ? "expense" : "expenses"} awaiting approval`,
        meta: "Finance workflow queue",
        tab: "finance",
        cta: "Open Finance",
      });
    }

    const kpis = [
      kpiCard(
        c.perms.isTeacher ? "My Active Students" : "Active Students",
        activeStudents.length.toLocaleString("en-NG"),
        `${c.scopedClasses.length} accessible ${c.scopedClasses.length === 1 ? "class" : "classes"}`,
        "blue"
      ),
      kpiCard(
        `Attendance (${state.rangeDays}d)`,
        att.attendanceRate !== null ? `${att.attendanceRate}%` : "—",
        att.totals.total > 0 ? `${att.punctualityRate}% punctual · ${att.totals.total.toLocaleString("en-NG")} marks` : "No marks in period",
        att.attendanceRate !== null && att.attendanceRate < 80 ? "amber" : "green"
      ),
      kpiCard(
        "Academic Average",
        acad.meanScore !== null ? `${acad.meanScore}%` : "—",
        acad.totalScores > 0 ? `Grade ${acad.meanGrade} · ${acad.passRate}% pass rate` : acad.scopeNote,
        "indigo"
      ),
      c.perms.canFeeRecords
        ? kpiCard(
            "Fee Collection Rate",
            feeSummary.recordCount > 0 ? `${feeSummary.collectionPct}%` : "—",
            feeSummary.recordCount > 0
              ? `${formatCurrency(feeSummary.collected, c.financeSymbol)} of ${formatCurrency(feeSummary.expected, c.financeSymbol)}`
              : `No ${state.term} records`,
            "emerald"
          )
        : kpiCard(
            "Register Compliance",
            att.submissionComplianceRate !== null ? `${att.submissionComplianceRate}%` : "—",
            `${att.todaySubmittedCount}/${att.activeClassCount} classes submitted today`,
            "purple"
          ),
    ];

    const attSeries = buildAttendanceSeries(
      state.classId ? attData.sessions.filter((s) => s.class_id === state.classId) : attData.sessions,
      attData.records,
      state.rangeDays
    );
    const perfSeries = buildPerformanceBarSeries(resData.results, c.scopedClasses, {
      mode: "class",
      academicYear: state.academicYear,
      term: state.term,
      classId: state.classId,
    });

    const attentionHtml = alerts.length
      ? '<div class="ac-alert-list">' +
        alerts
          .map(
            (a) =>
              `<div class="ac-alert-row ac-alert-${esc(a.tone)}">` +
              '<div class="ac-alert-copy">' +
              `<strong>${esc(a.title)}</strong>` +
              `<span>${esc(a.meta)}</span>` +
              "</div>" +
              (a.section
                ? `<button type="button" class="secondary btn-sm" data-ac-section="${esc(a.section)}">${esc(a.cta)}</button>`
                : `<button type="button" class="secondary btn-sm" data-ac-jump="${esc(a.tab)}">${esc(a.cta)}</button>`) +
              "</div>"
          )
          .join("") +
        "</div>"
      : '<div class="ac-all-clear"><strong>All monitored operational signals are clear</strong><span>No pending exceptions detected within your selected scope and period.</span></div>';

    state.lastExport = {
      filename: `schoolflow-overview-${isoDateLocal()}.csv`,
      headers: ["Metric", "Value", "Context"],
      rows: [
        ["Active Students", activeStudents.length, `${c.scopedClasses.length} classes`],
        [`Attendance Rate (${state.rangeDays}d)`, att.attendanceRate ?? "No data", `${att.totals.total} marks`],
        ["Academic Mean (%)", acad.meanScore ?? "No data", acad.scopeNote],
        ["Academic Pass Rate (%)", acad.passRate ?? "No data", `${acad.totalScores} subject scores`],
        ...(c.perms.canFeeRecords
          ? [
              ["Fees Expected", feeSummary.expected, feeSummary.scopeLabel],
              ["Fees Collected", feeSummary.collected, `${feeSummary.collectionPct}%`],
              ["Fees Outstanding", feeSummary.outstanding, `${feeSummary.unpaidCount} unpaid`],
            ]
          : []),
      ],
    };

    return (
      `<div class="ac-kpi-grid">${kpis.join("")}</div>` +
      '<div class="ac-two-col">' +
      panelCard(
        "Attendance Trend",
        `Daily attendance across last ${state.rangeDays} days`,
        renderAttendanceOverviewChartHtml(attSeries),
        {
          actionHtml: '<button type="button" class="link-action" data-ac-section="attendance">Full Attendance →</button>',
        }
      ) +
      panelCard("Attention Queue", "Live operational exceptions requiring follow-up", attentionHtml, {
        badge: `${alerts.length} ${alerts.length === 1 ? "item" : "items"}`,
      }) +
      "</div>" +
      '<div class="ac-two-col">' +
      panelCard(
        "Academic Cohort Comparison",
        perfSeries.subtitleContext || "Average examination performance",
        renderPerformanceBarChartHtml(perfSeries),
        {
          actionHtml: '<button type="button" class="link-action" data-ac-section="academics">Full Academics →</button>',
        }
      ) +
      (c.perms.canFeeRecords
        ? panelCard(
            "School Fee Collection",
            feeSummary.scopeLabel,
            renderFeesDonutChartHtml(feeSummary, {
              authorized: true,
              currencySymbol: c.financeSymbol,
              currencyCode: c.financeCurrency,
            }),
            {
              actionHtml: '<button type="button" class="link-action" data-ac-section="financial">Full Finance →</button>',
            }
          )
        : panelCard(
            "Weekday Attendance Pattern",
            "Monday–Friday average attendance consistency",
            renderWeekdayHeatmapHtml(att.dayOfWeekHeatmap),
            {
              actionHtml: '<button type="button" class="link-action" data-ac-section="attendance">Attendance Detail →</button>',
            }
          )) +
      "</div>"
    );
  }

  async function renderAttendanceSection(c) {
    const endIso = isoDateLocal();
    const startIso = addDaysIso(endIso, -(state.rangeDays - 1));
    const attData = await loadAttendanceDomain(c, state.rangeDays);
    state.truncatedNotice = Boolean(attData.truncated);

    const att = computeAttendanceAnalytics({
      sessions: attData.sessions,
      records: attData.records,
      classes: c.scopedClasses,
      students: c.students,
      startIso,
      endIso,
      classId: state.classId,
    });

    const attSeries = buildAttendanceSeries(
      state.classId ? attData.sessions.filter((s) => s.class_id === state.classId) : attData.sessions,
      attData.records,
      state.rangeDays
    );

    const kpis = [
      kpiCard(
        "Attendance Rate",
        att.attendanceRate !== null ? `${att.attendanceRate}%` : "—",
        `${att.totals.present} present · ${att.totals.late} late · ${att.totals.absent} absent`,
        att.attendanceRate !== null && att.attendanceRate < 80 ? "amber" : "green"
      ),
      kpiCard(
        "Punctuality Rate",
        att.punctualityRate !== null ? `${att.punctualityRate}%` : "—",
        "Share of attending students marked on time",
        "blue"
      ),
      kpiCard(
        "Register Compliance",
        att.submissionComplianceRate !== null ? `${att.submissionComplianceRate}%` : "—",
        `${att.totalSubmitted} submitted · ${att.draftCount} draft (${att.openDaysCount} open days)`,
        att.draftCount > 0 ? "amber" : "indigo"
      ),
      kpiCard(
        "Watchlist Students",
        String(att.chronicWatchlist.length),
        `<80% attendance or ≥3 absences (min ${att.minDaysThreshold} days)`,
        att.chronicWatchlist.length > 0 ? "red" : "green"
      ),
    ];

    const classBars = renderHorizontalRankedBarsHtml(
      att.classBreakdown.map((cl) => ({
        label: cl.className,
        value: cl.rate ?? 0,
        meta: `${cl.sessionsSubmitted} reg · ${cl.total} marks`,
      })),
      {
        maxValue: 100,
        unit: "%",
        emptyTitle: "No class registers in this period",
        emptyBody: "Once classes mark daily attendance, class-by-class attendance rankings appear here.",
      }
    );

    const watchlistHtml = att.chronicWatchlist.length
      ? '<div class="ac-table-wrap"><table class="ac-table"><thead><tr><th>Student</th><th>Class</th><th class="num">Present</th><th class="num">Late</th><th class="num">Absent</th><th class="num">Rate</th><th></th></tr></thead><tbody>' +
        att.chronicWatchlist
          .slice(0, 25)
          .map(
            (s) =>
              `<tr><td><strong>${esc(s.fullName)}</strong>${s.studentCode ? `<br><small class="muted">${esc(s.studentCode)}</small>` : ""}</td>` +
              `<td>${esc(s.className)}</td>` +
              `<td class="num tabular">${esc(s.present)}</td>` +
              `<td class="num tabular">${esc(s.late)}</td>` +
              `<td class="num tabular ac-text-red">${esc(s.absent)}</td>` +
              `<td class="num tabular"><span class="ac-pill ${s.rate < 70 ? "is-red" : "is-amber"}">${esc(s.rate)}%</span></td>` +
              `<td class="num"><button type="button" class="secondary btn-sm" data-ac-student="${esc(s.studentId)}">Profile</button></td></tr>`
          )
          .join("") +
        "</tbody></table></div>"
      : '<div class="ac-all-clear"><strong>No students on the chronic absence watchlist</strong><span>No students with ≥' +
        esc(att.minDaysThreshold) +
        " marked days fell below 80% attendance or reached 3+ absences in this window.</span></div>";

    state.lastExport = {
      filename: `schoolflow-attendance-analytics-${state.rangeDays}d-${isoDateLocal()}.csv`,
      headers: ["Class", "Attendance Rate (%)", "Punctuality (%)", "Present", "Late", "Absent", "Submitted Registers", "Draft Registers"],
      rows: att.classBreakdown.map((cl) => [
        cl.className,
        cl.rate ?? "",
        cl.punctualityRate ?? "",
        cl.present,
        cl.late,
        cl.absent,
        cl.sessionsSubmitted,
        cl.sessionsDraft,
      ]),
    };

    return (
      `<div class="ac-kpi-grid">${kpis.join("")}</div>` +
      '<div class="ac-two-col">' +
      panelCard(
        "Daily Attendance Trajectory",
        `${startIso} to ${endIso} (${att.openDaysCount} recorded school ${att.openDaysCount === 1 ? "day" : "days"})`,
        renderAttendanceOverviewChartHtml(attSeries)
      ) +
      panelCard(
        "Day-of-Week Heatmap",
        "Identifies recurring Monday or Friday attendance dips",
        renderWeekdayHeatmapHtml(att.dayOfWeekHeatmap) +
          '<p class="ac-inline-note">Note: Absence reasons/excused flags are not yet recorded in the database; figures reflect present, late, and absent marks.</p>'
      ) +
      "</div>" +
      '<div class="ac-two-col">' +
      panelCard("Class Attendance Leaderboard", "Ranked from highest to lowest attendance rate", classBars) +
      panelCard(
        "Chronic Absenteeism Watchlist",
        `Students <80% attendance or ≥3 absences (minimum ${att.minDaysThreshold} marked days)`,
        watchlistHtml,
        { badge: `${att.chronicWatchlist.length} flagged` }
      ) +
      "</div>"
    );
  }

  async function renderAcademicsSection(c) {
    const resData = await loadResultsDomain(c);
    state.truncatedNotice = Boolean(resData.truncated);

    const acad = computeAcademicAnalytics({
      results: resData.results,
      classes: c.scopedClasses,
      students: c.students,
      academicYear: state.academicYear,
      term: state.term,
      classId: state.classId,
    });

    const perfSeries = buildPerformanceBarSeries(resData.results, c.scopedClasses, {
      mode: state.perfMode,
      academicYear: state.academicYear,
      term: state.term,
      classId: state.classId,
    });

    const kpis = [
      kpiCard(
        "Cohort Mean Score",
        acad.meanScore !== null ? `${acad.meanScore}%` : "—",
        acad.meanGrade ? `Grade ${acad.meanGrade} · Median ${acad.medianScore}%` : acad.scopeNote,
        "indigo"
      ),
      kpiCard(
        "Pass Rate (≥50%)",
        acad.passRate !== null ? `${acad.passRate}%` : "—",
        `${acad.totalScores.toLocaleString("en-NG")} subject scores across ${acad.totalStudentsScored} students`,
        acad.passRate !== null && acad.passRate >= 70 ? "green" : "amber"
      ),
      kpiCard(
        "Distinction Rate (A · 70%+)",
        acad.distinctionRate !== null ? `${acad.distinctionRate}%` : "—",
        `${acad.failCount} failing scores (<40%)`,
        "blue"
      ),
      kpiCard(
        "CA vs Exam Balance",
        acad.caOverallAvg !== null && acad.examOverallAvg !== null
          ? `${acad.caOverallAvg}% / ${acad.examOverallAvg}%`
          : "—",
        "Average CA % vs Exam % across recorded subjects",
        "purple"
      ),
    ];

    const subjectBars = renderHorizontalRankedBarsHtml(
      acad.subjectBenchmarks.slice(0, 12).map((s) => ({
        label: s.subject,
        value: s.average,
        meta: `Grade ${s.grade} · ${s.passRate}% pass · n=${s.scoreCount}`,
      })),
      {
        maxValue: 100,
        unit: "%",
        emptyTitle: "No subject scores for this selection",
        emptyBody: "Record subject CA and exam scores in Results & Reports to compare subject mastery.",
      }
    );

    const atRiskHtml = acad.atRiskStudents.length
      ? '<div class="ac-table-wrap"><table class="ac-table"><thead><tr><th>Student</th><th>Class</th><th class="num">Subjects</th><th class="num">Fails</th><th>Weakest</th><th class="num">Mean</th><th></th></tr></thead><tbody>' +
        acad.atRiskStudents
          .slice(0, 20)
          .map(
            (s) =>
              `<tr><td><strong>${esc(s.fullName)}</strong></td><td>${esc(s.className)}</td>` +
              `<td class="num tabular">${esc(s.count)}</td><td class="num tabular ac-text-red">${esc(s.fails)}</td>` +
              `<td>${esc(s.weakestSubject || "—")} (${esc(s.weakestPct)}%)</td>` +
              `<td class="num tabular"><span class="ac-pill ${s.average < 40 ? "is-red" : "is-amber"}">${esc(s.average)}% (${esc(s.grade)})</span></td>` +
              `<td class="num"><button type="button" class="secondary btn-sm" data-ac-student="${esc(s.studentId)}">Profile</button></td></tr>`
          )
          .join("") +
        "</tbody></table></div>"
      : '<div class="ac-all-clear"><strong>No students flagged at risk</strong><span>All scored students in this selection average 50%+ with fewer than 2 failing subjects.</span></div>';

    const moversHtml =
      acad.topImprovers.length || acad.sharpDecliners.length
        ? '<div class="ac-movers-grid">' +
          '<div><h4 class="ac-mini-heading is-green">Top Term-over-Term Improvers</h4>' +
          (acad.topImprovers.length
            ? acad.topImprovers
                .map(
                  (m) =>
                    `<div class="ac-mover-row"><div><strong>${esc(m.fullName)}</strong><span>${esc(m.className)} · ${esc(m.prevAvg)}% → ${esc(m.currAvg)}%</span></div><span class="ac-pill is-green tabular">+${esc(m.delta.toFixed(1))}%</span></div>`
                )
                .join("")
            : '<p class="muted">Need ≥2 recorded terms per student.</p>') +
          "</div>" +
          '<div><h4 class="ac-mini-heading is-red">Notable Score Drops (≥5pt)</h4>' +
          (acad.sharpDecliners.length
            ? acad.sharpDecliners
                .map(
                  (m) =>
                    `<div class="ac-mover-row"><div><strong>${esc(m.fullName)}</strong><span>${esc(m.className)} · ${esc(m.prevAvg)}% → ${esc(m.currAvg)}%</span></div><span class="ac-pill is-red tabular">${esc(m.delta.toFixed(1))}%</span></div>`
                )
                .join("")
            : '<p class="muted">No sharp term-over-term drops detected.</p>') +
          "</div></div>"
        : renderEmptyCardHtml({
            title: "Multi-term trends need ≥2 recorded terms",
            body: "Once students have results across two or more terms, improvers and sudden decliners appear here automatically.",
          });

    const modeToggle =
      '<div class="ac-inline-toggle">' +
      `<button type="button" class="${state.perfMode === "class" ? "active" : ""}" data-ac-perf-mode="class">By Class</button>` +
      `<button type="button" class="${state.perfMode === "term" ? "active" : ""}" data-ac-perf-mode="term">Across Terms</button>` +
      "</div>";

    state.lastExport = {
      filename: `schoolflow-academic-analytics-${isoDateLocal()}.csv`,
      headers: ["Subject", "Average (%)", "Grade", "Pass Rate (%)", "Fail Rate (%)", "CA Avg (%)", "Exam Avg (%)", "Scores Count", "Students"],
      rows: acad.subjectBenchmarks.map((s) => [
        s.subject,
        s.average,
        s.grade,
        s.passRate,
        s.failRate,
        s.caAvg ?? "",
        s.examAvg ?? "",
        s.scoreCount,
        s.studentCount,
      ]),
    };

    return (
      `<div class="ac-kpi-grid">${kpis.join("")}</div>` +
      '<div class="ac-two-col">' +
      panelCard("Class & Term Performance", perfSeries.subtitleContext || acad.scopeNote, renderPerformanceBarChartHtml(perfSeries), {
        actionHtml: modeToggle,
      }) +
      panelCard("Grade Distribution (A–F)", `SchoolFlow grading bands · ${acad.scopeNote}`, renderGradeDistributionHtml(acad.gradeDistribution)) +
      "</div>" +
      '<div class="ac-two-col">' +
      panelCard("Subject Performance Benchmarks", "Case-normalized subject averages & pass rates", subjectBars) +
      panelCard("CA vs Exam Readiness Diagnostics", "Highlights subjects where exam scores trail continuous assessment", renderCaVsExamBarsHtml(acad.subjectBenchmarks)) +
      "</div>" +
      '<div class="ac-two-col">' +
      panelCard("Academic At-Risk Watchlist", "Students averaging <50% or failing ≥2 subjects", atRiskHtml, {
        badge: `${acad.atRiskStudents.length} flagged`,
      }) +
      panelCard("Longitudinal Term Movers", "Comparing each student's latest two recorded terms", moversHtml) +
      "</div>"
    );
  }

  async function renderFinancialSection(c) {
    if (!c.perms.canFeeRecords) {
      state.lastExport = null;
      return panelCard(
        "Administrator Access Required",
        "Financial analytics are restricted under Supabase Row Level Security.",
        renderEmptyCardHtml({
          title: "Restricted to School Administrators",
          body: "Fee billing and school finance ledger records are only accessible to authorized administrators.",
          tone: "emerald",
        }),
        { full: true }
      );
    }

    const [feeData, ledgerData] = await Promise.all([
      loadFeeRecordsDomain(c, state.academicYear),
      loadFinanceLedgerDomain(c),
    ]);
    state.truncatedNotice = Boolean(feeData.truncated || ledgerData.truncated);

    const fin = computeFinancialAnalytics({
      feeRecords: feeData.feeRecords,
      feePayments: ledgerData.feePayments,
      incomeRecords: ledgerData.incomeRecords,
      expenses: ledgerData.expenses,
      salaryRecords: ledgerData.salaryRecords,
      salaryPayments: ledgerData.salaryPayments,
      students: c.students,
      classes: c.scopedClasses,
      academicYear: state.academicYear,
      term: state.term,
      feeScope: state.feeScope,
    });

    const sym = c.financeSymbol || "₦";
    const donutSummary = buildFeesDonutSummary(feeData.feeRecords, {
      academicYear: state.academicYear,
      term: state.term,
      scope: state.feeScope,
    });

    const feeScopeToggle =
      '<div class="ac-inline-toggle">' +
      `<button type="button" class="${state.feeScope === "term" ? "active" : ""}" data-ac-fee-scope="term">Selected Term</button>` +
      `<button type="button" class="${state.feeScope === "year" ? "active" : ""}" data-ac-fee-scope="year">Full Year</button>` +
      "</div>";

    const kpis = [
      kpiCard("Total Billed Fees", formatCurrency(fin.tierA.expected, sym), donutSummary.scopeLabel, "blue"),
      kpiCard(
        "Fees Collected (Billed)",
        formatCurrency(fin.tierA.collected, sym),
        `${fin.tierA.collectionPct}% collection rate · ${fin.tierA.paidCount} fully paid`,
        "green"
      ),
      kpiCard(
        "Outstanding Balances",
        formatCurrency(fin.tierA.outstanding, sym),
        `${fin.tierA.partCount} part-paid · ${fin.tierA.unpaidCount} unpaid`,
        fin.tierA.outstanding > 0 ? "amber" : "green"
      ),
      c.perms.canAnyLedger
        ? kpiCard(
            "Ledger Net Cashflow",
            formatCurrency(fin.tierB.netCashflow, sym),
            `In ${formatCurrency(fin.tierB.totalCashIn, sym)} · Out ${formatCurrency(fin.tierB.totalCashOut, sym)}`,
            fin.tierB.netCashflow >= 0 ? "emerald" : "red"
          )
        : kpiCard(
            "Ledger Access Tier",
            "Fee Billing Only",
            "Owner finance delegation required for Cashflow, Expenses & Payroll",
            "default"
          ),
    ];

    const classFeeBars = renderHorizontalRankedBarsHtml(
      fin.tierA.classFeeCollection.map((cl) => ({
        label: cl.className,
        value: cl.collectionPct,
        meta: `${formatCurrency(cl.collected, sym)} / ${formatCurrency(cl.expected, sym)}`,
      })),
      {
        maxValue: 100,
        unit: "%",
        emptyTitle: "No class fee records yet",
        emptyBody: "Record student fees in Fees & Payments to compare collection progress across classes.",
      }
    );

    const debtorsHtml = fin.tierA.topOutstanding.length
      ? '<div class="ac-table-wrap"><table class="ac-table"><thead><tr><th>Student</th><th>Class</th><th>Term</th><th class="num">Due</th><th class="num">Paid</th><th class="num">Balance</th></tr></thead><tbody>' +
        fin.tierA.topOutstanding
          .map(
            (d) =>
              `<tr><td><strong>${esc(d.fullName)}</strong></td><td>${esc(d.className)}</td><td>${esc(d.term)}</td>` +
              `<td class="num tabular">${esc(formatCurrency(d.due, sym))}</td>` +
              `<td class="num tabular">${esc(formatCurrency(d.paid, sym))}</td>` +
              `<td class="num tabular ac-text-amber"><strong>${esc(formatCurrency(d.balance, sym))}</strong></td></tr>`
          )
          .join("") +
        "</tbody></table></div>"
      : '<div class="ac-all-clear"><strong>Zero outstanding balances</strong><span>All fee records in this period are fully settled.</span></div>';

    let tierBHtml = "";
    if (c.perms.canAnyLedger) {
      const cashflowCard = panelCard(
        "Monthly Ledger Cashflow",
        "Posted inflows (fee receipts + other income) vs outflows (paid expenses + payroll)",
        renderCashflowGroupedBarsHtml(fin.tierB.monthlyCashflow, sym),
        { badge: "Ledger Tier" }
      );

      const payMixCard = c.perms.canFeePayments
        ? panelCard(
            "Payment Method Mix & Reversals",
            `${fin.tierB.postedFeePayCount} posted receipts · ${fin.tierB.reversedFeePayCount} reversed (${fin.tierB.reversalRate}%)`,
            renderSegmentedDonutHtml(
              fin.tierB.paymentMethods.map((m) => ({
                label: m.method.replace(/_/g, " ").replace(/\b\w/g, (ch) => ch.toUpperCase()),
                value: m.amount,
              })),
              {
                centerValue: String(fin.tierB.postedFeePayCount),
                centerLabel: "Receipts",
                formatValue: (v) => formatCurrency(v, sym),
                emptyTitle: "No posted fee receipts yet",
                emptyBody: "Record receipts in Finance Ledger → Fees & Collections to analyse payment channels.",
              }
            )
          )
        : "";

      const expenseCard = c.perms.canExpenses
        ? panelCard(
            "Expense Spend by Category & Approval Pipeline",
            "Approved & paid expenses grouped by category",
            renderPipelineStripHtml([
              { label: "Draft", value: fin.tierB.expPipeline.draft.count, sub: formatCurrency(fin.tierB.expPipeline.draft.amount, sym), tone: "neutral" },
              { label: "Submitted", value: fin.tierB.expPipeline.submitted.count, sub: formatCurrency(fin.tierB.expPipeline.submitted.amount, sym), tone: "amber" },
              { label: "Approved", value: fin.tierB.expPipeline.approved.count, sub: formatCurrency(fin.tierB.expPipeline.approved.amount, sym), tone: "blue" },
              { label: "Paid", value: fin.tierB.expPipeline.paid.count, sub: formatCurrency(fin.tierB.expPipeline.paid.amount, sym), tone: "green" },
            ]) +
              '<div style="margin-top:16px">' +
              renderHorizontalRankedBarsHtml(
                fin.tierB.expenseCategories.map((cat) => ({
                  label: cat.category,
                  value: cat.amount,
                  meta: `${cat.count} ${cat.count === 1 ? "entry" : "entries"}`,
                })),
                {
                  maxValue: 0,
                  unit: "",
                  formatValue: (v) => formatCurrency(v, sym),
                  colorFn: () => "#DC2626",
                  emptyTitle: "No approved or paid expenses yet",
                  emptyBody: "Approved school expenses will break down by category here.",
                }
              ) +
              "</div>"
          )
        : "";

      const payrollCard = c.perms.canPayroll
        ? panelCard(
            "Payroll Obligations & Disbursements",
            `${fin.tierB.payroll.recordCount} active salary records`,
            renderPipelineStripHtml([
              { label: "Total Net Obligation", value: formatCurrency(fin.tierB.payroll.totalNet, sym), sub: `Gross ${formatCurrency(fin.tierB.payroll.totalGross, sym)}`, tone: "indigo" },
              { label: "Payroll Paid", value: formatCurrency(fin.tierB.payroll.totalPaid, sym), sub: `${fin.tierB.payroll.paidCount} paid · ${fin.tierB.payroll.openCount} open`, tone: "green" },
              {
                label: "Payroll / Cash Inflow",
                value: fin.tierB.payroll.shareOfInflow !== null ? `${fin.tierB.payroll.shareOfInflow}%` : "—",
                sub: "Share of posted cash inflows",
                tone: "blue",
              },
            ])
          )
        : "";

      tierBHtml =
        '<div class="ac-two-col">' +
        cashflowCard +
        (payMixCard || payrollCard) +
        "</div>" +
        (expenseCard || (payMixCard && payrollCard)
          ? '<div class="ac-two-col">' + expenseCard + (payMixCard ? payrollCard : "") + "</div>"
          : "");
    } else {
      tierBHtml = panelCard(
        "Finance Ledger Analytics (Owner / Delegated Permission Required)",
        "Cashflow, Payment Methods, Expense Categories, and Payroll analytics follow strict Finance Ledger RLS.",
        '<p class="muted" style="margin:0">Your account can view Tier A Fee Billing analytics above. Ask the School Owner to grant specific Finance Ledger view permissions in <strong>Finance Ledger → Audit &amp; Access</strong> to unlock Cashflow, Expenses, Income, and Payroll analytics.</p>',
        { full: true }
      );
    }

    state.lastExport = {
      filename: `schoolflow-financial-analytics-${isoDateLocal()}.csv`,
      headers: ["Class", "Students", "Expected", "Collected", "Outstanding", "Collection Rate (%)"],
      rows: fin.tierA.classFeeCollection.map((cl) => [
        cl.className,
        cl.students,
        cl.expected,
        cl.collected,
        cl.outstanding,
        cl.collectionPct,
      ]),
    };

    return (
      `<div class="ac-kpi-grid">${kpis.join("")}</div>` +
      '<div class="ac-two-col">' +
      panelCard(
        "Fee Billing & Collection Overview",
        `${donutSummary.scopeLabel} · ${fin.tierA.recordCount} records`,
        renderFeesDonutChartHtml(donutSummary, {
          authorized: true,
          currencySymbol: c.financeSymbol,
          currencyCode: c.financeCurrency,
        }),
        {
          actionHtml: feeScopeToggle,
        }
      ) +
      panelCard(
        "Collection Rate by Class",
        "Lowest collection rates surfaced first for follow-up",
        classFeeBars +
          '<p class="ac-inline-note">Note: Fee due dates and line-item categories are not yet stored on fee records, so aging buckets are omitted.</p>'
      ) +
      "</div>" +
      panelCard("Top Outstanding Student Balances", "Largest remaining balances in the selected period", debtorsHtml, {
        badge: `${fin.tierA.topOutstanding.length} shown`,
        full: true,
      }) +
      tierBHtml
    );
  }

  async function renderEnrolmentSection(c) {
    const guardData = await loadGuardiansDomain(c);
    state.truncatedNotice = Boolean(guardData.truncated);

    const enr = computeEnrolmentAnalytics({
      students: c.students,
      classes: c.scopedClasses,
      guardians: guardData.guardians,
    });

    const kpis = [
      kpiCard("Active Enrolment", enr.activeCount.toLocaleString("en-NG"), `${c.scopedClasses.length} classes`, "blue"),
      kpiCard(
        "Retention Ratio",
        enr.retentionRatio !== null ? `${enr.retentionRatio}%` : "—",
        `${enr.inactiveCount} archived students`,
        "green"
      ),
      c.perms.canAdmissions
        ? kpiCard(
            "Admissions Approval Rate",
            enr.approvalRate !== null ? `${enr.approvalRate}%` : "—",
            `${enr.pendingCount} pending · ${enr.rejectedCount} rejected`,
            "indigo"
          )
        : kpiCard("Unassigned Students", String(enr.unassignedCount), "Active students without a class", enr.unassignedCount > 0 ? "amber" : "green"),
      c.perms.canGuardians
        ? kpiCard(
            "DOB Coverage",
            `${enr.dobCoveragePct}%`,
            `${enr.dobValidCount} of ${enr.activeCount} active students with DOB`,
            "purple"
          )
        : kpiCard("Active Classes", String(c.scopedClasses.filter((cl) => enr.classCounts.find((x) => x.classId === cl.id)?.count > 0).length), "Classes with enrolled students", "purple"),
    ];

    const classBars = renderHorizontalRankedBarsHtml(
      enr.classCounts
        .filter((cl) => cl.count > 0)
        .map((cl) => ({
          label: cl.className,
          value: cl.count,
          meta: cl.hasTeacher ? "Teacher assigned" : "No teacher",
        })),
      {
        maxValue: 0,
        unit: "",
        formatValue: (v) => `${v} ${v === 1 ? "student" : "students"}`,
        colorFn: (item) => (item.meta === "No teacher" ? "#D97706" : "#2563EB"),
        emptyTitle: "No active students enrolled yet",
        emptyBody: "Add students or approve admissions to view class headcount distribution.",
      }
    );

    const divisionDonut = renderSegmentedDonutHtml(
      enr.divisionBreakdown.map((d) => ({ label: d.label, value: d.count })),
      {
        centerValue: String(enr.activeCount),
        centerLabel: "Active",
        formatValue: (v) => `${v} students`,
        emptyTitle: "No active students yet",
        emptyBody: "Division distribution will populate once students are assigned to classes.",
      }
    );

    const funnelHtml = c.perms.canAdmissions
      ? renderPipelineStripHtml([
          { label: "Pending Review", value: enr.pendingCount, sub: "Awaiting decision", tone: "amber" },
          { label: "Admitted (Active)", value: enr.activeCount, sub: "In active registers", tone: "green" },
          { label: "Archived", value: enr.inactiveCount, sub: "Inactive records", tone: "neutral" },
          { label: "Rejected", value: enr.rejectedCount, sub: "Declined applications", tone: "red" },
        ])
      : '<p class="muted" style="margin:0">Admissions funnel metrics are visible to Administrators and Head Teachers.</p>';

    const ageChart = c.perms.canGuardians
      ? renderVerticalCountBarsHtml(
          enr.ageBands.map((b) => ({ label: b.label, value: b.count, meta: "Calculated from student_guardians.date_of_birth" })),
          {
            color: "#7C3AED",
            unitLabel: "students",
            emptyTitle: "No dates of birth recorded yet",
            emptyBody: "Add student dates of birth during admission to unlock age cohort breakdowns.",
          }
        ) +
        `<p class="ac-inline-note">Based on ${enr.dobValidCount} of ${enr.activeCount} active students with a recorded DOB (${enr.dobCoveragePct}% coverage). Gender &amp; exit reasons are not yet stored in the database.</p>`
      : "";

    state.lastExport = {
      filename: `schoolflow-enrolment-analytics-${isoDateLocal()}.csv`,
      headers: ["Class", "Active Students", "Teacher Assigned"],
      rows: enr.classCounts.map((cl) => [cl.className, cl.count, cl.hasTeacher ? "Yes" : "No"]),
    };

    return (
      `<div class="ac-kpi-grid">${kpis.join("")}</div>` +
      '<div class="ac-two-col">' +
      panelCard("Headcount by Class", "Ordered by standard school progression (amber = no teacher assigned)", classBars) +
      panelCard("School Division Mix", "Share of active enrolment across school tiers", divisionDonut) +
      "</div>" +
      '<div class="ac-two-col">' +
      panelCard(
        "Monthly Intake Trend",
        "New admitted students grouped by admission/creation month",
        renderVerticalCountBarsHtml(
          enr.monthlyIntake.map((m) => ({ label: m.label, value: m.count, meta: m.ym })),
          {
            color: "#2563EB",
            unitLabel: "students",
            emptyTitle: "No intake history yet",
            emptyBody: "Monthly intake bars populate automatically as students are admitted.",
          }
        )
      ) +
      (c.perms.canGuardians
        ? panelCard("Student Age Distribution", `${enr.dobValidCount} students with recorded date of birth`, ageChart)
        : panelCard("Admissions Pipeline", "Enrollment status summary", funnelHtml)) +
      "</div>" +
      (c.perms.canGuardians && c.perms.canAdmissions
        ? panelCard("Admissions Funnel", "Live applicant status across the school", funnelHtml, { full: true })
        : "")
    );
  }

  async function renderStaffSection(c) {
    if (!c.perms.isLeadership) {
      state.lastExport = null;
      return panelCard(
        "Leadership Access Required",
        "Staff analytics are visible to Administrators and Head Teachers.",
        renderEmptyCardHtml({
          title: "Restricted to School Leadership",
          body: "Peer staff workload and directory metrics are only available to Administrators and Head Teachers.",
        }),
        { full: true }
      );
    }

    const [attData, resData, ledgerData] = await Promise.all([
      loadAttendanceDomain(c, state.rangeDays),
      loadResultsDomain(c),
      c.perms.canPayroll ? loadFinanceLedgerDomain(c) : Promise.resolve({ salaryRecords: [], truncated: false }),
    ]);
    state.truncatedNotice = Boolean(attData.truncated || resData.truncated || ledgerData.truncated);

    const endIso = isoDateLocal();
    const startIso = addDaysIso(endIso, -(state.rangeDays - 1));
    const windowSessions = attData.sessions.filter((s) => {
      const dt = String(s.attendance_date || "").slice(0, 10);
      return dt >= startIso && dt <= endIso;
    });
    const normYear = state.academicYear.toLowerCase();
    const normTerm = state.term.toLowerCase();
    const termResults = resData.results.filter(
      (r) =>
        String(r.academic_year || "").trim().toLowerCase() === normYear &&
        String(r.term || "").trim().toLowerCase() === normTerm
    );

    const stf = computeStaffAnalytics({
      staff: c.staff,
      classes: c.scopedClasses,
      students: c.students,
      sessions: windowSessions,
      results: termResults,
      salaryRecords: ledgerData.salaryRecords,
      canPayroll: c.perms.canPayroll,
    });

    const kpis = [
      kpiCard(
        "Active Staff",
        String(stf.totalStaff),
        `${stf.roleCounts.admin} admin · ${stf.roleCounts.head_teacher} head · ${stf.roleCounts.teacher} teachers`,
        "blue"
      ),
      kpiCard(
        "Student-to-Teacher Ratio",
        stf.studentTeacherRatio !== null ? `${stf.studentTeacherRatio}:1` : "—",
        "Active students per teacher",
        "indigo"
      ),
      kpiCard(
        "Class Teacher Coverage",
        stf.totalClasses > 0 ? `${Math.round((stf.coveredClassesCount / stf.totalClasses) * 100)}%` : "—",
        `${stf.coveredClassesCount} of ${stf.totalClasses} classes assigned (${stf.unassignedClasses.length} open)`,
        stf.unassignedClasses.length > 0 ? "amber" : "green"
      ),
      stf.payrollCoverage
        ? kpiCard(
            "Latest Payroll Coverage",
            `${stf.payrollCoverage.coveragePct}%`,
            `${stf.payrollCoverage.coveredCount}/${stf.payrollCoverage.totalStaff} staff · period ending ${stf.payrollCoverage.latestPeriodEnd}`,
            "emerald"
          )
        : kpiCard(
            "Unassigned Teachers",
            String(stf.unassignedTeachers.length),
            "Teachers without a homeroom class",
            "purple"
          ),
    ];

    const roleDonut = renderSegmentedDonutHtml(
      [
        { label: "Teachers", value: stf.roleCounts.teacher, color: "#2563EB" },
        { label: "Head Teachers", value: stf.roleCounts.head_teacher, color: "#7C3AED" },
        { label: "Administrators", value: stf.roleCounts.admin, color: "#0B1838" },
      ],
      { centerValue: String(stf.totalStaff), centerLabel: "Staff", formatValue: (v) => `${v} staff` }
    );

    const coverageGaps =
      stf.unassignedClasses.length > 0
        ? '<div class="ac-tag-list">' +
          stf.unassignedClasses.map((cl) => `<span class="ac-pill is-amber">${esc(cl.name)}</span>`).join("") +
          "</div><p class='ac-inline-note'>Assign class teachers in Classes &amp; Students so daily registers and teacher portals map cleanly.</p>"
        : '<div class="ac-all-clear"><strong>100% class teacher coverage</strong><span>Every class in this school has an assigned teacher.</span></div>';

    const workloadTable =
      '<div class="ac-table-wrap"><table class="ac-table"><thead><tr><th>Staff Member</th><th>Role</th><th>Assigned Classes</th><th class="num">Students</th><th class="num">Registers (' +
      esc(state.rangeDays) +
      'd)</th><th class="num">Results (' +
      esc(state.term) +
      ")</th></tr></thead><tbody>" +
      stf.workloadRows
        .map(
          (w) =>
            `<tr><td><strong>${esc(w.fullName)}</strong></td><td>${esc(w.role.replace("_", " "))}</td>` +
            `<td>${esc(w.classNames)}</td><td class="num tabular">${esc(w.studentLoad)}</td>` +
            `<td class="num tabular">${esc(w.registersSubmitted)}</td><td class="num tabular">${esc(w.resultsEntered)}</td></tr>`
        )
        .join("") +
      "</tbody></table></div>" +
      '<p class="ac-inline-note">Note: Staff daily attendance, leave balances, and hire dates are not stored in SchoolFlow yet; workload reflects live class, register, and results records.</p>';

    state.lastExport = {
      filename: `schoolflow-staff-analytics-${isoDateLocal()}.csv`,
      headers: ["Staff Member", "Role", "Assigned Classes", "Student Load", `Registers Submitted (${state.rangeDays}d)`, `Results Entered (${state.term})`],
      rows: stf.workloadRows.map((w) => [
        w.fullName,
        w.role.replace("_", " "),
        w.classNames,
        w.studentLoad,
        w.registersSubmitted,
        w.resultsEntered,
      ]),
    };

    return (
      `<div class="ac-kpi-grid">${kpis.join("")}</div>` +
      '<div class="ac-two-col">' +
      panelCard("Staff Role Composition", "Distribution across leadership and teaching staff", roleDonut) +
      panelCard("Classes Needing a Teacher", `${stf.unassignedClasses.length} open class assignments`, coverageGaps, {
        actionHtml: '<button type="button" class="secondary btn-sm" data-ac-jump="classes">Manage Classes</button>',
      }) +
      "</div>" +
      panelCard("Staff Workload & Recording Activity", `Live class load, registers submitted (${state.rangeDays}d), and results recorded (${state.term} ${state.academicYear})`, workloadTable, {
        full: true,
      })
    );
  }

  async function renderCommunicationSection(c) {
    const [guardData, commData] = await Promise.all([
      loadGuardiansDomain(c),
      loadCommunicationDomain(c, state.rangeDays),
    ]);
    state.truncatedNotice = Boolean(guardData.truncated || commData.truncated);

    const comm = computeCommunicationAnalytics({
      students: c.students,
      classes: c.scopedClasses,
      guardians: guardData.guardians,
      conversations: commData.conversations,
      messages: commData.messages,
      staff: c.staff,
      canGuardians: c.perms.canGuardians,
    });

    const kpis = [
      c.perms.canGuardians
        ? kpiCard(
            "Parent Portal Linkage",
            comm.linkageRate !== null ? `${comm.linkageRate}%` : "—",
            `${comm.linkedStudents} of ${comm.activeStudentCount} students linked (${comm.uniqueLinkedParents} parent accounts)`,
            comm.linkageRate !== null && comm.linkageRate >= 60 ? "green" : "amber"
          )
        : kpiCard("Accessible Threads", String(comm.conversationCount), "Your RLS-accessible conversations", "blue"),
      c.perms.canGuardians
        ? kpiCard(
            "Guardian Phone Coverage",
            comm.contactCompletenessRate !== null ? `${comm.contactCompletenessRate}%` : "—",
            `${comm.withEmail} with email · ${comm.unlinkedStudents} awaiting link`,
            "blue"
          )
        : kpiCard("Messages Sent", String(comm.totalMessages), `Last ${Math.max(state.rangeDays, 30)} days`, "indigo"),
      kpiCard(
        `Messages (${Math.max(state.rangeDays, 30)}d)`,
        comm.totalMessages.toLocaleString("en-NG"),
        `${comm.parentMessages} parent · ${comm.staffMessages} staff (accessible threads)`,
        "indigo"
      ),
      kpiCard(
        "Median Staff Reply Time",
        comm.medianResponseHours !== null ? `${comm.medianResponseHours} hrs` : "—",
        comm.responseSampleCount > 0
          ? `Across ${comm.responseSampleCount} parent inquiries`
          : "No parent→staff reply pairs yet",
        "purple"
      ),
    ];

    const linkageBars = c.perms.canGuardians
      ? renderHorizontalRankedBarsHtml(
          comm.linkageByClass.map((cl) => ({
            label: cl.className,
            value: cl.rate ?? 0,
            meta: `${cl.linked}/${cl.total} linked (${cl.unlinked} left)`,
          })),
          {
            maxValue: 100,
            unit: "%",
            emptyTitle: "No active classes with students",
            emptyBody: "Once students are enrolled, parent portal adoption by class will appear here.",
          }
        )
      : renderEmptyCardHtml({
          title: "School-wide guardian directory requires Leadership role",
          body: "Your teacher view shows messaging activity for your own accessible parent-teacher conversations.",
        });

    const msgSplitDonut = renderSegmentedDonutHtml(
      [
        { label: "Parent Messages", value: comm.parentMessages, color: "#16A34A" },
        { label: "Staff Messages", value: comm.staffMessages, color: "#2563EB" },
      ],
      {
        centerValue: String(comm.totalMessages),
        centerLabel: "Messages",
        formatValue: (v) => `${v} msgs`,
        emptyTitle: "No messages in this period",
        emptyBody: "Parent-teacher and parent-admin messages in your accessible threads will appear here.",
      }
    );

    const convTypesHtml = comm.conversationTypes.length
      ? renderPipelineStripHtml(
          comm.conversationTypes.map((t, idx) => ({
            label: t.label.replace(/\b\w/g, (ch) => ch.toUpperCase()),
            value: t.count,
            sub: "conversations",
            tone: ["blue", "indigo", "green", "purple"][idx % 4],
          }))
        )
      : '<p class="muted" style="margin:0">No accessible conversations recorded yet.</p>';

    state.lastExport = {
      filename: `schoolflow-communication-analytics-${isoDateLocal()}.csv`,
      headers: c.perms.canGuardians
        ? ["Class", "Active Students", "Linked Guardians", "Unlinked Students", "Linkage Rate (%)"]
        : ["Conversation Type", "Accessible Threads"],
      rows: c.perms.canGuardians
        ? comm.linkageByClass.map((cl) => [cl.className, cl.total, cl.linked, cl.unlinked, cl.rate ?? 0])
        : comm.conversationTypes.map((t) => [t.label, t.count]),
    };

    return (
      `<div class="ac-kpi-grid">${kpis.join("")}</div>` +
      '<div class="ac-two-col">' +
      panelCard(
        "Parent Portal Adoption by Class",
        "Lowest adoption classes ranked first to guide parent onboarding",
        linkageBars,
        {
          actionHtml: c.perms.canGuardians
            ? '<button type="button" class="secondary btn-sm" data-ac-jump="parents">Link Parents</button>'
            : "",
        }
      ) +
      panelCard(
        "Parent vs Staff Message Participation",
        "Scoped strictly to your RLS-accessible conversations",
        msgSplitDonut +
          '<p class="ac-inline-note">Note: Message read receipts and parent portal login timestamps are not yet tracked in Supabase; metrics reflect guardian account linkage and accessible message logs.</p>',
        { badge: "Accessible Threads" }
      ) +
      "</div>" +
      panelCard("Accessible Conversation Channels", "Breakdown by conversation type", convTypesHtml, { full: true })
    );
  }

  async function renderOperationsSection(c) {
    const [attData, resData, guardData, ledgerData] = await Promise.all([
      loadAttendanceDomain(c, state.rangeDays),
      loadResultsDomain(c),
      loadGuardiansDomain(c),
      c.perms.canExpenses || c.perms.canAudit
        ? loadFinanceLedgerDomain(c)
        : Promise.resolve({ expenses: [], auditLogs: [], truncated: false }),
    ]);
    state.truncatedNotice = Boolean(
      attData.truncated || resData.truncated || guardData.truncated || ledgerData.truncated
    );

    const ops = computeOperationsAnalytics({
      students: c.students,
      classes: c.scopedClasses,
      guardians: guardData.guardians,
      sessions: attData.sessions,
      results: resData.results,
      expenses: ledgerData.expenses,
      auditLogs: ledgerData.auditLogs,
      perms: c.perms,
      academicYear: state.academicYear,
      term: state.term,
    });

    const sym = c.financeSymbol || "₦";
    const kpis = [
      kpiCard(
        "Today's Registers",
        `${ops.todaySubmittedCount} / ${ops.activeClassCount}`,
        ops.classesMissingTodayRegister.length > 0
          ? `${ops.classesMissingTodayRegister.length} classes pending today`
          : "All active classes submitted",
        ops.classesMissingTodayRegister.length > 0 ? "amber" : "green"
      ),
      kpiCard(
        "Unsubmitted Drafts",
        String(ops.draftSessionsCount),
        `Draft registers across last ${state.rangeDays} days`,
        ops.draftSessionsCount > 0 ? "amber" : "green"
      ),
      kpiCard(
        `${state.term} Results Gaps`,
        `${ops.classesMissingTermResults.length} / ${ops.activeClassCount}`,
        "Active classes with zero scores entered this term",
        ops.classesMissingTermResults.length > 0 ? "amber" : "green"
      ),
      ops.expenseOps
        ? kpiCard(
            "Expense Approval Queue",
            String(ops.expenseOps.awaitingApproval),
            ops.expenseOps.medianApprovalHours !== null
              ? `Median approval ${ops.expenseOps.medianApprovalHours} hrs`
              : `${formatCurrency(ops.expenseOps.awaitingApprovalValue, sym)} pending`,
            ops.expenseOps.awaitingApproval > 0 ? "amber" : "indigo"
          )
        : kpiCard(
            "Pending Admissions",
            c.perms.canAdmissions ? String(ops.pendingAdmissionsCount) : "—",
            c.perms.canAdmissions ? "Applicants awaiting review" : "Leadership view",
            "blue"
          ),
    ];

    const hygieneRows = [
      { label: "Active students missing class assignment", count: ops.hygiene.missingClass, tab: "classes" },
      { label: "Active students missing admission / student ID", count: ops.hygiene.missingCode, tab: "classes" },
      ...(c.perms.isLeadership
        ? [{ label: "Classes without an assigned teacher", count: ops.hygiene.unassignedClassesCount, tab: "classes" }]
        : []),
      ...(ops.hygiene.missingGuardian !== null
        ? [
            { label: "Active students with no guardian record", count: ops.hygiene.missingGuardian, tab: "admissions" },
            { label: "Active students missing date of birth", count: ops.hygiene.missingDob, tab: "admissions" },
          ]
        : []),
    ];

    const hygieneHtml =
      '<div class="ac-hygiene-list">' +
      hygieneRows
        .map(
          (row) =>
            '<div class="ac-hygiene-row">' +
            `<span>${esc(row.label)}</span>` +
            '<div class="ac-hygiene-right">' +
            `<strong class="tabular ${row.count > 0 ? "ac-text-amber" : "ac-text-green"}">${esc(row.count)}</strong>` +
            (row.count > 0
              ? `<button type="button" class="secondary btn-sm" data-ac-jump="${esc(row.tab)}">Fix</button>`
              : '<span class="ac-pill is-green">Clean</span>') +
            "</div></div>"
        )
        .join("") +
      "</div>";

    const missingRegHtml =
      (ops.classesMissingTodayRegister.length
        ? '<p class="ac-mini-subhead">Missing Today\'s Register</p><div class="ac-tag-list">' +
          ops.classesMissingTodayRegister.map((cl) => `<span class="ac-pill is-amber">${esc(cl.name)}</span>`).join("") +
          "</div>"
        : '<div class="ac-all-clear" style="margin-bottom:12px"><strong>All active classes submitted today\'s register</strong><span>Daily attendance compliance is 100% today.</span></div>') +
      (ops.classesMissingTermResults.length
        ? `<p class="ac-mini-subhead" style="margin-top:14px">No ${esc(state.term)} (${esc(state.academicYear)}) Results Yet</p><div class="ac-tag-list">` +
          ops.classesMissingTermResults.map((cl) => `<span class="ac-pill is-blue">${esc(cl.name)}</span>`).join("") +
          "</div>"
        : "");

    const financeOpsHtml =
      ops.expenseOps || ops.auditSummary
        ? '<div class="ac-two-col">' +
          (ops.expenseOps
            ? panelCard(
                "Expense Approval Turnaround",
                "Workflow SLA from submission → approval → payout",
                renderPipelineStripHtml([
                  { label: "Awaiting Approval", value: ops.expenseOps.awaitingApproval, sub: formatCurrency(ops.expenseOps.awaitingApprovalValue, sym), tone: "amber" },
                  { label: "Approved · Unpaid", value: ops.expenseOps.awaitingPayout, sub: formatCurrency(ops.expenseOps.awaitingPayoutValue, sym), tone: "blue" },
                  { label: "Median Approval", value: ops.expenseOps.medianApprovalHours !== null ? `${ops.expenseOps.medianApprovalHours}h` : "—", sub: "Created → Approved", tone: "indigo" },
                  { label: "Median Payout", value: ops.expenseOps.medianPayoutHours !== null ? `${ops.expenseOps.medianPayoutHours}h` : "—", sub: "Approved → Paid", tone: "green" },
                ])
              )
            : "") +
          (ops.auditSummary
            ? panelCard(
                "Finance Governance Audit Summary",
                `${ops.auditSummary.totalEvents} recorded audit events`,
                renderHorizontalRankedBarsHtml(
                  ops.auditSummary.byAction.map((a) => ({ label: a.action, value: a.count })),
                  {
                    maxValue: 0,
                    unit: "",
                    formatValue: (v) => `${v} events`,
                    colorFn: (item) => (item.label.includes("revers") || item.label.includes("void") || item.label.includes("reject") ? "#D97706" : "#4F46E5"),
                    emptyTitle: "No finance audit events yet",
                    emptyBody: "Every payment, reversal, expense transition, and permission grant logs here automatically.",
                  }
                )
              )
            : "") +
          "</div>"
        : "";

    state.lastExport = {
      filename: `schoolflow-operations-audit-${isoDateLocal()}.csv`,
      headers: ["Operational Check", "Count"],
      rows: [
        ["Classes submitted today", ops.todaySubmittedCount],
        ["Classes missing today register", ops.classesMissingTodayRegister.length],
        ["Draft registers in period", ops.draftSessionsCount],
        [`Classes missing ${state.term} results`, ops.classesMissingTermResults.length],
        ...hygieneRows.map((r) => [r.label, r.count]),
      ],
    };

    return (
      `<div class="ac-kpi-grid">${kpis.join("")}</div>` +
      '<div class="ac-two-col">' +
      panelCard("Daily & Term Readiness Checklist", "Real operational compliance across active classes", missingRegHtml) +
      panelCard("Data Hygiene & Completeness Audit", "Actionable record gaps across active students", hygieneHtml) +
      "</div>" +
      financeOpsHtml +
      '<p class="ac-inline-note">Scope transparency: Operations analytics reflect active SchoolFlow modules (Attendance, Results, Admissions, Directory, and Finance Workflows). Timetable, Library, Hostel, and database-backed Transport modules are not yet part of SchoolFlow.</p>'
    );
  }

  /* ---- Master Render Orchestrator ---- */

  async function render(forceReload = false) {
    const stage = $("acStage");
    if (!stage) return;
    const c = getContext();
    if (!c.profile?.school_id) return;

    populateFilterControls(c);
    renderSubtabNav(c.perms);

    if (forceReload) store.clear();
    const seq = ++state.renderSeq;
    stage.innerHTML = renderAnalyticsSkeletonHtml();
    state.truncatedNotice = false;

    try {
      let html = "";
      switch (state.activeSection) {
        case "attendance":
          html = await renderAttendanceSection(c);
          break;
        case "academics":
          html = await renderAcademicsSection(c);
          break;
        case "financial":
          html = await renderFinancialSection(c);
          break;
        case "enrolment":
          html = await renderEnrolmentSection(c);
          break;
        case "staff":
          html = await renderStaffSection(c);
          break;
        case "communication":
          html = await renderCommunicationSection(c);
          break;
        case "operations":
          html = await renderOperationsSection(c);
          break;
        case "overview":
        default:
          html = await renderOverviewSection(c);
          break;
      }

      if (seq !== state.renderSeq) return;
      const AC_SECTION_GUIDES = {
        overview: {
          title: "How to read Executive Overview",
          body: "Combines live school-wide attendance, academic scores, fee collection, and operational alerts. Exceptions trigger automatically when a class misses today's register, a student drops below 80% attendance, or a student averages below 50%.",
        },
        attendance: {
          title: "How Attendance Analytics is calculated",
          body: "Attendance Rate = (Present + Late) ÷ Total Marked Students. Punctuality Rate = Present ÷ (Present + Late). Students below 80% across ≥3 marked days appear on the Chronic Watchlist for early parent outreach.",
        },
        academics: {
          title: "How Academic Analytics is calculated",
          body: "Scores combine Continuous Assessment (CA) and Exam marks into percentages on the standard Nigerian scale: A (70–100%), B (60–69%), C (50–59% Pass), D (45–49%), E (40–44%), F (0–39%). Students averaging <50% or failing ≥2 subjects are flagged for support.",
        },
        financial: {
          title: "How Financial Analytics is calculated",
          body: "Collection Rate = Total Paid ÷ Total Billed for the active term or year. Outstanding Balance reflects remaining unpaid student fee obligations; approve parent bank-transfer proofs in Fees & Payments to update collections live.",
        },
        enrolment: {
          title: "How Enrolment & Admissions is calculated",
          body: "Tracks active admitted students, class capacity balance, and incoming applications (including submissions from your public shareable admission link) before approval into active registers.",
        },
        staff: {
          title: "How Staff Analytics is calculated",
          body: "Summarizes active teachers, administrators, class assignments, and student-to-teacher ratios across your school. Invited teachers and staff always access SchoolFlow free of charge.",
        },
        communication: {
          title: "How Communication Analytics is calculated",
          body: "Measures active parent–teacher, parent–admin, and school-wide messaging threads within the selected date window so leadership can spot response gaps early.",
        },
        operations: {
          title: "How Operations & Compliance is calculated",
          body: "Audits daily register submission compliance, parent portal activation rate (linked guardians ÷ total guardians), and overall workspace data completeness.",
        },
      };
      const guide = AC_SECTION_GUIDES[state.activeSection] || AC_SECTION_GUIDES.overview;
      const guideHtml =
        `<div class="sf-insight-strip sf-insight-strip--ac" role="note">` +
        `<div class="sf-insight-inner">` +
        `<span class="sf-insight-tag">${esc(guide.title)}</span>` +
        `<p>${esc(guide.body)}</p>` +
        `</div></div>`;
      stage.innerHTML = guideHtml + html;
      bindDashboardChartTooltips(stage);

      const truncBanner = $("acTruncationNotice");
      if (truncBanner) {
        truncBanner.classList.toggle("hidden", !state.truncatedNotice);
      }

      const exportBtn = $("acExportCsvBtn");
      if (exportBtn) {
        exportBtn.disabled = !state.lastExport || !state.lastExport.rows?.length;
      }
    } catch (err) {
      if (seq !== state.renderSeq) return;
      stage.innerHTML = panelCard(
        "Unable to load analytics section",
        "Check your network connection or workspace permissions and try refreshing.",
        `<p class="message error" style="margin:0">${esc(err?.message || String(err))}</p>`,
        { full: true }
      );
    }
  }

  function openSection(sectionId = "overview") {
    const c = getContext();
    if (c.perms.allowedSections.includes(sectionId)) {
      state.activeSection = sectionId;
    } else {
      state.activeSection = "overview";
    }
    if (typeof c.setTab === "function") c.setTab("analytics");
    else render();
  }

  function invalidate(domains = ["all"], { refreshIfVisible = true } = {}) {
    store.invalidate(domains);
    if (!refreshIfVisible) return;
    const panel = $("tab-analytics");
    if (!panel || panel.classList.contains("hidden")) return;
    clearTimeout(state.debounceTimer);
    state.debounceTimer = setTimeout(() => {
      render(false);
    }, 400);
  }

  function clearAll() {
    clearTimeout(state.debounceTimer);
    store.clear();
    state.activeSection = "overview";
    state.classId = "";
    state.academicYear = "";
    state.termSynced = false;
    state.lastExport = null;
  }

  /* ---- DOM Event Bindings ---- */

  function bindEvents() {
    const root = $("tab-analytics");
    if (!root || root.dataset.acBound === "1") return;
    root.dataset.acBound = "1";

    root.addEventListener("click", (e) => {
      const secBtn = e.target.closest("[data-ac-section]");
      if (secBtn) {
        state.activeSection = secBtn.dataset.acSection;
        render(false);
        return;
      }
      const jumpBtn = e.target.closest("[data-ac-jump]");
      if (jumpBtn) {
        const c = getContext();
        if (typeof c.setTab === "function") c.setTab(jumpBtn.dataset.acJump);
        return;
      }
      const stBtn = e.target.closest("[data-ac-student]");
      if (stBtn) {
        const c = getContext();
        if (typeof c.setTab === "function") c.setTab("classes");
        if (typeof c.openStudentProfile === "function") c.openStudentProfile(stBtn.dataset.acStudent);
        return;
      }
      const perfModeBtn = e.target.closest("[data-ac-perf-mode]");
      if (perfModeBtn) {
        state.perfMode = perfModeBtn.dataset.acPerfMode === "term" ? "term" : "class";
        render(false);
        return;
      }
      const feeScopeBtn = e.target.closest("[data-ac-fee-scope]");
      if (feeScopeBtn) {
        state.feeScope = feeScopeBtn.dataset.acFeeScope === "year" ? "year" : "term";
        render(false);
        return;
      }
    });

    $("acYearSelect")?.addEventListener("change", (e) => {
      state.academicYear = e.target.value;
      render(false);
    });
    $("acTermSelect")?.addEventListener("change", (e) => {
      state.term = e.target.value;
      render(false);
    });
    $("acRangeSelect")?.addEventListener("change", (e) => {
      state.rangeDays = Math.max(7, Math.min(90, Number(e.target.value) || 30));
      render(false);
    });
    $("acClassSelect")?.addEventListener("change", (e) => {
      state.classId = e.target.value || "";
      render(false);
    });
    $("acRefreshBtn")?.addEventListener("click", () => {
      render(true);
    });
    $("acExportCsvBtn")?.addEventListener("click", () => {
      if (!state.lastExport?.rows?.length) return;
      exportAnalyticsCsv(state.lastExport.filename, state.lastExport.headers, state.lastExport.rows);
    });
    $("acPrintBtn")?.addEventListener("click", () => {
      window.print();
    });

    // Delegate embedded mini-analytics jump buttons anywhere in Staff Portal
    document.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-open-analytics]");
      if (!btn) return;
      openSection(btn.dataset.openAnalytics || "overview");
    });
  }

  /* ---- Embedded Module Mini-Analytics Renderers ---- */

  function renderModuleStrips(moduleName, payload = {}) {
    const c = getContext();
    if (!c.profile?.school_id) return;

    if (moduleName === "attendance") {
      const el = $("attMiniAnalytics");
      if (!el) return;
      const { classId = "", marks = {}, list = [], session = null, sessions = [], records = [] } = payload;
      const marked = Object.values(marks).filter((v) => ["present", "late", "absent"].includes(v)).length;
      const present = Object.values(marks).filter((v) => v === "present").length;
      const late = Object.values(marks).filter((v) => v === "late").length;
      const todayRate = marked > 0 ? `${round1(((present + late) / marked) * 100)}%` : "—";

      const endIso = isoDateLocal();
      const startIso = addDaysIso(endIso, -29);
      const classAtt = classId
        ? computeAttendanceAnalytics({
            sessions,
            records,
            classes: c.scopedClasses,
            students: c.students,
            startIso,
            endIso,
            classId,
          })
        : null;

      el.innerHTML = renderMiniStripHtml(
        [
          { label: "Today's Roll", value: `${marked}/${list.length}`, sub: todayRate !== "—" ? `${todayRate} present/late` : "Unmarked" },
          { label: "30-Day Class Avg", value: classAtt?.attendanceRate !== null && classAtt?.attendanceRate !== undefined ? `${classAtt.attendanceRate}%` : "—", sub: classAtt?.totals.total ? `${classAtt.totals.total} marks` : "No 30d history" },
          { label: "Register Status", value: session?.status ? session.status.toUpperCase() : "DRAFT", sub: session?.status === "submitted" ? "Synced live" : "Submit when done", tone: session?.status === "submitted" ? "green" : "amber" },
          { label: "Watchlist (<80%)", value: String(classAtt?.chronicWatchlist.length ?? 0), sub: "Students needing follow-up", tone: (classAtt?.chronicWatchlist.length ?? 0) > 0 ? "red" : "green" },
        ],
        { analyticsSection: "attendance", analyticsLabel: "Attendance Analytics →" }
      );
      return;
    }

    if (moduleName === "results") {
      const el = $("resultsMiniAnalytics");
      if (!el) return;
      const rows = payload.results || [];
      if (!rows.length) {
        el.innerHTML = "";
        return;
      }
      const acad = computeAcademicAnalytics({
        results: rows,
        classes: c.scopedClasses,
        students: c.students,
      });
      const topSubj = acad.subjectBenchmarks[0];
      const lowSubj = acad.subjectBenchmarks[acad.subjectBenchmarks.length - 1];
      el.innerHTML = renderMiniStripHtml(
        [
          { label: "Class Term Mean", value: acad.meanScore !== null ? `${acad.meanScore}%` : "—", sub: acad.meanGrade ? `Grade ${acad.meanGrade}` : "" },
          { label: "Pass Rate (≥50%)", value: acad.passRate !== null ? `${acad.passRate}%` : "—", sub: `${acad.totalStudentsScored} students scored`, tone: acad.passRate >= 70 ? "green" : "amber" },
          { label: "CA / Exam Avg", value: acad.caOverallAvg !== null && acad.examOverallAvg !== null ? `${acad.caOverallAvg}% / ${acad.examOverallAvg}%` : "—", sub: "Continuous vs Exam" },
          { label: "Strongest / Focus", value: topSubj ? topSubj.subject : "—", sub: lowSubj && lowSubj !== topSubj ? `Focus: ${lowSubj.subject} (${lowSubj.average}%)` : "" },
        ],
        { analyticsSection: "academics", analyticsLabel: "Academic Analytics →" }
      );
      return;
    }

    if (moduleName === "fees" && c.perms.canFeeRecords) {
      const el = $("feesMiniAnalytics");
      if (!el) return;
      const rows = payload.filteredRows || [];
      const summary = buildFeesDonutSummary(rows);
      const sym = c.financeSymbol || "₦";
      el.innerHTML = renderMiniStripHtml(
        [
          { label: "Expected (Filtered)", value: formatCurrency(summary.expected, sym), sub: `${summary.recordCount} records` },
          { label: "Collection Progress", value: `${summary.collectionPct}%`, sub: formatCurrency(summary.collected, sym), tone: summary.collectionPct >= 75 ? "green" : "amber" },
          { label: "Outstanding Balance", value: formatCurrency(summary.outstanding, sym), sub: `${summary.partCount} part · ${summary.unpaidCount} unpaid`, tone: summary.outstanding > 0 ? "amber" : "green" },
        ],
        { analyticsSection: "financial", analyticsLabel: "Financial Analytics →" }
      );
      return;
    }

    if (moduleName === "finance" && c.perms.canAnyLedger) {
      const el = $("financeMiniAnalytics");
      if (!el) return;
      const { totalIn = 0, totalOut = 0, pendingExpCount = 0, pendingExpVal = 0 } = payload;
      const net = totalIn - totalOut;
      const sym = c.financeSymbol || "₦";
      el.innerHTML = renderMiniStripHtml(
        [
          { label: "Posted Cash In", value: formatCurrency(totalIn, sym), sub: "Fees + Other Income", tone: "green" },
          { label: "Posted Cash Out", value: formatCurrency(totalOut, sym), sub: "Paid Expenses + Payroll" },
          { label: "Net Cash Position", value: formatCurrency(net, sym), sub: net >= 0 ? "Surplus" : "Deficit", tone: net >= 0 ? "green" : "red" },
          { label: "Pending Approvals", value: String(pendingExpCount), sub: formatCurrency(pendingExpVal, sym), tone: pendingExpCount > 0 ? "amber" : "green" },
        ],
        { analyticsSection: "financial", analyticsLabel: "Cashflow Analytics →" }
      );
      return;
    }

    if (moduleName === "admissions" && c.perms.canAdmissions) {
      const el = $("admissionsMiniAnalytics");
      if (!el) return;
      const enr = computeEnrolmentAnalytics({ students: c.students, classes: c.scopedClasses, guardians: c.guardians });
      el.innerHTML = renderMiniStripHtml(
        [
          { label: "Pending Queue", value: String(enr.pendingCount), sub: "Awaiting decision", tone: enr.pendingCount > 0 ? "amber" : "green" },
          { label: "Approval Rate", value: enr.approvalRate !== null ? `${enr.approvalRate}%` : "—", sub: `${enr.activeCount} active admitted` },
          { label: "DOB Recorded", value: `${enr.dobCoveragePct}%`, sub: `${enr.dobValidCount}/${enr.activeCount} active students` },
        ],
        { analyticsSection: "enrolment", analyticsLabel: "Enrolment Analytics →" }
      );
      return;
    }

    if (moduleName === "classes") {
      const el = $("classesMiniAnalytics");
      if (!el) return;
      const active = getActiveAdmittedStudents(c.students);
      const teachers = c.staff.filter((p) => p.role === "teacher").length;
      const openClasses = c.scopedClasses.filter((cl) => !cl.teacher_id).length;
      el.innerHTML = renderMiniStripHtml(
        [
          { label: "Active Students", value: active.length.toLocaleString("en-NG"), sub: `Across ${c.scopedClasses.length} classes` },
          { label: "Student : Teacher", value: teachers > 0 ? `${round1(active.length / teachers)}:1` : "—", sub: `${teachers} teachers` },
          { label: "Unassigned Classes", value: String(openClasses), sub: openClasses > 0 ? "Need teacher" : "Fully covered", tone: openClasses > 0 ? "amber" : "green" },
        ],
        { analyticsSection: "enrolment", analyticsLabel: "Enrolment Analytics →" }
      );
      return;
    }

    if (moduleName === "staff" && c.perms.isLeadership) {
      const el = $("staffMiniAnalytics");
      if (!el) return;
      const stf = computeStaffAnalytics({ staff: c.staff, classes: c.scopedClasses, students: c.students });
      el.innerHTML = renderMiniStripHtml(
        [
          { label: "Total Staff", value: String(stf.totalStaff), sub: `${stf.roleCounts.teacher} teachers · ${stf.roleCounts.head_teacher} head · ${stf.roleCounts.admin} admin` },
          { label: "Class Coverage", value: `${stf.coveredClassesCount}/${stf.totalClasses}`, sub: `${stf.unassignedClasses.length} classes open`, tone: stf.unassignedClasses.length > 0 ? "amber" : "green" },
          { label: "Student : Teacher", value: stf.studentTeacherRatio !== null ? `${stf.studentTeacherRatio}:1` : "—", sub: "Active enrolment load" },
        ],
        { analyticsSection: "staff", analyticsLabel: "Staff Analytics →" }
      );
      return;
    }

    if (moduleName === "parents" && c.perms.canGuardians) {
      const el = $("parentsMiniAnalytics");
      if (!el) return;
      const rows = payload.guardianRows || [];
      const comm = computeCommunicationAnalytics({
        students: c.students,
        classes: c.scopedClasses,
        guardians: rows,
        canGuardians: true,
      });
      el.innerHTML = renderMiniStripHtml(
        [
          { label: "Portal Linkage Rate", value: comm.linkageRate !== null ? `${comm.linkageRate}%` : "—", sub: `${comm.linkedStudents}/${comm.activeStudentCount} students linked`, tone: (comm.linkageRate ?? 0) >= 60 ? "green" : "amber" },
          { label: "Linked Parent Accounts", value: String(comm.uniqueLinkedParents), sub: "Verified family logins" },
          { label: "Unlinked Students", value: String(comm.unlinkedStudents), sub: "Ready for parent invite", tone: comm.unlinkedStudents > 0 ? "amber" : "green" },
        ],
        { analyticsSection: "communication", analyticsLabel: "Engagement Analytics →" }
      );
    }
  }

  bindEvents();

  return {
    render,
    openSection,
    invalidate,
    clearAll,
    renderModuleStrips,
  };
}

/* ============================================================================
 * PARENT PORTAL FAMILY INSIGHTS RENDERER (Strictly Own Linked Child Data)
 * ============================================================================ */

export function renderParentChildInsightsHtml({ child, results = [], attendance = [], fees = [], currencySymbol = "₦" }) {
  // Attendance consistency (all recorded marks for this child)
  let present = 0;
  let late = 0;
  let absent = 0;
  for (const a of attendance) {
    if (a.status === "present") present += 1;
    else if (a.status === "late") late += 1;
    else if (a.status === "absent") absent += 1;
  }
  const attTotal = present + late + absent;
  const attRate = attTotal > 0 ? round1(((present + late) / attTotal) * 100) : null;

  // Subject Strength & Focus Areas (from latest recorded term for this child)
  const validResults = results
    .map((r) => ({ ...r, _pct: extractValidPercentage(r) }))
    .filter((r) => r._pct !== null);

  let latestTermResults = validResults;
  let latestTermLabel = "";
  if (validResults.length) {
    const sorted = [...validResults].sort(
      (a, b) =>
        String(b.academic_year || "").localeCompare(String(a.academic_year || "")) ||
        String(b.created_at || "").localeCompare(String(a.created_at || ""))
    );
    const refYr = sorted[0].academic_year;
    const refTerm = sorted[0].term;
    latestTermLabel = `${refTerm} · ${refYr}`;
    latestTermResults = validResults.filter((r) => r.academic_year === refYr && r.term === refTerm);
  }

  const sortedByScore = [...latestTermResults].sort((a, b) => b._pct - a._pct);
  const strongest = sortedByScore[0] || null;
  const focus = sortedByScore.length > 1 ? sortedByScore[sortedByScore.length - 1] : null;
  const latestMean = latestTermResults.length
    ? round1(latestTermResults.reduce((s, r) => s + r._pct, 0) / latestTermResults.length)
    : null;

  // Fee progress for this child
  const totalDue = fees.reduce((s, f) => s + Math.max(0, Number(f.amount_due) || 0), 0);
  const totalPaid = fees.reduce((s, f) => s + Math.max(0, Number(f.amount_paid) || 0), 0);
  const totalBal = Math.max(0, totalDue - totalPaid);
  const feePct = totalDue > 0 ? Math.min(100, round1((totalPaid / totalDue) * 100)) : totalPaid > 0 ? 100 : null;

  return (
    '<div class="ac-parent-insights">' +
    '<div class="ac-parent-kpi-row">' +
    '<div class="ac-parent-tile">' +
    '<span class="ac-mini-label">Attendance Consistency</span>' +
    `<strong class="tabular ${attRate !== null && attRate < 80 ? "ac-text-amber" : "ac-text-green"}">${attRate !== null ? esc(attRate + "%") : "—"}</strong>` +
    `<span class="ac-mini-sub">${attTotal > 0 ? `${present} present · ${late} late · ${absent} absent` : "No attendance marks yet"}</span>` +
    "</div>" +
    '<div class="ac-parent-tile">' +
    '<span class="ac-mini-label">Latest Term Average</span>' +
    `<strong class="tabular">${latestMean !== null ? esc(latestMean + "% (Grade " + schoolFlowGrade(latestMean) + ")") : "—"}</strong>` +
    `<span class="ac-mini-sub">${latestTermLabel ? esc(latestTermLabel + " · " + latestTermResults.length + " subjects") : "No published scores yet"}</span>` +
    "</div>" +
    '<div class="ac-parent-tile">' +
    '<span class="ac-mini-label">Strongest / Focus Subject</span>' +
    `<strong>${strongest ? esc(strongest.subject + " (" + Math.round(strongest._pct) + "%)") : "—"}</strong>` +
    `<span class="ac-mini-sub">${focus ? esc("Focus: " + focus.subject + " (" + Math.round(focus._pct) + "%)") : "Add more subjects to compare"}</span>` +
    "</div>" +
    '<div class="ac-parent-tile">' +
    '<span class="ac-mini-label">Fee Payment Progress</span>' +
    `<strong class="tabular ${totalBal > 0 ? "ac-text-amber" : "ac-text-green"}">${feePct !== null ? esc(feePct + "% paid") : "No bills"}</strong>` +
    `<span class="ac-mini-sub">${totalDue > 0 ? esc(formatCurrency(totalBal, currencySymbol) + " remaining of " + formatCurrency(totalDue, currencySymbol)) : "No fee records yet"}</span>` +
    (feePct !== null
      ? `<div class="ac-ranked-track" style="margin-top:6px"><span class="ac-ranked-fill" style="width:${feePct}%;background:${totalBal === 0 ? "#16A34A" : "#2563EB"}"></span></div>`
      : "") +
    "</div>" +
    "</div>" +
    "</div>"
  );
}
