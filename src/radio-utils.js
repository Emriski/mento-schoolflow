// Pure shared helpers for SchoolFlow Radio (used by both api/_lib/radio.js and browser modules).
// Zero DOM / browser-only dependencies at module load time.

export const RADIO_STORAGE_BUCKET = "schoolflow-radio-audio";

export const RADIO_STAFF_ROLES = Object.freeze([
  "admin",
  "head_teacher",
  "teacher",
  "finance",
  "bursar",
  "security",
  "front_desk",
  "staff",
]);

export const RADIO_LEADERSHIP_ROLES = Object.freeze(["admin", "head_teacher"]);
export const RADIO_GROUP_CREATOR_ROLES = Object.freeze(["admin", "head_teacher", "teacher"]);

export const RADIO_AVAILABILITIES = Object.freeze(["available", "busy", "unavailable"]);
export const RADIO_CHANNEL_TYPES = Object.freeze(["private", "group", "broadcast"]);
export const RADIO_CHANNEL_CATEGORIES = Object.freeze([
  "private",
  "department",
  "colleague",
  "teachers",
  "teacher_all_staff",
  "teacher_admins",
  "broadcast",
  "parents_broadcast",
]);
export const RADIO_TEACHER_BROADCAST_AUDIENCES = Object.freeze([
  "all_staff",
  "admins_only",
  "teachers_only",
]);
export const RADIO_TEACHER_AUDIENCE_META = Object.freeze({
  all_staff: Object.freeze({
    key: "all_staff",
    label: "All Staff",
    shortLabel: "All Staff",
    description: "Administrators, head teachers, and teachers in your school",
    channelCategory: "teacher_all_staff",
    slug: "teacher-audience-all-staff",
    channelName: "Teacher Broadcast · All Staff",
  }),
  admins_only: Object.freeze({
    key: "admins_only",
    label: "Administrators Only",
    shortLabel: "Admins Only",
    description: "Administrators and head teachers in your school",
    channelCategory: "teacher_admins",
    slug: "teacher-audience-admins",
    channelName: "Teacher Broadcast · Administrators Only",
  }),
  teachers_only: Object.freeze({
    key: "teachers_only",
    label: "Teachers Only",
    shortLabel: "Teachers Only",
    description: "Fellow teachers in your school",
    channelCategory: "teachers",
    slug: "teachers-only",
    channelName: "Teachers Channel",
  }),
});
export const RADIO_MESSAGE_KINDS = Object.freeze(["voice_note", "broadcast_clip", "ptt_burst"]);

export const RADIO_ALLOWED_AUDIO_MIMES = Object.freeze([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
]);

export const RADIO_MAX_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB
export const RADIO_MAX_VOICE_DURATION_MS = 120000; // 120 seconds
export const RADIO_DEFAULT_RETENTION_DAYS = 30;
export const RADIO_MIN_RETENTION_DAYS = 1;
export const RADIO_MAX_RETENTION_DAYS = 365;
export const RADIO_FLOOR_LEASE_SECONDS = 45;
export const RADIO_MAX_LIVE_STAR_LISTENERS = 15;

export const RADIO_DEFAULT_STUN_SERVERS = Object.freeze([
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
]);

