// Pure shared helpers for SchoolFlow Learn (used by server API and frontend UI).
// Zero external dependencies; safe in Node.js and browser bundles.

import { canonicalClassKey } from "./class-utils.js";

export const LEARN_STORAGE_BUCKET = "schoolflow-learn-files";
export const LEARN_MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
export const LEARN_MAX_VIDEO_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB; aligned with the Staging bucket ceiling
export const LEARN_DEFAULT_STORAGE_QUOTA_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB
export const LEARN_ALLOWED_MIME_TYPES = ["application/pdf"];

export const EDUCATION_LEVELS = [
  { key: "nursery", label: "Nursery", shortLabel: "Nursery" },
  { key: "primary", label: "Primary", shortLabel: "Primary" },
  { key: "junior_secondary", label: "Junior Secondary", shortLabel: "Junior Sec." },
  { key: "senior_secondary", label: "Senior Secondary", shortLabel: "Senior Sec." },
  { key: "other", label: "General / Other", shortLabel: "Other" },
];

export const EDUCATION_LEVEL_KEYS = new Set(EDUCATION_LEVELS.map((item) => item.key));

export const EXAM_TYPES = [
  "School Term Exam",
  "Mid-Term Test",
  "Mock Exam",
  "BECE",
  "WAEC / WASSCE",
  "NECO",
  "JAMB / UTME",
  "Common Entrance",
  "Other",
];

export const TERM_LABELS = ["First Term", "Second Term", "Third Term", "Annual / Full Year"];

export const DOCUMENT_ROLES = [
  { key: "primary", label: "Main Book / Document" },
  { key: "question_paper", label: "Question Paper" },
  { key: "marking_scheme", label: "Marking Scheme" },
  { key: "solution", label: "Worked Solution" },
  { key: "supplement", label: "Companion / Study Guide" },
  { key: "presentation", label: "Presentation (PDF)" },
];

export const LICENSE_TYPES = [
  { key: "school_authored", label: "School-authored material" },
  { key: "open_educational_resource", label: "Open Educational Resource (OER)" },
  { key: "public_domain", label: "Public domain" },
  { key: "licensed_by_school", label: "Licensed / authorized by school" },
];

export const AUDIENCE_SCOPES = [
  { key: "specific_classes", label: "Specific classes" },
  { key: "all_students", label: "All students in school" },
  { key: "teachers_only", label: "Teachers & school leadership only" },
  { key: "admin_only", label: "School administrators & head teachers only" },
];

export const DEFAULT_LEARN_COLLECTIONS = [
  {
    slug: "ebooks",
    title: "E-books & Textbooks",
    description:
      "Curriculum textbooks, class readers, and school-authored study guides organized by level, class, and subject.",
    collection_type: "ebooks",
    icon_key: "books",
    sort_order: 10,
    is_system: true,
    is_active: true,
    is_coming_soon: false,
  },
  {
    slug: "past-questions",
    title: "Past Questions",
    description:
      "Past examination papers, marking schemes, and worked solutions organized by level, class, subject, year, and term.",
    collection_type: "past_questions",
    icon_key: "exam",
    sort_order: 20,
    is_system: true,
    is_active: true,
    is_coming_soon: false,
  },
  {
    slug: "practical-lessons",
    title: "Practical Lessons & Videos",
    description: "Science experiments, lab demonstrations, and structured video walkthroughs.",
    collection_type: "practical_videos",
    icon_key: "lab",
    sort_order: 30,
    is_system: true,
    is_active: true,
    is_coming_soon: false,
  },
  {
    slug: "presentation-slides",
    title: "Presentations",
    description: "Slide decks exported as PDF for in-app reading.",
    collection_type: "general",
    icon_key: "books",
    sort_order: 50,
    is_system: true,
    is_active: true,
    is_coming_soon: false,
  },
  {
    slug: "scripture-library",
    title: "Scripture Library",
    description: "Structured religious studies and school-provided reference texts.",
    collection_type: "scripture",
    icon_key: "scroll",
    sort_order: 40,
    is_system: true,
    is_active: true,
    is_coming_soon: false,
  },
];

