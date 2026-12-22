// Shared Profile Photo Validation, Ownership & Avatar Helpers
// - Enforces PNG/JPG/WebP and 6 MB upload limit for staff and student profile photos
// - Enforces strict per-user object paths in private `staff-profile-photos` storage bucket
// - Enforces role-based authorization for staff self-management and student photo management

export const STAFF_PROFILE_PHOTO_BUCKET = "staff-profile-photos";
export const MAX_PROFILE_PHOTO_BYTES = 6 * 1024 * 1024; // 6 MB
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

export function resolveProfilePhotoMime(file) {
  if (!file) return "";
  const rawMime = String(file.type || "").trim().toLowerCase();
  if (rawMime === "image/jpg") return "image/jpeg";
  if (ALLOWED_PROFILE_PHOTO_MIME_TYPES.has(rawMime)) return rawMime;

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

export function buildStaffPhotoObjectPath(userId, ext = "jpg") {
  const cleanUid = String(userId || "").trim();
  if (!SAFE_USER_ID_RE.test(cleanUid)) {
    throw new Error("Invalid staff user identifier for profile photo storage.");
  }
  const cleanExt = String(ext || "jpg").trim().toLowerCase();
  const normalizedExt = cleanExt === "jpeg" ? "jpg" : cleanExt;
  if (!["png", "jpg", "webp"].includes(normalizedExt)) {
    throw new Error("Unsupported profile photo file extension.");
  }
  return `${cleanUid}/profile.${normalizedExt}`;
}

export function isOwnedStaffPhotoPath(userId, objectPath) {
  const cleanUid = String(userId || "").trim();
  const rawPath = String(objectPath || "").trim();
  if (!SAFE_USER_ID_RE.test(cleanUid) || !rawPath) return false;
  if (rawPath.startsWith("/") || rawPath.includes("..") || rawPath.includes("\\")) {
    return false;
  }
  const prefix = `${cleanUid}/`;
  if (!rawPath.startsWith(prefix)) return false;
  const remainder = rawPath.slice(prefix.length);
  if (!remainder || remainder.includes("/")) return false;
  return SAFE_OBJECT_FILENAME_RE.test(remainder);
}

export function canManageOwnStaffPhoto(role, targetUserId, currentUserId) {
  const allowedRole = ["admin", "head_teacher", "teacher"].includes(String(role || "").trim());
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

export function pickLatestStaffStorageFile(userId, fileEntries) {
  const cleanUid = String(userId || "").trim();
  if (!SAFE_USER_ID_RE.test(cleanUid) || !Array.isArray(fileEntries)) return "";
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
  const fullPath = `${cleanUid}/${candidates[0].name}`;
  return isOwnedStaffPhotoPath(cleanUid, fullPath) ? fullPath : "";
}

export function renderAvatarInnerHtml({ photoUrl = "", name = "User", fallbackInitials = "SF" } = {}) {
  const safeUrl = sanitizeDisplayPhotoUrl(photoUrl);
  const initials = getProfileInitials(name, fallbackInitials);
  if (safeUrl) {
    return `<img class="sf-avatar-img" src="${escapeAvatarAttr(safeUrl)}" alt="${escapeAvatarAttr(name || "Profile photo")}" loading="lazy" decoding="async" referrerpolicy="no-referrer">`;
  }
  return `<span class="sf-avatar-initials" aria-hidden="true">${escapeAvatarAttr(initials)}</span>`;
}
