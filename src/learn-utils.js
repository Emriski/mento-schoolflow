// Pure shared helpers for SchoolFlow Learn (used by server API and frontend UI).
// Zero external dependencies; safe in Node.js and browser bundles.

import { canonicalClassKey } from "./class-utils.js";

export const LEARN_STORAGE_BUCKET = "schoolflow-learn-files";
export const LEARN_MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB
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
    description: "Science experiments, lab demonstrations, practical worksheets, and structured lab manuals.",
    collection_type: "practical_videos",
    icon_key: "lab",
    sort_order: 30,
    is_system: true,
    is_active: true,
    is_coming_soon: false,
  },
  {
    slug: "scripture-library",
    title: "Scripture Library",
    description: "Structured religious studies navigation and school-provided reference texts.",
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

export function isValidLearnStoragePathForSchool(storagePath, schoolId) {
  const path = String(storagePath || "").trim();
  const school = String(schoolId || "").trim();
  if (!path || !school) return false;
  if (path.includes("..") || path.includes("\\") || path.includes("\0") || path.startsWith("/")) {
    return false;
  }
  const segments = path.split("/");
  if (segments.length < 3) return false;
  if (segments[0] !== school) return false;
  if (segments.some((seg) => !seg || seg === "." || seg === "..")) return false;
  return path.toLowerCase().endsWith(".pdf");
}

export function isSafeSignedReadUrl(rawUrl) {
  const value = String(rawUrl || "").trim();
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" || (parsed.protocol === "http:" && (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1"));
  } catch {
    return false;
  }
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
    documentRole = "",
    resourceType = "",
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
    if (documentRole && String(res.document_role || "").trim() !== documentRole.trim()) {
      return false;
    }
    if (resourceType && String(res.resource_type || "").trim() !== resourceType.trim()) {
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
        getDocumentRoleLabel(res.document_role),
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

export function getLearnFirstName(rawName = "", role = "") {
  const trimmed = String(rawName || "").trim();
  if (trimmed && !trimmed.includes("@")) {
    const first = trimmed.split(/\s+/)[0];
    if (first && first.length >= 2) return first.slice(0, 32);
  }
  const roleKey = String(role || "").toLowerCase();
  if (roleKey === "student") return "Scholar";
  if (roleKey === "teacher") return "Teacher";
  if (roleKey === "parent") return "Parent";
  if (roleKey === "head_teacher") return "Head Teacher";
  if (roleKey === "admin" || roleKey === "super_admin") return "Administrator";
  return "Reader";
}

export function buildLearnReadingStorageKey(schoolId = "", userId = "") {
  const safeSchool = String(schoolId || "default").replace(/[^a-zA-Z0-9_-]/g, "");
  const safeUser = String(userId || "anon").replace(/[^a-zA-Z0-9_-]/g, "");
  return `schoolflow_learn_reader_v1:${safeSchool || "default"}:${safeUser || "anon"}`;
}

export function computeReadingProgressPercent(lastPage, totalPages) {
  const total = Math.max(0, Math.floor(Number(totalPages) || 0));
  const current = Math.max(0, Math.floor(Number(lastPage) || 0));
  if (!total || !current) return 0;
  return Math.max(0, Math.min(100, Math.round((Math.min(current, total) / total) * 100)));
}

export function normalizeReadingEntry(raw = {}) {
  if (!raw || typeof raw !== "object") {
    return {
      lastPage: 0,
      totalPages: 0,
      lastOpenedAt: null,
      bookmarkedPages: [],
      saved: false,
      savedAt: null,
    };
  }
  const totalPages = Math.max(0, Math.floor(Number(raw.totalPages) || 0));
  const rawLast = Math.max(0, Math.floor(Number(raw.lastPage) || 0));
  const lastPage = totalPages > 0 ? Math.min(rawLast, totalPages) : rawLast;
  const pages = Array.isArray(raw.bookmarkedPages)
    ? [...new Set(raw.bookmarkedPages.map((n) => Math.floor(Number(n))).filter((n) => Number.isFinite(n) && n >= 1))]
        .sort((a, b) => a - b)
        .slice(0, 60)
    : [];
  return {
    lastPage,
    totalPages,
    lastOpenedAt: typeof raw.lastOpenedAt === "string" && raw.lastOpenedAt ? raw.lastOpenedAt : null,
    bookmarkedPages: pages,
    saved: Boolean(raw.saved),
    savedAt: typeof raw.savedAt === "string" && raw.savedAt ? raw.savedAt : null,
  };
}

export function recordResourceProgress(
  stateMap = {},
  resourceId = "",
  { page = 1, totalPages = 0, openedAt = new Date().toISOString() } = {}
) {
  if (!resourceId) return stateMap;
  const existing = normalizeReadingEntry(stateMap[resourceId]);
  const nextTotal = Math.max(0, Math.floor(Number(totalPages) || existing.totalPages || 0));
  const rawPage = Math.max(1, Math.floor(Number(page) || existing.lastPage || 1));
  const nextPage = nextTotal > 0 ? Math.min(rawPage, nextTotal) : rawPage;
  return {
    ...stateMap,
    [resourceId]: {
      ...existing,
      lastPage: nextPage,
      totalPages: nextTotal,
      lastOpenedAt: openedAt || new Date().toISOString(),
    },
  };
}

export function toggleResourceBookmark(stateMap = {}, resourceId = "", page = 1) {
  if (!resourceId) return stateMap;
  const cleanPage = Math.max(1, Math.floor(Number(page) || 1));
  const existing = normalizeReadingEntry(stateMap[resourceId]);
  const hasPage = existing.bookmarkedPages.includes(cleanPage);
  const nextPages = hasPage
    ? existing.bookmarkedPages.filter((p) => p !== cleanPage)
    : [...existing.bookmarkedPages, cleanPage].sort((a, b) => a - b).slice(0, 60);
  return {
    ...stateMap,
    [resourceId]: {
      ...existing,
      bookmarkedPages: nextPages,
    },
  };
}

export function toggleResourceSaved(
  stateMap = {},
  resourceId = "",
  nowIso = new Date().toISOString()
) {
  if (!resourceId) return stateMap;
  const existing = normalizeReadingEntry(stateMap[resourceId]);
  const nextSaved = !existing.saved;
  return {
    ...stateMap,
    [resourceId]: {
      ...existing,
      saved: nextSaved,
      savedAt: nextSaved ? nowIso : null,
    },
  };
}

export function buildContinueLearningList(resources = [], stateMap = {}, limit = 6) {
  const activeById = new Map();
  for (const r of resources) {
    if (r?.id && r.approval_status !== "archived") {
      activeById.set(r.id, r);
    }
  }
  const items = [];
  for (const [resourceId, rawEntry] of Object.entries(stateMap || {})) {
    const resource = activeById.get(resourceId);
    if (!resource) continue;
    const entry = normalizeReadingEntry(rawEntry);
    if (!entry.lastOpenedAt || entry.lastPage < 1) continue;
    items.push({
      resource,
      lastPage: entry.lastPage,
      totalPages: entry.totalPages,
      percent: computeReadingProgressPercent(entry.lastPage, entry.totalPages),
      lastOpenedAt: entry.lastOpenedAt,
      bookmarkedPages: entry.bookmarkedPages,
      saved: entry.saved,
    });
  }
  items.sort((a, b) => Date.parse(b.lastOpenedAt || 0) - Date.parse(a.lastOpenedAt || 0));
  return items.slice(0, Math.max(1, limit));
}

export function buildPersonalLibraryData(resources = [], stateMap = {}) {
  const activeById = new Map();
  for (const r of resources) {
    if (r?.id && r.approval_status !== "archived") {
      activeById.set(r.id, r);
    }
  }

  const savedItems = [];
  const bookmarkedPages = [];
  const recentItems = [];

  for (const [resourceId, rawEntry] of Object.entries(stateMap || {})) {
    const resource = activeById.get(resourceId);
    if (!resource) continue;
    const entry = normalizeReadingEntry(rawEntry);
    const percent = computeReadingProgressPercent(entry.lastPage, entry.totalPages);

    if (entry.saved) {
      savedItems.push({
        resource,
        savedAt: entry.savedAt || entry.lastOpenedAt || "",
        lastPage: entry.lastPage,
        totalPages: entry.totalPages,
        percent,
        bookmarkedPages: entry.bookmarkedPages,
      });
    }

    if (entry.lastOpenedAt && entry.lastPage >= 1) {
      recentItems.push({
        resource,
        lastOpenedAt: entry.lastOpenedAt,
        lastPage: entry.lastPage,
        totalPages: entry.totalPages,
        percent,
        bookmarkedPages: entry.bookmarkedPages,
        saved: entry.saved,
      });
    }

    for (const page of entry.bookmarkedPages) {
      bookmarkedPages.push({
        key: `${resource.id}:p${page}`,
        resource,
        page,
        totalPages: entry.totalPages,
        lastOpenedAt: entry.lastOpenedAt || entry.savedAt || "",
      });
    }
  }

  savedItems.sort((a, b) => Date.parse(b.savedAt || 0) - Date.parse(a.savedAt || 0));
  recentItems.sort((a, b) => Date.parse(b.lastOpenedAt || 0) - Date.parse(a.lastOpenedAt || 0));
  bookmarkedPages.sort((a, b) => {
    const timeDiff = Date.parse(b.lastOpenedAt || 0) - Date.parse(a.lastOpenedAt || 0);
    if (timeDiff !== 0) return timeDiff;
    return a.page - b.page;
  });

  return { savedItems, bookmarkedPages, recentItems };
}

export const LEARN_SYNC_METADATA_KEY = "sf_learn_sync_v1";
export const LEARN_SYNC_MAX_BYTES = 1800;
export const LEARN_SYNC_MAX_ITEMS = 24;
export const LEARN_SYNC_MAX_BOOKMARKS = 12;

const LEARN_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isoToEpochSec(iso) {
  if (!iso || typeof iso !== "string") return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) && ms > 0 ? Math.floor(ms / 1000) : 0;
}