export function getEducationLevelLabel(key) {
  const match = EDUCATION_LEVELS.find((item) => item.key === key);
  return match ? match.label : "General / Other";
}

export function getDocumentRoleLabel(key) {
  const match = DOCUMENT_ROLES.find((item) => item.key === key);
  return match ? match.label : "Document";
}

export function getLicenseTypeLabel(key) {
  const match = LICENSE_TYPES.find((item) => item.key === key);
  return match ? match.label : "School-authorized";
}

export function inferEducationLevelFromClassName(name) {
  const raw = String(name || "").trim().toLowerCase();
  const key = canonicalClassKey(raw);
  const compactRaw = raw.replace(/[\s_-]+/g, "");
  const compactKey = key.replace(/[\s_-]+/g, "");
  if (!raw && !key) return "other";
  if (/(creche|playgroup|pre[-\s]?nursery|nursery|kg|kindergarten|reception)/.test(raw)) {
    return "nursery";
  }
  if (
    /^(js|jss)\d/.test(compactRaw) ||
    /^(js|jss)\d/.test(compactKey) ||
    /(junior\s*secondary|\bbasic\s*[7-9]\b|\bgrade\s*[7-9]\b)/.test(raw)
  ) {
    return "junior_secondary";
  }
  if (
    /^(ss|sss)\d/.test(compactRaw) ||
    /^(ss|sss)\d/.test(compactKey) ||
    /(senior\s*secondary|\bgrade\s*(10|11|12)\b)/.test(raw)
  ) {
    return "senior_secondary";
  }
  if (
    /^(primary|pry)\d/.test(compactRaw) ||
    /^(primary|pry)\d/.test(compactKey) ||
    /(\bprimary\b|\bpry\b|\bbasic\s*[1-6]\b|\bgrade\s*[1-6]\b)/.test(raw)
  ) {
    return "primary";
  }
  return "other";
}

export function resolveClassEducationLevel(classRow) {
  const explicit = String(classRow?.education_level || "").trim().toLowerCase();
  if (EDUCATION_LEVEL_KEYS.has(explicit)) return explicit;
  return inferEducationLevelFromClassName(classRow?.name || "");
}

export function sanitizeLearnSlug(value) {
  const slug = String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return slug || "collection";
}

