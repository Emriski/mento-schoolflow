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

export const STAFF_ROLES = new Set([
  "admin",
  "head_teacher",
  "teacher",
  "finance",
  "bursar",
  "security",
  "front_desk",
  "staff",
]);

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
    if (typeof decoded?.ref === "string" && decoded.ref.trim()) {
      return decoded.ref.trim().toLowerCase();
    }
    if (typeof decoded?.iss === "string" && decoded.iss.trim()) {
      return getSupabaseProjectRefFromUrl(decoded.iss);
    }
    return "";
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

const PROD_PROJECT_REF = getSupabaseProjectRefFromUrl(DEFAULT_PROD_SUPABASE_URL);

function isStagingOrPreviewHostname(rawHost, isKnownProdHost) {
  if (!rawHost || isKnownProdHost) return false;
  return (
    rawHost === "localhost" ||
    rawHost === "127.0.0.1" ||
    rawHost.endsWith(".run.app") ||
    rawHost.endsWith(".vercel.app") ||
    rawHost.includes("-git-") ||
    rawHost.includes("staging") ||
    rawHost.includes("preview")
  );
}

export function getSupabaseServerConfig(req) {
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

  const vercelEnv = String(process.env.VERCEL_ENV || "").trim().toLowerCase();
  const gitRef = String(process.env.VERCEL_GIT_COMMIT_REF || "").trim().toLowerCase();
  const readOnlyPreview =
    String(process.env.SCHOOLFLOW_READ_ONLY_PREVIEW || "").trim().toLowerCase() === "true";

  const isKnownProdHost = PROD_HOSTS.has(rawHost) || extraProdHosts.includes(rawHost);
  const isNonMainGitBranch = Boolean(gitRef) && gitRef !== "main" && gitRef !== "master";
  const isPreviewOrStagingHost = isStagingOrPreviewHostname(rawHost, isKnownProdHost);

  const isNonProdDeployment =
    !readOnlyPreview &&
    (vercelEnv === "preview" ||
      vercelEnv === "development" ||
      isNonMainGitBranch ||
      isPreviewOrStagingHost);

  const isProd =
    !isNonProdDeployment &&
    (isKnownProdHost || (vercelEnv === "production" && !isNonMainGitBranch));

  const envUrl = String(
    (isNonProdDeployment ? process.env.STAGING_SUPABASE_URL || "" : "") ||
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      process.env.VITE_SUPABASE_URL ||
      process.env.SUPABASE_URL ||
      ""
  )
    .trim()
    .replace(/\/+$/, "");
  const envKey = String(
    (isNonProdDeployment
      ? process.env.STAGING_SUPABASE_ANON_KEY || process.env.STAGING_SUPABASE_PUBLISHABLE_KEY || ""
      : "") ||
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
    const envProjectRef = getSupabaseProjectRefFromUrl(envUrl);
    // Guard: never let Production Supabase env vars leak into a Staging/Preview deployment
    // unless read-only Production preview mode is explicitly enabled.
    if (!(isNonProdDeployment && envProjectRef === PROD_PROJECT_REF)) {
      return {
        url: envUrl,
        anonKey: envKey,
        projectRef: envProjectRef,
        environment: envProjectRef === PROD_PROJECT_REF ? "production" : "staging",
        host: rawHost,
        vercelEnv,
        readOnlyPreview,
      };
    }
  }

  const resolvedUrl = isProd ? DEFAULT_PROD_SUPABASE_URL : DEFAULT_STAGING_SUPABASE_URL;
  return {
    url: resolvedUrl,
    anonKey: isProd ? DEFAULT_PROD_SUPABASE_KEY : DEFAULT_STAGING_SUPABASE_KEY,
    projectRef: getSupabaseProjectRefFromUrl(resolvedUrl),
    environment: isProd ? "production" : "staging",
    host: rawHost,
    vercelEnv,
    readOnlyPreview,
  };
}

export function extractBearerToken(req) {
  const header = String(req?.headers?.authorization || req?.headers?.Authorization || "").trim();
  if (!header.toLowerCase().startsWith("bearer ")) return "";
  return header.slice(7).trim();
}

function httpError(statusCode, message, code = "") {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  return err;
}

