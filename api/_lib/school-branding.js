// SchoolFlow Cross-Portal School Branding API (Zero-Cost)
// - GET /api/school/branding: returns active school's name & optional logoDataUrl for authenticated staff or parent.
// - POST /api/school/branding: Admin & Head Teacher only; saves or removes school logoDataUrl.
// - Gracefully degrades to in-memory cache if schools.logo_data_url migration has not yet been applied in Supabase.

import {
  authenticateSupabaseRequest,
  extractBearerToken,
  getSupabaseServerConfig,
} from "./auth.js";
import { readJsonBody, sendJson } from "./gemini.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";
import { assertActiveSchoolSubscription } from "./billing.js";

export const SAFE_LOGO_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const MAX_LOGO_DATA_URL_LEN = 220000;

const fallbackLogoBySchool = new Map();

function getServiceRoleKey() {
  return String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
}

function isMissingColumnError(status, text) {
  const s = String(text || "");
  return (
    status === 400 ||
    s.includes("42703") ||
    s.includes("PGRST204") ||
    s.includes("logo_data_url") ||
    s.includes("Could not find the")
  );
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
      usingServiceRole: true,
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
    usingServiceRole: false,
  };
}

export function sanitizeLogoDataUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (value.length > MAX_LOGO_DATA_URL_LEN) return null;
  if (!SAFE_LOGO_DATA_URL_RE.test(value)) return null;
  return value;
}

export function getFallbackSchoolLogo(schoolId) {
  return fallbackLogoBySchool.get(schoolId) || "";
}

export async function handleSchoolBrandingRequest(req, res) {
  const ip = getClientIp(req);
  try {
    enforceRateLimit({
      bucket: "school-branding",
      key: ip,
      limit: 60,
      windowMs: 60 * 60 * 1000,
    });
  } catch (err) {
    return sendJson(res, err?.statusCode || 429, {
      error: err?.message || "Too many requests. Please try again later.",
    });
  }

  let auth;
  try {
    auth = await authenticateSupabaseRequest(req, { allowParent: true });
  } catch (err) {
    return sendJson(res, err?.statusCode || 401, {
      error: err?.message || "Sign in required.",
    });
  }

  const schoolId = auth.schoolId;
  if (!schoolId) {
    return sendJson(res, 400, { error: "Active school workspace not found." });
  }

  if (req.method === "GET") {
    const cfg = buildHeaders(req, { useServiceRole: true });
    try {
      const resp = await fetch(
        `${cfg.url}/rest/v1/schools?select=id,name,logo_data_url&id=eq.${encodeURIComponent(schoolId)}&limit=1`,
        { headers: cfg.headers }
      );
      if (!resp.ok) {
        const text = await resp.text().catch(() => "");
        if (isMissingColumnError(resp.status, text)) {
          return sendJson(res, 200, {
            schoolId,
            logoDataUrl: getFallbackSchoolLogo(schoolId),
            persisted: false,
            migrationPending: true,
          });
        }
        return sendJson(res, 200, {
          schoolId,
          logoDataUrl: getFallbackSchoolLogo(schoolId),
          persisted: false,
        });
      }
      const rows = await resp.json().catch(() => []);
      const row = Array.isArray(rows) ? rows[0] : null;
      const dbLogo = sanitizeLogoDataUrl(row?.logo_data_url || "") || "";
      if (dbLogo) fallbackLogoBySchool.set(schoolId, dbLogo);
      return sendJson(res, 200, {
        schoolId,
        schoolName: row?.name || "",
        logoDataUrl: dbLogo || getFallbackSchoolLogo(schoolId),
        persisted: true,
      });
    } catch {
      return sendJson(res, 200, {
        schoolId,
        logoDataUrl: getFallbackSchoolLogo(schoolId),
        persisted: false,
      });
    }
  }

  if (req.method === "POST") {
    if (!["admin", "head_teacher"].includes(auth.role)) {
      return sendJson(res, 403, {
        error: "Only school administrators or head teachers can update the school crest.",
      });
    }

    const subCheck = await assertActiveSchoolSubscription(req, schoolId);
    if (!subCheck.allowed) {
      return sendJson(res, subCheck.statusCode || 402, { error: subCheck.error });
    }

    let body;
    try {
      body = await readJsonBody(req, 320 * 1024);
    } catch (err) {
      return sendJson(res, err?.statusCode || 400, {
        error: err?.message || "Invalid branding payload.",
      });
    }

    const cleaned = sanitizeLogoDataUrl(body?.logoDataUrl);
    if (cleaned === null) {
      return sendJson(res, 400, {
        error: "Logo must be a valid PNG, JPEG, or WebP image under 220 KB.",
      });
    }

    if (cleaned) fallbackLogoBySchool.set(schoolId, cleaned);
    else fallbackLogoBySchool.delete(schoolId);

    const svcCfg = buildHeaders(req, { useServiceRole: true });
    try {
      if (svcCfg.usingServiceRole) {
        const resp = await fetch(
          `${svcCfg.url}/rest/v1/schools?id=eq.${encodeURIComponent(schoolId)}`,
          {
            method: "PATCH",
            headers: { ...svcCfg.headers, Prefer: "return=minimal" },
            body: JSON.stringify({ logo_data_url: cleaned || null }),
          }
        );
        if (resp.ok) {
          return sendJson(res, 200, {
            schoolId,
            logoDataUrl: cleaned,
            persisted: true,
          });
        }
        const text = await resp.text().catch(() => "");
        if (isMissingColumnError(resp.status, text)) {
          return sendJson(res, 200, {
            schoolId,
            logoDataUrl: cleaned,
            persisted: false,
            migrationPending: true,
          });
        }
      }

      const userCfg = buildHeaders(req, { useServiceRole: false });
      const rpcResp = await fetch(`${userCfg.url}/rest/v1/rpc/schoolflow_update_school_logo`, {
        method: "POST",
        headers: userCfg.headers,
        body: JSON.stringify({
          p_school_id: schoolId,
          p_logo_data_url: cleaned || null,
        }),
      });
      if (rpcResp.ok) {
        return sendJson(res, 200, {
          schoolId,
          logoDataUrl: cleaned,
          persisted: true,
        });
      }
      return sendJson(res, 200, {
        schoolId,
        logoDataUrl: cleaned,
        persisted: false,
        migrationPending: true,
      });
    } catch {
      return sendJson(res, 200, {
        schoolId,
        logoDataUrl: cleaned,
        persisted: false,
      });
    }
  }

  return sendJson(res, 405, { error: "Method not allowed." });
}
