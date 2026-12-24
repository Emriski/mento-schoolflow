import { createClient } from "@supabase/supabase-js";
import { schoolFlowSupabaseClientOptions } from "./supabase-preview-guard.js";
import { showToast } from "./toast.js";
import { mountSchoolFlowLearn } from "./learn-library.jsx";

const SUPABASE_URL =
  typeof __SCHOOLFLOW_SUPABASE_URL__ !== "undefined" ? __SCHOOLFLOW_SUPABASE_URL__ : "";
const SUPABASE_ANON_KEY =
  typeof __SCHOOLFLOW_SUPABASE_ANON_KEY__ !== "undefined" ? __SCHOOLFLOW_SUPABASE_ANON_KEY__ : "";
const READ_ONLY_PREVIEW =
  typeof __SCHOOLFLOW_READ_ONLY_PREVIEW__ !== "undefined" && __SCHOOLFLOW_READ_ONLY_PREVIEW__;

const db =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        ...schoolFlowSupabaseClientOptions(SUPABASE_URL),
        auth: { storageKey: "schoolflow-student-auth-token" },
      })
    : null;

const $ = (id) => document.getElementById(id);

let currentUser = null;
let studentMemberships = [];
let activeSchoolId = "";
let unmountLearn = null;

async function getAccessToken() {
  if (!db) return "";
  const {
    data: { session },
  } = await db.auth.getSession();
  return session?.access_token || "";
}

function setBanner(text, type = "") {
  const el = $("studentStatusBanner");
  if (!el) return;
  if (!text) {
    el.classList.add("hidden");
    el.textContent = "";
    return;
  }
  el.textContent = text;
  el.className = `message ${type}`.trim();
  el.classList.remove("hidden");
}

function showWorkspace(signedIn) {
  $("studentAuthView")?.classList.toggle("hidden", signedIn);
  $("studentAppView")?.classList.toggle("hidden", !signedIn);
  $("studentSignOutBtn")?.classList.toggle("hidden", !signedIn);
  $("studentUserBadge")?.classList.toggle("hidden", !signedIn);
  if (!signedIn) {
    $("studentSchoolSwitcher")?.classList.add("hidden");
    if (typeof unmountLearn === "function") {
      unmountLearn();
      unmountLearn = null;
    }
  }
}

function renderSchoolSwitcher() {
  const sel = $("studentSchoolSwitcher");
  if (!sel) return;
  if (studentMemberships.length <= 1) {
    sel.classList.add("hidden");
    sel.innerHTML = "";
    return;
  }
  sel.innerHTML = "";
  for (const m of studentMemberships) {
    const opt = document.createElement("option");
    opt.value = m.school_id;
    opt.textContent = m.school_name || "School Workspace";
    if (m.school_id === activeSchoolId) opt.selected = true;
    sel.appendChild(opt);
  }
  sel.classList.remove("hidden");
}

function mountLearnForActiveSchool() {
  const rootEl = $("studentLearnRoot");
  if (!rootEl) return;
  if (typeof unmountLearn === "function") {
    unmountLearn();
    unmountLearn = null;
  }
  unmountLearn = mountSchoolFlowLearn(rootEl, {
    portalMode: "student",
    getAccessToken,
    getSchoolId: () => activeSchoolId,
    onNotify: (msg, type) => showToast(msg, { type: type || "info" }),
    onBootstrapData: (payload) => {
      if (payload?.schoolName && $("studentSchoolBrandName")) {
        $("studentSchoolBrandName").textContent = payload.schoolName;
      }
      if ($("studentUserClass")) {
        $("studentUserClass").textContent = payload?.studentClassName || "Student";
      }
    },
  });
}