export function sanitizeLearnFilename(filename) {
  const raw = String(filename || "").trim();
  const baseOnly = raw.split(/[\\/]/).pop() || "resource.pdf";
  const withoutPdf = baseOnly.replace(/\.pdf$/i, "");
  const cleaned = withoutPdf
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${cleaned || "resource"}.pdf`;
}

export function sanitizeLearnVideoFilename(filename) {
  const raw = String(filename || "").trim();
  const baseOnly = raw.split(/[\\/]/).pop() || "lesson.mp4";
  const withoutMp4 = baseOnly.replace(/\.mp4$/i, "");
  const cleaned = withoutMp4
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/\.+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return (cleaned || "lesson") + ".mp4";
}

export function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

const FORBIDDEN_EXTENSIONS = /\.(exe|msi|bat|cmd|sh|ps1|js|mjs|cjs|html|htm|svg|php|py|rb|jar|zip|rar|7z|doc|docx|xls|xlsx|ppt|pptx|png|jpg|jpeg|webp|gif|mp4|mov)$/i;

export function hasValidPdfSignature(headerBytes) {
  if (!headerBytes || headerBytes.length < 5) return false;
  const signature = String.fromCharCode(
    headerBytes[0],
    headerBytes[1],
    headerBytes[2],
    headerBytes[3],
    headerBytes[4]
  );
  return signature === "%PDF-";
}

export function hasValidMp4Signature(headerBytes) {
  if (!headerBytes || headerBytes.length < 12) return false;
  const boxSize =
    ((headerBytes[0] << 24) >>> 0) +
    (headerBytes[1] << 16) +
    (headerBytes[2] << 8) +
    headerBytes[3];
  const boxType = String.fromCharCode(headerBytes[4], headerBytes[5], headerBytes[6], headerBytes[7]);
  const majorBrand = String.fromCharCode(headerBytes[8], headerBytes[9], headerBytes[10], headerBytes[11]);
  const supportedBrands = new Set(["isom", "iso2", "iso3", "iso4", "iso5", "iso6", "mp41", "mp42", "avc1", "M4V ", "MSNV", "dash"]);
  return boxType === "ftyp" && boxSize >= 12 && supportedBrands.has(majorBrand);
}

export function validateMp4UploadCandidate(
  { filename, mimeType, fileSizeBytes, headerBytes },
  { maxBytes = LEARN_MAX_VIDEO_FILE_SIZE_BYTES } = {}
) {
  const name = String(filename || "").trim();
  const mime = String(mimeType || "").trim().toLowerCase();
  const size = Number(fileSizeBytes);
  const limit = Math.min(
    Number.isFinite(Number(maxBytes)) && Number(maxBytes) > 0
      ? Number(maxBytes)
      : LEARN_MAX_VIDEO_FILE_SIZE_BYTES,
    LEARN_MAX_VIDEO_FILE_SIZE_BYTES
  );
  if (!name || !name.toLowerCase().endsWith(".mp4")) {
    return { valid: false, error: "Only MP4 video files (.mp4) are supported for practical lessons." };
  }
  if (mime && mime !== "video/mp4") {
    return { valid: false, error: "Only video/mp4 files are accepted for practical lessons." };
  }
  if (!Number.isFinite(size) || size <= 0) {
    return { valid: false, error: "The selected video appears to be empty." };
  }
  if (size > limit) {
    return { valid: false, error: `Video exceeds the maximum allowed file size of ${formatFileSize(limit)}.` };
  }
  if (headerBytes !== undefined && headerBytes !== null && !hasValidMp4Signature(headerBytes)) {
    return { valid: false, error: "This file does not appear to be a supported MP4 video." };
  }
  return {
    valid: true,
    sanitizedFilename: sanitizeLearnVideoFilename(name),
    fileSizeBytes: Math.round(size),
    mimeType: "video/mp4",
  };
}

export function validatePdfUploadCandidate(
  { filename, mimeType, fileSizeBytes, headerBytes },
  { maxBytes = LEARN_MAX_FILE_SIZE_BYTES } = {}
) {
  const name = String(filename || "").trim();
  const mime = String(mimeType || "").trim().toLowerCase();
  const size = Number(fileSizeBytes);
  const limit = Math.min(
    Number.isFinite(Number(maxBytes)) && Number(maxBytes) > 0
      ? Number(maxBytes)
      : LEARN_MAX_FILE_SIZE_BYTES,
    LEARN_MAX_FILE_SIZE_BYTES
  );

  if (!name) {
    return { valid: false, error: "Please select a PDF file to upload." };
  }
  if (!name.toLowerCase().endsWith(".pdf")) {
    return { valid: false, error: "Only PDF files (.pdf) are supported in SchoolFlow Learn." };
  }
  const stem = name.slice(0, -4);
  if (FORBIDDEN_EXTENSIONS.test(stem)) {
    return { valid: false, error: "Filename contains an unsupported file extension." };
  }
  if (mime && !LEARN_ALLOWED_MIME_TYPES.includes(mime)) {
    return { valid: false, error: "Only application/pdf documents are accepted." };
  }
  if (!Number.isFinite(size) || size <= 0) {
    return { valid: false, error: "The selected PDF file appears to be empty." };
  }
  if (size > limit) {
    return {
      valid: false,
      error: `PDF exceeds the maximum allowed file size of ${formatFileSize(limit)}.`,
    };
  }
  if (headerBytes !== undefined && headerBytes !== null) {
    if (!hasValidPdfSignature(headerBytes)) {
      return {
        valid: false,
        error: "This file does not appear to be a valid PDF document.",
      };
    }
  }

  return {
    valid: true,
    sanitizedFilename: sanitizeLearnFilename(name),
    fileSizeBytes: Math.round(size),
    mimeType: "application/pdf",
  };
}

export function isLearnEntitlementActive(entitlement, nowMs = Date.now()) {
  if (!entitlement || typeof entitlement !== "object") return false;
  if (entitlement.starts_at) {
    const start = Date.parse(entitlement.starts_at);
    if (!Number.isFinite(start) || start > nowMs) return false;
  }
  const status = String(entitlement.status || "inactive").toLowerCase();
  if (status === "active" || status === "trial") {
    if (!entitlement.expires_at) return true;
    const exp = Date.parse(entitlement.expires_at);
    return Number.isFinite(exp) ? exp > nowMs : false;
  }
  if (status === "past_due") {
    if (!entitlement.grace_ends_at) return false;
    const grace = Date.parse(entitlement.grace_ends_at);
    return Number.isFinite(grace) ? grace > nowMs : false;
  }
  return false;
}

export function normalizeLearnTags(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || "")
        .split(",")
        .map((s) => s.trim());
  const seen = new Set();
  const result = [];
  for (const item of list) {
    const clean = String(item || "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 40);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
    if (result.length >= 12) break;
  }
  return result;
}

export function buildLearnBreadcrumbs({
  collection,
  levelKey,
  classRow,
  subjectName,
  academicYear,
  resourceTitle,
}) {
  const crumbs = [{ id: "home", label: "Library", step: "home" }];
  if (collection) {
    crumbs.push({
      id: `collection:${collection.id}`,
      label: collection.title,
      step: "collection",
    });
  }
  if (levelKey) {
    crumbs.push({
      id: `level:${levelKey}`,
      label: getEducationLevelLabel(levelKey),
      step: "level",
    });
  }
  if (classRow) {
    crumbs.push({
      id: `class:${classRow.id}`,
      label: classRow.name,
      step: "class",
    });
  }
  if (subjectName) {
    crumbs.push({
      id: `subject:${subjectName}`,
      label: subjectName,
      step: "subject",
    });
  }
  if (academicYear) {
    crumbs.push({
      id: `year:${academicYear}`,
      label: academicYear,
      step: "year",
    });
  }
  if (resourceTitle) {
    crumbs.push({
      id: "resource",
      label: resourceTitle,
      step: "resource",
    });
  }
  return crumbs;
}

export function filterLearnResources(
  resources = [],
  {
    collectionId = "",
    educationLevel = "",
    classId = "",
    subjectName = "",
    academicYear = "",
    termLabel = "",
    examType = "",
    approvalStatus = "",
    query = "",
  } = {}
) {
  const q = String(query || "").trim().toLowerCase();
  return resources.filter((res) => {
    if (collectionId && res.collection_id !== collectionId) return false;
    if (educationLevel && res.education_level !== educationLevel) return false;
    if (classId) {
      const assignedIds = Array.isArray(res.class_ids) ? res.class_ids : [];
      if (res.audience_scope === "specific_classes" && !assignedIds.includes(classId)) {
        return false;
      }
      if (
        res.audience_scope !== "all_students" &&
        res.audience_scope !== "specific_classes" &&
        !assignedIds.includes(classId)
      ) {
        return false;
      }
    }
    if (
      subjectName &&
      String(res.subject_name || "").trim().toLowerCase() !== subjectName.trim().toLowerCase()
    ) {
      return false;
    }
    if (academicYear && String(res.academic_year || "").trim() !== academicYear.trim()) {
      return false;
    }
    if (termLabel && String(res.term_label || "").trim() !== termLabel.trim()) {
      return false;
    }
    if (examType && String(res.exam_type || "").trim() !== examType.trim()) {
      return false;
    }
    if (approvalStatus && res.approval_status !== approvalStatus) {
      return false;
    }
    if (q) {
      const haystack = [
        res.title,
        res.description,
        res.subject_name,
        res.academic_year,
        res.term_label,
        res.exam_type,
        res.author_or_source,
        ...(Array.isArray(res.tags) ? res.tags : []),
        ...(Array.isArray(res.class_names) ? res.class_names : []),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}
