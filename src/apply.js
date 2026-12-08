import { registerSchoolFlowServiceWorker } from "./pwa-helper.js";
import { showToast } from "./toast.js";

registerSchoolFlowServiceWorker();

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(window.location.search);
const schoolId = (params.get("school") || "").trim();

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
    document.title = `${schoolName} · Online Admission · SchoolFlow`;
    if ($("applyHeaderSchool")) $("applyHeaderSchool").textContent = schoolName;
    if ($("applySchoolTitle")) $("applySchoolTitle").textContent = `Apply to ${schoolName}`;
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
    if ($("applySuccessRef")) $("applySuccessRef").textContent = json.reference || "Submitted";
    if ($("applySuccessSummary")) {
      $("applySuccessSummary").textContent = `${json.studentName || payload.fullName} has been submitted to ${json.schoolName || "the school"} (${json.className || "selected class"}) for admissions review.`;
    }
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
  $("applySuccessPanel")?.classList.add("hidden");
  $("applyFormPanel")?.classList.remove("hidden");
  showMsg("");
});

init();
