// SchoolFlow Dashboard Quick-Actions Shortcut Bar
// Provides role-aware one-click shortcuts & Alt+1..Alt+6 keyboard hotkeys for
// high-frequency daily school workflows right at the top of the dashboard.

const SHORTCUT_ICONS = Object.freeze({
  attendance:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="4" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/></svg>',
  pdf:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M12 18v-6"/><path d="m9 15 3 3 3-3"/></svg>',
  reports:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>',
  fees:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" y1="10" x2="22" y2="10"/></svg>',
  results:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>',
  scan:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><line x1="7" y1="12" x2="17" y2="12"/></svg>',
  qr:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3v3h-3z"/><path d="M20 14v3h-3"/><path d="M14 20h6"/></svg>',
});

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

/**
 * Returns the ordered role-aware shortcut actions for the Dashboard shortcut bar.
 */
export function getDashboardShortcutsForRole(role) {
  const normalizedRole = String(role || "staff").trim().toLowerCase();

  if (normalizedRole === "admin") {
    return [
      { id: "record_attendance", label: "Record attendance", hotkey: "1", primary: true, iconKey: "attendance" },
      { id: "monthly_att_pdf", label: "Monthly attendance PDF", hotkey: "2", primary: false, iconKey: "pdf" },
      { id: "generate_reports", label: "Generate reports", hotkey: "3", primary: false, iconKey: "reports" },
      { id: "collect_fees", label: "Record fee payment", hotkey: "4", primary: false, iconKey: "fees" },
      { id: "scan_student_id", label: "Scan student ID", hotkey: "5", primary: false, iconKey: "scan" },
      { id: "qr_badges", label: "Print QR badges", hotkey: "6", primary: false, iconKey: "qr" },
    ];
  }

  if (normalizedRole === "teacher") {
    return [
      { id: "record_attendance", label: "Record attendance", hotkey: "1", primary: true, iconKey: "attendance" },
      { id: "monthly_att_pdf", label: "Monthly attendance PDF", hotkey: "2", primary: false, iconKey: "pdf" },
      { id: "record_results", label: "Record scores", hotkey: "3", primary: false, iconKey: "results" },
      { id: "generate_reports", label: "Generate reports", hotkey: "4", primary: false, iconKey: "reports" },
      { id: "scan_student_id", label: "Scan student ID", hotkey: "5", primary: false, iconKey: "scan" },
      { id: "qr_badges", label: "Print QR badges", hotkey: "6", primary: false, iconKey: "qr" },
    ];
  }

  return [
    { id: "record_attendance", label: "Record attendance", hotkey: "1", primary: true, iconKey: "attendance" },
    { id: "monthly_att_pdf", label: "Monthly attendance PDF", hotkey: "2", primary: false, iconKey: "pdf" },
    { id: "generate_reports", label: "Generate reports", hotkey: "3", primary: false, iconKey: "reports" },
    { id: "record_results", label: "Record scores", hotkey: "4", primary: false, iconKey: "results" },
    { id: "scan_student_id", label: "Scan student ID", hotkey: "5", primary: false, iconKey: "scan" },
    { id: "qr_badges", label: "Print QR badges", hotkey: "6", primary: false, iconKey: "qr" },
  ];
}

/**
 * Matches an Alt+1..Alt+6 keyboard event against the active role's shortcuts.
 * Returns the matched shortcut object or null.
 */
export function matchDashboardShortcutHotkey(event, role) {
  if (!event || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  const key = String(event.key || "").trim();
  if (!/^[1-9]$/.test(key)) return null;
  const list = getDashboardShortcutsForRole(role);
  return list.find((item) => item.hotkey === key) || null;
}

/**
 * Renders the HTML buttons for the dashboard quick-actions shortcut bar.
 */
export function renderDashboardShortcutBarHtml(role) {
  const shortcuts = getDashboardShortcutsForRole(role);
  return shortcuts
    .map((item, idx) => {
      const iconSvg = SHORTCUT_ICONS[item.iconKey] || SHORTCUT_ICONS.reports;
      const cls = item.primary ? "sf-shortcut-btn is-primary" : "sf-shortcut-btn";
      const title = `${item.label} (Alt+${item.hotkey})`;
      const delayMs = Math.min(idx, 8) * 28;
      return (
        `<button type="button" class="${cls}" style="--sf-shortcut-delay:${delayMs}ms" data-dashboard-shortcut="${escapeHtml(item.id)}" title="${escapeHtml(title)}">` +
        iconSvg +
        `<span class="sf-shortcut-label">${escapeHtml(item.label)}</span>` +
        `<kbd class="sf-shortcut-kbd" aria-hidden="true">Alt+${escapeHtml(item.hotkey)}</kbd>` +
        `</button>`
      );
    })
    .join("");
}
