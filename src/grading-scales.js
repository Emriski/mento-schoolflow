// Shared School Grading Scale Configuration Helpers (Zero-Cost)
// Supports Nigerian Standard (A-F), WAEC/NECO (A1-F9), Distinction (A-F 75+), and custom bands.

export const GRADING_SCALE_PRESETS = Object.freeze([
  {
    id: "ng-standard",
    name: "Nigerian Standard (A–F)",
    bands: [
      { grade: "A", minPct: 70, remark: "Excellent" },
      { grade: "B", minPct: 60, remark: "Very Good" },
      { grade: "C", minPct: 50, remark: "Credit" },
      { grade: "D", minPct: 45, remark: "Pass" },
      { grade: "E", minPct: 40, remark: "Fair" },
      { grade: "F", minPct: 0, remark: "Fail" },
    ],
  },
  {
    id: "waec-a1-f9",
    name: "WAEC / NECO (A1–F9)",
    bands: [
      { grade: "A1", minPct: 75, remark: "Excellent" },
      { grade: "B2", minPct: 70, remark: "Very Good" },
      { grade: "B3", minPct: 65, remark: "Good" },
      { grade: "C4", minPct: 60, remark: "Credit" },
      { grade: "C5", minPct: 55, remark: "Credit" },
      { grade: "C6", minPct: 50, remark: "Credit" },
      { grade: "D7", minPct: 45, remark: "Pass" },
      { grade: "E8", minPct: 40, remark: "Pass" },
      { grade: "F9", minPct: 0, remark: "Fail" },
    ],
  },
  {
    id: "distinction-75",
    name: "Distinction Scale (A = 75%+)",
    bands: [
      { grade: "A", minPct: 75, remark: "Distinction" },
      { grade: "B", minPct: 65, remark: "Very Good" },
      { grade: "C", minPct: 55, remark: "Good" },
      { grade: "D", minPct: 45, remark: "Pass" },
      { grade: "E", minPct: 40, remark: "Weak Pass" },
      { grade: "F", minPct: 0, remark: "Fail" },
    ],
  },
]);

export const DEFAULT_GRADING_SCALE = GRADING_SCALE_PRESETS[0];

export function validateGradingScale(input) {
  const rawBands = Array.isArray(input?.bands ?? input?.bands_json ?? input)
    ? (input?.bands ?? input?.bands_json ?? input)
    : [];
  if (rawBands.length < 2 || rawBands.length > 12) {
    return { ok: false, error: "Provide between 2 and 12 grade bands." };
  }

  const normalized = [];
  const seenGrades = new Set();
  for (const item of rawBands) {
    const grade = String(item?.grade || "").trim().toUpperCase().slice(0, 8);
    const minPct = Number(item?.minPct ?? item?.min_pct);
    const remark = String(item?.remark || "").trim().slice(0, 60);
    if (!grade) return { ok: false, error: "Every grade band needs a grade label (e.g. A, B, C)." };
    if (seenGrades.has(grade)) return { ok: false, error: `Duplicate grade label "${grade}".` };
    if (!Number.isFinite(minPct) || minPct < 0 || minPct > 100) {
      return { ok: false, error: `Minimum percentage for "${grade}" must be between 0 and 100.` };
    }
    seenGrades.add(grade);
    normalized.push({ grade, minPct: Math.round(minPct * 10) / 10, remark: remark || grade });
  }

  normalized.sort((a, b) => b.minPct - a.minPct);

  for (let i = 1; i < normalized.length; i++) {
    if (normalized[i].minPct >= normalized[i - 1].minPct) {
      return {
        ok: false,
        error: `Band cutoffs must be strictly unique (${normalized[i - 1].grade} and ${normalized[i].grade} share ${normalized[i].minPct}%).`,
      };
    }
  }
  if (normalized[normalized.length - 1].minPct !== 0) {
    return { ok: false, error: "The lowest grade band must start at 0% so every score receives a grade." };
  }

  return {
    ok: true,
    scaleName: String(input?.scaleName ?? input?.scale_name ?? "Custom Grading Scale").trim().slice(0, 80) || "Custom Grading Scale",
    bands: normalized,
    error: "",
  };
}

export function normalizeGradingScale(raw) {
  if (!raw) {
    return {
      scaleName: DEFAULT_GRADING_SCALE.name,
      bands: DEFAULT_GRADING_SCALE.bands.map((b) => ({ ...b })),
      isDefault: true,
    };
  }
  const check = validateGradingScale(raw);
  if (!check.ok) {
    return {
      scaleName: DEFAULT_GRADING_SCALE.name,
      bands: DEFAULT_GRADING_SCALE.bands.map((b) => ({ ...b })),
      isDefault: true,
    };
  }
  return {
    scaleName: check.scaleName,
    bands: check.bands,
    isDefault: false,
    updatedByName: raw.updated_by_name || raw.updatedByName || null,
    updatedAt: raw.updated_at || raw.updatedAt || null,
  };
}

export function gradeForPercentage(pct, scaleOrBands) {
  const n = Number(pct);
  if (!Number.isFinite(n)) return "—";
  const bands = Array.isArray(scaleOrBands)
    ? scaleOrBands
    : normalizeGradingScale(scaleOrBands).bands;
  for (const band of bands) {
    if (n >= Number(band.minPct)) return band.grade;
  }
  return bands[bands.length - 1]?.grade || "F";
}

export function formatGradingScaleSummary(scale) {
  const norm = normalizeGradingScale(scale);
  return norm.bands.map((b) => `${b.grade} ${b.minPct}%+`).join(" · ");
}

const SCALE_STORAGE_PREFIX = "schoolflow_grading_scale_v1:";

export function loadCachedGradingScale(schoolId) {
  if (!schoolId || typeof window === "undefined" || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(SCALE_STORAGE_PREFIX + schoolId);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function saveCachedGradingScale(schoolId, scale) {
  if (!schoolId || typeof window === "undefined" || !window.localStorage) return;
  try {
    if (!scale) window.localStorage.removeItem(SCALE_STORAGE_PREFIX + schoolId);
    else window.localStorage.setItem(SCALE_STORAGE_PREFIX + schoolId, JSON.stringify(scale));
  } catch {
    // Ignore storage quota issues
  }
}
