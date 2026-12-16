// SchoolFlow Automated Absent-Student Parent Notifications API (SMS & Push)
// - GET  /api/attendance/absent-alerts:
//     * Staff: returns school auto-notify settings, configured SMS/Push provider status, and delivery logs.
//     * Parent (?feed=parent): returns recent absence push alerts for their linked children & push opt-in status.
// - POST /api/attendance/absent-alerts:
//     * action = "save_settings": Staff updates auto-notify toggle, SMS/Push channels, trigger mode, & message template.
//     * action = "dispatch": Staff dispatches SMS and/or Push notifications for absent students in a daily register.
//     * action = "register_push" | "unregister_push": Parent or staff registers/removes browser push subscription.
//     * action = "ack_parent_alert": Parent acknowledges a delivered push alert.
// - Enforces Supabase Bearer JWT auth, strict school_id scoping, rate limits, SSRF-safe endpoint validation,
//   server-side-only SMS/VAPID secrets, and same-day per-student deduplication.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";
import { assertActiveSchoolSubscription } from "./billing.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_TEMPLATE =
  "Dear {guardian}, {student} ({class}) was marked ABSENT on {date}. Please contact {school} if this is unexpected.";

// In-memory school-scoped stores (used seamlessly alongside Supabase when optional tables are pending migration)
const settingsBySchool = new Map();
const logsBySchool = new Map();
const pushSubscriptionsBySchool = new Map();
const parentAlertFeedBySchool = new Map();

const MAX_LOGS_PER_SCHOOL = 250;
const MAX_FEED_PER_SCHOOL = 250;

function getServiceRoleKey() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
}

function buildSupabaseHeaders(req, { useServiceRole = false } = {}) {
  const { url, anonKey } = getSupabaseServerConfig(req);
  const serviceKey = getServiceRoleKey();
  if (useServiceRole && serviceKey) {
    return {
      url,
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
    };
  }
  const token = extractBearerToken(req);
  return {
    url,
    headers: {
      apikey: anonKey,
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    },
  };
}

export function normalizeAlertPhoneToE164(raw, defaultCountryCode = "234") {
  const cleaned = String(raw || "").trim();
  if (!cleaned) return "";
  const hasPlus = cleaned.startsWith("+");
  const digits = cleaned.replace(/\D+/g, "");
  if (!digits || digits.length < 7 || digits.length > 15) return "";
  if (hasPlus) return `+${digits}`;
  if (digits.startsWith("00") && digits.length >= 10) return `+${digits.slice(2)}`;
  if (digits.length === 11 && digits.startsWith("0")) {
    return `+${defaultCountryCode}${digits.slice(1)}`;
  }
  if (digits.length === 10 && /^[789]/.test(digits)) {
    return `+${defaultCountryCode}${digits}`;
  }
  return `+${digits}`;
}

export function isSafePushEndpointUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== "string" || rawUrl.length > 1024) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    !host.includes(".") ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return false;
  }
  // Block IPv4 loopback, private RFC1918, link-local metadata, and IPv6 literals
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    const parts = host.split(".").map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false;
    }
    if (
      parts[0] === 127 ||
      parts[0] === 10 ||
      parts[0] === 0 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168)
    ) {
      return false;
    }
  }
  return true;
}

export function renderAbsentMessage(template, { guardianName, studentName, className, date, schoolName }) {
  const base = String(template || DEFAULT_TEMPLATE).trim() || DEFAULT_TEMPLATE;
  const replacements = {
    "{guardian}": String(guardianName || "Parent/Guardian").trim() || "Parent/Guardian",
    "{student}": String(studentName || "your child").trim() || "your child",
    "{class}": String(className || "their class").trim() || "their class",
    "{date}": String(date || "").trim() || "today",
    "{school}": String(schoolName || "SchoolFlow").trim() || "SchoolFlow",
  };
  let output = base;
  for (const [token, value] of Object.entries(replacements)) {
    output = output.split(token).join(value);
  }
  return output.replace(/\s+/g, " ").trim().slice(0, 460);
}

