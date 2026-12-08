// SchoolFlow Global Toast Notification System
// Accessible, non-blocking, deduplicated feedback for attendance updates and sensitive actions.

const DEFAULT_DURATIONS = {
  success: 3800,
  info: 3800,
  warning: 4800,
  error: 6800,
};

const DEFAULT_TITLES = {
  success: "Saved",
  info: "Notice",
  warning: "Attention",
  error: "Action failed",
};

const ICON_PATHS = {
  success: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M16.25 5.75L8.25 13.75L4.25 9.75" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  error: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7.25" stroke="currentColor" stroke-width="1.75"/><path d="M10 6.5V10.5M10 13.5H10.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  warning: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="M10 3.25L17.25 16H2.75L10 3.25Z" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path d="M10 8V11.25M10 13.75H10.01" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"/></svg>',
  info: '<svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="10" cy="10" r="7.25" stroke="currentColor" stroke-width="1.75"/><path d="M10 9V13.5M10 6.5H10.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
};

const activeToasts = new Map();
let containerEl = null;
let keyListenerBound = false;
let toastSeq = 0;

function normalizeType(raw) {
  const t = String(raw || "").trim().toLowerCase();
  if (t === "success" || t === "ok") return "success";
  if (t === "error" || t === "danger" || t === "fail") return "error";
  if (t === "warning" || t === "warn") return "warning";
  return "info";
}

function getMaxVisible() {
  if (typeof window !== "undefined" && window.matchMedia && window.matchMedia("(max-width: 640px)").matches) {
    return 2;
  }
  return 4;
}

function ensureContainer() {
  if (typeof document === "undefined" || !document.body) return null;
  if (containerEl && document.body.contains(containerEl)) return containerEl;
  containerEl = document.getElementById("sfToastRegion");
  if (!containerEl) {
    containerEl = document.createElement("div");
    containerEl.id = "sfToastRegion";
    containerEl.className = "sf-toast-region";
    containerEl.setAttribute("aria-label", "Notifications");
    document.body.appendChild(containerEl);
  }
  if (!keyListenerBound) {
    keyListenerBound = true;
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && activeToasts.size > 0) {
        const ids = Array.from(activeToasts.keys());
        const latestId = ids[ids.length - 1];
        if (latestId) dismissToast(latestId);
      }
    });
  }
  return containerEl;
}

function clearToastTimer(entry) {
  if (entry?.timerId) {
    clearTimeout(entry.timerId);
    entry.timerId = null;
  }
}

function scheduleDismiss(entry, durationMs) {
  clearToastTimer(entry);
  if (!Number.isFinite(durationMs) || durationMs <= 0) return;
  entry.remainingMs = durationMs;
  entry.startedAt = Date.now();
  entry.timerId = setTimeout(() => {
    dismissToast(entry.id);
  }, durationMs);
}

export function dismissToast(id) {
  const entry = activeToasts.get(id);
  if (!entry) return;
  clearToastTimer(entry);
  activeToasts.delete(id);
  const el = entry.el;
  if (!el) return;
  el.classList.remove("is-visible");
  el.classList.add("is-leaving");
  setTimeout(() => {
    el.remove();
  }, 200);
}

export function dismissAllToasts() {
  for (const id of Array.from(activeToasts.keys())) {
    dismissToast(id);
  }
}

function applyToastContent(entry, { type, title, message }) {
  entry.type = type;
  const el = entry.el;
  el.classList.remove("is-success", "is-error", "is-warning", "is-info");
  el.classList.add(`is-${type}`);
  el.setAttribute("role", type === "error" ? "alert" : "status");
  el.setAttribute("aria-live", type === "error" ? "assertive" : "polite");
  entry.iconEl.innerHTML = ICON_PATHS[type] || ICON_PATHS.info;
  entry.titleEl.textContent = title || DEFAULT_TITLES[type] || "Notice";
  entry.bodyEl.textContent = message;
}

