import test from "node:test";
import { normalizeStaffPopulation, calculateTeacherSharePercentage } from "../src/staff-population.js";
import { countUniqueGuardianContacts, countUniqueLinkedGuardianAccounts } from "../src/guardian-utils.js";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  detectTimetableConflicts,
  computeHomeworkProgress,
  isHomeworkOverdue,
  buildPrintableTimetableHtml,
} from "../src/academics-utils.js";
import {
  GRADING_SCALE_PRESETS,
  validateGradingScale,
  gradeForPercentage,
  normalizeGradingScale,
} from "../src/grading-scales.js";
import {
  validateGradeWeighting,
  computeWeightedExample,
  computeCaAndExamMax,
} from "../src/grade-weightings.js";
import {
  computeReconciliationSummary,
  normalizePaymentMethod,
  handleFinanceReconciliationRequest,
} from "../api/_lib/finance-reconciliation.js";
import { handleAcademicsBoardRequest } from "../api/_lib/academics-board.js";
import { handleAnnouncementsRequest } from "../api/_lib/announcements.js";
import { handleAcademicAiToolRequest } from "../api/_lib/gemini.js";
import { handleFeeTransferProofRequest } from "../api/_lib/fees-proof.js";
import {
  handleBillingCheckoutRequest,
  handleBankTransferSubmitRequest,
  handlePlatformBillingQueueRequest,
  assertActiveSchoolSubscription,
} from "../api/_lib/billing.js";
import { getSupabaseServerConfig } from "../api/_lib/auth.js";
import { canUserViewLearnResource, handleLearnRequest } from "../api/_lib/learn.js";
import {
  LEARN_MAX_VIDEO_FILE_SIZE_BYTES,
  hasValidMp4Signature,
  sanitizeLearnVideoFilename,
  validateMp4UploadCandidate,
} from "../src/learn-utils.js";
import {
  sanitizeStudentPhotoUrl,
  getStudentInitials,
  scopeRecordsToChild,
  scopeClassRecordsToChildren,
  scopeConversationsToChild,
  scopeMeetingsToChild,
  computeFamilyFeeOverview,
  buildPaymentBreakdown,
  buildAttendanceAlerts,
  buildAcademicUpdates,
} from "../src/parent-family-utils.js";
import {
  normalizeFeePaymentExportRows,
  buildFeePaymentsCsv,
  computeFeeCollectionStats,
  sanitizeCsvCell,
  filterFeePayments,
  extractDistinctTerms,
  computeDateRangePreset,
  buildFeePaymentReceiptModel,
} from "../src/finance-export-utils.js";
import {
  calculateFeeDiscount,
  appendDiscountAuditNote,
  getDiscountTypeLabel,
} from "../src/finance-discount-utils.js";
import { handleFinanceDiscountsRequest } from "../api/_lib/finance-discounts.js";
import {
  CODE128_PATTERNS,
  encodeCode128B,
  buildCode128Svg,
  sanitizeStudentPhotoSource,
  resolveStudentBarcodeValue,
  resolveStudentQrPayload,
  buildQrCodeSvg,
  buildStudentIdCardHtml,
  buildPrintableIdCardsSheetHtml,
  getStudentIdCardPrintCss,
  normalizeIdCardCustomization,
  normalizeIssueDateConfig,
  normalizeSignatureConfig,
  formatIdCardDate,
  resolveEffectiveIssueDate,
  resolveEffectiveSignatureConfig,
  resolveIdCardTheme,
  getContrastTextColor,
  buildEmergencyContactEntries,
} from "../src/student-id-card.js";
import {
  decodeCode128FromLuminanceRow,
  decodeCode128FromImageData,
  parseScannedIdPayload,
  lookupStudentByBarcode,
  normalizeCameraFacingMode,
  getOppositeCameraFacingMode,
  pickVideoDeviceForFacingMode,
  normalizeScanMode,
  matchesScanMode,
  formatScanFormatLabel,
  computeVerificationSessionStats,
  buildVerificationLogCsv,
  createHardwareScannerBuffer,
} from "../src/id-card-scanner.js";
import {
  DEFAULT_GATE_LATE_CUTOFF,
  normalizeGateCutoffTime,
  resolveGateCheckinStatus,
  computeGateSessionStats,
  buildGateCheckinCsv,
  matchStudentFromQr,
} from "../src/qr-attendance.js";
import {
  buildStudentQrBadgeModels,
  buildQrBadgesPrintSheetHtml,
  getQrBadgesPrintCss,
} from "../src/qr-badge-pdf.js";
import {
  normalizeMonthKey,
  formatMonthLabel,
  classifyStudentAttendanceStanding,
  buildMonthlyAttendanceReportModel,
} from "../src/attendance-monthly-pdf.js";
import {
  SCHOOL_PHOTO_DECKS,
  PHOTO_SHOWCASE_SELECTORS,
  resolveShowcaseConfig,
  stepSlideIndex,
} from "../src/photo-showcase.js";
import {
  normalizeAbsentAlertSettings,
  renderAbsentAlertMessage,
  buildAbsentAlertDispatchSummary,
} from "../src/attendance-alerts.js";
import {
  isSafePushEndpointUrl,
  renderAbsentMessage,
} from "../api/_lib/attendance-alerts.js";
import {
  getDashboardShortcutsForRole,
  matchDashboardShortcutHotkey,
  renderDashboardShortcutBarHtml,
} from "../src/dashboard-shortcuts.js";
import {
  buildWeeklyAttendanceTrend,
  renderWeeklyAttendanceTrendHtml,
  renderWeeklyAttendancePopoverHtml,
} from "../src/dashboard-widgets.js";
import {
  DEFAULT_ADMISSION_NUMBER_CONFIG,
  formatAdmissionNumber,
  validateAdmissionNumberConfig,
} from "../src/admission-number-utils.js";
import {
  clearAdmissionNumberFallbackStateForTests,
  handleAdmissionNumberConfigRequest,
  handleRegisterStudentRequest,
} from "../api/_lib/admission-numbers.js";

// ---------------------------------------------------------------------------
// Test helpers: lightweight mock HTTP req/res + scoped global.fetch stub
// ---------------------------------------------------------------------------
function makeReq({ method = "GET", url = "/", token = "valid-bearer-token-1234567890", body = undefined, headers = {} } = {}) {
  return {
    method,
    url,
    headers: {
      host: "localhost:3000",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body,
    socket: { remoteAddress: "127.0.0.1" },
  };
}

function makeRes() {
  const out = { statusCode: 0, headers: {}, rawBody: "", json: null };
  return {
    writeHead(code, headers) {
      out.statusCode = code;
      out.headers = headers || {};
    },
    end(chunk) {
      out.rawBody = chunk ? String(chunk) : "";
      try {
        out.json = out.rawBody ? JSON.parse(out.rawBody) : null;
      } catch {
        out.json = null;
      }
    },
    out,
  };
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function withMockFetch(handler, fn) {
  const originalFetch = global.fetch;
  global.fetch = handler;
  try {
    return await fn();
  } finally {
    global.fetch = originalFetch;
  }
}

function createAuthMockFetch({
  userId = "11111111-1111-4111-8111-111111111111",
  schoolId = "22222222-2222-4222-8222-222222222222",
  role = "admin",
  portal = "staff",
  studentIds = ["33333333-3333-4333-8333-333333333333"],
  classIds = ["44444444-4444-4444-8444-444444444444"],
  extraHandler = null,
} = {}) {
  return async (url, opts = {}) => {
    const u = String(url);
    if (u.includes("/auth/v1/user")) {
      return jsonResponse({ id: userId, email: `${role}@school.test`, user_metadata: { full_name: `Test ${role}` } });
    }
    if (u.includes("/rest/v1/profiles?")) {
      if (portal === "staff") {
        return jsonResponse([{ id: userId, school_id: schoolId, role, full_name: `Test ${role}` }]);
      }
      return jsonResponse([]);
    }
    if (u.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
      return jsonResponse([{ school_id: schoolId, role }]);
    }
    if (u.includes("/rest/v1/rpc/schoolflow_my_school_id")) {
      return jsonResponse(schoolId);
    }
    if (u.includes("/rest/v1/rpc/schoolflow_my_role")) {
      return jsonResponse(role);
    }
    if (u.includes("/rest/v1/student_guardians?")) {
      if (portal === "parent") {
        return jsonResponse(studentIds.map((sid) => ({ school_id: schoolId, student_id: sid })));
      }
      return jsonResponse([]);
    }
    if (u.includes("/rest/v1/students?")) {
      return jsonResponse(studentIds.map((sid, idx) => ({
        id: sid,
        class_id: classIds[idx] || classIds[0],
        full_name: "Adaeze Okafor",
        student_code: "ST-1001",
        class_name: "JS1",
      })));
    }
    if (u.includes("/rest/v1/classes?")) {
      const matched = classIds
        .filter((cid) => !u.includes("id=eq.") || u.includes(`id=eq.${cid}`))
        .map((cid) => ({ id: cid, school_id: schoolId, name: "JS1" }));
      return jsonResponse(matched);
    }
    if (extraHandler) {
      const handled = await extraHandler(u, opts);
      if (handled) return handled;
    }
    // Simulate table-not-yet-migrated (PGRST205) so fallback paths work cleanly in unit tests
    return jsonResponse({ code: "PGRST205", message: "Could not find the table in schema cache" }, 404);
  };
}

// ---------------------------------------------------------------------------
// 1. Academics Utils: Timetable Conflict Detection, Homework & Printable HTML
// ---------------------------------------------------------------------------
test("detectTimetableConflicts catches invalid ranges, class overlaps, and teacher double-bookings", () => {
  const existing = [
    {
      id: "p1",
      class_id: "cls-js1",
      day_of_week: "Monday",
      start_time: "08:00",
      end_time: "08:45",
      subject: "Mathematics",
      teacher_id: "t-ada",
      teacher_name: "Mrs Ada",
    },
  ];

  // Invalid time range
  const badRange = detectTimetableConflicts({
    existingPeriods: existing,
    candidate: { class_id: "cls-js1", day_of_week: "Monday", start_time: "10:00", end_time: "09:30" },
  });
  assert.equal(badRange.ok, false);
  assert.equal(badRange.conflicts[0].type, "invalid_range");

  // Same-class overlap
  const classOverlap = detectTimetableConflicts({
    existingPeriods: existing,
    candidate: { class_id: "cls-js1", day_of_week: "Monday", start_time: "08:30", end_time: "09:15", teacher_id: "t-other" },
  });
  assert.equal(classOverlap.ok, false);
  assert.equal(classOverlap.conflicts[0].type, "class_overlap");

  // Teacher double-booking across a different class
  const teacherOverlap = detectTimetableConflicts({
    existingPeriods: existing,
    candidate: { class_id: "cls-js2", day_of_week: "Monday", start_time: "08:15", end_time: "09:00", teacher_id: "t-ada" },
  });
  assert.equal(teacherOverlap.ok, false);
  assert.equal(teacherOverlap.conflicts[0].type, "teacher_overlap");

  // Back-to-back non-overlapping slot is allowed
  const okSlot = detectTimetableConflicts({
    existingPeriods: existing,
    candidate: { class_id: "cls-js1", day_of_week: "Monday", start_time: "08:45", end_time: "09:30", teacher_id: "t-ada" },
  });
  assert.equal(okSlot.ok, true);
  assert.equal(okSlot.conflicts.length, 0);

  // Editing self (ignoreId) does not self-conflict
  const selfEdit = detectTimetableConflicts({
    existingPeriods: existing,
    candidate: { class_id: "cls-js1", day_of_week: "Monday", start_time: "08:00", end_time: "08:45", teacher_id: "t-ada" },
    ignoreId: "p1",
  });
  assert.equal(selfEdit.ok, true);
});

test("homework progress & overdue detection and printable timetable HTML escaping", () => {
  const prog = computeHomeworkProgress(
    [{ status: "submitted" }, { status: "submitted" }, { status: "missing" }],
    5
  );
  assert.equal(prog.submitted, 2);
  assert.equal(prog.missing, 1);
  assert.equal(prog.pending, 2);
  assert.equal(prog.completionPct, 40);

  assert.equal(isHomeworkOverdue("2026-01-01", "2026-05-01"), true);
  assert.equal(isHomeworkOverdue("2026-06-01", "2026-05-01"), false);

  const html = buildPrintableTimetableHtml({
    title: "JS1 <script>alert(1)</script>",
    schoolName: "Mento Academy",
    periods: [
      {
        day_of_week: "Monday",
        start_time: "08:00",
        end_time: "08:45",
        subject: "Physics & Chemistry",
        teacher_name: "Mr <img src=x>",
        room: "Lab 1",
      },
    ],
  });
  assert.ok(!html.includes("<script>alert(1)</script>"));
  assert.ok(!html.includes("<img src=x>"));
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(html.includes("Room Lab 1"));
});

// ---------------------------------------------------------------------------
// 2. Grading Scales & Grade Weightings Pure Logic
// ---------------------------------------------------------------------------
test("grading scales validate bands, enforce 0% floor, and grade WAEC/Standard cutoffs accurately", () => {
  const waec = GRADING_SCALE_PRESETS.find((p) => p.id === "waec-a1-f9");
  assert.equal(gradeForPercentage(76, waec), "A1");
  assert.equal(gradeForPercentage(70, waec), "B2");
  assert.equal(gradeForPercentage(50, waec), "C6");
  assert.equal(gradeForPercentage(39, waec), "F9");

  const missingZero = validateGradingScale({
    scaleName: "Broken",
    bands: [
      { grade: "A", minPct: 70 },
      { grade: "B", minPct: 40 },
    ],
  });
  assert.equal(missingZero.ok, false);

  const dupCutoff = validateGradingScale({
    bands: [
      { grade: "A", minPct: 70 },
      { grade: "B", minPct: 70 },
      { grade: "F", minPct: 0 },
    ],
  });
  assert.equal(dupCutoff.ok, false);

  const fallback = normalizeGradingScale({ bands: [{ grade: "ONLY", minPct: 50 }] });
  assert.equal(fallback.isDefault, true);
});

test("grade weightings reject sums != 100 and compute weighted totals accurately", () => {
  assert.equal(validateGradeWeighting({ testsPct: 20, homeworkPct: 20, examsPct: 60 }).ok, true);
  assert.equal(validateGradeWeighting({ testsPct: 30, homeworkPct: 30, examsPct: 50 }).ok, false);
  assert.equal(validateGradeWeighting({ testsPct: -5, homeworkPct: 35, examsPct: 70 }).ok, false);

  const maxes = computeCaAndExamMax({ testsPct: 15, homeworkPct: 15, examsPct: 70 });
  assert.deepEqual(maxes, { testsMax: 15, homeworkMax: 15, caMax: 30, examMax: 70 });

  const ex = computeWeightedExample({
    testsScorePct: 80,
    homeworkScorePct: 100,
    examScorePct: 70,
    weighting: { testsPct: 20, homeworkPct: 20, examsPct: 60 },
  });
  // 16 + 20 + 42 = 78
  assert.equal(ex.total, 78);
});

// ---------------------------------------------------------------------------
// 3. Academics Board API RBAC & Conflict Enforcement
// ---------------------------------------------------------------------------
test("academics board blocks teacher from adding school subjects, allows admin, and blocks overlapping timetables with 409", async () => {
  const schoolId = "22222222-2222-4222-8222-222222222201";
  const classId = "44444444-4444-4444-8444-444444444401";

  // Teacher cannot add subjects to school catalogue
  await withMockFetch(createAuthMockFetch({ schoolId, role: "teacher" }), async () => {
    const res = makeRes();
    await handleAcademicsBoardRequest(
      makeReq({
        method: "POST",
        url: "/api/academics/board",
        body: { action: "add_subject", name: "Further Mathematics", code: "FTH", category: "Science" },
      }),
      res
    );
    assert.equal(res.out.statusCode, 403);
  });

  // Admin can add subjects, is blocked from foreign classes (404), and cannot create overlapping timetables (409)
  await withMockFetch(createAuthMockFetch({ schoolId, role: "admin", classIds: [classId] }), async () => {
    const foreignRes = makeRes();
    await handleAcademicsBoardRequest(
      makeReq({
        method: "POST",
        url: "/api/academics/board",
        body: {
          action: "add_timetable",
          classId: "99999999-9999-4999-8999-999999999999",
          dayOfWeek: "Tuesday",
          startTime: "09:00",
          endTime: "09:45",
          subject: "Physics",
        },
      }),
      foreignRes
    );
    assert.equal(foreignRes.out.statusCode, 404);

    const res = makeRes();
    await handleAcademicsBoardRequest(
      makeReq({
        method: "POST",
        url: "/api/academics/board",
        body: { action: "add_subject", name: "Further Mathematics", code: "FTH", category: "Science" },
      }),
      res
    );
    assert.equal(res.out.statusCode, 201);
    assert.equal(res.out.json?.subject?.name, "Further Mathematics");

    // Add first timetable period
    const resP1 = makeRes();
    await handleAcademicsBoardRequest(
      makeReq({
        method: "POST",
        url: "/api/academics/board",
        body: {
          action: "add_timetable",
          classId,
          dayOfWeek: "Tuesday",
          startTime: "09:00",
          endTime: "09:45",
          subject: "Further Mathematics",
          teacherName: "Mr Okeke",
          room: "Room 4",
        },
      }),
      resP1
    );
    assert.equal(resP1.out.statusCode, 201);

    // Overlapping second timetable period in same class must return 409
    const resP2 = makeRes();
    await handleAcademicsBoardRequest(
      makeReq({
        method: "POST",
        url: "/api/academics/board",
        body: {
          action: "add_timetable",
          classId,
          dayOfWeek: "Tuesday",
          startTime: "09:15",
          endTime: "10:00",
          subject: "Physics",
          teacherName: "Mrs Bello",
        },
      }),
      resP2
    );
    assert.equal(resP2.out.statusCode, 409);
    assert.ok(Array.isArray(resP2.out.json?.conflicts));
  });
});

// ---------------------------------------------------------------------------
// 4. Announcements Read Acknowledgements & RBAC
// ---------------------------------------------------------------------------
test("announcements allow parents to mark_read but block parents from creating notices", async () => {
  const schoolId = "22222222-2222-4222-8222-222222222202";
  let createdId = null;

  // Admin creates an announcement
  await withMockFetch(createAuthMockFetch({ schoolId, role: "admin" }), async () => {
    const res = makeRes();
    await handleAnnouncementsRequest(
      makeReq({
        method: "POST",
        url: "/api/announcements",
        body: {
          action: "create",
          title: "Midterm Break Notice",
          body: "School closes Thursday at 1pm.",
          severity: "info",
          audience: "all",
        },
      }),
      res
    );
    assert.equal(res.out.statusCode, 200);
    createdId = res.out.json?.announcement?.id;
    assert.ok(createdId);
  });

  // Parent cannot create an announcement
  await withMockFetch(createAuthMockFetch({ schoolId, portal: "parent", role: "parent", userId: "99999999-9999-4999-8999-999999999999" }), async () => {
    const createRes = makeRes();
    await handleAnnouncementsRequest(
      makeReq({
        method: "POST",
        url: "/api/announcements",
        body: { action: "create", title: "Fake", body: "Unauthorized" },
      }),
      createRes
    );
    assert.equal(createRes.out.statusCode, 403);

    // Parent CAN mark_read
    const readRes = makeRes();
    await handleAnnouncementsRequest(
      makeReq({
        method: "POST",
        url: "/api/announcements",
        body: { action: "mark_read", id: createdId },
      }),
      readRes
    );
    assert.equal(readRes.out.statusCode, 200);
    assert.equal(readRes.out.json?.ok, true);

    // Parent GET now reflects is_read_by_me === true and read_count === 1
    const getRes = makeRes();
    await handleAnnouncementsRequest(makeReq({ method: "GET", url: "/api/announcements" }), getRes);
    assert.equal(getRes.out.statusCode, 200);
    const ann = getRes.out.json?.announcements?.find((a) => a.id === createdId);
    assert.ok(ann);
    assert.equal(ann.is_read_by_me, true);
    assert.equal(ann.read_count, 1);
  });
});

// ---------------------------------------------------------------------------
// 5. Financial Reconciliation Math & Strictly Admin-Only Payment Reversals
// ---------------------------------------------------------------------------
test("computeReconciliationSummary calculates billed, net collected, reversed, method breakdown, and proofs", () => {
  assert.equal(normalizePaymentMethod("Bank Transfer"), "bank_transfer");
  assert.equal(normalizePaymentMethod("Paystack"), "online");

  const summary = computeReconciliationSummary({
    feeRecords: [
      { amount_due: 100000, amount_paid: 60000 },
      { amount_due: 50000, amount_paid: 50000 },
    ],
    payments: [
      { amount: 60000, payment_method: "bank_transfer", is_reversed: false },
      { amount: 50000, payment_method: "cash", is_reversed: false },
      { amount: 25000, payment_method: "pos", is_reversed: true },
    ],
    transferProofs: [
      { status: "pending", amount: 40000 },
      { status: "approved", amount: 60000 },
    ],
  });

  assert.equal(summary.totalBilled, 150000);
  assert.equal(summary.totalCollected, 110000);
  assert.equal(summary.totalReversed, 25000);
  assert.equal(summary.grossCollected, 135000);
  assert.equal(summary.outstandingBalance, 40000);
  assert.equal(summary.byMethod.bank_transfer.amount, 60000);
  assert.equal(summary.byMethod.cash.amount, 50000);
  assert.equal(summary.proofsSummary.pending, 1);
  assert.equal(summary.proofsSummary.pendingAmount, 40000);
});

test("finance reversal endpoint strictly restricts reverse_payment to admin with 10-300 char reason", async () => {
  const schoolId = "22222222-2222-4222-8222-222222222203";
  const paymentId = "55555555-5555-4555-8555-555555555555";

  // Head teacher is strictly blocked (403)
  await withMockFetch(createAuthMockFetch({ schoolId, role: "head_teacher" }), async () => {
    const res = makeRes();
    await handleFinanceReconciliationRequest(
      makeReq({
        method: "POST",
        url: "/api/finance/reconciliation",
        body: { action: "reverse_payment", paymentId, reason: "Duplicate cash entry recorded in error" },
      }),
      res
    );
    assert.equal(res.out.statusCode, 403);
  });

  // Teacher is blocked (403)
  await withMockFetch(createAuthMockFetch({ schoolId, role: "teacher" }), async () => {
    const res = makeRes();
    await handleFinanceReconciliationRequest(
      makeReq({
        method: "POST",
        url: "/api/finance/reconciliation",
        body: { action: "reverse_payment", paymentId, reason: "Duplicate cash entry recorded in error" },
      }),
      res
    );
    assert.equal(res.out.statusCode, 403);
  });

  // Parent is blocked (403)
  await withMockFetch(createAuthMockFetch({ schoolId, portal: "parent", role: "parent" }), async () => {
    const res = makeRes();
    await handleFinanceReconciliationRequest(
      makeReq({
        method: "POST",
        url: "/api/finance/reconciliation",
        body: { action: "reverse_payment", paymentId, reason: "Duplicate cash entry recorded in error" },
      }),
      res
    );
    assert.equal(res.out.statusCode, 403);
  });

  // Admin with too-short reason (< 10 chars) is rejected with 400
  await withMockFetch(createAuthMockFetch({ schoolId, role: "admin" }), async () => {
    const res = makeRes();
    await handleFinanceReconciliationRequest(
      makeReq({
        method: "POST",
        url: "/api/finance/reconciliation",
        body: { action: "reverse_payment", paymentId, reason: "mistake" },
      }),
      res
    );
    assert.equal(res.out.statusCode, 400);
  });

  // Admin with valid reason succeeds via RPC
  await withMockFetch(
    createAuthMockFetch({
      schoolId,
      role: "admin",
      extraHandler: (u) => {
        if (u.includes("/rest/v1/rpc/schoolflow_reverse_fee_payment")) {
          return jsonResponse({ payment_id: paymentId, reversed_amount: 50000, new_status: "partial" }, 200);
        }
        return null;
      },
    }),
    async () => {
      const res = makeRes();
      await handleFinanceReconciliationRequest(
        makeReq({
          method: "POST",
          url: "/api/finance/reconciliation",
          body: { action: "reverse_payment", paymentId, reason: "Duplicate bank transfer posted twice by bursar" },
        }),
        res
      );
      assert.equal(res.out.statusCode, 200);
      assert.equal(res.out.json?.ok, true);
      assert.equal(res.out.json?.storage, "supabase");
    }
  );
});

// ---------------------------------------------------------------------------
// 6. Gemini Academic AI RBAC, Feature Gate & Fast Model Fix
// ---------------------------------------------------------------------------
test("Gemini academic AI blocks unauthenticated callers, parents, and disabled FEATURE_AI_CHAT; fast model default fixed", async () => {
  const prevFlag = process.env.FEATURE_AI_CHAT;
  const prevKey = process.env.GEMINI_API_KEY;
  try {
    // 1. Unauthenticated -> 401
    process.env.FEATURE_AI_CHAT = "true";
    process.env.GEMINI_API_KEY = "test-key";
    const unauthRes = makeRes();
    await handleAcademicAiToolRequest(
      makeReq({ method: "POST", url: "/api/ai/academic", token: "", body: { tool: "lesson_plan" } }),
      unauthRes
    );
    assert.equal(unauthRes.out.statusCode, 401);

    // 2. Parent -> 403
    await withMockFetch(createAuthMockFetch({ portal: "parent", role: "parent" }), async () => {
      const parentRes = makeRes();
      await handleAcademicAiToolRequest(
        makeReq({ method: "POST", url: "/api/ai/academic", body: { tool: "lesson_plan", subject: "Maths", topic: "Fractions" } }),
        parentRes
      );
      assert.equal(parentRes.out.statusCode, 403);
    });

    // 3. Feature disabled -> 503
    process.env.FEATURE_AI_CHAT = "false";
    await withMockFetch(createAuthMockFetch({ portal: "staff", role: "teacher" }), async () => {
      const disabledRes = makeRes();
      await handleAcademicAiToolRequest(
        makeReq({ method: "POST", url: "/api/ai/academic", body: { tool: "lesson_plan", subject: "Maths", topic: "Fractions" } }),
        disabledRes
      );
      assert.equal(disabledRes.out.statusCode, 503);
    });
  } finally {
    if (prevFlag === undefined) delete process.env.FEATURE_AI_CHAT;
    else process.env.FEATURE_AI_CHAT = prevFlag;
    if (prevKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevKey;
  }

  // 4. Verify broken gemini-3.1-flash-lite reference is eliminated from api/_lib/gemini.js and .env.example
  const geminiSrc = fs.readFileSync(path.resolve("api/_lib/gemini.js"), "utf8");
  const envExample = fs.readFileSync(path.resolve(".env.example"), "utf8");
  assert.ok(!geminiSrc.includes("gemini-3.1-flash-lite"));
  assert.ok(geminiSrc.includes("gemini-3.5-flash-lite"));
  assert.ok(!envExample.includes("gemini-3.1-flash-lite"));
  assert.ok(envExample.includes("gemini-3.5-flash-lite"));
});

// ---------------------------------------------------------------------------
// 7. Static HTML & Safe DOM Hygiene Checks
// ---------------------------------------------------------------------------
test("portal.html and parent.html have no duplicate element IDs and src/ has zero document.write() calls", () => {
  for (const file of ["portal.html", "parent.html"]) {
    const html = fs.readFileSync(path.resolve(file), "utf8");
    const ids = new Map();
    const re = /\sid="([^"]+)"/g;
    let m;
    while ((m = re.exec(html)) !== null) {
      ids.set(m[1], (ids.get(m[1]) || 0) + 1);
    }
    const dups = [...ids.entries()].filter(([, count]) => count > 1);
    assert.deepEqual(dups, [], `Duplicate IDs found in ${file}: ${JSON.stringify(dups)}`);
  }

  const srcDir = path.resolve("src");
  for (const entry of fs.readdirSync(srcDir)) {
    if (!entry.endsWith(".js")) continue;
    const content = fs
      .readFileSync(path.join(srcDir, entry), "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    assert.ok(!content.includes("document.write("), `Forbidden document.write() found in src/${entry}`);
  }
});

// ---------------------------------------------------------------------------
// 8. Parent Portal Redesign, Photography Asset Integrity & Regression Guards
// ---------------------------------------------------------------------------
test("all referenced school photographs exist on disk and parent portal redesign landmarks & bug fixes hold", () => {
  const filesToScan = ["portal.html", "parent.html", "apply.html", "src/parent.js"];
  const referencedImages = new Set();
  const imgRe = /\/assets\/school\/([a-z0-9._-]+\.(?:jpg|jpeg|png|webp))/gi;

  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.resolve(rel), "utf8");
    let m;
    while ((m = imgRe.exec(content)) !== null) {
      referencedImages.add(m[1]);
    }
  }

  assert.ok(referencedImages.size >= 8, `Expected at least 8 school photos referenced, got ${referencedImages.size}`);
  for (const filename of [
    "parent-child-fees-payment.jpg",
    "parent-family-welcome.jpg",
    "african-classroom-community.jpg",
  ]) {
    assert.ok(referencedImages.has(filename), `Expected new photograph ${filename} to be referenced in the UI`);
  }

  for (const filename of referencedImages) {
    const absPath = path.resolve("public/assets/school", filename);
    assert.ok(fs.existsSync(absPath), `Missing photograph asset on disk: public/assets/school/${filename}`);
    const stat = fs.statSync(absPath);
    assert.ok(stat.size > 10_000, `Photograph asset appears corrupt or empty: public/assets/school/${filename}`);
  }

  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  for (const requiredId of [
    "overview",
    "parentChildSwitcherBar",
    "announcements",
    "parentNavUnreadCount",
    "parentMobileNav",
    "parentMobileMenuTrigger",
    "parentSchoolInfoSummary",
  ]) {
    assert.ok(parentHtml.includes(`id="${requiredId}"`), `parent.html missing required element #${requiredId}`);
  }

  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes("sf-staff-fees-intro"), "portal.html missing Staff School Fees family billing header");
  assert.ok(portalHtml.includes('id="financeFeeForm"'), "portal.html must preserve existing #financeFeeForm");

  const parentJs = fs.readFileSync(path.resolve("src/parent.js"), "utf8");
  assert.ok(!parentJs.includes("activeSchoolId"), "Fixed ReferenceError activeSchoolId must not reappear in src/parent.js");
  assert.ok(
    parentJs.includes("buildPrintableTimetableHtml({") && !parentJs.includes("entries:timetableEntries"),
    "Parent timetable printing must pass periods: to buildPrintableTimetableHtml"
  );
  assert.ok(parentJs.includes("periods:entries"), "Parent timetable printing must pass periods:entries");
});

