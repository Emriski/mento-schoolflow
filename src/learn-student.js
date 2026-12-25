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
const requestedPortal = new URLSearchParams(window.location.search).get("portal");
const portalMode = ["staff", "parent"].includes(String(requestedPortal || "").toLowerCase())
  ? String(requestedPortal).toLowerCase()
  : "student";
const portalStorageKey =
  portalMode === "student"
    ? "schoolflow-student-auth-token"
    : portalMode === "parent"
      ? "schoolflow-parent-auth-token"
      : "";

const db =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        ...schoolFlowSupabaseClientOptions(SUPABASE_URL),
        ...(portalStorageKey ? { auth: { storageKey: portalStorageKey } } : {}),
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
  if (portalMode !== "student") {
    $("studentLoginForm")?.classList.add("hidden");
    $("studentResetBtn")?.classList.add("hidden");
    const kicker = document.querySelector(".sf-learn-kicker");
    const heading = document.querySelector("#studentAuthView h1");
    const brandLabel = document.querySelector(".sf-student-brand small");
    if (kicker) kicker.textContent = portalMode === "staff" ? "Staff Portal" : "Parent Portal";
    if (heading) heading.textContent = "Continue to SchoolFlow Learn";
    if (brandLabel) brandLabel.textContent = portalMode === "staff" ? "Staff Portal" : "Parent Portal";
    const message = $("studentAuthMessage");
    if (message) {
      message.classList.remove("hidden");
      message.textContent =
        portalMode === "staff"
          ? "Open SchoolFlow Learn from your signed-in staff workspace. If you are not signed in, return to the Staff Portal first."
          : "Open SchoolFlow Learn from your signed-in parent workspace. If you are not signed in, return to the Parent Portal first.";
    }
    const links = document.querySelector(".sf-student-portal-links");
    if (links) links.innerHTML = portalMode === "staff"
      ? '<a href="/portal.html">Return to Staff Portal</a>'
      : '<a href="/parent.html">Return to Parent Portal</a>';
  }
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
    portalMode,
    getAccessToken,
    getSchoolId: () => activeSchoolId,
    db,
    currentUserName: currentUser?.user_metadata?.full_name || currentUser?.email || "",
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

async function loadNonStudentWorkspace() {
  setBanner("");
  if (!db) {
    showWorkspace(false);
    setBanner("This SchoolFlow environment is not configured for portal access.", "error");
    return;
  }
  const { data: { session } } = await db.auth.getSession();
  currentUser = session?.user || null;
  if (!currentUser) {
    showWorkspace(false);
    return;
  }

  let memberships = [];
  if (portalMode === "staff") {
    const { data: rows } = await db.rpc("schoolflow_my_school_memberships").catch(() => ({ data: [] }));
    memberships = Array.isArray(rows)
      ? rows.filter((row) => ["admin", "head_teacher", "teacher"].includes(String(row?.role_key || "").toLowerCase()))
      : [];
    if (!memberships.length) {
      const { data: profile } = await db
        .from("profiles")
        .select("school_id,role,full_name")
        .eq("id", currentUser.id)
        .maybeSingle();
      if (profile?.school_id && ["admin", "head_teacher", "teacher"].includes(String(profile.role || "").toLowerCase())) {
        memberships = [{ school_id: profile.school_id, school_name: "School Workspace", role_key: profile.role }];
      }
    }
  } else {
    const { data: links } = await db
      .from("student_guardians")
      .select("school_id,student_id")
      .eq("guardian_user_id", currentUser.id);
    const uniqueSchoolIds = [...new Set((Array.isArray(links) ? links : []).map((row) => row.school_id).filter(Boolean))];
    memberships = uniqueSchoolIds.map((school_id) => ({
      school_id,
      school_name: "School Workspace",
      role_key: "parent",
    }));
  }

  if (!memberships.length) {
    showWorkspace(false);
    setBanner(
      portalMode === "staff"
        ? "This account is not linked to an active SchoolFlow staff workspace."
        : "This account is not linked to a parent account in a SchoolFlow school.",
      "error"
    );
    return;
  }

  studentMemberships = memberships;
  try {
    const { data: activeId } = await db.rpc("schoolflow_my_school_id");
    if (activeId && studentMemberships.some((m) => m.school_id === activeId)) activeSchoolId = activeId;
  } catch {
    // Use the first verified workspace if no active-school helper is available.
  }
  if (!activeSchoolId || !studentMemberships.some((m) => m.school_id === activeSchoolId)) {
    activeSchoolId = studentMemberships[0].school_id;
  }

  if ($("studentSchoolBrandName")) {
    $("studentSchoolBrandName").textContent = "SchoolFlow Learn";
  }
  if ($("studentUserName")) {
    $("studentUserName").textContent =
      currentUser.user_metadata?.full_name || currentUser.email || (portalMode === "staff" ? "Staff" : "Parent");
  }
  if ($("studentUserClass")) {
    $("studentUserClass").textContent = portalMode === "staff" ? "Staff Library" : "Parent Reading Library";
  }
  renderSchoolSwitcher();
  showWorkspace(true);
  mountLearnForActiveSchool();
}

