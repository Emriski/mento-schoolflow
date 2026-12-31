// Lightweight zero-cost PWA registration & reliable in-app install prompt helper

const PWA_INSTALL_HINT_KEY = "sf_pwa_install_hint_v1";
const PWA_IOS_DISMISSED_KEY = "sf_pwa_ios_guide_dismissed_v1";
const INSTALLED_DISPLAY_MODES = [
  "(display-mode: standalone)",
  "(display-mode: window-controls-overlay)",
  "(display-mode: minimal-ui)",
  "(display-mode: fullscreen)",
];

// Capture early browser install events fired before a portal mounts its button
let earlyDeferredPrompt = null;
let earlyAppInstalled = false;
let globalCaptureAttached = false;

function ensureGlobalPwaEventCapture(win = typeof window !== "undefined" ? window : null) {
  if (!win || globalCaptureAttached) return;
  globalCaptureAttached = true;
  win.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    earlyDeferredPrompt = e;
    earlyAppInstalled = false;
  });
  win.addEventListener("appinstalled", () => {
    earlyDeferredPrompt = null;
    earlyAppInstalled = true;
  });
}

ensureGlobalPwaEventCapture();

function safeStorageGet(storage, key) {
  try {
    return storage?.getItem?.(key) ?? null;
  } catch {
    return null;
  }
}

function safeStorageSet(storage, key, value) {
  try {
    storage?.setItem?.(key, value);
  } catch {
    // Ignore private-mode / quota errors; never rely on storage as sole truth
  }
}

function safeStorageRemove(storage, key) {
  try {
    storage?.removeItem?.(key);
  } catch {
    // Ignore private-mode / quota errors
  }
}

export function isStandalonePwa(env = {}) {
  const win = env.window !== undefined ? env.window : typeof window !== "undefined" ? window : null;
  const nav = env.navigator !== undefined ? env.navigator : win?.navigator ?? (typeof navigator !== "undefined" ? navigator : null);
  const doc = env.document !== undefined ? env.document : win?.document ?? (typeof document !== "undefined" ? document : null);

  if (!win && !nav && !doc) return false;

  // iOS Safari legacy & modern home-screen standalone flag
  if (nav?.standalone === true) return true;

  // Android Trusted Web Activity / WebAPK launch referrer
  const referrer = typeof doc?.referrer === "string" ? doc.referrer : "";
  if (referrer.startsWith("android-app://")) return true;

  // Standard W3C display-mode media queries (Android Chrome, Desktop Chrome/Edge, iOS Safari 15+)
  if (typeof win?.matchMedia === "function") {
    for (const query of INSTALLED_DISPLAY_MODES) {
      try {
        if (win.matchMedia(query)?.matches === true) return true;
      } catch {
        // Ignore unsupported media query in older engines
      }
    }
  }

  return false;
}

export function isIosSafari(env = {}) {
  const nav = env.navigator !== undefined ? env.navigator : typeof navigator !== "undefined" ? navigator : null;
  if (!nav) return false;
  const ua = String(nav.userAgent || "");
  const isIosDevice =
    /iPad|iPhone|iPod/.test(ua) ||
    (nav.platform === "MacIntel" && Number(nav.maxTouchPoints || 0) > 1);
  if (!isIosDevice) return false;

  // Exclude non-Safari iOS browsers & wrappers that cannot trigger Safari's Add to Home Screen flow reliably
  const isNonSafariIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|DuckDuckGo|GSA|FBAN|FBAV|Instagram/i.test(ua);
  const hasSafariToken = /Safari/i.test(ua) && /AppleWebKit/i.test(ua);
  return hasSafariToken && !isNonSafariIosBrowser;
}

export async function checkRelatedInstalledApps(env = {}) {
  const nav = env.navigator !== undefined ? env.navigator : typeof navigator !== "undefined" ? navigator : null;
  if (!nav || typeof nav.getInstalledRelatedApps !== "function") return false;
  try {
    const apps = await nav.getInstalledRelatedApps();
    return Array.isArray(apps) && apps.length > 0;
  } catch {
    return false;
  }
}