export async function authenticateSupabaseRequest(req) {
  const token = extractBearerToken(req);
  if (!token || token.length < 20) {
    throw httpError(401, "Sign in is required to use this service.");
  }

  const { url, anonKey, projectRef: serverProjectRef } = getSupabaseServerConfig(req);
  const tokenProjectRef = getJwtProjectRef(token);
  if (tokenProjectRef && serverProjectRef && tokenProjectRef !== serverProjectRef) {
    throw httpError(
      409,
      `Environment mismatch: your sign-in session belongs to Supabase project ${tokenProjectRef}, while this server is configured for ${serverProjectRef}. Please sign out and sign in again on the Staging environment.`,
      "SUPABASE_ENVIRONMENT_MISMATCH"
    );
  }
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

  const requestedPortal = String(
    req?.headers?.["x-schoolflow-portal"] || req?.headers?.["X-SchoolFlow-Portal"] || ""
  )
    .trim()
    .toLowerCase();
  const requestedSchoolId = String(
    req?.headers?.["x-schoolflow-school-id"] || req?.headers?.["X-SchoolFlow-School-Id"] || ""
  ).trim();

  async function resolveStudentWorkspace() {
    const linkUrl = `${url}/rest/v1/student_user_links?user_id=eq.${encodeURIComponent(
      userId
    )}&status=eq.active&select=school_id,student_id,status&order=created_at.asc`;
    const linkRes = await fetch(linkUrl, {
      method: "GET",
      headers: authHeaders,
    });
    if (!linkRes.ok) return null;
    const rawLinks = await linkRes.json().catch(() => []);
    const links = Array.isArray(rawLinks)
      ? rawLinks.filter((row) => row?.school_id && row?.student_id)
      : [];
    if (!links.length) return null;

    let memberships = [];
    let sessionSchoolId = "";
    try {
      const [membershipsRes, schoolRes] = await Promise.all([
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
      ]);
      if (membershipsRes.ok) {
        const rows = await membershipsRes.json().catch(() => []);
        memberships = Array.isArray(rows)
          ? rows.filter((m) => String(m?.role_key || "").toLowerCase() === "student")
          : [];
      }
      if (schoolRes.ok) {
        const resolved = await schoolRes.json().catch(() => null);
        if (typeof resolved === "string" && resolved) sessionSchoolId = resolved;
      }
    } catch {
      // Proceed using verified student_user_links rows if RPC is unavailable.
    }

    const schoolIds = [...new Set(links.map((row) => row.school_id))];
    if (requestedSchoolId && !schoolIds.includes(requestedSchoolId)) {
      throw httpError(403, "Your student account is not linked to the selected school.");
    }
    const activeSchoolId =
      requestedSchoolId ||
      (sessionSchoolId && schoolIds.includes(sessionSchoolId) ? sessionSchoolId : schoolIds[0]);

    const activeLink = links.find((row) => row.school_id === activeSchoolId) || links[0];
    let studentRecord = null;
    try {
      const stuRes = await fetch(
        `${url}/rest/v1/students?id=eq.${encodeURIComponent(
          activeLink.student_id
        )}&school_id=eq.${encodeURIComponent(
          activeSchoolId
        )}&select=id,school_id,class_id,full_name,student_code,active,admission_status&limit=1`,
        { method: "GET", headers: authHeaders }
      );
      if (stuRes.ok) {
        const stuRows = await stuRes.json().catch(() => []);
        studentRecord = Array.isArray(stuRows) ? stuRows[0] || null : null;
      }
    } catch {
      studentRecord = null;
    }

    if (
      studentRecord &&
      (studentRecord.active === false ||
        (studentRecord.admission_status && studentRecord.admission_status !== "admitted"))
    ) {
      throw httpError(403, "Your student enrolment in this school is not currently active.");
    }

    return {
      userId,
      email: user.email || "",
      portal: "student",
      role: "student",
      schoolId: activeSchoolId,
      schoolIds,
      studentId: activeLink.student_id,
      classId: studentRecord?.class_id || null,
      studentCode: studentRecord?.student_code || "",
      fullName: studentRecord?.full_name || user.user_metadata?.full_name || "",
      userMetadata: user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {},
      memberships,
    };
  }

  if (requestedPortal === "student") {
    const studentAuth = await resolveStudentWorkspace();
    if (studentAuth) return studentAuth;
    throw httpError(403, "Your account is not linked to an active SchoolFlow student profile.");
  }

  // Resolve staff profile strictly server-side using the user's own JWT (respecting RLS).
  if (requestedPortal !== "parent") {
    const profileUrl = `${url}/rest/v1/profiles?id=eq.${encodeURIComponent(
      userId
    )}&select=id,school_id,role,full_name&limit=1`;
    const profileRes = await fetch(profileUrl, {
      method: "GET",
      headers: authHeaders,
    });

    let profile = null;
    if (profileRes.ok) {
      const rows = await profileRes.json().catch(() => []);
      profile = Array.isArray(rows) ? rows[0] : null;
    }

    // Resolve all memberships and the session-selected school using the caller JWT.
    // Supports admin, head_teacher, teacher, finance, bursar, security, front_desk, and staff.
    let memberships = [];
    let activeSchoolId = profile?.school_id || null;
    let activeRole = String(profile?.role || "").toLowerCase();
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
        if (typeof resolvedRole === "string" && resolvedRole) activeRole = resolvedRole.toLowerCase();
      }
    } catch {
      // Keep legacy auth available if optional workspace resolution is unavailable.
    }

    const staffMemberships = memberships.filter((m) =>
      STAFF_ROLES.has(String(m?.role_key || m?.school_role || "").toLowerCase())
    );
    const hasStaffAccess = STAFF_ROLES.has(activeRole) || staffMemberships.length > 0;

    if (hasStaffAccess) {
      if (!STAFF_ROLES.has(activeRole) && staffMemberships.length > 0) {
        activeSchoolId = staffMemberships[0].school_id || activeSchoolId;
        activeRole = String(staffMemberships[0].role_key || staffMemberships[0].school_role || "").toLowerCase();
      }

      if (requestedSchoolId && requestedSchoolId !== activeSchoolId) {
        const matchedMembership = staffMemberships.find((m) => m?.school_id === requestedSchoolId);
        if (!matchedMembership) {
          throw httpError(403, "You do not have staff access to the selected school.");
        }
        activeSchoolId = requestedSchoolId;
        activeRole = String(
          matchedMembership.role_key || matchedMembership.school_role || activeRole
        ).toLowerCase();
      }

      return {
        userId,
        email: user.email || "",
        portal: "staff",
        role: activeRole,
        schoolId: activeSchoolId,
        fullName: profile?.full_name || user.user_metadata?.full_name || "",
        userMetadata: user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {},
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
        userMetadata: user.user_metadata && typeof user.user_metadata === "object" ? user.user_metadata : {},
      };
    }
  }

  // Finally check if the authenticated user is a linked student account.
  const studentAuth = await resolveStudentWorkspace();
  if (studentAuth) return studentAuth;

  throw httpError(
    403,
    "Your account is not linked to an active SchoolFlow staff, parent, or student workspace."
  );
}
