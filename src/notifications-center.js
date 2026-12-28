// Shared real-time Notification Centre & live meeting alert module for
// Staff, Parent, and Student portals.
// Persists read/dismiss state via /api/notifications and delivers live updates
// via Supabase Realtime (postgres_changes on school_notifications & school_meetings)
// with reconnect/visibility sync and degraded-mode fallback.

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function sanitizeMeetingExternalUrl(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return "";
    return u.toString();
  } catch {
    return "";
  }
}

function formatRelativeTime(iso) {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return "Just now";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  try {
    return new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function formatClockTime(iso) {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  try {
    return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export const NOTIFICATION_CATEGORY_META = {
  assignments: { label: "Assignments", defaultTab: "academics" },
  exams: { label: "Examinations", defaultTab: "results" },
  attendance: { label: "Attendance", defaultTab: "attendance" },
  fees: { label: "School Fees", defaultTab: "fees" },
  announcements: { label: "Announcements", defaultTab: "announcements" },
  messages: { label: "Messages", defaultTab: "messages" },
  timetable: { label: "Timetable", defaultTab: "academics" },
  events: { label: "Calendar & Events", defaultTab: "calendar" },
  meetings: { label: "Live Meetings", defaultTab: "meetings" },
  radio: { label: "SchoolFlow Radio", defaultTab: "radio" },
  general: { label: "School Notice", defaultTab: "" },
};

const EVENT_TYPE_TO_CATEGORY = {
  meeting_started: "meetings",
  meeting_invited: "meetings",
  assignment: "assignments",
  exam_reminder: "exams",
  attendance: "attendance",
  fee_reminder: "fees",
  announcement: "announcements",
  message: "messages",
  timetable_change: "timetable",
  calendar_event: "events",
  radio_broadcast: "radio",
};

const DEFAULT_PREFS = {
  assignments: true,
  exams: true,
  attendance: true,
  fees: true,
  announcements: true,
  messages: true,
  timetable: true,
  events: true,
  meetings: true,
  in_app_alerts: true,
};

function normalizeNotification(row) {
  if (!row || typeof row !== "object") return null;
  const id = String(row.id || "").trim();
  if (!id) return null;
  const meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  const eventType = String(row.event_type || "general");
  const category = String(row.category || EVENT_TYPE_TO_CATEGORY[eventType] || "general");
  return {
    id,
    school_id: String(row.school_id || ""),
    recipient_user_id: String(row.recipient_user_id || ""),
    event_type: eventType,
    category,
    priority: String(row.priority || "normal"),
    action_tab: String(row.action_tab || NOTIFICATION_CATEGORY_META[category]?.defaultTab || ""),
    entity_type: String(row.entity_type || ""),
    entity_id: String(row.entity_id || ""),
    title: String(row.title || "SchoolFlow Notification"),
    body: String(row.body || ""),
    metadata: meta,
    is_read: Boolean(row.is_read),
    read_at: row.read_at || null,
    dismissed_at: row.dismissed_at || null,
    created_at: row.created_at || new Date().toISOString(),
  };
}

function logicalDedupeKey(item) {
  if (!item) return "";
  if (item.event_type && item.entity_id) {
    return `${item.school_id}:${item.event_type}:${item.entity_id}`;
  }
  return `id:${item.id}`;
}

/**
 * Pure, unit-testable notification state store with idempotent merge and
 * refresh-safe popup deduplication.
 */
export function createNotificationStateStore({ storage = null, storageKey = "" } = {}) {
  const byId = new Map();
  const idByLogicalKey = new Map();
  const dismissedBannerIds = new Set();
  const alertedLogicalKeys = new Set();

  function loadAlertedFromStorage() {
    if (!storage || !storageKey) return;
    try {
      const raw = storage.getItem(storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const k of parsed.slice(-150)) {
          if (typeof k === "string" && k) alertedLogicalKeys.add(k);
        }
      }
    } catch {
      // Ignore storage access errors in private browsing or test sandboxes.
    }
  }

  function saveAlertedToStorage() {
    if (!storage || !storageKey) return;
    try {
      storage.setItem(storageKey, JSON.stringify([...alertedLogicalKeys].slice(-150)));
    } catch {
      // Ignore storage quota errors.
    }
  }

  loadAlertedFromStorage();

  function upsertInternal(rawRow) {
    const item = normalizeNotification(rawRow);
    if (!item) return { changed: false, isNew: false, item: null };

    const lKey = logicalDedupeKey(item);
    const existingIdForKey = idByLogicalKey.get(lKey);

    if (item.dismissed_at) {
      let removed = false;
      if (byId.has(item.id)) {
        byId.delete(item.id);
        removed = true;
      }
      if (existingIdForKey && byId.has(existingIdForKey)) {
        byId.delete(existingIdForKey);
        removed = true;
      }
      idByLogicalKey.delete(lKey);
      dismissedBannerIds.add(item.id);
      return { changed: removed, isNew: false, item: null };
    }

    if (existingIdForKey && existingIdForKey !== item.id) {
      byId.delete(existingIdForKey);
    }

    const prev = byId.get(item.id);
    const isNew = !prev && !existingIdForKey;
    byId.set(item.id, item);
    idByLogicalKey.set(lKey, item.id);
    const changed =
      !prev ||
      prev.is_read !== item.is_read ||
      prev.title !== item.title ||
      prev.body !== item.body ||
      prev.read_at !== item.read_at;

    return { changed, isNew, item };
  }

  function getItems() {
    return [...byId.values()].sort(
      (a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0)
    );
  }

  function getUnreadCount() {
    let count = 0;
    for (const item of byId.values()) {
      if (!item.is_read && !item.dismissed_at) count += 1;
    }
    return count;
  }

  function setItems(rows) {
    const incomingList = Array.isArray(rows) ? rows : [];
    const newlyDiscovered = [];
    const seenIds = new Set();

    for (const raw of incomingList) {
      const normalized = normalizeNotification(raw);
      if (!normalized || normalized.dismissed_at) continue;
      seenIds.add(normalized.id);
      const result = upsertInternal(normalized);
      if (result.isNew && result.item) {
        newlyDiscovered.push(result.item);
      }
    }

    // Remove server-deleted/dismissed rows no longer present in authoritative snapshot
    for (const existingId of [...byId.keys()]) {
      if (!seenIds.has(existingId)) {
        const existing = byId.get(existingId);
        byId.delete(existingId);
        if (existing) {
          const lKey = logicalDedupeKey(existing);
          if (idByLogicalKey.get(lKey) === existingId) {
            idByLogicalKey.delete(lKey);
          }
        }
      }
    }

    return { newlyDiscovered, total: byId.size, unreadCount: getUnreadCount() };
  }

  function markRead(id) {
    const item = byId.get(String(id || ""));
    if (!item || item.is_read) return false;
    item.is_read = true;
    item.read_at = new Date().toISOString();
    dismissedBannerIds.add(item.id);
    return true;
  }

  function markUnread(id) {
    const item = byId.get(String(id || ""));
    if (!item || !item.is_read) return false;
    item.is_read = false;
    item.read_at = null;
    return true;
  }

  function markAllRead() {
    let changed = false;
    const now = new Date().toISOString();
    for (const item of byId.values()) {
      if (!item.is_read) {
        item.is_read = true;
        item.read_at = now;
        dismissedBannerIds.add(item.id);
        changed = true;
      }
    }
    return changed;
  }

  function dismiss(id) {
    const key = String(id || "");
    const existing = byId.get(key);
    if (!existing) return false;
    byId.delete(key);
    const lKey = logicalDedupeKey(existing);
    if (idByLogicalKey.get(lKey) === key) {
      idByLogicalKey.delete(lKey);
    }
    dismissedBannerIds.add(key);
    return true;
  }

  function shouldPopAlert(item) {
    if (!item || item.is_read || item.dismissed_at) return false;
    if (dismissedBannerIds.has(item.id)) return false;
    const lKey = logicalDedupeKey(item);
    return !alertedLogicalKeys.has(lKey);
  }

  function markAlertPopped(item) {
    if (!item) return;
    const lKey = logicalDedupeKey(item);
    if (!alertedLogicalKeys.has(lKey)) {
      alertedLogicalKeys.add(lKey);
      saveAlertedToStorage();
    }
  }

  function dismissAlertBanner(id) {
    const key = String(id || "");
    if (key) dismissedBannerIds.add(key);
    const item = byId.get(key);
    if (item) markAlertPopped(item);
  }

  function getActiveLiveMeetingAlerts(activeBannerIds) {
    return getItems().filter((item) => {
      if (item.event_type !== "meeting_started") return false;
      if (item.is_read || item.dismissed_at) return false;
      if (dismissedBannerIds.has(item.id)) return false;
      return activeBannerIds ? activeBannerIds.has(item.id) : true;
    });
  }

  function reset() {
    byId.clear();
    idByLogicalKey.clear();
    dismissedBannerIds.clear();
  }

  return {
    upsertItem: upsertInternal,
    setItems,
    getItems,
    getById: (id) => byId.get(String(id || "")) || null,
    getUnreadCount,
    markRead,
    markUnread,
    markAllRead,
    dismiss,
    shouldPopAlert,
    markAlertPopped,
    dismissAlertBanner,
    getActiveLiveMeetingAlerts,
    reset,
  };
}

function buildMeetingObjectFromNotification(notification) {
  const meta = notification?.metadata || {};
  return {
    id: String(meta.meetingId || notification?.entity_id || ""),
    school_id: String(notification?.school_id || ""),
    title: String(meta.meetingTitle || notification?.title || "School Meeting"),
    host_name: String(meta.hostName || "School Host"),
    host_role: String(meta.hostRole || "admin"),
    host_user_id: String(meta.hostUserId || ""),
    call_mode: String(meta.callMode || "video"),
    audience_type: String(meta.audienceType || meta.audience || "school_community"),
    class_name: String(meta.className || ""),
    external_url: sanitizeMeetingExternalUrl(meta.externalUrl || ""),
    status: "live",
    started_at: meta.startedAt || notification?.created_at || null,
    scheduled_for: meta.scheduledFor || null,
  };
}

/**
 * Pure helper: computes the list of persistent floating live-meeting notifications
 * to display across all portal pages.
 * - Driven by live meetings (status === 'live') and active meeting_started notifications.
 * - Immediately excludes ended/cancelled meetings and the meeting the user is actively inside.
 * - Respects UI-only floating dismissals without declining/cancelling the invitation.
 * - Flags `canRejoin: true` when the participant previously joined & left while still live.
 */
export function computeFloatingLiveMeetings({
  meetings = [],
  notifications = [],
  dismissedMeetingIds = new Set(),
  activeRoomMeetingId = "",
  leftMeetingIds = new Set(),
  currentUserId = "",
} = {}) {
  const knownStatusById = new Map();
  const byId = new Map();

  for (const m of Array.isArray(meetings) ? meetings : []) {
    if (!m || !m.id) continue;
    const st = String(m.status || "").toLowerCase();
    knownStatusById.set(m.id, st);
    if (st !== "live") continue;
    // Skip showing a floating alert to the host who literally just started it unless they left & can rejoin
    const isHost = Boolean(currentUserId && m.host_user_id && m.host_user_id === currentUserId);
    const hasLeft = Boolean(m.can_rejoin || (m.has_joined && !m.is_in_room) || leftMeetingIds.has(m.id));
    if (isHost && !hasLeft) continue;
    byId.set(m.id, {
      meeting: m,
      notificationId: "",
      canRejoin: hasLeft,
    });
  }

  for (const item of Array.isArray(notifications) ? notifications : []) {
    if (!item || item.event_type !== "meeting_started" || item.dismissed_at) continue;
    const mid = String(item.metadata?.meetingId || item.entity_id || "");
    if (!mid) continue;
    const knownStatus = knownStatusById.get(mid);
    if (knownStatus && knownStatus !== "live") continue;
    if (byId.has(mid)) {
      const existing = byId.get(mid);
      if (!existing.notificationId) existing.notificationId = item.id;
      continue;
    }
    // Only synthesize from notification if we haven't seen an authoritative non-live status
    // and notification is still unread (or user left it)
    if (!item.is_read || leftMeetingIds.has(mid)) {
      byId.set(mid, {
        meeting: buildMeetingObjectFromNotification(item),
        notificationId: item.id,
        canRejoin: leftMeetingIds.has(mid),
      });
    }
  }

  const out = [];
  for (const [mid, entry] of byId.entries()) {
    if (activeRoomMeetingId && mid === activeRoomMeetingId) continue;
    if (dismissedMeetingIds && dismissedMeetingIds.has(mid)) continue;
    out.push(entry);
  }
  return out.sort(
    (a, b) =>
      (Date.parse(b.meeting.started_at || b.meeting.created_at || 0) || 0) -
      (Date.parse(a.meeting.started_at || a.meeting.created_at || 0) || 0)
  );
}

/**
 * Mounts the live Notification Centre popover, unread badge, real-time
 * Supabase subscriptions, and actionable live-meeting banner on a portal.
 */
export function mountNotificationCenter({
  db,
  portal = "staff",
  bellBtnEl,
  badgeEl,
  dropdownEl,
  bannerHostEl = null,
  getSchoolId,
  getUserId,
  getAccessToken,
  getExtraBadgeCount = () => 0,
  renderExtraItemsHtml = () => "",
  onExtraItemAction = null,
  onJoinMeeting = null,
  onMeetingsChanged = null,
  onNavigateToMeetings = null,
  onNavigateTab = null,
}) {
  let store = createNotificationStateStore();
  let channel = null;
  let activeSchoolId = "";
  let activeUserId = "";
  let isOpen = false;
  let started = false;
  let syncInFlight = null;
  let syncDebounceTimer = null;
  let degradedSyncTimer = null;
  let realtimeEverConnected = false;
  const activeBannerIds = new Set();
  const knownMeetingsById = new Map();
  const dismissedFloatingMeetingIds = new Set();
  const leftLiveMeetingIds = new Set();
  let activeRoomMeetingId = "";
  let activeView = "all"; // 'all' | 'unread' | 'history' | 'preferences'
  let activeCategory = "all";
  let historyItems = [];
  let preferences = { ...DEFAULT_PREFS };
  let prefSaveMessage = "";

  function ensureBannerHost() {
    if (bannerHostEl) return bannerHostEl;
    if (typeof document === "undefined") return null;
    let el = document.getElementById(`sfLiveMeetingBannerHost_${portal}`);
    if (!el) {
      el = document.createElement("div");
      el.id = `sfLiveMeetingBannerHost_${portal}`;
      el.className = "sf-live-alert-host";
      el.setAttribute("aria-live", "assertive");
      document.body.appendChild(el);
    }
    return el;
  }

  async function buildAuthHeaders() {
    const token = typeof getAccessToken === "function" ? await getAccessToken() : "";
    if (!token) return null;
    const schoolId = typeof getSchoolId === "function" ? String(getSchoolId() || "") : "";
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    if (schoolId) headers["x-schoolflow-school-id"] = schoolId;
    if (portal === "student") headers["x-schoolflow-portal"] = "student";
    return headers;
  }

  async function postNotificationAction(payload) {
    try {
      const headers = await buildAuthHeaders();
      if (!headers) return null;
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });
      return await res.json().catch(() => null);
    } catch {
      return null;
    }
  }

  function updateBadge() {
    if (!badgeEl) return;
    const unread = store.getUnreadCount();
    const extra = Math.max(0, Number(getExtraBadgeCount?.() || 0));
    const total = unread + extra;
    badgeEl.textContent = total > 99 ? "99+" : String(total);
    badgeEl.classList.toggle("hidden", total <= 0);
    if (bellBtnEl) {
      bellBtnEl.classList.toggle("has-unread", unread > 0);
      bellBtnEl.setAttribute(
        "aria-label",
        total > 0 ? `Notifications (${total} unread)` : "Notifications"
      );
    }
  }

  function renderLiveBanners() {
    const host = ensureBannerHost();
    if (!host) return;
    if (preferences.in_app_alerts === false) {
      host.innerHTML = "";
      host.classList.add("hidden");
      return;
    }
    const floatingEntries = computeFloatingLiveMeetings({
      meetings: [...knownMeetingsById.values()],
      notifications: store.getItems(),
      dismissedMeetingIds: dismissedFloatingMeetingIds,
      activeRoomMeetingId,
      leftMeetingIds: leftLiveMeetingIds,
      currentUserId: activeUserId,
    }).slice(0, 2);

    if (!floatingEntries.length) {
      host.innerHTML = "";
      host.classList.add("hidden");
      return;
    }
    host.classList.remove("hidden");
    host.innerHTML = floatingEntries
      .map(({ meeting, notificationId, canRejoin }) => {
        const title = String(meeting.title || "Live School Meeting");
        const hostName = String(meeting.host_name || "School Staff");
        const callMode = String(meeting.call_mode || "video") === "audio" ? "Audio call" : "Video call";
        const startedTime = formatClockTime(meeting.started_at || meeting.created_at);
        const ctaLabel = canRejoin ? "Rejoin Meeting" : "Join Meeting";
        const statusPill = canRejoin ? "LIVE · REJOIN AVAILABLE" : "LIVE MEETING";
        return `
          <div class="sf-live-alert-card${canRejoin ? " is-rejoin" : ""}" role="alert" data-floating-meeting-id="${escapeHtml(meeting.id)}" data-notif-banner-id="${escapeHtml(notificationId || meeting.id)}">
            <div class="sf-live-alert-top">
              <span class="sf-live-alert-pill"><span class="sf-live-alert-dot" aria-hidden="true"></span>${escapeHtml(statusPill)}</span>
              <button type="button" class="sf-live-alert-close" data-banner-dismiss-meeting="${escapeHtml(meeting.id)}" data-banner-dismiss="${escapeHtml(notificationId)}" title="Hide banner without declining your invitation" aria-label="Hide live meeting banner">&times;</button>
            </div>
            <div class="sf-live-alert-title">${escapeHtml(title)}</div>
            <div class="sf-live-alert-meta">
              Hosted by <strong>${escapeHtml(hostName)}</strong> · ${escapeHtml(callMode)}${startedTime ? ` · ${escapeHtml(startedTime)}` : ""}
            </div>
            ${
              canRejoin
                ? `<div class="sf-live-alert-sub">This meeting is still live. Rejoin anytime while it remains active.</div>`
                : ""
            }
            <div class="sf-live-alert-actions">
              <button type="button" class="sf-live-alert-join" data-banner-join-meeting="${escapeHtml(meeting.id)}" data-banner-join="${escapeHtml(notificationId)}">
                ${escapeHtml(ctaLabel)}
              </button>
              <button type="button" class="sf-live-alert-later" data-banner-dismiss-meeting="${escapeHtml(meeting.id)}" data-banner-dismiss="${escapeHtml(notificationId)}">
                Dismiss
              </button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderDropdown() {
    if (!dropdownEl) return;
    const activeItems = store.getItems();
    const unreadCount = store.getUnreadCount();
    const extraHtml =
      activeView === "all" && activeCategory === "all" && typeof renderExtraItemsHtml === "function"
        ? String(renderExtraItemsHtml() || "")
        : "";

    const sourceItems =
      activeView === "history"
        ? historyItems.length
          ? historyItems
          : activeItems
        : activeView === "unread"
          ? activeItems.filter((it) => !it.is_read)
          : activeItems;

    const filteredItems =
      activeCategory === "all"
        ? sourceItems
        : sourceItems.filter((it) => it.category === activeCategory);

    // Build live invited meetings section when viewing All / Unread / Meetings
    const itemMeetingIds = new Set(
      activeItems
        .filter((it) => it.event_type === "meeting_started")
        .map((it) => String(it.metadata?.meetingId || it.entity_id || ""))
        .filter(Boolean)
    );
    const showLiveMeetings =
      (activeView === "all" || activeView === "unread") &&
      (activeCategory === "all" || activeCategory === "meetings");
    const liveOnlyMeetings = showLiveMeetings
      ? [...knownMeetingsById.values()].filter((m) => m && m.status === "live" && !itemMeetingIds.has(m.id))
      : [];

    const liveMeetingsHtml = liveOnlyMeetings.length
      ? liveOnlyMeetings
          .map((m) => {
            const canRejoin = Boolean(m.can_rejoin || (m.has_joined && !m.is_in_room) || leftLiveMeetingIds.has(m.id));
            const modeLabel = String(m.call_mode || "video") === "audio" ? "Audio call" : "Video call";
            return `
              <article class="sf-notif-item is-unread" data-notif-live-meeting="${escapeHtml(m.id)}">
                <div class="sf-notif-item-head">
                  <div class="sf-notif-item-title-wrap">
                    <span class="sf-notif-live-tag">LIVE</span>
                    <strong class="sf-notif-item-title">${escapeHtml(m.title || "Live Meeting")}</strong>
                  </div>
                  <span class="sf-notif-time">${escapeHtml(formatRelativeTime(m.started_at || m.created_at))}</span>
                </div>
                <div class="sf-notif-item-meta">Hosted by ${escapeHtml(m.host_name || "School Staff")} · ${escapeHtml(modeLabel)}</div>
                <div class="sf-notif-item-actions">
                  <button type="button" class="sf-notif-btn-primary" data-notif-join-meeting="${escapeHtml(m.id)}">${canRejoin ? "Rejoin Meeting" : "Join Meeting"}</button>
                </div>
              </article>
            `;
          })
          .join("")
      : "";

    const renderPreferencesBody = () => {
      const prefEntries = [
        ["assignments", "Assignments & homework", "New tasks, due dates, and submission updates"],
        ["exams", "Examination reminders", "Exam schedules, grade releases, and report cards"],
        ["attendance", "Attendance notifications", "Absence and punctuality updates"],
        ["fees", "Fee payment reminders", "Tuition statements, deadlines, and payment confirmations"],
        ["announcements", "School announcements", "Official notices and urgent broadcasts"],
        ["messages", "New messages", "Direct school and teacher messages"],
        ["timetable", "Timetable changes", "Class period schedule additions or adjustments"],
        ["events", "Calendar & important events", "Holidays, PTA meetings, sports, excursions, term dates"],
        ["meetings", "Live meetings", "Instant alerts when invited meetings start"],
        ["in_app_alerts", "In-app alert banners", "Show live floating banners inside your portal"],
      ];
      return `
        <div class="sf-notif-prefs-wrap">
          <p class="sf-notif-prefs-intro">Choose which SchoolFlow updates appear in your Notifications Centre. Preferences are saved per account.</p>
          <div class="sf-notif-prefs-list">
            ${prefEntries
              .map(([key, label, sub]) => {
                if (portal === "student" && key === "fees") return "";
                const checked = preferences[key] !== false;
                return `
                  <label class="sf-notif-pref-row">
                    <span>
                      <strong>${escapeHtml(label)}</strong>
                      <small>${escapeHtml(sub)}</small>
                    </span>
                    <input type="checkbox" data-notif-pref-key="${escapeHtml(key)}" ${checked ? "checked" : ""}>
                  </label>
                `;
              })
              .join("")}
          </div>
          ${prefSaveMessage ? `<div class="sf-notif-pref-status">${escapeHtml(prefSaveMessage)}</div>` : ""}
        </div>
      `;
    };

    const itemsHtml = filteredItems.length
      ? filteredItems
          .map((item) => {
            const isMeeting = item.event_type === "meeting_started";
            const meta = item.metadata || {};
            const meetingId = String(meta.meetingId || item.entity_id || "");
            const knownMeeting = meetingId ? knownMeetingsById.get(meetingId) : null;
            const knownStatus = knownMeeting ? String(knownMeeting.status || "").toLowerCase() : "live";
            const isStillLive = isMeeting && knownStatus === "live";
            const canRejoin =
              isStillLive &&
              Boolean(
                knownMeeting?.can_rejoin ||
                  (knownMeeting?.has_joined && !knownMeeting?.is_in_room) ||
                  leftLiveMeetingIds.has(meetingId)
              );
            const catMeta = NOTIFICATION_CATEGORY_META[item.category] || NOTIFICATION_CATEGORY_META.general;
            const hostName = meta.hostName ? `Organizer: ${meta.hostName}` : "";
            const callLabel =
              isMeeting && meta.callMode
                ? String(meta.callMode) === "audio"
                  ? "Audio"
                  : "Video"
                : "";
            const timeText = formatRelativeTime(item.created_at);

            const statusBadgeHtml = isMeeting
              ? isStillLive
                ? '<span class="sf-notif-live-tag">LIVE</span>'
                : `<span class="sf-notif-ended-tag">${knownStatus === "cancelled" ? "CANCELLED" : "ENDED"}</span>`
              : "";

            const targetTab = item.action_tab || catMeta.defaultTab || "";

            return `
              <article class="sf-notif-item${item.is_read ? "" : " is-unread"}${item.dismissed_at ? " is-archived" : ""}" data-notif-id="${escapeHtml(item.id)}">
                <div class="sf-notif-item-head">
                  <div class="sf-notif-item-title-wrap">
                    ${item.is_read ? "" : '<span class="sf-notif-unread-dot" aria-hidden="true"></span>'}
                    ${statusBadgeHtml}
                    <strong class="sf-notif-item-title">${escapeHtml(item.title)}</strong>
                  </div>
                  <span class="sf-notif-time">${escapeHtml(timeText)}</span>
                </div>
                <div class="sf-notif-item-meta">${escapeHtml(
                  [
                    catMeta.label,
                    hostName,
                    callLabel ? `${callLabel} call` : "",
                    meta.className || "",
                    item.dismissed_at ? "Archived" : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")
                )}</div>
                ${item.body ? `<p class="sf-notif-item-body">${escapeHtml(item.body)}</p>` : ""}
                <div class="sf-notif-item-actions">
                  ${
                    isStillLive
                      ? `<button type="button" class="sf-notif-btn-primary" data-notif-join="${escapeHtml(item.id)}" data-notif-join-meeting="${escapeHtml(meetingId)}">${canRejoin ? "Rejoin Meeting" : "Join Meeting"}</button>`
                      : targetTab && typeof onNavigateTab === "function"
                        ? `<button type="button" class="sf-notif-btn-primary" data-notif-open-tab="${escapeHtml(targetTab)}" data-notif-open-id="${escapeHtml(item.id)}">Open</button>`
                        : ""
                  }
                  ${
                    !item.dismissed_at
                      ? !item.is_read
                        ? `<button type="button" class="sf-notif-btn-ghost" data-notif-read="${escapeHtml(item.id)}">Mark read</button>`
                        : `<button type="button" class="sf-notif-btn-ghost" data-notif-unread="${escapeHtml(item.id)}">Mark unread</button>`
                      : ""
                  }
                  ${
                    !item.dismissed_at
                      ? `<button type="button" class="sf-notif-btn-ghost" data-notif-dismiss="${escapeHtml(item.id)}">Dismiss</button>`
                      : ""
                  }
                </div>
              </article>
            `;
          })
          .join("")
      : !liveMeetingsHtml
        ? `<div class="sf-notif-empty">
             <strong>${activeView === "unread" ? "No unread notifications" : activeView === "history" ? "No notification history yet" : "You're all caught up"}</strong>
             <span>Assignments, exams, attendance, fees, announcements, timetable changes, calendar events, and live meetings appear here.</span>
           </div>`
        : "";

    const categoryOptions = [
      ["all", "All categories"],
      ["assignments", "Assignments"],
      ["exams", "Examinations"],
      ["attendance", "Attendance"],
      ...(portal === "student" ? [] : [["fees", "School Fees"]]),
      ["announcements", "Announcements"],
      ["messages", "Messages"],
      ["timetable", "Timetable"],
      ["events", "Calendar & Events"],
      ["meetings", "Live Meetings"],
    ];

    dropdownEl.innerHTML = `
      <div class="sf-notif-header">
        <div class="sf-notif-header-title">
          <strong>Notifications</strong>
          ${unreadCount > 0 ? `<span class="sf-notif-count-meta tabular">${unreadCount} unread</span>` : ""}
        </div>
        <div class="sf-notif-header-actions">
          ${
            unreadCount > 0 && activeView !== "preferences"
              ? `<button type="button" class="sf-notif-link-btn" data-notif-mark-all="1">Mark all read</button>`
              : ""
          }
          ${
            onNavigateToMeetings
              ? `<button type="button" class="sf-notif-link-btn" data-notif-open-meetings="1">Meetings</button>`
              : ""
          }
        </div>
      </div>
      <div class="sf-notif-tabs" role="tablist" aria-label="Notification views">
        <button type="button" role="tab" aria-selected="${activeView === "all"}" class="sf-notif-tab${activeView === "all" ? " is-active" : ""}" data-notif-view="all">All</button>
        <button type="button" role="tab" aria-selected="${activeView === "unread"}" class="sf-notif-tab${activeView === "unread" ? " is-active" : ""}" data-notif-view="unread">Unread${unreadCount > 0 ? ` (${unreadCount})` : ""}</button>
        <button type="button" role="tab" aria-selected="${activeView === "history"}" class="sf-notif-tab${activeView === "history" ? " is-active" : ""}" data-notif-view="history">History</button>
        <button type="button" role="tab" aria-selected="${activeView === "preferences"}" class="sf-notif-tab${activeView === "preferences" ? " is-active" : ""}" data-notif-view="preferences">Preferences</button>
      </div>
      ${
        activeView !== "preferences"
          ? `<div class="sf-notif-filter-bar">
               <label for="sfNotifCatSelect_${escapeHtml(portal)}" class="sr-only">Filter notifications by category</label>
               <select id="sfNotifCatSelect_${escapeHtml(portal)}" class="sf-notif-cat-select" data-notif-cat-select="1">
                 ${categoryOptions
                   .map(
                     ([val, lbl]) =>
                       `<option value="${escapeHtml(val)}"${activeCategory === val ? " selected" : ""}>${escapeHtml(lbl)}</option>`
                   )
                   .join("")}
               </select>
             </div>`
          : ""
      }
      ${extraHtml ? `<div class="sf-notif-extra">${extraHtml}</div>` : ""}
      <div class="sf-notif-list">
        ${activeView === "preferences" ? renderPreferencesBody() : `${liveMeetingsHtml}${itemsHtml}`}
      </div>
    `;
  }

  function renderAll() {
    updateBadge();
    if (isOpen) renderDropdown();
    renderLiveBanners();
  }

  function openDropdown() {
    if (!dropdownEl) return;
    isOpen = true;
    renderDropdown();
    dropdownEl.classList.remove("hidden");
    bellBtnEl?.setAttribute("aria-expanded", "true");
  }

  function closeDropdown() {
    if (!dropdownEl) return;
    isOpen = false;
    dropdownEl.classList.add("hidden");
    bellBtnEl?.setAttribute("aria-expanded", "false");
  }

  async function handleMarkRead(notificationId) {
    if (!notificationId) return;
    store.markRead(notificationId);
    activeBannerIds.delete(notificationId);
    renderAll();
    await postNotificationAction({ action: "mark_read", notificationId });
  }

  async function handleMarkUnread(notificationId) {
    if (!notificationId) return;
    store.markUnread(notificationId);
    renderAll();
    await postNotificationAction({ action: "mark_unread", notificationId });
  }

  async function handleSavePreference(key, enabled) {
    if (!key || !Object.prototype.hasOwnProperty.call(DEFAULT_PREFS, key)) return;
    preferences = { ...preferences, [key]: Boolean(enabled) };
    prefSaveMessage = "Saving…";
    if (isOpen) renderDropdown();
    const res = await postNotificationAction({ action: "save_preferences", preferences });
    if (res?.ok && res.preferences) {
      preferences = { ...DEFAULT_PREFS, ...res.preferences };
      prefSaveMessage = "Preferences saved";
    } else {
      prefSaveMessage = "Saved on this device";
    }
    renderLiveBanners();
    if (isOpen) renderDropdown();
  }

  async function handleMarkAllRead() {
    store.markAllRead();
    activeBannerIds.clear();
    renderAll();
    await postNotificationAction({ action: "mark_all_read" });
  }

  async function handleDismiss(notificationId) {
    if (!notificationId) return;
    store.dismiss(notificationId);
    activeBannerIds.delete(notificationId);
    renderAll();
    await postNotificationAction({ action: "dismiss", notificationId });
  }

  async function handleJoinFromNotification(notificationId, meetingIdOverride = "") {
    const item = notificationId ? store.getById(notificationId) : null;
    if (item) {
      store.markAlertPopped(item);
      activeBannerIds.delete(notificationId);
    }
    closeDropdown();
    if (item && !item.is_read) {
      await handleMarkRead(notificationId);
    }

    const meetingId = String(meetingIdOverride || item?.metadata?.meetingId || item?.entity_id || "");
    const knownMeeting = meetingId ? knownMeetingsById.get(meetingId) : null;
    const meetingPayload = knownMeeting || (item ? buildMeetingObjectFromNotification(item) : null);
    if (!meetingPayload || !meetingPayload.id) return;
    if (knownMeeting && knownMeeting.status !== "live") {
      renderAll();
      return;
    }

    if (typeof onJoinMeeting === "function") {
      await onJoinMeeting(meetingPayload, item);
      return;
    }
    const safeUrl = sanitizeMeetingExternalUrl(meetingPayload.external_url);
    if (safeUrl && typeof window !== "undefined") {
      window.open(safeUrl, "_blank", "noopener,noreferrer");
    }
  }

  function ingestMeetingsSnapshot(meetingsList) {
    if (!Array.isArray(meetingsList)) return;
    const seenIds = new Set();
    for (const m of meetingsList) {
      if (!m || !m.id) continue;
      seenIds.add(m.id);
      knownMeetingsById.set(m.id, m);
      if (m.status !== "live") {
        leftLiveMeetingIds.delete(m.id);
        dismissedFloatingMeetingIds.delete(m.id);
      } else if (m.can_rejoin || (m.has_joined && !m.is_in_room)) {
        leftLiveMeetingIds.add(m.id);
      }
    }
    for (const [mid, existing] of [...knownMeetingsById.entries()]) {
      if (!seenIds.has(mid) && existing?.status === "live") {
        knownMeetingsById.set(mid, { ...existing, status: "ended" });
        leftLiveMeetingIds.delete(mid);
      }
    }
  }

  function considerPoppingAlert(item, { allowRecentOnInitialLoad = false } = {}) {
    if (!item || item.event_type !== "meeting_started") return;
    if (item.is_read || item.dismissed_at) return;
    if (allowRecentOnInitialLoad) {
      const ts = Date.parse(item.metadata?.startedAt || item.created_at || "");
      if (Number.isFinite(ts) && Date.now() - ts > 4 * 60 * 60 * 1000) {
        return;
      }
    }
    if (!store.shouldPopAlert(item)) return;
    store.markAlertPopped(item);
    activeBannerIds.add(item.id);
  }

  async function syncNow({ initial = false } = {}) {
    if (!started) return;
    if (syncInFlight) return syncInFlight;

    syncInFlight = (async () => {
      try {
        const headers = await buildAuthHeaders();
        if (!headers) return;
        const querySuffix = activeView === "history" ? "&includeHistory=1" : "";
        const [notifRes, meetingsRes] = await Promise.all([
          fetch(`/api/notifications?limit=40${querySuffix}`, { method: "GET", headers }),
          fetch("/api/meetings", { method: "GET", headers }).catch(() => null),
        ]);

        if (meetingsRes && meetingsRes.ok) {
          const mData = await meetingsRes.json().catch(() => ({}));
          if (Array.isArray(mData.meetings)) {
            ingestMeetingsSnapshot(mData.meetings);
          }
        }

        const data = notifRes.ok ? await notifRes.json().catch(() => ({})) : {};
        if (notifRes.ok) {
          const rows = Array.isArray(data.notifications) ? data.notifications : [];
          if (Array.isArray(data.history)) {
            historyItems = data.history.map(normalizeNotification).filter(Boolean);
          }
          if (data.preferences && typeof data.preferences === "object") {
            preferences = { ...DEFAULT_PREFS, ...data.preferences };
          }
          const { newlyDiscovered } = store.setItems(rows);

          const candidates = initial ? store.getItems() : newlyDiscovered;
          let sawLiveMeeting = false;
          for (const item of candidates) {
            if (item.event_type === "meeting_started" && !item.is_read) {
              sawLiveMeeting = true;
              considerPoppingAlert(item, { allowRecentOnInitialLoad: initial });
            }
          }
          if (!initial && sawLiveMeeting && typeof onMeetingsChanged === "function") {
            onMeetingsChanged();
          }
        }
        renderAll();
      } catch {
        // Silent network retry on reconnect/visibility
      } finally {
        syncInFlight = null;
      }
    })();

    return syncInFlight;
  }

  function scheduleDebouncedSync(delayMs = 220) {
    if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
    syncDebounceTimer = setTimeout(() => {
      syncDebounceTimer = null;
      syncNow().catch(() => {});
    }, delayMs);
  }

  function startDegradedFallbackSync() {
    if (degradedSyncTimer) return;
    degradedSyncTimer = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      syncNow().catch(() => {});
    }, 20000);
  }

  function stopDegradedFallbackSync() {
    if (!degradedSyncTimer) return;
    clearInterval(degradedSyncTimer);
    degradedSyncTimer = null;
  }

  function teardownChannel() {
    stopDegradedFallbackSync();
    if (syncDebounceTimer) {
      clearTimeout(syncDebounceTimer);
      syncDebounceTimer = null;
    }
    if (channel && db && typeof db.removeChannel === "function") {
      try {
        db.removeChannel(channel);
      } catch {
        // Ignore cleanup errors
      }
    }
    channel = null;
    realtimeEverConnected = false;
  }

  function subscribeRealtime() {
    teardownChannel();
    if (!db || typeof db.channel !== "function" || !activeSchoolId || !activeUserId) {
      startDegradedFallbackSync();
      return;
    }

    const channelName = `sf-notifications:${activeSchoolId}:${activeUserId}:${portal}`;
    channel = db
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "school_notifications",
          filter: `recipient_user_id=eq.${activeUserId}`,
        },
        (payload) => {
          const row = payload?.new;
          if (!row) {
            if (payload?.old?.id) {
              store.dismiss(payload.old.id);
              activeBannerIds.delete(String(payload.old.id));
              renderAll();
            }
            return;
          }
          if (String(row.school_id || "") !== activeSchoolId) return;
          const { item } = store.upsertItem(row);
          if (item && item.event_type === "meeting_started" && !item.is_read) {
            considerPoppingAlert(item, { allowRecentOnInitialLoad: false });
            if (typeof onMeetingsChanged === "function") onMeetingsChanged();
          } else if (item && item.is_read) {
            activeBannerIds.delete(item.id);
          }
          renderAll();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "school_meetings",
          filter: `school_id=eq.${activeSchoolId}`,
        },
        (payload) => {
          const nextRow = payload?.new;
          if (!nextRow || !nextRow.id) return;
          const nextStatus = String(nextRow.status || "").toLowerCase();
          if (nextStatus === "ended" || nextStatus === "cancelled") {
            knownMeetingsById.set(nextRow.id, nextRow);
            leftLiveMeetingIds.delete(nextRow.id);
            dismissedFloatingMeetingIds.delete(nextRow.id);
            renderAll();
            if (typeof onMeetingsChanged === "function") onMeetingsChanged();
          } else if (nextStatus === "live") {
            scheduleDebouncedSync(200);
            if (typeof onMeetingsChanged === "function") onMeetingsChanged();
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "school_meeting_invitations",
          filter: `recipient_user_id=eq.${activeUserId}`,
        },
        (payload) => {
          const row = payload?.new;
          if (row && String(row.school_id || "") !== activeSchoolId) return;
          scheduleDebouncedSync(200);
          if (typeof onMeetingsChanged === "function") onMeetingsChanged();
        }
      )
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          stopDegradedFallbackSync();
          if (realtimeEverConnected) {
            // Reconnected after a drop — sync missed events idempotently.
            syncNow().catch(() => {});
          }
          realtimeEverConnected = true;
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          if (started) startDegradedFallbackSync();
        }
      });
  }

  // Event listeners (bound once on mount)
  function onBellClick(event) {
    event.stopPropagation();
    if (isOpen) {
      closeDropdown();
    } else {
      openDropdown();
      syncNow().catch(() => {});
    }
  }

  function onDocumentClick(event) {
    if (!isOpen) return;
    if (dropdownEl?.contains(event.target) || bellBtnEl?.contains(event.target)) return;
    closeDropdown();
  }

  function onDocumentKeyDown(event) {
    if (event.key === "Escape" && isOpen) {
      closeDropdown();
      bellBtnEl?.focus?.();
    }
  }

  function onDropdownClick(event) {
    const viewBtn = event.target.closest("[data-notif-view]");
    if (viewBtn) {
      event.preventDefault();
      activeView = viewBtn.dataset.notifView || "all";
      prefSaveMessage = "";
      renderDropdown();
      if (activeView === "history") {
        syncNow().catch(() => {});
      }
      return;
    }
    const openTabBtn = event.target.closest("[data-notif-open-tab]");
    if (openTabBtn) {
      event.preventDefault();
      const targetTab = openTabBtn.dataset.notifOpenTab || "";
      const notifId = openTabBtn.dataset.notifOpenId || "";
      if (notifId) handleMarkRead(notifId).catch(() => {});
      closeDropdown();
      if (targetTab && typeof onNavigateTab === "function") {
        onNavigateTab(targetTab);
      }
      return;
    }
    const joinBtn = event.target.closest("[data-notif-join], [data-notif-join-meeting]");
    if (joinBtn) {
      event.preventDefault();
      handleJoinFromNotification(
        joinBtn.dataset.notifJoin || "",
        joinBtn.dataset.notifJoinMeeting || ""
      ).catch(() => {});
      return;
    }
    const readBtn = event.target.closest("[data-notif-read]");
    if (readBtn) {
      event.preventDefault();
      handleMarkRead(readBtn.dataset.notifRead).catch(() => {});
      return;
    }
    const unreadBtn = event.target.closest("[data-notif-unread]");
    if (unreadBtn) {
      event.preventDefault();
      handleMarkUnread(unreadBtn.dataset.notifUnread).catch(() => {});
      return;
    }
    const dismissBtn = event.target.closest("[data-notif-dismiss]");
    if (dismissBtn) {
      event.preventDefault();
      handleDismiss(dismissBtn.dataset.notifDismiss).catch(() => {});
      return;
    }
    if (event.target.closest("[data-notif-mark-all]")) {
      event.preventDefault();
      handleMarkAllRead().catch(() => {});
      return;
    }
    if (event.target.closest("[data-notif-open-meetings]")) {
      event.preventDefault();
      closeDropdown();
      onNavigateToMeetings?.();
      return;
    }
    const extraBtn = event.target.closest("[data-notif-extra-action]");
    if (extraBtn) {
      event.preventDefault();
      closeDropdown();
      onExtraItemAction?.(extraBtn.dataset.notifExtraAction);
    }
  }

  function onDropdownChange(event) {
    const catSelect = event.target.closest("[data-notif-cat-select]");
    if (catSelect) {
      activeCategory = catSelect.value || "all";
      renderDropdown();
      return;
    }
    const prefToggle = event.target.closest("[data-notif-pref-key]");
    if (prefToggle) {
      handleSavePreference(prefToggle.dataset.notifPrefKey, prefToggle.checked).catch(() => {});
    }
  }

  function onBannerHostClick(event) {
    const joinBtn = event.target.closest("[data-banner-join-meeting], [data-banner-join]");
    if (joinBtn) {
      event.preventDefault();
      handleJoinFromNotification(
        joinBtn.dataset.bannerJoin || "",
        joinBtn.dataset.bannerJoinMeeting || ""
      ).catch(() => {});
      return;
    }
    const dismissBtn = event.target.closest("[data-banner-dismiss-meeting], [data-banner-dismiss]");
    if (dismissBtn) {
      event.preventDefault();
      // UI-only floating dismissal: NEVER declines invitation or deletes notification from Notification Centre
      const meetingId = dismissBtn.dataset.bannerDismissMeeting || "";
      const notifId = dismissBtn.dataset.bannerDismiss || "";
      if (meetingId) dismissedFloatingMeetingIds.add(meetingId);
      if (notifId) {
        store.dismissAlertBanner(notifId);
        activeBannerIds.delete(notifId);
      }
      renderLiveBanners();
    }
  }

  function onWindowOnline() {
    if (started) syncNow().catch(() => {});
  }

  function onVisibilityChange() {
    if (started && typeof document !== "undefined" && document.visibilityState === "visible") {
      syncNow().catch(() => {});
    }
  }

  bellBtnEl?.addEventListener("click", onBellClick);
  dropdownEl?.addEventListener("click", onDropdownClick);
  dropdownEl?.addEventListener("change", onDropdownChange);
  if (typeof document !== "undefined") {
    document.addEventListener("click", onDocumentClick);
    document.addEventListener("keydown", onDocumentKeyDown);
    document.addEventListener("visibilitychange", onVisibilityChange);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("online", onWindowOnline);
  }
  const initialBannerHost = ensureBannerHost();
  initialBannerHost?.addEventListener("click", onBannerHostClick);

  function start() {
    const nextSchoolId = String(getSchoolId?.() || "");
    const nextUserId = String(getUserId?.() || "");
    if (!nextSchoolId || !nextUserId) {
      stop();
      return;
    }

    const identityChanged = nextSchoolId !== activeSchoolId || nextUserId !== activeUserId;
    activeSchoolId = nextSchoolId;
    activeUserId = nextUserId;
    started = true;

    if (identityChanged) {
      let storage = null;
      try {
        storage = typeof window !== "undefined" ? window.sessionStorage : null;
      } catch {
        storage = null;
      }
      store = createNotificationStateStore({
        storage,
        storageKey: `sf_notif_alerted:${activeSchoolId}:${activeUserId}`,
      });
      activeBannerIds.clear();
      knownMeetingsById.clear();
      dismissedFloatingMeetingIds.clear();
      leftLiveMeetingIds.clear();
      activeRoomMeetingId = "";
      renderAll();
      subscribeRealtime();
      syncNow({ initial: true }).catch(() => {});
    } else {
      if (!channel) subscribeRealtime();
      syncNow({ initial: false }).catch(() => {});
    }
  }

  function stop() {
    started = false;
    activeSchoolId = "";
    activeUserId = "";
    teardownChannel();
    closeDropdown();
    activeBannerIds.clear();
    knownMeetingsById.clear();
    dismissedFloatingMeetingIds.clear();
    leftLiveMeetingIds.clear();
    activeRoomMeetingId = "";
    store.reset();
    renderAll();
  }

  function setLiveMeetings(meetingsList) {
    ingestMeetingsSnapshot(meetingsList);
    renderAll();
  }

  function setActiveRoomMeetingId(meetingId) {
    activeRoomMeetingId = String(meetingId || "");
    renderLiveBanners();
  }

  function markLeftLiveMeeting(meetingId) {
    const mid = String(meetingId || "");
    if (!mid) return;
    if (activeRoomMeetingId === mid) activeRoomMeetingId = "";
    const known = knownMeetingsById.get(mid);
    if (!known || known.status === "live") {
      leftLiveMeetingIds.add(mid);
      // Re-surface the floating rejoin banner unless the user dismisses it again
      dismissedFloatingMeetingIds.delete(mid);
      if (known) {
        knownMeetingsById.set(mid, {
          ...known,
          has_joined: true,
          is_in_room: false,
          can_rejoin: true,
        });
      }
    }
    renderAll();
  }

  return {
    start,
    stop,
    syncNow,
    setLiveMeetings,
    setActiveRoomMeetingId,
    markLeftLiveMeeting,
    refreshBadge: () => {
      updateBadge();
      if (isOpen) renderDropdown();
    },
    close: closeDropdown,
    getUnreadCount: () => store.getUnreadCount(),
  };
}
