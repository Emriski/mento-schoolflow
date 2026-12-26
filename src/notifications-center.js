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

function normalizeNotification(row) {
  if (!row || typeof row !== "object") return null;
  const id = String(row.id || "").trim();
  if (!id) return null;
  const meta = row.metadata && typeof row.metadata === "object" ? row.metadata : {};
  return {
    id,
    school_id: String(row.school_id || ""),
    recipient_user_id: String(row.recipient_user_id || ""),
    event_type: String(row.event_type || "general"),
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
    audience: String(meta.audience || "school_community"),
    class_name: String(meta.className || ""),
    external_url: sanitizeMeetingExternalUrl(meta.externalUrl || ""),
    status: "live",
    started_at: meta.startedAt || notification?.created_at || null,
    scheduled_for: meta.scheduledFor || null,
  };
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
    const alerts = store.getActiveLiveMeetingAlerts(activeBannerIds).slice(0, 2);
    if (!alerts.length) {
      host.innerHTML = "";
      host.classList.add("hidden");
      return;
    }
    host.classList.remove("hidden");
    host.innerHTML = alerts
      .map((item) => {
        const meta = item.metadata || {};
        const title = String(meta.meetingTitle || item.title || "Meeting started");
        const hostName = String(meta.hostName || "School Host");
        const callMode = String(meta.callMode || "video") === "audio" ? "Audio call" : "Video call";
        const classTag = meta.className ? ` · ${meta.className}` : "";
        const startedTime = formatClockTime(meta.startedAt || item.created_at);
        return `
          <div class="sf-live-alert-card" role="alert" data-notif-banner-id="${escapeHtml(item.id)}">
            <div class="sf-live-alert-top">
              <span class="sf-live-alert-pill"><span class="sf-live-alert-dot" aria-hidden="true"></span>LIVE MEETING</span>
              <button type="button" class="sf-live-alert-close" data-banner-dismiss="${escapeHtml(item.id)}" aria-label="Dismiss alert">&times;</button>
            </div>
            <div class="sf-live-alert-title">${escapeHtml(title)}</div>
            <div class="sf-live-alert-meta">
              Started by <strong>${escapeHtml(hostName)}</strong> · ${escapeHtml(callMode)}${escapeHtml(classTag)}${startedTime ? ` · ${escapeHtml(startedTime)}` : ""}
            </div>
            <div class="sf-live-alert-actions">
              <button type="button" class="sf-live-alert-join" data-banner-join="${escapeHtml(item.id)}">
                Join Meeting
              </button>
              <button type="button" class="sf-live-alert-later" data-banner-dismiss="${escapeHtml(item.id)}">
                Later
              </button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function renderDropdown() {
    if (!dropdownEl) return;
    const items = store.getItems();
    const unreadCount = store.getUnreadCount();
    const extraHtml = typeof renderExtraItemsHtml === "function" ? String(renderExtraItemsHtml() || "") : "";

    const itemsHtml = items.length
      ? items
          .map((item) => {
            const isMeeting = item.event_type === "meeting_started";
            const meta = item.metadata || {};
            const hostName = meta.hostName ? `Organizer: ${meta.hostName}` : "";
            const callLabel =
              isMeeting && meta.callMode
                ? String(meta.callMode) === "audio"
                  ? "Audio"
                  : "Video"
                : "";
            const timeText = formatRelativeTime(item.created_at);

            return `
              <article class="sf-notif-item${item.is_read ? "" : " is-unread"}" data-notif-id="${escapeHtml(item.id)}">
                <div class="sf-notif-item-head">
                  <div class="sf-notif-item-title-wrap">
                    ${item.is_read ? "" : '<span class="sf-notif-unread-dot" aria-hidden="true"></span>'}
                    ${isMeeting ? '<span class="sf-notif-live-tag">LIVE</span>' : ""}
                    <strong class="sf-notif-item-title">${escapeHtml(item.title)}</strong>
                  </div>
                  <span class="sf-notif-time">${escapeHtml(timeText)}</span>
                </div>
                ${item.body ? `<p class="sf-notif-item-body">${escapeHtml(item.body)}</p>` : ""}
                ${
                  hostName || callLabel || meta.className
                    ? `<div class="sf-notif-item-meta">${escapeHtml(
                        [hostName, callLabel ? `${callLabel} call` : "", meta.className || ""]
                          .filter(Boolean)
                          .join(" · ")
                      )}</div>`
                    : ""
                }
                <div class="sf-notif-item-actions">
                  ${
                    isMeeting
                      ? `<button type="button" class="sf-notif-btn-primary" data-notif-join="${escapeHtml(item.id)}">Join Meeting</button>`
                      : ""
                  }
                  ${
                    !item.is_read
                      ? `<button type="button" class="sf-notif-btn-ghost" data-notif-read="${escapeHtml(item.id)}">Mark read</button>`
                      : ""
                  }
                  <button type="button" class="sf-notif-btn-ghost" data-notif-dismiss="${escapeHtml(item.id)}">Dismiss</button>
                </div>
              </article>
            `;
          })
          .join("")
      : `<div class="sf-notif-empty">
           <strong>You're all caught up</strong>
           <span>Live meetings and school alerts will appear here immediately.</span>
         </div>`;

    dropdownEl.innerHTML = `
      <div class="sf-notif-header">
        <div class="sf-notif-header-title">
          <strong>Notifications</strong>
          ${unreadCount > 0 ? `<span class="sf-notif-count-pill">${unreadCount} unread</span>` : ""}
        </div>
        <div class="sf-notif-header-actions">
          ${
            unreadCount > 0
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
      ${extraHtml ? `<div class="sf-notif-extra">${extraHtml}</div>` : ""}
      <div class="sf-notif-list">${itemsHtml}</div>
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

  async function handleJoinFromNotification(notificationId) {
    const item = store.getById(notificationId);
    if (!item) return;
    store.markAlertPopped(item);
    activeBannerIds.delete(notificationId);
    closeDropdown();
    await handleMarkRead(notificationId);

    const meetingPayload = buildMeetingObjectFromNotification(item);
    if (typeof onJoinMeeting === "function") {
      await onJoinMeeting(meetingPayload, item);
      return;
    }
    const safeUrl = sanitizeMeetingExternalUrl(meetingPayload.external_url);
    if (safeUrl && typeof window !== "undefined") {
      window.open(safeUrl, "_blank", "noopener,noreferrer");
    }
  }

  function considerPoppingAlert(item, { allowRecentOnInitialLoad = false } = {}) {
    if (!item || item.event_type !== "meeting_started") return;
    if (item.is_read || item.dismissed_at) return;
    if (allowRecentOnInitialLoad) {
      // On initial portal load after a meeting has started, pop the banner if it started
      // within the last 4 hours and hasn't already been popped in this browser session.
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
        const res = await fetch("/api/notifications?limit=40", {
          method: "GET",
          headers,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return;

        const rows = Array.isArray(data.notifications) ? data.notifications : [];
        const { newlyDiscovered } = store.setItems(rows);

        const candidates = initial ? store.getItems() : newlyDiscovered;
        let sawLiveMeeting = false;
        for (const item of candidates) {
          if (item.event_type === "meeting_started" && !item.is_read) {
            sawLiveMeeting = true;
            considerPoppingAlert(item, { allowRecentOnInitialLoad: initial });
          }
        }
        renderAll();
        if (!initial && sawLiveMeeting && typeof onMeetingsChanged === "function") {
          onMeetingsChanged();
        }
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
          if (!nextRow) return;
          if (String(nextRow.status || "").toLowerCase() === "live") {
            scheduleDebouncedSync(250);
            if (typeof onMeetingsChanged === "function") onMeetingsChanged();
          } else if (payload?.old?.status === "live" && nextRow.status !== "live") {
            if (typeof onMeetingsChanged === "function") onMeetingsChanged();
          }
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
    const joinBtn = event.target.closest("[data-notif-join]");
    if (joinBtn) {
      event.preventDefault();
      handleJoinFromNotification(joinBtn.dataset.notifJoin).catch(() => {});
      return;
    }
    const readBtn = event.target.closest("[data-notif-read]");
    if (readBtn) {
      event.preventDefault();
      handleMarkRead(readBtn.dataset.notifRead).catch(() => {});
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

  function onBannerHostClick(event) {
    const joinBtn = event.target.closest("[data-banner-join]");
    if (joinBtn) {
      event.preventDefault();
      handleJoinFromNotification(joinBtn.dataset.bannerJoin).catch(() => {});
      return;
    }
    const dismissBtn = event.target.closest("[data-banner-dismiss]");
    if (dismissBtn) {
      event.preventDefault();
      const id = dismissBtn.dataset.bannerDismiss;
      store.dismissAlertBanner(id);
      activeBannerIds.delete(id);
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
      const storage = typeof window !== "undefined" ? window.sessionStorage : null;
      store = createNotificationStateStore({
        storage,
        storageKey: `sf_notif_alerted:${activeSchoolId}:${activeUserId}`,
      });
      activeBannerIds.clear();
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
    store.reset();
    renderAll();
  }

  return {
    start,
    stop,
    syncNow,
    refreshBadge: () => {
      updateBadge();
      if (isOpen) renderDropdown();
    },
    close: closeDropdown,
    getUnreadCount: () => store.getUnreadCount(),
  };
}
