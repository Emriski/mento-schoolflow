// SchoolFlow School-Wide Announcement Ticker (Urgent Notifications)
// - High-visibility top-of-dashboard ticker for urgent school alerts, warnings, and updates
// - Auto-rotates multiple announcements with pause-on-hover, prev/next, pause/play, detail reader, and session dismiss
// - Admins & Head Teachers can publish, archive, restore, or delete alerts with real-time broadcast across all open Staff & Parent dashboards

const DISMISS_STORAGE_PREFIX = "sf-dismissed-announcements:";

function escHtml(v) {
  return String(v ?? "").replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
  );
}

export function formatAnnouncementSeverity(sev) {
  if (sev === "urgent") return "Urgent Alert";
  if (sev === "warning") return "Important";
  return "School Notice";
}

export function formatAnnouncementAudience(aud) {
  if (aud === "staff") return "Staff Only";
  if (aud === "parents") return "Parents Only";
  return "Whole School";
}

function formatShortTime(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export function filterActiveAnnouncements(rows = [], { portal = "staff", nowMs = Date.now() } = {}) {
  const rank = { urgent: 0, warning: 1, info: 2 };
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => {
      if (!r || r.active === false) return false;
      if (r.expires_at) {
        const expMs = new Date(r.expires_at).getTime();
        if (Number.isFinite(expMs) && expMs <= nowMs) return false;
      }
      if (portal === "parent") {
        return r.audience === "all" || r.audience === "parents";
      }
      return true;
    })
    .sort((a, b) => {
      const ra = rank[a.severity] ?? 3;
      const rb = rank[b.severity] ?? 3;
      if (ra !== rb) return ra - rb;
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });
}

export function renderTickerHtml(
  items = [],
  { activeIndex = 0, paused = false, canManage = false, dismissedCount = 0, unreadCount = 0 } = {}
) {
  if (!items.length) {
    if (!canManage && dismissedCount === 0) {
      return `
        <div class="sf-ticker-idle" role="region" aria-label="School announcements">
          <div class="sf-ticker-idle-copy">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
            <span>No active school-wide alerts</span>
          </div>
          <div class="sf-ticker-actions">
            <button type="button" class="sf-ticker-btn" data-ticker-archive="1">All notices</button>
          </div>
        </div>
      `;
    }
    return `
      <div class="sf-ticker-idle" role="region" aria-label="School announcements">
        <div class="sf-ticker-idle-copy">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
          <span>${
            dismissedCount > 0
              ? `${dismissedCount} dismissed school alert${dismissedCount === 1 ? "" : "s"}`
              : "No urgent school-wide alerts active"
          }</span>
        </div>
        <div class="sf-ticker-actions">
          <button type="button" class="sf-ticker-btn" data-ticker-archive="1">All notices</button>
          ${
            dismissedCount > 0
              ? `<button type="button" class="sf-ticker-btn" data-ticker-restore="1">Show alerts</button>`
              : ""
          }
          ${
            canManage
              ? `<button type="button" class="sf-ticker-btn is-primary" data-ticker-manage="1">Post Urgent Alert</button>`
              : ""
          }
        </div>
      </div>
    `;
  }

  const safeIdx = ((activeIndex % items.length) + items.length) % items.length;
  const current = items[safeIdx];
  const sev = current.severity === "warning" ? "warning" : current.severity === "info" ? "info" : "urgent";
  const multiple = items.length > 1;
  const isLongText = (String(current.title || "").length + String(current.body || "").length) > 95;
  const archiveLabel = unreadCount > 0 ? `Notices (${unreadCount} unread)` : "All notices";

  return `
    <div class="sf-ticker is-${escHtml(sev)}${paused ? " is-paused" : ""}" role="region" aria-label="Urgent school-wide announcement ticker" aria-live="polite">
      <div class="sf-ticker-badge">
        <span class="sf-ticker-dot" aria-hidden="true"></span>
        <span>${escHtml(formatAnnouncementSeverity(sev))}</span>
      </div>

      <button type="button" class="sf-ticker-viewport" data-ticker-open="${escHtml(current.id)}" title="Click to read full announcement">
        <span class="sf-ticker-track${isLongText ? " is-marquee" : ""}">
          <span class="sf-ticker-item">
            <strong>${escHtml(current.title)}</strong>
            <span class="sf-ticker-sep" aria-hidden="true">—</span>
            <span>${escHtml(current.body)}</span>
            ${
              current.audience && current.audience !== "all"
                ? `<em class="sf-ticker-aud">(${escHtml(formatAnnouncementAudience(current.audience))})</em>`
                : ""
            }
          </span>
        </span>
      </button>

      <div class="sf-ticker-controls">
        ${
          multiple
            ? `
              <button type="button" class="sf-ticker-icon-btn" data-ticker-prev="1" aria-label="Previous announcement" title="Previous">‹</button>
              <span class="sf-ticker-count" aria-label="Announcement ${safeIdx + 1} of ${items.length}">${safeIdx + 1}/${items.length}</span>
              <button type="button" class="sf-ticker-icon-btn" data-ticker-next="1" aria-label="Next announcement" title="Next">›</button>
              <button type="button" class="sf-ticker-icon-btn" data-ticker-pause="1" aria-label="${paused ? "Resume ticker" : "Pause ticker"}" title="${paused ? "Resume" : "Pause"}">${paused ? "▶" : "❚❚"}</button>
            `
            : ""
        }
        <button type="button" class="sf-ticker-btn" data-ticker-archive="1">${escHtml(archiveLabel)}</button>
        ${
          canManage
            ? `<button type="button" class="sf-ticker-btn" data-ticker-manage="1">Manage</button>`
            : ""
        }
        <button type="button" class="sf-ticker-icon-btn" data-ticker-dismiss="${escHtml(current.id)}" aria-label="Dismiss this announcement" title="Dismiss for this session">×</button>
      </div>
    </div>
  `;
}