function epochSecToIso(sec) {
  const n = Math.floor(Number(sec) || 0);
  if (!Number.isFinite(n) || n <= 0) return null;
  try {
    return new Date(n * 1000).toISOString();
  } catch {
    return null;
  }
}

/**
 * Compacts per-user reading progress, bookmarks, and saved items into a tiny,
 * JWT-safe JSON payload strictly bounded by maxBytes (default 1,800 bytes).
 */
export function compactReadingStateForSync(
  stateMap = {},
  {
    maxItems = LEARN_SYNC_MAX_ITEMS,
    maxBookmarks = LEARN_SYNC_MAX_BOOKMARKS,
    maxBytes = LEARN_SYNC_MAX_BYTES,
    requireUuidKeys = false,
  } = {}
) {
  const safeLimitItems = Math.max(1, Math.min(40, Math.floor(Number(maxItems) || LEARN_SYNC_MAX_ITEMS)));
  const safeLimitBookmarks = Math.max(1, Math.min(24, Math.floor(Number(maxBookmarks) || LEARN_SYNC_MAX_BOOKMARKS)));
  const safeMaxBytes = Math.max(256, Math.min(LEARN_SYNC_MAX_BYTES, Math.floor(Number(maxBytes) || LEARN_SYNC_MAX_BYTES)));

  const candidates = [];
  for (const [resourceId, rawEntry] of Object.entries(stateMap || {})) {
    const id = String(resourceId || "").trim();
    if (!id || id.length > 64) continue;
    if (requireUuidKeys && !LEARN_UUID_RE.test(id)) continue;

    const entry = normalizeReadingEntry(rawEntry);
    const hasProgress = entry.lastPage >= 1 && Boolean(entry.lastOpenedAt);
    const hasBookmarks = entry.bookmarkedPages.length > 0;
    const hasSaved = Boolean(entry.saved);
    if (!hasProgress && !hasBookmarks && !hasSaved) continue;

    const openedSec = isoToEpochSec(entry.lastOpenedAt);
    const savedSec = isoToEpochSec(entry.savedAt);
    const sortSec = Math.max(openedSec, savedSec);

    const compactItem = {};
    if (entry.lastPage >= 1) compactItem.p = entry.lastPage;
    if (entry.totalPages >= 1) compactItem.t = entry.totalPages;
    if (hasBookmarks) {
      compactItem.b = entry.bookmarkedPages.slice(0, safeLimitBookmarks);
    }
    if (hasSaved) compactItem.s = 1;
    if (openedSec > 0) compactItem.o = openedSec;
    if (hasSaved && savedSec > 0 && savedSec !== openedSec) compactItem.a = savedSec;

    candidates.push({
      id,
      sortSec,
      priority: (hasSaved || hasBookmarks ? 1 : 0),
      item: compactItem,
    });
  }

  // Keep most recently interacted resources first, favoring saved/bookmarked items on equal timestamp
  candidates.sort((a, b) => {
    if (b.sortSec !== a.sortSec) return b.sortSec - a.sortSec;
    return b.priority - a.priority;
  });

  const packed = { v: 1, r: {} };
  let count = 0;
  for (const cand of candidates) {
    if (count >= safeLimitItems) break;
    packed.r[cand.id] = cand.item;
    const serialized = JSON.stringify(packed);
    if (serialized.length > safeMaxBytes) {
      delete packed.r[cand.id];
      // Try trimming bookmarks on this candidate before skipping
      if (Array.isArray(cand.item.b) && cand.item.b.length > 3) {
        const trimmed = { ...cand.item, b: cand.item.b.slice(0, 3) };
        packed.r[cand.id] = trimmed;
        if (JSON.stringify(packed).length > safeMaxBytes) {
          delete packed.r[cand.id];
        } else {
          count += 1;
        }
      }
      continue;
    }
    count += 1;
  }

  return packed;
}

