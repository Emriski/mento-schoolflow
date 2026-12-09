// SchoolFlow School-Wide Announcement Ticker API (Urgent Notifications)
// - GET /api/announcements: returns active, non-expired announcements scoped to the caller's school & portal role.
//   Admins/Head Teachers with ?manage=1 also receive recently archived announcements for management.
// - POST /api/announcements: Admin & Head Teacher only (create, archive, restore, delete).
// - Zero paid dependencies; gracefully falls back to in-memory school store if table migration is not yet applied.

import crypto from "node:crypto";
import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_SEVERITIES = new Set(["urgent", "warning", "info"]);
const VALID_AUDIENCES = new Set(["all", "staff", "parents"]);

const fallbackAnnouncementsBySchool = new Map();

function getServiceRoleKey() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
}

function isMissingTableError(status, text) {
  if (status === 404) return true;
  const s = String(text || "");
  return s.includes("PGRST205") || s.includes("42P01") || s.includes("Could not find the table");
}

function isRlsOrPermissionError(status, text) {
  if (status === 401 || status === 403) return true;
  const s = String(text || "").toLowerCase();
  return s.includes("42501") || s.includes("row-level security") || s.includes("permission denied");
}

function shouldFallbackFromDbError(status, text) {
  return isMissingTableError(status, text) || isRlsOrPermissionError(status, text);
}

function buildHeaders(req, { useServiceRole = false } = {}) {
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

function getFallbackList(schoolId) {
  if (!fallbackAnnouncementsBySchool.has(schoolId)) {
    fallbackAnnouncementsBySchool.set(schoolId, []);
  }
  return fallbackAnnouncementsBySchool.get(schoolId);
}

function isAnnouncementVisibleToPortal(row, auth, includeAllForAdmin = false) {
  if (!row) return false;
  if (includeAllForAdmin && ["admin", "head_teacher"].includes(auth.role)) {
    return true;
  }
  if (row.active === false) return false;
  if (row.expires_at) {
    const expMs = new Date(row.expires_at).getTime();
    if (Number.isFinite(expMs) && expMs <= Date.now()) return false;
  }
  if (auth.portal === "parent") {
    return row.audience === "all" || row.audience === "parents";
  }
  if (["admin", "head_teacher"].includes(auth.role)) {
    return true;
  }
  return row.audience === "all" || row.audience === "staff";
}

function sortAnnouncements(rows) {
  const rank = { urgent: 0, warning: 1, info: 2 };
  return rows.slice().sort((a, b) => {
    if (Boolean(b.active) !== Boolean(a.active)) return b.active ? 1 : -1;
    const ra = rank[a.severity] ?? 3;
    const rb = rank[b.severity] ?? 3;
    if (ra !== rb) return ra - rb;
    return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
  });
}

async function fetchAnnouncementsForSchool(req, auth, { includeAllForAdmin = false } = {}) {
  const { url, headers } = buildHeaders(req, { useServiceRole: true });
  const endpoint = `${url}/rest/v1/school_announcements?select=*&school_id=eq.${encodeURIComponent(
    auth.schoolId
  )}&order=created_at.desc&limit=50`;
  const res = await fetch(endpoint, { headers });
  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    if (shouldFallbackFromDbError(res.status, errText)) {
      const mem = getFallbackList(auth.schoolId);
      return {
        storage: "preview_fallback",
        announcements: sortAnnouncements(
          mem.filter((r) => isAnnouncementVisibleToPortal(r, auth, includeAllForAdmin))
        ),
      };
    }
    throw new Error(`Could not load announcements (${res.status}).`);
  }
  const rows = await res.json().catch(() => []);
  const list = Array.isArray(rows) ? rows : [];
  return {
    storage: "supabase",
    announcements: sortAnnouncements(
      list.filter((r) => isAnnouncementVisibleToPortal(r, auth, includeAllForAdmin))
    ),
  };
}

