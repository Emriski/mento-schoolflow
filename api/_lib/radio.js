// SchoolFlow Radio — Server-Authoritative API
// Covers Stage 1 (Private Radio), Stage 2 (Group Radio & Teacher-Only Channel),
// Stage 3 (School-Wide Broadcast + Admin-to-Parent Broadcast + Emergency DND Override),
// and Stage 4 (Recorded Voice Messages with Upload Intents & Configurable Retention).
//
// Security guarantees:
// - Staff roles (admin, head_teacher, teacher, finance, bursar, security, front_desk, staff) have
//   strictly role-scoped access to staff Radio channels.
// - Dedicated Teacher-Only channel ('teachers') is restricted exclusively to same-school teachers.
// - Dedicated Parents Broadcast channel ('parents_broadcast') allows ONLY same-school Administrators
//   to transmit and ONLY same-school Administrators + active Parents to receive/listen.
// - Parents are strictly receive-only (cannot transmit, create channels, or view staff channels/directory),
//   and removed/deactivated parents immediately lose access.
// - Students are ALWAYS rejected with 403.
// - All channels, directory lookups, locks, broadcasts, and voice notes are strictly isolated to auth.schoolId.
// - Floor locking is atomic server-side with automatic TTL lease expiry (never client-only).
// - Zero paid services required: public STUN + automatic PTT-burst fallback ($0), optional Cloudflare TURN hooks.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getMatchingServiceRoleKey,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";
import {
  RADIO_AVAILABILITIES,
  RADIO_DEFAULT_RETENTION_DAYS,
  RADIO_DEFAULT_STUN_SERVERS,
  RADIO_FLOOR_LEASE_SECONDS,
  RADIO_MESSAGE_KINDS,
  RADIO_STORAGE_BUCKET,
  RADIO_TEACHER_AUDIENCE_META,
  RADIO_TEACHER_BROADCAST_AUDIENCES,
  buildDirectPairKey,
  canAccessParentsBroadcast,
  canAccessTeacherAudienceChannel,
  canAccessTeachersChannel,
  canCreateColleagueGroupChannel,
  canCreateOfficialDepartmentChannel,
  canManageRadioRetention,
  canSendEmergencyBroadcast,
  canSendSchoolBroadcast,
  canTransmitParentsBroadcast,
  canTransmitTeacherAudienceChannel,
  canTransmitTeachersChannel,
  formatRadioRoleLabel,
  formatTeacherBroadcastAudienceLabel,
  getTeacherAudienceForChannelCategory,
  isFloorLockActive,
  isParentTargetingAudience,
  isRadioAdminRole,
  isRadioLeadershipRole,
  isRadioParentRole,
  isRadioStaffRole,
  isRadioTeacherAllStaffRecipientRole,
  isRadioTeacherRole,
  isTeacherAudienceCategory,
  normalizeRadioRole,
  normalizeTeacherBroadcastAudience,
  validateRetentionDays,
  validateVoiceClipMetadata,
} from "../../src/radio-utils.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(val) {
  return UUID_RE.test(String(val || "").trim());
}

function cleanText(val, maxLen = 80) {
  return String(val ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function buildDeterministicRadioUuid(seed) {
  const bytes = crypto.createHash("sha256").update(String(seed || "")).digest().subarray(0, 16);
  // RFC 4122 version 5 / variant 1 format so deterministic IDs pass strict UUID validation
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export function getDeterministicBroadcastChannelId(schoolId) {
  return buildDeterministicRadioUuid(`schoolflow-radio:v1:broadcast:${String(schoolId || "").trim().toLowerCase()}:school-broadcast`);
}

export function getDeterministicTeachersChannelId(schoolId) {
  return buildDeterministicRadioUuid(`schoolflow-radio:v1:teachers:${String(schoolId || "").trim().toLowerCase()}:teachers-only`);
}

export function getDeterministicTeacherAllStaffChannelId(schoolId) {
  return buildDeterministicRadioUuid(
    `schoolflow-radio:v1:teacher-all-staff:${String(schoolId || "").trim().toLowerCase()}:teacher-audience-all-staff`
  );
}

export function getDeterministicTeacherAdminsChannelId(schoolId) {
  return buildDeterministicRadioUuid(
    `schoolflow-radio:v1:teacher-admins:${String(schoolId || "").trim().toLowerCase()}:teacher-audience-admins`
  );
}

export function getDeterministicParentsBroadcastChannelId(schoolId) {
  return buildDeterministicRadioUuid(`schoolflow-radio:v1:parents-broadcast:${String(schoolId || "").trim().toLowerCase()}:parents-broadcast`);
}

export function getDeterministicPrivateChannelId(schoolId, userA, userB) {
  const pairKey = buildDirectPairKey(userA, userB);
  if (!pairKey) return "";
  return buildDeterministicRadioUuid(`schoolflow-radio:v1:private:${String(schoolId || "").trim().toLowerCase()}:${pairKey}`);
}

function getDeterministicChannelIdForTeacherAudience(schoolId, audience) {
  if (audience === "all_staff") return getDeterministicTeacherAllStaffChannelId(schoolId);
  if (audience === "admins_only") return getDeterministicTeacherAdminsChannelId(schoolId);
  if (audience === "teachers_only") return getDeterministicTeachersChannelId(schoolId);
  return "";
}

function buildTeacherBroadcastAudienceOptions(schoolId, channels = []) {
  return RADIO_TEACHER_BROADCAST_AUDIENCES.map((key) => {
    const meta = RADIO_TEACHER_AUDIENCE_META[key];
    const matched = channels.find((c) => c.channel_category === meta.channelCategory);
    return {
      key: meta.key,
      audience: meta.key,
      label: meta.label,
      shortLabel: meta.shortLabel,
      description: meta.description,
      channelCategory: meta.channelCategory,
      channelId: matched?.id || getDeterministicChannelIdForTeacherAudience(schoolId, key),
    };
  });
}

// Message-level read isolation:
// For 'teacher_admins' (Administrators Only), ONLY same-school admin/head_teacher and the
// sending teacher themselves may read, list, mark listened, or request playback URLs.
// Other teachers NEVER see or play another teacher's Administrators-Only broadcast.
function canUserReadChannelMessage(channelCategory, senderUserId, userId, userRole) {
  if (channelCategory === "teacher_admins") {
    return isRadioLeadershipRole(userRole) || (isRadioTeacherRole(userRole) && senderUserId === userId);
  }
  return true;
}

// Strict channel-to-audience binding enforced across acquire_floor, create_upload_intent,
// and finalize_voice_message to prevent manipulated channel IDs or audience bypasses.
function validateChannelAudienceBinding({ channelCategory, rawBroadcastAudience, userRole }) {
  const rawStr = rawBroadcastAudience === undefined || rawBroadcastAudience === null
    ? ""
    : String(rawBroadcastAudience).trim();

  if (rawStr && isParentTargetingAudience(rawStr) && !canTransmitParentsBroadcast(userRole)) {
    return {
      ok: false,
      status: 403,
      code: "PARENT_BROADCAST_ADMIN_ONLY",
      error: "Teachers are not permitted to broadcast to parents or guardians.",
    };
  }

  const normAudience = rawStr ? normalizeTeacherBroadcastAudience(rawStr) : "";
  if (rawStr && !normAudience) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_TEACHER_AUDIENCE",
      error: "Invalid broadcast audience. Choose All Staff, Administrators Only, or Teachers Only.",
    };
  }

  if (channelCategory === "teacher_all_staff") {
    if (!isRadioTeacherRole(userRole)) {
      return {
        ok: false,
        status: 403,
        code: "TEACHER_BROADCAST_ONLY",
        error: "Only teachers in this school can transmit on this teacher broadcast channel.",
      };
    }
    if (!normAudience) {
      return {
        ok: false,
        status: 400,
        code: "TEACHER_AUDIENCE_REQUIRED",
        error: "Select a valid broadcast audience (All Staff) before transmitting.",
      };
    }
    if (normAudience !== "all_staff") {
      return {
        ok: false,
        status: 403,
        code: "AUDIENCE_CHANNEL_MISMATCH",
        error: "Selected broadcast audience does not match this radio channel.",
      };
    }
    return { ok: true, effectiveAudience: "all_staff" };
  }

  if (channelCategory === "teacher_admins") {
    if (!isRadioTeacherRole(userRole)) {
      return {
        ok: false,
        status: 403,
        code: "TEACHER_BROADCAST_ONLY",
        error: "Only teachers in this school can transmit on this teacher broadcast channel.",
      };
    }
    if (!normAudience) {
      return {
        ok: false,
        status: 400,
        code: "TEACHER_AUDIENCE_REQUIRED",
        error: "Select a valid broadcast audience (Administrators Only) before transmitting.",
      };
    }
    if (normAudience !== "admins_only") {
      return {
        ok: false,
        status: 403,
        code: "AUDIENCE_CHANNEL_MISMATCH",
        error: "Selected broadcast audience does not match this radio channel.",
      };
    }
    return { ok: true, effectiveAudience: "admins_only" };
  }

  if (channelCategory === "teachers") {
    if (!isRadioTeacherRole(userRole)) {
      return {
        ok: false,
        status: 403,
        code: "TEACHERS_CHANNEL_ONLY",
        error: "Only teachers in this school can transmit on the Teachers Channel.",
      };
    }
    if (normAudience && normAudience !== "teachers_only") {
      return {
        ok: false,
        status: 403,
        code: "AUDIENCE_CHANNEL_MISMATCH",
        error: "Selected broadcast audience does not match the Teachers Only channel.",
      };
    }
    return { ok: true, effectiveAudience: "teachers_only" };
  }

  if (channelCategory === "parents_broadcast" && !canTransmitParentsBroadcast(userRole)) {
    return {
      ok: false,
      status: 403,
      code: "PARENT_BROADCAST_ADMIN_ONLY",
      error: "Only school administrators can broadcast to parents.",
    };
  }

  if (rawStr) {
    return {
      ok: false,
      status: 403,
      code: "AUDIENCE_CHANNEL_MISMATCH",
      error: "Teacher broadcast audience selection cannot be applied to this channel.",
    };
  }

  return { ok: true, effectiveAudience: null };
}

function isMissingRadioSchemaError(status, text) {
  const s = String(text || "");
  return (
    status === 404 ||
    s.includes("PGRST205") ||
    s.includes("PGRST202") ||
    s.includes("42P01") ||
    s.includes("42883") ||
    s.includes("Could not find the table") ||
    s.includes("Could not find the function") ||
    /relation\s+"[^"]+"\s+does not exist/i.test(s) ||
    /function\s+[^\s]+\s+does not exist/i.test(s)
  );
}

function isSupabaseAuthError(status, text) {
  if (status === 401) return true;
  const s = String(text || "");
  return s.includes("PGRST301") || /jwt\s+expired|invalid\s+jwt|bad_jwt/i.test(s);
}

function sendSessionExpired(res) {
  return sendJson(res, 401, {
    code: "SESSION_EXPIRED",
    error: "Your sign-in session has expired. Please refresh or sign in again to continue using SchoolFlow Radio.",
  });
}

// ---------------------------------------------------------------------------
// In-memory fallback store (used seamlessly when Radio migrations are not yet
// applied on a local/staging instance, AND exercised by automated E2E tests).
// Strictly partitioned by schoolId and enforcing identical RBAC & locks.
// ---------------------------------------------------------------------------
const fallbackSettingsBySchool = new Map();
const fallbackChannelsBySchool = new Map();
const fallbackMembersByChannel = new Map();
const fallbackLocksByChannel = new Map();
const fallbackPresenceBySchool = new Map();
const fallbackUploadIntentsById = new Map();
const fallbackVoiceMessagesByChannel = new Map();
const fallbackVoiceReadsByMessage = new Map();
const fallbackVoiceBlobsByPath = new Map(); // Only used in fallback mode when Supabase Storage bucket is absent
const fallbackAuditLog = [];

export function __resetFallbackRadioForTests() {
  fallbackSettingsBySchool.clear();
  fallbackChannelsBySchool.clear();
  fallbackMembersByChannel.clear();
  fallbackLocksByChannel.clear();
  fallbackPresenceBySchool.clear();
  fallbackUploadIntentsById.clear();
  fallbackVoiceMessagesByChannel.clear();
  fallbackVoiceReadsByMessage.clear();
  fallbackVoiceBlobsByPath.clear();
  fallbackAuditLog.length = 0;
}

function getFallbackSettings(schoolId) {
  if (!fallbackSettingsBySchool.has(schoolId)) {
    fallbackSettingsBySchool.set(schoolId, {
      school_id: schoolId,
      voice_retention_days: RADIO_DEFAULT_RETENTION_DAYS,
      allow_teacher_groups: true,
      updated_at: new Date().toISOString(),
    });
  }
  return fallbackSettingsBySchool.get(schoolId);
}

function getFallbackSchoolChannels(schoolId) {
  if (!fallbackChannelsBySchool.has(schoolId)) {
    fallbackChannelsBySchool.set(schoolId, new Map());
  }
  return fallbackChannelsBySchool.get(schoolId);
}

function getFallbackPresenceMap(schoolId) {
  if (!fallbackPresenceBySchool.has(schoolId)) {
    fallbackPresenceBySchool.set(schoolId, new Map());
  }
  return fallbackPresenceBySchool.get(schoolId);
}

function getFallbackLock(channelId, schoolId) {
  if (!fallbackLocksByChannel.has(channelId)) {
    fallbackLocksByChannel.set(channelId, {
      channel_id: channelId,
      school_id: schoolId,
      active_speaker_user_id: null,
      active_speaker_name: null,
      active_speaker_role: null,
      transmission_id: null,
      floor_epoch: 0,
      is_emergency: false,
      transport_mode: "webrtc",
      broadcast_audience: null,
      locked_at: null,
      lock_expires_at: null,
      updated_at: new Date().toISOString(),
    });
  }
  return fallbackLocksByChannel.get(channelId);
}

function makeSupabaseHeaders(anonKey, token, { serviceRoleKey = "", prefer = "" } = {}) {
  const bearer = serviceRoleKey || token;
  const headers = {
    apikey: serviceRoleKey || anonKey,
    Authorization: `Bearer ${bearer}`,
    Accept: "application/json",
  };
  if (prefer) headers.Prefer = prefer;
  return headers;
}

async function fetchJsonSafe(url, options) {
  const res = await fetch(url, options);
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { ok: res.ok, status: res.status, text, json };
}

// Fetch verified active staff directory strictly scoped to auth.schoolId
async function fetchSchoolStaffDirectory({ url, anonKey, token, serviceRoleKey, schoolId }) {
  // 1. Prefer hardened Radio directory RPC if migration is applied
  const rpcRes = await fetchJsonSafe(`${url}/rest/v1/rpc/schoolflow_radio_staff_directory`, {
    method: "POST",
    headers: {
      ...makeSupabaseHeaders(anonKey, token),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_school_id: schoolId }),
  });

  if (rpcRes.ok && Array.isArray(rpcRes.json)) {
    return {
      schemaReady: true,
      staff: rpcRes.json
        .filter((row) => row?.user_id && isRadioStaffRole(row.role_key))
        .map((row) => ({
          user_id: String(row.user_id),
          full_name: cleanText(row.full_name || "Staff Member", 120) || "Staff Member",
          role: normalizeRadioRole(row.role_key),
          availability: RADIO_AVAILABILITIES.includes(row.availability) ? row.availability : "available",
          status_note: cleanText(row.status_note || "", 80),
          last_seen_at: row.last_seen_at || null,
        })),
    };
  }

  // 2. Fallback: query school_memberships + profiles strictly for schoolId
  const headers = makeSupabaseHeaders(anonKey, token, { serviceRoleKey });
  const [memRes, profRes] = await Promise.all([
    fetchJsonSafe(
      `${url}/rest/v1/school_memberships?school_id=eq.${encodeURIComponent(
        schoolId
      )}&status=eq.active&select=user_id,role_key,status`,
      { method: "GET", headers }
    ),
    fetchJsonSafe(
      `${url}/rest/v1/profiles?school_id=eq.${encodeURIComponent(
        schoolId
      )}&select=id,full_name,role`,
      { method: "GET", headers }
    ),
  ]);

  const byId = new Map();
  if (profRes.ok && Array.isArray(profRes.json)) {
    for (const p of profRes.json) {
      const role = normalizeRadioRole(p?.role);
      if (p?.id && isRadioStaffRole(role)) {
        byId.set(String(p.id), {
          user_id: String(p.id),
          full_name: cleanText(p.full_name || "Staff Member", 120) || "Staff Member",
          role,
          availability: "available",
          status_note: "",
          last_seen_at: null,
        });
      }
    }
  }
  if (memRes.ok && Array.isArray(memRes.json)) {
    for (const m of memRes.json) {
      const role = normalizeRadioRole(m?.role_key);
      if (m?.user_id && isRadioStaffRole(role)) {
        const uid = String(m.user_id);
        const existing = byId.get(uid);
        byId.set(uid, {
          user_id: uid,
          full_name: existing?.full_name || "Staff Member",
          role,
          availability: existing?.availability || "available",
          status_note: existing?.status_note || "",
          last_seen_at: existing?.last_seen_at || null,
        });
      }
    }
  }

  // Overlay fallback presence when running without migration
  const pMap = getFallbackPresenceMap(schoolId);
  for (const [uid, entry] of byId.entries()) {
    const p = pMap.get(uid);
    if (p) {
      entry.availability = p.availability;
      entry.status_note = p.status_note || "";
      entry.last_seen_at = p.last_seen_at || null;
    }
  }

  return {
    schemaReady: !isMissingRadioSchemaError(rpcRes.status, rpcRes.text),
    staff: [...byId.values()].sort((a, b) => a.full_name.localeCompare(b.full_name)),
  };
}

// Fetch school display name for clear sender/school identification on parent and staff broadcasts
async function fetchSchoolDisplayName({ url, anonKey, token, serviceRoleKey, schoolId }) {
  const headers = makeSupabaseHeaders(anonKey, token, { serviceRoleKey });
  try {
    const res = await fetchJsonSafe(
      `${url}/rest/v1/schools?id=eq.${encodeURIComponent(schoolId)}&select=id,name&limit=1`,
      { method: "GET", headers }
    );
    if (res.ok && Array.isArray(res.json) && res.json[0]?.name) {
      return cleanText(res.json[0].name, 120) || "Your School";
    }
  } catch {
    // Graceful fallback when optional schools metadata lookup is unavailable
  }
  return "Your School";
}

