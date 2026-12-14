// Pure utilities for SchoolFlow Fee Payments CSV/PDF exports and Recharts collection statistics.
// All metrics derive strictly from live database fee records and payment rows (never invented).

const METHOD_LABELS = {
  bank_transfer: "Bank Transfer",
  cash: "Cash",
  pos: "POS",
  online: "Online",
  cheque: "Cheque",
  other: "Other",
};

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatPaymentMethodLabel(raw) {
  const key = String(raw || "other").trim().toLowerCase().replace(/\s+/g, "_");
  if (METHOD_LABELS[key]) return METHOD_LABELS[key];
  return key
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ") || "Other";
}

export function sanitizeCsvCell(value) {
  const s = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(s) ? "'" + s : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function formatCurrencyAscii(amount, currencyCode = "NGN") {
  const num = Number(amount || 0);
  const safeNum = Number.isFinite(num) ? num : 0;
  const formatted = safeNum.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${String(currencyCode || "NGN").trim().toUpperCase()} ${formatted}`;
}

export function isPaymentReversed(payment) {
  if (!payment) return false;
  if (payment.is_reversed === true) return true;
  const status = String(payment.status || "").trim().toLowerCase();
  return status === "reversed" || status === "void" || status === "voided";
}

export function normalizeFeePaymentExportRows({
  payments = [],
  feeRecords = [],
  students = [],
  classes = [],
  currencyCode = "NGN",
} = {}) {
  const feeById = new Map((Array.isArray(feeRecords) ? feeRecords : []).map((r) => [r.id, r]));
  const studentById = new Map((Array.isArray(students) ? students : []).map((s) => [s.id, s]));
  const classById = new Map((Array.isArray(classes) ? classes : []).map((c) => [c.id, c]));

  let postedCount = 0;
  let reversedCount = 0;
  let netCollected = 0;
  let totalReversed = 0;

  const rows = (Array.isArray(payments) ? payments : []).map((p) => {
    const fee = feeById.get(p.fee_record_id) || {};
    const studentId = p.student_id || fee.student_id || null;
    const student = studentId ? studentById.get(studentId) : null;
    const classId = student?.class_id || fee.class_id || null;
    const classObj = classId ? classById.get(classId) : null;

    const amount = Math.round(Math.max(0, Number(p.amount || 0)) * 100) / 100;
    const reversed = isPaymentReversed(p);
    if (reversed) {
      reversedCount += 1;
      totalReversed += amount;
    } else {
      postedCount += 1;
      netCollected += amount;
    }

    const paidDate = p.paid_at ? new Date(p.paid_at) : null;
    const validDate = paidDate && !Number.isNaN(paidDate.getTime());
    const dateIso = validDate ? paidDate.toISOString().slice(0, 10) : "";
    const dateDisplay = validDate
      ? paidDate.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
      : "—";

    const rawNote = reversed && p.reversal_reason
      ? `Reversed: ${p.reversal_reason}`
      : String(p.note || "").trim();

    return {
      id: p.id || "",
      dateIso,
      dateDisplay,
      studentName: p.student_name || student?.full_name || "Student",
      studentCode: p.student_code || student?.student_code || "",
      className: p.class_name || classObj?.name || "",
      academicYear: p.academic_year || fee.academic_year || "",
      term: p.term || fee.term || "",
      methodKey: String(p.payment_method || "other").trim().toLowerCase(),
      methodLabel: formatPaymentMethodLabel(p.payment_method),
      reference: String(p.reference || "").trim(),
      amount,
      amountFormatted: formatCurrencyAscii(amount, currencyCode),
      status: reversed ? "Reversed" : "Posted",
      isReversed: reversed,
      note: rawNote,
    };
  });

  return {
    rows,
    summary: {
      totalCount: rows.length,
      postedCount,
      reversedCount,
      netCollected: Math.round(netCollected * 100) / 100,
      totalReversed: Math.round(totalReversed * 100) / 100,
    },
  };
}

export function buildFeePaymentsCsv({ rows = [], currencyCode = "NGN" } = {}) {
  const code = String(currencyCode || "NGN").trim().toUpperCase();
  const headers = [
    "Date",
    "Student",
    "Student ID",
    "Class",
    "Academic Year",
    "Term",
    "Payment Method",
    "Reference",
    `Amount (${code})`,
    "Status",
    "Note / Audit Reason",
  ];
  const lines = [
    headers.map(sanitizeCsvCell).join(","),
    ...(Array.isArray(rows) ? rows : []).map((row) =>
      [
        row.dateIso || row.dateDisplay || "",
        row.studentName || "",
        row.studentCode || "",
        row.className || "",
        row.academicYear || "",
        row.term || "",
        row.methodLabel || "",
        row.reference || "",
        Number(row.amount || 0).toFixed(2),
        row.status || "Posted",
        row.note || "",
      ]
        .map(sanitizeCsvCell)
        .join(",")
    ),
  ];
  return "\uFEFF" + lines.join("\r\n");
}

export function computeFeeCollectionStats({
  feeRecords = [],
  payments = [],
  students = [],
  classes = [],
} = {}) {
  const safeRecords = Array.isArray(feeRecords) ? feeRecords : [];
  const safePayments = Array.isArray(payments) ? payments : [];
  const studentById = new Map((Array.isArray(students) ? students : []).map((s) => [s.id, s]));
  const classById = new Map((Array.isArray(classes) ? classes : []).map((c) => [c.id, c]));

  let totalBilled = 0;
  let totalCollected = 0;
  let totalOutstanding = 0;
  let paidCount = 0;
  let partCount = 0;
  let unpaidCount = 0;

  const classMap = new Map();
  const termMap = new Map();

  for (const r of safeRecords) {
    const due = Math.max(0, Number(r.amount_due || 0));
    const paid = Math.max(0, Number(r.amount_paid || 0));
    const bal = Math.max(0, due - paid);

    totalBilled += due;
    totalCollected += Math.min(paid, due > 0 ? Math.max(due, paid) : paid);
    totalOutstanding += bal;

    if (due > 0 && paid >= due) paidCount += 1;
    else if (paid > 0) partCount += 1;
    else unpaidCount += 1;

    const student = studentById.get(r.student_id);
    const cls = student?.class_id ? classById.get(student.class_id) : null;
    const className = cls?.name || "Unassigned";
    const entry = classMap.get(className) || { name: className, collected: 0, outstanding: 0, billed: 0, students: 0 };
    entry.collected += paid;
    entry.outstanding += bal;
    entry.billed += due;
    entry.students += 1;
    classMap.set(className, entry);

    const termLabel = [String(r.academic_year || "").trim(), String(r.term || "").trim()]
      .filter(Boolean)
      .join(" · ") || "Unspecified Term";
    const termEntry = termMap.get(termLabel) || {
      name: termLabel,
      collected: 0,
      outstanding: 0,
      billed: 0,
      students: 0,
    };
    termEntry.collected += paid;
    termEntry.outstanding += bal;
    termEntry.billed += due;
    termEntry.students += 1;
    termMap.set(termLabel, termEntry);
  }

  const channelMap = new Map();
  const monthMap = new Map();
  const weekMap = new Map();
  let postedReceipts = 0;
  let reversedCount = 0;
  let reversedAmount = 0;
  let postedPaymentSum = 0;

  for (const p of safePayments) {
    const amt = Math.max(0, Number(p.amount || 0));
    if (isPaymentReversed(p)) {
      reversedCount += 1;
      reversedAmount += amt;
      continue;
    }
    postedReceipts += 1;
    postedPaymentSum += amt;

    const methodKey = String(p.payment_method || "other").trim().toLowerCase();
    const methodName = formatPaymentMethodLabel(methodKey);
    const ch = channelMap.get(methodName) || { name: methodName, amount: 0, count: 0 };
    ch.amount += amt;
    ch.count += 1;
    channelMap.set(methodName, ch);

    if (p.paid_at) {
      const d = new Date(p.paid_at);
      if (!Number.isNaN(d.getTime())) {
        const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
        const label = `${MONTH_SHORT[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(-2)}`;
        const m = monthMap.get(key) || { key, label, amount: 0, count: 0 };
        m.amount += amt;
        m.count += 1;
        monthMap.set(key, m);

        // Week bucket anchored to Monday (UTC)
        const utcDay = d.getUTCDay();
        const diffToMon = (utcDay + 6) % 7;
        const mon = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffToMon));
        const weekKey = mon.toISOString().slice(0, 10);
        const weekLabel = `${String(mon.getUTCDate()).padStart(2, "0")} ${MONTH_SHORT[mon.getUTCMonth()]}`;
        const w = weekMap.get(weekKey) || { key: weekKey, label: weekLabel, amount: 0, count: 0 };
        w.amount += amt;
        w.count += 1;
        weekMap.set(weekKey, w);
      }
    }
  }

  const round2 = (n) => Math.round(n * 100) / 100;
  totalBilled = round2(totalBilled);
  totalCollected = round2(totalCollected);
  totalOutstanding = round2(totalOutstanding);
  reversedAmount = round2(reversedAmount);
  postedPaymentSum = round2(postedPaymentSum);

  const collectionRatePct =
    totalBilled > 0 ? Math.min(100, Math.round((totalCollected / totalBilled) * 1000) / 10) : 0;

  const byStatus = [
    { name: "Collected", value: totalCollected, color: "#059669" },
    { name: "Outstanding", value: totalOutstanding, color: "#e2e8f0" },
  ];

  const statusCounts = [
    { key: "paid", label: "Paid in full", count: paidCount, color: "#059669" },
    { key: "part", label: "Part payment", count: partCount, color: "#d97706" },
    { key: "unpaid", label: "Unpaid", count: unpaidCount, color: "#dc2626" },
  ];

  const byChannel = [...channelMap.values()]
    .map((c) => ({ ...c, amount: round2(c.amount) }))
    .sort((a, b) => b.amount - a.amount);

  const byClass = [...classMap.values()]
    .map((c) => ({
      ...c,
      collected: round2(c.collected),
      outstanding: round2(c.outstanding),
      billed: round2(c.billed),
    }))
    .sort((a, b) => b.billed - a.billed)
    .slice(0, 10);

  const byTerm = [...termMap.values()]
    .map((t) => ({
      ...t,
      collected: round2(t.collected),
      outstanding: round2(t.outstanding),
      billed: round2(t.billed),
      ratePct: t.billed > 0 ? Math.min(100, Math.round((t.collected / t.billed) * 1000) / 10) : 0,
    }))
    .sort((a, b) => b.name.localeCompare(a.name))
    .slice(0, 6);

  let runningMonthTotal = 0;
  const byMonth = [...monthMap.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(-12)
    .map((m) => {
      const amount = round2(m.amount);
      runningMonthTotal = round2(runningMonthTotal + amount);
      return {
        name: m.label,
        amount,
        count: m.count,
        cumulative: runningMonthTotal,
        avgReceipt: m.count > 0 ? round2(amount / m.count) : 0,
      };
    });

  let runningWeekTotal = 0;
  const byWeek = [...weekMap.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .slice(-10)
    .map((w) => {
      const amount = round2(w.amount);
      runningWeekTotal = round2(runningWeekTotal + amount);
      return {
        name: w.label,
        amount,
        count: w.count,
        cumulative: runningWeekTotal,
        avgReceipt: w.count > 0 ? round2(amount / w.count) : 0,
      };
    });

  const latestMonth = byMonth.length ? byMonth[byMonth.length - 1] : null;
  const prevMonth = byMonth.length >= 2 ? byMonth[byMonth.length - 2] : null;
  const peakMonth = byMonth.reduce((best, cur) => (!best || cur.amount > best.amount ? cur : best), null);
  const momChangePct =
    latestMonth && prevMonth && prevMonth.amount > 0
      ? Math.round(((latestMonth.amount - prevMonth.amount) / prevMonth.amount) * 1000) / 10
      : null;

  const trendSummary = {
    latestPeriodLabel: latestMonth?.name || "",
    latestPeriodAmount: latestMonth?.amount || 0,
    previousPeriodAmount: prevMonth?.amount || 0,
    changePct: momChangePct,
    peakPeriodLabel: peakMonth?.name || "",
    peakPeriodAmount: peakMonth?.amount || 0,
    avgReceiptAmount: postedReceipts > 0 ? round2(postedPaymentSum / postedReceipts) : 0,
  };

  return {
    hasData: safeRecords.length > 0 || safePayments.length > 0,
    totalBilled,
    totalCollected,
    totalOutstanding,
    collectionRatePct,
    recordCount: safeRecords.length,
    postedReceipts,
    postedPaymentSum,
    reversedCount,
    reversedAmount,
    byStatus,
    statusCounts,
    byChannel,
    byClass,
    byTerm,
    byMonth,
    byWeek,
    trendSummary,
  };
}

const CANONICAL_TERMS = ["First Term", "Second Term", "Third Term"];

export function normalizeTermKey(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!s) return "";
  if (s === "1" || s === "1st" || s === "1st term" || s === "term 1" || s === "first" || s === "first term") {
    return "first term";
  }
  if (s === "2" || s === "2nd" || s === "2nd term" || s === "term 2" || s === "second" || s === "second term") {
    return "second term";
  }
  if (s === "3" || s === "3rd" || s === "3rd term" || s === "term 3" || s === "third" || s === "third term") {
    return "third term";
  }
  return s;
}

export function extractDistinctTerms(feeRecords = [], payments = []) {
  const seen = new Map();
  for (const label of CANONICAL_TERMS) {
    seen.set(normalizeTermKey(label), label);
  }
  for (const r of Array.isArray(feeRecords) ? feeRecords : []) {
    const raw = String(r?.term || "").trim();
    if (!raw) continue;
    const key = normalizeTermKey(raw);
    if (!seen.has(key)) seen.set(key, raw);
  }
  for (const p of Array.isArray(payments) ? payments : []) {
    const raw = String(p?.term || "").trim();
    if (!raw) continue;
    const key = normalizeTermKey(raw);
    if (!seen.has(key)) seen.set(key, raw);
  }
  return [...seen.values()];
}

function toIsoDateLocal(d) {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const dy = String(d.getDate()).padStart(2, "0");
  return `${yr}-${mo}-${dy}`;
}

export function computeDateRangePreset(preset, now = new Date()) {
  const key = String(preset || "all").trim().toLowerCase();
  const ref = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const todayIso = toIsoDateLocal(ref);

  if (key === "all" || key === "clear") {
    return { dateFrom: "", dateTo: "" };
  }
  if (key === "today") {
    return { dateFrom: todayIso, dateTo: todayIso };
  }
  if (key === "7d") {
    const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 6);
    return { dateFrom: toIsoDateLocal(start), dateTo: todayIso };
  }
  if (key === "30d") {
    const start = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 29);
    return { dateFrom: toIsoDateLocal(start), dateTo: todayIso };
  }
  if (key === "this_month") {
    const start = new Date(ref.getFullYear(), ref.getMonth(), 1);
    return { dateFrom: toIsoDateLocal(start), dateTo: todayIso };
  }
  return { dateFrom: "", dateTo: "" };
}

function extractPaymentDateIso(payment) {
  if (!payment?.paid_at) return "";
  const raw = String(payment.paid_at).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  return d.toISOString().slice(0, 10);
}

function getLinkedFeeSettlementStatus(feeRecord) {
  if (!feeRecord) return "unknown";
  const due = Math.max(0, Number(feeRecord.amount_due || 0));
  const paid = Math.max(0, Number(feeRecord.amount_paid || 0));
  if (due > 0 && paid >= due) return "paid";
  if (paid > 0) return "part_payment";
  return "unpaid";
}

export function filterFeePayments({
  payments = [],
  feeRecords = [],
  students = [],
  status = "all",
  term = "all",
  dateFrom = "",
  dateTo = "",
  search = "",
} = {}) {
  const safePayments = Array.isArray(payments) ? payments : [];
  const feeById = new Map((Array.isArray(feeRecords) ? feeRecords : []).map((r) => [r.id, r]));
  const studentById = new Map((Array.isArray(students) ? students : []).map((s) => [s.id, s]));

  const statusKey = String(status || "all").trim().toLowerCase();
  const termKey = String(term || "all").trim().toLowerCase() === "all" ? "all" : normalizeTermKey(term);
  const fromStr = /^\d{4}-\d{2}-\d{2}$/.test(String(dateFrom || "").trim()) ? String(dateFrom).trim() : "";
  const toStr = /^\d{4}-\d{2}-\d{2}$/.test(String(dateTo || "").trim()) ? String(dateTo).trim() : "";
  const query = String(search || "").trim().toLowerCase();

  const invalidDateRange = Boolean(fromStr && toStr && fromStr > toStr);
  let activeCount = 0;
  if (statusKey !== "all") activeCount += 1;
  if (termKey !== "all") activeCount += 1;
  if (fromStr || toStr) activeCount += 1;
  if (query) activeCount += 1;

  if (invalidDateRange) {
    return {
      items: [],
      totalCount: safePayments.length,
      activeCount,
      invalidDateRange: true,
      summary: { totalCount: 0, postedCount: 0, reversedCount: 0, netCollected: 0, totalReversed: 0 },
    };
  }

  const items = [];
  let postedCount = 0;
  let reversedCount = 0;
  let netCollected = 0;
  let totalReversed = 0;

  for (const p of safePayments) {
    const fee = feeById.get(p.fee_record_id) || null;
    const reversed = isPaymentReversed(p);

    if (statusKey === "posted" && reversed) continue;
    if (statusKey === "reversed" && !reversed) continue;
    if (statusKey === "paid") {
      if (reversed || getLinkedFeeSettlementStatus(fee) !== "paid") continue;
    }
    if (statusKey === "part_payment") {
      if (reversed || getLinkedFeeSettlementStatus(fee) !== "part_payment") continue;
    }

    if (termKey !== "all") {
      const paymentTerm = normalizeTermKey(p.term || fee?.term || "");
      if (paymentTerm !== termKey) continue;
    }

    if (fromStr || toStr) {
      const dateIso = extractPaymentDateIso(p);
      if (!dateIso) continue;
      if (fromStr && dateIso < fromStr) continue;
      if (toStr && dateIso > toStr) continue;
    }

    if (query) {
      const studentId = p.student_id || fee?.student_id || null;
      const studentName = String(p.student_name || studentById.get(studentId)?.full_name || "").toLowerCase();
      const ref = String(p.reference || "").toLowerCase();
      const note = String(p.note || p.reversal_reason || "").toLowerCase();
      const method = String(p.payment_method || "").toLowerCase();
      if (
        !studentName.includes(query) &&
        !ref.includes(query) &&
        !note.includes(query) &&
        !method.includes(query)
      ) {
        continue;
      }
    }

    items.push(p);
    const amt = Math.max(0, Number(p.amount || 0));
    if (reversed) {
      reversedCount += 1;
      totalReversed += amt;
    } else {
      postedCount += 1;
      netCollected += amt;
    }
  }

  return {
    items,
    totalCount: safePayments.length,
    activeCount,
    invalidDateRange: false,
    summary: {
      totalCount: items.length,
      postedCount,
      reversedCount,
      netCollected: Math.round(netCollected * 100) / 100,
      totalReversed: Math.round(totalReversed * 100) / 100,
    },
  };
}

function slugifyFilenamePart(raw, fallback = "student") {
  const clean = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
  return clean || fallback;
}

export function buildFeePaymentReceiptModel({
  payment,
  feeRecord = null,
  student = null,
  classObj = null,
  schoolName = "SchoolFlow",
  schoolAddress = "",
  currencyCode = "NGN",
} = {}) {
  const p = payment || {};
  const fee = feeRecord || {};
  const code = String(currencyCode || "NGN").trim().toUpperCase();
  const shortId = String(p.id || "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .slice(0, 8)
    .toUpperCase() || "RECEIPT";
  const receiptNo = `RCP-${shortId}`;

  const reversed = isPaymentReversed(p);
  const amount = Math.round(Math.max(0, Number(p.amount || 0)) * 100) / 100;
  const totalBilled = Math.round(Math.max(0, Number(fee.amount_due || 0)) * 100) / 100;
  const totalPaid = Math.round(Math.max(0, Number(fee.amount_paid || 0)) * 100) / 100;
  const remainingBalance = Math.round(Math.max(0, totalBilled - totalPaid) * 100) / 100;

  const paidDate = p.paid_at ? new Date(p.paid_at) : null;
  const validPaidDate = paidDate && !Number.isNaN(paidDate.getTime());
  const datePaidDisplay = validPaidDate
    ? paidDate.toLocaleString("en-GB", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
  const issuedDateDisplay = new Date().toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

  const studentName = String(p.student_name || student?.full_name || "Student").trim();
  const studentCode = String(p.student_code || student?.student_code || "").trim();
  const className = String(p.class_name || classObj?.name || "").trim();
  const academicYear = String(p.academic_year || fee.academic_year || "").trim();
  const term = String(p.term || fee.term || "").trim();
  const methodLabel = formatPaymentMethodLabel(p.payment_method);
  const reference = String(p.reference || "").trim();
  const note = reversed && p.reversal_reason
    ? `Reversed: ${String(p.reversal_reason).trim()}`
    : String(p.note || "").trim();

  const filename = `receipt-${receiptNo.toLowerCase()}-${slugifyFilenamePart(studentName)}.pdf`;

  return {
    receiptNo,
    filename,
    schoolName: String(schoolName || "SchoolFlow").trim(),
    schoolAddress: String(schoolAddress || "").trim(),
    currencyCode: code,
    issuedDateDisplay,
    datePaidDisplay,
    studentName,
    studentCode,
    className,
    academicYear,
    term,
    sessionTermLabel: [academicYear, term].filter(Boolean).join(" · ") || "—",
    methodLabel,
    reference: reference || "—",
    amount,
    amountFormatted: formatCurrencyAscii(amount, code),
    isReversed: reversed,
    statusLabel: reversed ? "REVERSED / VOIDED" : "POSTED / RECEIVED",
    note,
    hasFeeSummary: totalBilled > 0 || totalPaid > 0,
    totalBilled,
    totalBilledFormatted: formatCurrencyAscii(totalBilled, code),
    totalPaid,
    totalPaidFormatted: formatCurrencyAscii(totalPaid, code),
    remainingBalance,
    remainingBalanceFormatted: formatCurrencyAscii(remainingBalance, code),
  };
}