async function loadStudentWorkspace() {
  if (portalMode !== "student") {
    await loadNonStudentWorkspace();
    return;
  }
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
    if (portalMode !== "parent") {
      await db.rpc("schoolflow_set_active_school", { p_school_id: nextSchoolId }).catch(() => {});
    }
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

let studentLoginMode = "admission";

function setStudentLoginMode(mode) {
  studentLoginMode = mode === "email" ? "email" : "admission";
  const useEmail = studentLoginMode === "email";
  $("studentEmailFields")?.classList.toggle("hidden", !useEmail);
  $("studentAdmissionFields")?.classList.toggle("hidden", useEmail);
  if ($("studentEmail")) $("studentEmail").required = useEmail;
  if ($("studentSchoolCode")) $("studentSchoolCode").required = !useEmail;
  if ($("studentAdmissionNumber")) $("studentAdmissionNumber").required = !useEmail;
  $("studentLoginEmailMode")?.classList.toggle("sf-learn-btn-primary", useEmail);
  $("studentLoginEmailMode")?.classList.toggle("sf-learn-btn-secondary", !useEmail);
  $("studentLoginAdmissionMode")?.classList.toggle("sf-learn-btn-primary", !useEmail);
  $("studentLoginAdmissionMode")?.classList.toggle("sf-learn-btn-secondary", useEmail);
  $("studentLoginEmailMode")?.setAttribute("aria-pressed", String(useEmail));
  $("studentLoginAdmissionMode")?.setAttribute("aria-pressed", String(!useEmail));
  $("studentResetBtn")?.classList.toggle("hidden", !useEmail);
  $("studentAdmissionResetHelp")?.classList.toggle("hidden", useEmail);
}

$("studentLoginAdmissionMode")?.addEventListener("click", () => setStudentLoginMode("admission"));
$("studentLoginEmailMode")?.addEventListener("click", () => setStudentLoginMode("email"));
setStudentLoginMode("admission");

$("studentLoginForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = String($("studentEmail")?.value || "").trim();
  const schoolCode = String($("studentSchoolCode")?.value || "").trim();
  const admissionNumber = String($("studentAdmissionNumber")?.value || "").trim();
  const password = String($("studentPassword")?.value || "");
  if (!db) {
    setBanner("Student access is not configured in this environment.", "error");
    return;
  }
  if (READ_ONLY_PREVIEW) {
    setBanner("This SchoolFlow Preview is read-only. Use the approved school environment to sign in.", "error");
    return;
  }
  if (!password || (studentLoginMode === "email" ? !email : !schoolCode || !admissionNumber)) return;
  const btn = $("studentSignInBtn");
  if (btn) btn.disabled = true;
  setBanner("Signing in…");
  try {
    if (studentLoginMode === "admission") {
      const { data, error } = await db.functions.invoke("student-login", {
        body: {
          school_code: schoolCode,
          admission_number: admissionNumber,
          password,
        },
      });
      if (error || !data?.session) {
        throw new Error(data?.error || error?.message || "Unable to sign in. Check your school code, admission number, and password.");
      }
      const { error: sessionError } = await db.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      if (sessionError) throw sessionError;
      activeSchoolId = data.student?.school_id || "";
    } else {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
    setBanner("");
    await loadStudentWorkspace();
  } catch (err) {
    setBanner(err?.message || "Invalid student sign-in details.", "error");
  } finally {
    if (btn) btn.disabled = false;
  }
});

$("studentResetBtn")?.addEventListener("click", async () => {
  if (studentLoginMode !== "email") {
    setBanner("For school-code and admission-number accounts, contact your school administrator to reset your student password.", "info");
    return;
  }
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
