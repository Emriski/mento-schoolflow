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
    const identifierHash = await hmac("activation|identifier|" + identifier);
    const ipHash = await hmac("activation|ip|" + ip);
    await admin.rpc("student_auth_rate_limit_record", {
      p_flow: "activation", p_identifier_hash: identifierHash, p_ip_hash: ipHash, p_success: success,
    });
  } catch (error) {
    console.error("Could not record student activation attempt", error);
  }
}

async function release(codeId: string, claimToken: string) {
  try {
    await admin.rpc("student_activation_release_code", { p_code_id: codeId, p_claim_token: claimToken });
  } catch (error) {
    console.error("Could not release student activation claim", error);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json(405, { error: "Method not allowed." });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch {
    return json(400, { error: "Enter your school code, admission number, activation code and new password." });
  }

  const schoolCode = String(body.school_code ?? "").trim().toUpperCase();
  const admissionNumber = normalize(String(body.admission_number ?? ""));
  const activationCode = String(body.activation_code ?? "").trim();
  const password = String(body.password ?? "");

  // Resolve the optional signed-in student before validating password requirements.
  // Signed-in students may link another school without re-entering their password.
  let currentUserId: string | null = null;
  const authorization = req.headers.get("Authorization");
  if (authorization) {
    try {
      const userClient = createClient(url, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: authorization } },
      });
      const { data } = await userClient.auth.getUser();
      currentUserId = data?.user?.id ?? null;
    } catch {
      currentUserId = null;
    }
  }

  if (!schoolCode || !admissionNumber || !/^\d{8}$/.test(activationCode) || password.length > 128 || (!currentUserId && password.length < 8)) {
    return json(400, { error: currentUserId
      ? "Enter a valid school code, admission number and 8-digit activation code."
      : "Enter a valid school code, admission number, 8-digit activation code and password of at least 8 characters." });
  }

  const ip = ipOf(req);
  const identifier = schoolCode + "|" + admissionNumber;
  const identifierHash = await hmac("activation|identifier|" + identifier);
  const ipHash = await hmac("activation|ip|" + ip);
  const { data: limit, error: limitError } = await admin.rpc("student_auth_rate_limit_check", {
    p_flow: "activation", p_identifier_hash: identifierHash, p_ip_hash: ipHash,
  });
  if (limitError) return json(503, { error: "Activation is temporarily unavailable. Try again shortly." });
  if (limit?.blocked) return json(429, { error: "Too many attempts. Wait 15 minutes and try again." });

  const claimToken = crypto.randomUUID();
  const tokenHash = await hmac("activation|" + activationCode);
  const { data: claim, error: claimError } = await admin.rpc("student_activation_claim_code", {
    p_school_code: schoolCode,
    p_admission_number: admissionNumber,
    p_token_hash: tokenHash,
    p_claim_token: claimToken,
  });
  if (claimError || !claim?.code_id) {
    await record(identifier, ip, false);
    return json(400, { error: "The activation code is invalid or expired. Ask the school or guardian for a new code." });
  }

  const codeId = String(claim.code_id);
  let currentStudentAccount: { login_alias: string } | null = null;
  if (currentUserId) {
    const { data: account, error: accountError } = await admin.rpc("student_auth_get_account", {
      p_user_id: currentUserId,
    });
    if (accountError) {
      await release(codeId, claimToken);
      await record(identifier, ip, false);
      return json(503, { error: "Student activation is temporarily unavailable. Try again shortly." });
    }
    if (account?.login_alias) {
      currentStudentAccount = { login_alias: account.login_alias };
    } else {
      // A parent or staff member may be helping on the same browser.
      // Their session must not become the student's identity.
      currentUserId = null;
    }
  }

  let userId = "";
  let loginAlias = "";
  let createdAuthUser = false;

  if (currentUserId && currentStudentAccount) {
    if (claim.existing_user_id && claim.existing_user_id !== currentUserId) {
      await release(codeId, claimToken);
      await record(identifier, ip, false);
      return json(409, { error: "This student record is already linked to a different account. Contact the school." });
    }
    userId = currentUserId;
    loginAlias = currentStudentAccount.login_alias;
  } else if (claim.existing_user_id) {
    userId = String(claim.existing_user_id);
    loginAlias = String(claim.existing_login_alias ?? "");
    if (!loginAlias) {
      const { data: account, error: accountError } = await admin.rpc("student_auth_get_account", {
        p_user_id: userId,
      });
      if (accountError || !account?.login_alias) {
        await release(codeId, claimToken);
        await record(identifier, ip, false);
        return json(409, { error: "This student account needs school support before it can be recovered." });
      }
      loginAlias = account.login_alias;
    }

    const { error: resetError } = await admin.auth.admin.updateUserById(userId, { password });
    if (resetError) {
      console.error("Could not reset student password", resetError);
      await release(codeId, claimToken);
      await record(identifier, ip, false);
      return json(500, { error: "Could not recover this student account. Request a new code or contact the school." });
    }
  } else {
    loginAlias = "sf-" + crypto.randomUUID() + "@students.schoolflow.invalid";
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: loginAlias,
      password,
      email_confirm: true,
      user_metadata: { account_type: "student", full_name: claim.student_name },
    });
    if (createError || !created?.user?.id) {
      console.error("Could not create student auth account", createError);
      await release(codeId, claimToken);
      await record(identifier, ip, false);
      return json(500, { error: "Could not activate this student account. Request a new code or contact the school." });
    }
    userId = created.user.id;
    createdAuthUser = true;
  }

  const { data: completed, error: completeError } = await admin.rpc("student_activation_complete", {
    p_code_id: codeId,
    p_claim_token: claimToken,
    p_user_id: userId,
    p_login_alias: loginAlias,
  });

  if (completeError || !completed?.student_id) {
    console.error("Student account linking failed", completeError);
    if (createdAuthUser) {
      try { await admin.auth.admin.deleteUser(userId); } catch (deleteError) {
        console.error("Could not roll back unlinked student auth user", deleteError);
      }
    }
    await release(codeId, claimToken);
    await record(identifier, ip, false);
    return json(409, { error: "The student account could not be linked. Request a new activation code or contact the school." });
  }

  await record(identifier, ip, true);

  if (currentUserId) {
    return json(200, { activated: true, linked_existing_account: true, student: completed });
  }

  const { data: signedIn, error: signInError } = await authClient.auth.signInWithPassword({
    email: loginAlias,
    password,
  });
  if (signInError || !signedIn.session) {
    return json(200, {
      activated: true,
      sign_in_required: true,
      message: "Your account is activated. Sign in using your school code, admission number and password.",
      student: completed,
    });
  }

  const session = signedIn.session;
  return json(200, {
    activated: true,
    linked_existing_account: false,
    session: {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      expires_in: session.expires_in,
      expires_at: session.expires_at,
      token_type: session.token_type,
    },
    student: completed,
  });
});