export function mountAnnouncementTicker({
  containerEl,
  db,
  getSchoolId,
  portal = "staff",
  getCanManage = () => false,
  getAccessToken,
  onToast,
}) {
  if (!containerEl) {
    return { refresh: async () => {}, openManager: () => {}, destroy: () => {} };
  }

  let allVisibleRows = [];
  let adminAllRows = [];
  let storageMode = "supabase";
  let activeIndex = 0;
  let paused = false;
  let hoverPaused = false;
  let rotateTimer = null;
  let realtimeChannel = null;
  let subscribedSchoolId = "";
  let activeModalEl = null;
  let destroyed = false;

  function getDismissKey() {
    const sid = getSchoolId?.() || "default";
    return `${DISMISS_STORAGE_PREFIX}${portal}:${sid}`;
  }

  function loadDismissedIds() {
    try {
      const raw = sessionStorage.getItem(getDismissKey());
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr : []);
    } catch {
      return new Set();
    }
  }

  function saveDismissedIds(set) {
    try {
      sessionStorage.setItem(getDismissKey(), JSON.stringify([...set]));
    } catch {}
  }

  function getDisplayItems() {
    const active = filterActiveAnnouncements(allVisibleRows, { portal });
    const dismissed = loadDismissedIds();
    const visible = active.filter((item) => !dismissed.has(item.id));
    const dismissedCount = active.length - visible.length;
    return { active, visible, dismissedCount };
  }

  function render() {
    if (destroyed || !containerEl) return;
    const { active, visible, dismissedCount } = getDisplayItems();
    const canManage = Boolean(getCanManage?.());
    const unreadCount = active.filter((a) => !a.is_read_by_me).length;
    if (activeIndex >= visible.length) activeIndex = 0;
    const html = renderTickerHtml(visible, {
      activeIndex,
      paused: paused || hoverPaused,
      canManage,
      dismissedCount,
      unreadCount,
    });
    containerEl.innerHTML = html;
    containerEl.classList.toggle("hidden", !html);
  }

  function startRotateTimer() {
    stopRotateTimer();
    if (typeof window === "undefined") return;
    rotateTimer = window.setInterval(() => {
      if (destroyed || paused || hoverPaused) return;
      const { visible } = getDisplayItems();
      if (visible.length <= 1) return;
      activeIndex = (activeIndex + 1) % visible.length;
      render();
    }, 7500);
  }

  function stopRotateTimer() {
    if (rotateTimer !== null && typeof window !== "undefined") {
      window.clearInterval(rotateTimer);
      rotateTimer = null;
    }
  }

  function closeModal() {
    if (activeModalEl) {
      activeModalEl.remove();
      activeModalEl = null;
      document.body.classList.remove("modal-open");
    }
  }

  async function markAnnouncementRead(id) {
    if (!id) return;
    try {
      await apiFetch("/api/announcements", { method: "POST", body: { action: "mark_read", id } });
      allVisibleRows = allVisibleRows.map((r) =>
        r.id === id
          ? {
              ...r,
              is_read_by_me: true,
              read_count: r.is_read_by_me ? r.read_count || 1 : (r.read_count || 0) + 1,
            }
          : r
      );
      render();
    } catch {
      // Ignore transient network errors when acknowledging
    }
  }

  function openDetailModal(item) {
    if (!item) return;
    closeModal();
    const sev = item.severity === "warning" ? "warning" : item.severity === "info" ? "info" : "urgent";
    const readCountText =
      getCanManage?.() && Number.isFinite(Number(item.read_count))
        ? ` · Acknowledged by ${Number(item.read_count)}`
        : "";
    const backdrop = document.createElement("div");
    backdrop.className = "sf-modal-backdrop";
    backdrop.innerHTML = `
      <div class="sf-modal sf-ann-modal" role="dialog" aria-modal="true" aria-label="${escHtml(item.title)}">
        <div class="sf-modal-head">
          <div>
            <span class="sf-ann-pill is-${escHtml(sev)}">${escHtml(formatAnnouncementSeverity(sev))}</span>
            <h2 style="margin-top:8px">${escHtml(item.title)}</h2>
            <p class="muted">Posted by ${escHtml(item.author_name || "School Administration")} · ${escHtml(formatShortTime(item.created_at))} · ${escHtml(formatAnnouncementAudience(item.audience))}${escHtml(readCountText)}</p>
          </div>
          <button type="button" class="icon-btn sf-modal-close" data-ann-close="1" aria-label="Close">×</button>
        </div>
        <p class="sf-ann-detail-body">${escHtml(item.body)}</p>
        ${
          item.expires_at
            ? `<p class="muted" style="font-size:12px;margin:10px 0 0">Expires: ${escHtml(formatShortTime(item.expires_at))}</p>`
            : ""
        }
        <div class="sf-modal-foot">
          <button type="button" class="secondary btn-sm" data-ann-open-archive="1">All notices</button>
          ${
            getCanManage?.()
              ? `<button type="button" class="secondary btn-sm" data-ann-open-mgr="1">Manage Alerts</button>`
              : ""
          }
          <button type="button" class="btn-sm" data-ann-ack="${escHtml(item.id)}">${
            item.is_read_by_me ? "Acknowledged ✓" : "Acknowledge & Close"
          }</button>
        </div>
      </div>
    `;
    backdrop.addEventListener("click", async (e) => {
      if (e.target === backdrop || e.target.closest("[data-ann-close]")) {
        closeModal();
        return;
      }
      const ackBtn = e.target.closest("[data-ann-ack]");
      if (ackBtn) {
        const id = ackBtn.dataset.annAck;
        ackBtn.disabled = true;
        if (!item.is_read_by_me) await markAnnouncementRead(id);
        closeModal();
        return;
      }
      if (e.target.closest("[data-ann-open-archive]")) {
        openArchiveDrawer();
        return;
      }
      if (e.target.closest("[data-ann-open-mgr]")) {
        openManager();
      }
    });
    document.body.appendChild(backdrop);
    document.body.classList.add("modal-open");
    activeModalEl = backdrop;
  }

  async function openArchiveDrawer() {
    closeModal();
    const backdrop = document.createElement("div");
    backdrop.className = "sf-modal-backdrop";
    backdrop.innerHTML = `
      <div class="sf-modal sf-ann-modal sf-ann-mgr-modal" role="dialog" aria-modal="true" aria-label="School announcements history">
        <div class="sf-modal-head">
          <div>
            <h2>School Announcements &amp; Notices</h2>
            <p class="muted">Review current and past notices for your portal and mark notices as acknowledged.</p>
          </div>
          <button type="button" class="icon-btn sf-modal-close" data-ann-close="1" aria-label="Close">×</button>
        </div>
        <div id="sfAnnArchiveList" class="sf-ann-mgr-list"><p class="muted">Loading notices…</p></div>
        <div class="sf-modal-foot">
          ${
            getCanManage?.()
              ? `<button type="button" class="secondary btn-sm" data-ann-open-mgr="1">Post / Manage Alerts</button>`
              : ""
          }
          <button type="button" class="btn-sm" data-ann-close="1">Close</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);
    document.body.classList.add("modal-open");
    activeModalEl = backdrop;

    const listEl = backdrop.querySelector("#sfAnnArchiveList");
    let archiveRows = [];

    function renderArchive() {
      if (!listEl) return;
      if (!archiveRows.length) {
        listEl.innerHTML = `<p class="muted">No school notices have been posted yet.</p>`;
        return;
      }
      const canManage = Boolean(getCanManage?.());
      listEl.innerHTML = archiveRows
        .map((a) => {
          const isExpired = a.expires_at && new Date(a.expires_at).getTime() <= Date.now();
          const stateText = a.active === false ? "Archived" : isExpired ? "Expired" : "Active";
          const readInfo = canManage ? ` · Seen by ${Number(a.read_count || 0)}` : "";
          return `
            <div class="sf-ann-mgr-item${a.active === false || isExpired ? " is-inactive" : ""}">
              <div class="sf-ann-mgr-copy">
                <div class="sf-ann-mgr-meta">
                  <span class="sf-ann-pill is-${escHtml(a.severity || "info")}">${escHtml(formatAnnouncementSeverity(a.severity))}</span>
                  <span class="sf-ann-state">${escHtml(stateText)}</span>
                  <small>${escHtml(formatAnnouncementAudience(a.audience))} · ${escHtml(formatShortTime(a.created_at))}${escHtml(readInfo)}</small>
                </div>
                <strong>${escHtml(a.title)}</strong>
                <p>${escHtml(a.body)}</p>
              </div>
              <div class="sf-ann-mgr-btns">
                ${
                  a.is_read_by_me
                    ? `<span class="status">Read ✓</span>`
                    : `<button type="button" class="secondary btn-sm" data-ann-archive-ack="${escHtml(a.id)}">Acknowledge</button>`
                }
              </div>
            </div>
          `;
        })
        .join("");
    }

    backdrop.addEventListener("click", async (e) => {
      if (e.target === backdrop || e.target.closest("[data-ann-close]")) {
        closeModal();
        return;
      }
      if (e.target.closest("[data-ann-open-mgr]")) {
        openManager();
        return;
      }
      const ackBtn = e.target.closest("button[data-ann-archive-ack]");
      if (ackBtn) {
        const id = ackBtn.dataset.annArchiveAck;
        ackBtn.disabled = true;
        await markAnnouncementRead(id);
        archiveRows = archiveRows.map((r) =>
          r.id === id ? { ...r, is_read_by_me: true, read_count: (r.read_count || 0) + 1 } : r
        );
        renderArchive();
      }
    });

    try {
      const json = await apiFetch("/api/announcements?includeArchive=1");
      archiveRows = Array.isArray(json.announcements) ? json.announcements : [];
      renderArchive();
    } catch (err) {
      if (listEl) listEl.innerHTML = `<p class="muted">${escHtml(err.message || "Could not load notices.")}</p>`;
    }
  }

  async function apiFetch(url, { method = "GET", body } = {}) {
    const token = await getAccessToken?.();
    const sid = getSchoolId?.() || "";
    if (!token || !sid) throw new Error("Sign in is required.");
    const res = await fetch(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        "x-schoolflow-school-id": sid,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || "Announcement request failed.");
    return json;
  }

  function broadcastChange() {
    if (!realtimeChannel) return;
    realtimeChannel
      .send({
        type: "broadcast",
        event: "announcement:changed",
        payload: { ts: Date.now() },
      })
      .catch(() => {});
  }

  async function openManager() {
    if (!getCanManage?.()) return;
    closeModal();

    const backdrop = document.createElement("div");
    backdrop.className = "sf-modal-backdrop";
    backdrop.innerHTML = `
      <div class="sf-modal sf-ann-modal sf-ann-mgr-modal" role="dialog" aria-modal="true" aria-label="Manage school-wide urgent announcements">
        <div class="sf-modal-head">
          <div>
            <h2>School-Wide Announcement Ticker</h2>
            <p class="muted">Broadcast urgent notifications to the top of Staff and Parent dashboards in real time.</p>
          </div>
          <button type="button" class="icon-btn sf-modal-close" data-ann-close="1" aria-label="Close">×</button>
        </div>

        <form id="sfAnnForm" class="sf-ann-form">
          <div class="field">
            <label for="sfAnnTitle">Headline</label>
            <input id="sfAnnTitle" type="text" maxlength="120" required placeholder="e.g., Early Dismissal Today at 1:30 PM">
          </div>
          <div class="field">
            <label for="sfAnnBody">Message details</label>
            <textarea id="sfAnnBody" rows="2" maxlength="400" required placeholder="Share clear instructions for staff and parents…"></textarea>
          </div>
          <div class="sf-ann-form-row">
            <div class="field">
              <label for="sfAnnSeverity">Priority</label>
              <select id="sfAnnSeverity">
                <option value="urgent" selected>Urgent Alert (Red)</option>
                <option value="warning">Important Notice (Amber)</option>
                <option value="info">School Update (Blue)</option>
              </select>
            </div>
            <div class="field">
              <label for="sfAnnAudience">Show to</label>
              <select id="sfAnnAudience">
                <option value="all" selected>Whole School (Staff &amp; Parents)</option>
                <option value="parents">Parents Only</option>
                <option value="staff">Staff Only</option>
              </select>
            </div>
            <div class="field">
              <label for="sfAnnExpiry">Auto-expire</label>
              <select id="sfAnnExpiry">
                <option value="6">In 6 hours</option>
                <option value="24" selected>In 24 hours</option>
                <option value="72">In 3 days</option>
                <option value="168">In 7 days</option>
                <option value="">Until archived</option>
              </select>
            </div>
          </div>
          <div class="row-tight" style="justify-content:space-between;margin-top:4px">
            <span id="sfAnnFormStatus" class="status-meta"></span>
            <button id="sfAnnPublishBtn" type="submit" class="btn-sm">Broadcast Now</button>
          </div>
        </form>

        <div class="sf-ann-mgr-list-head">
          <strong>Recent announcements</strong>
          <small id="sfAnnStorageNote" class="muted"></small>
        </div>
        <div id="sfAnnMgrList" class="sf-ann-mgr-list">
          <p class="muted">Loading announcements…</p>
        </div>
      </div>
    `;

    document.body.appendChild(backdrop);
    document.body.classList.add("modal-open");
    activeModalEl = backdrop;

    const listEl = backdrop.querySelector("#sfAnnMgrList");
    const statusEl = backdrop.querySelector("#sfAnnFormStatus");
    const storageNoteEl = backdrop.querySelector("#sfAnnStorageNote");
    const formEl = backdrop.querySelector("#sfAnnForm");
    const pubBtn = backdrop.querySelector("#sfAnnPublishBtn");

    async function loadAdminList() {
      try {
        const json = await apiFetch("/api/announcements?manage=1");
        adminAllRows = Array.isArray(json.announcements) ? json.announcements : [];
        storageMode = json.storage || "supabase";
        if (storageNoteEl) {
          storageNoteEl.textContent =
            storageMode === "preview_fallback"
              ? "Preview memory mode (apply announcements SQL migration to persist in Postgres)"
              : "";
        }
        renderAdminList();
      } catch (err) {
        if (listEl) listEl.innerHTML = `<p class="muted">${escHtml(err.message || "Could not load announcements.")}</p>`;
      }
    }

    function renderAdminList() {
      if (!listEl) return;
      if (!adminAllRows.length) {
        listEl.innerHTML = `<p class="muted">No school-wide announcements posted yet.</p>`;
        return;
      }
      listEl.innerHTML = adminAllRows
        .map((a) => {
          const isExpired = a.expires_at && new Date(a.expires_at).getTime() <= Date.now();
          const stateText = !a.active ? "Archived" : isExpired ? "Expired" : "Live";
          return `
            <div class="sf-ann-mgr-item${!a.active || isExpired ? " is-inactive" : ""}">
              <div class="sf-ann-mgr-copy">
                <div class="sf-ann-mgr-meta">
                  <span class="sf-ann-pill is-${escHtml(a.severity || "info")}">${escHtml(formatAnnouncementSeverity(a.severity))}</span>
                  <span class="sf-ann-state">${escHtml(stateText)}</span>
                  <small>${escHtml(formatAnnouncementAudience(a.audience))} · ${escHtml(formatShortTime(a.created_at))} · Seen by ${Number(a.read_count || 0)}</small>
                </div>
                <strong>${escHtml(a.title)}</strong>
                <p>${escHtml(a.body)}</p>
              </div>
              <div class="sf-ann-mgr-btns">
                ${
                  a.active
                    ? `<button type="button" class="secondary btn-sm" data-ann-action="archive" data-ann-id="${escHtml(a.id)}">Archive</button>`
                    : `<button type="button" class="secondary btn-sm" data-ann-action="restore" data-ann-id="${escHtml(a.id)}">Restore</button>`
                }
                <button type="button" class="secondary btn-sm" data-ann-action="delete" data-ann-id="${escHtml(a.id)}">Delete</button>
              </div>
            </div>
          `;
        })
        .join("");
    }

    formEl.addEventListener("submit", async (e) => {
      e.preventDefault();
      const title = (backdrop.querySelector("#sfAnnTitle")?.value || "").trim();
      const body = (backdrop.querySelector("#sfAnnBody")?.value || "").trim();
      const severity = backdrop.querySelector("#sfAnnSeverity")?.value || "urgent";
      const audience = backdrop.querySelector("#sfAnnAudience")?.value || "all";
      const expiresInHours = backdrop.querySelector("#sfAnnExpiry")?.value || "";
      if (title.length < 2 || body.length < 2) {
        if (statusEl) statusEl.textContent = "Enter both a headline and message.";
        return;
      }
      if (pubBtn) pubBtn.disabled = true;
      if (statusEl) statusEl.textContent = "Broadcasting…";
      try {
        await apiFetch("/api/announcements", {
          method: "POST",
          body: { action: "create", title, body, severity, audience, expiresInHours },
        });
        formEl.reset();
        if (statusEl) statusEl.textContent = "Alert broadcast live!";
        broadcastChange();
        await Promise.all([refresh(), loadAdminList()]);
        onToast?.("School-wide announcement published to the dashboard ticker.", {
          type: "success",
          title: "Announcement Live",
        });
      } catch (err) {
        if (statusEl) statusEl.textContent = err.message || "Could not publish announcement.";
      } finally {
        if (pubBtn) pubBtn.disabled = false;
      }
    });

    backdrop.addEventListener("click", async (e) => {
      if (e.target === backdrop || e.target.closest("[data-ann-close]")) {
        closeModal();
        return;
      }
      const actBtn = e.target.closest("button[data-ann-action]");
      if (!actBtn) return;
      const action = actBtn.dataset.annAction;
      const id = actBtn.dataset.annId;
      actBtn.disabled = true;
      try {
        await apiFetch("/api/announcements", { method: "POST", body: { action, id } });
        broadcastChange();
        await Promise.all([refresh(), loadAdminList()]);
        onToast?.(
          action === "delete"
            ? "Announcement deleted."
            : action === "archive"
              ? "Announcement archived from ticker."
              : "Announcement restored to ticker.",
          { type: "info", title: "Announcements" }
        );
      } catch (err) {
        if (statusEl) statusEl.textContent = err.message || "Action failed.";
      } finally {
        actBtn.disabled = false;
      }
    });

    await loadAdminList();
  }

  function ensureRealtimeSubscription() {
    const sid = getSchoolId?.() || "";
    if (!db || !sid || sid === subscribedSchoolId) return;
    if (realtimeChannel) {
      try {
        db.removeChannel(realtimeChannel);
      } catch {}
      realtimeChannel = null;
    }
    subscribedSchoolId = sid;
    realtimeChannel = db
      .channel(`sf-school-announcements-${sid}`)
      .on("broadcast", { event: "announcement:changed" }, () => {
        refresh().catch(() => {});
      })
      .subscribe();
  }

  async function refresh() {
    if (destroyed) return;
    const sid = getSchoolId?.() || "";
    const token = await getAccessToken?.();
    if (!sid || !token) {
      allVisibleRows = [];
      render();
      return;
    }
    ensureRealtimeSubscription();
    try {
      const json = await apiFetch("/api/announcements");
      allVisibleRows = Array.isArray(json.announcements) ? json.announcements : [];
      storageMode = json.storage || "supabase";
    } catch {
      allVisibleRows = [];
    }
    render();
  }

  // Container interactions
  const onClick = (e) => {
    if (e.target.closest("[data-ticker-manage]")) {
      openManager();
      return;
    }
    if (e.target.closest("[data-ticker-archive]")) {
      openArchiveDrawer();
      return;
    }
    if (e.target.closest("[data-ticker-prev]")) {
      const { visible } = getDisplayItems();
      if (visible.length > 1) {
        activeIndex = (activeIndex - 1 + visible.length) % visible.length;
        render();
      }
      return;
    }
    if (e.target.closest("[data-ticker-next]")) {
      const { visible } = getDisplayItems();
      if (visible.length > 1) {
        activeIndex = (activeIndex + 1) % visible.length;
        render();
      }
      return;
    }
    if (e.target.closest("[data-ticker-pause]")) {
      paused = !paused;
      render();
      return;
    }
    const dismissBtn = e.target.closest("[data-ticker-dismiss]");
    if (dismissBtn) {
      const id = dismissBtn.dataset.tickerDismiss;
      const set = loadDismissedIds();
      if (id) set.add(id);
      saveDismissedIds(set);
      render();
      return;
    }
    if (e.target.closest("[data-ticker-restore]")) {
      saveDismissedIds(new Set());
      activeIndex = 0;
      render();
      return;
    }
    const openBtn = e.target.closest("[data-ticker-open]");
    if (openBtn) {
      const id = openBtn.dataset.tickerOpen;
      const found = allVisibleRows.find((r) => r.id === id);
      if (found) openDetailModal(found);
    }
  };

  const onEnter = () => {
    hoverPaused = true;
    containerEl.querySelector(".sf-ticker")?.classList.add("is-paused");
  };
  const onLeave = () => {
    hoverPaused = false;
    if (!paused) containerEl.querySelector(".sf-ticker")?.classList.remove("is-paused");
  };
  const onKeyDown = (e) => {
    if (e.key === "Escape" && activeModalEl) closeModal();
  };

  containerEl.addEventListener("click", onClick);
  containerEl.addEventListener("mouseenter", onEnter);
  containerEl.addEventListener("mouseleave", onLeave);
  containerEl.addEventListener("focusin", onEnter);
  containerEl.addEventListener("focusout", onLeave);
  document.addEventListener("keydown", onKeyDown);
  startRotateTimer();

  return {
    refresh,
    openManager,
    clear() {
      allVisibleRows = [];
      adminAllRows = [];
      if (realtimeChannel && db) {
        try {
          db.removeChannel(realtimeChannel);
        } catch {}
        realtimeChannel = null;
        subscribedSchoolId = "";
      }
      closeModal();
      render();
    },
    destroy() {
      destroyed = true;
      stopRotateTimer();
      closeModal();
      if (realtimeChannel && db) {
        try {
          db.removeChannel(realtimeChannel);
        } catch {}
        realtimeChannel = null;
      }
      containerEl.removeEventListener("click", onClick);
      containerEl.removeEventListener("mouseenter", onEnter);
      containerEl.removeEventListener("mouseleave", onLeave);
      containerEl.removeEventListener("focusin", onEnter);
      containerEl.removeEventListener("focusout", onLeave);
      document.removeEventListener("keydown", onKeyDown);
    },
  };
}
