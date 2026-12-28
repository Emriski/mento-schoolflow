// Shared Profile Photo Validation, Ownership, Upload-Path & Error Helpers
// - Enforces PNG/JPG/WebP and 6 MB user input limit for staff and student profile photos
// - Enforces staging `staff-profile-photos` bucket 2 MB object ceiling (2,097,152 bytes)
// - Enforces strict per-user object paths in private `staff-profile-photos` storage bucket
// - Enforces role-based authorization for staff self-management and student photo management
// - Formats exact stage-specific Supabase Storage / DB / Auth errors (never generic "Failed")

export const STAFF_PROFILE_PHOTO_BUCKET = "staff-profile-photos";
export const MAX_PROFILE_PHOTO_BYTES = 6 * 1024 * 1024; // 6 MB user input limit
export const STAFF_STORAGE_MAX_OBJECT_BYTES = 2 * 1024 * 1024; // 2 MB staging bucket limit (2,097,152 bytes)
export const STAFF_STORAGE_TARGET_BYTES = 1_900_000; // Safe compression target under 2 MB bucket ceiling
export const STAFF_PHOTO_SIGNED_URL_TTL_SECONDS = 3600; // 1 hour

export const ALLOWED_PROFILE_PHOTO_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
]);

const MIME_TO_EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

const EXT_TO_MIME = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

const SAFE_IMAGE_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const SAFE_USER_ID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const SAFE_OBJECT_FILENAME_RE = /^[A-Za-z0-9._-]{1,120}\.(png|jpg|jpeg|webp)$/i;
const SAFE_UNIQUE_TAG_RE = /^[A-Za-z0-9_-]{1,32}$/;

export function escapeAvatarAttr(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

export function getProfileInitials(fullName, fallback = "SF") {
  const cleaned = String(fullName || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!cleaned.length) return fallback;
  if (cleaned.length === 1) {
    return cleaned[0].slice(0, 2).toUpperCase() || fallback;
  }
  return (cleaned[0].charAt(0) + cleaned[1].charAt(0)).toUpperCase() || fallback;
}

export function normalizeProfilePhotoMime(rawMime) {
  const cleaned = String(rawMime || "").trim().toLowerCase().split(";")[0].trim();
  if (cleaned === "image/jpg") return "image/jpeg";
  if (ALLOWED_PROFILE_PHOTO_MIME_TYPES.has(cleaned)) return cleaned;
  return "";
}

export function extForProfilePhotoMime(mimeType) {
  const normalized = normalizeProfilePhotoMime(mimeType);
  return MIME_TO_EXT[normalized] || "jpg";
}

export function resolveProfilePhotoMime(file) {
  if (!file) return "";
  const byType = normalizeProfilePhotoMime(file.type);
  if (byType) return byType;

  const name = String(file.name || "").trim().toLowerCase();
  const dot = name.lastIndexOf(".");
  if (dot >= 0) {
    const ext = name.slice(dot + 1);
    if (EXT_TO_MIME[ext]) return EXT_TO_MIME[ext];
  }
  return "";
}

export function validateProfilePhotoFile(file, { maxBytes = MAX_PROFILE_PHOTO_BYTES } = {}) {
  if (!file) {
    return { ok: false, error: "Please select an image file to upload." };
  }
  const mimeType = resolveProfilePhotoMime(file);
  if (!mimeType || !ALLOWED_PROFILE_PHOTO_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      error: "Unsupported image format. Please upload a PNG, JPG, or WebP photo.",
    };
  }
  const size = Number(file.size);
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, error: "Selected image file appears to be empty." };
  }
  if (size > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return {
      ok: false,
      error: `Image is too large. Maximum allowed size is ${maxMb} MB.`,
    };
  }
  return {
    ok: true,
    mimeType,
    ext: MIME_TO_EXT[mimeType] || "jpg",
    size,
  };
}

export function buildStaffPhotoObjectPath(
  userId,
  ext = "jpg",
  { schoolId = "", uniqueTag = "" } = {}
) {
  const cleanUid = String(userId || "").trim();
  if (!SAFE_USER_ID_RE.test(cleanUid)) {
    throw new Error("Invalid staff user identifier for profile photo storage.");
  }
  const cleanExt = String(ext || "jpg").trim().toLowerCase();
  const normalizedExt = cleanExt === "jpeg" ? "jpg" : cleanExt;
  if (!["png", "jpg", "webp"].includes(normalizedExt)) {
    throw new Error("Unsupported profile photo file extension.");
  }
  const cleanSchoolId = String(schoolId || "").trim();
  if (cleanSchoolId && !SAFE_USER_ID_RE.test(cleanSchoolId)) {
    throw new Error("Invalid school identifier for profile photo storage.");
  }
  const cleanTag = String(uniqueTag || "").trim();
  const fileName =
    cleanTag && SAFE_UNIQUE_TAG_RE.test(cleanTag)
      ? `profile-${cleanTag}.${normalizedExt}`
      : `profile.${normalizedExt}`;
  return cleanSchoolId ? `${cleanSchoolId}/${cleanUid}/${fileName}` : `${cleanUid}/${fileName}`;
}