// ---------------------------------------------------------------------------
// 9. Multi-Child Parent Account (3 Children in Different Classes + Single-Child Compatibility)
// ---------------------------------------------------------------------------
test("parent account with 3 children in different classes isolates records, calculates exact family fees, and preserves single-child support", () => {
  const schoolId = "22222222-2222-4222-8222-222222222222";
  const children = [
    {
      id: "c1111111-1111-4111-8111-111111111111",
      full_name: "Chinedu Adeyemi",
      student_code: "ST-201",
      class_id: "cls-pri4",
      class_name: "Primary 4",
      photo_url: "/assets/school/student-portrait-1.jpg",
    },
    {
      id: "c2222222-2222-4222-8222-222222222222",
      full_name: "Tomiwa Adeyemi",
      student_code: "ST-202",
      class_id: "cls-js1a",
      class_name: "JS 1A",
      photo_url: "https://cdn.example.org/students/tomiwa.jpg",
    },
    {
      id: "c3333333-3333-4333-8333-333333333333",
      full_name: "Zainab Adeyemi",
      student_code: "ST-203",
      class_id: "cls-ss2sci",
      class_name: "SS 2 Science",
      photo_url: "javascript:alert(1)",
    },
  ];

  // Photo sanitization & initials
  assert.equal(sanitizeStudentPhotoUrl(children[0].photo_url), "/assets/school/student-portrait-1.jpg");
  assert.equal(sanitizeStudentPhotoUrl(children[1].photo_url), "https://cdn.example.org/students/tomiwa.jpg");
  assert.equal(sanitizeStudentPhotoUrl(children[2].photo_url), "");
  assert.equal(sanitizeStudentPhotoUrl("data:text/html,<script>alert(1)</script>"), "");
  assert.equal(getStudentInitials(children[0].full_name), "CA");
  assert.equal(getStudentInitials(children[2].full_name), "ZA");

  const attendance = [
    { id: "a1", student_id: children[0].id, status: "present", session: { attendance_date: "2026-10-14" } },
    { id: "a2", student_id: children[0].id, status: "present", session: { attendance_date: "2026-10-13" } },
    { id: "a3", student_id: children[1].id, status: "absent", session: { attendance_date: "2026-10-14" } },
    { id: "a4", student_id: children[1].id, status: "late", session: { attendance_date: "2026-10-13" } },
    { id: "a5", student_id: children[1].id, status: "absent", session: { attendance_date: "2026-10-12" } },
    { id: "a6", student_id: children[2].id, status: "present", session: { attendance_date: "2026-10-14" } },
  ];

  const results = [
    { id: "r1", student_id: children[0].id, subject: "Basic Science", percentage: 88, grade: "A", academic_year: "2026/2027", term: "Term 1" },
    { id: "r2", student_id: children[1].id, subject: "Mathematics", percentage: 74, grade: "B", academic_year: "2026/2027", term: "Term 1" },
    { id: "r3", student_id: children[2].id, subject: "Physics", percentage: 92, grade: "A1", academic_year: "2026/2027", term: "Term 1" },
  ];

  const timetable = [
    { id: "t1", class_id: "cls-pri4", subject: "Verbal Reasoning" },
    { id: "t2", class_id: "cls-js1a", subject: "Business Studies" },
    { id: "t3", class_id: "cls-ss2sci", subject: "Chemistry" },
  ];

  const homework = [
    { id: "h1", class_id: "cls-pri4", title: "Comprehension Passage 4" },
    { id: "h2", class_id: "cls-js1a", title: "Algebra Exercise 3B" },
    { id: "h3", class_id: "cls-ss2sci", title: "Titration Lab Report" },
  ];

  const fees = [
    { id: "f1111111-1111-4111-8111-111111111111", school_id: schoolId, student_id: children[0].id, academic_year: "2026/2027", term: "Term 1", amount_due: 120000, amount_paid: 120000 },
    { id: "f2222222-2222-4222-8222-222222222222", school_id: schoolId, student_id: children[1].id, academic_year: "2026/2027", term: "Term 1", amount_due: 185000, amount_paid: 100000 },
    { id: "f3333333-3333-4333-8333-333333333333", school_id: schoolId, student_id: children[2].id, academic_year: "2026/2027", term: "Term 1", amount_due: 240000, amount_paid: 0 },
  ];

  const payments = [
    { id: "p1", student_id: children[0].id, fee_record_id: fees[0].id, amount: 120000, is_reversed: false },
    { id: "p2", student_id: children[1].id, fee_record_id: fees[1].id, amount: 100000, is_reversed: false },
    { id: "p3", student_id: children[1].id, fee_record_id: fees[1].id, amount: 25000, is_reversed: true },
  ];

  const conversations = [
    { id: "cv1", student_id: children[0].id, subject: "Primary 4 Reading Progress" },
    { id: "cv2", student_id: children[1].id, subject: "JS 1A Attendance Follow-up" },
    { id: "cv3", student_id: children[2].id, subject: "SS 2 WAEC Registration" },
  ];

  const meetings = [
    { id: "m1", student_id: children[0].id, title: "Chinedu 1-on-1 Review" },
    { id: "m2", class_id: "cls-js1a", title: "JS 1A Parents Forum" },
    { id: "m3", audience_type: "school_wide", title: "Open Day & PTA" },
  ];

  // 1. All 3 children visible in family view ("all")
  assert.equal(scopeRecordsToChild(attendance, "all").length, 6);
  assert.equal(scopeRecordsToChild(results, "all").length, 3);
  assert.equal(scopeClassRecordsToChildren(timetable, children).length, 3);
  assert.equal(scopeClassRecordsToChildren(homework, children).length, 3);
  assert.equal(scopeConversationsToChild(conversations, "all").length, 3);
  assert.equal(scopeMeetingsToChild(meetings, "all", children).length, 3);

  // 2. Switching to Child 2 (Tomiwa, JS 1A) strictly isolates every dataset
  const child2 = children[1];
  assert.deepEqual(scopeRecordsToChild(attendance, child2.id).map((r) => r.id), ["a3", "a4", "a5"]);
  assert.deepEqual(scopeRecordsToChild(results, child2.id).map((r) => r.subject), ["Mathematics"]);
  assert.deepEqual(scopeClassRecordsToChildren(timetable, [child2]).map((r) => r.subject), ["Business Studies"]);
  assert.deepEqual(scopeClassRecordsToChildren(homework, [child2]).map((r) => r.title), ["Algebra Exercise 3B"]);
  assert.deepEqual(scopeRecordsToChild(fees, child2.id).map((r) => r.id), [fees[1].id]);
  assert.deepEqual(scopeRecordsToChild(payments, child2.id).map((r) => r.id), ["p2", "p3"]);
  assert.deepEqual(scopeConversationsToChild(conversations, child2.id).map((r) => r.id), ["cv2"]);
  assert.deepEqual(scopeMeetingsToChild(meetings, child2.id, children).map((r) => r.id), ["m2", "m3"]);

  // 3. Switching to Child 3 (Zainab, SS 2 Science) isolates without leaking Child 1 or Child 2
  const child3 = children[2];
  assert.deepEqual(scopeRecordsToChild(results, child3.id).map((r) => r.subject), ["Physics"]);
  assert.deepEqual(scopeClassRecordsToChildren(timetable, [child3]).map((r) => r.subject), ["Chemistry"]);
  assert.deepEqual(scopeConversationsToChild(conversations, child3.id).map((r) => r.id), ["cv3"]);

  // 4. Family Fee Overview calculates exact combined & per-child math (excluding reversed receipt)
  const overview = computeFamilyFeeOverview({
    children,
    fees,
    payments,
    proofs: [{ id: "pr1", student_id: child3.id, status: "pending" }],
  });
  assert.equal(overview.childCount, 3);
  assert.equal(overview.combinedDue, 545000);
  assert.equal(overview.combinedPaid, 220000);
  assert.equal(overview.combinedOutstanding, 325000);
  assert.equal(overview.childrenWithBalance, 2);
  assert.equal(overview.perChild[0].status, "paid");
  assert.equal(overview.perChild[0].outstanding, 0);
  assert.equal(overview.perChild[0].receiptCount, 1);
  assert.equal(overview.perChild[1].status, "part_payment");
  assert.equal(overview.perChild[1].outstanding, 85000);
  assert.equal(overview.perChild[1].receiptCount, 1); // reversed p3 excluded
  assert.equal(overview.perChild[2].status, "unpaid");
  assert.equal(overview.perChild[2].outstanding, 240000);
  assert.equal(overview.perChild[2].pendingProofs, 1);

  // 5. Payment Breakdown enforces child-fee ownership and balance ceiling
  const mismatched = buildPaymentBreakdown({
    feeRecord: fees[0],
    child: child2,
    amount: 50000,
    senderName: "Mrs Adeyemi",
    senderBank: "GTBank",
    transferReference: "NIP-123456",
    transferDate: "2026-10-15",
  });
  assert.equal(mismatched.ok, false);

  const overpay = buildPaymentBreakdown({
    feeRecord: fees[1],
    child: child2,
    amount: 90000,
    senderName: "Mrs Adeyemi",
    senderBank: "GTBank",
    transferReference: "NIP-123456",
    transferDate: "2026-10-15",
  });
  assert.equal(overpay.ok, false);

  const validBreakdown = buildPaymentBreakdown({
    feeRecord: fees[1],
    child: child2,
    amount: 50000,
    senderName: "Mrs Adeyemi",
    senderBank: "GTBank",
    transferReference: "NIP-884422",
    transferDate: "2026-10-15",
  });
  assert.equal(validBreakdown.ok, true);
  assert.equal(validBreakdown.breakdown.studentId, child2.id);
  assert.equal(validBreakdown.breakdown.className, "JS 1A");
  assert.equal(validBreakdown.breakdown.currentBalance, 85000);
  assert.equal(validBreakdown.breakdown.remainingAfter, 35000);

  // 6. Attendance Alerts & Academic Updates clearly tag each child
  const alerts = buildAttendanceAlerts({ children, attendance });
  assert.ok(alerts.some((a) => a.studentId === child2.id && a.type === "low_rate" && a.severity === "urgent"));
  assert.ok(alerts.every((a) => a.studentName && a.className));

  const updates = buildAcademicUpdates({ children, results });
  assert.equal(updates.length, 3);
  assert.equal(updates[2].studentName, "Zainab Adeyemi");
  assert.equal(updates[2].className, "SS 2 Science");

  // 7. Existing single-child parent account works identically without multi-child assumptions
  const singleOverview = computeFamilyFeeOverview({
    children: [children[0]],
    fees: [fees[0]],
    payments: [payments[0]],
    proofs: [],
  });
  assert.equal(singleOverview.childCount, 1);
  assert.equal(singleOverview.combinedDue, 120000);
  assert.equal(singleOverview.combinedOutstanding, 0);
  assert.equal(singleOverview.childrenWithBalance, 0);
});

// ---------------------------------------------------------------------------
// 10. Multi-Child Parent API Integration & Cross-Parent Access Isolation
// ---------------------------------------------------------------------------
test("3-child parent API serves all 3 classes, binds transfer proofs to the exact child, and blocks another parent", async () => {
  const schoolId = "22222222-2222-4222-8222-222222222222";
  const parentAId = "aaaa1111-1111-4111-8111-111111111111";
  const parentBId = "bbbb2222-2222-4222-8222-222222222222";

  const child1Id = "c1111111-1111-4111-8111-111111111111";
  const child2Id = "c2222222-2222-4222-8222-222222222222";
  const child3Id = "c3333333-3333-4333-8333-333333333333";
  const otherParentChildId = "c4444444-4444-4444-8444-444444444444";

  const class1Id = "d1111111-1111-4111-8111-111111111111";
  const class2Id = "d2222222-2222-4222-8222-222222222222";
  const class3Id = "d3333333-3333-4333-8333-333333333333";

  const fee1Id = "f1111111-1111-4111-8111-111111111111";
  const fee2Id = "f2222222-2222-4222-8222-222222222222";

  const storedProofs = [];
  const feeTable = [
    { id: fee1Id, school_id: schoolId, student_id: child1Id, amount_due: 120000, amount_paid: 20000 },
    { id: fee2Id, school_id: schoolId, student_id: child2Id, amount_due: 185000, amount_paid: 100000 },
  ];
  const timetableTable = [
    { id: "tt1", school_id: schoolId, class_id: class1Id, day_of_week: "Monday", start_time: "08:00", end_time: "08:45", subject: "English" },
    { id: "tt2", school_id: schoolId, class_id: class2Id, day_of_week: "Monday", start_time: "09:00", end_time: "09:45", subject: "Maths" },
    { id: "tt3", school_id: schoolId, class_id: class3Id, day_of_week: "Monday", start_time: "10:00", end_time: "10:45", subject: "Physics" },
  ];
  const homeworkTable = [
    { id: "hw1", school_id: schoolId, class_id: class1Id, title: "Pri 4 Spelling" },
    { id: "hw2", school_id: schoolId, class_id: class2Id, title: "JS 1A Equations" },
    { id: "hw3", school_id: schoolId, class_id: class3Id, title: "SS 2 Optics" },
  ];

  const makeExtraHandler = () => async (url, opts = {}) => {
    if (url.includes("/rest/v1/class_timetables")) {
      const filtered = timetableTable.filter((row) => url.includes(row.class_id));
      return jsonResponse(filtered);
    }
    if (url.includes("/rest/v1/class_homework")) {
      const filtered = homeworkTable.filter((row) => url.includes(row.class_id));
      return jsonResponse(filtered);
    }
    if (url.includes("/rest/v1/school_fee_records")) {
      const matched = feeTable.filter(
        (row) => url.includes(`id=eq.${row.id}`) && url.includes(`student_id=eq.${row.student_id}`)
      );
      return jsonResponse(matched);
    }
    if (url.includes("/rest/v1/student_fee_transfer_proofs")) {
      if ((opts.method || "GET").toUpperCase() === "POST") {
        const rec = JSON.parse(opts.body);
        storedProofs.push(rec);
        return jsonResponse([rec], 201);
      }
      const matched = storedProofs.filter((p) => url.includes(p.student_id));
      return jsonResponse(matched);
    }
    return null;
  };

  // 1. Parent A linked to 3 children in 3 different classes sees all 3 classes on /api/academics/board
  await withMockFetch(
    createAuthMockFetch({
      userId: parentAId,
      schoolId,
      portal: "parent",
      role: "parent",
      studentIds: [child1Id, child2Id, child3Id],
      classIds: [class1Id, class2Id, class3Id],
      extraHandler: makeExtraHandler(),
    }),
    async () => {
      const boardRes = makeRes();
      await handleAcademicsBoardRequest(
        makeReq({ method: "GET", url: "/api/academics/board", headers: { "x-schoolflow-school-id": schoolId } }),
        boardRes
      );
      assert.equal(boardRes.out.statusCode, 200);
      assert.equal(boardRes.out.json.timetables.length, 3);
      assert.equal(boardRes.out.json.homework.length, 3);

      // 2. Parent A submits bank transfer proof for Child 2 -> succeeds and binds strictly to child2Id + fee2Id
      const okProofRes = makeRes();
      await handleFeeTransferProofRequest(
        makeReq({
          method: "POST",
          url: "/api/fees/transfer-proof",
          headers: { "x-schoolflow-school-id": schoolId },
          body: {
            action: "submit",
            studentId: child2Id,
            feeRecordId: fee2Id,
            academicYear: "2026/2027",
            term: "Term 1",
            amountNgn: 50000,
            senderName: "Mrs Adeyemi",
            senderBank: "GTBank",
            transferReference: "NIP-CH2-9911",
            transferDate: "2026-10-15",
          },
        }),
        okProofRes
      );
      assert.equal(okProofRes.out.statusCode, 201);
      assert.equal(okProofRes.out.json.proof.student_id, child2Id);
      assert.equal(okProofRes.out.json.proof.fee_record_id, fee2Id);

      // 3. Parent A trying to pair Child 2 with Child 1's fee record is rejected (404)
      const mismatchRes = makeRes();
      await handleFeeTransferProofRequest(
        makeReq({
          method: "POST",
          url: "/api/fees/transfer-proof",
          headers: { "x-schoolflow-school-id": schoolId },
          body: {
            action: "submit",
            studentId: child2Id,
            feeRecordId: fee1Id,
            academicYear: "2026/2027",
            term: "Term 1",
            amountNgn: 20000,
            senderName: "Mrs Adeyemi",
            senderBank: "GTBank",
            transferReference: "NIP-MISMATCH",
            transferDate: "2026-10-15",
          },
        }),
        mismatchRes
      );
      assert.equal(mismatchRes.out.statusCode, 404);
    }
  );

  // 4. Parent B (another parent in the same school) cannot submit proof for or read Parent A's children
  await withMockFetch(
    createAuthMockFetch({
      userId: parentBId,
      schoolId,
      portal: "parent",
      role: "parent",
      studentIds: [otherParentChildId],
      classIds: ["d4444444-4444-4444-8444-444444444444"],
      extraHandler: makeExtraHandler(),
    }),
    async () => {
      const forbiddenSubmitRes = makeRes();
      await handleFeeTransferProofRequest(
        makeReq({
          method: "POST",
          url: "/api/fees/transfer-proof",
          headers: { "x-schoolflow-school-id": schoolId },
          body: {
            action: "submit",
            studentId: child1Id,
            feeRecordId: fee1Id,
            academicYear: "2026/2027",
            term: "Term 1",
            amountNgn: 10000,
            senderName: "Other Parent",
            senderBank: "Access Bank",
            transferReference: "NIP-INTRUDE",
            transferDate: "2026-10-15",
          },
        }),
        forbiddenSubmitRes
      );
      assert.equal(forbiddenSubmitRes.out.statusCode, 403);

      const parentBListRes = makeRes();
      await handleFeeTransferProofRequest(
        makeReq({ method: "GET", url: "/api/fees/transfer-proof", headers: { "x-schoolflow-school-id": schoolId } }),
        parentBListRes
      );
      assert.equal(parentBListRes.out.statusCode, 200);
      assert.deepEqual(parentBListRes.out.json.proofs, []);
    }
  );

  // 5. Verify additive multi-child migration exists and contains no destructive DDL
  const migrationPath = path.resolve("supabase/migrations/20261210150000_multi_child_parent_guardians.sql");
  assert.ok(fs.existsSync(migrationPath), "Expected multi-child additive migration file to exist");
  const migrationSql = fs.readFileSync(migrationPath, "utf8").toLowerCase();
  assert.ok(!migrationSql.includes("drop table"), "Migration must not drop tables");
  assert.ok(!migrationSql.includes("truncate "), "Migration must not truncate data");
  assert.ok(migrationSql.includes("add column if not exists photo_url"), "Migration should add photo_url safely");
});

// ---------------------------------------------------------------------------
// 11. Staging SQL Rollout Bundle & Migration Hygiene Verification
// ---------------------------------------------------------------------------
test("Staging SQL rollout bundle is additive, atomic, schema-reload enabled, and free of invalid membership column names", () => {
  const bundlePath = path.resolve("supabase/reconciliation/staging_apply_20261209_20261210.sql");
  assert.ok(fs.existsSync(bundlePath), "Expected consolidated Staging rollout bundle to exist");
  const sql = fs.readFileSync(bundlePath, "utf8");
  const lower = sql.toLowerCase();

  assert.ok(sql.includes("BEGIN;") && sql.includes("COMMIT;"), "Rollout bundle should run atomically");
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"), "Rollout bundle should reload PostgREST schema cache");
  assert.ok(!lower.includes("drop table"), "Rollout bundle must never drop tables");
  assert.ok(!lower.includes("truncate "), "Rollout bundle must never truncate tables");

  for (const expectedObject of [
    "public.school_meetings",
    "public.school_announcements",
    "logo_data_url",
    "public.class_grade_weightings",
    "public.school_subjects",
    "public.class_subject_assignments",
    "public.homework_submissions",
    "public.announcement_reads",
    "public.school_grading_scales",
    "public.schoolflow_reverse_fee_payment",
    "public.schoolflow_link_sibling_guardian",
    "add column if not exists photo_url",
  ]) {
    assert.ok(lower.includes(expectedObject.toLowerCase()), `Rollout bundle missing ${expectedObject}`);
  }

  // Guard against the fixed bug in 20261209150000_school_branding_logo.sql (school_memberships uses role_key & status)
  const brandingSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261209150000_school_branding_logo.sql"),
    "utf8"
  );
  assert.ok(!brandingSql.includes("m.role IN"), "school_memberships must query role_key, not role");
  assert.ok(!brandingSql.includes("m.active"), "school_memberships must query status = 'active', not active");
  assert.ok(brandingSql.includes("m.role_key IN ('admin', 'head_teacher')"));
  assert.ok(brandingSql.includes("m.status = 'active'"));
});

// ---------------------------------------------------------------------------
// 12. Fee Payments CSV/PDF Export Utilities & Recharts Collection Statistics
// ---------------------------------------------------------------------------
test("fee payment export utilities normalize rows, prevent CSV formula injection, and compute accurate Recharts collection stats", () => {
  const classes = [
    { id: "cls-1", name: "Primary 5" },
    { id: "cls-2", name: "JS 2A" },
  ];
  const students = [
    { id: "stu-1", full_name: "Adaeze Okafor", student_code: "ST-101", class_id: "cls-1" },
    { id: "stu-2", full_name: "=SUM(A1:A5) Malicious", student_code: "ST-102", class_id: "cls-2" },
    { id: "stu-3", full_name: "Ibrahim Musa", student_code: "ST-103", class_id: "cls-2" },
  ];
  const feeRecords = [
    { id: "fee-1", student_id: "stu-1", academic_year: "2026/2027", term: "First Term", amount_due: 150000, amount_paid: 150000 },
    { id: "fee-2", student_id: "stu-2", academic_year: "2026/2027", term: "First Term", amount_due: 200000, amount_paid: 100000 },
    { id: "fee-3", student_id: "stu-3", academic_year: "2026/2027", term: "First Term", amount_due: 200000, amount_paid: 0 },
  ];
  const payments = [
    { id: "pay-1", fee_record_id: "fee-1", amount: 150000, paid_at: "2026-09-12T10:00:00Z", payment_method: "bank_transfer", reference: "NIP-001", status: "posted", is_reversed: false, note: "Full tuition" },
    { id: "pay-2", fee_record_id: "fee-2", amount: 100000, paid_at: "2026-10-03T11:30:00Z", payment_method: "pos", reference: "POS-204", status: "posted", is_reversed: false, note: "+cmd('calc')" },
    { id: "pay-3", fee_record_id: "fee-2", amount: 50000, paid_at: "2026-10-04T09:00:00Z", payment_method: "cash", reference: "CSH-99", status: "reversed", is_reversed: true, reversal_reason: "Duplicate entry posted twice" },
  ];

  // 1. Normalization joins student/class/term and excludes reversed payment from netCollected
  const { rows, summary } = normalizeFeePaymentExportRows({
    payments,
    feeRecords,
    students,
    classes,
    currencyCode: "NGN",
  });
  assert.equal(rows.length, 3);
  assert.equal(summary.totalCount, 3);
  assert.equal(summary.postedCount, 2);
  assert.equal(summary.reversedCount, 1);
  assert.equal(summary.netCollected, 250000);
  assert.equal(summary.totalReversed, 50000);
  assert.equal(rows[0].className, "Primary 5");
  assert.equal(rows[0].methodLabel, "Bank Transfer");
  assert.equal(rows[2].status, "Reversed");
  assert.ok(rows[2].note.includes("Duplicate entry posted twice"));

  // 2. CSV builder adds UTF-8 BOM, headers, and neutralizes spreadsheet formula injection
  assert.equal(sanitizeCsvCell("=1+1"), "\"'=1+1\"");
  assert.equal(sanitizeCsvCell("+cmd"), "\"'+cmd\"");
  assert.equal(sanitizeCsvCell("-100"), "\"'-100\"");
  assert.equal(sanitizeCsvCell("@evil"), "\"'@evil\"");

  const csv = buildFeePaymentsCsv({ rows, currencyCode: "NGN" });
  assert.ok(csv.startsWith("\uFEFF\"Date\",\"Student\""), "CSV must include UTF-8 BOM and header row");
  assert.ok(csv.includes("\"'=SUM(A1:A5) Malicious\""), "Formula-like student name must be neutralized");
  assert.ok(csv.includes("\"'+cmd('calc')\""), "Formula-like note must be neutralized");
  assert.ok(csv.includes("\"150000.00\""));
  assert.ok(csv.includes("\"Reversed\""));

  // 3. Recharts collection statistics accurately aggregate billed, collected, outstanding, channels, classes, and months
  const stats = computeFeeCollectionStats({ feeRecords, payments, students, classes });
  assert.equal(stats.hasData, true);
  assert.equal(stats.totalBilled, 550000);
  assert.equal(stats.totalCollected, 250000);
  assert.equal(stats.totalOutstanding, 300000);
  assert.equal(stats.collectionRatePct, 45.5);
  assert.equal(stats.postedReceipts, 2);
  assert.equal(stats.reversedCount, 1);
  assert.equal(stats.reversedAmount, 50000);
  assert.deepEqual(
    stats.statusCounts.map((s) => [s.key, s.count]),
    [["paid", 1], ["part", 1], ["unpaid", 1]]
  );
  // Reversed cash payment excluded from channel breakdown
  assert.deepEqual(
    stats.byChannel.map((c) => [c.name, c.amount]),
    [["Bank Transfer", 150000], ["POS", 100000]]
  );
  assert.equal(stats.byClass.length, 2);
  assert.equal(stats.byMonth.length, 2);
  assert.equal(stats.byMonth[0].name, "Sep 26");
  assert.equal(stats.byMonth[1].name, "Oct 26");

  // 4. Empty state returns hasData: false with zero invented metrics
  const emptyStats = computeFeeCollectionStats({ feeRecords: [], payments: [], students: [], classes: [] });
  assert.equal(emptyStats.hasData, false);
  assert.equal(emptyStats.totalBilled, 0);
  assert.equal(emptyStats.collectionRatePct, 0);

  // 5. Verify portal.html exposes Recharts containers and CSV/PDF export buttons with zero duplicate IDs
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  for (const id of [
    "financeCollectionChartRoot",
    "financeFeesChartRoot",
    "exportFeePaymentsCsvBtn",
    "exportFeePaymentsPdfBtn",
    "exportFinanceFeePaymentsCsvBtn",
    "exportFinanceFeePaymentsPdfBtn",
    "exportReconciliationCsvBtn",
    "exportReconciliationPdfBtn",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `portal.html missing required element #${id}`);
  }
});

// ---------------------------------------------------------------------------
// 13. Fee Waivers & Scholarships Discount Modal — Calculation, API Auth, Isolation & Hygiene
// ---------------------------------------------------------------------------
test("fee discount utilities validate bounds accurately and API enforces staff RBAC, school isolation, and persistence", async () => {
  // 1. Fixed amount waiver on partially paid bill
  const fixed = calculateFeeDiscount({
    amountDue: 150000,
    amountPaid: 50000,
    calcMode: "fixed",
    discountValue: 30000,
    discountType: "scholarship",
    reason: "Academic excellence scholarship approved by Principal",
  });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.preview.discountAmount, 30000);
  assert.equal(fixed.preview.newAmountDue, 120000);
  assert.equal(fixed.preview.newBalance, 70000);
  assert.equal(fixed.preview.newPaymentStatus, "part_payment");
  assert.equal(getDiscountTypeLabel("scholarship"), "Scholarship");

  // 2. Percentage scholarship & 100% full waiver on partially paid bill (applied to remaining balance)
  const pct25 = calculateFeeDiscount({
    amountDue: 200000,
    amountPaid: 40000,
    calcMode: "percent",
    discountValue: 25,
    discountType: "sibling_discount",
    reason: "Three siblings enrolled this term",
  });
  assert.equal(pct25.ok, true);
  assert.equal(pct25.preview.currentBalance, 160000);
  assert.equal(pct25.preview.discountAmount, 40000);
  assert.equal(pct25.preview.newAmountDue, 160000);
  assert.equal(pct25.preview.newBalance, 120000);

  const fullWaiver = calculateFeeDiscount({
    amountDue: 120000,
    amountPaid: 20000,
    calcMode: "percent",
    discountValue: 100,
    discountType: "fee_waiver",
    reason: "Full humanitarian tuition waiver approved by board",
  });
  assert.equal(fullWaiver.ok, true);
  assert.equal(fullWaiver.preview.discountAmount, 100000);
  assert.equal(fullWaiver.preview.newAmountDue, 20000);
  assert.equal(fullWaiver.preview.newBalance, 0);
  assert.equal(fullWaiver.preview.newPaymentStatus, "paid");

  // 3. Guardrails: reject excessive discount, > 100%, settled bill, short reason
  assert.equal(
    calculateFeeDiscount({
      amountDue: 100000,
      amountPaid: 60000,
      calcMode: "fixed",
      discountValue: 50000,
      discountType: "fee_waiver",
      reason: "Too big waiver",
    }).ok,
    false
  );
  assert.equal(
    calculateFeeDiscount({
      amountDue: 100000,
      amountPaid: 0,
      calcMode: "percent",
      discountValue: 110,
      discountType: "scholarship",
      reason: "Invalid percentage over 100",
    }).ok,
    false
  );
  assert.equal(
    calculateFeeDiscount({
      amountDue: 100000,
      amountPaid: 100000,
      calcMode: "fixed",
      discountValue: 5000,
      discountType: "bursary",
      reason: "Already paid bill",
    }).ok,
    false
  );
  assert.equal(
    calculateFeeDiscount({
      amountDue: 100000,
      amountPaid: 0,
      calcMode: "fixed",
      discountValue: 5000,
      discountType: "bursary",
      reason: "Hi",
    }).ok,
    false
  );

  // 4. Structured audit note helper appends cleanly
  const note = appendDiscountAuditNote("First Term tuition", {
    discountLabel: "Scholarship",
    discountAmount: 25000,
    calcMode: "percent",
    discountValue: 25,
    reason: "Merit award",
  });
  assert.ok(note.includes("First Term tuition"));
  assert.ok(note.includes("[Scholarship (25%): -₦25,000 — Merit award]"));

  // 5. API authorization: unauthenticated -> 401
  const unauthRes = makeRes();
  await handleFinanceDiscountsRequest(makeReq({ method: "POST", url: "/api/finance/discounts", token: "" }), unauthRes);
  assert.equal(unauthRes.out.statusCode, 401);

  const schoolId = "33333333-3333-4333-8333-333333333333";
  const otherSchoolId = "44444444-4444-4444-8444-444444444444";
  const feeId = "f9999999-9999-4999-8999-999999999999";
  const foreignFeeId = "f8888888-8888-4888-8888-888888888888";
  const studentId = "a9999999-9999-4999-8999-999999999999";

  // 6. Parent account -> 403 Forbidden
  await withMockFetch(
    createAuthMockFetch({
      userId: "u-parent-disc",
      schoolId,
      portal: "parent",
      role: "parent",
      studentIds: [studentId],
    }),
    async () => {
      const parentRes = makeRes();
      await handleFinanceDiscountsRequest(
        makeReq({
          method: "POST",
          url: "/api/finance/discounts",
          headers: { "x-schoolflow-school-id": schoolId },
          body: { feeRecordId: feeId, discountType: "scholarship", calcMode: "fixed", discountValue: 10000, reason: "Parent attempt" },
        }),
        parentRes
      );
      assert.equal(parentRes.out.statusCode, 403);
    }
  );

  // 7. Teacher without finance.fees.record permission -> 403 Forbidden
  await withMockFetch(
    createAuthMockFetch({
      userId: "u-teacher-no-fin",
      schoolId,
      portal: "staff",
      role: "teacher",
      extraHandler: async (url) => {
        if (url.includes("/rest/v1/school_finance_permissions")) return jsonResponse([]);
        return null;
      },
    }),
    async () => {
      const teacherRes = makeRes();
      await handleFinanceDiscountsRequest(
        makeReq({
          method: "POST",
          url: "/api/finance/discounts",
          headers: { "x-schoolflow-school-id": schoolId },
          body: { feeRecordId: feeId, discountType: "scholarship", calcMode: "fixed", discountValue: 10000, reason: "Unauthorized teacher attempt" },
        }),
        teacherRes
      );
      assert.equal(teacherRes.out.statusCode, 403);
    }
  );

  // 8. Admin applying 25% scholarship via atomic RPC -> 200 OK
  await withMockFetch(
    createAuthMockFetch({
      userId: "u-admin-rpc",
      schoolId,
      portal: "staff",
      role: "admin",
      extraHandler: async (url, opts = {}) => {
        if (url.includes("/rest/v1/rpc/schoolflow_apply_fee_discount")) {
          const payload = JSON.parse(opts.body);
          assert.equal(payload.p_fee_record_id, feeId);
          assert.equal(payload.p_discount_type, "scholarship");
          assert.equal(payload.p_calc_mode, "percent");
          assert.equal(payload.p_discount_value, 25);
          return jsonResponse({
            discount_id: "disc-001",
            fee_record_id: feeId,
            discount_amount: 37500,
            previous_amount_due: 150000,
            new_amount_due: 112500,
            new_balance: 112500,
          });
        }
        return null;
      },
    }),
    async () => {
      const okRes = makeRes();
      await handleFinanceDiscountsRequest(
        makeReq({
          method: "POST",
          url: "/api/finance/discounts",
          headers: { "x-schoolflow-school-id": schoolId },
          body: {
            feeRecordId: feeId,
            discountType: "scholarship",
            calcMode: "percent",
            discountValue: 25,
            reason: "Merit scholarship approved by School Admin",
          },
        }),
        okRes
      );
      assert.equal(okRes.out.statusCode, 200);
      assert.equal(okRes.out.json.storage, "supabase");
      assert.equal(okRes.out.json.discount.discount_amount, 37500);
    }
  );

  // 9. Live fallback when RPC not yet migrated: enforces active school ownership & persists update
  let patchedBody = null;
  const fallbackFeeRows = [
    { id: feeId, school_id: schoolId, student_id: studentId, academic_year: "2026/2027", term: "First Term", amount_due: 150000, amount_paid: 50000, note: "" },
    { id: foreignFeeId, school_id: otherSchoolId, student_id: "b9999999-9999-4999-8999-999999999999", academic_year: "2026/2027", term: "First Term", amount_due: 150000, amount_paid: 0, note: "" },
  ];
  await withMockFetch(
    createAuthMockFetch({
      userId: "u-head-fallback",
      schoolId,
      portal: "staff",
      role: "head_teacher",
      extraHandler: async (url, opts = {}) => {
        if (url.includes("/rest/v1/rpc/schoolflow_apply_fee_discount")) {
          return jsonResponse({ code: "PGRST202", message: "Could not find the function public.schoolflow_apply_fee_discount" }, 404);
        }
        if (url.includes("/rest/v1/school_fee_records") && (opts.method || "GET").toUpperCase() === "GET") {
          const matched = fallbackFeeRows.filter(
            (r) => url.includes(`id=eq.${r.id}`) && url.includes(`school_id=eq.${r.school_id}`)
          );
          return jsonResponse(matched);
        }
        if (url.includes("/rest/v1/school_fee_records") && (opts.method || "").toUpperCase() === "PATCH") {
          patchedBody = JSON.parse(opts.body);
          return jsonResponse([{ id: feeId, ...patchedBody }]);
        }
        return null;
      },
    }),
    async () => {
      // Cross-school fee record is rejected with 404
      const crossRes = makeRes();
      await handleFinanceDiscountsRequest(
        makeReq({
          method: "POST",
          url: "/api/finance/discounts",
          headers: { "x-schoolflow-school-id": schoolId },
          body: { feeRecordId: foreignFeeId, discountType: "fee_waiver", calcMode: "fixed", discountValue: 10000, reason: "Cross-school test" },
        }),
        crossRes
      );
      assert.equal(crossRes.out.statusCode, 404);

      // Valid fallback discount updates amount_due & audit note
      const validRes = makeRes();
      await handleFinanceDiscountsRequest(
        makeReq({
          method: "POST",
          url: "/api/finance/discounts",
          headers: { "x-schoolflow-school-id": schoolId },
          body: { feeRecordId: feeId, discountType: "bursary", calcMode: "fixed", discountValue: 40000, reason: "Termly bursary support" },
        }),
        validRes
      );
      assert.equal(validRes.out.statusCode, 200);
      assert.equal(validRes.out.json.discount.new_amount_due, 110000);
      assert.equal(validRes.out.json.discount.new_balance, 60000);
      assert.equal(patchedBody.amount_due, 110000);
      assert.ok(patchedBody.note.includes("Termly bursary support"));
    }
  );

  // 10. Static UI & additive SQL migration checks
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  for (const id of [
    "feeDiscountBackdrop",
    "feeDiscountModal",
    "feeDiscountForm",
    "discountFeeRecordSelect",
    "discountType",
    "discountCalcMode",
    "discountValue",
    "discountReason",
    "discountPreviewBox",
    "discountHistoryList",
    "openDiscountModalBtn",
    "openOverviewDiscountModalBtn",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `portal.html missing discount modal element #${id}`);
  }

  const migrationPath = path.resolve("supabase/migrations/20261221221448_fee_discounts_audited_rpc.sql");
  assert.ok(fs.existsSync(migrationPath), "Expected additive fee discounts SQL migration to exist");
  const sql = fs.readFileSync(migrationPath, "utf8").toLowerCase();
  assert.ok(!sql.includes("drop table"), "Migration must not drop tables");
  assert.ok(!sql.includes("truncate "), "Migration must not truncate tables");
  assert.ok(sql.includes("create table if not exists public.school_fee_discounts"));
  assert.ok(sql.includes("schoolflow_apply_fee_discount"));
  assert.ok(sql.includes("notify pgrst, 'reload schema'"));
});

