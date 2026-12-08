// Lightweight zero-cost PWA registration & in-app install prompt helper

export function isStandalonePwa() {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches === true ||
    window.navigator?.standalone === true
  );
}

export function isIosSafari() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  return isIos;
}

export function registerSchoolFlowServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const onLoad = () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  };
  if (document.readyState === "complete") onLoad();
  else window.addEventListener("load", onLoad, { once: true });
}

function ensureInstallHelpModal() {
  let modal = document.getElementById("sfPwaInstallModal");
  if (modal) return modal;
  modal = document.createElement("div");
  modal.id = "sfPwaInstallModal";
  modal.className = "modal-backdrop hidden";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-labelledby", "sfPwaModalTitle");
  modal.innerHTML =
    '<div class="modal-card" style="max-width:440px">' +
      '<div class="modal-head">' +
        '<div><h3 id="sfPwaModalTitle">Install SchoolFlow App</h3><p class="muted" id="sfPwaModalSub">Add SchoolFlow to your home screen for faster access and offline attendance support.</p></div>' +
        '<button type="button" class="icon-btn" id="sfPwaModalClose" aria-label="Close install guide">&times;</button>' +
      '</div>' +
      '<div id="sfPwaModalBody" class="sf-pwa-guide-body"></div>' +
      '<div class="row-tight" style="justify-content:flex-end;margin-top:16px">' +
        '<button type="button" id="sfPwaModalDone">Got it</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(modal);
  const close = () => modal.classList.add("hidden");
  modal.querySelector("#sfPwaModalClose")?.addEventListener("click", close);
  modal.querySelector("#sfPwaModalDone")?.addEventListener("click", close);
  modal.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) close();
  });
  return modal;
}

function showInstallInstructionsModal(iosMode) {
  const modal = ensureInstallHelpModal();
  const body = modal.querySelector("#sfPwaModalBody");
  if (body) {
    body.innerHTML = iosMode
      ? '<ol class="sf-pwa-steps">' +
          '<li>Tap the <strong>Share</strong> icon in Safari\'s bottom bar.</li>' +
          '<li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>' +
          '<li>Tap <strong>Add</strong> in the top-right corner to launch SchoolFlow like a native app.</li>' +
        '</ol>'
      : '<ol class="sf-pwa-steps">' +
          '<li>Open your browser menu (<strong>⋮</strong> in Chrome/Edge or <strong>Share</strong> on iOS).</li>' +
          '<li>Choose <strong>Install App</strong> or <strong>Add to Home Screen</strong>.</li>' +
          '<li>SchoolFlow opens full-screen and queues attendance marks automatically when internet drops.</li>' +
        '</ol>';
  }
  modal.classList.remove("hidden");
}

export function mountPwaInstallPrompt(buttonEl, { onInstalled } = {}) {
  registerSchoolFlowServiceWorker();
  if (!buttonEl) return;

  if (isStandalonePwa()) {
    buttonEl.classList.add("hidden");
    return;
  }

  let deferredPrompt = null;
  const ios = isIosSafari();

  // Always show on iOS Safari (which lacks beforeinstallprompt) and on mobile/desktop browsers as a clean install button
  buttonEl.classList.remove("hidden");

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    buttonEl.classList.remove("hidden");
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    buttonEl.classList.add("hidden");
    if (typeof onInstalled === "function") onInstalled();
  });

  buttonEl.addEventListener("click", async () => {
    if (deferredPrompt) {
      try {
        deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice?.outcome === "accepted") {
          buttonEl.classList.add("hidden");
        }
      } catch {
        showInstallInstructionsModal(ios);
      } finally {
        deferredPrompt = null;
      }
      return;
    }
    showInstallInstructionsModal(ios);
  });
}
