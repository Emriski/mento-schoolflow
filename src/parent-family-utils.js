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
    if (m.my_invitation && m.my_invitation.status === "active") return true;
    if (m.class_id && childClassId) return m.class_id === childClassId;
    return (
      m.audience_type === "school_community" ||
      m.audience_type === "school_wide" ||
      m.audience_type === "all_parents" ||
      m.audience_type === "custom_invitees" ||
      !m.class_id
    );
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

/**
 * Builds child-scoped homework items with per-child submission status and overdue flag.
 * Strictly attributes each homework row to the specific child(ren) in that class.
 */
export function buildParentHomeworkSummary({
  children = [],
  selectedChildId = "all",
  homework = [],
  homeworkSubmissions = [],
  todayIso = new Date().toISOString().slice(0, 10),
  limit = 6,
} = {}) {
  const safeChildren = Array.isArray(children) ? children : [];
  const scopedChildren =
    selectedChildId && selectedChildId !== "all"
      ? safeChildren.filter((c) => c && c.id === selectedChildId)
      : safeChildren;
  const safeHw = Array.isArray(homework) ? homework : [];
  const safeSubs = Array.isArray(homeworkSubmissions) ? homeworkSubmissions : [];

  const subMap = new Map();
  for (const s of safeSubs) {
    if (s?.homework_id && s?.student_id) {
      subMap.set(`${s.homework_id}:${s.student_id}`, s);
    }
  }

  const items = [];
  for (const child of scopedChildren) {
    if (!child?.class_id) continue;
    const classHw = safeHw.filter((h) => h && h.class_id === child.class_id);
    for (const hw of classHw) {
      const sub = subMap.get(`${hw.id}:${child.id}`) || null;
      const rawStatus = String(sub?.status || "").trim().toLowerCase();
      const isSubmitted = ["submitted", "graded", "completed", "late_submitted"].includes(rawStatus);
      const dueDate = String(hw.due_date || "").slice(0, 10);
      const isOverdue = !isSubmitted && Boolean(dueDate && todayIso && dueDate < todayIso);
      items.push({
        id: `${hw.id}:${child.id}`,
        homeworkId: hw.id,
        studentId: child.id,
        studentName: child.full_name || "Student",
        className: child.class_name || "",
        subject: hw.subject || "Subject",
        title: hw.title || "Homework",
        dueDate,
        isSubmitted,
        isOverdue,
        statusLabel: isSubmitted
          ? rawStatus === "graded"
            ? "Graded"
            : "Submitted"
          : isOverdue
            ? "Overdue"
            : dueDate === todayIso
              ? "Due today"
              : "Upcoming",
      });
    }
  }

  items.sort((a, b) => {
    const rank = (x) => (x.isOverdue ? 0 : !x.isSubmitted ? 1 : 2);
    const diff = rank(a) - rank(b);
    if (diff !== 0) return diff;
    return String(a.dueDate || "9999-99-99").localeCompare(String(b.dueDate || "9999-99-99"));
  });

  return {
    total: items.length,
    pendingCount: items.filter((i) => !i.isSubmitted).length,
    overdueCount: items.filter((i) => i.isOverdue).length,
    items: items.slice(0, limit),
  };
}

/**
 * Builds an ordered list of actionable parent notifications strictly scoped to selectedChildId.
 */
