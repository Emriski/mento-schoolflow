const READ_ONLY_RPC_ALLOWLIST = new Set([
  // This SECURITY DEFINER RPC is scoped to the caller's JWT session
  // and checks active school membership before updating that user's context row.
  "schoolflow_set_active_school",
  "schoolflow_my_school_memberships",
  "schoolflow_my_school_id",
  "schoolflow_my_role",
  "schoolflow_my_parent_schools",
  "schoolflow_parent_message_recipients",
  "schoolflow_parent_message_recipients_for_student",
  "schoolflow_staff_message_recipients",
]);

const READ_ONLY_MESSAGE =
  "This SchoolFlow Preview uses live school data in read-only mode. Changes are disabled here.";

export function schoolFlowSupabaseClientOptions(supabaseUrl) {
  const readOnlyPreview =
    typeof __SCHOOLFLOW_READ_ONLY_PREVIEW__ !== "undefined" &&
    __SCHOOLFLOW_READ_ONLY_PREVIEW__;

  if (!readOnlyPreview) return {};

  let supabaseOrigin = "";
  try {
    supabaseOrigin = new URL(supabaseUrl).origin;
  } catch {
    throw new Error("SchoolFlow Preview could not validate its Supabase connection.");
  }

  const guardedFetch = async (input, init = {}) => {
    let requestUrl;
    try {
      const request =
        typeof Request !== "undefined" && input instanceof Request ? input : null;
      const rawUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.href
            : request?.url || String(input);
      requestUrl = new URL(rawUrl, window.location.origin);
    } catch {
      return fetch(input, init);
    }

    if (requestUrl.origin !== supabaseOrigin) return fetch(input, init);

    const request =
      typeof Request !== "undefined" && input instanceof Request ? input : null;
    const method = String(init?.method || request?.method || "GET").toUpperCase();
    const path = requestUrl.pathname;

    if (method === "OPTIONS") return fetch(input, init);

    // Auth must remain available so existing Production users can sign in,
    // refresh their sessions, read their user record, and sign out.
    if (
      (path === "/auth/v1/token" && method === "POST") ||
      (path === "/auth/v1/user" && method === "GET") ||
      (path === "/auth/v1/logout" && method === "POST") ||
      (path === "/auth/v1/settings" && method === "GET")
    ) {
      return fetch(input, init);
    }

    // Table reads, Storage downloads, and read-only Storage list/sign calls are allowed; writes are never sent.
    if (
      (path.startsWith("/rest/v1/") ||
        path.startsWith("/storage/v1/")) &&
      (method === "GET" || method === "HEAD")
    ) {
      return fetch(input, init);
    }
    if (
      method === "POST" &&
      (path.startsWith("/storage/v1/object/sign/") ||
        path.startsWith("/storage/v1/object/list/"))
    ) {
      return fetch(input, init);
    }

    // Only verified, read-only workspace/parent lookup RPCs are allowed.
    if (path.startsWith("/rest/v1/rpc/") && method === "POST") {
      const rpcName = decodeURIComponent(path.slice("/rest/v1/rpc/".length))
        .split("/")[0]
        .toLowerCase();
      if (READ_ONLY_RPC_ALLOWLIST.has(rpcName)) return fetch(input, init);
    }

    return new Response(
      JSON.stringify({ code: "SCHOOLFLOW_PREVIEW_READ_ONLY", message: READ_ONLY_MESSAGE }),
      {
        status: 403,
        statusText: "Forbidden",
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      }
    );
  };

  return { global: { fetch: guardedFetch } };
}
