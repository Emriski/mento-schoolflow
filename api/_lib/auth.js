// Server-side Supabase JWT verification and role resolution.
// Uses the caller's own Bearer JWT against Supabase Auth and PostgREST so
// Supabase RLS enforces tenant isolation with zero service-role key required.

const PROD_HOSTS = new Set([
  "mento-schoolflow.vercel.app",
  "mento-schoolflow-mento-solutions.vercel.app",
  "mento-schoolflow-git-main-mento-solutions.vercel.app",
]);

const DEFAULT_PROD_SUPABASE_URL = "https://rkwcfkkckfitcgvstekr.supabase.co";
const DEFAULT_PROD_SUPABASE_KEY = "sb_publishable_eFBNcaDH6ZtRBo2lIRORug_BDmCDFyC";
const DEFAULT_STAGING_SUPABASE_URL = "https://jzrxzbejnudzkhbjyxai.supabase.co";
const DEFAULT_STAGING_SUPABASE_KEY = "sb_publishable_nzT3M1YesKsa451fkW3Q5g_F5TPW19o";

const STAFF_ROLES = new Set(["admin", "head_teacher", "teacher"]);

function isValidSupabaseUrl(value) {
  if (!value || /\s/.test(value)) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.includes(".");
  } catch {
    return false;
  }
}

function isValidPublicSupabaseKey(value) {
  if (!value || /\s/.test(value) || value.length < 24) return false;
  if (value.startsWith("sb_secret_")) return false;
  return value.startsWith("sb_publishable_") || value.startsWith("eyJ");
}

export function getSupabaseProjectRefFromUrl(url) {
  try {
    const host = new URL(String(url || "").trim()).hostname.toLowerCase();
    if (!host.endsWith(".supabase.co")) return "";
    return host.split(".")[0] || "";
  } catch {
    return "";
  }
}

export function getJwtProjectRef(token) {
  const raw = String(token || "").trim();
  if (!raw.startsWith("eyJ")) return "";
  const parts = raw.split(".");
  if (parts.length < 2) return "";
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const decoded = JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
    return typeof decoded?.ref === "string" ? decoded.ref.trim().toLowerCase() : "";
  } catch {
    return "";
  }
}

export function doesSupabaseKeyMatchUrl(key, url) {
  const cleanKey = String(key || "").trim();
  if (!cleanKey) return false;
  const urlRef = getSupabaseProjectRefFromUrl(url);
  if (!urlRef) return true;
  const keyRef = getJwtProjectRef(cleanKey);
  if (keyRef && keyRef !== urlRef) return false;
  // Guard against accidentally pairing the known production publishable key with staging URL or vice versa
  if (cleanKey === DEFAULT_PROD_SUPABASE_KEY && urlRef !== getSupabaseProjectRefFromUrl(DEFAULT_PROD_SUPABASE_URL)) {
    return false;
  }
  if (cleanKey === DEFAULT_STAGING_SUPABASE_KEY && urlRef !== getSupabaseProjectRefFromUrl(DEFAULT_STAGING_SUPABASE_URL)) {
    return false;
  }
  return true;
}

export function getMatchingServiceRoleKey(url) {
  const raw = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!raw || /\s/.test(raw) || raw.length < 24) return "";
  if (raw === "your_supabase_service_role_key") return "";
  if (raw.startsWith("sb_publishable_")) return "";
  if (!doesSupabaseKeyMatchUrl(raw, url)) return "";
  return raw;
}