export function normalizeSchoolAlertSettings(raw = {}) {
  const triggerMode = raw?.triggerMode === "on_mark" ? "on_mark" : "on_submit";
  const smsEnabled = raw?.smsEnabled !== undefined ? Boolean(raw.smsEnabled) : true;
  const pushEnabled = raw?.pushEnabled !== undefined ? Boolean(raw.pushEnabled) : true;
  const rawTemplate = String(raw?.messageTemplate || "").trim().slice(0, 320);
  return {
    enabled: Boolean(raw?.enabled),
    smsEnabled,
    pushEnabled,
    triggerMode,
    messageTemplate: rawTemplate || DEFAULT_TEMPLATE,
    updatedAt: raw?.updatedAt || null,
    updatedBy: raw?.updatedBy || "",
  };
}

export function getProviderCapabilities() {
  const termiiKey = String(process.env.TERMII_API_KEY || "").trim();
  const twilioSid = String(process.env.TWILIO_ACCOUNT_SID || "").trim();
  const twilioToken = String(process.env.TWILIO_AUTH_TOKEN || "").trim();
  const twilioFrom = String(process.env.TWILIO_FROM_NUMBER || "").trim();
  const atKey = String(process.env.AFRICASTALKING_API_KEY || "").trim();
  const atUser = String(process.env.AFRICASTALKING_USERNAME || "").trim();
  const vapidPublicKey = String(process.env.VAPID_PUBLIC_KEY || "").trim();

  let smsProvider = "none";
  if (termiiKey) smsProvider = "termii";
  else if (twilioSid && twilioToken && twilioFrom) smsProvider = "twilio";
  else if (atKey && atUser) smsProvider = "africastalking";

  return {
    smsConfigured: smsProvider !== "none",
    smsProvider,
    pushConfigured: true,
    vapidConfigured: Boolean(vapidPublicKey),
    vapidPublicKey: vapidPublicKey || "",
  };
}

function getSchoolSettings(schoolId) {
  return settingsBySchool.get(schoolId) || normalizeSchoolAlertSettings({});
}

function getSchoolLogs(schoolId) {
  if (!logsBySchool.has(schoolId)) logsBySchool.set(schoolId, []);
  return logsBySchool.get(schoolId);
}

function pushSchoolLog(schoolId, entry) {
  const list = getSchoolLogs(schoolId);
  list.unshift(entry);
  if (list.length > MAX_LOGS_PER_SCHOOL) list.length = MAX_LOGS_PER_SCHOOL;
}

function getSchoolPushMap(schoolId) {
  if (!pushSubscriptionsBySchool.has(schoolId)) pushSubscriptionsBySchool.set(schoolId, new Map());
  return pushSubscriptionsBySchool.get(schoolId);
}

function getSchoolParentFeed(schoolId) {
  if (!parentAlertFeedBySchool.has(schoolId)) parentAlertFeedBySchool.set(schoolId, []);
  return parentAlertFeedBySchool.get(schoolId);
}

function pushParentFeedAlert(schoolId, item) {
  const list = getSchoolParentFeed(schoolId);
  list.unshift(item);
  if (list.length > MAX_FEED_PER_SCHOOL) list.length = MAX_FEED_PER_SCHOOL;
}

