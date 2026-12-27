// SchoolFlow — Accessible Light / Dark Mode Theme Controller
// Persists user preference in localStorage ("schoolflow-theme"), syncs across
// browser tabs, respects OS prefers-color-scheme when no explicit choice is saved,
// and updates .dark + data-theme on <html> alongside <meta name="theme-color">.

export const THEME_STORAGE_KEY = "schoolflow-theme";
export const VALID_THEMES = new Set(["light", "dark"]);

const LIGHT_THEME_COLOR = "#1e3a8a";
const DARK_THEME_COLOR = "#0b1220";

const MOON_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>`;
const SUN_ICON_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`;

export function normalizeTheme(value) {
  const clean = String(value || "").trim().toLowerCase();
  return VALID_THEMES.has(clean) ? clean : "";
}

export function readStoredTheme(storage = null) {
  const store = storage || getSafeLocalStorage();
  if (!store) return "";
  try {
    return normalizeTheme(store.getItem(THEME_STORAGE_KEY));
  } catch {
    return "";
  }
}

export function writeStoredTheme(theme, storage = null) {
  const normalized = normalizeTheme(theme);
  if (!normalized) return false;
  const store = storage || getSafeLocalStorage();
  if (!store) return false;
  try {
    store.setItem(THEME_STORAGE_KEY, normalized);
    return true;
  } catch {
    return false;
  }
}

export function detectSystemTheme(win = null) {
  const target = win || (typeof window !== "undefined" ? window : null);
  try {
    if (target && typeof target.matchMedia === "function") {
      return target.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
  } catch {
    // Ignore matchMedia errors in restricted environments.
  }
  return "light";
}

export function resolveInitialTheme({ storage = null, win = null } = {}) {
  const stored = readStoredTheme(storage);
  if (stored) return stored;
  return detectSystemTheme(win);
}

function getSafeLocalStorage() {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function applyThemeToDocument(theme, doc = null) {
  const targetDoc = doc || (typeof document !== "undefined" ? document : null);
  const resolved = normalizeTheme(theme) || "light";
  const isDark = resolved === "dark";
  if (targetDoc?.documentElement) {
    targetDoc.documentElement.classList.toggle("dark", isDark);
    targetDoc.documentElement.dataset.theme = resolved;
    targetDoc.documentElement.style.colorScheme = resolved;
  }
  const metaTheme = targetDoc?.querySelector?.('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute("content", isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR);
  }
  return resolved;
}

export function syncThemeToggleButton(button, theme) {
  if (!button) return;
  const isDark = normalizeTheme(theme) === "dark";
  button.setAttribute("aria-pressed", String(isDark));
  button.setAttribute(
    "aria-label",
    isDark ? "Switch to light mode" : "Switch to dark mode"
  );
  button.setAttribute(
    "title",
    isDark ? "Switch to light mode" : "Switch to dark mode"
  );
  button.dataset.activeTheme = isDark ? "dark" : "light";
  const iconSlot = button.querySelector?.("[data-theme-icon]");
  if (iconSlot) {
    iconSlot.innerHTML = isDark ? SUN_ICON_SVG : MOON_ICON_SVG;
  } else {
    button.innerHTML = isDark ? SUN_ICON_SVG : MOON_ICON_SVG;
  }
  const labelSlot = button.querySelector?.("[data-theme-label]");
  if (labelSlot) {
    labelSlot.textContent = isDark ? "Light" : "Dark";
  }
}

export function initThemeToggle({
  doc = null,
  win = null,
  storage = null,
  selector = "[data-theme-toggle]",
} = {}) {
  const targetDoc = doc || (typeof document !== "undefined" ? document : null);
  const targetWin = win || (typeof window !== "undefined" ? window : null);
  const targetStorage = storage || getSafeLocalStorage();

  let currentTheme = resolveInitialTheme({ storage: targetStorage, win: targetWin });
  applyThemeToDocument(currentTheme, targetDoc);

  function getButtons() {
    if (!targetDoc || typeof targetDoc.querySelectorAll !== "function") return [];
    return Array.from(targetDoc.querySelectorAll(selector));
  }

  function syncAllButtons() {
    for (const btn of getButtons()) {
      syncThemeToggleButton(btn, currentTheme);
    }
  }

  function setTheme(nextTheme, { persist = true } = {}) {
    const resolved = applyThemeToDocument(nextTheme, targetDoc);
    currentTheme = resolved;
    if (persist) {
      writeStoredTheme(resolved, targetStorage);
    }
    syncAllButtons();
    if (targetWin && typeof targetWin.dispatchEvent === "function" && typeof CustomEvent === "function") {
      try {
        targetWin.dispatchEvent(new CustomEvent("schoolflow:themechange", { detail: { theme: resolved } }));
      } catch {
        // Ignore custom event dispatch failures in minimal test stubs.
      }
    }
    return resolved;
  }

  function toggleTheme() {
    return setTheme(currentTheme === "dark" ? "light" : "dark", { persist: true });
  }

  function onButtonClick(event) {
    event?.preventDefault?.();
    toggleTheme();
  }

  const boundButtons = getButtons();
  for (const btn of boundButtons) {
    btn.addEventListener("click", onButtonClick);
  }
  syncAllButtons();

  function onStorage(event) {
    if (event?.key !== THEME_STORAGE_KEY) return;
    const next = normalizeTheme(event.newValue) || detectSystemTheme(targetWin);
    if (next !== currentTheme) {
      setTheme(next, { persist: false });
    }
  }

  let mediaQuery = null;
  function onSystemSchemeChange(event) {
    if (readStoredTheme(targetStorage)) return;
    setTheme(event?.matches ? "dark" : "light", { persist: false });
  }

  if (targetWin && typeof targetWin.addEventListener === "function") {
    targetWin.addEventListener("storage", onStorage);
  }
  try {
    if (targetWin && typeof targetWin.matchMedia === "function") {
      mediaQuery = targetWin.matchMedia("(prefers-color-scheme: dark)");
      mediaQuery?.addEventListener?.("change", onSystemSchemeChange);
    }
  } catch {
    mediaQuery = null;
  }

  return {
    getTheme: () => currentTheme,
    setTheme,
    toggleTheme,
    destroy: () => {
      for (const btn of boundButtons) {
        btn.removeEventListener("click", onButtonClick);
      }
      targetWin?.removeEventListener?.("storage", onStorage);
      mediaQuery?.removeEventListener?.("change", onSystemSchemeChange);
    },
  };
}
