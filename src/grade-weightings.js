// Shared Grade Weightings Helpers (Zero-Cost, Used by Staff Portal, Parent Portal & API)
// Allows teachers and administrators to configure per-class percentages for:
//   Tests % + Homework % + Exams % = 100%
// Maps seamlessly to student_results (ca_max = testsPct + homeworkPct, exam_max = examsPct)
// with zero breaking changes to existing score records.

export const DEFAULT_GRADE_WEIGHTING = Object.freeze({
  testsPct: 20,
  homeworkPct: 20,
  examsPct: 60,
});

export const GRADE_WEIGHTING_PRESETS = Object.freeze([
  {
    id: "ng-standard",
    label: "20 / 20 / 60",
    caption: "Nigerian Standard (40% CA)",
    testsPct: 20,
    homeworkPct: 20,
    examsPct: 60,
  },
  {
    id: "exam-focused",
    label: "20 / 10 / 70",
    caption: "Exam-Focused (30% CA)",
    testsPct: 20,
    homeworkPct: 10,
    examsPct: 70,
  },
  {
    id: "balanced-ca",
    label: "15 / 15 / 70",
    caption: "Balanced CA (30% CA)",
    testsPct: 15,
    homeworkPct: 15,
    examsPct: 70,
  },
  {
    id: "traditional",
    label: "10 / 10 / 80",
    caption: "Traditional (20% CA)",
    testsPct: 10,
    homeworkPct: 10,
    examsPct: 80,
  },
  {
    id: "continuous",
    label: "25 / 25 / 50",
    caption: "Continuous Heavy (50% CA)",
    testsPct: 25,
    homeworkPct: 25,
    examsPct: 50,
  },
]);

function toWholePct(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return NaN;
  return Math.round(num);
}

export function normalizeGradeWeighting(raw) {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_GRADE_WEIGHTING, isDefault: true };
  }
  const testsPct = toWholePct(raw.tests_pct ?? raw.testsPct);
  const homeworkPct = toWholePct(raw.homework_pct ?? raw.homeworkPct);
  const examsPct = toWholePct(raw.exams_pct ?? raw.examsPct);
  if (
    !Number.isInteger(testsPct) ||
    !Number.isInteger(homeworkPct) ||
    !Number.isInteger(examsPct) ||
    testsPct < 0 ||
    homeworkPct < 0 ||
    examsPct < 0 ||
    testsPct > 100 ||
    homeworkPct > 100 ||
    examsPct > 100 ||
    testsPct + homeworkPct + examsPct !== 100
  ) {
    return { ...DEFAULT_GRADE_WEIGHTING, isDefault: true };
  }
  return {
    testsPct,
    homeworkPct,
    examsPct,
    isDefault:
      testsPct === DEFAULT_GRADE_WEIGHTING.testsPct &&
      homeworkPct === DEFAULT_GRADE_WEIGHTING.homeworkPct &&
      examsPct === DEFAULT_GRADE_WEIGHTING.examsPct &&
      !raw.id &&
      !raw.updated_at,
    id: raw.id || null,
    classId: raw.class_id || raw.classId || null,
    updatedByName: raw.updated_by_name || raw.updatedByName || null,
    updatedAt: raw.updated_at || raw.updatedAt || null,
  };
}

export function validateGradeWeighting(input) {
  const testsPct = toWholePct(input?.testsPct ?? input?.tests_pct);
  const homeworkPct = toWholePct(input?.homeworkPct ?? input?.homework_pct);
  const examsPct = toWholePct(input?.examsPct ?? input?.exams_pct);

  if (
    !Number.isInteger(testsPct) ||
    !Number.isInteger(homeworkPct) ||
    !Number.isInteger(examsPct)
  ) {
    return {
      ok: false,
      total: NaN,
      delta: NaN,
      error: "Enter whole percentage numbers for Tests, Homework, and Exams.",
    };
  }
  if (testsPct < 0 || homeworkPct < 0 || examsPct < 0) {
    return {
      ok: false,
      total: testsPct + homeworkPct + examsPct,
      delta: 100 - (testsPct + homeworkPct + examsPct),
      error: "Percentages cannot be negative.",
    };
  }
  if (testsPct > 100 || homeworkPct > 100 || examsPct > 100) {
    return {
      ok: false,
      total: testsPct + homeworkPct + examsPct,
      delta: 100 - (testsPct + homeworkPct + examsPct),
      error: "Each category percentage must be between 0% and 100%.",
    };
  }
  const total = testsPct + homeworkPct + examsPct;
  const delta = 100 - total;
  if (total !== 100) {
    const action = delta > 0 ? `add ${delta}%` : `reduce by ${Math.abs(delta)}%`;
    return {
      ok: false,
      testsPct,
      homeworkPct,
      examsPct,
      total,
      delta,
      error: `Total is ${total}% — ${action} so Tests + Homework + Exams equals 100%.`,
    };
  }
  return {
    ok: true,
    testsPct,
    homeworkPct,
    examsPct,
    caMax: testsPct + homeworkPct,
    examMax: examsPct,
    total: 100,
    delta: 0,
    error: "",
  };
}

