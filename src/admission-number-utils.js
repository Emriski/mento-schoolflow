// Pure utilities for SchoolFlow Custom Admission Number Configuration.
// Shared across browser UI preview/validation, server API handlers, and automated tests.

export const ADMISSION_SEPARATORS = [
  { value: "/", label: "Slash (/)" },
  { value: "-", label: "Hyphen (-)" },
  { value: "", label: "No separator" },
];

export const ADMISSION_RESET_POLICIES = [
  {
    value: "academic_year",
    label: "Reset numbering every academic year",
    description:
      "Sequential numbering starts fresh from your starting number whenever your school moves to a new configured academic year (e.g., 2026/2027 → 2027/2028). Previous years' numbers are permanently preserved.",
  },
  {
    value: "continuous",
    label: "Continue numbering permanently",
    description:
      "Sequential numbering continues indefinitely across academic years without resetting, ensuring one uninterrupted sequence for the entire history of the school.",
  },
];

export const DEFAULT_ADMISSION_NUMBER_CONFIG = Object.freeze({
  prefix: "SF",
  includeYear: true,
  yearFormat: "YYYY",
  startingNumber: 1,
  numberLength: 3,
  separator: "/",
  resetPolicy: "academic_year",
  academicYear: "",
});

const PREFIX_RE = /^[A-Z0-9]{1,12}$/;
const ACADEMIC_YEAR_RE = /^(\d{4})(?:\/(\d{4}))?$/;

/**
 * Derive default academic year label using Sept-Aug school calendar if not configured.
 */
export function getDefaultAcademicYearLabel(date = new Date()) {
  const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const startYear = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1;
  return `${startYear}/${startYear + 1}`;
}

/**
 * Normalize an academic year string (e.g. "2026/2027" or "2026").
 */
export function normalizeAcademicYearLabel(raw, fallbackDate = new Date()) {
  const cleaned = String(raw || "").trim().replace(/\s+/g, "");
  if (ACADEMIC_YEAR_RE.test(cleaned)) {
    return cleaned;
  }
  return getDefaultAcademicYearLabel(fallbackDate);
}

/**
 * Extract the 4-digit admission year from a configured academic year label.
 * Example: "2026/2027" -> "2026", "2027" -> "2027".
 */
export function extractAdmissionYearDigits(academicYear, fallbackDate = new Date()) {
  const normalized = normalizeAcademicYearLabel(academicYear, fallbackDate);
  const match = normalized.match(/^(\d{4})/);
  if (match) return match[1];
  const d = fallbackDate instanceof Date && !Number.isNaN(fallbackDate.getTime()) ? fallbackDate : new Date();
  return String(d.getFullYear());
}

/**
 * Normalize camelCase or snake_case config rows into one canonical object.
 */
export function normalizeAdmissionNumberConfig(raw = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const prefixRaw = src.prefix ?? DEFAULT_ADMISSION_NUMBER_CONFIG.prefix;
  const prefix = String(prefixRaw).trim().toUpperCase();

  const includeYearRaw =
    src.includeYear !== undefined
      ? src.includeYear
      : src.include_year !== undefined
      ? src.include_year
      : DEFAULT_ADMISSION_NUMBER_CONFIG.includeYear;
  const includeYear =
    typeof includeYearRaw === "string"
      ? !["false", "no", "0"].includes(includeYearRaw.trim().toLowerCase())
      : Boolean(includeYearRaw);

  const yearFormatRaw = String(src.yearFormat ?? src.year_format ?? "YYYY").trim().toUpperCase();
  const yearFormat = yearFormatRaw === "YYYY" ? "YYYY" : yearFormatRaw;

  const startingNumber = Number(
    src.startingNumber !== undefined
      ? src.startingNumber
      : src.starting_number !== undefined
      ? src.starting_number
      : DEFAULT_ADMISSION_NUMBER_CONFIG.startingNumber
  );

  const numberLength = Number(
    src.numberLength !== undefined
      ? src.numberLength
      : src.number_length !== undefined
      ? src.number_length
      : DEFAULT_ADMISSION_NUMBER_CONFIG.numberLength
  );

  const sepRaw =
    src.separator !== undefined ? String(src.separator) : DEFAULT_ADMISSION_NUMBER_CONFIG.separator;
  const separator = sepRaw === "none" ? "" : sepRaw;

  const resetPolicy = String(
    src.resetPolicy ?? src.reset_policy ?? DEFAULT_ADMISSION_NUMBER_CONFIG.resetPolicy
  )
    .trim()
    .toLowerCase();

  const academicYear = String(
    src.academicYear ?? src.current_academic_year ?? src.academic_year ?? ""
  ).trim();

  return {
    prefix,
    includeYear,
    yearFormat,
    startingNumber,
    numberLength,
    separator,
    resetPolicy,
    academicYear,
  };
}

/**
 * Compute the sequence counter bucket key for a school configuration and academic year.
 */
export function computeSequenceKey(config, activeAcademicYear = "") {
  const cfg = normalizeAdmissionNumberConfig(config);
  if (cfg.resetPolicy === "continuous") {
    return "CONTINUOUS";
  }
  const ay = normalizeAcademicYearLabel(activeAcademicYear || cfg.academicYear);
  return `AY:${ay}`;
}

/**
 * Format a sequential number using the school's admission number configuration.
 * Examples:
 * - SF + / + 2026 + 001 -> "SF/2026/001"
 * - BIS + - + 2026 + 0001 -> "BIS-2026-0001"
 * - SCH + "" + no year + 1001 -> "SCH1001"
 */
