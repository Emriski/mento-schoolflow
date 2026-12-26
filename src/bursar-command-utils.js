// Pure data aggregation, Debtors Desk, daily cash-up, Quick-Pay preview, and
// sanitized CSV export builders for the SchoolFlow Bursar Command Centre.
// Operates strictly on live existing school_fee_records, school_fee_payments,
// students, classes, and student_guardians data (zero schema migrations required).

import {
  formatPaymentMethodLabel,
  isPaymentReversed,
  sanitizeCsvCell,
} from "./finance-export-utils.js";

function round2(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

function toLocalYmd(dateLike) {
  const d = dateLike instanceof Date ? dateLike : new Date(dateLike);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function buildGuardianLookup(guardians = []) {
  const map = new Map();
  for (const g of Array.isArray(guardians) ? guardians : []) {
    if (!g?.student_id) continue;
    const prev = map.get(g.student_id);
    if (!prev || (!prev.guardian_phone && g.guardian_phone) || (!prev.guardian_user_id && g.guardian_user_id)) {
      map.set(g.student_id, g);
    }
  }
  return map;
}

/**
 * Computes today's net cash-up breakdown by payment method from posted (non-reversed) payments.
 */
export function buildDailyCashUpSummary({ feePayments = [], now = new Date() } = {}) {
  const todayKey = toLocalYmd(now);
  const methodMap = new Map();
  let totalCollected = 0;
  let receiptCount = 0;

  for (const p of Array.isArray(feePayments) ? feePayments : []) {
    if (!p || isPaymentReversed(p)) continue;
    if (!p.paid_at || toLocalYmd(p.paid_at) !== todayKey) continue;
    const amt = round2(Math.max(0, Number(p.amount || 0)));
    if (amt <= 0) continue;
    const methodKey = String(p.payment_method || "other").trim().toLowerCase() || "other";
    const entry = methodMap.get(methodKey) || {
      methodKey,
      methodLabel: formatPaymentMethodLabel(methodKey),
      amount: 0,
      count: 0,
    };
    entry.amount = round2(entry.amount + amt);
    entry.count += 1;
    methodMap.set(methodKey, entry);
    totalCollected = round2(totalCollected + amt);
    receiptCount += 1;
  }

  const byMethod = [...methodMap.values()].sort(
    (a, b) => b.amount - a.amount || a.methodLabel.localeCompare(b.methodLabel)
  );

  return {
    dateKey: todayKey,
    totalCollected,
    receiptCount,
    byMethod,
  };
}

/**
 * Computes the complete Bursar Command Centre model:
 * - Executive collection KPIs (expected, collected, outstanding, collection rate, debtor counts)
 * - Class-by-class collection breakdown matrix
 * - Actionable Debtors Desk sorted by highest balance owed
 * - Today's payment-method cash-up summary
 */
export function buildBursarCommandSummary({
  feeRecords = [],
  feePayments = [],
  students = [],
  classes = [],
  guardians = [],
  parentProofs = [],
  yearFilter = "all",
  termFilter = "all",
  classFilter = "all",
  searchQuery = "",
  now = new Date(),
} = {}) {
  const safeStudents = Array.isArray(students) ? students : [];
  const safeClasses = Array.isArray(classes) ? classes : [];
  const safeRecords = Array.isArray(feeRecords) ? feeRecords : [];
  const safeProofs = Array.isArray(parentProofs) ? parentProofs : [];

  const studentById = new Map(safeStudents.map((s) => [s.id, s]));
  const classById = new Map(safeClasses.map((c) => [c.id, c]));
  const guardianByStudent = buildGuardianLookup(guardians);

  const normYear = String(yearFilter || "all").trim().toLowerCase();
  const normTerm = String(termFilter || "all").trim().toLowerCase();
  const normClass = String(classFilter || "all").trim();
  const normQuery = String(searchQuery || "").trim().toLowerCase();

  // Filter fee records by academic year and term first (for full class breakdown)
  const periodRecords = safeRecords.filter((r) => {
    if (!r) return false;
    if (normYear !== "all" && String(r.academic_year || "").trim().toLowerCase() !== normYear) {
      return false;
    }
    if (normTerm !== "all" && String(r.term || "").trim().toLowerCase() !== normTerm) {
      return false;
    }
    return true;
  });

  // Active admitted students per class
  const activeStudents = safeStudents.filter(
    (s) => s && s.active !== false && String(s.admission_status || "admitted").toLowerCase() === "admitted"
  );

  // Initialize class buckets for all school classes
  const classBuckets = new Map();
  for (const cls of safeClasses) {
    if (!cls?.id) continue;
    classBuckets.set(cls.id, {
      classId: cls.id,
      className: cls.name || "Unnamed Class",
      activeStudentCount: 0,
      billedStudentIds: new Set(),
      billedCount: 0,
      paidCount: 0,
      partPaidCount: 0,
      unpaidCount: 0,
      debtorCount: 0,
      expectedTotal: 0,
      collectedTotal: 0,
      outstandingTotal: 0,
    });
  }

  function ensureClassBucket(classId) {
    const key = classId || "__unassigned__";
    if (!classBuckets.has(key)) {
      const clsObj = classId ? classById.get(classId) : null;
      classBuckets.set(key, {
        classId: key,
        className: clsObj?.name || "Unassigned Class",
        activeStudentCount: 0,
        billedStudentIds: new Set(),
        billedCount: 0,
        paidCount: 0,
        partPaidCount: 0,
        unpaidCount: 0,
        debtorCount: 0,
        expectedTotal: 0,
        collectedTotal: 0,
        outstandingTotal: 0,
      });
    }
    return classBuckets.get(key);
  }

  for (const st of activeStudents) {
    const bucket = ensureClassBucket(st.class_id || "__unassigned__");
    bucket.activeStudentCount += 1;
  }

  const allDebtors = [];

  for (const r of periodRecords) {
    const student = studentById.get(r.student_id) || {
      id: r.student_id,
      full_name: "Student record",
      student_code: "",
      class_id: null,
    };
    const classId = student.class_id || "__unassigned__";
    const bucket = ensureClassBucket(classId);

    const due = round2(Math.max(0, Number(r.amount_due || 0)));
    const paid = round2(Math.max(0, Number(r.amount_paid || 0)));
    const balance = round2(Math.max(0, due - paid));
    const status = paid <= 0 ? "unpaid" : due > 0 && paid >= due ? "paid" : "part_payment";

    bucket.billedCount += 1;
    if (r.student_id) bucket.billedStudentIds.add(r.student_id);
    bucket.expectedTotal = round2(bucket.expectedTotal + due);
    bucket.collectedTotal = round2(bucket.collectedTotal + paid);
    bucket.outstandingTotal = round2(bucket.outstandingTotal + balance);

    if (status === "paid") bucket.paidCount += 1;
    else if (status === "part_payment") bucket.partPaidCount += 1;
    else bucket.unpaidCount += 1;

    if (balance > 0) {
      bucket.debtorCount += 1;
      const g = guardianByStudent.get(student.id) || null;
      const paidPct = due > 0 ? Math.min(100, Math.round((paid / due) * 100)) : 0;
      allDebtors.push({
        feeRecordId: r.id,
        studentId: student.id,
        studentName: student.full_name || "Student record",
        studentCode: student.student_code || "",
        classId,
        className: bucket.className,
        academicYear: String(r.academic_year || ""),
        term: String(r.term || ""),
        due,
        paid,
        balance,
        paidPct,
        status,
        statusLabel: status === "part_payment" ? "Part payment" : "Unpaid",
        guardianName: g?.guardian_name || "",
        guardianPhone: g?.guardian_phone || "",
        guardianUserId: g?.guardian_user_id || "",
        note: String(r.note || "").trim(),
      });
    }
  }

  const classBreakdown = [...classBuckets.values()]
    .filter((b) => b.activeStudentCount > 0 || b.billedCount > 0)
    .map((b) => {
      const unbilledCount = Math.max(0, b.activeStudentCount - b.billedStudentIds.size);
      const collectionRate =
        b.expectedTotal > 0 ? Math.min(100, Math.round((b.collectedTotal / b.expectedTotal) * 1000) / 10) : 0;
      return {
        classId: b.classId,
        className: b.className,
        activeStudentCount: b.activeStudentCount,
        billedCount: b.billedCount,
        unbilledCount,
        paidCount: b.paidCount,
        partPaidCount: b.partPaidCount,
        unpaidCount: b.unpaidCount,
        debtorCount: b.debtorCount,
        expectedTotal: b.expectedTotal,
        collectedTotal: b.collectedTotal,
        outstandingTotal: b.outstandingTotal,
        collectionRate,
      };
    })
    .sort(
      (a, b) =>
        b.outstandingTotal - a.outstandingTotal ||
        b.expectedTotal - a.expectedTotal ||
        a.className.localeCompare(b.className)
    );

  // Scoped totals reflect classFilter if a specific class is focused
  const scopedClasses =
    normClass && normClass !== "all"
      ? classBreakdown.filter((c) => c.classId === normClass)
      : classBreakdown;

  const totals = scopedClasses.reduce(
    (acc, c) => {
      acc.activeStudentCount += c.activeStudentCount;
      acc.billedCount += c.billedCount;
      acc.unbilledCount += c.unbilledCount;
      acc.paidCount += c.paidCount;
      acc.partPaidCount += c.partPaidCount;
      acc.unpaidCount += c.unpaidCount;
      acc.debtorCount += c.debtorCount;
      acc.expectedTotal = round2(acc.expectedTotal + c.expectedTotal);
      acc.collectedTotal = round2(acc.collectedTotal + c.collectedTotal);
      acc.outstandingTotal = round2(acc.outstandingTotal + c.outstandingTotal);
      return acc;
    },
    {
      activeStudentCount: 0,
      billedCount: 0,
      unbilledCount: 0,
      paidCount: 0,
      partPaidCount: 0,
      unpaidCount: 0,
      debtorCount: 0,
      expectedTotal: 0,
      collectedTotal: 0,
      outstandingTotal: 0,
      collectionRate: 0,
    }
  );
  totals.collectionRate =
    totals.expectedTotal > 0
      ? Math.min(100, Math.round((totals.collectedTotal / totals.expectedTotal) * 1000) / 10)
      : 0;

  // Debtors filtered by optional classFilter and searchQuery, sorted by highest balance
  const debtors = allDebtors
    .filter((d) => {
      if (normClass && normClass !== "all" && d.classId !== normClass) return false;
      if (normQuery) {
        const hay = [
          d.studentName,
          d.studentCode,
          d.className,
          d.guardianName,
          d.guardianPhone,
          d.academicYear,
          d.term,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(normQuery)) return false;
      }
      return true;
    })
    .sort((a, b) => b.balance - a.balance || a.studentName.localeCompare(b.studentName));

  const pendingProofs = safeProofs.filter((p) => String(p?.status || "").toLowerCase() === "pending");
  const pendingProofsAmount = round2(
    pendingProofs.reduce((sum, p) => sum + Math.max(0, Number(p.amount_ngn || p.amount || 0)), 0)
  );

  const todayCashUp = buildDailyCashUpSummary({ feePayments, now });

  return {
    totals,
    classBreakdown,
    scopedClasses,
    debtors,
    totalDebtorsBalance: round2(debtors.reduce((sum, d) => sum + d.balance, 0)),
    pendingProofsCount: pendingProofs.length,
    pendingProofsAmount,
    todayCashUp,
  };
}

/**
 * Pure calculator for the One-Tap Record Payment modal live balance preview & quick-fill presets.
 */
export function computeQuickPayPreview({ due = 0, alreadyPaid = 0, payingNow = 0 } = {}) {
  const safeDue = round2(Math.max(0, Number(due || 0)));
  const safePaid = round2(Math.max(0, Number(alreadyPaid || 0)));
  const safeNow = round2(Math.max(0, Number(payingNow || 0)));
  const currentBalance = round2(Math.max(0, safeDue - safePaid));
  const projectedTotalPaid = round2(safePaid + safeNow);
  const projectedBalance = round2(Math.max(0, safeDue - projectedTotalPaid));
  const overpaymentAmount = round2(Math.max(0, projectedTotalPaid - safeDue));

  let projectedStatus = "Unpaid";
  if (safeDue > 0 && projectedTotalPaid >= safeDue) projectedStatus = "Paid in full";
  else if (projectedTotalPaid > 0) projectedStatus = "Part payment";

  return {
    due: safeDue,
    alreadyPaid: safePaid,
    payingNow: safeNow,
    currentBalance,
    projectedTotalPaid,
    projectedBalance,
    overpaymentAmount,
    projectedStatus,
    presets: {
      full: currentBalance,
      half: round2(currentBalance / 2),
      quarter: round2(currentBalance / 4),
    },
  };
}

/**
 * Builds an Excel-safe UTF-8 CSV for the Class-by-Class Fee Collection report.
 */
export function buildClassCollectionCsv({
  classBreakdown = [],
  totals = {},
  currencyCode = "NGN",
} = {}) {
  const code = String(currencyCode || "NGN").trim().toUpperCase();
  const headers = [
    "Class",
    "Active Students",
    "Billed Records",
    "Unbilled Students",
    "Paid",
    "Part-Paid",
    "Unpaid",
    "Debtors",
    `Expected (${code})`,
    `Collected (${code})`,
    `Outstanding (${code})`,
    "Collection Rate (%)",
  ];

  const rows = (Array.isArray(classBreakdown) ? classBreakdown : []).map((c) => [
    c.className || "",
    String(c.activeStudentCount ?? 0),
    String(c.billedCount ?? 0),
    String(c.unbilledCount ?? 0),
    String(c.paidCount ?? 0),
    String(c.partPaidCount ?? 0),
    String(c.unpaidCount ?? 0),
    String(c.debtorCount ?? 0),
    round2(c.expectedTotal).toFixed(2),
    round2(c.collectedTotal).toFixed(2),
    round2(c.outstandingTotal).toFixed(2),
    `${Number(c.collectionRate || 0).toFixed(1)}%`,
  ]);

  if (rows.length) {
    rows.push([
      "TOTAL",
      String(totals.activeStudentCount ?? 0),
      String(totals.billedCount ?? 0),
      String(totals.unbilledCount ?? 0),
      String(totals.paidCount ?? 0),
      String(totals.partPaidCount ?? 0),
      String(totals.unpaidCount ?? 0),
      String(totals.debtorCount ?? 0),
      round2(totals.expectedTotal).toFixed(2),
      round2(totals.collectedTotal).toFixed(2),
      round2(totals.outstandingTotal).toFixed(2),
      `${Number(totals.collectionRate || 0).toFixed(1)}%`,
    ]);
  }

  const lines = [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(",")),
  ];
  return "\uFEFF" + lines.join("\r\n");
}

/**
 * Builds an Excel-safe UTF-8 CSV for the Debtors / Defaulters Desk export.
 */
export function buildDebtorsListCsv({ debtors = [], currencyCode = "NGN" } = {}) {
  const code = String(currencyCode || "NGN").trim().toUpperCase();
  const headers = [
    "Student",
    "Student ID",
    "Class",
    "Academic Year",
    "Term",
    "Status",
    `Total Due (${code})`,
    `Amount Paid (${code})`,
    `Outstanding Balance (${code})`,
    "Guardian Name",
    "Guardian Phone",
    "Note",
  ];

  const rows = (Array.isArray(debtors) ? debtors : []).map((d) => [
    d.studentName || "",
    d.studentCode || "",
    d.className || "",
    d.academicYear || "",
    d.term || "",
    d.statusLabel || "Unpaid",
    round2(d.due).toFixed(2),
    round2(d.paid).toFixed(2),
    round2(d.balance).toFixed(2),
    d.guardianName || "",
    d.guardianPhone || "",
    d.note || "",
  ]);

  const lines = [
    headers.map(sanitizeCsvCell).join(","),
    ...rows.map((r) => r.map(sanitizeCsvCell).join(",")),
  ];
  return "\uFEFF" + lines.join("\r\n");
}