// ---------------------------------------------------------------------------
// 14. School Fee Payments Advanced Filtering (Status, Term, Date Range & Presets)
// ---------------------------------------------------------------------------
test("fee payment filters accurately narrow by payment status, term, and date range with preset helpers", () => {
  const students = [
    { id: "stu-a", full_name: "Chiamaka Nwosu" },
    { id: "stu-b", full_name: "Tunde Bakare" },
    { id: "stu-c", full_name: "Amina Bello" },
  ];
  const feeRecords = [
    { id: "fr-1", student_id: "stu-a", academic_year: "2026/2027", term: "First Term", amount_due: 150000, amount_paid: 150000 },
    { id: "fr-2", student_id: "stu-b", academic_year: "2026/2027", term: "Term 1", amount_due: 180000, amount_paid: 90000 },
    { id: "fr-3", student_id: "stu-c", academic_year: "2026/2027", term: "Second Term", amount_due: 200000, amount_paid: 200000 },
    { id: "fr-4", student_id: "stu-c", academic_year: "2026/2027", term: "Summer Intensive", amount_due: 60000, amount_paid: 60000 },
  ];
  const payments = [
    { id: "p-1", fee_record_id: "fr-1", amount: 150000, paid_at: "2026-09-10T09:00:00Z", payment_method: "bank_transfer", reference: "NIP-101", status: "posted", is_reversed: false },
    { id: "p-2", fee_record_id: "fr-2", amount: 90000, paid_at: "2026-09-22T14:30:00Z", payment_method: "pos", reference: "POS-202", status: "posted", is_reversed: false },
    { id: "p-3", fee_record_id: "fr-2", amount: 45000, paid_at: "2026-09-23T10:15:00Z", payment_method: "cash", reference: "CSH-303", status: "reversed", is_reversed: true, reversal_reason: "Duplicate entry" },
    { id: "p-4", fee_record_id: "fr-3", amount: 200000, paid_at: "2026-11-05T11:00:00Z", payment_method: "online", reference: "ONL-404", status: "posted", is_reversed: false },
    { id: "p-5", fee_record_id: "fr-4", amount: 60000, paid_at: "2026-12-01T08:00:00Z", payment_method: "bank_transfer", reference: "NIP-505", status: "posted", is_reversed: false },
  ];

  // 1. Default (all) returns all 5 payments and excludes reversed p-3 from netCollected
  const all = filterFeePayments({ payments, feeRecords, students });
  assert.equal(all.items.length, 5);
  assert.equal(all.activeCount, 0);
  assert.equal(all.invalidDateRange, false);
  assert.equal(all.summary.netCollected, 500000);
  assert.equal(all.summary.totalReversed, 45000);

  // 2. Payment status filters: posted, reversed, paid, part_payment
  assert.deepEqual(
    filterFeePayments({ payments, feeRecords, students, status: "posted" }).items.map((p) => p.id),
    ["p-1", "p-2", "p-4", "p-5"]
  );
  assert.deepEqual(
    filterFeePayments({ payments, feeRecords, students, status: "reversed" }).items.map((p) => p.id),
    ["p-3"]
  );
  assert.deepEqual(
    filterFeePayments({ payments, feeRecords, students, status: "paid" }).items.map((p) => p.id),
    ["p-1", "p-4", "p-5"]
  );
  assert.deepEqual(
    filterFeePayments({ payments, feeRecords, students, status: "part_payment" }).items.map((p) => p.id),
    ["p-2"]
  );

  // 3. Term filter normalizes aliases ("Term 1" matches "First Term") and supports custom terms
  const term1 = filterFeePayments({ payments, feeRecords, students, term: "First Term" });
  assert.deepEqual(term1.items.map((p) => p.id), ["p-1", "p-2", "p-3"]);
  assert.equal(term1.summary.netCollected, 240000);

  const term2 = filterFeePayments({ payments, feeRecords, students, term: "Second Term" });
  assert.deepEqual(term2.items.map((p) => p.id), ["p-4"]);

  const terms = extractDistinctTerms(feeRecords, payments);
  assert.ok(terms.includes("First Term"));
  assert.ok(terms.includes("Second Term"));
  assert.ok(terms.includes("Third Term"));
  assert.ok(terms.includes("Summer Intensive"));

  // 4. Date range filter (inclusive bounds) + combined filters + invalid range detection
  const sept = filterFeePayments({
    payments,
    feeRecords,
    students,
    dateFrom: "2026-09-10",
    dateTo: "2026-09-22",
  });
  assert.deepEqual(sept.items.map((p) => p.id), ["p-1", "p-2"]);
  assert.equal(sept.summary.netCollected, 240000);

  const combined = filterFeePayments({
    payments,
    feeRecords,
    students,
    status: "posted",
    term: "First Term",
    dateFrom: "2026-09-15",
    dateTo: "2026-09-30",
  });
  assert.deepEqual(combined.items.map((p) => p.id), ["p-2"]);
  assert.equal(combined.activeCount, 3);
  assert.equal(combined.summary.netCollected, 90000);

  const inverted = filterFeePayments({
    payments,
    feeRecords,
    students,
    dateFrom: "2026-11-10",
    dateTo: "2026-09-01",
  });
  assert.equal(inverted.invalidDateRange, true);
  assert.equal(inverted.items.length, 0);

  // 5. Date range presets calculate exact YYYY-MM-DD windows
  const refDate = new Date(2026, 11, 14, 10, 0, 0); // 2026-12-14 local
  assert.deepEqual(computeDateRangePreset("today", refDate), { dateFrom: "2026-12-14", dateTo: "2026-12-14" });
  assert.deepEqual(computeDateRangePreset("7d", refDate), { dateFrom: "2026-12-08", dateTo: "2026-12-14" });
  assert.deepEqual(computeDateRangePreset("this_month", refDate), { dateFrom: "2026-12-01", dateTo: "2026-12-14" });
  assert.deepEqual(computeDateRangePreset("all", refDate), { dateFrom: "", dateTo: "" });

  // 6. Verify portal.html exposes both filter toolbars with all required controls
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  for (const id of [
    "finPayFilterBar",
    "finPayFilterStatus",
    "finPayFilterTerm",
    "finPayDateFrom",
    "finPayDateTo",
    "finPayFilterSummary",
    "finPayFilterResetBtn",
    "feePayFilterBar",
    "feePayFilterStatus",
    "feePayFilterTerm",
    "feePayDateFrom",
    "feePayDateTo",
    "feePayFilterSummary",
    "feePayFilterResetBtn",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `portal.html missing payment filter control #${id}`);
  }
});

// ---------------------------------------------------------------------------
// 15. Per-Row PDF Fee Receipt Download Generator (Model, Filename & Portal Wiring)
// ---------------------------------------------------------------------------
test("single-payment PDF receipt model builds official receipt details, handles reversals, and is wired into row actions", () => {
  const receipt = buildFeePaymentReceiptModel({
    payment: {
      id: "ab12cd34-5678-4999-8111-222233334444",
      fee_record_id: "fee-100",
      amount: 95000,
      paid_at: "2026-10-12T10:30:00Z",
      payment_method: "bank_transfer",
      reference: "NIP-2026-8812",
      status: "posted",
      is_reversed: false,
      note: "First installment tuition",
    },
    feeRecord: {
      id: "fee-100",
      student_id: "stu-100",
      academic_year: "2026/2027",
      term: "First Term",
      amount_due: 150000,
      amount_paid: 95000,
    },
    student: {
      id: "stu-100",
      full_name: "Adaeze Okafor / SS2",
      student_code: "ST-2026-014",
      class_id: "cls-100",
    },
    classObj: { id: "cls-100", name: "SS 2 Science" },
    schoolName: "Greenfield Academy Lagos",
    schoolAddress: "14 Admiralty Way, Lekki Phase 1",
    currencyCode: "NGN",
  });

  assert.equal(receipt.receiptNo, "RCP-AB12CD34");
  assert.equal(receipt.filename, "receipt-rcp-ab12cd34-adaeze-okafor-ss2.pdf");
  assert.equal(receipt.studentName, "Adaeze Okafor / SS2");
  assert.equal(receipt.studentCode, "ST-2026-014");
  assert.equal(receipt.className, "SS 2 Science");
  assert.equal(receipt.sessionTermLabel, "2026/2027 · First Term");
  assert.equal(receipt.methodLabel, "Bank Transfer");
  assert.equal(receipt.reference, "NIP-2026-8812");
  assert.equal(receipt.amount, 95000);
  assert.equal(receipt.amountFormatted, "NGN 95,000.00");
  assert.equal(receipt.isReversed, false);
  assert.equal(receipt.statusLabel, "POSTED / RECEIVED");
  assert.equal(receipt.hasFeeSummary, true);
  assert.equal(receipt.totalBilled, 150000);
  assert.equal(receipt.totalPaid, 95000);
  assert.equal(receipt.remainingBalance, 55000);
  assert.equal(receipt.remainingBalanceFormatted, "NGN 55,000.00");

  // Reversed receipt clearly flags void status and surfaces reversal_reason
  const reversedReceipt = buildFeePaymentReceiptModel({
    payment: {
      id: "ff99ee88-1111-4222-8333-444455556666",
      amount: 45000,
      paid_at: "2026-10-14T08:00:00Z",
      payment_method: "pos",
      status: "reversed",
      is_reversed: true,
      reversal_reason: "Duplicate POS slip posted twice",
    },
    student: { full_name: "Ibrahim Musa" },
    schoolName: "Greenfield Academy Lagos",
    currencyCode: "NGN",
  });
  assert.equal(reversedReceipt.receiptNo, "RCP-FF99EE88");
  assert.equal(reversedReceipt.isReversed, true);
  assert.equal(reversedReceipt.statusLabel, "REVERSED / VOIDED");
  assert.equal(reversedReceipt.note, "Reversed: Duplicate POS slip posted twice");

  // Verify row-action hooks exist across Financial Dashboard, Reconciliation, School Fees, and Parent Portal
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(portalJs.includes("data-download-finance-receipt-pdf"), "Missing Finance table PDF receipt row action");
  assert.ok(portalJs.includes("data-download-recon-receipt-pdf"), "Missing Reconciliation table PDF receipt row action");
  assert.ok(portalJs.includes("data-download-payment-pdf"), "Missing School Fees table PDF receipt row action");
  assert.ok(portalJs.includes("downloadFeePaymentReceiptPdf"), "Missing PDF receipt generator call in src/portal.js");

  const parentJs = fs.readFileSync(path.resolve("src/parent.js"), "utf8");
  assert.ok(parentJs.includes("data-parent-download-payment-pdf"), "Missing Parent Portal PDF receipt row action");
  assert.ok(parentJs.includes("downloadFeePaymentReceiptPdf"), "Missing PDF receipt generator call in src/parent.js");
});

// ---------------------------------------------------------------------------
// 16. Financial Dashboard Recharts Collection Statistics & Trends
// ---------------------------------------------------------------------------
test("computeFeeCollectionStats computes cumulative monthly/weekly trends, term breakdowns, and MoM deltas", () => {
  const classes = [{ id: "c1", name: "JS 1A" }];
  const students = [
    { id: "s1", full_name: "Student One", class_id: "c1" },
    { id: "s2", full_name: "Student Two", class_id: "c1" },
  ];
  const feeRecords = [
    { id: "r1", student_id: "s1", academic_year: "2026/2027", term: "First Term", amount_due: 200000, amount_paid: 200000 },
    { id: "r2", student_id: "s2", academic_year: "2026/2027", term: "Second Term", amount_due: 200000, amount_paid: 150000 },
  ];
  const payments = [
    { id: "p1", fee_record_id: "r1", amount: 100000, paid_at: "2026-09-07T09:00:00Z", payment_method: "bank_transfer", status: "posted", is_reversed: false },
    { id: "p2", fee_record_id: "r1", amount: 100000, paid_at: "2026-09-21T09:00:00Z", payment_method: "pos", status: "posted", is_reversed: false },
    { id: "p3", fee_record_id: "r2", amount: 150000, paid_at: "2026-10-12T09:00:00Z", payment_method: "bank_transfer", status: "posted", is_reversed: false },
    { id: "p4", fee_record_id: "r2", amount: 50000, paid_at: "2026-10-13T09:00:00Z", payment_method: "cash", status: "reversed", is_reversed: true },
  ];

  const stats = computeFeeCollectionStats({ feeRecords, payments, students, classes });

  // Monthly trend with cumulative curve and average receipt
  assert.equal(stats.byMonth.length, 2);
  assert.equal(stats.byMonth[0].name, "Sep 26");
  assert.equal(stats.byMonth[0].amount, 200000);
  assert.equal(stats.byMonth[0].cumulative, 200000);
  assert.equal(stats.byMonth[0].avgReceipt, 100000);
  assert.equal(stats.byMonth[1].name, "Oct 26");
  assert.equal(stats.byMonth[1].amount, 150000);
  assert.equal(stats.byMonth[1].cumulative, 350000);

  // Weekly trend excludes reversed payment p4 and accumulates correctly
  assert.equal(stats.byWeek.length, 3);
  assert.equal(stats.byWeek[2].cumulative, 350000);

  // Term breakdown
  assert.equal(stats.byTerm.length, 2);
  const firstTerm = stats.byTerm.find((t) => t.name.includes("First Term"));
  const secondTerm = stats.byTerm.find((t) => t.name.includes("Second Term"));
  assert.equal(firstTerm.ratePct, 100);
  assert.equal(secondTerm.ratePct, 75);

  // Trend summary (Oct 150k vs Sep 200k => -25% MoM, peak Sep 200k)
  assert.equal(stats.trendSummary.latestPeriodLabel, "Oct 26");
  assert.equal(stats.trendSummary.latestPeriodAmount, 150000);
  assert.equal(stats.trendSummary.peakPeriodLabel, "Sep 26");
  assert.equal(stats.trendSummary.peakPeriodAmount, 200000);
  assert.equal(stats.trendSummary.changePct, -25);
  assert.equal(stats.trendSummary.avgReceiptAmount, 116666.67);

  // Verify Recharts ComposedChart + Area + Line trend panel exists in src/finance-collection-chart.jsx
  const chartSrc = fs.readFileSync(path.resolve("src/finance-collection-chart.jsx"), "utf8");
  assert.ok(chartSrc.includes("ComposedChart"), "Expected Recharts ComposedChart for fee collection trends");
  assert.ok(chartSrc.includes("Cumulative Collected"), "Expected cumulative trajectory series in trends chart");
  assert.ok(chartSrc.includes("Fee collection trends"), "Expected dedicated Fee collection trends section");
});

// ---------------------------------------------------------------------------
// 17. Custom Admission Number Configuration: Formatting, Validation & All 12 Scenarios
// ---------------------------------------------------------------------------
test("Custom Admission Number Configuration: formats, validation, reset policies, concurrency, isolation, RBAC, non-reuse, and retries", async () => {
  clearAdmissionNumberFallbackStateForTests();

  // --- Pure formatter & validation checks (Scenarios 1-5) ---
  // 1. Default SF format
  assert.equal(
    formatAdmissionNumber(DEFAULT_ADMISSION_NUMBER_CONFIG, 1, { academicYear: "2026/2027" }),
    "SF/2026/001"
  );
  assert.equal(
    formatAdmissionNumber(DEFAULT_ADMISSION_NUMBER_CONFIG, 2, { academicYear: "2026/2027" }),
    "SF/2026/002"
  );
  assert.equal(
    formatAdmissionNumber(DEFAULT_ADMISSION_NUMBER_CONFIG, 3, { academicYear: "2026/2027" }),
    "SF/2026/003"
  );

  // 2. Custom school prefix
  assert.equal(
    formatAdmissionNumber(
      { prefix: "OIS", includeYear: true, yearFormat: "YYYY", startingNumber: 1, numberLength: 3, separator: "/" },
      1,
      { academicYear: "2026/2027" }
    ),
    "OIS/2026/001"
  );

  // 3. Starting number at 100
  const start100 = validateAdmissionNumberConfig(
    { prefix: "OIS", includeYear: true, yearFormat: "YYYY", startingNumber: 100, numberLength: 3, separator: "/", academicYear: "2026/2027" }
  );
  assert.equal(start100.ok, true);
  assert.equal(start100.preview, "OIS/2026/100");
  assert.deepEqual(start100.examples, ["OIS/2026/100", "OIS/2026/101", "OIS/2026/102"]);

  // 4. Four-digit numbers with hyphen
  assert.equal(
    formatAdmissionNumber(
      { prefix: "BIS", includeYear: true, yearFormat: "YYYY", startingNumber: 1, numberLength: 4, separator: "-" },
      1,
      { academicYear: "2026/2027" }
    ),
    "BIS-2026-0001"
  );

  // 5. Without admission year & no separator
  assert.equal(
    formatAdmissionNumber(
      { prefix: "SCH", includeYear: false, yearFormat: "YYYY", startingNumber: 1001, numberLength: 4, separator: "" },
      1001
    ),
    "SCH1001"
  );

  // Invalid configurations rejected
  assert.equal(validateAdmissionNumberConfig({ prefix: "SF/BAD!", startingNumber: 1, numberLength: 3 }).ok, false);
  assert.equal(validateAdmissionNumberConfig({ prefix: "SF", startingNumber: 0, numberLength: 3 }).ok, false);
  assert.equal(validateAdmissionNumberConfig({ prefix: "SF", startingNumber: 1000, numberLength: 3 }).ok, false);

  // --- Full multi-tenant stateful mock Supabase backend covering Scenarios 1-12 ---
  const SCHOOL_A = "aaaa1111-1111-4111-8111-111111111111";
  const SCHOOL_B = "bbbb2222-2222-4222-8222-222222222222";
  const CLASS_A = "aaaa3333-3333-4333-8333-333333333333";
  const CLASS_B = "bbbb4444-4444-4444-8444-444444444444";

  const USERS = {
    "token-admin-a1-123456789012345": { id: "11111111-1111-4111-8111-111111111101", role: "admin", schoolId: SCHOOL_A, portal: "staff" },
    "token-admin-a2-123456789012345": { id: "11111111-1111-4111-8111-111111111102", role: "admin", schoolId: SCHOOL_A, portal: "staff" },
    "token-head-a-1234567890123456": { id: "11111111-1111-4111-8111-111111111103", role: "head_teacher", schoolId: SCHOOL_A, portal: "staff" },
    "token-teacher-a-1234567890123": { id: "11111111-1111-4111-8111-111111111104", role: "teacher", schoolId: SCHOOL_A, portal: "staff" },
    "token-parent-a-12345678901234": { id: "11111111-1111-4111-8111-111111111105", role: "parent", schoolId: SCHOOL_A, portal: "parent" },
    "token-admin-b1-123456789012345": { id: "22222222-2222-4222-8222-222222222201", role: "admin", schoolId: SCHOOL_B, portal: "staff" },
  };

  let dbStudents = [
    { id: "stu-legacy-a1", school_id: SCHOOL_A, class_id: CLASS_A, full_name: "Existing Legacy Student", student_code: "LEGACY/2025/001" },
  ];
  let failNextInsert = false;
  let insertDelayMs = 0;
  let studentCounter = 1;

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    const method = (init.method || "GET").toUpperCase();
    const authHeader = String(init.headers?.Authorization || init.headers?.authorization || "");
    const tok = authHeader.replace(/^Bearer\s+/i, "").trim();
    const caller = USERS[tok] || null;

    if (u.includes("/auth/v1/user")) {
      if (!caller) return jsonResponse({ error: "unauthorized" }, 401);
      return jsonResponse({ id: caller.id, email: `${caller.role}@school.test` }, 200);
    }
    if (u.includes("/rest/v1/profiles?")) {
      if (!caller || caller.portal !== "staff") return jsonResponse([], 200);
      return jsonResponse([{ id: caller.id, school_id: caller.schoolId, role: caller.role, full_name: caller.role }], 200);
    }
    if (u.includes("/rest/v1/student_guardians?") && method === "GET") {
      if (caller?.portal === "parent") {
        return jsonResponse([{ school_id: caller.schoolId, student_id: "stu-legacy-a1" }], 200);
      }
      return jsonResponse([], 200);
    }
    if (u.includes("/rest/v1/student_guardians") && method === "POST") {
      return jsonResponse([{ id: "guard-1" }], 201);
    }
    if (u.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
      return jsonResponse([], 200);
    }
    if (u.includes("/rest/v1/rpc/schoolflow_my_school_id")) {
      return jsonResponse(caller?.schoolId || null, 200);
    }
    if (u.includes("/rest/v1/rpc/schoolflow_my_role")) {
      return jsonResponse(caller?.role || null, 200);
    }
    if (u.includes("/rest/v1/school_ownership_history?")) {
      return jsonResponse([], 200);
    }
    // Simulate pre-migration PostgREST missing RPC so fallback atomic engine is exercised end-to-end
    if (u.includes("/rest/v1/rpc/schoolflow_get_admission_number_config") ||
        u.includes("/rest/v1/rpc/schoolflow_save_admission_number_config") ||
        u.includes("/rest/v1/rpc/schoolflow_register_student_with_admission_number")) {
      return jsonResponse({ code: "PGRST202", message: "Could not find the function" }, 404);
    }
    if (u.includes("/rest/v1/classes?")) {
      const okClass = (caller?.schoolId === SCHOOL_A && u.includes(CLASS_A)) || (caller?.schoolId === SCHOOL_B && u.includes(CLASS_B));
      return jsonResponse(okClass ? [{ id: caller.schoolId === SCHOOL_A ? CLASS_A : CLASS_B }] : [], 200);
    }
    if (u.includes("/rest/v1/students?") && method === "GET") {
      const scoped = dbStudents.filter((s) => s.school_id === caller?.schoolId);
      return jsonResponse(scoped, 200);
    }
    if (u.includes("/rest/v1/students") && method === "POST") {
      if (insertDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, insertDelayMs));
      }
      if (failNextInsert) {
        failNextInsert = false;
        return jsonResponse({ message: "Simulated transient database write error" }, 500);
      }
      const payload = JSON.parse(String(init.body || "{}"));
      // Enforce unique index per school just like PostgreSQL
      const dup = dbStudents.find(
        (s) => s.school_id === payload.school_id && String(s.student_code || "").toLowerCase() === String(payload.student_code || "").toLowerCase()
      );
      if (dup) {
        return jsonResponse({ code: "23505", message: "duplicate key value violates unique constraint" }, 409);
      }
      const created = {
        id: `stu-${String(studentCounter++).padStart(4, "0")}`,
        ...payload,
      };
      dbStudents.push(created);
      return jsonResponse([created], 201);
    }
    return jsonResponse({}, 404);
  };

  await withMockFetch(mockFetch, async () => {
    // --- Scenario 11: Unauthorized users attempting to read/change settings ---
    const unauthRes = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({ method: "GET", url: "/api/settings/admission-numbers", token: "" }), unauthRes);
    assert.equal(unauthRes.out.statusCode, 401);

    const parentGet = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({ method: "GET", url: "/api/settings/admission-numbers", token: "token-parent-a-12345678901234" }), parentGet);
    assert.equal(parentGet.out.statusCode, 403);

    const teacherGet = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({ method: "GET", url: "/api/settings/admission-numbers", token: "token-teacher-a-1234567890123" }), teacherGet);
    assert.equal(teacherGet.out.statusCode, 403);

    const teacherPut = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({
      method: "PUT",
      url: "/api/settings/admission-numbers",
      token: "token-teacher-a-1234567890123",
      body: { prefix: "HACK", startingNumber: 1, numberLength: 3, separator: "/", includeYear: true, resetPolicy: "academic_year", academicYear: "2026/2027" },
    }), teacherPut);
    assert.equal(teacherPut.out.statusCode, 403);

    const headPut = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({
      method: "PUT",
      url: "/api/settings/admission-numbers",
      token: "token-head-a-1234567890123456",
      body: { prefix: "HT", startingNumber: 1, numberLength: 3, separator: "/", includeYear: true, resetPolicy: "academic_year", academicYear: "2026/2027" },
    }), headPut);
    assert.equal(headPut.out.statusCode, 403);

    const teacherReg = makeRes();
    await handleRegisterStudentRequest(makeReq({
      method: "POST",
      url: "/api/admissions/register-student",
      token: "token-teacher-a-1234567890123",
      body: { classId: CLASS_A, fullName: "Blocked Student" },
    }), teacherReg);
    assert.equal(teacherReg.out.statusCode, 403);

    // --- Scenario 1 & 8: Default SF format + Two administrators registering students simultaneously ---
    const saveDefaultA = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({
      method: "PUT",
      url: "/api/settings/admission-numbers",
      token: "token-admin-a1-123456789012345",
      body: { prefix: "SF", includeYear: true, yearFormat: "YYYY", startingNumber: 1, numberLength: 3, separator: "/", resetPolicy: "academic_year", academicYear: "2026/2027" },
    }), saveDefaultA);
    assert.equal(saveDefaultA.out.statusCode, 200);
    assert.equal(saveDefaultA.out.json.status.nextPreview, "SF/2026/001");

    insertDelayMs = 20;
    const concRes1 = makeRes();
    const concRes2 = makeRes();
    const concRes3 = makeRes();
    await Promise.all([
      handleRegisterStudentRequest(makeReq({
        method: "POST",
        url: "/api/admissions/register-student",
        token: "token-admin-a1-123456789012345",
        body: { classId: CLASS_A, fullName: "Concurrent One", idempotencyKey: "conc-1" },
      }), concRes1),
      handleRegisterStudentRequest(makeReq({
        method: "POST",
        url: "/api/admissions/register-student",
        token: "token-admin-a2-123456789012345",
        body: { classId: CLASS_A, fullName: "Concurrent Two", idempotencyKey: "conc-2" },
      }), concRes2),
      handleRegisterStudentRequest(makeReq({
        method: "POST",
        url: "/api/admissions/register-student",
        token: "token-admin-a1-123456789012345",
        body: { classId: CLASS_A, fullName: "Concurrent Three", idempotencyKey: "conc-3" },
      }), concRes3),
    ]);
    insertDelayMs = 0;

    const concurrentCodes = [concRes1, concRes2, concRes3].map((r) => {
      assert.equal(r.out.statusCode, 201);
      return r.out.json.studentCode;
    }).sort();
    assert.deepEqual(concurrentCodes, ["SF/2026/001", "SF/2026/002", "SF/2026/003"]);

    // --- Scenario 12: Failed registration does NOT burn number; idempotent retry does NOT duplicate ---
    failNextInsert = true;
    const failedRes = makeRes();
    await handleRegisterStudentRequest(makeReq({
      method: "POST",
      url: "/api/admissions/register-student",
      token: "token-admin-a1-123456789012345",
      body: { classId: CLASS_A, fullName: "Transient Fail Student", idempotencyKey: "retry-key-4" },
    }), failedRes);
    assert.equal(failedRes.out.statusCode, 502);

    // Retry after DB recovers MUST receive SF/2026/004 (number was not burned)
    const recoveredRes = makeRes();
    await handleRegisterStudentRequest(makeReq({
      method: "POST",
      url: "/api/admissions/register-student",
      token: "token-admin-a1-123456789012345",
      body: { classId: CLASS_A, fullName: "Transient Fail Student", idempotencyKey: "retry-key-4" },
    }), recoveredRes);
    assert.equal(recoveredRes.out.statusCode, 201);
    assert.equal(recoveredRes.out.json.studentCode, "SF/2026/004");

    // Duplicate retry with same idempotencyKey replays SF/2026/004 without allocating SF/2026/005
    const replayRes = makeRes();
    await handleRegisterStudentRequest(makeReq({
      method: "POST",
      url: "/api/admissions/register-student",
      token: "token-admin-a1-123456789012345",
      body: { classId: CLASS_A, fullName: "Transient Fail Student", idempotencyKey: "retry-key-4" },
    }), replayRes);
    assert.equal(replayRes.out.statusCode, 200);
    assert.equal(replayRes.out.json.idempotentReplay, true);
    assert.equal(replayRes.out.json.studentCode, "SF/2026/004");
    assert.equal(replayRes.out.json.studentId, recoveredRes.out.json.studentId);

    // --- Non-reuse after student deletion ---
    dbStudents = dbStudents.filter((s) => s.student_code !== "SF/2026/004");
    const afterDeleteRes = makeRes();
    await handleRegisterStudentRequest(makeReq({
      method: "POST",
      url: "/api/admissions/register-student",
      token: "token-admin-a1-123456789012345",
      body: { classId: CLASS_A, fullName: "After Deletion Student", idempotencyKey: "after-del-5" },
    }), afterDeleteRes);
    assert.equal(afterDeleteRes.out.statusCode, 201);
    assert.equal(afterDeleteRes.out.json.studentCode, "SF/2026/005");

    // --- Scenario 6: Academic-year numbering reset (configured academic year 2027/2028) ---
    const saveNextAyA = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({
      method: "PUT",
      url: "/api/settings/admission-numbers",
      token: "token-admin-a1-123456789012345",
      body: { prefix: "SF", includeYear: true, yearFormat: "YYYY", startingNumber: 1, numberLength: 3, separator: "/", resetPolicy: "academic_year", academicYear: "2027/2028" },
    }), saveNextAyA);
    assert.equal(saveNextAyA.out.statusCode, 200);
    assert.equal(saveNextAyA.out.json.status.nextPreview, "SF/2027/001");

    const ayResetStudent = makeRes();
    await handleRegisterStudentRequest(makeReq({
      method: "POST",
      url: "/api/admissions/register-student",
      token: "token-admin-a1-123456789012345",
      body: { classId: CLASS_A, fullName: "New Academic Year Student" },
    }), ayResetStudent);
    assert.equal(ayResetStudent.out.statusCode, 201);
    assert.equal(ayResetStudent.out.json.studentCode, "SF/2027/001");

    // --- Scenario 9: Two different schools generating numbers independently ---
    // School B uses BIS-2026-0001 (4-digit hyphenated) and continuous numbering (Scenario 4 & 7)
    const saveSchoolB = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({
      method: "PUT",
      url: "/api/settings/admission-numbers",
      token: "token-admin-b1-123456789012345",
      body: { prefix: "BIS", includeYear: true, yearFormat: "YYYY", startingNumber: 1, numberLength: 4, separator: "-", resetPolicy: "continuous", academicYear: "2026/2027" },
    }), saveSchoolB);
    assert.equal(saveSchoolB.out.statusCode, 200);
    assert.equal(saveSchoolB.out.json.status.nextPreview, "BIS-2026-0001");

    const schoolBStu1 = makeRes();
    await handleRegisterStudentRequest(makeReq({
      method: "POST",
      url: "/api/admissions/register-student",
      token: "token-admin-b1-123456789012345",
      body: { classId: CLASS_B, fullName: "School B First" },
    }), schoolBStu1);
    assert.equal(schoolBStu1.out.statusCode, 201);
    assert.equal(schoolBStu1.out.json.studentCode, "BIS-2026-0001");

    const schoolBStu2 = makeRes();
    await handleRegisterStudentRequest(makeReq({
      method: "POST",
      url: "/api/admissions/register-student",
      token: "token-admin-b1-123456789012345",
      body: { classId: CLASS_B, fullName: "School B Second" },
    }), schoolBStu2);
    assert.equal(schoolBStu2.out.statusCode, 201);
    assert.equal(schoolBStu2.out.json.studentCode, "BIS-2026-0002");

    // Scenario 7: School B moves to 2027/2028 under continuous numbering -> continues at 0003!
    const saveSchoolB2027 = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({
      method: "PUT",
      url: "/api/settings/admission-numbers",
      token: "token-admin-b1-123456789012345",
      body: { prefix: "BIS", includeYear: true, yearFormat: "YYYY", startingNumber: 1, numberLength: 4, separator: "-", resetPolicy: "continuous", academicYear: "2027/2028" },
    }), saveSchoolB2027);
    assert.equal(saveSchoolB2027.out.statusCode, 200);
    assert.equal(saveSchoolB2027.out.json.status.nextPreview, "BIS-2027-0003");

    const schoolBStu3 = makeRes();
    await handleRegisterStudentRequest(makeReq({
      method: "POST",
      url: "/api/admissions/register-student",
      token: "token-admin-b1-123456789012345",
      body: { classId: CLASS_B, fullName: "School B Third Continuous" },
    }), schoolBStu3);
    assert.equal(schoolBStu3.out.statusCode, 201);
    assert.equal(schoolBStu3.out.json.studentCode, "BIS-2027-0003");

    // --- Scenario 10: Existing students retain original numbers after config changes + duplicate config blocked ---
    // Attempting to save config that generates existing LEGACY/2025/001 must be rejected with 409
    const conflictSave = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({
      method: "PUT",
      url: "/api/settings/admission-numbers",
      token: "token-admin-a1-123456789012345",
      body: { prefix: "LEGACY", includeYear: true, yearFormat: "YYYY", startingNumber: 1, numberLength: 3, separator: "/", resetPolicy: "academic_year", academicYear: "2025/2026" },
    }), conflictSave);
    assert.equal(conflictSave.out.statusCode, 409);
    assert.equal(conflictSave.out.json.conflict, true);

    // Changing School A to OIS starting at 100 applies only to future students
    const saveOisA = makeRes();
    await handleAdmissionNumberConfigRequest(makeReq({
      method: "PUT",
      url: "/api/settings/admission-numbers",
      token: "token-admin-a1-123456789012345",
      body: { prefix: "OIS", includeYear: true, yearFormat: "YYYY", startingNumber: 100, numberLength: 3, separator: "/", resetPolicy: "academic_year", academicYear: "2027/2028" },
    }), saveOisA);
    assert.equal(saveOisA.out.statusCode, 200);
    assert.equal(saveOisA.out.json.status.nextPreview, "OIS/2027/100");

    const oisStu = makeRes();
    await handleRegisterStudentRequest(makeReq({
      method: "POST",
      url: "/api/admissions/register-student",
      token: "token-admin-a1-123456789012345",
      body: { classId: CLASS_A, fullName: "OIS Student" },
    }), oisStu);
    assert.equal(oisStu.out.statusCode, 201);
    assert.equal(oisStu.out.json.studentCode, "OIS/2027/100");

    // Confirm existing students in School A kept their exact original numbers untouched
    assert.ok(dbStudents.some((s) => s.id === "stu-legacy-a1" && s.student_code === "LEGACY/2025/001"));
    assert.ok(dbStudents.some((s) => s.student_code === "SF/2026/001"));
    assert.ok(dbStudents.some((s) => s.student_code === "SF/2027/001"));
  });

  // --- Static verification of UI, workflows, and SQL migration safeguards ---
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('id="tab-settings"'), "Missing #tab-settings section in portal.html");
  assert.ok(portalHtml.includes('id="admissionNumberConfigForm"'), "Missing #admissionNumberConfigForm in portal.html");
  assert.ok(portalHtml.includes('id="admCfgLivePreview"'), "Missing live preview in Settings");
  assert.ok(portalHtml.includes('id="studentAutoCodePreview"'), "Missing auto preview in #studentForm");
  assert.ok(portalHtml.includes('id="admissionAutoCodePreview"'), "Missing auto preview in #admissionForm");
  assert.ok(portalHtml.includes('id="qaStudentAutoCodePreview"'), "Missing auto preview in #qaStudentForm");

  const migrationSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261221221942_custom_admission_number_config_secure.sql"),
    "utf8"
  );
  assert.ok(migrationSql.includes("pg_advisory_xact_lock"), "Migration must use advisory transaction lock");
  assert.ok(migrationSql.includes("trg_preserve_student_admission_number"), "Migration must preserve assigned student_code via trigger");
  assert.ok(migrationSql.includes("students_school_student_code_uidx"), "Migration must create guarded unique index on students");
  assert.ok(migrationSql.includes("ENABLE ROW LEVEL SECURITY"), "Migration must enable RLS on new tables");
  assert.ok(migrationSql.includes("NOTIFY pgrst, 'reload schema'"), "Migration must notify PostgREST schema reload");
});