export function isOwnedStaffPhotoPath(userId, objectPath, schoolId = "") {
  const cleanUid = String(userId || "").trim();
  const rawPath = String(objectPath || "").trim();
  if (!SAFE_USER_ID_RE.test(cleanUid) || !rawPath) return false;
  if (rawPath.startsWith("/") || rawPath.includes("..") || rawPath.includes("\\")) {
    return false;
  }
  const segments = rawPath.split("/");
  if (segments.length === 2) {
    const [folderUid, fileName] = segments;
    return folderUid === cleanUid && SAFE_OBJECT_FILENAME_RE.test(fileName);
  }
  if (segments.length === 3) {
    const [folderSchool, folderUid, fileName] = segments;
    const cleanSchool = String(schoolId || "").trim();
    if (!cleanSchool || !SAFE_USER_ID_RE.test(cleanSchool)) return false;
    return (
      folderSchool === cleanSchool &&
      folderUid === cleanUid &&
      SAFE_OBJECT_FILENAME_RE.test(fileName)
    );
  }
  return false;
}

export function getStaffPhotoFolderFromPath(userId, objectPath, schoolId = "") {
  if (!isOwnedStaffPhotoPath(userId, objectPath, schoolId)) return "";
  const idx = String(objectPath).lastIndexOf("/");
  return idx > 0 ? String(objectPath).slice(0, idx) : "";
}

export function buildStaffPhotoUploadCandidates(
  userId,
  ext = "jpg",
  { schoolId = "", existingPath = "", uniqueTag = "" } = {}
) {
  const cleanUid = String(userId || "").trim();
  const cleanSchoolId = String(schoolId || "").trim();
  const hasSchool = Boolean(cleanSchoolId && SAFE_USER_ID_RE.test(cleanSchoolId));
  const tag = String(uniqueTag || "").trim();
  const validTag = tag && SAFE_UNIQUE_TAG_RE.test(tag) ? tag : "";

  // Canonical multi-tenant storage layout is ALWAYS `{schoolId}/{userId}/{filename}`
  // whenever an active school workspace ID is present. Legacy `{userId}/{filename}`
  // paths are read/deleted for backward compatibility only, never used for new writes.
  const folderSpecs = hasSchool
    ? [{ schoolId: cleanSchoolId, folder: `${cleanSchoolId}/${cleanUid}` }]
    : [{ schoolId: "", folder: cleanUid }];

  // Keep existingPath parameter accepted for backwards compatibility (unused for write target
  // because all new writes must target the canonical tenant-isolated school/user folder)
  void existingPath;

  const seen = new Set();
  const candidates = [];
  const pushCandidate = (spec, useTag, upsert) => {
    const objectPath = buildStaffPhotoObjectPath(cleanUid, ext, {
      schoolId: spec.schoolId,
      uniqueTag: useTag ? validTag : "",
    });
    const key = `${objectPath}|${upsert ? "1" : "0"}`;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({
      objectPath,
      folder: spec.folder,
      upsert: Boolean(upsert),
    });
  };

  for (const spec of folderSpecs) {
    // 1. Try unique filename with upsert=false first (pure INSERT: avoids missing UPDATE RLS policy & cache staleness)
    if (validTag) {
      pushCandidate(spec, true, false);
    }
    // 2. Fallback to canonical profile.<ext> with upsert=true (if RLS policy constrains exact filename)
    pushCandidate(spec, false, true);
  }

  return candidates;
}

export function isStorageRlsOrPolicyError(err) {
  if (!err) return false;
  const status = Number(err.status ?? err.statusCode ?? 0);
  const code = String(err.code || err.error || "").toLowerCase();
  const msg = String(err.message || err.error_description || "").toLowerCase();
  if (status === 403 || code === "accessdenied" || code === "42501") return true;
  return (
    msg.includes("row-level security") ||
    msg.includes("violates row-level security") ||
    msg.includes("policy") ||
    msg.includes("permission denied") ||
    msg.includes("not authorized") ||
    msg.includes("unauthorized")
  );
}

export function isStorageDuplicateError(err) {
  if (!err) return false;
  const status = Number(err.status ?? err.statusCode ?? 0);
  const code = String(err.code || err.error || "").toLowerCase();
  const msg = String(err.message || "").toLowerCase();
  return (
    status === 409 ||
    code === "duplicate" ||
    code === "alreadyexists" ||
    code === "23505" ||
    msg.includes("already exists") ||
    msg.includes("duplicate")
  );
}