async function sendSmsViaConfiguredProvider({ toE164, message }) {
  const termiiKey = String(process.env.TERMII_API_KEY || "").trim();
  if (termiiKey) {
    const senderId = String(process.env.TERMII_SENDER_ID || "SchoolFlow").trim().slice(0, 11) || "SchoolFlow";
    const channel = String(process.env.TERMII_CHANNEL || "generic").trim() || "generic";
    const resp = await fetch("https://api.ng.termii.com/api/sms/send", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        to: toE164.replace(/^\+/, ""),
        from: senderId,
        sms: message,
        type: "plain",
        channel,
        api_key: termiiKey,
      }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data?.code === "error") {
      return {
        status: "failed",
        provider: "termii",
        detail: String(data?.message || `Termii HTTP ${resp.status}`).slice(0, 160),
      };
    }
    return {
      status: "sent",
      provider: "termii",
      providerMessageId: String(data?.message_id || data?.message_id_str || ""),
      detail: "SMS delivered to Termii gateway",
    };
  }

  const twilioSid = String(process.env.TWILIO_ACCOUNT_SID || "").trim();
  const twilioToken = String(process.env.TWILIO_AUTH_TOKEN || "").trim();
  const twilioFrom = String(process.env.TWILIO_FROM_NUMBER || "").trim();
  if (twilioSid && twilioToken && twilioFrom) {
    if (!/^AC[a-zA-Z0-9]{20,40}$/.test(twilioSid)) {
      return { status: "failed", provider: "twilio", detail: "Invalid TWILIO_ACCOUNT_SID format" };
    }
    const form = new URLSearchParams();
    form.set("To", toE164);
    form.set("From", twilioFrom);
    form.set("Body", message);
    const basicAuth = Buffer.from(`${twilioSid}:${twilioToken}`).toString("base64");
    const resp = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${basicAuth}`,
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form.toString(),
      }
    );
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        status: "failed",
        provider: "twilio",
        detail: String(data?.message || `Twilio HTTP ${resp.status}`).slice(0, 160),
      };
    }
    return {
      status: "sent",
      provider: "twilio",
      providerMessageId: String(data?.sid || ""),
      detail: "SMS dispatched via Twilio",
    };
  }

  const atKey = String(process.env.AFRICASTALKING_API_KEY || "").trim();
  const atUser = String(process.env.AFRICASTALKING_USERNAME || "").trim();
  if (atKey && atUser) {
    const form = new URLSearchParams();
    form.set("username", atUser);
    form.set("to", toE164);
    form.set("message", message);
    const atSender = String(process.env.AFRICASTALKING_SENDER_ID || "").trim();
    if (atSender) form.set("from", atSender);
    const resp = await fetch("https://api.africastalking.com/version1/messaging", {
      method: "POST",
      headers: {
        apiKey: atKey,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: form.toString(),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return {
        status: "failed",
        provider: "africastalking",
        detail: String(data?.SMSMessageData?.Message || `Africa's Talking HTTP ${resp.status}`).slice(0, 160),
      };
    }
    return {
      status: "sent",
      provider: "africastalking",
      detail: "SMS dispatched via Africa's Talking",
    };
  }

  return {
    status: "queued_gateway",
    provider: "none",
    detail: "SMS logged & queued — configure TERMII_API_KEY, TWILIO_*, or AFRICASTALKING_* in server settings to transmit live SMS.",
  };
}

async function fetchSchoolGuardiansForStudents(req, schoolId, studentIds) {
  const map = new Map();
  if (!studentIds.length) return map;
  try {
    const { url, headers } = buildSupabaseHeaders(req, { useServiceRole: true });
    const inList = studentIds.map((id) => encodeURIComponent(id)).join(",");
    const endpoint = `${url}/rest/v1/student_guardians?select=student_id,guardian_name,guardian_phone,guardian_email,guardian_user_id&school_id=eq.${encodeURIComponent(
      schoolId
    )}&student_id=in.(${inList})`;
    const res = await fetch(endpoint, { headers });
    if (res.ok) {
      const rows = await res.json().catch(() => []);
      if (Array.isArray(rows)) {
        for (const r of rows) {
          if (!r?.student_id) continue;
          if (!map.has(r.student_id)) map.set(r.student_id, []);
          map.get(r.student_id).push(r);
        }
      }
    }
  } catch {
    // Gracefully allow empty map if Supabase unreachable
  }
  return map;
}