// ---------------------------------------------------------------------------
// 21. Printable Student ID Card Generator (Code 128B Barcode, Photo, CR80)
// ---------------------------------------------------------------------------
test("ISO/IEC 15417 Code 128 pattern table has 107 unique valid patterns and exact mod-103 checksum", () => {
  assert.equal(CODE128_PATTERNS.length, 107);
  assert.equal(new Set(CODE128_PATTERNS).size, 107, "All 107 Code 128 patterns must be unique");

  for (let i = 0; i <= 105; i++) {
    const p = CODE128_PATTERNS[i];
    assert.equal(p.length, 6, `Pattern ${i} must have 6 widths`);
    const digits = [...p].map(Number);
    const total = digits.reduce((a, b) => a + b, 0);
    const barSum = digits[0] + digits[2] + digits[4];
    const spaceSum = digits[1] + digits[3] + digits[5];
    assert.equal(total, 11, `Pattern ${i} must total 11 modules`);
    assert.equal(barSum % 2, 0, `Pattern ${i} must have even bar parity`);
    assert.equal(spaceSum % 2, 1, `Pattern ${i} must have odd space parity`);
  }
  const stopDigits = [...CODE128_PATTERNS[106]].map(Number);
  assert.equal(stopDigits.length, 7);
  assert.equal(stopDigits.reduce((a, b) => a + b, 0), 13);

  // Verify Code 128B encoding of "SF/2026/001"
  const enc = encodeCode128B("SF/2026/001", { quietModules: 10 });
  assert.equal(enc.text, "SF/2026/001");
  assert.equal(enc.values[0], 104); // Start B
  assert.equal(enc.values[enc.values.length - 1], 106); // Stop
  // Recompute weighted checksum independently
  let weighted = 104;
  for (let i = 0; i < enc.text.length; i++) {
    weighted += (enc.text.charCodeAt(i) - 32) * (i + 1);
  }
  assert.equal(enc.checksum, weighted % 103);
  // Total modules = 10 (left QZ) + (1 start + 11 chars + 1 checksum) * 11 + 13 (stop) + 10 (right QZ) = 176
  assert.equal(enc.totalModules, 10 + 13 * 11 + 13 + 10);
  assert.ok(enc.bars.length > 30);

  const svg = buildCode128Svg("SF/2026/001", { height: 32, showLabel: true });
  assert.ok(svg.includes('<svg class="sf-id-barcode-svg"'));
  assert.ok(svg.includes('viewBox="0 0 176 32"'));
  assert.ok(svg.includes("SF/2026/001"));
});

test("Student ID card photo sanitization, barcode fallback, CR80 rendering, XSS escaping, and portal.html wiring", () => {
  const validPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+X8sAAAAASUVORK5CYII=";
  assert.equal(sanitizeStudentPhotoSource(validPng), validPng);
  assert.equal(sanitizeStudentPhotoSource("https://cdn.example.edu/students/ada.jpg"), "https://cdn.example.edu/students/ada.jpg");
  assert.equal(sanitizeStudentPhotoSource("javascript:alert(1)"), "");
  assert.equal(sanitizeStudentPhotoSource("data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="), "");
  assert.equal(sanitizeStudentPhotoSource("http://insecure.example.com/a.jpg"), "");

  assert.equal(resolveStudentBarcodeValue({ id: "12345678-aaaa-bbbb", student_code: "OIS/2026/042" }), "OIS/2026/042");
  assert.equal(resolveStudentBarcodeValue({ id: "ab12cd34-5678-90ef", student_code: "" }), "SF-AB12CD34");

  const cardWithPhoto = buildStudentIdCardHtml(
    {
      id: "stu-1",
      full_name: 'Ada <script>alert("x")</script> Okafor',
      student_code: "OIS/2026/001",
      class_name: "JSS 1",
      photo_url: validPng,
      guardian_name: "Mrs. Okafor",
      guardian_phone: "+234 800 000 1111",
    },
    {
      schoolName: "Oakridge International",
      schoolAddress: "14 Admiralty Way, Lekki",
      orientation: "landscape",
      theme: "navy",
      academicSession: "2026/2027",
      validThru: "Aug 2027",
      includeBack: true,
    }
  );
  assert.ok(cardWithPhoto.includes("sf-id-card--front"));
  assert.ok(cardWithPhoto.includes("sf-id-card--back"));
  assert.ok(cardWithPhoto.includes("sf-id-photo-img"));
  assert.ok(cardWithPhoto.includes("OIS/2026/001"));
  assert.ok(cardWithPhoto.includes("Mrs. Okafor"));
  assert.ok(cardWithPhoto.includes("<svg class=\"sf-id-barcode-svg\""));
  assert.ok(!cardWithPhoto.includes("<script>"), "Student name must be HTML-escaped");

  const cardWithoutPhoto = buildStudentIdCardHtml(
    { id: "stu-2", full_name: "Chidi Nwosu", student_code: "", class_name: "Primary 4" },
    { orientation: "portrait", includeBack: false }
  );
  assert.ok(cardWithoutPhoto.includes("sf-id-card--portrait"));
  assert.ok(cardWithoutPhoto.includes("sf-id-photo-initials"));
  assert.ok(cardWithoutPhoto.includes(">CN<"));
  assert.ok(!cardWithoutPhoto.includes("sf-id-card--back"));

  const batchSheet = buildPrintableIdCardsSheetHtml(
    [
      { id: "stu-1", full_name: "Ada Okafor", student_code: "OIS/2026/001", class_name: "JSS 1" },
      { id: "stu-2", full_name: "Chidi Nwosu", student_code: "OIS/2026/002", class_name: "JSS 1" },
    ],
    { schoolName: "Oakridge International", orientation: "landscape" }
  );
  assert.ok(batchSheet.includes("Oakridge International — Student ID Cards"));
  assert.ok(batchSheet.includes("OIS/2026/001"));
  assert.ok(batchSheet.includes("OIS/2026/002"));

  const printCss = getStudentIdCardPrintCss({ orientation: "landscape", showCropMarks: true });
  assert.ok(printCss.includes("85.6mm"));
  assert.ok(printCss.includes("53.98mm"));
  assert.ok(printCss.includes("print-color-adjust: exact"));

  // Static wiring check in portal.html
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('id="openBatchIdCardsBtn"'), "Missing batch Print ID cards button in student directory");
  assert.ok(portalHtml.includes('id="openProfileIdCardBtn"'), "Missing ID Card button in student profile panel");
  assert.ok(portalHtml.includes('id="studentIdCardBackdrop"'), "Missing #studentIdCardBackdrop modal");
  assert.ok(portalHtml.includes('id="idCardPhotoInput"'), "Missing student photo upload input");
  assert.ok(portalHtml.includes('id="printStudentIdCardsBtn"'), "Missing Print ID card button");
  assert.ok(portalHtml.includes('id="downloadStudentIdCardsPdfBtn"'), "Missing Download PDF button");
});

test("ID card customization supports custom hex color themes, WCAG contrast, watermarks, and emergency contact field toggles", () => {
  const validPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+X8sAAAAASUVORK5CYII=";

  // Contrast helper flips between white on dark headers and dark slate on bright headers
  assert.equal(getContrastTextColor("#0f2a5c"), "#ffffff");
  assert.equal(getContrastTextColor("#f8fafc"), "#0f172a");

  // Normalization clamps opacity, validates hex & strips unsafe watermark URLs
  const norm = normalizeIdCardCustomization({
    theme: "custom",
    customColors: { primary: "#1b4332", accent: "#ff0", surface: "not-a-color" },
    watermarkUrl: "javascript:alert(1)",
    watermarkOpacity: 0.95,
    watermarkPlacement: "corner",
    emergencyFields: {
      showGuardianName: true,
      showGuardianPhone: false,
      showGuardianEmail: true,
      showSchoolAddress: false,
      showEmergencyHotline: true,
      emergencyHotline: "+234 800 555 0199",
      showReturnNotice: false,
      showSignatures: false,
    },
  });
  assert.equal(norm.theme, "custom");
  assert.equal(norm.customColors.primary, "#1b4332");
  assert.equal(norm.customColors.accent, "#ffff00");
  assert.equal(norm.customColors.surface, "#ffffff");
  assert.equal(norm.watermarkUrl, "");
  assert.equal(norm.watermarkOpacity, 0.3);
  assert.equal(norm.watermarkPlacement, "corner");
  assert.equal(norm.emergencyFields.showGuardianPhone, false);
  assert.equal(norm.emergencyFields.showGuardianEmail, true);
  assert.equal(norm.emergencyFields.emergencyHotline, "+234 800 555 0199");

  const resolvedCustom = resolveIdCardTheme("custom", { primary: "#fef08a", accent: "#0f172a", surface: "#f8fafc" });
  assert.equal(resolvedCustom.primary, "#fef08a");
  assert.equal(resolvedCustom.headerInk, "#0f172a");
  assert.equal(resolvedCustom.surface, "#f8fafc");

  // Emergency contact entry builder respects every toggle
  const student = {
    id: "stu-cust-1",
    full_name: "Tunde Adeyemi",
    student_code: "SF/2026/105",
    class_name: "SS 1",
    guardian_name: "Mr. Adeyemi",
    guardian_phone: "+234 809 111 2222",
    guardian_email: "adeyemi@example.com",
  };
  const entries = buildEmergencyContactEntries(student, {
    schoolAddress: "20 Marina Road, Lagos",
    emergencyFields: norm.emergencyFields,
  });
  assert.equal(entries.guardianParts.length, 2);
  assert.equal(entries.guardianParts[0].text, "Mr. Adeyemi");
  assert.equal(entries.guardianParts[1].text, "adeyemi@example.com");
  assert.equal(entries.schoolAddress, "");
  assert.equal(entries.hotline, "+234 800 555 0199");

  // Rendered HTML includes custom CSS variables, watermark layer, hotline, email, and omits toggled-off blocks
  const html = buildStudentIdCardHtml(student, {
    schoolName: "Greenfield Academy",
    schoolAddress: "20 Marina Road, Lagos",
    theme: "custom",
    customColors: { primary: "#1b4332", accent: "#d97706", surface: "#f8fafc" },
    watermarkUrl: validPng,
    watermarkOpacity: 0.14,
    watermarkPlacement: "tiled",
    emergencyFields: norm.emergencyFields,
    includeBack: true,
  });
  assert.ok(html.includes("--id-primary:#1b4332"));
  assert.ok(html.includes("--id-accent:#d97706"));
  assert.ok(html.includes("--id-surface:#f8fafc"));
  assert.ok(html.includes("sf-id-watermark--tiled"));
  assert.ok(html.includes("opacity:0.14"));
  assert.ok(html.includes("School Emergency Hotline"));
  assert.ok(html.includes("+234 800 555 0199"));
  assert.ok(html.includes("adeyemi@example.com"));
  assert.ok(!html.includes("+234 809 111 2222"), "Guardian phone must be omitted when toggled off");
  assert.ok(!html.includes("20 Marina Road, Lagos"), "School address must be omitted when toggled off");
  assert.ok(!html.includes("sf-id-back-notice"), "Return notice must be omitted when toggled off");
  assert.ok(!html.includes("sf-id-sig-row"), "Signatures must be omitted when toggled off");

  // Static wiring check for Administrator Customization Modal in portal.html
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('id="openIdCardCustomizeBtn"'), "Missing Customize ID cards toolbar button");
  assert.ok(portalHtml.includes('id="idCardCustomizeBackdrop"'), "Missing #idCardCustomizeBackdrop modal");
  assert.ok(portalHtml.includes('id="idCardCustomPrimaryColor"'), "Missing custom primary color picker");
  assert.ok(portalHtml.includes('id="idCardWatermarkInput"'), "Missing watermark file input");
  assert.ok(portalHtml.includes('id="idCardWatermarkOpacity"'), "Missing watermark opacity slider");
  assert.ok(portalHtml.includes('id="idCardToggleGuardianPhone"'), "Missing guardian phone toggle");
  assert.ok(portalHtml.includes('id="idCardToggleHotline"'), "Missing emergency hotline toggle");
  assert.ok(portalHtml.includes('id="saveIdCardCustomizeBtn"'), "Missing Save customization button");
});

test("24. Printable student ID card optional signature & issue-date configuration", () => {
  // Date formatting across iso, short, and slash formats
  assert.equal(formatIdCardDate("2026-09-05", "iso"), "2026-09-05");
  assert.equal(formatIdCardDate("2026-09-05", "short"), "05 Sep 2026");
  assert.equal(formatIdCardDate("2026-09-05", "slash"), "05/09/2026");

  // Issue date normalization strips invalid values cleanly
  const badIssueCfg = normalizeIssueDateConfig({
    showIssueDate: true,
    mode: "invalid",
    customDate: "not-a-date",
    format: "unknown",
    placement: "sideways",
    label: "   ",
  });
  assert.equal(badIssueCfg.mode, "today");
  assert.equal(badIssueCfg.customDate, "");
  assert.equal(badIssueCfg.format, "iso");
  assert.equal(badIssueCfg.placement, "back");
  assert.equal(badIssueCfg.label, "Issued");

  // Resolve effective issue date: disabled, custom fixed date, and per-print override
  const hiddenIssue = resolveEffectiveIssueDate({
    issueDate: "2026-09-05",
    issueDateConfig: { showIssueDate: false, placement: "both" },
  });
  assert.equal(hiddenIssue.visible, false);
  assert.equal(hiddenIssue.showOnFront, false);
  assert.equal(hiddenIssue.showOnBack, false);

  const customIssue = resolveEffectiveIssueDate({
    issueDateConfig: {
      showIssueDate: true,
      mode: "custom",
      customDate: "2026-01-15",
      format: "short",
      placement: "front",
      label: "Date Issued",
    },
  });
  assert.equal(customIssue.visible, true);
  assert.equal(customIssue.showOnFront, true);
  assert.equal(customIssue.showOnBack, false);
  assert.equal(customIssue.formatted, "15 Jan 2026");
  assert.equal(customIssue.label, "Date Issued");

  const overrideIssue = resolveEffectiveIssueDate({
    issueDate: "2026-10-01",
    issueDateConfig: {
      showIssueDate: true,
      mode: "custom",
      customDate: "2026-01-15",
      format: "slash",
      placement: "both",
      label: "Issued",
    },
  });
  assert.equal(overrideIssue.showOnFront, true);
  assert.equal(overrideIssue.showOnBack, true);
  assert.equal(overrideIssue.formatted, "01/10/2026");

  // Signature normalization sanitizes digital signature URLs (blocks SVG & javascript:)
  const validSigPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const badSigCfg = normalizeSignatureConfig({
    enabled: true,
    showAuthoritySignature: true,
    authorityLabel: "Principal <script>x</script>",
    authoritySignatureUrl: "javascript:alert(1)",
    showStudentSignature: false,
    studentLabel: "Cardholder",
  });
  assert.equal(badSigCfg.authoritySignatureUrl, "");
  assert.equal(badSigCfg.showStudentSignature, false);

  const svgBlockedSig = normalizeSignatureConfig({
    authoritySignatureUrl: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
  });
  assert.equal(svgBlockedSig.authoritySignatureUrl, "");

  // Legacy emergencyFields.showSignatures=false still disables signatures when signatureConfig is absent
  const legacyOff = resolveEffectiveSignatureConfig({
    emergencyFields: { showSignatures: false },
  });
  assert.equal(legacyOff.enabled, false);
  assert.equal(legacyOff.hasVisibleLine, false);

  // Full customization normalization preserves nested issueDateConfig & signatureConfig
  const fullNorm = normalizeIdCardCustomization({
    issueDateConfig: {
      showIssueDate: true,
      mode: "custom",
      customDate: "2026-09-01",
      format: "short",
      placement: "both",
      label: "Valid From",
    },
    signatureConfig: {
      enabled: true,
      showAuthoritySignature: true,
      authorityLabel: "School Principal",
      authoritySignatureUrl: validSigPng,
      showStudentSignature: false,
      studentLabel: "Student",
    },
  });
  assert.equal(fullNorm.issueDateConfig.placement, "both");
  assert.equal(fullNorm.signatureConfig.authorityLabel, "School Principal");
  assert.equal(fullNorm.signatureConfig.authoritySignatureUrl, validSigPng);
  assert.equal(fullNorm.signatureConfig.showStudentSignature, false);

  // Rendered HTML includes front & back issue date, single-column signature slot, digital signature image, and XSS escaping
  const student = {
    id: "stu-sig-1",
    full_name: "Chidinma Okafor",
    student_code: "SF/2026/210",
    class_name: "SS 2",
    guardian_name: "Mrs. Okafor",
    guardian_phone: "+234 803 222 3333",
  };
  const renderedBoth = buildStudentIdCardHtml(student, {
    schoolName: "Greenfield Academy",
    includeBack: true,
    issueDateConfig: {
      showIssueDate: true,
      mode: "custom",
      customDate: "2026-09-01",
      format: "short",
      placement: "both",
      label: "Issued <tag>",
    },
    signatureConfig: {
      enabled: true,
      showAuthoritySignature: true,
      authorityLabel: "Principal <b>Office</b>",
      authoritySignatureUrl: validSigPng,
      showStudentSignature: false,
    },
  });
  assert.ok(renderedBoth.includes('data-front-field="issue-date"'), "Expected front issue-date field");
  assert.ok(renderedBoth.includes('data-back-field="issue-date"'), "Expected back issue-date field");
  assert.ok(renderedBoth.includes("01 Sep 2026"), "Expected formatted short issue date");
  assert.ok(renderedBoth.includes("Issued &lt;tag&gt;"), "Issue date label must be HTML-escaped");
  assert.ok(renderedBoth.includes("sf-id-sig-row--single"), "Single enabled signature must use single-column modifier");
  assert.ok(renderedBoth.includes('data-sig-slot="authority"'), "Expected authority signature slot");
  assert.ok(!renderedBoth.includes('data-sig-slot="student"'), "Student signature slot must be omitted when disabled");
  assert.ok(renderedBoth.includes("sf-id-sig-img"), "Expected digital signature image element");
  assert.ok(renderedBoth.includes("Principal &lt;b&gt;Office&lt;/b&gt;"), "Signature label must be HTML-escaped");
  assert.ok(!renderedBoth.includes("<script>"), "Must never output unescaped script tags");

  // Rendered HTML omits issue date and signatures completely when both are disabled
  const renderedOff = buildStudentIdCardHtml(student, {
    schoolName: "Greenfield Academy",
    includeBack: true,
    issueDateConfig: { showIssueDate: false },
    signatureConfig: { enabled: false },
  });
  assert.ok(!renderedOff.includes('data-front-field="issue-date"'), "Front issue date must be omitted when disabled");
  assert.ok(!renderedOff.includes('data-back-field="issue-date"'), "Back issue date must be omitted when disabled");
  assert.ok(!renderedOff.includes("sf-id-sig-row"), "Signature row must be omitted when disabled");

  // Static wiring check for issue-date & signature configuration controls in portal.html
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  for (const id of [
    "idCardIssueDateOverrideWrap",
    "idCardIssueDateInput",
    "idCardToggleIssueDate",
    "idCardIssueDatePlacement",
    "idCardIssueDateFormat",
    "idCardIssueDateMode",
    "idCardIssueDateLabel",
    "idCardCustomIssueDate",
    "idCardToggleSignatures",
    "idCardToggleAuthoritySig",
    "idCardAuthoritySigLabel",
    "idCardAuthoritySigInput",
    "idCardUploadAuthoritySigBtn",
    "idCardRemoveAuthoritySigBtn",
    "idCardToggleStudentSig",
    "idCardStudentSigLabel",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `Missing #${id} in portal.html`);
  }
});

test("25. Camera Code 128 barcode decoder & student ID card verification engine", () => {
  // Helper: rasterize an ISO/IEC 15417 Code 128B barcode into a synthetic camera RGBA frame
  function rasterizeCode128ImageData(payload, { pxPerModule = 3, reverse = false, shadeGradient = false, vertical = false } = {}) {
    const encoded = encodeCode128B(payload, { quietModules: 12 });
    const lengthPx = encoded.totalModules * pxPerModule;
    const thicknessPx = 80;
    const width = vertical ? thicknessPx : lengthPx;
    const height = vertical ? lengthPx : thicknessPx;
    const data = new Uint8ClampedArray(width * height * 4);

    // Precompute dark/light bar mask along barcode axis
    const mask = new Uint8Array(lengthPx);
    for (const bar of encoded.bars) {
      const start = Math.floor(bar.x * pxPerModule);
      const end = Math.min(lengthPx, Math.floor((bar.x + bar.width) * pxPerModule));
      for (let i = start; i < end; i++) {
        mask[reverse ? lengthPx - 1 - i : i] = 1;
      }
    }

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const axisPos = vertical ? y : x;
        const isDark = mask[axisPos] === 1;
        // Simulate gentle uneven lighting across the physical card when requested
        const lightShift = shadeGradient ? Math.round((axisPos / lengthPx) * 65) : 0;
        const lum = isDark ? Math.min(95, 18 + Math.round(lightShift * 0.45)) : Math.max(150, 245 - lightShift);
        const idx = (y * width + x) * 4;
        data[idx] = lum;
        data[idx + 1] = lum;
        data[idx + 2] = lum;
        data[idx + 3] = 255;
      }
    }
    return { width, height, data };
  }

  // Round-trip decode standard SchoolFlow admission numbers (normal, uneven lighting, upside-down, vertical)
  const img1 = rasterizeCode128ImageData("SF/2026/001", { pxPerModule: 3 });
  const dec1 = decodeCode128FromImageData(img1);
  assert.ok(dec1, "Expected Code 128 decoder to read SF/2026/001");
  assert.equal(dec1.text, "SF/2026/001");
  assert.equal(dec1.format, "code_128");

  const img2 = rasterizeCode128ImageData("BIS-2026-0042", { pxPerModule: 2, shadeGradient: true });
  const dec2 = decodeCode128FromImageData(img2);
  assert.ok(dec2, "Expected adaptive threshold to decode shaded barcode");
  assert.equal(dec2.text, "BIS-2026-0042");

  const imgUpsideDown = rasterizeCode128ImageData("OIS/2026/109", { pxPerModule: 3, reverse: true });
  const decUpsideDown = decodeCode128FromImageData(imgUpsideDown);
  assert.ok(decUpsideDown, "Expected reversed/upside-down Code 128 barcode to decode");
  assert.equal(decUpsideDown.text, "OIS/2026/109");

  const imgVertical = rasterizeCode128ImageData("SCH1001", { pxPerModule: 3, vertical: true });
  const decVertical = decodeCode128FromImageData(imgVertical, { scanVertical: true });
  assert.ok(decVertical, "Expected vertical portrait Code 128 barcode to decode");
  assert.equal(decVertical.text, "SCH1001");

  // Corrupted luminance row without valid checksum must be rejected (null)
  const flatRow = new Uint8Array(300).fill(220);
  assert.equal(decodeCode128FromLuminanceRow(flatRow), null);

  // Payload parser handles Code 128 admission numbers, SF1 QR badges, UUIDs, and JSON
  const stuUuid = "11111111-2222-4333-8444-555555555555";
  assert.equal(parseScannedIdPayload(`SF1:${stuUuid}`).studentId, stuUuid);
  assert.equal(parseScannedIdPayload("SF/2026/001").studentCode, "SF/2026/001");
  assert.equal(parseScannedIdPayload(`{"sid":"${stuUuid}"}`).studentId, stuUuid);

  // Student ID card verification lookup across Active, Fallback Code, QR Badge, Pending, Archived, and Unknown
  const sampleClasses = [
    { id: "cls-1", name: "JSS 2 Gold" },
    { id: "cls-2", name: "SS 1 Science" },
  ];
  const sampleStudents = [
    {
      id: stuUuid,
      full_name: "Amara Eze",
      student_code: "SF/2026/001",
      class_id: "cls-1",
      active: true,
      admission_status: "admitted",
    },
    {
      id: "abcdef12-3456-4789-8abc-def012345678",
      full_name: "Sadiq Bello",
      student_code: "",
      class_id: "cls-2",
      active: true,
      admission_status: "admitted",
    },
    {
      id: "22222222-3333-4444-8555-666666666666",
      full_name: "Tomiwa Ogunleye",
      student_code: "SF/2026/019",
      class_id: "cls-1",
      active: true,
      admission_status: "pending",
    },
    {
      id: "33333333-4444-4555-8666-777777777777",
      full_name: "Kemi Balogun",
      student_code: "SF/2025/088",
      class_id: "cls-2",
      active: false,
      admission_status: "admitted",
    },
  ];
  const sampleGuardians = [
    {
      student_id: stuUuid,
      guardian_name: "Mrs. Ngozi Eze",
      guardian_phone: "+234 803 111 4444",
      guardian_email: "ngozi@example.com",
    },
  ];
  const todayAtt = new Map([[stuUuid, "present"]]);

  const activeRes = lookupStudentByBarcode("  sf/2026/001 ", {
    students: sampleStudents,
    classes: sampleClasses,
    guardians: sampleGuardians,
    todayAttendanceByStudent: todayAtt,
    source: "camera",
  });
  assert.equal(activeRes.status, "verified");
  assert.equal(activeRes.student.id, stuUuid);
  assert.equal(activeRes.className, "JSS 2 Gold");
  assert.equal(activeRes.guardians.length, 1);
  assert.equal(activeRes.todayAttendance, "present");

  // Matches student without admission number via fallback canonical ID barcode SF-ABCDEF12
  const fallbackCode = resolveStudentBarcodeValue(sampleStudents[1]);
  const fallbackRes = lookupStudentByBarcode(fallbackCode, {
    students: sampleStudents,
    classes: sampleClasses,
    guardians: sampleGuardians,
  });
  assert.equal(fallbackRes.status, "verified");
  assert.equal(fallbackRes.student.full_name, "Sadiq Bello");

  // Matches SchoolFlow QR badge payload
  const qrRes = lookupStudentByBarcode(`SF1:${stuUuid}`, {
    students: sampleStudents,
    classes: sampleClasses,
    guardians: sampleGuardians,
  });
  assert.equal(qrRes.status, "verified");
  assert.equal(qrRes.student.full_name, "Amara Eze");

  // Flags pending admission & archived/inactive cards accurately
  const pendingRes = lookupStudentByBarcode("SF/2026/019", {
    students: sampleStudents,
    classes: sampleClasses,
  });
  assert.equal(pendingRes.status, "pending");

  const inactiveRes = lookupStudentByBarcode("SF/2025/088", {
    students: sampleStudents,
    classes: sampleClasses,
  });
  assert.equal(inactiveRes.status, "inactive");

  const missingRes = lookupStudentByBarcode("UNKNOWN-9999", {
    students: sampleStudents,
    classes: sampleClasses,
  });
  assert.equal(missingRes.status, "not_found");
  assert.equal(missingRes.student, null);

  // Verify UI wiring in portal.html & camera permission in metadata.json
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  for (const id of [
    "openIdCardVerifyBtn",
    "fqVerifyIdBtn",
    "idCardVerifyBackdrop",
    "idCardVerifyModal",
    "idCardVerifyVideo",
    "idCardVerifyToggleCamBtn",
    "idCardVerifySwitchCamBtn",
    "idCardVerifyFlipCamBtn",
    "idCardVerifyFlipCamLabel",
    "idCardVerifyTorchBtn",
    "idCardVerifySoundBtn",
    "idCardVerifyPhotoInput",
    "idCardVerifyManualForm",
    "idCardVerifyManualInput",
    "idCardVerifyResultPanel",
    "idCardVerifyHistoryList",
    "qrFlipCamBtn",
    "qrFlipCamLabel",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `Missing #${id} in portal.html`);
  }

  // Front/rear camera lens toggle helpers & multi-device fallback selection
  assert.equal(normalizeCameraFacingMode("user"), "user");
  assert.equal(normalizeCameraFacingMode("environment"), "environment");
  assert.equal(normalizeCameraFacingMode("invalid"), "environment");
  assert.equal(getOppositeCameraFacingMode("environment"), "user");
  assert.equal(getOppositeCameraFacingMode("user"), "environment");

  const mobileDevices = [
    { kind: "audioinput", deviceId: "mic-1", label: "Built-in Microphone" },
    { kind: "videoinput", deviceId: "cam-front", label: "Front Camera (Selfie)" },
    { kind: "videoinput", deviceId: "cam-rear", label: "Back Triple Camera" },
  ];
  const pickFront = pickVideoDeviceForFacingMode(mobileDevices, "user", "cam-rear");
  assert.equal(pickFront.deviceId, "cam-front");
  assert.equal(pickFront.cameraCount, 2);

  const pickRear = pickVideoDeviceForFacingMode(mobileDevices, "environment", "cam-front");
  assert.equal(pickRear.deviceId, "cam-rear");
  assert.equal(pickRear.cameraCount, 2);

  // Generic dual desktop webcams without front/rear keywords cycle cleanly round-robin
  const desktopDevices = [
    { kind: "videoinput", deviceId: "usb-cam-1", label: "HD Pro Webcam C920" },
    { kind: "videoinput", deviceId: "usb-cam-2", label: "Studio Camera 4K" },
  ];
  assert.equal(pickVideoDeviceForFacingMode(desktopDevices, "user", "usb-cam-1").deviceId, "usb-cam-2");
  assert.equal(pickVideoDeviceForFacingMode(desktopDevices, "environment", "usb-cam-2").deviceId, "usb-cam-1");
  assert.equal(pickVideoDeviceForFacingMode([], "user", "").cameraCount, 0);

  const metadata = JSON.parse(fs.readFileSync(path.resolve("metadata.json"), "utf8"));
  assert.ok(
    Array.isArray(metadata.requestFramePermissions) && metadata.requestFramePermissions.includes("camera"),
    "metadata.json must declare camera permission"
  );
});

