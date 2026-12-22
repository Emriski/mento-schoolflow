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
import { validateSchoolName } from "../../src/school-name-utils.js";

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

function isMissingRpcError(status, code, message) {
  const s = String(message || "");
  return (
    status === 404 ||
    code === "PGRST202" ||
    s.includes("PGRST202") ||
    s.includes("Could not find the function")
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

async function handleSchoolNameUpdate(req, res, auth, schoolId, body) {
  if (auth.portal !== "staff" || auth.role !== "admin") {
    return sendJson(res, 403, {
      error: "Only authorized school administrators can change the school's official name.",
    });
  }

  const requestedHeaderSchoolId = String(
    req?.headers?.["x-schoolflow-school-id"] || req?.headers?.["X-SchoolFlow-School-Id"] || ""
  ).trim();
  const requestedBodySchoolId = String(body?.schoolId || "").trim();
  if (
    (requestedHeaderSchoolId && requestedHeaderSchoolId !== schoolId) ||
    (requestedBodySchoolId && requestedBodySchoolId !== schoolId)
  ) {
    return sendJson(res, 403, {
      error: "You can only update the official name of your currently active school workspace.",
    });
  }

  const subCheck = await assertActiveSchoolSubscription(req, schoolId);
  if (!subCheck.allowed) {
    return sendJson(res, subCheck.statusCode || 402, { error: subCheck.error });
  }

  const rawName = body?.schoolName !== undefined ? body.schoolName : body?.name;
  const validation = validateSchoolName(rawName);
  if (!validation.ok) {
    return sendJson(res, 400, { error: validation.error });
  }
  const cleanName = validation.name;

  const svcCfg = buildHeaders(req, { useServiceRole: true });
  try {
    if (svcCfg.usingServiceRole) {
      const resp = await fetch(
        `${svcCfg.url}/rest/v1/schools?id=eq.${encodeURIComponent(schoolId)}&select=id,name`,
        {
          method: "PATCH",
          headers: { ...svcCfg.headers, Prefer: "return=representation" },
          body: JSON.stringify({ name: cleanName }),
        }
      );
      if (resp.ok) {
        const rows = await resp.json().catch(() => []);
        const updated = Array.isArray(rows) ? rows[0] : null;
        if (updated?.id === schoolId && typeof updated?.name === "string" && updated.name.trim()) {
          return sendJson(res, 200, {
            ok: true,
            schoolId,
            schoolName: updated.name,
            persisted: true,
          });
        }
        return sendJson(res, 404, {
          error: "School record could not be found. Please refresh and try again.",
        });
      }
      const errPayload = await resp.json().catch(() => ({}));
      return sendJson(res, resp.status >= 400 && resp.status < 500 ? resp.status : 502, {
        error: errPayload?.message || "Could not update the school name in Supabase.",
      });
    }

    const userCfg = buildHeaders(req, { useServiceRole: false });
    const rpcResp = await fetch(`${userCfg.url}/rest/v1/rpc/schoolflow_update_school_name`, {
      method: "POST",
      headers: userCfg.headers,
      body: JSON.stringify({
        p_school_id: schoolId,
        p_name: cleanName,
      }),
    });
    if (rpcResp.ok) {
      const payload = await rpcResp.json().catch(() => null);
      const row = Array.isArray(payload) ? payload[0] : payload;
      if (row && typeof row.name === "string" && row.name.trim()) {
        return sendJson(res, 200, {
          ok: true,
          schoolId: row.id || schoolId,
          schoolName: row.name,
          persisted: true,
        });
      }
      return sendJson(res, 502, {
        error: "Supabase did not confirm the updated school name. Please try again.",
      });
    }

    const errPayload = await rpcResp.json().catch(() => ({}));
    const errCode = String(errPayload?.code || "");
    const errMessage = String(errPayload?.message || errPayload?.error || "").trim();

    if (isMissingRpcError(rpcResp.status, errCode, errMessage)) {
      return sendJson(res, 503, {
        error:
          "School name updates require the latest database migration (schoolflow_update_school_name) to be applied in Supabase.",
        migrationPending: true,
      });
    }
    if (errCode === "42501" || rpcResp.status === 403) {
      return sendJson(res, 403, {
        error:
          errMessage ||
          "Only authorized school administrators can change the school's official name.",
      });
    }
    if (errCode === "22023" || rpcResp.status === 400) {
      return sendJson(res, 400, {
        error: errMessage || "Please enter a valid school name between 2 and 120 characters.",
      });
    }
    if (errCode === "P0002") {
      return sendJson(res, 404, {
        error: errMessage || "School record not found.",
      });
    }
    return sendJson(res, 502, {
      error: errMessage || "Could not save the new school name right now. Please try again.",
    });
  } catch {
    return sendJson(res, 502, {
      error: "Could not reach Supabase to update the school name. Please try again.",
    });
  }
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
          let fallbackSchoolName = "";
          try {
            const nameResp = await fetch(
              `${cfg.url}/rest/v1/schools?select=id,name&id=eq.${encodeURIComponent(schoolId)}&limit=1`,
              { headers: cfg.headers }
            );
            if (nameResp.ok) {
              const nameRows = await nameResp.json().catch(() => []);
              fallbackSchoolName = Array.isArray(nameRows) ? nameRows[0]?.name || "" : "";
            }
          } catch {
            // ignore fallback lookup errors
          }
          return sendJson(res, 200, {
            schoolId,
            schoolName: fallbackSchoolName,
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

  if (req.method === "PATCH") {
    let body;
    try {
      body = await readJsonBody(req, 16 * 1024);
    } catch (err) {
      return sendJson(res, err?.statusCode || 400, {
        error: err?.message || "Invalid school name payload.",
      });
    }
    return handleSchoolNameUpdate(req, res, auth, schoolId, body);
  }

  if (req.method === "POST") {
    let body;
    try {
      body = await readJsonBody(req, 320 * 1024);
    } catch (err) {
      return sendJson(res, err?.statusCode || 400, {
        error: err?.message || "Invalid branding payload.",
      });
    }

    const isNameUpdate =
      body?.action === "update_name" ||
      body?.schoolName !== undefined ||
      body?.name !== undefined;

    if (isNameUpdate) {
      return handleSchoolNameUpdate(req, res, auth, schoolId, body);
    }

    if (!["admin", "head_teacher"].includes(auth.role)) {
      return sendJson(res, 403, {
        error: "Only school administrators or head teachers can update the school crest.",
      });
    }

    const subCheck = await assertActiveSchoolSubscription(req, schoolId);
    if (!subCheck.allowed) {
      return sendJson(res, subCheck.statusCode || 402, { error: subCheck.error });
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