export function normalizeRadioRole(role) {
  return String(role || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

export function isRadioStaffRole(role) {
  return RADIO_STAFF_ROLES.includes(normalizeRadioRole(role));
}

export function isRadioLeadershipRole(role) {
  return RADIO_LEADERSHIP_ROLES.includes(normalizeRadioRole(role));
}

export function isRadioAdminRole(role) {
  return normalizeRadioRole(role) === "admin";
}

export function isRadioTeacherRole(role) {
  return normalizeRadioRole(role) === "teacher";
}

export function isRadioParentRole(role) {
  return normalizeRadioRole(role) === "parent";
}

export function canCreateOfficialDepartmentChannel(role) {
  return isRadioLeadershipRole(role);
}

export function canCreateColleagueGroupChannel(role) {
  return RADIO_GROUP_CREATOR_ROLES.includes(normalizeRadioRole(role));
}

export function canAccessTeachersChannel(role) {
  return isRadioTeacherRole(role);
}

export function canTransmitTeachersChannel(role) {
  return isRadioTeacherRole(role);
}

export function isRadioTeacherAllStaffRecipientRole(role) {
  const norm = normalizeRadioRole(role);
  return norm === "admin" || norm === "head_teacher" || norm === "teacher";
}

export function isTeacherAudienceCategory(category) {
  return (
    category === "teacher_all_staff" ||
    category === "teacher_admins" ||
    category === "teachers"
  );
}

export function normalizeTeacherBroadcastAudience(raw) {
  const clean = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  if (RADIO_TEACHER_BROADCAST_AUDIENCES.includes(clean)) return clean;
  return "";
}

export function isParentTargetingAudience(raw) {
  const clean = String(raw || "").trim().toLowerCase();
  if (!clean) return false;
  return clean.includes("parent") || clean.includes("guardian") || clean.includes("family");
}

export function getChannelCategoryForTeacherAudience(audience) {
  const norm = normalizeTeacherBroadcastAudience(audience);
  return norm ? RADIO_TEACHER_AUDIENCE_META[norm].channelCategory : "";
}

export function getTeacherAudienceForChannelCategory(category) {
  if (category === "teacher_all_staff") return "all_staff";
  if (category === "teacher_admins") return "admins_only";
  if (category === "teachers") return "teachers_only";
  return "";
}

export function formatTeacherBroadcastAudienceLabel(audienceOrCategory) {
  const raw = String(audienceOrCategory || "").trim().toLowerCase();
  const byKey = RADIO_TEACHER_AUDIENCE_META[raw];
  if (byKey) return byKey.label;
  const mapped = getTeacherAudienceForChannelCategory(raw);
  return mapped ? RADIO_TEACHER_AUDIENCE_META[mapped].label : "";
}

export function canAccessTeacherAudienceChannel(role, channelCategory) {
  if (channelCategory === "teachers") return isRadioTeacherRole(role);
  if (channelCategory === "teacher_all_staff" || channelCategory === "teacher_admins") {
    return isRadioTeacherAllStaffRecipientRole(role);
  }
  return false;
}

export function canTransmitTeacherAudienceChannel(role, channelCategory) {
  if (!isTeacherAudienceCategory(channelCategory)) return false;
  return isRadioTeacherRole(role);
}

export function canAccessParentsBroadcast(role) {
  return isRadioAdminRole(role) || isRadioParentRole(role);
}

export function canTransmitParentsBroadcast(role) {
  return isRadioAdminRole(role);
}

export function canSendSchoolBroadcast(role) {
  return isRadioLeadershipRole(role);
}

export function canSendEmergencyBroadcast(role) {
  return isRadioLeadershipRole(role);
}

export function canManageRadioRetention(role) {
  return isRadioLeadershipRole(role);
}

export function formatRadioRoleLabel(role) {
  const map = {
    admin: "Administrator",
    head_teacher: "Head Teacher",
    teacher: "Teacher",
    finance: "Finance",
    bursar: "Bursar",
    security: "Security",
    front_desk: "Front Desk",
    staff: "School Staff",
    parent: "Parent / Guardian",
  };
  return map[normalizeRadioRole(role)] || "School Staff";
}

export function formatAvailabilityLabel(availability, isOnline = false) {
  const norm = String(availability || "available").trim().toLowerCase();
  if (!isOnline) {
    return norm === "unavailable" ? "Offline · Unavailable" : "Offline";
  }
  if (norm === "unavailable") return "Unavailable (DND)";
  if (norm === "busy") return "Busy";
  return "Online";
}

export function buildDirectPairKey(userA, userB) {
  const a = String(userA || "").trim().toLowerCase();
  const b = String(userB || "").trim().toLowerCase();
  if (!a || !b || a === b) return "";
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function normalizeAudioMimeType(rawMime) {
  const base = String(rawMime || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (base === "audio/x-m4a" || base === "audio/m4a" || base === "audio/aac") return "audio/mp4";
  if (base === "audio/mp3") return "audio/mpeg";
  if (RADIO_ALLOWED_AUDIO_MIMES.includes(base)) return base;
  return "";
}

export function extensionForAudioMime(rawMime) {
  const mime = normalizeAudioMimeType(rawMime);
  if (mime === "audio/webm") return "webm";
  if (mime === "audio/ogg") return "ogg";
  if (mime === "audio/mp4") return "m4a";
  if (mime === "audio/mpeg") return "mp3";
  return "webm";
}

export function validateVoiceClipMetadata({ mimeType, fileSizeBytes, durationMs }) {
  const normalizedMime = normalizeAudioMimeType(mimeType);
  if (!normalizedMime) {
    return {
      ok: false,
      error: "Unsupported audio format. Record using WebM, OGG, MP4/M4A, or MP3 audio.",
    };
  }
  const bytes = Number(fileSizeBytes);
  if (!Number.isFinite(bytes) || bytes <= 0 || bytes > RADIO_MAX_AUDIO_BYTES) {
    return {
      ok: false,
      error: "Voice clip must be between 1 byte and 5 MB.",
    };
  }
  const ms = Number(durationMs);
  if (!Number.isFinite(ms) || ms <= 0 || ms > RADIO_MAX_VOICE_DURATION_MS) {
    return {
      ok: false,
      error: "Voice clip duration must be between 1 second and 120 seconds.",
    };
  }
  return {
    ok: true,
    mimeType: normalizedMime,
    fileSizeBytes: Math.round(bytes),
    durationMs: Math.round(ms),
    extension: extensionForAudioMime(normalizedMime),
  };
}

export function validateRetentionDays(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < RADIO_MIN_RETENTION_DAYS || n > RADIO_MAX_RETENTION_DAYS) {
    return {
      ok: false,
      error: `Voice message retention must be a whole number between ${RADIO_MIN_RETENTION_DAYS} and ${RADIO_MAX_RETENTION_DAYS} days.`,
    };
  }
  return { ok: true, days: n };
}

export function isFloorLockActive(lock, nowMs = Date.now()) {
  if (!lock || !lock.active_speaker_user_id || !lock.lock_expires_at) return false;
  const exp = Date.parse(lock.lock_expires_at);
  return Number.isFinite(exp) && exp > nowMs;
}

export function selectRecommendedRadioTransport({
  channelType,
  channelCategory = "",
  onlineListenerCount = 0,
  webrtcFailed = false,
  isEmergency = false,
}) {
  if (webrtcFailed) return "ptt_burst";
  if (
    channelCategory === "parents_broadcast" ||
    channelCategory === "teacher_all_staff" ||
    channelCategory === "teacher_admins"
  ) {
    // Parents Broadcast and Teacher Broadcast (All Staff / Administrators Only) always use
    // Instant PTT Burst Relay for reliable audience-scoped delivery and clear recipient metadata.
    return "ptt_burst";
  }
  if (channelType === "broadcast") {
    // Launch $0 strategy: large broadcasts or emergency announcements use Instant PTT Burst Relay
    // (1.5–3s delivery + guaranteed replay for offline staff) unless <= small live room without emergency.
    if (isEmergency || onlineListenerCount > RADIO_MAX_LIVE_STAR_LISTENERS) return "ptt_burst";
    return onlineListenerCount > 0 ? "webrtc" : "ptt_burst";
  }
  if (channelType === "group" && onlineListenerCount > RADIO_MAX_LIVE_STAR_LISTENERS) {
    return "ptt_burst";
  }
  return "webrtc";
}

export function shouldDeliverRadioAudioAlert({
  channelType,
  isEmergency = false,
  recipientAvailability = "available",
  channelMuted = false,
}) {
  // Authorized emergency broadcasts ALWAYS override DND / Unavailable and local channel mute
  if (channelType === "broadcast" && isEmergency) {
    return { deliver: true, overrideDnd: true, reason: "Emergency school broadcast" };
  }
  if (channelMuted) {
    return { deliver: false, overrideDnd: false, reason: "Channel is muted" };
  }
  if (String(recipientAvailability || "").toLowerCase() === "unavailable") {
    return { deliver: false, overrideDnd: false, reason: "Recipient is unavailable (Do Not Disturb)" };
  }
  return { deliver: true, overrideDnd: false, reason: "Available" };
}

export function computeRadioReconnectDelayMs(attempt) {
  const safeAttempt = Math.max(0, Math.min(Number(attempt) || 0, 8));
  return Math.min(30000, 1000 * Math.pow(2, safeAttempt));
}

export function formatRadioDurationMs(durationMs) {
  const totalSec = Math.max(0, Math.round((Number(durationMs) || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function pickSupportedRecorderMimeType(mediaRecorderCtor = typeof MediaRecorder !== "undefined" ? MediaRecorder : null) {
  if (!mediaRecorderCtor || typeof mediaRecorderCtor.isTypeSupported !== "function") {
    return "audio/webm";
  }
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4;codecs=mp4a.40.2",
    "audio/mp4",
    "audio/ogg;codecs=opus",
    "audio/ogg",
  ];
  for (const c of candidates) {
    try {
      if (mediaRecorderCtor.isTypeSupported(c)) return c;
    } catch {
      // Ignore unsupported candidate probes
    }
  }
  return "audio/webm";
}