export function registerSchoolFlowServiceWorker() {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const onLoad = () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {});
  };
  if (document.readyState === "complete") onLoad();
  else window.addEventListener("load", onLoad, { once: true });
}

function setInstallButtonVisible(buttonEl, visible) {
  if (!buttonEl) return;
  if (visible) {
    buttonEl.classList?.remove?.("hidden");
    buttonEl.hidden = false;
    buttonEl.removeAttribute?.("aria-hidden");
  } else {
    buttonEl.classList?.add?.("hidden");
    buttonEl.hidden = true;
    buttonEl.setAttribute?.("aria-hidden", "true");
  }
}

function closeInstallHelpModal(doc = typeof document !== "undefined" ? document : null) {
  const modal = doc?.getElementById?.("sfPwaInstallModal");
  if (modal) modal.classList?.add?.("hidden");
}

function ensureInstallHelpModal(doc, { onAlreadyInstalled } = {}) {
  let modal = doc.getElementById("sfPwaInstallModal");
  if (modal) {
    modal.__sfOnAlreadyInstalled = onAlreadyInstalled;
    return modal;
  }
  modal = doc.createElement("div");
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
      '<div class="row-tight" style="justify-content:space-between;align-items:center;gap:10px;margin-top:16px;flex-wrap:wrap">' +
        '<button type="button" class="secondary btn-sm" id="sfPwaModalInstalledBtn">Already installed / Hide</button>' +
        '<button type="button" id="sfPwaModalDone">Got it</button>' +
      '</div>' +
    '</div>';
  doc.body.appendChild(modal);
  modal.__sfOnAlreadyInstalled = onAlreadyInstalled;
  const close = () => modal.classList.add("hidden");
  modal.querySelector("#sfPwaModalClose")?.addEventListener("click", close);
  modal.querySelector("#sfPwaModalDone")?.addEventListener("click", close);
  modal.querySelector("#sfPwaModalInstalledBtn")?.addEventListener("click", () => {
    close();
    if (typeof modal.__sfOnAlreadyInstalled === "function") {
      modal.__sfOnAlreadyInstalled();
    }
  });
  modal.addEventListener("click", (e) => {
    if (e.target === modal) close();
  });
  doc.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.classList.contains("hidden")) close();
  });
  return modal;
}