export function showToast(message, options = {}) {
  const text = String(message || "").trim();
  if (!text) return null;
  const host = ensureContainer();
  if (!host) return null;

  const opts = typeof options === "string" ? { type: options } : (options || {});
  const type = normalizeType(opts.type);
  const title = opts.title ? String(opts.title).trim() : DEFAULT_TITLES[type];
  const duration =
    typeof opts.duration === "number" ? opts.duration : (DEFAULT_DURATIONS[type] || 3800);
  const dedupeKey = opts.key ? String(opts.key).trim() : "";

  // If a toast with the same key (or identical active message+type) exists, update it smoothly in place
  let existing = null;
  if (dedupeKey) {
    for (const entry of activeToasts.values()) {
      if (entry.key === dedupeKey) {
        existing = entry;
        break;
      }
    }
  } else {
    for (const entry of activeToasts.values()) {
      if (entry.type === type && entry.bodyEl?.textContent === text) {
        existing = entry;
        break;
      }
    }
  }

  if (existing) {
    applyToastContent(existing, { type, title, message: text });
    existing.el.classList.remove("is-bump");
    // Trigger subtle visual pulse for repeated rapid updates (e.g. marking attendance down a class)
    void existing.el.offsetWidth;
    existing.el.classList.add("is-bump");
    if (!existing.paused) {
      scheduleDismiss(existing, duration);
    } else {
      existing.remainingMs = duration;
    }
    return existing.id;
  }

  // Enforce stack cap so notifications never obscure the workspace
  const maxVisible = getMaxVisible();
  while (activeToasts.size >= maxVisible) {
    const oldestId = activeToasts.keys().next().value;
    if (!oldestId) break;
    dismissToast(oldestId);
  }

  const id = `sf-toast-${++toastSeq}`;
  const el = document.createElement("div");
  el.className = `sf-toast is-${type}`;
  el.setAttribute("aria-atomic", "true");

  const iconEl = document.createElement("span");
  iconEl.className = "sf-toast-icon";
  iconEl.setAttribute("aria-hidden", "true");

  const contentEl = document.createElement("div");
  contentEl.className = "sf-toast-content";

  const titleEl = document.createElement("div");
  titleEl.className = "sf-toast-title";

  const bodyEl = document.createElement("div");
  bodyEl.className = "sf-toast-body";

  contentEl.appendChild(titleEl);
  contentEl.appendChild(bodyEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "sf-toast-close";
  closeBtn.setAttribute("aria-label", "Dismiss notification");
  closeBtn.innerHTML = '<svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M4.5 4.5L11.5 11.5M11.5 4.5L4.5 11.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>';

  el.appendChild(iconEl);
  el.appendChild(contentEl);
  el.appendChild(closeBtn);

  const entry = {
    id,
    key: dedupeKey,
    type,
    el,
    iconEl,
    titleEl,
    bodyEl,
    timerId: null,
    startedAt: 0,
    remainingMs: duration,
    paused: false,
  };

  applyToastContent(entry, { type, title, message: text });

  closeBtn.addEventListener("click", () => dismissToast(id));

  const pause = () => {
    if (entry.paused) return;
    entry.paused = true;
    if (entry.timerId) {
      const elapsed = Date.now() - entry.startedAt;
      entry.remainingMs = Math.max(900, entry.remainingMs - elapsed);
      clearToastTimer(entry);
    }
  };
  const resume = () => {
    if (!entry.paused) return;
    entry.paused = false;
    if (activeToasts.has(id)) {
      scheduleDismiss(entry, entry.remainingMs);
    }
  };

  el.addEventListener("mouseenter", pause);
  el.addEventListener("mouseleave", resume);
  el.addEventListener("focusin", pause);
  el.addEventListener("focusout", resume);

  activeToasts.set(id, entry);
  host.appendChild(el);

  requestAnimationFrame(() => {
    el.classList.add("is-visible");
  });

  scheduleDismiss(entry, duration);
  return id;
}

export function toastSuccess(message, options = {}) {
  return showToast(message, { ...(typeof options === "object" ? options : {}), type: "success" });
}

export function toastError(message, options = {}) {
  return showToast(message, { ...(typeof options === "object" ? options : {}), type: "error" });
}

export function toastWarning(message, options = {}) {
  return showToast(message, { ...(typeof options === "object" ? options : {}), type: "warning" });
}

export function toastInfo(message, options = {}) {
  return showToast(message, { ...(typeof options === "object" ? options : {}), type: "info" });
}

if (typeof window !== "undefined") {
  window.schoolflowToast = {
    show: showToast,
    success: toastSuccess,
    error: toastError,
    warning: toastWarning,
    info: toastInfo,
    dismiss: dismissToast,
    dismissAll: dismissAllToasts,
  };
}