export function buildParentActionableAlerts({
  children = [],
  selectedChildId = "all",
  fees = [],
  proofs = [],
  attendance = [],
  homework = [],
  homeworkSubmissions = [],
  announcements = [],
  meetings = [],
  radioSummary = null,
  todayIso = new Date().toISOString().slice(0, 10),
} = {}) {
  const safeChildren = Array.isArray(children) ? children : [];
  const scopedChildren =
    selectedChildId && selectedChildId !== "all"
      ? safeChildren.filter((c) => c && c.id === selectedChildId)
      : safeChildren;
  const scopedChildIds = new Set(scopedChildren.map((c) => c.id));

  const alerts = [];

  const liveBroadcast = Boolean(radioSummary?.isLive);
  const unreadBroadcasts = Math.max(0, Number(radioSummary?.unreadCount) || 0);
  if (liveBroadcast || unreadBroadcasts > 0) {
    const latest = radioSummary?.latestBroadcast || null;
    alerts.push({
      id: "school_broadcast",
      severity: liveBroadcast || latest?.isEmergency ? "urgent" : "info",
      title: liveBroadcast
        ? "Live school voice broadcast"
        : `${unreadBroadcasts} unread school voice broadcast${unreadBroadcasts === 1 ? "" : "s"}`,
      detail: liveBroadcast
        ? latest?.speakerName
          ? `${latest.speakerName} is broadcasting live now`
          : "Official administrator voice announcement is live"
        : latest?.senderName
          ? `Latest from ${latest.senderName} · tap to listen`
          : "Listen to official school administrator announcements",
      tab: "radio",
      cta: liveBroadcast ? "Listen Live" : "Listen Now",
    });
  }

  const unreadAnns = (Array.isArray(announcements) ? announcements : []).filter(
    (a) => a && a.active !== false && !a.is_read_by_me
  );
  if (unreadAnns.length > 0) {
    alerts.push({
      id: "unread_announcements",
      severity: unreadAnns.some((a) => a.severity === "urgent") ? "urgent" : "info",
      title: `${unreadAnns.length} unread school announcement${unreadAnns.length === 1 ? "" : "s"}`,
      detail: unreadAnns[0]?.title || "Review official school notices",
      tab: "announcements",
      cta: "Read Notices",
    });
  }

  const hwSummary = buildParentHomeworkSummary({
    children: scopedChildren,
    selectedChildId,
    homework,
    homeworkSubmissions,
    todayIso,
    limit: 20,
  });
  if (hwSummary.overdueCount > 0) {
    alerts.push({
      id: "overdue_homework",
      severity: "urgent",
      title: `${hwSummary.overdueCount} overdue homework item${hwSummary.overdueCount === 1 ? "" : "s"}`,
      detail: hwSummary.items[0]
        ? `${hwSummary.items[0].studentName} · ${hwSummary.items[0].subject}: ${hwSummary.items[0].title}`
        : "Check homework deadlines",
      tab: "academics",
      cta: "View Homework",
    });
  } else if (hwSummary.pendingCount > 0) {
    alerts.push({
      id: "upcoming_homework",
      severity: "info",
      title: `${hwSummary.pendingCount} upcoming assignment${hwSummary.pendingCount === 1 ? "" : "s"}`,
      detail: hwSummary.items[0]
        ? `${hwSummary.items[0].studentName} · Due ${hwSummary.items[0].dueDate || "soon"}`
        : "Review class homework",
      tab: "academics",
      cta: "Open Homework",
    });
  }

  const scopedAtt = (Array.isArray(attendance) ? attendance : []).filter((a) =>
    scopedChildIds.has(a?.student_id)
  );
  const attAlerts = buildAttendanceAlerts({ children: scopedChildren, attendance: scopedAtt });
  if (attAlerts.length > 0) {
    alerts.push({
      id: "attendance_alert",
      severity: attAlerts[0].severity || "warning",
      title: attAlerts[0].title,
      detail: attAlerts[0].detail,
      tab: "attendance",
      cta: "Check Attendance",
    });
  }

  const scopedProofs = (Array.isArray(proofs) ? proofs : []).filter((p) =>
    scopedChildIds.has(p?.student_id)
  );
  const rejectedProofs = scopedProofs.filter((p) => p.status === "rejected");
  if (rejectedProofs.length > 0) {
    alerts.push({
      id: "rejected_transfer_proof",
      severity: "urgent",
      title: `${rejectedProofs.length} transfer proof${rejectedProofs.length === 1 ? "" : "s"} need${rejectedProofs.length === 1 ? "s" : ""} resubmission`,
      detail:
        rejectedProofs[0]?.rejection_reason ||
        "Review the bursar note and upload an updated bank transfer proof.",
      tab: "fees",
      cta: "Resubmit Proof",
    });
  }

  const scopedFees = (Array.isArray(fees) ? fees : []).filter((f) =>
    scopedChildIds.has(f?.student_id)
  );
  const outstanding = scopedFees.reduce(
    (sum, f) => sum + Math.max(0, Number(f.amount_due || 0) - Number(f.amount_paid || 0)),
    0
  );
  if (outstanding > 0) {
    alerts.push({
      id: "fee_balance",
      severity: "warning",
      title: "Outstanding school fee balance",
      detail: "View itemized fee breakdown or upload bank transfer proof.",
      tab: "fees",
      cta: "Review Fees",
    });
  }

  const scopedMeetings = scopeMeetingsToChild(meetings, selectedChildId, safeChildren).filter(
    (m) => m && (m.status === "live" || m.status === "scheduled")
  );
  if (scopedMeetings.length > 0) {
    alerts.push({
      id: "upcoming_meeting",
      severity: scopedMeetings[0].status === "live" ? "urgent" : "info",
      title:
        scopedMeetings[0].status === "live"
          ? `Live meeting: ${scopedMeetings[0].title}`
          : `${scopedMeetings.length} upcoming parent–teacher meeting${scopedMeetings.length === 1 ? "" : "s"}`,
      detail: scopedMeetings[0].title || "View scheduled school meetings",
      tab: "meetings",
      cta: scopedMeetings[0].status === "live" ? "Join Now" : "View Meetings",
    });
  }

  return alerts.slice(0, 5);
}

/**
 * Builds a concise "Today at a Glance" daily briefing for the Parent Portal Overview.
 * Strictly scoped to the selected child (or all linked children) with zero cross-child leakage.
 */
