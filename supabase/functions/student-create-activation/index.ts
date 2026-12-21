import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

async function hmac(value: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(serviceKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function createCode() {
  const random = new Uint32Array(1);
  crypto.getRandomValues(random);
  return String(random[0] % 100000000).padStart(8, "0");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });

  const authorization = req.headers.get("Authorization");
  if (!authorization) return json(401, { error: "Sign in before requesting an activation code." });

  const userClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser();
  const user = userData?.user;
  if (userError || !user) return json(401, { error: "Your session has expired. Sign in again." });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: "Choose a student and activation method." }); }

  const schoolId = String(body.school_id ?? "");
  const studentId = String(body.student_id ?? "");
  const method = String(body.method ?? "");
  if (!schoolId || !studentId || !["school_managed", "guardian_assisted"].includes(method)) {
    return json(400, { error: "Choose a student and a valid activation method." });
  }

  const rpc = method === "school_managed"
    ? "schoolflow_can_manage_student_activation"
    : "schoolflow_can_guardian_activate_student";
  const args = method === "school_managed"
    ? { p_school_id: schoolId }
    : { p_student_id: studentId, p_school_id: schoolId };
  const { data: allowed, error: permissionError } = await userClient.rpc(rpc, args);
  if (permissionError || allowed !== true) {
    return json(403, { error: "You are not authorised to issue an activation code for this student." });
  }

  const code = createCode();
  const tokenHash = await hmac("activation|" + code);
  const expiresAt = new Date(Date.now() + 23 * 60 * 60 * 1000 + 59 * 60 * 1000).toISOString();
  const { data: issued, error: issueError } = await admin.rpc("student_activation_issue_code", {
    p_school_id: schoolId,
    p_student_id: studentId,
    p_method: method,
    p_guardian_user_id: method === "guardian_assisted" ? user.id : null,
    p_created_by: user.id,
    p_token_hash: tokenHash,
    p_expires_at: expiresAt,
  });

  if (issueError || !issued?.code_id) {
    console.error("Student activation code issuance failed", issueError);
    const message = issueError?.message?.includes("already activated")
      ? "This student already has an active SchoolFlow account."
      : "Could not issue a code. Check that the student is admitted and has an admission number.";
    return json(409, { error: message });
  }

  return json(200, { activation_code: code, expires_at: issued.expires_at, method });
});