/**
 * Expands a compact synced reading payload back into standard normalized reading state.
 */
export function expandSyncedReadingState(compactPayload) {
  if (!compactPayload || typeof compactPayload !== "object") return {};
  const rawRecords =
    compactPayload.r && typeof compactPayload.r === "object"
      ? compactPayload.r
      : compactPayload;

  const expanded = {};
  for (const [resourceId, raw] of Object.entries(rawRecords)) {
    const id = String(resourceId || "").trim();
    if (!id || id.length > 64 || !raw || typeof raw !== "object") continue;

    // Support both compact keys (p, t, b, s, o, a) and full normalized entries
    const isCompact =
      "p" in raw || "t" in raw || "b" in raw || "s" in raw || "o" in raw || "a" in raw;
    if (isCompact) {
      const openedIso = epochSecToIso(raw.o);
      const saved = Boolean(raw.s);
      const savedIso = saved ? epochSecToIso(raw.a || raw.o) : null;
      expanded[id] = normalizeReadingEntry({
        lastPage: Number(raw.p) || 0,
        totalPages: Number(raw.t) || 0,
        lastOpenedAt: openedIso,
        bookmarkedPages: Array.isArray(raw.b) ? raw.b : [],
        saved,
        savedAt: savedIso,
      });
    } else {
      expanded[id] = normalizeReadingEntry(raw);
    }
  }
  return expanded;
}

