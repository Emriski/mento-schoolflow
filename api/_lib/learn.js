// Server-side API controller for SchoolFlow Learn — The Digital Learning Library.
// Enforces:
//   - Strict school tenant isolation (school_id derived solely from verified auth session)
//   - Separate SchoolFlow Learn premium entitlement (never unlocked by Standard subscription)
//   - Granular RBAC (admin, head_teacher, teacher with assigned-class checks, student, optional parent)
//   - Direct-to-private-storage signed upload URLs + post-upload verification before DB insert
//   - Short-lived signed read URLs (300s) + enforced school/resource download controls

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
  DEFAULT_LEARN_COLLECTIONS,
  EDUCATION_LEVEL_KEYS,
  LEARN_DEFAULT_STORAGE_QUOTA_BYTES,
  LEARN_MAX_FILE_SIZE_BYTES,
  LEARN_STORAGE_BUCKET,
  LEARN_SYNC_MAX_BYTES,
  LEARN_SYNC_METADATA_KEY,
  compactReadingStateForSync,
  expandSyncedReadingState,
  hasValidPdfSignature,
  isLearnEntitlementActive,
  isValidLearnStoragePathForSchool,
  normalizeLearnTags,
  resolveClassEducationLevel,
  sanitizeLearnFilename,
  sanitizeLearnSlug,
  validatePdfUploadCandidate,
} from "../../src/learn-utils.js";