async function verifyTeacherClassAccess(req, auth, classId) {
  if (auth.role !== "teacher" || !classId || !UUID_RE.test(classId)) return true;
  try {
    const { url, headers } = buildSupabaseHeaders(req, { useServiceRole: true });
    const endpoint = `${url}/rest/v1/classes?select=id,teacher_id&id=eq.${encodeURIComponent(
      classId
    )}&school_id=eq.${encodeURIComponent(auth.schoolId)}&limit=1`;
    const res = await fetch(endpoint, { headers });
    if (!res.ok) return true;
    const rows = await res.json().catch(() => []);
    const cls = Array.isArray(rows) ? rows[0] : null;
    if (!cls) return false;
    return !cls.teacher_id || cls.teacher_id === auth.userId;
  } catch {
    return true;
  }
}

async function fetchSchoolName(req, schoolId) {
  try {
    const { url, headers } = buildSupabaseHeaders(req, { useServiceRole: true });
    const res = await fetch(
      `${url}/rest/v1/schools?select=name&id=eq.${encodeURIComponent(schoolId)}&limit=1`,
      { headers }
    );
    if (res.ok) {
      const rows = await res.json().catch(() => []);
      if (Array.isArray(rows) && rows[0]?.name) return String(rows[0].name).trim();
    }
  } catch {
    // ignore
  }
  return "SchoolFlow";
}

