import test from "node:test";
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
import {
  getSupabaseServerConfig,
  doesSupabaseKeyMatchUrl,
  getMatchingServiceRoleKey,
  getJwtProjectRef,
  authenticateSupabaseRequest,
} from "../api/_lib/auth.js";
import { handleSchoolBrandingRequest } from "../api/_lib/school-branding.js";
import {
  SCHOOL_NAME_MIN_LENGTH,
  SCHOOL_NAME_MAX_LENGTH,
  validateSchoolName,
} from "../src/school-name-utils.js";
import {
  handleLearnRequest,
  classifyLearnDatabaseError,
} from "../api/_lib/learn.js";
import {
  inferEducationLevelFromClassName,
  validatePdfUploadCandidate,
  isLearnEntitlementActive,
  buildLearnBreadcrumbs,
  filterLearnResources,
  DEFAULT_LEARN_COLLECTIONS,
} from "../src/learn-utils.js";
import {
  handleRadioRequest,
  __resetFallbackRadioForTests,
  getDeterministicTeachersChannelId,
  getDeterministicParentsBroadcastChannelId,
  getDeterministicTeacherAllStaffChannelId,
  getDeterministicTeacherAdminsChannelId,
} from "../api/_lib/radio.js";
import {
  RADIO_STAFF_ROLES,
  shouldDeliverRadioAudioAlert,
  selectRecommendedRadioTransport,
  canAccessTeachersChannel,
  canTransmitTeachersChannel,
  canAccessParentsBroadcast,
  canTransmitParentsBroadcast,
  normalizeTeacherBroadcastAudience,
  isParentTargetingAudience,
  canAccessTeacherAudienceChannel,
  canTransmitTeacherAudienceChannel,
  formatTeacherBroadcastAudienceLabel,
} from "../src/radio-utils.js";
import { createRadioEngine } from "../src/radio-engine.js";
import { mountNotificationCenter } from "../src/notifications-center.js";
import {
  THEME_STORAGE_KEY,
  resolveInitialTheme,
  initThemeToggle,
} from "../src/theme-toggle.js";
import {
  isStandalonePwa,
  isIosSafari,
  checkRelatedInstalledApps,
  mountPwaInstallPrompt,
} from "../src/pwa-helper.js";
import {
  getDefaultCategoriesForRole,
  getDefaultPresetsForRole,
  sanitizeCategoryList,
  sanitizePresetList,
  validatePlannerBlockInput,
  detectScheduleOverlaps,
  isAnnouncementVisibleToPortal,
  filterStudentOverlayData,
} from "../src/daily-planner-utils.js";
import {
  handleDailyPlannerRequest,
  __resetFallbackDailyPlannerForTests,
} from "../api/_lib/daily-planner.js";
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
  buildParentActionableAlerts,
  buildParentTodayBriefing,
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
  buildBursarCommandSummary,
  buildClassCollectionCsv,
  buildDailyCashUpSummary,
  buildDebtorsListCsv,
  computeQuickPayPreview,
} from "../src/bursar-command-utils.js";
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
  checkIdCardPrintReadiness,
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
import { downloadStudentIdCardsPdf } from "../src/student-id-card-pdf.js";
import { computeStrokeBounds } from "../src/signature-pad.js";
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
import { createClient } from "@supabase/supabase-js";
import {
  STAFF_PROFILE_PHOTO_BUCKET,
  STAFF_PROFILE_PHOTO_ROLES,
  MAX_PROFILE_PHOTO_BYTES,
  STAFF_STORAGE_MAX_OBJECT_BYTES,
  STAFF_STORAGE_TARGET_BYTES,
  STAFF_PHOTO_SIGNED_URL_TTL_SECONDS,
  validateProfilePhotoFile,
  normalizeProfilePhotoMime,
  resolveProfilePhotoMime,
  extForProfilePhotoMime,
  buildStaffPhotoObjectPath,
  buildStaffPhotoUploadCandidates,
  isOwnedStaffPhotoPath,
  isStorageRlsOrPolicyError,
  isStorageDuplicateError,
  formatProfilePhotoError,
  canManageOwnStaffPhoto,
  canManageStudentProfilePhoto,
  sanitizeDisplayPhotoUrl,
  pickLatestStaffStorageFile,
  getProfileInitials,
  renderAvatarInnerHtml,
} from "../src/profile-photo-utils.js";
import {
  handleFinanceSettingsRequest,
  __resetFinanceSettingsFallbackForTests,
} from "../api/_lib/finance-settings.js";
import {
  handleReportCardsRequest,
  __resetFallbackReportCardsForTests,
} from "../api/_lib/report-cards.js";
import {
  handleNotificationsRequest,
  normalizeNotificationEntityId,
  NOTIFICATION_CATEGORY_MAP,
  __resetFallbackNotificationsForTests,
} from "../api/_lib/notifications.js";
import {
  handleCalendarRequest,
  __resetFallbackCalendarForTests,
} from "../api/_lib/calendar.js";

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

  const migrationPath = path.resolve("supabase/migrations/20261214120000_fee_discounts_and_scholarships.sql");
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
    path.resolve("supabase/migrations/20261214160000_custom_admission_number_config.sql"),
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

// ---------------------------------------------------------------------------
// 42. School Admin & Student Signature Pads + Strict Admin Signature Print Gate
// ---------------------------------------------------------------------------
test("42. Student ID Card requires school admin signature before printing/downloading and supports optional student signature", () => {
  const sampleAdminSigPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const sampleStudentSigPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mNk+M9QzwAEjDAGACcBA/+74S5sAAAAAElFTkSuQmCC";

  // 1. Signature pad stroke bounds helper handles empty, single-point, and clamped multi-point strokes
  assert.equal(computeStrokeBounds([]), null);
  const singleBound = computeStrokeBounds([{ x: 40, y: 20 }], { pad: 8, maxWidth: 320, maxHeight: 100 });
  assert.deepEqual(singleBound, { x: 32, y: 12, width: 16, height: 16 });
  const multiBound = computeStrokeBounds(
    [
      { x: 4, y: 10 },
      { x: 315, y: 98 },
      { x: 140, y: 50 },
    ],
    { pad: 10, maxWidth: 320, maxHeight: 100 }
  );
  assert.deepEqual(multiBound, { x: 0, y: 0, width: 320, height: 100 });

  // 2. checkIdCardPrintReadiness strictly enforces saved School Admin signature
  const missingAdmin = checkIdCardPrintReadiness({
    signatureConfig: { enabled: true, showAuthoritySignature: true, authoritySignatureUrl: "" },
  });
  assert.equal(missingAdmin.ready, false);
  assert.equal(missingAdmin.hasAdminSignature, false);
  assert.ok(missingAdmin.reason.toLowerCase().includes("admin signature"));

  const unsafeAdmin = checkIdCardPrintReadiness({
    signatureConfig: { enabled: true, showAuthoritySignature: true, authoritySignatureUrl: "javascript:alert(1)" },
  });
  assert.equal(unsafeAdmin.ready, false);

  const disabledSig = checkIdCardPrintReadiness({
    signatureConfig: { enabled: false, showAuthoritySignature: true, authoritySignatureUrl: sampleAdminSigPng },
  });
  assert.equal(disabledSig.ready, false);

  // Valid admin signature passes readiness EVEN when student has NOT signed
  const readyWithAdminOnly = checkIdCardPrintReadiness({
    signatureConfig: {
      enabled: true,
      showAuthoritySignature: true,
      authoritySignatureUrl: sampleAdminSigPng,
      showStudentSignature: true,
    },
  });
  assert.equal(readyWithAdminOnly.ready, true);
  assert.equal(readyWithAdminOnly.hasAdminSignature, true);
  assert.equal(readyWithAdminOnly.reason, "");

  // 3. Back face renders admin signature automatically + student signature (or blank signing line when unsigned)
  const unsignedStudent = {
    id: "stu-sig-1",
    full_name: "Chinedu Eze",
    student_code: "SF/2026/101",
    class_name: "SS 1A",
  };
  const signedStudent = {
    ...unsignedStudent,
    signature_url: sampleStudentSigPng,
  };
  const adminSigOpts = {
    schoolName: "Greenfield Academy",
    orientation: "landscape",
    academicSession: "2026/2027",
    includeBack: true,
    signatureConfig: {
      enabled: true,
      showAuthoritySignature: true,
      authorityLabel: "Principal",
      authoritySignatureUrl: sampleAdminSigPng,
      showStudentSignature: true,
      studentLabel: "Student Signature",
    },
  };

  const unsignedHtml = buildStudentIdCardHtml(unsignedStudent, adminSigOpts);
  assert.ok(unsignedHtml.includes(sampleAdminSigPng), "Admin signature must appear automatically on ID card");
  assert.ok(unsignedHtml.includes('data-sig-slot="student"'), "Unsigned student must still get a signing line slot");
  assert.ok(!unsignedHtml.includes("sf-id-sig-img--student"), "Unsigned student must not render a student signature image");

  const signedHtml = buildStudentIdCardHtml(signedStudent, adminSigOpts);
  assert.ok(signedHtml.includes(sampleAdminSigPng), "Admin signature must appear on signed student ID card");
  assert.ok(signedHtml.includes("sf-id-sig-img--student"), "Signed student must render their drawn signature image");
  assert.ok(signedHtml.includes(sampleStudentSigPng), "Student signature data URL must be embedded in the card");

  // 4. Front-only print (includeBack: false) renders compact front signature strip so admin signature still appears
  const frontOnlyHtml = buildStudentIdCardHtml(signedStudent, { ...adminSigOpts, includeBack: false });
  assert.ok(frontOnlyHtml.includes("sf-id-front-sig-strip"), "Front-only card must include compact signature strip when admin signature is saved");
  assert.ok(frontOnlyHtml.includes(sampleAdminSigPng), "Front-only card must embed saved admin signature");
  assert.ok(frontOnlyHtml.includes(sampleStudentSigPng), "Front-only card must embed student signature when signed");

  // 5. PDF export throws when requireAdminSignature: true and no admin signature is configured
  assert.throws(
    () =>
      downloadStudentIdCardsPdf({
        students: [unsignedStudent],
        schoolName: "Greenfield Academy",
        signatureConfig: { enabled: true, showAuthoritySignature: true, authoritySignatureUrl: "" },
        requireAdminSignature: true,
      }),
    /admin signature/i
  );

  // 6. Portal HTML, JS, school-media, and CSS wiring checks
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const mediaJs = fs.readFileSync(path.resolve("src/school-media.js"), "utf8");
  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");

  for (const id of [
    "idCardAdminSigGateBlock",
    "idCardAdminSigBadge",
    "idCardQuickAdminSigCanvas",
    "idCardSaveQuickAdminSigBtn",
    "idCardClearQuickAdminSigBtn",
    "idCardStudentSigSection",
    "idCardStudentSigCanvas",
    "idCardSaveStudentSigBtn",
    "idCardRemoveStudentSigBtn",
    "idCardAdminSigCanvas",
    "idCardApplyAdminSigPadBtn",
    "idCardClearAdminSigPadBtn",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `portal.html missing signature element #${id}`);
  }
  assert.ok(portalJs.includes("createSignaturePad") && portalJs.includes("checkIdCardPrintReadiness"));
  assert.ok(portalJs.includes("setCachedStudentSignature") && portalJs.includes("requireAdminSignature:true"));
  assert.ok(mediaJs.includes("getCachedStudentSignature") && mediaJs.includes("setCachedStudentSignature"));
  assert.ok(css.includes(".sf-sigpad-canvas") && css.includes(".sf-id-front-sig-strip") && css.includes(".sf-sig-gate-block"));
});

// ---------------------------------------------------------------------------
// 43. Staff & Student Profile Photos (Private Storage, Role Guards & Portal Wiring)
// ---------------------------------------------------------------------------
test("Staff and student profile photo validation, private storage ownership, RBAC, and portal wiring work end to end", () => {
  // 1. Constants & 6 MB PNG/JPG/WebP validation
  assert.equal(STAFF_PROFILE_PHOTO_BUCKET, "staff-profile-photos");
  assert.equal(MAX_PROFILE_PHOTO_BYTES, 6 * 1024 * 1024);
  assert.ok(STAFF_PHOTO_SIGNED_URL_TTL_SECONDS >= 300 && STAFF_PHOTO_SIGNED_URL_TTL_SECONDS <= 7200);

  const okPng = validateProfilePhotoFile({ name: "portrait.png", type: "image/png", size: 250_000 });
  assert.equal(okPng.ok, true);
  assert.equal(okPng.mimeType, "image/png");
  assert.equal(okPng.ext, "png");

  const okJpg = validateProfilePhotoFile({ name: "headshot.JPG", type: "image/jpeg", size: 6 * 1024 * 1024 });
  assert.equal(okJpg.ok, true);
  assert.equal(okJpg.ext, "jpg");

  const okWebpByExt = validateProfilePhotoFile({ name: "staff.webp", type: "", size: 1_000_000 });
  assert.equal(okWebpByExt.ok, true);
  assert.equal(okWebpByExt.mimeType, "image/webp");
  assert.equal(okWebpByExt.ext, "webp");

  const tooBig = validateProfilePhotoFile({ name: "huge.jpg", type: "image/jpeg", size: 6 * 1024 * 1024 + 1 });
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.error, /6 MB/i);

  const badSvg = validateProfilePhotoFile({ name: "xss.svg", type: "image/svg+xml", size: 1024 });
  assert.equal(badSvg.ok, false);

  const badGif = validateProfilePhotoFile({ name: "anim.gif", type: "image/gif", size: 4096 });
  assert.equal(badGif.ok, false);

  const badPdf = validateProfilePhotoFile({ name: "doc.pdf", type: "application/pdf", size: 4096 });
  assert.equal(badPdf.ok, false);

  const emptyFile = validateProfilePhotoFile({ name: "empty.png", type: "image/png", size: 0 });
  assert.equal(emptyFile.ok, false);

  // 2. Strict per-user object paths & traversal prevention
  const uidA = "11111111-1111-4111-8111-111111111111";
  const uidB = "22222222-2222-4222-8222-222222222222";
  assert.equal(buildStaffPhotoObjectPath(uidA, "png"), `${uidA}/profile.png`);
  assert.equal(buildStaffPhotoObjectPath(uidA, "jpeg"), `${uidA}/profile.jpg`);
  assert.equal(buildStaffPhotoObjectPath(uidA, "webp"), `${uidA}/profile.webp`);
  assert.throws(() => buildStaffPhotoObjectPath("short", "jpg"));
  assert.throws(() => buildStaffPhotoObjectPath("../etc/passwd", "jpg"));
  assert.throws(() => buildStaffPhotoObjectPath(uidA, "svg"));

  assert.equal(isOwnedStaffPhotoPath(uidA, `${uidA}/profile.jpg`), true);
  assert.equal(isOwnedStaffPhotoPath(uidA, `${uidA}/profile.webp`), true);
  assert.equal(isOwnedStaffPhotoPath(uidA, `${uidB}/profile.jpg`), false, "Must reject another staff member's path");
  assert.equal(isOwnedStaffPhotoPath(uidA, `${uidA}/../${uidB}/profile.jpg`), false, "Must reject path traversal");
  assert.equal(isOwnedStaffPhotoPath(uidA, `${uidA}/nested/profile.jpg`), false, "Must reject nested subfolders");
  assert.equal(isOwnedStaffPhotoPath(uidA, `/${uidA}/profile.jpg`), false, "Must reject leading slash");
  assert.equal(isOwnedStaffPhotoPath(uidA, `${uidA}/profile.svg`), false, "Must reject non-raster extension");

  // 3. Role-based authorization checks
  assert.equal(canManageOwnStaffPhoto("admin", uidA, uidA), true);
  assert.equal(canManageOwnStaffPhoto("head_teacher", uidA, uidA), true);
  assert.equal(canManageOwnStaffPhoto("teacher", uidA, uidA), true);
  assert.equal(canManageOwnStaffPhoto("admin", uidB, uidA), false, "Admin must only manage their own staff photo");
  assert.equal(canManageOwnStaffPhoto("teacher", uidB, uidA), false, "Teacher must only manage their own staff photo");
  assert.equal(canManageOwnStaffPhoto("parent", uidA, uidA), false);
  assert.equal(canManageOwnStaffPhoto("student", uidA, uidA), false);

  assert.equal(canManageStudentProfilePhoto("admin"), true);
  assert.equal(canManageStudentProfilePhoto("head_teacher"), true);
  assert.equal(canManageStudentProfilePhoto("teacher"), false);
  assert.equal(canManageStudentProfilePhoto("parent"), false);
  assert.equal(canManageStudentProfilePhoto("student"), false);

  // 4. Signed URL / data URL sanitization & XSS-safe avatar rendering
  const signedUrl = "https://jzrxzbejnudzkhbjyxai.supabase.co/storage/v1/object/sign/staff-profile-photos/u1/profile.jpg?token=abc";
  assert.equal(sanitizeDisplayPhotoUrl(signedUrl), signedUrl);
  assert.equal(sanitizeDisplayPhotoUrl("data:image/png;base64,iVBORw0KGgo="), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(sanitizeDisplayPhotoUrl("javascript:alert(1)"), "");
  assert.equal(sanitizeDisplayPhotoUrl("http://insecure.example.com/photo.jpg"), "");
  assert.equal(sanitizeDisplayPhotoUrl("data:image/svg+xml;base64,PHN2Zz4="), "");

  assert.equal(
    pickLatestStaffStorageFile(uidA, [
      { name: ".emptyFolderPlaceholder", updated_at: "2026-12-22T10:00:00Z" },
      { name: "profile.png", updated_at: "2026-12-20T08:00:00Z" },
      { name: "profile.webp", updated_at: "2026-12-21T09:00:00Z" },
    ]),
    `${uidA}/profile.webp`
  );
  assert.equal(getProfileInitials("Mrs. Ngozi Okonkwo"), "MN");
  assert.equal(getProfileInitials("Chidi"), "CH");

  const imgHtml = renderAvatarInnerHtml({ photoUrl: signedUrl, name: 'Amina "Admin" <script>' });
  assert.ok(imgHtml.includes("<img "));
  assert.ok(imgHtml.includes('referrerpolicy="no-referrer"'));
  assert.ok(!imgHtml.includes("<script>"), "Avatar alt attribute must escape HTML");

  const fallbackHtml = renderAvatarInnerHtml({ photoUrl: "javascript:alert(1)", name: "Samuel Adeyemi" });
  assert.ok(!fallbackHtml.includes("<img "));
  assert.ok(fallbackHtml.includes("SA"));

  // 5. Static DOM, JS, CSS & preview-guard verification
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const mediaJs = fs.readFileSync(path.resolve("src/school-media.js"), "utf8");
  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  const previewGuardJs = fs.readFileSync(path.resolve("src/supabase-preview-guard.js"), "utf8");

  // Required staff & student photo controls exist in portal.html
  for (const id of [
    "topUserMenuProfileCard",
    "topUserMenuAvatar",
    "editStaffPhotoMenuBtn",
    "openAccountSettingsMenuBtn",
    "dashboardStaffProfileCard",
    "dashboardStaffAvatar",
    "dashboardEditProfilePhotoBtn",
    "dashboardOpenAccountSettingsBtn",
    "myStaffProfileCard",
    "staffTabSelfAvatar",
    "staffTabEditPhotoBtn",
    "staffTabRemovePhotoBtn",
    "settingsStaffPhotoCard",
    "settingsStaffPhotoPreview",
    "settingsEditPhotoBtn",
    "settingsUploadDirectPhotoBtn",
    "settingsRemovePhotoBtn",
    "admCfgSectionWrap",
    "staffPhotoBackdrop",
    "staffPhotoModal",
    "staffPhotoModalPreview",
    "staffPhotoFileInput",
    "staffPhotoUploadBtn",
    "staffPhotoRemoveBtn",
    "studentProfilePhotoWrap",
    "studentProfilePhotoControls",
    "studentProfilePhotoInput",
    "studentProfileUploadPhotoBtn",
    "studentProfileRemovePhotoBtn",
    "studentProfilePhotoStatus",
  ]) {
    assert.ok(portalHtml.includes(`id="${id}"`), `portal.html missing profile photo element #${id}`);
  }

  // Settings tab must NOT be hardcoded hidden in portal.html so teachers & headteachers can access Account & Settings
  assert.ok(
    !portalHtml.includes('class="hidden" data-tab="settings"'),
    'portal.html must not hardcode class="hidden" on [data-tab="settings"]'
  );
  assert.ok(portalHtml.includes('data-tab="settings"'), 'portal.html must expose [data-tab="settings"]');

  // Private storage security: staff-profile-photos must ONLY use signed URLs, never getPublicUrl
  assert.ok(portalJs.includes("STAFF_PROFILE_PHOTO_BUCKET"), "src/portal.js must use STAFF_PROFILE_PHOTO_BUCKET");
  assert.ok(portalJs.includes(".createSignedUrl("), "src/portal.js must retrieve private staff photos via createSignedUrl");
  assert.ok(!portalJs.includes("getPublicUrl"), "src/portal.js must never call getPublicUrl on private storage");

  // Student photo saves share a single helper across Student Profile and Student ID Card
  assert.ok(portalJs.includes("saveStudentProfilePhoto"), "src/portal.js must define shared saveStudentProfilePhoto");
  assert.ok(portalJs.includes("renderStudentProfilePhoto"), "src/portal.js must render student photo inside #studentProfilePanel");
  assert.ok(portalJs.includes("prepareStaffProfilePhotoBlob"), "src/portal.js must prepare square optimized staff photo blob");
  assert.ok(mediaJs.includes("export async function prepareStaffProfilePhotoBlob"), "src/school-media.js must export prepareStaffProfilePhotoBlob");

  // Preview guard allows read-only signed URL and listing calls while keeping mutations blocked
  assert.ok(previewGuardJs.includes("/storage/v1/object/sign/"));
  assert.ok(previewGuardJs.includes("/storage/v1/object/list/"));

  // Desktop & mobile responsive CSS rules exist
  assert.ok(css.includes(".sf-dashboard-profile-strip"));
  assert.ok(css.includes(".sf-staff-self-card"));
  assert.ok(css.includes(".sf-settings-photo-card"));
  assert.ok(css.includes(".sf-student-profile-hero"));
  assert.ok(css.includes(".sf-record-avatar"));
  assert.ok(css.includes("@media (max-width: 720px)"));

  // Verify binary upload, public.staff_profile_photos sync, and stage error formatting are wired
  assert.ok(portalJs.includes("fetchMyStaffPhotoRecord") && portalJs.includes("saveMyStaffPhotoRecord") && portalJs.includes("deleteMyStaffPhotoRecord"));
  assert.ok(portalJs.includes("buildStaffPhotoUploadCandidates") && portalJs.includes("formatProfilePhotoError"));
  assert.ok(portalJs.includes("prepared.bytes"), "src/portal.js must upload raw binary Uint8Array with explicit Content-Type");
  assert.ok(mediaJs.includes("STAFF_STORAGE_TARGET_BYTES") && mediaJs.includes("STAFF_STORAGE_MAX_OBJECT_BYTES"));
});

// ---------------------------------------------------------------------------
// 44. End-to-End Staff Profile Photo Upload, Replace, Remove, Refresh & Error Diagnostics
// ---------------------------------------------------------------------------
test("Staff profile photo upload handles JPG/PNG/WebP binary uploads, 2MB ceiling, RLS path policies, DB sync, replace, remove, reload, and exact errors", async () => {
  const uid = "11111111-1111-4111-8111-111111111111";
  const otherUid = "22222222-2222-4222-8222-222222222222";
  const schoolId = "33333333-3333-4333-8333-333333333333";
  const otherSchoolId = "44444444-4444-4444-8444-444444444444";

  // 1. Constants & MIME normalization
  assert.equal(STAFF_STORAGE_MAX_OBJECT_BYTES, 2 * 1024 * 1024);
  assert.ok(STAFF_STORAGE_TARGET_BYTES < STAFF_STORAGE_MAX_OBJECT_BYTES);
  assert.equal(normalizeProfilePhotoMime("image/jpg"), "image/jpeg");
  assert.equal(normalizeProfilePhotoMime("image/jpeg; charset=binary"), "image/jpeg");
  assert.equal(normalizeProfilePhotoMime("image/png"), "image/png");
  assert.equal(normalizeProfilePhotoMime("image/webp"), "image/webp");
  assert.equal(normalizeProfilePhotoMime("image/gif"), "");
  assert.equal(extForProfilePhotoMime("image/jpeg"), "jpg");
  assert.equal(extForProfilePhotoMime("image/png"), "png");
  assert.equal(extForProfilePhotoMime("image/webp"), "webp");
  assert.equal(resolveProfilePhotoMime({ name: "camera.JPEG", type: "" }), "image/jpeg");
  assert.equal(resolveProfilePhotoMime({ name: "photo.jpg", type: "image/jpg" }), "image/jpeg");

  // 2. Multi-folder strict ownership checks (userId/ and schoolId/userId/ ONLY)
  assert.equal(isOwnedStaffPhotoPath(uid, `${uid}/profile-123.jpg`, schoolId), true);
  assert.equal(isOwnedStaffPhotoPath(uid, `${schoolId}/${uid}/profile-123.webp`, schoolId), true);
  assert.equal(isOwnedStaffPhotoPath(uid, `${otherSchoolId}/${uid}/profile.jpg`, schoolId), false);
  assert.equal(isOwnedStaffPhotoPath(uid, `${schoolId}/${otherUid}/profile.jpg`, schoolId), false);
  assert.equal(isOwnedStaffPhotoPath(uid, `${schoolId}/${uid}/nested/profile.jpg`, schoolId), false);

  const cands = buildStaffPhotoUploadCandidates(uid, "png", { schoolId, uniqueTag: "999" });
  assert.deepEqual(
    cands.map((c) => [c.objectPath, c.upsert]),
    [
      [`${schoolId}/${uid}/profile-999.png`, false],
      [`${schoolId}/${uid}/profile.png`, true],
    ]
  );

  // Without a schoolId (standalone unit path), falls back to userId folder
  const noSchoolCands = buildStaffPhotoUploadCandidates(uid, "webp", { uniqueTag: "200" });
  assert.deepEqual(
    noSchoolCands.map((c) => [c.objectPath, c.upsert]),
    [
      [`${uid}/profile-200.webp`, false],
      [`${uid}/profile.webp`, true],
    ]
  );

  // Canonical tenant-isolated schoolId/userId path is always prioritized regardless of legacy existingPath
  const schoolFirst = buildStaffPhotoUploadCandidates(uid, "webp", {
    schoolId,
    existingPath: `${uid}/profile-100.jpg`,
    uniqueTag: "200",
  });
  assert.equal(schoolFirst[0].objectPath, `${schoolId}/${uid}/profile-200.webp`);
  assert.equal(schoolFirst[0].upsert, false);
  assert.equal(schoolFirst[1].objectPath, `${schoolId}/${uid}/profile.webp`);
  assert.equal(schoolFirst[1].upsert, true);

  // 3. Stage-specific error formatting (never generic "Failed")
  const rlsErr = formatProfilePhotoError(
    "upload",
    { statusCode: "403", code: "AccessDenied", message: "new row violates row-level security policy" },
    { objectPath: `${uid}/profile.jpg` }
  );
  assert.ok(rlsErr.includes("Storage upload"));
  assert.ok(rlsErr.includes("403"));
  assert.ok(rlsErr.includes("row-level security"));
  assert.ok(rlsErr.includes(`${uid}/profile.jpg`));

  const sizeErr = formatProfilePhotoError("upload", {
    statusCode: "413",
    code: "EntityTooLarge",
    message: "The object exceeded the maximum allowed size",
  });
  assert.ok(sizeErr.includes("2 MB") && sizeErr.includes("413"));

  const mimeErr = formatProfilePhotoError("upload", {
    statusCode: "415",
    code: "InvalidMimeType",
    message: "mime type image/jpg is not supported",
  });
  assert.ok(mimeErr.includes("415") && mimeErr.includes("image/jpg"));

  const genericErr = formatProfilePhotoError("upload", { message: "Failed" });
  assert.notEqual(genericErr, "Failed");
  assert.ok(genericErr.includes('Storage upload to "staff-profile-photos" failed'));

  assert.equal(isStorageRlsOrPolicyError({ statusCode: "403", message: "new row violates row-level security policy" }), true);
  assert.equal(isStorageRlsOrPolicyError({ statusCode: "413", message: "Payload too large" }), false);
  assert.equal(isStorageDuplicateError({ statusCode: "409", message: "The resource already exists" }), true);

  // 4. End-to-end test using real @supabase/supabase-js client against staging-faithful Storage + DB mock
  //    Simulates exact staging bucket rules: 2 MB max, PNG/JPG/WebP only, schoolId/userId RLS policy,
  //    and public.staff_profile_photos (user_id, school_id, object_path, updated_at).
  const storageObjects = new Map(); // path -> { bytes, contentType, updated_at }
  const staffPhotoTable = new Map(); // user_id -> { user_id, school_id, object_path, updated_at }
  const allowedMimes = new Set(["image/jpeg", "image/png", "image/webp"]);

  const stagingMockFetch = async (input, init = {}) => {
    const rawUrl = typeof input === "string" ? input : input?.url || String(input);
    const u = new URL(rawUrl);
    const method = String(init?.method || (typeof input === "object" && input?.method) || "GET").toUpperCase();
    const hdrs = new Headers(init?.headers || (typeof input === "object" ? input?.headers : undefined));

    // Storage object upload: POST /storage/v1/object/staff-profile-photos/<path>
    if (u.pathname.startsWith("/storage/v1/object/staff-profile-photos/") && method === "POST") {
      const objPath = decodeURIComponent(u.pathname.slice("/storage/v1/object/staff-profile-photos/".length));
      const ct = String(hdrs.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!allowedMimes.has(ct)) {
        return jsonResponse({ statusCode: "415", error: "invalid_mime_type", message: `mime type ${ct} is not supported`, code: "InvalidMimeType" }, 400);
      }
      const bodyBytes = init.body instanceof Uint8Array
        ? init.body
        : init.body instanceof ArrayBuffer
          ? new Uint8Array(init.body)
          : new Uint8Array(Buffer.from(String(init.body || "")));
      if (bodyBytes.byteLength > STAFF_STORAGE_MAX_OBJECT_BYTES) {
        return jsonResponse({ statusCode: "413", error: "Payload too large", message: "The object exceeded the maximum allowed size", code: "EntityTooLarge" }, 400);
      }
      // Enforce schoolId/userId RLS policy to prove fallback from userId/ -> schoolId/userId/ works
      if (!objPath.startsWith(`${schoolId}/${uid}/`)) {
        return jsonResponse({ statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy", code: "AccessDenied" }, 400);
      }
      storageObjects.set(objPath, { bytes: bodyBytes, contentType: ct, updated_at: new Date().toISOString() });
      return jsonResponse({ Id: "obj-1", Key: `staff-profile-photos/${objPath}` }, 200);
    }

    // Storage signed URL: POST /storage/v1/object/sign/staff-profile-photos/<path>
    if (u.pathname.startsWith("/storage/v1/object/sign/staff-profile-photos/") && method === "POST") {
      const objPath = decodeURIComponent(u.pathname.slice("/storage/v1/object/sign/staff-profile-photos/".length));
      if (!storageObjects.has(objPath)) {
        return jsonResponse({ statusCode: "404", error: "not_found", message: "Object not found", code: "NoSuchKey" }, 400);
      }
      return jsonResponse({ signedURL: `/object/sign/staff-profile-photos/${objPath}?token=signed-ok-123` }, 200);
    }

    // Storage remove: DELETE /storage/v1/object/staff-profile-photos
    if (u.pathname === "/storage/v1/object/staff-profile-photos" && method === "DELETE") {
      const payload = JSON.parse(String(init.body || "{}"));
      const prefixes = Array.isArray(payload.prefixes) ? payload.prefixes : [];
      const removed = [];
      for (const p of prefixes) {
        if (storageObjects.delete(p)) removed.push({ name: p });
      }
      return jsonResponse(removed, 200);
    }

    // Storage list: POST /storage/v1/object/list/staff-profile-photos
    if (u.pathname === "/storage/v1/object/list/staff-profile-photos" && method === "POST") {
      const payload = JSON.parse(String(init.body || "{}"));
      const prefix = String(payload.prefix || "").replace(/\/+$/, "");
      const entries = [];
      for (const [k, v] of storageObjects.entries()) {
        if (k.startsWith(prefix + "/")) {
          const rest = k.slice(prefix.length + 1);
          if (!rest.includes("/")) entries.push({ name: rest, updated_at: v.updated_at });
        }
      }
      return jsonResponse(entries, 200);
    }

    // PostgREST public.staff_profile_photos
    if (u.pathname === "/rest/v1/staff_profile_photos") {
      if (method === "GET") {
        const row = staffPhotoTable.get(uid);
        return jsonResponse(row ? [row] : [], 200);
      }
      if (method === "POST") {
        const body = JSON.parse(String(init.body || "{}"));
        const rec = Array.isArray(body) ? body[0] : body;
        staffPhotoTable.set(rec.user_id, rec);
        return jsonResponse([rec], 201);
      }
      if (method === "PATCH") {
        const body = JSON.parse(String(init.body || "{}"));
        const existing = staffPhotoTable.get(uid) || { user_id: uid };
        const updated = { ...existing, ...body };
        staffPhotoTable.set(uid, updated);
        return jsonResponse([updated], 200);
      }
      if (method === "DELETE") {
        staffPhotoTable.delete(uid);
        return jsonResponse([], 200);
      }
    }

    return jsonResponse({ error: "Unhandled mock route", path: u.pathname }, 404);
  };

  const client = createClient("https://jzrxzbejnudzkhbjyxai.supabase.co", "sb_publishable_test_key_1234567890123", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: stagingMockFetch },
  });

  // Helper mirroring portal.js upload + DB save + signed URL + cleanup
  async function runStaffUpload(ext, mime, bytes, previousPath = "") {
    const candidates = buildStaffPhotoUploadCandidates(uid, ext, {
      schoolId,
      existingPath: previousPath,
      uniqueTag: String(Date.now()) + ext,
    });
    let uploadedPath = "";
    for (const c of candidates) {
      const { error } = await client.storage.from(STAFF_PROFILE_PHOTO_BUCKET).upload(c.objectPath, bytes, {
        upsert: c.upsert,
        contentType: mime,
        cacheControl: "3600",
      });
      if (!error) {
        uploadedPath = c.objectPath;
        break;
      }
      if (!isStorageRlsOrPolicyError(error)) throw error;
    }
    assert.ok(uploadedPath, `Expected upload to succeed for ${mime}`);
    const existing = await client.from("staff_profile_photos").select("user_id,school_id").eq("user_id", uid).limit(1);
    const now = new Date().toISOString();
    if (existing.data?.length) {
      const upd = await client.from("staff_profile_photos").update({ object_path: uploadedPath, school_id: schoolId, updated_at: now }).eq("user_id", uid);
      assert.equal(upd.error, null);
    } else {
      const ins = await client.from("staff_profile_photos").insert({ user_id: uid, school_id: schoolId, object_path: uploadedPath, updated_at: now });
      assert.equal(ins.error, null);
    }
    const signed = await client.storage.from(STAFF_PROFILE_PHOTO_BUCKET).createSignedUrl(uploadedPath, STAFF_PHOTO_SIGNED_URL_TTL_SECONDS);
    assert.equal(signed.error, null);
    assert.ok(sanitizeDisplayPhotoUrl(signed.data?.signedUrl).startsWith("https://jzrxzbejnudzkhbjyxai.supabase.co/storage/v1/object/sign/staff-profile-photos/"));
    if (previousPath && previousPath !== uploadedPath) {
      await client.storage.from(STAFF_PROFILE_PHOTO_BUCKET).remove([previousPath]);
    }
    return { uploadedPath, signedUrl: signed.data.signedUrl };
  }

  // Test 1: Upload JPG
  const jpgRes = await runStaffUpload("jpg", "image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]));
  assert.ok(jpgRes.uploadedPath.startsWith(`${schoolId}/${uid}/`));
  assert.equal(storageObjects.size, 1);

  // Test 2: Replace with PNG (old JPG removed, DB updated)
  const pngRes = await runStaffUpload("png", "image/png", new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]), jpgRes.uploadedPath);
  assert.ok(pngRes.uploadedPath.endsWith(".png"));
  assert.equal(storageObjects.size, 1);
  assert.equal(storageObjects.has(jpgRes.uploadedPath), false);
  assert.equal(staffPhotoTable.get(uid)?.object_path, pngRes.uploadedPath);

  // Test 3: Replace with WebP
  const webpRes = await runStaffUpload("webp", "image/webp", new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x00]), pngRes.uploadedPath);
  assert.ok(webpRes.uploadedPath.endsWith(".webp"));
  assert.equal(storageObjects.size, 1);

  // Test 4: Simulate full page refresh -> loads from public.staff_profile_photos and generates fresh signed URL
  const reloadedRow = await client.from("staff_profile_photos").select("user_id,school_id,object_path,updated_at").eq("user_id", uid).limit(1);
  assert.equal(reloadedRow.data?.[0]?.object_path, webpRes.uploadedPath);
  const refreshedSigned = await client.storage.from(STAFF_PROFILE_PHOTO_BUCKET).createSignedUrl(reloadedRow.data[0].object_path, STAFF_PHOTO_SIGNED_URL_TTL_SECONDS);
  assert.equal(refreshedSigned.error, null);
  assert.ok(sanitizeDisplayPhotoUrl(refreshedSigned.data?.signedUrl).includes(webpRes.uploadedPath));

  // Test 5: Remove photo -> clears storage object AND database row
  const rmStorage = await client.storage.from(STAFF_PROFILE_PHOTO_BUCKET).remove([webpRes.uploadedPath]);
  assert.equal(rmStorage.error, null);
  const rmDb = await client.from("staff_profile_photos").delete().eq("user_id", uid);
  assert.equal(rmDb.error, null);
  assert.equal(storageObjects.size, 0);
  assert.equal(staffPhotoTable.has(uid), false);
});

test("School Official Name: validation enforces 2-120 chars and rejects invalid control characters", () => {
  assert.equal(SCHOOL_NAME_MIN_LENGTH, 2);
  assert.equal(SCHOOL_NAME_MAX_LENGTH, 120);

  assert.equal(validateSchoolName("").ok, false);
  assert.equal(validateSchoolName("   ").ok, false);
  assert.equal(validateSchoolName("A").ok, false);
  assert.equal(validateSchoolName(" A ").ok, false);
  assert.equal(validateSchoolName("X".repeat(121)).ok, false);
  assert.equal(validateSchoolName("Oakridge\nAcademy").ok, false);
  assert.equal(validateSchoolName("Oakridge\u0000Academy").ok, false);

  const minValid = validateSchoolName("AB");
  assert.equal(minValid.ok, true);
  assert.equal(minValid.name, "AB");

  const maxValid = validateSchoolName("M".repeat(120));
  assert.equal(maxValid.ok, true);
  assert.equal(maxValid.name.length, 120);

  const trimmed = validateSchoolName("   St.   Jude   International   Academy  ");
  assert.equal(trimmed.ok, true);
  assert.equal(trimmed.name, "St. Jude International Academy");
});

test("School Official Name API: enforces admin-only RBAC, tenant isolation, validation, and real DB persistence", async () => {
  const schoolId = "55555555-5555-4555-8555-555555555555";
  const otherSchoolId = "66666666-6666-4666-8666-666666666666";
  const studentId = "77777777-7777-4777-8777-777777777777";
  const prevServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  try {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    // 1. Unauthenticated -> 401
    const unauthRes = makeRes();
    await handleSchoolBrandingRequest(
      makeReq({
        method: "PATCH",
        url: "/api/school/branding",
        token: "",
        body: { schoolName: "New Academy" },
      }),
      unauthRes
    );
    assert.equal(unauthRes.out.statusCode, 401);

    // 2. Teacher -> 403 Forbidden
    await withMockFetch(
      createAuthMockFetch({
        userId: "u-teacher-rename",
        schoolId,
        portal: "staff",
        role: "teacher",
      }),
      async () => {
        const res = makeRes();
        await handleSchoolBrandingRequest(
          makeReq({
            method: "PATCH",
            url: "/api/school/branding",
            headers: { "x-schoolflow-school-id": schoolId },
            body: { schoolName: "Teacher Attempt Academy" },
          }),
          res
        );
        assert.equal(res.out.statusCode, 403);
      }
    );

    // 3. Head teacher -> 403 Forbidden for rename (crest remains allowed for head_teacher)
    await withMockFetch(
      createAuthMockFetch({
        userId: "u-head-rename",
        schoolId,
        portal: "staff",
        role: "head_teacher",
      }),
      async () => {
        const renameRes = makeRes();
        await handleSchoolBrandingRequest(
          makeReq({
            method: "PATCH",
            url: "/api/school/branding",
            headers: { "x-schoolflow-school-id": schoolId },
            body: { schoolName: "Head Teacher Attempt" },
          }),
          renameRes
        );
        assert.equal(renameRes.out.statusCode, 403);
      }
    );

    // 4. Parent -> 403 Forbidden
    await withMockFetch(
      createAuthMockFetch({
        userId: "u-parent-rename",
        schoolId,
        portal: "parent",
        role: "parent",
        studentIds: [studentId],
      }),
      async () => {
        const parentRes = makeRes();
        await handleSchoolBrandingRequest(
          makeReq({
            method: "PATCH",
            url: "/api/school/branding",
            headers: { "x-schoolflow-school-id": schoolId },
            body: { schoolName: "Parent Attempt Academy" },
          }),
          parentRes
        );
        assert.equal(parentRes.out.statusCode, 403);
      }
    );

    // 5. Admin attempting cross-school rename -> 403 Forbidden
    await withMockFetch(
      createAuthMockFetch({
        userId: "u-admin-cross",
        schoolId,
        portal: "staff",
        role: "admin",
      }),
      async () => {
        const crossRes = makeRes();
        await handleSchoolBrandingRequest(
          makeReq({
            method: "PATCH",
            url: "/api/school/branding",
            headers: { "x-schoolflow-school-id": otherSchoolId },
            body: { schoolId: otherSchoolId, schoolName: "Hijacked School" },
          }),
          crossRes
        );
        assert.equal(crossRes.out.statusCode, 403);
      }
    );

    // 6. Admin with invalid short/long school names -> 400 Bad Request
    await withMockFetch(
      createAuthMockFetch({
        userId: "u-admin-invalid",
        schoolId,
        portal: "staff",
        role: "admin",
      }),
      async () => {
        for (const badName of ["", " ", "A", "Z".repeat(121)]) {
          const badRes = makeRes();
          await handleSchoolBrandingRequest(
            makeReq({
              method: "PATCH",
              url: "/api/school/branding",
              headers: { "x-schoolflow-school-id": schoolId },
              body: { schoolName: badName },
            }),
            badRes
          );
          assert.equal(badRes.out.statusCode, 400);
        }
      }
    );

    // 7. Admin via user-JWT RPC schoolflow_update_school_name(p_school_name) -> 200 persisted: true
    //    Even when a mismatched Production/invalid SUPABASE_SERVICE_ROLE_KEY is present in env!
    const fakeProdJwt =
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." +
      Buffer.from(JSON.stringify({ role: "service_role", ref: "rkwcfkkckfitcgvstekr" })).toString("base64url") +
      ".sig";
    process.env.SUPABASE_SERVICE_ROLE_KEY = fakeProdJwt;
    assert.equal(
      getMatchingServiceRoleKey("https://jzrxzbejnudzkhbjyxai.supabase.co"),
      "",
      "Mismatched production JWT service key must be rejected for staging URL"
    );
    assert.equal(
      doesSupabaseKeyMatchUrl(
        "sb_publishable_eFBNcaDH6ZtRBo2lIRORug_BDmCDFyC",
        "https://jzrxzbejnudzkhbjyxai.supabase.co"
      ),
      false
    );
    assert.equal(
      doesSupabaseKeyMatchUrl(
        "sb_publishable_nzT3M1YesKsa451fkW3Q5g_F5TPW19o",
        "https://jzrxzbejnudzkhbjyxai.supabase.co"
      ),
      true
    );

    let rpcCalled = false;
    await withMockFetch(
      createAuthMockFetch({
        userId: "u-admin-rpc-ok",
        schoolId,
        portal: "staff",
        role: "admin",
        extraHandler: async (url, opts = {}) => {
          if (url.includes("/rest/v1/rpc/schoolflow_update_school_name")) {
            rpcCalled = true;
            const payload = JSON.parse(opts.body);
            assert.equal(payload.p_school_name, "Greenfield Grammar School");
            return jsonResponse([{ id: schoolId, name: "Greenfield Grammar School" }]);
          }
          return null;
        },
      }),
      async () => {
        const okRes = makeRes();
        await handleSchoolBrandingRequest(
          makeReq({
            method: "PATCH",
            url: "/api/school/branding",
            headers: { "x-schoolflow-school-id": schoolId },
            body: { schoolId, schoolName: "  Greenfield   Grammar School  " },
          }),
          okRes
        );
        assert.equal(rpcCalled, true);
        assert.equal(okRes.out.statusCode, 200);
        assert.equal(okRes.out.json.persisted, true);
        assert.equal(okRes.out.json.schoolName, "Greenfield Grammar School");
      }
    );

    // 7b. Falls back cleanly to 2-arg (p_school_id, p_name) if 1-arg returns PGRST202
    let twoArgCalled = false;
    await withMockFetch(
      createAuthMockFetch({
        userId: "u-admin-rpc-2arg",
        schoolId,
        portal: "staff",
        role: "admin",
        extraHandler: async (url, opts = {}) => {
          if (url.includes("/rest/v1/rpc/schoolflow_update_school_name")) {
            const payload = JSON.parse(opts.body);
            if ("p_school_name" in payload) {
              return jsonResponse({ code: "PGRST202", message: "Could not find the function" }, 404);
            }
            twoArgCalled = true;
            assert.equal(payload.p_school_id, schoolId);
            assert.equal(payload.p_name, "Bright Horizon College");
            return jsonResponse([{ id: schoolId, name: "Bright Horizon College" }]);
          }
          return null;
        },
      }),
      async () => {
        const okRes = makeRes();
        await handleSchoolBrandingRequest(
          makeReq({
            method: "PATCH",
            url: "/api/school/branding",
            headers: { "x-schoolflow-school-id": schoolId },
            body: { schoolId, schoolName: "Bright Horizon College" },
          }),
          okRes
        );
        assert.equal(twoArgCalled, true);
        assert.equal(okRes.out.statusCode, 200);
        assert.equal(okRes.out.json.persisted, true);
        assert.equal(okRes.out.json.schoolName, "Bright Horizon College");
      }
    );

    // 8. Missing RPC (PGRST202) without matching service-role key -> 503 migrationPending (never fakes 200!)
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await withMockFetch(
      createAuthMockFetch({
        userId: "u-admin-rpc-missing",
        schoolId,
        portal: "staff",
        role: "admin",
        extraHandler: async (url) => {
          if (url.includes("/rest/v1/rpc/schoolflow_update_school_name")) {
            return jsonResponse(
              { code: "PGRST202", message: "Could not find the function public.schoolflow_update_school_name" },
              404
            );
          }
          return null;
        },
      }),
      async () => {
        const missingRes = makeRes();
        await handleSchoolBrandingRequest(
          makeReq({
            method: "POST",
            url: "/api/school/branding",
            headers: { "x-schoolflow-school-id": schoolId },
            body: { action: "update_name", schoolName: "St. Mark College" },
          }),
          missingRes
        );
        assert.equal(missingRes.out.statusCode, 503);
        assert.equal(missingRes.out.json.migrationPending, true);
      }
    );

    // 9. When RPC is missing AND a matching staging SUPABASE_SERVICE_ROLE_KEY is present -> PATCH fallback 200 persisted: true
    process.env.SUPABASE_SERVICE_ROLE_KEY = "sb_secret_test_staging_service_key_1234567890";
    let patchCalled = false;
    await withMockFetch(
      createAuthMockFetch({
        userId: "u-admin-svc-ok",
        schoolId,
        portal: "staff",
        role: "admin",
        extraHandler: async (url, opts = {}) => {
          if (url.includes("/rest/v1/rpc/schoolflow_update_school_name")) {
            return jsonResponse({ code: "PGRST202", message: "Could not find the function" }, 404);
          }
          if (url.includes(`/rest/v1/schools?id=eq.${schoolId}`) && opts.method === "PATCH") {
            patchCalled = true;
            assert.deepEqual(JSON.parse(opts.body), { name: "Royal Crest Academy" });
            return jsonResponse([{ id: schoolId, name: "Royal Crest Academy" }]);
          }
          return null;
        },
      }),
      async () => {
        const svcRes = makeRes();
        await handleSchoolBrandingRequest(
          makeReq({
            method: "PATCH",
            url: "/api/school/branding",
            headers: { "x-schoolflow-school-id": schoolId },
            body: { schoolName: "Royal Crest Academy" },
          }),
          svcRes
        );
        assert.equal(patchCalled, true);
        assert.equal(svcRes.out.statusCode, 200);
        assert.equal(svcRes.out.json.persisted, true);
        assert.equal(svcRes.out.json.schoolName, "Royal Crest Academy");
      }
    );
  } finally {
    if (prevServiceKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceKey;
  }
});

test("School Official Name: SQL migration and UI wiring security & consistency contracts", () => {
  const migrationSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261222120000_admin_update_school_name.sql"),
    "utf8"
  );
  assert.match(migrationSql, /CREATE OR REPLACE FUNCTION public\.schoolflow_update_school_name/i);
  assert.match(migrationSql, /p_school_name text/i);
  assert.match(migrationSql, /SECURITY DEFINER/i);
  assert.match(migrationSql, /SET search_path = ''/i);
  assert.match(migrationSql, /sm\.role_key = 'admin'/i);
  assert.match(migrationSql, /char_length\(v_clean_name\) < 2 OR char_length\(v_clean_name\) > 120/i);
  assert.match(migrationSql, /UPDATE public\.schools AS s\s+SET name = v_clean_name/i);
  assert.doesNotMatch(migrationSql, /updated_at/i);
  assert.match(migrationSql, /REVOKE ALL ON FUNCTION public\.schoolflow_update_school_name/i);
  assert.match(migrationSql, /GRANT EXECUTE ON FUNCTION public\.schoolflow_update_school_name\(text\) TO authenticated, service_role/i);
  assert.match(migrationSql, /NOTIFY pgrst, 'reload schema'/i);

  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('id="schoolNameSettingsSection"'));
  assert.ok(portalHtml.includes('id="schoolNameInput"'));
  assert.ok(portalHtml.includes('id="saveSchoolNameBtn"'));
  assert.ok(portalHtml.includes('id="schoolBrandNameInput"'));
  assert.ok(portalHtml.includes('id="schoolBrandSaveNameBtn"'));

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(portalJs.includes("updateSchoolNameViaSupabaseClient("));
  assert.ok(portalJs.includes("p_school_name:cleanName"));
  assert.ok(portalJs.includes("db.rpc('schoolflow_update_school_name'"));
  assert.ok(portalJs.includes("applyOfficialSchoolName("));
  assert.ok(portalJs.includes("handleSaveOfficialSchoolName("));
  assert.ok(portalJs.includes("syncOfficialSchoolNameUi("));
  assert.doesNotMatch(portalJs, /SUPABASE_SERVICE_ROLE_KEY/);
});

// ---------------------------------------------------------------------------
// SchoolFlow Learn — Digital Learning Library Acceptance Suite (Fictional Data Only)
// ---------------------------------------------------------------------------
test("SchoolFlow Learn: pure helpers validate PDFs, infer education levels, check entitlements, and build breadcrumbs", () => {
  // Education level inference from Nigerian school class naming
  assert.equal(inferEducationLevelFromClassName("Nursery 2"), "nursery");
  assert.equal(inferEducationLevelFromClassName("Primary 4B"), "primary");
  assert.equal(inferEducationLevelFromClassName("JS 1A"), "junior_secondary");
  assert.equal(inferEducationLevelFromClassName("JSS 3"), "junior_secondary");
  assert.equal(inferEducationLevelFromClassName("SS 2 Science"), "senior_secondary");
  assert.equal(inferEducationLevelFromClassName("Special Club"), "other");

  // Strict PDF validation (blocks .exe, .html, non-PDF MIME, >25MB, bad magic bytes)
  const pdfMagic = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]); // %PDF-
  const exeMagic = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03]); // MZ
  assert.equal(
    validatePdfUploadCandidate({
      filename: "New General Maths JS1.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 2 * 1024 * 1024,
      headerBytes: pdfMagic,
    }).valid,
    true
  );
  assert.equal(
    validatePdfUploadCandidate({
      filename: "trojan.exe",
      mimeType: "application/octet-stream",
      fileSizeBytes: 1024,
    }).valid,
    false
  );
  assert.equal(
    validatePdfUploadCandidate({
      filename: "payload.html.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 1024,
      headerBytes: pdfMagic,
    }).valid,
    false
  );
  assert.equal(
    validatePdfUploadCandidate({
      filename: "fake.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 1024,
      headerBytes: exeMagic,
    }).valid,
    false
  );
  assert.equal(
    validatePdfUploadCandidate(
      {
        filename: "huge.pdf",
        mimeType: "application/pdf",
        fileSizeBytes: 26 * 1024 * 1024,
        headerBytes: pdfMagic,
      },
      { maxBytes: 40 * 1024 * 1024 } // hard 25 MB ceiling must still reject >25 MB
    ).valid,
    false
  );

  // Separate entitlement checks (inactive, future starts_at, expired, past_due grace, active)
  const now = Date.parse("2026-12-24T12:00:00Z");
  assert.equal(isLearnEntitlementActive(null, now), false);
  assert.equal(isLearnEntitlementActive({ status: "inactive" }, now), false);
  assert.equal(
    isLearnEntitlementActive(
      { status: "active", starts_at: "2027-01-01T00:00:00Z", expires_at: "2027-06-01T00:00:00Z" },
      now
    ),
    false
  );
  assert.equal(
    isLearnEntitlementActive({ status: "active", expires_at: "2026-12-01T00:00:00Z" }, now),
    false
  );
  assert.equal(
    isLearnEntitlementActive(
      { status: "active", starts_at: "2026-12-01T00:00:00Z", expires_at: "2027-06-01T00:00:00Z" },
      now
    ),
    true
  );
  assert.equal(
    isLearnEntitlementActive({ status: "past_due", grace_ends_at: "2026-12-28T00:00:00Z" }, now),
    true
  );
  assert.equal(
    isLearnEntitlementActive({ status: "past_due", grace_ends_at: "2026-12-20T00:00:00Z" }, now),
    false
  );

  // Breadcrumb generation
  const crumbs = buildLearnBreadcrumbs({
    collection: { id: "col-1", title: "Past Questions" },
    levelKey: "senior_secondary",
    classRow: { id: "cls-1", name: "SS 3" },
    subjectName: "Biology",
    academicYear: "2025",
    resourceTitle: "WAEC Biology 2025 Paper 2",
  });
  assert.deepEqual(
    crumbs.map((c) => c.label),
    ["Library", "Past Questions", "Senior Secondary", "SS 3", "Biology", "2025", "WAEC Biology 2025 Paper 2"]
  );

  // Client filtering
  const filtered = filterLearnResources(
    [
      { id: "r1", collection_id: "c1", education_level: "junior_secondary", subject_name: "Mathematics", title: "Algebra Basics", tags: ["algebra"], audience_scope: "specific_classes", class_ids: ["js1"] },
      { id: "r2", collection_id: "c1", education_level: "senior_secondary", subject_name: "Physics", title: "Waves", tags: ["optics"], audience_scope: "specific_classes", class_ids: ["ss2"] },
    ],
    { classId: "js1", query: "algebra" }
  );
  assert.deepEqual(filtered.map((r) => r.id), ["r1"]);
});

test("SchoolFlow Learn API: enforces tenant isolation, separate entitlement, teacher scoping, student class access, Past Questions links, parent visibility, and multi-school switching", async () => {
  const SCHOOL_A = "aaaa1111-1111-4111-8111-111111111111";
  const SCHOOL_B = "bbbb2222-2222-4222-8222-222222222222";
  const CLS_A_JS1 = "11111111-1111-4111-8111-111111111111";
  const CLS_A_SS2 = "22222222-2222-4222-8222-222222222222";
  const CLS_B_JS1 = "33333333-3333-4333-8333-333333333333";
  const SUBJ_MATH = "44444444-4444-4444-8444-444444444444";

  const COL_A_EBOOKS = "c1111111-1111-4111-8111-111111111111";
  const COL_A_PQ = "c2222222-2222-4222-8222-222222222222";
  const COL_B_EBOOKS = "c3333333-3333-4333-8333-333333333333";

  // Fictional in-memory store simulating Supabase tables + private storage
  const state = {
    schools: {
      [SCHOOL_A]: { id: SCHOOL_A, name: "Crescent Fictional Academy" },
      [SCHOOL_B]: { id: SCHOOL_B, name: "Horizon Fictional College" },
    },
    entitlements: {
      [SCHOOL_A]: {
        school_id: SCHOOL_A,
        status: "active",
        expires_at: "2028-01-01T00:00:00Z",
        storage_quota_bytes: 5 * 1024 * 1024 * 1024,
        max_file_size_bytes: 25 * 1024 * 1024,
        allow_student_downloads: false,
        allow_parent_access: false,
        trusted_teacher_publishing: false,
      },
      // School B has Standard active elsewhere, but Learn is INACTIVE
      [SCHOOL_B]: {
        school_id: SCHOOL_B,
        status: "inactive",
        storage_quota_bytes: 5 * 1024 * 1024 * 1024,
        max_file_size_bytes: 25 * 1024 * 1024,
        allow_student_downloads: false,
        allow_parent_access: false,
        trusted_teacher_publishing: false,
      },
    },
    classes: [
      { id: CLS_A_JS1, school_id: SCHOOL_A, name: "JS 1A", teacher_id: "u-teacher-a", education_level: "junior_secondary" },
      { id: CLS_A_SS2, school_id: SCHOOL_A, name: "SS 2 Science", teacher_id: "u-other-teacher", education_level: "senior_secondary" },
      { id: CLS_B_JS1, school_id: SCHOOL_B, name: "JS 1 Gold", teacher_id: "u-teacher-b", education_level: "junior_secondary" },
    ],
    subjects: [{ id: SUBJ_MATH, school_id: SCHOOL_A, name: "Mathematics", code: "MTH", is_active: true }],
    collections: [
      { ...DEFAULT_LEARN_COLLECTIONS[0], id: COL_A_EBOOKS, school_id: SCHOOL_A },
      { ...DEFAULT_LEARN_COLLECTIONS[1], id: COL_A_PQ, school_id: SCHOOL_A },
      { ...DEFAULT_LEARN_COLLECTIONS[0], id: COL_B_EBOOKS, school_id: SCHOOL_B },
    ],
    resources: [],
    uploadIntents: new Map(), // resourceId -> intent
    classLinks: [],
    resourceLinks: [],
    storageObjects: new Map(), // path -> { size, mimeType, isValidPdfSignature }
  };

  function makeLearnStore() {
    return {
      async getSchoolInfo(schoolId) { return state.schools[schoolId] || null; },
      async getEntitlement(schoolId) { return state.entitlements[schoolId] || null; },
      async setEntitlement(schoolId, payload) {
        state.entitlements[schoolId] = {
          ...(state.entitlements[schoolId] || { school_id: schoolId }),
          status: payload.status,
          expires_at: payload.expiresAt,
          grace_ends_at: payload.graceEndsAt,
          storage_quota_bytes: payload.storageQuotaBytes,
          max_file_size_bytes: payload.maxFileSizeBytes,
        };
        return state.entitlements[schoolId];
      },
      async updateSettings(schoolId, settings) {
        const cur = state.entitlements[schoolId];
        if (typeof settings.allowStudentDownloads === "boolean") cur.allow_student_downloads = settings.allowStudentDownloads;
        if (typeof settings.allowParentAccess === "boolean") cur.allow_parent_access = settings.allowParentAccess;
        if (typeof settings.trustedTeacherPublishing === "boolean") cur.trusted_teacher_publishing = settings.trustedTeacherPublishing;
        return cur;
      },
      async getClasses(schoolId) { return state.classes.filter((c) => c.school_id === schoolId); },
      async getSubjects(schoolId) { return state.subjects.filter((s) => s.school_id === schoolId); },
      async getTeacherAssignedClassIds(schoolId, userId) {
        return state.classes.filter((c) => c.school_id === schoolId && c.teacher_id === userId).map((c) => c.id);
      },
      async getParentLinkedClassIds(schoolId, studentIds) {
        if (schoolId === SCHOOL_A && studentIds?.includes("stu-a-js1")) return [CLS_A_JS1];
        return [];
      },
      async listCollections(schoolId) { return state.collections.filter((c) => c.school_id === schoolId); },
      async seedDefaultCollections(schoolId) { return state.collections.filter((c) => c.school_id === schoolId); },
      async saveCollection(schoolId, payload) {
        const row = { ...payload, id: payload.id || "c9999999-9999-4999-8999-999999999999", school_id: schoolId };
        state.collections.push(row);
        return row;
      },
      async listResources(schoolId) {
        return {
          resources: state.resources.filter((r) => r.school_id === schoolId),
          classLinks: state.classLinks.filter((l) => l.school_id === schoolId),
          resourceLinks: state.resourceLinks.filter((l) => l.school_id === schoolId),
        };
      },
      async getResourceById(resourceId) {
        const found = state.resources.find((r) => r.id === resourceId);
        if (!found) return null;
        return {
          ...found,
          class_ids: state.classLinks.filter((l) => l.resource_id === resourceId).map((l) => l.class_id),
          links: state.resourceLinks.filter((l) => l.source_resource_id === resourceId || l.target_resource_id === resourceId),
        };
      },
      async getSchoolUsedStorageBytes(schoolId) {
        return state.resources
          .filter((r) => r.school_id === schoolId && r.approval_status !== "archived")
          .reduce((sum, r) => sum + Number(r.file_size_bytes || 0), 0);
      },
      async reserveUploadIntent(params) {
        const ent = state.entitlements[params.schoolId];
        const committed = state.resources
          .filter((r) => r.school_id === params.schoolId && r.approval_status !== "archived")
          .reduce((sum, r) => sum + Number(r.file_size_bytes || 0), 0);
        const reserved = [...state.uploadIntents.values()]
          .filter((i) => i.school_id === params.schoolId && i.status === "pending")
          .reduce((sum, i) => sum + Number(i.reserved_bytes || 0), 0);
        if (committed + reserved + params.fileSizeBytes > ent.storage_quota_bytes) {
          const err = new Error("This upload would exceed your school's SchoolFlow Learn storage quota.");
          err.statusCode = 413;
          err.code = "LEARN_QUOTA_EXCEEDED";
          throw err;
        }
        const intent = {
          school_id: params.schoolId,
          resource_id: params.resourceId,
          collection_id: params.collectionId,
          uploaded_by: params.uploadedBy,
          audience_scope: params.audienceScope,
          class_ids: params.classIds || [],
          storage_path: params.storagePath,
          original_filename: params.originalFilename,
          reserved_bytes: params.fileSizeBytes,
          status: "pending",
        };
        state.uploadIntents.set(params.resourceId, intent);
        return intent;
      },
      async releaseUploadIntent(schoolId, resourceId, status = "cancelled") {
        const intent = state.uploadIntents.get(resourceId);
        if (intent && intent.school_id === schoolId && intent.status === "pending") {
          intent.status = status;
          return true;
        }
        return false;
      },
      async finalizeUpload(params) {
        const intent = state.uploadIntents.get(params.resourceId);
        if (!intent || intent.school_id !== params.schoolId || intent.status !== "pending") {
          const err = new Error("No pending upload authorization found for this file.");
          err.statusCode = 409;
          err.code = "LEARN_INTENT_INVALID";
          throw err;
        }
        const row = {
          id: params.resourceId,
          school_id: params.schoolId,
          collection_id: intent.collection_id,
          title: params.title,
          description: params.description || "",
          resource_type: params.resourceType,
          document_role: params.documentRole,
          education_level: params.educationLevel,
          subject_id: params.subjectId || null,
          subject_name: params.subjectName || "",
          academic_year: params.academicYear || "",
          term_label: params.termLabel || "",
          exam_type: params.examType || "",
          author_or_source: params.authorOrSource || "",
          license_type: params.licenseType,
          tags: params.tags || [],
          audience_scope: intent.audience_scope,
          visible_to_parents: Boolean(params.visibleToParents),
          allow_download: Boolean(params.allowDownload),
          approval_status: params.approvalStatus,
          rejection_reason: "",
          storage_bucket: "schoolflow-learn-files",
          storage_path: intent.storage_path,
          original_filename: intent.original_filename,
          mime_type: "application/pdf",
          file_size_bytes: params.actualFileSizeBytes,
          uploaded_by: intent.uploaded_by,
          approved_by: params.approvedBy || null,
          approved_at: params.approvedAt || null,
        };
        state.resources.push(row);
        for (const cid of intent.class_ids || []) {
          state.classLinks.push({ resource_id: row.id, school_id: row.school_id, class_id: cid });
        }
        intent.status = "finalized";
        return { ...row, class_ids: intent.class_ids || [] };
      },
      async updateResourceReview(schoolId, resourceId, decision, reason, actorUserId) {
        const row = state.resources.find((r) => r.id === resourceId && r.school_id === schoolId);
        row.approval_status = decision;
        row.rejection_reason = decision === "rejected" ? reason : "";
        if (decision === "approved") row.approved_by = actorUserId;
        return row;
      },
      async deleteResource(schoolId, resourceId) {
        state.resources = state.resources.filter((r) => !(r.id === resourceId && r.school_id === schoolId));
        return true;
      },
      async createResourceLink(schoolId, src, tgt, linkType) {
        const link = { id: `link-${state.resourceLinks.length + 1}`, school_id: schoolId, source_resource_id: src, target_resource_id: tgt, link_type: linkType };
        state.resourceLinks.push(link);
        return link;
      },
      async deleteResourceLink(schoolId, linkId) {
        state.resourceLinks = state.resourceLinks.filter((l) => !(l.id === linkId && l.school_id === schoolId));
        return true;
      },
      async createSignedUploadUrl(_bucket, objectPath) {
        return { signedUrl: `https://storage.test/upload/${objectPath}`, token: "tok", path: objectPath };
      },
      async verifyUploadedObject(_bucket, objectPath) {
        const obj = state.storageObjects.get(objectPath);
        return obj ? { exists: true, ...obj } : { exists: false };
      },
      async createSignedReadUrl(_bucket, objectPath, { downloadName } = {}) {
        return `https://storage.test/read/${objectPath}${downloadName ? `?download=${downloadName}` : ""}`;
      },
      async deleteStorageObject(_bucket, objectPath) {
        state.storageObjects.delete(objectPath);
      },
    };
  }

  async function callLearn(auth, { method = "GET", url = "/api/learn?view=bootstrap", body, isPlatformOwner = false } = {}) {
    const res = makeRes();
    await handleLearnRequest(makeReq({ method, url, body }), res, {
      authenticate: async () => auth,
      createStore: () => makeLearnStore(),
      isPlatformOwner: () => isPlatformOwner,
      enforceRateLimit: () => ({ remaining: 99 }),
    });
    return res.out;
  }

  const adminA = { userId: "u-admin-a", email: "admin@school-a.test", portal: "staff", role: "admin", schoolId: SCHOOL_A };
  const headA = { userId: "u-head-a", email: "head@school-a.test", portal: "staff", role: "head_teacher", schoolId: SCHOOL_A };
  const teacherA = { userId: "u-teacher-a", email: "teacher@school-a.test", portal: "staff", role: "teacher", schoolId: SCHOOL_A };
  const studentAJs1 = { userId: "u-stu-multi", email: "student@fictional.test", portal: "student", role: "student", schoolId: SCHOOL_A, studentId: "stu-a-js1", classId: CLS_A_JS1 };
  const studentASs2 = { userId: "u-stu-ss2", email: "ss2@fictional.test", portal: "student", role: "student", schoolId: SCHOOL_A, studentId: "stu-a-ss2", classId: CLS_A_SS2 };
  const parentA = { userId: "u-parent-a", email: "parent@school-a.test", portal: "parent", role: "parent", schoolId: SCHOOL_A, studentIds: ["stu-a-js1"] };
  const adminB = { userId: "u-admin-b", email: "admin@school-b.test", portal: "staff", role: "admin", schoolId: SCHOOL_B };
  const studentMultiInB = { userId: "u-stu-multi", email: "student@fictional.test", portal: "student", role: "student", schoolId: SCHOOL_B, studentId: "stu-b-js1", classId: CLS_B_JS1 };

  // 1. Entitlement enforcement: School B has Learn inactive -> bootstrap shows entitled:false, mutations blocked with 403
  const bBoot = await callLearn(adminB);
  assert.equal(bBoot.statusCode, 200);
  assert.equal(bBoot.json.entitled, false);
  const bBlockedUpload = await callLearn(adminB, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_B_EBOOKS, filename: "book.pdf", mimeType: "application/pdf", fileSizeBytes: 5000, audienceScope: "all_students" },
  });
  assert.equal(bBlockedUpload.statusCode, 403);
  assert.equal(bBlockedUpload.json.code, "LEARN_ENTITLEMENT_REQUIRED");

  // 2. File validation & failed storage upload creates NO DB row
  const badExe = await callLearn(adminA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_A_EBOOKS, filename: "malware.exe", mimeType: "application/octet-stream", fileSizeBytes: 5000, audienceScope: "all_students" },
  });
  assert.equal(badExe.statusCode, 400);

  const intentAdmin = await callLearn(adminA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_A_EBOOKS, filename: "JS1 Maths Textbook.pdf", mimeType: "application/pdf", fileSizeBytes: 120000, audienceScope: "specific_classes", classIds: [CLS_A_JS1] },
  });
  assert.equal(intentAdmin.statusCode, 200);
  // Attempting finalize BEFORE file actually reaches private Storage must fail with 400 and insert 0 rows!
  const missingFileFinalize = await callLearn(adminA, {
    method: "POST",
    body: {
      action: "finalize_upload",
      resourceId: intentAdmin.json.resourceId,
      storagePath: intentAdmin.json.storagePath,
      collectionId: COL_A_EBOOKS,
      filename: "JS1 Maths Textbook.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 120000,
      title: "JS 1 Mathematics Core",
      educationLevel: "junior_secondary",
      subjectName: "Mathematics",
      audienceScope: "specific_classes",
      classIds: [CLS_A_JS1],
      visibleToParents: true,
      allowDownload: true,
    },
  });
  assert.equal(missingFileFinalize.statusCode, 400);
  assert.equal(state.resources.length, 0);
  assert.equal(state.uploadIntents.get(intentAdmin.json.resourceId).status, "cancelled");

  // Server-side %PDF- signature check rejects spoofed non-PDF bytes, deletes Storage object, and releases intent
  const spoofIntent = await callLearn(adminA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_A_EBOOKS, filename: "spoof.pdf", mimeType: "application/pdf", fileSizeBytes: 50000, audienceScope: "specific_classes", classIds: [CLS_A_JS1] },
  });
  assert.equal(spoofIntent.statusCode, 200);
  state.storageObjects.set(spoofIntent.json.storagePath, { size: 50000, mimeType: "application/pdf", isValidPdfSignature: false });
  const spoofFinalize = await callLearn(adminA, {
    method: "POST",
    body: {
      action: "finalize_upload",
      resourceId: spoofIntent.json.resourceId,
      storagePath: spoofIntent.json.storagePath,
      collectionId: COL_A_EBOOKS,
      filename: "spoof.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 50000,
      title: "Spoofed Document",
      educationLevel: "junior_secondary",
      audienceScope: "specific_classes",
      classIds: [CLS_A_JS1],
    },
  });
  assert.equal(spoofFinalize.statusCode, 400);
  assert.equal(spoofFinalize.json.code, "LEARN_INVALID_FILE");
  assert.equal(state.storageObjects.has(spoofIntent.json.storagePath), false, "Spoofed file must be deleted from private Storage");
  assert.equal(state.uploadIntents.get(spoofIntent.json.resourceId).status, "cancelled");

  // Now simulate fresh valid upload intent, valid PDF storage PUT, and atomic finalization
  const validAdminIntent = await callLearn(adminA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_A_EBOOKS, filename: "JS1 Maths Textbook.pdf", mimeType: "application/pdf", fileSizeBytes: 120000, audienceScope: "specific_classes", classIds: [CLS_A_JS1] },
  });
  assert.equal(validAdminIntent.statusCode, 200);
  state.storageObjects.set(validAdminIntent.json.storagePath, { size: 120000, mimeType: "application/pdf", isValidPdfSignature: true });
  const okAdminFinalize = await callLearn(adminA, {
    method: "POST",
    body: {
      action: "finalize_upload",
      resourceId: validAdminIntent.json.resourceId,
      storagePath: validAdminIntent.json.storagePath,
      collectionId: COL_A_EBOOKS,
      filename: "JS1 Maths Textbook.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 120000,
      title: "JS 1 Mathematics Core",
      educationLevel: "junior_secondary",
      subjectName: "Mathematics",
      audienceScope: "specific_classes",
      classIds: [CLS_A_JS1],
      visibleToParents: true,
      allowDownload: true,
    },
  });
  assert.equal(okAdminFinalize.statusCode, 200);
  assert.equal(okAdminFinalize.json.approvalStatus, "approved");
  assert.equal(state.uploadIntents.get(validAdminIntent.json.resourceId).status, "finalized");
  const js1BookId = okAdminFinalize.json.resource.id;

  // 3. Teacher upload scoping: blocked on unassigned SS 2, blocked on all_students, allowed on assigned JS 1 -> pending_review
  const teacherBlockedClass = await callLearn(teacherA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_A_PQ, filename: "ss2.pdf", mimeType: "application/pdf", fileSizeBytes: 50000, audienceScope: "specific_classes", classIds: [CLS_A_SS2] },
  });
  assert.equal(teacherBlockedClass.statusCode, 403);

  const teacherBlockedAll = await callLearn(teacherA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_A_PQ, filename: "all.pdf", mimeType: "application/pdf", fileSizeBytes: 50000, audienceScope: "all_students" },
  });
  assert.equal(teacherBlockedAll.statusCode, 403);

  // Teacher uploads JS 1 Past Question Paper -> enters pending_review
  const pqIntent = await callLearn(teacherA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_A_PQ, filename: "JS1 Maths 2025 Term 1.pdf", mimeType: "application/pdf", fileSizeBytes: 85000, audienceScope: "specific_classes", classIds: [CLS_A_JS1] },
  });
  assert.equal(pqIntent.statusCode, 200);
  state.storageObjects.set(pqIntent.json.storagePath, { size: 85000, mimeType: "application/pdf", isValidPdfSignature: true });
  const pqFinal = await callLearn(teacherA, {
    method: "POST",
    body: {
      action: "finalize_upload",
      resourceId: pqIntent.json.resourceId,
      storagePath: pqIntent.json.storagePath,
      collectionId: COL_A_PQ,
      filename: "JS1 Maths 2025 Term 1.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 85000,
      title: "JS 1 Mathematics First Term 2025 Paper",
      resourceType: "past_question",
      documentRole: "question_paper",
      educationLevel: "junior_secondary",
      subjectName: "Mathematics",
      academicYear: "2025",
      termLabel: "First Term",
      examType: "School Term Exam",
      audienceScope: "specific_classes",
      classIds: [CLS_A_JS1],
      visibleToParents: false,
    },
  });
  assert.equal(pqFinal.statusCode, 200);
  assert.equal(pqFinal.json.approvalStatus, "pending_review");
  const pqPaperId = pqFinal.json.resource.id;

  // Student in JS 1 CANNOT see pending_review paper yet
  const stuBeforeApprove = await callLearn(studentAJs1);
  assert.deepEqual(stuBeforeApprove.json.resources.map((r) => r.id), [js1BookId]);

  // Head Teacher approves teacher submission & uploads + links a Marking Scheme
  const approveRes = await callLearn(headA, {
    method: "POST",
    body: { action: "review_resource", resourceId: pqPaperId, decision: "approved" },
  });
  assert.equal(approveRes.statusCode, 200);

  const msIntent = await callLearn(headA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_A_PQ, filename: "JS1 Maths 2025 Marking Scheme.pdf", mimeType: "application/pdf", fileSizeBytes: 60000, audienceScope: "specific_classes", classIds: [CLS_A_JS1] },
  });
  state.storageObjects.set(msIntent.json.storagePath, { size: 60000, mimeType: "application/pdf", isValidPdfSignature: true });
  const msFinal = await callLearn(headA, {
    method: "POST",
    body: {
      action: "finalize_upload",
      resourceId: msIntent.json.resourceId,
      storagePath: msIntent.json.storagePath,
      collectionId: COL_A_PQ,
      filename: "JS1 Maths 2025 Marking Scheme.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 60000,
      title: "JS 1 Mathematics 2025 Marking Scheme",
      resourceType: "marking_scheme",
      documentRole: "marking_scheme",
      educationLevel: "junior_secondary",
      subjectName: "Mathematics",
      academicYear: "2025",
      audienceScope: "specific_classes",
      classIds: [CLS_A_JS1],
      linkedResourceId: pqPaperId,
      linkType: "marking_scheme",
    },
  });
  assert.equal(msFinal.statusCode, 200);
  const msId = msFinal.json.resource.id;

  // Admin uploads a teachers_only memo (students and parents must NEVER see it)
  const memoIntent = await callLearn(adminA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_A_EBOOKS, filename: "Teachers Guide.pdf", mimeType: "application/pdf", fileSizeBytes: 40000, audienceScope: "teachers_only" },
  });
  state.storageObjects.set(memoIntent.json.storagePath, { size: 40000, mimeType: "application/pdf", isValidPdfSignature: true });
  const memoFinal = await callLearn(adminA, {
    method: "POST",
    body: {
      action: "finalize_upload",
      resourceId: memoIntent.json.resourceId,
      storagePath: memoIntent.json.storagePath,
      collectionId: COL_A_EBOOKS,
      filename: "Teachers Guide.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 40000,
      title: "Internal Teachers Marking Guide",
      educationLevel: "junior_secondary",
      audienceScope: "teachers_only",
      visibleToParents: true, // server must strip visibleToParents on teachers_only!
    },
  });
  assert.equal(memoFinal.statusCode, 200);
  assert.equal(memoFinal.json.resource.visible_to_parents, false);
  const memoId = memoFinal.json.resource.id;

  // 4. Student class-level access & Past Questions linking & download policy enforcement
  const stuJs1Boot = await callLearn(studentAJs1);
  assert.equal(stuJs1Boot.statusCode, 200);
  const stuJs1Ids = stuJs1Boot.json.resources.map((r) => r.id);
  assert.ok(stuJs1Ids.includes(js1BookId));
  assert.ok(stuJs1Ids.includes(pqPaperId));
  assert.ok(stuJs1Ids.includes(msId));
  assert.ok(!stuJs1Ids.includes(memoId), "Student must never see teachers_only resource");

  // Linked Marking Scheme appears on Question Paper
  const pqFromStu = stuJs1Boot.json.resources.find((r) => r.id === pqPaperId);
  assert.equal(pqFromStu.linked_resources.length, 1);
  assert.equal(pqFromStu.linked_resources[0].resource_id, msId);

  // SS 2 student CANNOT see JS 1 specific books or request signed read URL for them
  const stuSs2Boot = await callLearn(studentASs2);
  assert.equal(stuSs2Boot.json.resources.length, 0);
  const stuSs2ReadBlocked = await callLearn(studentASs2, {
    method: "POST",
    body: { action: "read_url", resourceId: js1BookId },
  });
  assert.equal(stuSs2ReadBlocked.statusCode, 403);

  // Student CAN read in-app (read_url download:false) but CANNOT download when allow_student_downloads=false
  const stuReadOk = await callLearn(studentAJs1, {
    method: "POST",
    body: { action: "read_url", resourceId: js1BookId, download: false },
  });
  assert.equal(stuReadOk.statusCode, 200);
  assert.equal(stuReadOk.json.canDownload, false);
  const stuDownloadBlocked = await callLearn(studentAJs1, {
    method: "POST",
    body: { action: "read_url", resourceId: js1BookId, download: true },
  });
  assert.equal(stuDownloadBlocked.statusCode, 403);

  // 5. Cross-school tenant isolation: Activate School B, ensure Admin B still cannot access School A's resource
  const activateB = await callLearn(adminB, {
    method: "POST",
    body: { action: "set_entitlement", schoolId: SCHOOL_B, status: "active" },
    isPlatformOwner: true,
  });
  assert.equal(activateB.statusCode, 200);
  const crossTenantRead = await callLearn(adminB, {
    method: "POST",
    body: { action: "read_url", resourceId: js1BookId },
  });
  assert.equal(crossTenantRead.statusCode, 404);

  // 6. Parent visibility boundaries: disabled by default, then when enabled only shows visible_to_parents=true for linked child's class
  const parentDisabled = await callLearn(parentA);
  assert.equal(parentDisabled.statusCode, 200);
  assert.equal(parentDisabled.json.parentAccessEnabled, false);
  assert.equal(parentDisabled.json.resources.length, 0);
  const parentReadBlocked = await callLearn(parentA, {
    method: "POST",
    body: { action: "read_url", resourceId: js1BookId },
  });
  assert.equal(parentReadBlocked.statusCode, 403);

  // Admin enables allow_parent_access -> Parent sees js1BookId (visible_to_parents=true), NOT pqPaperId (false), NOT teachers_only memoId
  await callLearn(adminA, {
    method: "POST",
    body: { action: "update_settings", allowParentAccess: true },
  });
  const parentEnabled = await callLearn(parentA);
  assert.equal(parentEnabled.json.parentAccessEnabled, true);
  assert.deepEqual(parentEnabled.json.resources.map((r) => r.id), [js1BookId]);

  // 7. Multi-school student switching: deactivate School B again -> same student has active library in School A, locked in School B
  await callLearn(adminB, {
    method: "POST",
    body: { action: "set_entitlement", schoolId: SCHOOL_B, status: "inactive" },
    isPlatformOwner: true,
  });
  const multiInA = await callLearn(studentAJs1);
  const multiInB = await callLearn(studentMultiInB);
  assert.equal(multiInA.json.entitled, true);
  assert.equal(multiInB.json.entitled, false);
  assert.equal(multiInB.json.resources.length, 0);
});

test("SchoolFlow Learn: SQL migrations, Storage RLS, Standard billing isolation, and portal wiring contracts", () => {
  const schemaSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261224130000_schoolflow_learn_entitlements_and_schema.sql"),
    "utf8"
  );
  assert.match(schemaSql, /create table if not exists public\.school_learn_entitlements/i);
  assert.match(schemaSql, /create table if not exists public\.learn_collections/i);
  assert.match(schemaSql, /create table if not exists public\.learn_upload_intents/i);
  assert.match(schemaSql, /create table if not exists public\.learn_resources/i);
  assert.match(schemaSql, /create table if not exists public\.learn_resource_classes/i);
  assert.match(schemaSql, /create table if not exists public\.learn_resource_links/i);
  assert.match(schemaSql, /as restrictive/i);
  assert.match(schemaSql, /private\.schoolflow_has_school_role/i);
  assert.match(schemaSql, /private\.schoolflow_learn_access_allowed/i);
  assert.match(schemaSql, /private\.schoolflow_learn_upload_intent_authorized/i);
  assert.match(schemaSql, /schoolflow_reserve_learn_upload_intent/i);
  assert.match(schemaSql, /schoolflow_finalize_learn_upload/i);
  assert.match(schemaSql, /schoolflow_release_learn_upload_intent/i);
  assert.match(schemaSql, /schoolflow_seed_default_learn_collections/i);
  assert.match(schemaSql, /schoolflow_review_learn_resource/i);
  assert.match(schemaSql, /notify pgrst, 'reload schema'/i);
  // Ensure no invalid PostgreSQL schema-qualified SQL grammar keywords exist
  assert.doesNotMatch(schemaSql, /pg_catalog\.(coalesce|least|greatest)\s*\(/i);
  // Direct client INSERT on learn_resources must remain omitted
  assert.doesNotMatch(schemaSql, /create policy "learn_resources_insert_teacher"/i);

  const storageSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261224130500_schoolflow_learn_storage_bucket.sql"),
    "utf8"
  );
  assert.match(storageSql, /'schoolflow-learn-files'/);
  assert.match(storageSql, /public = false/i);
  assert.match(storageSql, /26214400/);
  assert.match(storageSql, /application\/pdf/);
  assert.match(storageSql, /private\.schoolflow_learn_upload_intent_authorized/i);
  assert.doesNotMatch(storageSql, /pg_catalog\.(coalesce|least|greatest)\s*\(/i);

  // Confirm Standard billing plans (₦10,000/mo, ₦70,000/yr) remain completely untouched
  const billingJs = fs.readFileSync(path.resolve("api/_lib/billing.js"), "utf8");
  assert.ok(billingJs.includes("priceNgn: 10000"));
  assert.ok(billingJs.includes("priceNgn: 70000"));

  // Confirm Staff, Student, and Parent portals + build + routing are wired
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('data-tab="learn"'));
  assert.ok(portalHtml.includes('id="learnLibraryRoot"'));

  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  assert.ok(parentHtml.includes('id="parentLearnNavBtn"'));
  assert.ok(parentHtml.includes('id="parentLearnRoot"'));

  const studentHtml = fs.readFileSync(path.resolve("student.html"), "utf8");
  assert.ok(studentHtml.includes('id="studentSchoolSwitcher"'));
  assert.ok(studentHtml.includes('id="studentLearnRoot"'));

  const learnUi = fs.readFileSync(path.resolve("src/learn-library.jsx"), "utf8");
  const readerUi = fs.readFileSync(path.resolve("src/learn-pdf-reader.jsx"), "utf8");
  assert.ok(readerUi.includes("/assets/pdf.worker.min.mjs"));
  assert.doesNotMatch(learnUi, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(readerUi, /SUPABASE_SERVICE_ROLE_KEY/);
});

test("SchoolFlow Learn: reading progress, page bookmarks, Personal Library cross-check, and document-role filtering", async () => {
  const {
    buildLearnReadingStorageKey,
    computeReadingProgressPercent,
    recordResourceProgress,
    toggleResourceBookmark,
    toggleResourceSaved,
    buildContinueLearningList,
    buildPersonalLibraryData,
    filterLearnResources,
    getLearnFirstName,
  } = await import("../src/learn-utils.js");

  assert.equal(getLearnFirstName("Adaeze Okonkwo", "student"), "Adaeze");
  assert.equal(getLearnFirstName("ada@school.edu.ng", "student"), "Scholar");
  assert.equal(getLearnFirstName("", "teacher"), "Teacher");

  // Scoped storage keys isolate different schools and users
  assert.notEqual(
    buildLearnReadingStorageKey("school-1", "user-a"),
    buildLearnReadingStorageKey("school-2", "user-a")
  );
  assert.notEqual(
    buildLearnReadingStorageKey("school-1", "user-a"),
    buildLearnReadingStorageKey("school-1", "user-b")
  );

  assert.equal(computeReadingProgressPercent(5, 20), 25);
  assert.equal(computeReadingProgressPercent(25, 20), 100);
  assert.equal(computeReadingProgressPercent(1, 0), 0);

  let state = {};
  state = recordResourceProgress(state, "res-1", {
    page: 12,
    totalPages: 48,
    openedAt: "2026-12-24T10:00:00.000Z",
  });
  state = toggleResourceBookmark(state, "res-1", 12);
  state = toggleResourceBookmark(state, "res-1", 4);
  state = toggleResourceSaved(state, "res-1", "2026-12-24T10:05:00.000Z");

  // Record progress on a second resource that the user later loses access to
  state = recordResourceProgress(state, "res-revoked", {
    page: 3,
    totalPages: 10,
    openedAt: "2026-12-24T11:00:00.000Z",
  });
  state = toggleResourceSaved(state, "res-revoked", "2026-12-24T11:01:00.000Z");

  const authorizedResources = [
    {
      id: "res-1",
      title: "Senior Mathematics Book 1",
      subject_name: "Mathematics",
      document_role: "primary",
      approval_status: "approved",
    },
    {
      id: "res-2",
      title: "2026 WAEC Maths Marking Scheme",
      subject_name: "Mathematics",
      document_role: "marking_scheme",
      approval_status: "approved",
    },
  ];

  const continueList = buildContinueLearningList(authorizedResources, state, 4);
  assert.equal(continueList.length, 1);
  assert.equal(continueList[0].resource.id, "res-1");
  assert.equal(continueList[0].lastPage, 12);
  assert.equal(continueList[0].percent, 25);

  const personal = buildPersonalLibraryData(authorizedResources, state);
  assert.deepEqual(personal.savedItems.map((i) => i.resource.id), ["res-1"]);
  assert.deepEqual(personal.bookmarkedPages.map((b) => b.page), [4, 12]);
  assert.deepEqual(personal.recentItems.map((i) => i.resource.id), ["res-1"]);

  // Toggle bookmark off removes page cleanly
  state = toggleResourceBookmark(state, "res-1", 4);
  const personalAfterUnbookmark = buildPersonalLibraryData(authorizedResources, state);
  assert.deepEqual(personalAfterUnbookmark.bookmarkedPages.map((b) => b.page), [12]);

  // Document role filtering works in filterLearnResources
  const schemesOnly = filterLearnResources(authorizedResources, { documentRole: "marking_scheme" });
  assert.deepEqual(schemesOnly.map((r) => r.id), ["res-2"]);
});

test("SchoolFlow Learn: Scripture Library (Bible/Quran index), Practical Lessons hub, and upgraded PDF reader contracts", async () => {
  const { BIBLE_BOOKS_INDEX, QURAN_SURAHS_INDEX } = await import("../src/learn-scripture-index.js");
  assert.equal(BIBLE_BOOKS_INDEX.length, 66);
  assert.equal(BIBLE_BOOKS_INDEX.filter((b) => b.testament === "Old Testament").length, 39);
  assert.equal(BIBLE_BOOKS_INDEX.filter((b) => b.testament === "New Testament").length, 27);
  assert.equal(QURAN_SURAHS_INDEX.length, 114);
  assert.equal(QURAN_SURAHS_INDEX[0].name, "Al-Fatihah");
  assert.equal(QURAN_SURAHS_INDEX[113].name, "An-Nas");

  const scriptureHub = fs.readFileSync(path.resolve("src/learn-scripture-hub.jsx"), "utf8");
  assert.ok(scriptureHub.includes("Open Bible Reader"));
  assert.ok(scriptureHub.includes("Open Quran Reader"));
  assert.ok(scriptureHub.includes("Licensed Scripture Text Backend Not Connected Yet"));
  assert.doesNotMatch(scriptureHub, /SUPABASE_SERVICE_ROLE_KEY/);

  const practicalHub = fs.readFileSync(path.resolve("src/learn-practical-hub.jsx"), "utf8");
  assert.ok(practicalHub.includes("Video Streaming Backend Not Yet Connected"));
  assert.doesNotMatch(practicalHub, /<video/i);
  assert.doesNotMatch(practicalHub, /SUPABASE_SERVICE_ROLE_KEY/);

  const readerUi = fs.readFileSync(path.resolve("src/learn-pdf-reader.jsx"), "utf8");
  assert.ok(readerUi.includes("initialPage"));
  assert.ok(readerUi.includes("onToggleBookmark"));
  assert.ok(readerUi.includes("onProgressChange"));
  assert.ok(readerUi.includes("Bookmarked Pages"));

  const learnUi = fs.readFileSync(path.resolve("src/learn-library.jsx"), "utf8");
  assert.ok(learnUi.includes("Continue Learning"));
  assert.ok(learnUi.includes("Personal Library"));
  assert.ok(learnUi.includes("Learning History"));
  assert.ok(learnUi.includes("Class Assignments"));
  assert.ok(learnUi.includes("E-books &amp; Textbooks"));
  assert.ok(learnUi.includes("Past Questions &amp; Test Papers"));
  assert.ok(learnUi.includes("Practical Lessons"));
  assert.ok(learnUi.includes("Scripture Library"));
});

test("Student Dashboard API: enforces GET-only, Bearer auth, student-only RBAC, and strict student/school scoping", async () => {
  const { handleStudentDashboardRequest } = await import("../api/_lib/student-dashboard.js");

  // 1. Rejects non-GET methods with 405
  const postRes = makeRes();
  await handleStudentDashboardRequest(
    makeReq({ method: "POST", url: "/api/student/dashboard", headers: {} }),
    postRes
  );
  assert.equal(postRes.out.statusCode, 405);

  // 2. Rejects unauthenticated requests with 401
  const unauthRes = makeRes();
  await handleStudentDashboardRequest(
    makeReq({ method: "GET", url: "/api/student/dashboard", headers: {} }),
    unauthRes
  );
  assert.equal(unauthRes.out.statusCode, 401);

  // 3. Rejects non-student staff account (403) when no student_user_links row exists
  const schoolId = "11111111-1111-4111-8111-111111111111";
  const studentId = "22222222-2222-4222-8222-222222222222";
  const classId = "33333333-3333-4333-8333-333333333333";

  await withMockFetch(
    async (url) => {
      if (url.includes("/auth/v1/user")) {
        return jsonResponse({ id: "staff-user-1", email: "teacher@school.edu.ng" });
      }
      if (url.includes("/rest/v1/student_user_links")) {
        return jsonResponse([]);
      }
      return jsonResponse([]);
    },
    async () => {
      const staffRes = makeRes();
      await handleStudentDashboardRequest(
        makeReq({
          method: "GET",
          url: "/api/student/dashboard",
          headers: { authorization: "Bearer valid-staff-token-1234567890" },
        }),
        staffRes
      );
      assert.equal(staffRes.out.statusCode, 403);
    }
  );

  // 4. Verified student receives strictly own scoped records and filters out staff-only announcements & cancelled meetings
  await withMockFetch(
    async (url) => {
      if (url.includes("/auth/v1/user")) {
        return jsonResponse({ id: "stu-user-1", email: "ada@school.edu.ng" });
      }
      if (url.includes("/rest/v1/student_user_links")) {
        return jsonResponse([{ school_id: schoolId, student_id: studentId, status: "active" }]);
      }
      if (url.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
        return jsonResponse([{ school_id: schoolId, school_name: "Unity Academy", role_key: "student" }]);
      }
      if (url.includes("/rest/v1/rpc/schoolflow_my_school_id")) {
        return jsonResponse(schoolId);
      }
      if (url.includes("/rest/v1/students?")) {
        return jsonResponse([
          {
            id: studentId,
            school_id: schoolId,
            class_id: classId,
            full_name: "Adaeze Okafor",
            student_code: "UA-2026-014",
            active: true,
            admission_status: "admitted",
          },
        ]);
      }
      if (url.includes("/rest/v1/schools?")) {
        return jsonResponse([{ id: schoolId, name: "Unity Academy" }]);
      }
      if (url.includes("/rest/v1/classes?")) {
        return jsonResponse([{ id: classId, name: "JSS 2A", teacher_id: "teacher-1" }]);
      }
      if (url.includes("/rest/v1/profiles?")) {
        return jsonResponse([{ id: "teacher-1", full_name: "Mr. Ibrahim Bello" }]);
      }
      if (url.includes("/rest/v1/class_timetables?")) {
        return jsonResponse([
          { id: "tt-1", class_id: classId, day_of_week: "Monday", start_time: "08:00", end_time: "08:45", subject: "Mathematics" },
        ]);
      }
      if (url.includes("/rest/v1/class_homework?")) {
        return jsonResponse([
          { id: "hw-1", class_id: classId, subject: "Mathematics", title: "Algebra Ex. 4", due_date: "2026-12-30" },
        ]);
      }
      if (url.includes("/rest/v1/homework_submissions?")) {
        return jsonResponse([]);
      }
      if (url.includes("/rest/v1/student_results?")) {
        return jsonResponse([
          { id: "res-1", student_id: studentId, subject: "Mathematics", academic_year: "2026/2027", term: "First Term", percentage: 84, grade: "A" },
        ]);
      }
      if (url.includes("/rest/v1/attendance_records?")) {
        return jsonResponse([
          { id: "att-1", student_id: studentId, status: "present", marked_at: "2026-12-20T08:05:00Z" },
        ]);
      }
      if (url.includes("/rest/v1/announcements?")) {
        return jsonResponse([
          { id: "ann-all", school_id: schoolId, title: "Term Closing Assembly", body: "Friday 10am", audience: "all", active: true },
          { id: "ann-staff", school_id: schoolId, title: "Staff Payroll Notice", body: "Confidential", audience: "staff", active: true },
        ]);
      }
      if (url.includes("/rest/v1/school_meetings?")) {
        return jsonResponse([
          { id: "m-ok", school_id: schoolId, title: "JSS 2A Revision", class_id: classId, status: "scheduled", audience_type: "class_parents" },
          { id: "m-other", school_id: schoolId, title: "Other Student 1-on-1", student_id: "99999999-9999-4999-8999-999999999999", status: "scheduled" },
        ]);
      }
      return jsonResponse([]);
    },
    async () => {
      const okRes = makeRes();
      await handleStudentDashboardRequest(
        makeReq({
          method: "GET",
          url: "/api/student/dashboard",
          headers: {
            authorization: "Bearer valid-student-token-1234567890",
            "x-schoolflow-school-id": schoolId,
          },
        }),
        okRes
      );
      assert.equal(okRes.out.statusCode, 200);
      assert.equal(okRes.out.json.student.fullName, "Adaeze Okafor");
      assert.equal(okRes.out.json.student.className, "JSS 2A");
      assert.equal(okRes.out.json.student.classTeacherName, "Mr. Ibrahim Bello");
      assert.equal(okRes.out.json.announcements.length, 1);
      assert.equal(okRes.out.json.announcements[0].id, "ann-all");
      assert.equal(okRes.out.json.meetings.length, 1);
      assert.equal(okRes.out.json.meetings[0].id, "m-ok");
    }
  );
});

test("Student Dashboard helpers: timetable, assignments status, attendance summary, results grouping, and defensive scoping", async () => {
  const {
    getTodaysTimetable,
    groupWeeklyTimetable,
    buildStudentAssignmentsList,
    summarizeStudentAttendance,
    summarizeStudentResults,
    filterPayloadToStudent,
  } = await import("../src/student-dashboard-utils.js");

  const mondayDate = new Date("2026-12-21T09:00:00Z"); // Monday
  const timetables = [
    { id: "p2", day_of_week: "Monday", start_time: "09:30", end_time: "10:15", subject: "English" },
    { id: "p1", day_of_week: "Monday", start_time: "08:00", end_time: "08:45", subject: "Mathematics" },
    { id: "p3", day_of_week: "Tuesday", start_time: "08:00", end_time: "08:45", subject: "Physics" },
  ];
  const todayTt = getTodaysTimetable(timetables, mondayDate);
  assert.equal(todayTt.dayName, "Monday");
  assert.equal(todayTt.isWeekend, false);
  assert.deepEqual(todayTt.periods.map((p) => p.subject), ["Mathematics", "English"]);

  const weekly = groupWeeklyTimetable(timetables);
  assert.equal(weekly.length, 5);
  assert.equal(weekly[0].periods.length, 2);
  assert.equal(weekly[1].periods.length, 1);

  const assignments = buildStudentAssignmentsList({
    todayIso: "2026-12-25",
    homework: [
      { id: "hw-over", subject: "Maths", title: "Fraction Sheet", due_date: "2026-12-20" },
      { id: "hw-soon", subject: "English", title: "Essay Draft", due_date: "2026-12-28" },
      { id: "hw-done", subject: "Biology", title: "Cell Diagram", due_date: "2026-12-22" },
    ],
    submissions: [
      { homework_id: "hw-done", student_id: "stu-1", status: "graded", score: 18, teacher_note: "Well labelled" },
    ],
  });
  assert.equal(assignments[0].id, "hw-over");
  assert.equal(assignments[0].state, "overdue");
  assert.equal(assignments[1].id, "hw-soon");
  assert.equal(assignments[1].state, "pending");
  assert.equal(assignments[2].id, "hw-done");
  assert.equal(assignments[2].state, "graded");
  assert.equal(assignments[2].score, 18);

  const att = summarizeStudentAttendance([
    { status: "present" },
    { status: "present" },
    { status: "late" },
    { status: "absent" },
  ]);
  assert.equal(att.total, 4);
  assert.equal(att.attended, 3);
  assert.equal(att.rate, 75);

  const resSummary = summarizeStudentResults([
    { subject: "Maths", academic_year: "2026/2027", term: "First Term", percentage: 80 },
    { subject: "English", academic_year: "2026/2027", term: "First Term", percentage: 70 },
  ]);
  assert.equal(resSummary.overallAverage, 75);
  assert.equal(resSummary.terms[0].average, 75);

  const filtered = filterPayloadToStudent(
    {
      results: [
        { id: "r1", student_id: "stu-1", school_id: "sch-1" },
        { id: "r2", student_id: "stu-other", school_id: "sch-1" },
      ],
      attendance: [
        { id: "a1", student_id: "stu-1", school_id: "sch-1" },
        { id: "a2", student_id: "stu-1", school_id: "sch-other" },
      ],
      homeworkSubmissions: [],
    },
    "stu-1",
    "sch-1"
  );
  assert.deepEqual(filtered.results.map((r) => r.id), ["r1"]);
  assert.deepEqual(filtered.attendance.map((a) => a.id), ["a1"]);
});

test("Staff Role Dashboards: Admin Operational Priorities respects RBAC & Teacher Daily Workspace scopes strictly to teacher classes", async () => {
  const {
    buildAdminOperationalOverview,
    buildTeacherDailyWorkspace,
    renderRoleWorkspacePanelHtml,
  } = await import("../src/dashboard-role-views.js");

  const classes = [
    { id: "cls-1", name: "JSS 1A", teacher_id: "t-1" },
    { id: "cls-2", name: "JSS 2B", teacher_id: "t-2" },
  ];
  const students = [
    { id: "s1", class_id: "cls-1", active: true, admission_status: "admitted" },
    { id: "s2", class_id: "cls-2", active: true, admission_status: "admitted" },
    { id: "s3", class_id: "cls-1", active: false, admission_status: "pending" },
  ];

  // Admin sees admissions, unmarked classes, pending proofs, and fee balances
  const adminOps = buildAdminOperationalOverview({
    role: "admin",
    classes,
    students,
    sessions: [{ id: "sess-1", class_id: "cls-1", attendance_date: "2026-12-25" }],
    records: [{ session_id: "sess-1", status: "absent" }],
    feeSummary: { outstanding: 120000, unpaidCount: 2, partCount: 1 },
    pendingFeeProofs: [{ id: "p1", status: "pending" }],
    todayIso: "2026-12-25",
  });
  assert.equal(adminOps.pendingAdmissions, 1);
  assert.equal(adminOps.unmarkedClassesToday.length, 1);
  assert.equal(adminOps.unmarkedClassesToday[0].id, "cls-2");
  assert.equal(adminOps.pendingProofCount, 1);
  assert.equal(adminOps.outstandingBalance, 120000);

  // Head teacher does NOT receive admin-only fee balances or fee proof tasks
  const headOps = buildAdminOperationalOverview({
    role: "head_teacher",
    classes,
    students,
    sessions: [],
    records: [],
    feeSummary: { outstanding: 120000, unpaidCount: 2, partCount: 1 },
    pendingFeeProofs: [{ id: "p1", status: "pending" }],
    todayIso: "2026-12-25",
  });
  assert.equal(headOps.pendingProofCount, 0);
  assert.equal(headOps.outstandingBalance, 0);
  assert.ok(!headOps.tasks.some((t) => t.tab === "fees"));

  // Teacher daily workspace scopes strictly to t-1's class (cls-1) and excludes admin controls
  const teacherWs = buildTeacherDailyWorkspace({
    userId: "t-1",
    teacherName: "Mrs. Adeyemi",
    classes,
    students,
    sessions: [{ id: "sess-1", class_id: "cls-1", attendance_date: "2026-12-25" }],
    results: [
      { class_id: "cls-1", percentage: 78 },
      { class_id: "cls-2", percentage: 40 },
    ],
    timetables: [
      { id: "tt-1", class_id: "cls-1", day_of_week: "Monday", start_time: "08:00", end_time: "08:45", subject: "Maths", teacher_id: "t-1" },
      { id: "tt-2", class_id: "cls-2", day_of_week: "Monday", start_time: "09:00", end_time: "09:45", subject: "Art", teacher_id: "t-2" },
    ],
    homework: [
      { id: "hw-1", class_id: "cls-1", subject: "Maths", title: "Worksheet 1", due_date: "2026-12-26" },
      { id: "hw-2", class_id: "cls-2", subject: "Art", title: "Sketching", due_date: "2026-12-26" },
    ],
    homeworkSubmissions: [],
    now: new Date("2026-12-21T09:00:00Z"), // Monday
    todayIso: "2026-12-25",
  });
  assert.deepEqual(teacherWs.classCards.map((c) => c.id), ["cls-1"]);
  assert.equal(teacherWs.classCards[0].avgPct, 78);
  assert.deepEqual(teacherWs.todaysLessons.map((l) => l.id), ["tt-1"]);
  assert.deepEqual(teacherWs.pendingHomeworkToMark.map((h) => h.id), ["hw-1"]);

  const teacherHtml = renderRoleWorkspacePanelHtml({ role: "teacher", teacherData: teacherWs });
  assert.ok(teacherHtml.includes("Today's Teaching Schedule"));
  assert.ok(teacherHtml.includes("My Assigned Classes"));
  assert.ok(teacherHtml.includes("Assignments to Mark"));
  assert.ok(!teacherHtml.includes('data-open-tab="fees"'));
  assert.ok(!teacherHtml.includes('data-open-tab="admissions"'));
});

test("Parent Portal: child-scoped homework & actionable alerts never leak sibling data", async () => {
  const { buildParentHomeworkSummary, buildParentActionableAlerts } = await import(
    "../src/parent-family-utils.js"
  );

  const children = [
    { id: "child-a", full_name: "Zainab Musa", class_id: "cls-a", class_name: "Primary 4" },
    { id: "child-b", full_name: "Yusuf Musa", class_id: "cls-b", class_name: "JSS 1" },
  ];
  const homework = [
    { id: "hw-a", class_id: "cls-a", subject: "English", title: "Reading Comprehension", due_date: "2026-12-28" },
    { id: "hw-b", class_id: "cls-b", subject: "Mathematics", title: "Overdue Geometry", due_date: "2026-12-10" },
  ];
  const fees = [
    { student_id: "child-a", amount_due: 50000, amount_paid: 50000 },
    { student_id: "child-b", amount_due: 75000, amount_paid: 20000 },
  ];

  // Focusing Child A must NEVER surface Child B's overdue homework or fee balance
  const childAHw = buildParentHomeworkSummary({
    children,
    selectedChildId: "child-a",
    homework,
    homeworkSubmissions: [],
    todayIso: "2026-12-25",
  });
  assert.equal(childAHw.total, 1);
  assert.equal(childAHw.overdueCount, 0);
  assert.equal(childAHw.items[0].studentId, "child-a");

  const childAAlerts = buildParentActionableAlerts({
    children,
    selectedChildId: "child-a",
    fees,
    attendance: [],
    homework,
    homeworkSubmissions: [],
    announcements: [],
    meetings: [],
    todayIso: "2026-12-25",
  });
  assert.ok(!childAAlerts.some((a) => a.id === "overdue_homework"));
  assert.ok(!childAAlerts.some((a) => a.id === "fee_balance"));

  // Focusing Child B surfaces Child B's overdue homework & fee balance
  const childBAlerts = buildParentActionableAlerts({
    children,
    selectedChildId: "child-b",
    fees,
    attendance: [],
    homework,
    homeworkSubmissions: [],
    announcements: [],
    meetings: [],
    todayIso: "2026-12-25",
  });
  assert.ok(childBAlerts.some((a) => a.id === "overdue_homework"));
  assert.ok(childBAlerts.some((a) => a.id === "fee_balance"));
});

test("Global UI/UX contracts: Student Portal shell, mobile navs, routes, palette tokens, and accessibility", () => {
  const studentHtml = fs.readFileSync(path.resolve("student.html"), "utf8");
  for (const id of [
    "studentSchoolSwitcher",
    "studentLearnRoot",
    "studentSidebar",
    "studentMobileBottomNav",
    "student-tab-home",
    "student-tab-timetable",
    "student-tab-assignments",
    "student-tab-results",
    "student-tab-attendance",
    "student-tab-learn",
    "student-tab-notices",
    "student-tab-profile",
  ]) {
    assert.ok(studentHtml.includes(`id="${id}"`), `student.html missing #${id}`);
  }

  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('id="overviewRoleWorkspace"'));
  assert.ok(portalHtml.includes('id="staffMobileBottomNav"'));

  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  assert.ok(parentHtml.includes('id="parentMobileNav"'));

  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.ok(css.includes("--sf-navy: #0f172a;"));
  assert.ok(css.includes("--sf-canvas: #f3f5f9;"));
  assert.ok(css.includes(":focus-visible"));
  assert.ok(css.includes("prefers-reduced-motion"));

  const vercelJson = fs.readFileSync(path.resolve("vercel.json"), "utf8");
  assert.ok(vercelJson.includes("/api/student/dashboard"));
  assert.ok(vercelJson.includes("/api/notifications"));
  const serverMjs = fs.readFileSync(path.resolve("server.mjs"), "utf8");
  assert.ok(serverMjs.includes("/api/student/dashboard"));
  assert.ok(serverMjs.includes("/api/notifications"));
});

test("Meeting-Start Notifications: audience recipient resolution & strict tenant isolation", async () => {
  const { resolveEligibleMeetingRecipientIds } = await import("../api/_lib/notifications.js");

  const schoolA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const schoolB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const classA1 = "11111111-1111-4111-8111-111111111111";
  const classA2 = "22222222-2222-4222-8222-222222222222";
  const studentA1 = "33333333-3333-4333-8333-333333333333";
  const studentA2 = "44444444-4444-4444-8444-444444444444";

  const universe = {
    staffUsers: [
      { user_id: "u-admin-a", school_id: schoolA, role: "admin" },
      { user_id: "u-head-a", school_id: schoolA, role: "head_teacher" },
      { user_id: "u-teacher-a1", school_id: schoolA, role: "teacher" },
      { user_id: "u-teacher-a2", school_id: schoolA, role: "teacher" },
      { user_id: "u-admin-b", school_id: schoolB, role: "admin" },
    ],
    guardians: [
      { school_id: schoolA, student_id: studentA1, class_id: classA1, guardian_user_id: "u-parent-a1", active: true },
      { school_id: schoolA, student_id: studentA2, class_id: classA2, guardian_user_id: "u-parent-a2", active: true },
      { school_id: schoolB, student_id: studentA1, class_id: classA1, guardian_user_id: "u-parent-b", active: true },
    ],
    studentUsers: [
      { school_id: schoolA, student_id: studentA1, class_id: classA1, user_id: "u-student-a1", active: true },
      { school_id: schoolA, student_id: studentA2, class_id: classA2, user_id: "u-student-a2", active: true },
      { school_id: schoolA, student_id: "stu-inactive", class_id: classA1, user_id: "u-student-inactive", active: false },
    ],
  };

  // 0. Non-live (scheduled) meeting never produces recipients
  assert.deepEqual(
    resolveEligibleMeetingRecipientIds({
      meeting: { school_id: schoolA, status: "scheduled", audience_type: "school_community", host_user_id: "u-admin-a" },
      actorUserId: "u-admin-a",
      ...universe,
    }),
    []
  );

  // 1. staff_only excludes parents, students, other schools, and the starter
  const staffOnlyIds = resolveEligibleMeetingRecipientIds({
    meeting: { school_id: schoolA, status: "live", audience_type: "staff_only", host_user_id: "u-admin-a" },
    actorUserId: "u-admin-a",
    ...universe,
  });
  assert.deepEqual(staffOnlyIds.sort(), ["u-head-a", "u-teacher-a1", "u-teacher-a2"]);

  // 2. class_parents reaches admins/head_teachers, assigned class teacher, class parents & class students — NOT classA2
  const classIds = resolveEligibleMeetingRecipientIds({
    meeting: { school_id: schoolA, status: "live", audience_type: "class_parents", class_id: classA1, host_user_id: "u-admin-a" },
    actorUserId: "u-admin-a",
    classTeacherIds: ["u-teacher-a1"],
    ...universe,
  });
  assert.deepEqual(classIds.sort(), ["u-head-a", "u-parent-a1", "u-student-a1", "u-teacher-a1"]);

  // 3. direct_parent reaches targeted parent — NOT other parents or students
  const directIds = resolveEligibleMeetingRecipientIds({
    meeting: {
      school_id: schoolA,
      status: "live",
      audience_type: "direct_parent",
      student_id: studentA1,
      target_user_id: "u-parent-a1",
      host_user_id: "u-admin-a",
    },
    actorUserId: "u-admin-a",
    ...universe,
  });
  assert.deepEqual(directIds.sort(), ["u-parent-a1"]);

  // 4. school_community reaches all staff, linked parents, and active linked students in School A ONLY
  const communityIds = resolveEligibleMeetingRecipientIds({
    meeting: { school_id: schoolA, status: "live", audience_type: "school_community", host_user_id: "u-admin-a" },
    actorUserId: "u-admin-a",
    ...universe,
  });
  assert.deepEqual(
    communityIds.sort(),
    ["u-head-a", "u-parent-a1", "u-parent-a2", "u-student-a1", "u-student-a2", "u-teacher-a1", "u-teacher-a2"]
  );
  assert.ok(!communityIds.includes("u-admin-b"));
  assert.ok(!communityIds.includes("u-parent-b"));
  assert.ok(!communityIds.includes("u-student-inactive"));
});

test("Meeting-Start Notifications E2E: all 8 multi-account scenarios (admin, teacher, parent, student, unrelated, late-open, refresh/dedupe, cross-school isolation)", async () => {
  const { handleMeetingsRequest, __resetFallbackMeetingsForTests } = await import("../api/_lib/meetings.js");
  const {
    handleNotificationsRequest,
    resolveEligibleMeetingRecipientIds,
    buildMeetingStartedNotificationPayload,
    __resetFallbackNotificationsForTests,
  } = await import("../api/_lib/notifications.js");
  const { createNotificationStateStore, sanitizeMeetingExternalUrl } = await import(
    "../src/notifications-center.js"
  );

  __resetFallbackMeetingsForTests();
  __resetFallbackNotificationsForTests();

  const schoolA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const schoolB = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const classA1 = "11111111-1111-4111-8111-111111111111";
  const classA2 = "22222222-2222-4222-8222-222222222222";
  const studentA1Id = "33333333-3333-4333-8333-333333333333";
  const studentA2Id = "44444444-4444-4444-8444-444444444444";

  const accounts = {
    "tok-admin-a-1234567890": {
      id: "u-admin-a",
      email: "admin@schoola.edu.ng",
      schoolId: schoolA,
      role: "admin",
      fullName: "Mrs. Bola Admin",
      portal: "staff",
    },
    "tok-teacher-a1-1234567890": {
      id: "u-teacher-a1",
      email: "teacher1@schoola.edu.ng",
      schoolId: schoolA,
      role: "teacher",
      fullName: "Mr. Chidi Okafor",
      portal: "staff",
    },
    "tok-teacher-a2-1234567890": {
      id: "u-teacher-a2",
      email: "teacher2@schoola.edu.ng",
      schoolId: schoolA,
      role: "teacher",
      fullName: "Ms. Kemi Ade",
      portal: "staff",
    },
    "tok-parent-a1-1234567890": {
      id: "u-parent-a1",
      email: "parent1@schoola.edu.ng",
      schoolId: schoolA,
      role: "parent",
      fullName: "Mr. Emeka Nwosu",
      portal: "parent",
      studentIds: [studentA1Id],
    },
    "tok-parent-a2-1234567890": {
      id: "u-parent-a2",
      email: "parent2@schoola.edu.ng",
      schoolId: schoolA,
      role: "parent",
      fullName: "Mrs. Halima Musa",
      portal: "parent",
      studentIds: [studentA2Id],
    },
    "tok-student-a1-1234567890": {
      id: "u-student-a1",
      email: "student1@schoola.edu.ng",
      schoolId: schoolA,
      role: "student",
      fullName: "Adaeze Nwosu",
      portal: "student",
      studentId: studentA1Id,
      classId: classA1,
    },
    "tok-student-a2-1234567890": {
      id: "u-student-a2",
      email: "student2@schoola.edu.ng",
      schoolId: schoolA,
      role: "student",
      fullName: "Yusuf Musa",
      portal: "student",
      studentId: studentA2Id,
      classId: classA2,
    },
    "tok-admin-b-1234567890": {
      id: "u-admin-b",
      email: "admin@schoolb.edu.ng",
      schoolId: schoolB,
      role: "admin",
      fullName: "Dr. Tunde OtherSchool",
      portal: "staff",
    },
  };

  // Simulated persistent Supabase database tables with RLS + idempotent unique index
  const dbMeetings = [];
  const dbNotifications = [];
  let seq = 1;

  const profilesTable = [
    { id: "u-admin-a", school_id: schoolA, role: "admin", full_name: "Mrs. Bola Admin" },
    { id: "u-teacher-a1", school_id: schoolA, role: "teacher", full_name: "Mr. Chidi Okafor" },
    { id: "u-teacher-a2", school_id: schoolA, role: "teacher", full_name: "Ms. Kemi Ade" },
    { id: "u-admin-b", school_id: schoolB, role: "admin", full_name: "Dr. Tunde OtherSchool" },
  ];
  const classesTable = [
    { id: classA1, school_id: schoolA, name: "JSS 2A", teacher_id: "u-teacher-a1" },
    { id: classA2, school_id: schoolA, name: "JSS 2B", teacher_id: "u-teacher-a2" },
  ];
  const studentsTable = [
    { id: studentA1Id, school_id: schoolA, class_id: classA1, full_name: "Adaeze Nwosu", active: true },
    { id: studentA2Id, school_id: schoolA, class_id: classA2, full_name: "Yusuf Musa", active: true },
  ];
  const guardiansTable = [
    { school_id: schoolA, student_id: studentA1Id, guardian_user_id: "u-parent-a1", guardian_name: "Mr. Emeka Nwosu" },
    { school_id: schoolA, student_id: studentA2Id, guardian_user_id: "u-parent-a2", guardian_name: "Mrs. Halima Musa" },
  ];
  const studentLinksTable = [
    { school_id: schoolA, student_id: studentA1Id, user_id: "u-student-a1", status: "active" },
    { school_id: schoolA, student_id: studentA2Id, user_id: "u-student-a2", status: "active" },
  ];

  function accountForHeaders(headers) {
    const authHeader = String(headers?.Authorization || headers?.authorization || "");
    const tok = authHeader.replace(/^Bearer\s+/i, "").trim();
    return accounts[tok] || null;
  }

  function parseEqParam(urlObj, name) {
    const raw = urlObj.searchParams.get(name) || "";
    return raw.startsWith("eq.") ? raw.slice(3) : "";
  }

  await withMockFetch(
    async (rawUrl, opts = {}) => {
      const urlObj = new URL(rawUrl);
      const pathName = urlObj.pathname;
      const method = String(opts.method || "GET").toUpperCase();
      const acct = accountForHeaders(opts.headers);
      const body = opts.body ? JSON.parse(opts.body) : null;

      if (pathName.endsWith("/auth/v1/user")) {
        if (!acct) return jsonResponse({ error: "unauthorized" }, 401);
        return jsonResponse({ id: acct.id, email: acct.email });
      }
      if (pathName.endsWith("/rest/v1/profiles")) {
        if (acct?.portal === "staff") {
          return jsonResponse(profilesTable.filter((p) => p.id === acct.id));
        }
        return jsonResponse([]);
      }
      if (pathName.endsWith("/rest/v1/rpc/schoolflow_my_school_memberships")) {
        if (!acct) return jsonResponse([]);
        return jsonResponse([
          {
            school_id: acct.schoolId,
            school_name: acct.schoolId === schoolA ? "Unity Academy" : "Horizon College",
            role_key: acct.role,
          },
        ]);
      }
      if (pathName.endsWith("/rest/v1/rpc/schoolflow_my_school_id")) {
        return jsonResponse(acct ? acct.schoolId : null);
      }
      if (pathName.endsWith("/rest/v1/student_guardians")) {
        const gUid = parseEqParam(urlObj, "guardian_user_id");
        if (gUid) return jsonResponse(guardiansTable.filter((g) => g.guardian_user_id === gUid));
        return jsonResponse(guardiansTable.filter((g) => g.school_id === acct?.schoolId));
      }
      if (pathName.endsWith("/rest/v1/student_user_links")) {
        const uid = parseEqParam(urlObj, "user_id");
        if (uid) return jsonResponse(studentLinksTable.filter((l) => l.user_id === uid && l.status === "active"));
        return jsonResponse(studentLinksTable.filter((l) => l.school_id === acct?.schoolId));
      }
      if (pathName.endsWith("/rest/v1/classes")) {
        const cid = parseEqParam(urlObj, "id");
        if (cid) return jsonResponse(classesTable.filter((c) => c.id === cid));
        const tid = parseEqParam(urlObj, "teacher_id");
        if (tid) return jsonResponse(classesTable.filter((c) => c.teacher_id === tid));
        return jsonResponse(classesTable.filter((c) => c.school_id === acct?.schoolId));
      }
      if (pathName.endsWith("/rest/v1/students")) {
        const sid = parseEqParam(urlObj, "id");
        if (sid) return jsonResponse(studentsTable.filter((s) => s.id === sid));
        return jsonResponse(studentsTable.filter((s) => s.school_id === acct?.schoolId));
      }

      // Simulated school_meetings CRUD
      if (pathName.endsWith("/rest/v1/school_meetings")) {
        if (method === "GET") {
          const sid = parseEqParam(urlObj, "school_id");
          const mid = parseEqParam(urlObj, "id");
          let rows = dbMeetings.filter((m) => (!sid || m.school_id === sid) && (!mid || m.id === mid));
          return jsonResponse(rows);
        }
        if (method === "POST") {
          const row = {
            id: `00000000-0000-4000-8000-${String(seq++).padStart(12, "0")}`,
            created_at: new Date().toISOString(),
            ...body,
          };
          dbMeetings.unshift(row);
          return jsonResponse([row], 201);
        }
        if (method === "PATCH") {
          const mid = parseEqParam(urlObj, "id");
          const sid = parseEqParam(urlObj, "school_id");
          const idx = dbMeetings.findIndex((m) => m.id === mid && m.school_id === sid);
          if (idx === -1) return jsonResponse([], 200);
          dbMeetings[idx] = { ...dbMeetings[idx], ...body };
          return jsonResponse([dbMeetings[idx]], 200);
        }
      }

      // Simulated SECURITY DEFINER fan-out RPC (mirrors SQL migration 20261226100000)
      if (pathName.endsWith("/rest/v1/rpc/schoolflow_dispatch_meeting_started_notifications")) {
        const meeting = dbMeetings.find((m) => m.id === body?.p_meeting_id);
        if (!meeting || meeting.status !== "live") return jsonResponse(0);
        const classByStudentId = new Map(studentsTable.map((s) => [s.id, s.class_id]));
        const classTeacherIds = classesTable
          .filter((c) => c.school_id === meeting.school_id && c.id === meeting.class_id && c.teacher_id)
          .map((c) => c.teacher_id);
        const recipients = resolveEligibleMeetingRecipientIds({
          meeting,
          actorUserId: acct?.id || "",
          staffUsers: profilesTable.map((p) => ({ user_id: p.id, school_id: p.school_id, role: p.role })),
          classTeacherIds,
          guardians: guardiansTable.map((g) => ({
            ...g,
            class_id: classByStudentId.get(g.student_id) || "",
            active: true,
          })),
          studentUsers: studentLinksTable.map((l) => ({
            ...l,
            class_id: classByStudentId.get(l.student_id) || "",
            active: l.status === "active",
          })),
        });
        let inserted = 0;
        for (const uid of recipients) {
          const dup = dbNotifications.some(
            (n) =>
              n.school_id === meeting.school_id &&
              n.recipient_user_id === uid &&
              n.event_type === "meeting_started" &&
              n.entity_id === meeting.id
          );
          if (dup) continue;
          const payload = buildMeetingStartedNotificationPayload(meeting, uid);
          dbNotifications.unshift({
            id: `10000000-0000-4000-8000-${String(seq++).padStart(12, "0")}`,
            ...payload,
            is_read: false,
            read_at: null,
            dismissed_at: null,
            created_at: new Date().toISOString(),
          });
          inserted += 1;
        }
        return jsonResponse(inserted);
      }

      // Simulated school_notifications table with strict RLS (recipient_user_id = auth.uid() AND school_id)
      if (pathName.endsWith("/rest/v1/school_notifications")) {
        if (!acct) return jsonResponse({ error: "unauthorized" }, 401);
        const sid = parseEqParam(urlObj, "school_id");
        const uid = parseEqParam(urlObj, "recipient_user_id");
        const nid = parseEqParam(urlObj, "id");

        if (method === "GET") {
          const rows = dbNotifications.filter(
            (n) =>
              n.recipient_user_id === acct.id &&
              n.school_id === acct.schoolId &&
              (!sid || n.school_id === sid) &&
              (!uid || n.recipient_user_id === uid) &&
              (!urlObj.searchParams.get("dismissed_at") || n.dismissed_at === null)
          );
          return jsonResponse(rows);
        }
        if (method === "PATCH") {
          const updated = [];
          for (const n of dbNotifications) {
            if (n.recipient_user_id !== acct.id || n.school_id !== acct.schoolId) continue;
            if (nid && n.id !== nid) continue;
            if (sid && n.school_id !== sid) continue;
            if (uid && n.recipient_user_id !== uid) continue;
            Object.assign(n, body);
            updated.push(n);
          }
          return jsonResponse(updated);
        }
      }

      return jsonResponse([]);
    },
    async () => {
      async function apiCall(handler, { method = "GET", url, token, schoolId, portal, body }) {
        const headers = { authorization: `Bearer ${token}` };
        if (schoolId) headers["x-schoolflow-school-id"] = schoolId;
        if (portal) headers["x-schoolflow-portal"] = portal;
        const res = makeRes();
        await handler(makeReq({ method, url, headers, body }), res);
        return res.out;
      }

      // ── SCENARIO 1: Admin creates a scheduled class_parents meeting (no alerts yet), then starts it ──
      const created = await apiCall(handleMeetingsRequest, {
        method: "POST",
        url: "/api/meetings",
        token: "tok-admin-a-1234567890",
        schoolId: schoolA,
        body: {
          action: "create",
          title: "JSS 2A Exam Readiness Briefing",
          audienceType: "class_parents",
          classId: classA1,
          callMode: "video",
          scheduledFor: new Date(Date.now() + 3600000).toISOString(),
          startNow: false,
        },
      });
      assert.equal(created.statusCode, 201);
      assert.equal(created.json.meeting.status, "scheduled");
      assert.equal(dbNotifications.length, 0, "Scheduled meeting must NOT dispatch live notifications yet");

      const started = await apiCall(handleMeetingsRequest, {
        method: "POST",
        url: "/api/meetings",
        token: "tok-admin-a-1234567890",
        schoolId: schoolA,
        body: { action: "start", id: created.json.meeting.id },
      });
      assert.equal(started.statusCode, 200);
      assert.equal(started.json.meeting.status, "live");
      assert.equal(started.json.notifications.recipientsNotified, 3, "Should notify teacherA1, parentA1, studentA1");

      // ── SCENARIO 2: Teacher receives the notification in Staff Portal ──
      const teacherNotifs = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
      });
      assert.equal(teacherNotifs.statusCode, 200);
      assert.equal(teacherNotifs.json.unreadCount, 1);
      assert.equal(teacherNotifs.json.notifications.length, 1);
      assert.equal(teacherNotifs.json.notifications[0].event_type, "meeting_started");
      assert.equal(teacherNotifs.json.notifications[0].metadata.meetingTitle, "JSS 2A Exam Readiness Briefing");
      assert.equal(teacherNotifs.json.notifications[0].metadata.hostName, "Mrs. Bola Admin");
      assert.equal(teacherNotifs.json.notifications[0].metadata.meetingId, created.json.meeting.id);

      // ── SCENARIO 3: Parent included in the audience receives the notification ──
      const parentNotifs = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-parent-a1-1234567890",
        schoolId: schoolA,
      });
      assert.equal(parentNotifs.statusCode, 200);
      assert.equal(parentNotifs.json.unreadCount, 1);
      assert.equal(parentNotifs.json.notifications[0].entity_id, created.json.meeting.id);

      // ── SCENARIO 4: Student included in the audience receives the notification & can list live meeting ──
      const studentNotifs = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-student-a1-1234567890",
        schoolId: schoolA,
        portal: "student",
      });
      assert.equal(studentNotifs.statusCode, 200);
      assert.equal(studentNotifs.json.unreadCount, 1);
      assert.equal(studentNotifs.json.notifications[0].entity_id, created.json.meeting.id);

      const studentMeetings = await apiCall(handleMeetingsRequest, {
        url: "/api/meetings",
        token: "tok-student-a1-1234567890",
        schoolId: schoolA,
        portal: "student",
      });
      assert.equal(studentMeetings.statusCode, 200);
      assert.equal(studentMeetings.json.meetings.length, 1);
      assert.equal(studentMeetings.json.meetings[0].status, "live");

      // ── SCENARIO 5: Unrelated users (starter, other class teacher/parent/student) receive ZERO notifications ──
      for (const [label, tok, portal] of [
        ["Starter admin", "tok-admin-a-1234567890", undefined],
        ["Other class teacher", "tok-teacher-a2-1234567890", undefined],
        ["Other class parent", "tok-parent-a2-1234567890", undefined],
        ["Other class student", "tok-student-a2-1234567890", "student"],
      ]) {
        const res = await apiCall(handleNotificationsRequest, {
          url: "/api/notifications",
          token: tok,
          schoolId: schoolA,
          portal,
        });
        assert.equal(res.statusCode, 200);
        assert.equal(res.json.notifications.length, 0, `${label} should receive 0 notifications`);
      }

      // Also verify staff_only instant meeting notifies staff ONLY (never parents or students)
      const staffInstant = await apiCall(handleMeetingsRequest, {
        method: "POST",
        url: "/api/meetings",
        token: "tok-admin-a-1234567890",
        schoolId: schoolA,
        body: {
          action: "create",
          title: "Confidential Staff Briefing",
          audienceType: "staff_only",
          callMode: "audio",
          startNow: true,
        },
      });
      assert.equal(staffInstant.statusCode, 201);
      assert.equal(staffInstant.json.meeting.status, "live");
      const teacher2AfterStaff = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-teacher-a2-1234567890",
        schoolId: schoolA,
      });
      assert.equal(teacher2AfterStaff.json.notifications.length, 1);
      const parent1AfterStaff = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-parent-a1-1234567890",
        schoolId: schoolA,
      });
      assert.equal(parent1AfterStaff.json.notifications.length, 1, "Parent must NOT receive staff_only meeting alert");

      // ── SCENARIO 6: Recipient opens portal AFTER meeting started, sees unread alert, marks read & dismisses ──
      const parentLateNotifId = parent1AfterStaff.json.notifications[0].id;
      const markReadRes = await apiCall(handleNotificationsRequest, {
        method: "POST",
        url: "/api/notifications",
        token: "tok-parent-a1-1234567890",
        schoolId: schoolA,
        body: { action: "mark_read", notificationId: parentLateNotifId },
      });
      assert.equal(markReadRes.statusCode, 200);
      const parentAfterRead = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-parent-a1-1234567890",
        schoolId: schoolA,
      });
      assert.equal(parentAfterRead.json.unreadCount, 0);
      assert.equal(parentAfterRead.json.notifications[0].is_read, true);

      const dismissRes = await apiCall(handleNotificationsRequest, {
        method: "POST",
        url: "/api/notifications",
        token: "tok-parent-a1-1234567890",
        schoolId: schoolA,
        body: { action: "dismiss", notificationId: parentLateNotifId },
      });
      assert.equal(dismissRes.statusCode, 200);
      const parentAfterDismiss = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-parent-a1-1234567890",
        schoolId: schoolA,
      });
      assert.equal(parentAfterDismiss.json.notifications.length, 0);

      // ── SCENARIO 7: Repeated start, page refresh, and reconnect do NOT create duplicate notifications or popups ──
      const secondStart = await apiCall(handleMeetingsRequest, {
        method: "POST",
        url: "/api/meetings",
        token: "tok-admin-a-1234567890",
        schoolId: schoolA,
        body: { action: "start", id: created.json.meeting.id },
      });
      assert.equal(secondStart.statusCode, 200);
      assert.equal(secondStart.json.notifications.recipientsNotified, 0, "Already-live meeting must not re-dispatch");

      const teacherAfterRedundantStart = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
      });
      const classMeetingNotifsForTeacher = teacherAfterRedundantStart.json.notifications.filter(
        (n) => n.entity_id === created.json.meeting.id
      );
      assert.equal(classMeetingNotifsForTeacher.length, 1, "No duplicate notification records after repeated start");

      // Simulate client refresh + reconnect using persisted sessionStorage
      const memStorageMap = new Map();
      const mockSessionStorage = {
        getItem: (k) => (memStorageMap.has(k) ? memStorageMap.get(k) : null),
        setItem: (k, v) => memStorageMap.set(k, String(v)),
      };
      const storeSession1 = createNotificationStateStore({
        storage: mockSessionStorage,
        storageKey: `sf_notif_alerted:${schoolA}:u-teacher-a1`,
      });
      storeSession1.setItems(teacherAfterRedundantStart.json.notifications);
      const liveItem = classMeetingNotifsForTeacher[0];
      assert.equal(storeSession1.shouldPopAlert(liveItem), true, "First delivery pops live banner");
      storeSession1.markAlertPopped(liveItem);

      // Simulate duplicate Realtime event + page refresh creating a fresh store instance
      storeSession1.upsertItem(liveItem);
      assert.equal(storeSession1.getItems().length, teacherAfterRedundantStart.json.notifications.length);
      const storeAfterRefresh = createNotificationStateStore({
        storage: mockSessionStorage,
        storageKey: `sf_notif_alerted:${schoolA}:u-teacher-a1`,
      });
      storeAfterRefresh.setItems(teacherAfterRedundantStart.json.notifications);
      assert.equal(
        storeAfterRefresh.shouldPopAlert(liveItem),
        false,
        "Page refresh/reconnect must NOT re-pop already-alerted live banner"
      );
      assert.equal(storeAfterRefresh.getUnreadCount(), 2, "Unread count remains accurate after refresh");

      // ── SCENARIO 8: User from another school cannot read or mutate School A's notifications ──
      const schoolBList = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-admin-b-1234567890",
        schoolId: schoolB,
      });
      assert.equal(schoolBList.statusCode, 200);
      assert.equal(schoolBList.json.notifications.length, 0);

      const crossSchoolMutate = await apiCall(handleNotificationsRequest, {
        method: "POST",
        url: "/api/notifications",
        token: "tok-admin-b-1234567890",
        schoolId: schoolB,
        body: { action: "mark_read", notificationId: liveItem.id },
      });
      assert.equal(crossSchoolMutate.statusCode, 404, "Cross-school user must be blocked from mutating notification");

      // Verify School A teacher's notification is completely untouched
      const teacherVerifyIntact = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
      });
      const intactItem = teacherVerifyIntact.json.notifications.find((n) => n.id === liveItem.id);
      assert.equal(intactItem.is_read, false);

      // Verify client-initiated notification creation is blocked
      const forgeAttempt = await apiCall(handleNotificationsRequest, {
        method: "POST",
        url: "/api/notifications",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
        body: { action: "create", title: "Forged Alert" },
      });
      assert.equal(forgeAttempt.statusCode, 400);

      // Verify external URL sanitizer blocks unsafe protocols
      assert.equal(sanitizeMeetingExternalUrl("javascript:alert(1)"), "");
      assert.equal(sanitizeMeetingExternalUrl("http://insecure.example/meet"), "");
      assert.equal(sanitizeMeetingExternalUrl("https://meet.google.com/abc-defg-hij"), "https://meet.google.com/abc-defg-hij");
    }
  );
});

test("Meeting-Start Notifications: SQL migration, RLS, Realtime & all-portal UI wiring contracts", () => {
  const migration = fs.readFileSync(
    path.resolve("supabase/migrations/20261226100000_meeting_start_notifications.sql"),
    "utf8"
  );
  assert.ok(migration.includes("CREATE TABLE IF NOT EXISTS public.school_notifications"));
  assert.ok(migration.includes("idx_school_notifications_unique_delivery"));
  assert.ok(migration.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(migration.includes("school_notifications_read_own"));
  assert.ok(migration.includes("school_notifications_update_own"));
  assert.ok(migration.includes("REVOKE ALL ON public.school_notifications FROM PUBLIC, anon"));
  assert.ok(migration.includes("GRANT SELECT, UPDATE ON public.school_notifications TO authenticated"));
  assert.ok(migration.includes("schoolflow_dispatch_meeting_started_notifications"));
  assert.ok(migration.includes("school_meetings_student_read"));
  assert.ok(migration.includes("ALTER PUBLICATION supabase_realtime ADD TABLE public.school_notifications"));
  assert.ok(migration.includes("ALTER PUBLICATION supabase_realtime ADD TABLE public.school_meetings"));

  const notifCenterSrc = fs.readFileSync(path.resolve("src/notifications-center.js"), "utf8");
  assert.ok(notifCenterSrc.includes('table: "school_notifications"'));
  assert.ok(notifCenterSrc.includes('table: "school_meetings"'));
  assert.ok(notifCenterSrc.includes("Join Meeting"));

  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('id="staffNotificationPanel"'));
  assert.ok(portalHtml.includes('id="staffLiveMeetingBannerHost"'));

  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  assert.ok(parentHtml.includes('id="parentNotificationsBtn"'));
  assert.ok(parentHtml.includes('id="parentNotificationPanel"'));
  assert.ok(parentHtml.includes('id="parentLiveMeetingBannerHost"'));

  const studentHtml = fs.readFileSync(path.resolve("student.html"), "utf8");
  assert.ok(studentHtml.includes('id="studentNotificationsBtn"'));
  assert.ok(studentHtml.includes('id="studentNotificationPanel"'));
  assert.ok(studentHtml.includes('id="studentLiveMeetingBannerHost"'));

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const parentJs = fs.readFileSync(path.resolve("src/parent.js"), "utf8");
  const studentJs = fs.readFileSync(path.resolve("src/student.js"), "utf8");
  assert.ok(portalJs.includes("staffNotificationCenter.start()"));
  assert.ok(parentJs.includes("parentNotificationCenter.start()"));
  assert.ok(studentJs.includes("studentNotificationCenter.start()"));
  assert.ok(studentJs.includes("openMeetingRoom("));
});

// ---------------------------------------------------------------------------
// Bursar Command Centre: Class Collection, Debtors Desk, Cash-Up, Quick Pay,
// PDF/CSV Exports & Real-Time Fee Sync
// ---------------------------------------------------------------------------
test("Bursar Command Centre: class collection breakdown, Debtors Desk ranking, class/search scoping, and daily cash-up", () => {
  const classes = [
    { id: "cls-jss1", name: "JSS 1" },
    { id: "cls-jss2", name: "JSS 2" },
    { id: "cls-ss1", name: "SS 1" },
  ];
  const students = [
    { id: "stu-1", full_name: "Adaeze Okafor", student_code: "SF/2026/001", class_id: "cls-jss1", active: true, admission_status: "admitted" },
    { id: "stu-2", full_name: "Chinedu Eze", student_code: "SF/2026/002", class_id: "cls-jss1", active: true, admission_status: "admitted" },
    { id: "stu-3", full_name: "Fatima Bello", student_code: "SF/2026/003", class_id: "cls-jss1", active: true, admission_status: "admitted" },
    { id: "stu-4", full_name: "Tunde Balogun", student_code: "SF/2026/004", class_id: "cls-jss2", active: true, admission_status: "admitted" },
    { id: "stu-5", full_name: "Grace Uche", student_code: "SF/2026/005", class_id: "cls-ss1", active: true, admission_status: "admitted" },
  ];
  const guardians = [
    { student_id: "stu-2", guardian_name: "Mr. Eze", guardian_phone: "+2348031112222", guardian_user_id: "usr-eze" },
    { student_id: "stu-4", guardian_name: "Mrs. Balogun", guardian_phone: "+2348053334444", guardian_user_id: null },
  ];
  const feeRecords = [
    { id: "fr-1", student_id: "stu-1", academic_year: "2026/2027", term: "First Term", amount_due: 50000, amount_paid: 50000, note: "Tuition" },
    { id: "fr-2", student_id: "stu-2", academic_year: "2026/2027", term: "First Term", amount_due: 50000, amount_paid: 20000, note: "Part payment" },
    { id: "fr-4", student_id: "stu-4", academic_year: "2026/2027", term: "First Term", amount_due: 65000, amount_paid: 0, note: "Unpaid" },
    { id: "fr-old", student_id: "stu-5", academic_year: "2025/2026", term: "Third Term", amount_due: 40000, amount_paid: 10000, note: "Prior year" },
  ];
  const now = new Date(2026, 9, 15, 14, 30, 0);
  const feePayments = [
    { id: "pay-1", fee_record_id: "fr-1", amount: 50000, paid_at: new Date(2026, 9, 15, 9, 15, 0).toISOString(), payment_method: "bank_transfer", status: "posted", is_reversed: false },
    { id: "pay-2", fee_record_id: "fr-2", amount: 20000, paid_at: new Date(2026, 9, 15, 11, 0, 0).toISOString(), payment_method: "cash", status: "posted", is_reversed: false },
    { id: "pay-rev", fee_record_id: "fr-2", amount: 15000, paid_at: new Date(2026, 9, 15, 11, 30, 0).toISOString(), payment_method: "pos", status: "reversed", is_reversed: true },
    { id: "pay-prev", fee_record_id: "fr-old", amount: 10000, paid_at: new Date(2026, 9, 14, 16, 0, 0).toISOString(), payment_method: "cash", status: "posted", is_reversed: false },
  ];
  const parentProofs = [
    { id: "prf-1", status: "pending", amount_ngn: 30000 },
    { id: "prf-2", status: "approved", amount_ngn: 50000 },
  ];

  const summary = buildBursarCommandSummary({
    feeRecords,
    feePayments,
    students,
    classes,
    guardians,
    parentProofs,
    yearFilter: "2026/2027",
    termFilter: "First Term",
    classFilter: "all",
    now,
  });

  // Executive totals
  assert.equal(summary.totals.expectedTotal, 165000);
  assert.equal(summary.totals.collectedTotal, 70000);
  assert.equal(summary.totals.outstandingTotal, 95000);
  assert.equal(summary.totals.billedCount, 3);
  assert.equal(summary.totals.paidCount, 1);
  assert.equal(summary.totals.partPaidCount, 1);
  assert.equal(summary.totals.unpaidCount, 1);
  assert.equal(summary.totals.debtorCount, 2);
  assert.equal(summary.totals.unbilledCount, 2, "Fatima (JSS 1) and Grace (SS 1) are active but unbilled for 2026/2027 First Term");
  assert.equal(summary.totals.collectionRate, 42.4);

  // Class breakdown sorted by highest outstanding balance first
  assert.equal(summary.classBreakdown[0].className, "JSS 2");
  assert.equal(summary.classBreakdown[0].outstandingTotal, 65000);
  assert.equal(summary.classBreakdown[1].className, "JSS 1");
  assert.equal(summary.classBreakdown[1].expectedTotal, 100000);
  assert.equal(summary.classBreakdown[1].collectedTotal, 70000);
  assert.equal(summary.classBreakdown[1].outstandingTotal, 30000);
  assert.equal(summary.classBreakdown[1].unbilledCount, 1);
  assert.equal(summary.classBreakdown[1].collectionRate, 70);

  // Debtors sorted by highest balance owed, excluding paid-in-full Adaeze
  assert.equal(summary.debtors.length, 2);
  assert.equal(summary.debtors[0].studentName, "Tunde Balogun");
  assert.equal(summary.debtors[0].balance, 65000);
  assert.equal(summary.debtors[0].guardianName, "Mrs. Balogun");
  assert.equal(summary.debtors[1].studentName, "Chinedu Eze");
  assert.equal(summary.debtors[1].balance, 30000);
  assert.equal(summary.debtors[1].statusLabel, "Part payment");
  assert.equal(summary.debtors[1].guardianPhone, "+2348031112222");
  assert.equal(summary.totalDebtorsBalance, 95000);

  // Pending proofs count
  assert.equal(summary.pendingProofsCount, 1);
  assert.equal(summary.pendingProofsAmount, 30000);

  // Today's cash-up excludes reversed payment & yesterday's payment
  assert.equal(summary.todayCashUp.totalCollected, 70000);
  assert.equal(summary.todayCashUp.receiptCount, 2);
  assert.equal(summary.todayCashUp.byMethod.length, 2);
  assert.equal(summary.todayCashUp.byMethod[0].methodKey, "bank_transfer");
  assert.equal(summary.todayCashUp.byMethod[0].amount, 50000);
  assert.equal(summary.todayCashUp.byMethod[1].methodKey, "cash");
  assert.equal(summary.todayCashUp.byMethod[1].amount, 20000);

  // Class filter scopes totals & debtors without erasing full classBreakdown
  const jss1Only = buildBursarCommandSummary({
    feeRecords,
    feePayments,
    students,
    classes,
    guardians,
    yearFilter: "2026/2027",
    termFilter: "First Term",
    classFilter: "cls-jss1",
    now,
  });
  assert.equal(jss1Only.scopedClasses.length, 1);
  assert.equal(jss1Only.totals.outstandingTotal, 30000);
  assert.equal(jss1Only.debtors.length, 1);
  assert.equal(jss1Only.debtors[0].studentName, "Chinedu Eze");

  // Search query matches guardian phone or name
  const byGuardian = buildBursarCommandSummary({
    feeRecords,
    feePayments,
    students,
    classes,
    guardians,
    yearFilter: "2026/2027",
    termFilter: "First Term",
    searchQuery: "Balogun",
    now,
  });
  assert.equal(byGuardian.debtors.length, 1);
  assert.equal(byGuardian.debtors[0].studentId, "stu-4");

  // Standalone daily cash-up safety with empty inputs
  const emptyCashUp = buildDailyCashUpSummary({ feePayments: [], now });
  assert.equal(emptyCashUp.totalCollected, 0);
  assert.equal(emptyCashUp.receiptCount, 0);
});

test("Bursar Quick-Pay live calculator and sanitized Class Collection & Debtors CSV exports", () => {
  // Quick-Pay balance preview & presets
  const halfPay = computeQuickPayPreview({ due: 50000, alreadyPaid: 10000, payingNow: 20000 });
  assert.equal(halfPay.currentBalance, 40000);
  assert.equal(halfPay.projectedTotalPaid, 30000);
  assert.equal(halfPay.projectedBalance, 20000);
  assert.equal(halfPay.overpaymentAmount, 0);
  assert.equal(halfPay.projectedStatus, "Part payment");
  assert.deepEqual(halfPay.presets, { full: 40000, half: 20000, quarter: 10000 });

  const fullPay = computeQuickPayPreview({ due: 50000, alreadyPaid: 10000, payingNow: 40000 });
  assert.equal(fullPay.projectedBalance, 0);
  assert.equal(fullPay.projectedStatus, "Paid in full");

  const overPay = computeQuickPayPreview({ due: 50000, alreadyPaid: 10000, payingNow: 45000 });
  assert.equal(overPay.projectedBalance, 0);
  assert.equal(overPay.overpaymentAmount, 5000);
  assert.equal(overPay.projectedStatus, "Paid in full");

  // Class Collection CSV: UTF-8 BOM, TOTAL row, formula injection neutralization
  const classCsv = buildClassCollectionCsv({
    classBreakdown: [
      {
        className: "=CMD('calc')",
        activeStudentCount: 12,
        billedCount: 10,
        unbilledCount: 2,
        paidCount: 6,
        partPaidCount: 2,
        unpaidCount: 2,
        debtorCount: 4,
        expectedTotal: 500000,
        collectedTotal: 350000,
        outstandingTotal: 150000,
        collectionRate: 70,
      },
    ],
    totals: {
      activeStudentCount: 12,
      billedCount: 10,
      unbilledCount: 2,
      paidCount: 6,
      partPaidCount: 2,
      unpaidCount: 2,
      debtorCount: 4,
      expectedTotal: 500000,
      collectedTotal: 350000,
      outstandingTotal: 150000,
      collectionRate: 70,
    },
    currencyCode: "NGN",
  });
  assert.ok(classCsv.startsWith("\uFEFF"), "Class CSV must include UTF-8 BOM for Excel");
  assert.ok(classCsv.includes("Expected (NGN)"), "Class CSV must include currency headers");
  assert.ok(classCsv.includes("\"'=CMD('calc')\""), "Class CSV must neutralize spreadsheet formula injection");
  assert.ok(classCsv.includes('"TOTAL"'), "Class CSV must append a TOTAL summary row");

  // Debtors CSV: UTF-8 BOM + formula injection neutralization on student/guardian/note
  const debtorsCsv = buildDebtorsListCsv({
    debtors: [
      {
        studentName: "@malicious",
        studentCode: "SF/2026/009",
        className: "JSS 1",
        academicYear: "2026/2027",
        term: "First Term",
        statusLabel: "Unpaid",
        due: 50000,
        paid: 0,
        balance: 50000,
        guardianName: "+Guardian",
        guardianPhone: "+2348011111111",
        note: "-1+1",
      },
    ],
    currencyCode: "NGN",
  });
  assert.ok(debtorsCsv.startsWith("\uFEFF"), "Debtors CSV must include UTF-8 BOM");
  assert.ok(debtorsCsv.includes("\"'@malicious\""), "Debtors CSV must neutralize leading @");
  assert.ok(debtorsCsv.includes("\"'+Guardian\""), "Debtors CSV must neutralize leading +");
  assert.ok(debtorsCsv.includes("\"'-1+1\""), "Debtors CSV must neutralize leading -");
});

test("Bursar Command Centre & Quick Pay: portal.html, portal.js, finance-pdf-export.js, and CSS contracts", () => {
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const pdfExportJs = fs.readFileSync(path.resolve("src/finance-pdf-export.js"), "utf8");
  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");

  // DOM structure in portal.html
  assert.ok(portalHtml.includes('id="bursarCommandSection"'));
  assert.ok(portalHtml.includes('id="bursarSummaryStrip"'));
  assert.ok(portalHtml.includes('id="bursarTodayCashUp"'));
  assert.ok(portalHtml.includes('id="bursarTabClasses"'));
  assert.ok(portalHtml.includes('id="bursarTabDebtors"'));
  assert.ok(portalHtml.includes('id="bursarClassView"'));
  assert.ok(portalHtml.includes('id="bursarDebtorsView"'));
  assert.ok(portalHtml.includes('id="bursarExportPdfBtn"'));
  assert.ok(portalHtml.includes('id="bursarExportClassCsvBtn"'));
  assert.ok(portalHtml.includes('id="bursarExportDebtorsCsvBtn"'));
  assert.ok(portalHtml.includes('id="feeFilterClass"'));
  assert.ok(portalHtml.includes('value="debtors"'));
  assert.ok(portalHtml.includes('id="openQuickPayBtn"'));
  assert.ok(portalHtml.includes('id="quickPayBackdrop"'));
  assert.ok(portalHtml.includes('id="quickPayForm"'));
  assert.ok(portalHtml.includes('id="quickPayReceiptView"'));
  assert.ok(portalHtml.includes('id="quickPayDownloadPdfBtn"'));
  assert.ok(portalHtml.includes('id="quickPayPrintReceiptBtn"'));
  assert.ok(portalHtml.includes('id="quickPayWhatsappBtn"'));

  // Wiring in portal.js (zero schema migration: uses existing atomic RPC + existing tables for Realtime)
  assert.ok(portalJs.includes("buildBursarCommandSummary"));
  assert.ok(portalJs.includes("downloadClassCollectionAndDebtorsPdf"));
  assert.ok(portalJs.includes("function renderBursarCommandCentre()"));
  assert.ok(portalJs.includes("function openQuickPayModal("));
  assert.ok(portalJs.includes("function ensureFeeRealtimeChannel()"));
  assert.ok(portalJs.includes("table:'school_fee_records'"));
  assert.ok(portalJs.includes("table:'school_fee_payments'"));
  assert.ok(portalJs.includes("table:'school_fee_proofs'"));
  assert.ok(portalJs.includes("teardownFeeRealtimeChannel()"));

  // PDF exporter
  assert.ok(pdfExportJs.includes("export function downloadClassCollectionAndDebtorsPdf("));
  assert.ok(pdfExportJs.includes("1. Class-by-Class Fee Collection Breakdown"));
  assert.ok(pdfExportJs.includes("2. Outstanding Debtors Register"));

  // Styling & mobile responsiveness
  assert.ok(css.includes(".sf-bursar-desk"));
  assert.ok(css.includes(".sf-quickpay-modal"));
  assert.ok(css.includes(".sf-qp-preview"));
});

test("64. Meetings E2E: strict hosting RBAC, same-school Student ID verification, saved invitations, and non-destructive leave/rejoin", async () => {
  const { handleMeetingsRequest, __resetFallbackMeetingsForTests } = await import("../api/_lib/meetings.js");
  const {
    handleNotificationsRequest,
    __resetFallbackNotificationsForTests,
  } = await import("../api/_lib/notifications.js");

  __resetFallbackMeetingsForTests();
  __resetFallbackNotificationsForTests();

  const makeFetchResponse = (status, data) => ({
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return typeof data === "string" ? data : JSON.stringify(data);
    },
    async json() {
      return data;
    },
  });

  const withEnvAndFetch = async (envOverrides, fetchImpl, fn) => {
    const prevEnv = {};
    for (const [k, v] of Object.entries(envOverrides)) {
      prevEnv[k] = process.env[k];
      process.env[k] = v;
    }
    const prevFetch = globalThis.fetch;
    globalThis.fetch = fetchImpl;
    try {
      return await fn();
    } finally {
      globalThis.fetch = prevFetch;
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  };

  const schoolA = "11111111-1111-4111-8111-111111111111";
  const schoolB = "22222222-2222-4222-8222-222222222222";
  const classA1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
  const studentA1Id = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
  const studentA2Id = "cccccccc-cccc-4ccc-8ccc-ccccccccccc2";
  const studentB1Id = "dddddddd-dddd-4ddd-8ddd-ddddddddddd1";

  const usersByToken = {
    "tok-admin-a-1234567890": { id: "00000000-0000-4000-8000-000000000001", email: "admin@schoola.edu", name: "Principal Ada" },
    "tok-teacher-a1-1234567890": { id: "00000000-0000-4000-8000-000000000002", email: "teacher1@schoola.edu", name: "Mr. Chidi Teacher" },
    "tok-teacher-a2-1234567890": { id: "00000000-0000-4000-8000-000000000003", email: "teacher2@schoola.edu", name: "Ms. Zainab Teacher" },
    "tok-parent-a1-1234567890": { id: "00000000-0000-4000-8000-000000000004", email: "parent1@schoola.edu", name: "Mr. Parent A1" },
    "tok-student-a1-1234567890": { id: "00000000-0000-4000-8000-000000000005", email: "student1@schoola.edu", name: "Kemi Student A1" },
    "tok-student-a2-1234567890": { id: "00000000-0000-4000-8000-000000000006", email: "student2@schoola.edu", name: "Tobi Student A2" },
  };

  const memberships = [
    { user_id: "00000000-0000-4000-8000-000000000001", school_id: schoolA, role_key: "admin", status: "active" },
    { user_id: "00000000-0000-4000-8000-000000000002", school_id: schoolA, role_key: "teacher", status: "active" },
    { user_id: "00000000-0000-4000-8000-000000000003", school_id: schoolA, role_key: "teacher", status: "active" },
  ];
  const profiles = [
    { id: "00000000-0000-4000-8000-000000000001", school_id: schoolA, role: "admin", full_name: "Principal Ada", email: "admin@schoola.edu" },
    { id: "00000000-0000-4000-8000-000000000002", school_id: schoolA, role: "teacher", full_name: "Mr. Chidi Teacher", email: "teacher1@schoola.edu" },
    { id: "00000000-0000-4000-8000-000000000003", school_id: schoolA, role: "teacher", full_name: "Ms. Zainab Teacher", email: "teacher2@schoola.edu" },
  ];
  const classes = [
    { id: classA1, school_id: schoolA, name: "SS 1 Science", teacher_id: "00000000-0000-4000-8000-000000000002" },
  ];
  const students = [
    { id: studentA1Id, school_id: schoolA, class_id: classA1, full_name: "Kemi Student A1", student_code: "STU-A-001", active: true },
    { id: studentA2Id, school_id: schoolA, class_id: classA1, full_name: "Tobi Student A2", student_code: "STU-A-002", active: true },
    { id: studentB1Id, school_id: schoolB, class_id: null, full_name: "Other School Student", student_code: "STU-B-999", active: true },
  ];
  const guardians = [
    { guardian_user_id: "00000000-0000-4000-8000-000000000004", school_id: schoolA, student_id: studentA1Id },
  ];
  const studentLinks = [
    { user_id: "00000000-0000-4000-8000-000000000005", school_id: schoolA, student_id: studentA1Id, status: "active" },
    { user_id: "00000000-0000-4000-8000-000000000006", school_id: schoolA, student_id: studentA2Id, status: "active" },
  ];

  const dbMeetings = [];
  const dbInvitations = [];
  const dbNotifications = [];

  const mockFetch = async (rawUrl, init = {}) => {
    const u = new URL(String(rawUrl));
    const method = (init.method || "GET").toUpperCase();
    const authHeader = String(init.headers?.Authorization || init.headers?.authorization || "");
    const bearer = authHeader.replace(/^Bearer\s+/i, "").trim();

    if (u.pathname.endsWith("/auth/v1/user")) {
      const user = usersByToken[bearer];
      if (!user) return makeFetchResponse(401, { error: "invalid_token" });
      return makeFetchResponse(200, { id: user.id, email: user.email, user_metadata: { full_name: user.name } });
    }

    if (u.pathname.includes("/rest/v1/rpc/schoolflow_dispatch_meeting_started_notifications")) {
      return makeFetchResponse(404, { code: "PGRST202", message: "function not found" });
    }

    const eqVal = (key) => {
      const raw = u.searchParams.get(key);
      if (!raw || !raw.startsWith("eq.")) return null;
      return raw.slice(3);
    };
    const ilikeVal = (key) => {
      const raw = u.searchParams.get(key);
      if (!raw || !raw.startsWith("ilike.")) return null;
      return raw.slice(6).toLowerCase();
    };

    if (u.pathname.endsWith("/rest/v1/schools")) {
      return makeFetchResponse(200, [{ id: eqVal("id") || schoolA, subscription_status: "active", plan_tier: "growth" }]);
    }
    if (u.pathname.endsWith("/rest/v1/school_memberships")) {
      const uid = eqVal("user_id");
      const sid = eqVal("school_id");
      return makeFetchResponse(200, memberships.filter((m) => (!uid || m.user_id === uid) && (!sid || m.school_id === sid)));
    }
    if (u.pathname.endsWith("/rest/v1/profiles")) {
      const id = eqVal("id");
      const sid = eqVal("school_id");
      return makeFetchResponse(200, profiles.filter((p) => (!id || p.id === id) && (!sid || p.school_id === sid)));
    }
    if (u.pathname.endsWith("/rest/v1/classes")) {
      const id = eqVal("id");
      const sid = eqVal("school_id");
      const tid = eqVal("teacher_id");
      return makeFetchResponse(200, classes.filter((c) => (!id || c.id === id) && (!sid || c.school_id === sid) && (!tid || c.teacher_id === tid)));
    }
    if (u.pathname.endsWith("/rest/v1/class_subject_assignments")) {
      return makeFetchResponse(200, []);
    }
    if (u.pathname.endsWith("/rest/v1/students")) {
      const id = eqVal("id");
      const sid = eqVal("school_id");
      const codeLower = ilikeVal("student_code");
      const activeOnly = eqVal("active") === "true";
      return makeFetchResponse(
        200,
        students.filter(
          (s) =>
            (!id || s.id === id) &&
            (!sid || s.school_id === sid) &&
            (!codeLower || String(s.student_code || "").toLowerCase() === codeLower) &&
            (!activeOnly || s.active !== false)
        )
      );
    }
    if (u.pathname.endsWith("/rest/v1/student_guardians")) {
      const sid = eqVal("school_id");
      const guid = eqVal("guardian_user_id");
      const stid = eqVal("student_id");
      return makeFetchResponse(200, guardians.filter((g) => (!sid || g.school_id === sid) && (!guid || g.guardian_user_id === guid) && (!stid || g.student_id === stid)));
    }
    if (u.pathname.endsWith("/rest/v1/student_user_links")) {
      const sid = eqVal("school_id");
      const uid = eqVal("user_id");
      const stid = eqVal("student_id");
      return makeFetchResponse(200, studentLinks.filter((l) => (!sid || l.school_id === sid) && (!uid || l.user_id === uid) && (!stid || l.student_id === stid)));
    }

    if (u.pathname.endsWith("/rest/v1/school_meetings")) {
      const sid = eqVal("school_id");
      const id = eqVal("id");
      if (method === "GET") {
        return makeFetchResponse(200, dbMeetings.filter((m) => (!sid || m.school_id === sid) && (!id || m.id === id)));
      }
      if (method === "POST") {
        const row = JSON.parse(init.body || "{}");
        dbMeetings.unshift(row);
        return makeFetchResponse(201, [row]);
      }
      if (method === "PATCH") {
        const patch = JSON.parse(init.body || "{}");
        const updated = [];
        for (let i = 0; i < dbMeetings.length; i++) {
          if (dbMeetings[i].id === id && (!sid || dbMeetings[i].school_id === sid)) {
            dbMeetings[i] = { ...dbMeetings[i], ...patch };
            updated.push(dbMeetings[i]);
          }
        }
        return makeFetchResponse(200, updated);
      }
    }

    if (u.pathname.endsWith("/rest/v1/school_meeting_invitations")) {
      const sid = eqVal("school_id");
      const mid = eqVal("meeting_id");
      const ruid = eqVal("recipient_user_id");
      const st = eqVal("status");
      if (method === "GET") {
        return makeFetchResponse(
          200,
          dbInvitations.filter(
            (inv) =>
              (!sid || inv.school_id === sid) &&
              (!mid || inv.meeting_id === mid) &&
              (!ruid || inv.recipient_user_id === ruid) &&
              (!st || inv.status === st)
          )
        );
      }
      if (method === "POST") {
        const rows = JSON.parse(init.body || "[]");
        const arr = Array.isArray(rows) ? rows : [rows];
        const saved = [];
        for (const r of arr) {
          const idx = dbInvitations.findIndex(
            (x) => x.meeting_id === r.meeting_id && x.recipient_user_id === r.recipient_user_id
          );
          if (idx >= 0) {
            dbInvitations[idx] = { ...dbInvitations[idx], ...r };
            saved.push(dbInvitations[idx]);
          } else {
            dbInvitations.push(r);
            saved.push(r);
          }
        }
        return makeFetchResponse(201, saved);
      }
      if (method === "PATCH") {
        const patch = JSON.parse(init.body || "{}");
        for (let i = 0; i < dbInvitations.length; i++) {
          if ((!mid || dbInvitations[i].meeting_id === mid) && (!sid || dbInvitations[i].school_id === sid)) {
            dbInvitations[i] = { ...dbInvitations[i], ...patch };
          }
        }
        return makeFetchResponse(200, []);
      }
    }

    if (u.pathname.endsWith("/rest/v1/school_notifications")) {
      const sid = eqVal("school_id");
      const ruid = eqVal("recipient_user_id");
      if (method === "GET") {
        return makeFetchResponse(
          200,
          dbNotifications.filter((n) => (!sid || n.school_id === sid) && (!ruid || n.recipient_user_id === ruid) && !n.dismissed_at)
        );
      }
      if (method === "POST") {
        const rows = JSON.parse(init.body || "[]");
        const arr = Array.isArray(rows) ? rows : [rows];
        const inserted = [];
        for (const r of arr) {
          const dup = dbNotifications.some(
            (e) =>
              e.school_id === r.school_id &&
              e.recipient_user_id === r.recipient_user_id &&
              e.event_type === r.event_type &&
              e.entity_id === r.entity_id
          );
          if (!dup) {
            dbNotifications.push(r);
            inserted.push(r);
          }
        }
        return makeFetchResponse(201, inserted);
      }
    }

    return makeFetchResponse(200, []);
  };

  await withEnvAndFetch(
    {
      VITE_SUPABASE_URL: "https://example.supabase.co",
      VITE_SUPABASE_ANON_KEY: "anon-key-test",
      SUPABASE_SERVICE_ROLE_KEY: "service-role-key-test",
    },
    mockFetch,
    async () => {
      async function apiCall(handler, { method = "GET", url = "/api/meetings", token, schoolId, portal, body }) {
        const headers = {
          authorization: `Bearer ${token}`,
          "x-schoolflow-school-id": schoolId,
        };
        if (portal) headers["x-schoolflow-portal"] = portal;
        const res = makeRes();
        await handler(makeReq({ method, url, headers, body }), res);
        return res.out;
      }

      // 1. Teacher verifies same-school student by Student ID (case-insensitive)
      const verifiedOk = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
        body: { action: "verify_student", studentCode: "stu-a-001" },
      });
      assert.equal(verifiedOk.statusCode, 200);
      assert.equal(verifiedOk.json.student.id, studentA1Id);
      assert.equal(verifiedOk.json.student.studentCode, "STU-A-001");
      assert.equal(verifiedOk.json.student.hasPortalAccount, true);

      // 2. Teacher CANNOT verify/invite a student from another school or fake ID
      const crossSchoolVerify = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
        body: { action: "verify_student", studentCode: "STU-B-999" },
      });
      assert.equal(crossSchoolVerify.statusCode, 404, "Cross-school student ID must be rejected");

      const fakeInviteCreate = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
        body: {
          action: "create",
          title: "Unauthorized Cross-School Invite",
          audienceType: "direct_student",
          invitedStudents: ["STU-B-999"],
          startNow: true,
        },
      });
      assert.equal(fakeInviteCreate.statusCode, 404, "Creating a meeting with cross-school student ID must fail");

      // 3. Parents CANNOT create, book, start, cancel, or invite to meetings
      for (const action of ["create", "book_parent_appointment", "cancel_parent_appointment", "verify_student"]) {
        const blocked = await apiCall(handleMeetingsRequest, {
          method: "POST",
          token: "tok-parent-a1-1234567890",
          schoolId: schoolA,
          body: { action, title: "Parent Host Attempt", audienceType: "direct_parent" },
        });
        assert.equal(blocked.statusCode, 403, `Parent must be blocked from action=${action}`);
      }

      // 4. Students CANNOT create, start, or verify other students
      for (const action of ["create", "verify_student"]) {
        const blocked = await apiCall(handleMeetingsRequest, {
          method: "POST",
          token: "tok-student-a1-1234567890",
          schoolId: schoolA,
          portal: "student",
          body: { action, title: "Student Host Attempt", audienceType: "direct_student" },
        });
        assert.equal(blocked.statusCode, 403, `Student must be blocked from action=${action}`);
      }

      // 5. Teacher creates & starts a direct_student meeting for verified student STU-A-001
      const studentMeetingRes = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
        body: {
          action: "create",
          title: "1-on-1 Physics Revision",
          audienceType: "direct_student",
          invitedStudents: ["STU-A-001"],
          callMode: "video",
          startNow: true,
        },
      });
      assert.equal(studentMeetingRes.statusCode, 201);
      assert.equal(studentMeetingRes.json.invitationsCount, 1);
      assert.equal(studentMeetingRes.json.notifications.recipientsNotified, 1);
      const meetingId = studentMeetingRes.json.meeting.id;

      // Invited student receives notification & sees live meeting; uninvited student A2 does NOT
      const st1Notifs = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-student-a1-1234567890",
        schoolId: schoolA,
        portal: "student",
      });
      assert.equal(st1Notifs.json.notifications.length, 1);
      assert.equal(st1Notifs.json.notifications[0].entity_id, meetingId);

      const st2Notifs = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-student-a2-1234567890",
        schoolId: schoolA,
        portal: "student",
      });
      assert.equal(st2Notifs.json.notifications.length, 0, "Uninvited student must not receive notification");

      const st2Meetings = await apiCall(handleMeetingsRequest, {
        token: "tok-student-a2-1234567890",
        schoolId: schoolA,
        portal: "student",
      });
      assert.equal(st2Meetings.json.meetings.length, 0, "Uninvited student must not see direct_student meeting");

      // 6. Leave & Rejoin Lifecycle: leaving keeps invitation active, meeting live, allows rejoin, ZERO duplicate alerts
      const joinRes = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-student-a1-1234567890",
        schoolId: schoolA,
        portal: "student",
        body: { action: "join", id: meetingId },
      });
      assert.equal(joinRes.statusCode, 200);
      assert.equal(joinRes.json.participation.hasJoined, true);
      assert.equal(joinRes.json.participation.isInRoom, true);

      const leaveRes = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-student-a1-1234567890",
        schoolId: schoolA,
        portal: "student",
        body: { action: "leave", id: meetingId },
      });
      assert.equal(leaveRes.statusCode, 200);
      assert.equal(leaveRes.json.meeting.status, "live", "Participant leaving must NOT end the meeting");
      assert.equal(leaveRes.json.participation.status, "active", "Participant leaving must NOT cancel invitation");
      assert.equal(leaveRes.json.participation.canRejoin, true, "Participant must be able to rejoin while live");

      const st1MeetingsAfterLeave = await apiCall(handleMeetingsRequest, {
        token: "tok-student-a1-1234567890",
        schoolId: schoolA,
        portal: "student",
      });
      assert.equal(st1MeetingsAfterLeave.json.meetings.length, 1);
      assert.equal(st1MeetingsAfterLeave.json.meetings[0].can_rejoin, true);
      assert.equal(st1MeetingsAfterLeave.json.meetings[0].my_invitation.status, "active");

      const st1NotifsAfterLeave = await apiCall(handleNotificationsRequest, {
        url: "/api/notifications",
        token: "tok-student-a1-1234567890",
        schoolId: schoolA,
        portal: "student",
      });
      assert.equal(st1NotifsAfterLeave.json.notifications.length, 1, "Leaving must NOT send repeat start notifications");

      const rejoinRes = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-student-a1-1234567890",
        schoolId: schoolA,
        portal: "student",
        body: { action: "join", id: meetingId },
      });
      assert.equal(rejoinRes.statusCode, 200, "Student must be able to rejoin while meeting is still live");

      // 7. Only host/admin ending marks meeting ended and stops further rejoins
      const endRes = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
        body: { action: "end", id: meetingId },
      });
      assert.equal(endRes.statusCode, 200);
      assert.equal(endRes.json.meeting.status, "ended");

      const joinAfterEnd = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-student-a1-1234567890",
        schoolId: schoolA,
        portal: "student",
        body: { action: "join", id: meetingId },
      });
      assert.equal(joinAfterEnd.statusCode, 409, "Joining after host ended meeting must be rejected");

      // 8. Teacher can host with fellow teacher (staff_only), but NOT whole-school PTA
      const staffColleagueRes = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
        body: {
          action: "create",
          title: "Science Dept Sync",
          audienceType: "staff_only",
          invitedStaffUserIds: ["00000000-0000-4000-8000-000000000003"],
          startNow: true,
        },
      });
      assert.equal(staffColleagueRes.statusCode, 201);

      const teacherPtaBlocked = await apiCall(handleMeetingsRequest, {
        method: "POST",
        token: "tok-teacher-a1-1234567890",
        schoolId: schoolA,
        body: {
          action: "create",
          title: "Unauthorized PTA",
          audienceType: "school_community",
          startNow: false,
        },
      });
      assert.equal(teacherPtaBlocked.statusCode, 403);
    }
  );
});

test("65. Persistent Floating Live-Meeting Alerts: visibility, UI-only dismiss, rejoin CTA, and immediate hide on end/cancel", async () => {
  const { computeFloatingLiveMeetings } = await import("../src/notifications-center.js");

  const liveMeeting = {
    id: "m-live-1",
    title: "Mathematics Revision",
    host_name: "Mr. Chidi",
    host_user_id: "u-teacher",
    status: "live",
    call_mode: "video",
    started_at: new Date().toISOString(),
    has_joined: false,
    is_in_room: false,
    can_rejoin: false,
  };
  const liveNotif = {
    id: "n-1",
    event_type: "meeting_started",
    entity_id: "m-live-1",
    is_read: false,
    dismissed_at: null,
    metadata: { meetingId: "m-live-1", meetingTitle: "Mathematics Revision", hostName: "Mr. Chidi" },
  };

  // Visible across all portal pages while live
  const initial = computeFloatingLiveMeetings({
    meetings: [liveMeeting],
    notifications: [liveNotif],
    currentUserId: "u-student",
  });
  assert.equal(initial.length, 1);
  assert.equal(initial[0].canRejoin, false);

  // Hidden while actively inside that exact meeting room
  const inRoom = computeFloatingLiveMeetings({
    meetings: [liveMeeting],
    notifications: [liveNotif],
    activeRoomMeetingId: "m-live-1",
    currentUserId: "u-student",
  });
  assert.equal(inRoom.length, 0);

  // After leaving while still live -> surfaces Rejoin Meeting CTA
  const afterLeave = computeFloatingLiveMeetings({
    meetings: [{ ...liveMeeting, has_joined: true, is_in_room: false, can_rejoin: true }],
    notifications: [{ ...liveNotif, is_read: true }],
    leftMeetingIds: new Set(["m-live-1"]),
    currentUserId: "u-student",
  });
  assert.equal(afterLeave.length, 1);
  assert.equal(afterLeave[0].canRejoin, true);

  // UI-only dismissal hides floating banner without mutating meeting/invitation
  const dismissed = computeFloatingLiveMeetings({
    meetings: [{ ...liveMeeting, has_joined: true, is_in_room: false, can_rejoin: true }],
    notifications: [liveNotif],
    dismissedMeetingIds: new Set(["m-live-1"]),
    currentUserId: "u-student",
  });
  assert.equal(dismissed.length, 0);

  // Ended or cancelled meeting immediately disappears even if unread notification still exists
  const afterEnd = computeFloatingLiveMeetings({
    meetings: [{ ...liveMeeting, status: "ended" }],
    notifications: [liveNotif],
    currentUserId: "u-student",
  });
  assert.equal(afterEnd.length, 0);

  const afterCancel = computeFloatingLiveMeetings({
    meetings: [{ ...liveMeeting, status: "cancelled" }],
    notifications: [liveNotif],
    currentUserId: "u-student",
  });
  assert.equal(afterCancel.length, 0);
});

test("66. Meeting Invitations, Rejoin & Role Permissions: SQL migration, RLS & all-portal UI contracts", () => {
  const migrationSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261226120000_meeting_invitations_rejoin_and_permissions.sql"),
    "utf8"
  );
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  const parentJs = fs.readFileSync(path.resolve("src/parent.js"), "utf8");
  const studentJs = fs.readFileSync(path.resolve("src/student.js"), "utf8");

  // SQL migration & DB-layer permission enforcement
  assert.ok(migrationSql.includes("CREATE TABLE IF NOT EXISTS public.school_meeting_invitations"));
  assert.ok(migrationSql.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(migrationSql.includes("school_meetings_select_invited_recipient"));
  assert.ok(migrationSql.includes("REVOKE ALL ON FUNCTION"));
  assert.ok(migrationSql.includes("ALTER PUBLICATION supabase_realtime ADD TABLE public.school_meeting_invitations"));

  // Staff/Teacher verified student ID invite UI & Rejoin
  assert.ok(portalHtml.includes('id="meetingStudentCodeInput"'));
  assert.ok(portalHtml.includes('id="meetingVerifyStudentBtn"'));
  assert.ok(portalHtml.includes('value="direct_student"'));
  assert.ok(portalJs.includes("action:'verify_student'"));
  assert.ok(portalJs.includes("Rejoin Meeting"));
  assert.ok(portalJs.includes("staffNotificationCenter.setLiveMeetings"));
  assert.ok(portalJs.includes("staffNotificationCenter.markLeftLiveMeeting"));

  // Parent portal strictly read-only invited access (zero create/book controls)
  assert.ok(!parentHtml.includes('id="parentBookMeetingForm"'));
  assert.ok(!parentJs.includes("book_parent_appointment"));
  assert.ok(!parentJs.includes("cancel_parent_appointment"));
  assert.ok(parentJs.includes("Rejoin Meeting"));
  assert.ok(parentJs.includes("parentNotificationCenter.setLiveMeetings"));
  assert.ok(parentJs.includes("parentNotificationCenter.markLeftLiveMeeting"));

  // Student portal persistent floating alerts & non-destructive leave/rejoin
  assert.ok(studentJs.includes("Rejoin Meeting"));
  assert.ok(studentJs.includes("studentNotificationCenter.setLiveMeetings"));
  assert.ok(studentJs.includes("studentNotificationCenter.markLeftLiveMeeting"));
  assert.ok(studentJs.includes("postStudentMeetingParticipation"));
});

// ---------------------------------------------------------------------------
// SchoolFlow Radio — Full E2E RBAC, Tenant Isolation, Two-Account WebRTC Audio
// Transmission, Mic Lifecycle, PTT-Burst Fallback & SQL/Wiring Contracts
// ---------------------------------------------------------------------------
test("67. SchoolFlow Radio API: enforces staff-only access, tenant isolation, atomic floor locks, group RBAC, emergency broadcast, and configurable voice retention", async () => {
  __resetFallbackRadioForTests();

  const SCHOOL_A = "aaaa7001-1111-4111-8111-111111111111";
  const SCHOOL_B = "bbbb7002-2222-4222-8222-222222222222";

  const USERS = {
    adminA: { id: "10000001-1111-4111-8111-111111111111", schoolId: SCHOOL_A, role: "admin", portal: "staff", fullName: "Dr. Amaka Obi" },
    headA: { id: "10000002-1111-4111-8111-111111111111", schoolId: SCHOOL_A, role: "head_teacher", portal: "staff", fullName: "Mrs. Funke Ade" },
    teacherA: { id: "10000003-1111-4111-8111-111111111111", schoolId: SCHOOL_A, role: "teacher", portal: "staff", fullName: "Mr. Chidi Eze" },
    financeA: { id: "10000004-1111-4111-8111-111111111111", schoolId: SCHOOL_A, role: "finance", portal: "staff", fullName: "Ms. Zainab Musa" },
    bursarA: { id: "10000005-1111-4111-8111-111111111111", schoolId: SCHOOL_A, role: "bursar", portal: "staff", fullName: "Mr. Tunde Balogun" },
    securityA: { id: "10000006-1111-4111-8111-111111111111", schoolId: SCHOOL_A, role: "security", portal: "staff", fullName: "Sgt. Musa Bello" },
    frontDeskA: { id: "10000007-1111-4111-8111-111111111111", schoolId: SCHOOL_A, role: "front_desk", portal: "staff", fullName: "Ms. Grace Okon" },
    staffA: { id: "10000008-1111-4111-8111-111111111111", schoolId: SCHOOL_A, role: "staff", portal: "staff", fullName: "Mr. Samuel Danjuma" },
    parentA: { id: "10000009-1111-4111-8111-111111111111", schoolId: SCHOOL_A, role: "parent", portal: "parent", fullName: "Parent User" },
    studentA: { id: "10000010-1111-4111-8111-111111111111", schoolId: SCHOOL_A, role: "student", portal: "student", fullName: "Student User" },
    adminB: { id: "20000001-2222-4222-8222-222222222222", schoolId: SCHOOL_B, role: "admin", portal: "staff", fullName: "School B Principal" },
    teacherB: { id: "20000002-2222-4222-8222-222222222222", schoolId: SCHOOL_B, role: "teacher", portal: "staff", fullName: "School B Teacher" },
  };

  const staffBySchool = {
    [SCHOOL_A]: Object.values(USERS).filter((u) => u.schoolId === SCHOOL_A && u.portal === "staff"),
    [SCHOOL_B]: Object.values(USERS).filter((u) => u.schoolId === SCHOOL_B && u.portal === "staff"),
  };

  function makeRadioFetchForUser(u) {
    return async (url) => {
      const s = String(url);
      if (s.includes("/auth/v1/user")) {
        return jsonResponse({ id: u.id, email: `${u.role}@school.test`, user_metadata: { full_name: u.fullName } });
      }
      if (s.includes("/rest/v1/profiles?")) {
        if (s.includes(`id=eq.${u.id}`)) {
          if (u.portal === "staff") {
            return jsonResponse([{ id: u.id, school_id: u.schoolId, role: u.role, full_name: u.fullName }]);
          }
          return jsonResponse([]);
        }
        if (s.includes(`school_id=eq.${SCHOOL_A}`)) {
          return jsonResponse(staffBySchool[SCHOOL_A].map((x) => ({ id: x.id, school_id: x.schoolId, role: x.role, full_name: x.fullName })));
        }
        if (s.includes(`school_id=eq.${SCHOOL_B}`)) {
          return jsonResponse(staffBySchool[SCHOOL_B].map((x) => ({ id: x.id, school_id: x.schoolId, role: x.role, full_name: x.fullName })));
        }
        return jsonResponse([]);
      }
      if (s.includes("/rest/v1/school_memberships?")) {
        if (u.portal === "staff") {
          return jsonResponse([{ school_id: u.schoolId, role_key: u.role, status: "active" }]);
        }
        return jsonResponse([]);
      }
      if (s.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
        if (u.portal === "staff") {
          return jsonResponse([{ school_id: u.schoolId, school_role: u.role }]);
        }
        return jsonResponse([]);
      }
      if (s.includes("/rest/v1/rpc/schoolflow_my_school_id")) return jsonResponse(u.schoolId);
      if (s.includes("/rest/v1/rpc/schoolflow_my_role")) return jsonResponse(u.role);
      if (s.includes("/rest/v1/student_guardians?")) {
        return jsonResponse(u.portal === "parent" ? [{ school_id: u.schoolId, student_id: "33333333-3333-4333-8333-333333333333" }] : []);
      }
      if (s.includes("/rest/v1/student_accounts?")) {
        return jsonResponse(u.portal === "student" ? [{ school_id: u.schoolId, student_id: "44444444-4444-4444-8444-444444444444" }] : []);
      }
      // Return PGRST205 for radio tables so server executes full fallback store (mirroring exact RBAC & locks)
      return jsonResponse({ code: "PGRST205", message: "Could not find the table in schema cache" }, 404);
    };
  }

  async function callRadio(u, { method = "GET", url = "/api/radio?view=bootstrap", body, token = "valid-bearer-token-1234567890" } = {}) {
    return withMockFetch(makeRadioFetchForUser(u), async () => {
      const res = makeRes();
      await handleRadioRequest(
        makeReq({
          method,
          url,
          token,
          headers: { "x-schoolflow-school-id": u.schoolId },
          body,
        }),
        res
      );
      return res.out;
    });
  }

  // 1. Unauthenticated -> 401
  const unauth = await callRadio(USERS.adminA, { token: "" });
  assert.equal(unauth.statusCode, 401);

  // 2. Parent gets strictly receive-only Parents Broadcast (never staff channels or transmit); Student strictly excluded (403)
  const parentBoot = await callRadio(USERS.parentA);
  assert.equal(parentBoot.statusCode, 200);
  assert.equal(parentBoot.json.me.role, "parent");
  assert.equal(parentBoot.json.me.receiveOnly, true);
  assert.equal(parentBoot.json.staff.length, 0);
  assert.equal(parentBoot.json.channels.length, 1);
  assert.equal(parentBoot.json.channels[0].channel_category, "parents_broadcast");
  assert.equal(parentBoot.json.channels[0].can_transmit, false);
  const parentTxDenied = await callRadio(USERS.parentA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: parentBoot.json.channels[0].id },
  });
  assert.equal(parentTxDenied.statusCode, 403);
  assert.equal(parentTxDenied.json.code, "PARENT_RECEIVE_ONLY");
  const studentBoot = await callRadio(USERS.studentA);
  assert.equal(studentBoot.statusCode, 403);

  // 3. All 8 active staff roles gain Radio access in their school ($0 STUN default, TURN disabled)
  for (const key of ["adminA", "headA", "teacherA", "financeA", "bursarA", "securityA", "frontDeskA", "staffA"]) {
    const boot = await callRadio(USERS[key]);
    assert.equal(boot.statusCode, 200, `Expected 200 for role ${USERS[key].role}`);
    assert.equal(boot.json.me.role, USERS[key].role);
    assert.equal(boot.json.settings.voice_retention_days, 30);
    assert.equal(boot.json.staff.length, 8);
    assert.ok(boot.json.channels.some((c) => c.channel_type === "broadcast"));
  }

  const iceRes = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "ice_servers" },
  });
  assert.equal(iceRes.statusCode, 200);
  assert.equal(iceRes.json.turnEnabled, false);
  assert.ok(iceRes.json.iceServers.length >= 1);

  // 4. Stage 1 Private Radio + Atomic Floor Lock + Busy Rejection + DND Rejection
  const privOpen = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "open_private", targetUserId: USERS.securityA.id },
  });
  assert.equal(privOpen.statusCode, 200);
  const privChannelId = privOpen.json.channel.id;

  // Deterministic re-open returns the exact same channel
  const privReopen = await callRadio(USERS.securityA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "open_private", targetUserId: USERS.teacherA.id },
  });
  assert.equal(privReopen.statusCode, 200);
  assert.equal(privReopen.json.channel.id, privChannelId);

  // Teacher acquires floor -> 200; Security simultaneously tries -> 409 CHANNEL_BUSY
  const lockA = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: privChannelId, transportMode: "webrtc" },
  });
  assert.equal(lockA.statusCode, 200);
  assert.equal(lockA.json.acquired, true);

  const lockContend = await callRadio(USERS.securityA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: privChannelId, transportMode: "webrtc" },
  });
  assert.equal(lockContend.statusCode, 409);
  assert.equal(lockContend.json.code, "CHANNEL_BUSY");

  // Teacher releases floor -> 200
  const releaseA = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "release_floor", channelId: privChannelId, transmissionId: lockA.json.lock.transmission_id },
  });
  assert.equal(releaseA.statusCode, 200);

  // Security sets Unavailable (DND) -> Private Radio PTT blocked cleanly with RECIPIENT_UNAVAILABLE
  const setDnd = await callRadio(USERS.securityA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "set_presence", availability: "unavailable" },
  });
  assert.equal(setDnd.statusCode, 200);

  const dndBlocked = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: privChannelId },
  });
  assert.equal(dndBlocked.statusCode, 409);
  assert.equal(dndBlocked.json.code, "RECIPIENT_UNAVAILABLE");

  // 5. Stage 2 Group Creation RBAC: Admin/Head create department; Teacher creates colleague ONLY (never department/broadcast/emergency); Security blocked
  const deptGroup = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: {
      action: "create_group",
      name: "Campus Security & Gate",
      channelCategory: "department",
      memberUserIds: [USERS.securityA.id, USERS.frontDeskA.id],
    },
  });
  assert.equal(deptGroup.statusCode, 201);
  assert.equal(deptGroup.json.channel.channel_category, "department");

  const teacherDeptBlocked = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_group", name: "Unauthorized Dept", channelCategory: "department", memberUserIds: [USERS.headA.id] },
  });
  assert.equal(teacherDeptBlocked.statusCode, 403);

  const teacherEscalationBlocked = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_group", name: "Self-Escalated", channelCategory: "colleague", canBroadcast: true, emergencyOverrideDnd: true },
  });
  assert.equal(teacherEscalationBlocked.statusCode, 403);

  const securityGroupBlocked = await callRadio(USERS.securityA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_group", name: "Gate Group", channelCategory: "colleague" },
  });
  assert.equal(securityGroupBlocked.statusCode, 403);

  const colleagueGroup = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_group", name: "Science Teachers", channelCategory: "colleague", memberUserIds: [USERS.bursarA.id] },
  });
  assert.equal(colleagueGroup.statusCode, 201);
  assert.equal(colleagueGroup.json.channel.channel_category, "colleague");

  // 6. Stage 3 School-Wide Broadcast + Emergency DND Override
  const adminBoot = await callRadio(USERS.adminA);
  const broadcastCh = adminBoot.json.channels.find((c) => c.channel_type === "broadcast");
  assert.ok(broadcastCh);

  const teacherBroadcastBlocked = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: broadcastCh.id, isEmergency: true },
  });
  assert.equal(teacherBroadcastBlocked.statusCode, 403);

  const adminEmergencyBroadcast = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: broadcastCh.id, isEmergency: true, transportMode: "ptt_burst" },
  });
  assert.equal(adminEmergencyBroadcast.statusCode, 200);
  assert.equal(adminEmergencyBroadcast.json.lock.is_emergency, true);
  await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "release_floor", channelId: broadcastCh.id, transmissionId: adminEmergencyBroadcast.json.lock.transmission_id },
  });

  // 7. Strict Cross-School Tenant Isolation (403 or 404 anti-enumeration)
  const crossPriv = await callRadio(USERS.adminB, {
    method: "POST",
    url: "/api/radio",
    body: { action: "open_private", targetUserId: USERS.teacherA.id },
  });
  assert.ok([403, 404].includes(crossPriv.statusCode));

  const crossFloor = await callRadio(USERS.adminB, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: privChannelId },
  });
  assert.ok([403, 404].includes(crossFloor.statusCode));

  const crossMsgs = await callRadio(USERS.adminB, {
    method: "GET",
    url: `/api/radio?view=messages&channelId=${privChannelId}`,
  });
  assert.ok([403, 404].includes(crossMsgs.statusCode));

  // 8. Stage 4 Voice Messages + Upload Validation + Retention Policy + Playback Authorization
  const teacherRetentionBlocked = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "update_settings", voiceRetentionDays: 14 },
  });
  assert.equal(teacherRetentionBlocked.statusCode, 403);

  const badRetention = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "update_settings", voiceRetentionDays: 999 },
  });
  assert.equal(badRetention.statusCode, 400);

  const okRetention = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "update_settings", voiceRetentionDays: 14 },
  });
  assert.equal(okRetention.statusCode, 200);
  assert.equal(okRetention.json.settings.voice_retention_days, 14);

  const badMimeIntent = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: privChannelId, mimeType: "application/pdf", fileSizeBytes: 2048, durationMs: 3000 },
  });
  assert.equal(badMimeIntent.statusCode, 400);

  const tooBigIntent = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: privChannelId, mimeType: "audio/webm", fileSizeBytes: 9 * 1024 * 1024, durationMs: 3000 },
  });
  assert.equal(tooBigIntent.statusCode, 400);

  const validIntent = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: privChannelId, mimeType: "audio/webm", fileSizeBytes: 1200, durationMs: 4200, messageKind: "voice_note" },
  });
  assert.equal(validIntent.statusCode, 200);
  assert.ok(validIntent.json.intent.storagePath.startsWith(`${SCHOOL_A}/${privChannelId}/`));

  const sampleB64 = Buffer.from("RIFF-TEST-OPUS-AUDIO-PAYLOAD").toString("base64");
  const finalized = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: {
      action: "finalize_voice_message",
      intentId: validIntent.json.intent.id,
      durationMs: 4200,
      fileSizeBytes: 1200,
      audioBase64: sampleB64,
    },
  });
  assert.equal(finalized.statusCode, 201);
  const msgId = finalized.json.message.id;
  // Verify 14-day retention expiration window was applied
  const expDiffDays = Math.round((Date.parse(finalized.json.message.expires_at) - Date.now()) / 86400000);
  assert.ok(expDiffDays >= 13 && expDiffDays <= 15);

  // Authorized recipient (Security) gets signed playback URL; non-member (Front Desk) and School B Admin get 403
  const secPlay = await callRadio(USERS.securityA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "playback_url", messageId: msgId },
  });
  assert.equal(secPlay.statusCode, 200);
  assert.ok(secPlay.json.playbackUrl.startsWith("data:audio/webm;base64,"));

  const nonMemberPlay = await callRadio(USERS.frontDeskA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "playback_url", messageId: msgId },
  });
  assert.ok([403, 404].includes(nonMemberPlay.statusCode));

  const crossPlay = await callRadio(USERS.adminB, {
    method: "POST",
    url: "/api/radio",
    body: { action: "playback_url", messageId: msgId },
  });
  assert.ok([403, 404].includes(crossPlay.statusCode));

  // Mark listened & delete by sender
  const listened = await callRadio(USERS.securityA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "mark_listened", messageId: msgId },
  });
  assert.equal(listened.statusCode, 200);

  const delOk = await callRadio(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "delete_voice_message", messageId: msgId },
  });
  assert.equal(delOk.statusCode, 200);
});

test("68. SchoolFlow Radio Engine: verifies real two-account WebRTC audio transmission, strict PTT mic activation/release, zero default recording, and Emergency PTT-Burst DND override", async () => {
  __resetFallbackRadioForTests();

  const SCHOOL_ID = "cccc8001-1111-4111-8111-111111111111";
  const USER_A = { id: "30000001-1111-4111-8111-111111111111", schoolId: SCHOOL_ID, role: "admin", portal: "staff", fullName: "Principal Amina" };
  const USER_B = { id: "30000002-1111-4111-8111-111111111111", schoolId: SCHOOL_ID, role: "security", portal: "staff", fullName: "Gate Officer Bala" };
  const ALL_STAFF = [USER_A, USER_B];

  // Shared in-memory Realtime signaling bus mirroring Supabase Realtime channels
  const topicSubscribers = new Map(); // topic -> Set<{ userId, handlers, presence }>
  function createMockRealtimeDb(currentUserId) {
    return {
      channel(topic) {
        const sub = {
          topic,
          userId: currentUserId,
          broadcastHandlers: new Map(),
          presenceHandlers: [],
          presencePayload: null,
        };
        const api = {
          on(type, filter, cb) {
            if (type === "broadcast") {
              sub.broadcastHandlers.set(filter.event, cb);
            } else if (type === "presence") {
              sub.presenceHandlers.push(cb);
            }
            return api;
          },
          subscribe(cb) {
            if (!topicSubscribers.has(topic)) topicSubscribers.set(topic, new Set());
            topicSubscribers.get(topic).add(sub);
            setTimeout(() => cb?.("SUBSCRIBED"), 0);
            return api;
          },
          track(payload) {
            sub.presencePayload = payload;
            const set = topicSubscribers.get(topic) || new Set();
            for (const s of set) {
              s.presenceHandlers.forEach((fn) => fn());
            }
            return Promise.resolve("ok");
          },
          presenceState() {
            const state = {};
            const set = topicSubscribers.get(topic) || new Set();
            for (const s of set) {
              if (s.presencePayload) state[s.userId] = [s.presencePayload];
            }
            return state;
          },
          send({ type, event, payload }) {
            if (type === "broadcast") {
              const set = topicSubscribers.get(topic) || new Set();
              for (const s of set) {
                if (s.userId === currentUserId) continue;
                const fn = s.broadcastHandlers.get(event);
                if (fn) fn({ payload });
              }
            }
            return Promise.resolve("ok");
          },
        };
        api.__sub = sub;
        return api;
      },
      removeChannel(ch) {
        const set = topicSubscribers.get(ch?.__sub?.topic);
        if (set) set.delete(ch.__sub);
      },
    };
  }

  // Wire each engine's apiFetch directly into the REAL handleRadioRequest server API
  function makeServerApiFetch(u) {
    return async (url, { method = "GET", body } = {}) => {
      const mockSupaFetch = async (supaUrl) => {
        const s = String(supaUrl);
        if (s.includes("/auth/v1/user")) {
          return jsonResponse({ id: u.id, email: `${u.role}@school.test`, user_metadata: { full_name: u.fullName } });
        }
        if (s.includes("/rest/v1/profiles?")) {
          if (s.includes(`id=eq.${u.id}`)) {
            return jsonResponse([{ id: u.id, school_id: u.schoolId, role: u.role, full_name: u.fullName }]);
          }
          return jsonResponse(ALL_STAFF.map((x) => ({ id: x.id, school_id: x.schoolId, role: x.role, full_name: x.fullName })));
        }
        if (s.includes("/rest/v1/school_memberships?")) {
          return jsonResponse([{ school_id: u.schoolId, role_key: u.role, status: "active" }]);
        }
        if (s.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
          return jsonResponse([{ school_id: u.schoolId, school_role: u.role }]);
        }
        return jsonResponse({ code: "PGRST205", message: "Could not find the table in schema cache" }, 404);
      };

      const parsedBody = typeof body === "string" ? JSON.parse(body) : body;
      const out = await withMockFetch(mockSupaFetch, async () => {
        const res = makeRes();
        await handleRadioRequest(
          makeReq({
            method,
            url,
            token: "valid-bearer-token-1234567890",
            headers: { "x-schoolflow-school-id": u.schoolId },
            body: parsedBody,
          }),
          res
        );
        return res.out;
      });
      return new Response(JSON.stringify(out.json || {}), {
        status: out.statusCode || 200,
        headers: { "Content-Type": "application/json" },
      });
    };
  }

  // Deterministic Mock RTCPeerConnection that pairs SDP offer/answer/ICE and delivers the real audio track to ontrack
  const createdTracksA = [];
  let micCallsA = 0;
  let micCallsB = 0;

  function makeMockMicStream(bucket) {
    const track = {
      kind: "audio",
      readyState: "live",
      stopped: false,
      stop() {
        this.readyState = "ended";
        this.stopped = true;
      },
    };
    bucket.push(track);
    return {
      getTracks: () => [track],
      getAudioTracks: () => [track],
    };
  }

  let iceCandidatesExchanged = 0;
  let remoteTracksReceivedByB = 0;

  class MockRTCPeerConnection {
    constructor(config) {
      this.config = config;
      this.connectionState = "new";
      this.iceConnectionState = "new";
      this.localTracks = [];
      this.onicecandidate = null;
      this.ontrack = null;
      this.onconnectionstatechange = null;
      this.oniceconnectionstatechange = null;
    }
    addTrack(track, stream) {
      this.localTracks.push({ track, stream });
    }
    async createOffer() {
      return { type: "offer", sdp: "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\n" };
    }
    async createAnswer() {
      return { type: "answer", sdp: "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111\r\na=rtpmap:111 opus/48000/2\r\n" };
    }
    async setLocalDescription(desc) {
      this.localDescription = desc;
      setTimeout(() => {
        this.onicecandidate?.({ candidate: { candidate: "candidate:1 1 UDP 2122252543 127.0.0.1 54321 typ host", sdpMid: "0", sdpMLineIndex: 0 } });
      }, 5);
    }
    async setRemoteDescription(desc) {
      this.remoteDescription = desc;
      this.connectionState = "connected";
      this.iceConnectionState = "connected";
      this.onconnectionstatechange?.();
      this.oniceconnectionstatechange?.();
      if (desc.type === "offer") {
        // Receiver gets the live remote audio stream from sender
        const remoteStream = { id: "remote-stream-a", getTracks: () => [{ kind: "audio", readyState: "live" }] };
        remoteTracksReceivedByB += 1;
        this.ontrack?.({ streams: [remoteStream], track: remoteStream.getTracks()[0] });
      }
    }
    async addIceCandidate() {
      iceCandidatesExchanged += 1;
    }
    close() {
      this.connectionState = "closed";
    }
  }

  // Deterministic Mock MediaRecorder for Stage 3 / Stage 4 PTT Burst Relay verification
  class MockMediaRecorder {
    constructor(_stream, opts) {
      this.mimeType = opts?.mimeType || "audio/webm";
      this.state = "inactive";
      this.ondataavailable = null;
      this.onstop = null;
    }
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      const fakeBlob = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42])], { type: this.mimeType });
      this.ondataavailable?.({ data: fakeBlob });
      this.onstop?.();
    }
  }

  const incomingAlertsB = [];
  const voiceEventsB = [];

  const engineA = createRadioEngine({
    db: createMockRealtimeDb(USER_A.id),
    getSchoolId: () => SCHOOL_ID,
    getUserId: () => USER_A.id,
    getAccessToken: async () => "jwt-a",
    apiFetch: makeServerApiFetch(USER_A),
    rtcpcFactory: (cfg) => new MockRTCPeerConnection(cfg),
    getUserMediaFn: async () => {
      micCallsA += 1;
      return makeMockMicStream(createdTracksA);
    },
    mediaRecorderFactory: (s, o) => new MockMediaRecorder(s, o),
  });

  const engineB = createRadioEngine({
    db: createMockRealtimeDb(USER_B.id),
    getSchoolId: () => SCHOOL_ID,
    getUserId: () => USER_B.id,
    getAccessToken: async () => "jwt-b",
    apiFetch: makeServerApiFetch(USER_B),
    rtcpcFactory: (cfg) => new MockRTCPeerConnection(cfg),
    getUserMediaFn: async () => {
      micCallsB += 1;
      return makeMockMicStream([]);
    },
    mediaRecorderFactory: (s, o) => new MockMediaRecorder(s, o),
    onIncomingBroadcast: (payload) => incomingAlertsB.push(payload),
    onVoiceMessageReceived: (payload) => voiceEventsB.push(payload),
  });

  try {
    await engineA.start();
    await engineB.start();
    await new Promise((r) => setTimeout(r, 25));

    // Microphone MUST NOT be activated before intentional PTT
    assert.equal(micCallsA, 0);
    assert.equal(micCallsB, 0);
    assert.equal(engineA.getSnapshot().hasLiveMicStream, false);

    // Account A opens Private Radio with Account B, and both select the channel
    const privResp = await engineA.openPrivateChannel(USER_B.id);
    const privId = privResp.channelId;
    assert.ok(privId);
    await engineB.refreshBootstrap();
    await engineB.selectChannel(privId);
    await new Promise((r) => setTimeout(r, 25));

    // Mark both online in presence map
    engineA.__testSetOnlineUsers([USER_A.id, USER_B.id]);
    engineB.__testSetOnlineUsers([USER_A.id, USER_B.id]);

    // Account A presses & holds PTT -> acquires floor -> activates mic -> WebRTC offer/answer/ICE -> Account B receives live audio track!
    const txStart = await engineA.startTransmission(privId);
    assert.equal(txStart.ok, true);
    assert.equal(txStart.transportMode, "webrtc");
    assert.equal(micCallsA, 1, "Microphone must activate exactly once when PTT begins");
    assert.equal(engineA.getSnapshot().hasLiveMicStream, true);

    await new Promise((r) => setTimeout(r, 40));
    assert.ok(remoteTracksReceivedByB >= 1, "Account B must receive Account A's live WebRTC audio track");
    assert.ok(iceCandidatesExchanged >= 1, "ICE candidates must exchange between Account A and Account B");
    assert.equal(engineB.getSnapshot().receivingFrom?.userId, USER_A.id);

    // Account A releases PTT -> mic track stops IMMEDIATELY, server floor lock releases, and ZERO voice recording is saved!
    await engineA.stopTransmission();
    await new Promise((r) => setTimeout(r, 25));
    assert.equal(createdTracksA[0].stopped, true, "Mic MediaStreamTrack must be stopped immediately on PTT release");
    assert.equal(engineA.getSnapshot().hasLiveMicStream, false);
    assert.equal(engineA.getSnapshot().transmitting, false);
    assert.equal(engineB.getSnapshot().receivingFrom, null);

    const msgsAfterLiveCall = await engineA.loadMessages(privId);
    assert.equal(msgsAfterLiveCall.length, 0, "Live WebRTC push-to-talk must NEVER be recorded by default");

    // Emergency Broadcast DND Override via $0 Instant PTT Burst Relay:
    // Account B sets Unavailable (DND); Account A sends Emergency School-Wide Broadcast -> overrides DND & delivers clip!
    await engineB.setAvailability("unavailable");
    const broadcastCh = engineA.getSnapshot().channels.find((c) => c.channel_type === "broadcast");
    assert.ok(broadcastCh);

    // Verify pure transport & DND policy helpers too
    assert.equal(selectRecommendedRadioTransport({ channelType: "broadcast", onlineListenerCount: 40 }), "ptt_burst");
    assert.equal(selectRecommendedRadioTransport({ channelType: "group", onlineListenerCount: 4, webrtcFailed: true }), "ptt_burst");
    assert.equal(selectRecommendedRadioTransport({ channelType: "private", onlineListenerCount: 1, webrtcFailed: false }), "webrtc");
    const emergDel = shouldDeliverRadioAudioAlert({ channelType: "broadcast", isEmergency: true, recipientAvailability: "unavailable" });
    assert.equal(emergDel.deliver, true);
    assert.equal(emergDel.overrideDnd, true);
    const privDndDel = shouldDeliverRadioAudioAlert({ channelType: "private", isEmergency: false, recipientAvailability: "unavailable" });
    assert.equal(privDndDel.deliver, false);
    assert.equal(privDndDel.overrideDnd, false);

    const bcastTx = await engineA.startTransmission(broadcastCh.id, { isEmergency: true });
    assert.equal(bcastTx.ok, true);
    assert.equal(bcastTx.transportMode, "ptt_burst");
    await new Promise((r) => setTimeout(r, 380));
    await engineA.stopTransmission();
    await new Promise((r) => setTimeout(r, 60));

    // Verify Account B received the emergency override alert AND clip-ready notification despite Unavailable (DND)
    assert.ok(incomingAlertsB.some((a) => a.isEmergency && a.overrideDnd === true));
    assert.ok(voiceEventsB.some((v) => v.isEmergency && v.messageKind === "broadcast_clip"));
  } finally {
    engineA.stop();
    engineB.stop();
  }
});

test("69. SchoolFlow Radio: SQL migrations, private Storage RLS, Vercel 12-function limit, and staff-only portal wiring contracts", () => {
  const migFoundation = fs.readFileSync(
    path.resolve("supabase/migrations/20261227100000_schoolflow_radio_foundation.sql"),
    "utf8"
  );
  const migStorage = fs.readFileSync(
    path.resolve("supabase/migrations/20261227100500_schoolflow_radio_voice_storage.sql"),
    "utf8"
  );

  // Foundation migration security contracts
  assert.ok(migFoundation.includes("CREATE TABLE IF NOT EXISTS public.school_radio_settings"));
  assert.ok(migFoundation.includes("CREATE TABLE IF NOT EXISTS public.radio_channels"));
  assert.ok(migFoundation.includes("CREATE TABLE IF NOT EXISTS public.radio_channel_locks"));
  assert.ok(migFoundation.includes("CREATE TABLE IF NOT EXISTS public.staff_radio_presence"));
  assert.ok(migFoundation.includes("FOR UPDATE"));
  assert.ok(migFoundation.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(migFoundation.includes("REVOKE ALL ON FUNCTION"));
  assert.ok(migFoundation.includes("realtime.messages"));
  assert.ok(migFoundation.includes("bursar") && migFoundation.includes("security") && migFoundation.includes("front_desk"));

  // Private Storage & upload-intent contracts
  assert.ok(migStorage.includes("schoolflow-radio-audio"));
  assert.match(migStorage, /false,\s*5242880/);
  assert.ok(migStorage.includes("CREATE TABLE IF NOT EXISTS public.radio_upload_intents"));
  assert.ok(migStorage.includes("CREATE TABLE IF NOT EXISTS public.radio_voice_messages"));
  assert.ok(migStorage.includes("schoolflow_radio_storage_insert_authorized"));
  assert.ok(migStorage.includes("schoolflow_radio_upload_intent_authorized"));

  // Vercel 12-function Hobby cap check (count all api/**/*.js excluding api/_lib/**)
  function countApiFunctions(dir) {
    let count = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === "_lib") continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) count += countApiFunctions(full);
      else if (entry.isFile() && entry.name.endsWith(".js")) count += 1;
    }
    return count;
  }
  const apiCount = countApiFunctions(path.resolve("api"));
  assert.ok(apiCount <= 12, `Vercel Hobby limit exceeded: ${apiCount} serverless functions in api/`);

  // Routing & Staff-only portal wiring (parents & students excluded!)
  const vercelJson = fs.readFileSync(path.resolve("vercel.json"), "utf8");
  const roadmapJs = fs.readFileSync(path.resolve("api/roadmap.js"), "utf8");
  const serverMjs = fs.readFileSync(path.resolve("server.mjs"), "utf8");
  assert.ok(vercelJson.includes('"/api/radio"'));
  assert.ok(roadmapJs.includes('route === "radio"'));
  assert.ok(serverMjs.includes('reqUrl.pathname === "/api/radio"'));

  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  const studentHtml = fs.readFileSync(path.resolve("student.html"), "utf8");

  assert.ok(portalHtml.includes('id="schoolflowRadioMount"'));
  assert.ok(portalHtml.includes('id="topRadioBtn"'));
  assert.ok(portalHtml.includes('id="staffRadioEmergencyHost"'));
  assert.ok(portalHtml.includes('data-tab="radio"'));
  assert.ok(portalJs.includes("mountSchoolFlowRadio("));
  assert.ok(portalJs.includes("staffRadioController.start()"));
  assert.ok(portalJs.includes("staffRadioController.stop()"));
  assert.equal(RADIO_STAFF_ROLES.includes("parent"), false);
  assert.equal(RADIO_STAFF_ROLES.includes("student"), false);
  assert.ok(!parentHtml.includes("schoolflowRadioMount"));
  assert.ok(!studentHtml.includes("schoolflowRadioMount"));
});

test("70. Login regression guard: notification center start does not throw leftMeetingIds ReferenceError and student/portal auth contracts hold", async () => {
  // Minimal DOM stub to execute mountNotificationCenter().start() end-to-end as happens right after login
  const makeEl = (id = "") => {
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    return {
      id,
      innerHTML: "",
      textContent: "",
      dataset: {},
      style: {},
      classList: {
        add: (...names) => names.forEach((n) => classes.add(n)),
        remove: (...names) => names.forEach((n) => classes.delete(n)),
        toggle: (n, force) => {
          const on = force === undefined ? !classes.has(n) : Boolean(force);
          if (on) classes.add(n);
          else classes.delete(n);
          return on;
        },
        contains: (n) => classes.has(n),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      addEventListener: (t, fn) => {
        if (!listeners.has(t)) listeners.set(t, []);
        listeners.get(t).push(fn);
      },
      removeEventListener: () => {},
      querySelector: () => null,
      querySelectorAll: () => [],
      contains: () => false,
    };
  };

  const bellBtn = makeEl("testNotifBell");
  const badgeEl = makeEl("testNotifBadge");
  const dropdownEl = makeEl("testNotifDropdown");
  const liveHost = makeEl("sfLiveMeetingBannerHost_staff");
  const bodyEl = makeEl("body");
  bodyEl.appendChild = () => {};
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const prevFetch = globalThis.fetch;

  globalThis.document = {
    getElementById: (id) => ({
      testNotifBell: bellBtn,
      testNotifBadge: badgeEl,
      testNotifDropdown: dropdownEl,
      sfLiveMeetingBannerHost_staff: liveHost,
    }[id] || null),
    createElement: (tag) => makeEl(tag),
    addEventListener: () => {},
    removeEventListener: () => {},
    body: bodyEl,
  };
  globalThis.window = {
    addEventListener: () => {},
    removeEventListener: () => {},
    sessionStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {},
    },
    setInterval: () => 1,
    clearInterval: () => {},
  };
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      notifications: [
        {
          id: "notif-1",
          type: "meeting_started",
          title: "Meeting Started",
          body: "Morning Staff Briefing is live now",
          meeting_id: "m-live-1",
          is_read: false,
          created_at: new Date().toISOString(),
          metadata: {
            meeting_id: "m-live-1",
            meeting_title: "Morning Staff Briefing",
            host_name: "Principal Ada",
            meeting_status: "live",
            room_code: "BRIEF-1",
          },
        },
      ],
      unreadCount: 1,
      liveMeetings: [
        {
          id: "m-live-1",
          title: "Morning Staff Briefing",
          host_name: "Principal Ada",
          status: "live",
          room_code: "BRIEF-1",
        },
      ],
    }),
  });

  let controller = null;
  try {
    controller = mountNotificationCenter({
      db: null,
      portal: "staff",
      bellBtnEl: bellBtn,
      badgeEl,
      dropdownEl,
      bannerHostEl: liveHost,
      getAccessToken: async () => "mock-token",
      getSchoolId: () => "school-1",
      getUserId: () => "user-1",
    });

    // Must not throw ReferenceError: leftMeetingIds is not defined
    assert.doesNotThrow(() => {
      controller.start();
      controller.setLiveMeetings([
        {
          id: "m-live-1",
          title: "Morning Staff Briefing",
          host_name: "Principal Ada",
          status: "live",
          room_code: "BRIEF-1",
        },
      ]);
    });
    assert.ok(liveHost.innerHTML.includes("Morning Staff Briefing"));
  } finally {
    controller?.stop();
    globalThis.document = prevDoc;
    globalThis.window = prevWin;
    globalThis.fetch = prevFetch;
  }

  // Verify student portal checks school_role from schoolflow_my_school_memberships
  const studentJs = fs.readFileSync(path.resolve("src/student.js"), "utf8");
  assert.ok(studentJs.includes("r?.school_role || r?.role_key"));

  // Verify login password inputs do not enforce minlength="8" (signup/recovery still do)
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  assert.doesNotMatch(portalHtml, /id="loginPassword"[^>]*minlength=/);
  assert.doesNotMatch(parentHtml, /id="password"[^>]*minlength=/);
});

test("71. Dark mode theme toggle: persistence, system fallback, ARIA accessibility, cross-tab sync, and header wiring", () => {
  const storageMap = new Map();
  const mockStorage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
  };

  const makeMockButton = () => {
    const attrs = new Map();
    const clickListeners = [];
    const iconSlot = { innerHTML: "" };
    const labelSlot = { textContent: "" };
    return {
      dataset: {},
      innerHTML: "",
      attrs,
      iconSlot,
      labelSlot,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      querySelector: (sel) => {
        if (sel === "[data-theme-icon]") return iconSlot;
        if (sel === "[data-theme-label]") return labelSlot;
        return null;
      },
      addEventListener: (ev, fn) => {
        if (ev === "click") clickListeners.push(fn);
      },
      removeEventListener: (ev, fn) => {
        const idx = clickListeners.indexOf(fn);
        if (idx >= 0) clickListeners.splice(idx, 1);
      },
      click: () => clickListeners.forEach((fn) => fn({ preventDefault: () => {} })),
    };
  };

  const htmlClasses = new Set();
  const metaAttrs = new Map();
  const mockDoc = {
    documentElement: {
      dataset: {},
      style: {},
      classList: {
        toggle: (name, force) => {
          const on = force === undefined ? !htmlClasses.has(name) : Boolean(force);
          if (on) htmlClasses.add(name);
          else htmlClasses.delete(name);
          return on;
        },
        contains: (name) => htmlClasses.has(name),
      },
    },
    querySelector: (sel) =>
      sel === 'meta[name="theme-color"]'
        ? { setAttribute: (k, v) => metaAttrs.set(k, String(v)), getAttribute: (k) => metaAttrs.get(k) }
        : null,
    querySelectorAll: () => [btn],
  };

  const winListeners = new Map();
  let prefersDark = true;
  const mockWin = {
    matchMedia: () => ({
      get matches() {
        return prefersDark;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
    addEventListener: (ev, fn) => {
      if (!winListeners.has(ev)) winListeners.set(ev, []);
      winListeners.get(ev).push(fn);
    },
    removeEventListener: (ev, fn) => {
      const list = winListeners.get(ev) || [];
      const idx = list.indexOf(fn);
      if (idx >= 0) list.splice(idx, 1);
    },
    dispatchEvent: () => {},
  };

  // 1) Respects OS dark preference when storage is empty
  assert.equal(resolveInitialTheme({ storage: mockStorage, win: mockWin }), "dark");

  const btn = makeMockButton();
  const controller = initThemeToggle({ doc: mockDoc, win: mockWin, storage: mockStorage });
  assert.equal(controller.getTheme(), "dark");
  assert.equal(htmlClasses.has("dark"), true);
  assert.equal(mockDoc.documentElement.dataset.theme, "dark");
  assert.equal(btn.getAttribute("aria-pressed"), "true");
  assert.equal(btn.getAttribute("aria-label"), "Switch to light mode");
  assert.equal(btn.labelSlot.textContent, "Light");

  // 2) Clicking toggle switches to light and persists in localStorage
  btn.click();
  assert.equal(controller.getTheme(), "light");
  assert.equal(htmlClasses.has("dark"), false);
  assert.equal(mockDoc.documentElement.dataset.theme, "light");
  assert.equal(mockStorage.getItem(THEME_STORAGE_KEY), "light");
  assert.equal(btn.getAttribute("aria-pressed"), "false");
  assert.equal(btn.getAttribute("aria-label"), "Switch to dark mode");
  assert.equal(btn.labelSlot.textContent, "Dark");
  assert.equal(metaAttrs.get("content"), "#1e3a8a");

  // 3) Re-initializing picks up persisted preference even when OS prefers dark
  const controller2 = initThemeToggle({ doc: mockDoc, win: mockWin, storage: mockStorage });
  assert.equal(controller2.getTheme(), "light");

  // 4) Cross-tab storage event updates theme live
  for (const fn of winListeners.get("storage") || []) {
    fn({ key: THEME_STORAGE_KEY, newValue: "dark" });
  }
  assert.equal(controller2.getTheme(), "dark");
  assert.equal(htmlClasses.has("dark"), true);
  assert.equal(metaAttrs.get("content"), "#0b1220");

  controller.destroy();
  controller2.destroy();

  // 5) Contract check: all 5 HTML headers include data-theme-toggle + FOUC pre-paint bootstrap, and CSS defines dark tokens
  for (const htmlFile of ["portal.html", "parent.html", "student.html", "index.html", "apply.html"]) {
    const html = fs.readFileSync(path.resolve(htmlFile), "utf8");
    assert.ok(html.includes("data-theme-toggle"), `${htmlFile} must include a header data-theme-toggle button`);
    assert.ok(html.includes("schoolflow-theme"), `${htmlFile} must include the pre-paint theme bootstrap script`);
  }
  const schoolflowCss = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  const landingCss = fs.readFileSync(path.resolve("src/landing.css"), "utf8");
  assert.ok(schoolflowCss.includes(':root.dark') && schoolflowCss.includes('.sf-theme-toggle'));
  assert.ok(landingCss.includes(':root.dark') && landingCss.includes('.sf-theme-toggle'));
});

// ---------------------------------------------------------------------------
// 72. Daily Planner: Role-based defaults, presets, validation, overlap & strict student scoping
// ---------------------------------------------------------------------------
test("Daily Planner utilities: role defaults, automatic presets, validation, overlaps, and strict student scoping", () => {
  // 1) Role-based default categories and automatic meal/break presets for Student, Staff, and Parent
  const studentCats = getDefaultCategoriesForRole("student", "student");
  const staffCats = getDefaultCategoriesForRole("staff", "teacher");
  const parentCats = getDefaultCategoriesForRole("parent", "parent");
  assert.ok(studentCats.some((c) => c.key === "study"));
  assert.ok(studentCats.some((c) => c.key === "assignment"));
  assert.ok(!studentCats.some((c) => c.key === "staff_ops"), "Students must never get staff-only categories");
  assert.ok(staffCats.some((c) => c.key === "staff_ops"));
  assert.ok(parentCats.some((c) => c.key === "family"));

  for (const [portal, role] of [["student", "student"], ["staff", "teacher"], ["staff", "admin"], ["parent", "parent"]]) {
    const presets = getDefaultPresetsForRole(portal, role);
    const keys = presets.map((p) => p.key);
    assert.ok(keys.includes("breakfast"), `${portal}/${role} must include breakfast preset`);
    assert.ok(keys.includes("lunch"), `${portal}/${role} must include lunch preset`);
    assert.ok(keys.includes("dinner"), `${portal}/${role} must include dinner preset`);
    assert.ok(keys.some((k) => k.includes("break")), `${portal}/${role} must include break preset`);
    assert.ok(keys.includes("evening_review"), `${portal}/${role} must include evening review preset`);
  }

  // 2) Sanitization prevents malicious color strings and invalid time windows
  const cleanedCats = sanitizeCategoryList(
    [{ key: "custom_1", label: "Revision", color: "javascript:alert(1)" }, { key: "valid_2", label: "Math", color: "#0f766e" }],
    "student"
  );
  assert.equal(cleanedCats[0].color.startsWith("#"), true);
  assert.equal(cleanedCats[1].color, "#0f766e");

  const cleanedPresets = sanitizePresetList(
    [
      { key: "bad_time", title: "Broken", start_time: "14:00", end_time: "13:00", category_key: "meals", color_hex: "#b45309" },
      { key: "lunch", title: "Family Lunch", start_time: "12:30", end_time: "13:15", category_key: "meals", color_hex: "#b45309" },
    ],
    "parent"
  );
  assert.equal(cleanedPresets.length, 1);
  assert.equal(cleanedPresets[0].title, "Family Lunch");

  // 3) Block validation (timed block vs unscheduled task) & overlap detection
  const invalidEnd = validatePlannerBlockInput({
    plan_date: "2026-12-28",
    title: "Study Algebra",
    start_time: "15:00",
    end_time: "14:30",
  });
  assert.equal(invalidEnd.ok, false);

  const validTask = validatePlannerBlockInput({
    plan_date: "2026-12-28",
    title: "Pack geometry set",
    start_time: null,
    end_time: null,
  });
  assert.equal(validTask.ok, true);
  assert.equal(validTask.value.start_time, null);

  const overlaps = detectScheduleOverlaps([
    { id: "a", start_time: "09:00", end_time: "10:00" },
    { id: "b", start_time: "09:30", end_time: "10:30" },
    { id: "c", start_time: "11:00", end_time: "12:00" },
  ]);
  assert.equal(overlaps.has("a"), true);
  assert.equal(overlaps.has("b"), true);
  assert.equal(overlaps.has("c"), false);

  // 4) Strict announcement & student overlay scoping (ZERO staff-only leakage)
  assert.equal(isAnnouncementVisibleToPortal({ audience: "all", active: true }, "student"), true);
  assert.equal(isAnnouncementVisibleToPortal({ audience: "students", active: true }, "student"), true);
  assert.equal(isAnnouncementVisibleToPortal({ audience: "staff", active: true }, "student"), false);
  assert.equal(isAnnouncementVisibleToPortal({ audience: "teachers", active: true }, "student"), false);
  assert.equal(isAnnouncementVisibleToPortal({ audience: "parents", active: true }, "student"), false);

  const overlay = filterStudentOverlayData({
    schoolId: "sch-1",
    classId: "cls-jss2",
    studentId: "stu-1",
    userId: "user-stu-1",
    dateKey: "2026-12-28", // Monday (ISO weekday 1)
    timetables: [
      { id: "tt-1", school_id: "sch-1", class_id: "cls-jss2", day_of_week: 1, start_time: "08:00", end_time: "09:00", subject: "Mathematics", teacher_name: "Mr. Ade" },
      { id: "tt-other-class", school_id: "sch-1", class_id: "cls-ss3", day_of_week: 1, start_time: "08:00", end_time: "09:00", subject: "Physics", teacher_name: "Dr. Bello" },
      { id: "tt-other-school", school_id: "sch-2", class_id: "cls-jss2", day_of_week: 1, start_time: "09:00", end_time: "10:00", subject: "Secret School Class" },
    ],
    homework: [
      { id: "hw-1", school_id: "sch-1", class_id: "cls-jss2", subject: "Mathematics", title: "Fractions Worksheet", due_date: "2026-12-28" },
      { id: "hw-2", school_id: "sch-1", class_id: "cls-jss2", subject: "Science", title: "Mid-Term Quiz on Cells", due_date: "2026-12-29" },
      { id: "hw-other", school_id: "sch-1", class_id: "cls-ss3", subject: "Chemistry", title: "Other Class Homework", due_date: "2026-12-28" },
    ],
    submissions: [{ id: "sub-1", school_id: "sch-1", homework_id: "hw-1", student_id: "stu-1", status: "submitted" }],
    announcements: [
      { id: "ann-all", school_id: "sch-1", title: "Assembly at 8 AM", audience: "all", active: true },
      { id: "ann-stu", school_id: "sch-1", title: "Science Fair Registration", audience: "students", active: true },
      { id: "ann-staff", school_id: "sch-1", title: "Confidential Staff Salary Review", audience: "staff", active: true },
      { id: "ann-teachers", school_id: "sch-1", title: "Teacher Grading Calibration", audience: "teachers", active: true },
      { id: "ann-parents", school_id: "sch-1", title: "PTA Fee Notice", audience: "parents", active: true },
      { id: "ann-other-sch", school_id: "sch-2", title: "Other School Notice", audience: "all", active: true },
    ],
    meetings: [
      { id: "mtg-staff", school_id: "sch-1", title: "Staff Disciplinary Review", audience_type: "staff_only", status: "scheduled", scheduled_for: "2026-12-28T10:00:00Z" },
      { id: "mtg-class", school_id: "sch-1", title: "JSS2 Live Revision Session", audience_type: "class_parents", class_id: "cls-jss2", status: "scheduled", scheduled_for: "2026-12-28T11:00:00Z" },
      { id: "mtg-other-class", school_id: "sch-1", title: "SS3 Live Revision", audience_type: "class_parents", class_id: "cls-ss3", status: "scheduled", scheduled_for: "2026-12-28T11:00:00Z" },
    ],
  });

  assert.equal(overlay.scheduledSchoolBlocks.length, 2, "Should include only student's Monday timetable + own class session");
  assert.ok(overlay.scheduledSchoolBlocks.some((b) => b.title === "Mathematics"));
  assert.ok(overlay.scheduledSchoolBlocks.some((b) => b.title === "JSS2 Live Revision Session"));
  assert.ok(!overlay.scheduledSchoolBlocks.some((b) => b.title.includes("Staff Disciplinary")));
  assert.ok(!overlay.scheduledSchoolBlocks.some((b) => b.title.includes("Physics")));
  assert.ok(!overlay.scheduledSchoolBlocks.some((b) => b.title.includes("Secret School")));

  assert.equal(overlay.assignments.length, 1);
  assert.equal(overlay.assignments[0].status, "submitted");
  assert.equal(overlay.assessments.length, 1);
  assert.equal(overlay.assessments[0].title, "Mid-Term Quiz on Cells");

  assert.equal(overlay.announcements.length, 2);
  assert.ok(overlay.announcements.every((a) => ["all", "students"].includes(a.audience)));
});

// ---------------------------------------------------------------------------
// 73. Daily Planner API E2E: Auth, Auto-Presets, CRUD, Student Scoping & Cross-Tenant/User Isolation
// ---------------------------------------------------------------------------
test("Daily Planner API: enforces auth, auto-applies role presets, supports CRUD, blocks staff-only leakage to students, and isolates users/schools", async () => {
  __resetFallbackDailyPlannerForTests();

  const TOKENS = {
    stuA: { token: "token-student-a1-1234567890123456", userId: "user-stu-a1", email: "ada@school1.edu", portal: "student", schoolId: "sch-1", studentId: "stu-a1", classId: "cls-1a" },
    staffA: { token: "token-staff-a1-1234567890123456", userId: "user-staff-a1", email: "teacher@school1.edu", portal: "staff", role: "teacher", schoolId: "sch-1" },
    parentA: { token: "token-parent-a1-1234567890123456", userId: "user-parent-a1", email: "parent@school1.edu", portal: "parent", schoolId: "sch-1" },
    staffB: { token: "token-staff-b1-1234567890123456", userId: "user-staff-b1", email: "admin@school2.edu", portal: "staff", role: "admin", schoolId: "sch-2" },
  };

  const resolveActor = (authHeader = "") => {
    const bearer = String(authHeader || "").replace(/^Bearer\s+/i, "").trim();
    return Object.values(TOKENS).find((t) => t.token === bearer) || null;
  };

  await withMockFetch(async (rawUrl, init = {}) => {
    const urlStr = String(rawUrl);
    const actor = resolveActor(init?.headers?.Authorization || init?.headers?.authorization);

    // 1) Supabase Auth verification
    if (urlStr.includes("/auth/v1/user")) {
      if (!actor) return new Response(JSON.stringify({ message: "Invalid JWT" }), { status: 401 });
      return new Response(JSON.stringify({ id: actor.userId, email: actor.email }), { status: 200 });
    }

    // 2) Student auth resolution
    if (urlStr.includes("/rest/v1/student_user_links")) {
      if (actor?.portal === "student") {
        return new Response(JSON.stringify([{ school_id: actor.schoolId, student_id: actor.studentId, status: "active" }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
      if (actor?.portal === "student") {
        return new Response(JSON.stringify([{ school_id: actor.schoolId, role_key: "student", school_role: "student" }]), { status: 200 });
      }
      if (actor?.portal === "staff") {
        return new Response(JSON.stringify([{ school_id: actor.schoolId, role_key: actor.role, school_role: actor.role }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/rpc/schoolflow_my_school_id")) {
      return new Response(JSON.stringify(actor?.schoolId || null), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/profiles")) {
      if (actor?.portal === "staff") {
        return new Response(JSON.stringify([{ id: actor.userId, school_id: actor.schoolId, role: actor.role, full_name: actor.email }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/student_guardians")) {
      if (actor?.portal === "parent") {
        return new Response(JSON.stringify([{ student_id: "stu-a1", school_id: "sch-1", guardian_user_id: actor.userId }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/students")) {
      if (urlStr.includes("id=eq.stu-a1") || urlStr.includes("stu-a1")) {
        return new Response(JSON.stringify([{ id: "stu-a1", school_id: "sch-1", class_id: "cls-1a", full_name: "Ada Okafor", student_code: "SF/2026/001", active: true, admission_status: "admitted" }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }

    // 3) Simulate unmigrated planner tables (42P01) so fallback partitioned storage is exercised end-to-end
    if (urlStr.includes("/rest/v1/daily_planner_")) {
      return new Response(JSON.stringify({ code: "42P01", message: 'relation "public.daily_planner_blocks" does not exist' }), { status: 404 });
    }

    // 4) School overlay tables (include both student-valid and staff-only rows to prove strict filtering)
    if (urlStr.includes("/rest/v1/class_timetables")) {
      return new Response(JSON.stringify([
        { id: "tt-a", school_id: "sch-1", class_id: "cls-1a", day_of_week: 1, start_time: "08:30", end_time: "09:30", subject: "English Language", teacher_name: "Mrs. Obi", room: "Room 4" },
        { id: "tt-other", school_id: "sch-1", class_id: "cls-99", day_of_week: 1, start_time: "08:30", end_time: "09:30", subject: "Unauthorized Class" },
      ]), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/class_homework")) {
      return new Response(JSON.stringify([
        { id: "hw-a", school_id: "sch-1", class_id: "cls-1a", subject: "English Language", title: "Essay Outline", due_date: "2026-12-28", posted_by_name: "Mrs. Obi" },
        { id: "hw-exam", school_id: "sch-1", class_id: "cls-1a", subject: "Mathematics", title: "Unit Test 2", due_date: "2026-12-29", posted_by_name: "Mr. Ade" },
      ]), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/homework_submissions")) {
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/school_announcements")) {
      return new Response(JSON.stringify([
        { id: "ann-1", school_id: "sch-1", title: "Inter-House Sports Day", audience: "all", active: true, priority: "normal" },
        { id: "ann-2", school_id: "sch-1", title: "Staff Payroll Audit", audience: "staff", active: true, priority: "urgent" },
        { id: "ann-3", school_id: "sch-1", title: "Parents Evening Reminder", audience: "parents", active: true, priority: "normal" },
      ]), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/school_meetings")) {
      return new Response(JSON.stringify([
        { id: "m-staff", school_id: "sch-1", title: "Confidential Staff Briefing", audience_type: "staff_only", status: "scheduled", scheduled_for: "2026-12-28T07:45:00Z" },
        { id: "m-class", school_id: "sch-1", title: "Class 1A Reading Circle", audience_type: "class_parents", class_id: "cls-1a", status: "scheduled", scheduled_for: "2026-12-28T11:00:00Z" },
      ]), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/classes")) {
      return new Response(JSON.stringify([{ id: "cls-1a", name: "JSS 1A", teacher_id: "user-staff-a1" }]), { status: 200 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  }, async () => {
    // 1) Unauthenticated rejected with 401
    const unauthRes = makeRes();
    await handleDailyPlannerRequest(makeReq({ method: "GET", url: "/api/daily-planner?date=2026-12-28", token: "" }), unauthRes);
    assert.equal(unauthRes.out.statusCode, 401);

    // 2) Student GET auto-applies student routine presets (breakfast, lunch, dinner, breaks) and strips staff-only items
    const stuGet = makeRes();
    await handleDailyPlannerRequest(
      makeReq({
        method: "GET",
        url: "/api/daily-planner?date=2026-12-28&childId=stu-other",
        token: TOKENS.stuA.token,
        headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-1" },
      }),
      stuGet
    );
    assert.equal(stuGet.out.statusCode, 200);
    assert.equal(stuGet.out.json.portal, "student");
    assert.ok(stuGet.out.json.blocks.some((b) => b.preset_key === "breakfast"));
    assert.ok(stuGet.out.json.blocks.some((b) => b.preset_key === "lunch"));
    assert.ok(stuGet.out.json.blocks.some((b) => b.preset_key === "dinner"));
    assert.ok(stuGet.out.json.overlays.scheduledSchoolBlocks.some((b) => b.title === "English Language"));
    assert.ok(!stuGet.out.json.overlays.scheduledSchoolBlocks.some((b) => b.title.includes("Staff Briefing")), "Student must never see staff_only meetings");
    assert.ok(!stuGet.out.json.overlays.scheduledSchoolBlocks.some((b) => b.title.includes("Unauthorized Class")));
    assert.ok(stuGet.out.json.overlays.announcements.some((a) => a.title === "Inter-House Sports Day"));
    assert.ok(!stuGet.out.json.overlays.announcements.some((a) => a.title.includes("Staff Payroll")), "Student must never see staff announcements");
    assert.ok(!stuGet.out.json.overlays.announcements.some((a) => a.title.includes("Parents Evening")), "Student must not see parent-only announcements");
    assert.equal(stuGet.out.json.overlays.assignments.length, 1);
    assert.equal(stuGet.out.json.overlays.assessments.length, 1);

    // 3) Student creates a custom color-coded time block, updates it, marks it complete, and saves evening reflection
    const createRes = makeRes();
    await handleDailyPlannerRequest(
      makeReq({
        method: "POST",
        url: "/api/daily-planner",
        token: TOKENS.stuA.token,
        headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-1" },
        body: {
          action: "create_block",
          plan_date: "2026-12-28",
          title: "Practice Fractions Problems",
          start_time: "16:30",
          end_time: "17:15",
          category_key: "study",
          color_hex: "#0f766e",
          notes: "Focus on word problems",
        },
      }),
      createRes
    );
    assert.equal(createRes.out.statusCode, 201);
    const createdBlockId = createRes.out.json.block.id;
    assert.equal(createRes.out.json.block.color_hex, "#0f766e");

    const toggleRes = makeRes();
    await handleDailyPlannerRequest(
      makeReq({
        method: "POST",
        url: "/api/daily-planner",
        token: TOKENS.stuA.token,
        headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-1" },
        body: { action: "toggle_complete", id: createdBlockId, is_completed: true },
      }),
      toggleRes
    );
    assert.equal(toggleRes.out.statusCode, 200);
    assert.equal(toggleRes.out.json.block.is_completed, true);

    const journalRes = makeRes();
    await handleDailyPlannerRequest(
      makeReq({
        method: "POST",
        url: "/api/daily-planner",
        token: TOKENS.stuA.token,
        headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-1" },
        body: {
          action: "save_day_journal",
          plan_date: "2026-12-28",
          daily_focus: "Finish English essay outline",
          goals: [{ id: "g1", text: "Read chapter 3", done: true }],
          reflection: "Felt focused after lunch break.",
        },
      }),
      journalRes
    );
    assert.equal(journalRes.out.statusCode, 200);
    assert.equal(journalRes.out.json.day.daily_focus, "Finish English essay outline");
    assert.equal(journalRes.out.json.day.goals.length, 1);

    // 4) Staff member in same school sees staff briefings & staff announcements, AND CANNOT edit/delete Student's personal block
    const staffGet = makeRes();
    await handleDailyPlannerRequest(
      makeReq({
        method: "GET",
        url: "/api/daily-planner?date=2026-12-28",
        token: TOKENS.staffA.token,
        headers: { "x-schoolflow-portal": "staff", "x-schoolflow-school-id": "sch-1" },
      }),
      staffGet
    );
    assert.equal(staffGet.out.statusCode, 200);
    assert.equal(staffGet.out.json.portal, "staff");
    assert.ok(staffGet.out.json.overlays.announcements.some((a) => a.title === "Staff Payroll Audit"));
    assert.ok(staffGet.out.json.overlays.scheduledSchoolBlocks.some((b) => b.title === "Confidential Staff Briefing"));
    assert.ok(!staffGet.out.json.blocks.some((b) => b.id === createdBlockId), "Staff must never see student's personal planner blocks");

    const crossUserDelete = makeRes();
    await handleDailyPlannerRequest(
      makeReq({
        method: "POST",
        url: "/api/daily-planner",
        token: TOKENS.staffA.token,
        headers: { "x-schoolflow-portal": "staff", "x-schoolflow-school-id": "sch-1" },
        body: { action: "delete_block", id: createdBlockId },
      }),
      crossUserDelete
    );
    assert.equal(crossUserDelete.out.statusCode, 404, "Cross-user delete must be denied");

    // 5) Parent sees linked child's class overlay + parent notices, never staff-only briefings
    const parentGet = makeRes();
    await handleDailyPlannerRequest(
      makeReq({
        method: "GET",
        url: "/api/daily-planner?date=2026-12-28",
        token: TOKENS.parentA.token,
        headers: { "x-schoolflow-portal": "parent", "x-schoolflow-school-id": "sch-1" },
      }),
      parentGet
    );
    assert.equal(parentGet.out.statusCode, 200);
    assert.equal(parentGet.out.json.portal, "parent");
    assert.ok(parentGet.out.json.overlays.announcements.some((a) => a.title === "Parents Evening Reminder"));
    assert.ok(!parentGet.out.json.overlays.announcements.some((a) => a.title.includes("Staff Payroll")));
    assert.ok(!parentGet.out.json.overlays.scheduledSchoolBlocks.some((b) => b.title.includes("Staff Briefing")));

    // 6) School 2 user cannot access School 1 data or Student's block
    const crossTenantDel = makeRes();
    await handleDailyPlannerRequest(
      makeReq({
        method: "POST",
        url: "/api/daily-planner",
        token: TOKENS.staffB.token,
        headers: { "x-schoolflow-portal": "staff", "x-schoolflow-school-id": "sch-2" },
        body: { action: "delete_block", id: createdBlockId },
      }),
      crossTenantDel
    );
    assert.equal(crossTenantDel.out.statusCode, 404, "Cross-school delete must be denied");

    // 7) Student can customize category colors & presets and delete their own block
    const prefRes = makeRes();
    await handleDailyPlannerRequest(
      makeReq({
        method: "POST",
        url: "/api/daily-planner",
        token: TOKENS.stuA.token,
        headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-1" },
        body: {
          action: "save_preferences",
          auto_apply_presets: true,
          day_start_hour: 6,
          day_end_hour: 22,
          categories: [{ key: "study", label: "Deep Study", color: "#4338ca" }],
          presets: [{ key: "breakfast", title: "Early Breakfast", start_time: "06:15", end_time: "06:45", category_key: "meals", color_hex: "#b45309", enabled: true }],
        },
      }),
      prefRes
    );
    assert.equal(prefRes.out.statusCode, 200);
    assert.equal(prefRes.out.json.preferences.categories[0].label, "Deep Study");

    const ownDel = makeRes();
    await handleDailyPlannerRequest(
      makeReq({
        method: "POST",
        url: "/api/daily-planner",
        token: TOKENS.stuA.token,
        headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-1" },
        body: { action: "delete_block", id: createdBlockId },
      }),
      ownDel
    );
    assert.equal(ownDel.out.statusCode, 200);
  });
});

// ---------------------------------------------------------------------------
// 74. Daily Planner: SQL migration RLS, Vercel routing, and Student/Staff/Parent portal wiring
// ---------------------------------------------------------------------------
test("Daily Planner: SQL migration RLS, Vercel 12-function compliance, and all 3 portal integrations", () => {
  const migrationPath = path.resolve("supabase/migrations/20261228100000_schoolflow_daily_planner.sql");
  assert.ok(fs.existsSync(migrationPath), "Daily Planner additive SQL migration must exist");
  const sql = fs.readFileSync(migrationPath, "utf8");
  for (const tbl of ["daily_planner_blocks", "daily_planner_days", "daily_planner_preferences"]) {
    assert.ok(sql.includes(`public.${tbl}`), `Migration must define ${tbl}`);
  }
  assert.ok(sql.includes("ENABLE ROW LEVEL SECURITY"), "Migration must enable RLS");
  assert.ok(
    /(?:\(SELECT\s+auth\.uid\(\)\)|auth\.uid\(\))\s*=\s*user_id/.test(sql),
    "RLS must enforce strict per-user ownership"
  );
  assert.ok(sql.includes("schoolflow_planner_user_in_school"), "RLS must enforce school tenant membership");
  assert.ok(
    /SET\s+search_path\s*=\s*(?:''|public)/.test(sql),
    "SECURITY DEFINER helper must lock search_path"
  );
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema'"), "Migration must reload PostgREST schema");

  const vercelJson = JSON.parse(fs.readFileSync(path.resolve("vercel.json"), "utf8"));
  assert.ok(
    vercelJson.rewrites.some((r) => r.source === "/api/daily-planner" && r.destination === "/api/roadmap?route=daily-planner"),
    "vercel.json must route /api/daily-planner through /api/roadmap"
  );
  const roadmapSrc = fs.readFileSync(path.resolve("api/roadmap.js"), "utf8");
  assert.ok(roadmapSrc.includes('route === "daily-planner"'));
  const serverSrc = fs.readFileSync(path.resolve("server.mjs"), "utf8");
  assert.ok(serverSrc.includes("/api/daily-planner"));

  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('data-tab="planner"') && portalHtml.includes('id="staffDailyPlannerMount"'));
  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  assert.ok(parentHtml.includes('data-tab="planner"') && parentHtml.includes('id="parentDailyPlannerMount"'));
  const studentHtml = fs.readFileSync(path.resolve("student.html"), "utf8");
  assert.ok(studentHtml.includes('data-student-tab="planner"') && studentHtml.includes('id="studentDailyPlannerMount"'));

  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.ok(css.includes(".sf-dp-shell") && css.includes(".sf-dp-spread") && css.includes(":root.dark .sf-dp-"));
});

// ---------------------------------------------------------------------------
// 75. Daily Planner Enhancements: Neutral Defaults, All-day, 15-Min Drag/Resize, Android Touch & Overlap Warnings
// ---------------------------------------------------------------------------
test("Daily Planner: neutral defaults (no religious/scripture items), 15-min drag/resize, All-day & reposition_block API, Android touch & overlap warnings", async () => {
  const {
    PLANNER_MIN_DURATION_MINUTES,
    PLANNER_SNAP_MINUTES,
    computeMovedBlockTimes,
    computeResizedBlockTimes,
    findBlockConflicts,
    getDefaultCategoriesForRole,
    getDefaultPresetsForRole,
    isBlockAllDay,
    snapMinutes,
    summarizeScheduleOverlaps,
    validateRepositionBlockInput,
  } = await import("../src/daily-planner-utils.js");

  // 1) Strict neutral defaults audit across all Daily Planner files & role defaults (zero religious/scripture defaults)
  const religiousTermsRe = /\b(scripture|preach\s+my\s+gospel|missionary|devotional|prayer|bible|gospel|sermon|worship)\b/i;
  for (const relPath of [
    "src/daily-planner-utils.js",
    "src/daily-planner-ui.js",
    "api/_lib/daily-planner.js",
    "supabase/migrations/20261228100000_schoolflow_daily_planner.sql",
    "supabase/migrations/20261228110000_daily_planner_all_day.sql",
  ]) {
    const content = fs.readFileSync(path.resolve(relPath), "utf8");
    assert.ok(!religiousTermsRe.test(content), `${relPath} must not contain religious or scripture planner defaults/copy`);
  }
  const fullCss = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  const dpCssStart = fullCss.indexOf("/* =========================================================================\n * SchoolFlow Daily Planner");
  assert.ok(dpCssStart > 0, "Daily Planner CSS section must exist");
  const dpCssSlice = fullCss.slice(dpCssStart);
  assert.ok(!religiousTermsRe.test(dpCssSlice), "Daily Planner CSS section must not contain religious references");

  for (const [portal, role] of [
    ["student", "student"],
    ["parent", "parent"],
    ["staff", "teacher"],
    ["staff", "admin"],
    ["staff", "bursar"],
  ]) {
    const cats = getDefaultCategoriesForRole(portal, role);
    const presets = getDefaultPresetsForRole(portal, role);
    assert.ok(cats.length >= 5, `${portal}/${role} must have neutral default categories`);
    assert.ok(presets.length >= 5, `${portal}/${role} must have neutral default presets`);
    for (const c of cats) {
      assert.ok(!religiousTermsRe.test(`${c.key} ${c.label}`), `Category ${c.label} must be neutral`);
    }
    for (const p of presets) {
      assert.ok(!religiousTermsRe.test(`${p.key} ${p.title} ${p.notes}`), `Preset ${p.title} must be neutral`);
    }
  }

  // 2) 15-minute snapping, drag-move, and top/bottom edge resize math
  assert.equal(PLANNER_SNAP_MINUTES, 15);
  assert.equal(PLANNER_MIN_DURATION_MINUTES, 15);
  assert.equal(snapMinutes(52), 45);
  assert.equal(snapMinutes(53), 60);
  assert.equal(snapMinutes(90), 90);

  const moved = computeMovedBlockTimes({
    startMins: 9 * 60,
    endMins: 10 * 60,
    deltaMinutes: 22,
    minStartMins: 6 * 60,
    maxEndMins: 22 * 60,
  });
  assert.equal(moved.start_time, "09:15");
  assert.equal(moved.end_time, "10:15");
  assert.equal(moved.durationMinutes, 60);

  const clampedMove = computeMovedBlockTimes({
    startMins: 21 * 60,
    endMins: 22 * 60,
    deltaMinutes: 180,
    minStartMins: 6 * 60,
    maxEndMins: 22 * 60,
  });
  assert.equal(clampedMove.start_time, "21:00");
  assert.equal(clampedMove.end_time, "22:00");

  const resizedBottom = computeResizedBlockTimes({
    startMins: 9 * 60,
    endMins: 10 * 60,
    edge: "bottom",
    deltaMinutes: 34,
    minStartMins: 6 * 60,
    maxEndMins: 22 * 60,
  });
  assert.equal(resizedBottom.start_time, "09:00");
  assert.equal(resizedBottom.end_time, "10:30");

  const resizedTopMin = computeResizedBlockTimes({
    startMins: 9 * 60,
    endMins: 10 * 60,
    edge: "top",
    deltaMinutes: 120, // tries to collapse past end -> must stop at min 15m duration
    minStartMins: 6 * 60,
    maxEndMins: 22 * 60,
  });
  assert.equal(resizedTopMin.start_time, "09:45");
  assert.equal(resizedTopMin.end_time, "10:00");
  assert.equal(resizedTopMin.durationMinutes, 15);

  // 3) Overlap conflict detection & All-day exclusion
  const allDaySample = { id: "ad-1", title: "Science Fair", is_all_day: true, start_time: null, end_time: null, block_kind: "all_day" };
  assert.equal(isBlockAllDay(allDaySample), true);
  const scheduleSample = [
    allDaySample,
    { id: "tt-1", title: "Mathematics", start_time: "09:00", end_time: "10:00", _isSchoolOverlay: true },
    { id: "blk-1", title: "Focused Study", start_time: "09:30", end_time: "10:30", is_all_day: false },
    { id: "blk-2", title: "Lunch", start_time: "13:00", end_time: "13:45", is_all_day: false },
  ];
  const conflicts = findBlockConflicts(scheduleSample[2], scheduleSample);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].title, "Mathematics");
  assert.equal(conflicts[0].isSchool, true);
  assert.equal(findBlockConflicts(allDaySample, scheduleSample).length, 0, "All-day items must not conflict with timed blocks");

  const pairs = summarizeScheduleOverlaps(scheduleSample);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].involvesSchool, true);

  // Validate reposition input guardrails
  assert.equal(validateRepositionBlockInput({ id: "b1", start_time: "10:00", end_time: "10:10" }).ok, false);
  assert.equal(validateRepositionBlockInput({ id: "b1", start_time: "10:00", end_time: "10:15" }).ok, true);
  assert.equal(validateRepositionBlockInput({ id: "b1", is_all_day: true }).value.block_kind, "all_day");

  // 4) E2E API test for All-day creation, reposition_block (timed <-> all-day, move, resize), and cross-user/cross-tenant isolation
  __resetFallbackDailyPlannerForTests();

  const TOKENS = {
    stuA: { token: "tok-stu-v2-1234567890123456", userId: "user-stu-v2", email: "stu@school1.test", schoolId: "sch-v2-1", studentId: "stu-v2-1", role: "student", portal: "student" },
    staffOther: { token: "tok-staff-v2-1234567890123456", userId: "user-staff-v2", email: "staff@school1.test", schoolId: "sch-v2-1", role: "teacher", portal: "staff" },
    staffTenant2: { token: "tok-staff-t2-1234567890123456", userId: "user-staff-t2", email: "admin@school2.test", schoolId: "sch-v2-2", role: "admin", portal: "staff" },
  };
  const resolveActor = (authHeader = "") => {
    const bearer = String(authHeader || "").replace(/^Bearer\s+/i, "").trim();
    return Object.values(TOKENS).find((t) => t.token === bearer) || null;
  };

  await withMockFetch(async (url, init = {}) => {
    const urlStr = String(url || "");
    const actor = resolveActor(init?.headers?.Authorization || init?.headers?.authorization);

    if (urlStr.includes("/auth/v1/user")) {
      if (!actor) return new Response(JSON.stringify({ message: "Invalid JWT" }), { status: 401 });
      return new Response(JSON.stringify({ id: actor.userId, email: actor.email, user_metadata: {} }), {
        status: 200,
      });
    }
    if (urlStr.includes("/rest/v1/student_user_links")) {
      if (actor?.portal === "student") {
        return new Response(JSON.stringify([{ school_id: actor.schoolId, student_id: actor.studentId, status: "active" }]), {
          status: 200,
        });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
      if (!actor) return new Response(JSON.stringify([]), { status: 200 });
      return new Response(
        JSON.stringify([{ school_id: actor.schoolId, role_key: actor.role, school_role: actor.role }]),
        { status: 200 }
      );
    }
    if (urlStr.includes("/rest/v1/rpc/schoolflow_my_school_id")) {
      return new Response(JSON.stringify(actor?.schoolId || null), { status: 200 });
    }
    if (urlStr.includes("/rest/v1/profiles")) {
      return new Response(
        JSON.stringify(actor?.portal === "staff" ? [{ id: actor.userId, school_id: actor.schoolId, role: actor.role }] : []),
        { status: 200 }
      );
    }
    if (urlStr.includes("/rest/v1/daily_planner_")) {
      return new Response(JSON.stringify({ code: "42P01", message: "relation does not exist" }), { status: 404 });
    }
    return new Response(JSON.stringify([]), { status: 200 });
  }, async () => {
      // Create an All-day activity
      const createAllDay = makeRes();
      await handleDailyPlannerRequest(
        makeReq({
          method: "POST",
          url: "/api/daily-planner",
          token: TOKENS.stuA.token,
          headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-v2-1" },
          body: {
            action: "create_block",
            plan_date: "2026-12-28",
            title: "Inter-House Sports Day",
            is_all_day: true,
            category_key: "break",
            color_hex: "#0f766e",
          },
        }),
        createAllDay
      );
      assert.equal(createAllDay.out.statusCode, 201);
      assert.equal(createAllDay.out.json.block.is_all_day, true);
      assert.equal(createAllDay.out.json.block.start_time, null);
      assert.equal(createAllDay.out.json.block.end_time, null);
      assert.equal(createAllDay.out.json.block.block_kind, "all_day");
      const blockId = createAllDay.out.json.block.id;

      // Drag All-day -> timed slot (09:15–10:15) via reposition_block
      const toTimed = makeRes();
      await handleDailyPlannerRequest(
        makeReq({
          method: "PATCH",
          url: "/api/daily-planner",
          token: TOKENS.stuA.token,
          headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-v2-1" },
          body: {
            action: "reposition_block",
            id: blockId,
            is_all_day: false,
            start_time: "09:15",
            end_time: "10:15",
          },
        }),
        toTimed
      );
      assert.equal(toTimed.out.statusCode, 200);
      assert.equal(toTimed.out.json.block.is_all_day, false);
      assert.equal(toTimed.out.json.block.start_time, "09:15");
      assert.equal(toTimed.out.json.block.end_time, "10:15");

      // Resize bottom edge to 11:00
      const resized = makeRes();
      await handleDailyPlannerRequest(
        makeReq({
          method: "PATCH",
          url: "/api/daily-planner",
          token: TOKENS.stuA.token,
          headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-v2-1" },
          body: {
            action: "reposition_block",
            id: blockId,
            is_all_day: false,
            start_time: "09:15",
            end_time: "11:00",
          },
        }),
        resized
      );
      assert.equal(resized.out.statusCode, 200);
      assert.equal(resized.out.json.block.end_time, "11:00");

      // Reject < 15m duration
      const tooShort = makeRes();
      await handleDailyPlannerRequest(
        makeReq({
          method: "PATCH",
          url: "/api/daily-planner",
          token: TOKENS.stuA.token,
          headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-v2-1" },
          body: {
            action: "reposition_block",
            id: blockId,
            is_all_day: false,
            start_time: "09:15",
            end_time: "09:20",
          },
        }),
        tooShort
      );
      assert.equal(tooShort.out.statusCode, 400);

      // Drag timed block back to All-day band
      const backToAllDay = makeRes();
      await handleDailyPlannerRequest(
        makeReq({
          method: "PATCH",
          url: "/api/daily-planner",
          token: TOKENS.stuA.token,
          headers: { "x-schoolflow-portal": "student", "x-schoolflow-school-id": "sch-v2-1" },
          body: { action: "reposition_block", id: blockId, is_all_day: true },
        }),
        backToAllDay
      );
      assert.equal(backToAllDay.out.statusCode, 200);
      assert.equal(backToAllDay.out.json.block.is_all_day, true);
      assert.equal(backToAllDay.out.json.block.start_time, null);

      // Cross-user reposition_block in same school must be denied (404)
      const crossUser = makeRes();
      await handleDailyPlannerRequest(
        makeReq({
          method: "PATCH",
          url: "/api/daily-planner",
          token: TOKENS.staffOther.token,
          headers: { "x-schoolflow-portal": "staff", "x-schoolflow-school-id": "sch-v2-1" },
          body: { action: "reposition_block", id: blockId, is_all_day: false, start_time: "12:00", end_time: "13:00" },
        }),
        crossUser
      );
      assert.equal(crossUser.out.statusCode, 404);

      // Cross-tenant reposition_block in another school must be denied (404)
      const crossTenant = makeRes();
      await handleDailyPlannerRequest(
        makeReq({
          method: "PATCH",
          url: "/api/daily-planner",
          token: TOKENS.staffTenant2.token,
          headers: { "x-schoolflow-portal": "staff", "x-schoolflow-school-id": "sch-v2-2" },
          body: { action: "reposition_block", id: blockId, is_all_day: false, start_time: "12:00", end_time: "13:00" },
        }),
        crossTenant
      );
      assert.equal(crossTenant.out.statusCode, 404);
    });

  // 5) UI, Android touch, overlap warning & additive SQL migration contracts
  const upgradeSqlPath = path.resolve("supabase/migrations/20261228110000_daily_planner_all_day.sql");
  assert.ok(fs.existsSync(upgradeSqlPath), "Additive All-day upgrade SQL migration must exist");
  const upgradeSql = fs.readFileSync(upgradeSqlPath, "utf8");
  assert.ok(upgradeSql.includes("is_all_day") && upgradeSql.includes("'all_day'") && upgradeSql.includes("NOTIFY pgrst, 'reload schema'"));

  const uiSrc = fs.readFileSync(path.resolve("src/daily-planner-ui.js"), "utf8");
  for (const token of [
    "data-dp-resize",
    "data-dp-drag-handle",
    "data-dp-allday-zone",
    "data-dp-allday-drag",
    "data-dp-overlap-banner",
    "data-dp-drop-ghost",
    "data-dp-drag-hud",
    "pointerdown",
    "pointermove",
    "pointerup",
    "setPointerCapture",
    "touchmove",
    "passive: false",
    'action: "reposition_block"',
  ]) {
    assert.ok(uiSrc.includes(token), `src/daily-planner-ui.js must include ${token}`);
  }

  for (const cssToken of [
    ".sf-dp-allday-band",
    ".sf-dp-overlap-banner",
    ".sf-dp-resize-handle",
    ".sf-dp-drag-grip",
    ".sf-dp-drag-hud",
    ".sf-dp-drop-ghost",
    "touch-action: none",
    "@media (pointer: coarse)",
  ]) {
    assert.ok(dpCssSlice.includes(cssToken), `Daily Planner CSS must include ${cssToken}`);
  }
});

// ---------------------------------------------------------------------------
// Staff Profile Photo Storage RLS Fix (HTTP 403) — Hardening, RBAC & Migration Verification
// ---------------------------------------------------------------------------
test("Staff profile photo RLS fix enforces all active staff roles, tenant/user isolation, upsert replacement, and hardened SQL migration", async () => {
  const schoolA = "0a953bb3-72d7-45fd-8223-ea6b291e3cc9";
  const schoolB = "9b853bb3-72d7-45fd-8223-ea6b291e3dd0";
  const staffUidA = "1ec7f402-ee62-44ff-a103-a83802efb551";
  const staffUidB = "2fc7f402-ee62-44ff-a103-a83802efb662";

  // 1. All legitimate active staff roles are authorized for their own photo; parents & students excluded
  for (const role of ["admin", "head_teacher", "teacher", "bursar", "finance", "security", "front_desk", "staff"]) {
    assert.equal(STAFF_PROFILE_PHOTO_ROLES.has(role), true, `Expected ${role} in STAFF_PROFILE_PHOTO_ROLES`);
    assert.equal(canManageOwnStaffPhoto(role, staffUidA, staffUidA), true, `${role} should manage own photo`);
    assert.equal(canManageOwnStaffPhoto(role, staffUidB, staffUidA), false, `${role} must not manage another staff member's photo`);
  }
  for (const excluded of ["parent", "student", "", "guest", "anon"]) {
    assert.equal(canManageOwnStaffPhoto(excluded, staffUidA, staffUidA), false, `${excluded || "empty"} must be excluded`);
  }

  // 2. Canonical failing path from report (`{schoolA}/{staffUidA}/profile.jpg`) is generated & validated cleanly
  const canonicalCandidates = buildStaffPhotoUploadCandidates(staffUidA, "jpg", {
    schoolId: schoolA,
    uniqueTag: "1735300000000",
  });
  assert.equal(canonicalCandidates.length, 2);
  assert.equal(canonicalCandidates[0].objectPath, `${schoolA}/${staffUidA}/profile-1735300000000.jpg`);
  assert.equal(canonicalCandidates[0].upsert, false);
  assert.equal(canonicalCandidates[1].objectPath, `${schoolA}/${staffUidA}/profile.jpg`);
  assert.equal(canonicalCandidates[1].upsert, true);

  // Strict cross-user and cross-school rejection
  assert.equal(isOwnedStaffPhotoPath(staffUidA, `${schoolA}/${staffUidA}/profile.jpg`, schoolA), true);
  assert.equal(isOwnedStaffPhotoPath(staffUidA, `${schoolA}/${staffUidB}/profile.jpg`, schoolA), false, "Must reject another user in same school");
  assert.equal(isOwnedStaffPhotoPath(staffUidA, `${schoolB}/${staffUidA}/profile.jpg`, schoolA), false, "Must reject same user in another school");
  assert.equal(isOwnedStaffPhotoPath(staffUidA, `${schoolA}/${staffUidA}/../${staffUidB}/profile.jpg`, schoolA), false, "Must reject path traversal");
  assert.equal(isOwnedStaffPhotoPath(staffUidA, `${schoolA}/${staffUidA}/evil.svg`, schoolA), false, "Must reject SVG extension");

  // 3. Direct upsert replacement on canonical `profile.jpg` works with simulated SELECT+INSERT+UPDATE RLS
  const bucketStore = new Map();
  const upsertMockFetch = async (input, init = {}) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    const method = String(init?.method || "GET").toUpperCase();
    const hdrs = new Headers(init?.headers || {});
    if (u.pathname.startsWith("/storage/v1/object/staff-profile-photos/") && (method === "POST" || method === "PUT")) {
      const objPath = decodeURIComponent(u.pathname.slice("/storage/v1/object/staff-profile-photos/".length));
      const isUpsert = String(hdrs.get("x-upsert") || "").toLowerCase() === "true";
      if (!objPath.startsWith(`${schoolA}/${staffUidA}/`)) {
        return jsonResponse({ statusCode: "403", error: "AccessDenied", message: "new row violates row-level security policy", code: "AccessDenied" }, 400);
      }
      if (bucketStore.has(objPath) && !isUpsert) {
        return jsonResponse({ statusCode: "409", error: "Duplicate", message: "The resource already exists", code: "AlreadyExists" }, 400);
      }
      bucketStore.set(objPath, { updated_at: new Date().toISOString() });
      return jsonResponse({ Id: "obj-upsert", Key: `staff-profile-photos/${objPath}` }, 200);
    }
    return jsonResponse({ error: "Not found" }, 404);
  };
  const testClient = createClient("https://jzrxzbejnudzkhbjyxai.supabase.co", "sb_publishable_test_key_1234567890123", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: upsertMockFetch },
  });
  const fixedPath = `${schoolA}/${staffUidA}/profile.jpg`;
  const firstPut = await testClient.storage.from(STAFF_PROFILE_PHOTO_BUCKET).upload(fixedPath, new Uint8Array([0xff, 0xd8, 0xff]), {
    upsert: true,
    contentType: "image/jpeg",
  });
  assert.equal(firstPut.error, null, "Initial canonical upload must succeed");
  const replacePut = await testClient.storage.from(STAFF_PROFILE_PHOTO_BUCKET).upload(fixedPath, new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), {
    upsert: true,
    contentType: "image/jpeg",
  });
  assert.equal(replacePut.error, null, "Upsert replacement on existing canonical path must succeed");
  const crossUserPut = await testClient.storage.from(STAFF_PROFILE_PHOTO_BUCKET).upload(`${schoolA}/${staffUidB}/profile.jpg`, new Uint8Array([0xff, 0xd8, 0xff]), {
    upsert: true,
    contentType: "image/jpeg",
  });
  assert.ok(crossUserPut.error && isStorageRlsOrPolicyError(crossUserPut.error), "Cross-user upload must fail with 403 RLS");
  const crossSchoolPut = await testClient.storage.from(STAFF_PROFILE_PHOTO_BUCKET).upload(`${schoolB}/${staffUidA}/profile.jpg`, new Uint8Array([0xff, 0xd8, 0xff]), {
    upsert: true,
    contentType: "image/jpeg",
  });
  assert.ok(crossSchoolPut.error && isStorageRlsOrPolicyError(crossSchoolPut.error), "Cross-school upload must fail with 403 RLS");

  // 4. Hardened SQL migration verification (`20261228140000_staff_profile_photos_storage_rls_fix.sql`)
  const migrationPath = path.resolve("supabase/migrations/20261228140000_staff_profile_photos_storage_rls_fix.sql");
  assert.ok(fs.existsSync(migrationPath), "Staff profile photo RLS fix migration must exist");
  const sql = fs.readFileSync(migrationPath, "utf8");

  // Private bucket + strict MIME & 2 MB size limit; never public
  assert.ok(sql.includes("'staff-profile-photos'"));
  assert.ok(sql.includes("public = false"));
  assert.ok(sql.includes("2097152"));
  assert.ok(sql.includes("ARRAY['image/jpeg', 'image/png', 'image/webp']"));
  assert.ok(!/public\s*=\s*true/i.test(sql), "Migration must never make staff-profile-photos public");
  assert.ok(!/DISABLE\s+ROW\s+LEVEL\s+SECURITY/i.test(sql), "Migration must never disable RLS");
  assert.ok(!/user_metadata/i.test(sql.replace(/--.*$/gm, "")), "SQL authorization must never trust user_metadata");

  // All four Storage policies + all four table policies for authenticated role
  for (const policyName of [
    "staff_profile_photos_storage_select",
    "staff_profile_photos_storage_insert",
    "staff_profile_photos_storage_update",
    "staff_profile_photos_storage_delete",
    "staff_profile_photos_table_select",
    "staff_profile_photos_table_insert",
    "staff_profile_photos_table_update",
    "staff_profile_photos_table_delete",
  ]) {
    assert.ok(sql.includes(`CREATE POLICY "${policyName}"`), `Migration missing policy ${policyName}`);
  }

  // Authoritative membership & organization admin support + subscription guard + Staging 20261222143947 compatibility
  for (const token of [
    "PRIMARY KEY (user_id, school_id)",
    "staff_profile_photos_object_path_matches_owner",
    "staff_profile_photos_object_path_valid",
    "trg_staff_profile_photos_touch",
    "GRANT ALL ON public.staff_profile_photos TO service_role",
    "private.schoolflow_is_active_staff_for_school",
    "private.schoolflow_has_any_active_staff_membership",
    "private.schoolflow_staff_photo_subscription_ok",
    "private.schoolflow_staff_photo_object_allowed",
    "public.school_memberships",
    "public.organization_memberships",
    "organization_owner",
    "organization_admin",
    "'bursar'",
    "'finance'",
    "'security'",
    "'front_desk'",
    "private.schoolflow_subscription_access_allowed",
    "NOTIFY pgrst, 'reload schema'",
  ]) {
    assert.ok(sql.includes(token), `Migration missing expected security token: ${token}`);
  }

  // Verify ordering & idempotency across all four consolidated Staging migrations
  const migNotif = fs.readFileSync(path.resolve("supabase/migrations/20261228130000_schoolflow_notifications_centre_upgrade.sql"), "utf8");
  const migCal = fs.readFileSync(path.resolve("supabase/migrations/20261228130500_schoolflow_calendar_and_events.sql"), "utf8");
  const migRep = fs.readFileSync(path.resolve("supabase/migrations/20261228131000_schoolflow_report_cards_and_fee_items.sql"), "utf8");
  assert.ok(migNotif.includes("CREATE TABLE IF NOT EXISTS public.school_notifications"));
  assert.ok(migNotif.includes("school_notifications_priority_check"));
  assert.ok(migNotif.includes("'radio_voice_note'") && migNotif.includes("'meeting_invited'"));
  assert.ok(migNotif.includes("trg_school_notifications_guard_update"));
  assert.ok(migCal.includes("CREATE SCHEMA IF NOT EXISTS private") && migCal.includes("trg_school_calendar_events_touch"));
  assert.ok(migRep.includes("to_regclass('public.school_fee_records')") && migRep.includes("trg_school_fee_structures_touch"));

  // Must NOT touch unrelated storage buckets or student photo persistence migration
  const sqlNoComments = sql.replace(/--.*$/gm, "");
  assert.ok(!sqlNoComments.includes("schoolflow-learn-files"), "Must not touch schoolflow-learn-files policies");
  assert.ok(!sqlNoComments.includes("schoolflow-radio-audio"), "Must not touch schoolflow-radio-audio policies");
  assert.ok(fs.existsSync(path.resolve("supabase/migrations/20261222123000_student_profile_photo_persistence.sql")));

  // 5. Mobile & desktop file picker wiring + workspace sync check
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(
    portalHtml.includes('id="staffPhotoFileInput"') && portalHtml.includes('class="sr-only"'),
    "#staffPhotoFileInput should use sr-only for reliable mobile + desktop file picker activation"
  );
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(portalJs.includes("schoolflow_set_active_school"), "uploadMyStaffProfilePhoto should sync active school workspace context");
});

// ---------------------------------------------------------------------------
// 26. January Readiness Sprint Regression Suite (Security, RBAC, Schema & UI)
// ---------------------------------------------------------------------------
test("Finance settings uses school_fee_records.payment_status, validates partial bank details, and matches 20261228131000 schema", async () => {
  __resetFinanceSettingsFallbackForTests();
  const schoolId = "11111111-1111-4111-8111-111111111111";
  const adminUid = "22222222-2222-4222-8222-222222222222";
  const studentId = "33333333-3333-4333-8333-333333333333";
  const seenUrls = [];
  const seenPayloads = [];

  const mockFetch = async (input, init = {}) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    const method = String(init?.method || "GET").toUpperCase();
    seenUrls.push(`${method} ${u.pathname}${u.search}`);
    if (u.pathname === "/auth/v1/user") {
      return jsonResponse({ id: adminUid, email: "bursar@school.test" });
    }
    if (u.pathname === "/rest/v1/school_memberships") {
      return jsonResponse([{ school_id: schoolId, role_key: "bursar", status: "active", is_primary: true }]);
    }
    if (u.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: adminUid, school_id: schoolId, role: "bursar", full_name: "School Bursar" }]);
    }
    if (u.pathname === "/rest/v1/students") {
      return jsonResponse([{ id: studentId }]);
    }
    if (u.pathname === "/rest/v1/school_fee_records" && method === "GET") {
      assert.ok(u.search.includes("payment_status"), "Fee record select must query payment_status, not status");
      assert.ok(!/select=[^&]*\bstatus\b/.test(u.search), "Fee record select must never query non-existent status column");
      return jsonResponse([]);
    }
    if (u.pathname === "/rest/v1/school_fee_records" && method === "POST") {
      const body = JSON.parse(String(init.body || "{}"));
      seenPayloads.push(body);
      assert.equal(body.payment_status, "unpaid", "Insert payload must set payment_status");
      assert.equal(body.status, undefined, "Insert payload must not set non-existent status column");
      assert.equal(body.amount_paid, 0, "Upsert must never fabricate payments");
      return jsonResponse([{ id: "44444444-4444-4444-8444-444444444444", ...body }], 201);
    }
    return jsonResponse([]);
  };

  await withMockFetch(mockFetch, async () => {
    // Partial bank account name alone must be rejected with 400
    const badBankRes = makeRes();
    await handleFinanceSettingsRequest(
      makeReq({
        method: "POST",
        url: "/api/finance/settings",
        body: { action: "save_bank_details", bank_account_name: "Mento Academy Account" },
      }),
      badBankRes
    );
    assert.equal(badBankRes.out.statusCode, 400);

    // Upsert unpaid fee record uses payment_status column cleanly
    const upsertRes = makeRes();
    await handleFinanceSettingsRequest(
      makeReq({
        method: "POST",
        url: "/api/finance/settings",
        body: {
          action: "upsert_fee_record",
          student_id: studentId,
          academic_year: "2026/2027",
          term: "First Term",
          amount_due: 85000,
          due_date: "2027-01-25",
          fee_items: [
            { category: "tuition", label: "Tuition", amount: 75000 },
            { category: "books", label: "Books", amount: 10000 },
          ],
        },
      }),
      upsertRes
    );
    assert.equal(upsertRes.out.statusCode, 200);
    assert.equal(upsertRes.out.json.updatedCount, 1);
    assert.equal(seenPayloads.length, 1);
  });

  // SQL migration 20261228131000 aligns notes, is_active, and expanded finance RLS helper
  const migRep = fs.readFileSync(
    path.resolve("supabase/migrations/20261228131000_schoolflow_report_cards_and_fee_items.sql"),
    "utf8"
  );
  assert.ok(migRep.includes("notes text DEFAULT ''"));
  assert.ok(migRep.includes("is_active boolean NOT NULL DEFAULT true"));
  assert.ok(migRep.includes("ADD COLUMN IF NOT EXISTS notes"));
  assert.ok(migRep.includes("ADD COLUMN IF NOT EXISTS is_active"));
  assert.ok(migRep.includes("private.schoolflow_can_manage_school_finance"));
  assert.ok(migRep.includes("public.school_ownership_history"));
  assert.ok(migRep.includes("public.school_finance_permissions"));
});

test("Report cards blocks non-academic staff with 403 (no 500 crash) and notifications coerce bulk entityIds to valid UUIDs", async () => {
  __resetFallbackReportCardsForTests();
  __resetFallbackNotificationsForTests();
  const schoolId = "11111111-1111-4111-8111-111111111111";
  const bursarUid = "22222222-2222-4222-8222-222222222222";
  const teacherUid = "33333333-3333-4333-8333-333333333333";
  const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  // Deterministic UUID coercion for non-UUID strings (e.g. bulk publish keys)
  const bulkUuid1 = normalizeNotificationEntityId("bulk:11111111-1111-4111-8111-111111111111:school:2026/2027:First Term");
  const bulkUuid2 = normalizeNotificationEntityId("bulk:11111111-1111-4111-8111-111111111111:school:2026/2027:First Term");
  assert.ok(UUID_RE.test(bulkUuid1), "Coerced bulk entityId must be a valid UUID");
  assert.equal(bulkUuid1, bulkUuid2, "Coerced UUID must be deterministic for idempotent deduplication");
  assert.equal(NOTIFICATION_CATEGORY_MAP.meeting_invited, "meetings");
  assert.equal(NOTIFICATION_CATEGORY_MAP.radio_broadcast, "radio");

  let activeRole = "bursar";
  let activeUid = bursarUid;
  const mockFetch = async (input) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    if (u.pathname === "/auth/v1/user") {
      return jsonResponse({ id: activeUid, email: `${activeRole}@school.test` });
    }
    if (u.pathname === "/rest/v1/school_memberships") {
      return jsonResponse([{ school_id: schoolId, role_key: activeRole, status: "active", is_primary: true }]);
    }
    if (u.pathname === "/rest/v1/profiles") {
      return jsonResponse([{ id: activeUid, school_id: schoolId, role: activeRole, full_name: activeRole }]);
    }
    return jsonResponse([]);
  };

  await withMockFetch(mockFetch, async () => {
    // Non-academic staff (bursar) requesting GET /api/report-cards must receive 403, not 500
    const bursarRepRes = makeRes();
    await handleReportCardsRequest(makeReq({ method: "GET", url: "/api/report-cards" }), bursarRepRes);
    assert.equal(bursarRepRes.out.statusCode, 403);

    // Bursar CAN send fee_reminder, CANNOT send announcement reminder
    const bursarFeeRem = makeRes();
    await handleNotificationsRequest(
      makeReq({
        method: "POST",
        url: "/api/notifications",
        body: { action: "send_reminder", eventType: "fee_reminder", title: "Fees Due", body: "Please settle First Term fees." },
      }),
      bursarFeeRem
    );
    assert.equal(bursarFeeRem.out.statusCode, 200);

    const bursarAnnRem = makeRes();
    await handleNotificationsRequest(
      makeReq({
        method: "POST",
        url: "/api/notifications",
        body: { action: "send_reminder", eventType: "announcement", title: "General", body: "Should be blocked for bursar." },
      }),
      bursarAnnRem
    );
    assert.equal(bursarAnnRem.out.statusCode, 403);

    // Teacher CANNOT send fee_reminder and class audience without classId returns 400
    activeRole = "teacher";
    activeUid = teacherUid;
    const teacherFeeRem = makeRes();
    await handleNotificationsRequest(
      makeReq({
        method: "POST",
        url: "/api/notifications",
        body: { action: "send_reminder", eventType: "fee_reminder", title: "Fees", body: "Blocked for teacher." },
      }),
      teacherFeeRem
    );
    assert.equal(teacherFeeRem.out.statusCode, 403);

    const teacherClassMissingId = makeRes();
    await handleNotificationsRequest(
      makeReq({
        method: "POST",
        url: "/api/notifications",
        body: { action: "send_reminder", eventType: "assignment", audience: "class", title: "Homework", body: "Submit tomorrow." },
      }),
      teacherClassMissingId
    );
    assert.equal(teacherClassMissingId.out.statusCode, 400);
  });
});

test("Daily Planner isolates parent meeting overlays, validates block/calendar UUIDs, and hardens SQL & frontend wiring", async () => {
  __resetFallbackDailyPlannerForTests();
  __resetFallbackCalendarForTests();
  const schoolId = "11111111-1111-4111-8111-111111111111";
  const parentUid = "55555555-5555-4555-8555-555555555555";
  const otherParentUid = "66666666-6666-4666-8666-666666666666";
  const ownChildId = "77777777-7777-4777-8777-777777777777";
  const otherChildId = "88888888-8888-4888-8888-888888888888";
  const ownClassId = "99999999-9999-4999-8999-999999999999";
  const adminUid = "22222222-2222-4222-8222-222222222222";

  let asAdmin = false;
  const mockFetch = async (input) => {
    const u = new URL(typeof input === "string" ? input : input.url);
    if (u.pathname === "/auth/v1/user") {
      return jsonResponse({ id: asAdmin ? adminUid : parentUid, email: asAdmin ? "admin@school.test" : "parent@school.test" });
    }
    if (u.pathname === "/rest/v1/school_memberships") {
      return jsonResponse(asAdmin ? [{ school_id: schoolId, role_key: "admin", status: "active", is_primary: true }] : []);
    }
    if (u.pathname === "/rest/v1/profiles") {
      return jsonResponse(asAdmin ? [{ id: adminUid, school_id: schoolId, role: "admin", full_name: "Admin" }] : []);
    }
    if (u.pathname === "/rest/v1/student_guardians") {
      return jsonResponse([{ school_id: schoolId, student_id: ownChildId, guardian_user_id: parentUid }]);
    }
    if (u.pathname === "/rest/v1/students") {
      return jsonResponse([{ id: ownChildId, school_id: schoolId, class_id: ownClassId, full_name: "Ada Parentchild" }]);
    }
    if (u.pathname === "/rest/v1/school_meetings") {
      return jsonResponse([
        { id: "m-staff", school_id: schoolId, title: "Staff Only Secret", audience_type: "staff_only", status: "scheduled", scheduled_for: "2027-01-12T09:00:00Z" },
        { id: "m-other-stu", school_id: schoolId, title: "Other Student Private", audience_type: "direct_student", student_id: otherChildId, status: "scheduled", scheduled_for: "2027-01-12T10:00:00Z" },
        { id: "m-custom-uninv", school_id: schoolId, title: "Private Custom Group", audience_type: "custom_invitees", status: "scheduled", scheduled_for: "2027-01-12T11:00:00Z" },
        { id: "m-other-par", school_id: schoolId, title: "Other Parent Checkin", audience_type: "direct_parent", target_user_id: otherParentUid, student_id: otherChildId, status: "scheduled", scheduled_for: "2027-01-12T12:00:00Z" },
        { id: "m-pta", school_id: schoolId, title: "PTA General Meeting", audience_type: "school_community", status: "scheduled", scheduled_for: "2027-01-12T14:00:00Z" },
      ]);
    }
    if (u.pathname === "/rest/v1/school_meeting_invitations") {
      return jsonResponse([]);
    }
    if (u.pathname.startsWith("/rest/v1/daily_planner_") || u.pathname === "/rest/v1/school_calendar_events") {
      return jsonResponse({ code: "42P01", message: "relation does not exist" }, 404);
    }
    return jsonResponse([]);
  };

  await withMockFetch(mockFetch, async () => {
    const parentPlannerRes = makeRes();
    await handleDailyPlannerRequest(
      makeReq({ method: "GET", url: "/api/daily-planner?date=2027-01-12", headers: { "x-schoolflow-portal": "parent" } }),
      parentPlannerRes
    );
    assert.equal(parentPlannerRes.out.statusCode, 200);
    const titles = (parentPlannerRes.out.json.overlays?.scheduledSchoolBlocks || []).map((b) => b.title);
    assert.ok(titles.includes("PTA General Meeting"), "Parent should see school_community meeting");
    assert.ok(!titles.includes("Staff Only Secret"), "Parent must never see staff_only meeting");
    assert.ok(!titles.includes("Other Student Private"), "Parent must never see another student's direct_student meeting");
    assert.ok(!titles.includes("Private Custom Group"), "Parent must never see uninvited custom_invitees meeting");
    assert.ok(!titles.includes("Other Parent Checkin"), "Parent must never see another parent's direct_parent meeting");

    // Non-UUID blockId must return 400
    const badDel = makeRes();
    await handleDailyPlannerRequest(
      makeReq({ method: "DELETE", url: "/api/daily-planner", body: { action: "delete_block", id: "not-a-uuid" } }),
      badDel
    );
    assert.equal(badDel.out.statusCode, 400);

    // Non-UUID calendar event ID on update/delete must return 400
    asAdmin = true;
    const badCalDel = makeRes();
    await handleCalendarRequest(
      makeReq({ method: "DELETE", url: "/api/calendar", body: { action: "delete", id: "bad-id" } }),
      badCalDel
    );
    assert.equal(badCalDel.out.statusCode, 400);
  });

  // Daily Planner SQL migration hardening checks
  const dpSql = fs.readFileSync(path.resolve("supabase/migrations/20261228100000_schoolflow_daily_planner.sql"), "utf8");
  assert.ok(dpSql.includes("SET search_path = ''"), "Daily planner helper must use empty search_path");
  assert.ok(dpSql.includes("public.organization_memberships"), "Daily planner helper must support organization admins");
  assert.ok(dpSql.includes("BEGIN;") && dpSql.includes("COMMIT;"), "Daily planner migration must be transactional");
  assert.ok(dpSql.includes("trg_daily_planner_blocks_touch"), "Daily planner migration must maintain updated_at triggers");
  assert.ok(dpSql.includes("REVOKE ALL ON public.daily_planner_blocks FROM PUBLIC, anon;"));

  // Frontend regression checks
  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(
    !portalJs.includes("$('menuBtn')"),
    "Staff mobile More button must use #mobileMenuBtn, not non-existent #menuBtn"
  );
  assert.ok(portalJs.includes("headers['x-schoolflow-school-id']=profile.school_id"));

  const notifUi = fs.readFileSync(path.resolve("src/notifications-center.js"), "utf8");
  assert.ok(notifUi.includes('meeting_invited: "meetings"'));
  assert.ok(notifUi.includes("if (preferences.in_app_alerts === false)"));

  const calUi = fs.readFileSync(path.resolve("src/school-calendar-ui.js"), "utf8");
  assert.ok(calUi.includes('const titleEl = form.querySelector(\'[name="title"]\')'));
});

// ---------------------------------------------------------------------------
// SchoolFlow Learn — Pre-Penetration-Test Security & Full-Feature Suite
// ---------------------------------------------------------------------------
test("SchoolFlow Learn Pre-Pentest: RBAC isolation, edit/replace/delete workflows, path traversal blocks, signed URL safety, and SQL hardening", async () => {
  const {
    DEFAULT_LEARN_COLLECTIONS,
    isValidLearnStoragePathForSchool,
    isSafeSignedReadUrl,
  } = await import("../src/learn-utils.js");

  // 1. All 4 core collections must be open (not coming soon)
  assert.equal(DEFAULT_LEARN_COLLECTIONS.length, 4);
  for (const col of DEFAULT_LEARN_COLLECTIONS) {
    assert.equal(col.is_coming_soon, false, `Collection ${col.slug} must be open for uploads`);
  }

  // 2. Storage path & signed URL validators block traversal, cross-tenant paths, and unsafe protocols
  const SCHOOL_A = "aaaa1111-1111-4111-8111-111111111111";
  const SCHOOL_B = "bbbb2222-2222-4222-8222-222222222222";
  const COL_PRACTICAL = "c4444444-4444-4444-8444-444444444444";
  const COL_SCRIPTURE = "c5555555-5555-4555-8555-555555555555";
  const CLS_A_JS1 = "11111111-1111-4111-8111-111111111111";
  const CLS_A_SS2 = "22222222-2222-4222-8222-222222222222";

  assert.equal(
    isValidLearnStoragePathForSchool(`${SCHOOL_A}/${COL_PRACTICAL}/11111111-1111-4111-8111-111111111111.pdf`, SCHOOL_A),
    true
  );
  assert.equal(
    isValidLearnStoragePathForSchool(`${SCHOOL_B}/${COL_PRACTICAL}/11111111-1111-4111-8111-111111111111.pdf`, SCHOOL_A),
    false,
    "Cross-school storage path must be rejected"
  );
  assert.equal(
    isValidLearnStoragePathForSchool(`${SCHOOL_A}/../${SCHOOL_B}/secret.pdf`, SCHOOL_A),
    false,
    "Directory traversal path must be rejected"
  );
  assert.equal(
    isValidLearnStoragePathForSchool(`${SCHOOL_A}/${COL_PRACTICAL}/payload.exe`, SCHOOL_A),
    false,
    "Non-PDF storage path must be rejected"
  );
  assert.equal(isSafeSignedReadUrl("https://project.supabase.co/storage/v1/object/sign/schoolflow-learn-files/a.pdf?token=xyz"), true);
  assert.equal(isSafeSignedReadUrl("javascript:alert(1)"), false);
  assert.equal(isSafeSignedReadUrl("data:text/html,<script>alert(1)</script>"), false);
  assert.equal(isSafeSignedReadUrl("http://insecure.example.com/a.pdf"), false);

  // 3. Full in-memory API simulation with edit, atomic replace, delete, settings, and privilege-escalation checks
  const state = {
    schools: {
      [SCHOOL_A]: { id: SCHOOL_A, name: "Pre-Pentest Academy A" },
      [SCHOOL_B]: { id: SCHOOL_B, name: "Pre-Pentest Academy B" },
    },
    entitlements: {
      [SCHOOL_A]: {
        school_id: SCHOOL_A,
        status: "active",
        expires_at: "2028-01-01T00:00:00Z",
        storage_quota_bytes: 5 * 1024 * 1024 * 1024,
        max_file_size_bytes: 25 * 1024 * 1024,
        allow_student_downloads: false,
        allow_parent_access: false,
        trusted_teacher_publishing: false,
      },
      [SCHOOL_B]: {
        school_id: SCHOOL_B,
        status: "active",
        expires_at: "2028-01-01T00:00:00Z",
        storage_quota_bytes: 5 * 1024 * 1024 * 1024,
        max_file_size_bytes: 25 * 1024 * 1024,
        allow_student_downloads: false,
        allow_parent_access: false,
        trusted_teacher_publishing: false,
      },
    },
    classes: [
      { id: CLS_A_JS1, school_id: SCHOOL_A, name: "JSS 1A", teacher_id: "u-teacher-a", education_level: "junior_secondary" },
      { id: CLS_A_SS2, school_id: SCHOOL_A, name: "SS 2A", teacher_id: "u-other-teacher", education_level: "senior_secondary" },
    ],
    subjects: [],
    collections: [
      { ...DEFAULT_LEARN_COLLECTIONS[2], id: COL_PRACTICAL, school_id: SCHOOL_A },
      { ...DEFAULT_LEARN_COLLECTIONS[3], id: COL_SCRIPTURE, school_id: SCHOOL_A },
    ],
    resources: [],
    uploadIntents: new Map(),
    classLinks: [],
    resourceLinks: [],
    storageObjects: new Map(),
  };

  function makeStore() {
    return {
      async getSchoolInfo(schoolId) { return state.schools[schoolId] || null; },
      async getEntitlement(schoolId) { return state.entitlements[schoolId] || null; },
      async setEntitlement(schoolId, payload) {
        state.entitlements[schoolId] = { ...(state.entitlements[schoolId] || { school_id: schoolId }), status: payload.status };
        return state.entitlements[schoolId];
      },
      async updateSettings(schoolId, settings) {
        const cur = state.entitlements[schoolId];
        if (typeof settings.allowStudentDownloads === "boolean") cur.allow_student_downloads = settings.allowStudentDownloads;
        if (typeof settings.allowParentAccess === "boolean") cur.allow_parent_access = settings.allowParentAccess;
        if (typeof settings.trustedTeacherPublishing === "boolean") cur.trusted_teacher_publishing = settings.trustedTeacherPublishing;
        return cur;
      },
      async getClasses(schoolId) { return state.classes.filter((c) => c.school_id === schoolId); },
      async getSubjects(schoolId) { return state.subjects.filter((s) => s.school_id === schoolId); },
      async getTeacherAssignedClassIds(schoolId, userId) {
        return state.classes.filter((c) => c.school_id === schoolId && c.teacher_id === userId).map((c) => c.id);
      },
      async getParentLinkedClassIds() { return [CLS_A_JS1]; },
      async listCollections(schoolId) { return state.collections.filter((c) => c.school_id === schoolId); },
      async seedDefaultCollections(schoolId) { return state.collections.filter((c) => c.school_id === schoolId); },
      async saveCollection(schoolId, payload) {
        const row = { ...payload, id: payload.id || "c9999999-9999-4999-8999-999999999999", school_id: schoolId };
        state.collections.push(row);
        return row;
      },
      async listResources(schoolId) {
        return {
          resources: state.resources.filter((r) => r.school_id === schoolId),
          classLinks: state.classLinks.filter((l) => l.school_id === schoolId),
          resourceLinks: state.resourceLinks.filter((l) => l.school_id === schoolId),
        };
      },
      async getResourceById(resourceId) {
        const found = state.resources.find((r) => r.id === resourceId);
        if (!found) return null;
        return {
          ...found,
          class_ids: state.classLinks.filter((l) => l.resource_id === resourceId).map((l) => l.class_id),
          links: state.resourceLinks.filter((l) => l.source_resource_id === resourceId || l.target_resource_id === resourceId),
        };
      },
      async getSchoolUsedStorageBytes(schoolId) {
        return state.resources
          .filter((r) => r.school_id === schoolId && r.approval_status !== "archived")
          .reduce((sum, r) => sum + Number(r.file_size_bytes || 0), 0);
      },
      async reserveUploadIntent(params) {
        const intent = {
          school_id: params.schoolId,
          resource_id: params.resourceId,
          collection_id: params.collectionId,
          uploaded_by: params.uploadedBy,
          audience_scope: params.audienceScope,
          class_ids: params.classIds || [],
          storage_path: params.storagePath,
          original_filename: params.originalFilename,
          reserved_bytes: params.fileSizeBytes,
          intent_kind: "create",
          status: "pending",
        };
        state.uploadIntents.set(params.resourceId, intent);
        return intent;
      },
      async reserveReplaceIntent(params) {
        const target = state.resources.find((r) => r.id === params.targetResourceId && r.school_id === params.schoolId);
        if (!target) {
          const err = new Error("Resource not found.");
          err.statusCode = 404;
          throw err;
        }
        const intent = {
          school_id: params.schoolId,
          resource_id: params.intentResourceId,
          target_resource_id: params.targetResourceId,
          collection_id: target.collection_id,
          uploaded_by: params.actorUserId,
          storage_path: params.storagePath,
          original_filename: params.originalFilename,
          reserved_bytes: params.fileSizeBytes,
          intent_kind: "replace",
          status: "pending",
        };
        state.uploadIntents.set(params.storagePath, intent);
        return intent;
      },
      async releaseUploadIntent(schoolId, key, status = "cancelled") {
        for (const intent of state.uploadIntents.values()) {
          if (intent.school_id === schoolId && (intent.resource_id === key || intent.storage_path === key) && intent.status === "pending") {
            intent.status = status;
            return true;
          }
        }
        return false;
      },
      async finalizeUpload(params) {
        const intent = state.uploadIntents.get(params.resourceId);
        if (!intent || intent.school_id !== params.schoolId || intent.status !== "pending") {
          const err = new Error("Upload intent invalid or expired.");
          err.statusCode = 409;
          throw err;
        }
        const row = {
          id: params.resourceId,
          school_id: params.schoolId,
          collection_id: intent.collection_id,
          title: params.title,
          description: params.description || "",
          resource_type: params.resourceType,
          document_role: params.documentRole,
          education_level: params.educationLevel,
          subject_id: params.subjectId || null,
          subject_name: params.subjectName || "",
          academic_year: params.academicYear || "",
          term_label: params.termLabel || "",
          exam_type: params.examType || "",
          author_or_source: params.authorOrSource || "",
          license_type: params.licenseType,
          tags: params.tags || [],
          audience_scope: intent.audience_scope,
          visible_to_parents: Boolean(params.visibleToParents),
          allow_download: Boolean(params.allowDownload),
          approval_status: params.approvalStatus,
          rejection_reason: "",
          storage_bucket: "schoolflow-learn-files",
          storage_path: intent.storage_path,
          original_filename: intent.original_filename,
          mime_type: "application/pdf",
          file_size_bytes: params.actualFileSizeBytes,
          uploaded_by: intent.uploaded_by,
        };
        state.resources.push(row);
        for (const cid of intent.class_ids || []) {
          state.classLinks.push({ resource_id: row.id, school_id: row.school_id, class_id: cid });
        }
        intent.status = "finalized";
        return { ...row, class_ids: intent.class_ids || [] };
      },
      async updateResourceMetadata(schoolId, resourceId, patch, classIds) {
        const row = state.resources.find((r) => r.id === resourceId && r.school_id === schoolId);
        if (!row) return null;
        Object.assign(row, patch);
        state.classLinks = state.classLinks.filter((l) => l.resource_id !== resourceId);
        if (row.audience_scope === "specific_classes") {
          for (const cid of classIds || []) {
            state.classLinks.push({ resource_id: resourceId, school_id: schoolId, class_id: cid });
          }
        }
        return { ...row, class_ids: row.audience_scope === "specific_classes" ? classIds : [] };
      },
      async finalizeReplace(params) {
        const intent = state.uploadIntents.get(params.storagePath);
        if (
          !intent ||
          intent.school_id !== params.schoolId ||
          intent.target_resource_id !== params.targetResourceId ||
          intent.resource_id !== params.intentResourceId ||
          intent.status !== "pending"
        ) {
          const err = new Error("Replace upload intent invalid or expired.");
          err.statusCode = 409;
          err.code = "LEARN_INTENT_INVALID";
          throw err;
        }
        const row = state.resources.find((r) => r.id === params.targetResourceId && r.school_id === params.schoolId);
        const previousStoragePath = row.storage_path;
        row.storage_path = params.storagePath;
        row.original_filename = intent.original_filename;
        row.file_size_bytes = params.actualFileSizeBytes;
        intent.status = "finalized";
        return {
          resource: row,
          previous_storage_path: previousStoragePath,
          storage_bucket: "schoolflow-learn-files",
        };
      },
      async updateResourceReview(schoolId, resourceId, decision, reason, actorUserId) {
        const row = state.resources.find((r) => r.id === resourceId && r.school_id === schoolId);
        row.approval_status = decision;
        row.rejection_reason = decision === "rejected" ? reason : "";
        if (decision === "approved") row.approved_by = actorUserId;
        return row;
      },
      async deleteResource(schoolId, resourceId) {
        state.resources = state.resources.filter((r) => !(r.id === resourceId && r.school_id === schoolId));
        return true;
      },
      async createResourceLink(schoolId, src, tgt, linkType) {
        const link = { id: `l-${state.resourceLinks.length + 1}`, school_id: schoolId, source_resource_id: src, target_resource_id: tgt, link_type: linkType };
        state.resourceLinks.push(link);
        return link;
      },
      async deleteResourceLink(schoolId, linkId) {
        state.resourceLinks = state.resourceLinks.filter((l) => !(l.id === linkId && l.school_id === schoolId));
        return true;
      },
      async createSignedUploadUrl(_bucket, objectPath) {
        return { signedUrl: `https://storage.test/upload/${objectPath}`, token: "tok", path: objectPath };
      },
      async verifyUploadedObject(_bucket, objectPath) {
        const obj = state.storageObjects.get(objectPath);
        return obj ? { exists: true, ...obj } : { exists: false };
      },
      async createSignedReadUrl(_bucket, objectPath, { downloadName } = {}) {
        return `https://storage.test/read/${objectPath}${downloadName ? `?download=${downloadName}` : ""}`;
      },
      async deleteStorageObject(_bucket, objectPath) {
        state.storageObjects.delete(objectPath);
      },
    };
  }

  async function callLearn(auth, { method = "GET", url = "/api/learn?view=bootstrap", body, isPlatformOwner = false } = {}) {
    const res = makeRes();
    await handleLearnRequest(makeReq({ method, url, body }), res, {
      authenticate: async () => auth,
      createStore: () => makeStore(),
      isPlatformOwner: () => isPlatformOwner,
      enforceRateLimit: () => ({ remaining: 99 }),
    });
    return res.out;
  }

  const adminA = { userId: "u-admin-a", email: "admin@a.test", portal: "staff", role: "admin", schoolId: SCHOOL_A };
  const headA = { userId: "u-head-a", email: "head@a.test", portal: "staff", role: "head_teacher", schoolId: SCHOOL_A };
  const teacherA = { userId: "u-teacher-a", email: "teacher@a.test", portal: "staff", role: "teacher", schoolId: SCHOOL_A };
  const otherTeacherA = { userId: "u-other-teacher", email: "other@a.test", portal: "staff", role: "teacher", schoolId: SCHOOL_A };
  const bursarA = { userId: "u-bursar-a", email: "bursar@a.test", portal: "staff", role: "bursar", schoolId: SCHOOL_A };
  const securityA = { userId: "u-sec-a", email: "sec@a.test", portal: "staff", role: "security", schoolId: SCHOOL_A };
  const studentA = { userId: "u-stu-a", email: "stu@a.test", portal: "student", role: "student", schoolId: SCHOOL_A, studentId: "stu-1", classId: CLS_A_JS1 };
  const parentA = { userId: "u-par-a", email: "par@a.test", portal: "parent", role: "parent", schoolId: SCHOOL_A, studentIds: ["stu-1"] };
  const adminB = { userId: "u-admin-b", email: "admin@b.test", portal: "staff", role: "admin", schoolId: SCHOOL_B };

  // A. Unauthenticated request blocked with 401 and no-store headers
  const unauth = await callLearn(null);
  assert.equal(unauth.statusCode, 401);
  assert.match(String(unauth.headers["Cache-Control"] || ""), /no-store/i);

  // B. Non-library staff roles (bursar, security) blocked with 403 LEARN_ROLE_FORBIDDEN
  const bursarRes = await callLearn(bursarA);
  assert.equal(bursarRes.statusCode, 403);
  assert.equal(bursarRes.json.code, "LEARN_ROLE_FORBIDDEN");
  const secRes = await callLearn(securityA);
  assert.equal(secRes.statusCode, 403);
  assert.equal(secRes.json.code, "LEARN_ROLE_FORBIDDEN");

  // C. Student & Parent bootstrap never leaks storage quota / usage telemetry
  const stuBoot = await callLearn(studentA);
  assert.equal(stuBoot.statusCode, 200);
  assert.equal(stuBoot.json.entitlement.storage_quota_bytes, undefined);
  assert.equal(stuBoot.json.entitlement.used_storage_bytes, undefined);
  assert.equal(stuBoot.json.stats.storageQuotaBytes, undefined);

  // D. Admin uploads into Practical Lessons and Scripture Library (both now open!)
  const pracIntent = await callLearn(adminA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_PRACTICAL, filename: "Titration Lab Manual.pdf", mimeType: "application/pdf", fileSizeBytes: 150000, audienceScope: "specific_classes", classIds: [CLS_A_JS1] },
  });
  assert.equal(pracIntent.statusCode, 200);
  state.storageObjects.set(pracIntent.json.storagePath, { size: 150000, mimeType: "application/pdf", isValidPdfSignature: true });
  const pracFinal = await callLearn(adminA, {
    method: "POST",
    body: {
      action: "finalize_upload",
      resourceId: pracIntent.json.resourceId,
      storagePath: pracIntent.json.storagePath,
      collectionId: COL_PRACTICAL,
      filename: "Titration Lab Manual.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 150000,
      title: "Acid-Base Titration Lab Manual",
      educationLevel: "junior_secondary",
      subjectName: "Basic Science",
      audienceScope: "specific_classes",
      classIds: [CLS_A_JS1],
      visibleToParents: true,
    },
  });
  assert.equal(pracFinal.statusCode, 200);
  const pracId = pracFinal.json.resource.id;
  const originalPracPath = pracIntent.json.storagePath;

  const scripIntent = await callLearn(adminA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_SCRIPTURE, filename: "CRS Study Guide.pdf", mimeType: "application/pdf", fileSizeBytes: 90000, audienceScope: "all_students" },
  });
  assert.equal(scripIntent.statusCode, 200);
  state.storageObjects.set(scripIntent.json.storagePath, { size: 90000, mimeType: "application/pdf", isValidPdfSignature: true });
  const scripFinal = await callLearn(adminA, {
    method: "POST",
    body: {
      action: "finalize_upload",
      resourceId: scripIntent.json.resourceId,
      storagePath: scripIntent.json.storagePath,
      collectionId: COL_SCRIPTURE,
      filename: "CRS Study Guide.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 90000,
      title: "CRS Term 1 Study Guide",
      educationLevel: "junior_secondary",
      subjectName: "CRS",
      audienceScope: "all_students",
    },
  });
  assert.equal(scripFinal.statusCode, 200);

  // E. Teacher uploads pending resource -> can edit & replace own pending resource, cannot escalate privileges
  const tIntent = await callLearn(teacherA, {
    method: "POST",
    body: { action: "upload_intent", collectionId: COL_PRACTICAL, filename: "Microscope Draft.pdf", mimeType: "application/pdf", fileSizeBytes: 70000, audienceScope: "specific_classes", classIds: [CLS_A_JS1] },
  });
  state.storageObjects.set(tIntent.json.storagePath, { size: 70000, mimeType: "application/pdf", isValidPdfSignature: true });
  const tFinal = await callLearn(teacherA, {
    method: "POST",
    body: {
      action: "finalize_upload",
      resourceId: tIntent.json.resourceId,
      storagePath: tIntent.json.storagePath,
      collectionId: COL_PRACTICAL,
      filename: "Microscope Draft.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 70000,
      title: "Microscope Lab Draft",
      educationLevel: "junior_secondary",
      audienceScope: "specific_classes",
      classIds: [CLS_A_JS1],
      allowDownload: true, // teacher must NOT be able to force allowDownload=true
    },
  });
  assert.equal(tFinal.statusCode, 200);
  assert.equal(tFinal.json.approvalStatus, "pending_review");
  assert.equal(tFinal.json.resource.allow_download, false);
  const teacherPendingId = tFinal.json.resource.id;

  // Teacher CAN edit own pending resource title/description, but CANNOT escalate to unassigned class or all_students
  const teacherEditEscalate = await callLearn(teacherA, {
    method: "POST",
    body: {
      action: "update_resource",
      resourceId: teacherPendingId,
      title: "Escalated Title",
      audienceScope: "all_students",
    },
  });
  assert.equal(teacherEditEscalate.statusCode, 403);

  const teacherEditOk = await callLearn(teacherA, {
    method: "POST",
    body: {
      action: "update_resource",
      resourceId: teacherPendingId,
      title: "Microscope Lab Guide v2",
      description: "Updated safety notes",
      audienceScope: "specific_classes",
      classIds: [CLS_A_JS1],
      allowDownload: true, // stripped for teacher
    },
  });
  assert.equal(teacherEditOk.statusCode, 200);
  assert.equal(teacherEditOk.json.resource.title, "Microscope Lab Guide v2");
  assert.equal(teacherEditOk.json.resource.allow_download, false);

  // Another teacher CANNOT edit or replace teacherA's pending resource
  const otherTeacherEdit = await callLearn(otherTeacherA, {
    method: "POST",
    body: { action: "update_resource", resourceId: teacherPendingId, title: "Hijacked" },
  });
  assert.equal(otherTeacherEdit.statusCode, 403);

  // Teacher CANNOT edit, replace, or delete an APPROVED resource
  const teacherEditApproved = await callLearn(teacherA, {
    method: "POST",
    body: { action: "update_resource", resourceId: pracId, title: "Tampered" },
  });
  assert.equal(teacherEditApproved.statusCode, 403);
  const teacherReplaceApproved = await callLearn(teacherA, {
    method: "POST",
    body: { action: "replace_intent", resourceId: pracId, filename: "evil.pdf", mimeType: "application/pdf", fileSizeBytes: 5000 },
  });
  assert.equal(teacherReplaceApproved.statusCode, 403);
  const teacherDeleteBlocked = await callLearn(teacherA, {
    method: "POST",
    body: { action: "delete_resource", resourceId: teacherPendingId },
  });
  assert.equal(teacherDeleteBlocked.statusCode, 403);

  // F. Admin atomic PDF replacement: rejects spoofed PDF & preserves original, then succeeds and deletes old object
  const badReplaceSize = await callLearn(adminA, {
    method: "POST",
    body: { action: "replace_intent", resourceId: pracId, filename: "huge.pdf", mimeType: "application/pdf", fileSizeBytes: 26 * 1024 * 1024 },
  });
  assert.equal(badReplaceSize.statusCode, 400);

  const spoofReplaceIntent = await callLearn(adminA, {
    method: "POST",
    body: { action: "replace_intent", resourceId: pracId, filename: "bad.pdf", mimeType: "application/pdf", fileSizeBytes: 12000 },
  });
  assert.equal(spoofReplaceIntent.statusCode, 200);
  state.storageObjects.set(spoofReplaceIntent.json.storagePath, { size: 12000, mimeType: "application/pdf", isValidPdfSignature: false });
  const spoofReplaceFin = await callLearn(adminA, {
    method: "POST",
    body: {
      action: "finalize_replace",
      resourceId: pracId,
      intentResourceId: spoofReplaceIntent.json.intentResourceId,
      storagePath: spoofReplaceIntent.json.storagePath,
      filename: "bad.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 12000,
    },
  });
  assert.equal(spoofReplaceFin.statusCode, 400);
  assert.equal(state.storageObjects.has(spoofReplaceIntent.json.storagePath), false, "Spoofed replacement must be deleted");
  assert.equal(state.storageObjects.has(originalPracPath), true, "Original PDF must remain untouched on failed replace");

  // Path traversal attempt on finalize_replace must fail 403
  const traversalReplace = await callLearn(adminA, {
    method: "POST",
    body: {
      action: "finalize_replace",
      resourceId: pracId,
      intentResourceId: "77777777-7777-4777-8777-777777777777",
      storagePath: `${SCHOOL_A}/../${SCHOOL_B}/evil.pdf`,
      filename: "evil.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 12000,
    },
  });
  assert.equal(traversalReplace.statusCode, 403);
  assert.equal(traversalReplace.json.code, "LEARN_INVALID_STORAGE_PATH");

  // Valid replacement swaps path atomically and deletes old object
  const validReplaceIntent = await callLearn(adminA, {
    method: "POST",
    body: { action: "replace_intent", resourceId: pracId, filename: "Titration Lab Manual v2.pdf", mimeType: "application/pdf", fileSizeBytes: 165000 },
  });
  assert.equal(validReplaceIntent.statusCode, 200);
  const newPracPath = validReplaceIntent.json.storagePath;
  state.storageObjects.set(newPracPath, { size: 165000, mimeType: "application/pdf", isValidPdfSignature: true });
  const validReplaceFin = await callLearn(adminA, {
    method: "POST",
    body: {
      action: "finalize_replace",
      resourceId: pracId,
      intentResourceId: validReplaceIntent.json.intentResourceId,
      storagePath: newPracPath,
      filename: "Titration Lab Manual v2.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 165000,
    },
  });
  assert.equal(validReplaceFin.statusCode, 200);
  assert.equal(validReplaceFin.json.resource.storage_path, newPracPath);
  assert.equal(state.storageObjects.has(originalPracPath), false, "Old PDF object must be cleaned up after replacement");
  assert.equal(state.storageObjects.has(newPracPath), true);

  // Replaying an already-finalized replace intent must return 409
  const replayReplace = await callLearn(adminA, {
    method: "POST",
    body: {
      action: "finalize_replace",
      resourceId: pracId,
      intentResourceId: validReplaceIntent.json.intentResourceId,
      storagePath: newPracPath,
      filename: "Titration Lab Manual v2.pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 165000,
    },
  });
  assert.equal(replayReplace.statusCode, 409);

  // G. Cross-school admin CANNOT edit, replace, or delete School A's resource
  assert.equal((await callLearn(adminB, { method: "POST", body: { action: "update_resource", resourceId: pracId, title: "X-Tenant" } })).statusCode, 404);
  assert.equal((await callLearn(adminB, { method: "POST", body: { action: "replace_intent", resourceId: pracId, filename: "x.pdf", mimeType: "application/pdf", fileSizeBytes: 1000 } })).statusCode, 404);
  assert.equal((await callLearn(adminB, { method: "POST", body: { action: "delete_resource", resourceId: pracId } })).statusCode, 404);

  // H. Student & Parent cannot perform ANY write/mutation actions
  for (const actor of [studentA, parentA]) {
    for (const payload of [
      { action: "upload_intent", collectionId: COL_PRACTICAL, filename: "x.pdf", mimeType: "application/pdf", fileSizeBytes: 1000, audienceScope: "specific_classes", classIds: [CLS_A_JS1] },
      { action: "update_resource", resourceId: pracId, title: "Hack" },
      { action: "replace_intent", resourceId: pracId, filename: "x.pdf", mimeType: "application/pdf", fileSizeBytes: 1000 },
      { action: "review_resource", resourceId: teacherPendingId, decision: "approved" },
      { action: "delete_resource", resourceId: pracId },
      { action: "save_collection", title: "Rogue Collection" },
      { action: "update_settings", allowStudentDownloads: true },
      { action: "set_entitlement", schoolId: SCHOOL_A, status: "active" },
    ]) {
      const blocked = await callLearn(actor, { method: "POST", body: payload });
      assert.equal(blocked.statusCode, 403, `${actor.role} must be blocked from ${payload.action}`);
    }
  }

  // I. Head Teacher blocked from school-wide update_settings; Admin succeeds via requireTeacherApproval alias
  const headSettingsBlocked = await callLearn(headA, {
    method: "POST",
    body: { action: "update_settings", requireTeacherApproval: false },
  });
  assert.equal(headSettingsBlocked.statusCode, 403);

  const adminSettingsOk = await callLearn(adminA, {
    method: "POST",
    body: { action: "update_settings", requireTeacherApproval: false },
  });
  assert.equal(adminSettingsOk.statusCode, 200);
  assert.equal(adminSettingsOk.json.entitlement.trusted_teacher_publishing, true);
  assert.equal(adminSettingsOk.json.entitlement.require_teacher_approval, false);

  // J. Short-lived signed URL TTL (300s) and valid Admin deletion cleans up storage
  const readUrlRes = await callLearn(studentA, {
    method: "POST",
    body: { action: "read_url", resourceId: pracId, download: false },
  });
  assert.equal(readUrlRes.statusCode, 200);
  assert.equal(readUrlRes.json.expiresIn, 300);

  const adminDel = await callLearn(adminA, {
    method: "POST",
    body: { action: "delete_resource", resourceId: pracId },
  });
  assert.equal(adminDel.statusCode, 200);
  assert.equal(state.storageObjects.has(newPracPath), false);

  // K. Verify new SQL migration 20261229120000 and frontend security contracts
  const replaceSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261229120000_schoolflow_learn_replace_edit_and_collections_open.sql"),
    "utf8"
  );
  assert.match(replaceSql, /begin;/i);
  assert.match(replaceSql, /commit;/i);
  assert.match(replaceSql, /is_coming_soon\s*=\s*false/i);
  assert.match(replaceSql, /schoolflow_guard_learn_resource_mutation/i);
  assert.match(replaceSql, /trg_learn_resources_guard_immutable_fields/i);
  assert.match(replaceSql, /schoolflow_reserve_learn_replace_intent/i);
  assert.match(replaceSql, /schoolflow_finalize_learn_replace/i);
  assert.match(replaceSql, /set search_path = ''/i);
  assert.match(replaceSql, /revoke all on function public\.schoolflow_finalize_learn_replace/i);
  assert.doesNotMatch(replaceSql, /pg_catalog\.(coalesce|least|greatest)\s*\(/i);

  const learnUi = fs.readFileSync(path.resolve("src/learn-library.jsx"), "utf8");
  assert.ok(learnUi.includes('"x-schoolflow-portal"'));
  assert.ok(learnUi.includes("isSafeSignedReadUrl"));
  assert.ok(learnUi.includes("Edit Resource Details"));
  assert.ok(learnUi.includes("Replace PDF File"));
  assert.doesNotMatch(learnUi, /item\.entry\?\./, "Learning History must read item.lastPage / item.lastOpenedAt directly");
  assert.doesNotMatch(learnUi, /value="question_paper">Question Paper/, "Link type select must match VALID_LINK_TYPES");
  assert.doesNotMatch(learnUi, /SUPABASE_SERVICE_ROLE_KEY/);

  const readerUi = fs.readFileSync(path.resolve("src/learn-pdf-reader.jsx"), "utf8");
  assert.ok(readerUi.includes("Refresh Secure Link"));
  assert.ok(readerUi.includes("expiresIn"));

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(portalJs.includes("staffLearnMountedSchoolId===profile.school_id&&typeof unmountStaffLearnLibrary==='function'"));
  const parentJs = fs.readFileSync(path.resolve("src/parent.js"), "utf8");
  assert.ok(parentJs.includes("parentLearnMountedSchoolId===schoolId&&typeof unmountParentLearn==='function'"));
});

// ---------------------------------------------------------------------------
// 81. SchoolFlow Learn: Cross-Device Reading Sync & Budget Android Ergonomics
// ---------------------------------------------------------------------------
test("81. Learn cross-device reading sync compacts under 1800B JWT cap, merges conflict-free, enforces RBAC/isolation, and wires Android reader ergonomics", async () => {
  const {
    LEARN_SYNC_MAX_BYTES,
    compactReadingStateForSync,
    expandSyncedReadingState,
    mergeReadingStates,
    detectLowDataEnvironment,
  } = await import("../src/learn-utils.js");
  const { handleLearnRequest } = await import("../api/_lib/learn.js");

  const RES_1 = "11111111-1111-4111-8111-111111111101";
  const RES_2 = "11111111-1111-4111-8111-111111111102";
  const RES_HIDDEN = "11111111-1111-4111-8111-111111111199";
  const SCHOOL_A = "aaaa1111-1111-4111-8111-111111111111";
  const CLS_JS1 = "cccc1111-1111-4111-8111-111111111111";
  const COL_EBOOKS = "dddd1111-1111-4111-8111-111111111111";

  // 1. Compaction enforces strict JWT byte budget even with 40 bloated entries
  const bloated = {};
  for (let i = 1; i <= 40; i++) {
    const id = `11111111-1111-4111-8111-${String(i).padStart(12, "0")}`;
    bloated[id] = {
      lastPage: i * 2,
      totalPages: 200,
      lastOpenedAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
      bookmarkedPages: Array.from({ length: 25 }, (_, k) => k + 1),
      saved: true,
      savedAt: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
    };
  }
  bloated["not-a-uuid"] = { lastPage: 5, totalPages: 10, lastOpenedAt: "2026-12-20T10:00:00.000Z", saved: true };
  const compact = compactReadingStateForSync(bloated, { requireUuidKeys: true });
  const compactJson = JSON.stringify(compact);
  assert.ok(compactJson.length <= LEARN_SYNC_MAX_BYTES, `Compact payload (${compactJson.length}B) must stay <= ${LEARN_SYNC_MAX_BYTES}B`);
  assert.equal(compact.r["not-a-uuid"], undefined, "Non-UUID keys must be stripped when requireUuidKeys is true");

  // 2. Round-trip compact -> expand preserves progress, bookmarks, and saved flag
  const sample = {
    [RES_1]: {
      lastPage: 14,
      totalPages: 120,
      lastOpenedAt: "2026-12-28T09:30:00.000Z",
      bookmarkedPages: [3, 14, 42],
      saved: true,
      savedAt: "2026-12-27T08:00:00.000Z",
    },
  };
  const roundTripped = expandSyncedReadingState(compactReadingStateForSync(sample, { requireUuidKeys: true }));
  assert.equal(roundTripped[RES_1].lastPage, 14);
  assert.equal(roundTripped[RES_1].totalPages, 120);
  assert.deepEqual(roundTripped[RES_1].bookmarkedPages, [3, 14, 42]);
  assert.equal(roundTripped[RES_1].saved, true);

  // 3. Conflict-free merge combines bookmarks & picks newer reading position across devices
  const devicePhone = {
    [RES_1]: {
      lastPage: 22,
      totalPages: 120,
      lastOpenedAt: "2026-12-29T10:00:00.000Z",
      bookmarkedPages: [5, 22],
      saved: false,
      savedAt: null,
    },
  };
  const deviceLaptop = {
    [RES_1]: {
      lastPage: 14,
      totalPages: 120,
      lastOpenedAt: "2026-12-28T10:00:00.000Z",
      bookmarkedPages: [3, 14],
      saved: true,
      savedAt: "2026-12-28T09:00:00.000Z",
    },
    [RES_2]: {
      lastPage: 7,
      totalPages: 40,
      lastOpenedAt: "2026-12-28T12:00:00.000Z",
      bookmarkedPages: [7],
      saved: false,
      savedAt: null,
    },
  };
  const merged = mergeReadingStates(devicePhone, deviceLaptop);
  assert.equal(merged[RES_1].lastPage, 22, "Newer timestamp from phone must win lastPage");
  assert.deepEqual(merged[RES_1].bookmarkedPages, [3, 5, 14, 22], "Bookmarks from both devices must merge cleanly");
  assert.equal(merged[RES_1].saved, true, "Saved state from laptop must be preserved");
  assert.equal(merged[RES_2].lastPage, 7, "Resource only on laptop must appear on phone after merge");

  // 4. Low-data budget Android detector
  assert.equal(detectLowDataEnvironment({ connection: { saveData: true } }), true);
  assert.equal(detectLowDataEnvironment({ connection: { effectiveType: "2g" } }), true);
  assert.equal(detectLowDataEnvironment({ deviceMemory: 2 }), true);
  assert.equal(detectLowDataEnvironment({ connection: { saveData: false, effectiveType: "4g" }, deviceMemory: 8 }), false);

  // 5. Server API: sync_reading_state + bootstrap hydration with visibility filtering & RBAC
  let storedCompactBySchool = {};
  const mockStore = {
    async getSchoolInfo() { return { id: SCHOOL_A, name: "Model College" }; },
    async getEntitlement() {
      return {
        school_id: SCHOOL_A,
        status: "active",
        allow_student_downloads: false,
        allow_parent_access: false,
        trusted_teacher_publishing: false,
        storage_quota_bytes: 5_000_000_000,
        max_file_size_bytes: 25_000_000,
      };
    },
    async listCollections() {
      return [{ id: COL_EBOOKS, school_id: SCHOOL_A, slug: "ebooks", title: "E-books", collection_type: "ebooks", is_active: true }];
    },
    async getClasses() { return [{ id: CLS_JS1, school_id: SCHOOL_A, name: "JSS 1" }]; },
    async getSubjects() { return []; },
    async getTeacherAssignedClassIds() { return []; },
    async getParentLinkedClassIds() { return []; },
    async listResources() {
      return {
        resources: [
          {
            id: RES_1,
            school_id: SCHOOL_A,
            collection_id: COL_EBOOKS,
            title: "JSS 1 Mathematics",
            approval_status: "approved",
            audience_scope: "specific_classes",
            file_size_bytes: 50000,
          },
          {
            id: RES_HIDDEN,
            school_id: SCHOOL_A,
            collection_id: COL_EBOOKS,
            title: "Admin Confidential Guide",
            approval_status: "approved",
            audience_scope: "admin_only",
            file_size_bytes: 50000,
          },
        ],
        classLinks: [{ resource_id: RES_1, class_id: CLS_JS1 }],
        resourceLinks: [],
      };
    },
    async getUserReadingState(schoolId) {
      return storedCompactBySchool[schoolId]
        ? expandSyncedReadingState(storedCompactBySchool[schoolId])
        : {};
    },
    async saveUserReadingState(schoolId, packed) {
      storedCompactBySchool[schoolId] = packed;
      return packed;
    },
  };

  async function invokeLearn(auth, { method = "GET", url = "/api/learn?view=bootstrap", body = null } = {}) {
    let statusCode = 200;
    let payload = null;
    const req = { method, url, headers: { authorization: "Bearer test-token-12345678901234567890" }, body };
    const res = {
      setHeader() {},
      writeHead(code) { statusCode = code; },
      end(raw) { payload = raw ? JSON.parse(String(raw)) : null; },
    };
    await handleLearnRequest(req, res, {
      authenticate: async () => auth,
      createStore: () => mockStore,
      enforceRateLimit: () => {},
    });
    return { statusCode, json: payload };
  }

  const studentAuth = {
    userId: "22222222-2222-4222-8222-222222222222",
    schoolId: SCHOOL_A,
    role: "student",
    portal: "student",
    classId: CLS_JS1,
    email: "student@school.ng",
    userMetadata: {},
  };

  const syncRes = await invokeLearn(studentAuth, {
    method: "POST",
    url: "/api/learn",
    body: {
      action: "sync_reading_state",
      state: {
        [RES_1]: { lastPage: 19, totalPages: 80, lastOpenedAt: "2026-12-29T11:00:00.000Z", bookmarkedPages: [4, 19], saved: true },
        [RES_HIDDEN]: { lastPage: 2, totalPages: 10, lastOpenedAt: "2026-12-29T11:00:00.000Z", bookmarkedPages: [2], saved: true },
      },
    },
  });
  assert.equal(syncRes.statusCode, 200);
  assert.equal(syncRes.json.ok, true);
  assert.ok(syncRes.json.syncedBytes <= LEARN_SYNC_MAX_BYTES);

  // Bootstrap must return synced progress for visible RES_1 and NEVER expose hidden admin-only RES_HIDDEN
  const bootRes = await invokeLearn(studentAuth, { method: "GET", url: "/api/learn?view=bootstrap" });
  assert.equal(bootRes.statusCode, 200);
  assert.equal(bootRes.json.readingState?.[RES_1]?.lastPage, 19);
  assert.deepEqual(bootRes.json.readingState?.[RES_1]?.bookmarkedPages, [4, 19]);
  assert.equal(bootRes.json.readingState?.[RES_HIDDEN], undefined, "Unauthorized resource IDs must be filtered out of bootstrap readingState");

  // Non-Learn role (bursar) must be rejected with 403
  const bursarRes = await invokeLearn(
    { ...studentAuth, role: "bursar", portal: "staff" },
    { method: "POST", url: "/api/learn", body: { action: "sync_reading_state", state: {} } }
  );
  assert.equal(bursarRes.statusCode, 403);

  // 6. Verify frontend Android ergonomics & sync wiring
  const readerSrc = fs.readFileSync(path.resolve("src/learn-pdf-reader.jsx"), "utf8");
  assert.ok(readerSrc.includes("handleStageTouchStart") && readerSrc.includes("handleStageTouchEnd"), "PDF reader must support one-handed touch swipe");
  assert.ok(readerSrc.includes("detectLowDataEnvironment") && readerSrc.includes("dataSaver"), "PDF reader must support Data Saver low-RAM mode");
  assert.ok(readerSrc.includes("syncStatus"), "PDF reader must display cross-device sync status");

  const librarySrc = fs.readFileSync(path.resolve("src/learn-library.jsx"), "utf8");
  assert.ok(librarySrc.includes("sync_reading_state") && librarySrc.includes("mergeReadingStates") && librarySrc.includes("flushCloudSync"), "Learn library must sync and flush reading progress");
});

// ---------------------------------------------------------------------------
// 82. Bulk Report Cards: Tie-Aware Ranking, A4 Print Pack & bulk_save_cards RBAC
// ---------------------------------------------------------------------------
test("82. Bulk report card pack computes tie-aware ranks, escapes XSS, formats A4 page breaks, and enforces bulk_save_cards RBAC", async () => {
  const {
    formatOrdinalRank,
    computeClassRankings,
    buildBulkPrintableReportCardsHtml,
  } = await import("../src/report-card-utils.js");
  const { handleReportCardsRequest } = await import("../api/_lib/report-cards.js");

  // 1. Tie-aware standard competition ranking (1st, 1st, 3rd)
  assert.equal(formatOrdinalRank(1), "1st");
  assert.equal(formatOrdinalRank(2), "2nd");
  assert.equal(formatOrdinalRank(3), "3rd");
  assert.equal(formatOrdinalRank(11), "11th");
  assert.equal(formatOrdinalRank(21), "21st");

  const rankings = computeClassRankings([
    { studentId: "s1", studentName: "Adaeze", averagePct: 84.5 },
    { studentId: "s2", studentName: "Chidi", averagePct: 84.5 },
    { studentId: "s3", studentName: "Tunde", averagePct: 71.0 },
  ]);
  assert.equal(rankings.byStudentId.get("s1").position, 1);
  assert.equal(rankings.byStudentId.get("s2").position, 1);
  assert.equal(rankings.byStudentId.get("s3").position, 3, "Rank after a 2-way tie for 1st must be 3rd");
  assert.equal(rankings.byStudentId.get("s1").positionText, "1st of 3");
  assert.equal(rankings.classAverage, 80.0);

  // 2. Bulk A4 print pack HTML: cover sheet, page breaks, XSS escaping, safe logo URL guard
  const packHtml = buildBulkPrintableReportCardsHtml({
    schoolName: "Sunrise Academy <script>alert(1)</script>",
    schoolLogoUrl: "javascript:alert(1)",
    className: "JSS 2A",
    academicYear: "2026/2027",
    term: "First Term",
    includeCoverSheet: true,
    sortBy: "rank",
    compactPrint: true,
    studentsData: [
      {
        studentId: "s1",
        studentName: "Adaeze <img src=x onerror=alert(1)>",
        studentCode: "SF-101",
        records: [{ subject: "Mathematics", ca_score: 36, ca_max: 40, exam_score: 54, exam_max: 60, total_score: 90, total_max: 100, percentage: 90 }],
        reportCard: { teacher_comment: "Excellent focus", principal_comment: "Keep soaring", conduct_rating: "Excellent" },
      },
      {
        studentId: "s2",
        studentName: "Tunde Balogun",
        studentCode: "SF-102",
        records: [{ subject: "Mathematics", ca_score: 28, ca_max: 40, exam_score: 42, exam_max: 60, total_score: 70, total_max: 100, percentage: 70 }],
        reportCard: { teacher_comment: "Good effort", conduct_rating: "Very Good" },
      },
    ],
  });
  assert.ok(!packHtml.includes("<script>"), "School name must be HTML-escaped");
  assert.ok(!packHtml.includes("<img src=x") && packHtml.includes("&lt;img src=x"), "Student name must be HTML-escaped");
  assert.ok(!packHtml.includes("javascript:alert"), "Unsafe logo URLs must be rejected");
  assert.ok(packHtml.includes("Class Report Card Print Pack"), "Cover sheet must be rendered when includeCoverSheet=true");
  assert.ok(packHtml.includes("@page { size: A4 portrait;"), "Print CSS must declare A4 portrait page size");
  assert.ok(packHtml.includes("page-break-after: always"), "Each student card must have a clean print page break");
  assert.ok(packHtml.includes("1st of 2") && packHtml.includes("2nd of 2"), "Cards must display class positions");

  // 3. Server API: bulk_save_cards RBAC & tenant isolation
  const SCHOOL_A = "aaaa2222-2222-4222-8222-222222222222";
  const CLS_A = "cccc2222-2222-4222-8222-222222222222";
  const STU_1 = "55551111-1111-4111-8111-111111111111";
  const STU_2 = "55552222-2222-4222-8222-222222222222";
  const STU_OTHER_SCHOOL = "55559999-9999-4999-8999-999999999999";
  const ADMIN_ID = "66661111-1111-4111-8111-111111111111";
  const TEACHER_ID = "66662222-2222-4222-8222-222222222222";

  const prevFetch = globalThis.fetch;
  let lastUpsertPayload = null;
  try {
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      if (u.includes("/auth/v1/user")) {
        const hdr = String(init?.headers?.Authorization || "");
        const uid = hdr.includes("teacher") ? TEACHER_ID : ADMIN_ID;
        return new Response(JSON.stringify({ id: uid, email: hdr.includes("teacher") ? "teacher@school.ng" : "admin@school.ng" }), { status: 200 });
      }
      if (u.includes("/rest/v1/profiles?")) {
        const hdr = String(init?.headers?.Authorization || "");
        const isTeacher = hdr.includes("teacher");
        const isBursar = hdr.includes("bursar");
        return new Response(
          JSON.stringify([{
            id: isTeacher ? TEACHER_ID : ADMIN_ID,
            school_id: SCHOOL_A,
            role: isBursar ? "bursar" : isTeacher ? "teacher" : "admin",
            full_name: isTeacher ? "Class Teacher" : "School Admin",
          }]),
          { status: 200 }
        );
      }
      if (u.includes("/rest/v1/rpc/schoolflow_my_")) {
        return new Response(JSON.stringify(null), { status: 404 });
      }
      if (u.includes("/rest/v1/students?")) {
        const rows = [];
        if (u.includes(STU_1)) rows.push({ id: STU_1, class_id: CLS_A, full_name: "Adaeze" });
        if (u.includes(STU_2)) rows.push({ id: STU_2, class_id: CLS_A, full_name: "Tunde" });
        return new Response(JSON.stringify(rows), { status: 200 });
      }
      if (u.includes("/rest/v1/student_report_cards?on_conflict=")) {
        lastUpsertPayload = JSON.parse(init.body || "[]");
        return new Response(JSON.stringify(lastUpsertPayload), { status: 200 });
      }
      return new Response("[]", { status: 200 });
    };

    async function callReportCards(tokenKind, body) {
      let statusCode = 200;
      let payload = null;
      const req = {
        method: "POST",
        url: "/api/report-cards",
        headers: {
          host: "localhost:3000",
          authorization: `Bearer mock-valid-token-${tokenKind}-12345678901234567890`,
        },
        body,
      };
      const res = {
        writeHead(code) { statusCode = code; },
        end(raw) { payload = raw ? JSON.parse(String(raw)) : null; },
      };
      await handleReportCardsRequest(req, res);
      return { statusCode, json: payload };
    }

    // Admin saves full batch including principal_comment & next_term_begins
    const adminSave = await callReportCards("admin", {
      action: "bulk_save_cards",
      academic_year: "2026/2027",
      term: "First Term",
      class_id: CLS_A,
      cards: [
        { student_id: STU_1, teacher_comment: "Outstanding term", principal_comment: "Well done", conduct_rating: "Excellent", next_term_begins: "2027-01-11" },
        { student_id: STU_2, teacher_comment: "Steady growth", principal_comment: "Keep pushing", conduct_rating: "Very Good" },
      ],
    });
    assert.equal(adminSave.statusCode, 200);
    assert.equal(adminSave.json.count, 2);
    assert.equal(lastUpsertPayload[0].principal_comment, "Well done");
    assert.equal(lastUpsertPayload[0].next_term_begins, "2027-01-11");

    // Teacher can save teacher_comment & conduct_rating, but principal_comment & next_term_begins are stripped
    const teacherSave = await callReportCards("teacher", {
      action: "bulk_save_cards",
      academic_year: "2026/2027",
      term: "First Term",
      class_id: CLS_A,
      cards: [
        { student_id: STU_1, teacher_comment: "Great focus", principal_comment: "FORGED", conduct_rating: "Excellent", next_term_begins: "2027-01-11" },
      ],
    });
    assert.equal(teacherSave.statusCode, 200);
    assert.equal(lastUpsertPayload[0].teacher_comment, "Great focus");
    assert.equal(lastUpsertPayload[0].principal_comment, undefined, "Teachers must not write principal_comment");
    assert.equal(lastUpsertPayload[0].next_term_begins, undefined, "Teachers must not write next_term_begins");

    // Cross-school student_id in batch must be rejected with 403
    const crossTenant = await callReportCards("admin", {
      action: "bulk_save_cards",
      academic_year: "2026/2027",
      term: "First Term",
      class_id: CLS_A,
      cards: [
        { student_id: STU_1, teacher_comment: "Ok" },
        { student_id: STU_OTHER_SCHOOL, teacher_comment: "Cross-tenant attempt" },
      ],
    });
    assert.equal(crossTenant.statusCode, 403);

    // Non-academic staff (bursar) must be blocked with 403
    const bursarBlocked = await callReportCards("bursar", {
      action: "bulk_save_cards",
      academic_year: "2026/2027",
      term: "First Term",
      cards: [{ student_id: STU_1, teacher_comment: "Nope" }],
    });
    assert.equal(bursarBlocked.statusCode, 403);
  } finally {
    globalThis.fetch = prevFetch;
  }

  // 4. Verify UI hooks & zero-N+1 wiring in portal.html & src/portal.js
  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  assert.ok(portalHtml.includes('id="bulkClassRemarksDetails"'));
  assert.ok(portalHtml.includes('id="bulkPrintSortOrder"'));
  assert.ok(portalHtml.includes('id="bulkPrintIncludeCover"'));
  assert.ok(portalHtml.includes('id="bulkPrintCompactA4"'));

  const portalJs = fs.readFileSync(path.resolve("src/portal.js"), "utf8");
  assert.ok(portalJs.includes("action:'bulk_save_cards'"));
  assert.ok(portalJs.includes("renderBulkClassRemarksEditor"));
  assert.ok(portalJs.includes("computeClassRankings"));
});

test("83. SchoolFlow Learn DB readiness diagnostics, Staging routing isolation, and schema compatibility without 20261229120000", async () => {
  const prevEnv = {
    VERCEL_ENV: process.env.VERCEL_ENV,
    VERCEL_GIT_COMMIT_REF: process.env.VERCEL_GIT_COMMIT_REF,
    SCHOOLFLOW_READ_ONLY_PREVIEW: process.env.SCHOOLFLOW_READ_ONLY_PREVIEW,
    SCHOOLFLOW_PROD_HOSTS: process.env.SCHOOLFLOW_PROD_HOSTS,
    SUPABASE_URL: process.env.SUPABASE_URL,
    SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    STAGING_SUPABASE_URL: process.env.STAGING_SUPABASE_URL,
    STAGING_SUPABASE_ANON_KEY: process.env.STAGING_SUPABASE_ANON_KEY,
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  };
  const prevFetch = globalThis.fetch;

  const restoreEnv = () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };

  try {
    // 1. Leaked Production env vars on a Vercel Preview / Staging branch MUST still resolve to Staging
    delete process.env.STAGING_SUPABASE_URL;
    delete process.env.STAGING_SUPABASE_ANON_KEY;
    delete process.env.SCHOOLFLOW_READ_ONLY_PREVIEW;
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_GIT_COMMIT_REF = "feat/schoolflow-learn-staging-clean";
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://rkwcfkkckfitcgvstekr.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_publishable_eFBNcaDH6ZtRBo2lIRORug_BDmCDFyC";

    const previewCfg = getSupabaseServerConfig({
      headers: { host: "mento-schoolflow-git-feat-schoolflow-learn-staging-clean-mento-solutions.vercel.app" },
    });
    assert.equal(previewCfg.projectRef, "jzrxzbejnudzkhbjyxai");
    assert.equal(previewCfg.environment, "staging");

    // 2. Dedicated Staging Vercel project (VERCEL_ENV=production on non-main branch or staging host) MUST resolve to Staging
    process.env.VERCEL_ENV = "production";
    process.env.VERCEL_GIT_COMMIT_REF = "feat/schoolflow-learn-staging-clean";
    const stagingProjectCfg = getSupabaseServerConfig({
      headers: { host: "mento-schoolflow-staging.vercel.app" },
    });
    assert.equal(stagingProjectCfg.projectRef, "jzrxzbejnudzkhbjyxai");
    assert.equal(stagingProjectCfg.environment, "staging");

    // 2b. Non-canonical *.vercel.app deployment hash or separate staging project URLs MUST resolve to Staging
    //     even if VERCEL_ENV=production and VERCEL_GIT_COMMIT_REF is unset (e.g. CLI/ZIP deploy)
    process.env.VERCEL_ENV = "production";
    delete process.env.VERCEL_GIT_COMMIT_REF;
    const hashVercelCfg = getSupabaseServerConfig({
      headers: { host: "mento-schoolflow-8x3k9p2q-mento-solutions.vercel.app" },
    });
    assert.equal(hashVercelCfg.projectRef, "jzrxzbejnudzkhbjyxai");
    assert.equal(hashVercelCfg.environment, "staging");

    const customStagingVercelCfg = getSupabaseServerConfig({
      headers: { host: "schoolflow-learn.vercel.app" },
    });
    assert.equal(customStagingVercelCfg.projectRef, "jzrxzbejnudzkhbjyxai");
    assert.equal(customStagingVercelCfg.environment, "staging");

    // 3. Canonical Production (main branch + PROD_HOSTS) MUST continue resolving to Production
    process.env.VERCEL_ENV = "production";
    process.env.VERCEL_GIT_COMMIT_REF = "main";
    const canonicalProdCfg = getSupabaseServerConfig({
      headers: { host: "mento-schoolflow.vercel.app" },
    });
    assert.equal(canonicalProdCfg.projectRef, "rkwcfkkckfitcgvstekr");
    assert.equal(canonicalProdCfg.environment, "production");

    const gitMainProdCfg = getSupabaseServerConfig({
      headers: { host: "mento-schoolflow-git-main-mento-solutions.vercel.app" },
    });
    assert.equal(gitMainProdCfg.projectRef, "rkwcfkkckfitcgvstekr");

    // 4. Intentional read-only Production preview remains supported when explicitly enabled
    process.env.VERCEL_ENV = "preview";
    process.env.VERCEL_GIT_COMMIT_REF = "feat/schoolflow-learn-staging-clean";
    process.env.SCHOOLFLOW_READ_ONLY_PREVIEW = "true";
    const roPreviewCfg = getSupabaseServerConfig({
      headers: { host: "mento-schoolflow-git-feat-preview-mento-solutions.vercel.app" },
    });
    assert.equal(roPreviewCfg.projectRef, "rkwcfkkckfitcgvstekr");
    assert.equal(roPreviewCfg.readOnlyPreview, true);
    delete process.env.SCHOOLFLOW_READ_ONLY_PREVIEW;

    // 5. getJwtProjectRef extracts ref from both `ref` and `iss` claims, and detects environment mismatch
    const makeJwt = (payloadObj) =>
      "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." +
      Buffer.from(JSON.stringify(payloadObj)).toString("base64url") +
      ".sig";
    const prodUserJwt = makeJwt({ sub: "u1", iss: "https://rkwcfkkckfitcgvstekr.supabase.co/auth/v1" });
    const stagingUserJwt = makeJwt({ sub: "u1", iss: "https://jzrxzbejnudzkhbjyxai.supabase.co/auth/v1" });
    assert.equal(getJwtProjectRef(prodUserJwt), "rkwcfkkckfitcgvstekr");
    assert.equal(getJwtProjectRef(stagingUserJwt), "jzrxzbejnudzkhbjyxai");

    await assert.rejects(
      () =>
        authenticateSupabaseRequest({
          headers: {
            host: "localhost:3000",
            authorization: `Bearer ${prodUserJwt}`,
          },
        }),
      (err) => err?.statusCode === 409 && err?.code === "SUPABASE_ENVIRONMENT_MISMATCH"
    );

    // 6. classifyLearnDatabaseError accurately distinguishes every failure category
    const missingTable = classifyLearnDatabaseError({
      status: 404,
      text: JSON.stringify({
        code: "PGRST205",
        message: "Could not find the table 'public.school_learn_entitlements' in the schema cache",
      }),
      path: "school_learn_entitlements?school_id=eq.123",
      projectRef: "rkwcfkkckfitcgvstekr",
      environment: "production",
      host: "mento-schoolflow.vercel.app",
    });
    assert.equal(missingTable.code, "LEARN_SCHEMA_MISSING");
    assert.equal(missingTable.statusCode, 503);
    assert.equal(missingTable.diagnostic.category, "missing_table");
    assert.equal(missingTable.diagnostic.target, "school_learn_entitlements");
    assert.ok(missingTable.message.includes("mento-schoolflow.vercel.app"));

    const roMissingTable = classifyLearnDatabaseError({
      status: 404,
      text: JSON.stringify({
        code: "PGRST205",
        message: "Could not find the table 'public.school_learn_entitlements' in the schema cache",
      }),
      path: "school_learn_entitlements?school_id=eq.123",
      projectRef: "rkwcfkkckfitcgvstekr",
      environment: "production",
      host: "mento-schoolflow-git-feat-schoolflow-learn-staging-clean-mento-solutions.vercel.app",
      readOnlyPreview: true,
    });
    assert.equal(roMissingTable.code, "LEARN_SCHEMA_MISSING");
    assert.ok(roMissingTable.message.includes("SCHOOLFLOW_READ_ONLY_PREVIEW=true"));

    const missingReplaceRpc = classifyLearnDatabaseError({
      status: 404,
      text: JSON.stringify({
        code: "PGRST202",
        message: "Could not find the function public.schoolflow_reserve_learn_replace_intent in the schema cache",
      }),
      path: "rpc/schoolflow_reserve_learn_replace_intent",
      projectRef: "jzrxzbejnudzkhbjyxai",
      environment: "staging",
    });
    assert.equal(missingReplaceRpc.code, "LEARN_MIGRATION_PENDING");
    assert.ok(missingReplaceRpc.message.includes("20261229120000"));
    assert.notEqual(missingReplaceRpc.code, "LEARN_SCHEMA_MISSING");

    const missingCol = classifyLearnDatabaseError({
      status: 400,
      text: JSON.stringify({
        code: "42703",
        message: "column school_subjects.is_active does not exist",
      }),
      path: "school_subjects?select=id,name,code,is_active",
      projectRef: "jzrxzbejnudzkhbjyxai",
    });
    assert.equal(missingCol.code, "LEARN_SCHEMA_MISMATCH");
    assert.equal(missingCol.diagnostic.category, "missing_column");

    const permDenied = classifyLearnDatabaseError({
      status: 401,
      text: JSON.stringify({
        code: "42501",
        message: "permission denied for table learn_collections",
      }),
      path: "learn_collections?select=*",
      projectRef: "jzrxzbejnudzkhbjyxai",
    });
    assert.equal(permDenied.code, "LEARN_DB_PERMISSION_DENIED");
    assert.equal(permDenied.statusCode, 403);
    assert.notEqual(permDenied.code, "LEARN_SCHEMA_MISSING");

    const generic404 = classifyLearnDatabaseError({
      status: 404,
      text: "Not Found",
      path: "schools?id=eq.123",
      projectRef: "jzrxzbejnudzkhbjyxai",
    });
    assert.equal(generic404.code, "LEARN_DB_NOT_FOUND");
    assert.notEqual(generic404.code, "LEARN_SCHEMA_MISSING");

    const netDown = classifyLearnDatabaseError({
      status: 0,
      path: "school_learn_entitlements",
      networkError: true,
    });
    assert.equal(netDown.code, "LEARN_DB_UNREACHABLE");
    assert.equal(netDown.statusCode, 503);

    // 7. End-to-end handleLearnRequest with REAL buildSupabaseRestStore against mocked Staging PostgREST
    //    (matching live Staging schema: core 20261224130000 present, school_subjects.active, NO 20261229120000)
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    const SCHOOL_ID = "83000000-0000-4000-8000-000000000001";
    const USER_ID = "83000000-0000-4000-8000-000000000002";
    const COL_ID = "83000000-0000-4000-8000-000000000003";
    const RES_ID = "83000000-0000-4000-8000-000000000004";
    const CLS_ID = "83000000-0000-4000-8000-000000000005";
    const SUBJ_ID = "83000000-0000-4000-8000-000000000006";

    const stagingFetchCalls = [];
    let syncedMetadataBag = null;

    globalThis.fetch = async (url, init = {}) => {
      const u = String(url);
      stagingFetchCalls.push({ method: init.method || "GET", url: u });
      assert.ok(u.startsWith("https://jzrxzbejnudzkhbjyxai.supabase.co/"), `Expected Staging URL, got ${u}`);

      if (u.includes("/auth/v1/user") && init.method === "PUT") {
        const body = JSON.parse(init.body || "{}");
        syncedMetadataBag = body?.data?.sf_learn_sync_v1 || null;
        return new Response(JSON.stringify({ id: USER_ID, user_metadata: body?.data || {} }), { status: 200 });
      }
      if (u.includes("/rest/v1/school_learn_entitlements")) {
        return new Response(
          JSON.stringify([
            {
              school_id: SCHOOL_ID,
              status: "active",
              storage_quota_bytes: 5368709120,
              used_storage_bytes: 120000,
              max_file_size_bytes: 26214400,
              allow_student_downloads: true,
              allow_parent_access: true,
              trusted_teacher_publishing: false,
            },
          ]),
          { status: 200 }
        );
      }
      if (u.includes("/rest/v1/schools?")) {
        return new Response(JSON.stringify([{ id: SCHOOL_ID, name: "Staging Model School" }]), { status: 200 });
      }
      if (u.includes("/rest/v1/learn_collections")) {
        return new Response(
          JSON.stringify([
            { id: COL_ID, school_id: SCHOOL_ID, slug: "ebooks", title: "E-books & Textbooks", collection_type: "ebooks", is_active: true, is_coming_soon: false },
          ]),
          { status: 200 }
        );
      }
      if (u.includes("/rest/v1/classes?")) {
        return new Response(
          JSON.stringify([{ id: CLS_ID, school_id: SCHOOL_ID, name: "JSS 1", teacher_id: USER_ID, education_level: "junior_secondary" }]),
          { status: 200 }
        );
      }
      if (u.includes("/rest/v1/school_subjects")) {
        // Reproduce Staging exact behavior: reject is_active, accept active!
        if (u.includes("is_active")) {
          return new Response(
            JSON.stringify({ code: "42703", message: "column school_subjects.is_active does not exist" }),
            { status: 400 }
          );
        }
        return new Response(
          JSON.stringify([
            { id: SUBJ_ID, name: "Mathematics", code: "MTH", active: true },
            { id: "83000000-0000-4000-8000-000000000099", name: "Archived Subject", code: "ARC", active: false },
          ]),
          { status: 200 }
        );
      }
      if (u.includes("/rest/v1/learn_resources")) {
        return new Response(
          JSON.stringify([
            {
              id: RES_ID,
              school_id: SCHOOL_ID,
              collection_id: COL_ID,
              title: "JSS 1 Mathematics Textbook",
              resource_type: "pdf_book",
              document_role: "primary",
              education_level: "junior_secondary",
              subject_id: SUBJ_ID,
              subject_name: "Mathematics",
              audience_scope: "all_students",
              approval_status: "approved",
              allow_download: true,
              visible_to_parents: true,
              storage_bucket: "schoolflow-learn-files",
              storage_path: `${SCHOOL_ID}/ebooks/${RES_ID}/maths.pdf`,
              original_filename: "maths.pdf",
              file_size_bytes: 120000,
              uploaded_by: USER_ID,
            },
          ]),
          { status: 200 }
        );
      }
      if (u.includes("/rest/v1/learn_resource_classes")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (u.includes("/rest/v1/learn_resource_links")) {
        return new Response(JSON.stringify([]), { status: 200 });
      }
      if (u.includes("/storage/v1/object/sign/schoolflow-learn-files/")) {
        return new Response(
          JSON.stringify({ signedURL: "/object/sign/schoolflow-learn-files/signed-token-123" }),
          { status: 200 }
        );
      }
      if (u.includes("/rest/v1/rpc/schoolflow_reserve_learn_replace_intent")) {
        return new Response(
          JSON.stringify({
            code: "PGRST202",
            message: "Could not find the function public.schoolflow_reserve_learn_replace_intent in the schema cache",
          }),
          { status: 404 }
        );
      }
      return new Response("Unexpected URL: " + u, { status: 404 });
    };

    const callRealStoreLearn = async ({ method = "GET", url = "/api/learn?view=bootstrap", body = null } = {}) => {
      let statusCode = 200;
      let raw = "";
      const res = {
        headers: {},
        setHeader(k, v) { this.headers[k] = v; },
        writeHead(code) { statusCode = code; },
        end(d) { raw = String(d || ""); },
      };
      await handleLearnRequest(
        {
          method,
          url,
          headers: {
            host: "localhost:3000",
            authorization: `Bearer ${stagingUserJwt}`,
          },
          body: body ?? undefined,
          socket: { remoteAddress: "127.0.0.1" },
        },
        res,
        {
          authenticate: async () => ({
            userId: USER_ID,
            email: "admin@staging.school",
            role: "admin",
            portal: "staff",
            schoolId: SCHOOL_ID,
            userMetadata: {},
          }),
          enforceRateLimit: () => {},
        }
      );
      return { statusCode, json: raw ? JSON.parse(raw) : null };
    };

    // Bootstrap succeeds on Staging without 20261229120000 and loads active subjects!
    const boot = await callRealStoreLearn();
    assert.equal(boot.statusCode, 200, `Bootstrap failed: ${JSON.stringify(boot.json)}`);
    assert.equal(boot.json.entitled, true);
    assert.equal(boot.json.collections.length, 1);
    assert.equal(boot.json.resources.length, 1);
    assert.equal(boot.json.subjects.length, 1, "Active Staging subject must load using school_subjects.active");
    assert.equal(boot.json.subjects[0].name, "Mathematics");

    // Reading a PDF (read_url) succeeds without 20261229120000
    const readResp = await callRealStoreLearn({
      method: "POST",
      url: "/api/learn",
      body: { action: "read_url", resourceId: RES_ID },
    });
    assert.equal(readResp.statusCode, 200);
    assert.ok(readResp.json.signedUrl.includes("jzrxzbejnudzkhbjyxai.supabase.co/storage/v1/"));

    // Cross-device reading progress & bookmark sync succeeds with ZERO PostgREST table dependencies
    const syncResp = await callRealStoreLearn({
      method: "POST",
      url: "/api/learn",
      body: {
        action: "sync_reading_state",
        state: {
          [RES_ID]: { lastPage: 7, totalPages: 42, saved: true, bookmarks: [3, 7], lastOpenedAt: 1735555555000 },
        },
      },
    });
    assert.equal(syncResp.statusCode, 200);
    assert.equal(syncResp.json.syncedCount, 1);
    assert.ok(syncedMetadataBag?.[SCHOOL_ID]?.r?.[RES_ID], "Reading state must persist via Supabase Auth user_metadata");

    // Calling replace_intent before 20261229120000 returns LEARN_MIGRATION_PENDING (NOT LEARN_SCHEMA_MISSING!)
    process.env.SUPABASE_SERVICE_ROLE_KEY = makeJwt({ role: "service_role", ref: "jzrxzbejnudzkhbjyxai" });
    const replaceResp = await callRealStoreLearn({
      method: "POST",
      url: "/api/learn",
      body: {
        action: "replace_intent",
        resourceId: RES_ID,
        filename: "maths-v2.pdf",
        mimeType: "application/pdf",
        fileSizeBytes: 50000,
      },
    });
    assert.equal(replaceResp.statusCode, 503);
    assert.equal(replaceResp.json.code, "LEARN_MIGRATION_PENDING");
    assert.ok(replaceResp.json.error.includes("20261229120000"));
    assert.notEqual(replaceResp.json.code, "LEARN_SCHEMA_MISSING");
  } finally {
    globalThis.fetch = prevFetch;
    restoreEnv();
  }
});

test("84. SchoolFlow Radio Authorization & Resilience: reproduces and fixes intermittent permission loss across cold starts, ICE fallback, partial migrations, session refresh, reconnects, channel switching, membership changes, and all 12 scenarios", async () => {
  __resetFallbackRadioForTests();

  const SCHOOL_A = "aaaaaaaa-1111-4111-8111-111111111111";
  const SCHOOL_B = "bbbbbbbb-2222-4222-8222-222222222222";

  const USERS = {
    adminA: { id: "11111111-1111-4111-8111-000000000001", schoolId: SCHOOL_A, role: "admin", fullName: "Ada Admin" },
    headA: { id: "11111111-1111-4111-8111-000000000002", schoolId: SCHOOL_A, role: "head_teacher", fullName: "Hakeem Head" },
    teacherA: { id: "11111111-1111-4111-8111-000000000003", schoolId: SCHOOL_A, role: "teacher", fullName: "Tunde Teacher" },
    securityA: { id: "11111111-1111-4111-8111-000000000004", schoolId: SCHOOL_A, role: "security", fullName: "Sani Security" },
    bursarA: { id: "11111111-1111-4111-8111-000000000005", schoolId: SCHOOL_A, role: "bursar", fullName: "Bola Bursar" },
    financeA: { id: "11111111-1111-4111-8111-000000000006", schoolId: SCHOOL_A, role: "finance", fullName: "Femi Finance" },
    frontDeskA: { id: "11111111-1111-4111-8111-000000000007", schoolId: SCHOOL_A, role: "front_desk", fullName: "Funmi FrontDesk" },
    staffA: { id: "11111111-1111-4111-8111-000000000008", schoolId: SCHOOL_A, role: "staff", fullName: "Sam Staff" },
    parentA: { id: "11111111-1111-4111-8111-000000000009", schoolId: SCHOOL_A, role: "parent", fullName: "Pius Parent" },
    studentA: { id: "11111111-1111-4111-8111-000000000010", schoolId: SCHOOL_A, role: "student", fullName: "Seyi Student" },
    adminB: { id: "22222222-2222-4222-8222-000000000001", schoolId: SCHOOL_B, role: "admin", fullName: "Bisi SchoolB Admin" },
  };

  const STAFF_SCHOOL_A = [
    USERS.adminA,
    USERS.headA,
    USERS.teacherA,
    USERS.securityA,
    USERS.bursarA,
    USERS.financeA,
    USERS.frontDeskA,
    USERS.staffA,
  ];

  const makeJwtWithExp = (expSeconds, sub = "user") => {
    const hdr = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const pay = Buffer.from(JSON.stringify({ sub, exp: expSeconds, role: "authenticated" })).toString("base64url");
    return `${hdr}.${pay}.sig`;
  };

  const validJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
  const expiredJwt = makeJwtWithExp(Math.floor(Date.now() / 1000) - 120);

  const callRadioFallback = async (user, { method = "GET", url = "/api/radio?view=bootstrap", body, token = validJwt, schoolHeader } = {}) => {
    const mockSupaFetch = async (supaUrl) => {
      const s = String(supaUrl);
      if (s.includes("/auth/v1/user")) {
        if (token === expiredJwt || token === "expired-token") {
          return jsonResponse({ error: "invalid_jwt", message: "JWT expired" }, 401);
        }
        return jsonResponse({ id: user.id, email: `${user.role}@school.test`, user_metadata: { full_name: user.fullName } });
      }
      if (s.includes("/rest/v1/profiles?")) {
        if (s.includes(`id=eq.${user.id}`)) {
          if (user.role === "parent" || user.role === "student") return jsonResponse([]);
          return jsonResponse([{ id: user.id, school_id: user.schoolId, role: user.role, full_name: user.fullName }]);
        }
        if (s.includes(`school_id=eq.${SCHOOL_B}`)) {
          return jsonResponse([{ id: USERS.adminB.id, school_id: SCHOOL_B, role: "admin", full_name: USERS.adminB.fullName }]);
        }
        return jsonResponse(STAFF_SCHOOL_A.map((x) => ({ id: x.id, school_id: x.schoolId, role: x.role, full_name: x.fullName })));
      }
      if (s.includes("/rest/v1/school_memberships?")) {
        return jsonResponse([{ school_id: user.schoolId, role_key: user.role, status: "active" }]);
      }
      if (s.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
        if (user.role === "parent" || user.role === "student") return jsonResponse([]);
        return jsonResponse([{ school_id: user.schoolId, school_role: user.role }]);
      }
      if (s.includes("/rest/v1/student_guardians?")) {
        return jsonResponse(user.role === "parent" ? [{ school_id: user.schoolId, student_id: "33333333-3333-4333-8333-333333333333" }] : []);
      }
      if (s.includes("/rest/v1/student_accounts?")) {
        return jsonResponse(user.role === "student" ? [{ school_id: user.schoolId, student_id: "44444444-4444-4444-8444-444444444444" }] : []);
      }
      return jsonResponse({ code: "PGRST205", message: "Could not find the table in schema cache" }, 404);
    };

    return withMockFetch(mockSupaFetch, async () => {
      const res = makeRes();
      await handleRadioRequest(
        makeReq({
          method,
          url,
          token,
          headers: { "x-schoolflow-school-id": schoolHeader || user.schoolId },
          body,
        }),
        res
      );
      return res.out;
    });
  };

  // --- SCENARIOS 1, 2, 3, 4: All authorized staff roles join and transmit ---
  const bootAdminA = await callRadioFallback(USERS.adminA);
  assert.equal(bootAdminA.statusCode, 200);
  const broadcastAId = bootAdminA.json.channels.find((c) => c.channel_category === "broadcast")?.id;
  assert.ok(broadcastAId, "Admin must receive deterministic School A broadcast channel");

  // Scenario 1 (Admin) & Scenario 2 (Head Teacher) can transmit on Broadcast
  for (const leader of [USERS.adminA, USERS.headA]) {
    const fl = await callRadioFallback(leader, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: broadcastAId } });
    assert.equal(fl.statusCode, 200, `${leader.role} must acquire broadcast floor`);
    const ui = await callRadioFallback(leader, { method: "POST", url: "/api/radio", body: { action: "create_upload_intent", channelId: broadcastAId, mimeType: "audio/webm", fileSizeBytes: 4096, durationMs: 2500 } });
    assert.equal(ui.statusCode, 200, `${leader.role} must create broadcast upload intent`);
    const rel = await callRadioFallback(leader, { method: "POST", url: "/api/radio", body: { action: "release_floor", channelId: broadcastAId } });
    assert.equal(rel.statusCode, 200);
  }

  // Scenario 3 (Teacher) & Scenario 4 (Security, Bursar, Finance, Front Desk, Staff)
  // Blocked from Broadcast (Scenario 10), allowed on Private 1:1 & Colleague Group!
  for (const staffUser of [USERS.teacherA, USERS.securityA, USERS.bursarA, USERS.financeA, USERS.frontDeskA, USERS.staffA]) {
    const deniedBcFloor = await callRadioFallback(staffUser, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: broadcastAId } });
    assert.equal(deniedBcFloor.statusCode, 403, `${staffUser.role} must be blocked from Broadcast floor`);
    assert.equal(deniedBcFloor.json.code, "BROADCAST_LEADERSHIP_ONLY");

    const deniedBcUpload = await callRadioFallback(staffUser, { method: "POST", url: "/api/radio", body: { action: "create_upload_intent", channelId: broadcastAId, mimeType: "audio/webm", fileSizeBytes: 2048, durationMs: 1500 } });
    assert.equal(deniedBcUpload.statusCode, 403, `${staffUser.role} must be blocked from Broadcast upload`);
    assert.equal(deniedBcUpload.json.code, "BROADCAST_LEADERSHIP_ONLY");

    // Open private 1:1 with Admin and transmit cleanly
    const privOpen = await callRadioFallback(staffUser, { method: "POST", url: "/api/radio", body: { action: "open_private", targetUserId: USERS.adminA.id } });
    assert.equal(privOpen.statusCode, 200, `${staffUser.role} must open Private channel`);
    const privId = privOpen.json.channelId;

    const privFloor = await callRadioFallback(staffUser, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: privId } });
    assert.equal(privFloor.statusCode, 200, `${staffUser.role} must acquire floor on Private channel`);
    const privUpload = await callRadioFallback(staffUser, { method: "POST", url: "/api/radio", body: { action: "create_upload_intent", channelId: privId, mimeType: "audio/webm", fileSizeBytes: 4096, durationMs: 1800 } });
    assert.equal(privUpload.statusCode, 200, `${staffUser.role} must create upload intent on Private channel`);
    await callRadioFallback(staffUser, { method: "POST", url: "/api/radio", body: { action: "release_floor", channelId: privId } });
  }

  // --- REPRODUCTION OF THE EXACT BUG: Serverless cold start + ICE fallback to ptt_burst ---
  const openPrivAT = await callRadioFallback(USERS.teacherA, { method: "POST", url: "/api/radio", body: { action: "open_private", targetUserId: USERS.securityA.id } });
  assert.equal(openPrivAT.statusCode, 200);
  const teacherSecurityPrivId = openPrivAT.json.channelId;

  // Simulate Vercel serverless cold start / horizontal instance switch (wipes in-memory fallback map!)
  __resetFallbackRadioForTests();

  // Previously this failed with 403: "You do not have permission to send audio to this channel."
  const postColdStartUpload = await callRadioFallback(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: teacherSecurityPrivId, mimeType: "audio/webm", fileSizeBytes: 5120, durationMs: 2200 },
  });
  assert.equal(postColdStartUpload.statusCode, 200, "Private 1:1 upload intent MUST survive serverless cold start");
  const postColdStartFinalize = await callRadioFallback(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "finalize_voice_message", channelId: teacherSecurityPrivId, intentId: postColdStartUpload.json.intent.id, durationMs: 2200, mimeType: "audio/webm", fileSizeBytes: 5120 },
  });
  assert.equal(postColdStartFinalize.statusCode, 201, "Finalize voice message MUST survive serverless cold start");

  // Broadcast also survives cold start for Admin, and STILL rejects Teacher with BROADCAST_LEADERSHIP_ONLY
  __resetFallbackRadioForTests();
  const postColdStartBcAdmin = await callRadioFallback(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: broadcastAId, mimeType: "audio/webm", fileSizeBytes: 3000, durationMs: 1500 },
  });
  assert.equal(postColdStartBcAdmin.statusCode, 200, "Broadcast upload intent MUST survive serverless cold start for leadership");

  const postColdStartBcTeacher = await callRadioFallback(USERS.teacherA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: broadcastAId, mimeType: "audio/webm", fileSizeBytes: 3000, durationMs: 1500 },
  });
  assert.equal(postColdStartBcTeacher.statusCode, 403, "Teacher MUST remain blocked on Broadcast after cold start");

  // Non-member staff (Bursar) MUST STILL be blocked from Teacher<->Security private channel even after cold start!
  const nonMemberPriv = await callRadioFallback(USERS.bursarA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: teacherSecurityPrivId, mimeType: "audio/webm", fileSizeBytes: 3000, durationMs: 1500 },
  });
  assert.equal(nonMemberPriv.statusCode, 403, "Non-member staff MUST NEVER transmit on another pair's Private channel");

  // --- SCENARIO 10: Student strictly excluded; Parent strictly receive-only on Parents Broadcast and blocked from all staff channels/transmit ---
  const studentBootOut = await callRadioFallback(USERS.studentA);
  assert.equal(studentBootOut.statusCode, 403, "student must be blocked from Radio bootstrap");
  const studentUploadOut = await callRadioFallback(USERS.studentA, { method: "POST", url: "/api/radio", body: { action: "create_upload_intent", channelId: broadcastAId, mimeType: "audio/webm", fileSizeBytes: 2048, durationMs: 1500 } });
  assert.equal(studentUploadOut.statusCode, 403, "student must be blocked from transmitting");

  const parentBootOut = await callRadioFallback(USERS.parentA);
  assert.equal(parentBootOut.statusCode, 200, "active parent receives receive-only Parents Broadcast bootstrap");
  assert.equal(parentBootOut.json.channels.length, 1);
  assert.equal(parentBootOut.json.channels[0].channel_category, "parents_broadcast");
  assert.equal(parentBootOut.json.channels[0].can_transmit, false);
  assert.equal(parentBootOut.json.staff.length, 0);
  const parentStaffMsgsOut = await callRadioFallback(USERS.parentA, { method: "GET", url: `/api/radio?view=messages&channelId=${broadcastAId}` });
  assert.equal(parentStaffMsgsOut.statusCode, 403, "parent must be blocked from reading staff broadcast messages");
  const parentUploadOut = await callRadioFallback(USERS.parentA, { method: "POST", url: "/api/radio", body: { action: "create_upload_intent", channelId: broadcastAId, mimeType: "audio/webm", fileSizeBytes: 2048, durationMs: 1500 } });
  assert.equal(parentUploadOut.statusCode, 403, "parent must be blocked from transmitting on any channel");

  // --- SCENARIO 11: Cross-school isolation ---
  const bootAdminB = await callRadioFallback(USERS.adminB);
  assert.equal(bootAdminB.statusCode, 200);
  const broadcastBId = bootAdminB.json.channels.find((c) => c.channel_category === "broadcast")?.id;
  assert.ok(broadcastBId);
  assert.notEqual(broadcastAId, broadcastBId, "Deterministic Broadcast UUIDs must be strictly isolated per school");

  for (const targetChanId of [broadcastAId, teacherSecurityPrivId]) {
    const crossFloor = await callRadioFallback(USERS.adminB, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: targetChanId } });
    assert.equal(crossFloor.statusCode, 403, "School B Admin must be blocked from School A floor");
    const crossUpload = await callRadioFallback(USERS.adminB, { method: "POST", url: "/api/radio", body: { action: "create_upload_intent", channelId: targetChanId, mimeType: "audio/webm", fileSizeBytes: 2048, durationMs: 1500 } });
    assert.equal(crossUpload.statusCode, 403, "School B Admin must be blocked from School A upload intent");
    const crossMsgs = await callRadioFallback(USERS.adminB, { method: "GET", url: `/api/radio?view=messages&channelId=${targetChanId}` });
    assert.equal(crossMsgs.statusCode, 403, "School B Admin must be blocked from School A messages");
  }

  // --- SCENARIO 9: Group membership changes (add -> transmit -> remove -> denied -> re-add -> transmit) ---
  const grpCreate = await callRadioFallback(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_group", name: "Gate & Patrol", memberUserIds: [USERS.teacherA.id, USERS.securityA.id] },
  });
  assert.equal(grpCreate.statusCode, 201);
  const grpId = grpCreate.json.channel.id;

  const teacherGrpOk = await callRadioFallback(USERS.teacherA, { method: "POST", url: "/api/radio", body: { action: "create_upload_intent", channelId: grpId, mimeType: "audio/webm", fileSizeBytes: 2048, durationMs: 1500 } });
  assert.equal(teacherGrpOk.statusCode, 200, "Group member must be allowed to transmit");

  // Remove Teacher from group
  const grpRemove = await callRadioFallback(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "update_group_members", channelId: grpId, removeUserIds: [USERS.teacherA.id] },
  });
  assert.equal(grpRemove.statusCode, 200);

  const teacherGrpDenied = await callRadioFallback(USERS.teacherA, { method: "POST", url: "/api/radio", body: { action: "create_upload_intent", channelId: grpId, mimeType: "audio/webm", fileSizeBytes: 2048, durationMs: 1500 } });
  assert.equal(teacherGrpDenied.statusCode, 403, "Removed group member must immediately lose transmit permission");

  // Re-add Teacher to group
  const grpReadd = await callRadioFallback(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "update_group_members", channelId: grpId, addUserIds: [USERS.teacherA.id] },
  });
  assert.equal(grpReadd.statusCode, 200);

  const teacherGrpRestored = await callRadioFallback(USERS.teacherA, { method: "POST", url: "/api/radio", body: { action: "create_upload_intent", channelId: grpId, mimeType: "audio/webm", fileSizeBytes: 2048, durationMs: 1500 } });
  assert.equal(teacherGrpRestored.statusCode, 200, "Re-added group member must regain transmit permission");

  // --- PARTIAL-MIGRATION SPLIT-BRAIN & TRANSIENT SUPABASE 503 TESTS ---
  const pgGroupId = "99999999-9999-4999-8999-999999999991";
  const pgBroadcastId = "99999999-9999-4999-8999-999999999992";
  __resetFallbackRadioForTests();

  const callPartialMigrationRadio = async (user, { method = "POST", url = "/api/radio", body, simulateBootstrap503 = false, memberRole = "speaker" } = {}) => {
    const mockSupaFetch = async (supaUrl) => {
      const s = String(supaUrl);
      if (s.includes("/auth/v1/user")) {
        return jsonResponse({ id: user.id, email: `${user.role}@school.test`, user_metadata: { full_name: user.fullName } });
      }
      if (s.includes("/rest/v1/profiles?")) {
        return jsonResponse([{ id: user.id, school_id: user.schoolId, role: user.role, full_name: user.fullName }]);
      }
      if (s.includes("/rest/v1/school_memberships?")) {
        return jsonResponse([{ school_id: user.schoolId, role_key: user.role, status: "active" }]);
      }
      if (s.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
        return jsonResponse([{ school_id: user.schoolId, school_role: user.role }]);
      }
      if (s.includes("/rest/v1/rpc/schoolflow_radio_ensure_broadcast_channel")) {
        if (simulateBootstrap503) return jsonResponse({ message: "Database temporarily busy" }, 503);
        return jsonResponse(pgBroadcastId);
      }
      if (s.includes("/rest/v1/radio_channels?")) {
        if (s.includes(`id=eq.${pgGroupId}`)) {
          return jsonResponse([{ id: pgGroupId, school_id: SCHOOL_A, channel_type: "group", name: "PG Group" }]);
        }
        if (s.includes(`id=eq.${pgBroadcastId}`)) {
          return jsonResponse([{ id: pgBroadcastId, school_id: SCHOOL_A, channel_type: "broadcast", name: "All-Staff Broadcast" }]);
        }
        return jsonResponse([]);
      }
      if (s.includes("/rest/v1/radio_channel_members?")) {
        if (memberRole === null) return jsonResponse([]);
        return jsonResponse([{ member_role: memberRole }]);
      }
      if (s.includes("/rest/v1/radio_upload_intents")) {
        // Simulate 20261227100500 not yet applied (PGRST205)
        return jsonResponse({ code: "PGRST205", message: "Could not find the table 'public.radio_upload_intents' in the schema cache" }, 404);
      }
      return jsonResponse([], 200);
    };

    return withMockFetch(mockSupaFetch, async () => {
      const res = makeRes();
      await handleRadioRequest(
        makeReq({ method, url, token: validJwt, headers: { "x-schoolflow-school-id": user.schoolId }, body }),
        res
      );
      return res.out;
    });
  };

  // Transient 503 on bootstrap MUST return 503 (never silently wipe Postgres channels into fallback mode!)
  const boot503 = await callPartialMigrationRadio(USERS.adminA, { method: "GET", url: "/api/radio?view=bootstrap", simulateBootstrap503: true });
  assert.equal(boot503.statusCode, 503, "Transient Supabase 503 on bootstrap must NOT silently fall through to fallback");

  // Partial migration (radio_channels exists, radio_upload_intents 404): authorized speaker succeeds!
  const partialSpeakerOk = await callPartialMigrationRadio(USERS.teacherA, {
    body: { action: "create_upload_intent", channelId: pgGroupId, mimeType: "audio/webm", fileSizeBytes: 4096, durationMs: 1500 },
    memberRole: "speaker",
  });
  assert.equal(partialSpeakerOk.statusCode, 200, "Partial migration speaker MUST succeed without falling into empty fallback 403");

  // Partial migration: listener is STILL denied with 403!
  const partialListenerDenied = await callPartialMigrationRadio(USERS.teacherA, {
    body: { action: "create_upload_intent", channelId: pgGroupId, mimeType: "audio/webm", fileSizeBytes: 4096, durationMs: 1500 },
    memberRole: "listener",
  });
  assert.equal(partialListenerDenied.statusCode, 403, "Listener MUST be blocked in partial migration mode");
  assert.equal(partialListenerDenied.json.code, "CHANNEL_TRANSMIT_DENIED");

  // Partial migration: non-member is STILL denied with 403!
  const partialNonMemberDenied = await callPartialMigrationRadio(USERS.bursarA, {
    body: { action: "create_upload_intent", channelId: pgGroupId, mimeType: "audio/webm", fileSizeBytes: 4096, durationMs: 1500 },
    memberRole: null,
  });
  assert.equal(partialNonMemberDenied.statusCode, 403, "Non-member MUST be blocked in partial migration mode");

  // Partial migration: teacher on Broadcast is STILL denied with 403!
  const partialTeacherBcDenied = await callPartialMigrationRadio(USERS.teacherA, {
    body: { action: "create_upload_intent", channelId: pgBroadcastId, mimeType: "audio/webm", fileSizeBytes: 4096, durationMs: 1500 },
    memberRole: "listener",
  });
  assert.equal(partialTeacherBcDenied.statusCode, 403);
  assert.equal(partialTeacherBcDenied.json.code, "BROADCAST_LEADERSHIP_ONLY");

  // --- ENGINE-LEVEL END-TO-END TESTS: Scenarios 5, 6, 7, 8, 9 (realtime), 10 (early cancel race), 12 (repeated PTT) ---
  __resetFallbackRadioForTests();

  const topicSubscribers = new Map();
  let realtimeAuthTokensSet = [];
  let authStateCallback = null;
  let refreshCalls = 0;
  let shouldFailRefresh = false;
  let activeToken = validJwt;

  function createEngineRealtimeDb(userId) {
    return {
      auth: {
        refreshSession: async () => {
          refreshCalls += 1;
          if (shouldFailRefresh) {
            return { data: { session: null }, error: new Error("Refresh token expired") };
          }
          activeToken = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600, userId);
          return { data: { session: { access_token: activeToken } }, error: null };
        },
        getSession: async () => ({ data: { session: { access_token: activeToken } }, error: null }),
        onAuthStateChange: (cb) => {
          authStateCallback = cb;
          return { data: { subscription: { unsubscribe: () => { authStateCallback = null; } } } };
        },
      },
      realtime: {
        setAuth: (tok) => {
          realtimeAuthTokensSet.push(tok);
        },
      },
      channel(topic) {
        const sub = { topic, userId, broadcastHandlers: new Map(), pgHandlers: [], presenceHandlers: [] };
        const ch = {
          __sub: sub,
          on(kind, filter, cb) {
            if (kind === "broadcast") sub.broadcastHandlers.set(filter.event, cb);
            if (kind === "postgres_changes") sub.pgHandlers.push({ filter, cb });
            if (kind === "presence") sub.presenceHandlers.push(cb);
            return ch;
          },
          subscribe(cb) {
            if (!topicSubscribers.has(topic)) topicSubscribers.set(topic, new Set());
            topicSubscribers.get(topic).add(sub);
            cb?.("SUBSCRIBED");
            return ch;
          },
          async track() { return "ok"; },
          presenceState() { return {}; },
          async send(msg) {
            const set = topicSubscribers.get(topic) || new Set();
            for (const peer of set) {
              if (peer.userId === userId) continue;
              const fn = peer.broadcastHandlers.get(msg.event);
              if (fn) fn({ payload: msg.payload });
            }
            return "ok";
          },
        };
        return ch;
      },
      removeChannel(ch) {
        const set = topicSubscribers.get(ch?.__sub?.topic);
        if (set) set.delete(ch.__sub);
      },
    };
  }

  const allEngineTracks = [];
  let delayNextMicMs = 0;

  class MockPC {
    constructor() {
      this.connectionState = "new";
      this.iceConnectionState = "new";
    }
    addTrack() {}
    async createOffer() { return { type: "offer", sdp: "v=0" }; }
    async createAnswer() { return { type: "answer", sdp: "v=0" }; }
    async setLocalDescription() {}
    async setRemoteDescription() {
      this.connectionState = "connected";
      this.iceConnectionState = "connected";
      this.onconnectionstatechange?.();
    }
    async addIceCandidate() {}
    close() { this.connectionState = "closed"; }
  }

  class MockMR {
    constructor(_stream, opts) {
      this.mimeType = opts?.mimeType || "audio/webm";
      this.state = "inactive";
    }
    start() { this.state = "recording"; }
    stop() {
      this.state = "inactive";
      const blob = new Blob([new Uint8Array([1, 2, 3, 4, 5, 6])], { type: this.mimeType });
      this.ondataavailable?.({ data: blob });
      this.onstop?.();
    }
  }

  const apiErrors = [];
  let forceNextServer401 = false;
  let bootstrapCount = 0;

  const engineApiFetch = async (url, { method = "GET", headers = {}, body } = {}) => {
    if (String(url).includes("view=bootstrap") || (method === "GET" && !String(url).includes("view="))) bootstrapCount += 1;
    const authHeader = headers.Authorization || headers.authorization || "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "");

    if (forceNextServer401) {
      forceNextServer401 = false;
      return new Response(JSON.stringify({ code: "SESSION_EXPIRED", error: "Session expired" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    }

    const parsedBody = typeof body === "string" ? JSON.parse(body) : body;
    const out = await callRadioFallback(USERS.adminA, { method, url, body: parsedBody, token: bearer || validJwt });
    return new Response(JSON.stringify(out.json || {}), {
      status: out.statusCode || 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  const engine = createRadioEngine({
    db: createEngineRealtimeDb(USERS.adminA.id),
    getSchoolId: () => SCHOOL_A,
    getUserId: () => USERS.adminA.id,
    getAccessToken: async () => activeToken,
    apiFetch: engineApiFetch,
    rtcpcFactory: () => new MockPC(),
    getUserMediaFn: async () => {
      if (delayNextMicMs > 0) {
        const d = delayNextMicMs;
        delayNextMicMs = 0;
        await new Promise((r) => setTimeout(r, d));
      }
      const track = {
        kind: "audio",
        readyState: "live",
        stopped: false,
        stop() { this.readyState = "ended"; this.stopped = true; },
      };
      allEngineTracks.push(track);
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    },
    mediaRecorderFactory: (s, o) => new MockMR(s, o),
    onError: (msg) => apiErrors.push(msg),
  });

  try {
    await engine.start();
    const priv1 = (await engine.openPrivateChannel(USERS.teacherA.id)).channelId;
    const priv2 = (await engine.openPrivateChannel(USERS.securityA.id)).channelId;
    const bcChan = engine.getSnapshot().channels.find((c) => c.channel_type === "broadcast")?.id;
    assert.ok(priv1 && priv2 && bcChan);

    // Scenario 5: Switching between channels clears per-channel ICE fallback & does NOT leak isEmergency
    await engine.selectChannel(priv1);
    engine.__testForceChannelIceFallback(priv1, 60_000);
    assert.equal(engine.getSnapshot().webrtcFallbackActive, true);
    const txFallback = await engine.startTransmission(priv1);
    assert.equal(txFallback.ok, true);
    assert.equal(txFallback.transportMode, "ptt_burst");
    // Simulate cold start right before PTT release (calls create_upload_intent!)
    __resetFallbackRadioForTests();
    await engine.stopTransmission();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(apiErrors.length, 0, `No permission error should occur after cold start + ICE fallback: ${apiErrors.join("; ")}`);

    // Switch to priv2 -> per-channel ICE fallback is NOT latched onto priv2!
    await engine.selectChannel(priv2);
    assert.equal(engine.getSnapshot().webrtcFallbackActive, false, "ICE fallback must NOT globally latch onto other channels");
    const txPriv2 = await engine.startTransmission(priv2, { isEmergency: true });
    assert.equal(txPriv2.ok, true);
    assert.equal(txPriv2.transportMode, "webrtc", "Switching channels must restore live WebRTC transport");
    await engine.stopTransmission();

    // Scenario 6: Leave channel and rejoin cleanly
    await engine.leaveChannel();
    assert.equal(engine.getSnapshot().activeChannelId, "");
    await engine.selectChannel(priv1);
    assert.equal(engine.getSnapshot().activeChannelId, priv1);
    assert.equal(engine.getSnapshot().webrtcFallbackActive, false, "Rejoining channel must clear stale ICE fallback");
    const txAfterRejoin = await engine.startTransmission(priv1);
    assert.equal(txAfterRejoin.ok, true);
    await engine.stopTransmission();

    // Scenario 7: Session expires (expired JWT + HTTP 401) -> auto-refreshes, syncs Realtime auth, and succeeds!
    activeToken = expiredJwt;
    forceNextServer401 = true;
    const prevRefreshCalls = refreshCalls;
    const txAfterRefresh = await engine.startTransmission(priv1);
    assert.equal(txAfterRefresh.ok, true, "Expired JWT must auto-refresh and succeed without permission-denied error");
    assert.ok(refreshCalls > prevRefreshCalls, "Engine must call auth.refreshSession()");
    assert.ok(realtimeAuthTokensSet.length > 0, "Engine must sync refreshed JWT to Realtime via setAuth()");
    await engine.stopTransmission();

    // Auth state change TOKEN_REFRESHED syncs Realtime auth
    const prevSetAuthCount = realtimeAuthTokensSet.length;
    authStateCallback?.("TOKEN_REFRESHED", { access_token: makeJwtWithExp(Math.floor(Date.now() / 1000) + 7200) });
    assert.ok(realtimeAuthTokensSet.length > prevSetAuthCount, "TOKEN_REFRESHED event must update Realtime auth");

    // Scenario 8: Network disconnects and reconnects cleanly
    const txBeforeOffline = await engine.startTransmission(priv2);
    assert.equal(txBeforeOffline.ok, true);
    assert.equal(engine.getSnapshot().transmitting, true);
    await engine.__testHandleOffline();
    assert.equal(engine.getSnapshot().transmitting, false, "Offline must immediately stop active transmission");
    assert.equal(engine.getSnapshot().connectionState, "offline");
    const prevBoot = bootstrapCount;
    await engine.__testHandleOnline();
    assert.notEqual(engine.getSnapshot().connectionState, "offline");
    assert.ok(bootstrapCount > prevBoot, "Online reconnect must refresh Radio bootstrap");
    const txAfterOnline = await engine.startTransmission(priv2);
    assert.equal(txAfterOnline.ok, true, "Transmission must succeed after network reconnect");
    await engine.stopTransmission();

    // Scenario 9 (Realtime membership listener): radio_channel_members postgres_changes refreshes bootstrap
    const schoolTopic = `radio-school:${SCHOOL_A}:presence`;
    const subs = Array.from(topicSubscribers.get(schoolTopic) || []);
    const memberChangeHandler = subs[0]?.pgHandlers?.find((h) => h.filter?.table === "radio_channel_members");
    assert.ok(memberChangeHandler, "Engine must subscribe to radio_channel_members postgres_changes");
    const beforePgBoot = bootstrapCount;
    memberChangeHandler.cb({ eventType: "INSERT" });
    await new Promise((r) => setTimeout(r, 320));
    assert.ok(bootstrapCount > beforePgBoot, "Membership change event must trigger bootstrap refresh");

    // Scenario 10 (Early PTT release race condition): releasing before getUserMedia resolves stops mic & releases floor
    delayNextMicMs = 45;
    const pendingTxPromise = engine.startTransmission(priv1);
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(engine.getSnapshot().txStartPending, true, "txStartPending must be true while mic startup is in-flight");
    await engine.stopTransmission();
    const cancelledRes = await pendingTxPromise;
    assert.equal(cancelledRes.ok, false);
    assert.equal(cancelledRes.cancelled, true, "Early PTT release must cleanly cancel in-flight transmission");
    assert.equal(engine.getSnapshot().transmitting, false);
    assert.equal(engine.getSnapshot().hasLiveMicStream, false);

    // Scenario 12: Repeated PTT sessions (6 consecutive start/stop cycles without page refresh)
    assert.ok(apiErrors.some((e) => /connection dropped/i.test(e)), "Scenario 8 offline drop should notify user cleanly");
    apiErrors.length = 0;
    for (let i = 0; i < 6; i += 1) {
      const targetId = i % 2 === 0 ? priv1 : bcChan;
      await engine.selectChannel(targetId);
      if (i >= 3) __resetFallbackRadioForTests(); // Cold-start during repeated bursts!
      const resTx = await engine.startTransmission(targetId);
      assert.equal(resTx.ok, true, `Repeated PTT cycle #${i + 1} must succeed`);
      await engine.stopTransmission();
      await new Promise((r) => setTimeout(r, 15));
    }
    assert.equal(apiErrors.length, 0, `Zero errors expected across 6 repeated PTT sessions: ${apiErrors.join("; ")}`);
    assert.ok(allEngineTracks.length > 0 && allEngineTracks.every((t) => t.stopped), "Every microphone track must be stopped after PTT release");

    // Unrecoverable session expiry surfaces SESSION_EXPIRED (NOT permission denied!)
    shouldFailRefresh = true;
    activeToken = expiredJwt;
    forceNextServer401 = true;
    const expiredTx = await engine.startTransmission(priv1);
    assert.equal(expiredTx.ok, false);
    assert.match(String(expiredTx.error || ""), /session expired|sign in/i, "Unrecoverable expiry must clearly state session expired, not permission denied");
  } finally {
    await engine.stop();
  }

  // --- SQL HARDENING MIGRATION CONTRACT VERIFICATION ---
  const hardeningSqlPath = path.resolve(process.cwd(), "supabase/migrations/20261231100000_schoolflow_radio_auth_and_rls_hardening.sql");
  assert.ok(fs.existsSync(hardeningSqlPath), "Staging Radio hardening migration must exist");
  const sql = fs.readFileSync(hardeningSqlPath, "utf8");
  assert.match(sql, /pg_catalog\.regexp_replace\(pg_catalog\.lower\(pg_catalog\.btrim\(sm\.role_key\)\), '\[\\s-\]\+', '_', 'g'\)/, "Role lookup must normalize hyphens/spaces");
  assert.match(sql, /ORDER BY sm\.created_at ASC/, "Role lookup must be deterministic");
  assert.match(sql, /created_by = \(SELECT auth\.uid\(\)\)/, "radio_channels_select_authorized must allow creator INSERT RETURNING");
  assert.match(sql, /trg_radio_channel_members_guard_role_update/, "Must guard against non-leadership member_role self-escalation");
  assert.match(sql, /c\.school_id = radio_upload_intents\.school_id/, "radio_upload_intents insert policy must bind school_id to channel");
  assert.match(sql, /c\.school_id = radio_voice_messages\.school_id/, "radio_voice_messages insert policy must bind school_id to channel");
  assert.match(sql, /WHEN public\.radio_channel_members\.member_role = 'listener' THEN 'member'/, "ensure_private_channel must restore member talk permission on conflict");
  assert.match(sql, /SECURITY INVOKER/, "Member role guard trigger must use least-privilege SECURITY INVOKER");
  assert.match(sql, /pg_catalog\.current_user IN \('postgres', 'supabase_admin', 'service_role'\)/, "Guard trigger must allow vetted SECURITY DEFINER RPC syncs while blocking authenticated self-escalation");
  assert.match(sql, /WHERE p\.id = p_target_user_id\s+AND p\.school_id = p_school_id/, "Private channel target profile lookup must be tenant-bound to p_school_id");
});

test("85. SchoolFlow Radio Teacher Communication, Admin-to-Parent Broadcast, Immediate Parent Revocation & Multi-School Isolation", async () => {
  __resetFallbackRadioForTests();

  const SCHOOL_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
  const SCHOOL_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2";
  const SCHOOL_NAMES = {
    [SCHOOL_A]: "Greenfield Academy",
    [SCHOOL_B]: "Lakeside College",
  };

  const USERS = {
    adminA: { id: "10000000-0000-4000-8000-000000000101", schoolId: SCHOOL_A, role: "admin", portal: "staff", fullName: "Principal Ada" },
    headA: { id: "10000000-0000-4000-8000-000000000102", schoolId: SCHOOL_A, role: "head_teacher", portal: "staff", fullName: "Head Teacher Musa" },
    teacherA1: { id: "10000000-0000-4000-8000-000000000103", schoolId: SCHOOL_A, role: "teacher", portal: "staff", fullName: "Mr. Chidi" },
    teacherA2: { id: "10000000-0000-4000-8000-000000000104", schoolId: SCHOOL_A, role: "teacher", portal: "staff", fullName: "Mrs. Ngozi" },
    teacherA3: { id: "10000000-0000-4000-8000-000000000105", schoolId: SCHOOL_A, role: "teacher", portal: "staff", fullName: "Mr. Tunde" },
    securityA: { id: "10000000-0000-4000-8000-000000000106", schoolId: SCHOOL_A, role: "security", portal: "staff", fullName: "Officer Dan" },
    parentA1: { id: "10000000-0000-4000-8000-000000000107", schoolId: SCHOOL_A, role: "parent", portal: "parent", fullName: "Mrs. Amaka Parent", studentId: "30000000-0000-4000-8000-000000000101" },
    parentA2: { id: "10000000-0000-4000-8000-000000000108", schoolId: SCHOOL_A, role: "parent", portal: "parent", fullName: "Mr. Emeka Parent", studentId: "30000000-0000-4000-8000-000000000102" },
    studentA: { id: "10000000-0000-4000-8000-000000000109", schoolId: SCHOOL_A, role: "student", portal: "student", fullName: "Student Kemi" },

    adminB: { id: "20000000-0000-4000-8000-000000000201", schoolId: SCHOOL_B, role: "admin", portal: "staff", fullName: "Principal Bola" },
    teacherB1: { id: "20000000-0000-4000-8000-000000000202", schoolId: SCHOOL_B, role: "teacher", portal: "staff", fullName: "Mr. Yusuf" },
    parentB1: { id: "20000000-0000-4000-8000-000000000203", schoolId: SCHOOL_B, role: "parent", portal: "parent", fullName: "Mrs. Zainab Parent", studentId: "30000000-0000-4000-8000-000000000201" },
  };

  // Dynamic parent state so Scenario 9 can revoke parents mid-session via membership, guardian link, or student active status
  const parentState = {
    [USERS.parentA1.id]: { membershipStatus: "active", guardianLinked: true, studentActive: true },
    [USERS.parentA2.id]: { membershipStatus: "active", guardianLinked: true, studentActive: true },
    [USERS.parentB1.id]: { membershipStatus: "active", guardianLinked: true, studentActive: true },
  };

  const makeJwt = (sub) => {
    const h = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const p = Buffer.from(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
    return `${h}.${p}.sig`;
  };

  function makeFetchForUser(u) {
    return async (url) => {
      const s = String(url);
      if (s.includes("/auth/v1/user")) {
        return jsonResponse({ id: u.id, email: `${u.role}@school.test`, user_metadata: { full_name: u.fullName } });
      }
      if (s.includes("/rest/v1/schools?")) {
        const match = s.match(/id=eq\.([0-9a-f-]+)/i);
        const sid = match ? match[1] : u.schoolId;
        return jsonResponse([{ id: sid, name: SCHOOL_NAMES[sid] || "School" }]);
      }
      if (s.includes("/rest/v1/profiles?")) {
        if (s.includes("school_id=eq.")) {
          const match = s.match(/school_id=eq\.([0-9a-f-]+)/i);
          const sid = match ? match[1] : u.schoolId;
          return jsonResponse(
            Object.values(USERS)
              .filter((x) => x.portal === "staff" && x.schoolId === sid)
              .map((x) => ({ id: x.id, school_id: x.schoolId, role: x.role, full_name: x.fullName }))
          );
        }
        return jsonResponse(u.portal === "staff" ? [{ id: u.id, school_id: u.schoolId, role: u.role, full_name: u.fullName }] : []);
      }
      if (s.includes("/rest/v1/school_memberships?")) {
        if (s.includes("role_key=eq.parent") && u.portal === "parent") {
          const st = parentState[u.id];
          return jsonResponse(st ? [{ school_id: u.schoolId, user_id: u.id, role_key: "parent", status: st.membershipStatus }] : []);
        }
        if (s.includes("school_id=eq.") && !s.includes("user_id=eq.")) {
          const match = s.match(/school_id=eq\.([0-9a-f-]+)/i);
          const sid = match ? match[1] : u.schoolId;
          return jsonResponse(
            Object.values(USERS)
              .filter((x) => x.portal === "staff" && x.schoolId === sid)
              .map((x) => ({ user_id: x.id, school_id: x.schoolId, role_key: x.role, status: "active" }))
          );
        }
        if (u.portal === "staff") {
          return jsonResponse([{ school_id: u.schoolId, user_id: u.id, role_key: u.role, status: "active" }]);
        }
        if (u.portal === "parent") {
          const st = parentState[u.id];
          return jsonResponse(st ? [{ school_id: u.schoolId, user_id: u.id, role_key: "parent", status: st.membershipStatus }] : []);
        }
        return jsonResponse([]);
      }
      if (s.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
        if (u.portal === "staff") return jsonResponse([{ school_id: u.schoolId, school_role: u.role }]);
        return jsonResponse([]);
      }
      if (s.includes("/rest/v1/rpc/schoolflow_my_school_id")) return jsonResponse(u.schoolId);
      if (s.includes("/rest/v1/rpc/schoolflow_my_role")) return jsonResponse(u.role);
      if (s.includes("/rest/v1/student_guardians?")) {
        if (u.portal === "parent") {
          const st = parentState[u.id];
          return jsonResponse(st?.guardianLinked ? [{ school_id: u.schoolId, student_id: u.studentId }] : []);
        }
        return jsonResponse([]);
      }
      if (s.includes("/rest/v1/students?")) {
        if (u.portal === "parent") {
          const st = parentState[u.id];
          return jsonResponse([{ id: u.studentId, school_id: u.schoolId, active: Boolean(st?.studentActive) }]);
        }
        return jsonResponse([]);
      }
      if (s.includes("/rest/v1/student_accounts?")) {
        return jsonResponse(u.portal === "student" ? [{ school_id: u.schoolId, student_id: "40000000-0000-4000-8000-000000000101" }] : []);
      }
      return jsonResponse({ code: "PGRST205", message: "Could not find the table in schema cache" }, 404);
    };
  }

  async function callRadio(u, { method = "GET", url = "/api/radio?view=bootstrap", body, schoolHeader } = {}) {
    return withMockFetch(makeFetchForUser(u), async () => {
      const res = makeRes();
      await handleRadioRequest(
        makeReq({
          method,
          url,
          token: makeJwt(u.id),
          headers: { "x-schoolflow-school-id": schoolHeader || u.schoolId },
          body,
        }),
        res
      );
      return res.out;
    });
  }

  // Pure helper contract assertions
  assert.equal(canAccessTeachersChannel("teacher"), true);
  assert.equal(canTransmitTeachersChannel("teacher"), true);
  assert.equal(canAccessTeachersChannel("admin"), false);
  assert.equal(canAccessTeachersChannel("head_teacher"), false);
  assert.equal(canAccessTeachersChannel("parent"), false);
  assert.equal(canAccessParentsBroadcast("admin"), true);
  assert.equal(canTransmitParentsBroadcast("admin"), true);
  assert.equal(canAccessParentsBroadcast("parent"), true);
  assert.equal(canTransmitParentsBroadcast("parent"), false);
  assert.equal(canAccessParentsBroadcast("teacher"), false);
  assert.equal(canTransmitParentsBroadcast("teacher"), false);
  assert.equal(canAccessParentsBroadcast("head_teacher"), false);
  assert.equal(selectRecommendedRadioTransport({ channelType: "broadcast", channelCategory: "parents_broadcast", participantCount: 1 }), "ptt_burst");

  // --- SCENARIO 1: Teachers communicating privately 1:1 ---
  const privOpen = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "open_private", targetUserId: USERS.teacherA2.id },
  });
  assert.equal(privOpen.statusCode, 200);
  const teacherPrivId = privOpen.json.channel.id;
  assert.equal(privOpen.json.channel.channel_type, "private");
  assert.equal(privOpen.json.channel.can_transmit, true);

  const privFloor = await callRadio(USERS.teacherA1, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: teacherPrivId } });
  assert.equal(privFloor.statusCode, 200);
  const privIntent = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: teacherPrivId, mimeType: "audio/webm", fileSizeBytes: 3200, durationMs: 2100 },
  });
  assert.equal(privIntent.statusCode, 200);
  const privFinal = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "finalize_voice_message", channelId: teacherPrivId, intentId: privIntent.json.intent.id, durationMs: 2100, mimeType: "audio/webm", fileSizeBytes: 3200 },
  });
  assert.equal(privFinal.statusCode, 201);
  await callRadio(USERS.teacherA1, { method: "POST", url: "/api/radio", body: { action: "release_floor", channelId: teacherPrivId } });

  // Teacher 2 reads & plays Teacher 1's 1:1 voice message
  const privMsgsT2 = await callRadio(USERS.teacherA2, { method: "GET", url: `/api/radio?view=messages&channelId=${teacherPrivId}` });
  assert.equal(privMsgsT2.statusCode, 200);
  assert.equal(privMsgsT2.json.messages.length, 1);
  assert.equal(privMsgsT2.json.messages[0].sender_name, "Mr. Chidi");

  // Teacher 3 (not in the 1:1) is blocked
  const privMsgsT3 = await callRadio(USERS.teacherA3, { method: "GET", url: `/api/radio?view=messages&channelId=${teacherPrivId}` });
  assert.equal(privMsgsT3.statusCode, 403);

  // --- SCENARIO 2: Teachers communicating in authorised teacher group channels ---
  const tGroupCreate = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_group", name: "JSS Science Teachers", channelCategory: "colleague", memberUserIds: [USERS.teacherA2.id] },
  });
  assert.equal(tGroupCreate.statusCode, 201);
  const tGroupId = tGroupCreate.json.channel.id;
  assert.equal(tGroupCreate.json.channel.channel_category, "colleague");

  // Teacher 2 participates and transmits in the authorized teacher group
  const t2GrpFloor = await callRadio(USERS.teacherA2, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: tGroupId } });
  assert.equal(t2GrpFloor.statusCode, 200);
  const t2GrpIntent = await callRadio(USERS.teacherA2, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: tGroupId, mimeType: "audio/webm", fileSizeBytes: 2800, durationMs: 1800 },
  });
  assert.equal(t2GrpIntent.statusCode, 200);
  await callRadio(USERS.teacherA2, { method: "POST", url: "/api/radio", body: { action: "release_floor", channelId: tGroupId } });

  // Non-member Teacher 3 cannot access or transmit in the group
  const t3GrpBlocked = await callRadio(USERS.teacherA3, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: tGroupId } });
  assert.equal(t3GrpBlocked.statusCode, 403);

  // Teacher CANNOT create department, broadcast, or parents_broadcast channels (no privilege escalation)
  for (const forbiddenCat of ["department", "broadcast", "parents_broadcast", "teachers"]) {
    const forbiddenGroup = await callRadio(USERS.teacherA1, {
      method: "POST",
      url: "/api/radio",
      body: { action: "create_group", name: `Escalated ${forbiddenCat}`, channelCategory: forbiddenCat, memberUserIds: [USERS.teacherA2.id] },
    });
    assert.equal(forbiddenGroup.statusCode, 403, `Teacher must not create ${forbiddenCat} group`);
  }

  // --- SCENARIO 3: Teacher-only channel (teachers-only) ---
  const bootT1 = await callRadio(USERS.teacherA1);
  assert.equal(bootT1.statusCode, 200);
  const teachersOnlyChanA = bootT1.json.channels.find((c) => c.channel_category === "teachers");
  assert.ok(teachersOnlyChanA, "Teacher bootstrap must include dedicated Teachers Channel");
  assert.equal(teachersOnlyChanA.id, getDeterministicTeachersChannelId(SCHOOL_A));
  assert.equal(teachersOnlyChanA.slug, "teachers-only");
  assert.equal(teachersOnlyChanA.can_transmit, true);
  assert.equal(bootT1.json.channels.some((c) => c.channel_category === "parents_broadcast"), false, "Teacher must NOT see Parents Broadcast channel");
  const staffBroadcastA = bootT1.json.channels.find((c) => c.channel_category === "broadcast");
  assert.equal(staffBroadcastA?.can_transmit, false, "Teacher must remain receive-only on School-Wide Broadcast");

  // Teacher 1 & Teacher 2 communicate on Teachers Channel
  const tcFloor = await callRadio(USERS.teacherA1, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: teachersOnlyChanA.id } });
  assert.equal(tcFloor.statusCode, 200);
  const tcIntent = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: teachersOnlyChanA.id, mimeType: "audio/webm", fileSizeBytes: 2500, durationMs: 1600 },
  });
  assert.equal(tcIntent.statusCode, 200);
  const tcFinal = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "finalize_voice_message", channelId: teachersOnlyChanA.id, intentId: tcIntent.json.intent.id, durationMs: 1600, mimeType: "audio/webm", fileSizeBytes: 2500 },
  });
  assert.equal(tcFinal.statusCode, 201);
  await callRadio(USERS.teacherA1, { method: "POST", url: "/api/radio", body: { action: "release_floor", channelId: teachersOnlyChanA.id } });

  const tcMsgsT2 = await callRadio(USERS.teacherA2, { method: "GET", url: `/api/radio?view=messages&channelId=${teachersOnlyChanA.id}` });
  assert.equal(tcMsgsT2.statusCode, 200);
  assert.equal(tcMsgsT2.json.messages.length, 1);

  // Admin, Head Teacher, Security, Parent, Student, and School B Teacher are ALL blocked from School A Teachers Channel!
  const bootAdminA = await callRadio(USERS.adminA);
  assert.equal(bootAdminA.json.channels.some((c) => c.channel_category === "teachers"), false, "Admin must not see teacher-only channel");
  for (const deniedUser of [USERS.adminA, USERS.headA, USERS.securityA, USERS.parentA1, USERS.studentA, USERS.teacherB1]) {
    const rMsg = await callRadio(deniedUser, { method: "GET", url: `/api/radio?view=messages&channelId=${teachersOnlyChanA.id}` });
    assert.equal(rMsg.statusCode, 403, `${deniedUser.role} (${deniedUser.schoolId}) must be blocked from reading Teachers Channel`);
    const rFloor = await callRadio(deniedUser, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: teachersOnlyChanA.id } });
    assert.equal(rFloor.statusCode, 403, `${deniedUser.role} (${deniedUser.schoolId}) must be blocked from transmitting on Teachers Channel`);
  }

  // --- SCENARIO 4: Administrator broadcasting to all parents in own school ---
  const parentsBcA = bootAdminA.json.channels.find((c) => c.channel_category === "parents_broadcast");
  assert.ok(parentsBcA, "Admin bootstrap must include Parents Broadcast channel");
  assert.equal(parentsBcA.id, getDeterministicParentsBroadcastChannelId(SCHOOL_A));
  assert.equal(parentsBcA.slug, "parents-broadcast");
  assert.equal(parentsBcA.can_transmit, true);
  assert.equal(parentsBcA.school_name, "Greenfield Academy");

  // Head Teacher (non-admin leadership) must NOT have Parents Broadcast access
  const bootHeadA = await callRadio(USERS.headA);
  assert.equal(bootHeadA.json.channels.some((c) => c.channel_category === "parents_broadcast"), false);
  const headParentsFloor = await callRadio(USERS.headA, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: parentsBcA.id } });
  assert.equal(headParentsFloor.statusCode, 403);
  assert.equal(headParentsFloor.json.code, "PARENT_BROADCAST_ADMIN_ONLY");

  // Admin acquires floor, creates upload intent, and finalizes broadcast to School A parents
  const pbcFloor = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: parentsBcA.id, transportMode: "webrtc" },
  });
  assert.equal(pbcFloor.statusCode, 200);
  assert.equal(pbcFloor.json.lock.transport_mode, "ptt_burst", "Parents Broadcast must enforce ptt_burst transport");

  const pbcIntent = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: parentsBcA.id, mimeType: "audio/webm", fileSizeBytes: 6400, durationMs: 4200 },
  });
  assert.equal(pbcIntent.statusCode, 200);

  const pbcFinal = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "finalize_voice_message", channelId: parentsBcA.id, intentId: pbcIntent.json.intent.id, durationMs: 4200, mimeType: "audio/webm", fileSizeBytes: 6400 },
  });
  assert.equal(pbcFinal.statusCode, 201);
  assert.equal(pbcFinal.json.message.sender_name, "Principal Ada");
  assert.equal(pbcFinal.json.message.sender_role, "admin");
  assert.equal(pbcFinal.json.message.sender_role_label, "Administrator");
  assert.equal(pbcFinal.json.message.school_name, "Greenfield Academy");
  const broadcastMsgAId = pbcFinal.json.message.id;
  await callRadio(USERS.adminA, { method: "POST", url: "/api/radio", body: { action: "release_floor", channelId: parentsBcA.id } });

  // --- SCENARIO 5: Parents receiving broadcasts from their own school with clear sender & school identity ---
  for (const parentUser of [USERS.parentA1, USERS.parentA2]) {
    const pBoot = await callRadio(parentUser);
    assert.equal(pBoot.statusCode, 200);
    assert.equal(pBoot.json.me.role, "parent");
    assert.equal(pBoot.json.me.receiveOnly, true);
    assert.equal(pBoot.json.school.id, SCHOOL_A);
    assert.equal(pBoot.json.school.name, "Greenfield Academy");
    assert.equal(pBoot.json.staff.length, 0, "Parents must NEVER receive staff directory");
    assert.equal(pBoot.json.channels.length, 1, "Parents must ONLY see Parents Broadcast channel");
    assert.equal(pBoot.json.channels[0].id, parentsBcA.id);
    assert.equal(pBoot.json.channels[0].can_transmit, false);

    const pMsgs = await callRadio(parentUser, { method: "GET", url: `/api/radio?view=messages&channelId=${parentsBcA.id}` });
    assert.equal(pMsgs.statusCode, 200);
    assert.equal(pMsgs.json.schoolName, "Greenfield Academy");
    assert.equal(pMsgs.json.messages.length, 1);
    assert.equal(pMsgs.json.messages[0].id, broadcastMsgAId);
    assert.equal(pMsgs.json.messages[0].sender_name, "Principal Ada");
    assert.equal(pMsgs.json.messages[0].sender_role, "admin");
    assert.equal(pMsgs.json.messages[0].sender_role_label, "Administrator");
    assert.equal(pMsgs.json.messages[0].school_name, "Greenfield Academy");

    const pPlay = await callRadio(parentUser, { method: "POST", url: "/api/radio", body: { action: "playback_url", messageId: broadcastMsgAId } });
    assert.equal(pPlay.statusCode, 200);
    assert.equal(pPlay.json.senderName, "Principal Ada");
    assert.equal(pPlay.json.schoolName, "Greenfield Academy");

    const pRead = await callRadio(parentUser, { method: "POST", url: "/api/radio", body: { action: "mark_listened", channelId: parentsBcA.id, messageId: broadcastMsgAId } });
    assert.equal(pRead.statusCode, 200);
  }

  // --- SCENARIO 6: Parents blocked from another school's broadcasts ---
  const pBReadSchoolA = await callRadio(USERS.parentB1, { method: "GET", url: `/api/radio?view=messages&channelId=${parentsBcA.id}` });
  assert.equal(pBReadSchoolA.statusCode, 403, "School B parent must be blocked from School A parent broadcasts");
  const pBPlaySchoolA = await callRadio(USERS.parentB1, { method: "POST", url: "/api/radio", body: { action: "playback_url", messageId: broadcastMsgAId } });
  assert.equal(pBPlaySchoolA.statusCode, 403, "School B parent must be blocked from playing School A broadcast audio");
  const pBMarkSchoolA = await callRadio(USERS.parentB1, { method: "POST", url: "/api/radio", body: { action: "mark_listened", channelId: parentsBcA.id, messageId: broadcastMsgAId } });
  assert.equal(pBMarkSchoolA.statusCode, 403, "School B parent must be blocked from marking School A broadcast listened");
  // Even if School B parent spoofs X-SchoolFlow-School-Id header to SCHOOL_A
  const pBSpoofHeader = await callRadio(USERS.parentB1, { method: "GET", url: `/api/radio?view=messages&channelId=${parentsBcA.id}`, schoolHeader: SCHOOL_A });
  assert.equal(pBSpoofHeader.statusCode, 403, "Spoofed school header must NOT grant School B parent access to School A");

  // --- SCENARIO 7: Parent transmission & write actions denied ---
  const forbiddenParentActions = [
    { action: "acquire_floor", channelId: parentsBcA.id },
    { action: "create_upload_intent", channelId: parentsBcA.id, mimeType: "audio/webm", fileSizeBytes: 2048, durationMs: 1200 },
    { action: "finalize_voice_message", channelId: parentsBcA.id, intentId: pbcIntent.json.intent.id, durationMs: 1200, mimeType: "audio/webm", fileSizeBytes: 2048 },
    { action: "open_private", targetUserId: USERS.teacherA1.id },
    { action: "create_group", name: "Parent Rogue Group", memberUserIds: [USERS.parentA2.id] },
    { action: "update_group_members", channelId: tGroupId, addUserIds: [USERS.parentA1.id] },
    { action: "set_presence", availability: "available" },
    { action: "update_settings", voiceRetentionDays: 7 },
    { action: "delete_voice_message", messageId: broadcastMsgAId },
  ];
  for (const payload of forbiddenParentActions) {
    const res = await callRadio(USERS.parentA1, { method: "POST", url: "/api/radio", body: payload });
    assert.equal(res.statusCode, 403, `Parent must get 403 for action ${payload.action}`);
    assert.equal(res.json.code, "PARENT_RECEIVE_ONLY");
  }
  // Parent also cannot read any staff channel (staff broadcast, private, group, or teachers-only)
  for (const staffChanId of [staffBroadcastA.id, teacherPrivId, tGroupId, teachersOnlyChanA.id]) {
    const res = await callRadio(USERS.parentA1, { method: "GET", url: `/api/radio?view=messages&channelId=${staffChanId}` });
    assert.equal(res.statusCode, 403, `Parent must be blocked from staff channel ${staffChanId}`);
  }

  // --- SCENARIO 8: Teacher transmission to parent channels denied (and cannot spoof admin role) ---
  for (const payload of [
    { action: "acquire_floor", channelId: parentsBcA.id, senderRole: "admin" },
    { action: "create_upload_intent", channelId: parentsBcA.id, mimeType: "audio/webm", fileSizeBytes: 2048, durationMs: 1200, senderRole: "admin" },
    { action: "finalize_voice_message", channelId: parentsBcA.id, intentId: pbcIntent.json.intent.id, durationMs: 1200, mimeType: "audio/webm", fileSizeBytes: 2048, senderRole: "admin" },
  ]) {
    const res = await callRadio(USERS.teacherA1, { method: "POST", url: "/api/radio", body: payload });
    assert.equal(res.statusCode, 403, `Teacher must be denied ${payload.action} on Parents Broadcast`);
    assert.equal(res.json.code, "PARENT_BROADCAST_ADMIN_ONLY");
  }
  const teacherReadParents = await callRadio(USERS.teacherA1, { method: "GET", url: `/api/radio?view=messages&channelId=${parentsBcA.id}` });
  assert.equal(teacherReadParents.statusCode, 403, "Teacher must not access Parents Broadcast messages");

  // --- SCENARIO 9: Removed / deactivated parents immediately lose access ---
  // 9a. Deactivated parent membership in school_memberships
  parentState[USERS.parentA1.id].membershipStatus = "inactive";
  const revokedMemBoot = await callRadio(USERS.parentA1);
  assert.equal(revokedMemBoot.statusCode, 403, "Deactivated parent membership must immediately lose Radio bootstrap access");
  assert.equal(revokedMemBoot.json.code, "PARENT_ACCESS_REVOKED");
  const revokedMemMsgs = await callRadio(USERS.parentA1, { method: "GET", url: `/api/radio?view=messages&channelId=${parentsBcA.id}` });
  assert.equal(revokedMemMsgs.statusCode, 403);
  const revokedMemPlay = await callRadio(USERS.parentA1, { method: "POST", url: "/api/radio", body: { action: "playback_url", messageId: broadcastMsgAId } });
  assert.equal(revokedMemPlay.statusCode, 403);

  // 9b. Removed student_guardians link
  parentState[USERS.parentA1.id].membershipStatus = "active";
  parentState[USERS.parentA1.id].guardianLinked = false;
  const revokedGuardBoot = await callRadio(USERS.parentA1);
  assert.equal(revokedGuardBoot.statusCode, 403, "Parent with removed guardian link must immediately lose access");

  // 9c. Deactivated linked student
  parentState[USERS.parentA2.id].studentActive = false;
  const revokedStuBoot = await callRadio(USERS.parentA2);
  assert.equal(revokedStuBoot.statusCode, 403, "Parent with no active students in school must immediately lose access");
  assert.equal(revokedStuBoot.json.code, "PARENT_ACCESS_REVOKED");

  // Restore parentA2 -> immediately regains receive-only access
  parentState[USERS.parentA2.id].studentActive = true;
  const restoredBoot = await callRadio(USERS.parentA2);
  assert.equal(restoredBoot.statusCode, 200);

  // --- SCENARIO 10: Multiple schools operating independently ---
  const bootAdminB = await callRadio(USERS.adminB);
  assert.equal(bootAdminB.statusCode, 200);
  const parentsBcB = bootAdminB.json.channels.find((c) => c.channel_category === "parents_broadcast");
  assert.ok(parentsBcB);
  assert.notEqual(parentsBcB.id, parentsBcA.id, "Parents Broadcast IDs must be strictly unique per school");
  assert.notEqual(getDeterministicTeachersChannelId(SCHOOL_A), getDeterministicTeachersChannelId(SCHOOL_B), "Teachers Channel IDs must be strictly unique per school");

  // School B Admin broadcasts to School B parents
  const pbcBFloor = await callRadio(USERS.adminB, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: parentsBcB.id } });
  assert.equal(pbcBFloor.statusCode, 200);
  const pbcBIntent = await callRadio(USERS.adminB, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_upload_intent", channelId: parentsBcB.id, mimeType: "audio/webm", fileSizeBytes: 3100, durationMs: 2000 },
  });
  assert.equal(pbcBIntent.statusCode, 200);
  const pbcBFinal = await callRadio(USERS.adminB, {
    method: "POST",
    url: "/api/radio",
    body: { action: "finalize_voice_message", channelId: parentsBcB.id, intentId: pbcBIntent.json.intent.id, durationMs: 2000, mimeType: "audio/webm", fileSizeBytes: 3100 },
  });
  assert.equal(pbcBFinal.statusCode, 201);
  assert.equal(pbcBFinal.json.message.sender_name, "Principal Bola");
  assert.equal(pbcBFinal.json.message.school_name, "Lakeside College");

  // School B parent receives ONLY Lakeside College broadcast; School A parent receives ONLY Greenfield Academy broadcast
  const pBMsgs = await callRadio(USERS.parentB1, { method: "GET", url: `/api/radio?view=messages&channelId=${parentsBcB.id}` });
  assert.equal(pBMsgs.statusCode, 200);
  assert.equal(pBMsgs.json.messages.length, 1);
  assert.equal(pBMsgs.json.messages[0].school_name, "Lakeside College");
  assert.equal(pBMsgs.json.messages[0].sender_name, "Principal Bola");

  const pA2MsgsAfterB = await callRadio(USERS.parentA2, { method: "GET", url: `/api/radio?view=messages&channelId=${parentsBcA.id}` });
  assert.equal(pA2MsgsAfterB.statusCode, 200);
  assert.equal(pA2MsgsAfterB.json.messages.length, 1);
  assert.equal(pA2MsgsAfterB.json.messages[0].school_name, "Greenfield Academy");
  assert.equal(pA2MsgsAfterB.json.messages[0].sender_name, "Principal Ada");

  // School B Admin cannot broadcast to School A parents
  const crossAdminFloor = await callRadio(USERS.adminB, { method: "POST", url: "/api/radio", body: { action: "acquire_floor", channelId: parentsBcA.id } });
  assert.equal(crossAdminFloor.statusCode, 403);

  // --- SQL MIGRATION & PARENT PORTAL UI CONTRACT VERIFICATION ---
  const teacherParentSqlPath = path.resolve(process.cwd(), "supabase/migrations/20261231120000_schoolflow_radio_teacher_and_parent_broadcast.sql");
  assert.ok(fs.existsSync(teacherParentSqlPath), "Teacher & Parent Broadcast SQL migration must exist");
  const tpSql = fs.readFileSync(teacherParentSqlPath, "utf8");
  assert.match(tpSql, /'teachers',\s*'broadcast',\s*'parents_broadcast'/, "channel_category constraint must include teachers and parents_broadcast");
  assert.match(tpSql, /FUNCTION private\.schoolflow_is_radio_admin\(/, "Must define private.schoolflow_is_radio_admin");
  assert.match(tpSql, /FUNCTION private\.schoolflow_is_radio_teacher\(/, "Must define private.schoolflow_is_radio_teacher");
  assert.match(tpSql, /FUNCTION private\.schoolflow_is_radio_parent\(/, "Must define private.schoolflow_is_radio_parent");
  assert.match(tpSql, /IF v_has_parent_membership AND NOT v_has_active_parent_membership THEN\s+RETURN false;/, "schoolflow_is_radio_parent must immediately reject inactive parent memberships");
  assert.match(tpSql, /COALESCE\(s\.active, true\) = true/, "schoolflow_is_radio_parent must require an active linked student in the same school");
  assert.match(tpSql, /RETURN v_has_active_guardian_link;/, "schoolflow_is_radio_parent must require active guardian link for immediate revocation");
  assert.match(tpSql, /FUNCTION public\.schoolflow_radio_ensure_teachers_channel\(/, "Must define teacher-only channel RPC");
  assert.match(tpSql, /FUNCTION public\.schoolflow_radio_ensure_parents_broadcast_channel\(/, "Must define parents broadcast channel RPC");
  assert.match(tpSql, /radio-parents/, "Realtime RLS must scope parent broadcast topic per school");
  assert.match(tpSql, /REVOKE ALL ON FUNCTION public\.schoolflow_radio_ensure_teachers_channel\(uuid\) FROM PUBLIC, anon/, "Must revoke PUBLIC/anon from teachers RPC");
  assert.match(tpSql, /REVOKE ALL ON FUNCTION public\.schoolflow_radio_ensure_parents_broadcast_channel\(uuid\) FROM PUBLIC, anon/, "Must revoke PUBLIC/anon from parents broadcast RPC");
  assert.ok(!/DROP TRIGGER.*trg_radio_channel_members_guard_role_update/i.test(tpSql), "Must never weaken or drop existing Radio security trigger");

  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  const parentJs = fs.readFileSync(path.resolve("src/parent.js"), "utf8");
  assert.ok(parentHtml.includes('id="parentBroadcastRadioMount"'));
  assert.ok(parentHtml.includes('id="parentRadioNavBtn"'));
  assert.ok(parentHtml.includes('id="parentRadioAlertHost"'));
  assert.ok(!parentHtml.includes("schoolflowRadioMount"), "Parent portal must never mount staff Radio console");
  assert.ok(parentJs.includes("mountParentRadioReceiver("));
});

test("86. SchoolFlow PWA Install App detection: hides for installed users across Android/Desktop/iOS, handles install events, browser differences, reloads, and uninstall recovery", async () => {
  function createMockEnv({
    userAgent = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36",
    platform = "Linux armv8l",
    maxTouchPoints = 5,
    standalone = false,
    displayModes = {},
    referrer = "",
    relatedApps = null,
    throwStorage = false,
    initialStorage = {},
  } = {}) {
    const winListeners = new Map();
    const docListeners = new Map();
    const mqlListeners = new Map();
    const modeState = { ...displayModes };
    const store = new Map(Object.entries(initialStorage));

    const storageObj = throwStorage
      ? {
          getItem() { throw new Error("SecurityError: storage disabled"); },
          setItem() { throw new Error("SecurityError: storage disabled"); },
          removeItem() { throw new Error("SecurityError: storage disabled"); },
        }
      : {
          getItem: (k) => (store.has(k) ? store.get(k) : null),
          setItem: (k, v) => { store.set(k, String(v)); },
          removeItem: (k) => { store.delete(k); },
        };

    const makeEl = (id = "") => {
      const classes = new Set(["hidden"]);
      const attrs = new Map([["aria-hidden", "true"]]);
      const elListeners = new Map();
      const children = new Map();
      return {
        id,
        hidden: true,
        innerHTML: "",
        className: "",
        classList: {
          add: (...names) => names.forEach((n) => classes.add(n)),
          remove: (...names) => names.forEach((n) => classes.delete(n)),
          contains: (n) => classes.has(n),
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => attrs.get(k) ?? null,
        removeAttribute: (k) => attrs.delete(k),
        addEventListener: (t, fn) => {
          if (!elListeners.has(t)) elListeners.set(t, new Set());
          elListeners.get(t).add(fn);
        },
        removeEventListener: (t, fn) => elListeners.get(t)?.delete(fn),
        querySelector: (sel) => {
          if (!children.has(sel)) {
            children.set(sel, makeEl(sel.replace(/^#/, "")));
          }
          return children.get(sel);
        },
        async trigger(type, evt = {}) {
          for (const fn of [...(elListeners.get(type) || [])]) {
            await fn(evt);
          }
        },
      };
    };

    const createdById = new Map();
    const documentObj = {
      referrer,
      body: {
        appendChild: (node) => {
          if (node?.id) createdById.set(node.id, node);
          return node;
        },
      },
      getElementById: (id) => createdById.get(id) || null,
      createElement: () => makeEl(),
      addEventListener: (t, fn) => {
        if (!docListeners.has(t)) docListeners.set(t, new Set());
        docListeners.get(t).add(fn);
      },
      removeEventListener: (t, fn) => docListeners.get(t)?.delete(fn),
      dispatch: (t, evt = {}) => {
        for (const fn of [...(docListeners.get(t) || [])]) fn(evt);
      },
    };

    const navigatorObj = {
      userAgent,
      platform,
      maxTouchPoints,
      standalone,
      ...(relatedApps !== null ? { getInstalledRelatedApps: async () => relatedApps } : {}),
    };

    const windowObj = {
      navigator: navigatorObj,
      document: documentObj,
      localStorage: storageObj,
      matchMedia: (query) => {
        if (!mqlListeners.has(query)) mqlListeners.set(query, new Set());
        return {
          get matches() { return Boolean(modeState[query]); },
          addEventListener: (_t, fn) => mqlListeners.get(query).add(fn),
          removeEventListener: (_t, fn) => mqlListeners.get(query).delete(fn),
        };
      },
      addEventListener: (t, fn) => {
        if (!winListeners.has(t)) winListeners.set(t, new Set());
        winListeners.get(t).add(fn);
      },
      removeEventListener: (t, fn) => winListeners.get(t)?.delete(fn),
      dispatch: (t, evt = {}) => {
        for (const fn of [...(winListeners.get(t) || [])]) fn(evt);
      },
      setDisplayMode: (query, active) => {
        modeState[query] = Boolean(active);
        for (const fn of [...(mqlListeners.get(query) || [])]) {
          fn({ matches: Boolean(active), media: query });
        }
      },
    };

    const buttonEl = makeEl("installPwaBtn");
    return { windowObj, navigatorObj, documentObj, storageObj, buttonEl, store };
  }

  // 1. Standalone / Installed detection across Android Chrome, Desktop, TWA, and iOS Safari (even when localStorage throws!)
  {
    const androidStandalone = createMockEnv({ displayModes: { "(display-mode: standalone)": true }, throwStorage: true });
    assert.equal(isStandalonePwa({ window: androidStandalone.windowObj }), true);
    const ctrl = mountPwaInstallPrompt(androidStandalone.buttonEl, { ...androidStandalone, registerSw: false, useEarlyCapture: false });
    assert.equal(ctrl.isInstalled(), true);
    assert.equal(ctrl.isVisible(), false, "Android standalone PWA must never show Install App");
    assert.equal(androidStandalone.buttonEl.hidden, true);
    ctrl.destroy();
  }

  {
    const androidTwa = createMockEnv({ referrer: "android-app://com.mento.schoolflow", throwStorage: true });
    assert.equal(isStandalonePwa({ window: androidTwa.windowObj }), true);
    const ctrl = mountPwaInstallPrompt(androidTwa.buttonEl, { ...androidTwa, registerSw: false, useEarlyCapture: false });
    assert.equal(ctrl.isVisible(), false, "Android TWA/WebAPK launch must never show Install App");
    ctrl.destroy();
  }

  {
    const desktopWco = createMockEnv({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      platform: "Win32",
      maxTouchPoints: 0,
      displayModes: { "(display-mode: window-controls-overlay)": true },
    });
    assert.equal(isStandalonePwa({ window: desktopWco.windowObj }), true);
    const ctrl = mountPwaInstallPrompt(desktopWco.buttonEl, { ...desktopWco, registerSw: false, useEarlyCapture: false });
    assert.equal(ctrl.isVisible(), false, "Desktop WCO installed PWA must never show Install App");
    ctrl.destroy();
  }

  {
    const iosStandalone = createMockEnv({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      standalone: true,
      throwStorage: true,
    });
    assert.equal(isIosSafari({ navigator: iosStandalone.navigatorObj }), true);
    assert.equal(isStandalonePwa({ window: iosStandalone.windowObj }), true);
    const ctrl = mountPwaInstallPrompt(iosStandalone.buttonEl, { ...iosStandalone, registerSw: false, useEarlyCapture: false });
    assert.equal(ctrl.isVisible(), false, "iOS Home Screen standalone app must never show Install App even with storage blocked");
    ctrl.destroy();
  }

  // 2. Installed user revisiting in a normal Android/Desktop Chrome tab (no beforeinstallprompt fired, empty localStorage) -> stays HIDDEN!
  {
    const alreadyInstalledInTab = createMockEnv({
      userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36",
      displayModes: {},
      initialStorage: {},
    });
    const ctrl = mountPwaInstallPrompt(alreadyInstalledInTab.buttonEl, { ...alreadyInstalledInTab, registerSw: false, useEarlyCapture: false });
    assert.equal(ctrl.isVisible(), false, "Must NOT unconditionally show Install App on Chrome before beforeinstallprompt fires");
    ctrl.destroy();
  }

  // 3. Android Chrome getInstalledRelatedApps() suppresses Install App asynchronously
  {
    const relatedEnv = createMockEnv({
      relatedApps: [{ platform: "webapp", url: "https://schoolflow.test/manifest.webmanifest" }],
    });
    assert.equal(await checkRelatedInstalledApps({ navigator: relatedEnv.navigatorObj }), true);
    const ctrl = mountPwaInstallPrompt(relatedEnv.buttonEl, { ...relatedEnv, registerSw: false, useEarlyCapture: false });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(ctrl.isInstalled(), true);
    assert.equal(ctrl.isVisible(), false);
    ctrl.destroy();
  }

  // 4. Full Android/Desktop install flow: hidden -> beforeinstallprompt -> visible -> click accept -> immediately hidden -> appinstalled (no double callback) -> reload stays hidden
  {
    const env = createMockEnv({
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      platform: "Win32",
      maxTouchPoints: 0,
    });
    let installedCallbacks = 0;
    const ctrl = mountPwaInstallPrompt(env.buttonEl, {
      ...env,
      registerSw: false,
      useEarlyCapture: false,
      onInstalled: () => { installedCallbacks += 1; },
    });

    assert.equal(ctrl.isVisible(), false, "Desktop Chrome starts hidden before beforeinstallprompt");

    let preventCalled = false;
    let promptCalled = false;
    env.windowObj.dispatch("beforeinstallprompt", {
      preventDefault: () => { preventCalled = true; },
      prompt: async () => { promptCalled = true; },
      userChoice: Promise.resolve({ outcome: "accepted", platform: "web" }),
    });

    assert.equal(preventCalled, true);
    assert.equal(ctrl.isVisible(), true, "Button becomes visible when browser confirms installability");
    assert.equal(env.buttonEl.hidden, false);

    await env.buttonEl.trigger("click");
    assert.equal(promptCalled, true);
    assert.equal(ctrl.isVisible(), false, "Accepting install immediately hides Install App button");
    assert.equal(ctrl.isInstalled(), true);
    assert.equal(installedCallbacks, 1);

    // Subsequent browser appinstalled event must NOT re-show button or double-fire callback
    env.windowObj.dispatch("appinstalled");
    assert.equal(ctrl.isVisible(), false);
    assert.equal(installedCallbacks, 1, "onInstalled callback must be deduplicated");
    ctrl.destroy();

    // Simulate reload in browser tab (browser does not fire beforeinstallprompt after install)
    const reloadEnv = createMockEnv({
      userAgent: env.navigatorObj.userAgent,
      platform: "Win32",
      maxTouchPoints: 0,
      initialStorage: Object.fromEntries(env.store.entries()),
    });
    const reloadCtrl = mountPwaInstallPrompt(reloadEnv.buttonEl, { ...reloadEnv, registerSw: false, useEarlyCapture: false });
    assert.equal(reloadCtrl.isVisible(), false, "Reload after install must keep Install App hidden");

    // Uninstall recovery: if user later uninstalls SchoolFlow, browser fires fresh beforeinstallprompt -> live truth overrides storage hint!
    reloadEnv.windowObj.dispatch("beforeinstallprompt", {
      preventDefault: () => {},
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: "dismissed", platform: "web" }),
    });
    assert.equal(reloadCtrl.isVisible(), true, "Fresh browser beforeinstallprompt after uninstall must re-enable Install App");

    // Dismissing native prompt hides button for current session without nagging
    await reloadEnv.buttonEl.trigger("click");
    assert.equal(reloadCtrl.isVisible(), false, "Dismissing native prompt hides Install App for current session");
    reloadCtrl.destroy();
  }

  // 5. Desktop live display-mode transition (tab reparented into standalone PWA window without page reload) + cross-tab storage sync
  {
    const env = createMockEnv({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36",
      platform: "MacIntel",
      maxTouchPoints: 0,
    });
    const ctrl = mountPwaInstallPrompt(env.buttonEl, { ...env, registerSw: false, useEarlyCapture: false });
    env.windowObj.dispatch("beforeinstallprompt", {
      preventDefault: () => {},
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: "dismissed", platform: "web" }),
    });
    assert.equal(ctrl.isVisible(), true);

    env.windowObj.setDisplayMode("(display-mode: standalone)", true);
    assert.equal(ctrl.isVisible(), false, "Live display-mode transition to standalone must immediately hide Install App");
    assert.equal(ctrl.isInstalled(), true);
    ctrl.destroy();

    // Cross-tab install notification hides button in another open tab
    const tabB = createMockEnv({
      userAgent: env.navigatorObj.userAgent,
      platform: "MacIntel",
      maxTouchPoints: 0,
    });
    const ctrlB = mountPwaInstallPrompt(tabB.buttonEl, { ...tabB, registerSw: false, useEarlyCapture: false });
    tabB.windowObj.dispatch("beforeinstallprompt", {
      preventDefault: () => {},
      prompt: async () => {},
      userChoice: Promise.resolve({ outcome: "dismissed", platform: "web" }),
    });
    assert.equal(ctrlB.isVisible(), true);
    tabB.windowObj.dispatch("storage", { key: "sf_pwa_install_hint_v1", newValue: "1" });
    assert.equal(ctrlB.isVisible(), false, "Cross-tab install sync must immediately hide Install App in sibling tabs");
    ctrlB.destroy();
  }

  // 6. Browser differences on iOS: Safari shows guide & respects Already Installed / Hide; iOS Chrome (CriOS) does NOT trigger Safari-only prompt
  {
    const iosSafariEnv = createMockEnv({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      standalone: false,
    });
    assert.equal(isIosSafari({ navigator: iosSafariEnv.navigatorObj }), true);
    const ctrl = mountPwaInstallPrompt(iosSafariEnv.buttonEl, { ...iosSafariEnv, registerSw: false, useEarlyCapture: false });
    assert.equal(ctrl.isVisible(), true, "Non-installed iOS Safari user sees Install App helper");

    await iosSafariEnv.buttonEl.trigger("click");
    const modal = iosSafariEnv.documentObj.getElementById("sfPwaInstallModal");
    assert.ok(modal && !modal.classList.contains("hidden"), "Clicking Install App on iOS Safari opens step-by-step modal");

    // User clicks "Already installed / Hide" -> immediately hides modal & button across future visits
    await modal.querySelector("#sfPwaModalInstalledBtn").trigger("click");
    assert.equal(ctrl.isVisible(), false);
    ctrl.destroy();

    const iosRevisit = createMockEnv({
      userAgent: iosSafariEnv.navigatorObj.userAgent,
      platform: "iPhone",
      standalone: false,
      initialStorage: Object.fromEntries(iosSafariEnv.store.entries()),
    });
    const ctrlRevisit = mountPwaInstallPrompt(iosRevisit.buttonEl, { ...iosRevisit, registerSw: false, useEarlyCapture: false });
    assert.equal(ctrlRevisit.isVisible(), false, "Repeated visits on iOS Safari respect prior dismissal/installation");
    ctrlRevisit.destroy();

    // iOS Chrome (CriOS) must NOT be misclassified as iOS Safari
    const iosChromeEnv = createMockEnv({
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/126.0.6478.108 Mobile/15E148 Safari/604.1",
      platform: "iPhone",
      standalone: false,
    });
    assert.equal(isIosSafari({ navigator: iosChromeEnv.navigatorObj }), false);
    const ctrlCriOs = mountPwaInstallPrompt(iosChromeEnv.buttonEl, { ...iosChromeEnv, registerSw: false, useEarlyCapture: false });
    assert.equal(ctrlCriOs.isVisible(), false, "iOS Chrome must not display Safari-only install prompt");
    ctrlCriOs.destroy();
  }

  // 7. Manifest, Service Worker, HTML, and CSS contracts preserved
  const manifest = JSON.parse(fs.readFileSync(path.resolve("public/manifest.webmanifest"), "utf8"));
  assert.equal(manifest.id, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.scope, "/");
  assert.ok(manifest.icons.some((i) => i.sizes === "192x192" && i.purpose === "any"));
  assert.ok(manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "any"));
  assert.ok(manifest.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable"));

  const portalHtml = fs.readFileSync(path.resolve("portal.html"), "utf8");
  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  const css = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.match(portalHtml, /id="installPwaBtn"[^>]*hidden[^>]*aria-hidden="true"/, "Staff portal install button must start hidden");
  assert.match(parentHtml, /id="installParentPwaBtn"[^>]*hidden[^>]*aria-hidden="true"/, "Parent portal install button must start hidden");
  assert.match(css, /\.sf-pwa-install-btn\[hidden\]/, "CSS must enforce hidden attribute on PWA install button");
});

test("87. SchoolFlow Radio Teacher-Controlled Staff Broadcast Audiences (All Staff, Administrators Only, Teachers Only) & Anti-Bypass Security", async () => {
  __resetFallbackRadioForTests();

  const SCHOOL_A = "aaaa1111-aaaa-4aaa-8aaa-aaaaaaaaaaa8";
  const SCHOOL_B = "bbbb2222-bbbb-4bbb-8bbb-bbbbbbbbbbb9";
  const SCHOOL_NAMES = {
    [SCHOOL_A]: "Oakridge International School",
    [SCHOOL_B]: "Cedarcrest High School",
  };

  const USERS = {
    adminA: { id: "87000000-0000-4000-8000-000000000101", schoolId: SCHOOL_A, role: "admin", portal: "staff", fullName: "Principal Evelyn" },
    headA: { id: "87000000-0000-4000-8000-000000000102", schoolId: SCHOOL_A, role: "head_teacher", portal: "staff", fullName: "Head Teacher Samuel" },
    teacherA1: { id: "87000000-0000-4000-8000-000000000103", schoolId: SCHOOL_A, role: "teacher", portal: "staff", fullName: "Ms. Clara" },
    teacherA2: { id: "87000000-0000-4000-8000-000000000104", schoolId: SCHOOL_A, role: "teacher", portal: "staff", fullName: "Mr. David" },
    securityA: { id: "87000000-0000-4000-8000-000000000105", schoolId: SCHOOL_A, role: "security", portal: "staff", fullName: "Officer Musa" },
    parentA: { id: "87000000-0000-4000-8000-000000000106", schoolId: SCHOOL_A, role: "parent", portal: "parent", fullName: "Mrs. Grace Parent", studentId: "87100000-0000-4000-8000-000000000101" },
    studentA: { id: "87000000-0000-4000-8000-000000000107", schoolId: SCHOOL_A, role: "student", portal: "student", fullName: "Student Daniel" },

    adminB: { id: "87000000-0000-4000-8000-000000000201", schoolId: SCHOOL_B, role: "admin", portal: "staff", fullName: "Principal Hassan" },
    teacherB: { id: "87000000-0000-4000-8000-000000000202", schoolId: SCHOOL_B, role: "teacher", portal: "staff", fullName: "Mrs. Fatima" },
    parentB: { id: "87000000-0000-4000-8000-000000000203", schoolId: SCHOOL_B, role: "parent", portal: "parent", fullName: "Mr. Peter Parent", studentId: "87100000-0000-4000-8000-000000000201" },
  };

  const makeJwt = (sub) => {
    const h = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const p = Buffer.from(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + 3600 })).toString("base64url");
    return `${h}.${p}.sig`;
  };

  function makeFetchForUser(u) {
    return async (url) => {
      const s = String(url);
      if (s.includes("/auth/v1/user")) {
        return jsonResponse({ id: u.id, email: `${u.role}@school.test`, user_metadata: { full_name: u.fullName } });
      }
      if (s.includes("/rest/v1/schools?")) {
        const match = s.match(/id=eq\.([0-9a-f-]+)/i);
        const sid = match ? match[1] : u.schoolId;
        return jsonResponse([{ id: sid, name: SCHOOL_NAMES[sid] || "School" }]);
      }
      if (s.includes("/rest/v1/profiles?")) {
        if (s.includes("school_id=eq.")) {
          const match = s.match(/school_id=eq\.([0-9a-f-]+)/i);
          const sid = match ? match[1] : u.schoolId;
          return jsonResponse(
            Object.values(USERS)
              .filter((x) => x.portal === "staff" && x.schoolId === sid)
              .map((x) => ({ id: x.id, school_id: x.schoolId, role: x.role, full_name: x.fullName }))
          );
        }
        return jsonResponse(u.portal === "staff" ? [{ id: u.id, school_id: u.schoolId, role: u.role, full_name: u.fullName }] : []);
      }
      if (s.includes("/rest/v1/school_memberships?")) {
        if (s.includes("role_key=eq.parent") && u.portal === "parent") {
          return jsonResponse([{ school_id: u.schoolId, user_id: u.id, role_key: "parent", status: "active" }]);
        }
        if (s.includes("school_id=eq.") && !s.includes("user_id=eq.")) {
          const match = s.match(/school_id=eq\.([0-9a-f-]+)/i);
          const sid = match ? match[1] : u.schoolId;
          return jsonResponse(
            Object.values(USERS)
              .filter((x) => x.portal === "staff" && x.schoolId === sid)
              .map((x) => ({ user_id: x.id, school_id: x.schoolId, role_key: x.role, status: "active" }))
          );
        }
        if (u.portal === "staff") {
          return jsonResponse([{ school_id: u.schoolId, user_id: u.id, role_key: u.role, status: "active" }]);
        }
        if (u.portal === "parent") {
          return jsonResponse([{ school_id: u.schoolId, user_id: u.id, role_key: "parent", status: "active" }]);
        }
        return jsonResponse([]);
      }
      if (s.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
        if (u.portal === "staff") return jsonResponse([{ school_id: u.schoolId, school_role: u.role }]);
        return jsonResponse([]);
      }
      if (s.includes("/rest/v1/rpc/schoolflow_my_school_id")) return jsonResponse(u.schoolId);
      if (s.includes("/rest/v1/rpc/schoolflow_my_role")) return jsonResponse(u.role);
      if (s.includes("/rest/v1/student_guardians?")) {
        return jsonResponse(u.portal === "parent" ? [{ school_id: u.schoolId, student_id: u.studentId }] : []);
      }
      if (s.includes("/rest/v1/students?")) {
        return jsonResponse(u.portal === "parent" ? [{ id: u.studentId, school_id: u.schoolId, active: true }] : []);
      }
      if (s.includes("/rest/v1/student_accounts?")) {
        return jsonResponse(u.portal === "student" ? [{ school_id: u.schoolId, student_id: "87200000-0000-4000-8000-000000000101" }] : []);
      }
      return jsonResponse({ code: "PGRST205", message: "Could not find the table in schema cache" }, 404);
    };
  }

  async function callRadio(u, { method = "GET", url = "/api/radio?view=bootstrap", body, schoolHeader } = {}) {
    return withMockFetch(makeFetchForUser(u), async () => {
      const res = makeRes();
      await handleRadioRequest(
        makeReq({
          method,
          url,
          token: makeJwt(u.id),
          headers: { "x-schoolflow-school-id": schoolHeader || u.schoolId },
          body,
        }),
        res
      );
      return res.out;
    });
  }

  // 1. Pure helper contracts
  assert.equal(normalizeTeacherBroadcastAudience("all_staff"), "all_staff");
  assert.equal(normalizeTeacherBroadcastAudience("admins_only"), "admins_only");
  assert.equal(normalizeTeacherBroadcastAudience("teachers_only"), "teachers_only");
  assert.equal(normalizeTeacherBroadcastAudience("parents"), "");
  assert.equal(isParentTargetingAudience("parents"), true);
  assert.equal(isParentTargetingAudience("parents_broadcast"), true);
  assert.equal(isParentTargetingAudience("guardians"), true);
  assert.equal(isParentTargetingAudience("all_staff"), false);
  assert.equal(formatTeacherBroadcastAudienceLabel("all_staff"), "All Staff");
  assert.equal(formatTeacherBroadcastAudienceLabel("admins_only"), "Administrators Only");
  assert.equal(formatTeacherBroadcastAudienceLabel("teachers_only"), "Teachers Only");

  assert.equal(canAccessTeacherAudienceChannel("admin", "teacher_all_staff"), true);
  assert.equal(canAccessTeacherAudienceChannel("head_teacher", "teacher_all_staff"), true);
  assert.equal(canAccessTeacherAudienceChannel("teacher", "teacher_all_staff"), true);
  assert.equal(canAccessTeacherAudienceChannel("security", "teacher_all_staff"), false);
  assert.equal(canAccessTeacherAudienceChannel("parent", "teacher_all_staff"), false);
  assert.equal(canTransmitTeacherAudienceChannel("teacher", "teacher_all_staff"), true);
  assert.equal(canTransmitTeacherAudienceChannel("admin", "teacher_all_staff"), false);
  assert.equal(canTransmitTeacherAudienceChannel("teacher", "teacher_admins"), true);
  assert.equal(canTransmitTeacherAudienceChannel("head_teacher", "teacher_admins"), false);
  assert.equal(selectRecommendedRadioTransport({ channelType: "group", channelCategory: "teacher_all_staff", onlineListenerCount: 2 }), "ptt_burst");
  assert.equal(selectRecommendedRadioTransport({ channelType: "group", channelCategory: "teacher_admins", onlineListenerCount: 1 }), "ptt_burst");

  // 2. Bootstrap visibility per role (Teacher sees all 3 audiences, NEVER Parents Broadcast; Admin/Head see All Staff & Admins Only receive-only; Security & Parent see none)
  const bootTeacherA1 = await callRadio(USERS.teacherA1);
  assert.equal(bootTeacherA1.statusCode, 200);
  assert.equal(bootTeacherA1.json.me.permissions.canTeacherAudienceBroadcast, true);
  assert.equal(bootTeacherA1.json.me.permissions.canBroadcastParents, false);
  assert.equal(bootTeacherA1.json.me.permissions.canBroadcast, false);
  assert.deepEqual(
    bootTeacherA1.json.teacherBroadcastAudiences.map((a) => a.audience),
    ["all_staff", "admins_only", "teachers_only"]
  );
  assert.equal(
    bootTeacherA1.json.channels.some((c) => c.channel_category === "parents_broadcast"),
    false,
    "Teachers must NEVER see Parents Broadcast channel"
  );

  const bootAdminA = await callRadio(USERS.adminA);
  assert.equal(bootAdminA.statusCode, 200);
  assert.equal(bootAdminA.json.me.permissions.canTeacherAudienceBroadcast, false);
  assert.equal(bootAdminA.json.me.permissions.canBroadcastParents, true);
  assert.equal(bootAdminA.json.channels.some((c) => c.channel_category === "teacher_all_staff" && c.can_transmit === false), true);
  assert.equal(bootAdminA.json.channels.some((c) => c.channel_category === "teacher_admins" && c.can_transmit === false), true);
  assert.equal(bootAdminA.json.channels.some((c) => c.channel_category === "teachers"), false);

  const bootHeadA = await callRadio(USERS.headA);
  assert.equal(bootHeadA.statusCode, 200);
  assert.equal(bootHeadA.json.channels.some((c) => c.channel_category === "teacher_all_staff" && c.can_transmit === false), true);
  assert.equal(bootHeadA.json.channels.some((c) => c.channel_category === "teacher_admins" && c.can_transmit === false), true);

  const bootSecurityA = await callRadio(USERS.securityA);
  assert.equal(bootSecurityA.statusCode, 200);
  assert.equal(
    bootSecurityA.json.channels.some((c) => ["teacher_all_staff", "teacher_admins", "teachers", "parents_broadcast"].includes(c.channel_category)),
    false,
    "Non-teaching/non-admin staff must not see teacher audience broadcast channels"
  );

  const bootParentA = await callRadio(USERS.parentA);
  assert.equal(bootParentA.statusCode, 200);
  assert.equal(bootParentA.json.channels.length, 1);
  assert.equal(bootParentA.json.channels[0].channel_category, "parents_broadcast");

  // Helper to send a complete PTT burst broadcast clip as teacherA1
  const sampleAudioB64 = Buffer.from("OggS-teacher-audience-test-audio-clip").toString("base64");
  async function sendTeacherBroadcast(user, audience) {
    const sel = await callRadio(user, {
      method: "POST",
      url: "/api/radio",
      body: { action: "select_teacher_audience", audience },
    });
    assert.equal(sel.statusCode, 200, `select_teacher_audience(${audience}) should succeed`);
    const channelId = sel.json.channelId;

    const floor = await callRadio(user, {
      method: "POST",
      url: "/api/radio",
      body: { action: "acquire_floor", channelId, transportMode: "ptt_burst", broadcastAudience: audience },
    });
    assert.equal(floor.statusCode, 200, `acquire_floor(${audience}) should succeed`);
    assert.equal(floor.json.lock.broadcast_audience, audience);

    const rel = await callRadio(user, {
      method: "POST",
      url: "/api/radio",
      body: { action: "release_floor", channelId, transmissionId: floor.json.lock.transmission_id },
    });
    assert.equal(rel.statusCode, 200);

    const intent = await callRadio(user, {
      method: "POST",
      url: "/api/radio",
      body: {
        action: "create_upload_intent",
        channelId,
        mimeType: "audio/webm",
        fileSizeBytes: 2048,
        durationMs: 3200,
        messageKind: "ptt_burst",
        broadcastAudience: audience,
      },
    });
    assert.equal(intent.statusCode, 200, `create_upload_intent(${audience}) should succeed`);
    assert.equal(intent.json.intent.broadcastAudience, audience);

    const fin = await callRadio(user, {
      method: "POST",
      url: "/api/radio",
      body: {
        action: "finalize_voice_message",
        intentId: intent.json.intent.id,
        durationMs: 3200,
        fileSizeBytes: 2048,
        audioBase64: sampleAudioB64,
        broadcastAudience: audience,
      },
    });
    assert.equal(fin.statusCode, 201, `finalize_voice_message(${audience}) should succeed`);
    assert.equal(fin.json.message.broadcast_audience, audience);
    assert.equal(fin.json.message.broadcast_audience_label, formatTeacherBroadcastAudienceLabel(audience));
    return { channelId, message: fin.json.message };
  }

  // 3. Audience 1: All Staff (admin + head_teacher + teachers in School A receive; security, parents, students, School B blocked)
  const allStaffTx = await sendTeacherBroadcast(USERS.teacherA1, "all_staff");
  assert.equal(allStaffTx.channelId, getDeterministicTeacherAllStaffChannelId(SCHOOL_A));

  for (const allowedUser of [USERS.adminA, USERS.headA, USERS.teacherA2]) {
    const msgs = await callRadio(allowedUser, { url: `/api/radio?view=messages&channelId=${allStaffTx.channelId}` });
    assert.equal(msgs.statusCode, 200);
    assert.equal(msgs.json.messages.length, 1);
    assert.equal(msgs.json.messages[0].broadcast_audience, "all_staff");
    assert.equal(msgs.json.messages[0].broadcast_audience_label, "All Staff");

    const play = await callRadio(allowedUser, {
      method: "POST",
      url: "/api/radio",
      body: { action: "playback_url", messageId: allStaffTx.message.id },
    });
    assert.equal(play.statusCode, 200);
    assert.ok(play.json.playbackUrl);
  }
  for (const blockedUser of [USERS.securityA, USERS.parentA, USERS.studentA, USERS.teacherB, USERS.adminB]) {
    const msgs = await callRadio(blockedUser, {
      url: `/api/radio?view=messages&channelId=${allStaffTx.channelId}`,
      schoolHeader: SCHOOL_A,
    });
    assert.equal(msgs.statusCode, 403, `${blockedUser.role} (${blockedUser.schoolId}) must be blocked from All Staff teacher broadcast`);
    const play = await callRadio(blockedUser, {
      method: "POST",
      url: "/api/radio",
      schoolHeader: SCHOOL_A,
      body: { action: "playback_url", messageId: allStaffTx.message.id },
    });
    assert.equal(play.statusCode, 403, `${blockedUser.role} must be blocked from playing All Staff teacher broadcast`);
  }

  // 4. Audience 2: Administrators Only (admin + head_teacher in School A receive; OTHER TEACHERS, security, parents, students, School B strictly blocked!)
  const adminsOnlyTx = await sendTeacherBroadcast(USERS.teacherA1, "admins_only");
  assert.equal(adminsOnlyTx.channelId, getDeterministicTeacherAdminsChannelId(SCHOOL_A));

  for (const leader of [USERS.adminA, USERS.headA]) {
    const msgs = await callRadio(leader, { url: `/api/radio?view=messages&channelId=${adminsOnlyTx.channelId}` });
    assert.equal(msgs.statusCode, 200);
    assert.equal(msgs.json.messages.length, 1);
    assert.equal(msgs.json.messages[0].broadcast_audience, "admins_only");
    assert.equal(msgs.json.messages[0].broadcast_audience_label, "Administrators Only");

    const play = await callRadio(leader, {
      method: "POST",
      url: "/api/radio",
      body: { action: "playback_url", messageId: adminsOnlyTx.message.id },
    });
    assert.equal(play.statusCode, 200);
  }

  // Critical isolation check: fellow teacherA2 MUST NOT see or play teacherA1's Administrators Only broadcast!
  const teacherA2AdminsMsgs = await callRadio(USERS.teacherA2, {
    url: `/api/radio?view=messages&channelId=${adminsOnlyTx.channelId}`,
  });
  assert.equal(teacherA2AdminsMsgs.statusCode, 200);
  assert.equal(
    teacherA2AdminsMsgs.json.messages.length,
    0,
    "Other teachers must NEVER see another teacher's Administrators Only broadcast messages"
  );
  const teacherA2AdminsPlay = await callRadio(USERS.teacherA2, {
    method: "POST",
    url: "/api/radio",
    body: { action: "playback_url", messageId: adminsOnlyTx.message.id },
  });
  assert.equal(teacherA2AdminsPlay.statusCode, 403);
  assert.equal(teacherA2AdminsPlay.json.code, "ADMIN_AUDIENCE_ONLY");

  const teacherA2AdminsMark = await callRadio(USERS.teacherA2, {
    method: "POST",
    url: "/api/radio",
    body: { action: "mark_listened", messageId: adminsOnlyTx.message.id },
  });
  assert.equal(teacherA2AdminsMark.statusCode, 403);

  for (const blockedUser of [USERS.securityA, USERS.parentA, USERS.studentA, USERS.adminB, USERS.teacherB]) {
    const play = await callRadio(blockedUser, {
      method: "POST",
      url: "/api/radio",
      schoolHeader: SCHOOL_A,
      body: { action: "playback_url", messageId: adminsOnlyTx.message.id },
    });
    assert.equal(play.statusCode, 403);
  }

  // 5. Audience 3: Teachers Only (teacherA2 receives; admin, head_teacher, security, parents, students, School B strictly blocked)
  const teachersOnlyTx = await sendTeacherBroadcast(USERS.teacherA1, "teachers_only");
  assert.equal(teachersOnlyTx.channelId, getDeterministicTeachersChannelId(SCHOOL_A));

  const teacherA2Msgs = await callRadio(USERS.teacherA2, {
    url: `/api/radio?view=messages&channelId=${teachersOnlyTx.channelId}`,
  });
  assert.equal(teacherA2Msgs.statusCode, 200);
  assert.equal(teacherA2Msgs.json.messages.length, 1);
  assert.equal(teacherA2Msgs.json.messages[0].broadcast_audience, "teachers_only");
  assert.equal(teacherA2Msgs.json.messages[0].broadcast_audience_label, "Teachers Only");

  for (const blockedUser of [USERS.adminA, USERS.headA, USERS.securityA, USERS.parentA, USERS.studentA, USERS.teacherB]) {
    const msgs = await callRadio(blockedUser, {
      url: `/api/radio?view=messages&channelId=${teachersOnlyTx.channelId}`,
      schoolHeader: SCHOOL_A,
    });
    assert.equal(msgs.statusCode, 403, `${blockedUser.role} must be blocked from Teachers Only channel`);
  }

  // 6. Anti-Bypass & Role Escalation Security Tests
  // 6a. Parent-targeting audiences rejected with 403 PARENT_BROADCAST_ADMIN_ONLY
  for (const parentAud of ["parents", "parents_broadcast", "guardians", "all_parents"]) {
    const res = await callRadio(USERS.teacherA1, {
      method: "POST",
      url: "/api/radio",
      body: { action: "select_teacher_audience", audience: parentAud },
    });
    assert.equal(res.statusCode, 403);
    assert.equal(res.json.code, "PARENT_BROADCAST_ADMIN_ONLY");
  }
  const badAud = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "select_teacher_audience", audience: "everyone_global" },
  });
  assert.equal(badAud.statusCode, 400);
  assert.equal(badAud.json.code, "INVALID_TEACHER_AUDIENCE");

  // 6b. Teacher cannot target Parents Broadcast channel directly or with spoofed audience
  const parentsBcIdA = getDeterministicParentsBroadcastChannelId(SCHOOL_A);
  const teacherParentsFloor = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: parentsBcIdA, broadcastAudience: "all_staff" },
  });
  assert.equal(teacherParentsFloor.statusCode, 403);

  // 6c. Missing broadcastAudience on teacher_all_staff / teacher_admins rejected with 400 TEACHER_AUDIENCE_REQUIRED
  const missingAudFloor = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: allStaffTx.channelId },
  });
  assert.equal(missingAudFloor.statusCode, 400);
  assert.equal(missingAudFloor.json.code, "TEACHER_AUDIENCE_REQUIRED");

  const missingAudIntent = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: {
      action: "create_upload_intent",
      channelId: adminsOnlyTx.channelId,
      mimeType: "audio/webm",
      fileSizeBytes: 1024,
      durationMs: 2000,
    },
  });
  assert.equal(missingAudIntent.statusCode, 400);
  assert.equal(missingAudIntent.json.code, "TEACHER_AUDIENCE_REQUIRED");

  // 6d. Manipulated channelId / mismatched audience rejected with 403 AUDIENCE_CHANNEL_MISMATCH
  const mismatchFloor = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: allStaffTx.channelId, broadcastAudience: "admins_only" },
  });
  assert.equal(mismatchFloor.statusCode, 403);
  assert.equal(mismatchFloor.json.code, "AUDIENCE_CHANNEL_MISMATCH");

  const mismatchIntent = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: {
      action: "create_upload_intent",
      channelId: adminsOnlyTx.channelId,
      mimeType: "audio/webm",
      fileSizeBytes: 1024,
      durationMs: 2000,
      broadcastAudience: "teachers_only",
    },
  });
  assert.equal(mismatchIntent.statusCode, 403);
  assert.equal(mismatchIntent.json.code, "AUDIENCE_CHANNEL_MISMATCH");

  // 6e. Teacher cannot escalate to leadership broadcast, emergency DND override, or forge teacher audience channels via create_group
  const teacherEmergency = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: allStaffTx.channelId, broadcastAudience: "all_staff", isEmergency: true },
  });
  assert.equal(teacherEmergency.statusCode, 403);

  const teacherForgeGroup = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "create_group", name: "Fake Admin Broadcast", channelCategory: "teacher_admins", memberUserIds: [USERS.adminA.id] },
  });
  assert.equal(teacherForgeGroup.statusCode, 403);
  assert.equal(teacherForgeGroup.json.code, "CHANNEL_ELEVATION_DENIED");

  // 6f. Admin/head_teacher cannot call select_teacher_audience or transmit on teacher_all_staff / teacher_admins
  const adminSelectTeacherAud = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "select_teacher_audience", audience: "all_staff" },
  });
  assert.equal(adminSelectTeacherAud.statusCode, 403);

  const adminTxTeacherAllStaff = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: allStaffTx.channelId, broadcastAudience: "all_staff" },
  });
  assert.equal(adminTxTeacherAllStaff.statusCode, 403);
  assert.equal(adminTxTeacherAllStaff.json.code, "TEACHER_BROADCAST_ONLY");

  // 7. Preserved functionality: Admin-to-Parent Broadcast + Private Teacher 1:1 + Teacher Group
  const adminParentFloor = await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "acquire_floor", channelId: parentsBcIdA, transportMode: "ptt_burst" },
  });
  assert.equal(adminParentFloor.statusCode, 200, "Admin-to-Parent broadcast must remain preserved");
  await callRadio(USERS.adminA, {
    method: "POST",
    url: "/api/radio",
    body: { action: "release_floor", channelId: parentsBcIdA, transmissionId: adminParentFloor.json.lock.transmission_id },
  });

  const privTeacher = await callRadio(USERS.teacherA1, {
    method: "POST",
    url: "/api/radio",
    body: { action: "open_private", targetUserId: USERS.teacherA2.id },
  });
  assert.equal(privTeacher.statusCode, 200, "Teacher-to-teacher private 1:1 radio must remain preserved");

  // 8. Radio Engine client guard: prevents transmission until a valid audience & authorized channel are established
  let micInvoked = false;
  const engineErrors = [];
  const engine = createRadioEngine({
    getSchoolId: () => SCHOOL_A,
    getUserId: () => USERS.teacherA1.id,
    getAccessToken: async () => makeJwt(USERS.teacherA1.id),
    apiFetch: async (url, opts = {}) => {
      const parsedBody = opts.body ? JSON.parse(opts.body) : undefined;
      const out = await callRadio(USERS.teacherA1, {
        method: opts.method || "GET",
        url,
        body: parsedBody,
      });
      return { ok: out.statusCode >= 200 && out.statusCode < 300, status: out.statusCode, json: async () => out.json };
    },
    getUserMediaFn: async () => {
      micInvoked = true;
      return { getTracks: () => [{ readyState: "live", stop: () => {} }], getAudioTracks: () => [] };
    },
    onError: (msg, details) => engineErrors.push({ msg, code: details?.code }),
  });

  await engine.start();
  // Selecting teacher_all_staff channel directly WITHOUT selecting an audience must block BEFORE activating mic
  await engine.selectChannel(allStaffTx.channelId);
  const blockedTx = await engine.startTransmission(allStaffTx.channelId);
  assert.equal(blockedTx.ok, false);
  assert.equal(blockedTx.code, "TEACHER_AUDIENCE_REQUIRED");
  assert.equal(micInvoked, false, "Microphone must NEVER activate when teacher audience is not established");

  // Attempting parent audience via engine is also rejected
  const blockedParentAud = await engine.selectTeacherBroadcastAudience("parents");
  assert.equal(blockedParentAud.ok, false);
  assert.equal(blockedParentAud.code, "PARENT_BROADCAST_ADMIN_ONLY");

  // Selecting valid audience via engine establishes selectedTeacherAudience + channel
  const selectedAdmins = await engine.selectTeacherBroadcastAudience("admins_only");
  assert.equal(selectedAdmins.ok, true);
  assert.equal(engine.getSnapshot().selectedTeacherAudience, "admins_only");
  assert.equal(engine.getSnapshot().selectedTeacherAudienceLabel, "Administrators Only");
  assert.equal(engine.getSnapshot().activeChannelId, adminsOnlyTx.channelId);
  engine.stop();

  // 9. UI & SQL Migration Contract Assertions
  const uiSrc = fs.readFileSync(path.resolve("src/radio-ui.js"), "utf8");
  assert.match(uiSrc, /sfRadioTeacherAudienceSelector/, "Teacher Radio UI must render audience selector");
  assert.match(uiSrc, /sfRadioAudienceAllStaffBtn/, "Teacher Radio UI must render dedicated All Staff audience option");
  assert.match(uiSrc, /sfRadioActiveAudienceBanner/, "Teacher Radio UI must display selected broadcast audience banner in console");
  assert.match(uiSrc, /Broadcast to All Staff/, "Teacher Radio UI must guide teachers from listen-only feed to All Staff broadcast");
  assert.match(uiSrc, /data-radio-select-teacher-audience/, "Teacher Radio UI must bind audience selection actions");
  assert.match(uiSrc, /Select Audience First/, "PTT button must stay guarded until audience is selected");
  assert.match(uiSrc, /Audience: \$\{esc\(msgAudienceLabel\)\}/, "Voice messages must display selected audience to recipients");

  const migSql = fs.readFileSync(
    path.resolve("supabase/migrations/20261231140000_schoolflow_radio_teacher_broadcast_audiences.sql"),
    "utf8"
  );
  assert.match(migSql, /schoolflow_can_read_radio_message/, "SQL migration must enforce per-message isolation for teacher_admins");
  assert.match(migSql, /schoolflow_radio_ensure_teacher_audience_channel/, "SQL migration must provide school-scoped teacher audience RPC");
  assert.match(migSql, /schoolflow_radio_storage_select_authorized/, "SQL migration must harden Storage RLS with schoolflow_can_read_radio_message");
  assert.match(migSql, /schoolflow_radio_realtime_select/, "SQL migration must harden Realtime RLS so teachers cannot eavesdrop on teacher_admins");
  assert.match(migSql, /c\.channel_category <> 'teacher_admins'\s+OR private\.schoolflow_is_radio_leadership/, "Realtime SELECT must restrict teacher_admins to leadership");
  assert.match(migSql, /SECURITY DEFINER\s+SET search_path = ''/, "All SECURITY DEFINER functions must lock search_path = ''");
  assert.match(migSql, /REVOKE ALL ON FUNCTION/, "All new RPCs/helpers must revoke PUBLIC/anon privileges");
  assert.equal(
    /DROP TRIGGER.*trg_radio_channel_members_guard_role_update/i.test(migSql),
    false,
    "Migration must never drop trg_radio_channel_members_guard_role_update"
  );
});

test("88. SchoolFlow Radio mobile teacher ergonomics, RBAC-safe last_message_at metadata, haptic feedback & zero new SQL migrations", async () => {
  const { handleRadioRequest } = await import("../api/_lib/radio.js");
  const { createRadioEngine } = await import("../src/radio-engine.js");

  const SCHOOL_M = "88888888-8888-4888-8888-888888888801";
  const USERS = {
    admin: { id: "88888888-8888-4888-8888-888888888810", role: "admin", school_id: SCHOOL_M, full_name: "Principal M" },
    teacher1: { id: "88888888-8888-4888-8888-888888888811", role: "teacher", school_id: SCHOOL_M, full_name: "Teacher One" },
    teacher2: { id: "88888888-8888-4888-8888-888888888812", role: "teacher", school_id: SCHOOL_M, full_name: "Teacher Two" },
  };
  const staffRows = Object.values(USERS).map((u) => ({
    id: u.id,
    school_id: u.school_id,
    role: u.role,
    full_name: u.full_name,
    is_active: true,
  }));

  const makeJwt = (sub) =>
    "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." +
    Buffer.from(
      JSON.stringify({
        sub,
        exp: Math.floor(Date.now() / 1000) + 3600,
        iss: "https://jzrxzbejnudzkhbjyxai.supabase.co/auth/v1",
      })
    ).toString("base64url") +
    ".sig";

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const authHeader = String(init?.headers?.Authorization || init?.headers?.authorization || "");
    const tok = authHeader.replace(/^Bearer\s+/i, "").trim();
    const payload = tok.split(".")[1] ? JSON.parse(Buffer.from(tok.split(".")[1], "base64url").toString("utf8")) : {};
    const caller = Object.values(USERS).find((x) => x.id === payload.sub);

    if (u.includes("/auth/v1/user")) {
      if (!caller) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
      return new Response(JSON.stringify({ id: caller.id, email: `${caller.role}@schoolm.edu` }), { status: 200 });
    }
    if (u.includes("/rest/v1/profiles?")) {
      const idMatch = u.match(/id=eq\.([^&]+)/);
      if (idMatch) {
        const targetId = decodeURIComponent(idMatch[1]);
        const found = staffRows.find((r) => r.id === targetId);
        return new Response(JSON.stringify(found ? [found] : []), { status: 200 });
      }
      return new Response(JSON.stringify(staffRows), { status: 200 });
    }
    if (u.includes("/rest/v1/school_memberships?")) {
      const uidMatch = u.match(/user_id=eq\.([^&]+)/);
      if (uidMatch) {
        const uid = decodeURIComponent(uidMatch[1]);
        const found = staffRows.find((r) => r.id === uid);
        return new Response(
          JSON.stringify(found ? [{ school_id: found.school_id, user_id: found.id, role_key: found.role, status: "active" }] : []),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify(staffRows.map((r) => ({ school_id: r.school_id, user_id: r.id, role_key: r.role, status: "active" }))),
        { status: 200 }
      );
    }
    if (u.includes("/rest/v1/schools?")) {
      return new Response(JSON.stringify([{ id: SCHOOL_M, name: "School M Academy" }]), { status: 200 });
    }
    if (u.includes("/rest/v1/rpc/schoolflow_radio_") || u.includes("/rest/v1/radio_")) {
      return new Response(JSON.stringify({ message: 'relation "radio_channels" does not exist' }), {
        status: 404,
      });
    }
    return new Response("[]", { status: 200 });
  };

  async function callRadio(user, { method = "GET", url = "/api/radio?view=bootstrap", body = null } = {}) {
    let statusCode = 200;
    let out = null;
    const req = {
      method,
      url,
      headers: { host: "localhost:3000", authorization: `Bearer ${makeJwt(user.id)}` },
      body,
    };
    const res = {
      writeHead(code) {
        statusCode = code;
      },
      end(raw) {
        out = raw ? JSON.parse(String(raw)) : null;
      },
    };
    await handleRadioRequest(req, res);
    return { statusCode, json: out };
  }

  try {
    // 1. Teacher 1 selects Administrators Only and posts a voice message
    const selAdmins = await callRadio(USERS.teacher1, {
      method: "POST",
      url: "/api/radio",
      body: { action: "select_teacher_audience", audience: "admins_only" },
    });
    assert.equal(selAdmins.statusCode, 200);
    const teacherAdminsChId = selAdmins.json.channel?.id || selAdmins.json.channelId;

    const intent = await callRadio(USERS.teacher1, {
      method: "POST",
      url: "/api/radio",
      body: {
        action: "create_upload_intent",
        channelId: teacherAdminsChId,
        mimeType: "audio/webm",
        fileSizeBytes: 512,
        durationMs: 1800,
        broadcastAudience: "admins_only",
      },
    });
    assert.equal(intent.statusCode, 200);

    const finalized = await callRadio(USERS.teacher1, {
      method: "POST",
      url: "/api/radio",
      body: {
        action: "finalize_voice_message",
        intentId: intent.json.intent.id,
        fileSizeBytes: 512,
        durationMs: 1800,
        broadcastAudience: "admins_only",
        audioBase64: Buffer.from("mock-audio-admins-only").toString("base64"),
      },
    });
    assert.equal(finalized.statusCode, 201);

    // 2. Verify RBAC-safe last_message_at + totalUnreadVoiceCount across Teacher 1, Admin, and Teacher 2
    const t1Boot = await callRadio(USERS.teacher1);
    const adminBoot = await callRadio(USERS.admin);
    const t2Boot = await callRadio(USERS.teacher2);

    const t1AdminsCh = t1Boot.json.channels.find((c) => c.id === teacherAdminsChId);
    const adminAdminsCh = adminBoot.json.channels.find((c) => c.id === teacherAdminsChId);
    const t2AdminsCh = t2Boot.json.channels.find((c) => c.id === teacherAdminsChId);

    assert.ok(t1AdminsCh?.last_message_at, "Sender Teacher 1 should see last_message_at on their own teacher_admins message");
    assert.ok(adminAdminsCh?.last_message_at, "Admin should see last_message_at on teacher_admins message");
    assert.ok(adminAdminsCh.unread_voice_count >= 1, "Admin should see unread voice count for teacher_admins message");
    assert.ok(adminBoot.json.totalUnreadVoiceCount >= 1, "Bootstrap must expose totalUnreadVoiceCount");
    assert.equal(
      t2AdminsCh?.last_message_at,
      null,
      "Fellow Teacher 2 MUST NOT see last_message_at for Teacher 1's Administrators Only broadcast"
    );
    assert.equal(
      t2AdminsCh?.unread_voice_count,
      0,
      "Fellow Teacher 2 MUST see 0 unread messages on teacher_admins"
    );

    // 3. Teacher 1 opens Private 1:1 with Teacher 2 and posts a voice message -> Teacher 2 gets last_message_at + unread count
    const privOpen = await callRadio(USERS.teacher1, {
      method: "POST",
      url: "/api/radio",
      body: { action: "open_private", targetUserId: USERS.teacher2.id },
    });
    assert.equal(privOpen.statusCode, 200);
    const privChId = privOpen.json.channel.id;

    const privIntent = await callRadio(USERS.teacher1, {
      method: "POST",
      url: "/api/radio",
      body: {
        action: "create_upload_intent",
        channelId: privChId,
        mimeType: "audio/webm",
        fileSizeBytes: 512,
        durationMs: 1400,
      },
    });
    assert.equal(privIntent.statusCode, 200);
    const privFin = await callRadio(USERS.teacher1, {
      method: "POST",
      url: "/api/radio",
      body: {
        action: "finalize_voice_message",
        intentId: privIntent.json.intent.id,
        fileSizeBytes: 512,
        durationMs: 1400,
        audioBase64: Buffer.from("mock-audio-private-1to1").toString("base64"),
      },
    });
    assert.equal(privFin.statusCode, 201);

    const t2BootAfterPriv = await callRadio(USERS.teacher2);
    const t2PrivCh = t2BootAfterPriv.json.channels.find((c) => c.id === privChId);
    assert.ok(t2PrivCh?.last_message_at, "Teacher 2 must receive last_message_at on active private channel");
    assert.equal(t2PrivCh?.unread_voice_count, 1);
    assert.ok(t2BootAfterPriv.json.totalUnreadVoiceCount >= 1);

    // 4. Tactile haptic helper fires on PTT start/stop without breaking when navigator.vibrate is present
    const vibrateCalls = [];
    const origNav = globalThis.navigator;
    Object.defineProperty(globalThis, "navigator", {
      value: { vibrate: (p) => { vibrateCalls.push(p); return true; } },
      configurable: true,
    });
    try {
      const engine = createRadioEngine({
        getSchoolId: () => SCHOOL_M,
        getUserId: () => USERS.teacher1.id,
        getAccessToken: async () => makeJwt(USERS.teacher1.id),
        apiFetch: async (url, opts = {}) => {
          const parsedBody = opts.body ? JSON.parse(opts.body) : undefined;
          const out = await callRadio(USERS.teacher1, { method: opts.method || "GET", url, body: parsedBody });
          return { ok: out.statusCode >= 200 && out.statusCode < 300, status: out.statusCode, json: async () => out.json };
        },
        getUserMediaFn: async () => ({
          getTracks: () => [{ readyState: "live", stop: () => {} }],
          getAudioTracks: () => [],
        }),
        mediaRecorderFactory: () => {
          const rec = {
            state: "inactive",
            start() { this.state = "recording"; },
            stop() { this.state = "inactive"; this.onstop?.(); },
          };
          return rec;
        },
      });
      await engine.start();
      const selAll = await engine.selectTeacherBroadcastAudience("all_staff");
      assert.equal(selAll.ok, true);
      const started = await engine.startTransmission(selAll.channel.id, { broadcastAudience: "all_staff" });
      assert.equal(started.ok, true);
      await engine.stopTransmission({ abort: true });
      engine.stop();
      assert.ok(vibrateCalls.includes(25), "PTT floor grant should trigger 25ms tactile haptic pulse");
      assert.ok(vibrateCalls.includes(15), "PTT release should trigger 15ms tactile haptic pulse");
    } finally {
      Object.defineProperty(globalThis, "navigator", { value: origNav, configurable: true });
    }
  } finally {
    globalThis.fetch = origFetch;
  }

  // 5. Frontend Mobile Teacher Ergonomics UI & CSS Contracts
  const uiSrc = fs.readFileSync(path.resolve("src/radio-ui.js"), "utf8");
  assert.match(uiSrc, /id="sfRadioQuickStrip"/, "Radio UI must render one-tap quick switch strip");
  assert.match(uiSrc, /id="sfRadioMobileRailToggle"/, "Radio UI must provide collapsible mobile Channels & Staff drawer toggle");
  assert.match(uiSrc, /id="sfRadioQuickBusyBtn"/, "Radio UI must provide one-tap In Class availability toggle");
  assert.match(uiSrc, /id="sfRadioPlaybackRateBtn"/, "Radio UI must provide 1x/1.25x/1.5x playback speed control");
  assert.match(uiSrc, /id="sfRadioPlayNextUnreadBtn"/, "Radio UI must provide Play Unread sequential queue button");
  assert.match(uiSrc, /data-radio-quick-audience="all_staff"/, "Quick strip must provide one-tap All Staff audience shortcut");
  assert.match(uiSrc, /addEventListener\("contextmenu"/, "PTT button must suppress Android long-press context menu");

  const cssSrc = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.match(cssSrc, /\.sf-radio-stage\s*\{[^}]*order:\s*-1;/, "Mobile CSS must place PTT stage first before channel rail");
  assert.match(cssSrc, /\.sf-radio-rail\.is-mobile-open\s*\{[^}]*display:\s*flex;/, "Mobile CSS must toggle channel rail cleanly");
  assert.match(cssSrc, /\.sf-radio-ptt-btn\s*\{[^}]*width:\s*156px;/, "Mobile CSS must enlarge Hold-to-Talk button to 156px");
  assert.match(cssSrc, /:root\.dark \.sf-radio-quick-strip/, "Dark mode must style quick strip with high contrast");

  // 6. Zero new SQL migrations check (must remain exactly 60 local migrations)
  const migrationFiles = fs
    .readdirSync(path.resolve("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"));
  assert.equal(migrationFiles.length, 60, "Zero new SQL migrations may be added in this ergonomics pass");
});

// ---------------------------------------------------------------------------
// Test 89: Parent Portal Mobile Daily Briefing, Quick Actions & Streamlined Fees
// ---------------------------------------------------------------------------
test("89. Parent Portal mobile daily briefing, broadcast/rejected-proof alerts, streamlined fees flow & zero new migrations", () => {
  const todayIso = "2026-12-31";
  const children = [
    { id: "stu-1", full_name: "Amara Okafor", class_id: "cls-1", class_name: "JSS 2A" },
    { id: "stu-2", full_name: "Chidi Okafor", class_id: "cls-2", class_name: "Primary 5B" },
  ];
  const attendance = [
    { student_id: "stu-1", status: "present", session: { attendance_date: todayIso } },
    { student_id: "stu-2", status: "late", session: { attendance_date: todayIso } },
    { student_id: "stu-1", status: "absent", session: { attendance_date: "2026-12-30" } },
  ];
  const homework = [
    { id: "hw-1", class_id: "cls-1", subject: "Mathematics", title: "Algebra Worksheet", due_date: todayIso },
    { id: "hw-2", class_id: "cls-2", subject: "English", title: "Essay Draft", due_date: "2026-12-29" },
  ];
  const homeworkSubmissions = [];
  const fees = [
    { id: "fee-1", student_id: "stu-1", academic_year: "2026/2027", term: "First Term", amount_due: 85000, amount_paid: 85000 },
    { id: "fee-2", student_id: "stu-2", academic_year: "2026/2027", term: "First Term", amount_due: 60000, amount_paid: 20000 },
  ];
  const proofs = [
    { id: "pr-1", student_id: "stu-2", status: "rejected", rejection_reason: "Reference not found on statement" },
    { id: "pr-2", student_id: "stu-2", status: "pending" },
  ];
  const announcements = [
    { id: "ann-1", title: "Mid-Term Break Notice", active: true, is_read_by_me: false, severity: "info" },
    { id: "ann-2", title: "Already Read", active: true, is_read_by_me: true, severity: "info" },
  ];
  const meetings = [
    { id: "mtg-1", student_id: "stu-2", title: "PTA Check-in", status: "live" },
  ];
  const radioSummary = {
    isLive: false,
    unreadCount: 2,
    totalCount: 3,
    latestBroadcast: { id: "vm-1", senderName: "Principal Ade", isEmergency: false },
  };

  // 1. All-children daily briefing accuracy
  const allBrief = buildParentTodayBriefing({
    children,
    selectedChildId: "all",
    attendance,
    homework,
    homeworkSubmissions,
    fees,
    proofs,
    announcements,
    meetings,
    radioSummary,
    todayIso,
  });
  assert.equal(allBrief.perChildToday.length, 2);
  assert.equal(allBrief.perChildToday[0].todayAttendanceStatus, "present");
  assert.equal(allBrief.perChildToday[0].dueTodayHomeworkCount, 1);
  assert.equal(allBrief.perChildToday[0].outstandingFee, 0);
  assert.equal(allBrief.perChildToday[1].todayAttendanceStatus, "late");
  assert.equal(allBrief.perChildToday[1].overdueHomeworkCount, 1);
  assert.equal(allBrief.perChildToday[1].outstandingFee, 40000);
  assert.equal(allBrief.perChildToday[1].rejectedProofCount, 1);
  assert.equal(allBrief.perChildToday[1].pendingProofCount, 1);
  assert.equal(allBrief.counts.unreadAnnouncements, 1);
  assert.equal(allBrief.counts.unreadBroadcasts, 2);
  assert.equal(allBrief.counts.liveMeetings, 1);
  assert.equal(allBrief.counts.totalOutstanding, 40000);
  assert.equal(allBrief.counts.totalUpdatesCount, 4); // 1 notice + 2 unread broadcasts + 1 live meeting
  assert.equal(allBrief.firstUnpaidFee?.id, "fee-2");
  assert.equal(allBrief.firstUnpaidFee?.balance, 40000);

  // 2. Strict single-child scoping (no cross-child leakage for fees, proofs, or homework)
  const child1Brief = buildParentTodayBriefing({
    children,
    selectedChildId: "stu-1",
    attendance,
    homework,
    homeworkSubmissions,
    fees,
    proofs,
    announcements,
    meetings,
    radioSummary,
    todayIso,
  });
  assert.equal(child1Brief.perChildToday.length, 1);
  assert.equal(child1Brief.counts.totalOutstanding, 0);
  assert.equal(child1Brief.counts.rejectedProofs, 0);
  assert.equal(child1Brief.counts.overdueHomework, 0);
  assert.equal(child1Brief.firstUnpaidFee, null);

  // 3. Actionable alerts surface unread/live broadcasts & rejected transfer proofs while staying backwards compatible
  const alerts = buildParentActionableAlerts({
    children,
    selectedChildId: "all",
    fees,
    proofs,
    attendance,
    homework,
    homeworkSubmissions,
    announcements,
    meetings,
    radioSummary: { isLive: true, unreadCount: 1, latestBroadcast: { speakerName: "Principal Ade", isEmergency: true } },
    todayIso,
  });
  assert.equal(alerts[0].id, "school_broadcast");
  assert.equal(alerts[0].severity, "urgent");
  assert.equal(alerts[0].tab, "radio");
  assert.ok(alerts.some((a) => a.id === "rejected_transfer_proof" && a.tab === "fees" && a.severity === "urgent"));

  // Backwards compatibility when optional radioSummary and proofs are omitted
  const legacyAlerts = buildParentActionableAlerts({
    children,
    selectedChildId: "stu-1",
    fees,
    attendance,
    homework,
    homeworkSubmissions,
    announcements,
    meetings,
    todayIso,
  });
  assert.equal(legacyAlerts.some((a) => a.id === "school_broadcast"), false);
  assert.equal(legacyAlerts.some((a) => a.id === "rejected_transfer_proof"), false);

  // 4. Parent Portal HTML, JS, Radio Receiver & CSS Contracts (plus PDF receipt currency bug fix)
  const parentHtml = fs.readFileSync(path.resolve("parent.html"), "utf8");
  assert.match(parentHtml, /id="parentMobileFeesBadge"/);
  assert.match(parentHtml, /id="parentMobileMenuBadge"/);

  const parentJs = fs.readFileSync(path.resolve("src/parent.js"), "utf8");
  assert.match(parentJs, /id="parentQuickActionsBar"/);
  assert.match(parentJs, /id="parentTodayBriefing"/);
  assert.match(parentJs, /data-jump-pay-fee=/);
  assert.match(parentJs, /id="copyParentBankAcctBtn"/);
  assert.match(parentJs, /data-proof-amount-preset=/);
  assert.match(parentJs, /sf_parent_last_payer/);
  assert.match(parentJs, /currencyCode:parentSchoolCurrency\?\.code\|\|'NGN'/);
  assert.doesNotMatch(parentJs, /currencyCode:schoolCurrency\|\|'NGN'/, "Undefined schoolCurrency ReferenceError must stay fixed");

  const radioUiJs = fs.readFileSync(path.resolve("src/radio-ui.js"), "utf8");
  assert.match(radioUiJs, /id="sfParentRadioPlayUnreadBtn"/);
  assert.match(radioUiJs, /id="sfParentRadioSpeedBtn"/);
  assert.match(radioUiJs, /sf_parent_radio_speed/);
  assert.match(radioUiJs, /onSummaryChange/);
  // Confirm parent receiver remains strictly receive-only (no transmit button inside mountParentRadioReceiver)
  const parentReceiverSection = radioUiJs.slice(radioUiJs.indexOf("export function mountParentRadioReceiver"));
  assert.doesNotMatch(parentReceiverSection, /sfRadioPttBtn|startTransmission|createChannel/i);

  const cssSrc = fs.readFileSync(path.resolve("src/schoolflow.css"), "utf8");
  assert.match(cssSrc, /\.sf-parent-quick-bar/);
  assert.match(cssSrc, /\.sf-parent-briefing-card/);
  assert.match(cssSrc, /\.sf-mobile-nav-badge/);
  assert.match(cssSrc, /:root\.dark \.sf-parent-quick-btn/);

  // 5. Zero new SQL migrations check (must remain exactly 60 local migrations)
  const migrationFiles = fs
    .readdirSync(path.resolve("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"));
  assert.equal(migrationFiles.length, 60, "Zero new SQL migrations may be added in Parent Portal upgrade");
});

test("90. SchoolFlow Radio: Online listeners hear live audio across channels, on newly created channels, and under WebRTC NAT/firewall failures", async () => {
  __resetFallbackRadioForTests();

  const SCHOOL_ID = "00000000-0000-4000-8000-000000000901";
  const USER_A = { id: "00000000-0000-4000-8000-000000000911", schoolId: SCHOOL_ID, role: "teacher", name: "Mr. Samuel Okoro", fullName: "Mr. Samuel Okoro" };
  const USER_B = { id: "00000000-0000-4000-8000-000000000912", schoolId: SCHOOL_ID, role: "teacher", name: "Mrs. Grace Bello", fullName: "Mrs. Grace Bello" };
  const ALL_STAFF = [USER_A, USER_B];

  // Shared in-memory Realtime pub/sub bus (private channels intentionally fail once to verify realtimeUsePrivate fallback persistence!)
  const topicSubscribers = new Map();
  let privateRejectOnce = true;
  function createMockRealtimeDb(myUserId) {
    return {
      realtime: { setAuth() {} },
      channel(topic, opts = {}) {
        const isPriv = Boolean(opts?.config?.private);
        const entry = { topic, userId: myUserId, handlers: [], pgHandlers: [], presence: {} };
        const api = {
          on(type, filter, cb) {
            if (type === "postgres_changes") entry.pgHandlers.push({ filter, cb });
            else entry.handlers.push({ type, filter, cb });
            return api;
          },
          subscribe(cb) {
            if (isPriv && privateRejectOnce) {
              privateRejectOnce = false;
              setTimeout(() => cb?.("CHANNEL_ERROR"), 2);
              return api;
            }
            if (!topicSubscribers.has(topic)) topicSubscribers.set(topic, new Set());
            topicSubscribers.get(topic).add(entry);
            setTimeout(() => cb?.("SUBSCRIBED"), 2);
            return api;
          },
          async send({ type, event, payload }) {
            const subs = topicSubscribers.get(topic);
            if (!subs) return;
            for (const sub of [...subs]) {
              if (sub.userId === myUserId) continue;
              for (const h of sub.handlers) {
                if (h.type === type && h.filter?.event === event) {
                  h.cb({ payload });
                }
              }
            }
          },
          async track(p) {
            entry.presence = p;
          },
          presenceState() {
            const out = {};
            const subs = topicSubscribers.get(topic) || new Set();
            for (const s of subs) {
              if (s.presence?.userId) out[s.presence.userId] = [s.presence];
            }
            return out;
          },
        };
        entry.api = api;
        return api;
      },
      removeChannel(chApi) {
        for (const subs of topicSubscribers.values()) {
          for (const s of [...subs]) {
            if (s.api === chApi) subs.delete(s);
          }
        }
      },
    };
  }

  function makeServerApiFetch(u) {
    return async (url, { method = "GET", body } = {}) => {
      const mockSupaFetch = async (supaUrl) => {
        const s = String(supaUrl);
        if (s.includes("/auth/v1/user")) {
          return jsonResponse({ id: u.id, email: `${u.id}@school.test`, user_metadata: { full_name: u.fullName } });
        }
        if (s.includes("/rest/v1/profiles?")) {
          if (s.includes(`id=eq.${u.id}`)) {
            return jsonResponse([{ id: u.id, school_id: u.schoolId, role: u.role, full_name: u.fullName }]);
          }
          return jsonResponse(ALL_STAFF.map((x) => ({ id: x.id, school_id: x.schoolId, role: x.role, full_name: x.fullName })));
        }
        if (s.includes("/rest/v1/school_memberships?")) {
          return jsonResponse([{ school_id: u.schoolId, role_key: u.role, status: "active" }]);
        }
        if (s.includes("/rest/v1/rpc/schoolflow_my_school_memberships")) {
          return jsonResponse([{ school_id: u.schoolId, school_role: u.role }]);
        }
        return jsonResponse({ code: "PGRST205", message: "Could not find the table in schema cache" }, 404);
      };

      const parsedBody = typeof body === "string" ? JSON.parse(body) : body;
      const out = await withMockFetch(mockSupaFetch, async () => {
        const res = makeRes();
        await handleRadioRequest(
          makeReq({
            method,
            url,
            token: "valid-bearer-token-9090909090",
            headers: { "x-schoolflow-school-id": u.schoolId },
            body: parsedBody,
          }),
          res
        );
        return res.out;
      });
      return new Response(JSON.stringify(out.json || {}), {
        status: out.statusCode || 200,
        headers: { "Content-Type": "application/json" },
      });
    };
  }

  let remoteTracksReceivedByB = 0;
  let simulateNatFailure = false;
  class MockRTCPeerConnection {
    constructor() {
      this.signalingState = "stable";
      this.connectionState = "new";
      this.iceConnectionState = "new";
      this.localDescription = null;
      this.remoteDescription = null;
      this.onicecandidate = null;
      this.ontrack = null;
      this.onconnectionstatechange = null;
      this.oniceconnectionstatechange = null;
    }
    addTrack() {}
    async createOffer() {
      return { type: "offer", sdp: "v=0-offer-90" };
    }
    async createAnswer() {
      return { type: "answer", sdp: "v=0-answer-90" };
    }
    async setLocalDescription(desc) {
      this.localDescription = desc;
      this.signalingState = desc.type === "offer" ? "have-local-offer" : "stable";
      setTimeout(() => {
        this.onicecandidate?.({ candidate: { candidate: "candidate:90 1 udp 123 192.0.2.1 54321 typ host", sdpMid: "0", sdpMLineIndex: 0 } });
      }, 3);
    }
    async setRemoteDescription(desc) {
      this.remoteDescription = desc;
      if (simulateNatFailure) {
        // Simulate strict firewall/NAT: ICE never reaches connected
        this.connectionState = "checking";
        this.iceConnectionState = "checking";
        return;
      }
      this.connectionState = "connected";
      this.iceConnectionState = "connected";
      this.onconnectionstatechange?.();
      this.oniceconnectionstatechange?.();
      if (desc.type === "offer") {
        const remoteStream = { id: "remote-stream-90", getTracks: () => [{ kind: "audio", readyState: "live" }] };
        remoteTracksReceivedByB += 1;
        this.ontrack?.({ streams: [remoteStream], track: remoteStream.getTracks()[0] });
      }
    }
    async addIceCandidate() {}
    close() {
      this.connectionState = "closed";
    }
  }

  class MockMediaRecorder {
    constructor(_stream, opts) {
      this.mimeType = opts?.mimeType || "audio/webm";
      this.state = "inactive";
      this.ondataavailable = null;
      this.onstop = null;
    }
    start() {
      this.state = "recording";
    }
    stop() {
      this.state = "inactive";
      const fakeBlob = new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x90])], { type: this.mimeType });
      this.ondataavailable?.({ data: fakeBlob });
      this.onstop?.();
    }
  }

  const createdTracksA = [];
  const makeMockMicStream = () => {
    const track = {
      kind: "audio",
      readyState: "live",
      stopped: false,
      stop() {
        this.stopped = true;
        this.readyState = "ended";
      },
    };
    createdTracksA.push(track);
    return {
      getTracks: () => [track],
      getAudioTracks: () => [track],
    };
  };

  const incomingAlertsB = [];
  const voiceEventsB = [];

  const engineA = createRadioEngine({
    db: createMockRealtimeDb(USER_A.id),
    getSchoolId: () => SCHOOL_ID,
    getUserId: () => USER_A.id,
    getAccessToken: async () => "jwt-90-a",
    apiFetch: makeServerApiFetch(USER_A),
    rtcpcFactory: () => new MockRTCPeerConnection(),
    getUserMediaFn: async () => makeMockMicStream(),
    mediaRecorderFactory: (s, o) => new MockMediaRecorder(s, o),
  });

  const engineB = createRadioEngine({
    db: createMockRealtimeDb(USER_B.id),
    getSchoolId: () => SCHOOL_ID,
    getUserId: () => USER_B.id,
    getAccessToken: async () => "jwt-90-b",
    apiFetch: makeServerApiFetch(USER_B),
    rtcpcFactory: () => new MockRTCPeerConnection(),
    getUserMediaFn: async () => makeMockMicStream(),
    mediaRecorderFactory: (s, o) => new MockMediaRecorder(s, o),
    onIncomingBroadcast: (payload) => incomingAlertsB.push(payload),
    onVoiceMessageReceived: (payload) => voiceEventsB.push(payload),
  });

  try {
    await engineA.start();
    await engineB.start();
    await new Promise((r) => setTimeout(r, 35));

    // Scenario 1: Speaker A creates a BRAND-NEW Private 1:1 channel with Listener B.
    // Listener B NEVER clicks that channel (stays on School-Wide Broadcast) and NEVER manually refreshes bootstrap!
    const privResp = await engineA.openPrivateChannel(USER_B.id);
    const privId = privResp.channelId;
    assert.ok(privId);
    assert.notEqual(engineB.getSnapshot().activeChannelId, privId, "Listener B must stay on a different channel");
    assert.equal(
      engineB.getSnapshot().channels.some((c) => c.id === privId),
      false,
      "Listener B does not have the brand-new private channel cached yet"
    );

    // Presence shows both staff online in the school
    engineA.__testSetOnlineUsers([USER_A.id, USER_B.id]);
    engineB.__testSetOnlineUsers([USER_A.id, USER_B.id]);

    const txLive = await engineA.startTransmission(privId);
    assert.equal(txLive.ok, true);
    assert.equal(txLive.transportMode, "webrtc");

    // Wait briefly for schoolChannel WebRTC offer -> auto-bootstrap -> answer -> ontrack
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(
      remoteTracksReceivedByB,
      1,
      "Listener B on another channel MUST receive Speaker A's live WebRTC audio track exactly once (deduplicated)"
    );
    assert.equal(engineB.getSnapshot().receivingFrom?.userId, USER_A.id);
    assert.ok(
      incomingAlertsB.some((a) => a.channelId === privId && a.speakerName === USER_A.name),
      "Listener B must be notified of the live speaker on the private channel"
    );

    // Release PTT -> mic stops, Listener B clears receivingFrom via schoolChannel floor-end, and ZERO clip is stored!
    await engineA.stopTransmission();
    await new Promise((r) => setTimeout(r, 35));
    assert.equal(engineB.getSnapshot().receivingFrom, null, "schoolChannel floor-end must clear receivingFrom for off-channel listeners");
    assert.equal(createdTracksA.every((t) => t.stopped), true, "All mic tracks must stop immediately on release");
    const msgsAfterHealthyWebrtc = await engineA.loadMessages(privId);
    assert.equal(msgsAfterHealthyWebrtc.length, 0, "Healthy connected WebRTC PTT must NEVER upload a recording");

    // Scenario 2: NAT/Firewall blocks WebRTC ICE on a short 400ms PTT burst -> automatic standby burst relay delivers audio!
    simulateNatFailure = true;
    const txNat = await engineA.startTransmission(privId);
    assert.equal(txNat.ok, true);
    assert.equal(txNat.transportMode, "webrtc");
    await new Promise((r) => setTimeout(r, 400));
    await engineA.stopTransmission();
    await new Promise((r) => setTimeout(r, 60));

    const msgsAfterNatFailure = await engineA.loadMessages(privId);
    assert.equal(msgsAfterNatFailure.length, 1, "Unconnected WebRTC PTT burst must automatically relay via standby PTT burst");
    assert.equal(msgsAfterNatFailure[0].message_kind, "ptt_burst");
    assert.equal(
      engineA.getSnapshot().webrtcFallbackActive,
      true,
      "Channel must remember ICE failure so subsequent bursts relay immediately"
    );
    assert.ok(
      voiceEventsB.some((v) => v.messageId === msgsAfterNatFailure[0].id && v.messageKind === "ptt_burst"),
      "Online Listener B must immediately receive the relayed burst clip"
    );

    // Scenario 3: Auto-play deduplication + skipLocalPlay prevents double-audio playback
    const relayedMsgId = msgsAfterNatFailure[0].id;
    const origAudio = globalThis.Audio;
    let audioConstructCount = 0;
    globalThis.Audio = class MockAudio {
      constructor(url) {
        audioConstructCount += 1;
        this.src = url;
        this.muted = false;
        this.volume = 1;
      }
      play() {
        return Promise.resolve();
      }
    };
    try {
      const dupRes = await engineB.playSignedVoiceMessage(relayedMsgId, { auto: true });
      assert.equal(dupRes.duplicate, true, "Already auto-played burst clip must not double-play on duplicate event");
      const beforeSkip = audioConstructCount;
      const manualRes = await engineB.playSignedVoiceMessage(relayedMsgId, { auto: false, skipLocalPlay: true });
      assert.ok(manualRes.playbackUrl, "skipLocalPlay must still return signed playbackUrl for UI audio controller");
      assert.equal(audioConstructCount, beforeSkip, "skipLocalPlay: true must NOT spawn a duplicate engine Audio instance");
    } finally {
      globalThis.Audio = origAudio;
    }

    // Scenario 4: UI & Engine contracts + Zero new SQL migrations
    const radioUiSrc = fs.readFileSync(path.resolve("src/radio-ui.js"), "utf8");
    assert.match(radioUiSrc, /skipLocalPlay:\s*true/, "radio-ui.js must pass skipLocalPlay: true to avoid double playback");
    assert.match(radioUiSrc, /data-radio-alert-unlock="1"/, "Staff global alert bar must expose 1-tap Enable Audio unlock button");
    assert.match(radioUiSrc, /data-parent-radio-unlock="1"/, "Parent global alert bar must expose 1-tap Enable Audio unlock button");

    const radioEngineSrc = fs.readFileSync(path.resolve("src/radio-engine.js"), "utf8");
    assert.match(radioEngineSrc, /function sendWebrtcSignal/, "radio-engine.js must route WebRTC signaling over school + channel topics");
    assert.match(radioEngineSrc, /function ensureChannelKnown/, "radio-engine.js must auto-bootstrap newly created channels on incoming signals");
    assert.match(radioEngineSrc, /primeAudioOnUserGesture/, "radio-engine.js must prime & unlock audio on user gesture");

    const migrationFiles = fs
      .readdirSync(path.resolve("supabase/migrations"))
      .filter((f) => f.endsWith(".sql"));
    assert.equal(migrationFiles.length, 60, "Zero new SQL migrations may be added for Radio live audio fix");
  } finally {
    engineA.stop();
    engineB.stop();
  }
});