export async function handleAnnouncementsRequest(req, res) {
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
        bucket: "announcements-get",
        key: `${auth.userId || "anon"}:${ip}`,
        limit: 90,
        windowMs: 60_000,
      });
    } catch (err) {
      return sendJson(res, err?.statusCode || 429, {
        error: err?.message || "Too many announcement requests. Please wait a moment.",
      });
    }
    let manage = false;
    try {
      const u = new URL(req.url || "/", "http://localhost");
      manage = u.searchParams.get("manage") === "1";
    } catch {}
    try {
      const result = await fetchAnnouncementsForSchool(req, auth, {
        includeAllForAdmin: manage && ["admin", "head_teacher"].includes(auth.role),
      });
      return sendJson(res, 200, {
        ok: true,
        storage: result.storage,
        announcements: result.announcements,
        canManage: ["admin", "head_teacher"].includes(auth.role),
      });
    } catch (err) {
      return sendJson(res, 500, { error: err?.message || "Failed to load announcements." });
    }
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }

  if (auth.portal !== "staff" || !["admin", "head_teacher"].includes(auth.role)) {
    return sendJson(res, 403, {
      error: "Only school administrators and head teachers can publish or manage school-wide announcements.",
    });
  }

  try {
    enforceRateLimit({
      bucket: "announcements-post",
      key: `${auth.userId || "anon"}:${ip}`,
      limit: 30,
      windowMs: 60_000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many announcement updates. Please wait a moment.",
    });
  }

  let body;
  try {
    body = await readJsonBody(req, 16_384);
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || "Invalid JSON payload." });
  }

  const action = String(body?.action || "create").trim().toLowerCase();

  if (action === "create") {
    const title = String(body?.title || "").trim().slice(0, 120);
    const text = String(body?.body || "").trim().slice(0, 400);
    const severity = VALID_SEVERITIES.has(String(body?.severity || "").toLowerCase())
      ? String(body.severity).toLowerCase()
      : "urgent";
    const audience = VALID_AUDIENCES.has(String(body?.audience || "").toLowerCase())
      ? String(body.audience).toLowerCase()
      : "all";

    if (title.length < 2) {
      return sendJson(res, 400, { error: "Enter a short headline for the announcement (at least 2 characters)." });
    }
    if (text.length < 2) {
      return sendJson(res, 400, { error: "Enter the announcement details (at least 2 characters)." });
    }

    let expiresAt = null;
    if (body?.expiresInHours !== undefined && body?.expiresInHours !== null && body?.expiresInHours !== "") {
      const hrs = Number(body.expiresInHours);
      if (Number.isFinite(hrs) && hrs > 0 && hrs <= 24 * 60) {
        expiresAt = new Date(Date.now() + hrs * 3600 * 1000).toISOString();
      }
    } else if (body?.expiresAt) {
      const dt = new Date(body.expiresAt);
      if (!Number.isNaN(dt.getTime())) expiresAt = dt.toISOString();
    }

    const row = {
      school_id: auth.schoolId,
      created_by: auth.userId,
      author_name: auth.fullName || auth.email || "School Administration",
      title,
      body: text,
      severity,
      audience,
      active: true,
      expires_at: expiresAt,
    };

    const { url, headers } = buildHeaders(req, { useServiceRole: true });
    const insertRes = await fetch(`${url}/rest/v1/school_announcements`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=representation" },
      body: JSON.stringify(row),
    });

    if (!insertRes.ok) {
      const errText = await insertRes.text().catch(() => "");
      if (shouldFallbackFromDbError(insertRes.status, errText)) {
        const memRow = {
          id: crypto.randomUUID(),
          ...row,
          created_at: new Date().toISOString(),
        };
        getFallbackList(auth.schoolId).unshift(memRow);
        return sendJson(res, 200, { ok: true, storage: "preview_fallback", announcement: memRow });
      }
      return sendJson(res, 500, { error: "Could not publish announcement." });
    }

    const inserted = await insertRes.json().catch(() => []);
    const created = Array.isArray(inserted) ? inserted[0] : inserted;
    return sendJson(res, 200, { ok: true, storage: "supabase", announcement: created });
  }

  if (action === "archive" || action === "restore") {
    const id = String(body?.id || "").trim();
    if (!UUID_RE.test(id)) {
      return sendJson(res, 400, { error: "Invalid announcement ID." });
    }
    const nextActive = action === "restore";
    const { url, headers } = buildHeaders(req, { useServiceRole: true });
    const patchRes = await fetch(
      `${url}/rest/v1/school_announcements?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(
        auth.schoolId
      )}`,
      {
        method: "PATCH",
        headers: { ...headers, Prefer: "return=representation" },
        body: JSON.stringify({ active: nextActive }),
      }
    );

    if (!patchRes.ok) {
      const errText = await patchRes.text().catch(() => "");
      if (shouldFallbackFromDbError(patchRes.status, errText)) {
        const mem = getFallbackList(auth.schoolId);
        const found = mem.find((m) => m.id === id);
        if (!found) return sendJson(res, 404, { error: "Announcement not found." });
        found.active = nextActive;
        return sendJson(res, 200, { ok: true, storage: "preview_fallback", announcement: found });
      }
      return sendJson(res, 500, { error: "Could not update announcement." });
    }

    const updated = await patchRes.json().catch(() => []);
    return sendJson(res, 200, {
      ok: true,
      storage: "supabase",
      announcement: Array.isArray(updated) ? updated[0] : updated,
    });
  }

  if (action === "delete") {
    const id = String(body?.id || "").trim();
    if (!UUID_RE.test(id)) {
      return sendJson(res, 400, { error: "Invalid announcement ID." });
    }
    const { url, headers } = buildHeaders(req, { useServiceRole: true });
    const delRes = await fetch(
      `${url}/rest/v1/school_announcements?id=eq.${encodeURIComponent(id)}&school_id=eq.${encodeURIComponent(
        auth.schoolId
      )}`,
      { method: "DELETE", headers }
    );

    if (!delRes.ok) {
      const errText = await delRes.text().catch(() => "");
      if (shouldFallbackFromDbError(delRes.status, errText)) {
        const mem = getFallbackList(auth.schoolId);
        const idx = mem.findIndex((m) => m.id === id);
        if (idx !== -1) mem.splice(idx, 1);
        return sendJson(res, 200, { ok: true, storage: "preview_fallback", deletedId: id });
      }
      return sendJson(res, 500, { error: "Could not delete announcement." });
    }

    return sendJson(res, 200, { ok: true, storage: "supabase", deletedId: id });
  }

  return sendJson(res, 400, { error: "Unsupported announcement action." });
}