// ---------------------------------------------------------------------------
// 26. Printable Student ID QR Badges from Student Roster (PDF / PNG / Print)
// ---------------------------------------------------------------------------
test("26. Printable Student ID QR Badges: models, multi-class roster, sanitization, escaping, and UI wiring", async () => {
  const sampleClasses = [
    { id: "cls-jss1", name: "JSS 1 Gold" },
    { id: "cls-ss2", name: "SS 2 Science" },
  ];
  const validPngDataUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const cachedPhotos = new Map([
    ["11111111-2222-3333-4444-555555555555", validPngDataUrl],
  ]);

  const rosterStudents = [
    {
      id: "11111111-2222-3333-4444-555555555555",
      full_name: "Amina Yusuf",
      student_code: "SF/2026/001",
      class_id: "cls-jss1",
      photo_url: "",
    },
    {
      id: "abcdef12-3456-7890-abcd-ef1234567890",
      full_name: "Chinedu <script>alert(1)</script> Okafor",
      student_code: "",
      class_id: "cls-ss2",
      photo_url: "javascript:alert(1)",
    },
    {
      id: "99999999-aaaa-bbbb-cccc-dddddddddddd",
      full_name: "Zainab Bello",
      student_code: "SF/2026/042",
      class_id: "cls-missing",
      photo_url: "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
    },
    null,
  ];

  const stubQrGen = async (stu) => `data:image/png;base64,QR_${stu.id.slice(0, 4)}`;
  const models = await buildStudentQrBadgeModels(rosterStudents, {
    classes: sampleClasses,
    schoolName: "Oakridge <Academy> & Co",
    academicSession: "2026/2027",
    getCachedPhoto: (id) => cachedPhotos.get(id) || "",
    qrGenerator: stubQrGen,
  });

  assert.equal(models.length, 3, "Should filter out null entries and keep valid students");

  // Student 1: class resolved via class_id, photo loaded from cache, admission code preserved
  assert.equal(models[0].name, "Amina Yusuf");
  assert.equal(models[0].className, "JSS 1 Gold");
  assert.equal(models[0].code, "SF/2026/001");
  assert.equal(models[0].displayCode, "SF/2026/001");
  assert.equal(models[0].payload, "SF1:11111111-2222-3333-4444-555555555555");
  assert.equal(models[0].shortId, "SF1:11111111");
  assert.equal(models[0].photoUrl, validPngDataUrl);
  assert.equal(models[0].initials, "AY");
  assert.equal(models[0].dataUrl, "data:image/png;base64,QR_1111");

  // Student 2: missing student_code falls back to barcode value; javascript: photo blocked
  assert.equal(models[1].className, "SS 2 Science");
  assert.equal(models[1].code, "");
  assert.ok(models[1].displayCode.length > 0, "Fallback displayCode must be non-empty");
  assert.equal(models[1].photoUrl, "", "javascript: photo URL must be rejected");
  assert.equal(models[1].shortId, "SF1:ABCDEF12");

  // Student 3: unknown class falls back to Unassigned class; SVG data URL blocked
  assert.equal(models[2].className, "Unassigned class");
  assert.equal(models[2].photoUrl, "", "SVG data URL photo must be rejected");
  assert.equal(models[2].initials, "ZB");

  // Print CSS resolves custom theme colors
  const customCss = getQrBadgesPrintCss("custom", {
    primary: "#1e3a5f",
    accent: "#d97706",
  });
  assert.ok(customCss.includes("#1e3a5f"), "Print CSS must apply custom primary color");
  assert.ok(customCss.includes("#d97706"), "Print CSS must apply custom accent color");
  assert.ok(customCss.includes("@page { size: A4 portrait;"), "Print CSS must define A4 portrait page rules");

  // Print sheet HTML escapes XSS payloads and renders initials fallback when photo is blocked
  const sheetHtml = buildQrBadgesPrintSheetHtml(models, {
    sheetTitle: "Roster <Badges>",
    subtitle: "2026/2027 Session",
  });
  assert.ok(sheetHtml.includes("Roster &lt;Badges&gt;"), "Sheet title must be HTML-escaped");
  assert.ok(sheetHtml.includes("Oakridge &lt;Academy&gt; &amp; Co"), "School name must be HTML-escaped");
  assert.ok(!sheetHtml.includes("<script>"), "Student name must never render raw <script> tags");
  assert.ok(!sheetHtml.includes("javascript:alert"), "Rejected photo URL must not appear in print HTML");
  assert.ok(sheetHtml.includes("badge-avatar--initials"), "Initials fallback should render for students without safe photos");
  assert.ok(sheetHtml.includes("SF/2026/001"), "Admission code must appear on badge");
  assert.ok(sheetHtml.includes("SF1:11111111"), "Short verification ID must appear on badge");

  // Static UI wiring in portal.html & src/portal.js (unified Student ID Card with embedded Gate QR code)
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  for (const id of [
    "openBatchIdCardsBtn",
    "downloadBatchIdCardsPdfBtn",
    "openProfileIdCardBtn",
    "studentIdCardModal",
    "printStudentIdCardsBtn",
    "downloadStudentIdCardsPdfBtn",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `Missing #${id} in portal.html`);
  }
  assert.ok(!portalHtml.includes('id="qrBadgesModal"'), "Separate #qrBadgesModal must not exist when QR codes are unified on Student ID cards");

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(
    portalJs.includes('data-student-action="id_card"') && portalJs.includes('data-student-action="download_id_pdf"'),
    "Student roster rows must include unified ID Card and Download ID PDF actions"
  );
  assert.ok(
    portalJs.includes("downloadStudentIdCardsPdf") && portalJs.includes("openAttendanceIdCardsModal"),
    "portal.js must wire unified Student ID Card modal and PDF export"
  );
});

// ---------------------------------------------------------------------------
// 27. Inline Rapid Barcode & QR Verification Utility + Direct Roster QR Downloads
// ---------------------------------------------------------------------------
test("27. Inline Student Management barcode/QR rapid scanner: mode filtering, format labels, DOM & camera lifecycle", () => {
  // Scan mode normalization & filtering
  assert.equal(normalizeScanMode("both"), "both");
  assert.equal(normalizeScanMode("barcode"), "barcode");
  assert.equal(normalizeScanMode("QR"), "qr");
  assert.equal(normalizeScanMode("unknown"), "both");

  assert.equal(matchesScanMode("code_128", "both"), true);
  assert.equal(matchesScanMode("qr_code", "both"), true);
  assert.equal(matchesScanMode("code_128", "barcode"), true);
  assert.equal(matchesScanMode("qr_code", "barcode"), false);
  assert.equal(matchesScanMode("qr_code", "qr"), true);
  assert.equal(matchesScanMode("code_128", "qr"), false);

  // Format display labels
  assert.equal(formatScanFormatLabel("qr_code", "camera"), "QR Badge");
  assert.equal(formatScanFormatLabel("code_128", "camera"), "Code 128 Barcode");
  assert.equal(formatScanFormatLabel("code_128", "manual"), "Manual / USB input");

  // Session stats breakdown & CSV log formula-injection neutralization
  const sampleHistory = [
    {
      verifiedAt: "2026-12-15T08:00:00Z",
      status: "verified",
      statusLabel: "Verified Active Student",
      student: { full_name: "Amina Yusuf", student_code: "SF/2026/001" },
      className: "JSS 1A",
      format: "qr_code",
      source: "camera",
      scannedValue: "SF1:11111111-2222-3333-4444-555555555555",
      todayAttendance: "present",
    },
    {
      verifiedAt: "2026-12-15T08:01:00Z",
      status: "pending",
      statusLabel: "Pending Admission",
      student: { full_name: "=CMD()", student_code: "SF/2026/009" },
      className: "JSS 1A",
      format: "code_128",
      source: "camera",
      scannedValue: "SF/2026/009",
      todayAttendance: "",
    },
    {
      verifiedAt: "2026-12-15T08:02:00Z",
      status: "not_found",
      statusLabel: "Unrecognized ID",
      student: null,
      className: "",
      format: "code_128",
      source: "manual",
      scannedValue: "+1234",
      todayAttendance: "",
    },
  ];
  const stats = computeVerificationSessionStats(sampleHistory);
  assert.equal(stats.total, 3);
  assert.equal(stats.verified, 1);
  assert.equal(stats.pending, 1);
  assert.equal(stats.notFound, 1);
  assert.equal(stats.flagged, 2);

  const csvLog = buildVerificationLogCsv(sampleHistory);
  assert.equal(csvLog.headers.length, 9);
  assert.equal(csvLog.rows.length, 3);
  assert.equal(csvLog.rows[0][5], "QR Badge");
  assert.equal(csvLog.rows[1][2], "'=CMD()", "CSV export must neutralize leading formula characters");
  assert.equal(csvLog.rows[2][7], "'+1234", "CSV export must neutralize leading + characters");

  // Inline scanner landmarks & direct roster QR PDF button in portal.html inside #tab-classes
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  for (const id of [
    "classesHeaderRapidScanBtn",
    "studentRapidVerifySection",
    "rosterVerifySessionCount",
    "rosterVerifyStatsLine",
    "rosterAutoCheckInToggle",
    "rosterInlineCamToggleBtn",
    "rosterInlinePhotoInput",
    "rosterInlinePhotoBtn",
    "rosterOpenFullVerifyBtn",
    "rosterRapidVerifyForm",
    "rosterRapidVerifyInput",
    "rosterRapidVerifySubmitBtn",
    "rosterInlineScannerDeck",
    "rosterInlineCamCol",
    "rosterInlineViewport",
    "rosterInlineVideo",
    "rosterInlineFlipCamBtn",
    "rosterInlineFlipCamLabel",
    "rosterInlineTorchBtn",
    "rosterInlineSoundBtn",
    "rosterInlineResultPanel",
    "rosterInlineHistoryList",
    "rosterInlineExportLogBtn",
    "rosterInlineClearHistoryBtn",
    "rosterInlineCloseDeckBtn",
    "downloadBatchIdCardsPdfBtn",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `Missing #${id} in portal.html`);
  }

  // Verify section is placed prominently at top of #tab-classes (above #classCreateArea & #studentDirectory)
  const classesTabIdx = portalHtml.indexOf('id="tab-classes"');
  const rapidSectionIdx = portalHtml.indexOf('id="studentRapidVerifySection"');
  const classCreateIdx = portalHtml.indexOf('id="classCreateArea"');
  const rosterDirIdx = portalHtml.indexOf('id="studentDirectory"');
  assert.ok(
    classesTabIdx > 0 && rapidSectionIdx > classesTabIdx && rapidSectionIdx < classCreateIdx && rapidSectionIdx < rosterDirIdx,
    "Rapid ID verification scanner must be positioned prominently near the top of #tab-classes"
  );

  // Verify direct unified ID PDF download actions, auto-check-in, CSV export & camera cleanup hooks in src/portal.js
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(
    portalJs.includes('data-student-action="download_id_pdf"'),
    "Student roster rows must include direct one-click Download ID PDF button"
  );
  assert.ok(
    portalJs.includes("downloadRosterIdCardsPdfDirect"),
    "portal.js must wire direct unified Student ID Cards PDF download"
  );
  assert.ok(
    portalJs.includes("focusStudentInRoster"),
    "portal.js must support focusing a verified student directly inside the roster"
  );
  assert.ok(
    portalJs.includes("rosterAutoCheckInToggle") && portalJs.includes("buildVerificationLogCsv"),
    "portal.js must wire gate auto-check-in and verification CSV log export"
  );
  assert.ok(
    portalJs.includes("if(tab!=='classes'&&typeof stopRosterInlineScanner==='function')stopRosterInlineScanner();"),
    "Leaving #tab-classes must stop the inline scanner camera stream"
  );
});

// ---------------------------------------------------------------------------
// 28. Real-Time Hardware Scanner Wedge, Live Overlay Canvas & Roster Multi-Select QR Badges
// ---------------------------------------------------------------------------
test("28. Real-time hardware scanner wedge buffer, live overlay canvas, and roster multi-select QR badge batch export", () => {
  const captured = [];
  const wedge = createHardwareScannerBuffer({
    maxInterKeyMs: 65,
    minLength: 4,
    onScan: (val) => captured.push(val),
  });

  // Rapid hardware burst (< 20ms per char) ending in Enter triggers immediate scan
  let t = 1000;
  for (const ch of "SF/2026/007") {
    wedge.feedKey(ch, t);
    t += 15;
  }
  const hit = wedge.feedKey("Enter", t + 10);
  assert.equal(hit, "SF/2026/007");
  assert.deepEqual(captured, ["SF/2026/007"]);

  // Slow human typing (> 120ms between keys) must NOT falsely trigger a hardware scan
  let slowT = 5000;
  for (const ch of "SF/2026/008") {
    wedge.feedKey(ch, slowT);
    slowT += 150;
  }
  assert.equal(wedge.feedKey("Enter", slowT + 150), null);
  assert.equal(captured.length, 1);

  // Rapid QR badge payload (SF1:<uuid>) scans cleanly in real time
  let qrT = 9000;
  const qrPayload = "SF1:11111111-2222-3333-4444-555555555555";
  for (const ch of qrPayload) {
    wedge.feedKey(ch, qrT);
    qrT += 10;
  }
  assert.equal(wedge.feedKey("Enter", qrT + 10), qrPayload);
  assert.equal(captured.length, 2);

  // Verify live detection canvas, live indicator, and roster multi-select QR bar in portal.html
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  for (const id of [
    "rosterInlineLiveCanvas",
    "rosterInlineLiveIndicator",
    "rosterSelectionBar",
    "rosterSelectionCount",
    "rosterSelectAllVisibleBtn",
    "rosterClearSelectionBtn",
    "rosterSelectedPreviewQrBtn",
    "rosterSelectedDownloadQrPdfBtn",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `Missing #${id} in portal.html`);
  }

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(
    portalJs.includes("drawRosterInlineDetectionBox") && portalJs.includes("rosterHardwareWedge"),
    "portal.js must wire real-time detection box rendering and hardware wedge capture"
  );
  assert.ok(
    portalJs.includes("data-roster-select-id") && portalJs.includes("rosterSelectedDownloadQrPdfBtn"),
    "portal.js must wire multi-select roster checkboxes and selected QR PDF download"
  );
});

// ---------------------------------------------------------------------------
// 29. Monthly Attendance Summary PDF Report & Animated Roster QR Badge Cards
// ---------------------------------------------------------------------------
test("29. Monthly attendance summary PDF aggregation and animated roster QR badge cards", () => {
  assert.equal(normalizeMonthKey("2026-12-15"), "2026-12");
  assert.equal(normalizeMonthKey("2026-02"), "2026-02");
  assert.equal(formatMonthLabel("2026-12"), "December 2026");

  assert.equal(classifyStudentAttendanceStanding(96.2, 10), "Exemplary");
  assert.equal(classifyStudentAttendanceStanding(88.0, 10), "On track");
  assert.equal(classifyStudentAttendanceStanding(78.0, 10), "Monitor");
  assert.equal(classifyStudentAttendanceStanding(60.0, 10), "At risk");
  assert.equal(classifyStudentAttendanceStanding(null, 0), "Not marked");

  const classes = [
    { id: "cls-1", name: "Grade 5A" },
    { id: "cls-2", name: "Grade 6B" },
  ];
  const students = [
    { id: "stu-1", full_name: "Ada Obi", student_code: "SF/2026/001", class_id: "cls-1", active: true, admission_status: "admitted" },
    { id: "stu-2", full_name: "Bola Ade", student_code: "SF/2026/002", class_id: "cls-1", active: true, admission_status: "admitted" },
    { id: "stu-3", full_name: "Chidi Eze", student_code: "SF/2026/003", class_id: "cls-1", active: true, admission_status: "admitted" },
    { id: "stu-4", full_name: "Dara Musa", student_code: "SF/2026/004", class_id: "cls-2", active: true, admission_status: "admitted" },
  ];
  const sessions = [
    { id: "sess-dec-1", class_id: "cls-1", attendance_date: "2026-12-01", status: "submitted" },
    { id: "sess-dec-2", class_id: "cls-1", attendance_date: "2026-12-02", status: "submitted" },
    { id: "sess-dec-3", class_id: "cls-2", attendance_date: "2026-12-02", status: "draft" },
    // Different month — must be ignored for 2026-12
    { id: "sess-nov-1", class_id: "cls-1", attendance_date: "2026-11-28", status: "submitted" },
  ];
  const recordsBySession = new Map([
    ["sess-dec-1", new Map([
      ["stu-1", { status: "present" }],
      ["stu-2", { status: "absent" }],
    ])],
    ["sess-dec-2", new Map([
      ["stu-1", { status: "late" }],
      ["stu-2", { status: "absent" }],
    ])],
    ["sess-dec-3", new Map([
      ["stu-4", { status: "present" }],
    ])],
    ["sess-nov-1", new Map([
      ["stu-1", { status: "absent" }],
    ])],
  ]);

  const schoolReport = buildMonthlyAttendanceReportModel({
    monthKey: "2026-12",
    sessions,
    recordsBySession,
    classes,
    students,
    classId: "",
    schoolName: "Greenfield Academy",
    preparedBy: "Principal Okoro",
  });

  assert.equal(schoolReport.monthKey, "2026-12");
  assert.equal(schoolReport.monthLabel, "December 2026");
  assert.equal(schoolReport.scopeClassName, "All classes");
  assert.equal(schoolReport.totals.sessionsCount, 3);
  assert.equal(schoolReport.totals.daysRecorded, 2);
  assert.equal(schoolReport.totals.present, 2);
  assert.equal(schoolReport.totals.late, 1);
  assert.equal(schoolReport.totals.absent, 2);
  assert.equal(schoolReport.totals.totalMarks, 5);
  assert.equal(schoolReport.totals.overallRatePct, 60);
  assert.equal(schoolReport.totals.punctualityRatePct, 40);
  assert.equal(schoolReport.classRows.length, 2);
  assert.equal(schoolReport.dailyRows.length, 2);
  // Active student stu-3 has 0 marks in Dec but should still appear in student breakdown as "Not marked"
  assert.equal(schoolReport.studentRows.length, 4);
  const unmarked = schoolReport.studentRows.find((r) => r.studentId === "stu-3");
  assert.ok(unmarked, "Unmarked active student must appear in monthly breakdown");
  assert.equal(unmarked.standing, "Not marked");
  // Watchlist must catch stu-2 (0% attendance < 75%)
  assert.equal(schoolReport.atRiskStudents.length, 1);
  assert.equal(schoolReport.totals.atRiskCount, 1);
  assert.equal(schoolReport.atRiskStudents[0].studentId, "stu-2");

  // Class-scoped report filters to Grade 6B only
  const scopedReport = buildMonthlyAttendanceReportModel({
    monthKey: "2026-12",
    sessions,
    recordsBySession,
    classes,
    students,
    classId: "cls-2",
    schoolName: "Greenfield Academy",
  });
  assert.equal(scopedReport.scopeClassName, "Grade 6B");
  assert.equal(scopedReport.totals.sessionsCount, 1);
  assert.equal(scopedReport.totals.present, 1);
  assert.equal(scopedReport.totals.overallRatePct, 100);
  assert.equal(scopedReport.studentRows.length, 1);
  assert.equal(scopedReport.atRiskStudents.length, 0);

  // Verify DOM & CSS & JS wiring for monthly PDF bar and animated roster QR badge cards
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  for (const id of [
    "monthlyAttReportBar",
    "attMonthlyReportMonth",
    "attMonthlyReportClass",
    "attMonthlyReportMeta",
    "downloadMonthlyAttPdfBtn",
    "histAttDownloadMonthlyPdfBtn",
    "rosterViewListBtn",
    "rosterViewQrBtn",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `Missing #${id} in portal.html`);
  }

  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.ok(css.includes("@keyframes sfQrBadgeFadeIn"), "Missing @keyframes sfQrBadgeFadeIn in schoolflow.css");
  assert.ok(css.includes(".sf-qr-badge-card:hover"), "Missing hover effect on .sf-qr-badge-card in schoolflow.css");
  assert.ok(css.includes(".sf-roster-qr-grid"), "Missing .sf-roster-qr-grid inline roster layout in schoolflow.css");
  assert.ok(css.includes(".sf-monthly-att-bar"), "Missing .sf-monthly-att-bar styles in schoolflow.css");

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(
    portalJs.includes("downloadMonthlyAttendancePdf") && portalJs.includes("triggerMonthlyAttendancePdfDownload"),
    "portal.js must wire monthly attendance PDF export"
  );
  assert.ok(
    portalJs.includes("renderRosterQrCardsView") && portalJs.includes("--qr-card-delay:"),
    "portal.js must render animated QR badge cards in roster view with staggered fade-in delay"
  );
});

// ---------------------------------------------------------------------------
// 30. Balanced Photo Showcases (Auto-Cycling Heroes + Calm Interactive Strips)
// ---------------------------------------------------------------------------
test("30. Balanced photo showcases resolve hero vs calm modes, reference existing assets, and wire across portals", () => {
  // Circular index stepping handles forward, backward, wrap-around, and empty decks
  assert.equal(stepSlideIndex(0, 1, 4), 1);
  assert.equal(stepSlideIndex(3, 1, 4), 0);
  assert.equal(stepSlideIndex(0, -1, 4), 3);
  assert.equal(stepSlideIndex(2, 0, 0), 0);

  // Every image referenced across all curated showcase decks must exist on disk
  for (const [deckName, slides] of Object.entries(SCHOOL_PHOTO_DECKS)) {
    assert.ok(slides.length >= 3, `Deck "${deckName}" should contain at least 3 slides`);
    for (const slide of slides) {
      assert.ok(slide.src.startsWith("/assets/school/"), `Unexpected slide path in "${deckName}": ${slide.src}`);
      const relPath = slide.src.replace(/^\/+/, "");
      const diskPath = fs.existsSync(path.resolve("public", relPath))
        ? path.resolve("public", relPath)
        : path.resolve(relPath);
      assert.ok(fs.existsSync(diskPath), `Missing showcase photo on disk: ${slide.src}`);
      assert.ok(slide.alt && slide.alt.length >= 10, `Slide in "${deckName}" needs descriptive alt text`);
    }
  }

  // Hero & welcome banners auto-cycle gently
  const staffAuth = resolveShowcaseConfig({
    className: "sf-auth-photo-frame",
    primarySrc: "/assets/school/school-campus-hero.jpg",
  });
  assert.equal(staffAuth.mode, "hero");
  assert.equal(staffAuth.autoplay, true);
  assert.equal(staffAuth.deckKey, "staff-auth");
  assert.equal(staffAuth.slides[0].src, "/assets/school/school-campus-hero.jpg");

  const parentAuth = resolveShowcaseConfig({
    className: "sf-auth-photo-frame sf-auth-photo-frame--parent",
    primarySrc: "/assets/school/parent-student-study.jpg",
  });
  assert.equal(parentAuth.mode, "hero");
  assert.equal(parentAuth.autoplay, true);
  assert.equal(parentAuth.deckKey, "parent-auth");

  const staffBanner = resolveShowcaseConfig({
    className: "sf-portal-banner-media",
    primarySrc: "/assets/school/teacher-classroom-lesson.jpg",
  });
  assert.equal(staffBanner.mode, "hero");
  assert.equal(staffBanner.autoplay, true);

  // Working module strips & landing cards also glide continuously while in view
  const attStrip = resolveShowcaseConfig({
    className: "sf-section-photo-media",
    primarySrc: "/assets/school/school-morning-attendance.jpg",
  });
  assert.equal(attStrip.mode, "calm");
  assert.equal(attStrip.autoplay, true);
  assert.equal(attStrip.transitionStyle, "glide");
  assert.equal(attStrip.deckKey, "attendance");
  assert.equal(attStrip.slides[0].src, "/assets/school/school-morning-attendance.jpg");

  const financeStrip = resolveShowcaseConfig({
    className: "sf-section-photo-media",
    primarySrc: "/assets/school/school-finance-office.jpg",
  });
  assert.equal(financeStrip.mode, "calm");
  assert.equal(financeStrip.autoplay, true);
  assert.equal(financeStrip.deckKey, "finance");

  const landingHero = resolveShowcaseConfig({
    className: "sf-hero-media",
    primarySrc: "/assets/school/school-campus-hero.jpg",
  });
  assert.equal(landingHero.mode, "hero");
  assert.equal(landingHero.autoplay, true);
  assert.equal(landingHero.carouselControls, "hero-carousel");
  assert.equal(landingHero.deckKey, "landing-hero");
  assert.ok(landingHero.slides.length >= 4, "landing-hero should cycle through multiple campus & classroom slides");

  const landingCap = resolveShowcaseConfig({
    className: "sf-cap-media",
    primarySrc: "/assets/school/school-report-cards.jpg",
  });
  assert.equal(landingCap.autoplay, true);
  assert.equal(landingCap.carouselControls, "compact");
  assert.equal(landingCap.deckKey, "results");

  assert.ok(PHOTO_SHOWCASE_SELECTORS.includes(".sf-hero-media"));
  assert.ok(PHOTO_SHOWCASE_SELECTORS.includes(".sf-cap-media"));
  assert.ok(PHOTO_SHOWCASE_SELECTORS.includes(".sf-auth-photo-frame"));
  assert.ok(PHOTO_SHOWCASE_SELECTORS.includes(".sf-section-photo-media"));
  assert.ok(PHOTO_SHOWCASE_SELECTORS.includes(".sf-parent-hero-media"));

  // Verify wiring in landing.js, index.html, portal.js, parent.js, apply.js, schoolflow.css, and landing.css
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const parentJs = fs.readFileSync(path.resolve("src/parent.js"), "utf8");
  const applyJs = fs.readFileSync(path.resolve("src/apply.js"), "utf8");
  const landingJs = fs.readFileSync(path.resolve("src/landing.js"), "utf8");
  const indexHtml = fs.readFileSync(path.resolve("index.html"), "utf8");
  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  const landingCss = fs.readFileSync(path.resolve("src/landing.css"), "utf8");

  assert.ok(portalJs.includes("initPhotoShowcases()"), "portal.js must initialize photo showcases");
  assert.ok(parentJs.includes("initPhotoShowcases()"), "parent.js must initialize photo showcases");
  assert.ok(applyJs.includes("initPhotoShowcases()"), "apply.js must initialize photo showcases");
  assert.ok(landingJs.includes("initPhotoShowcases()"), "landing.js must initialize photo showcases");
  assert.ok(indexHtml.includes('/assets/landing.js'), "index.html must load landing.js for animated images");
  assert.ok(css.includes(".sf-photo-showcase--hero") && css.includes(".sf-photo-showcase--calm"), "schoolflow.css must style hero and calm photo showcases");
  assert.ok(css.includes(".sf-showcase-slide.is-entering-right") && css.includes(".sf-showcase-slide.is-exiting-left"), "schoolflow.css must decouple outer carousel slide transitions from inner image drift");
  assert.ok(css.includes(".sf-showcase-edge-btn") && css.includes(".sf-showcase-segments"), "schoolflow.css must include hero carousel edge arrows and segmented timeline");
  assert.ok(css.includes("@keyframes sfShowcaseProgress") && css.includes("@keyframes sfShowcaseDrift") && css.includes("prefers-reduced-motion"), "schoolflow.css must include glide drift, progress bar, and reduced-motion safeguards");
  assert.ok(landingCss.includes(".sf-showcase-slide.is-active") && landingCss.includes(".sf-showcase-img.is-active") && landingCss.includes(".is-exiting-left"), "landing.css must style decoupled dual-layer hero carousel transitions");
  assert.ok(landingCss.includes(".sf-showcase-edge-btn") && landingCss.includes(".sf-showcase-segments"), "landing.css must include hero carousel edge arrows and segmented timeline");
});

// ---------------------------------------------------------------------------
// 31. Dashboard Quick-Actions Shortcut Bar & Role-Aware Keyboard Hotkeys
// ---------------------------------------------------------------------------
test("31. Dashboard quick-actions shortcut bar provides role-aware shortcuts, Alt+1..6 hotkeys, and clean portal wiring", () => {
  const adminShortcuts = getDashboardShortcutsForRole("admin");
  const teacherShortcuts = getDashboardShortcutsForRole("teacher");

  assert.equal(adminShortcuts.length, 6);
  assert.equal(teacherShortcuts.length, 6);
  assert.equal(adminShortcuts[0].id, "record_attendance");
  assert.equal(adminShortcuts[0].primary, true);
  assert.ok(adminShortcuts.some((s) => s.id === "monthly_att_pdf"), "Admin shortcuts must include monthly attendance PDF");
  assert.ok(adminShortcuts.some((s) => s.id === "generate_reports"), "Admin shortcuts must include report generation");
  assert.ok(adminShortcuts.some((s) => s.id === "collect_fees"), "Admin shortcuts must include fee collection");

  // Teachers must NOT get admin-only fee collection, and should get score recording instead
  assert.ok(!teacherShortcuts.some((s) => s.id === "collect_fees"), "Teacher shortcuts must exclude admin-only fee collection");
  assert.ok(teacherShortcuts.some((s) => s.id === "record_results"), "Teacher shortcuts must include recording scores");

  // Keyboard shortcut matching (Alt+1..6 only, ignoring Ctrl/Meta/Shift combos)
  assert.equal(matchDashboardShortcutHotkey({ altKey: true, key: "1" }, "admin")?.id, "record_attendance");
  assert.equal(matchDashboardShortcutHotkey({ altKey: true, key: "2" }, "admin")?.id, "monthly_att_pdf");
  assert.equal(matchDashboardShortcutHotkey({ altKey: true, key: "4" }, "admin")?.id, "collect_fees");
  assert.equal(matchDashboardShortcutHotkey({ altKey: true, key: "3" }, "teacher")?.id, "record_results");
  assert.equal(matchDashboardShortcutHotkey({ altKey: true, shiftKey: true, key: "1" }, "admin"), null);
  assert.equal(matchDashboardShortcutHotkey({ altKey: false, key: "1" }, "admin"), null);

  // Rendered HTML includes data attributes, staggered entrance delay, and kbd hints
  const html = renderDashboardShortcutBarHtml("admin");
  assert.ok(html.includes('data-dashboard-shortcut="record_attendance"'));
  assert.ok(html.includes('data-dashboard-shortcut="monthly_att_pdf"'));
  assert.ok(html.includes('data-dashboard-shortcut="generate_reports"'));
  assert.ok(html.includes("--sf-shortcut-delay:0ms") && html.includes("--sf-shortcut-delay:28ms"));
  assert.ok(html.includes("Alt+1"));

  // Verify DOM, CSS, and portal.js wiring
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('id="dashboardShortcutBar"'), "Missing #dashboardShortcutBar in portal.html");
  assert.ok(portalHtml.includes('id="dashboardShortcutActions"'), "Missing #dashboardShortcutActions in portal.html");

  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.ok(css.includes(".sf-shortcut-bar") && css.includes(".sf-shortcut-btn.is-primary"), "Missing shortcut bar styles in schoolflow.css");
  assert.ok(css.includes("@keyframes sfShortcutItemIn") && css.includes("scale(1.025)"), "Missing hover scale and entrance animation in schoolflow.css");

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(
    portalJs.includes("renderDashboardShortcutBarHtml") && portalJs.includes("executeDashboardShortcut") && portalJs.includes("matchDashboardShortcutHotkey"),
    "portal.js must render and execute dashboard shortcuts"
  );
});

// ---------------------------------------------------------------------------
// 32. Dashboard Quick-Actions Weekly Attendance Trend Chart
// ---------------------------------------------------------------------------
test("32. Dashboard quick-actions weekly attendance trend chart aggregates 7-day presence percentages, prior-week delta, and renders SVG", () => {
  const refDate = new Date(2026, 11, 16); // 2026-12-16
  const sessions = [
    // Current 7-day window: 2026-12-10 .. 2026-12-16
    { id: "s1", attendance_date: "2026-12-14", class_id: "c1" },
    { id: "s2", attendance_date: "2026-12-15", class_id: "c1" },
    { id: "s3", attendance_date: "2026-12-16", class_id: "c1" },
    // Prior 7-day window: 2026-12-03 .. 2026-12-09
    { id: "p1", attendance_date: "2026-12-08", class_id: "c1" },
  ];
  const records = [
    // Dec 14: 4/4 = 100% (green)
    { session_id: "s1", student_id: "a", status: "present" },
    { session_id: "s1", student_id: "b", status: "present" },
    { session_id: "s1", student_id: "c", status: "late" },
    { session_id: "s1", student_id: "d", status: "present" },
    // Dec 15: 3/4 = 75% (amber)
    { session_id: "s2", student_id: "a", status: "present" },
    { session_id: "s2", student_id: "b", status: "present" },
    { session_id: "s2", student_id: "c", status: "late" },
    { session_id: "s2", student_id: "d", status: "absent" },
    // Dec 16: 2/4 = 50% (red)
    { session_id: "s3", student_id: "a", status: "present" },
    { session_id: "s3", student_id: "b", status: "present" },
    { session_id: "s3", student_id: "c", status: "absent" },
    { session_id: "s3", student_id: "d", status: "absent" },
    // Prior week Dec 8: 2/4 = 50%
    { session_id: "p1", student_id: "a", status: "present" },
    { session_id: "p1", student_id: "b", status: "present" },
    { session_id: "p1", student_id: "c", status: "absent" },
    { session_id: "p1", student_id: "d", status: "absent" },
  ];

  const trend = buildWeeklyAttendanceTrend(sessions, records, { referenceDate: refDate });
  assert.equal(trend.days.length, 7);
  assert.equal(trend.startIso, "2026-12-10");
  assert.equal(trend.endIso, "2026-12-16");
  assert.equal(trend.recordedDays, 3);
  assert.equal(trend.avgRate, 75);
  assert.equal(trend.prevAvgRate, 50);
  assert.equal(trend.deltaPct, 25);

  const dec14 = trend.days.find((d) => d.date === "2026-12-14");
  const dec15 = trend.days.find((d) => d.date === "2026-12-15");
  const dec16 = trend.days.find((d) => d.date === "2026-12-16");
  const dec10 = trend.days.find((d) => d.date === "2026-12-10");
  assert.equal(dec14?.ratePct, 100);
  assert.equal(dec14?.statusTone, "green");
  assert.equal(dec15?.ratePct, 75);
  assert.equal(dec15?.statusTone, "amber");
  assert.equal(dec16?.ratePct, 50);
  assert.equal(dec16?.statusTone, "red");
  assert.equal(dec16?.isToday, true);
  assert.equal(dec10?.ratePct, null);
  assert.equal(dec10?.statusTone, "muted");

  const svgHtml = renderWeeklyAttendanceTrendHtml(trend);
  assert.ok(svgHtml.includes("Weekly School Presence"), "Chart must render section title");
  assert.ok(svgHtml.includes("sf-weekly-svg"), "Chart must render SVG visualization");
  assert.ok(svgHtml.includes("sf-wk-trend-line"), "Chart must render smooth trajectory trend line");
  assert.ok(svgHtml.includes("Target 90%"), "Chart must display 90% benchmark target");
  assert.ok(svgHtml.includes("+25% vs prior week"), "Chart must display week-over-week delta");
  assert.ok(svgHtml.includes("data-tip-value=\"100.0% presence\""), "Chart must expose interactive tooltip attributes with exact percentage");

  // Empty state renders cleanly without fake data
  const emptyTrend = buildWeeklyAttendanceTrend([], [], { referenceDate: refDate });
  assert.equal(emptyTrend.recordedDays, 0);
  const emptyHtml = renderWeeklyAttendanceTrendHtml(emptyTrend);
  assert.ok(emptyHtml.includes("sf-weekly-empty") && emptyHtml.includes('data-open-tab="attendance"'));

  // Verify DOM, CSS, and portal.js wiring
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('id="quickActionsWeeklyTrend"'), "Missing #quickActionsWeeklyTrend in portal.html");

  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.ok(css.includes(".sf-qa-weekly-trend") && css.includes("@keyframes sfWeeklyBarGrow"), "Missing weekly trend chart CSS");

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(
    portalJs.includes("buildWeeklyAttendanceTrend") && portalJs.includes("renderWeeklyAttendanceTrendHtml") && portalJs.includes("quickActionsWeeklyTrend"),
    "portal.js must render the weekly attendance trend chart inside the quick-actions view"
  );
});