async function loadStudentWorkspace() {
  setBanner("");
  if (!db) {
    showWorkspace(false);
    setBanner("This SchoolFlow environment is not configured for student access.", "error");
    return;
  }
  const {
    data: { session },
  } = await db.auth.getSession();
  currentUser = session?.user || null;
  if (!currentUser) {
    showWorkspace(false);
    return;
  }

  // Load student memberships (supports multi-school student switching)
  let memberships = [];
  try {
    const { data: rows } = await db.rpc("schoolflow_my_school_memberships");
    if (Array.isArray(rows)) {
      memberships = rows.filter((r) => String(r?.role_key || "").toLowerCase() === "student");
    }
  } catch {
    memberships = [];
  }

  // Fallback to student_user_links if memberships RPC is not populated
  if (!memberships.length) {
    const { data: links } = await db
      .from("student_user_links")
      .select("school_id,student_id,status")
      .eq("user_id", currentUser.id)
      .eq("status", "active");
    if (Array.isArray(links) && links.length) {
      memberships = links.map((l) => ({
        school_id: l.school_id,
        school_name: "School Workspace",
        role_key: "student",
      }));
    }
  }

  if (!memberships.length) {
    showWorkspace(false);
    setBanner(
      "This account is not linked to an active student profile yet. Ask your school administrator to activate your student account.",
      "error"
    );
    return;
  }

  studentMemberships = memberships;
  if (!activeSchoolId || !studentMemberships.some((m) => m.school_id === activeSchoolId)) {
    activeSchoolId = studentMemberships[0].school_id;
  }

  const activeMembership = studentMemberships.find((m) => m.school_id === activeSchoolId);
  if ($("studentSchoolBrandName") && activeMembership?.school_name) {
    $("studentSchoolBrandName").textContent = activeMembership.school_name;
  }
  if ($("studentUserName")) {
    $("studentUserName").textContent =
      currentUser.user_metadata?.full_name || currentUser.email || "Student";
  }

  renderSchoolSwitcher();
  showWorkspace(true);
  mountLearnForActiveSchool();
}

$("studentSchoolSwitcher")?.addEventListener("change", async (e) => {
  const nextSchoolId = String(e.target.value || "").trim();
  if (!nextSchoolId || nextSchoolId === activeSchoolId) return;
  try {
    await db.rpc("schoolflow_set_active_school", { p_school_id: nextSchoolId }).catch(() => {});
    activeSchoolId = nextSchoolId;
    const match = studentMemberships.find((m) => m.school_id === activeSchoolId);
    if ($("studentSchoolBrandName") && match?.school_name) {
      $("studentSchoolBrandName").textContent = match.school_name;
    }
    mountLearnForActiveSchool();
    showToast(`Switched to ${match?.school_name || "selected school"}.`, { type: "info" });
  } catch (err) {
    showToast(err?.message || "Could not switch school workspace.", { type: "error" });
  }
});

$("studentLoginForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = String($("studentEmail")?.value || "").trim();
  const password = String($("studentPassword")?.value || "");
  if (!db) {
    setBanner("Student access is not configured in this environment.", "error");
    return;
  }
  if (READ_ONLY_PREVIEW) {
    setBanner("This SchoolFlow Preview is read-only. Use the approved school environment to sign in.", "error");
    return;
  }
  if (!email || !password) return;
  const btn = $("studentSignInBtn");
  if (btn) btn.disabled = true;
  setBanner("Signing in…");
  try {
    const { error } = await db.auth.signInWithPassword({ email, password });
    if (error) throw error;
    setBanner("");
    await loadStudentWorkspace();
  } catch (err) {
    setBanner(err?.message || "Invalid email or password.", "error");
  } finally {
    if (btn) btn.disabled = false;
  }
});

$("studentResetBtn")?.addEventListener("click", async () => {
  if (!db) {
    setBanner("Student access is not configured in this environment.", "error");
    return;
  }
  const email = String($("studentEmail")?.value || "").trim();
  if (!email) {
    setBanner("Enter your student email address above first, then tap Forgot password.", "error");
    return;
  }
  try {
    const { error } = await db.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/student.html`,
    });
    if (error) throw error;
    setBanner("Password reset instructions have been sent to your email address.", "success");
  } catch (err) {
    setBanner(err?.message || "Could not send password reset email.", "error");
  }
});

$("studentSignOutBtn")?.addEventListener("click", async () => {
  if (!db) return;
  await db.auth.signOut();
  activeSchoolId = "";
  studentMemberships = [];
  showWorkspace(false);
  setBanner("You have signed out.", "info");
});

if (db) {
  db.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN") {
      loadStudentWorkspace().catch((err) => setBanner(err?.message || "Could not load library.", "error"));
    } else if (event === "SIGNED_OUT") {
      showWorkspace(false);
    }
  });
}

loadStudentWorkspace().catch((err) =>
  setBanner(err?.message || "Unable to initialize SchoolFlow Learn.", "error")
);
