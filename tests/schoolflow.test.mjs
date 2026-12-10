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