function showInstallInstructionsModal(iosMode, doc, hooks) {
  if (!doc || !doc.body) return;
  const modal = ensureInstallHelpModal(doc, hooks);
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

export function mountPwaInstallPrompt(
  buttonEl,
  {
    onInstalled,
    registerSw = true,
    windowObj,
    navigatorObj,
    documentObj,
    storageObj,
    useEarlyCapture = true,
  } = {}
) {
  const win = windowObj !== undefined ? windowObj : typeof window !== "undefined" ? window : null;
  const nav = navigatorObj !== undefined ? navigatorObj : win?.navigator ?? (typeof navigator !== "undefined" ? navigator : null);
  const doc = documentObj !== undefined ? documentObj : win?.document ?? (typeof document !== "undefined" ? document : null);
  const storage = storageObj !== undefined ? storageObj : win?.localStorage ?? null;

  if (registerSw && win === (typeof window !== "undefined" ? window : null)) {
    registerSchoolFlowServiceWorker();
  }
  if (!buttonEl || !win) {
    return {
      isInstalled: () => isStandalonePwa({ window: win, navigator: nav, document: doc }),
      isVisible: () => false,
      refresh: () => {},
      destroy: () => {},
    };
  }

  // Always start hidden so already-installed users NEVER see a flash of "Install App"
  setInstallButtonVisible(buttonEl, false);

  const iosSafari = isIosSafari({ navigator: nav });
  let deferredPrompt = useEarlyCapture ? earlyDeferredPrompt : null;
  let installedDetected =
    isStandalonePwa({ window: win, navigator: nav, document: doc }) ||
    (useEarlyCapture && earlyAppInstalled);
  let relatedAppInstalled = false;
  let dismissedThisSession = false;
  let installedCallbackFired = false;

  const markInstalledUi = ({ fireCallback = false } = {}) => {
    installedDetected = true;
    deferredPrompt = null;
    if (useEarlyCapture) {
      earlyDeferredPrompt = null;
      earlyAppInstalled = true;
    }
    setInstallButtonVisible(buttonEl, false);
    closeInstallHelpModal(doc);
    // Secondary hint for cross-tab sync & iOS Safari browser revisits (never sole proof; live browser signals take precedence)
    safeStorageSet(storage, PWA_INSTALL_HINT_KEY, "1");
    if (fireCallback && !installedCallbackFired && typeof onInstalled === "function") {
      installedCallbackFired = true;
      onInstalled();
    }
  };

  const evaluateVisibility = () => {
    // 1. Live runtime check always takes highest precedence (works even when localStorage is cleared or blocked)
    if (isStandalonePwa({ window: win, navigator: nav, document: doc })) {
      installedDetected = true;
      deferredPrompt = null;
      safeStorageSet(storage, PWA_INSTALL_HINT_KEY, "1");
      setInstallButtonVisible(buttonEl, false);
      closeInstallHelpModal(doc);
      return false;
    }

    // 2. Installed via appinstalled, userChoice accepted, or navigator.getInstalledRelatedApps()
    if (installedDetected || relatedAppInstalled || dismissedThisSession) {
      setInstallButtonVisible(buttonEl, false);
      return false;
    }

    // 3. Chromium / Android / Desktop browsers: ONLY show when the browser itself fires beforeinstallprompt.
    //    If the PWA is already installed, Chromium suppresses beforeinstallprompt, so the button stays hidden
    //    even in regular browser tabs and even if localStorage is empty.
    if (deferredPrompt) {
      setInstallButtonVisible(buttonEl, true);
      return true;
    }

    // 4. iOS Safari does not support beforeinstallprompt:
    //    Show the install helper ONLY in non-standalone Safari when the user has not already
    //    installed (observed via standalone launch) or dismissed the iOS guide.
    if (iosSafari) {
      const hasInstallHint = safeStorageGet(storage, PWA_INSTALL_HINT_KEY) === "1";
      const iosDismissed = safeStorageGet(storage, PWA_IOS_DISMISSED_KEY) === "1";
      const showIos = !hasInstallHint && !iosDismissed;
      setInstallButtonVisible(buttonEl, showIos);
      return showIos;
    }

    // 5. All other non-installable or already-installed desktop/Android browsers: stay hidden
    setInstallButtonVisible(buttonEl, false);
    return false;
  };

  // Run synchronous initial check
  evaluateVisibility();

  // Async check via Web API navigator.getInstalledRelatedApps() (Android Chrome / Desktop Chromium)
  let destroyed = false;
  if (!installedDetected) {
    checkRelatedInstalledApps({ navigator: nav }).then((found) => {
      if (destroyed) return;
      if (found) {
        relatedAppInstalled = true;
        installedDetected = true;
        deferredPrompt = null;
        setInstallButtonVisible(buttonEl, false);
        closeInstallHelpModal(doc);
      }
    });
  }

  // Browser signals that SchoolFlow is NOT installed and CAN be installed right now.
  // Live browser installability overrides any stale storage hint (e.g. if user uninstalled the PWA).
  const onBeforeInstallPrompt = (e) => {
    e?.preventDefault?.();
    if (isStandalonePwa({ window: win, navigator: nav, document: doc })) {
      markInstalledUi({ fireCallback: false });
      return;
    }
    deferredPrompt = e;
    installedDetected = false;
    relatedAppInstalled = false;
    dismissedThisSession = false;
    installedCallbackFired = false;
    if (useEarlyCapture) {
      earlyDeferredPrompt = e;
      earlyAppInstalled = false;
    }
    safeStorageRemove(storage, PWA_INSTALL_HINT_KEY);
    evaluateVisibility();
  };

  const onAppInstalled = () => {
    markInstalledUi({ fireCallback: true });
  };

  const onDisplayModeChange = () => {
    if (isStandalonePwa({ window: win, navigator: nav, document: doc })) {
      markInstalledUi({ fireCallback: false });
    } else {
      evaluateVisibility();
    }
  };

  const onVisibilityOrPageShow = () => {
    evaluateVisibility();
  };

  const onStorageSync = (e) => {
    if (!e || (e.key !== PWA_INSTALL_HINT_KEY && e.key !== PWA_IOS_DISMISSED_KEY)) return;
    if (e.key === PWA_INSTALL_HINT_KEY && e.newValue === "1") {
      installedDetected = true;
      deferredPrompt = null;
    }
    evaluateVisibility();
  };

  const onButtonClick = async () => {
    if (isStandalonePwa({ window: win, navigator: nav, document: doc })) {
      markInstalledUi({ fireCallback: false });
      return;
    }
    if (deferredPrompt) {
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      if (useEarlyCapture) earlyDeferredPrompt = null;
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice?.outcome === "accepted") {
          markInstalledUi({ fireCallback: true });
        } else {
          // User dismissed the browser prompt: hide for this session rather than nagging repeatedly
          dismissedThisSession = true;
          setInstallButtonVisible(buttonEl, false);
        }
      } catch {
        // Prompt could not be displayed; only show manual modal on iOS Safari
        if (iosSafari) {
          showInstallInstructionsModal(true, doc, {
            onAlreadyInstalled: () => {
              safeStorageSet(storage, PWA_IOS_DISMISSED_KEY, "1");
              dismissedThisSession = true;
              setInstallButtonVisible(buttonEl, false);
            },
          });
        } else {
          setInstallButtonVisible(buttonEl, false);
        }
      }
      return;
    }

    if (iosSafari) {
      showInstallInstructionsModal(true, doc, {
        onAlreadyInstalled: () => {
          safeStorageSet(storage, PWA_IOS_DISMISSED_KEY, "1");
          dismissedThisSession = true;
          setInstallButtonVisible(buttonEl, false);
        },
      });
    } else {
      setInstallButtonVisible(buttonEl, false);
    }
  };

  win.addEventListener?.("beforeinstallprompt", onBeforeInstallPrompt);
  win.addEventListener?.("appinstalled", onAppInstalled);
  win.addEventListener?.("pageshow", onVisibilityOrPageShow);
  win.addEventListener?.("storage", onStorageSync);
  doc?.addEventListener?.("visibilitychange", onVisibilityOrPageShow);
  buttonEl.addEventListener?.("click", onButtonClick);

  // Watch all installed display-mode media queries for live transitions (e.g. desktop reparenting)
  const mediaListeners = [];
  if (typeof win.matchMedia === "function") {
    for (const query of INSTALLED_DISPLAY_MODES) {
      try {
        const mql = win.matchMedia(query);
        if (!mql) continue;
        if (typeof mql.addEventListener === "function") {
          mql.addEventListener("change", onDisplayModeChange);
          mediaListeners.push(() => mql.removeEventListener("change", onDisplayModeChange));
        } else if (typeof mql.addListener === "function") {
          mql.addListener(onDisplayModeChange);
          mediaListeners.push(() => mql.removeListener(onDisplayModeChange));
        }
      } catch {
        // Ignore unsupported queries
      }
    }
  }

  return {
    isInstalled: () => installedDetected || relatedAppInstalled || isStandalonePwa({ window: win, navigator: nav, document: doc }),
    isVisible: () => !buttonEl.hidden && !buttonEl.classList?.contains?.("hidden"),
    refresh: () => evaluateVisibility(),
    destroy: () => {
      destroyed = true;
      win.removeEventListener?.("beforeinstallprompt", onBeforeInstallPrompt);
      win.removeEventListener?.("appinstalled", onAppInstalled);
      win.removeEventListener?.("pageshow", onVisibilityOrPageShow);
      win.removeEventListener?.("storage", onStorageSync);
      doc?.removeEventListener?.("visibilitychange", onVisibilityOrPageShow);
      buttonEl.removeEventListener?.("click", onButtonClick);
      for (const cleanup of mediaListeners) cleanup();
    },
  };
}