test("33. Pre-launch blockers: billing rate limiter works, platform owner queue is RBAC-locked, subscription guard blocks locked schools, and repo hygiene holds", async () => {
  const prevFetch = globalThis.fetch;
  const prevEnv = {
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
    PAYSTACK_SECRET_KEY: process.env.PAYSTACK_SECRET_KEY,
    BILLING_PLATFORM_ADMIN_EMAILS: process.env.BILLING_PLATFORM_ADMIN_EMAILS,
    SCHOOLFLOW_PROD_HOSTS: process.env.SCHOOLFLOW_PROD_HOSTS,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
  };

  const adminUserId = "11111111-1111-4111-8111-111111111111";
  const schoolId = "22222222-2222-4222-8222-222222222222";
  const school2Id = "33333333-3333-4333-8333-333333333333";

  function makeMockReq({ method = "GET", url = "/", body = null, email = "admin@school.ng", host = "localhost:3000" } = {}) {
    return {
      method,
      url,
      headers: {
        host,
        authorization: "Bearer mock-valid-jwt-token-for-schoolflow-tests-" + email,
        "x-forwarded-for": "198.51.100.42",
      },
      socket: { remoteAddress: "198.51.100.42" },
      body: body !== null ? body : undefined,
    };
  }
  function makeMockRes() {
    let statusCode = 200;
    let payload = null;
    return {
      headers: {},
      writeHead(code, hdrs = {}) {
        statusCode = code;
        this.headers = hdrs;
      },
      end(raw) {
        payload = raw ? JSON.parse(String(raw)) : null;
      },
      get statusCode() { return statusCode; },
      get body() { return payload; },
    };
  }

  try {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test_service_role_key";
    process.env.PAYSTACK_SECRET_KEY = "sk_test_mock_paystack_key";
    process.env.BILLING_PLATFORM_ADMIN_EMAILS = "founder@schoolflow.ng";

    // Mock Supabase + Paystack endpoints
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      const authHeader = String(init?.headers?.Authorization || "");
      const isFounder = authHeader.includes("founder@schoolflow.ng");
      const callerEmail = isFounder ? "founder@schoolflow.ng" : "admin@school.ng";

      if (u.includes("/auth/v1/user")) {
        return new Response(JSON.stringify({ id: adminUserId, email: callerEmail }), { status: 200 });
      }
      if (u.includes("/rest/v1/profiles?")) {
        return new Response(JSON.stringify([{ id: adminUserId, school_id: schoolId, role: "admin", full_name: "School Admin" }]), { status: 200 });
      }
      if (u.includes("/rest/v1/rpc/schoolflow_my_")) {
        return new Response(JSON.stringify(null), { status: 404 });
      }
      if (u.startsWith("https://api.paystack.co/transaction/initialize")) {
        return new Response(
          JSON.stringify({ status: true, data: { authorization_url: "https://checkout.paystack.com/mock123" } }),
          { status: 200 }
        );
      }
      if (u.includes("/rest/v1/school_subscription_payments") && init.method === "POST") {
        const parsed = JSON.parse(init.body || "{}");
        return new Response(JSON.stringify([parsed]), { status: 201 });
      }
      if (u.includes("/rest/v1/schools?select=id,name,created_at")) {
        return new Response(
          JSON.stringify([
            { id: schoolId, name: "Greenfield Academy", created_at: "2026-12-01T00:00:00Z" },
            { id: school2Id, name: "Sunrise College", created_at: "2026-11-01T00:00:00Z" },
          ]),
          { status: 200 }
        );
      }
      if (u.includes("/rest/v1/school_subscriptions?select=*")) {
        return new Response(
          JSON.stringify([
            {
              school_id: schoolId,
              plan_code: "annual",
              status: "active",
              current_period_start: "2026-12-01T00:00:00Z",
              current_period_end: "2027-12-01T00:00:00Z",
              grace_days: 10,
            },
            {
              school_id: school2Id,
              plan_code: "trial",
              status: "trialing",
              trial_started_at: "2025-01-01T00:00:00Z",
              trial_ends_at: "2025-01-15T00:00:00Z",
              grace_days: 0,
            },
          ]),
          { status: 200 }
        );
      }
      if (u.includes(`/rest/v1/school_subscriptions?school_id=eq.${school2Id}`)) {
        if (init.method === "PATCH") {
          const patch = JSON.parse(init.body || "{}");
          return new Response(JSON.stringify([{ school_id: school2Id, ...patch }]), { status: 200 });
        }
        return new Response(
          JSON.stringify([
            {
              school_id: school2Id,
              plan_code: "trial",
              status: "trialing",
              trial_started_at: "2025-01-01T00:00:00Z",
              trial_ends_at: "2025-01-15T00:00:00Z",
              grace_days: 0,
            },
          ]),
          { status: 200 }
        );
      }
      if (u.includes(`/rest/v1/school_subscriptions?school_id=eq.${schoolId}`)) {
        return new Response(
          JSON.stringify([
            {
              school_id: schoolId,
              plan_code: "annual",
              status: "active",
              current_period_start: "2026-12-01T00:00:00Z",
              current_period_end: "2027-12-01T00:00:00Z",
              grace_days: 10,
            },
          ]),
          { status: 200 }
        );
      }
      if (u.includes("/rest/v1/school_subscription_payments?select=")) {
        return new Response(
          JSON.stringify([
            {
              id: "pay-1",
              school_id: school2Id,
              plan_code: "monthly",
              amount_ngn: 10000,
              payment_method: "bank_transfer",
              provider: "manual_transfer",
              reference: "SFTR-SUNRISE-001",
              status: "pending",
              payer_name: "Sunrise College Ltd",
              payer_bank: "GTBank",
              transfer_date: "2026-12-16",
              created_at: "2026-12-16T10:00:00Z",
            },
            {
              id: "pay-2",
              school_id: schoolId,
              plan_code: "annual",
              amount_ngn: 70000,
              payment_method: "card",
              provider: "paystack",
              reference: "SFCD-GREEN-001",
              status: "verified",
              created_at: "2026-12-01T10:00:00Z",
            },
          ]),
          { status: 200 }
        );
      }
      return new Response("Not mocked: " + u, { status: 404 });
    };

    // 1. Billing checkout must NOT falsely 429 on first attempt (previously always returned 429!)
    const checkoutRes = makeMockRes();
    await handleBillingCheckoutRequest(
      makeMockReq({ method: "POST", url: "/api/billing/checkout", body: { planCode: "monthly" } }),
      checkoutRes
    );
    assert.equal(checkoutRes.statusCode, 200, "Paystack checkout must succeed instead of false 429");
    assert.ok(checkoutRes.body?.authorizationUrl?.includes("paystack.com"));

    // 2. Bank transfer submission must NOT falsely 429 on first attempt
    const transferRes = makeMockRes();
    await handleBankTransferSubmitRequest(
      makeMockReq({
        method: "POST",
        url: "/api/billing/bank-transfer",
        body: {
          planCode: "annual",
          payerName: "Greenfield Academy",
          payerBank: "Zenith Bank",
          transferReference: "NIP-20261216-998877",
          transferDate: "2026-12-16",
        },
      }),
      transferRes
    );
    assert.equal(transferRes.statusCode, 201, "Bank transfer submission must succeed instead of false 429");
    assert.equal(transferRes.body?.submitted, true);

    // 3. Platform Owner billing queue must strictly block regular school admins with 403
    const nonOwnerRes = makeMockRes();
    await handlePlatformBillingQueueRequest(
      makeMockReq({ method: "GET", url: "/api/billing/platform-queue", email: "admin@school.ng" }),
      nonOwnerRes
    );
    assert.equal(nonOwnerRes.statusCode, 403, "Non-platform-owner must be rejected from platform billing queue");

    // 4. Platform Owner billing queue returns cross-school pending transfers & revenue KPIs
    const ownerRes = makeMockRes();
    await handlePlatformBillingQueueRequest(
      makeMockReq({ method: "GET", url: "/api/billing/platform-queue", email: "founder@schoolflow.ng" }),
      ownerRes
    );
    assert.equal(ownerRes.statusCode, 200);
    assert.equal(ownerRes.body?.summary?.totalSchools, 2);
    assert.equal(ownerRes.body?.summary?.activePaidCount, 1);
    assert.equal(ownerRes.body?.summary?.lockedCount, 1);
    assert.equal(ownerRes.body?.summary?.pendingTransfersCount, 1);
    assert.equal(ownerRes.body?.summary?.totalVerifiedRevenueNgn, 70000);
    assert.equal(ownerRes.body?.pendingTransfers?.[0]?.school_name, "Sunrise College");

    // 5. Platform Owner can extend a locked school's trial
    const extendRes = makeMockRes();
    await handlePlatformBillingQueueRequest(
      makeMockReq({
        method: "POST",
        url: "/api/billing/platform-queue",
        email: "founder@schoolflow.ng",
        body: { action: "extend_trial", schoolId: school2Id, extraDays: 14 },
      }),
      extendRes
    );
    assert.equal(extendRes.statusCode, 200);
    assert.equal(extendRes.body?.updated, true);
    assert.equal(extendRes.body?.subscription?.isLocked, false);

    // 6. assertActiveSchoolSubscription blocks expired/locked school and allows active school
    const lockedCheck = await assertActiveSchoolSubscription(makeMockReq(), school2Id);
    assert.equal(lockedCheck.allowed, false);
    assert.equal(lockedCheck.statusCode, 402);

    const activeCheck = await assertActiveSchoolSubscription(makeMockReq(), schoolId);
    assert.equal(activeCheck.allowed, true);

    // 7. Custom production domains via SCHOOLFLOW_PROD_HOSTS resolve to Production Supabase
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_ANON_KEY;
    process.env.SCHOOLFLOW_PROD_HOSTS = "app.schoolflow.ng,schoolflow.ng";
    const prodCfg = getSupabaseServerConfig({ headers: { host: "app.schoolflow.ng" } });
    assert.ok(prodCfg.url.includes("rkwcfkkckfitcgvstekr"), "Custom prod host must resolve to Production Supabase");

    // 8. UI, migration, and repo hygiene assertions
    const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
    assert.ok(portalHtml.includes('id="platformBillingConsole"'), "Missing Platform Owner Billing Console in portal.html");

    const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
    assert.ok(
      portalJs.includes("const showWebhook=Boolean(billingState?.isPlatformOwner)"),
      "Webhook URL setup hint must be restricted to Platform Owners only"
    );
    assert.ok(
      !fs.existsSync(path.resolve("SchoolFlow-Full-Project-Backup.zip")),
      "Backup zip must be removed from project root"
    );
    assert.ok(fs.existsSync(path.resolve(".gitignore")), ".gitignore must exist");

    const migrationSql = fs.readFileSync(
      path.resolve("supabase/migrations/20261216120000_extend_subscription_enforcement.sql"),
      "utf8"
    );
    assert.ok(
      migrationSql.includes("school_announcements") &&
        migrationSql.includes("school_meetings") &&
        migrationSql.includes("school_fee_discounts") &&
        migrationSql.includes("NOTIFY pgrst, 'reload schema'"),
      "Extended subscription enforcement migration must cover newer tables and reload schema"
    );
  } finally {
    globalThis.fetch = prevFetch;
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test("34. Commercial landing page, NDPA legal pages, signup deep-link & PDF subscription invoice model", async () => {
  const { buildSubscriptionInvoiceModel } = await import("../src/subscription-invoice-pdf.js");

  // 1. Verified annual Paystack payment produces Official Subscription Payment Receipt
  const annualReceipt = buildSubscriptionInvoiceModel(
    {
      reference: "SF-ANN-20269912",
      plan_code: "annual",
      payment_method: "card",
      amount_ngn: 70000,
      status: "verified",
      created_at: "2026-09-01T10:15:00.000Z",
      verified_at: "2026-09-01T10:16:00.000Z",
    },
    {
      schoolName: "Greenfield Academy Lagos",
      schoolId: "sch-greenfield-01",
      adminEmail: "principal@greenfield.edu.ng",
      subscription: { current_period_end: "2027-09-01T10:16:00.000Z" },
    }
  );
  assert.equal(annualReceipt.documentTitle, "Official Subscription Payment Receipt");
  assert.equal(annualReceipt.statusLabel, "PAID & VERIFIED");
  assert.equal(annualReceipt.isVerified, true);
  assert.equal(annualReceipt.amountFormatted, "NGN 70,000.00");
  assert.equal(annualReceipt.graceDays, 10);
  assert.equal(annualReceipt.providerLabel, "Paystack (Card / Bank / USSD)");
  assert.ok(annualReceipt.invoiceNumber.startsWith("RCP-SF-2026-"));
  assert.ok(annualReceipt.filename.startsWith("schoolflow-receipt-greenfield-academy-lagos-"));
  assert.ok(annualReceipt.filename.endsWith(".pdf"));

  // 2. Pending monthly bank transfer produces Subscription Proforma Invoice
  const monthlyInvoice = buildSubscriptionInvoiceModel(
    {
      reference: "NIP-GTB-448810",
      plan_code: "monthly",
      payment_method: "bank_transfer",
      amount_ngn: 10000,
      status: "pending",
      transfer_date: "2026-10-05",
      payer_name: "Mrs Adebayo",
      payer_bank: "GTBank",
    },
    {
      schoolName: "Crestview High",
      schoolId: "sch-crestview-02",
      adminEmail: "bursar@crestview.edu.ng",
    }
  );
  assert.equal(monthlyInvoice.documentTitle, "Subscription Proforma Invoice");
  assert.equal(monthlyInvoice.statusLabel, "PENDING VERIFICATION");
  assert.equal(monthlyInvoice.isVerified, false);
  assert.equal(monthlyInvoice.amountFormatted, "NGN 10,000.00");
  assert.equal(monthlyInvoice.graceDays, 5);
  assert.equal(monthlyInvoice.providerLabel, "Direct Bank Transfer");
  assert.ok(monthlyInvoice.invoiceNumber.startsWith("INV-SF-2026-"));
  assert.ok(monthlyInvoice.notes.includes("Mrs Adebayo"));
  assert.ok(monthlyInvoice.filename.startsWith("schoolflow-invoice-crestview-high-"));

  // 3. Public landing page SEO, pricing & navigation checks (no noindex redirect)
  const indexHtml = fs.readFileSync(path.resolve("index.html"), "utf8");
  assert.ok(!indexHtml.includes("noindex"), "index.html must be publicly indexable (no noindex meta)");
  assert.ok(indexHtml.includes('property="og:title"'), "index.html must include OpenGraph metadata");
  assert.ok(indexHtml.includes('name="twitter:card"'), "index.html must include Twitter Card metadata");
  assert.ok(indexHtml.includes('application/ld+json'), "index.html must include Schema.org JSON-LD");
  assert.ok(indexHtml.includes("₦10,000") && indexHtml.includes("₦70,000"), "index.html must display NGN pricing");
  assert.ok(indexHtml.includes("/portal.html?mode=signup"), "index.html must link free-trial CTAs to ?mode=signup");
  assert.ok(indexHtml.includes("/privacy.html") && indexHtml.includes("/terms.html"), "index.html must link legal pages");

  // 4. Legal pages exist and are linked from portal, parent, and public admissions pages
  const privacyHtml = fs.readFileSync(path.resolve("privacy.html"), "utf8");
  const termsHtml = fs.readFileSync(path.resolve("terms.html"), "utf8");
  assert.ok(privacyHtml.includes("Data Controller") && privacyHtml.includes("NDPA"), "privacy.html must cover NDPA & Data Controller roles");
  assert.ok(termsHtml.includes("14-day") && termsHtml.includes("Refund"), "terms.html must cover trial, grace, and refund terms");

  for (const page of ["portal.html", "parent.html", "apply.html"]) {
    const html = fs.readFileSync(path.resolve(page), "utf8");
    assert.ok(html.includes("/privacy.html"), `${page} must link to /privacy.html`);
    assert.ok(html.includes("/terms.html"), `${page} must link to /terms.html`);
  }

  // 5. Build, portal wiring, and service worker checks
  const buildMjs = fs.readFileSync(path.resolve("build.mjs"), "utf8");
  assert.ok(
    buildMjs.includes("privacy.html") && buildMjs.includes("terms.html") && buildMjs.includes("landing.css"),
    "build.mjs must copy privacy.html, terms.html, and landing.css into dist"
  );

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(portalJs.includes("downloadSubscriptionInvoicePdf"), "src/portal.js must wire PDF subscription invoice downloads");
  assert.ok(portalJs.includes("initAuthParams.get('mode')==='signup'"), "src/portal.js must deep-link ?mode=signup to school admin signup");
});

test("35. Weekly attendance trend date range picker filter supports previous weeks, terms, custom ranges & weekly bucketing", async () => {
  const {
    resolveWeeklyTrendDateRange,
    shiftWeeklyTrendDateRange,
    buildWeeklyAttendanceTrend,
    renderWeeklyAttendanceTrendHtml,
  } = await import("../src/dashboard-widgets.js");

  const refDate = new Date(2026, 11, 16); // 2026-12-16

  // 1. Presets resolve accurately (last_7d, prev_week, term_1, term_2, custom, invalid)
  const last7 = resolveWeeklyTrendDateRange("last_7d", { referenceDate: refDate });
  assert.equal(last7.startDate, "2026-12-10");
  assert.equal(last7.endDate, "2026-12-16");
  assert.equal(last7.isDefault, true);

  const prevWk = resolveWeeklyTrendDateRange("prev_week", { referenceDate: refDate });
  assert.equal(prevWk.startDate, "2026-12-03");
  assert.equal(prevWk.endDate, "2026-12-09");
  assert.equal(prevWk.isDefault, false);

  const term1 = resolveWeeklyTrendDateRange("term_1", { referenceDate: refDate, academicYear: "2026/2027" });
  assert.equal(term1.startDate, "2026-09-01");
  assert.equal(term1.endDate, "2026-12-20");
  assert.ok(term1.rangeLabel.includes("First Term (2026/2027)"));

  const term2 = resolveWeeklyTrendDateRange("term_2", { referenceDate: refDate, academicYear: "2025/2026" });
  assert.equal(term2.startDate, "2026-01-05");
  assert.equal(term2.endDate, "2026-04-15");

  const invalidCustom = resolveWeeklyTrendDateRange("custom", {
    referenceDate: refDate,
    startDate: "2026-12-15",
    endDate: "2026-12-01",
  });
  assert.equal(invalidCustom.invalidRange, true);

  // 2. Stepping backward and forward works cleanly and clamps forward to today
  const stepBack1 = shiftWeeklyTrendDateRange(last7.startDate, last7.endDate, -1, { referenceDate: refDate });
  assert.equal(stepBack1.preset, "prev_week");
  assert.equal(stepBack1.startDate, "2026-12-03");
  assert.equal(stepBack1.endDate, "2026-12-09");

  const stepBack2 = shiftWeeklyTrendDateRange(stepBack1.startDate, stepBack1.endDate, -1, { referenceDate: refDate });
  assert.equal(stepBack2.startDate, "2026-11-26");
  assert.equal(stepBack2.endDate, "2026-12-02");

  const stepFwdBackToDefault = shiftWeeklyTrendDateRange(stepBack1.startDate, stepBack1.endDate, 1, { referenceDate: refDate });
  assert.equal(stepFwdBackToDefault.preset, "last_7d");
  assert.equal(stepFwdBackToDefault.endDate, "2026-12-16");

  // 3. Previous week trend calculates daily percentages + delta vs 2 weeks ago
  const sessions = [
    { id: "s_w2", attendance_date: "2026-11-30" },
    { id: "s_prev1", attendance_date: "2026-12-04" },
    { id: "s_prev2", attendance_date: "2026-12-08" },
    { id: "s_term_early", attendance_date: "2026-09-10" },
    { id: "s_term_mid", attendance_date: "2026-10-15" },
  ];
  const records = [
    // Two weeks ago (80%)
    { session_id: "s_w2", status: "present" },
    { session_id: "s_w2", status: "present" },
    { session_id: "s_w2", status: "present" },
    { session_id: "s_w2", status: "present" },
    { session_id: "s_w2", status: "absent" },
    // Previous week (90%: 9 present+late / 10 total)
    { session_id: "s_prev1", status: "present" },
    { session_id: "s_prev1", status: "present" },
    { session_id: "s_prev1", status: "present" },
    { session_id: "s_prev1", status: "present" },
    { session_id: "s_prev1", status: "late" },
    { session_id: "s_prev2", status: "present" },
    { session_id: "s_prev2", status: "present" },
    { session_id: "s_prev2", status: "present" },
    { session_id: "s_prev2", status: "present" },
    { session_id: "s_prev2", status: "absent" },
    // Early First Term
    { session_id: "s_term_early", status: "present" },
    { session_id: "s_term_early", status: "present" },
    { session_id: "s_term_early", status: "absent" },
    { session_id: "s_term_mid", status: "present" },
    { session_id: "s_term_mid", status: "present" },
  ];

  const prevWeekTrend = buildWeeklyAttendanceTrend(sessions, records, {
    referenceDate: refDate,
    preset: prevWk.preset,
    startDate: prevWk.startDate,
    endDate: prevWk.endDate,
    rangeLabel: prevWk.rangeLabel,
  });
  assert.equal(prevWeekTrend.granularity, "day");
  assert.equal(prevWeekTrend.days.length, 7);
  assert.equal(prevWeekTrend.recordedDays, 2);
  assert.equal(prevWeekTrend.avgRate, 90);
  assert.equal(prevWeekTrend.prevAvgRate, 80);
  assert.equal(prevWeekTrend.deltaPct, 10);

  // 4. Full First Term automatically buckets into weekly columns for readability
  const termTrend = buildWeeklyAttendanceTrend(sessions, records, {
    referenceDate: refDate,
    preset: term1.preset,
    startDate: term1.startDate,
    endDate: term1.endDate,
    rangeLabel: term1.rangeLabel,
  });
  assert.equal(termTrend.granularity, "week");
  assert.ok(termTrend.days.length >= 15 && termTrend.days.length <= 17, "First Term should span ~16 weekly buckets");
  assert.equal(termTrend.recordedDays, 5);
  assert.equal(termTrend.days[0].weekdayShort, "Wk 1");

  const termHtml = renderWeeklyAttendanceTrendHtml(termTrend);
  assert.ok(termHtml.includes("School Presence Trend (Weekly)"));
  assert.ok(termHtml.includes("First Term (2026/2027)"));
  assert.ok(termHtml.includes("Wk 1"));

  // 5. Invalid custom range renders a safe warning + reset trigger
  const invalidTrend = buildWeeklyAttendanceTrend(sessions, records, {
    referenceDate: refDate,
    preset: "custom",
    startDate: "2026-12-15",
    endDate: "2026-12-01",
  });
  assert.equal(invalidTrend.invalidRange, true);
  const invalidHtml = renderWeeklyAttendanceTrendHtml(invalidTrend);
  assert.ok(invalidHtml.includes('data-weekly-reset="1"'));

  // 6. Verify DOM filter bar in portal.html & wiring in src/portal.js
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  for (const id of [
    "weeklyTrendFilterBar",
    "weeklyTrendPreset",
    "weeklyTrendStartDate",
    "weeklyTrendEndDate",
    "weeklyTrendPrevBtn",
    "weeklyTrendNextBtn",
    "weeklyTrendResetBtn",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `Missing #${id} in portal.html`);
  }
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(portalJs.includes("resolveWeeklyTrendDateRange"), "src/portal.js must wire resolveWeeklyTrendDateRange");
  assert.ok(portalJs.includes("ensureWeeklyTrendHistoricalData"), "src/portal.js must load historical term sessions on demand");
});

test("36. Weekly attendance trend chart includes smooth render animations and hover tooltips with exact percentage figures", async () => {
  const { buildWeeklyAttendanceTrend, renderWeeklyAttendanceTrendHtml } = await import("../src/dashboard-widgets.js");

  const refDate = new Date(2026, 11, 16);
  const sessions = [
    { id: "s1", attendance_date: "2026-12-15" },
    { id: "s2", attendance_date: "2026-12-16" },
  ];
  const records = [
    // Day 1: 11 present, 1 late, 1 absent => 12/13 = 92.3% presence (84.6% present, 7.7% late, 7.7% absent)
    ...Array.from({ length: 11 }, () => ({ session_id: "s1", status: "present" })),
    { session_id: "s1", status: "late" },
    { session_id: "s1", status: "absent" },
    // Day 2: 6 present, 0 late, 4 absent => 6/10 = 60.0% presence (below 90% target => -30.0%)
    ...Array.from({ length: 6 }, () => ({ session_id: "s2", status: "present" })),
    ...Array.from({ length: 4 }, () => ({ session_id: "s2", status: "absent" })),
  ];

  const trend = buildWeeklyAttendanceTrend(sessions, records, { referenceDate: refDate });
  const html = renderWeeklyAttendanceTrendHtml(trend);

  // Exact 1-decimal percentage figures in tooltip attributes
  assert.ok(html.includes('data-tip-value="92.3% presence"'), "Tooltip must show exact 1-decimal percentage (92.3%)");
  assert.ok(html.includes('data-tip-value="60.0% presence"'), "Tooltip must format whole numbers with exact .0% (60.0%)");
  assert.ok(html.includes('data-tip-badge="+2.3% vs 90% target"'), "Tooltip must include exact target variance badge");
  assert.ok(html.includes('data-tip-badge="-30.0% vs 90% target"'), "Tooltip must show negative target variance badge");
  assert.ok(html.includes("Present 11 (84.6%)"), "Tooltip meta must include exact present percentage");
  assert.ok(html.includes("Late 1 (7.7%)"), "Tooltip meta must include exact late percentage");
  assert.ok(html.includes("Absent 1 (7.7%)"), "Tooltip meta must include exact absent percentage");

  // Smooth chart render animation markup & hover highlight elements
  assert.ok(html.includes('class="sf-weekly-svg sf-anim-chart"'), "Weekly SVG must animate on render");
  assert.ok(html.includes('class="sf-wk-trend-line" pathLength="100"'), "Trajectory line must animate via pathLength=100");
  assert.ok(html.includes('class="sf-wk-dot"'), "Trajectory dots must use animated .sf-wk-dot class");
  assert.ok(html.includes("sf-wk-val-anim"), "Column percentage labels must animate in smoothly");
  assert.ok(html.includes("sf-wk-hover-band") && html.includes("sf-wk-guide"), "Hover band and vertical guide must be rendered");

  // CSS keyframes, tooltip tones, and reduced-motion safeguards
  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.ok(css.includes("@keyframes sfWeeklyLineDraw"), "CSS must define sfWeeklyLineDraw keyframe");
  assert.ok(css.includes("@keyframes sfWeeklyDotPop"), "CSS must define sfWeeklyDotPop keyframe");
  assert.ok(css.includes("@keyframes sfWeeklyLabelFade"), "CSS must define sfWeeklyLabelFade keyframe");
  assert.ok(css.includes(".sf-tip-value.sf-tip-red"), "CSS must style red tooltip values for low attendance");
  assert.ok(css.includes(".sf-chart-tooltip.is-visible"), "CSS must animate tooltip visibility smoothly");
});

test("37. Weekly attendance trend interactive popover cards display exact daily check-in counts and absent student lists", async () => {
  const {
    buildWeeklyAttendanceTrend,
    renderWeeklyAttendanceTrendHtml,
    renderWeeklyAttendancePopoverHtml,
  } = await import("../src/dashboard-widgets.js");

  const refDate = new Date(2026, 11, 16);
  const classes = [
    { id: "cls_1", name: "JSS 1A" },
    { id: "cls_2", name: "SS 2B" },
  ];
  const students = [
    { id: "st_1", full_name: "Adaeze Okafor", student_code: "SF-001", class_id: "cls_1" },
    { id: "st_2", full_name: "Bola <script>alert(1)</script> Adeyemi", student_code: "SF-002", class_id: "cls_1" },
    { id: "st_3", full_name: "Chidi Nwosu", student_code: "SF-003", class_id: "cls_2" },
    { id: "st_4", full_name: "Damilola Bello", student_code: "SF-004", class_id: "cls_2" },
  ];
  const sessions = [
    { id: "sess_15", attendance_date: "2026-12-15", class_id: "cls_1" },
    { id: "sess_16a", attendance_date: "2026-12-16", class_id: "cls_1" },
    { id: "sess_16b", attendance_date: "2026-12-16", class_id: "cls_2" },
  ];
  const records = [
    // Dec 15: all present (2/2 checked in, 0 absent)
    { session_id: "sess_15", student_id: "st_1", status: "present" },
    { session_id: "sess_15", student_id: "st_2", status: "present" },
    // Dec 16: 1 present + 1 late = 2 checked in, 2 absent (st_2 in JSS 1A, st_4 in SS 2B)
    { session_id: "sess_16a", student_id: "st_1", status: "present" },
    { session_id: "sess_16a", student_id: "st_2", status: "absent" },
    { session_id: "sess_16b", student_id: "st_3", status: "late" },
    { session_id: "sess_16b", student_id: "st_4", status: "absent" },
  ];

  const trend = buildWeeklyAttendanceTrend(sessions, records, {
    referenceDate: refDate,
    students,
    classes,
  });

  const dec15 = trend.days.find((d) => d.date === "2026-12-15");
  const dec16 = trend.days.find((d) => d.date === "2026-12-16");
  const dec14 = trend.days.find((d) => d.date === "2026-12-14");

  assert.equal(dec15.checkedIn, 2);
  assert.equal(dec15.absent, 0);
  assert.equal(dec15.absentStudents.length, 0);

  assert.equal(dec16.checkedIn, 2);
  assert.equal(dec16.present, 1);
  assert.equal(dec16.late, 1);
  assert.equal(dec16.absent, 2);
  assert.equal(dec16.absentStudents.length, 2);
  assert.equal(dec16.absentStudents[0].className, "JSS 1A");
  assert.equal(dec16.absentStudents[1].fullName, "Damilola Bello");
  assert.equal(dec16.absentStudents[1].className, "SS 2B");

  // 1. Popover card for day with absences renders exact check-in counts, escaped absent list & register action
  const popDec16 = renderWeeklyAttendancePopoverHtml(dec16, { benchmarkPct: 90, isPinned: true });
  assert.ok(popDec16.includes("50.0%"), "Popover must display exact presence percentage");
  assert.ok(popDec16.includes("Checked in") && popDec16.includes(">2<small>/4</small>"), "Popover must show exact checked-in count (2/4)");
  assert.ok(popDec16.includes("Damilola Bello") && popDec16.includes("SS 2B · SF-004"), "Popover must list absent students with class and code");
  assert.ok(!popDec16.includes("<script>"), "Popover must HTML-escape student names to prevent XSS");
  assert.ok(popDec16.includes('data-wk-open-date="2026-12-16"'), "Popover must link directly to that date's register");

  // 2. Popover card for 100% day displays calm 0-absence confirmation
  const popDec15 = renderWeeklyAttendancePopoverHtml(dec15, { benchmarkPct: 90 });
  assert.ok(popDec15.includes("0 absences"), "100% day popover must confirm zero absences");

  // 3. Popover card for unrecorded day displays clean empty state
  const popDec14 = renderWeeklyAttendancePopoverHtml(dec14, { benchmarkPct: 90 });
  assert.ok(popDec14.includes("Not recorded") && popDec14.includes('data-wk-open-date="2026-12-14"'));

  // 4. Chart SVG includes indexed hover dots, popover dialog host, and portal wiring
  const chartHtml = renderWeeklyAttendanceTrendHtml(trend);
  assert.ok(chartHtml.includes('class="sf-wk-popover hidden"'), "Weekly chart must include interactive popover dialog container");
  assert.ok(chartHtml.includes("sf-wk-dot-ring") && chartHtml.includes("data-wk-hit-idx="), "Chart must expose smooth hover dot rings and column hit indexes");

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(portalJs.includes("bindWeeklyAttendancePopovers"), "src/portal.js must bind interactive weekly attendance popovers");

  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.ok(css.includes(".sf-wk-popover.is-open") && css.includes(".sf-wk-pop-absent-list"), "CSS must style interactive popover cards and absent student lists");
});

// ---------------------------------------------------------------------------
// 38. Automated Absent-Student Parent Push Notifications (No SMS/Twilio)
// ---------------------------------------------------------------------------
test("38. Automated absent-student push alerts render templates, validate push URLs, omit SMS/Twilio, and wire portal/parent/SW/server", () => {
  // 1. Settings normalization (Push-only)
  const norm = normalizeAbsentAlertSettings({
    enabled: true,
    pushEnabled: false,
    triggerMode: "on_mark",
    messageTemplate: "Notice: {student} in {class} absent on {date} ({school})",
  });
  assert.equal(norm.enabled, true);
  assert.equal(norm.pushEnabled, false);
  assert.equal(norm.triggerMode, "on_mark");
  assert.equal("smsEnabled" in norm, false);

  const fallbackTrigger = normalizeAbsentAlertSettings({ triggerMode: "invalid" });
  assert.equal(fallbackTrigger.triggerMode, "on_submit");

  // 2. Template rendering
  const rendered = renderAbsentAlertMessage(norm.messageTemplate, {
    guardianName: "Mrs. Adeyemi",
    studentName: "Tunde Adeyemi",
    className: "JSS 2A",
    date: "2026-12-16",
    schoolName: "Greenfield Academy",
  });
  assert.equal(rendered, "Notice: Tunde Adeyemi in JSS 2A absent on 2026-12-16 (Greenfield Academy)");
  const serverRendered = renderAbsentMessage("", {
    guardianName: "Mr. Okafor",
    studentName: "Chidi Okafor",
    className: "SS 1",
    date: "2026-12-16",
    schoolName: "Unity College",
  });
  assert.ok(serverRendered.includes("Mr. Okafor") && serverRendered.includes("Chidi Okafor") && serverRendered.includes("ABSENT"));

  // 3. Dispatch summary text (Push-only)
  const summaryTxt = buildAbsentAlertDispatchSummary({
    pushDelivered: 3,
    pushSkippedNoAccount: 1,
  });
  assert.ok(summaryTxt.includes("3 push alerts delivered") && summaryTxt.includes("1 unlinked parent"));

  // 4. SSRF-safe push endpoint validation
  assert.equal(isSafePushEndpointUrl("https://fcm.googleapis.com/fcm/send/abc123"), true);
  assert.equal(isSafePushEndpointUrl("http://fcm.googleapis.com/fcm/send/abc"), false);
  assert.equal(isSafePushEndpointUrl("https://127.0.0.1/push"), false);
  assert.equal(isSafePushEndpointUrl("https://169.254.169.254/latest/meta-data"), false);
  assert.equal(isSafePushEndpointUrl("https://10.0.0.5/push"), false);
  assert.equal(isSafePushEndpointUrl("https://localhost/push"), false);

  // 5. Wiring checks across portal.html, portal.js, parent.js, sw.js, server.mjs, roadmap.js, vercel.json, and .env.example
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const parentJs = fs.readFileSync(path.resolve("src/parent.js"), "utf8");
  const swJs = fs.readFileSync(path.resolve("public/sw.js"), "utf8");
  const serverJs = fs.readFileSync(path.resolve("server.mjs"), "utf8");
  const roadmapJs = fs.readFileSync(path.resolve("api/roadmap.js"), "utf8");
  const vercelJson = fs.readFileSync(path.resolve("vercel.json"), "utf8");
  const envExample = fs.readFileSync(path.resolve(".env.example"), "utf8");
  const alertApiJs = fs.readFileSync(path.resolve("api/_lib/attendance-alerts.js"), "utf8");

  assert.ok(portalHtml.includes('id="attendanceAutoNotifyPanel"') && portalHtml.includes('id="attAutoNotifyToggle"'));
  assert.ok(!portalHtml.includes('id="attAutoNotifySms"') && portalHtml.includes('id="attAutoNotifyPush"'));
  assert.ok(portalHtml.includes('id="attAutoNotifyTrigger"') && portalHtml.includes('id="attAutoNotifySendNowBtn"'));
  assert.ok(portalJs.includes("maybeAutoDispatchAbsentAlerts") && portalJs.includes("/api/attendance/absent-alerts"));
  assert.ok(parentJs.includes("toggleParentPushAlerts") && parentJs.includes("showParentPushNotification"));
  assert.ok(swJs.includes('addEventListener("push"') && swJs.includes('addEventListener("notificationclick"'));
  assert.ok(serverJs.includes("/api/attendance/absent-alerts") && roadmapJs.includes("attendance-absent-alerts"));
  assert.ok(vercelJson.includes("/api/attendance/absent-alerts"));
  assert.ok(envExample.includes("VAPID_PUBLIC_KEY="));
  assert.ok(!/TWILIO|TERMII|AFRICASTALKING/i.test(envExample), ".env.example must not include SMS/Twilio keys");
  assert.ok(!/twilio|termii|africastalking|sendSmsViaConfiguredProvider/i.test(alertApiJs), "attendance-alerts API must not include SMS/Twilio code");
});

// ---------------------------------------------------------------------------
// 39. Camera-Based QR Code Scanner Modal for Instant Gate Check-Ins
// ---------------------------------------------------------------------------
test("39. Instant gate QR check-in engine resolves cutoffs, matches across classes, tracks stats, sanitizes CSV, and wires scanner modal", () => {
  // 1. Cutoff time normalization
  assert.equal(DEFAULT_GATE_LATE_CUTOFF, "08:00");
  assert.equal(normalizeGateCutoffTime("07:45"), "07:45");
  assert.equal(normalizeGateCutoffTime("23:59"), "23:59");
  assert.equal(normalizeGateCutoffTime("25:00"), "08:00");
  assert.equal(normalizeGateCutoffTime("invalid", "08:15"), "08:15");

  // 2. Auto vs manual arrival status resolution
  const earlyTime = new Date(2026, 11, 16, 7, 42, 0);
  const lateTime = new Date(2026, 11, 16, 8, 12, 0);
  const exactCutoff = new Date(2026, 11, 16, 8, 0, 0);

  const autoEarly = resolveGateCheckinStatus({ mode: "auto", lateCutoffTime: "08:00", now: earlyTime });
  assert.equal(autoEarly.status, "present");
  assert.equal(autoEarly.reason, "on_time");

  const autoLate = resolveGateCheckinStatus({ mode: "auto", lateCutoffTime: "08:00", now: lateTime });
  assert.equal(autoLate.status, "late");
  assert.equal(autoLate.reason, "after_cutoff");

  const autoExact = resolveGateCheckinStatus({ mode: "auto", lateCutoffTime: "08:00", now: exactCutoff });
  assert.equal(autoExact.status, "late");

  const manualPresent = resolveGateCheckinStatus({ mode: "present", lateCutoffTime: "08:00", now: lateTime });
  assert.equal(manualPresent.status, "present");
  assert.equal(manualPresent.reason, "manual_present");

  const manualLate = resolveGateCheckinStatus({ mode: "late", lateCutoffTime: "08:00", now: earlyTime });
  assert.equal(manualLate.status, "late");
  assert.equal(manualLate.reason, "manual_late");

  // 3. Cross-class gate matching vs single-class matching
  const s1 = { id: "11111111-1111-4111-8111-111111111111", full_name: "Ada Obi", student_code: "ADM-101", class_id: "cls-1" };
  const s2 = { id: "22222222-2222-4222-8222-222222222222", full_name: "Bola Musa", student_code: "ADM-202", class_id: "cls-2" };

  const gateMatch = matchStudentFromQr(`SF1:${s2.id}`, [s1], [s1, s2], { scope: "gate" });
  assert.equal(gateMatch.status, "matched");
  assert.equal(gateMatch.student.id, s2.id);

  const gateCodeMatch = matchStudentFromQr("ADM-202", [], [s1, s2], { scope: "gate" });
  assert.equal(gateCodeMatch.status, "matched");
  assert.equal(gateCodeMatch.student.full_name, "Bola Musa");

  const classMismatch = matchStudentFromQr(`SF1:${s2.id}`, [s1], [s1, s2], { scope: "class" });
  assert.equal(classMismatch.status, "wrong_class");

  const missingMatch = matchStudentFromQr("ADM-999", [s1], [s1, s2], { scope: "gate" });
  assert.equal(missingMatch.status, "not_found");

  // 4. Session stats (ignores undone scans and counts unique classes)
  const scans = [
    { id: "a", name: "Ada Obi", studentCode: "ADM-101", className: "JSS 1A", status: "present", tone: "present", time: "07:45", date: "2026-12-16", source: "camera", undone: false },
    { id: "b", name: "Bola Musa", studentCode: "ADM-202", className: "SS 2B", status: "late", tone: "late", time: "08:15", date: "2026-12-16", source: "camera", undone: false },
    { id: "c", name: "=CMD|'/C calc'!A0", studentCode: "ADM-303", className: "JSS 1A", status: "present", tone: "present", time: "07:50", date: "2026-12-16", source: "manual", undone: false },
    { id: "d", name: "Undone Student", studentCode: "ADM-404", className: "Primary 4", status: "late", tone: "late", time: "08:20", date: "2026-12-16", source: "camera", undone: true },
  ];
  const stats = computeGateSessionStats(scans);
  assert.equal(stats.total, 3);
  assert.equal(stats.presentCount, 2);
  assert.equal(stats.lateCount, 1);
  assert.equal(stats.uniqueClassesCount, 2);

  // 5. CSV export skips undone entries and neutralizes spreadsheet formula injection
  const csv = buildGateCheckinCsv(scans, { schoolName: "Greenfield Academy", date: "2026-12-16" });
  assert.ok(csv.startsWith("School,Date,Time,Student Name,Admission ID,Class,Status,Source\r\n"));
  assert.ok(csv.includes("Ada Obi") && csv.includes("Bola Musa"));
  assert.ok(!csv.includes("Undone Student"), "Undone gate scans must be excluded from exported CSV");
  assert.ok(csv.includes("'=CMD|'/C calc'!A0"), "Leading formula characters must be neutralized with a single quote");

  // 6. Modal UI, Portal logic, and CSS wiring checks
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const qrJs = fs.readFileSync(path.resolve("src/qr-attendance.js"), "utf8");
  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");

  assert.ok(portalHtml.includes('id="qrOverlayCanvas"') && portalHtml.includes('id="qrTorchBtn"'));
  assert.ok(portalHtml.includes('id="qrGateCutoffInput"') && portalHtml.includes('id="qrExportGateCsvBtn"'));
  assert.ok(portalHtml.includes('data-qr-scope="gate"') && portalHtml.includes('data-qr-status="auto"'));
  assert.ok(portalHtml.includes('id="qrGateTotalCount"') && portalHtml.includes('id="qrGateLateCount"'));
  assert.ok(portalJs.includes("saveGateAttendanceMark") && portalJs.includes("undoGateScan"));
  assert.ok(portalJs.includes('data-open-action="gate_qr"') && portalJs.includes("overlayCanvasEl"));
  assert.ok(qrJs.includes("BarcodeDetector") && qrJs.includes("toggleTorch"));
  assert.ok(css.includes(".sf-qr-overlay-canvas") && css.includes(".sf-qr-metrics-strip"));
});

// ---------------------------------------------------------------------------
// 40. Weekly Attendance Trend Class/Grade Filter Dropdown
// ---------------------------------------------------------------------------
test("40. Weekly attendance trend class filter scopes rates, prior-period delta, absent lists, empty state, and portal dropdown wiring", () => {
  const refDate = new Date(2026, 11, 16); // 2026-12-16
  const classesList = [
    { id: "cls-jss1", name: "JSS 1A" },
    { id: "cls-ss2", name: "SS 2B" },
    { id: "cls-p4", name: "Primary 4" },
  ];
  const studentsList = [
    { id: "st-1", full_name: "Ada Obi", student_code: "ADM-01", class_id: "cls-jss1" },
    { id: "st-2", full_name: "Chinedu Eze", student_code: "ADM-02", class_id: "cls-jss1" },
    { id: "st-3", full_name: "Bola Musa", student_code: "ADM-03", class_id: "cls-ss2" },
    { id: "st-4", full_name: "Kemi Ade", student_code: "ADM-04", class_id: "cls-ss2" },
  ];
  const sessionsList = [
    // Current 7-day window (2026-12-10 .. 2026-12-16)
    { id: "sess-jss1-cur", attendance_date: "2026-12-16", class_id: "cls-jss1", classes: { name: "JSS 1A" } },
    { id: "sess-ss2-cur", attendance_date: "2026-12-16", class_id: "cls-ss2", classes: { name: "SS 2B" } },
    // Prior 7-day window (2026-12-03 .. 2026-12-09)
    { id: "sess-jss1-prev", attendance_date: "2026-12-09", class_id: "cls-jss1", classes: { name: "JSS 1A" } },
    { id: "sess-ss2-prev", attendance_date: "2026-12-09", class_id: "cls-ss2", classes: { name: "SS 2B" } },
  ];
  const recordsList = [
    // JSS 1A current: 100% (2/2 present)
    { session_id: "sess-jss1-cur", student_id: "st-1", status: "present" },
    { session_id: "sess-jss1-cur", student_id: "st-2", status: "present" },
    // SS 2B current: 50% (1 present, 1 absent: Kemi Ade)
    { session_id: "sess-ss2-cur", student_id: "st-3", status: "present" },
    { session_id: "sess-ss2-cur", student_id: "st-4", status: "absent" },
    // JSS 1A prior: 50% (1 present, 1 absent) -> +50% delta for JSS 1A
    { session_id: "sess-jss1-prev", student_id: "st-1", status: "present" },
    { session_id: "sess-jss1-prev", student_id: "st-2", status: "absent" },
    // SS 2B prior: 100% (2/2 present) -> -50% delta for SS 2B
    { session_id: "sess-ss2-prev", student_id: "st-3", status: "present" },
    { session_id: "sess-ss2-prev", student_id: "st-4", status: "present" },
  ];

  // 1. School-wide (unfiltered): 3/4 = 75% current, 3/4 = 75% prior -> 0% delta
  const allTrend = buildWeeklyAttendanceTrend(sessionsList, recordsList, {
    referenceDate: refDate,
    students: studentsList,
    classes: classesList,
  });
  assert.equal(allTrend.classId, "");
  assert.equal(allTrend.avgRate, 75);
  assert.equal(allTrend.deltaPct, 0);

  // 2. Filtered to JSS 1A: 100% current, 50% prior -> +50% delta, 0 absent students
  const jssTrend = buildWeeklyAttendanceTrend(sessionsList, recordsList, {
    referenceDate: refDate,
    classId: "cls-jss1",
    students: studentsList,
    classes: classesList,
  });
  assert.equal(jssTrend.classId, "cls-jss1");
  assert.equal(jssTrend.className, "JSS 1A");
  assert.equal(jssTrend.avgRate, 100);
  assert.equal(jssTrend.prevAvgRate, 50);
  assert.equal(jssTrend.deltaPct, 50);
  const jssDec16 = jssTrend.days.find((d) => d.date === "2026-12-16");
  assert.equal(jssDec16.absent, 0);
  assert.equal(jssDec16.absentStudents.length, 0);

  // 3. Filtered to SS 2B: 50% current, 100% prior -> -50% delta, only Kemi Ade absent
  const ssTrend = buildWeeklyAttendanceTrend(sessionsList, recordsList, {
    referenceDate: refDate,
    classId: "cls-ss2",
    students: studentsList,
    classes: classesList,
  });
  assert.equal(ssTrend.className, "SS 2B");
  assert.equal(ssTrend.avgRate, 50);
  assert.equal(ssTrend.deltaPct, -50);
  const ssDec16 = ssTrend.days.find((d) => d.date === "2026-12-16");
  assert.equal(ssDec16.absentStudents.length, 1);
  assert.equal(ssDec16.absentStudents[0].fullName, "Kemi Ade");

  const ssHtml = renderWeeklyAttendanceTrendHtml(ssTrend);
  assert.ok(ssHtml.includes("SS 2B Presence"), "Filtered chart title must include the selected class name");
  const popHtml = renderWeeklyAttendancePopoverHtml(ssDec16, { className: ssTrend.className });
  assert.ok(popHtml.includes("sf-wk-pop-class-tag") && popHtml.includes("SS 2B") && popHtml.includes("Kemi Ade"));

  // 4. Filtered to Primary 4 (no sessions recorded) shows class-aware empty state with reset to all classes
  const emptyClassTrend = buildWeeklyAttendanceTrend(sessionsList, recordsList, {
    referenceDate: refDate,
    classId: "cls-p4",
    students: studentsList,
    classes: classesList,
  });
  assert.equal(emptyClassTrend.recordedDays, 0);
  const emptyHtml = renderWeeklyAttendanceTrendHtml(emptyClassTrend);
  assert.ok(emptyHtml.includes("Primary 4") && emptyHtml.includes('data-weekly-clear-class="1"'));

  // 5. Portal HTML, JS, and CSS wiring checks
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.ok(portalHtml.includes('id="weeklyTrendClassFilter"') && portalHtml.includes("All classes"));
  assert.ok(portalJs.includes("syncWeeklyTrendClassFilterOptions") && portalJs.includes("overviewState.weeklyClassId"));
  assert.ok(css.includes(".sf-weekly-class-select") && css.includes(".sf-wk-pop-class-tag"));
});

// ---------------------------------------------------------------------------
// 41. Unified Student ID Card with Automatically Embedded Scannable Gate QR Code
// ---------------------------------------------------------------------------
test("41. Unified Student ID Card embeds scannable Gate QR code across HTML, print CSS, jsPDF export, and portal UI", () => {
  const stu = {
    id: "7a8b9c0d-1111-4222-8333-444455556666",
    full_name: "Amina Bello",
    student_code: "SF/2026/042",
    class_id: "cls-jss1",
    class_name: "JSS 1A",
    active: true,
    admission_status: "admitted",
  };

  // 1. Canonical Gate QR payload round-trips with matchStudentFromQr
  const payload = resolveStudentQrPayload(stu);
  assert.equal(payload, "SF1:7a8b9c0d-1111-4222-8333-444455556666");
  const matched = matchStudentFromQr(payload, [stu], [stu], { scope: "gate" });
  assert.equal(matched.status, "matched");
  assert.equal(matched.student?.id, stu.id, "Gate QR scanner must instantly match the QR code embedded on the Student ID Card");

  // Fallback when student.id is absent uses sanitized admission barcode value
  assert.equal(resolveStudentQrPayload({ student_code: "SF/2026/099" }), "SF/2026/099");

  // 2. Synchronous vector SVG QR generator produces crisp high-contrast SVG
  const qrSvg = buildQrCodeSvg(payload, { ariaLabel: "Gate QR for Amina Bello" });
  assert.ok(qrSvg.startsWith("<svg ") && qrSvg.includes('class="sf-id-qr-svg"'), "QR output must be an inline SVG");
  assert.ok(qrSvg.includes('shape-rendering="crispEdges"'), "QR SVG must render crisp module edges");
  assert.ok(qrSvg.includes(`data-qr-payload="${payload}"`), "QR SVG must embed canonical SF1 payload");
  assert.ok(qrSvg.includes('<path d="M'), "QR SVG must contain vector dark module path");

  // 3. Student ID Card HTML automatically embeds Gate QR code AND Code 128 barcode in both orientations
  const landscapeHtml = buildStudentIdCardHtml(stu, {
    schoolName: "Greenfield Academy",
    orientation: "landscape",
    academicSession: "2026/2027",
    includeBack: true,
  });
  assert.ok(landscapeHtml.includes("sf-id-qr-panel"), "Landscape ID card must include Gate QR panel");
  assert.ok(landscapeHtml.includes("GATE QR"), "Landscape ID card must include GATE QR caption");
  assert.ok(landscapeHtml.includes(`data-qr-payload="${payload}"`), "Landscape ID card must embed student's SF1 Gate QR payload");
  assert.ok(landscapeHtml.includes("sf-id-barcode-svg"), "Landscape ID card must retain Code 128 barcode");

  const portraitHtml = buildStudentIdCardHtml(stu, {
    schoolName: "Greenfield Academy",
    orientation: "portrait",
    academicSession: "2026/2027",
    includeBack: false,
  });
  assert.ok(portraitHtml.includes("sf-id-card--portrait") && portraitHtml.includes("sf-id-qr-panel"), "Portrait ID card must embed Gate QR panel");
  assert.ok(portraitHtml.includes(`data-qr-payload="${payload}"`), "Portrait ID card must embed student's SF1 Gate QR payload");

  // 4. Print CSS and PDF module support embedded QR codes
  const landscapeCss = getStudentIdCardPrintCss({ orientation: "landscape" });
  const portraitCss = getStudentIdCardPrintCss({ orientation: "portrait" });
  assert.ok(landscapeCss.includes(".sf-id-qr-panel") && landscapeCss.includes(".sf-id-qr-svg"));
  assert.ok(portraitCss.includes(".sf-id-qr-panel") && portraitCss.includes("grid-template-columns: repeat(2"));

  const pdfJs = fs.readFileSync(path.resolve("src/student-id-card-pdf.js"), "utf8");
  assert.ok(
    pdfJs.includes('import QRCode from "qrcode"') &&
      pdfJs.includes("drawVectorQrCode") &&
      pdfJs.includes("resolveStudentQrPayload"),
    "student-id-card-pdf.js must draw crisp vector Gate QR codes directly onto exported Student ID Card PDFs"
  );

  // 5. Portal UI is unified: no separate QR badge modal; all print/download paths use Student ID Card flow
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(!portalHtml.includes('id="qrBadgesBackdrop"'), "portal.html must not contain redundant #qrBadgesBackdrop");
  assert.ok(!portalHtml.includes('id="openRosterQrBadgesBtn"'), "portal.html must not contain duplicate #openRosterQrBadgesBtn");
  assert.ok(!portalHtml.includes('id="openProfileQrBadgeBtn"'), "portal.html must not contain duplicate #openProfileQrBadgeBtn");
  assert.ok(!portalJs.includes("./qr-badge-pdf.js"), "portal.js must not import separate qr-badge-pdf.js flow");
  assert.ok(portalJs.includes("openAttendanceIdCardsModal") && portalJs.includes("downloadRosterIdCardsPdfDirect"));
});






test("staff population requires the complete secure aggregate and never estimates from a restricted directory", () => {
  const membershipPopulation = normalizeStaffPopulation(
    { total_staff: 8, total_teachers: 5 },
  );
  assert.deepEqual(membershipPopulation, {
    totalStaff: 8,
    totalTeachers: 5,
    source: "school_memberships",
  });
  assert.equal(calculateTeacherSharePercentage(membershipPopulation), 63);

  // A restricted directory may expose only the signed-in teacher, not the whole school.
  // It must never be used to invent a school-wide population or a false 100% share.
  assert.equal(
    normalizeStaffPopulation(
      { total_staff: "invalid", total_teachers: 3 },
      [{ id: "teacher-1", role: "teacher" }]
    ),
    null
  );
  assert.equal(calculateTeacherSharePercentage(null), null);
  assert.equal(calculateTeacherSharePercentage({ totalStaff: 0, totalTeachers: 0 }), 0);
  assert.equal(calculateTeacherSharePercentage({ totalStaff: 2, totalTeachers: 4 }), null);
});


test("guardian population counts unique contacts and linked accounts across siblings", () => {
  const guardians = [
    { id: "a", student_id: "child-1", guardian_user_id: "parent-1", guardian_email: "parent@example.com" },
    { id: "b", student_id: "child-2", guardian_user_id: "parent-1", guardian_email: "parent@example.com" },
    { id: "c", student_id: "child-1", guardian_email: "other@example.com" },
    { id: "d", student_id: "child-2", guardian_email: "other@example.com" },
    { id: "e", student_id: "child-1", guardian_name: "Auntie", guardian_phone: "+234 800 111 2222" },
    { id: "f", student_id: "child-2", guardian_name: "Auntie", guardian_phone: "+234 800 111 2222" },
    { id: "g", student_id: "child-1", guardian_name: "Unlisted contact" },
  ];
  assert.equal(countUniqueGuardianContacts(guardians), 4);
  assert.equal(countUniqueLinkedGuardianAccounts(guardians), 1);
});



test("student activation resolves the optional signed-in user before password validation", () => {
  const source = fs.readFileSync(
    path.resolve("supabase/functions/student-activate/index.ts"),
    "utf8"
  );
  const userDeclaration = source.indexOf("let currentUserId: string | null = null;");
  const passwordValidation = source.indexOf("(!currentUserId && password.length < 8)");
  assert.ok(userDeclaration >= 0, "Activation handler must declare the optional current user");
  assert.ok(passwordValidation >= 0, "Activation handler must validate password requirements");
  assert.ok(
    userDeclaration < passwordValidation,
    "currentUserId must be initialized before password validation reads it"
  );
});


test("staff population migration preserves all staff roles and invoker-only public wrapper", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221214559_schoolflow_staff_population_rpc.sql"),
    "utf8"
  );
  assert.match(migration, /SECURITY INVOKER/i);
  assert.match(migration, /SELECT private\.schoolflow_get_staff_population\(\)/i);
  assert.match(migration, /'finance'/i);
  assert.match(migration, /'staff'/i);
  assert.match(migration, /DROP INDEX IF EXISTS public\.idx_school_memberships_active_staff_population/i);
  assert.doesNotMatch(migration, /SECURITY DEFINER/i);
});


