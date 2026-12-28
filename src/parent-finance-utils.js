// SchoolFlow Parent Financial Dashboard — Pure Financial Integrity & Analytics Engine
// Financial Integrity Guarantees:
// 1. Never invents figures, fee items, or term comparisons.
// 2. Deduplicates payment records by ID (and composite fallback key).
// 3. Strictly excludes failed, pending, rejected, cancelled, and reversed payments from paid totals.
// 4. Respects payment reversals/refunds (`is_reversed`, `reversed_at`, `status === 'reversed'`, negative adjustments).
// 5. Computes per-child, combined family, term-by-term, and itemized fee breakdowns purely from authorized records.

const TERM_ORDER = {
  "first term": 1,
  "term 1": 1,
  "1st term": 1,
  "second term": 2,
  "term 2": 2,
  "2nd term": 2,
  "third term": 3,
  "term 3": 3,
  "3rd term": 3,
};

export const STANDARD_FEE_CATEGORIES = [
  { key: "tuition", label: "Tuition" },
  { key: "examination", label: "Examination Fees" },
  { key: "uniforms", label: "Uniforms" },
  { key: "books", label: "Books & Learning Materials" },
  { key: "transportation", label: "Transportation" },
  { key: "other", label: "Other School Charges" },
];

const EXCLUDED_PAYMENT_STATUSES = new Set([
  "failed",
  "pending",
  "rejected",
  "cancelled",
  "canceled",
  "reversed",
  "void",
  "voided",
  "refunded",
]);

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
  );
}

function roundMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function formatCurrencyValue(amount, symbol = "₦") {
  const safe = roundMoney(amount);
  return `${symbol}${safe.toLocaleString(undefined, {
    minimumFractionDigits: safe % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

export function normalizeFeeCategory(rawCategory, rawLabel = "") {
  const text = `${String(rawCategory || "")} ${String(rawLabel || "")}`.toLowerCase();
  if (text.includes("tuition") || text.includes("school fee")) return "tuition";
  if (text.includes("exam") || text.includes("assessment") || text.includes("waec") || text.includes("test")) return "examination";
  if (text.includes("uniform") || text.includes("sportswear") || text.includes("jersey")) return "uniforms";
  if (text.includes("book") || text.includes("stationery") || text.includes("material") || text.includes("workbook")) return "books";
  if (text.includes("transport") || text.includes("bus") || text.includes("shuttle")) return "transportation";
  return "other";
}

export function classifyPaymentRecord(payment) {
  if (!payment || typeof payment !== "object") {
    return { countsAsPaid: false, isReversal: false, statusKey: "unknown", statusLabel: "Unknown", tone: "neutral" };
  }
  const rawStatus = String(payment.status || "posted").trim().toLowerCase();
  const amount = roundMoney(payment.amount);
  const isReversed =
    Boolean(payment.is_reversed) ||
    Boolean(payment.reversed_at) ||
    rawStatus === "reversed" ||
    rawStatus === "refunded";

  if (isReversed || amount < 0) {
    return {
      countsAsPaid: false,
      isReversal: true,
      statusKey: "reversed",
      statusLabel: "Reversed",
      tone: "warning",
    };
  }
  if (rawStatus === "pending") {
    return { countsAsPaid: false, isReversal: false, statusKey: "pending", statusLabel: "Pending", tone: "warning" };
  }
  if (rawStatus === "failed" || rawStatus === "rejected") {
    return {
      countsAsPaid: false,
      isReversal: false,
      statusKey: rawStatus,
      statusLabel: rawStatus === "failed" ? "Failed" : "Rejected",
      tone: "danger",
    };
  }
  if (rawStatus === "cancelled" || rawStatus === "canceled" || rawStatus === "void" || rawStatus === "voided") {
    return { countsAsPaid: false, isReversal: false, statusKey: "cancelled", statusLabel: "Cancelled", tone: "neutral" };
  }
  if (EXCLUDED_PAYMENT_STATUSES.has(rawStatus) || amount <= 0) {
    return { countsAsPaid: false, isReversal: false, statusKey: rawStatus || "invalid", statusLabel: "Not Counted", tone: "neutral" };
  }
  return {
    countsAsPaid: true,
    isReversal: false,
    statusKey: "confirmed",
    statusLabel: "Confirmed",
    tone: "success",
  };
}

export function deduplicatePayments(payments = []) {
  const seenIds = new Set();
  const seenComposite = new Set();
  const out = [];

  for (const p of Array.isArray(payments) ? payments : []) {
    if (!p || typeof p !== "object") continue;
    const id = p.id ? String(p.id).trim() : "";
    if (id) {
      if (seenIds.has(id)) continue;
      seenIds.add(id);
    } else {
      const comp = [
        p.fee_record_id || "",
        p.student_id || "",
        roundMoney(p.amount),
        String(p.reference || "").trim().toLowerCase(),
        String(p.paid_at || p.created_at || "").slice(0, 19),
      ].join("::");
      if (seenComposite.has(comp)) continue;
      seenComposite.add(comp);
    }
    out.push(p);
  }
  return out;
}

function termSortKey(academicYear, term) {
  const yrMatch = String(academicYear || "").match(/\d{4}/);
  const yr = yrMatch ? Number(yrMatch[0]) : 0;
  const t = TERM_ORDER[String(term || "").trim().toLowerCase()] || 9;
  return yr * 10 + t;
}

function parseFeeItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  const items = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    const amount = roundMoney(raw.amount ?? raw.cost ?? raw.fee_amount ?? 0);
    if (amount <= 0) continue;
    const label = String(raw.label || raw.name || raw.title || "School Charge").trim().slice(0, 120);
    const categoryKey = normalizeFeeCategory(raw.category || raw.type || "", label);
    items.push({ label, categoryKey, amount });
  }
  return items;
}

/**
 * Computes complete Parent Financial Dashboard analytics strictly from real authorized records.
 */
export function computeParentFinancialDashboard({
  children = [],
  selectedChildId = "all",
  fees = [],
  payments = [],
  proofs = [],
  todayIso = new Date().toISOString().slice(0, 10),
} = {}) {
  const safeChildren = Array.isArray(children) ? children : [];
  const childById = new Map(safeChildren.map((c) => [String(c.id), c]));
  const authorizedStudentIds = new Set(safeChildren.map((c) => String(c.id)));

  const scopedStudentIds =
    selectedChildId && selectedChildId !== "all" && authorizedStudentIds.has(String(selectedChildId))
      ? new Set([String(selectedChildId)])
      : authorizedStudentIds;

  const dedupedAllPayments = deduplicatePayments(payments).filter(
    (p) => !authorizedStudentIds.size || authorizedStudentIds.has(String(p.student_id || ""))
  );

  // Index payments by fee_record_id to enforce reversal & non-posted exclusion integrity
  const paymentsByFeeId = new Map();
  for (const p of dedupedAllPayments) {
    const fid = String(p.fee_record_id || "");
    if (!fid) continue;
    if (!paymentsByFeeId.has(fid)) paymentsByFeeId.set(fid, []);
    paymentsByFeeId.get(fid).push(p);
  }

  // Normalize every authorized fee record with strict reconciliation against payment statuses/reversals
  const normalizedAllFees = (Array.isArray(fees) ? fees : [])
    .filter((f) => f && (!authorizedStudentIds.size || authorizedStudentIds.has(String(f.student_id || ""))))
    .map((f) => {
      const charged = Math.max(0, roundMoney(f.amount_due));
      const linkedPayments = paymentsByFeeId.get(String(f.id)) || [];
      let paid = Math.max(0, roundMoney(f.amount_paid));

      if (linkedPayments.length > 0) {
        let confirmedSum = 0;
        let hasExcludedOrReversal = false;
        for (const p of linkedPayments) {
          const cls = classifyPaymentRecord(p);
          if (cls.countsAsPaid) {
            confirmedSum += Math.max(0, roundMoney(p.amount));
          } else {
            hasExcludedOrReversal = true;
          }
        }
        confirmedSum = roundMoney(confirmedSum);
        // Never allow reversed/failed/pending payments to inflate paid amount beyond verified confirmed payments
        if (hasExcludedOrReversal && confirmedSum < paid) {
          paid = confirmedSum;
        }
      }

      const effectivePaid = Math.min(charged > 0 ? charged : paid, Math.max(0, paid));
      const outstanding = Math.max(0, roundMoney(charged - effectivePaid));
      const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(String(f.due_date || "").slice(0, 10))
        ? String(f.due_date).slice(0, 10)
        : "";
      const isOverdue = Boolean(dueDate && dueDate < todayIso && outstanding > 0);
      const child = childById.get(String(f.student_id));
      const feeItems = parseFeeItems(f.fee_items);

      let computedStatus = "unpaid";
      if (charged <= 0 || outstanding <= 0) computedStatus = "paid";
      else if (effectivePaid > 0) computedStatus = "partial";

      return {
        ...f,
        studentName: child?.full_name || "Child",
        className: child?.class_name || "",
        charged,
        paid: effectivePaid,
        outstanding,
        dueDate,
        isOverdue,
        computedStatus,
        feeItems,
      };
    });

  // Per-child breakdown (always computed across all linked children for multi-child overview)
  const perChildSummaries = safeChildren.map((child) => {
    const cid = String(child.id);
    const childFees = normalizedAllFees.filter((f) => String(f.student_id) === cid);
    const totalCharged = roundMoney(childFees.reduce((s, f) => s + f.charged, 0));
    const totalPaid = roundMoney(childFees.reduce((s, f) => s + f.paid, 0));
    const outstandingBalance = roundMoney(childFees.reduce((s, f) => s + f.outstanding, 0));
    const overdueBalance = roundMoney(
      childFees.filter((f) => f.isOverdue).reduce((s, f) => s + f.outstanding, 0)
    );
    const progressPct = totalCharged > 0 ? Math.min(100, Math.round((totalPaid / totalCharged) * 1000) / 10) : 0;
    return {
      studentId: cid,
      fullName: child.full_name || "Child",
      className: child.class_name || "",
      studentCode: child.student_code || "",
      totalCharged,
      totalPaid,
      outstandingBalance,
      overdueBalance,
      progressPct,
      billCount: childFees.length,
    };
  });

  // Scoped records for active view (either selected child or entire family)
  const scopedFees = normalizedAllFees.filter((f) => scopedStudentIds.has(String(f.student_id)));
  const feeById = new Map(normalizedAllFees.map((f) => [String(f.id), f]));

  const totalCharged = roundMoney(scopedFees.reduce((s, f) => s + f.charged, 0));
  const totalPaid = roundMoney(scopedFees.reduce((s, f) => s + f.paid, 0));
  const outstandingBalance = roundMoney(scopedFees.reduce((s, f) => s + f.outstanding, 0));
  const paymentProgressPct =
    totalCharged > 0 ? Math.min(100, Math.round((totalPaid / totalCharged) * 1000) / 10) : 0;

  const outstandingItems = scopedFees
    .filter((f) => f.outstanding > 0)
    .sort((a, b) => {
      if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return b.outstanding - a.outstanding;
    });
  const overdueBalance = roundMoney(
    outstandingItems.filter((f) => f.isOverdue).reduce((s, f) => s + f.outstanding, 0)
  );
  const overdueCount = outstandingItems.filter((f) => f.isOverdue).length;

  // Term-by-term summary & real previous vs current term comparison
  const termMap = new Map();
  for (const f of scopedFees) {
    const ay = String(f.academic_year || "Current Session").trim();
    const tm = String(f.term || "Term").trim();
    const key = `${ay}::${tm}`;
    if (!termMap.has(key)) {
      termMap.set(key, {
        key,
        academicYear: ay,
        term: tm,
        label: `${tm} (${ay})`,
        shortLabel: `${tm.replace(/ Term$/i, "")} ${ay.slice(0, 4)}`,
        sortOrder: termSortKey(ay, tm),
        charged: 0,
        paid: 0,
        outstanding: 0,
        billCount: 0,
      });
    }
    const bucket = termMap.get(key);
    bucket.charged = roundMoney(bucket.charged + f.charged);
    bucket.paid = roundMoney(bucket.paid + f.paid);
    bucket.outstanding = roundMoney(bucket.outstanding + f.outstanding);
    bucket.billCount += 1;
  }

  const termSummaries = [...termMap.values()]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((t) => ({
      ...t,
      progressPct: t.charged > 0 ? Math.min(100, Math.round((t.paid / t.charged) * 1000) / 10) : 0,
    }));

  // Previous vs Current term comparison ONLY when >= 2 real academic terms exist
  let termComparison = null;
  if (termSummaries.length >= 2) {
    const currentTerm = termSummaries[termSummaries.length - 1];
    const previousTerm = termSummaries[termSummaries.length - 2];
    const chargedDelta = roundMoney(currentTerm.charged - previousTerm.charged);
    const paidDelta = roundMoney(currentTerm.paid - previousTerm.paid);
    const progressDelta = Math.round((currentTerm.progressPct - previousTerm.progressPct) * 10) / 10;
    termComparison = {
      currentTerm,
      previousTerm,
      chargedDelta,
      paidDelta,
      progressDelta,
    };
  }

  // Itemized Fee Breakdown strictly from real `fee_items` (zero invented categories)
  const categoryTotals = new Map();
  let itemizedRecordCount = 0;
  let unitemizedTotal = 0;
  let unitemizedCount = 0;

  for (const f of scopedFees) {
    if (f.feeItems.length > 0) {
      itemizedRecordCount += 1;
      for (const item of f.feeItems) {
        const std = STANDARD_FEE_CATEGORIES.find((c) => c.key === item.categoryKey) || STANDARD_FEE_CATEGORIES[5];
        if (!categoryTotals.has(std.key)) {
          categoryTotals.set(std.key, {
            key: std.key,
            label: std.label,
            amount: 0,
            items: [],
          });
        }
        const cat = categoryTotals.get(std.key);
        cat.amount = roundMoney(cat.amount + item.amount);
        cat.items.push({
          label: item.label,
          amount: item.amount,
          studentName: f.studentName,
          termLabel: `${f.term} · ${f.academic_year}`,
        });
      }
    } else if (f.charged > 0) {
      unitemizedTotal = roundMoney(unitemizedTotal + f.charged);
      unitemizedCount += 1;
    }
  }

  const feeBreakdown = [];
  for (const cat of STANDARD_FEE_CATEGORIES) {
    const found = categoryTotals.get(cat.key);
    if (found && found.amount > 0) {
      feeBreakdown.push({
        ...found,
        sharePct: totalCharged > 0 ? Math.round((found.amount / totalCharged) * 1000) / 10 : 0,
      });
    }
  }
  if (unitemizedTotal > 0) {
    feeBreakdown.push({
      key: "recorded_lump_sum",
      label: itemizedRecordCount > 0 ? "Unitemized Term School Fees" : "Recorded Term School Fees (Not Yet Itemized)",
      amount: unitemizedTotal,
      sharePct: totalCharged > 0 ? Math.round((unitemizedTotal / totalCharged) * 1000) / 10 : 0,
      unitemizedCount,
      items: [],
    });
  }

  // Payment History (confirmed/reversed posted payments + pending/rejected bank transfer proofs)
  const scopedPayments = dedupedAllPayments.filter((p) => scopedStudentIds.has(String(p.student_id || "")));
  const historyRows = scopedPayments.map((p) => {
    const cls = classifyPaymentRecord(p);
    const fee = feeById.get(String(p.fee_record_id || ""));
    const child = childById.get(String(p.student_id || ""));
    return {
      id: String(p.id || ""),
      source: "payment",
      date: p.paid_at || p.created_at || "",
      amount: roundMoney(p.amount),
      method: String(p.payment_method || "Recorded Payment"),
      reference: String(p.reference || "—"),
      statusKey: cls.statusKey,
      statusLabel: cls.statusLabel,
      statusTone: cls.tone,
      countsAsPaid: cls.countsAsPaid,
      canDownloadReceipt: cls.countsAsPaid && Boolean(p.id),
      studentName: child?.full_name || fee?.studentName || "Student",
      termLabel: fee ? `${fee.term} (${fee.academic_year})` : "",
      note: p.reversal_reason || p.note || "",
    };
  });

  // Include non-approved transfer proofs (pending / rejected) transparently in history WITHOUT counting as paid
  const scopedProofs = (Array.isArray(proofs) ? proofs : []).filter(
    (pr) => pr && scopedStudentIds.has(String(pr.student_id || "")) && pr.status !== "approved"
  );
  for (const pr of scopedProofs) {
    const child = childById.get(String(pr.student_id || ""));
    const st = String(pr.status || "pending").toLowerCase();
    historyRows.push({
      id: `proof-${pr.id}`,
      source: "transfer_proof",
      date: pr.created_at || "",
      amount: roundMoney(pr.amount),
      method: "Bank Transfer Proof",
      reference: String(pr.transfer_reference || "—"),
      statusKey: st,
      statusLabel: st === "rejected" ? "Rejected (Not Counted)" : "Pending Verification",
      statusTone: st === "rejected" ? "danger" : "warning",
      countsAsPaid: false,
      canDownloadReceipt: false,
      studentName: child?.full_name || "Student",
      termLabel: pr.review_note || "",
      note: pr.review_note || "Awaiting bursar review",
    });
  }

  historyRows.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));

  const confirmedPaymentsCount = historyRows.filter((r) => r.countsAsPaid).length;
  const excludedPaymentsCount = historyRows.filter((r) => !r.countsAsPaid).length;

  return {
    scope: selectedChildId && selectedChildId !== "all" ? "child" : "family",
    selectedChildId: selectedChildId || "all",
    childCount: safeChildren.length,
    kpis: {
      totalCharged,
      totalPaid,
      outstandingBalance,
      paymentProgressPct,
      overdueBalance,
      overdueCount,
      confirmedPaymentsCount,
      excludedPaymentsCount,
    },
    perChildSummaries,
    termSummaries,
    termComparison,
    feeBreakdown,
    hasItemizedBreakdown: itemizedRecordCount > 0,
    outstandingItems,
    scopedFees,
    paymentHistory: historyRows,
  };
}

/**
 * Accessible SVG Donut Chart showing Paid vs Outstanding Balance.
 */
export function renderPaidVsOutstandingSvgChart({
  totalCharged = 0,
  totalPaid = 0,
  outstandingBalance = 0,
  progressPct = 0,
  currencySymbol = "₦",
} = {}) {
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const safePct = Math.max(0, Math.min(100, Number(progressPct) || 0));
  const paidStroke = (safePct / 100) * circumference;
  const remainingStroke = Math.max(0, circumference - paidStroke);

  return `
    <div class="sf-pfin-donut-wrap">
      <svg class="sf-pfin-donut-svg" viewBox="0 0 132 132" role="img" aria-label="Payment progress ${safePct.toFixed(1)} percent paid">
        <circle cx="66" cy="66" r="${radius}" fill="none" stroke="var(--line, #e2e8f0)" stroke-width="14" />
        ${
          totalCharged > 0
            ? `<circle
                cx="66"
                cy="66"
                r="${radius}"
                fill="none"
                stroke="#16a34a"
                stroke-width="14"
                stroke-linecap="round"
                stroke-dasharray="${paidStroke.toFixed(2)} ${remainingStroke.toFixed(2)}"
                transform="rotate(-90 66 66)"
              />`
            : ""
        }
        <text x="66" y="62" text-anchor="middle" class="sf-pfin-donut-pct">${Math.round(safePct)}%</text>
        <text x="66" y="79" text-anchor="middle" class="sf-pfin-donut-sub">Settled</text>
      </svg>
      <div class="sf-pfin-donut-legend">
        <div class="sf-pfin-legend-row">
          <span class="sf-dp-color-dot" style="background:#16a34a" aria-hidden="true"></span>
          <span>Amount Paid</span>
          <strong class="sf-num">${esc(formatCurrencyValue(totalPaid, currencySymbol))}</strong>
        </div>
        <div class="sf-pfin-legend-row">
          <span class="sf-dp-color-dot" style="background:#dc2626" aria-hidden="true"></span>
          <span>Outstanding</span>
          <strong class="sf-num">${esc(formatCurrencyValue(outstandingBalance, currencySymbol))}</strong>
        </div>
        <div class="sf-pfin-legend-row">
          <span class="sf-dp-color-dot" style="background:#64748b" aria-hidden="true"></span>
          <span>Total Billed</span>
          <strong class="sf-num">${esc(formatCurrencyValue(totalCharged, currencySymbol))}</strong>
        </div>
      </div>
    </div>
  `;
}

/**
 * Crisp horizontal grouped bars comparing Billed vs Paid across real academic terms.
 */
export function renderTermComparisonSvgChart({ termSummaries = [], currencySymbol = "₦" } = {}) {
  if (!termSummaries.length) {
    return `<p class="muted" style="margin:8px 0 0">Term financial summaries will appear once term bills are recorded by the school.</p>`;
  }
  const maxVal = Math.max(1, ...termSummaries.map((t) => Math.max(t.charged, t.paid)));
  return `
    <div class="sf-pfin-term-bars" role="list" aria-label="Financial summary by academic term">
      ${termSummaries
        .map((t) => {
          const chargedW = Math.max(4, Math.round((t.charged / maxVal) * 100));
          const paidW = t.paid > 0 ? Math.max(3, Math.round((t.paid / maxVal) * 100)) : 0;
          return `
            <div class="sf-pfin-term-bar-item" role="listitem">
              <div class="sf-pfin-term-bar-head">
                <strong>${esc(t.label)}</strong>
                <span class="sf-num">${esc(formatCurrencyValue(t.paid, currencySymbol))} / ${esc(
                  formatCurrencyValue(t.charged, currencySymbol)
                )} (${t.progressPct.toFixed(0)}%)</span>
              </div>
              <div class="sf-pfin-dual-track" aria-hidden="true">
                <div class="sf-pfin-dual-billed" style="width:${chargedW}%">
                  <div class="sf-pfin-dual-paid" style="width:${
                    t.charged > 0 ? Math.min(100, Math.round((t.paid / t.charged) * 100)) : 0
                  }%"></div>
                </div>
              </div>
              <div class="sf-pfin-term-bar-foot">
                <span>Outstanding: <strong class="sf-num">${esc(formatCurrencyValue(t.outstanding, currencySymbol))}</strong></span>
                <span>${t.billCount} ${t.billCount === 1 ? "bill" : "bills"}</span>
              </div>
            </div>
          `;
        })
        .join("")}
    </div>
  `;
}