export function buildParentTodayBriefing({
  children = [],
  selectedChildId = "all",
  attendance = [],
  homework = [],
  homeworkSubmissions = [],
  fees = [],
  proofs = [],
  announcements = [],
  meetings = [],
  radioSummary = null,
  todayIso = new Date().toISOString().slice(0, 10),
} = {}) {
  const safeChildren = Array.isArray(children) ? children : [];
  const scopedChildren =
    selectedChildId && selectedChildId !== "all"
      ? safeChildren.filter((c) => c && c.id === selectedChildId)
      : safeChildren;
  const scopedChildIds = new Set(scopedChildren.map((c) => c.id));
  const safeAttendance = Array.isArray(attendance) ? attendance : [];
  const safeFees = Array.isArray(fees) ? fees : [];
  const safeProofs = Array.isArray(proofs) ? proofs : [];

  const perChildToday = scopedChildren.map((child) => {
    const todayRec = safeAttendance.find((a) => {
      if (!a || a.student_id !== child.id) return false;
      const d = String(
        a.session?.attendance_date || a.attendance_date || a.marked_at || ""
      ).slice(0, 10);
      return d === todayIso;
    });
    const rawStatus = String(todayRec?.status || "").trim().toLowerCase();
    const todayAttendanceStatus =
      rawStatus === "present" || rawStatus === "late" || rawStatus === "absent"
        ? rawStatus
        : "not_marked";

    const childHw = buildParentHomeworkSummary({
      children: [child],
      selectedChildId: child.id,
      homework,
      homeworkSubmissions,
      todayIso,
      limit: 50,
    });
    const dueTodayHomeworkCount = childHw.items.filter(
      (i) => !i.isSubmitted && i.dueDate === todayIso
    ).length;

    const childFees = safeFees.filter((f) => f && f.student_id === child.id);
    const outstandingFee =
      Math.round(
        childFees.reduce(
          (sum, f) => sum + Math.max(0, Number(f.amount_due || 0) - Number(f.amount_paid || 0)),
          0
        ) * 100
      ) / 100;

    const childProofs = safeProofs.filter((p) => p && p.student_id === child.id);
    const pendingProofCount = childProofs.filter((p) => p.status === "pending").length;
    const rejectedProofCount = childProofs.filter((p) => p.status === "rejected").length;

    return {
      studentId: child.id,
      fullName: child.full_name || "Student",
      className: child.class_name || "",
      todayAttendanceStatus,
      dueTodayHomeworkCount,
      overdueHomeworkCount: childHw.overdueCount,
      pendingHomeworkCount: childHw.pendingCount,
      outstandingFee,
      pendingProofCount,
      rejectedProofCount,
    };
  });

  const unreadAnnouncements = (Array.isArray(announcements) ? announcements : []).filter(
    (a) => a && a.active !== false && !a.is_read_by_me
  ).length;
  const unreadBroadcasts = Math.max(0, Number(radioSummary?.unreadCount) || 0);
  const liveBroadcast = Boolean(radioSummary?.isLive);

  const scopedMeetings = scopeMeetingsToChild(meetings, selectedChildId, safeChildren);
  const liveMeetings = scopedMeetings.filter((m) => m && m.status === "live").length;
  const scheduledMeetings = scopedMeetings.filter((m) => m && m.status === "scheduled").length;

  const totalOutstanding =
    Math.round(perChildToday.reduce((sum, c) => sum + c.outstandingFee, 0) * 100) / 100;
  const pendingHomework = perChildToday.reduce((sum, c) => sum + c.pendingHomeworkCount, 0);
  const dueTodayHomework = perChildToday.reduce((sum, c) => sum + c.dueTodayHomeworkCount, 0);
  const overdueHomework = perChildToday.reduce((sum, c) => sum + c.overdueHomeworkCount, 0);
  const pendingProofs = perChildToday.reduce((sum, c) => sum + c.pendingProofCount, 0);
  const rejectedProofs = perChildToday.reduce((sum, c) => sum + c.rejectedProofCount, 0);

  const childById = new Map(scopedChildren.map((c) => [c.id, c]));
  const firstUnpaidRecord =
    safeFees.find(
      (f) =>
        f &&
        scopedChildIds.has(f.student_id) &&
        Math.max(0, Number(f.amount_due || 0) - Number(f.amount_paid || 0)) > 0
    ) || null;
  const firstUnpaidFee = firstUnpaidRecord
    ? {
        id: firstUnpaidRecord.id,
        studentId: firstUnpaidRecord.student_id,
        studentName: childById.get(firstUnpaidRecord.student_id)?.full_name || "Student",
        term: firstUnpaidRecord.term || "",
        academicYear: firstUnpaidRecord.academic_year || "",
        balance:
          Math.round(
            Math.max(
              0,
              Number(firstUnpaidRecord.amount_due || 0) - Number(firstUnpaidRecord.amount_paid || 0)
            ) * 100
          ) / 100,
      }
    : null;

  return {
    todayIso,
    perChildToday,
    counts: {
      unreadAnnouncements,
      unreadBroadcasts,
      liveBroadcast,
      liveMeetings,
      scheduledMeetings,
      pendingHomework,
      dueTodayHomework,
      overdueHomework,
      pendingProofs,
      rejectedProofs,
      totalOutstanding,
      totalUpdatesCount:
        unreadAnnouncements + unreadBroadcasts + (liveBroadcast ? 1 : 0) + liveMeetings,
    },
    firstUnpaidFee,
  };
}