export function formatAdmissionNumber(config, sequenceNumber, { academicYear = "", fallbackDate = new Date() } = {}) {
  const cfg = normalizeAdmissionNumberConfig(config);
  const seqInt = Math.max(1, Math.floor(Number(sequenceNumber) || cfg.startingNumber || 1));
  const width = Math.max(1, Math.floor(Number(cfg.numberLength) || 3));
  const paddedSeq = String(seqInt).padStart(width, "0");

  const parts = [cfg.prefix || "SF"];
  if (cfg.includeYear) {
    parts.push(extractAdmissionYearDigits(academicYear || cfg.academicYear, fallbackDate));
  }
  parts.push(paddedSeq);
  return parts.join(cfg.separator);
}

/**
 * Compute the next sequential number given the current high-water mark (lastNumber)
 * and the configured startingNumber. Never goes backwards below lastNumber + 1.
 */
export function computeNextSequenceNumber(lastNumber, startingNumber) {
  const last = Math.max(0, Math.floor(Number(lastNumber) || 0));
  const start = Math.max(1, Math.floor(Number(startingNumber) || 1));
  return Math.max(last + 1, start);
}

/**
 * Validate a candidate admission number configuration and check for conflicts
 * with already-assigned admission numbers in the same school.
 */
export function validateAdmissionNumberConfig(
  rawConfig,
  {
    existingCodes = [],
    lastNumberForSequence = 0,
    activeAcademicYear = "",
    previousResetPolicy = null,
    fallbackDate = new Date(),
  } = {}
) {
  const cfg = normalizeAdmissionNumberConfig(rawConfig);
  const errors = [];

  if (!cfg.prefix) {
    errors.push("Prefix is required (for example: SF, OIS, or BIS).");
  } else if (!PREFIX_RE.test(cfg.prefix)) {
    errors.push("Prefix must be 1 to 12 letters or numbers only (A-Z, 0-9) with no spaces or symbols.");
  }

  if (!Number.isInteger(cfg.startingNumber) || cfg.startingNumber < 1 || cfg.startingNumber > 99999999) {
    errors.push("Starting number must be a positive whole number between 1 and 99,999,999.");
  }

  if (!Number.isInteger(cfg.numberLength) || cfg.numberLength < 3 || cfg.numberLength > 10) {
    errors.push("Number of digits must be a whole number between 3 and 10.");
  } else if (
    Number.isInteger(cfg.startingNumber) &&
    cfg.startingNumber >= 1 &&
    cfg.numberLength < String(cfg.startingNumber).length
  ) {
    errors.push(
      `Number of digits (${cfg.numberLength}) must be at least ${String(cfg.startingNumber).length} to display starting number ${cfg.startingNumber}.`
    );
  }

  if (!["/", "-", ""].includes(cfg.separator)) {
    errors.push("Separator must be Slash (/), Hyphen (-), or No separator.");
  }

  if (cfg.yearFormat !== "YYYY") {
    errors.push("Admission year format must be YYYY (four-digit year).");
  }

  if (!["academic_year", "continuous"].includes(cfg.resetPolicy)) {
    errors.push("Numbering reset policy must be either academic year or continuous.");
  }

  if (cfg.academicYear && !ACADEMIC_YEAR_RE.test(cfg.academicYear)) {
    errors.push("Academic year must use YYYY or YYYY/YYYY format (for example: 2026/2027).");
  }

  const effectiveAcademicYear = normalizeAcademicYearLabel(
    activeAcademicYear || cfg.academicYear,
    fallbackDate
  );

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      error: errors[0],
      config: { ...cfg, academicYear: effectiveAcademicYear },
      preview: "",
      examples: [],
      resetPolicyChanged: Boolean(previousResetPolicy && previousResetPolicy !== cfg.resetPolicy),
    };
  }

  const nextSeq = computeNextSequenceNumber(lastNumberForSequence, cfg.startingNumber);
  const nextCode = formatAdmissionNumber(cfg, nextSeq, {
    academicYear: effectiveAcademicYear,
    fallbackDate,
  });
  const examples = [0, 1, 2].map((offset) =>
    formatAdmissionNumber(cfg, nextSeq + offset, {
      academicYear: effectiveAcademicYear,
      fallbackDate,
    })
  );

  // Check whether the next candidate number (or starting number if switching sequence) already exists
  const existingSet = new Set(
    (Array.isArray(existingCodes) ? existingCodes : [])
      .map((c) => String(c || "").trim().toLowerCase())
      .filter(Boolean)
  );

  if (existingSet.has(nextCode.toLowerCase())) {
    const conflictError = `This configuration would generate "${nextCode}", which is already assigned to an existing student in your school. Increase the starting number or adjust the prefix/separator to avoid duplicates.`;
    return {
      ok: false,
      conflict: true,
      conflictCode: nextCode,
      errors: [conflictError],
      error: conflictError,
      config: { ...cfg, academicYear: effectiveAcademicYear },
      nextNumber: nextSeq,
      preview: nextCode,
      examples,
      resetPolicyChanged: Boolean(previousResetPolicy && previousResetPolicy !== cfg.resetPolicy),
    };
  }

  return {
    ok: true,
    conflict: false,
    errors: [],
    error: "",
    config: { ...cfg, academicYear: effectiveAcademicYear },
    sequenceKey: computeSequenceKey(cfg, effectiveAcademicYear),
    nextNumber: nextSeq,
    preview: nextCode,
    examples,
    resetPolicyChanged: Boolean(previousResetPolicy && previousResetPolicy !== cfg.resetPolicy),
  };
}

export function getResetPolicyDescription(resetPolicy) {
  const found = ADMISSION_RESET_POLICIES.find((p) => p.value === resetPolicy);
  return found ? found.description : ADMISSION_RESET_POLICIES[0].description;
}