// Dynamically verify that an authenticated parent is STILL active in schoolId.
// Immediately revokes access if a parent membership is deactivated/removed, if guardian links
// are deleted, or if all linked children in that school are deactivated.
async function verifyActiveParentInSchool({ url, anonKey, token, serviceRoleKey, schoolId, userId }) {
  const headers = makeSupabaseHeaders(anonKey, token, { serviceRoleKey });

  // 1. Check school_memberships if present: any inactive/removed parent membership immediately blocks access
  const memRes = await fetchJsonSafe(
    `${url}/rest/v1/school_memberships?school_id=eq.${encodeURIComponent(
      schoolId
    )}&user_id=eq.${encodeURIComponent(userId)}&role_key=eq.parent&select=status`,
    { method: "GET", headers }
  );
  if (memRes.ok && Array.isArray(memRes.json) && memRes.json.length > 0) {
    const hasActive = memRes.json.some(
      (row) => String(row?.status || "active").trim().toLowerCase() === "active"
    );
    if (!hasActive) {
      return { active: false, reason: "PARENT_MEMBERSHIP_INACTIVE" };
    }
  }

  // 2. Verify active guardian link in this exact school (fail closed if unavailable or empty)
  const guardRes = await fetchJsonSafe(
    `${url}/rest/v1/student_guardians?school_id=eq.${encodeURIComponent(
      schoolId
    )}&guardian_user_id=eq.${encodeURIComponent(userId)}&select=student_id,school_id`,
    { method: "GET", headers }
  );
  if (!guardRes.ok || !Array.isArray(guardRes.json)) {
    return { active: false, reason: "PARENT_VERIFICATION_FAILED" };
  }
  const linkedStudentIds = guardRes.json
    .filter((r) => r?.school_id === schoolId && r?.student_id)
    .map((r) => String(r.student_id));
  if (linkedStudentIds.length === 0) {
    return { active: false, reason: "PARENT_GUARDIAN_REMOVED" };
  }

  // 3. If students rows are queryable, verify at least one linked child in this school is active
  const stuRes = await fetchJsonSafe(
    `${url}/rest/v1/students?school_id=eq.${encodeURIComponent(
      schoolId
    )}&id=in.(${linkedStudentIds.map((id) => encodeURIComponent(id)).join(",")})&select=id,active`,
    { method: "GET", headers }
  );
  if (stuRes.ok && Array.isArray(stuRes.json)) {
    const hasActiveChild = stuRes.json.some((s) => s?.active !== false);
    if (!hasActiveChild) {
      return { active: false, reason: "PARENT_NO_ACTIVE_STUDENT" };
    }
  }

  return { active: true };
}

// Resolve active parent user IDs in a single school for notification fan-out (service-role only)
async function fetchActiveParentUserIdsForSchool({ url, anonKey, serviceRoleKey, schoolId }) {
  if (!serviceRoleKey) return [];
  const headers = makeSupabaseHeaders(anonKey, "", { serviceRoleKey });
  try {
    const res = await fetchJsonSafe(
      `${url}/rest/v1/student_guardians?school_id=eq.${encodeURIComponent(
        schoolId
      )}&guardian_user_id=not.is.null&select=guardian_user_id`,
      { method: "GET", headers }
    );
    if (!res.ok || !Array.isArray(res.json)) return [];
    return [...new Set(res.json.map((r) => String(r?.guardian_user_id || "")).filter((id) => isUuid(id)))];
  } catch {
    return [];
  }
}

function enrichRadioMessage(message, schoolName, channelCategory = "") {
  if (!message || typeof message !== "object") return message;
  const audience =
    normalizeTeacherBroadcastAudience(message.broadcast_audience) ||
    getTeacherAudienceForChannelCategory(channelCategory) ||
    null;
  const audienceLabel = audience ? formatTeacherBroadcastAudienceLabel(audience) : null;
  return {
    ...message,
    school_name: message.school_name || schoolName || "Your School",
    sender_role_label: formatRadioRoleLabel(message.sender_role),
    broadcast_audience: audience,
    broadcast_audience_label: audienceLabel,
  };
}