export function getSupabaseServerConfig(req) {
  const envUrl = String(
    process.env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      process.env.SUPABASE_URL ||
      ""
  )
    .trim()
    .replace(/\/+$/, "");
  const envKey = String(
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.SUPABASE_PUBLISHABLE_KEY ||
      ""
  ).trim();

  if (
    isValidSupabaseUrl(envUrl) &&
    isValidPublicSupabaseKey(envKey) &&
    doesSupabaseKeyMatchUrl(envKey, envUrl)
  ) {
    return { url: envUrl, anonKey: envKey };
  }

  const rawHost = String(
    req?.headers?.["x-forwarded-host"] || req?.headers?.host || ""
  )
    .split(",")[0]
    .trim()
    .split(":")[0]
    .toLowerCase();

  const extraProdHosts = String(process.env.SCHOOLFLOW_PROD_HOSTS || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  const isProd =
    String(process.env.VERCEL_ENV || "").trim().toLowerCase() === "production" ||
    PROD_HOSTS.has(rawHost) ||
    extraProdHosts.includes(rawHost);
  return {
    url: isProd ? DEFAULT_PROD_SUPABASE_URL : DEFAULT_STAGING_SUPABASE_URL,
    anonKey: isProd ? DEFAULT_PROD_SUPABASE_KEY : DEFAULT_STAGING_SUPABASE_KEY,
  };
}

export function extractBearerToken(req) {
  const header = String(req?.headers?.authorization || req?.headers?.Authorization || "").trim();
  if (!header.toLowerCase().startsWith("bearer ")) return "";
  return header.slice(7).trim();
}

function httpError(statusCode, message) {
  const err = new Error(message);
  err.statusCode = statusCode;
  return err;
}

export async function authenticateSupabaseRequest(req) {
  const token = extractBearerToken(req);
  if (!token || token.length < 20) {
    throw httpError(401, "Sign in is required to use this service.");
  }

  const { url, anonKey } = getSupabaseServerConfig(req);
  const authHeaders = {
    apikey: anonKey,
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };

  let userRes;
  try {
    userRes = await fetch(`${url}/auth/v1/user`, {
      method: "GET",
      headers: authHeaders,
    });
  } catch {
    throw httpError(503, "Could not verify your sign-in session right now. Please try again.");
  }

  if (!userRes.ok) {
    throw httpError(401, "Your sign-in session has expired. Please sign in again.");
  }

  const user = await userRes.json().catch(() => null);
  const userId = String(user?.id || "").trim();
  if (!userId) {
    throw httpError(401, "Invalid sign-in session.");
  }

  // Resolve staff profile strictly server-side using the user's own JWT (respecting RLS).
  const profileUrl = `${url}/rest/v1/profiles?id=eq.${encodeURIComponent(
    userId
  )}&select=id,school_id,role,full_name&limit=1`;
  const profileRes = await fetch(profileUrl, {
    method: "GET",
    headers: authHeaders,
  });

  if (profileRes.ok) {
    const rows = await profileRes.json().catch(() => []);
    const profile = Array.isArray(rows) ? rows[0] : null;
    if (profile && STAFF_ROLES.has(String(profile.role || "").toLowerCase())) {
      // Resolve all memberships and the session-selected school using the caller JWT.
      // The legacy profile remains a fallback for clients that have not selected a workspace.
      let memberships = [];
      let activeSchoolId = profile.school_id || null;
      let activeRole = String(profile.role || "").toLowerCase();
      try {
        const [membershipsRes, schoolRes, roleRes] = await Promise.all([
          fetch(`${url}/rest/v1/rpc/schoolflow_my_school_memberships`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: "{}",
          }),
          fetch(`${url}/rest/v1/rpc/schoolflow_my_school_id`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: "{}",
          }),
          fetch(`${url}/rest/v1/rpc/schoolflow_my_role`, {
            method: "POST",
            headers: { ...authHeaders, "Content-Type": "application/json" },
            body: "{}",
          }),
        ]);
        if (membershipsRes.ok) {
          const membershipRows = await membershipsRes.json().catch(() => []);
          memberships = Array.isArray(membershipRows) ? membershipRows : [];
        }
        if (schoolRes.ok) {
          const resolvedSchoolId = await schoolRes.json().catch(() => null);
          if (typeof resolvedSchoolId === "string" && resolvedSchoolId) activeSchoolId = resolvedSchoolId;
        }
        if (roleRes.ok) {
          const resolvedRole = await roleRes.json().catch(() => null);
          if (typeof resolvedRole === "string" && resolvedRole) activeRole = resolvedRole;
        }
      } catch {
        // Keep legacy auth available if optional workspace resolution is unavailable.
      }

      return {
        userId,
        email: user.email || "",
        portal: "staff",
        role: activeRole,
        schoolId: activeSchoolId,
        fullName: profile.full_name || "",
        memberships,
      };
    }
  }

  // Otherwise verify every school linked to this authenticated parent.
  // A requested workspace is accepted only when the caller has a guardian link
  // in that school; the header is a selector, never an authorization claim.
  const guardianUrl = `${url}/rest/v1/student_guardians?guardian_user_id=eq.${encodeURIComponent(
    userId
  )}&select=school_id,student_id&order=school_id.asc,student_id.asc`;
  const guardianRes = await fetch(guardianUrl, {
    method: "GET",
    headers: authHeaders,
  });

  if (guardianRes.ok) {
    const gRows = await guardianRes.json().catch(() => []);
    const links = Array.isArray(gRows) ? gRows.filter((row) => row?.school_id && row?.student_id) : [];
    const schoolIds = [...new Set(links.map((row) => row.school_id))];
    const studentIds = [...new Set(links.map((row) => row.student_id))];
    if (schoolIds.length) {
      const requestedSchoolId = String(
        req?.headers?.["x-schoolflow-school-id"] || req?.headers?.["X-SchoolFlow-School-Id"] || ""
      ).trim();
      if (requestedSchoolId && !schoolIds.includes(requestedSchoolId)) {
        throw httpError(403, "You are not linked to a child in the selected school.");
      }
      return {
        userId,
        email: user.email || "",
        portal: "parent",
        role: "parent",
        schoolId: requestedSchoolId || schoolIds[0],
        schoolIds,
        studentIds,
        fullName: user.user_metadata?.full_name || "",
      };
    }
  }

  throw httpError(
    403,
    "Your account is not linked to an active SchoolFlow staff or parent workspace."
  );
}
