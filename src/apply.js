import { registerSchoolFlowServiceWorker } from "./pwa-helper.js";
import { showToast } from "./toast.js";
import { mountGeminiAssistant, fetchFeatureFlags } from "./ai-helpers.js";
import { applySchoolBrandLogo } from "./school-media.js";
import { initPhotoShowcases } from "./photo-showcase.js";
import { initThemeToggle } from "./theme-toggle.js";

registerSchoolFlowServiceWorker();
initThemeToggle();
initPhotoShowcases();

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(window.location.search);
const schoolId = (params.get("school") || "").trim();
let loadedSchoolName = "";
let loadedClasses = [];
let submittedReference = "";

function showError(text) {
  $("applyLoading")?.classList.add("hidden");
  $("applyFormPanel")?.classList.add("hidden");
  $("applyErrorPanel")?.classList.remove("hidden");
  if ($("applyErrorText")) $("applyErrorText").textContent = text;
}

function showMsg(text, type = "") {
  const el = $("applyMessage");
  if (el) {
    if (!text) {
      el.classList.add("hidden");
      el.textContent = "";
    } else {
      el.textContent = text;
      el.className = "message" + (type ? " " + type : "");
      el.classList.remove("hidden");
    }
  }
  if (text && (type === "success" || type === "error" || type === "warning")) {
    showToast(text, { type, title: type === "error" ? "Application error" : "Admissions" });
  }
}

async function init() {
  if (!schoolId) {
    showError("No school was specified in this link. Please open the admission link shared by your school.");
    return;
  }
  try {
    const res = await fetch(`/api/admissions/public-school?school=${encodeURIComponent(schoolId)}`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError(json.error || "This admission link could not be loaded.");
      return;
    }
    const schoolName = json.school?.name || "School";
    const classes = Array.isArray(json.classes) ? json.classes : [];
    loadedSchoolName = schoolName;
    loadedClasses = classes.map((c) => c.name);
    document.title = `${schoolName} · Online Admission · SchoolFlow`;
    if ($("applyHeaderSchool")) $("applyHeaderSchool").textContent = schoolName;
    if ($("applySchoolTitle")) $("applySchoolTitle").textContent = `Apply to ${schoolName}`;
    applySchoolBrandLogo({
      logoDataUrl: json.school?.logoDataUrl || "",
      schoolName,
      defaultName: "SchoolFlow",
    });
    const sel = $("pubClass");
    if (sel) {
      sel.innerHTML =
        '<option value="">Choose a class</option>' +
        classes
          .map((c) => {
            const opt = document.createElement("option");
            opt.value = c.id;
            opt.textContent = c.name;
            return opt.outerHTML;
          })
          .join("");
    }
    if (!classes.length) {
      showError(`${schoolName} has not published classes for online admission yet. Please contact the school office directly.`);
      return;
    }
    $("applyLoading")?.classList.add("hidden");
    $("applyFormPanel")?.classList.remove("hidden");
    admissionsAssistant.refreshPrompts();
  } catch {
    showError("Could not connect to the admission service. Please check your internet connection and try again.");
  }
}

$("publicApplyForm")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  showMsg("");
  const btn = $("pubSubmitBtn");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Submitting application…";
  }
  try {
    const payload = {
      schoolId,
      classId: $("pubClass")?.value || "",
      fullName: ($("pubFullName")?.value || "").trim(),
      dateOfBirth: ($("pubDob")?.value || "").trim(),
      guardianName: ($("pubGuardianName")?.value || "").trim(),
      guardianPhone: ($("pubGuardianPhone")?.value || "").trim(),
      guardianEmail: ($("pubGuardianEmail")?.value || "").trim(),
      website: ($("pubWebsite")?.value || "").trim(),
    };
    const res = await fetch("/api/admissions/public-apply", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json.error || "Could not submit your application. Please review your details.");
    }
    $("applyFormPanel")?.classList.add("hidden");
    $("applySuccessPanel")?.classList.remove("hidden");
    submittedReference = json.reference || "Submitted";
    if ($("applySuccessRef")) $("applySuccessRef").textContent = submittedReference;
    if ($("applySuccessSummary")) {
      $("applySuccessSummary").textContent = `${json.studentName || payload.fullName} has been submitted to ${json.schoolName || "the school"} (${json.className || "selected class"}) for admissions review.`;
    }
    admissionsAssistant.refreshPrompts();
    showToast(`Application submitted! Reference: ${json.reference || "Confirmed"}.`, {
      type: "success",
      title: "Application received",
    });
    $("publicApplyForm").reset();
  } catch (err) {
    showMsg(err.message || "Could not submit application.", "error");
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = "Submit Admission Application";
    }
  }
});

$("applyAnotherBtn")?.addEventListener("click", () => {
  submittedReference = "";
  $("applySuccessPanel")?.classList.add("hidden");
  $("applyFormPanel")?.classList.remove("hidden");
  showMsg("");
  admissionsAssistant.refreshPrompts();
});

const admissionsAssistant = mountGeminiAssistant({
  portal: "apply",
  title: "Admissions Guide",
  subtitle: "Step-by-step help with your student admission application.",
  allowSearch: false,
  showFloatingButton: true,
  floatingLabel: "Admissions Help",
  storageKey: `apply-${schoolId || "public"}`,
  getContextLabel: () =>
    loadedSchoolName
      ? `Context: Admissions · ${loadedSchoolName}`
      : "Context: Online Student Admissions",
  getWelcomeCopy: () =>
    "Need help choosing the right class, checking required details, or understanding what happens after you submit? Ask below — I remember our conversation across steps.",
  getContext: () => {
    const classSel = $("pubClass");
    const selectedClassName =
      classSel && classSel.selectedIndex > 0
        ? classSel.options[classSel.selectedIndex]?.text || ""
        : "";
    return {
      page: "public_admissions",
      schoolName: loadedSchoolName || "School",
      availableClasses: loadedClasses,
      selectedClass: selectedClassName,
      hasSubmittedApplication: Boolean(submittedReference),
      applicationReference: submittedReference,
    };
  },
  getQuickPrompts: () => [
    {
      label: "Walk me through applying",
      prompt: "Walk me step by step through filling out this online admission application.",
    },
    {
      label: "What happens next?",
      prompt: "What happens after I submit my child's admission form and receive a reference code?",
    },
    {
      label: "Free Parent Portal?",
      prompt: "How does the free Parent Portal work once my child is admitted?",
    },
  ],
});

fetchFeatureFlags()
  .then((flags) => admissionsAssistant.setVisible(Boolean(flags.aiChatReady)))
  .catch(() => {});

init();