test("multi-school admission and student lookup migration scopes access to the active school", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221214606_harden_multischool_admission_and_student_lookup.sql"),
    "utf8"
  );
  assert.match(migration, /public\.schoolflow_my_school_id\(\)/i);
  assert.match(migration, /private\.schoolflow_has_school_role/i);
  assert.match(migration, /s\.school_id = v_school_id/i);
  assert.match(migration, /p\.school_id = v_school_id/i);
  assert.match(migration, /schoolflow_current_user_subscription_access_allowed/i);
  assert.match(migration, /p\.role = 'admin'/i);
});


test("guardian-assisted activation ignores a non-student session on the shared browser", () => {
  const source = fs.readFileSync(
    path.resolve("supabase/functions/student-activate/index.ts"),
    "utf8"
  );
  assert.match(source, /A parent or staff member may be helping on the same browser/);
  assert.match(source, /currentUserId = null/);
  assert.match(source, /else if \(claim\.existing_user_id\)/);
  assert.match(source, /Student activation is temporarily unavailable/);
});


test("students can securely submit written homework and teachers can review the answer", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221215033_student_homework_text_submissions.sql"),
    "utf8"
  );
  const studentJs = fs.readFileSync(path.resolve("src/student.js"), "utf8");
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");

  assert.match(migration, /submission_text text/i);
  assert.match(migration, /students_submit_own_homework/i);
  assert.match(migration, /students_update_own_unmarked_homework/i);
  assert.match(migration, /schoolflow_student_linked_to_student/i);
  assert.match(migration, /REVOKE ALL ON TABLE public\.homework_submissions FROM anon/i);
  assert.match(studentJs, /data-homework-submit/);
  assert.match(studentJs, /from\("homework_submissions"\)\.insert/);
  assert.match(studentJs, /from\("homework_submissions"\)\.update/);
  assert.match(portalJs, /View written answer/);
  assert.match(portalJs, /cur\?\.teacher_note/);
});


test("teacher homework status updates include class scope, support bulk entries, and preserve grades", () => {
  const api = fs.readFileSync(path.resolve("api/_lib/academics-board.js"), "utf8");
  const portal = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const start = api.indexOf('if (action === "save_homework_submission" || action === "bulk_homework_submissions")');
  const end = api.indexOf('return sendJson(res, 400, { error: "Unsupported academics board action." });', start);
  const block = api.slice(start, end);

  assert.ok(block.includes("Array.isArray(body?.studentIds)"), "Bulk status updates must accept the portal's studentIds payload");
  assert.ok(block.includes("&class_id=eq."), "The homework assignment must belong to the authorised class");
  assert.ok(block.includes("&school_id=eq."), "The homework assignment must belong to the actor's school");
  assert.ok(block.includes('Object.prototype.hasOwnProperty.call(entry || {}, "score")'), "Status-only updates must not overwrite scores");
  assert.ok(block.includes('Object.prototype.hasOwnProperty.call(entry || {}, "teacherNote")'), "Status-only updates must not overwrite teacher feedback");
  assert.ok(!block.includes("id: crypto.randomUUID()"), "Upserts must preserve the existing submission ID");
  assert.ok(portal.includes("classId:hw.class_id"), "Teacher status changes must include the homework class ID");
  assert.ok(portal.includes("entries:classStudents.map(s=>({studentId:s.id,status:'submitted'}))"), "Bulk submission requests must send entries in the API's expected shape");
});


test("students may update their own ungraded homework after teacher status-only changes", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221215213_allow_student_homework_submission_after_status_marking.sql"),
    "utf8"
  );
  const updateStart = migration.indexOf("CREATE POLICY students_update_own_unmarked_homework");
  assert.ok(updateStart >= 0);
  const updatePolicy = migration.slice(updateStart);
  assert.ok(!updatePolicy.includes("marked_by IS NULL"), "Teacher status marking alone must not lock an ungraded answer");
  assert.ok(updatePolicy.includes("score IS NULL") && updatePolicy.includes("teacher_note IS NULL"));
});


test("teacher academics reads are limited to assigned classes", () => {
  const api = fs.readFileSync(path.resolve("api/_lib/academics-board.js"), "utf8");
  const getStart = api.indexOf('if (req.method === "GET")');
  const postStart = api.indexOf("const action =", getStart);
  const getBlock = api.slice(getStart, postStart > getStart ? postStart : api.length);

  assert.ok(getBlock.includes("assertClassAccess(classId)"), "A requested class must be authorised");
  assert.ok(getBlock.includes("teacherClassIds"), "Teacher class access must be derived server-side");
  assert.ok(getBlock.includes("class_id=in.("), "Teacher queries must be filtered to assigned classes");
  assert.ok(getBlock.includes("teacherClassIds.includes(item.class_id)"), "Fallback data must use the same class boundary");
  assert.ok(getBlock.includes("hwIds.has(s.homework_id)"), "Teacher submissions must be limited to homework returned for their assigned classes");
});


test("sensitive SECURITY DEFINER functions use an empty search path", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221215630_harden_security_definer_search_paths.sql"),
    "utf8"
  );
  assert.match(migration, /schoolflow_create_invite\(text, text\)[\s\S]*SET search_path = ''/i);
  assert.match(migration, /schoolflow_staff_can_access_attendance\(uuid, uuid\)[\s\S]*SET search_path = ''/i);
  assert.match(migration, /schoolflow_staff_can_access_session\(uuid, uuid\)[\s\S]*SET search_path = ''/i);
});


test("all public and private SECURITY DEFINER functions are pinned to an empty search path", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221215934_empty_search_path_for_all_definer_functions.sql"),
    "utf8"
  );
  assert.ok(migration.includes("n.nspname IN ('public', 'private')"));
  assert.ok(migration.includes("AND p.prosecdef"));
  assert.ok(migration.includes("ALTER FUNCTION %s SET search_path = %L"));
  assert.ok(migration.includes("function_row.signature"));
});


test("finance permissions support multi-school staff memberships without legacy profile foreign keys", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221220231_finance_permissions_support_school_memberships.sql"),
    "utf8"
  );
  const portal = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(migration.includes("REFERENCES auth.users(id) ON DELETE CASCADE"));
  assert.ok(migration.includes("REFERENCES auth.users(id) ON DELETE SET NULL"));
  assert.ok(migration.includes("sm.role_key IN ('admin','head_teacher','teacher','finance','staff')"));
  assert.ok(migration.includes("private.schoolflow_is_finance_owner(school_id)"));
  assert.ok(portal.includes("Choose staff member"));
  assert.ok(portal.includes("['admin','head_teacher'].includes(s.role)"));
});


test("finance fee viewers receive read-only access to fee records", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221220705_finance_staff_can_read_fee_records.sql"),
    "utf8"
  );
  assert.ok(migration.includes("FOR SELECT"));
  assert.ok(migration.includes("finance.fees.view"));
  assert.ok(migration.includes("finance.fees.record"));
  assert.ok(!migration.includes("FOR ALL"));
});


test("parent recipients resolve membership-only school administrators and enforce guardian school integrity", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221221122_parent_message_recipients_membership_access.sql"),
    "utf8"
  );
  assert.match(migration, /FOREIGN KEY \(school_id, student_id\)/i);
  assert.match(migration, /REFERENCES public\.students \(school_id, id\)/i);
  assert.match(migration, /JOIN public\.school_memberships sm/i);
  assert.match(migration, /LEFT JOIN public\.profiles p ON p\.id = sm\.user_id/i);
  assert.match(migration, /JOIN public\.organization_memberships om/i);
  assert.match(migration, /(?:g\.school_id = st\.school_id|st\.school_id = g\.school_id)/i);
  assert.match(migration, /SECURITY DEFINER/i);
  assert.match(migration, /SET search_path = ''/i);
});


test("fee discount persistence uses a hardened private RPC and school-scoped read access", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221221448_fee_discounts_audited_rpc.sql"),
    "utf8"
  );
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.school_fee_discounts/i);
  assert.match(migration, /CREATE OR REPLACE FUNCTION private\.schoolflow_apply_fee_discount_impl/i);
  assert.match(migration, /SECURITY DEFINER\s+SET search_path = ''/i);
  assert.doesNotMatch(migration, /SET search_path = 'public'/i);
  assert.match(migration, /private\.schoolflow_has_school_role/i);
  assert.match(migration, /public\.school_finance_permissions/i);
  assert.match(migration, /public\.schoolflow_parent_linked_student/i);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.schoolflow_apply_fee_discount/i);
  assert.match(migration, /SECURITY INVOKER/i);
});