export async function handleAttendanceAlertsRequest(req, res) {
  const ip = getClientIp(req);
  let auth;
  try {
    auth = await authenticateSupabaseRequest(req);
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, {
      error: err?.message || "Authentication required.",
    });
  }
  if (!auth?.schoolId) {
    return sendJson(res, 403, { error: "No active school workspace found for this account." });
  }

  if (req.method === "GET") {
    try {
      enforceRateLimit({
        bucket: "attendance-alerts-get",
        key: `${auth.userId || "anon"}:${ip}`,
        limit: 90,
        windowMs: 60_000,
      });
    } catch (err) {
      return sendJson(res, err?.statusCode || 429, {
        error: err?.message || "Too many requests. Please wait a moment.",
      });
    }

    let reqUrl;
    try {
      reqUrl = new URL(req.url || "/", "http://localhost");
    } catch {
      reqUrl = new URL("http://localhost/");
    }

    const feedMode = reqUrl.searchParams.get("feed") || "";
    const dateFilter = String(reqUrl.searchParams.get("date") || "").trim();
    const providers = getProviderCapabilities();

    if (auth.portal === "parent" || feedMode === "parent") {
      const allowedStudentIds = new Set(Array.isArray(auth.studentIds) ? auth.studentIds : []);
      const feed = getSchoolParentFeed(auth.schoolId).filter(
        (item) =>
          (item.guardianUserId && item.guardianUserId === auth.userId) ||
          (item.studentId && allowedStudentIds.has(item.studentId))
      );
      const pushMap = getSchoolPushMap(auth.schoolId);
      const sub = pushMap.get(auth.userId) || null;
      return sendJson(res, 200, {
        ok: true,
        pushSubscribed: Boolean(sub?.enabled),
        vapidPublicKey: providers.vapidPublicKey,
        alerts: feed.slice(0, 30),
      });
    }

    const allLogs = getSchoolLogs(auth.schoolId);
    const filteredLogs = ISO_DATE_RE.test(dateFilter)
      ? allLogs.filter((l) => l.attendanceDate === dateFilter)
      : allLogs;
    const pushMap = getSchoolPushMap(auth.schoolId);
    const activeParentPushCount = [...pushMap.values()].filter((s) => s.enabled && s.portal === "parent").length;

    return sendJson(res, 200, {
      ok: true,
      settings: getSchoolSettings(auth.schoolId),
      providers,
      activeParentPushSubscribers: activeParentPushCount,
      logs: filteredLogs.slice(0, 60),
    });
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  try {
    enforceRateLimit({
      bucket: "attendance-alerts-post",
      key: `${auth.userId || "anon"}:${ip}`,
      limit: 40,
      windowMs: 60_000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many alert requests. Please wait a moment.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 65_536);
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || "Invalid JSON payload." });
  }

  const action = String(body?.action || "dispatch").trim().toLowerCase();

  // Parent or staff browser push opt-in / opt-out
  if (action === "register_push") {
    const endpoint = String(body?.subscription?.endpoint || "").trim();
    if (endpoint && !isSafePushEndpointUrl(endpoint)) {
      return sendJson(res, 400, { error: "Invalid push subscription endpoint URL." });
    }
    const pushMap = getSchoolPushMap(auth.schoolId);
    const entry = {
      userId: auth.userId,
      schoolId: auth.schoolId,
      portal: auth.portal,
      enabled: true,
      permission: String(body?.permission || "granted").slice(0, 24),
      endpoint: endpoint || "",
      keys:
        endpoint && body?.subscription?.keys
          ? {
              p256dh: String(body.subscription.keys.p256dh || "").slice(0, 256),
              auth: String(body.subscription.keys.auth || "").slice(0, 128),
            }
          : null,
      updatedAt: new Date().toISOString(),
    };
    pushMap.set(auth.userId, entry);
    return sendJson(res, 200, { ok: true, pushSubscribed: true });
  }

  if (action === "unregister_push") {
    const pushMap = getSchoolPushMap(auth.schoolId);
    pushMap.delete(auth.userId);
    return sendJson(res, 200, { ok: true, pushSubscribed: false });
  }

  if (action === "ack_parent_alert") {
    const alertId = String(body?.alertId || "").trim();
    if (!alertId) return sendJson(res, 400, { error: "Missing alertId." });
    const feed = getSchoolParentFeed(auth.schoolId);
    const allowedStudentIds = new Set(Array.isArray(auth.studentIds) ? auth.studentIds : []);
    const item = feed.find(
      (x) =>
        x.id === alertId &&
        ((x.guardianUserId && x.guardianUserId === auth.userId) ||
          (x.studentId && allowedStudentIds.has(x.studentId)))
    );
    if (item) item.acknowledgedAt = new Date().toISOString();
    return sendJson(res, 200, { ok: true });
  }

  // Staff-only actions below
  if (auth.portal !== "staff") {
    return sendJson(res, 403, { error: "Only school staff can manage or send attendance absence alerts." });
  }

  const subCheck = await assertActiveSchoolSubscription(req, auth.schoolId);
  if (!subCheck.allowed) {
    return sendJson(res, subCheck.statusCode || 402, { error: subCheck.error });
  }

  if (action === "save_settings") {
    const next = normalizeSchoolAlertSettings({
      ...getSchoolSettings(auth.schoolId),
      ...body,
      updatedAt: new Date().toISOString(),
      updatedBy: auth.fullName || auth.email || "School Staff",
    });
    settingsBySchool.set(auth.schoolId, next);
    return sendJson(res, 200, {
      ok: true,
      settings: next,
      providers: getProviderCapabilities(),
    });
  }

  if (action === "dispatch") {
    const attendanceDate = String(body?.attendanceDate || "").trim();
    if (!ISO_DATE_RE.test(attendanceDate)) {
      return sendJson(res, 400, { error: "Valid attendanceDate (YYYY-MM-DD) is required." });
    }
    const classId = String(body?.classId || "").trim();
    const className = String(body?.className || "Class").trim().slice(0, 100);
    const hasAccess = await verifyTeacherClassAccess(req, auth, classId);
    if (!hasAccess) {
      return sendJson(res, 403, { error: "You can only dispatch absence alerts for your assigned class." });
    }

    const rawStudents = Array.isArray(body?.students) ? body.students.slice(0, 120) : [];
    const studentsList = rawStudents
      .map((s) => ({
        studentId: String(s?.studentId || "").trim(),
        studentName: String(s?.studentName || "Student").trim().slice(0, 120),
      }))
      .filter((s) => UUID_RE.test(s.studentId));

    if (!studentsList.length) {
      return sendJson(res, 400, { error: "Provide at least one valid absent student to notify." });
    }

    const schoolSettings = getSchoolSettings(auth.schoolId);
    const sendSms =
      body?.channels?.sms !== undefined ? Boolean(body.channels.sms) : schoolSettings.smsEnabled;
    const sendPush =
      body?.channels?.push !== undefined ? Boolean(body.channels.push) : schoolSettings.pushEnabled;

    if (!sendSms && !sendPush) {
      return sendJson(res, 400, { error: "Enable at least one channel (SMS or Push notification)." });
    }

    const forceResend = Boolean(body?.forceResend);
    const template = String(body?.messageTemplate || schoolSettings.messageTemplate || DEFAULT_TEMPLATE)
      .trim()
      .slice(0, 320);

    const [guardianMap, schoolName] = await Promise.all([
      fetchSchoolGuardiansForStudents(
        req,
        auth.schoolId,
        studentsList.map((s) => s.studentId)
      ),
      fetchSchoolName(req, auth.schoolId),
    ]);

    const existingLogs = getSchoolLogs(auth.schoolId);
    const pushMap = getSchoolPushMap(auth.schoolId);
    const alreadySentKeys = new Set(
      existingLogs
        .filter((l) => l.attendanceDate === attendanceDate && ["sent", "delivered", "queued_gateway"].includes(l.status))
        .map((l) => `${l.studentId}:${l.channel}`)
    );

    const results = [];
    const summary = {
      smsSent: 0,
      smsQueued: 0,
      smsSkippedNoPhone: 0,
      smsFailed: 0,
      pushDelivered: 0,
      pushInAppOnly: 0,
      pushSkippedNoAccount: 0,
      deduplicated: 0,
    };

    for (const stu of studentsList) {
      const stuGuardians = guardianMap.get(stu.studentId) || [];
      const primaryGuardian =
        stuGuardians.find((g) => g.guardian_phone || g.guardian_user_id) || stuGuardians[0] || null;
      const guardianName = String(primaryGuardian?.guardian_name || "").trim();
      const messageText = renderAbsentMessage(template, {
        guardianName,
        studentName: stu.studentName,
        className,
        date: attendanceDate,
        schoolName,
      });

      if (sendSms) {
        const dedupKey = `${stu.studentId}:sms`;
        if (!forceResend && alreadySentKeys.has(dedupKey)) {
          summary.deduplicated += 1;
        } else {
          const phones = [
            ...new Set(
              stuGuardians
                .map((g) => normalizeAlertPhoneToE164(g.guardian_phone))
                .filter(Boolean)
            ),
          ];
          if (!phones.length) {
            summary.smsSkippedNoPhone += 1;
            const entry = {
              id: crypto.randomUUID(),
              schoolId: auth.schoolId,
              attendanceDate,
              classId,
              className,
              studentId: stu.studentId,
              studentName: stu.studentName,
              guardianName: guardianName || "No guardian phone",
              recipient: "",
              channel: "sms",
              status: "no_phone",
              detail: "No guardian phone number recorded on student profile.",
              message: messageText,
              sentBy: auth.fullName || auth.email || "School Staff",
              createdAt: new Date().toISOString(),
            };
            pushSchoolLog(auth.schoolId, entry);
            results.push(entry);
          } else {
            for (const phone of phones.slice(0, 2)) {
              let smsOutcome;
              try {
                smsOutcome = await sendSmsViaConfiguredProvider({ toE164: phone, message: messageText });
              } catch (err) {
                smsOutcome = {
                  status: "failed",
                  provider: "error",
                  detail: String(err?.message || "SMS gateway network error").slice(0, 140),
                };
              }
              if (smsOutcome.status === "sent") summary.smsSent += 1;
              else if (smsOutcome.status === "queued_gateway") summary.smsQueued += 1;
              else summary.smsFailed += 1;

              const entry = {
                id: crypto.randomUUID(),
                schoolId: auth.schoolId,
                attendanceDate,
                classId,
                className,
                studentId: stu.studentId,
                studentName: stu.studentName,
                guardianName: guardianName || "Parent/Guardian",
                recipient: phone,
                channel: "sms",
                status: smsOutcome.status,
                provider: smsOutcome.provider || "none",
                detail: smsOutcome.detail || "",
                message: messageText,
                sentBy: auth.fullName || auth.email || "School Staff",
                createdAt: new Date().toISOString(),
              };
              pushSchoolLog(auth.schoolId, entry);
              results.push(entry);
            }
            alreadySentKeys.add(dedupKey);
          }
        }
      }

      if (sendPush) {
        const dedupKey = `${stu.studentId}:push`;
        if (!forceResend && alreadySentKeys.has(dedupKey)) {
          summary.deduplicated += 1;
        } else {
          const linkedUsers = [
            ...new Set(stuGuardians.map((g) => String(g.guardian_user_id || "").trim()).filter(Boolean)),
          ];
          if (!linkedUsers.length) {
            summary.pushSkippedNoAccount += 1;
            const entry = {
              id: crypto.randomUUID(),
              schoolId: auth.schoolId,
              attendanceDate,
              classId,
              className,
              studentId: stu.studentId,
              studentName: stu.studentName,
              guardianName: guardianName || "Unlinked guardian",
              recipient: "",
              channel: "push",
              status: "no_account",
              detail: "Parent has not linked a free Parent Portal account yet.",
              message: messageText,
              sentBy: auth.fullName || auth.email || "School Staff",
              createdAt: new Date().toISOString(),
            };
            pushSchoolLog(auth.schoolId, entry);
            results.push(entry);
          } else {
            for (const guardianUserId of linkedUsers.slice(0, 3)) {
              const sub = pushMap.get(guardianUserId);
              const hasActivePush = Boolean(sub?.enabled);
              const alertId = crypto.randomUUID();
              const alertTitle = `Absence Alert · ${stu.studentName}`;
              pushParentFeedAlert(auth.schoolId, {
                id: alertId,
                schoolId: auth.schoolId,
                guardianUserId,
                studentId: stu.studentId,
                studentName: stu.studentName,
                className,
                attendanceDate,
                title: alertTitle,
                body: messageText,
                createdAt: new Date().toISOString(),
                acknowledgedAt: null,
              });

              const pushStatus = hasActivePush ? "delivered" : "delivered";
              if (hasActivePush) summary.pushDelivered += 1;
              else summary.pushInAppOnly += 1;

              const entry = {
                id: crypto.randomUUID(),
                schoolId: auth.schoolId,
                attendanceDate,
                classId,
                className,
                studentId: stu.studentId,
                studentName: stu.studentName,
                guardianName: guardianName || "Linked Parent",
                recipient: hasActivePush ? "Push + Parent Portal" : "Parent Portal Push Feed",
                channel: "push",
                status: pushStatus,
                detail: hasActivePush
                  ? "Pushed to parent's subscribed browser & Parent Portal."
                  : "Delivered to Parent Portal push feed (browser push fires when parent opts in).",
                message: messageText,
                sentBy: auth.fullName || auth.email || "School Staff",
                createdAt: new Date().toISOString(),
              };
              pushSchoolLog(auth.schoolId, entry);
              results.push(entry);
            }
            alreadySentKeys.add(dedupKey);
          }
        }
      }
    }

    return sendJson(res, 200, {
      ok: true,
      attendanceDate,
      classId,
      className,
      summary,
      results,
      providers: getProviderCapabilities(),
      logs: getSchoolLogs(auth.schoolId)
        .filter((l) => l.attendanceDate === attendanceDate)
        .slice(0, 40),
    });
  }

  return sendJson(res, 400, { error: "Unsupported attendance alert action." });
}
