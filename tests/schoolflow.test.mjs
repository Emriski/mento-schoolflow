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



