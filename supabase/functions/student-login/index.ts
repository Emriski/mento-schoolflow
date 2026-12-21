import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const authClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
const normalize = (value: string) => value.trim().toUpperCase().replace(/[\s]+/g, "");
const ipOf = (req: Request) => req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";

async function hmac(value: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(serviceKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function record(identifier: string, ip: string, success: boolean) {
  try {
    const identifierHash = await hmac("login|identifier|" + identifier);
    const ipHash = await hmac("login|ip|" + ip);
    await admin.rpc("student_auth_rate_limit_record", { p_flow: "login", p_identifier_hash: identifierHash, p_ip_hash: ipHash, p_success: success });
  } catch (error) {
    console.error("Could not record student login attempt", error);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json(400, { error: "Enter your school code, admission number and password." }); }

  const schoolCode = String(body.school_code ?? "").trim().toUpperCase();
  const admissionNumber = normalize(String(body.admission_number ?? ""));
  const password = String(body.password ?? "");
  if (!schoolCode || schoolCode.length > 32 || !admissionNumber || admissionNumber.length > 80 || !password || password.length > 128) {
    return json(400, { error: "Enter your school code, admission number and password." });
  }

  const ip = ipOf(req);
  const identifier = schoolCode + "|" + admissionNumber;
  const identifierHash = await hmac("login|identifier|" + identifier);
  const ipHash = await hmac("login|ip|" + ip);
  const { data: limit, error: limitError } = await admin.rpc("student_auth_rate_limit_check", {
    p_flow: "login", p_identifier_hash: identifierHash, p_ip_hash: ipHash,
  });
  if (limitError) return json(503, { error: "Student sign-in is temporarily unavailable. Try again shortly." });
  if (limit?.blocked) return json(429, { error: "Too many attempts. Wait 15 minutes and try again." });

  const { data: account, error: lookupError } = await admin.rpc("student_login_lookup", {
    p_school_code: schoolCode, p_admission_number: admissionNumber,
  });
  if (lookupError || !account?.login_alias) {
    await record(identifier, ip, false);
    return json(401, { error: "Unable to sign in. Check your school code, admission number and password, or contact your school." });
  }

  const { data: signedIn, error: signInError } = await authClient.auth.signInWithPassword({
    email: account.login_alias, password,
  });
  if (signInError || !signedIn.session) {
    await record(identifier, ip, false);
    return json(401, { error: "Unable to sign in. Check your school code, admission number and password, or contact your school." });
  }

  await record(identifier, ip, true);
  const session = signedIn.session;
  return json(200, {
    session: {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: session.expires_in,
      expires_at: session.expires_at,
      token_type: session.token_type,
    },
    student: {
      student_id: account.student_id,
      school_id: account.school_id,
      school_name: account.school_name,
      student_name: account.student_name,
      admission_number: account.student_code,
      class_id: account.class_id,
    },
  });
});