/**
 * Deterministically merges local device reading state with cloud-synced reading state
 * without dropping reading progress, bookmarks, or saved books from either device.
 */
export function mergeReadingStates(localMap = {}, remoteMap = {}) {
  const local = localMap && typeof localMap === "object" ? localMap : {};
  const remote = remoteMap && typeof remoteMap === "object" ? remoteMap : {};
  const allIds = new Set([...Object.keys(local), ...Object.keys(remote)]);
  const merged = {};

  for (const id of allIds) {
    const hasLocal = Object.prototype.hasOwnProperty.call(local, id);
    const hasRemote = Object.prototype.hasOwnProperty.call(remote, id);
    if (hasLocal && !hasRemote) {
      merged[id] = normalizeReadingEntry(local[id]);
      continue;
    }
    if (!hasLocal && hasRemote) {
      merged[id] = normalizeReadingEntry(remote[id]);
      continue;
    }

    const l = normalizeReadingEntry(local[id]);
    const r = normalizeReadingEntry(remote[id]);
    const lOpen = isoToEpochSec(l.lastOpenedAt);
    const rOpen = isoToEpochSec(r.lastOpenedAt);
    const totalPages = Math.max(l.totalPages, r.totalPages);

    let lastPage = Math.max(l.lastPage, r.lastPage);
    let lastOpenedAt = l.lastOpenedAt || r.lastOpenedAt;
    if (rOpen > lOpen) {
      lastPage = r.lastPage || l.lastPage;
      lastOpenedAt = r.lastOpenedAt;
    } else if (lOpen > rOpen) {
      lastPage = l.lastPage || r.lastPage;
      lastOpenedAt = l.lastOpenedAt;
    }
    if (totalPages > 0 && lastPage > totalPages) {
      lastPage = totalPages;
    }

    const bookmarkedPages = [...new Set([...l.bookmarkedPages, ...r.bookmarkedPages])]
      .sort((a, b) => a - b)
      .slice(0, 60);

    const saved = Boolean(l.saved || r.saved);
    const lSavedSec = isoToEpochSec(l.savedAt);
    const rSavedSec = isoToEpochSec(r.savedAt);
    const savedAt = saved
      ? rSavedSec > lSavedSec
        ? r.savedAt
        : l.savedAt || r.savedAt
      : null;

    merged[id] = {
      lastPage,
      totalPages,
      lastOpenedAt,
      bookmarkedPages,
      saved,
      savedAt,
    };
  }

  return merged;
}

/**
 * Detects budget / low-data mobile environments so the PDF reader automatically
 * defaults to Data Saver (lower canvas RAM & bandwidth) on constrained Android phones.
 */
export function detectLowDataEnvironment(nav = typeof navigator !== "undefined" ? navigator : null) {
  if (!nav || typeof nav !== "object") return false;
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection;
  if (conn?.saveData === true) return true;
  const eff = String(conn?.effectiveType || "").toLowerCase();
  if (eff === "slow-2g" || eff === "2g") return true;
  const mem = Number(nav.deviceMemory);
  if (Number.isFinite(mem) && mem > 0 && mem <= 2) return true;
  return false;
}


