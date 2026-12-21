import { createClient } from "@supabase/supabase-js";
import { schoolFlowSupabaseClientOptions } from "./supabase-preview-guard.js";

const SUPABASE_URL = typeof __SCHOOLFLOW_SUPABASE_URL__ !== "undefined" ? __SCHOOLFLOW_SUPABASE_URL__ : "";
const SUPABASE_ANON_KEY = typeof __SCHOOLFLOW_SUPABASE_ANON_KEY__ !== "undefined" ? __SCHOOLFLOW_SUPABASE_ANON_KEY__ : "";
const READ_ONLY_PREVIEW = typeof __SCHOOLFLOW_READ_ONLY_PREVIEW__ !== "undefined" && __SCHOOLFLOW_READ_ONLY_PREVIEW__;
const $ = (id) => document.getElementById(id);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const fmtDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleDateString();
};
const fmtTime = (value) => {
  if (!value) return "";
  const [hour, minute] = String(value).split(":");
  const h = Number(hour);
  if (!Number.isFinite(h)) return value;
  return new Date(2000, 0, 1, h, Number(minute || 0)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
};
const dayOrder = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
let db = null;
let studentContexts = [];
let activeContext = null;
let signedInStudent = false;

function showMessage(id, message, type = "info") {
  const el = $(id);
  if (!el) return;
  el.textContent = message || "";
  el.className = "student-message" + (type === "error" ? " error" : type === "success" ? " success" : "");
  el.classList.toggle("hidden", !message);
}

function showAuthView(activate = false) {
  $("studentAuthView")?.classList.remove("hidden");
  $("studentDashboardView")?.classList.add("hidden");
  if (activate) setAuthTab("activate");
  else setAuthTab("login");
}

function setAuthTab(tab) {
  const isActivate = tab === "activate";
  $("studentSignInTab")?.classList.toggle("active", !isActivate);
  $("studentActivateTab")?.classList.toggle("active", isActivate);
  $("studentLoginForm")?.classList.toggle("hidden", isActivate);
  $("studentActivateForm")?.classList.toggle("hidden", !isActivate);
  showMessage("studentAuthMessage", "");
}

function syncActivationFormMode() {
  $("activationPasswordFields")?.classList.toggle("hidden", signedInStudent);
  $("existingStudentAccountNote")?.classList.toggle("hidden", !signedInStudent);
  const password = $("activatePassword");
  const confirm = $("activatePasswordConfirm");
  if (password) password.required = !signedInStudent;
  if (confirm) confirm.required = !signedInStudent;
}

async function getSession() {
  if (!db) return null;
  const { data, error } = await db.auth.getSession();
  if (error) throw error;
  return data?.session || null;
}

async function setActiveSchool(schoolId) {
  if (!schoolId) return;
  const { error } = await db.rpc("schoolflow_set_active_school", { p_school_id: schoolId });
  if (error) throw error;
}

async function fetchContext(link) {
  const [studentRes, schoolRes] = await Promise.all([
    db.from("students")
      .select("id,school_id,full_name,student_code,class_id,photo_url,active,admission_status")
      .eq("id", link.student_id)
      .eq("school_id", link.school_id)
      .maybeSingle(),
    db.from("schools").select("id,name").eq("id", link.school_id).maybeSingle(),
  ]);
  if (studentRes.error) throw studentRes.error;
  if (!studentRes.data) return { link, student: null, school: schoolRes.data || null, className: "Unavailable" };
  const student = studentRes.data;
  const classRes = student.class_id
    ? await db.from("classes").select("id,name").eq("id", student.class_id).eq("school_id", link.school_id).maybeSingle()
    : { data: null, error: null };
  if (classRes.error) throw classRes.error;
  return {
    link,
    student,
    school: schoolRes.data || null,
    className: classRes.data?.name || "Class not assigned",
  };
}

async function loadStudentPortal() {
  const session = await getSession();
  if (!session) {
    signedInStudent = false;
    showAuthView(false);
    syncActivationFormMode();
    return;
  }

  const { data: links, error } = await db.from("student_user_links")
    .select("id,school_id,student_id,user_id,status,activation_method,created_at")
    .eq("user_id", session.user.id)
    .order("created_at", { ascending: true });

  if (error) {
    showAuthView(false);
    showMessage("studentAuthMessage", READ_ONLY_PREVIEW
      ? "Student accounts are not enabled on the production preview yet. Use the staging deployment."
      : "Your student account could not be loaded. Contact your school if this continues.", "error");
    return;
  }

  const activeLinks = (links || []).filter((link) => link.status === "active");
  if (!activeLinks.length) {
    signedInStudent = false;
    showAuthView(true);
    showMessage("studentAuthMessage", "This login does not have an active student record. Sign in with a student account or contact your school.", "error");
    syncActivationFormMode();
    return;
  }

  const contexts = await Promise.all(activeLinks.map((link) => fetchContext(link)));
  studentContexts = contexts.filter((context) => context.student?.active !== false && context.student?.admission_status === "admitted");
  if (!studentContexts.length) {
    signedInStudent = false;
    showAuthView(false);
    $("studentDashboardView")?.classList.remove("hidden");
    $("studentWelcomeName").textContent = "Student access unavailable";
    $("studentSchoolName").textContent = "Your school record is inactive or not yet admitted.";
    $("studentClassName").textContent = "";
    $("studentAdmissionNumber").textContent = "";
    return;
  }

  signedInStudent = true;
  syncActivationFormMode();
  const { data: activeSchoolId } = await db.rpc("schoolflow_my_school_id");
  activeContext = studentContexts.find((context) => context.link.school_id === activeSchoolId) || studentContexts[0];

  if (activeContext.link.school_id !== activeSchoolId) {
    try { await setActiveSchool(activeContext.link.school_id); } catch (error) {
      console.error("Could not set active student school", error);
    }
  }

  $("studentAuthView")?.classList.add("hidden");
  $("studentDashboardView")?.classList.remove("hidden");
  renderSchoolSwitcher();
  await renderStudentDashboard(activeContext);
}

function renderSchoolSwitcher() {
  const select = $("studentSchoolSwitcher");
  if (!select) return;
  select.innerHTML = studentContexts.map((context) =>
    '<option value="' + escapeHtml(context.link.school_id) + '"' +
    (activeContext?.link.school_id === context.link.school_id ? " selected" : "") + ">" +
    escapeHtml(context.school?.name || "School") + "</option>"
  ).join("");
  select.classList.toggle("hidden", studentContexts.length < 2);
}

function renderList(id, html, emptyText) {
  const el = $(id);
  if (!el) return;
  el.innerHTML = html || '<p class="student-muted">' + escapeHtml(emptyText) + "</p>";
}

async function renderStudentDashboard(context) {
  if (!context?.student) return;
  const student = context.student;
  const school = context.school;
  $("studentWelcomeName").textContent = "Welcome, " + (student.full_name || "Student");
  $("studentSchoolName").textContent = school?.name || "School";
  $("studentClassName").textContent = context.className || "Class";
  $("studentAdmissionNumber").textContent = student.student_code || "—";

  const schoolId = context.link.school_id;
  const classId = student.class_id;
  const studentId = student.id;

  const results = await Promise.allSettled([
    db.from("class_timetables").select("id,day_of_week,start_time,end_time,subject,teacher_name,room")
      .eq("school_id", schoolId).eq("class_id", classId).order("day_of_week").order("start_time"),
    db.from("class_homework").select("id,title,subject,instructions,due_date,created_at")
      .eq("school_id", schoolId).eq("class_id", classId).order("due_date", { ascending: true }).limit(8),
    db.from("homework_submissions").select("id,homework_id,status,score,teacher_note,updated_at,submission_text,submitted_at,marked_by")
      .eq("school_id", schoolId).eq("student_id", studentId),
    db.from("student_results").select("id,academic_year,term,subject,total_score,total_max,percentage,grade,remarks,created_at")
      .eq("school_id", schoolId).eq("student_id", studentId).order("created_at", { ascending: false }).limit(8),
    db.from("attendance_records").select("id,status,marked_at,session_id")
      .eq("student_id", studentId).order("marked_at", { ascending: false }).limit(30),
    db.from("school_announcements").select("id,title,body,severity,created_at,expires_at")
      .eq("school_id", schoolId).eq("active", true).in("audience", ["all", "students"])
      .order("created_at", { ascending: false }).limit(6),
    db.from("school_social_links").select("id,platform,url,display_name")
      .eq("school_id", schoolId).eq("is_active", true).order("display_order"),
    db.from("class_subject_assignments").select("subject_id,teacher_name")
      .eq("school_id", schoolId).eq("class_id", classId),
  ]);

  const getData = (index) => results[index].status === "fulfilled" && !results[index].value.error
    ? results[index].value.data || []
    : [];

  const timetable = getData(0);
  const homework = getData(1);
  const submissions = getData(2);
  const studentResults = getData(3);
  const attendance = getData(4);
  const announcements = getData(5);
  const socialLinks = getData(6);
  const subjectAssignments = getData(7);

  const subjectIds = [...new Set(subjectAssignments.map((row) => row.subject_id).filter(Boolean))];
  let subjectNames = [];
  if (subjectIds.length) {
    const { data: subjects } = await db.from("school_subjects").select("id,name").eq("school_id", schoolId).in("id", subjectIds);
    subjectNames = subjects || [];
  }
  $("studentSubjectCount").textContent = String(subjectNames.length || subjectIds.length);
  $("studentHomeworkCount").textContent = String(homework.length);

  const timetableHtml = timetable.map((row) => {
    const day = String(row.day_of_week || "").replace(/_/g, " ");
    return '<div class="student-list-item"><strong>' + escapeHtml(day) + " · " +
      escapeHtml(fmtTime(row.start_time)) + "–" + escapeHtml(fmtTime(row.end_time)) + "</strong><small>" +
      escapeHtml(row.subject || "Lesson") +
      (row.teacher_name ? " · " + escapeHtml(row.teacher_name) : "") +
      (row.room ? " · " + escapeHtml(row.room) : "") + "</small></div>";
  }).join("");
  renderList("studentTimetableList", timetableHtml, "Your class timetable has not been published yet.");

  const submissionMap = new Map(submissions.map((row) => [row.homework_id, row]));
  const homeworkHtml = homework.map((row) => {
    const submission = submissionMap.get(row.id);
    const answer = String(submission?.submission_text || "");
    const locked = Boolean(submission && (submission.score != null || submission.teacher_note || submission.marked_by));
    const state = answer.trim()
      ? "Submitted"
      : submission?.status === "submitted" ? "Marked submitted" : "Not submitted";
    const answerForm = locked
      ? (answer.trim()
          ? "<small>Your answer has been received and marked by your teacher.</small>"
          : "<small>Your teacher has already marked this homework.</small>")
      : '<form class="student-homework-submit" data-homework-submit="' + escapeHtml(row.id) +
        '" data-submission-id="' + escapeHtml(submission?.id || "") + '">' +
        '<label class="student-muted" for="homework-response-' + escapeHtml(row.id) + '">Your written answer</label>' +
        '<textarea id="homework-response-' + escapeHtml(row.id) + '" name="response" maxlength="20000" required rows="4" ' +
        'style="display:block;width:100%;min-height:110px;margin:8px 0;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font:inherit;resize:vertical">' +
        escapeHtml(answer) + '</textarea>' +
        '<button type="submit" style="padding:9px 14px;border:0;border-radius:8px;cursor:pointer">' +
        (answer.trim() ? "Update answer" : "Submit answer") + '</button></form>';
    return '<div class="student-list-item"><strong>' + escapeHtml(row.title) + "</strong><small>" +
      escapeHtml(row.subject || "Subject") + " · Due " + escapeHtml(fmtDate(row.due_date)) +
      (row.instructions ? "<br>" + escapeHtml(row.instructions) : "") +
      "</small><span class='student-pill'>" + escapeHtml(state) + "</span>" +
      (submission?.submitted_at ? "<small>Submitted: " + escapeHtml(fmtDate(submission.submitted_at)) + "</small>" : "") +
      answerForm +
      (submission?.teacher_note ? "<small>Teacher feedback: " + escapeHtml(submission.teacher_note) + "</small>" : "") +
      "</div>";
  }).join("");
  renderList("studentHomeworkList", homeworkHtml, "No homework has been posted for your class.");

  const resultsHtml = studentResults.map((row) =>
    '<div class="student-list-item"><strong>' + escapeHtml(row.subject) + " · " +
    escapeHtml(row.grade || (row.percentage != null ? Number(row.percentage).toFixed(1) + "%" : "Result")) +
    "</strong><small>" + escapeHtml(row.term) + " · " + escapeHtml(row.academic_year) +
    (row.total_score != null ? " · " + escapeHtml(row.total_score) + (row.total_max != null ? "/" + escapeHtml(row.total_max) : "") : "") +
    (row.remarks ? "<br>" + escapeHtml(row.remarks) : "") + "</small></div>"
  ).join("");
  renderList("studentResultsList", resultsHtml, "Your results will appear here when your school publishes them.");

  let sessions = [];
  const sessionIds = [...new Set(attendance.map((row) => row.session_id).filter(Boolean))];
  if (sessionIds.length) {
    const { data } = await db.from("attendance_sessions").select("id,attendance_date").in("id", sessionIds);
    sessions = data || [];
  }
  const sessionMap = new Map(sessions.map((row) => [row.id, row.attendance_date]));
  const presentCount = attendance.filter((row) => ["present", "late"].includes(String(row.status).toLowerCase())).length;
  const attendanceRate = attendance.length ? Math.round((presentCount / attendance.length) * 100) : null;
  $("studentAttendanceRate").textContent = attendanceRate === null ? "—" : attendanceRate + "%";
  const attendanceHtml = attendance.slice(0, 8).map((row) =>
    '<div class="student-list-item"><strong>' + escapeHtml(String(row.status || "Recorded").replace(/_/g, " ")) +
    "</strong><small>" + escapeHtml(fmtDate(sessionMap.get(row.session_id) || row.marked_at)) + "</small></div>"
  ).join("");
  renderList("studentAttendanceList", attendanceHtml, "No attendance records are available yet.");

  const announcementHtml = announcements.map((row) =>
    '<div class="student-list-item"><strong>' + escapeHtml(row.title) + "</strong><small>" +
    escapeHtml(fmtDate(row.created_at)) + " · " + escapeHtml(row.body) + "</small></div>"
  ).join("");
  renderList("studentAnnouncementsList", announcementHtml, "There are no active announcements.");

  const socialHtml = socialLinks.map((row) => {
    let safeUrl = "";
    try {
      const parsed = new URL(row.url);
      if (parsed.protocol === "https:") safeUrl = parsed.href;
    } catch {}
    if (!safeUrl) return "";
    return '<div class="student-list-item"><a class="student-link" href="' + escapeHtml(safeUrl) +
      '" target="_blank" rel="noopener noreferrer">' + escapeHtml(row.display_name || row.platform) + "</a></div>";
  }).join("");
  renderList("studentSocialLinksList", socialHtml, "Your school has not added any public links yet.");

  const dashboardMessage = $("studentDashboardMessage");
  if (dashboardMessage) {
    dashboardMessage.classList.add("hidden");
    dashboardMessage.textContent = "";
  }
}

async function refreshSignedInMode() {
  const session = await getSession();
  signedInStudent = false;
  if (session) {
    const { data, error } = await db.from("student_user_links")
      .select("id").eq("user_id", session.user.id).eq("status", "active").limit(1);
    signedInStudent = !error && Boolean(data?.length);
  }
  syncActivationFormMode();
}

function setBusy(button, busy, label) {
  if (!button) return;
  button.disabled = busy;
  if (busy) {
    button.dataset.originalLabel = button.textContent;
    button.textContent = label || "Please wait…";
  } else if (button.dataset.originalLabel) {
    button.textContent = button.dataset.originalLabel;
  }
}

async function handleLogin(event) {
  event.preventDefault();
  if (READ_ONLY_PREVIEW) return showMessage("studentAuthMessage", "Student sign-in is disabled in this read-only preview. Use the staging deployment.", "error");
  const button = $("studentLoginSubmit");
  setBusy(button, true, "Signing in…");
  showMessage("studentAuthMessage", "");
  try {
    const body = {
      school_code: $("loginSchoolCode").value.trim(),
      admission_number: $("loginAdmissionNumber").value.trim(),
      password: $("loginPassword").value,
    };
    const { data, error } = await db.functions.invoke("student-login", { body });
    if (error || !data?.session) throw new Error(data?.error || error?.message || "Unable to sign in. Check your details.");
    const { error: sessionError } = await db.auth.setSession({
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
    });
    if (sessionError) throw sessionError;
    await setActiveSchool(data.student.school_id);
    await loadStudentPortal();
  } catch (error) {
    showMessage("studentAuthMessage", error?.context?.body?.error || error.message || "Unable to sign in.", "error");
  } finally {
    setBusy(button, false);
  }
}

async function handleActivation(event) {
  event.preventDefault();
  if (READ_ONLY_PREVIEW) return showMessage("studentAuthMessage", "Student activation is disabled in this read-only preview. Use the staging deployment.", "error");
  const button = $("studentActivateSubmit");
  setBusy(button, true, "Checking code…");
  showMessage("studentAuthMessage", "");
  try {
    const session = await getSession();
    const password = signedInStudent ? "" : $("activatePassword").value;
    if (!signedInStudent && password !== $("activatePasswordConfirm").value) {
      throw new Error("The passwords do not match.");
    }
    if (!signedInStudent && password.length < 8) {
      throw new Error("Your password must contain at least 8 characters.");
    }

    const body = {
      school_code: $("activateSchoolCode").value.trim(),
      admission_number: $("activateAdmissionNumber").value.trim(),
      activation_code: $("activateCode").value.trim(),
      password,
    };
    const { data, error } = await db.functions.invoke("student-activate", { body });
    if (error || !data?.activated) throw new Error(data?.error || error?.message || "The activation code could not be used.");

    if (data.session) {
      const { error: sessionError } = await db.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      if (sessionError) throw sessionError;
    }

    if (data.sign_in_required) {
      $("loginSchoolCode").value = body.school_code;
      $("loginAdmissionNumber").value = body.admission_number;
      setAuthTab("login");
      showMessage("studentAuthMessage", data.message || "Your account is ready. Sign in with your new password.", "success");
      return;
    }

    if (data.student?.school_id) await setActiveSchool(data.student.school_id);
    await loadStudentPortal();
    showMessage("studentDashboardMessage", "Student account updated successfully.", "success");
  } catch (error) {
    showMessage("studentAuthMessage", error?.context?.body?.error || error.message || "The activation code could not be used.", "error");
  } finally {
    setBusy(button, false);
  }
}

$("studentHomeworkList")?.addEventListener("submit", async (event) => {
  const form = event.target.closest("form[data-homework-submit]");
  if (!form) return;
  event.preventDefault();

  const textarea = form.querySelector('textarea[name="response"]');
  const answer = String(textarea?.value || "").trim();
  if (!answer) {
    showMessage("studentDashboardMessage", "Write your answer before submitting.", "error");
    return;
  }
  if (answer.length > 20000) {
    showMessage("studentDashboardMessage", "Your answer is too long. Keep it under 20,000 characters.", "error");
    return;
  }

  const schoolId = activeContext?.link?.school_id;
  const studentId = activeContext?.student?.id;
  const homeworkId = form.dataset.homeworkSubmit;
  if (!schoolId || !studentId || !homeworkId) {
    showMessage("studentDashboardMessage", "Your student session could not be verified. Sign in again.", "error");
    return;
  }

  const button = form.querySelector('button[type="submit"]');
  if (button) setBusy(button, true, "Submitting…");
  try {
    const payload = { status: "submitted", submission_text: answer };
    const request = form.dataset.submissionId
      ? db.from("homework_submissions").update(payload)
          .eq("id", form.dataset.submissionId).eq("school_id", schoolId).eq("student_id", studentId)
      : db.from("homework_submissions").insert({
          ...payload,
          school_id: schoolId,
          homework_id: homeworkId,
          student_id: studentId,
        });
    const { error } = await request;
    if (error) throw error;
    await renderStudentDashboard(activeContext);
    showMessage("studentDashboardMessage", "Your written answer has been submitted.", "success");
  } catch (error) {
    showMessage("studentDashboardMessage", error.message || "Your answer could not be submitted. Please try again.", "error");
  } finally {
    if (button) setBusy(button, false);
  }
});

async function boot() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    showMessage("studentAuthMessage", "Student Portal is not connected to Supabase in this deployment.", "error");
    return;
  }
  db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, schoolFlowSupabaseClientOptions(SUPABASE_URL));

  if (READ_ONLY_PREVIEW) {
    $("studentPreviewBanner")?.classList.remove("hidden");
    $("studentLoginSubmit").disabled = true;
    $("studentActivateSubmit").disabled = true;
  }

  $("studentSignInTab")?.addEventListener("click", () => setAuthTab("login"));
  $("studentActivateTab")?.addEventListener("click", async () => {
    await refreshSignedInMode();
    setAuthTab("activate");
  });
  $("studentLoginForm")?.addEventListener("submit", handleLogin);
  $("studentActivateForm")?.addEventListener("submit", handleActivation);

  $("studentLogoutBtn")?.addEventListener("click", async () => {
    await db.auth.signOut();
    studentContexts = [];
    activeContext = null;
    signedInStudent = false;
    showAuthView(false);
    showMessage("studentAuthMessage", "You have signed out.", "success");
  });

  $("studentAddSchoolBtn")?.addEventListener("click", async () => {
    await refreshSignedInMode();
    showAuthView(true);
    if (activeContext?.school?.student_login_code) $("activateSchoolCode").value = "";
  });

  $("studentSchoolSwitcher")?.addEventListener("change", async (event) => {
    const selected = studentContexts.find((context) => context.link.school_id === event.target.value);
    if (!selected) return;
    try {
      await setActiveSchool(selected.link.school_id);
      activeContext = selected;
      renderSchoolSwitcher();
      await renderStudentDashboard(selected);
    } catch (error) {
      showMessage("studentDashboardMessage", error.message || "Could not switch school.", "error");
    }
  });

  const session = await getSession();
  if (session) {
    try {
      await loadStudentPortal();
      await refreshSignedInMode();
    } catch (error) {
      showAuthView(false);
      showMessage("studentAuthMessage", error.message || "Could not load the student portal.", "error");
    }
  } else {
    showAuthView(false);
    await refreshSignedInMode();
  }
}

boot().catch((error) => {
  console.error("Student Portal boot failed", error);
  showMessage("studentAuthMessage", error.message || "Student Portal could not start.", "error");
});
