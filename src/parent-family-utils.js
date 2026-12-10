// Pure, database-agnostic multi-child family helpers for SchoolFlow Parent Portal.
// Used by src/parent.js and verified directly by tests/schoolflow.test.mjs.

export function sanitizeStudentPhotoUrl(raw) {
  const s = String(raw || "").trim();
  if (!s || s.length > 1000) return "";
  if (s.startsWith("/assets/")) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === "https:") return parsed.href;
  } catch {
    return "";
  }
  return "";
}

export function getStudentInitials(fullName) {
  const parts = String(fullName || "S")
    .replace(/[^a-zA-Z0-9\s'-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "ST";
  return parts
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join("");
}

export function scopeRecordsToChild(records, selectedChildId, key = "student_id") {
  if (!Array.isArray(records)) return [];
  if (!selectedChildId || selectedChildId === "all") return records;
  return records.filter((item) => item && item[key] === selectedChildId);
}

export function scopeClassRecordsToChildren(records, scopedChildren) {
  if (!Array.isArray(records)) return [];
  const classIds = new Set(
    (Array.isArray(scopedChildren) ? scopedChildren : [])
      .map((c) => c?.class_id)
      .filter(Boolean)
  );
  if (!classIds.size) return [];
  return records.filter((item) => item && classIds.has(item.class_id));
}

export function scopeConversationsToChild(conversations, selectedChildId) {
  if (!Array.isArray(conversations)) return [];
  if (!selectedChildId || selectedChildId === "all") return conversations;
  return conversations.filter((c) => c && c.student_id === selectedChildId);
}

export function scopeMeetingsToChild(meetings, selectedChildId, children = []) {
  if (!Array.isArray(meetings)) return [];
  if (!selectedChildId || selectedChildId === "all") return meetings;
  const child = (Array.isArray(children) ? children : []).find((c) => c.id === selectedChildId);
  const childClassId = child?.class_id || null;
  return meetings.filter((m) => {
    if (!m) return false;
    if (m.student_id) return m.student_id === selectedChildId;
    if (m.class_id && childClassId) return m.class_id === childClassId;
    return m.audience_type === "school_wide" || m.audience_type === "all_parents" || !m.class_id;
  });
}

export function computeFamilyFeeOverview({
  children = [],
  fees = [],
  payments = [],
  proofs = [],
} = {}) {
  const safeChildren = Array.isArray(children) ? children : [];
  const safeFees = Array.isArray(fees) ? fees : [];
  const safePayments = Array.isArray(payments) ? payments : [];
  const safeProofs = Array.isArray(proofs) ? proofs : [];

  const perChild = safeChildren.map((child) => {
    const childFees = safeFees.filter((f) => f.student_id === child.id);
    const childPayments = safePayments.filter(
      (p) => p.student_id === child.id && !p.is_reversed
    );
    const childProofs = safeProofs.filter((p) => p.student_id === child.id);
    const totalDue = childFees.reduce((sum, f) => sum + Math.max(0, Number(f.amount_due || 0)), 0);
    const totalPaid = childFees.reduce((sum, f) => sum + Math.max(0, Number(f.amount_paid || 0)), 0);
    const outstanding = Math.max(0, Math.round((totalDue - totalPaid) * 100) / 100);
    const paidPct = totalDue > 0 ? Math.min(100, Math.round((totalPaid / totalDue) * 100)) : childFees.length ? 100 : 0;
    const pendingProofs = childProofs.filter((p) => p.status === "pending").length;
    const firstUnpaidFee =
      childFees.find((f) => Math.max(0, Number(f.amount_due || 0) - Number(f.amount_paid || 0)) > 0) || null;
    const status = !childFees.length
      ? "no_bills"
      : outstanding === 0
      ? "paid"
      : totalPaid > 0
      ? "part_payment"
      : "unpaid";

    return {
      studentId: child.id,
      studentName: child.full_name || "Student",
      studentCode: child.student_code || "",
      className: child.class_name || "",
      photoUrl: sanitizeStudentPhotoUrl(child.photo_url),
      totalDue: Math.round(totalDue * 100) / 100,
      totalPaid: Math.round(totalPaid * 100) / 100,
      outstanding,
      paidPct,
      feeCount: childFees.length,
      receiptCount: childPayments.length,
      pendingProofs,
      firstUnpaidFeeId: firstUnpaidFee?.id || null,
      status,
    };
  });

  const combinedDue = Math.round(perChild.reduce((n, c) => n + c.totalDue, 0) * 100) / 100;
  const combinedPaid = Math.round(perChild.reduce((n, c) => n + c.totalPaid, 0) * 100) / 100;
  const combinedOutstanding = Math.max(0, Math.round((combinedDue - combinedPaid) * 100) / 100);
  const combinedPct =
    combinedDue > 0
      ? Math.min(100, Math.round((combinedPaid / combinedDue) * 1000) / 10)
      : safeFees.length
      ? 100
      : 0;
  const childrenWithBalance = perChild.filter((c) => c.outstanding > 0).length;

  return {
    childCount: safeChildren.length,
    combinedDue,
    combinedPaid,
    combinedOutstanding,
    combinedPct,
    childrenWithBalance,
    perChild,
  };
}

export function buildPaymentBreakdown({ feeRecord, child, amount, senderName, senderBank, transferReference, transferDate, note = "" }) {
  if (!feeRecord || !child) {
    return { ok: false, error: "Select a valid child and fee statement before continuing." };
  }
  if (feeRecord.student_id !== child.id) {
    return { ok: false, error: "This fee record does not belong to the selected child." };
  }
  const totalDue = Math.max(0, Number(feeRecord.amount_due || 0));
  const alreadyPaid = Math.max(0, Number(feeRecord.amount_paid || 0));
  const currentBalance = Math.max(0, Math.round((totalDue - alreadyPaid) * 100) / 100);
  const payAmount = Math.round(Number(amount || 0) * 100) / 100;

  if (!Number.isFinite(payAmount) || payAmount <= 0) {
    return { ok: false, error: "Enter a valid payment amount greater than zero." };
  }
  if (currentBalance <= 0) {
    return { ok: false, error: "This fee statement is already paid in full." };
  }
  if (payAmount > currentBalance) {
    return {
      ok: false,
      error: "Payment amount cannot exceed the remaining balance for this child.",
    };
  }
  const cleanSender = String(senderName || "").trim();
  const cleanBank = String(senderBank || "").trim();
  const cleanRef = String(transferReference || "").trim();
  const cleanDate = String(transferDate || "").trim();
  if (cleanSender.length < 2 || cleanBank.length < 2 || cleanRef.length < 4) {
    return {
      ok: false,
      error: "Enter sender name, sending bank, and a valid transfer reference (at least 4 characters).",
    };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
    return { ok: false, error: "Select a valid transfer date." };
  }

  const remainingAfter = Math.max(0, Math.round((currentBalance - payAmount) * 100) / 100);
  return {
    ok: true,
    breakdown: {
      studentId: child.id,
      studentName: child.full_name || "Student",
      studentCode: child.student_code || "",
      className: child.class_name || "",
      feeRecordId: feeRecord.id,
      academicYear: feeRecord.academic_year || "",
      term: feeRecord.term || "",
      totalDue,
      alreadyPaid,
      currentBalance,
      payAmount,
      remainingAfter,
      senderName: cleanSender,
      senderBank: cleanBank,
      transferReference: cleanRef,
      transferDate: cleanDate,
      note: String(note || "").trim().slice(0, 240),
    },
  };
}

export function buildAttendanceAlerts({ children = [], attendance = [] } = {}) {
  const safeChildren = Array.isArray(children) ? children : [];
  const safeAttendance = Array.isArray(attendance) ? attendance : [];
  const childById = new Map(safeChildren.map((c) => [c.id, c]));
  const alerts = [];

  for (const child of safeChildren) {
    const records = safeAttendance.filter((a) => a.student_id === child.id);
    if (!records.length) continue;
    const absentCount = records.filter((a) => a.status === "absent").length;
    const lateCount = records.filter((a) => a.status === "late").length;
    const presentOrLate = records.filter((a) => a.status === "present" || a.status === "late").length;
    const rate = Math.round((presentOrLate / records.length) * 1000) / 10;
    if (rate < 90 && records.length >= 3) {
      alerts.push({
        type: "low_rate",
        severity: rate < 80 ? "urgent" : "warning",
        studentId: child.id,
        studentName: child.full_name || "Student",
        className: child.class_name || "",
        title: `${child.full_name || "Student"} · ${rate}% attendance`,
        detail: `${absentCount} absent, ${lateCount} late across ${records.length} recorded days`,
        date: records[0]?.session?.attendance_date || records[0]?.marked_at || "",
      });
    }
  }

  const recentIssues = safeAttendance
    .filter((a) => (a.status === "absent" || a.status === "late") && childById.has(a.student_id))
    .slice(0, 5);

  for (const rec of recentIssues) {
    const child = childById.get(rec.student_id);
    alerts.push({
      type: rec.status,
      severity: rec.status === "absent" ? "urgent" : "warning",
      studentId: child.id,
      studentName: child.full_name || "Student",
      className: child.class_name || "",
      title: `${child.full_name || "Student"} marked ${rec.status}`,
      detail: child.class_name ? `${child.class_name} roll call` : "Class roll call",
      date: rec.session?.attendance_date || rec.marked_at || "",
    });
  }

  return alerts.slice(0, 5);
}

export function buildAcademicUpdates({ children = [], results = [], limit = 5 } = {}) {
  const childById = new Map((Array.isArray(children) ? children : []).map((c) => [c.id, c]));
  return (Array.isArray(results) ? results : [])
    .filter((r) => childById.has(r.student_id))
    .slice(0, limit)
    .map((r) => {
      const child = childById.get(r.student_id);
      return {
        id: r.id,
        studentId: child.id,
        studentName: child.full_name || "Student",
        className: child.class_name || "",
        subject: r.subject || "Subject",
        percentage: Number(r.percentage),
        grade: r.grade || "",
        termLabel: [r.academic_year, r.term].filter(Boolean).join(" · "),
        createdAt: r.created_at || "",
      };
    });
}