export function computeCaAndExamMax(weighting) {
  const w = normalizeGradeWeighting(weighting);
  return {
    testsMax: w.testsPct,
    homeworkMax: w.homeworkPct,
    caMax: w.testsPct + w.homeworkPct,
    examMax: w.examsPct,
  };
}

export function computeWeightedExample({ testsScorePct = 80, homeworkScorePct = 90, examScorePct = 75, weighting } = {}) {
  const w = normalizeGradeWeighting(weighting);
  const tEarn = Math.round(((Math.max(0, Math.min(100, Number(testsScorePct) || 0)) / 100) * w.testsPct) * 10) / 10;
  const hEarn = Math.round(((Math.max(0, Math.min(100, Number(homeworkScorePct) || 0)) / 100) * w.homeworkPct) * 10) / 10;
  const eEarn = Math.round(((Math.max(0, Math.min(100, Number(examScorePct) || 0)) / 100) * w.examsPct) * 10) / 10;
  const total = Math.round((tEarn + hEarn + eEarn) * 10) / 10;
  return {
    testsEarned: tEarn,
    homeworkEarned: hEarn,
    examsEarned: eEarn,
    caEarned: Math.round((tEarn + hEarn) * 10) / 10,
    total,
  };
}

export function formatWeightingSummary(weighting) {
  const w = normalizeGradeWeighting(weighting);
  return `Tests ${w.testsPct}% · Homework ${w.homeworkPct}% · Exams ${w.examsPct}%`;
}

export function renderWeightingBarHtml(weighting) {
  const w = normalizeGradeWeighting(weighting);
  return (
    `<div class="sf-gw-bar" role="img" aria-label="Grade weighting split: Tests ${w.testsPct} percent, Homework ${w.homeworkPct} percent, Exams ${w.examsPct} percent">` +
    (w.testsPct > 0
      ? `<div class="sf-gw-seg sf-gw-seg-tests" style="width:${w.testsPct}%" title="Tests: ${w.testsPct}%"></div>`
      : "") +
    (w.homeworkPct > 0
      ? `<div class="sf-gw-seg sf-gw-seg-homework" style="width:${w.homeworkPct}%" title="Homework: ${w.homeworkPct}%"></div>`
      : "") +
    (w.examsPct > 0
      ? `<div class="sf-gw-seg sf-gw-seg-exams" style="width:${w.examsPct}%" title="Exams: ${w.examsPct}%"></div>`
      : "") +
    `</div>`
  );
}

// Local client cache so class weightings remain immediately responsive across tab switches
// even before the Supabase migration is applied.
const STORAGE_PREFIX = "schoolflow_grade_weightings_v1:";

export function loadCachedSchoolWeightings(schoolId) {
  if (!schoolId || typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + schoolId);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCachedClassWeighting(schoolId, classId, weighting) {
  if (!schoolId || !classId || typeof window === "undefined" || !window.localStorage) return;
  try {
    const map = loadCachedSchoolWeightings(schoolId);
    if (!weighting) {
      delete map[classId];
    } else {
      const w = normalizeGradeWeighting(weighting);
      map[classId] = {
        class_id: classId,
        tests_pct: w.testsPct,
        homework_pct: w.homeworkPct,
        exams_pct: w.examsPct,
        updated_by_name: w.updatedByName || null,
        updated_at: w.updatedAt || new Date().toISOString(),
      };
    }
    window.localStorage.setItem(STORAGE_PREFIX + schoolId, JSON.stringify(map));
  } catch {
    // Ignore quota/private-mode storage errors
  }
}

export function mergeWeightingRecords(serverRows = [], cachedMap = {}) {
  const byClass = new Map();
  if (cachedMap && typeof cachedMap === "object") {
    for (const [cid, row] of Object.entries(cachedMap)) {
      if (cid && row) byClass.set(cid, { ...row, class_id: cid });
    }
  }
  for (const row of Array.isArray(serverRows) ? serverRows : []) {
    if (row?.class_id) byClass.set(row.class_id, row);
  }
  return byClass;
}