// Optional Cloudflare Calls TURN server credentials — strictly $0 unless env vars are explicitly configured
async function resolveIceServers() {
  const iceServers = RADIO_DEFAULT_STUN_SERVERS.map((s) => ({ ...s }));
  const cfKeyId = String(process.env.CLOUDFLARE_TURN_KEY_ID || "").trim();
  const cfToken = String(process.env.CLOUDFLARE_TURN_API_TOKEN || "").trim();

  if (!cfKeyId || !cfToken) {
    return {
      iceServers,
      turnEnabled: false,
      provider: "public-stun-with-ptt-burst-fallback",
    };
  }

  try {
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKeyId)}/credentials/generate-ice-servers`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${cfToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ttl: 1800 }),
      }
    );
    if (res.ok) {
      const data = await res.json().catch(() => null);
      if (Array.isArray(data?.iceServers) && data.iceServers.length) {
        return {
          iceServers: [...iceServers, ...data.iceServers],
          turnEnabled: true,
          provider: "cloudflare-turn",
        };
      }
    }
  } catch {
    // Gracefully degrade to $0 public STUN + PTT-burst fallback
  }

  return {
    iceServers,
    turnEnabled: false,
    provider: "public-stun-with-ptt-burst-fallback",
  };
}

// Persist Radio notification to school_notifications (fire-and-forget safe, strictly same-school)
async function dispatchRadioNotifications({
  url,
  anonKey,
  serviceRoleKey,
  schoolId,
  recipientUserIds,
  eventType,
  entityId,
  title,
  body,
  metadata = {},
}) {
  if (!serviceRoleKey || !Array.isArray(recipientUserIds) || !recipientUserIds.length) return;
  const rows = [...new Set(recipientUserIds)].map((uid) => ({
    school_id: schoolId,
    recipient_user_id: uid,
    event_type: eventType,
    entity_type: "radio_channel",
    entity_id: entityId,
    title: cleanText(title, 120),
    body: cleanText(body, 280),
    metadata,
  }));
  try {
    await fetch(
      `${url}/rest/v1/school_notifications?on_conflict=school_id,recipient_user_id,event_type,entity_id`,
      {
        method: "POST",
        headers: {
          ...makeSupabaseHeaders(anonKey, "", {
            serviceRoleKey,
            prefer: "resolution=ignore-duplicates,return=minimal",
          }),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(rows),
      }
    );
  } catch {
    // Notification fan-out must never block live voice transmission
  }
}

// Ensure fallback School-Wide Broadcast channel exists with a deterministic per-school UUID
// so serverless cold starts / horizontal scaling never orphan active broadcast sessions.
function ensureFallbackBroadcastChannel(schoolId, creatorUserId) {
  const schoolChans = getFallbackSchoolChannels(schoolId);
  const id = getDeterministicBroadcastChannelId(schoolId);
  if (schoolChans.has(id)) {
    return schoolChans.get(id);
  }
  for (const ch of schoolChans.values()) {
    if (ch.channel_type === "broadcast" && ch.slug === "school-broadcast") {
      return ch;
    }
  }
  const now = new Date().toISOString();
  const ch = {
    id,
    school_id: schoolId,
    channel_type: "broadcast",
    channel_category: "broadcast",
    name: "School-Wide Broadcast",
    description: "Official all-staff announcements and emergency intercom from school leadership.",
    slug: "school-broadcast",
    direct_pair_key: null,
    allow_teachers_talk: false,
    emergency_override_dnd: true,
    is_archived: false,
    created_by: creatorUserId,
    created_at: now,
    updated_at: now,
  };
  schoolChans.set(id, ch);
  getFallbackLock(id, schoolId);
  return ch;
}

// Ensure fallback Teacher-Only channel exists with a deterministic per-school UUID.
function ensureFallbackTeachersChannel(schoolId, creatorUserId) {
  const schoolChans = getFallbackSchoolChannels(schoolId);
  const id = getDeterministicTeachersChannelId(schoolId);
  if (schoolChans.has(id)) {
    return schoolChans.get(id);
  }
  const now = new Date().toISOString();
  const ch = {
    id,
    school_id: schoolId,
    channel_type: "group",
    channel_category: "teachers",
    name: "Teachers Channel",
    description: "Dedicated teacher-only radio channel for teachers in this school.",
    slug: "teachers-only",
    direct_pair_key: null,
    allow_teachers_talk: true,
    emergency_override_dnd: false,
    is_archived: false,
    created_by: creatorUserId,
    created_at: now,
    updated_at: now,
  };
  schoolChans.set(id, ch);
  getFallbackLock(id, schoolId);
  return ch;
}

// Ensure fallback Teacher Broadcast (All Staff: admin, head_teacher, teacher) channel exists.
function ensureFallbackTeacherAllStaffChannel(schoolId, creatorUserId) {
  const schoolChans = getFallbackSchoolChannels(schoolId);
  const id = getDeterministicTeacherAllStaffChannelId(schoolId);
  if (schoolChans.has(id)) {
    return schoolChans.get(id);
  }
  const now = new Date().toISOString();
  const ch = {
    id,
    school_id: schoolId,
    channel_type: "group",
    channel_category: "teacher_all_staff",
    name: RADIO_TEACHER_AUDIENCE_META.all_staff.channelName,
    description: "Teacher broadcasts delivered to administrators, head teachers, and teachers within this school (parents excluded).",
    slug: RADIO_TEACHER_AUDIENCE_META.all_staff.slug,
    direct_pair_key: null,
    allow_teachers_talk: true,
    emergency_override_dnd: false,
    is_archived: false,
    created_by: creatorUserId,
    created_at: now,
    updated_at: now,
  };
  schoolChans.set(id, ch);
  getFallbackLock(id, schoolId);
  return ch;
}

// Ensure fallback Teacher Broadcast (Administrators Only: admin, head_teacher) channel exists.
function ensureFallbackTeacherAdminsChannel(schoolId, creatorUserId) {
  const schoolChans = getFallbackSchoolChannels(schoolId);
  const id = getDeterministicTeacherAdminsChannelId(schoolId);
  if (schoolChans.has(id)) {
    return schoolChans.get(id);
  }
  const now = new Date().toISOString();
  const ch = {
    id,
    school_id: schoolId,
    channel_type: "group",
    channel_category: "teacher_admins",
    name: RADIO_TEACHER_AUDIENCE_META.admins_only.channelName,
    description: "Teacher broadcasts delivered strictly to administrators and head teachers within this school.",
    slug: RADIO_TEACHER_AUDIENCE_META.admins_only.slug,
    direct_pair_key: null,
    allow_teachers_talk: true,
    emergency_override_dnd: false,
    is_archived: false,
    created_by: creatorUserId,
    created_at: now,
    updated_at: now,
  };
  schoolChans.set(id, ch);
  getFallbackLock(id, schoolId);
  return ch;
}

function ensureFallbackTeacherAudienceChannel(schoolId, audience, creatorUserId) {
  if (audience === "all_staff") return ensureFallbackTeacherAllStaffChannel(schoolId, creatorUserId);
  if (audience === "admins_only") return ensureFallbackTeacherAdminsChannel(schoolId, creatorUserId);
  if (audience === "teachers_only") return ensureFallbackTeachersChannel(schoolId, creatorUserId);
  return null;
}

// Ensure fallback Admin-to-Parent Broadcast channel exists with a deterministic per-school UUID.
function ensureFallbackParentsBroadcastChannel(schoolId, creatorUserId) {
  const schoolChans = getFallbackSchoolChannels(schoolId);
  const id = getDeterministicParentsBroadcastChannelId(schoolId);
  if (schoolChans.has(id)) {
    return schoolChans.get(id);
  }
  const now = new Date().toISOString();
  const ch = {
    id,
    school_id: schoolId,
    channel_type: "broadcast",
    channel_category: "parents_broadcast",
    name: "Parents Broadcast",
    description: "Official live voice announcements from school administrators to all parents in this school (receive-only for parents).",
    slug: "parents-broadcast",
    direct_pair_key: null,
    allow_teachers_talk: false,
    emergency_override_dnd: false,
    is_archived: false,
    created_by: creatorUserId,
    created_at: now,
    updated_at: now,
  };
  schoolChans.set(id, ch);
  getFallbackLock(id, schoolId);
  return ch;
}

// Ensure fallback 1:1 Private channel exists with a deterministic per-school, per-pair UUID.
// Only called after verifying BOTH participants are active staff in the exact same school.
function ensureFallbackPrivateChannel(schoolId, userId, targetUserId, targetName = "Staff Member") {
  const pairKey = buildDirectPairKey(userId, targetUserId);
  const id = getDeterministicPrivateChannelId(schoolId, userId, targetUserId);
  const schoolChans = getFallbackSchoolChannels(schoolId);
  let ch =
    schoolChans.get(id) ||
    [...schoolChans.values()].find((c) => c.channel_type === "private" && c.direct_pair_key === pairKey);
  if (!ch) {
    const now = new Date().toISOString();
    ch = {
      id,
      school_id: schoolId,
      channel_type: "private",
      channel_category: "private",
      name: targetName || "Direct Radio",
      description: null,
      slug: null,
      direct_pair_key: pairKey,
      allow_teachers_talk: true,
      emergency_override_dnd: false,
      is_archived: false,
      created_by: userId,
      created_at: now,
      updated_at: now,
    };
    schoolChans.set(id, ch);
    const mems = new Map();
    mems.set(userId, {
      channel_id: id,
      school_id: schoolId,
      user_id: userId,
      member_role: "member",
      muted: false,
    });
    mems.set(targetUserId, {
      channel_id: id,
      school_id: schoolId,
      user_id: targetUserId,
      member_role: "member",
      muted: false,
    });
    fallbackMembersByChannel.set(id, mems);
    getFallbackLock(id, schoolId);
  }
  return ch;
}

// Safely resolve or re-hydrate ONLY deterministic Broadcast / Teachers / Parents Broadcast or verified
// same-school 1:1 Private channels after serverless instance recycles. Never re-hydrates unknown,
// cross-school, or unauthorized channels.
function resolveFallbackChannelForUser({ schoolId, userId, userRole, channelId, staffList }) {
  const schoolChans = getFallbackSchoolChannels(schoolId);
  const existing = schoolChans.get(channelId);
  if (existing) return existing;

  if (channelId === getDeterministicBroadcastChannelId(schoolId) && isRadioStaffRole(userRole)) {
    return ensureFallbackBroadcastChannel(schoolId, userId);
  }

  if (channelId === getDeterministicTeachersChannelId(schoolId) && canAccessTeachersChannel(userRole)) {
    return ensureFallbackTeachersChannel(schoolId, userId);
  }

  if (
    channelId === getDeterministicTeacherAllStaffChannelId(schoolId) &&
    canAccessTeacherAudienceChannel(userRole, "teacher_all_staff")
  ) {
    return ensureFallbackTeacherAllStaffChannel(schoolId, userId);
  }

  if (
    channelId === getDeterministicTeacherAdminsChannelId(schoolId) &&
    canAccessTeacherAudienceChannel(userRole, "teacher_admins")
  ) {
    return ensureFallbackTeacherAdminsChannel(schoolId, userId);
  }

  if (channelId === getDeterministicParentsBroadcastChannelId(schoolId) && canAccessParentsBroadcast(userRole)) {
    return ensureFallbackParentsBroadcastChannel(schoolId, userId);
  }

  if (isRadioStaffRole(userRole)) {
    for (const person of Array.isArray(staffList) ? staffList : []) {
      if (!person?.user_id || person.user_id === userId || !isRadioStaffRole(person.role)) continue;
      if (getDeterministicPrivateChannelId(schoolId, userId, person.user_id) === channelId) {
        return ensureFallbackPrivateChannel(schoolId, userId, person.user_id, person.full_name);
      }
    }
  }
  return null;
}

function sendFallbackTransmitDenied(res, ch, userId, userRole, schoolId) {
  if (isRadioParentRole(userRole)) {
    return sendJson(res, 403, {
      code: "PARENT_RECEIVE_ONLY",
      error: "Parents have receive-only access to school broadcasts and cannot transmit audio.",
    });
  }
  if (!ch) {
    return sendJson(res, 403, {
      code: "CHANNEL_NOT_FOUND_OR_DENIED",
      error: "This radio channel is no longer available or you do not have access to it. Refresh your channel list and try again.",
    });
  }
  if (ch.school_id !== schoolId || ch.is_archived) {
    return sendJson(res, 403, {
      code: "CHANNEL_ACCESS_DENIED",
      error: "You do not have access to this radio channel.",
    });
  }
  if (ch.channel_category === "parents_broadcast" && !canTransmitParentsBroadcast(userRole)) {
    return sendJson(res, 403, {
      code: "PARENT_BROADCAST_ADMIN_ONLY",
      error: "Only school administrators can broadcast to parents.",
    });
  }
  if (ch.channel_category === "teachers" && !canTransmitTeachersChannel(userRole)) {
    return sendJson(res, 403, {
      code: "TEACHERS_CHANNEL_ONLY",
      error: "Only teachers in this school can transmit on the Teachers Channel.",
    });
  }
  if (
    (ch.channel_category === "teacher_all_staff" || ch.channel_category === "teacher_admins") &&
    !canTransmitTeacherAudienceChannel(userRole, ch.channel_category)
  ) {
    return sendJson(res, 403, {
      code: "TEACHER_BROADCAST_ONLY",
      error: "Only teachers in this school can transmit on this teacher broadcast channel.",
    });
  }
  if (ch.channel_type === "broadcast" && !canSendSchoolBroadcast(userRole)) {
    return sendJson(res, 403, {
      code: "BROADCAST_LEADERSHIP_ONLY",
      error: "Only school administrators and head teachers can broadcast to the whole school.",
    });
  }
  return sendJson(res, 403, {
    code: "CHANNEL_TRANSMIT_DENIED",
    error: "You do not have permission to send audio to this channel.",
  });
}

function canUserAccessFallbackChannel(channel, userId, userRole, schoolId) {
  if (!channel || channel.school_id !== schoolId || channel.is_archived) return false;
  if (channel.channel_category === "parents_broadcast") {
    return canAccessParentsBroadcast(userRole);
  }
  if (isTeacherAudienceCategory(channel.channel_category)) {
    return canAccessTeacherAudienceChannel(userRole, channel.channel_category);
  }
  if (channel.channel_type === "broadcast") {
    return isRadioStaffRole(userRole);
  }
  if (!isRadioStaffRole(userRole)) return false;
  const members = fallbackMembersByChannel.get(channel.id);
  return Boolean(members && members.has(userId));
}

function canUserTransmitFallbackChannel(channel, userId, userRole, schoolId) {
  if (!canUserAccessFallbackChannel(channel, userId, userRole, schoolId)) return false;
  if (channel.channel_category === "parents_broadcast") {
    return canTransmitParentsBroadcast(userRole);
  }
  if (isTeacherAudienceCategory(channel.channel_category)) {
    return canTransmitTeacherAudienceChannel(userRole, channel.channel_category);
  }
  if (channel.channel_type === "broadcast") {
    return canSendSchoolBroadcast(userRole);
  }
  const members = fallbackMembersByChannel.get(channel.id);
  const myMem = members?.get(userId);
  return Boolean(myMem && myMem.member_role !== "listener");
}

function serializeFallbackChannel(channel, userId, userRole, staffById, schoolName = "Your School") {
  const isParentsBroadcast = channel.channel_category === "parents_broadcast";
  const isTeachersChannel = channel.channel_category === "teachers";
  const isTeacherAllStaff = channel.channel_category === "teacher_all_staff";
  const isTeacherAdmins = channel.channel_category === "teacher_admins";
  const isTeacherAudience = isTeacherAudienceCategory(channel.channel_category);
  const broadcastAudience = getTeacherAudienceForChannelCategory(channel.channel_category) || null;
  const broadcastAudienceLabel = broadcastAudience ? formatTeacherBroadcastAudienceLabel(broadcastAudience) : null;
  const membersMap = fallbackMembersByChannel.get(channel.id);
  let members = [];
  if (isTeachersChannel) {
    members = [...staffById.values()]
      .filter((s) => isRadioTeacherRole(s.role))
      .map((s) => ({
        channel_id: channel.id,
        school_id: channel.school_id,
        user_id: s.user_id,
        member_role: "member",
        muted: false,
        full_name: s.full_name,
        role: s.role,
      }));
  } else if (isTeacherAllStaff) {
    members = [...staffById.values()]
      .filter((s) => isRadioTeacherAllStaffRecipientRole(s.role))
      .map((s) => ({
        channel_id: channel.id,
        school_id: channel.school_id,
        user_id: s.user_id,
        member_role: isRadioTeacherRole(s.role) ? "speaker" : "listener",
        muted: false,
        full_name: s.full_name,
        role: s.role,
      }));
  } else if (isTeacherAdmins) {
    members = [...staffById.values()]
      .filter((s) => isRadioLeadershipRole(s.role))
      .map((s) => ({
        channel_id: channel.id,
        school_id: channel.school_id,
        user_id: s.user_id,
        member_role: "listener",
        muted: false,
        full_name: s.full_name,
        role: s.role,
      }));
  } else if (!isParentsBroadcast && membersMap) {
    members = [...membersMap.values()].map((m) => ({
      ...m,
      full_name: staffById.get(m.user_id)?.full_name || "Staff Member",
      role: staffById.get(m.user_id)?.role || "staff",
    }));
  }
  const myMem = membersMap?.get(userId) || null;
  const lock = getFallbackLock(channel.id, channel.school_id);
  const activeLock = isFloorLockActive(lock) ? lock : null;
  const msgs = (fallbackVoiceMessagesByChannel.get(channel.id) || []).filter(
    (m) =>
      Date.parse(m.expires_at) > Date.now() &&
      canUserReadChannelMessage(channel.channel_category, m.sender_user_id, userId, userRole)
  );
  const unreadVoiceCount = msgs.filter((m) => {
    if (m.sender_user_id === userId) return false;
    const reads = fallbackVoiceReadsByMessage.get(m.id);
    return !(reads && reads.has(userId));
  }).length;
  let lastMessageAt = null;
  for (const m of msgs) {
    if (m.created_at && (!lastMessageAt || Date.parse(m.created_at) > Date.parse(lastMessageAt))) {
      lastMessageAt = m.created_at;
    }
  }

  let displayName = channel.name;
  let peerUserId = null;
  if (channel.channel_type === "private") {
    const other = members.find((m) => m.user_id !== userId);
    if (other) {
      displayName = other.full_name;
      peerUserId = other.user_id;
    }
  }

  return {
    ...channel,
    school_name: schoolName || "Your School",
    audience: isParentsBroadcast
      ? "parents"
      : broadcastAudience || "staff",
    broadcast_audience: broadcastAudience,
    broadcast_audience_label: broadcastAudienceLabel,
    display_name: displayName,
    peer_user_id: peerUserId,
    members,
    member_count: isParentsBroadcast
      ? 0
      : channel.channel_type === "broadcast"
        ? staffById.size
        : members.length,
    my_member_role: isParentsBroadcast
      ? canTransmitParentsBroadcast(userRole)
        ? "speaker"
        : "listener"
      : isTeachersChannel
        ? "member"
        : isTeacherAllStaff || isTeacherAdmins
          ? isRadioTeacherRole(userRole)
            ? "speaker"
            : "listener"
          : myMem?.member_role ||
            (channel.channel_type === "broadcast"
              ? canSendSchoolBroadcast(userRole)
                ? "speaker"
                : "listener"
              : "member"),
    muted: Boolean(myMem?.muted),
    can_transmit: canUserTransmitFallbackChannel(channel, userId, userRole, channel.school_id),
    can_emergency_broadcast: isParentsBroadcast
      ? canTransmitParentsBroadcast(userRole)
      : channel.channel_type === "broadcast" && canSendEmergencyBroadcast(userRole),
    can_manage_members:
      channel.channel_type === "group" &&
      !isTeacherAudience &&
      (isRadioLeadershipRole(userRole) ||
        channel.created_by === userId ||
        ["owner", "moderator"].includes(myMem?.member_role || "")),
    lock: activeLock
      ? {
          active_speaker_user_id: activeLock.active_speaker_user_id,
          active_speaker_name: activeLock.active_speaker_name,
          active_speaker_role: activeLock.active_speaker_role,
          transmission_id: activeLock.transmission_id,
          floor_epoch: activeLock.floor_epoch,
          is_emergency: Boolean(activeLock.is_emergency),
          transport_mode: activeLock.transport_mode || "webrtc",
          broadcast_audience: activeLock.broadcast_audience || broadcastAudience,
          broadcast_audience_label:
            formatTeacherBroadcastAudienceLabel(activeLock.broadcast_audience || broadcastAudience) || null,
          locked_at: activeLock.locked_at,
          lock_expires_at: activeLock.lock_expires_at,
        }
      : null,
    unread_voice_count: unreadVoiceCount,
    last_message_at: lastMessageAt,
  };
}

export async function handleRadioRequest(req, res) {
  const method = String(req.method || "GET").toUpperCase();
  if (method !== "GET" && method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  let auth;
  try {
    auth = await authenticateSupabaseRequest(req);
  } catch (err) {
    const status = err?.statusCode || 401;
    return sendJson(res, status, {
      code: err?.code || (status === 401 ? "SESSION_EXPIRED" : "AUTH_DENIED"),
      error: err?.message || "Sign in is required to use SchoolFlow Radio.",
    });
  }

  // Strict server-side role gate:
  // - Staff roles get staff-scoped Radio access.
  // - Active parents get receive-only access to their own school's Parents Broadcast channel ONLY.
  // - Students and unlinked accounts are ALWAYS rejected with 403.
  const normalizedRole = normalizeRadioRole(auth.role);
  const isStaffCaller = auth.portal === "staff" && isRadioStaffRole(normalizedRole);
  const isParentCaller = auth.portal === "parent" && isRadioParentRole(normalizedRole);
  if ((!isStaffCaller && !isParentCaller) || !auth.schoolId) {
    return sendJson(res, 403, {
      code: "RADIO_ACCESS_DENIED",
      error: "SchoolFlow Radio is restricted to authorized school staff and parent broadcast listeners.",
    });
  }

  const ip = getClientIp(req);
  try {
    enforceRateLimit({
      bucket: method === "GET" ? "radio_read" : "radio_write",
      key: `${auth.userId}:${ip}`,
      limit: method === "GET" ? 90 : 60,
      windowMs: 60 * 1000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, { error: err?.message || "Too many requests." });
  }

  const token = extractBearerToken(req);
  const { url, anonKey } = getSupabaseServerConfig(req);
  const serviceRoleKey = getMatchingServiceRoleKey(url);
  const userHeaders = makeSupabaseHeaders(anonKey, token);

  // Immediately revoke access for removed/deactivated parents on EVERY request
  if (isParentCaller) {
    const parentCheck = await verifyActiveParentInSchool({
      url,
      anonKey,
      token,
      serviceRoleKey,
      schoolId: auth.schoolId,
      userId: auth.userId,
    });
    if (!parentCheck.active) {
      return sendJson(res, 403, {
        code: "PARENT_ACCESS_REVOKED",
        error: "Your parent access to this school's broadcasts is no longer active.",
      });
    }
  }

  const reqUrl = new URL(req.url || "/api/radio", "http://localhost");
  const schoolName = await fetchSchoolDisplayName({
    url,
    anonKey,
    token,
    serviceRoleKey,
    schoolId: auth.schoolId,
  });

  // Load verified staff directory strictly for staff callers (parents NEVER receive staff directory data)
  let staffList = [];
  let useFallback = false;
  if (isStaffCaller) {
    const dirResult = await fetchSchoolStaffDirectory({
      url,
      anonKey,
      token,
      serviceRoleKey,
      schoolId: auth.schoolId,
    });
    staffList = dirResult.staff;
    if (!staffList.some((s) => s.user_id === auth.userId)) {
      staffList.push({
        user_id: auth.userId,
        full_name: cleanText(auth.fullName || auth.email || "Staff Member", 120) || "Staff Member",
        role: normalizedRole,
        availability: "available",
        status_note: "",
        last_seen_at: new Date().toISOString(),
      });
    }
    useFallback = !dirResult.schemaReady;
  }
  const staffById = new Map(staffList.map((s) => [s.user_id, s]));
  const callerName = isStaffCaller
    ? staffById.get(auth.userId)?.full_name || auth.fullName || "Staff Member"
    : cleanText(auth.fullName || auth.email || "Parent / Guardian", 120) || "Parent / Guardian";

  // =========================================================================
  // GET /api/radio
  // =========================================================================
  if (method === "GET") {
    const view = String(reqUrl.searchParams.get("view") || "bootstrap").trim().toLowerCase();

    if (view === "ice_servers") {
      const ice = await resolveIceServers();
      return sendJson(res, 200, ice);
    }

    if (view === "messages") {
      const channelId = String(reqUrl.searchParams.get("channelId") || "").trim();
      if (!isUuid(channelId)) {
        return sendJson(res, 400, { error: "A valid radio channel ID is required." });
      }

      let supabaseChannelCategory = "";
      if (!useFallback) {
        // Verify channel category authorization explicitly before fetching messages
        const chMetaRes = await fetchJsonSafe(
          `${url}/rest/v1/radio_channels?id=eq.${encodeURIComponent(
            channelId
          )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1&select=id,channel_type,channel_category,is_archived`,
          { method: "GET", headers: userHeaders }
        );
        if (isSupabaseAuthError(chMetaRes.status, chMetaRes.text)) {
          return sendSessionExpired(res);
        }
        if (isMissingRadioSchemaError(chMetaRes.status, chMetaRes.text)) {
          useFallback = true;
        } else if (!chMetaRes.ok || !Array.isArray(chMetaRes.json) || !chMetaRes.json[0]) {
          return sendJson(res, 403, {
            code: isParentCaller ? "STAFF_ONLY_CHANNEL" : "CHANNEL_ACCESS_DENIED",
            error: "You do not have access to this radio channel.",
          });
        } else {
          const chMeta = chMetaRes.json[0];
          supabaseChannelCategory = String(chMeta.channel_category || "");
          if (isParentCaller && chMeta.channel_category !== "parents_broadcast") {
            return sendJson(res, 403, {
              code: "STAFF_ONLY_CHANNEL",
              error: "Parents can only listen to their school's Parents Broadcast channel.",
            });
          }
          if (chMeta.channel_category === "parents_broadcast" && !canAccessParentsBroadcast(normalizedRole)) {
            return sendJson(res, 403, {
              code: "PARENT_BROADCAST_ADMIN_ONLY",
              error: "Only school administrators and active parents can access Parents Broadcast.",
            });
          }
          if (
            isTeacherAudienceCategory(chMeta.channel_category) &&
            !canAccessTeacherAudienceChannel(normalizedRole, chMeta.channel_category)
          ) {
            return sendJson(res, 403, {
              code: chMeta.channel_category === "teachers" ? "TEACHERS_CHANNEL_ONLY" : "AUDIENCE_ACCESS_DENIED",
              error:
                chMeta.channel_category === "teachers"
                  ? "Only teachers in this school can access the Teachers Channel."
                  : "You do not have permission to access this teacher broadcast audience.",
            });
          }
        }
      }

      if (!useFallback) {
        const msgRes = await fetchJsonSafe(
          `${url}/rest/v1/radio_voice_messages?channel_id=eq.${encodeURIComponent(
            channelId
          )}&school_id=eq.${encodeURIComponent(
            auth.schoolId
          )}&order=created_at.desc&limit=40&select=*`,
          { method: "GET", headers: userHeaders }
        );
        if (msgRes.ok && Array.isArray(msgRes.json)) {
          const readRes = await fetchJsonSafe(
            `${url}/rest/v1/radio_voice_message_reads?school_id=eq.${encodeURIComponent(
              auth.schoolId
            )}&user_id=eq.${encodeURIComponent(auth.userId)}&select=message_id,listened_at`,
            { method: "GET", headers: userHeaders }
          );
          const readSet = new Set(
            Array.isArray(readRes.json) ? readRes.json.map((r) => String(r.message_id)) : []
          );
          const allowedMsgs = msgRes.json.filter((m) =>
            canUserReadChannelMessage(supabaseChannelCategory, m.sender_user_id, auth.userId, normalizedRole)
          );
          return sendJson(res, 200, {
            storage: "supabase",
            school: { id: auth.schoolId, name: schoolName },
            schoolName,
            messages: allowedMsgs.map((m) =>
              enrichRadioMessage(
                {
                  ...m,
                  listened: m.sender_user_id === auth.userId || readSet.has(String(m.id)),
                },
                schoolName,
                supabaseChannelCategory
              )
            ),
          });
        }
        if (isSupabaseAuthError(msgRes.status, msgRes.text)) {
          return sendSessionExpired(res);
        }
        if (isMissingRadioSchemaError(msgRes.status, msgRes.text)) {
          useFallback = true;
        } else {
          return sendJson(res, msgRes.status || 403, { error: "Could not load voice messages for this channel." });
        }
      }

      // Fallback store messages
      const ch = resolveFallbackChannelForUser({
        schoolId: auth.schoolId,
        userId: auth.userId,
        userRole: normalizedRole,
        channelId,
        staffList,
      });
      if (!canUserAccessFallbackChannel(ch, auth.userId, normalizedRole, auth.schoolId)) {
        return sendJson(res, 403, {
          code: isParentCaller
            ? "STAFF_ONLY_CHANNEL"
            : ch
              ? "CHANNEL_ACCESS_DENIED"
              : "CHANNEL_NOT_FOUND_OR_DENIED",
          error: isParentCaller
            ? "Parents can only listen to their school's Parents Broadcast channel."
            : "You do not have access to this radio channel.",
        });
      }
      const nowMs = Date.now();
      const list = (fallbackVoiceMessagesByChannel.get(channelId) || [])
        .filter(
          (m) =>
            Date.parse(m.expires_at) > nowMs &&
            canUserReadChannelMessage(ch.channel_category, m.sender_user_id, auth.userId, normalizedRole)
        )
        .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))
        .slice(0, 40)
        .map((m) =>
          enrichRadioMessage(
            {
              ...m,
              listened:
                m.sender_user_id === auth.userId ||
                Boolean(fallbackVoiceReadsByMessage.get(m.id)?.has(auth.userId)),
            },
            schoolName,
            ch.channel_category
          )
        );
      return sendJson(res, 200, {
        storage: "fallback",
        school: { id: auth.schoolId, name: schoolName },
        schoolName,
        messages: list,
      });
    }

    // Default: view=bootstrap
    // ---- PARENT RECEIVE-ONLY BOOTSTRAP ----
    if (isParentCaller) {
      if (!useFallback) {
        const ensureParentBc = await fetchJsonSafe(
          `${url}/rest/v1/rpc/schoolflow_radio_ensure_parents_broadcast_channel`,
          {
            method: "POST",
            headers: { ...userHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ p_school_id: auth.schoolId }),
          }
        );

        if (ensureParentBc.ok) {
          const [chRes, lockRes, msgRes, readRes] = await Promise.all([
            fetchJsonSafe(
              `${url}/rest/v1/radio_channels?school_id=eq.${encodeURIComponent(
                auth.schoolId
              )}&channel_category=eq.parents_broadcast&is_archived=eq.false&order=updated_at.desc&select=*`,
              { method: "GET", headers: userHeaders }
            ),
            fetchJsonSafe(
              `${url}/rest/v1/radio_channel_locks?school_id=eq.${encodeURIComponent(
                auth.schoolId
              )}&select=*`,
              { method: "GET", headers: userHeaders }
            ),
            fetchJsonSafe(
              `${url}/rest/v1/radio_voice_messages?school_id=eq.${encodeURIComponent(
                auth.schoolId
              )}&order=created_at.desc&limit=40&select=*`,
              { method: "GET", headers: userHeaders }
            ),
            fetchJsonSafe(
              `${url}/rest/v1/radio_voice_message_reads?school_id=eq.${encodeURIComponent(
                auth.schoolId
              )}&user_id=eq.${encodeURIComponent(auth.userId)}&select=message_id`,
              { method: "GET", headers: userHeaders }
            ),
          ]);

          if (chRes.ok && Array.isArray(chRes.json)) {
            const lockByChannel = new Map(
              (Array.isArray(lockRes.json) ? lockRes.json : []).map((l) => [l.channel_id, l])
            );
            const readSet = new Set(
              (Array.isArray(readRes.json) ? readRes.json : []).map((r) => String(r.message_id))
            );
            const parentChannels = chRes.json.filter((c) => c.channel_category === "parents_broadcast");
            const allowedIds = new Set(parentChannels.map((c) => c.id));
            const unreadByChannel = new Map();
            for (const vm of Array.isArray(msgRes.json) ? msgRes.json : []) {
              if (!allowedIds.has(vm.channel_id) || readSet.has(String(vm.id))) continue;
              unreadByChannel.set(vm.channel_id, (unreadByChannel.get(vm.channel_id) || 0) + 1);
            }

            const channels = parentChannels.map((ch) => {
              const rawLock = lockByChannel.get(ch.id) || null;
              const activeLock = isFloorLockActive(rawLock) ? rawLock : null;
              return {
                ...ch,
                school_name: schoolName,
                audience: "parents",
                display_name: ch.name || "Parents Broadcast",
                peer_user_id: null,
                members: [],
                member_count: 0,
                my_member_role: "listener",
                muted: false,
                can_transmit: false,
                can_emergency_broadcast: false,
                can_manage_members: false,
                lock: activeLock,
                unread_voice_count: unreadByChannel.get(ch.id) || 0,
              };
            });

            return sendJson(res, 200, {
              storage: "supabase",
              school: { id: auth.schoolId, name: schoolName },
              me: {
                userId: auth.userId,
                schoolId: auth.schoolId,
                schoolName,
                role: "parent",
                portal: "parent",
                fullName: callerName,
                receiveOnly: true,
                availability: "available",
                statusNote: "",
                permissions: {
                  canTransmit: false,
                  canCreateDepartmentGroup: false,
                  canCreateColleagueGroup: false,
                  canBroadcast: false,
                  canBroadcastParents: false,
                  canAccessTeachersChannel: false,
                  canTeacherAudienceBroadcast: false,
                  canEmergencyBroadcast: false,
                  canManageRetention: false,
                },
              },
              settings: {
                school_id: auth.schoolId,
                voice_retention_days: RADIO_DEFAULT_RETENTION_DAYS,
                allow_teacher_groups: false,
              },
              staff: [],
              teacherBroadcastAudiences: [],
              channels,
            });
          }
          if (isSupabaseAuthError(chRes.status, chRes.text)) {
            return sendSessionExpired(res);
          }
          if (isMissingRadioSchemaError(chRes.status, chRes.text)) {
            useFallback = true;
          } else {
            return sendJson(res, chRes.status || 503, {
              code: "RADIO_BOOTSTRAP_ERROR",
              error: chRes.json?.message || "Could not load school broadcasts right now.",
            });
          }
        } else if (isSupabaseAuthError(ensureParentBc.status, ensureParentBc.text)) {
          return sendSessionExpired(res);
        } else if (isMissingRadioSchemaError(ensureParentBc.status, ensureParentBc.text)) {
          useFallback = true;
        } else {
          return sendJson(res, ensureParentBc.status || 403, {
            code: "RADIO_BOOTSTRAP_ERROR",
            error: ensureParentBc.json?.message || "Could not open school broadcasts right now.",
          });
        }
      }

      // Fallback parent bootstrap: strictly ONLY this school's Parents Broadcast channel (receive-only)
      const parentBc = ensureFallbackParentsBroadcastChannel(auth.schoolId, auth.userId);
      const serialized = serializeFallbackChannel(parentBc, auth.userId, "parent", new Map(), schoolName);
      return sendJson(res, 200, {
        storage: "fallback",
        school: { id: auth.schoolId, name: schoolName },
        me: {
          userId: auth.userId,
          schoolId: auth.schoolId,
          schoolName,
          role: "parent",
          portal: "parent",
          fullName: callerName,
          receiveOnly: true,
          availability: "available",
          statusNote: "",
          permissions: {
            canTransmit: false,
            canCreateDepartmentGroup: false,
            canCreateColleagueGroup: false,
            canBroadcast: false,
            canBroadcastParents: false,
            canAccessTeachersChannel: false,
            canTeacherAudienceBroadcast: false,
            canEmergencyBroadcast: false,
            canManageRetention: false,
          },
        },
        settings: {
          school_id: auth.schoolId,
          voice_retention_days: getFallbackSettings(auth.schoolId).voice_retention_days,
          allow_teacher_groups: false,
        },
        staff: [],
        teacherBroadcastAudiences: [],
        channels: [serialized],
      });
    }

    // ---- STAFF BOOTSTRAP ----
    if (!useFallback) {
      // Ensure school broadcast channel exists in Supabase, plus role-specific channels
      const ensureCalls = [
        fetchJsonSafe(`${url}/rest/v1/rpc/schoolflow_radio_ensure_broadcast_channel`, {
          method: "POST",
          headers: { ...userHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ p_school_id: auth.schoolId }),
        }),
      ];
      if (isRadioTeacherRole(normalizedRole)) {
        ensureCalls.push(
          fetchJsonSafe(`${url}/rest/v1/rpc/schoolflow_radio_ensure_teachers_channel`, {
            method: "POST",
            headers: { ...userHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ p_school_id: auth.schoolId }),
          }),
          fetchJsonSafe(`${url}/rest/v1/rpc/schoolflow_radio_ensure_teacher_audience_channel`, {
            method: "POST",
            headers: { ...userHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ p_school_id: auth.schoolId, p_audience: "all_staff" }),
          }),
          fetchJsonSafe(`${url}/rest/v1/rpc/schoolflow_radio_ensure_teacher_audience_channel`, {
            method: "POST",
            headers: { ...userHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ p_school_id: auth.schoolId, p_audience: "admins_only" }),
          })
        );
      } else if (isRadioLeadershipRole(normalizedRole)) {
        ensureCalls.push(
          fetchJsonSafe(`${url}/rest/v1/rpc/schoolflow_radio_ensure_teacher_audience_channel`, {
            method: "POST",
            headers: { ...userHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ p_school_id: auth.schoolId, p_audience: "all_staff" }),
          }),
          fetchJsonSafe(`${url}/rest/v1/rpc/schoolflow_radio_ensure_teacher_audience_channel`, {
            method: "POST",
            headers: { ...userHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ p_school_id: auth.schoolId, p_audience: "admins_only" }),
          })
        );
      }
      if (isRadioAdminRole(normalizedRole)) {
        ensureCalls.push(
          fetchJsonSafe(`${url}/rest/v1/rpc/schoolflow_radio_ensure_parents_broadcast_channel`, {
            method: "POST",
            headers: { ...userHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ p_school_id: auth.schoolId }),
          })
        );
      }

      const [ensureBc] = await Promise.all(ensureCalls);

      if (ensureBc.ok) {
        const [chRes, memRes, lockRes, setRes, msgRes, readRes] = await Promise.all([
          fetchJsonSafe(
            `${url}/rest/v1/radio_channels?school_id=eq.${encodeURIComponent(
              auth.schoolId
            )}&is_archived=eq.false&order=updated_at.desc&select=*`,
            { method: "GET", headers: userHeaders }
          ),
          fetchJsonSafe(
            `${url}/rest/v1/radio_channel_members?school_id=eq.${encodeURIComponent(
              auth.schoolId
            )}&select=*`,
            { method: "GET", headers: userHeaders }
          ),
          fetchJsonSafe(
            `${url}/rest/v1/radio_channel_locks?school_id=eq.${encodeURIComponent(
              auth.schoolId
            )}&select=*`,
            { method: "GET", headers: userHeaders }
          ),
          fetchJsonSafe(
            `${url}/rest/v1/school_radio_settings?school_id=eq.${encodeURIComponent(
              auth.schoolId
            )}&limit=1&select=*`,
            { method: "GET", headers: userHeaders }
          ),
          fetchJsonSafe(
            `${url}/rest/v1/radio_voice_messages?school_id=eq.${encodeURIComponent(
              auth.schoolId
            )}&order=created_at.desc&limit=80&select=*`,
            { method: "GET", headers: userHeaders }
          ),
          fetchJsonSafe(
            `${url}/rest/v1/radio_voice_message_reads?school_id=eq.${encodeURIComponent(
              auth.schoolId
            )}&user_id=eq.${encodeURIComponent(auth.userId)}&select=message_id`,
            { method: "GET", headers: userHeaders }
          ),
        ]);

        if (chRes.ok && Array.isArray(chRes.json)) {
          const membersByChannel = new Map();
          for (const m of Array.isArray(memRes.json) ? memRes.json : []) {
            if (!membersByChannel.has(m.channel_id)) membersByChannel.set(m.channel_id, []);
            membersByChannel.get(m.channel_id).push({
              ...m,
              full_name: staffById.get(m.user_id)?.full_name || "Staff Member",
              role: staffById.get(m.user_id)?.role || "staff",
            });
          }
          const lockByChannel = new Map(
            (Array.isArray(lockRes.json) ? lockRes.json : []).map((l) => [l.channel_id, l])
          );
          const readSet = new Set(
            (Array.isArray(readRes.json) ? readRes.json : []).map((r) => String(r.message_id))
          );

          const visibleChannels = chRes.json.filter((ch) => {
            if (ch.channel_category === "parents_broadcast") {
              return canAccessParentsBroadcast(normalizedRole);
            }
            if (isTeacherAudienceCategory(ch.channel_category)) {
              return canAccessTeacherAudienceChannel(normalizedRole, ch.channel_category);
            }
            return true;
          });
          const categoryByChannelId = new Map(visibleChannels.map((c) => [c.id, c.channel_category]));
          const unreadByChannel = new Map();
          const lastMessageAtByChannel = new Map();
          const nowMs = Date.now();
          for (const vm of Array.isArray(msgRes.json) ? msgRes.json : []) {
            if (vm.expires_at && Date.parse(vm.expires_at) <= nowMs) continue;
            const cat = categoryByChannelId.get(vm.channel_id);
            if (!cat) continue;
            if (!canUserReadChannelMessage(cat, vm.sender_user_id, auth.userId, normalizedRole)) continue;
            if (vm.created_at) {
              const prevTs = lastMessageAtByChannel.get(vm.channel_id);
              if (!prevTs || Date.parse(vm.created_at) > Date.parse(prevTs)) {
                lastMessageAtByChannel.set(vm.channel_id, vm.created_at);
              }
            }
            if (vm.sender_user_id === auth.userId || readSet.has(String(vm.id))) continue;
            unreadByChannel.set(vm.channel_id, (unreadByChannel.get(vm.channel_id) || 0) + 1);
          }

          const channels = visibleChannels.map((ch) => {
            const isParentsBroadcast = ch.channel_category === "parents_broadcast";
            const isTeachersChannel = ch.channel_category === "teachers";
            const isTeacherAllStaff = ch.channel_category === "teacher_all_staff";
            const isTeacherAdmins = ch.channel_category === "teacher_admins";
            const isTeacherAudience = isTeacherAudienceCategory(ch.channel_category);
            const broadcastAudience = getTeacherAudienceForChannelCategory(ch.channel_category) || null;
            const broadcastAudienceLabel = broadcastAudience
              ? formatTeacherBroadcastAudienceLabel(broadcastAudience)
              : null;

            let members = [];
            if (isTeachersChannel) {
              members = staffList
                .filter((s) => isRadioTeacherRole(s.role))
                .map((s) => ({
                  channel_id: ch.id,
                  school_id: ch.school_id,
                  user_id: s.user_id,
                  member_role: "member",
                  muted: false,
                  full_name: s.full_name,
                  role: s.role,
                }));
            } else if (isTeacherAllStaff) {
              members = staffList
                .filter((s) => isRadioTeacherAllStaffRecipientRole(s.role))
                .map((s) => ({
                  channel_id: ch.id,
                  school_id: ch.school_id,
                  user_id: s.user_id,
                  member_role: isRadioTeacherRole(s.role) ? "speaker" : "listener",
                  muted: false,
                  full_name: s.full_name,
                  role: s.role,
                }));
            } else if (isTeacherAdmins) {
              members = staffList
                .filter((s) => isRadioLeadershipRole(s.role))
                .map((s) => ({
                  channel_id: ch.id,
                  school_id: ch.school_id,
                  user_id: s.user_id,
                  member_role: "listener",
                  muted: false,
                  full_name: s.full_name,
                  role: s.role,
                }));
            } else if (!isParentsBroadcast) {
              members = membersByChannel.get(ch.id) || [];
            }

            const myMem = (membersByChannel.get(ch.id) || []).find((m) => m.user_id === auth.userId) || null;
            const rawLock = lockByChannel.get(ch.id) || null;
            const activeLock = isFloorLockActive(rawLock)
              ? {
                  ...rawLock,
                  broadcast_audience: rawLock.broadcast_audience || broadcastAudience,
                  broadcast_audience_label:
                    formatTeacherBroadcastAudienceLabel(rawLock.broadcast_audience || broadcastAudience) || null,
                }
              : null;
            let displayName = ch.name;
            let peerUserId = null;
            if (ch.channel_type === "private") {
              const other = members.find((m) => m.user_id !== auth.userId);
              if (other) {
                displayName = other.full_name;
                peerUserId = other.user_id;
              }
            }
            const canTransmit = isParentsBroadcast
              ? canTransmitParentsBroadcast(normalizedRole)
              : isTeacherAudience
                ? canTransmitTeacherAudienceChannel(normalizedRole, ch.channel_category)
                : ch.channel_type === "broadcast"
                  ? canSendSchoolBroadcast(normalizedRole)
                  : Boolean(myMem && myMem.member_role !== "listener");
            return {
              ...ch,
              school_name: schoolName,
              audience: isParentsBroadcast ? "parents" : broadcastAudience || "staff",
              broadcast_audience: broadcastAudience,
              broadcast_audience_label: broadcastAudienceLabel,
              display_name: displayName,
              peer_user_id: peerUserId,
              members,
              member_count: isParentsBroadcast
                ? 0
                : ch.channel_type === "broadcast"
                  ? staffList.length
                  : members.length,
              my_member_role: isParentsBroadcast
                ? canTransmitParentsBroadcast(normalizedRole)
                  ? "speaker"
                  : "listener"
                : isTeachersChannel
                  ? "member"
                  : isTeacherAllStaff || isTeacherAdmins
                    ? isRadioTeacherRole(normalizedRole)
                      ? "speaker"
                      : "listener"
                    : myMem?.member_role ||
                      (ch.channel_type === "broadcast"
                        ? canSendSchoolBroadcast(normalizedRole)
                          ? "speaker"
                          : "listener"
                        : "member"),
              muted: Boolean(myMem?.muted),
              can_transmit: canTransmit,
              can_emergency_broadcast: isParentsBroadcast
                ? canTransmitParentsBroadcast(normalizedRole)
                : ch.channel_type === "broadcast" && canSendEmergencyBroadcast(normalizedRole),
              can_manage_members:
                ch.channel_type === "group" &&
                !isTeacherAudience &&
                (isRadioLeadershipRole(normalizedRole) ||
                  ch.created_by === auth.userId ||
                  ["owner", "moderator"].includes(myMem?.member_role || "")),
              lock: activeLock,
              unread_voice_count: unreadByChannel.get(ch.id) || 0,
              last_message_at: lastMessageAtByChannel.get(ch.id) || null,
            };
          });

          const settings =
            Array.isArray(setRes.json) && setRes.json[0]
              ? setRes.json[0]
              : {
                  school_id: auth.schoolId,
                  voice_retention_days: RADIO_DEFAULT_RETENTION_DAYS,
                  allow_teacher_groups: true,
                };

          return sendJson(res, 200, {
            storage: "supabase",
            school: { id: auth.schoolId, name: schoolName },
            me: {
              userId: auth.userId,
              schoolId: auth.schoolId,
              schoolName,
              role: normalizedRole,
              portal: "staff",
              fullName: callerName,
              receiveOnly: false,
              availability: staffById.get(auth.userId)?.availability || "available",
              statusNote: staffById.get(auth.userId)?.status_note || "",
              permissions: {
                canCreateDepartmentGroup: canCreateOfficialDepartmentChannel(normalizedRole),
                canCreateColleagueGroup: canCreateColleagueGroupChannel(normalizedRole),
                canBroadcast: canSendSchoolBroadcast(normalizedRole),
                canBroadcastParents: canTransmitParentsBroadcast(normalizedRole),
                canAccessTeachersChannel: canAccessTeachersChannel(normalizedRole),
                canTeacherAudienceBroadcast: isRadioTeacherRole(normalizedRole),
                canEmergencyBroadcast: canSendEmergencyBroadcast(normalizedRole),
                canManageRetention: canManageRadioRetention(normalizedRole),
              },
            },
            settings,
            staff: staffList,
            teacherBroadcastAudiences: isRadioTeacherRole(normalizedRole)
              ? buildTeacherBroadcastAudienceOptions(auth.schoolId, channels)
              : [],
            totalUnreadVoiceCount: channels.reduce((sum, c) => sum + (Number(c.unread_voice_count) || 0), 0),
            channels,
          });
        }
        if (isSupabaseAuthError(chRes.status, chRes.text)) {
          return sendSessionExpired(res);
        }
        if (isMissingRadioSchemaError(chRes.status, chRes.text)) {
          useFallback = true;
        } else {
          return sendJson(res, chRes.status || 503, {
            code: "RADIO_BOOTSTRAP_ERROR",
            error: chRes.json?.message || "Could not load your radio channels right now. Please try again.",
          });
        }
      } else if (isSupabaseAuthError(ensureBc.status, ensureBc.text)) {
        return sendSessionExpired(res);
      } else if (isMissingRadioSchemaError(ensureBc.status, ensureBc.text)) {
        useFallback = true;
      } else {
        return sendJson(res, ensureBc.status || 503, {
          code: "RADIO_BOOTSTRAP_ERROR",
          error: ensureBc.json?.message || "Could not initialize SchoolFlow Radio channels right now.",
        });
      }
    }

    // Fallback bootstrap (staging migration pending or local test runtime)
    ensureFallbackBroadcastChannel(auth.schoolId, auth.userId);
    if (isRadioTeacherRole(normalizedRole)) {
      ensureFallbackTeachersChannel(auth.schoolId, auth.userId);
      ensureFallbackTeacherAllStaffChannel(auth.schoolId, auth.userId);
      ensureFallbackTeacherAdminsChannel(auth.schoolId, auth.userId);
    } else if (isRadioLeadershipRole(normalizedRole)) {
      ensureFallbackTeacherAllStaffChannel(auth.schoolId, auth.userId);
      ensureFallbackTeacherAdminsChannel(auth.schoolId, auth.userId);
    }
    if (isRadioAdminRole(normalizedRole)) {
      ensureFallbackParentsBroadcastChannel(auth.schoolId, auth.userId);
    }
    const schoolChans = getFallbackSchoolChannels(auth.schoolId);
    const channels = [...schoolChans.values()]
      .filter((c) => canUserAccessFallbackChannel(c, auth.userId, normalizedRole, auth.schoolId))
      .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))
      .map((c) => serializeFallbackChannel(c, auth.userId, normalizedRole, staffById, schoolName));

    const myPresence = getFallbackPresenceMap(auth.schoolId).get(auth.userId);

    return sendJson(res, 200, {
      storage: "fallback",
      school: { id: auth.schoolId, name: schoolName },
      me: {
        userId: auth.userId,
        schoolId: auth.schoolId,
        schoolName,
        role: normalizedRole,
        portal: "staff",
        fullName: callerName,
        receiveOnly: false,
        availability: myPresence?.availability || "available",
        statusNote: myPresence?.status_note || "",
        permissions: {
          canCreateDepartmentGroup: canCreateOfficialDepartmentChannel(normalizedRole),
          canCreateColleagueGroup: canCreateColleagueGroupChannel(normalizedRole),
          canBroadcast: canSendSchoolBroadcast(normalizedRole),
          canBroadcastParents: canTransmitParentsBroadcast(normalizedRole),
          canAccessTeachersChannel: canAccessTeachersChannel(normalizedRole),
          canTeacherAudienceBroadcast: isRadioTeacherRole(normalizedRole),
          canEmergencyBroadcast: canSendEmergencyBroadcast(normalizedRole),
          canManageRetention: canManageRadioRetention(normalizedRole),
        },
      },
      settings: getFallbackSettings(auth.schoolId),
      staff: staffList,
      teacherBroadcastAudiences: isRadioTeacherRole(normalizedRole)
        ? buildTeacherBroadcastAudienceOptions(auth.schoolId, channels)
        : [],
      totalUnreadVoiceCount: channels.reduce((sum, c) => sum + (Number(c.unread_voice_count) || 0), 0),
      channels,
    });
  }

  // =========================================================================
  // POST /api/radio
  // =========================================================================
  let body;
  try {
    body = await readJsonBody(req, { maxBytes: 8 * 1024 * 1024 });
  } catch (err) {
    return sendJson(res, err?.statusCode || 400, { error: err?.message || "Invalid request payload." });
  }

  const action = String(body?.action || "").trim().toLowerCase();

  // Strict server-side parent receive-only gate: parents may ONLY request playback URLs,
  // mark broadcasts as listened, or read ICE servers. ALL transmit/write actions are 403.
  const PARENT_ALLOWED_POST_ACTIONS = new Set(["ice_servers", "playback_url", "mark_listened"]);
  if (isParentCaller && !PARENT_ALLOWED_POST_ACTIONS.has(action)) {
    return sendJson(res, 403, {
      code: "PARENT_RECEIVE_ONLY",
      error: "Parents have receive-only access to school broadcasts and cannot transmit audio or manage staff channels.",
    });
  }

  // --- Action: ice_servers ---
  if (action === "ice_servers") {
    const ice = await resolveIceServers();
    return sendJson(res, 200, ice);
  }

  // --- Action: set_presence ---
  if (action === "set_presence") {
    const availability = String(body?.availability || "available").trim().toLowerCase();
    if (!RADIO_AVAILABILITIES.includes(availability)) {
      return sendJson(res, 400, { error: "Availability must be available, busy, or unavailable." });
    }
    const statusNote = cleanText(body?.statusNote || "", 80);
    const activeChannelId = isUuid(body?.activeChannelId) ? String(body.activeChannelId) : null;
    const now = new Date().toISOString();

    if (!useFallback) {
      const upsertRes = await fetchJsonSafe(
        `${url}/rest/v1/staff_radio_presence?on_conflict=school_id,user_id`,
        {
          method: "POST",
          headers: {
            ...makeSupabaseHeaders(anonKey, token, { prefer: "resolution=merge-duplicates,return=representation" }),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            school_id: auth.schoolId,
            user_id: auth.userId,
            availability,
            status_note: statusNote || null,
            active_channel_id: activeChannelId,
            last_seen_at: now,
            updated_at: now,
          }),
        }
      );
      if (upsertRes.ok) {
        return sendJson(res, 200, {
          storage: "supabase",
          presence: { availability, status_note: statusNote, last_seen_at: now },
        });
      }
      if (!isMissingRadioSchemaError(upsertRes.status, upsertRes.text)) {
        return sendJson(res, upsertRes.status || 400, { error: "Could not update availability status." });
      }
    }

    getFallbackPresenceMap(auth.schoolId).set(auth.userId, {
      school_id: auth.schoolId,
      user_id: auth.userId,
      availability,
      status_note: statusNote,
      active_channel_id: activeChannelId,
      last_seen_at: now,
      updated_at: now,
    });
    return sendJson(res, 200, {
      storage: "fallback",
      presence: { availability, status_note: statusNote, last_seen_at: now },
    });
  }

  // --- Action: select_teacher_audience (Teacher-Controlled Staff Broadcast Audience) ---
  if (action === "select_teacher_audience") {
    if (!isRadioTeacherRole(normalizedRole)) {
      return sendJson(res, 403, {
        code: "TEACHER_BROADCAST_ONLY",
        error: "Teacher broadcast audience selection is restricted to teachers in this school.",
      });
    }
    const rawAudience = String(body?.audience || body?.broadcastAudience || "").trim();
    if (isParentTargetingAudience(rawAudience)) {
      return sendJson(res, 403, {
        code: "PARENT_BROADCAST_ADMIN_ONLY",
        error: "Teachers are not permitted to broadcast to parents or guardians.",
      });
    }
    const audience = normalizeTeacherBroadcastAudience(rawAudience);
    if (!audience) {
      return sendJson(res, 400, {
        code: "INVALID_TEACHER_AUDIENCE",
        error: "Choose a valid broadcast audience: All Staff, Administrators Only, or Teachers Only.",
      });
    }
    const audienceLabel = formatTeacherBroadcastAudienceLabel(audience);

    if (!useFallback) {
      const rpcRes = await fetchJsonSafe(
        `${url}/rest/v1/rpc/schoolflow_radio_ensure_teacher_audience_channel`,
        {
          method: "POST",
          headers: { ...userHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            p_school_id: auth.schoolId,
            p_audience: audience,
          }),
        }
      );
      if (rpcRes.ok && typeof rpcRes.json === "string") {
        const chId = rpcRes.json;
        const chRes = await fetchJsonSafe(
          `${url}/rest/v1/radio_channels?id=eq.${encodeURIComponent(
            chId
          )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1&select=*`,
          { method: "GET", headers: userHeaders }
        );
        const chRow = chRes.ok && Array.isArray(chRes.json) ? chRes.json[0] : null;
        return sendJson(res, 200, {
          storage: "supabase",
          audience,
          audienceLabel,
          channelId: chId,
          channel: chRow
            ? {
                ...chRow,
                school_name: schoolName,
                audience,
                broadcast_audience: audience,
                broadcast_audience_label: audienceLabel,
                display_name: chRow.name,
                can_transmit: true,
                can_emergency_broadcast: false,
                can_manage_members: false,
              }
            : null,
        });
      }
      if (isSupabaseAuthError(rpcRes.status, rpcRes.text)) {
        return sendSessionExpired(res);
      }
      if (!isMissingRadioSchemaError(rpcRes.status, rpcRes.text)) {
        return sendJson(res, rpcRes.status || 403, {
          code: "AUDIENCE_ACCESS_DENIED",
          error: rpcRes.json?.message || "Could not select this teacher broadcast audience.",
        });
      }
    }

    const ch = ensureFallbackTeacherAudienceChannel(auth.schoolId, audience, auth.userId);
    return sendJson(res, 200, {
      storage: "fallback",
      audience,
      audienceLabel,
      channelId: ch.id,
      channel: serializeFallbackChannel(ch, auth.userId, normalizedRole, staffById, schoolName),
    });
  }

  // --- Action: open_private (Stage 1: Private Radio 1-to-1) ---
  if (action === "open_private") {
    const targetUserId = String(body?.targetUserId || "").trim();
    if (!isUuid(targetUserId) || targetUserId === auth.userId) {
      return sendJson(res, 400, { error: "Choose another active staff colleague from your school." });
    }
    const targetStaff = staffById.get(targetUserId);
    if (!targetStaff || !isRadioStaffRole(targetStaff.role)) {
      return sendJson(res, 404, {
        error: "That staff member was not found in your school workspace.",
      });
    }

    if (!useFallback) {
      const rpcRes = await fetchJsonSafe(
        `${url}/rest/v1/rpc/schoolflow_radio_ensure_private_channel`,
        {
          method: "POST",
          headers: { ...userHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({
            p_school_id: auth.schoolId,
            p_target_user_id: targetUserId,
          }),
        }
      );
      if (rpcRes.ok && typeof rpcRes.json === "string") {
        return sendJson(res, 200, {
          storage: "supabase",
          channelId: rpcRes.json,
          peer: targetStaff,
        });
      }
      if (isSupabaseAuthError(rpcRes.status, rpcRes.text)) {
        return sendSessionExpired(res);
      }
      if (!isMissingRadioSchemaError(rpcRes.status, rpcRes.text)) {
        return sendJson(res, rpcRes.status || 403, {
          error: rpcRes.json?.message || "Could not open private radio channel.",
        });
      }
    }

    // Fallback deterministic 1:1 private channel
    const ch = ensureFallbackPrivateChannel(auth.schoolId, auth.userId, targetUserId, targetStaff.full_name);
    return sendJson(res, 200, {
      storage: "fallback",
      channelId: ch.id,
      channel: serializeFallbackChannel(ch, auth.userId, normalizedRole, staffById, schoolName),
      peer: targetStaff,
    });
  }

  // --- Action: create_group (Stage 2: Department & Colleague/Teacher Group Channels) ---
  if (action === "create_group") {
    const name = cleanText(body?.name, 80);
    const description = cleanText(body?.description || "", 240);
    const requestedCategory = String(body?.channelCategory || "colleague").trim().toLowerCase();

    if (!name || name.length < 2) {
      return sendJson(res, 400, { error: "Channel name must be at least 2 characters." });
    }
    // Strictly block self-elevation to broadcast, parents_broadcast, system teacher audience channels, or emergency flags
    if (
      body?.channelType === "broadcast" ||
      body?.emergencyOverrideDnd === true ||
      requestedCategory === "broadcast" ||
      requestedCategory === "parents_broadcast" ||
      requestedCategory === "teachers" ||
      requestedCategory === "teacher_all_staff" ||
      requestedCategory === "teacher_admins"
    ) {
      return sendJson(res, 403, {
        code: "CHANNEL_ELEVATION_DENIED",
        error: "Broadcast, parent-broadcast, and system channels cannot be created via group creation.",
      });
    }
    if (requestedCategory !== "department" && requestedCategory !== "colleague") {
      return sendJson(res, 400, { error: "Group category must be department or colleague." });
    }
    if (requestedCategory === "department" && !canCreateOfficialDepartmentChannel(normalizedRole)) {
      return sendJson(res, 403, {
        error: "Only school administrators and head teachers can create official department channels.",
      });
    }
    if (requestedCategory === "colleague" && !canCreateColleagueGroupChannel(normalizedRole)) {
      return sendJson(res, 403, {
        error: "Only administrators, head teachers, and teachers can create colleague radio groups.",
      });
    }

    const rawMemberIds = Array.isArray(body?.memberUserIds) ? body.memberUserIds : [];
    const validMemberIds = new Set([auth.userId]);
    for (const rawId of rawMemberIds) {
      const uid = String(rawId || "").trim();
      if (!isUuid(uid)) {
        return sendJson(res, 400, { error: "Invalid staff member identifier in group list." });
      }
      if (!staffById.has(uid)) {
        return sendJson(res, 403, {
          error: "Every group member must be an active staff member in your school.",
        });
      }
      validMemberIds.add(uid);
    }

    if (validMemberIds.size < 2) {
      return sendJson(res, 400, { error: "Select at least one school staff colleague to create a group." });
    }
    if (validMemberIds.size > 60) {
      return sendJson(res, 400, { error: "Group channels can include up to 60 staff members." });
    }

    if (!useFallback) {
      const createRes = await fetchJsonSafe(`${url}/rest/v1/radio_channels`, {
        method: "POST",
        headers: {
          ...makeSupabaseHeaders(anonKey, token, { prefer: "return=representation" }),
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          school_id: auth.schoolId,
          channel_type: "group",
          channel_category: requestedCategory,
          name,
          description: description || null,
          allow_teachers_talk: true,
          emergency_override_dnd: false,
          created_by: auth.userId,
        }),
      });

      if (createRes.ok && Array.isArray(createRes.json) && createRes.json[0]?.id) {
        const created = createRes.json[0];
        const memberRows = [...validMemberIds].map((uid) => ({
          school_id: auth.schoolId,
          channel_id: created.id,
          user_id: uid,
          member_role: uid === auth.userId ? "owner" : "member",
          added_by: auth.userId,
        }));
        const memberInsertRes = await fetchJsonSafe(`${url}/rest/v1/radio_channel_members`, {
          method: "POST",
          headers: {
            ...makeSupabaseHeaders(anonKey, token, { prefer: "resolution=ignore-duplicates,return=minimal" }),
            "Content-Type": "application/json",
          },
          body: JSON.stringify(memberRows),
        });
        if (isSupabaseAuthError(memberInsertRes.status, memberInsertRes.text)) {
          return sendSessionExpired(res);
        }
        if (!memberInsertRes.ok && !isMissingRadioSchemaError(memberInsertRes.status, memberInsertRes.text)) {
          return sendJson(res, memberInsertRes.status || 403, {
            error: memberInsertRes.json?.message || "Channel created, but staff memberships could not be saved.",
          });
        }
        return sendJson(res, 201, { storage: "supabase", channel: created });
      }
      if (isSupabaseAuthError(createRes.status, createRes.text)) {
        return sendSessionExpired(res);
      }
      if (!isMissingRadioSchemaError(createRes.status, createRes.text)) {
        return sendJson(res, createRes.status || 400, {
          error: createRes.json?.message || "Could not create group radio channel.",
        });
      }
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const ch = {
      id,
      school_id: auth.schoolId,
      channel_type: "group",
      channel_category: requestedCategory,
      name,
      description: description || null,
      slug: null,
      direct_pair_key: null,
      allow_teachers_talk: true,
      emergency_override_dnd: false,
      is_archived: false,
      created_by: auth.userId,
      created_at: now,
      updated_at: now,
    };
    getFallbackSchoolChannels(auth.schoolId).set(id, ch);
    const mems = new Map();
    for (const uid of validMemberIds) {
      mems.set(uid, {
        channel_id: id,
        school_id: auth.schoolId,
        user_id: uid,
        member_role: uid === auth.userId ? "owner" : "member",
        muted: false,
        added_by: auth.userId,
      });
    }
    fallbackMembersByChannel.set(id, mems);
    getFallbackLock(id, auth.schoolId);

    return sendJson(res, 201, {
      storage: "fallback",
      channel: serializeFallbackChannel(ch, auth.userId, normalizedRole, staffById, schoolName),
    });
  }

  // --- Action: update_group_members ---
  if (action === "update_group_members") {
    const channelId = String(body?.channelId || "").trim();
    if (!isUuid(channelId)) {
      return sendJson(res, 400, { error: "A valid group channel ID is required." });
    }
    const addUserIds = Array.isArray(body?.addUserIds) ? body.addUserIds.map((x) => String(x).trim()) : [];
    const removeUserIds = Array.isArray(body?.removeUserIds)
      ? body.removeUserIds.map((x) => String(x).trim())
      : [];

    for (const uid of addUserIds) {
      if (!isUuid(uid) || !staffById.has(uid)) {
        return sendJson(res, 403, { error: "Only active staff members from your school can be added." });
      }
    }

    if (!useFallback) {
      const chRes = await fetchJsonSafe(
        `${url}/rest/v1/radio_channels?id=eq.${encodeURIComponent(
          channelId
        )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1&select=*`,
        { method: "GET", headers: userHeaders }
      );
      if (chRes.ok && Array.isArray(chRes.json) && chRes.json[0]) {
        const ch = chRes.json[0];
        if (ch.channel_type !== "group" || isTeacherAudienceCategory(ch.channel_category)) {
          return sendJson(res, 403, { error: "Members can only be modified on custom group channels." });
        }
        const canManage = isRadioLeadershipRole(normalizedRole) || ch.created_by === auth.userId;
        if (!canManage) {
          return sendJson(res, 403, { error: "You do not have permission to manage members of this group." });
        }
        if (addUserIds.length) {
          await fetchJsonSafe(`${url}/rest/v1/radio_channel_members`, {
            method: "POST",
            headers: {
              ...makeSupabaseHeaders(anonKey, token, { prefer: "resolution=ignore-duplicates,return=minimal" }),
              "Content-Type": "application/json",
            },
            body: JSON.stringify(
              addUserIds.map((uid) => ({
                school_id: auth.schoolId,
                channel_id: channelId,
                user_id: uid,
                member_role: "member",
                added_by: auth.userId,
              }))
            ),
          });
        }
        for (const uid of removeUserIds) {
          if (uid === ch.created_by) continue;
          await fetchJsonSafe(
            `${url}/rest/v1/radio_channel_members?channel_id=eq.${encodeURIComponent(
              channelId
            )}&user_id=eq.${encodeURIComponent(uid)}`,
            { method: "DELETE", headers: userHeaders }
          );
        }
        return sendJson(res, 200, { storage: "supabase", ok: true });
      }
      if (!isMissingRadioSchemaError(chRes.status, chRes.text)) {
        return sendJson(res, 404, { error: "Group channel not found." });
      }
    }

    const ch = getFallbackSchoolChannels(auth.schoolId).get(channelId);
    if (!ch || ch.channel_type !== "group" || isTeacherAudienceCategory(ch.channel_category)) {
      return sendJson(res, 403, { error: "Members can only be modified on custom group channels." });
    }
    const mems = fallbackMembersByChannel.get(channelId) || new Map();
    const myMem = mems.get(auth.userId);
    const canManage =
      isRadioLeadershipRole(normalizedRole) ||
      ch.created_by === auth.userId ||
      ["owner", "moderator"].includes(myMem?.member_role || "");
    if (!canManage) {
      return sendJson(res, 403, { error: "You do not have permission to manage members of this group." });
    }
    for (const uid of addUserIds) {
      if (!mems.has(uid)) {
        mems.set(uid, {
          channel_id: channelId,
          school_id: auth.schoolId,
          user_id: uid,
          member_role: "member",
          muted: false,
          added_by: auth.userId,
        });
      }
    }
    for (const uid of removeUserIds) {
      if (uid === ch.created_by) continue;
      mems.delete(uid);
    }
    ch.updated_at = new Date().toISOString();
    return sendJson(res, 200, {
      storage: "fallback",
      channel: serializeFallbackChannel(ch, auth.userId, normalizedRole, staffById, schoolName),
    });
  }

  // --- Action: toggle_channel_mute ---
  if (action === "toggle_channel_mute") {
    const channelId = String(body?.channelId || "").trim();
    const muted = Boolean(body?.muted);
    if (!isUuid(channelId)) {
      return sendJson(res, 400, { error: "A valid channel ID is required." });
    }
    if (!useFallback) {
      const up = await fetchJsonSafe(
        `${url}/rest/v1/radio_channel_members?channel_id=eq.${encodeURIComponent(
          channelId
        )}&user_id=eq.${encodeURIComponent(auth.userId)}`,
        {
          method: "PATCH",
          headers: { ...userHeaders, "Content-Type": "application/json" },
          body: JSON.stringify({ muted }),
        }
      );
      if (up.ok) return sendJson(res, 200, { storage: "supabase", muted });
      if (!isMissingRadioSchemaError(up.status, up.text)) {
        return sendJson(res, up.status || 400, { error: "Could not update mute setting." });
      }
    }
    const mems = fallbackMembersByChannel.get(channelId);
    const myMem = mems?.get(auth.userId);
    if (myMem) myMem.muted = muted;
    return sendJson(res, 200, { storage: "fallback", muted });
  }

  // --- Action: acquire_floor (Atomic Server-Authoritative PTT Floor Lock) ---
  if (action === "acquire_floor") {
    const channelId = String(body?.channelId || "").trim();
    const isEmergency = Boolean(body?.isEmergency);
    const transportMode = body?.transportMode === "ptt_burst" ? "ptt_burst" : "webrtc";
    const rawBroadcastAudience = body?.broadcastAudience;
    if (!isUuid(channelId)) {
      return sendJson(res, 400, { error: "A valid radio channel ID is required." });
    }
    if (
      rawBroadcastAudience &&
      isParentTargetingAudience(rawBroadcastAudience) &&
      !canTransmitParentsBroadcast(normalizedRole)
    ) {
      return sendJson(res, 403, {
        code: "PARENT_BROADCAST_ADMIN_ONLY",
        error: "Teachers are not permitted to broadcast to parents or guardians.",
      });
    }

    // Strict leadership-only emergency guard at API layer (in addition to DB RPC)
    if (isEmergency && !canSendEmergencyBroadcast(normalizedRole)) {
      return sendJson(res, 403, {
        error: "Only school administrators and head teachers can transmit emergency broadcasts.",
      });
    }

    if (!useFallback) {
      // Check channel metadata + private DND before locking
      const chRes = await fetchJsonSafe(
        `${url}/rest/v1/radio_channels?id=eq.${encodeURIComponent(
          channelId
        )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1&select=*`,
        { method: "GET", headers: userHeaders }
      );
      if (chRes.ok && Array.isArray(chRes.json) && chRes.json[0]) {
        const ch = chRes.json[0];
        const audienceCheck = validateChannelAudienceBinding({
          channelCategory: ch.channel_category,
          rawBroadcastAudience,
          userRole: normalizedRole,
        });
        if (!audienceCheck.ok) {
          return sendJson(res, audienceCheck.status, {
            code: audienceCheck.code,
            error: audienceCheck.error,
          });
        }
        if (
          ch.channel_type === "broadcast" &&
          ch.channel_category !== "parents_broadcast" &&
          !canSendSchoolBroadcast(normalizedRole)
        ) {
          return sendJson(res, 403, {
            code: "BROADCAST_LEADERSHIP_ONLY",
            error: "Only school administrators and head teachers can broadcast to the whole school.",
          });
        }
        if (ch.channel_type === "private" && !isEmergency) {
          const memRes = await fetchJsonSafe(
            `${url}/rest/v1/radio_channel_members?channel_id=eq.${encodeURIComponent(
              channelId
            )}&select=user_id`,
            { method: "GET", headers: userHeaders }
          );
          const peer = (Array.isArray(memRes.json) ? memRes.json : []).find(
            (m) => m.user_id !== auth.userId
          );
          const peerInfo = peer ? staffById.get(peer.user_id) : null;
          if (peerInfo && peerInfo.availability === "unavailable") {
            return sendJson(res, 409, {
              code: "RECIPIENT_UNAVAILABLE",
              error: `${peerInfo.full_name} is currently Unavailable (Do Not Disturb). Send a recorded voice message instead.`,
              peerName: peerInfo.full_name,
            });
          }
        }

        const effectiveTransportMode =
          ch.channel_category === "parents_broadcast" ||
          ch.channel_category === "teacher_all_staff" ||
          ch.channel_category === "teacher_admins"
            ? "ptt_burst"
            : transportMode;
        const lockRpc = await fetchJsonSafe(
          `${url}/rest/v1/rpc/schoolflow_radio_acquire_floor`,
          {
            method: "POST",
            headers: { ...userHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({
              p_channel_id: channelId,
              p_lease_seconds: RADIO_FLOOR_LEASE_SECONDS,
              p_is_emergency: isEmergency,
              p_transport_mode: effectiveTransportMode,
              p_broadcast_audience: audienceCheck.effectiveAudience,
            }),
          }
        );

        if (lockRpc.ok && Array.isArray(lockRpc.json) && lockRpc.json[0]) {
          const row = lockRpc.json[0];
          if (!row.acquired) {
            return sendJson(res, 409, {
              code: "CHANNEL_BUSY",
              error: `${row.active_speaker_name || "Another staff member"} is currently transmitting on this channel.`,
              lock: row,
            });
          }
          const audienceLabel = formatTeacherBroadcastAudienceLabel(audienceCheck.effectiveAudience) || null;
          if (ch.channel_category === "parents_broadcast") {
            const parentRecipientIds = await fetchActiveParentUserIdsForSchool({
              url,
              anonKey,
              serviceRoleKey,
              schoolId: auth.schoolId,
            });
            dispatchRadioNotifications({
              url,
              anonKey,
              serviceRoleKey,
              schoolId: auth.schoolId,
              recipientUserIds: parentRecipientIds,
              eventType: "radio_parent_broadcast",
              entityId: row.transmission_id || channelId,
              title: isEmergency
                ? `Urgent School Broadcast · ${schoolName}`
                : `School Broadcast · ${schoolName}`,
              body: `${callerName} (Administrator) is broadcasting a voice announcement to parents.`,
              metadata: {
                channelId,
                channelCategory: "parents_broadcast",
                isEmergency,
                speakerName: callerName,
                speakerRole: normalizedRole,
                schoolName,
              },
            });
          } else if (isTeacherAudienceCategory(ch.channel_category)) {
            const recipientIds = staffList
              .filter((s) => {
                if (s.user_id === auth.userId) return false;
                if (ch.channel_category === "teacher_all_staff") {
                  return isRadioTeacherAllStaffRecipientRole(s.role);
                }
                if (ch.channel_category === "teacher_admins") {
                  return isRadioLeadershipRole(s.role);
                }
                return isRadioTeacherRole(s.role);
              })
              .map((s) => s.user_id);
            dispatchRadioNotifications({
              url,
              anonKey,
              serviceRoleKey,
              schoolId: auth.schoolId,
              recipientUserIds: recipientIds,
              eventType: "radio_teacher_broadcast",
              entityId: row.transmission_id || channelId,
              title: `Teacher Broadcast (${audienceLabel || "Staff"}) · ${callerName}`,
              body: `${callerName} (Teacher) is broadcasting to ${audienceLabel || "authorized staff"} at ${schoolName}.`,
              metadata: {
                channelId,
                channelCategory: ch.channel_category,
                broadcastAudience: audienceCheck.effectiveAudience,
                broadcastAudienceLabel: audienceLabel,
                speakerName: callerName,
                speakerRole: normalizedRole,
                schoolName,
              },
            });
          } else if (ch.channel_type === "broadcast") {
            const recipients = staffList
              .filter((s) => s.user_id !== auth.userId)
              .map((s) => s.user_id);
            dispatchRadioNotifications({
              url,
              anonKey,
              serviceRoleKey,
              schoolId: auth.schoolId,
              recipientUserIds: recipients,
              eventType: "radio_broadcast",
              entityId: row.transmission_id || channelId,
              title: isEmergency
                ? `Emergency Broadcast · ${callerName}`
                : `School Broadcast · ${callerName}`,
              body: isEmergency
                ? "Urgent school-wide voice broadcast (overrides Do Not Disturb)."
                : "School leadership is broadcasting a live voice announcement.",
              metadata: { channelId, isEmergency, speakerName: callerName, schoolName },
            });
          }
          return sendJson(res, 200, {
            storage: "supabase",
            acquired: true,
            lock: {
              ...row,
              broadcast_audience: row.broadcast_audience || audienceCheck.effectiveAudience,
              broadcast_audience_label: audienceLabel,
            },
          });
        }
        if (isSupabaseAuthError(lockRpc.status, lockRpc.text)) {
          return sendSessionExpired(res);
        }
        if (!isMissingRadioSchemaError(lockRpc.status, lockRpc.text)) {
          return sendJson(res, lockRpc.status || 403, {
            code: lockRpc.status === 403 ? "CHANNEL_TRANSMIT_DENIED" : "FLOOR_DENIED",
            error: lockRpc.json?.message || "Could not acquire radio transmission floor.",
          });
        }
      } else if (isSupabaseAuthError(chRes.status, chRes.text)) {
        return sendSessionExpired(res);
      } else if (!isMissingRadioSchemaError(chRes.status, chRes.text)) {
        return sendJson(res, 403, {
          code: "CHANNEL_ACCESS_DENIED",
          error: "You do not have access to this radio channel.",
        });
      }
    }

    // Fallback atomic floor-lock enforcement (with deterministic channel re-hydration)
    const ch = resolveFallbackChannelForUser({
      schoolId: auth.schoolId,
      userId: auth.userId,
      userRole: normalizedRole,
      channelId,
      staffList,
    });
    if (!canUserAccessFallbackChannel(ch, auth.userId, normalizedRole, auth.schoolId)) {
      if (ch?.channel_category === "parents_broadcast" && !canTransmitParentsBroadcast(normalizedRole)) {
        return sendJson(res, 403, {
          code: "PARENT_BROADCAST_ADMIN_ONLY",
          error: "Only school administrators can broadcast to parents.",
        });
      }
      if (ch?.channel_category === "teachers" && !canAccessTeachersChannel(normalizedRole)) {
        return sendJson(res, 403, {
          code: "TEACHERS_CHANNEL_ONLY",
          error: "Only teachers in this school can access the Teachers Channel.",
        });
      }
      return sendJson(res, 403, {
        code: ch ? "CHANNEL_ACCESS_DENIED" : "CHANNEL_NOT_FOUND_OR_DENIED",
        error: ch
          ? "You do not have access to this radio channel."
          : "This radio channel is no longer available or you do not have access to it. Refresh your channel list and try again.",
      });
    }
    const fallbackAudienceCheck = validateChannelAudienceBinding({
      channelCategory: ch.channel_category,
      rawBroadcastAudience,
      userRole: normalizedRole,
    });
    if (!fallbackAudienceCheck.ok) {
      return sendJson(res, fallbackAudienceCheck.status, {
        code: fallbackAudienceCheck.code,
        error: fallbackAudienceCheck.error,
      });
    }
    if (
      ch.channel_type === "broadcast" &&
      ch.channel_category !== "parents_broadcast" &&
      !canSendSchoolBroadcast(normalizedRole)
    ) {
      return sendJson(res, 403, {
        code: "BROADCAST_LEADERSHIP_ONLY",
        error: "Only school administrators and head teachers can broadcast to the whole school.",
      });
    }
    if (!canUserTransmitFallbackChannel(ch, auth.userId, normalizedRole, auth.schoolId)) {
      return sendFallbackTransmitDenied(res, ch, auth.userId, normalizedRole, auth.schoolId);
    }
    if (
      isEmergency &&
      (ch.channel_type !== "broadcast" ||
        (ch.channel_category === "parents_broadcast"
          ? !canTransmitParentsBroadcast(normalizedRole)
          : !canSendEmergencyBroadcast(normalizedRole)))
    ) {
      return sendJson(res, 403, {
        code:
          ch.channel_category === "parents_broadcast"
            ? "PARENT_BROADCAST_ADMIN_ONLY"
            : "BROADCAST_LEADERSHIP_ONLY",
        error:
          ch.channel_category === "parents_broadcast"
            ? "Only school administrators can send emergency broadcasts to parents."
            : "Emergency broadcasts are restricted to school administrators and head teachers on the broadcast channel.",
      });
    }

    // Private channel DND check
    if (ch.channel_type === "private") {
      const mems = fallbackMembersByChannel.get(channelId);
      const peerId = mems ? [...mems.keys()].find((id) => id !== auth.userId) : null;
      const peerPresence = peerId ? getFallbackPresenceMap(auth.schoolId).get(peerId) : null;
      if (peerPresence?.availability === "unavailable") {
        const peerName = staffById.get(peerId)?.full_name || "Your colleague";
        return sendJson(res, 409, {
          code: "RECIPIENT_UNAVAILABLE",
          error: `${peerName} is currently Unavailable (Do Not Disturb). Send a recorded voice message instead.`,
          peerName,
        });
      }
    }

    const lock = getFallbackLock(channelId, auth.schoolId);
    const nowMs = Date.now();
    if (
      isFloorLockActive(lock, nowMs) &&
      lock.active_speaker_user_id !== auth.userId &&
      !isEmergency
    ) {
      return sendJson(res, 409, {
        code: "CHANNEL_BUSY",
        error: `${lock.active_speaker_name || "Another staff member"} is currently transmitting on this channel.`,
        lock,
      });
    }

    const txId = crypto.randomUUID();
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + RADIO_FLOOR_LEASE_SECONDS * 1000).toISOString();
    lock.active_speaker_user_id = auth.userId;
    lock.active_speaker_name = callerName;
    lock.active_speaker_role = normalizedRole;
    lock.transmission_id = txId;
    lock.floor_epoch = (lock.floor_epoch || 0) + 1;
    lock.is_emergency = isEmergency;
    lock.transport_mode =
      ch.channel_category === "parents_broadcast" ||
      ch.channel_category === "teacher_all_staff" ||
      ch.channel_category === "teacher_admins"
        ? "ptt_burst"
        : transportMode;
    lock.broadcast_audience = fallbackAudienceCheck.effectiveAudience;
    lock.locked_at = nowIso;
    lock.lock_expires_at = expiresIso;
    lock.updated_at = nowIso;

    fallbackAuditLog.push({
      school_id: auth.schoolId,
      channel_id: channelId,
      speaker_user_id: auth.userId,
      transmission_id: txId,
      broadcast_audience: fallbackAudienceCheck.effectiveAudience,
      transmission_type: isEmergency
        ? "emergency_broadcast"
        : ch.channel_type === "broadcast"
          ? "broadcast"
          : "live_ptt",
      started_at: nowIso,
    });

    return sendJson(res, 200, {
      storage: "fallback",
      acquired: true,
      lock: {
        ...lock,
        broadcast_audience_label: formatTeacherBroadcastAudienceLabel(lock.broadcast_audience) || null,
      },
    });
  }

  // --- Action: renew_floor ---
  if (action === "renew_floor") {
    const channelId = String(body?.channelId || "").trim();
    const transmissionId = String(body?.transmissionId || "").trim();
    if (!isUuid(channelId) || !isUuid(transmissionId)) {
      return sendJson(res, 400, { error: "Valid channel and transmission IDs are required." });
    }
    if (!useFallback) {
      const rpc = await fetchJsonSafe(`${url}/rest/v1/rpc/schoolflow_radio_renew_floor`, {
        method: "POST",
        headers: { ...userHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          p_channel_id: channelId,
          p_transmission_id: transmissionId,
          p_lease_seconds: RADIO_FLOOR_LEASE_SECONDS,
        }),
      });
      if (rpc.ok) return sendJson(res, 200, { storage: "supabase", lock_expires_at: rpc.json });
      if (isSupabaseAuthError(rpc.status, rpc.text)) {
        return sendSessionExpired(res);
      }
      if (!isMissingRadioSchemaError(rpc.status, rpc.text)) {
        return sendJson(res, rpc.status || 409, { error: "Transmission floor lock expired." });
      }
    }
    const lock = getFallbackLock(channelId, auth.schoolId);
    if (lock.active_speaker_user_id !== auth.userId || lock.transmission_id !== transmissionId) {
      return sendJson(res, 409, { error: "Transmission floor lock is no longer active." });
    }
    lock.lock_expires_at = new Date(Date.now() + RADIO_FLOOR_LEASE_SECONDS * 1000).toISOString();
    lock.updated_at = new Date().toISOString();
    return sendJson(res, 200, { storage: "fallback", lock_expires_at: lock.lock_expires_at });
  }

  // --- Action: release_floor ---
  if (action === "release_floor") {
    const channelId = String(body?.channelId || "").trim();
    const transmissionId = isUuid(body?.transmissionId) ? String(body.transmissionId).trim() : null;
    if (!isUuid(channelId)) {
      return sendJson(res, 400, { error: "A valid channel ID is required." });
    }
    if (!useFallback) {
      const rpc = await fetchJsonSafe(`${url}/rest/v1/rpc/schoolflow_radio_release_floor`, {
        method: "POST",
        headers: { ...userHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          p_channel_id: channelId,
          p_transmission_id: transmissionId,
        }),
      });
      if (rpc.ok) return sendJson(res, 200, { storage: "supabase", released: Boolean(rpc.json) });
      if (isSupabaseAuthError(rpc.status, rpc.text)) {
        return sendSessionExpired(res);
      }
      if (!isMissingRadioSchemaError(rpc.status, rpc.text)) {
        return sendJson(res, rpc.status || 403, { error: "Could not release channel floor." });
      }
    }

    const ch = resolveFallbackChannelForUser({
      schoolId: auth.schoolId,
      userId: auth.userId,
      userRole: normalizedRole,
      channelId,
      staffList,
    });
    if (!ch) return sendJson(res, 404, { error: "Channel not found." });
    const lock = getFallbackLock(channelId, auth.schoolId);
    if (
      lock.active_speaker_user_id &&
      lock.active_speaker_user_id !== auth.userId &&
      !isRadioLeadershipRole(normalizedRole)
    ) {
      return sendJson(res, 403, { error: "Only the active speaker or leadership can release this channel." });
    }
    if (transmissionId && lock.transmission_id && lock.transmission_id !== transmissionId) {
      return sendJson(res, 200, { storage: "fallback", released: false });
    }
    lock.active_speaker_user_id = null;
    lock.active_speaker_name = null;
    lock.active_speaker_role = null;
    lock.transmission_id = null;
    lock.is_emergency = false;
    lock.locked_at = null;
    lock.lock_expires_at = null;
    lock.updated_at = new Date().toISOString();
    return sendJson(res, 200, { storage: "fallback", released: true });
  }

  // --- Action: update_settings (Admin/Head Teacher configurable voice retention 1–365 days) ---
  if (action === "update_settings") {
    if (!canManageRadioRetention(normalizedRole)) {
      return sendJson(res, 403, {
        error: "Only school administrators and head teachers can configure Radio retention settings.",
      });
    }
    const check = validateRetentionDays(body?.voiceRetentionDays);
    if (!check.ok) {
      return sendJson(res, 400, { error: check.error });
    }
    const now = new Date().toISOString();

    if (!useFallback) {
      const up = await fetchJsonSafe(
        `${url}/rest/v1/school_radio_settings?on_conflict=school_id`,
        {
          method: "POST",
          headers: {
            ...makeSupabaseHeaders(anonKey, token, { prefer: "resolution=merge-duplicates,return=representation" }),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            school_id: auth.schoolId,
            voice_retention_days: check.days,
            updated_by: auth.userId,
            updated_at: now,
          }),
        }
      );
      if (up.ok) {
        const row = Array.isArray(up.json) ? up.json[0] : up.json;
        return sendJson(res, 200, { storage: "supabase", settings: row });
      }
      if (!isMissingRadioSchemaError(up.status, up.text)) {
        return sendJson(res, up.status || 400, { error: "Could not save Radio retention settings." });
      }
    }

    const settings = getFallbackSettings(auth.schoolId);
    settings.voice_retention_days = check.days;
    settings.updated_by = auth.userId;
    settings.updated_at = now;
    return sendJson(res, 200, { storage: "fallback", settings: { ...settings } });
  }

  // --- Action: create_upload_intent (Stage 4 + Broadcast/PTT-burst secure audio upload) ---
  if (action === "create_upload_intent") {
    const channelId = String(body?.channelId || "").trim();
    const messageKind = String(body?.messageKind || "voice_note").trim().toLowerCase();
    const isEmergency = Boolean(body?.isEmergency);
    const rawBroadcastAudience = body?.broadcastAudience;

    if (!isUuid(channelId)) {
      return sendJson(res, 400, { error: "A valid channel ID is required." });
    }
    if (
      rawBroadcastAudience &&
      isParentTargetingAudience(rawBroadcastAudience) &&
      !canTransmitParentsBroadcast(normalizedRole)
    ) {
      return sendJson(res, 403, {
        code: "PARENT_BROADCAST_ADMIN_ONLY",
        error: "Teachers are not permitted to broadcast to parents or guardians.",
      });
    }
    if (!RADIO_MESSAGE_KINDS.includes(messageKind)) {
      return sendJson(res, 400, { error: "Invalid voice clip type." });
    }
    if ((messageKind === "broadcast_clip" || isEmergency) && !canSendSchoolBroadcast(normalizedRole)) {
      return sendJson(res, 403, {
        error: "Only school administrators and head teachers can send broadcast audio clips.",
      });
    }

    const clipCheck = validateVoiceClipMetadata({
      mimeType: body?.mimeType,
      fileSizeBytes: body?.fileSizeBytes,
      durationMs: body?.durationMs,
    });
    if (!clipCheck.ok) {
      return sendJson(res, 400, { error: clipCheck.error });
    }

    const messageId = crypto.randomUUID();
    const storagePath = `${auth.schoolId}/${channelId}/${messageId}.${clipCheck.extension}`;
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

    if (!useFallback) {
      const chRes = await fetchJsonSafe(
        `${url}/rest/v1/radio_channels?id=eq.${encodeURIComponent(
          channelId
        )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1&select=*`,
        { method: "GET", headers: userHeaders }
      );
      if (chRes.ok && Array.isArray(chRes.json) && chRes.json[0]) {
        const ch = chRes.json[0];
        const audienceCheck = validateChannelAudienceBinding({
          channelCategory: ch.channel_category,
          rawBroadcastAudience,
          userRole: normalizedRole,
        });
        if (!audienceCheck.ok) {
          return sendJson(res, audienceCheck.status, {
            code: audienceCheck.code,
            error: audienceCheck.error,
          });
        }
        if (
          ch.channel_type === "broadcast" &&
          ch.channel_category !== "parents_broadcast" &&
          !canSendSchoolBroadcast(normalizedRole)
        ) {
          return sendJson(res, 403, {
            code: "BROADCAST_LEADERSHIP_ONLY",
            error: "Only school leadership can upload broadcast audio.",
          });
        }
        const intentPayload = {
          school_id: auth.schoolId,
          channel_id: channelId,
          uploader_user_id: auth.userId,
          message_kind: messageKind,
          storage_path: storagePath,
          mime_type: clipCheck.mimeType,
          max_size_bytes: clipCheck.fileSizeBytes,
          expires_at: expiresAt,
        };
        if (audienceCheck.effectiveAudience) {
          intentPayload.broadcast_audience = audienceCheck.effectiveAudience;
        }
        const intentRes = await fetchJsonSafe(`${url}/rest/v1/radio_upload_intents`, {
          method: "POST",
          headers: {
            ...makeSupabaseHeaders(anonKey, token, { prefer: "return=representation" }),
            "Content-Type": "application/json",
          },
          body: JSON.stringify(intentPayload),
        });
        if (intentRes.ok && Array.isArray(intentRes.json) && intentRes.json[0]) {
          const intent = intentRes.json[0];
          // Create signed upload URL if service role key is present; otherwise browser uploads via user JWT + Storage RLS
          let signedUploadUrl = "";
          if (serviceRoleKey) {
            const signRes = await fetchJsonSafe(
              `${url}/storage/v1/object/upload/sign/${RADIO_STORAGE_BUCKET}/${storagePath}`,
              {
                method: "POST",
                headers: {
                  ...makeSupabaseHeaders(anonKey, token, { serviceRoleKey }),
                  "Content-Type": "application/json",
                },
                body: "{}",
              }
            );
            if (signRes.ok && signRes.json?.url) {
              signedUploadUrl = signRes.json.url.startsWith("http")
                ? signRes.json.url
                : `${url}/storage/v1${signRes.json.url}`;
            }
          }
          return sendJson(res, 200, {
            storage: "supabase",
            intent: {
              id: intent.id,
              bucket: RADIO_STORAGE_BUCKET,
              storagePath,
              mimeType: clipCheck.mimeType,
              maxSizeBytes: clipCheck.fileSizeBytes,
              broadcastAudience: audienceCheck.effectiveAudience,
              signedUploadUrl,
              expiresAt,
            },
          });
        }
        if (isSupabaseAuthError(intentRes.status, intentRes.text)) {
          return sendSessionExpired(res);
        }
        if (!isMissingRadioSchemaError(intentRes.status, intentRes.text)) {
          return sendJson(res, intentRes.status || 403, {
            code: intentRes.status === 403 ? "CHANNEL_TRANSMIT_DENIED" : "UPLOAD_INTENT_DENIED",
            error: intentRes.json?.message || "You do not have permission to send audio to this channel.",
          });
        }
        // Partial migration state: radio_channels exists in Postgres, but radio_upload_intents
        // (20261227100500) is not applied yet. Verify channel transmit authorization directly
        // against Postgres membership before allowing fallback voice-clip relay!
        let pgCanTransmit = false;
        if (ch.channel_category === "parents_broadcast") {
          pgCanTransmit = canTransmitParentsBroadcast(normalizedRole);
        } else if (isTeacherAudienceCategory(ch.channel_category)) {
          pgCanTransmit = canTransmitTeacherAudienceChannel(normalizedRole, ch.channel_category);
        } else if (ch.channel_type === "broadcast") {
          pgCanTransmit = canSendSchoolBroadcast(normalizedRole);
        } else {
          const memCheck = await fetchJsonSafe(
            `${url}/rest/v1/radio_channel_members?channel_id=eq.${encodeURIComponent(
              channelId
            )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&user_id=eq.${encodeURIComponent(
              auth.userId
            )}&limit=1&select=member_role`,
            { method: "GET", headers: userHeaders }
          );
          if (isSupabaseAuthError(memCheck.status, memCheck.text)) {
            return sendSessionExpired(res);
          }
          const myMem = Array.isArray(memCheck.json) ? memCheck.json[0] : null;
          pgCanTransmit = Boolean(myMem && myMem.member_role !== "listener");
        }
        if (!pgCanTransmit) {
          return sendFallbackTransmitDenied(res, ch, auth.userId, normalizedRole, auth.schoolId);
        }
        // Mirror verified Postgres channel into fallback store strictly for this verified member
        const schoolChans = getFallbackSchoolChannels(auth.schoolId);
        if (!schoolChans.has(ch.id)) {
          schoolChans.set(ch.id, { ...ch });
        }
        if (ch.channel_type !== "broadcast" && !isTeacherAudienceCategory(ch.channel_category)) {
          if (!fallbackMembersByChannel.has(ch.id)) fallbackMembersByChannel.set(ch.id, new Map());
          fallbackMembersByChannel.get(ch.id).set(auth.userId, {
            channel_id: ch.id,
            school_id: auth.schoolId,
            user_id: auth.userId,
            member_role: "member",
            muted: false,
          });
        }
      } else if (isSupabaseAuthError(chRes.status, chRes.text)) {
        return sendSessionExpired(res);
      } else if (!isMissingRadioSchemaError(chRes.status, chRes.text)) {
        return sendJson(res, 403, {
          code: "CHANNEL_ACCESS_DENIED",
          error: "Channel not found or access denied.",
        });
      }
    }

    const ch = resolveFallbackChannelForUser({
      schoolId: auth.schoolId,
      userId: auth.userId,
      userRole: normalizedRole,
      channelId,
      staffList,
    });
    if (!canUserAccessFallbackChannel(ch, auth.userId, normalizedRole, auth.schoolId)) {
      return sendFallbackTransmitDenied(res, ch, auth.userId, normalizedRole, auth.schoolId);
    }
    const fallbackAudienceCheck = validateChannelAudienceBinding({
      channelCategory: ch.channel_category,
      rawBroadcastAudience,
      userRole: normalizedRole,
    });
    if (!fallbackAudienceCheck.ok) {
      return sendJson(res, fallbackAudienceCheck.status, {
        code: fallbackAudienceCheck.code,
        error: fallbackAudienceCheck.error,
      });
    }
    if (!canUserTransmitFallbackChannel(ch, auth.userId, normalizedRole, auth.schoolId)) {
      return sendFallbackTransmitDenied(res, ch, auth.userId, normalizedRole, auth.schoolId);
    }
    const intentId = crypto.randomUUID();
    const intent = {
      id: intentId,
      school_id: auth.schoolId,
      channel_id: channelId,
      uploader_user_id: auth.userId,
      message_kind: messageKind,
      broadcast_audience: fallbackAudienceCheck.effectiveAudience,
      storage_path: storagePath,
      mime_type: clipCheck.mimeType,
      max_size_bytes: clipCheck.fileSizeBytes,
      duration_ms: clipCheck.durationMs,
      is_emergency: isEmergency && ch.channel_type === "broadcast" && canSendEmergencyBroadcast(normalizedRole),
      expires_at: expiresAt,
      consumed_at: null,
    };
    fallbackUploadIntentsById.set(intentId, intent);
    return sendJson(res, 200, {
      storage: "fallback",
      intent: {
        id: intentId,
        bucket: RADIO_STORAGE_BUCKET,
        storagePath,
        mimeType: clipCheck.mimeType,
        maxSizeBytes: clipCheck.fileSizeBytes,
        broadcastAudience: fallbackAudienceCheck.effectiveAudience,
        signedUploadUrl: "",
        expiresAt,
      },
    });
  }

  // --- Action: finalize_voice_message ---
  if (action === "finalize_voice_message") {
    const intentId = String(body?.intentId || "").trim();
    const durationMs = Number(body?.durationMs || 0);
    const fileSizeBytes = Number(body?.fileSizeBytes || 0);
    const isEmergency = Boolean(body?.isEmergency);
    const rawBroadcastAudience = body?.broadcastAudience;
    const audioBase64 = typeof body?.audioBase64 === "string" ? body.audioBase64.trim() : "";

    if (!isUuid(intentId)) {
      return sendJson(res, 400, { error: "A valid upload intent ID is required." });
    }
    if (
      rawBroadcastAudience &&
      isParentTargetingAudience(rawBroadcastAudience) &&
      !canTransmitParentsBroadcast(normalizedRole)
    ) {
      return sendJson(res, 403, {
        code: "PARENT_BROADCAST_ADMIN_ONLY",
        error: "Teachers are not permitted to broadcast to parents or guardians.",
      });
    }
    if (isEmergency && !canSendEmergencyBroadcast(normalizedRole)) {
      return sendJson(res, 403, { error: "Only school leadership can send emergency broadcasts." });
    }
    const requestedFinalizeChannelId = isUuid(body?.channelId) ? String(body.channelId).trim() : "";
    if (
      requestedFinalizeChannelId &&
      requestedFinalizeChannelId === getDeterministicParentsBroadcastChannelId(auth.schoolId) &&
      !canTransmitParentsBroadcast(normalizedRole)
    ) {
      return sendJson(res, 403, {
        code: "PARENT_BROADCAST_ADMIN_ONLY",
        error: "Only school administrators can broadcast to parents.",
      });
    }
    if (
      requestedFinalizeChannelId &&
      requestedFinalizeChannelId === getDeterministicTeachersChannelId(auth.schoolId) &&
      !canTransmitTeachersChannel(normalizedRole)
    ) {
      return sendJson(res, 403, {
        code: "TEACHERS_CHANNEL_ONLY",
        error: "Only teachers in this school can transmit on the Teachers Channel.",
      });
    }
    if (
      requestedFinalizeChannelId &&
      (requestedFinalizeChannelId === getDeterministicTeacherAllStaffChannelId(auth.schoolId) ||
        requestedFinalizeChannelId === getDeterministicTeacherAdminsChannelId(auth.schoolId)) &&
      !isRadioTeacherRole(normalizedRole)
    ) {
      return sendJson(res, 403, {
        code: "TEACHER_BROADCAST_ONLY",
        error: "Only teachers in this school can transmit on this teacher broadcast channel.",
      });
    }

    if (!useFallback) {
      const intentRes = await fetchJsonSafe(
        `${url}/rest/v1/radio_upload_intents?id=eq.${encodeURIComponent(
          intentId
        )}&uploader_user_id=eq.${encodeURIComponent(auth.userId)}&school_id=eq.${encodeURIComponent(
          auth.schoolId
        )}&limit=1&select=*`,
        { method: "GET", headers: userHeaders }
      );
      if (intentRes.ok && Array.isArray(intentRes.json) && intentRes.json[0]) {
        const intent = intentRes.json[0];
        if (intent.consumed_at) {
          return sendJson(res, 409, { error: "This upload intent has already been finalized." });
        }
        if (Date.parse(intent.expires_at) <= Date.now()) {
          return sendJson(res, 410, { error: "Upload intent expired. Please record and send again." });
        }
        if (requestedFinalizeChannelId && requestedFinalizeChannelId !== intent.channel_id) {
          return sendJson(res, 403, {
            code: "AUDIENCE_CHANNEL_MISMATCH",
            error: "Upload intent does not match the requested radio channel.",
          });
        }
        const clipCheck = validateVoiceClipMetadata({
          mimeType: intent.mime_type,
          fileSizeBytes: fileSizeBytes || intent.max_size_bytes,
          durationMs: durationMs || 1000,
        });
        if (!clipCheck.ok) {
          return sendJson(res, 400, { error: clipCheck.error });
        }

        const chCheckRes = await fetchJsonSafe(
          `${url}/rest/v1/radio_channels?id=eq.${encodeURIComponent(
            intent.channel_id
          )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1&select=channel_category,channel_type`,
          { method: "GET", headers: userHeaders }
        );
        const targetCategory =
          Array.isArray(chCheckRes.json) && chCheckRes.json[0]?.channel_category
            ? chCheckRes.json[0].channel_category
            : "";

        const audienceCheck = validateChannelAudienceBinding({
          channelCategory: targetCategory,
          rawBroadcastAudience:
            rawBroadcastAudience !== undefined && rawBroadcastAudience !== null
              ? rawBroadcastAudience
              : intent.broadcast_audience,
          userRole: normalizedRole,
        });
        if (!audienceCheck.ok) {
          return sendJson(res, audienceCheck.status, {
            code: audienceCheck.code,
            error: audienceCheck.error,
          });
        }
        if (
          intent.broadcast_audience &&
          audienceCheck.effectiveAudience &&
          intent.broadcast_audience !== audienceCheck.effectiveAudience
        ) {
          return sendJson(res, 403, {
            code: "AUDIENCE_CHANNEL_MISMATCH",
            error: "Selected broadcast audience does not match the authorized upload intent.",
          });
        }

        // Load school retention days (default 30 days; ephemeral ptt_burst expires after 24h)
        const setRes = await fetchJsonSafe(
          `${url}/rest/v1/school_radio_settings?school_id=eq.${encodeURIComponent(
            auth.schoolId
          )}&limit=1&select=voice_retention_days`,
          { method: "GET", headers: userHeaders }
        );
        const retentionDays =
          Array.isArray(setRes.json) && Number(setRes.json[0]?.voice_retention_days)
            ? Number(setRes.json[0].voice_retention_days)
            : RADIO_DEFAULT_RETENTION_DAYS;

        const ttlMs =
          intent.message_kind === "ptt_burst"
            ? 24 * 60 * 60 * 1000
            : retentionDays * 24 * 60 * 60 * 1000;
        const expiresAt = new Date(Date.now() + ttlMs).toISOString();

        const msgPayload = {
          school_id: auth.schoolId,
          channel_id: intent.channel_id,
          sender_user_id: auth.userId,
          sender_name: callerName,
          sender_role: normalizedRole,
          message_kind: intent.message_kind,
          storage_bucket: RADIO_STORAGE_BUCKET,
          storage_path: intent.storage_path,
          mime_type: clipCheck.mimeType,
          file_size_bytes: clipCheck.fileSizeBytes,
          duration_ms: clipCheck.durationMs,
          is_emergency: isEmergency && canSendEmergencyBroadcast(normalizedRole),
          expires_at: expiresAt,
        };
        if (audienceCheck.effectiveAudience) {
          msgPayload.broadcast_audience = audienceCheck.effectiveAudience;
        }

        const insertRes = await fetchJsonSafe(`${url}/rest/v1/radio_voice_messages`, {
          method: "POST",
          headers: {
            ...makeSupabaseHeaders(anonKey, token, { prefer: "return=representation" }),
            "Content-Type": "application/json",
          },
          body: JSON.stringify(msgPayload),
        });
        if (!insertRes.ok || !Array.isArray(insertRes.json) || !insertRes.json[0]) {
          return sendJson(res, insertRes.status || 400, {
            error: insertRes.json?.message || "Could not finalize voice message.",
          });
        }
        const saved = insertRes.json[0];
        await fetchJsonSafe(
          `${url}/rest/v1/radio_upload_intents?id=eq.${encodeURIComponent(intentId)}`,
          {
            method: "PATCH",
            headers: { ...userHeaders, "Content-Type": "application/json" },
            body: JSON.stringify({ consumed_at: new Date().toISOString() }),
          }
        );

        const audienceLabel = formatTeacherBroadcastAudienceLabel(audienceCheck.effectiveAudience) || null;
        if (targetCategory === "parents_broadcast") {
          const parentRecipientIds = await fetchActiveParentUserIdsForSchool({
            url,
            anonKey,
            serviceRoleKey,
            schoolId: auth.schoolId,
          });
          if (parentRecipientIds.length) {
            dispatchRadioNotifications({
              url,
              anonKey,
              serviceRoleKey,
              schoolId: auth.schoolId,
              recipientUserIds: parentRecipientIds,
              eventType: "radio_parent_broadcast",
              entityId: saved.id,
              title: isEmergency
                ? `Urgent School Broadcast · ${schoolName}`
                : `School Broadcast · ${schoolName}`,
              body: `New voice announcement from ${callerName} (Administrator) at ${schoolName}.`,
              metadata: {
                channelId: intent.channel_id,
                channelCategory: "parents_broadcast",
                messageId: saved.id,
                isEmergency,
                senderName: callerName,
                senderRole: normalizedRole,
                schoolName,
              },
            });
          }
        } else if (isTeacherAudienceCategory(targetCategory)) {
          const targetIds = staffList
            .filter((s) => {
              if (s.user_id === auth.userId) return false;
              if (targetCategory === "teacher_all_staff") {
                return isRadioTeacherAllStaffRecipientRole(s.role);
              }
              if (targetCategory === "teacher_admins") {
                return isRadioLeadershipRole(s.role);
              }
              return isRadioTeacherRole(s.role);
            })
            .map((s) => s.user_id);
          if (targetIds.length) {
            dispatchRadioNotifications({
              url,
              anonKey,
              serviceRoleKey,
              schoolId: auth.schoolId,
              recipientUserIds: targetIds,
              eventType: "radio_teacher_broadcast",
              entityId: saved.id,
              title: `Teacher Broadcast (${audienceLabel || "Staff"}) · ${callerName}`,
              body: `New voice broadcast from ${callerName} (Teacher) for ${audienceLabel || "authorized staff"}.`,
              metadata: {
                channelId: intent.channel_id,
                channelCategory: targetCategory,
                broadcastAudience: audienceCheck.effectiveAudience,
                broadcastAudienceLabel: audienceLabel,
                messageId: saved.id,
                senderName: callerName,
                senderRole: normalizedRole,
                schoolName,
              },
            });
          }
        } else if (intent.message_kind === "broadcast_clip") {
          const targetIds = staffList.filter((s) => s.user_id !== auth.userId).map((s) => s.user_id);
          if (targetIds.length) {
            dispatchRadioNotifications({
              url,
              anonKey,
              serviceRoleKey,
              schoolId: auth.schoolId,
              recipientUserIds: targetIds,
              eventType: "radio_broadcast",
              entityId: saved.id,
              title: isEmergency
                ? `Emergency Broadcast · ${callerName}`
                : `School Broadcast · ${callerName}`,
              body: "Tap to listen to the new school-wide voice broadcast.",
              metadata: { channelId: intent.channel_id, messageId: saved.id, isEmergency, schoolName },
            });
          }
        }

        return sendJson(res, 201, {
          storage: "supabase",
          message: enrichRadioMessage({ ...saved, listened: true }, schoolName, targetCategory),
        });
      }
      if (isSupabaseAuthError(intentRes.status, intentRes.text)) {
        return sendSessionExpired(res);
      }
      if (!isMissingRadioSchemaError(intentRes.status, intentRes.text)) {
        return sendJson(res, 404, { error: "Upload intent not found." });
      }
    }

    // Fallback finalize
    const intent = fallbackUploadIntentsById.get(intentId);
    if (!intent || intent.school_id !== auth.schoolId || intent.uploader_user_id !== auth.userId) {
      return sendJson(res, 404, { error: "Upload intent not found." });
    }
    if (intent.consumed_at) {
      return sendJson(res, 409, { error: "Upload intent has already been finalized." });
    }
    if (Date.parse(intent.expires_at) <= Date.now()) {
      return sendJson(res, 410, { error: "Upload intent expired." });
    }
    if (requestedFinalizeChannelId && requestedFinalizeChannelId !== intent.channel_id) {
      return sendJson(res, 403, {
        code: "AUDIENCE_CHANNEL_MISMATCH",
        error: "Upload intent does not match the requested radio channel.",
      });
    }
    const clipCheck = validateVoiceClipMetadata({
      mimeType: intent.mime_type,
      fileSizeBytes: fileSizeBytes || intent.max_size_bytes,
      durationMs: durationMs || intent.duration_ms || 1000,
    });
    if (!clipCheck.ok) {
      return sendJson(res, 400, { error: clipCheck.error });
    }

    const ch = resolveFallbackChannelForUser({
      schoolId: auth.schoolId,
      userId: auth.userId,
      userRole: normalizedRole,
      channelId: intent.channel_id,
      staffList,
    });
    if (!canUserTransmitFallbackChannel(ch, auth.userId, normalizedRole, auth.schoolId)) {
      return sendFallbackTransmitDenied(res, ch, auth.userId, normalizedRole, auth.schoolId);
    }
    const fallbackAudienceCheck = validateChannelAudienceBinding({
      channelCategory: ch.channel_category,
      rawBroadcastAudience:
        rawBroadcastAudience !== undefined && rawBroadcastAudience !== null
          ? rawBroadcastAudience
          : intent.broadcast_audience,
      userRole: normalizedRole,
    });
    if (!fallbackAudienceCheck.ok) {
      return sendJson(res, fallbackAudienceCheck.status, {
        code: fallbackAudienceCheck.code,
        error: fallbackAudienceCheck.error,
      });
    }
    if (
      intent.broadcast_audience &&
      fallbackAudienceCheck.effectiveAudience &&
      intent.broadcast_audience !== fallbackAudienceCheck.effectiveAudience
    ) {
      return sendJson(res, 403, {
        code: "AUDIENCE_CHANNEL_MISMATCH",
        error: "Selected broadcast audience does not match the authorized upload intent.",
      });
    }

    const retentionDays = getFallbackSettings(auth.schoolId).voice_retention_days;
    const ttlMs =
      intent.message_kind === "ptt_burst"
        ? 24 * 60 * 60 * 1000
        : retentionDays * 24 * 60 * 60 * 1000;
    const msgId = crypto.randomUUID();
    const now = new Date().toISOString();
    const saved = {
      id: msgId,
      school_id: auth.schoolId,
      school_name: schoolName,
      channel_id: intent.channel_id,
      sender_user_id: auth.userId,
      sender_name: callerName,
      sender_role: normalizedRole,
      sender_role_label: formatRadioRoleLabel(normalizedRole),
      message_kind: intent.message_kind,
      broadcast_audience: fallbackAudienceCheck.effectiveAudience,
      broadcast_audience_label: formatTeacherBroadcastAudienceLabel(fallbackAudienceCheck.effectiveAudience) || null,
      storage_bucket: RADIO_STORAGE_BUCKET,
      storage_path: intent.storage_path,
      mime_type: clipCheck.mimeType,
      file_size_bytes: clipCheck.fileSizeBytes,
      duration_ms: clipCheck.durationMs,
      is_emergency:
        Boolean(isEmergency || intent.is_emergency) &&
        ch.channel_type === "broadcast" &&
        (ch.channel_category === "parents_broadcast"
          ? canTransmitParentsBroadcast(normalizedRole)
          : canSendEmergencyBroadcast(normalizedRole)),
      expires_at: new Date(Date.now() + ttlMs).toISOString(),
      created_at: now,
    };
    intent.consumed_at = now;
    if (audioBase64 && audioBase64.length <= 7_000_000) {
      fallbackVoiceBlobsByPath.set(intent.storage_path, {
        mimeType: clipCheck.mimeType,
        base64: audioBase64,
      });
    }
    if (!fallbackVoiceMessagesByChannel.has(intent.channel_id)) {
      fallbackVoiceMessagesByChannel.set(intent.channel_id, []);
    }
    fallbackVoiceMessagesByChannel.get(intent.channel_id).push(saved);
    ch.updated_at = now;

    return sendJson(res, 201, {
      storage: "fallback",
      message: enrichRadioMessage({ ...saved, listened: true }, schoolName, ch.channel_category),
    });
  }

  // --- Action: playback_url (Short-lived 120s signed URL strictly after membership verification) ---
  if (action === "playback_url") {
    const messageId = String(body?.messageId || "").trim();
    if (!isUuid(messageId)) {
      return sendJson(res, 400, { error: "A valid voice message ID is required." });
    }

    if (!useFallback) {
      const msgRes = await fetchJsonSafe(
        `${url}/rest/v1/radio_voice_messages?id=eq.${encodeURIComponent(
          messageId
        )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1&select=*`,
        { method: "GET", headers: userHeaders }
      );
      if (msgRes.ok && Array.isArray(msgRes.json) && msgRes.json[0]) {
        const vm = msgRes.json[0];
        const chMeta = await fetchJsonSafe(
          `${url}/rest/v1/radio_channels?id=eq.${encodeURIComponent(
            vm.channel_id
          )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1&select=channel_category`,
          { method: "GET", headers: userHeaders }
        );
        const category = Array.isArray(chMeta.json) ? String(chMeta.json[0]?.channel_category || "") : "";
        if (isParentCaller && category !== "parents_broadcast") {
          return sendJson(res, 403, {
            code: "STAFF_ONLY_CHANNEL",
            error: "Parents can only play announcements from their school's Parents Broadcast channel.",
          });
        }
        if (
          isTeacherAudienceCategory(category) &&
          !canAccessTeacherAudienceChannel(normalizedRole, category)
        ) {
          return sendJson(res, 403, {
            code: "AUDIENCE_ACCESS_DENIED",
            error: "You do not have permission to listen to this broadcast audience.",
          });
        }
        if (!canUserReadChannelMessage(category, vm.sender_user_id, auth.userId, normalizedRole)) {
          return sendJson(res, 403, {
            code: "ADMIN_AUDIENCE_ONLY",
            error: "This broadcast was sent to Administrators Only.",
          });
        }
        if (Date.parse(vm.expires_at) <= Date.now()) {
          return sendJson(res, 410, { error: "This voice message has expired according to school retention policy." });
        }
        const signRes = await fetchJsonSafe(
          `${url}/storage/v1/object/sign/${vm.storage_bucket || RADIO_STORAGE_BUCKET}/${vm.storage_path}`,
          {
            method: "POST",
            headers: {
              ...makeSupabaseHeaders(anonKey, token, { serviceRoleKey }),
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ expiresIn: 120 }),
          }
        );
        if (signRes.ok && signRes.json?.signedURL) {
          const signedUrl = signRes.json.signedURL.startsWith("http")
            ? signRes.json.signedURL
            : `${url}/storage/v1${signRes.json.signedURL}`;
          const effectiveAudience =
            normalizeTeacherBroadcastAudience(vm.broadcast_audience) ||
            getTeacherAudienceForChannelCategory(category) ||
            null;
          return sendJson(res, 200, {
            storage: "supabase",
            playbackUrl: signedUrl,
            mimeType: vm.mime_type,
            expiresInSeconds: 120,
            senderName: vm.sender_name,
            senderRole: vm.sender_role,
            senderRoleLabel: formatRadioRoleLabel(vm.sender_role),
            broadcastAudience: effectiveAudience,
            broadcastAudienceLabel: formatTeacherBroadcastAudienceLabel(effectiveAudience) || null,
            schoolName,
          });
        }
        return sendJson(res, 502, { error: "Could not generate secure audio playback link." });
      }
      if (isSupabaseAuthError(msgRes.status, msgRes.text)) {
        return sendSessionExpired(res);
      }
      if (!isMissingRadioSchemaError(msgRes.status, msgRes.text)) {
        return sendJson(res, 403, { error: "Voice message not found or access denied." });
      }
    }

    // Fallback playback URL lookup (strict tenant + channel membership/category + audience isolation)
    let found = null;
    for (const msgs of fallbackVoiceMessagesByChannel.values()) {
      const m = msgs.find((x) => x.id === messageId);
      if (m) {
        found = m;
        break;
      }
    }
    if (!found || found.school_id !== auth.schoolId) {
      return sendJson(res, 403, {
        code: isParentCaller ? "STAFF_ONLY_CHANNEL" : "CHANNEL_ACCESS_DENIED",
        error: "Voice message not found or access denied.",
      });
    }
    const ch = resolveFallbackChannelForUser({
      schoolId: auth.schoolId,
      userId: auth.userId,
      userRole: normalizedRole,
      channelId: found.channel_id,
      staffList,
    });
    if (!canUserAccessFallbackChannel(ch, auth.userId, normalizedRole, auth.schoolId)) {
      return sendJson(res, 403, {
        code: isParentCaller ? "STAFF_ONLY_CHANNEL" : "CHANNEL_ACCESS_DENIED",
        error: isParentCaller
          ? "Parents can only listen to their school's Parents Broadcast channel."
          : "You do not have permission to listen to this channel.",
      });
    }
    if (!canUserReadChannelMessage(ch.channel_category, found.sender_user_id, auth.userId, normalizedRole)) {
      return sendJson(res, 403, {
        code: "ADMIN_AUDIENCE_ONLY",
        error: "This broadcast was sent to Administrators Only.",
      });
    }
    if (Date.parse(found.expires_at) <= Date.now()) {
      return sendJson(res, 410, { error: "This voice message has expired." });
    }
    const blob = fallbackVoiceBlobsByPath.get(found.storage_path);
    const playbackUrl = blob
      ? `data:${blob.mimeType};base64,${blob.base64}`
      : `https://signed.schoolflow.local/${encodeURIComponent(found.storage_path)}?exp=${Date.now() + 120000}`;

    const effectiveAudience =
      normalizeTeacherBroadcastAudience(found.broadcast_audience) ||
      getTeacherAudienceForChannelCategory(ch.channel_category) ||
      null;

    return sendJson(res, 200, {
      storage: "fallback",
      playbackUrl,
      mimeType: found.mime_type,
      expiresInSeconds: 120,
      senderName: found.sender_name,
      senderRole: found.sender_role,
      senderRoleLabel: formatRadioRoleLabel(found.sender_role),
      broadcastAudience: effectiveAudience,
      broadcastAudienceLabel: formatTeacherBroadcastAudienceLabel(effectiveAudience) || null,
      schoolName: found.school_name || schoolName,
    });
  }

  // --- Action: mark_listened ---
  if (action === "mark_listened") {
    const messageId = String(body?.messageId || "").trim();
    if (!isUuid(messageId)) {
      return sendJson(res, 400, { error: "A valid voice message ID is required." });
    }
    if (!useFallback) {
      const up = await fetchJsonSafe(
        `${url}/rest/v1/radio_voice_message_reads?on_conflict=message_id,user_id`,
        {
          method: "POST",
          headers: {
            ...makeSupabaseHeaders(anonKey, token, { prefer: "resolution=merge-duplicates,return=minimal" }),
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message_id: messageId,
            school_id: auth.schoolId,
            user_id: auth.userId,
            listened_at: new Date().toISOString(),
          }),
        }
      );
      if (up.ok) return sendJson(res, 200, { storage: "supabase", listened: true });
      if (!isMissingRadioSchemaError(up.status, up.text)) {
        return sendJson(res, up.status || 400, { error: "Could not mark voice message as listened." });
      }
    }
    // Verify fallback channel & message access before recording listened state
    let found = null;
    for (const msgs of fallbackVoiceMessagesByChannel.values()) {
      const m = msgs.find((x) => x.id === messageId);
      if (m) {
        found = m;
        break;
      }
    }
    if (found) {
      const ch = resolveFallbackChannelForUser({
        schoolId: auth.schoolId,
        userId: auth.userId,
        userRole: normalizedRole,
        channelId: found.channel_id,
        staffList,
      });
      if (
        !canUserAccessFallbackChannel(ch, auth.userId, normalizedRole, auth.schoolId) ||
        !canUserReadChannelMessage(ch.channel_category, found.sender_user_id, auth.userId, normalizedRole)
      ) {
        return sendJson(res, 403, {
          code: isParentCaller ? "STAFF_ONLY_CHANNEL" : "CHANNEL_ACCESS_DENIED",
          error: "You do not have access to this voice message.",
        });
      }
    }
    if (!fallbackVoiceReadsByMessage.has(messageId)) {
      fallbackVoiceReadsByMessage.set(messageId, new Set());
    }
    fallbackVoiceReadsByMessage.get(messageId).add(auth.userId);
    return sendJson(res, 200, { storage: "fallback", listened: true });
  }

  // --- Action: delete_voice_message ---
  if (action === "delete_voice_message") {
    const messageId = String(body?.messageId || "").trim();
    if (!isUuid(messageId)) {
      return sendJson(res, 400, { error: "A valid voice message ID is required." });
    }
    if (!useFallback) {
      const msgRes = await fetchJsonSafe(
        `${url}/rest/v1/radio_voice_messages?id=eq.${encodeURIComponent(
          messageId
        )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1&select=*`,
        { method: "GET", headers: userHeaders }
      );
      if (msgRes.ok && Array.isArray(msgRes.json) && msgRes.json[0]) {
        const vm = msgRes.json[0];
        if (vm.sender_user_id !== auth.userId && !isRadioLeadershipRole(normalizedRole)) {
          return sendJson(res, 403, { error: "Only the sender or school leadership can delete this voice message." });
        }
        await fetchJsonSafe(
          `${url}/rest/v1/radio_voice_messages?id=eq.${encodeURIComponent(messageId)}`,
          { method: "DELETE", headers: userHeaders }
        );
        await fetchJsonSafe(
          `${url}/storage/v1/object/${vm.storage_bucket || RADIO_STORAGE_BUCKET}/${vm.storage_path}`,
          { method: "DELETE", headers: makeSupabaseHeaders(anonKey, token, { serviceRoleKey }) }
        ).catch(() => {});
        return sendJson(res, 200, { storage: "supabase", deleted: true });
      }
      if (!isMissingRadioSchemaError(msgRes.status, msgRes.text)) {
        return sendJson(res, 404, { error: "Voice message not found." });
      }
    }

    for (const [cid, msgs] of fallbackVoiceMessagesByChannel.entries()) {
      const idx = msgs.findIndex((m) => m.id === messageId && m.school_id === auth.schoolId);
      if (idx !== -1) {
        const vm = msgs[idx];
        if (vm.sender_user_id !== auth.userId && !isRadioLeadershipRole(normalizedRole)) {
          return sendJson(res, 403, { error: "Only the sender or school leadership can delete this voice message." });
        }
        msgs.splice(idx, 1);
        fallbackVoiceBlobsByPath.delete(vm.storage_path);
        fallbackVoiceMessagesByChannel.set(cid, msgs);
        return sendJson(res, 200, { storage: "fallback", deleted: true });
      }
    }
    return sendJson(res, 404, { error: "Voice message not found." });
  }

  return sendJson(res, 400, { error: "Unsupported SchoolFlow Radio action." });
}