export function formatProfilePhotoError(
  stage,
  err,
  { bucket = STAFF_PROFILE_PHOTO_BUCKET, objectPath = "" } = {}
) {
  const stageLabels = {
    auth: "Session check failed",
    validate: "Photo validation failed",
    prepare: "Image processing failed",
    upload: `Storage upload to "${bucket}" failed`,
    database: "Saving profile photo record failed",
    "signed-url": "Generating private photo preview URL failed",
    remove: "Removing profile photo failed",
    "student-save": "Saving student profile photo failed",
  };
  const prefix = stageLabels[stage] || "Profile photo operation failed";

  if (!err) {
    return `${prefix}: Unexpected empty error response.`;
  }

  const rawMsg = String(
    err.message ||
      err.error_description ||
      (typeof err.error === "string" ? err.error : err.error?.message) ||
      (typeof err === "string" ? err : "")
  ).trim();
  const status = err.statusCode || err.status || "";
  const code = err.code || "";
  const details = String(err.details || "").trim();
  const hint = String(err.hint || "").trim();

  const metaParts = [];
  if (status) metaParts.push(`HTTP ${status}`);
  if (code && String(code) !== String(status)) metaParts.push(String(code));
  const metaTag = metaParts.length ? ` (${metaParts.join(" · ")})` : "";

  const lower = rawMsg.toLowerCase();
  if (status == 413 || lower.includes("maximum allowed size") || lower.includes("entitytoolarge")) {
    return `${prefix}${metaTag}: Image exceeded the storage bucket size limit (2 MB). Please try another photo.`;
  }
  if (status == 415 || lower.includes("mime type") || lower.includes("invalidmimetype")) {
    return `${prefix}${metaTag}: ${rawMsg || "Unsupported image MIME type. Only PNG, JPG, and WebP are accepted."}`;
  }
  if (isStorageRlsOrPolicyError(err)) {
    const pathNote = objectPath ? ` [path: ${objectPath}]` : "";
    return `${prefix}${metaTag}: ${rawMsg || "Permission denied by storage/database security policy."}${pathNote}`;
  }
  if (lower === "failed to fetch" || lower.includes("networkerror")) {
    return `${prefix}: Network request could not reach Supabase Storage. Check your connection and try again.`;
  }

  const cleanDetail = rawMsg && rawMsg.toLowerCase() !== "failed" ? rawMsg : "Server rejected the request.";
  const extras = [details, hint].filter(Boolean).join(" — ");
  return `${prefix}${metaTag}: ${cleanDetail}${extras ? ` (${extras})` : ""}`;
}

export const STAFF_PROFILE_PHOTO_ROLES = new Set([
  "admin",
  "head_teacher",
  "teacher",
  "bursar",
  "finance",
  "security",
  "front_desk",
  "staff",
]);

export function canManageOwnStaffPhoto(role, targetUserId, currentUserId) {
  const allowedRole = STAFF_PROFILE_PHOTO_ROLES.has(String(role || "").trim().toLowerCase());
  const uid = String(currentUserId || "").trim();
  const target = String(targetUserId || "").trim();
  return Boolean(allowedRole && uid && target && uid === target);
}

export function canManageStudentProfilePhoto(role) {
  return ["admin", "head_teacher"].includes(String(role || "").trim());
}

export function sanitizeDisplayPhotoUrl(value, { maxDataUrlLen = 350000 } = {}) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  if (raw.startsWith("data:")) {
    return raw.length <= maxDataUrlLen && SAFE_IMAGE_DATA_URL_RE.test(raw) ? raw : "";
  }
  if (raw.startsWith("https://")) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "https:" && parsed.hostname) {
        return parsed.href;
      }
    } catch {
      return "";
    }
  }
  return "";
}

export function pickLatestStaffStorageFile(folderOrUserId, fileEntries, userId = "", schoolId = "") {
  const cleanFolder = String(folderOrUserId || "").trim().replace(/^\/+|\/+$/g, "");
  const effectiveUid = String(userId || folderOrUserId || "").trim();
  if (!cleanFolder || !SAFE_USER_ID_RE.test(effectiveUid) || !Array.isArray(fileEntries)) return "";
  const candidates = fileEntries
    .filter((entry) => {
      const name = String(entry?.name || "").trim();
      if (!name || name === ".emptyFolderPlaceholder") return false;
      return SAFE_OBJECT_FILENAME_RE.test(name);
    })
    .sort((a, b) => {
      const timeA = Date.parse(a?.updated_at || a?.created_at || "") || 0;
      const timeB = Date.parse(b?.updated_at || b?.created_at || "") || 0;
      return timeB - timeA;
    });

  if (!candidates.length) return "";
  const fullPath = `${cleanFolder}/${candidates[0].name}`;
  return isOwnedStaffPhotoPath(effectiveUid, fullPath, schoolId) ? fullPath : "";
}

export function renderAvatarInnerHtml({ photoUrl = "", name = "User", fallbackInitials = "SF" } = {}) {
  const safeUrl = sanitizeDisplayPhotoUrl(photoUrl);
  const initials = getProfileInitials(name, fallbackInitials);
  if (safeUrl) {
    return `<img class="sf-avatar-img" src="${escapeAvatarAttr(safeUrl)}" alt="${escapeAvatarAttr(name || "Profile photo")}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  }
  return `<span class="sf-avatar-initials" aria-hidden="true">${escapeAvatarAttr(initials)}</span>`;
}