const LEADERSHIP_ROLES = new Set(["admin", "head_teacher"]);
const STAFF_ROLES = new Set(["admin", "head_teacher", "teacher"]);
const ALLOWED_LEARN_ROLES = new Set(["admin", "head_teacher", "teacher", "student", "parent"]);
const VALID_COLLECTION_TYPES = new Set([
  "ebooks",
  "past_questions",
  "practical_videos",
  "scripture",
  "general",
]);
const VALID_RESOURCE_TYPES = new Set([
  "pdf_book",
  "past_question",
  "marking_scheme",
  "solution",
  "lesson_notes",
  "worksheet",
  "video_external",
  "scripture_ref",
]);
const VALID_DOCUMENT_ROLES = new Set([
  "primary",
  "question_paper",
  "marking_scheme",
  "solution",
  "supplement",
]);
const VALID_LICENSE_TYPES = new Set([
  "school_authored",
  "open_educational_resource",
  "public_domain",
  "licensed_by_school",
]);
const VALID_AUDIENCE_SCOPES = new Set([
  "all_students",
  "specific_classes",
  "teachers_only",
  "admin_only",
]);
const VALID_LINK_TYPES = new Set(["marking_scheme", "solution", "companion", "edition"]);
const VALID_REVIEW_DECISIONS = new Set(["approved", "rejected", "archived", "pending_review"]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIGNED_READ_TTL_SECONDS = 300;

const LEARN_CORE_TABLES = new Set([
  "school_learn_entitlements",
  "learn_collections",
  "learn_resources",
  "learn_resource_classes",
  "learn_resource_links",
  "learn_upload_intents",
]);

const LEARN_REPLACE_RPCS = new Set([
  "schoolflow_reserve_learn_replace_intent",
  "schoolflow_finalize_learn_replace",
]);

function httpError(statusCode, message, code = "", diagnostic = null) {
  const err = new Error(message);
  err.statusCode = statusCode;
  if (code) err.code = code;
  if (diagnostic) err.diagnostic = diagnostic;
  return err;
}

function getPlatformAdminEmails() {
  return new Set(
    String(process.env.BILLING_PLATFORM_ADMIN_EMAILS || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

function isPlatformOwnerEmail(email) {
  const clean = String(email || "").trim().toLowerCase();
  if (!clean) return false;
  return getPlatformAdminEmails().has(clean);
}

function parsePostgrestTarget(path) {
  const base = String(path || "").split("?")[0].replace(/^\/+/, "");
  if (base.startsWith("rpc/")) {
    return { kind: "rpc", name: base.slice(4).split("/")[0] || base };
  }
  return { kind: "table", name: base.split("/")[0] || base };
}

export function classifyLearnDatabaseError({
  status = 0,
  text = "",
  path = "",
  projectRef = "",
  environment = "",
  host = "",
  readOnlyPreview = false,
  networkError = false,
} = {}) {
  const target = parsePostgrestTarget(path);
  const safeDiagnostic = {
    category: "unknown",
    target: target.name || "database",
    targetKind: target.kind,
    ...(environment ? { environment } : {}),
    ...(projectRef ? { projectRef } : {}),
    ...(host ? { host } : {}),
    ...(readOnlyPreview ? { readOnlyPreview: true } : {}),
  };

  if (networkError || status === 0) {
    return {
      statusCode: 503,
      code: "LEARN_DB_UNREACHABLE",
      message: "Could not reach the SchoolFlow Learn database right now. Please check your connection and try again.",
      diagnostic: { ...safeDiagnostic, category: "connection" },
    };
  }

  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  const pgCode = String(parsed?.code || "").trim();
  const parsedMsg = String(parsed?.message || parsed?.error || parsed?.hint || text || "").trim();
  const combined = `${pgCode} ${parsedMsg} ${String(text || "")}`;

  // 1. Domain business exceptions raised by SchoolFlow Learn SQL RPCs
  if (parsedMsg.includes("LEARN_QUOTA_EXCEEDED")) {
    return {
      statusCode: 413,
      code: "LEARN_QUOTA_EXCEEDED",
      message:
        parsedMsg.replace(/^.*LEARN_QUOTA_EXCEEDED:\s*/i, "") ||
        "This upload would exceed your school's SchoolFlow Learn storage quota.",
      diagnostic: { ...safeDiagnostic, category: "quota_exceeded" },
    };
  }
  if (parsedMsg.includes("LEARN_ENTITLEMENT_REQUIRED")) {
    return {
      statusCode: 403,
      code: "LEARN_ENTITLEMENT_REQUIRED",
      message:
        parsedMsg.replace(/^.*LEARN_ENTITLEMENT_REQUIRED:\s*/i, "") ||
        "SchoolFlow Learn is not active for this school.",
      diagnostic: { ...safeDiagnostic, category: "entitlement_required" },
    };
  }
  if (parsedMsg.includes("LEARN_INVALID_FILE")) {
    return {
      statusCode: 400,
      code: "LEARN_INVALID_FILE",
      message:
        parsedMsg.replace(/^.*LEARN_INVALID_FILE:\s*/i, "") ||
        "Uploaded file is not a valid PDF within the 25 MB limit.",
      diagnostic: { ...safeDiagnostic, category: "invalid_file" },
    };
  }
  if (parsedMsg.includes("LEARN_INTENT_EXPIRED")) {
    return {
      statusCode: 409,
      code: "LEARN_INTENT_EXPIRED",
      message:
        parsedMsg.replace(/^.*LEARN_INTENT_EXPIRED:\s*/i, "") ||
        "Upload authorization expired before completion. Please try again.",
      diagnostic: { ...safeDiagnostic, category: "intent_expired" },
    };
  }
  if (parsedMsg.includes("LEARN_INTENT_INVALID")) {
    return {
      statusCode: 409,
      code: "LEARN_INTENT_INVALID",
      message:
        parsedMsg.replace(/^.*LEARN_INTENT_INVALID:\s*/i, "") ||
        "No pending upload authorization found for this file.",
      diagnostic: { ...safeDiagnostic, category: "intent_invalid" },
    };
  }

  // 2. Missing RPC / database function (PGRST202 / 42883) — distinct from missing tables!
  const isMissingRpc =
    target.kind === "rpc" &&
    (pgCode === "PGRST202" ||
      pgCode === "42883" ||
      /could not find the function/i.test(combined) ||
      /function\s+[^\s]+\s+does not exist/i.test(combined));
  if (isMissingRpc) {
    const isReplaceRpc = LEARN_REPLACE_RPCS.has(target.name);
    return {
      statusCode: 503,
      code: "LEARN_MIGRATION_PENDING",
      message: isReplaceRpc
        ? `PDF replacement requires SchoolFlow Learn migration 20261229120000 (function ${target.name} is not installed yet). Core library browsing and reading remain available.`
        : `A required SchoolFlow Learn database function (${target.name}) is missing in this environment. Please apply the SchoolFlow Learn migrations and reload the schema cache.`,
      diagnostic: { ...safeDiagnostic, category: "missing_rpc", pgCode: pgCode || "PGRST202" },
    };
  }

  // 3. Missing core SchoolFlow Learn table (PGRST205 / 42P01)
  const isMissingTable =
    pgCode === "PGRST205" ||
    pgCode === "42P01" ||
    /could not find the table/i.test(combined) ||
    /relation\s+["']?(?:public\.)?[a-z0-9_]+["']?\s+does not exist/i.test(combined);
  if (isMissingTable && LEARN_CORE_TABLES.has(target.name)) {
    if (projectRef === "rkwcfkkckfitcgvstekr" && readOnlyPreview) {
      return {
        statusCode: 503,
        code: "LEARN_SCHEMA_MISSING",
        message: `This deployment${host ? ` (${host})` : ""} is running in Read-Only Production Preview mode (SCHOOLFLOW_READ_ONLY_PREVIEW=true) connected to Production Supabase (${projectRef}), where SchoolFlow Learn is not yet enabled. To open SchoolFlow Learn on Staging, unset SCHOOLFLOW_READ_ONLY_PREVIEW in your Preview environment variables and redeploy.`,
        diagnostic: { ...safeDiagnostic, category: "missing_table", pgCode: pgCode || "PGRST205" },
      };
    }
    const hostSuffix = host ? ` for host ${host}` : "";
    const envHint =
      projectRef === "rkwcfkkckfitcgvstekr"
        ? ` (table ${target.name} is not provisioned on Production Supabase project ${projectRef}${hostSuffix}; open a Staging deployment connected to Staging Supabase jzrxzbejnudzkhbjyxai)`
        : ` (table ${target.name} was not found${projectRef ? ` on project ${projectRef}` : ""}${hostSuffix})`;
    return {
      statusCode: 503,
      code: "LEARN_SCHEMA_MISSING",
      message: `SchoolFlow Learn database tables are not yet provisioned in this environment${envHint}. Please run the SchoolFlow Learn migrations first.`,
      diagnostic: { ...safeDiagnostic, category: "missing_table", pgCode: pgCode || "PGRST205" },
    };
  }

  // 4. Missing column or stale PostgREST schema cache (42703 / PGRST204)
  const isMissingColumn =
    pgCode === "42703" ||
    pgCode === "PGRST204" ||
    /column\s+[^\s]+\s+does not exist/i.test(combined) ||
    /could not find the ['"][^'"]+['"] column/i.test(combined);
  if (isMissingColumn) {
    return {
      statusCode: 503,
      code: "LEARN_SCHEMA_MISMATCH",
      message: `SchoolFlow Learn encountered a database column mismatch on ${target.name}. Please apply pending migrations and reload the Supabase schema cache.`,
      diagnostic: { ...safeDiagnostic, category: "missing_column", pgCode: pgCode || "42703" },
    };
  }

  // 5. Permission / RLS / auth errors (42501 / HTTP 401 / HTTP 403)
  const isPermissionError =
    status === 401 ||
    status === 403 ||
    pgCode === "42501" ||
    /permission denied/i.test(combined) ||
    /row-level security/i.test(combined);
  if (isPermissionError) {
    const isExpiredJwt =
      status === 401 &&
      pgCode !== "42501" &&
      !/permission denied/i.test(combined);
    return {
      statusCode: isExpiredJwt ? 401 : 403,
      code: isExpiredJwt ? "LEARN_AUTH_EXPIRED" : "LEARN_DB_PERMISSION_DENIED",
      message: isExpiredJwt
        ? "Your sign-in session could not be verified by the database. Please sign in again."
        : `Database permissions prevented access to ${target.name}. Verify your workspace role and authenticated database grants.`,
      diagnostic: { ...safeDiagnostic, category: "permission_denied", pgCode: pgCode || String(status) },
    };
  }

  // 6. Non-Learn table missing or unexpected 404 (never falsely blame Learn tables)
  if (status === 404 || isMissingTable) {
    return {
      statusCode: 503,
      code: "LEARN_DB_NOT_FOUND",
      message: `Database resource "${target.name}" could not be found (HTTP ${status}). Verify your environment Supabase configuration and schema cache.`,
      diagnostic: { ...safeDiagnostic, category: "not_found", pgCode: pgCode || "404" },
    };
  }

  // 7. Upstream database 5xx / transient service outage
  if (status >= 500) {
    return {
      statusCode: 503,
      code: "LEARN_DB_UNREACHABLE",
      message: `The SchoolFlow Learn database is temporarily unavailable (HTTP ${status}). Please try again shortly.`,
      diagnostic: { ...safeDiagnostic, category: "upstream_error", pgCode: pgCode || String(status) },
    };
  }

  return {
    statusCode: status >= 400 && status < 500 ? status : 502,
    code: "LEARN_DB_REQUEST_FAILED",
    message: parsedMsg || "Database request failed.",
    diagnostic: { ...safeDiagnostic, category: "request_failed", pgCode: pgCode || String(status) },
  };
}

function cleanText(value, maxLen = 200) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, maxLen);
}

function encodeStorageObjectPath(objectPath) {
  return String(objectPath || "")
    .split("/")
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/");
}

function buildSupabaseRestStore(req) {
  const { url, anonKey, projectRef, environment, host, readOnlyPreview } = getSupabaseServerConfig(req);
  const serviceKey = getMatchingServiceRoleKey(url);
  const userToken = extractBearerToken(req);

  function headers({ useServiceRole = false, prefer = "" } = {}) {
    const key = useServiceRole && serviceKey ? serviceKey : anonKey;
    const authToken = useServiceRole && serviceKey ? serviceKey : userToken;
    const h = {
      apikey: key,
      Authorization: `Bearer ${authToken}`,
      Accept: "application/json",
      "Content-Type": "application/json",
    };
    if (prefer) h.Prefer = prefer;
    return h;
  }

  async function rest(path, { method = "GET", body, useServiceRole = false, prefer = "" } = {}) {
    let res;
    try {
      res = await fetch(`${url}/rest/v1/${path}`, {
        method,
        headers: headers({ useServiceRole, prefer }),
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch {
      const classified = classifyLearnDatabaseError({
        status: 0,
        path,
        projectRef,
        environment,
        host,
        readOnlyPreview,
        networkError: true,
      });
      throw httpError(classified.statusCode, classified.message, classified.code, classified.diagnostic);
    }
    const text = await res.text();
    if (!res.ok) {
      const classified = classifyLearnDatabaseError({
        status: res.status,
        text,
        path,
        projectRef,
        environment,
        host,
        readOnlyPreview,
      });
      throw httpError(classified.statusCode, classified.message, classified.code, classified.diagnostic);
    }
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  return {
    async getSchoolInfo(schoolId) {
      const rows = await rest(
        `schools?id=eq.${encodeURIComponent(schoolId)}&select=id,name&limit=1`,
        { useServiceRole: Boolean(serviceKey) }
      ).catch(() => []);
      return Array.isArray(rows) ? rows[0] || null : null;
    },

    async getEntitlement(schoolId) {
      const rows = await rest(
        `school_learn_entitlements?school_id=eq.${encodeURIComponent(schoolId)}&select=*&limit=1`,
        { useServiceRole: Boolean(serviceKey) }
      );
      return Array.isArray(rows) ? rows[0] || null : null;
    },

    async setEntitlement(schoolId, payload) {
      if (!serviceKey) {
        throw httpError(
          503,
          "Platform entitlement provisioning requires SUPABASE_SERVICE_ROLE_KEY on the server."
        );
      }
      return rest("rpc/schoolflow_set_learn_entitlement", {
        method: "POST",
        useServiceRole: true,
        body: {
          p_school_id: schoolId,
          p_status: payload.status,
          p_starts_at: payload.startsAt || new Date().toISOString(),
          p_expires_at: payload.expiresAt || null,
          p_grace_ends_at: payload.graceEndsAt || null,
          p_storage_quota_bytes: payload.storageQuotaBytes || LEARN_DEFAULT_STORAGE_QUOTA_BYTES,
          p_max_file_size_bytes: payload.maxFileSizeBytes || LEARN_MAX_FILE_SIZE_BYTES,
          p_notes: cleanText(payload.notes || "", 500),
        },
      });
    },

    async updateSettings(schoolId, settings, actorUserId) {
      if (serviceKey) {
        const rows = await rest(
          `school_learn_entitlements?school_id=eq.${encodeURIComponent(schoolId)}`,
          {
            method: "PATCH",
            useServiceRole: true,
            prefer: "return=representation",
            body: {
              ...(typeof settings.allowStudentDownloads === "boolean"
                ? { allow_student_downloads: settings.allowStudentDownloads }
                : {}),
              ...(typeof settings.allowParentAccess === "boolean"
                ? { allow_parent_access: settings.allowParentAccess }
                : {}),
              ...(typeof settings.trustedTeacherPublishing === "boolean"
                ? { trusted_teacher_publishing: settings.trustedTeacherPublishing }
                : {}),
              updated_by: actorUserId,
              updated_at: new Date().toISOString(),
            },
          }
        );
        return Array.isArray(rows) ? rows[0] || null : rows;
      }
      return rest("rpc/schoolflow_update_learn_settings", {
        method: "POST",
        body: {
          p_school_id: schoolId,
          p_allow_student_downloads:
            typeof settings.allowStudentDownloads === "boolean"
              ? settings.allowStudentDownloads
              : null,
          p_allow_parent_access:
            typeof settings.allowParentAccess === "boolean" ? settings.allowParentAccess : null,
          p_trusted_teacher_publishing:
            typeof settings.trustedTeacherPublishing === "boolean"
              ? settings.trustedTeacherPublishing
              : null,
        },
      });
    },

    async getClasses(schoolId) {
      const rows = await rest(
        `classes?school_id=eq.${encodeURIComponent(schoolId)}&select=id,school_id,name,teacher_id,education_level&order=name.asc`,
        { useServiceRole: Boolean(serviceKey) }
      ).catch(async (err) => {
        if (err?.code !== "LEARN_SCHEMA_MISMATCH") throw err;
        // Fallback if education_level column hasn't been added yet
        return rest(
          `classes?school_id=eq.${encodeURIComponent(schoolId)}&select=id,school_id,name,teacher_id&order=name.asc`,
          { useServiceRole: Boolean(serviceKey) }
        );
      });
      return Array.isArray(rows) ? rows : [];
    },

    async getSubjects(schoolId) {
      const rows = await rest(
        `school_subjects?school_id=eq.${encodeURIComponent(schoolId)}&select=id,name,code,active&order=name.asc`,
        { useServiceRole: Boolean(serviceKey) }
      ).catch(async (err) => {
        if (err?.code === "LEARN_SCHEMA_MISMATCH") {
          return rest(
            `school_subjects?school_id=eq.${encodeURIComponent(schoolId)}&select=id,name,code&order=name.asc`,
            { useServiceRole: Boolean(serviceKey) }
          ).catch(() => []);
        }
        return [];
      });
      return Array.isArray(rows)
        ? rows.filter((s) => s.active !== false && s.is_active !== false)
        : [];
    },

    async getTeacherAssignedClassIds(schoolId, userId) {
      const [homeroomClasses, subjectAssignments] = await Promise.all([
        rest(
          `classes?school_id=eq.${encodeURIComponent(schoolId)}&teacher_id=eq.${encodeURIComponent(
            userId
          )}&select=id`,
          { useServiceRole: Boolean(serviceKey) }
        ).catch(() => []),
        rest(
          `class_subject_assignments?school_id=eq.${encodeURIComponent(
            schoolId
          )}&teacher_id=eq.${encodeURIComponent(userId)}&select=class_id`,
          { useServiceRole: Boolean(serviceKey) }
        ).catch(() => []),
      ]);
      const ids = new Set();
      for (const row of Array.isArray(homeroomClasses) ? homeroomClasses : []) {
        if (row?.id) ids.add(row.id);
      }
      for (const row of Array.isArray(subjectAssignments) ? subjectAssignments : []) {
        if (row?.class_id) ids.add(row.class_id);
      }
      return [...ids];
    },

    async getParentLinkedClassIds(schoolId, studentIds = []) {
      if (!Array.isArray(studentIds) || !studentIds.length) return [];
      const inList = studentIds.map((id) => encodeURIComponent(id)).join(",");
      const rows = await rest(
        `students?school_id=eq.${encodeURIComponent(schoolId)}&id=in.(${inList})&active=eq.true&select=id,class_id,full_name`,
        { useServiceRole: Boolean(serviceKey) }
      ).catch(() => []);
      return [...new Set((Array.isArray(rows) ? rows : []).map((r) => r.class_id).filter(Boolean))];
    },

    async listCollections(schoolId) {
      const rows = await rest(
        `learn_collections?school_id=eq.${encodeURIComponent(
          schoolId
        )}&select=*&order=sort_order.asc,title.asc`,
        { useServiceRole: Boolean(serviceKey) }
      );
      return Array.isArray(rows) ? rows : [];
    },

    async seedDefaultCollections(schoolId, actorUserId) {
      if (serviceKey) {
        const rows = await rest("rpc/schoolflow_seed_default_learn_collections", {
          method: "POST",
          useServiceRole: true,
          body: { p_school_id: schoolId },
        }).catch(async () => {
          for (const col of DEFAULT_LEARN_COLLECTIONS) {
            await rest("learn_collections?on_conflict=school_id,slug", {
              method: "POST",
              useServiceRole: true,
              prefer: "resolution=ignore-duplicates",
              body: { ...col, school_id: schoolId, created_by: actorUserId },
            });
          }
          return this.listCollections(schoolId);
        });
        return Array.isArray(rows) ? rows : this.listCollections(schoolId);
      }
      return rest("rpc/schoolflow_seed_default_learn_collections", {
        method: "POST",
        body: { p_school_id: schoolId },
      });
    },

    async saveCollection(schoolId, payload, actorUserId) {
      if (payload.id) {
        const rows = await rest(
          `learn_collections?id=eq.${encodeURIComponent(payload.id)}&school_id=eq.${encodeURIComponent(
            schoolId
          )}`,
          {
            method: "PATCH",
            useServiceRole: Boolean(serviceKey),
            prefer: "return=representation",
            body: {
              title: payload.title,
              description: payload.description,
              collection_type: payload.collection_type,
              icon_key: payload.icon_key,
              sort_order: payload.sort_order,
              is_active: payload.is_active,
              is_coming_soon: payload.is_coming_soon,
              updated_at: new Date().toISOString(),
            },
          }
        );
        return Array.isArray(rows) ? rows[0] || null : rows;
      }
      const rows = await rest("learn_collections", {
        method: "POST",
        useServiceRole: Boolean(serviceKey),
        prefer: "return=representation",
        body: {
          school_id: schoolId,
          slug: payload.slug,
          title: payload.title,
          description: payload.description,
          collection_type: payload.collection_type,
          icon_key: payload.icon_key,
          sort_order: payload.sort_order,
          is_system: false,
          is_active: payload.is_active !== false,
          is_coming_soon: Boolean(payload.is_coming_soon),
          created_by: actorUserId,
        },
      });
      return Array.isArray(rows) ? rows[0] || null : rows;
    },

    async listResources(schoolId) {
      const [resources, classLinks, resourceLinks] = await Promise.all([
        rest(
          `learn_resources?school_id=eq.${encodeURIComponent(
            schoolId
          )}&select=*&order=created_at.desc`,
          { useServiceRole: Boolean(serviceKey) }
        ),
        rest(
          `learn_resource_classes?school_id=eq.${encodeURIComponent(
            schoolId
          )}&select=resource_id,class_id`,
          { useServiceRole: Boolean(serviceKey) }
        ),
        rest(
          `learn_resource_links?school_id=eq.${encodeURIComponent(
            schoolId
          )}&select=id,source_resource_id,target_resource_id,link_type`,
          { useServiceRole: Boolean(serviceKey) }
        ),
      ]);
      return {
        resources: Array.isArray(resources) ? resources : [],
        classLinks: Array.isArray(classLinks) ? classLinks : [],
        resourceLinks: Array.isArray(resourceLinks) ? resourceLinks : [],
      };
    },

    async getResourceById(resourceId) {
      const rows = await rest(
        `learn_resources?id=eq.${encodeURIComponent(resourceId)}&select=*&limit=1`,
        { useServiceRole: Boolean(serviceKey) }
      );
      const resource = Array.isArray(rows) ? rows[0] || null : null;
      if (!resource) return null;
      const [classLinks, resourceLinks] = await Promise.all([
        rest(
          `learn_resource_classes?resource_id=eq.${encodeURIComponent(
            resourceId
          )}&school_id=eq.${encodeURIComponent(resource.school_id)}&select=class_id`,
          { useServiceRole: Boolean(serviceKey) }
        ),
        rest(
          `learn_resource_links?school_id=eq.${encodeURIComponent(
            resource.school_id
          )}&or=(source_resource_id.eq.${encodeURIComponent(
            resourceId
          )},target_resource_id.eq.${encodeURIComponent(
            resourceId
          )})&select=id,source_resource_id,target_resource_id,link_type`,
          { useServiceRole: Boolean(serviceKey) }
        ),
      ]);
      return {
        ...resource,
        class_ids: (Array.isArray(classLinks) ? classLinks : []).map((c) => c.class_id),
        links: Array.isArray(resourceLinks) ? resourceLinks : [],
      };
    },

    async getSchoolUsedStorageBytes(schoolId) {
      const rows = await rest(
        `learn_resources?school_id=eq.${encodeURIComponent(
          schoolId
        )}&approval_status=neq.archived&select=file_size_bytes`,
        { useServiceRole: Boolean(serviceKey) }
      );
      return (Array.isArray(rows) ? rows : []).reduce(
        (sum, row) => sum + Number(row?.file_size_bytes || 0),
        0
      );
    },

    async reserveUploadIntent(params) {
      if (!serviceKey) {
        throw httpError(
          503,
          "Secure PDF upload reservation requires SUPABASE_SERVICE_ROLE_KEY on the server."
        );
      }
      return rest("rpc/schoolflow_reserve_learn_upload_intent", {
        method: "POST",
        useServiceRole: true,
        body: {
          p_school_id: params.schoolId,
          p_resource_id: params.resourceId,
          p_collection_id: params.collectionId,
          p_uploaded_by: params.uploadedBy,
          p_audience_scope: params.audienceScope,
          p_class_ids: Array.isArray(params.classIds) ? params.classIds : [],
          p_storage_path: params.storagePath,
          p_original_filename: params.originalFilename,
          p_file_size_bytes: params.fileSizeBytes,
          p_ttl_seconds: params.ttlSeconds || 900,
        },
      });
    },

    async releaseUploadIntent(schoolId, resourceId, status = "cancelled") {
      if (!serviceKey) return false;
      return rest("rpc/schoolflow_release_learn_upload_intent", {
        method: "POST",
        useServiceRole: true,
        body: {
          p_school_id: schoolId,
          p_resource_id: resourceId,
          p_status: status,
        },
      }).catch(() => false);
    },

    async finalizeUpload(params) {
      if (!serviceKey) {
        throw httpError(
          503,
          "Finalizing a SchoolFlow Learn upload requires SUPABASE_SERVICE_ROLE_KEY on the server."
        );
      }
      const created = await rest("rpc/schoolflow_finalize_learn_upload", {
        method: "POST",
        useServiceRole: true,
        body: {
          p_school_id: params.schoolId,
          p_resource_id: params.resourceId,
          p_uploaded_by: params.uploadedBy,
          p_storage_path: params.storagePath,
          p_actual_file_size_bytes: params.actualFileSizeBytes,
          p_title: params.title,
          p_description: params.description || "",
          p_resource_type: params.resourceType,
          p_document_role: params.documentRole,
          p_education_level: params.educationLevel,
          p_subject_id: params.subjectId || null,
          p_subject_name: params.subjectName || "",
          p_academic_year: params.academicYear || "",
          p_term_label: params.termLabel || "",
          p_exam_type: params.examType || "",
          p_author_or_source: params.authorOrSource || "",
          p_license_type: params.licenseType,
          p_tags: Array.isArray(params.tags) ? params.tags : [],
          p_visible_to_parents: Boolean(params.visibleToParents),
          p_allow_download: Boolean(params.allowDownload),
          p_approval_status: params.approvalStatus,
          p_approved_by: params.approvedBy || null,
          p_approved_at: params.approvedAt || null,
        },
      });
      return {
        ...created,
        class_ids: Array.isArray(params.classIds) ? params.classIds : [],
      };
    },

    async updateResourceReview(schoolId, resourceId, decision, reason) {
      return rest("rpc/schoolflow_review_learn_resource", {
        method: "POST",
        useServiceRole: !userToken && Boolean(serviceKey),
        body: {
          p_resource_id: resourceId,
          p_decision: decision,
          p_reason: cleanText(reason, 500),
        },
      });
    },

    async updateResourceMetadata(schoolId, resourceId, patch, classIds = null) {
      const rows = await rest(
        `learn_resources?id=eq.${encodeURIComponent(resourceId)}&school_id=eq.${encodeURIComponent(
          schoolId
        )}`,
        {
          method: "PATCH",
          useServiceRole: Boolean(serviceKey),
          prefer: "return=representation",
          body: {
            ...patch,
            updated_at: new Date().toISOString(),
          },
        }
      );
      const updated = Array.isArray(rows) ? rows[0] || null : rows;
      if (!updated) return null;

      if (Array.isArray(classIds)) {
        await rest(
          `learn_resource_classes?resource_id=eq.${encodeURIComponent(
            resourceId
          )}&school_id=eq.${encodeURIComponent(schoolId)}`,
          {
            method: "DELETE",
            useServiceRole: Boolean(serviceKey),
          }
        );
        if (classIds.length > 0) {
          await rest("learn_resource_classes", {
            method: "POST",
            useServiceRole: Boolean(serviceKey),
            prefer: "resolution=ignore-duplicates",
            body: classIds.map((cid) => ({
              resource_id: resourceId,
              school_id: schoolId,
              class_id: cid,
            })),
          });
        }
      }

      return {
        ...updated,
        class_ids: Array.isArray(classIds) ? classIds : undefined,
      };
    },

    async reserveReplaceIntent(params) {
      if (!serviceKey) {
        throw httpError(
          503,
          "Secure PDF replacement reservation requires SUPABASE_SERVICE_ROLE_KEY on the server."
        );
      }
      return rest("rpc/schoolflow_reserve_learn_replace_intent", {
        method: "POST",
        useServiceRole: true,
        body: {
          p_school_id: params.schoolId,
          p_target_resource_id: params.targetResourceId,
          p_intent_resource_id: params.intentResourceId,
          p_uploaded_by: params.uploadedBy,
          p_storage_path: params.storagePath,
          p_original_filename: params.originalFilename,
          p_file_size_bytes: params.fileSizeBytes,
          p_ttl_seconds: params.ttlSeconds || 900,
        },
      });
    },

    async finalizeReplace(params) {
      if (!serviceKey) {
        throw httpError(
          503,
          "Finalizing a PDF replacement requires SUPABASE_SERVICE_ROLE_KEY on the server."
        );
      }
      return rest("rpc/schoolflow_finalize_learn_replace", {
        method: "POST",
        useServiceRole: true,
        body: {
          p_school_id: params.schoolId,
          p_target_resource_id: params.targetResourceId,
          p_intent_resource_id: params.intentResourceId,
          p_uploaded_by: params.uploadedBy,
          p_storage_path: params.storagePath,
          p_actual_file_size_bytes: params.actualFileSizeBytes,
          p_next_approval_status: params.nextApprovalStatus || null,
        },
      });
    },

    async deleteResource(schoolId, resourceId) {
      await rest(
        `learn_resources?id=eq.${encodeURIComponent(resourceId)}&school_id=eq.${encodeURIComponent(
          schoolId
        )}`,
        {
          method: "DELETE",
          useServiceRole: Boolean(serviceKey),
        }
      );
      return true;
    },

    async createResourceLink(schoolId, sourceResourceId, targetResourceId, linkType, actorUserId) {
      const rows = await rest("learn_resource_links", {
        method: "POST",
        useServiceRole: Boolean(serviceKey),
        prefer: "return=representation",
        body: {
          school_id: schoolId,
          source_resource_id: sourceResourceId,
          target_resource_id: targetResourceId,
          link_type: linkType,
          created_by: actorUserId,
        },
      });
      return Array.isArray(rows) ? rows[0] || null : rows;
    },

    async deleteResourceLink(schoolId, linkId) {
      await rest(
        `learn_resource_links?id=eq.${encodeURIComponent(linkId)}&school_id=eq.${encodeURIComponent(
          schoolId
        )}`,
        {
          method: "DELETE",
          useServiceRole: Boolean(serviceKey),
        }
      );
      return true;
    },

    async createSignedUploadUrl(bucket, objectPath) {
      const encoded = encodeStorageObjectPath(objectPath);
      const res = await fetch(`${url}/storage/v1/object/upload/sign/${bucket}/${encoded}`, {
        method: "POST",
        headers: headers({ useServiceRole: Boolean(serviceKey) }),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.url) {
        throw httpError(
          res.status >= 400 && res.status < 500 ? res.status : 502,
          data?.message || data?.error || "Could not create a secure upload link for this PDF."
        );
      }
      const relativeOrFull = String(data.url);
      const signedUrl = relativeOrFull.startsWith("http")
        ? relativeOrFull
        : `${url}/storage/v1${relativeOrFull.startsWith("/") ? "" : "/"}${relativeOrFull}`;
      return {
        signedUrl,
        token: data.token || "",
        path: objectPath,
      };
    },

    async verifyUploadedObject(bucket, objectPath) {
      const encoded = encodeStorageObjectPath(objectPath);
      const authHeaders = headers({ useServiceRole: Boolean(serviceKey) });
      let size = 0;
      let mimeType = "";

      const res = await fetch(`${url}/storage/v1/object/info/authenticated/${bucket}/${encoded}`, {
        method: "GET",
        headers: authHeaders,
      });
      if (!res.ok) {
        // Fallback HEAD check on authenticated object endpoint
        const headRes = await fetch(`${url}/storage/v1/object/authenticated/${bucket}/${encoded}`, {
          method: "HEAD",
          headers: authHeaders,
        });
        if (!headRes.ok) return { exists: false };
        size = Number(headRes.headers.get("content-length") || 0);
        mimeType = String(headRes.headers.get("content-type") || "application/pdf")
          .split(";")[0]
          .trim()
          .toLowerCase();
      } else {
        const info = await res.json().catch(() => ({}));
        size = Number(info?.size || info?.metadata?.size || 0);
        mimeType = String(info?.contentType || info?.metadata?.mimetype || "application/pdf")
          .split(";")[0]
          .trim()
          .toLowerCase();
      }

      // Server-side %PDF- magic-byte signature verification (first 5 bytes from private Storage)
      let isValidPdfSignature = false;
      try {
        const rangeHeaders = {
          apikey: authHeaders.apikey,
          Authorization: authHeaders.Authorization,
          Range: "bytes=0-4",
        };
        const byteRes = await fetch(`${url}/storage/v1/object/authenticated/${bucket}/${encoded}`, {
          method: "GET",
          headers: rangeHeaders,
        });
        if (byteRes.ok || byteRes.status === 206) {
          const buf = await byteRes.arrayBuffer();
          const headerBytes = new Uint8Array(buf);
          isValidPdfSignature = hasValidPdfSignature(headerBytes);
        }
      } catch {
        isValidPdfSignature = false;
      }

      return {
        exists: true,
        size,
        mimeType,
        isValidPdfSignature,
      };
    },

    async createSignedReadUrl(bucket, objectPath, { expiresIn = SIGNED_READ_TTL_SECONDS, downloadName = "" } = {}) {
      const encoded = encodeStorageObjectPath(objectPath);
      const res = await fetch(`${url}/storage/v1/object/sign/${bucket}/${encoded}`, {
        method: "POST",
        headers: headers({ useServiceRole: Boolean(serviceKey) }),
        body: JSON.stringify({ expiresIn }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.signedURL) {
        throw httpError(
          res.status >= 400 && res.status < 500 ? res.status : 502,
          data?.message || data?.error || "Could not open this PDF right now."
        );
      }
      const rawUrl = String(data.signedURL);
      let fullUrl = rawUrl.startsWith("http")
        ? rawUrl
        : `${url}/storage/v1${rawUrl.startsWith("/") ? "" : "/"}${rawUrl}`;
      if (downloadName) {
        const sep = fullUrl.includes("?") ? "&" : "?";
        fullUrl = `${fullUrl}${sep}download=${encodeURIComponent(downloadName)}`;
      }
      return fullUrl;
    },

    async deleteStorageObject(bucket, objectPath) {
      const encoded = encodeStorageObjectPath(objectPath);
      await fetch(`${url}/storage/v1/object/${bucket}/${encoded}`, {
        method: "DELETE",
        headers: headers({ useServiceRole: Boolean(serviceKey) }),
      }).catch(() => {});
    },

    async getUserReadingState(schoolId, userMetadata = null) {
      const meta =
        userMetadata && typeof userMetadata === "object"
          ? userMetadata
          : null;
      const syncBag = meta?.[LEARN_SYNC_METADATA_KEY];
      if (syncBag && typeof syncBag === "object" && syncBag[schoolId]) {
        return expandSyncedReadingState(syncBag[schoolId]);
      }
      return {};
    },

    async saveUserReadingState(schoolId, compactState, existingUserMetadata = null) {
      if (!userToken) {
        throw httpError(401, "Valid sign-in token is required to sync reading progress.");
      }
      const existingBag =
        existingUserMetadata &&
        typeof existingUserMetadata === "object" &&
        existingUserMetadata[LEARN_SYNC_METADATA_KEY] &&
        typeof existingUserMetadata[LEARN_SYNC_METADATA_KEY] === "object"
          ? existingUserMetadata[LEARN_SYNC_METADATA_KEY]
          : {};

      // Keep current school + at most 1 other school so JWT user_metadata stays tiny (<= 1,800 bytes)
      const nextBag = { [schoolId]: compactState };
      for (const [otherSchoolId, otherVal] of Object.entries(existingBag)) {
        if (otherSchoolId === schoolId || !UUID_PATTERN.test(otherSchoolId)) continue;
        const candidate = { ...nextBag, [otherSchoolId]: otherVal };
        if (JSON.stringify(candidate).length <= LEARN_SYNC_MAX_BYTES) {
          nextBag[otherSchoolId] = otherVal;
          break;
        }
      }

      const res = await fetch(`${url}/auth/v1/user`, {
        method: "PUT",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${userToken}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          data: {
            [LEARN_SYNC_METADATA_KEY]: nextBag,
          },
        }),
      });
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw httpError(
          res.status >= 400 && res.status < 500 ? res.status : 502,
          text ? "Could not save reading sync state." : "Reading sync service is temporarily unavailable."
        );
      }
      return compactState;
    },
  };
}

export function canUserViewLearnResource(resource, context) {
  if (!resource || !context) return false;
  if (resource.school_id !== context.schoolId) return false;
  const role = String(context.role || "").toLowerCase();
  if (LEADERSHIP_ROLES.has(role)) return true;

  if (role === "teacher") {
    if (resource.uploaded_by === context.userId) return true;
    return resource.approval_status === "approved" && resource.audience_scope !== "admin_only";
  }

  if (role === "student") {
    if (resource.approval_status !== "approved") return false;
    if (resource.audience_scope === "all_students") return true;
    if (resource.audience_scope === "specific_classes") {
      const assigned = Array.isArray(resource.class_ids) ? resource.class_ids : [];
      return Boolean(context.studentClassId && assigned.includes(context.studentClassId));
    }
    return false;
  }

  if (role === "parent") {
    if (!context.allowParentAccess) return false;
    if (resource.approval_status !== "approved") return false;
    if (!resource.visible_to_parents) return false;
    if (resource.audience_scope === "all_students") return true;
    if (resource.audience_scope === "specific_classes") {
      const assigned = Array.isArray(resource.class_ids) ? resource.class_ids : [];
      const linked = Array.isArray(context.parentLinkedClassIds) ? context.parentLinkedClassIds : [];
      return assigned.some((cid) => linked.includes(cid));
    }
    return false;
  }

  return false;
}

export function canUserDownloadLearnResource(resource, context) {
  if (!canUserViewLearnResource(resource, context)) return false;
  const role = String(context.role || "").toLowerCase();
  if (LEADERSHIP_ROLES.has(role) || role === "teacher") return true;
  return Boolean(context.allowStudentDownloads && resource.allow_download);
}

function hydrateResources(rawResources, classLinks, resourceLinks, classMap) {
  const classIdsByResource = new Map();
  for (const link of classLinks || []) {
    if (!link?.resource_id || !link?.class_id) continue;
    const list = classIdsByResource.get(link.resource_id) || [];
    if (!list.includes(link.class_id)) list.push(link.class_id);
    classIdsByResource.set(link.resource_id, list);
  }

  const hydrated = (rawResources || []).map((res) => {
    const classIds = classIdsByResource.get(res.id) || (Array.isArray(res.class_ids) ? res.class_ids : []);
    const classNames = classIds.map((cid) => classMap.get(cid)?.name).filter(Boolean);
    return {
      ...res,
      class_ids: classIds,
      class_names: classNames,
      linked_resources: [],
    };
  });

  const byId = new Map(hydrated.map((r) => [r.id, r]));
  for (const link of resourceLinks || []) {
    const src = byId.get(link.source_resource_id);
    const tgt = byId.get(link.target_resource_id);
    if (src && tgt) {
      src.linked_resources.push({
        link_id: link.id,
        resource_id: tgt.id,
        title: tgt.title,
        document_role: tgt.document_role,
        link_type: link.link_type,
        direction: "outgoing",
      });
      tgt.linked_resources.push({
        link_id: link.id,
        resource_id: src.id,
        title: src.title,
        document_role: src.document_role,
        link_type: link.link_type,
        direction: "incoming",
      });
    }
  }
  return hydrated;
}

function normalizeEntitlementPayload(entitlement, schoolId, { includeStorageTelemetry = true } = {}) {
  const active = isLearnEntitlementActive(entitlement);
  const rawMax = Number(entitlement?.max_file_size_bytes || LEARN_MAX_FILE_SIZE_BYTES);
  const clampedMax = Math.min(
    Number.isFinite(rawMax) && rawMax > 0 ? rawMax : LEARN_MAX_FILE_SIZE_BYTES,
    LEARN_MAX_FILE_SIZE_BYTES
  );
  const trustedTeacher = Boolean(entitlement?.trusted_teacher_publishing);
  return {
    school_id: schoolId,
    status: entitlement?.status || "inactive",
    plan_code: entitlement?.plan_code || "schoolflow_learn_addon",
    starts_at: entitlement?.starts_at || null,
    expires_at: entitlement?.expires_at || null,
    grace_ends_at: entitlement?.grace_ends_at || null,
    ...(includeStorageTelemetry
      ? {
          storage_quota_bytes: Number(entitlement?.storage_quota_bytes || LEARN_DEFAULT_STORAGE_QUOTA_BYTES),
          used_storage_bytes: Number(entitlement?.used_storage_bytes || 0),
        }
      : {}),
    max_file_size_bytes: clampedMax,
    allow_student_downloads: Boolean(entitlement?.allow_student_downloads),
    allow_parent_access: Boolean(entitlement?.allow_parent_access),
    trusted_teacher_publishing: trustedTeacher,
    require_teacher_approval: !trustedTeacher,
    is_active: active,
  };
}

export async function handleLearnRequest(req, res, deps = {}) {
  const authenticate = deps.authenticate || authenticateSupabaseRequest;
  const createStore = deps.createStore || buildSupabaseRestStore;
  const checkPlatformOwner = deps.isPlatformOwner || isPlatformOwnerEmail;
  const rateLimit = deps.enforceRateLimit || enforceRateLimit;

  res.setHeader?.("Cache-Control", "no-store, private");
  res.setHeader?.("Pragma", "no-cache");

  try {
    if (req.method !== "GET" && req.method !== "POST") {
      return sendJson(res, 405, { error: "Method not allowed." });
    }

    const auth = await authenticate(req);
    if (!auth?.userId) {
      throw httpError(401, "Sign in is required to access SchoolFlow Learn.");
    }
    if (!auth?.schoolId) {
      throw httpError(403, "No active school workspace found for this account.");
    }

    const ip = getClientIp(req);
    rateLimit({
      bucket: req.method === "POST" ? "learn-write" : "learn-read",
      key: `${auth.userId}:${ip}`,
      limit: req.method === "POST" ? 60 : 180,
      windowMs: 60_000,
    });

    const store = createStore(req, auth);
    const schoolId = auth.schoolId;
    const role = String(auth.role || "").toLowerCase();
    const isPlatformOwner = checkPlatformOwner(auth.email);

    // Handle POST platform-owner entitlement provisioning BEFORE entitlement lock check
    let parsedBody = null;
    if (req.method === "POST") {
      parsedBody = await readJsonBody(req, 256 * 1024);
      if (parsedBody?.action === "set_entitlement") {
        if (!isPlatformOwner) {
          throw httpError(
            403,
            "Only Mento SchoolFlow platform administrators can change SchoolFlow Learn entitlement status."
          );
        }
        const targetSchoolId = cleanText(parsedBody.schoolId || schoolId, 64);
        if (!UUID_PATTERN.test(targetSchoolId)) {
          throw httpError(400, "Valid schoolId is required.");
        }
        const status = cleanText(parsedBody.status, 32).toLowerCase();
        if (!["inactive", "trial", "active", "past_due", "suspended", "expired"].includes(status)) {
          throw httpError(400, "Invalid entitlement status.");
        }
        const requestedMaxFile = Number(parsedBody.maxFileSizeBytes || LEARN_MAX_FILE_SIZE_BYTES);
        const clampedMaxFile = Math.min(
          Math.max(Number.isFinite(requestedMaxFile) ? requestedMaxFile : LEARN_MAX_FILE_SIZE_BYTES, 1),
          LEARN_MAX_FILE_SIZE_BYTES
        );
        const updated = await store.setEntitlement(targetSchoolId, {
          status,
          startsAt: parsedBody.startsAt || new Date().toISOString(),
          expiresAt: parsedBody.expiresAt || null,
          graceEndsAt: parsedBody.graceEndsAt || null,
          storageQuotaBytes: Number(parsedBody.storageQuotaBytes || LEARN_DEFAULT_STORAGE_QUOTA_BYTES),
          maxFileSizeBytes: clampedMaxFile,
          notes: parsedBody.notes || "",
        });
        return sendJson(res, 200, {
          ok: true,
          entitlement: normalizeEntitlementPayload(updated, targetSchoolId),
        });
      }
    }

    // Explicitly block non-library staff roles (e.g. bursar, finance, security, front_desk, staff)
    // from reading school library metadata, classes, subjects, or resources.
    if (!ALLOWED_LEARN_ROLES.has(role)) {
      throw httpError(
        403,
        "Your account role does not have access to SchoolFlow Learn.",
        "LEARN_ROLE_FORBIDDEN"
      );
    }

    const rawEntitlement = await store.getEntitlement(schoolId);
    const includeStorageTelemetry = STAFF_ROLES.has(role);
    const entitlement = normalizeEntitlementPayload(rawEntitlement, schoolId, {
      includeStorageTelemetry,
    });
    const entitled = entitlement.is_active;

    const reqUrl = new URL(req.url || "/api/learn", "http://localhost");
    const view = cleanText(reqUrl.searchParams.get("view") || "bootstrap", 40).toLowerCase();

    // GET bootstrap or entitlement check returns structured locked payload instead of 403
    if (req.method === "GET" && (view === "entitlement" || view === "bootstrap")) {
      const schoolInfo = await store.getSchoolInfo(schoolId);
      if (!entitled) {
        return sendJson(res, 200, {
          entitled: false,
          entitlement,
          isPlatformOwner,
          role,
          portal: auth.portal,
          schoolId,
          schoolName: schoolInfo?.name || "Your School",
          collections: [],
          resources: [],
          classes: [],
          subjects: [],
          teacherAssignedClassIds: [],
          stats: { totalResources: 0, pendingReview: 0, usedStorageBytes: 0 },
        });
      }

      if (role === "parent" && !entitlement.allow_parent_access) {
        return sendJson(res, 200, {
          entitled: true,
          parentAccessEnabled: false,
          entitlement,
          isPlatformOwner: false,
          role,
          portal: auth.portal,
          schoolId,
          schoolName: schoolInfo?.name || "Your School",
          collections: [],
          resources: [],
          classes: [],
          subjects: [],
          stats: { totalResources: 0, pendingReview: 0, usedStorageBytes: 0 },
        });
      }

      if (view === "entitlement") {
        return sendJson(res, 200, {
          entitled: true,
          parentAccessEnabled: entitlement.allow_parent_access,
          entitlement,
          isPlatformOwner,
          schoolId,
          schoolName: schoolInfo?.name || "Your School",
        });
      }

      let collections = await store.listCollections(schoolId);
      if (!collections.length && LEADERSHIP_ROLES.has(role)) {
        collections = (await store.seedDefaultCollections(schoolId, auth.userId)) || [];
      }
      const visibleCollections = LEADERSHIP_ROLES.has(role)
        ? collections
        : collections.filter((c) => c.is_active !== false);

      const [rawClasses, subjects, teacherAssignedClassIds, parentLinkedClassIds, resourceBundle] =
        await Promise.all([
          store.getClasses(schoolId),
          store.getSubjects(schoolId),
          role === "teacher" ? store.getTeacherAssignedClassIds(schoolId, auth.userId) : Promise.resolve([]),
          role === "parent" ? store.getParentLinkedClassIds(schoolId, auth.studentIds) : Promise.resolve([]),
          store.listResources(schoolId),
        ]);

      const classes = rawClasses.map((c) => ({
        ...c,
        education_level: resolveClassEducationLevel(c),
      }));
      const classMap = new Map(classes.map((c) => [c.id, c]));

      const visibilityContext = {
        schoolId,
        userId: auth.userId,
        role,
        studentClassId: auth.classId || null,
        parentLinkedClassIds,
        allowParentAccess: entitlement.allow_parent_access,
        allowStudentDownloads: entitlement.allow_student_downloads,
      };

      const hydratedAll = hydrateResources(
        resourceBundle.resources,
        resourceBundle.classLinks,
        resourceBundle.resourceLinks,
        classMap
      );
      const visibleResources = hydratedAll
        .filter((r) => canUserViewLearnResource(r, visibilityContext))
        .map((r) => ({
          ...r,
          linked_resources: r.linked_resources.filter((lr) =>
            hydratedAll.some(
              (candidate) => candidate.id === lr.resource_id && canUserViewLearnResource(candidate, visibilityContext)
            )
          ),
          can_download: canUserDownloadLearnResource(r, visibilityContext),
        }));

      const usedStorageBytes = hydratedAll
        .filter((r) => r.approval_status !== "archived")
        .reduce((sum, r) => sum + Number(r.file_size_bytes || 0), 0);

      const studentClass = auth.classId ? classMap.get(auth.classId) || null : null;
      const visibleResourceIds = new Set(visibleResources.map((r) => r.id));
      let syncedReadingState = {};
      try {
        const rawReadingState =
          typeof store.getUserReadingState === "function"
            ? await store.getUserReadingState(schoolId, auth.userMetadata)
            : {};
        if (rawReadingState && typeof rawReadingState === "object") {
          for (const [rid, entry] of Object.entries(rawReadingState)) {
            if (visibleResourceIds.has(rid)) {
              syncedReadingState[rid] = entry;
            }
          }
        }
      } catch {
        syncedReadingState = {};
      }

      return sendJson(res, 200, {
        entitled: true,
        parentAccessEnabled: entitlement.allow_parent_access,
        entitlement,
        isPlatformOwner,
        role,
        portal: auth.portal,
        userId: auth.userId,
        schoolId,
        schoolName: schoolInfo?.name || "Your School",
        studentClassId: auth.classId || null,
        studentClassName: studentClass?.name || "",
        parentLinkedClassIds,
        collections: visibleCollections,
        resources: visibleResources,
        classes,
        subjects,
        teacherAssignedClassIds,
        readingState: syncedReadingState,
        stats: {
          totalResources: visibleResources.filter((r) => r.approval_status === "approved").length,
          pendingReview: LEADERSHIP_ROLES.has(role)
            ? visibleResources.filter((r) => r.approval_status === "pending_review").length
            : visibleResources.filter(
                (r) => r.approval_status === "pending_review" && r.uploaded_by === auth.userId
              ).length,
          ...(includeStorageTelemetry
            ? {
                usedStorageBytes,
                storageQuotaBytes: entitlement.storage_quota_bytes,
              }
            : {}),
        },
      });
    }

    // All other GET and POST operations strictly require active SchoolFlow Learn entitlement
    if (!entitled) {
      throw httpError(
        403,
        "SchoolFlow Learn is not active for this school. Ask your administrator to enable the SchoolFlow Learn add-on.",
        "LEARN_ENTITLEMENT_REQUIRED"
      );
    }

    if (role === "parent" && !entitlement.allow_parent_access) {
      throw httpError(
        403,
        "Parent access to SchoolFlow Learn is currently turned off by this school.",
        "LEARN_PARENT_DISABLED"
      );
    }

    // GET /api/learn?view=resource&id=...
    if (req.method === "GET") {
      if (view === "resource") {
        const resourceId = cleanText(reqUrl.searchParams.get("id"), 64);
        if (!UUID_PATTERN.test(resourceId)) {
          throw httpError(400, "Valid resource ID is required.");
        }
        const resource = await store.getResourceById(resourceId);
        if (!resource || resource.school_id !== schoolId) {
          throw httpError(404, "Resource not found.");
        }
        const parentLinkedClassIds =
          role === "parent" ? await store.getParentLinkedClassIds(schoolId, auth.studentIds) : [];
        const visibilityContext = {
          schoolId,
          userId: auth.userId,
          role,
          studentClassId: auth.classId || null,
          parentLinkedClassIds,
          allowParentAccess: entitlement.allow_parent_access,
          allowStudentDownloads: entitlement.allow_student_downloads,
        };
        if (!canUserViewLearnResource(resource, visibilityContext)) {
          throw httpError(403, "You do not have permission to access this learning resource.");
        }
        return sendJson(res, 200, {
          resource: {
            ...resource,
            can_download: canUserDownloadLearnResource(resource, visibilityContext),
          },
        });
      }
      throw httpError(400, "Unsupported SchoolFlow Learn view.");
    }

    // POST actions
    const action = cleanText(parsedBody?.action, 50).toLowerCase();

    if (action === "seed_collections") {
      if (!LEADERSHIP_ROLES.has(role)) {
        throw httpError(403, "Only school administrators or head teachers can initialize collections.");
      }
      const collections = await store.seedDefaultCollections(schoolId, auth.userId);
      return sendJson(res, 200, { ok: true, collections });
    }

    if (action === "save_collection") {
      if (!LEADERSHIP_ROLES.has(role)) {
        throw httpError(403, "Only school administrators or head teachers can manage collections.");
      }
      const title = cleanText(parsedBody.title, 120);
      if (title.length < 2) {
        throw httpError(400, "Collection title must be at least 2 characters.");
      }
      const collectionType = cleanText(parsedBody.collectionType || "general", 40).toLowerCase();
      if (!VALID_COLLECTION_TYPES.has(collectionType)) {
        throw httpError(400, "Invalid collection type.");
      }
      const id = parsedBody.id ? cleanText(parsedBody.id, 64) : "";
      if (id && !UUID_PATTERN.test(id)) {
        throw httpError(400, "Invalid collection ID.");
      }
      const slug = sanitizeLearnSlug(parsedBody.slug || title);
      const saved = await store.saveCollection(
        schoolId,
        {
          id: id || undefined,
          slug,
          title,
          description: cleanText(parsedBody.description || "", 400),
          collection_type: collectionType,
          icon_key: cleanText(parsedBody.iconKey || "books", 32),
          sort_order: Number.isFinite(Number(parsedBody.sortOrder))
            ? Math.max(1, Math.min(999, Math.round(Number(parsedBody.sortOrder))))
            : 100,
          is_active: parsedBody.isActive !== false,
          is_coming_soon: Boolean(parsedBody.isComingSoon),
        },
        auth.userId
      );
      return sendJson(res, 200, { ok: true, collection: saved });
    }

    if (action === "update_settings") {
      if (role !== "admin") {
        throw httpError(403, "Only school administrators can change SchoolFlow Learn settings.");
      }
      const resolvedTrustedTeacher =
        typeof parsedBody.trustedTeacherPublishing === "boolean"
          ? parsedBody.trustedTeacherPublishing
          : typeof parsedBody.requireTeacherApproval === "boolean"
            ? !parsedBody.requireTeacherApproval
            : undefined;
      const updated = await store.updateSettings(
        schoolId,
        {
          allowStudentDownloads:
            typeof parsedBody.allowStudentDownloads === "boolean"
              ? parsedBody.allowStudentDownloads
              : undefined,
          allowParentAccess:
            typeof parsedBody.allowParentAccess === "boolean"
              ? parsedBody.allowParentAccess
              : undefined,
          trustedTeacherPublishing: resolvedTrustedTeacher,
        },
        auth.userId
      );
      return sendJson(res, 200, {
        ok: true,
        entitlement: normalizeEntitlementPayload(updated, schoolId, {
          includeStorageTelemetry: true,
        }),
      });
    }

    if (action === "upload_intent" || action === "finalize_upload") {
      if (!STAFF_ROLES.has(role)) {
        throw httpError(403, "Only authorized school staff can upload learning resources.");
      }

      const collectionId = cleanText(parsedBody.collectionId, 64);
      if (!UUID_PATTERN.test(collectionId)) {
        throw httpError(400, "Please choose a valid library collection.");
      }
      const collections = await store.listCollections(schoolId);
      const collection = collections.find((c) => c.id === collectionId && c.school_id === schoolId);
      if (!collection) {
        throw httpError(404, "Selected library collection was not found for this school.");
      }
      if (collection.is_coming_soon) {
        throw httpError(400, "This collection is not yet open for uploads.");
      }

      const effectiveMaxBytes = Math.min(entitlement.max_file_size_bytes, LEARN_MAX_FILE_SIZE_BYTES);
      const fileCheck = validatePdfUploadCandidate(
        {
          filename: parsedBody.filename,
          mimeType: parsedBody.mimeType,
          fileSizeBytes: parsedBody.fileSizeBytes,
        },
        { maxBytes: effectiveMaxBytes }
      );
      if (!fileCheck.valid) {
        throw httpError(400, fileCheck.error, "LEARN_INVALID_FILE");
      }

      const audienceScope = cleanText(parsedBody.audienceScope || "specific_classes", 32).toLowerCase();
      if (!VALID_AUDIENCE_SCOPES.has(audienceScope)) {
        throw httpError(400, "Invalid audience scope.");
      }
      const classIds = [...new Set(
        (Array.isArray(parsedBody.classIds) ? parsedBody.classIds : [])
          .map((id) => cleanText(id, 64))
          .filter((id) => UUID_PATTERN.test(id))
      )];

      const schoolClasses = await store.getClasses(schoolId);
      const schoolClassIds = new Set(schoolClasses.map((c) => c.id));
      for (const cid of classIds) {
        if (!schoolClassIds.has(cid)) {
          throw httpError(403, "One or more selected classes do not belong to your school.");
        }
      }

      if (audienceScope === "specific_classes" && !classIds.length) {
        throw httpError(400, "Please select at least one class for this resource.");
      }

      if (role === "teacher") {
        if (!["specific_classes", "teachers_only"].includes(audienceScope)) {
          throw httpError(
            403,
            "Teachers can upload resources for their assigned classes or for teachers only."
          );
        }
        if (audienceScope === "specific_classes") {
          const assignedIds = new Set(await store.getTeacherAssignedClassIds(schoolId, auth.userId));
          const unauthorized = classIds.filter((cid) => !assignedIds.has(cid));
          if (unauthorized.length) {
            throw httpError(
              403,
              "Teachers can only upload resources for classes they are assigned to teach."
            );
          }
        }
      }

      if (action === "upload_intent") {
        const resourceId = crypto.randomUUID();
        const objectPath = `${schoolId}/${collection.slug}/${resourceId}/${fileCheck.sanitizedFilename}`;
        // Atomic server-side quota lock + upload-intent reservation required by Storage RLS
        await store.reserveUploadIntent({
          schoolId,
          resourceId,
          collectionId: collection.id,
          uploadedBy: auth.userId,
          audienceScope,
          classIds: audienceScope === "specific_classes" ? classIds : [],
          storagePath: objectPath,
          originalFilename: fileCheck.sanitizedFilename,
          fileSizeBytes: fileCheck.fileSizeBytes,
          ttlSeconds: 900,
        });

        let signed;
        try {
          signed = await store.createSignedUploadUrl(LEARN_STORAGE_BUCKET, objectPath);
        } catch (err) {
          await store.releaseUploadIntent(schoolId, resourceId, "cancelled");
          throw err;
        }

        return sendJson(res, 200, {
          ok: true,
          resourceId,
          bucket: LEARN_STORAGE_BUCKET,
          storagePath: objectPath,
          signedUploadUrl: signed.signedUrl,
          token: signed.token,
          sanitizedFilename: fileCheck.sanitizedFilename,
        });
      }

      // finalize_upload: confirm metadata + verify object exists, has valid %PDF- bytes, and fits quota atomically
      const resourceId = cleanText(parsedBody.resourceId, 64);
      const storagePath = String(parsedBody.storagePath || "").trim();
      if (!UUID_PATTERN.test(resourceId)) {
        throw httpError(400, "Valid resourceId is required to finalize upload.");
      }
      if (!isValidLearnStoragePathForSchool(storagePath, schoolId)) {
        throw httpError(403, "Invalid storage path for this school.");
      }

      const title = cleanText(parsedBody.title, 180);
      if (title.length < 2) {
        throw httpError(400, "Please enter a clear title (at least 2 characters).");
      }

      const verified = await store.verifyUploadedObject(LEARN_STORAGE_BUCKET, storagePath);
      if (!verified?.exists) {
        await store.releaseUploadIntent(schoolId, resourceId, "cancelled");
        throw httpError(
          400,
          "The PDF upload did not complete in storage. No library record was saved; please try uploading again.",
          "LEARN_UPLOAD_INCOMPLETE"
        );
      }
      if (
        (verified.mimeType && verified.mimeType !== "application/pdf") ||
        verified.isValidPdfSignature === false
      ) {
        await store.deleteStorageObject(LEARN_STORAGE_BUCKET, storagePath);
        await store.releaseUploadIntent(schoolId, resourceId, "cancelled");
        throw httpError(
          400,
          "Uploaded file is not a valid PDF document (invalid PDF signature or MIME type).",
          "LEARN_INVALID_FILE"
        );
      }
      const actualFileSize = Number(verified.size || 0);
      if (!Number.isFinite(actualFileSize) || actualFileSize <= 0 || actualFileSize > effectiveMaxBytes) {
        await store.deleteStorageObject(LEARN_STORAGE_BUCKET, storagePath);
        await store.releaseUploadIntent(schoolId, resourceId, "cancelled");
        throw httpError(
          400,
          "Uploaded PDF exceeds the maximum allowed size of 25 MB.",
          "LEARN_INVALID_FILE"
        );
      }

      const resourceType = cleanText(
        parsedBody.resourceType ||
          (collection.collection_type === "past_questions" ? "past_question" : "pdf_book"),
        40
      ).toLowerCase();
      if (!VALID_RESOURCE_TYPES.has(resourceType)) {
        throw httpError(400, "Invalid resource type.");
      }

      const documentRole = cleanText(
        parsedBody.documentRole ||
          (resourceType === "marking_scheme"
            ? "marking_scheme"
            : resourceType === "solution"
              ? "solution"
              : resourceType === "past_question"
                ? "question_paper"
                : "primary"),
        40
      ).toLowerCase();
      if (!VALID_DOCUMENT_ROLES.has(documentRole)) {
        throw httpError(400, "Invalid document role.");
      }

      const educationLevel = cleanText(parsedBody.educationLevel || "other", 32).toLowerCase();
      const safeLevel = EDUCATION_LEVEL_KEYS.has(educationLevel) ? educationLevel : "other";

      const licenseType = cleanText(parsedBody.licenseType || "school_authored", 40).toLowerCase();
      if (!VALID_LICENSE_TYPES.has(licenseType)) {
        throw httpError(400, "Invalid source/license selection.");
      }

      const subjectId = parsedBody.subjectId && UUID_PATTERN.test(String(parsedBody.subjectId))
        ? String(parsedBody.subjectId)
        : null;
      if (subjectId) {
        const schoolSubjects = await store.getSubjects(schoolId);
        if (!schoolSubjects.some((s) => s.id === subjectId)) {
          throw httpError(403, "Selected subject does not belong to your school.");
        }
      }
      const subjectName = cleanText(parsedBody.subjectName || "", 120);

      // Determine approval status strictly server-side
      const autoApprove =
        LEADERSHIP_ROLES.has(role) || (role === "teacher" && entitlement.trusted_teacher_publishing);
      const approvalStatus = autoApprove ? "approved" : "pending_review";

      // Teachers cannot force allow_download=true if school disables downloads
      const allowDownload =
        LEADERSHIP_ROLES.has(role)
          ? Boolean(parsedBody.allowDownload)
          : Boolean(parsedBody.allowDownload && entitlement.allow_student_downloads);

      const visibleToParents =
        audienceScope === "teachers_only" || audienceScope === "admin_only"
          ? false
          : Boolean(parsedBody.visibleToParents);

      let created;
      try {
        created = await store.finalizeUpload({
          schoolId,
          resourceId,
          uploadedBy: auth.userId,
          storagePath,
          actualFileSizeBytes: actualFileSize,
          title,
          description: cleanText(parsedBody.description || "", 1000),
          resourceType,
          documentRole,
          educationLevel: safeLevel,
          subjectId,
          subjectName,
          academicYear: cleanText(parsedBody.academicYear || "", 32),
          termLabel: cleanText(parsedBody.termLabel || "", 40),
          examType: cleanText(parsedBody.examType || "", 60),
          authorOrSource: cleanText(parsedBody.authorOrSource || "", 160),
          licenseType,
          tags: normalizeLearnTags(parsedBody.tags),
          visibleToParents,
          allowDownload,
          approvalStatus,
          approvedBy: autoApprove ? auth.userId : null,
          approvedAt: autoApprove ? new Date().toISOString() : null,
          classIds: audienceScope === "specific_classes" ? classIds : [],
        });
      } catch (err) {
        await store.deleteStorageObject(LEARN_STORAGE_BUCKET, storagePath);
        throw err;
      }

      // Optional Past Questions companion link (e.g., linking Marking Scheme to Question Paper)
      const linkedResourceId = cleanText(parsedBody.linkedResourceId || "", 64);
      if (linkedResourceId && UUID_PATTERN.test(linkedResourceId) && linkedResourceId !== created.id) {
        const target = await store.getResourceById(linkedResourceId);
        if (target && target.school_id === schoolId) {
          const linkType = VALID_LINK_TYPES.has(parsedBody.linkType)
            ? parsedBody.linkType
            : documentRole === "marking_scheme"
              ? "marking_scheme"
              : documentRole === "solution"
                ? "solution"
                : "companion";
          await store
            .createResourceLink(schoolId, target.id, created.id, linkType, auth.userId)
            .catch(() => {});
        }
      }

      return sendJson(res, 200, {
        ok: true,
        resource: created,
        approvalStatus,
      });
    }

    if (action === "review_resource") {
      if (!LEADERSHIP_ROLES.has(role)) {
        throw httpError(403, "Only school administrators or head teachers can review resources.");
      }
      const resourceId = cleanText(parsedBody.resourceId, 64);
      const decision = cleanText(parsedBody.decision, 32).toLowerCase();
      if (!UUID_PATTERN.test(resourceId)) {
        throw httpError(400, "Valid resourceId is required.");
      }
      if (!VALID_REVIEW_DECISIONS.has(decision)) {
        throw httpError(400, "Invalid review decision.");
      }
      const existing = await store.getResourceById(resourceId);
      if (!existing || existing.school_id !== schoolId) {
        throw httpError(404, "Resource not found in your school.");
      }
      const updated = await store.updateResourceReview(
        schoolId,
        resourceId,
        decision,
        parsedBody.reason || "",
        auth.userId
      );
      return sendJson(res, 200, { ok: true, resource: updated });
    }

    if (action === "update_resource") {
      if (!STAFF_ROLES.has(role)) {
        throw httpError(403, "Only authorized school staff can edit learning resources.");
      }
      const resourceId = cleanText(parsedBody.resourceId, 64);
      if (!UUID_PATTERN.test(resourceId)) {
        throw httpError(400, "Valid resourceId is required.");
      }
      const existing = await store.getResourceById(resourceId);
      if (!existing || existing.school_id !== schoolId) {
        throw httpError(404, "Resource not found in your school.");
      }
      const isOwnEditableTeacher =
        role === "teacher" &&
        existing.uploaded_by === auth.userId &&
        (existing.approval_status === "pending_review" || existing.approval_status === "rejected");
      if (!LEADERSHIP_ROLES.has(role) && !isOwnEditableTeacher) {
        throw httpError(
          403,
          "Only school administrators or head teachers can edit published resources (teachers may only edit their own pending or rejected uploads)."
        );
      }

      const title = cleanText(parsedBody.title ?? existing.title, 180);
      if (title.length < 2) {
        throw httpError(400, "Please enter a clear title (at least 2 characters).");
      }

      let nextCollectionId = existing.collection_id;
      if (parsedBody.collectionId !== undefined) {
        const candidateColId = cleanText(parsedBody.collectionId, 64);
        if (!UUID_PATTERN.test(candidateColId)) {
          throw httpError(400, "Please choose a valid library collection.");
        }
        const collections = await store.listCollections(schoolId);
        const col = collections.find((c) => c.id === candidateColId && c.school_id === schoolId);
        if (!col) {
          throw httpError(404, "Selected library collection was not found for this school.");
        }
        if (col.is_coming_soon) {
          throw httpError(400, "Selected library collection is not yet open.");
        }
        nextCollectionId = col.id;
      }

      const audienceScope = cleanText(
        parsedBody.audienceScope ?? existing.audience_scope,
        32
      ).toLowerCase();
      if (!VALID_AUDIENCE_SCOPES.has(audienceScope)) {
        throw httpError(400, "Invalid audience scope.");
      }

      const rawClassIds =
        parsedBody.classIds !== undefined ? parsedBody.classIds : existing.class_ids || [];
      const classIds = [
        ...new Set(
          (Array.isArray(rawClassIds) ? rawClassIds : [])
            .map((id) => cleanText(id, 64))
            .filter((id) => UUID_PATTERN.test(id))
        ),
      ];

      const schoolClasses = await store.getClasses(schoolId);
      const schoolClassIds = new Set(schoolClasses.map((c) => c.id));
      for (const cid of classIds) {
        if (!schoolClassIds.has(cid)) {
          throw httpError(403, "One or more selected classes do not belong to your school.");
        }
      }
      if (audienceScope === "specific_classes" && !classIds.length) {
        throw httpError(400, "Please select at least one class for this resource.");
      }

      if (role === "teacher") {
        if (!["specific_classes", "teachers_only"].includes(audienceScope)) {
          throw httpError(
            403,
            "Teachers can assign resources only to their assigned classes or teachers only."
          );
        }
        if (audienceScope === "specific_classes") {
          const assignedIds = new Set(await store.getTeacherAssignedClassIds(schoolId, auth.userId));
          const unauthorized = classIds.filter((cid) => !assignedIds.has(cid));
          if (unauthorized.length) {
            throw httpError(
              403,
              "Teachers can only assign resources to classes they are assigned to teach."
            );
          }
        }
      }

      const documentRole = cleanText(
        parsedBody.documentRole ?? existing.document_role,
        40
      ).toLowerCase();
      if (!VALID_DOCUMENT_ROLES.has(documentRole)) {
        throw httpError(400, "Invalid document role.");
      }

      const educationLevel = cleanText(
        parsedBody.educationLevel ?? existing.education_level,
        32
      ).toLowerCase();
      const safeLevel = EDUCATION_LEVEL_KEYS.has(educationLevel) ? educationLevel : "other";

      const licenseType = cleanText(
        parsedBody.licenseType ?? existing.license_type,
        40
      ).toLowerCase();
      if (!VALID_LICENSE_TYPES.has(licenseType)) {
        throw httpError(400, "Invalid source/license selection.");
      }

      let subjectId = existing.subject_id || null;
      if (parsedBody.subjectId !== undefined) {
        subjectId =
          parsedBody.subjectId && UUID_PATTERN.test(String(parsedBody.subjectId))
            ? String(parsedBody.subjectId)
            : null;
        if (subjectId) {
          const schoolSubjects = await store.getSubjects(schoolId);
          if (!schoolSubjects.some((s) => s.id === subjectId)) {
            throw httpError(403, "Selected subject does not belong to your school.");
          }
        }
      }

      const allowDownload = LEADERSHIP_ROLES.has(role)
        ? typeof parsedBody.allowDownload === "boolean"
          ? parsedBody.allowDownload
          : Boolean(existing.allow_download)
        : Boolean(
            (typeof parsedBody.allowDownload === "boolean"
              ? parsedBody.allowDownload
              : existing.allow_download) && entitlement.allow_student_downloads
          );

      const visibleToParents =
        audienceScope === "teachers_only" || audienceScope === "admin_only"
          ? false
          : typeof parsedBody.visibleToParents === "boolean"
            ? parsedBody.visibleToParents
            : Boolean(existing.visible_to_parents);

      const patch = {
        collection_id: nextCollectionId,
        title,
        description: cleanText(parsedBody.description ?? existing.description ?? "", 1000),
        document_role: documentRole,
        education_level: safeLevel,
        subject_id: subjectId,
        subject_name: cleanText(parsedBody.subjectName ?? existing.subject_name ?? "", 120),
        academic_year: cleanText(parsedBody.academicYear ?? existing.academic_year ?? "", 32),
        term_label: cleanText(parsedBody.termLabel ?? existing.term_label ?? "", 40),
        exam_type: cleanText(parsedBody.examType ?? existing.exam_type ?? "", 60),
        author_or_source: cleanText(parsedBody.authorOrSource ?? existing.author_or_source ?? "", 160),
        license_type: licenseType,
        tags:
          parsedBody.tags !== undefined
            ? normalizeLearnTags(parsedBody.tags)
            : Array.isArray(existing.tags)
              ? existing.tags
              : [],
        audience_scope: audienceScope,
        visible_to_parents: visibleToParents,
        allow_download: allowDownload,
        ...(isOwnEditableTeacher && existing.approval_status === "rejected"
          ? { approval_status: "pending_review", rejection_reason: "" }
          : {}),
      };

      const updated = await store.updateResourceMetadata(
        schoolId,
        resourceId,
        patch,
        audienceScope === "specific_classes" ? classIds : []
      );
      if (!updated) {
        throw httpError(404, "Resource not found in your school.");
      }
      return sendJson(res, 200, { ok: true, resource: updated });
    }

    if (action === "replace_intent" || action === "finalize_replace") {
      if (!STAFF_ROLES.has(role)) {
        throw httpError(403, "Only authorized school staff can replace learning resources.");
      }
      const resourceId = cleanText(parsedBody.resourceId, 64);
      if (!UUID_PATTERN.test(resourceId)) {
        throw httpError(400, "Valid resourceId is required.");
      }
      const existing = await store.getResourceById(resourceId);
      if (!existing || existing.school_id !== schoolId) {
        throw httpError(404, "Resource not found in your school.");
      }
      const isOwnEditableTeacher =
        role === "teacher" &&
        existing.uploaded_by === auth.userId &&
        (existing.approval_status === "pending_review" || existing.approval_status === "rejected");
      if (!LEADERSHIP_ROLES.has(role) && !isOwnEditableTeacher) {
        throw httpError(
          403,
          "Only school administrators or head teachers can replace published PDFs (teachers may only replace their own pending or rejected uploads)."
        );
      }

      const effectiveMaxBytes = Math.min(entitlement.max_file_size_bytes, LEARN_MAX_FILE_SIZE_BYTES);
      const fileCheck = validatePdfUploadCandidate(
        {
          filename: parsedBody.filename,
          mimeType: parsedBody.mimeType,
          fileSizeBytes: parsedBody.fileSizeBytes,
        },
        { maxBytes: effectiveMaxBytes }
      );
      if (!fileCheck.valid) {
        throw httpError(400, fileCheck.error, "LEARN_INVALID_FILE");
      }

      if (action === "replace_intent") {
        const collections = await store.listCollections(schoolId);
        const col = collections.find((c) => c.id === existing.collection_id);
        const slug = sanitizeLearnSlug(col?.slug || "library");
        const intentResourceId = crypto.randomUUID();
        const versionPrefix = intentResourceId.slice(0, 8);
        const objectPath = `${schoolId}/${slug}/${existing.id}/v-${versionPrefix}-${fileCheck.sanitizedFilename}`;

        await store.reserveReplaceIntent({
          schoolId,
          targetResourceId: existing.id,
          intentResourceId,
          uploadedBy: auth.userId,
          storagePath: objectPath,
          originalFilename: fileCheck.sanitizedFilename,
          fileSizeBytes: fileCheck.fileSizeBytes,
          ttlSeconds: 900,
        });

        let signed;
        try {
          signed = await store.createSignedUploadUrl(LEARN_STORAGE_BUCKET, objectPath);
        } catch (err) {
          await store.releaseUploadIntent(schoolId, intentResourceId, "cancelled");
          throw err;
        }

        return sendJson(res, 200, {
          ok: true,
          resourceId: existing.id,
          intentResourceId,
          bucket: LEARN_STORAGE_BUCKET,
          storagePath: objectPath,
          signedUploadUrl: signed.signedUrl,
          token: signed.token,
          sanitizedFilename: fileCheck.sanitizedFilename,
        });
      }

      // finalize_replace: verify uploaded PDF bytes & size, swap atomically in DB, delete old file
      const intentResourceId = cleanText(parsedBody.intentResourceId, 64);
      const storagePath = String(parsedBody.storagePath || "").trim();
      if (!UUID_PATTERN.test(intentResourceId)) {
        throw httpError(400, "Valid intentResourceId is required to finalize replacement.");
      }
      if (!isValidLearnStoragePathForSchool(storagePath, schoolId)) {
        throw httpError(403, "Invalid storage path for this school.", "LEARN_INVALID_STORAGE_PATH");
      }

      const verified = await store.verifyUploadedObject(LEARN_STORAGE_BUCKET, storagePath);
      if (!verified?.exists) {
        await store.releaseUploadIntent(schoolId, intentResourceId, "cancelled");
        throw httpError(
          400,
          "The replacement PDF upload did not complete in storage. The original document remains unchanged.",
          "LEARN_UPLOAD_INCOMPLETE"
        );
      }
      if (
        (verified.mimeType && verified.mimeType !== "application/pdf") ||
        verified.isValidPdfSignature === false
      ) {
        await store.deleteStorageObject(LEARN_STORAGE_BUCKET, storagePath);
        await store.releaseUploadIntent(schoolId, intentResourceId, "cancelled");
        throw httpError(
          400,
          "Replacement file is not a valid PDF document (invalid PDF signature or MIME type).",
          "LEARN_INVALID_FILE"
        );
      }
      const actualFileSize = Number(verified.size || 0);
      if (!Number.isFinite(actualFileSize) || actualFileSize <= 0 || actualFileSize > effectiveMaxBytes) {
        await store.deleteStorageObject(LEARN_STORAGE_BUCKET, storagePath);
        await store.releaseUploadIntent(schoolId, intentResourceId, "cancelled");
        throw httpError(
          400,
          "Replacement PDF exceeds the maximum allowed size of 25 MB.",
          "LEARN_INVALID_FILE"
        );
      }

      const nextApprovalStatus =
        isOwnEditableTeacher && existing.approval_status === "rejected"
          ? "pending_review"
          : existing.approval_status;

      let swapped;
      try {
        swapped = await store.finalizeReplace({
          schoolId,
          targetResourceId: existing.id,
          intentResourceId,
          uploadedBy: auth.userId,
          storagePath,
          actualFileSizeBytes: actualFileSize,
          nextApprovalStatus,
        });
      } catch (err) {
        await store.deleteStorageObject(LEARN_STORAGE_BUCKET, storagePath);
        throw err;
      }

      const previousPath = swapped?.previous_storage_path || existing.storage_path || "";
      if (previousPath && previousPath !== storagePath && isValidLearnStoragePathForSchool(previousPath, schoolId)) {
        await store.deleteStorageObject(existing.storage_bucket || LEARN_STORAGE_BUCKET, previousPath);
      }

      return sendJson(res, 200, {
        ok: true,
        resource: swapped?.resource || swapped,
        replaced: true,
      });
    }

    if (action === "delete_resource") {
      if (!LEADERSHIP_ROLES.has(role)) {
        throw httpError(403, "Only school administrators or head teachers can delete resources.");
      }
      const resourceId = cleanText(parsedBody.resourceId, 64);
      if (!UUID_PATTERN.test(resourceId)) {
        throw httpError(400, "Valid resourceId is required.");
      }
      const existing = await store.getResourceById(resourceId);
      if (!existing || existing.school_id !== schoolId) {
        throw httpError(404, "Resource not found in your school.");
      }
      await store.deleteResource(schoolId, resourceId);
      if (existing.storage_path && isValidLearnStoragePathForSchool(existing.storage_path, schoolId)) {
        await store.deleteStorageObject(existing.storage_bucket || LEARN_STORAGE_BUCKET, existing.storage_path);
      }
      return sendJson(res, 200, { ok: true, deletedId: resourceId });
    }

    if (action === "link_resource") {
      if (!LEADERSHIP_ROLES.has(role)) {
        throw httpError(403, "Only school administrators or head teachers can link resources.");
      }
      const sourceResourceId = cleanText(parsedBody.sourceResourceId, 64);
      const targetResourceId = cleanText(parsedBody.targetResourceId, 64);
      const linkType = cleanText(parsedBody.linkType || "companion", 32).toLowerCase();
      if (!UUID_PATTERN.test(sourceResourceId) || !UUID_PATTERN.test(targetResourceId)) {
        throw httpError(400, "Valid source and target resource IDs are required.");
      }
      if (sourceResourceId === targetResourceId) {
        throw httpError(400, "A resource cannot be linked to itself.");
      }
      if (!VALID_LINK_TYPES.has(linkType)) {
        throw httpError(400, "Invalid resource link type.");
      }
      const [src, tgt] = await Promise.all([
        store.getResourceById(sourceResourceId),
        store.getResourceById(targetResourceId),
      ]);
      if (!src || !tgt || src.school_id !== schoolId || tgt.school_id !== schoolId) {
        throw httpError(404, "Both resources must belong to your school.");
      }
      const link = await store.createResourceLink(
        schoolId,
        sourceResourceId,
        targetResourceId,
        linkType,
        auth.userId
      );
      return sendJson(res, 200, { ok: true, link });
    }

    if (action === "unlink_resource") {
      if (!LEADERSHIP_ROLES.has(role)) {
        throw httpError(403, "Only school administrators or head teachers can remove resource links.");
      }
      const linkId = cleanText(parsedBody.linkId, 64);
      if (!UUID_PATTERN.test(linkId)) {
        throw httpError(400, "Valid linkId is required.");
      }
      await store.deleteResourceLink(schoolId, linkId);
      return sendJson(res, 200, { ok: true, deletedLinkId: linkId });
    }

    if (action === "read_url") {
      const resourceId = cleanText(parsedBody.resourceId, 64);
      const wantDownload = Boolean(parsedBody.download);
      if (!UUID_PATTERN.test(resourceId)) {
        throw httpError(400, "Valid resourceId is required.");
      }
      const resource = await store.getResourceById(resourceId);
      if (!resource || resource.school_id !== schoolId) {
        throw httpError(404, "Learning resource not found.");
      }
      const parentLinkedClassIds =
        role === "parent" ? await store.getParentLinkedClassIds(schoolId, auth.studentIds) : [];
      const visibilityContext = {
        schoolId,
        userId: auth.userId,
        role,
        studentClassId: auth.classId || null,
        parentLinkedClassIds,
        allowParentAccess: entitlement.allow_parent_access,
        allowStudentDownloads: entitlement.allow_student_downloads,
      };
      if (!canUserViewLearnResource(resource, visibilityContext)) {
        throw httpError(403, "You do not have permission to open this learning resource.");
      }
      const canDownload = canUserDownloadLearnResource(resource, visibilityContext);
      if (wantDownload && !canDownload) {
        throw httpError(403, "Downloading is disabled for this resource by your school.");
      }
      const bucket = resource.storage_bucket || LEARN_STORAGE_BUCKET;
      if (bucket !== LEARN_STORAGE_BUCKET || !isValidLearnStoragePathForSchool(resource.storage_path, schoolId)) {
        throw httpError(403, "Document storage location failed security validation.");
      }
      const signedUrl = await store.createSignedReadUrl(
        bucket,
        resource.storage_path,
        {
          expiresIn: SIGNED_READ_TTL_SECONDS,
          downloadName: wantDownload ? sanitizeLearnFilename(resource.original_filename || resource.title) : "",
        }
      );
      return sendJson(res, 200, {
        ok: true,
        signedUrl,
        expiresIn: SIGNED_READ_TTL_SECONDS,
        canDownload,
        filename: resource.original_filename || `${sanitizeLearnFilename(resource.title)}`,
        title: resource.title,
      });
    }

    if (action === "sync_reading_state") {
      const incomingState =
        parsedBody?.state && typeof parsedBody.state === "object" ? parsedBody.state : null;
      if (!incomingState) {
        throw httpError(400, "Reading state object is required.");
      }
      const expandedIncoming = expandSyncedReadingState(incomingState);
      const compact = compactReadingStateForSync(expandedIncoming, {
        maxBytes: LEARN_SYNC_MAX_BYTES - 120,
        requireUuidKeys: true,
      });
      if (typeof store.saveUserReadingState === "function") {
        await store.saveUserReadingState(schoolId, compact, auth.userMetadata);
      }
      const serializedBytes = JSON.stringify(compact).length;
      return sendJson(res, 200, {
        ok: true,
        syncedCount: Object.keys(compact.r || {}).length,
        syncedBytes: serializedBytes,
        readingState: expandSyncedReadingState(compact),
      });
    }

    throw httpError(400, "Unsupported SchoolFlow Learn action.");
  } catch (err) {
    const statusCode = Number(err?.statusCode) || 500;
    const isSafeServerStatus = statusCode === 503;
    const payload = {
      error:
        statusCode >= 500 && !isSafeServerStatus
          ? "SchoolFlow Learn request failed. Please try again."
          : err?.message || "SchoolFlow Learn request failed.",
    };
    if (err?.code) payload.code = err.code;
    if (err?.diagnostic && typeof err.diagnostic === "object") {
      payload.diagnostic = err.diagnostic;
    }
    if (err?.retryAfterSec) {
      res.setHeader?.("Retry-After", String(err.retryAfterSec));
    }
    return sendJson(res, statusCode, payload);
  }
}