test("custom admission number storage is durable, atomic, school-scoped, and protected from identity probing", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221221942_custom_admission_number_config_secure.sql"),
    "utf8"
  );
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.school_admission_number_configs/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.school_admission_number_sequences/i);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.school_admission_number_allocations/i);
  assert.match(migration, /pg_advisory_xact_lock/i);
  assert.match(migration, /private\.schoolflow_can_manage_admission_config_impl/i);
  assert.match(migration, /p_user_id = \(SELECT auth\.uid\(\)\)/i);
  assert.match(migration, /SECURITY DEFINER\s+SET search_path = ''/i);
  assert.match(migration, /schoolflow_register_student_with_admission_number/i);
  assert.match(migration, /c\.archived_at IS NULL/i);
});


test("admission-number APIs fail closed on Vercel when atomic database RPCs are missing", async () => {
  const previousVercelEnv = process.env.VERCEL_ENV;
  const previousVercel = process.env.VERCEL;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.VERCEL_ENV = "preview";
  process.env.VERCEL = "1";
  process.env.NODE_ENV = "test";

  try {
    await withMockFetch(
      createAuthMockFetch({ userId: "u-admission-guard", schoolId: "s-admission-guard", role: "admin" }),
      async () => {
        const getRes = makeRes();
        await handleAdmissionNumberConfigRequest(
          makeReq({ method: "GET", url: "/api/settings/admission-numbers", token: "token-admin-admission-guard-123456789" }),
          getRes
        );
        assert.equal(getRes.out.statusCode, 503);
        assert.equal(getRes.out.json.code, "ADMISSION_NUMBER_STORAGE_UNAVAILABLE");

        const putRes = makeRes();
        await handleAdmissionNumberConfigRequest(
          makeReq({
            method: "PUT",
            url: "/api/settings/admission-numbers",
            token: "token-admin-admission-guard-123456789",
            body: { prefix: "SF", includeYear: true, yearFormat: "YYYY", startingNumber: 1, numberLength: 3, separator: "/", resetPolicy: "academic_year", academicYear: "2026/2027" },
          }),
          putRes
        );
        assert.equal(putRes.out.statusCode, 503);
        assert.equal(putRes.out.json.code, "ADMISSION_NUMBER_STORAGE_UNAVAILABLE");

        const registerRes = makeRes();
        await handleRegisterStudentRequest(
          makeReq({
            method: "POST",
            url: "/api/admissions/register-student",
            token: "token-admin-admission-guard-123456789",
            body: { classId: "44444444-4444-4444-8444-444444444444", fullName: "Test Student" },
          }),
          registerRes
        );
        assert.equal(registerRes.out.statusCode, 503);
        assert.equal(registerRes.out.json.code, "ADMISSION_NUMBER_STORAGE_UNAVAILABLE");
      }
    );
  } finally {
    if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousVercelEnv;
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});


test("fee discount APIs fail closed on Vercel when persistent discount storage is unavailable", async () => {
  const previousVercelEnv = process.env.VERCEL_ENV;
  const previousVercel = process.env.VERCEL;
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.VERCEL_ENV = "preview";
  process.env.VERCEL = "1";
  process.env.NODE_ENV = "test";

  try {
    await withMockFetch(
      createAuthMockFetch({ userId: "u-discount-guard", schoolId: "s-discount-guard", role: "admin" }),
      async () => {
        const getRes = makeRes();
        await handleFinanceDiscountsRequest(
          makeReq({ method: "GET", url: "/api/finance/discounts", token: "token-admin-discount-guard-123456789" }),
          getRes
        );
        assert.equal(getRes.out.statusCode, 503);
        assert.equal(getRes.out.json.code, "DISCOUNT_STORAGE_UNAVAILABLE");

        const postRes = makeRes();
        await handleFinanceDiscountsRequest(
          makeReq({
            method: "POST",
            url: "/api/finance/discounts",
            token: "token-admin-discount-guard-123456789",
            body: {
              feeRecordId: "44444444-4444-4444-8444-444444444444",
              discountType: "scholarship",
              calcMode: "fixed",
              discountValue: 10000,
              reason: "Approved scholarship support",
            },
          }),
          postRes
        );
        assert.equal(postRes.out.statusCode, 503);
        assert.equal(postRes.out.json.code, "DISCOUNT_STORAGE_UNAVAILABLE");
      }
    );
  } finally {
    if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousVercelEnv;
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
});


test("full fee waivers may reduce a fee record balance to zero", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221222706_allow_full_fee_waivers.sql"),
    "utf8"
  );
  assert.match(migration, /DROP CONSTRAINT IF EXISTS school_fee_records_amount_due_check/i);
  assert.match(migration, /CHECK \(amount_due >= 0\)/i);
  assert.match(migration, /VALIDATE CONSTRAINT school_fee_records_amount_due_nonnegative_check/i);
});


test("admission-number RPCs keep public invoker wrappers and private definer implementations", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261221223251_admission_rpc_private_impl_wrappers.sql"),
    "utf8"
  );
  assert.match(migration, /ALTER FUNCTION public\.schoolflow_get_admission_number_config\(text\) SET SCHEMA private/i);
  assert.match(migration, /ALTER FUNCTION public\.schoolflow_save_admission_number_config/i);
  assert.match(migration, /ALTER FUNCTION public\.schoolflow_register_student_with_admission_number/i);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.schoolflow_get_admission_number_config[\s\S]*?SECURITY INVOKER/i);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.schoolflow_save_admission_number_config[\s\S]*?SECURITY INVOKER/i);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.schoolflow_register_student_with_admission_number[\s\S]*?SECURITY INVOKER/i);
});


test("individual and class report cards require complete marks for every admitted student and assigned subject", () => {
  const portal = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(portal.includes("async function assertClassResultCompleteness(classId,year,term)"));
  assert.ok(portal.includes("db.rpc('schoolflow_validate_class_result_completeness'"));
  const individualStart = portal.indexOf("$('generateCard').addEventListener");
  const batchStart = portal.indexOf("$('printAllClassCardsBtn')?.addEventListener");
  assert.ok(individualStart >= 0 && batchStart > individualStart);
  const individualBlock = portal.slice(individualStart, batchStart);
  const batchBlock = portal.slice(batchStart, portal.indexOf("/* --- End-of-Year Class Promotion", batchStart));
  assert.ok(individualBlock.includes("assertClassResultCompleteness(s.class_id,year,term)"));
  assert.ok(batchBlock.includes("assertClassResultCompleteness(classId,year,term)"));
});;


test("result completion alerts are loaded and rendered for the selected class and term", () => {
  const portal = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const html = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portal.includes("async function loadResultCompletionAlerts(classId,year,term,{skipValidation=false}={})"));
  assert.ok(portal.includes("from('class_result_completion_alerts')"));
  assert.ok(portal.includes("await loadResultCompletionAlerts(classId,year,term)"));
  assert.ok(html.includes('id="resultCompletionAlerts"'));
});


test("report-card generation locks complete class batches and leadership can reopen them with a reason", () => {
  const portal = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const html = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portal.includes("db.rpc('schoolflow_lock_class_result_batch'"));
  assert.ok(portal.includes("db.rpc('schoolflow_reopen_class_result_batch'"));
  assert.ok(portal.includes("minLength:10"));
  assert.ok(portal.includes("async function loadResultBatchStatus(classId,year,term)"));
  assert.ok(html.includes('id="resultBatchStatus"'));
  assert.ok(html.includes('id="reopenResultBatchBtn"'));
});


test("attendance and guardian RLS policy helpers are private-only SECURITY DEFINER functions", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261222073904_move_rls_helpers_to_private_schema.sql"),
    "utf8"
  );
  for (const name of [
    "private.schoolflow_staff_can_access_attendance",
    "private.schoolflow_staff_can_access_session",
    "private.schoolflow_student_in_school"
  ]) {
    assert.ok(migration.includes("CREATE OR REPLACE FUNCTION " + name));
    assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION " + name));
  }
  assert.ok(migration.includes("REVOKE EXECUTE ON FUNCTION public.schoolflow_staff_can_access_attendance"));
  assert.ok(migration.includes("REVOKE EXECUTE ON FUNCTION public.schoolflow_staff_can_access_session"));
  assert.ok(migration.includes("REVOKE EXECUTE ON FUNCTION public.schoolflow_student_in_school"));
});


test("atomic fee-record RPC is restored with a pinned search path and subscription guard", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261222074739_harden_atomic_fee_record_rpc.sql"),
    "utf8"
  );
  assert.ok(migration.includes("CREATE OR REPLACE FUNCTION public.schoolflow_save_fee_record"));
  assert.ok(migration.includes("SET search_path TO ''"));
  assert.ok(migration.includes("private.schoolflow_current_user_subscription_access_allowed(v_school_id)"));
  assert.ok(migration.includes("ON CONFLICT (student_id, academic_year, term) DO NOTHING"));
  assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION public.schoolflow_save_fee_record"));
});


test("class archiving preserves history and disables direct hard-delete paths", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261222075105_reconcile_reversible_class_archiving.sql"),
    "utf8"
  );
  assert.ok(migration.includes("public.schoolflow_set_class_archived"));
  assert.ok(migration.includes("private.schoolflow_subscription_access_allowed(v_school_id)"));
  assert.ok(migration.includes("revoke delete on table public.classes"));
  assert.ok(migration.includes("schoolflow_delete_class"));
  assert.ok(migration.includes("schoolflow_dedupe_school_classes"));
});


test("results page refreshes lock status and teacher alerts whenever class results load", () => {
  const portal = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const loadStart = portal.indexOf("async function loadResults()");
  const loadEnd = portal.indexOf("function gradeFromPercent", loadStart);
  const loadBlock = portal.slice(loadStart, loadEnd);
  assert.ok(loadBlock.includes("await loadResultCompletionAlerts(classId,year,term)"));
  assert.ok(loadBlock.includes("await loadResultBatchStatus(classId,year,term)"));
});


test("staff profile photos use private storage and owner-scoped access policies", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261222143947_staff_profile_photo_storage.sql"),
    "utf8"
  );
  assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS public.staff_profile_photos"));
  assert.ok(migration.includes("VALUES ('staff-profile-photos', 'staff-profile-photos', false"));
  assert.ok(migration.includes("(storage.foldername(name))[1] = (SELECT auth.uid())::text"));
  assert.ok(migration.includes("private.schoolflow_announcement_has_role"));
  assert.ok(migration.includes("private.schoolflow_current_user_subscription_access_allowed"));
  assert.ok(migration.includes("GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_profile_photos TO authenticated"));
});

test("staff profile photo uploads use the private bucket and update the signed-in user's workspace avatar", () => {
  const portal = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(portal.includes("db.storage.from('staff-profile-photos')"));
  assert.ok(portal.includes("upsert:true"));
  assert.ok(portal.includes("eq('user_id',user.id)"));
  assert.ok(portal.includes("createSignedUrl(data.object_path,3600)"));
});


test("public admissions handlers are exposed through Vercel API routes", () => {
  const schoolRoute = fs.readFileSync(
    path.resolve("api/admissions/public-school.js"),
    "utf8"
  );
  const applyRoute = fs.readFileSync(
    path.resolve("api/admissions/public-apply.js"),
    "utf8"
  );
  assert.ok(schoolRoute.includes("handlePublicSchoolInfoRequest"));
  assert.ok(applyRoute.includes("handlePublicApplyRequest"));
});


test("AI and config API routes are consolidated without changing their public paths", () => {
  const aiRoute = fs.readFileSync(path.resolve("api/ai/[action].js"), "utf8");
  const configRoute = fs.readFileSync(path.resolve("api/config/[action].js"), "utf8");
  assert.ok(aiRoute.includes('action === "chat"'));
  assert.ok(aiRoute.includes('action === "transcribe"'));
  assert.ok(configRoute.includes('action === "features"'));
  assert.ok(configRoute.includes('action === "maps"'));
});


test("staff profile photo upload is directly visible from the signed-in top bar", () => {
  const html = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  const portal = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(html.includes('id="topUserPhotoEditBtn"'));
  assert.ok(html.includes('aria-label="Edit your profile photo"'));
  assert.ok(css.includes(".top-user-photo-edit"));
  assert.ok(portal.includes("topUserPhotoEditBtn"));
});

test("school administrators can rename their school through a restricted RPC and branding settings", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261222190000_school_admin_can_rename_school.sql"),
    "utf8"
  );
  const html = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const portal = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(migration.includes("schoolflow_update_school_name"));
  assert.ok(migration.includes("private.schoolflow_announcement_has_role"));
  assert.ok(migration.includes("ARRAY['admin']::text[]"));
  assert.ok(migration.includes("REVOKE ALL ON FUNCTION public.schoolflow_update_school_name(text) FROM PUBLIC, anon"));
  assert.ok(migration.includes("GRANT EXECUTE ON FUNCTION public.schoolflow_update_school_name(text) TO authenticated"));
  assert.ok(html.includes('id="schoolBrandNameInput"'));
  assert.ok(html.includes('id="schoolBrandNameSaveBtn"'));
  assert.ok(portal.includes("db.rpc('schoolflow_update_school_name'"));
  assert.ok(portal.includes("profile?.role!=='admin'"));
});


test("SchoolFlow Learn uses a separate student entry and preserves the existing Student Portal", () => {
  const learnHtml = fs.readFileSync(path.resolve("learn.html"), "utf8");
  const studentHtml = fs.readFileSync(path.resolve("student.html"), "utf8");
  const learnStudent = fs.readFileSync(path.resolve("src/learn-student.js"), "utf8");
  const build = fs.readFileSync(path.resolve("build.mjs"), "utf8");
  const route = fs.readFileSync(path.resolve("api/roadmap.js"), "utf8");
  assert.ok(learnHtml.includes('/assets/learn-student.js'));
  assert.ok(studentHtml.includes('/assets/student.js'));
  assert.ok(build.includes('entryPoints: ["src/learn-student.js"]'));
  assert.ok(build.includes('"learn.html"'));
  assert.ok(route.includes('route === "learn"'));
  assert.ok(route.includes("handleLearnRequest"));
  assert.ok(learnStudent.includes("schoolFlowSupabaseClientOptions(SUPABASE_URL)"));
  assert.ok(learnStudent.includes("typeof __SCHOOLFLOW_SUPABASE_URL__"));
  assert.ok(!learnStudent.includes("rkwcfkkckfitcgvstekr.supabase.co"));
  assert.ok(!learnStudent.includes("jzrxzbejnudzkhbjyxai.supabase.co"));
});

test("SchoolFlow Learn migrations enforce separate entitlement, private PDF storage, and RPC privilege boundaries", () => {
  const schema = fs.readFileSync(
    path.resolve("supabase/migrations/20261224200309_schoolflow_learn_entitlements_and_schema.sql"),
    "utf8"
  );
  const storage = fs.readFileSync(
    path.resolve("supabase/migrations/20261224200311_schoolflow_learn_storage_bucket.sql"),
    "utf8"
  );
  assert.ok(schema.includes("create table if not exists public.school_learn_entitlements"));
  assert.ok(schema.includes("private.schoolflow_learn_access_allowed"));
  assert.ok(schema.includes("set search_path = ''"));
  assert.ok(schema.includes("revoke all on function public.schoolflow_set_learn_entitlement"));
  assert.ok(schema.includes("grant execute on function public.schoolflow_set_learn_entitlement"));
  assert.ok(!/alter table public\.school_subscriptions/i.test(schema));
  assert.ok(storage.includes("'schoolflow-learn-files'"));
  assert.ok(storage.includes("false,"));
  assert.ok(storage.includes("26214400"));
  assert.ok(storage.includes("schoolflow_learn_upload_intent_authorized(name)"));
  assert.ok(storage.includes('create policy "schoolflow_learn_storage_select_authorized"'));
});

test("SchoolFlow Learn teacher access is limited to assigned classes and own uploads", () => {
  const base = {
    school_id: "school-a",
    uploaded_by: "another-teacher",
    approval_status: "approved",
    audience_scope: "specific_classes",
    class_ids: ["class-a"],
  };
  const context = {
    schoolId: "school-a",
    userId: "teacher-1",
    role: "teacher",
    teacherAssignedClassIds: ["class-b"],
  };
  assert.equal(canUserViewLearnResource(base, context), false);
  assert.equal(
    canUserViewLearnResource(base, { ...context, teacherAssignedClassIds: ["class-a"] }),
    true
  );
  assert.equal(
    canUserViewLearnResource({ ...base, audience_scope: "all_students" }, context),
    true
  );
  assert.equal(
    canUserViewLearnResource({ ...base, uploaded_by: "teacher-1", approval_status: "pending_review" }, context),
    true
  );
  assert.equal(
    canUserViewLearnResource(base, { ...context, schoolId: "school-b", teacherAssignedClassIds: ["class-a"] }),
    false
  );
});

test("SchoolFlow Learn access hardening migration revokes anon grants and avoids resource-link RLS recursion", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261224202753_schoolflow_learn_access_hardening.sql"),
    "utf8"
  );
  const api = fs.readFileSync(path.resolve("api/_lib/learn.js"), "utf8");
  const ui = fs.readFileSync(path.resolve("src/learn-library.jsx"), "utf8");
  const staffHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  const learnStudent = fs.readFileSync(path.resolve("src/learn-student.js"), "utf8");
  assert.ok(migration.includes("revoke all privileges on table"));
  assert.ok(migration.includes("from anon, public"));
  assert.ok(migration.includes("schoolflow_learn_resource_visible_to_current_user"));
  assert.ok(migration.includes("security definer"));
  assert.ok(api.includes("teacherAssignedClassIds"));
  assert.ok(ui.includes("r.uploaded_by === data?.currentUserId"));
  assert.ok(staffHtml.includes("/learn.html?portal=staff"));
  assert.ok(parentHtml.includes("/learn.html?portal=parent"));
  assert.ok(learnStudent.includes('portalMode === "parent"'));
  assert.ok(learnStudent.includes('portalMode === "staff"'));
});

test("SchoolFlow Learn upload finalization failure releases the reservation and removes the uploaded object", () => {
  const api = fs.readFileSync(path.resolve("api/_lib/learn.js"), "utf8");
  const schema = fs.readFileSync(
    path.resolve("supabase/migrations/20261224200309_schoolflow_learn_entitlements_and_schema.sql"),
    "utf8"
  );
  assert.match(api, /catch\s*\(err\)\s*\{[\s\S]{0,500}releaseUploadIntent[\s\S]{0,500}deleteStorageObject/);
  assert.match(schema, /schoolflow_release_learn_upload_intent/);
  assert.match(schema, /PostgreSQL rolls back all/);
});


// ---------------------------------------------------------------------------
// SchoolFlow Learn: private reading progress and bookmark API
// ---------------------------------------------------------------------------
test("SchoolFlow Learn reading state, progress, and bookmarks are scoped to a visible resource", async () => {
  const userId = "11111111-1111-4111-8111-111111111111";
  const schoolId = "22222222-2222-4222-8222-222222222222";
  const resourceId = "33333333-3333-4333-8333-333333333333";
  const resource = {
    id: resourceId,
    school_id: schoolId,
    uploaded_by: userId,
    approval_status: "approved",
    audience_scope: "all_students",
    class_ids: [],
  };
  let savedProgress = null;
  let bookmark = null;
  let deletedBookmark = false;
  const store = {
    getEntitlement: async () => ({ status: "active", allow_parent_access: false, allow_student_downloads: false }),
    getResourceById: async () => resource,
    getReadingState: async () => ({
      bookmarks: [{ id: "bookmark-1", page_number: 4, label: "Important" }],
      progress: { last_page: 6, total_pages: 20 },
    }),
    saveReadingProgress: async (params) => {
      savedProgress = params;
      return { last_page: params.lastPage, total_pages: params.totalPages };
    },
    findReadingBookmark: async () => bookmark,
    addReadingBookmark: async (params) => {
      bookmark = { id: "bookmark-2", page_number: params.pageNumber, label: params.label };
      return bookmark;
    },
    deleteReadingBookmark: async () => {
      deletedBookmark = true;
      bookmark = null;
      return true;
    },
  };
  const authenticate = async () => ({
    userId,
    schoolId,
    role: "admin",
    portal: "staff",
    email: "admin@school.test",
  });
  const deps = {
    authenticate,
    createStore: () => store,
    isPlatformOwner: () => false,
    enforceRateLimit: () => {},
  };

  const stateRes = makeRes();
  await handleLearnRequest(
    makeReq({ method: "POST", url: "/api/learn", body: { action: "reading_state", resourceId } }),
    stateRes,
    deps
  );
  assert.equal(stateRes.out.statusCode, 200);
  assert.equal(stateRes.out.json.bookmarks[0].page_number, 4);
  assert.equal(stateRes.out.json.progress.last_page, 6);

  const progressRes = makeRes();
  await handleLearnRequest(
    makeReq({ method: "POST", url: "/api/learn", body: { action: "save_progress", resourceId, lastPage: 7, totalPages: 20 } }),
    progressRes,
    deps
  );
  assert.equal(progressRes.out.statusCode, 200);
  assert.equal(savedProgress.userId, userId);
  assert.equal(savedProgress.schoolId, schoolId);
  assert.equal(savedProgress.lastPage, 7);

  const invalidProgressRes = makeRes();
  await handleLearnRequest(
    makeReq({ method: "POST", url: "/api/learn", body: { action: "save_progress", resourceId, lastPage: 21, totalPages: 20 } }),
    invalidProgressRes,
    deps
  );
  assert.equal(invalidProgressRes.out.statusCode, 400);

  const addBookmarkRes = makeRes();
  await handleLearnRequest(
    makeReq({ method: "POST", url: "/api/learn", body: { action: "toggle_bookmark", resourceId, pageNumber: 9, label: "Revision" } }),
    addBookmarkRes,
    deps
  );
  assert.equal(addBookmarkRes.out.statusCode, 200);
  assert.equal(addBookmarkRes.out.json.bookmarked, true);
  assert.equal(bookmark.page_number, 9);

  const removeBookmarkRes = makeRes();
  await handleLearnRequest(
    makeReq({ method: "POST", url: "/api/learn", body: { action: "toggle_bookmark", resourceId, pageNumber: 9 } }),
    removeBookmarkRes,
    deps
  );
  assert.equal(removeBookmarkRes.out.statusCode, 200);
  assert.equal(removeBookmarkRes.out.json.bookmarked, false);
  assert.equal(deletedBookmark, true);
});


test("SchoolFlow Learn accepts only valid MP4 practical lessons within the 25 MiB ceiling", () => {
  const headerBytes = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  assert.equal(hasValidMp4Signature(headerBytes), true);
  assert.equal(hasValidMp4Signature(new Uint8Array([0, 0, 0, 8, 0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0])), false);
  assert.equal(LEARN_MAX_VIDEO_FILE_SIZE_BYTES, 25 * 1024 * 1024);

  const valid = validateMp4UploadCandidate({
    filename: "Biology Lab.mp4",
    mimeType: "video/mp4",
    fileSizeBytes: 1024 * 1024,
    headerBytes,
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.mimeType, "video/mp4");
  assert.equal(valid.sanitizedFilename, "biology-lab.mp4");

  assert.equal(validateMp4UploadCandidate({
    filename: "malware.exe",
    mimeType: "video/mp4",
    fileSizeBytes: 1024,
    headerBytes,
  }).valid, false);
  assert.equal(validateMp4UploadCandidate({
    filename: "fake.mp4",
    mimeType: "video/mp4",
    fileSizeBytes: 1024,
    headerBytes: new Uint8Array([1, 2, 3, 4]),
  }).valid, false);
  assert.equal(validateMp4UploadCandidate({
    filename: "oversized.mp4",
    mimeType: "video/mp4",
    fileSizeBytes: LEARN_MAX_VIDEO_FILE_SIZE_BYTES + 1,
    headerBytes,
  }).valid, false);
  assert.equal(validateMp4UploadCandidate({
    filename: "wrong-type.mp4",
    mimeType: "application/pdf",
    fileSizeBytes: 1024,
    headerBytes,
  }).valid, false);
  assert.equal(sanitizeLearnVideoFilename("../../Unsafe Name.MP4"), "unsafe-name.mp4");
});

test("SchoolFlow Learn MP4 migration preserves private upload-intent controls and the 25 MiB limit", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261225190000_schoolflow_learn_mp4_video_support.sql"),
    "utf8"
  );
  assert.ok(migration.includes("array['application/pdf', 'video/mp4']"));
  assert.ok(migration.includes("public = false"));
  assert.ok(migration.includes("file_size_limit = 26214400"));
  assert.ok(migration.includes("schoolflow_learn_upload_intent_authorized(name)"));
  assert.ok(migration.includes("resource_type = 'video_file'"));
  assert.ok(migration.includes("schoolflow_finalize_learn_upload"));
  assert.ok(migration.includes("schoolflow_reserve_learn_upload_intent"));
});


test("SchoolFlow Learn Scripture Library supports structured Bible and Quran reading with attributed sources", () => {
  const scripture = fs.readFileSync(path.resolve("src/learn-scripture.jsx"), "utf8");
  const library = fs.readFileSync(path.resolve("src/learn-library.jsx"), "utf8");
  const defaults = fs.readFileSync(path.resolve("src/learn-utils.js"), "utf8");
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261225203000_schoolflow_learn_scripture_reader.sql"),
    "utf8"
  );

  assert.ok(scripture.includes("https://bible-api.com/data/web/"));
  assert.ok(scripture.includes("https://api.alquran.cloud/v1/surah/"));
  assert.ok(scripture.includes("https://tanzil.net/"));
  assert.ok(scripture.includes("World English Bible (WEB), public-domain text"));
  assert.ok(scripture.includes("English translations are not bundled until their redistribution terms are verified."));
  assert.ok(scripture.includes("cacheEntries.slice(20)"));
  assert.ok(scripture.includes("localStorage"));
  assert.ok(library.includes('import { LearnScriptureReader } from "./learn-scripture.jsx";'));
  assert.ok(library.includes('selectedCollection?.collection_type === "scripture"'));
  assert.match(defaults, /slug: "scripture-library"[\s\S]*?is_coming_soon: false/);
  assert.ok(migration.includes("set is_coming_soon = false"));
  assert.ok(migration.includes("schoolflow_seed_default_learn_collections"));
});


test("SchoolFlow Learn supports slide presentations through the secure PDF workflow", () => {
  const roles = fs.readFileSync(path.resolve("src/learn-utils.js"), "utf8");
  const api = fs.readFileSync(path.resolve("api/_lib/learn.js"), "utf8");
  const library = fs.readFileSync(path.resolve("src/learn-library.jsx"), "utf8");
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261225210000_schoolflow_learn_presentation_pdfs.sql"),
    "utf8"
  );

  assert.ok(roles.includes('{ key: "presentation", label: "Presentation (PDF)" }'));
  assert.ok(api.includes('  "presentation",\n]);\nconst VALID_LICENSE_TYPES'));
  assert.ok(library.includes("Export PowerPoint or Google Slides as PDF before uploading."));
  assert.ok(library.includes("Native PPT/PPTX files are not enabled yet."));
  assert.ok(migration.includes("'presentation'"));
  assert.ok(migration.includes("'presentation-slides'"));
  assert.ok(migration.includes("schoolflow_seed_default_learn_collections"));
  assert.ok(migration.includes("on conflict (school_id, slug) do nothing"));
});


test("SchoolFlow Learn classroom discussions and live sessions enforce class-scoped access", () => {
  const classroom = fs.readFileSync(path.resolve("src/learn-classroom.jsx"), "utf8");
  const library = fs.readFileSync(path.resolve("src/learn-library.jsx"), "utf8");
  const meetingsApi = fs.readFileSync(path.resolve("api/_lib/meetings.js"), "utf8");
  const discussionMigration = fs.readFileSync(
    path.resolve("supabase/migrations/20261225220000_schoolflow_learn_classroom_discussions.sql"),
    "utf8"
  );
  const immutabilityMigration = fs.readFileSync(
    path.resolve("supabase/migrations/20261225223000_schoolflow_learn_discussion_immutability.sql"),
    "utf8"
  );
  const indexMigration = fs.readFileSync(
    path.resolve("supabase/migrations/20261225224000_schoolflow_learn_discussion_indexes.sql"),
    "utf8"
  );
  const subjectTeacherMigration = fs.readFileSync(
    path.resolve("supabase/migrations/20261225225500_schoolflow_learn_subject_teacher_classroom_access.sql"),
    "utf8"
  );
  const immutableTimestampsMigration = fs.readFileSync(
    path.resolve("supabase/migrations/20261225230000_schoolflow_learn_discussion_immutable_timestamps.sql"),
    "utf8"
  );
  const meetingPolicyMigration = fs.readFileSync(
    path.resolve("supabase/migrations/20261225224500_school_meetings_merge_student_policies.sql"),
    "utf8"
  );

  assert.ok(classroom.includes('from "./webrtc-meetings.js"'));
  assert.ok(classroom.includes('from("learn_discussion_posts")'));
  assert.ok(classroom.includes('from("learn_discussion_replies")'));
  assert.ok(classroom.includes('"postgres_changes"'));
  assert.ok(classroom.includes('action: "create"'));
  assert.ok(classroom.includes('action: "start"'));
  assert.ok(classroom.includes("parentAccessEnabled"));
  assert.ok(library.includes('import { LearnClassroomHub } from "./learn-classroom.jsx";'));
  assert.ok(library.includes('selectedCollectionId === "__classroom__"'));
  assert.ok(meetingsApi.includes('"class_students"'));
  assert.ok(meetingsApi.includes('auth.portal === "student"'));
  assert.ok(meetingsApi.includes("Only authorized school staff can create class meetings."));
  assert.ok(meetingsApi.includes("Only authorized school staff can manage class meetings."));
  assert.ok(meetingsApi.includes("class_subject_assignments?select=class_id"));
  assert.ok(discussionMigration.includes("student_user_links"));
  assert.ok(discussionMigration.includes("allow_parent_access = true"));
  assert.ok(discussionMigration.includes("schoolflow_learn_discussion_class_access"));
  assert.ok(discussionMigration.includes("school_meetings_student_class_read"));
  assert.ok(immutabilityMigration.includes("Discussion school, class, and author fields cannot be changed."));
  assert.ok(immutabilityMigration.includes("Only the class teacher or school leadership can moderate a discussion."));
  assert.ok(indexMigration.includes("idx_learn_discussion_posts_author"));
  assert.ok(indexMigration.includes("idx_learn_discussion_replies_post_scope"));
  assert.ok(meetingPolicyMigration.includes("create policy school_meetings_read"));
  assert.ok(meetingPolicyMigration.includes("audience_type = 'class_students'"));
  assert.ok(meetingPolicyMigration.includes("create policy school_meetings_insert"));
  assert.ok(subjectTeacherMigration.includes("class_subject_assignments"));
  assert.ok(subjectTeacherMigration.includes("schoolflow_learn_discussion_current_role"));
  assert.ok(immutableTimestampsMigration.includes("new.created_at is distinct from old.created_at"));
  assert.ok(immutableTimestampsMigration.includes("Discussion identity, scope, and original timestamp fields cannot be changed."));
});


test("SchoolFlow Learn student sign-in supports admission numbers and preserves email sign-in", () => {
  const html = fs.readFileSync(path.resolve("learn.html"), "utf8");
  const login = fs.readFileSync(path.resolve("src/learn-student.js"), "utf8");

  assert.ok(html.includes('id="studentSchoolCode"'));
  assert.ok(html.includes('id="studentAdmissionNumber"'));
  assert.ok(html.includes('id="studentLoginAdmissionMode"'));
  assert.ok(html.includes('id="studentLoginEmailMode"'));
  assert.ok(html.includes('id="studentEmail"'));
  assert.ok(login.includes('db.functions.invoke("student-login"'));
  assert.ok(login.includes("school_code: schoolCode"));
  assert.ok(login.includes("admission_number: admissionNumber"));
  assert.ok(login.includes("db.auth.setSession"));
  assert.ok(login.includes("db.auth.signInWithPassword({ email, password })"));
  assert.ok(login.includes("contact your school administrator to reset your student password"));
  assert.ok(login.includes('let studentLoginMode = "admission"'));
});


test("SchoolFlow Learn Scripture reading state sync is tenant-scoped and preserves local fallback", () => {
  const scripture = fs.readFileSync(path.resolve("src/learn-scripture.jsx"), "utf8");
  const library = fs.readFileSync(path.resolve("src/learn-library.jsx"), "utf8");
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261226152707_schoolflow_learn_scripture_cloud_state.sql"),
    "utf8"
  );

  assert.ok(scripture.includes('from("learn_scripture_state")'));
  assert.ok(scripture.includes('.eq("school_id", schoolId)'));
  assert.ok(scripture.includes('.eq("user_id", userId)'));
  assert.ok(scripture.includes('onConflict: "school_id,user_id,corpus_key"'));
  assert.ok(scripture.includes("saveReadingPosition(userId, nextPosition)"));
  assert.ok(scripture.includes("saveBookmarks(userId, bookmarks)"));
  assert.ok(library.includes('db={db}'));
  assert.ok(library.includes('schoolId={data?.schoolId'));
  assert.ok(migration.includes("alter table public.learn_scripture_state enable row level security"));
  assert.ok(migration.includes("user_id = (select auth.uid())"));
  assert.ok(migration.includes("private.schoolflow_user_is_school_member(school_id)"));
  assert.ok(migration.includes("private.schoolflow_learn_access_allowed(school_id)"));
  assert.ok(migration.includes("revoke all privileges on table public.learn_scripture_state from anon, public"));
});
