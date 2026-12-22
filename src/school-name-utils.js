// Shared validation helper for official school names (used by both browser UI and server API).
// Rules:
// - Trims leading/trailing whitespace and collapses internal whitespace sequences
// - Rejects ASCII control characters
// - Minimum 2 characters, maximum 120 characters

export const SCHOOL_NAME_MIN_LENGTH = 2;
export const SCHOOL_NAME_MAX_LENGTH = 120;

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/;

export function normalizeSchoolName(raw) {
  if (typeof raw !== "string") return "";
  return raw.replace(/\s+/g, " ").trim();
}

export function validateSchoolName(raw) {
  if (typeof raw !== "string") {
    return {
      ok: false,
      name: "",
      error: "Please enter the school's official name.",
    };
  }
  if (CONTROL_CHARS_RE.test(raw)) {
    return {
      ok: false,
      name: "",
      error: "School name contains invalid control characters.",
    };
  }
  const clean = normalizeSchoolName(raw);
  if (!clean) {
    return {
      ok: false,
      name: "",
      error: "School name cannot be empty.",
    };
  }
  if (clean.length < SCHOOL_NAME_MIN_LENGTH) {
    return {
      ok: false,
      name: clean,
      error: `School name must be at least ${SCHOOL_NAME_MIN_LENGTH} characters long.`,
    };
  }
  if (clean.length > SCHOOL_NAME_MAX_LENGTH) {
    return {
      ok: false,
      name: clean,
      error: `School name must be ${SCHOOL_NAME_MAX_LENGTH} characters or fewer.`,
    };
  }
  return {
    ok: true,
    name: clean,
    error: "",
  };
}
