// SchoolFlow Radio — Staff Walkie-Talkie Interface, Persistent Alert Bar & Group/Retention Modals
// Clean institutional design: hairline surfaces, tabular timers, zero static pill clutter,
// microphone activated strictly during intentional PTT or explicit Voice Message recording.

import { createRadioEngine } from "./radio-engine.js";
import {
  formatAvailabilityLabel,
  formatRadioDurationMs,
  formatRadioRoleLabel,
  formatTeacherBroadcastAudienceLabel,
  getTeacherAudienceForChannelCategory,
  isFloorLockActive,
  isRadioTeacherRole,
  isTeacherAudienceCategory,
} from "./radio-utils.js";

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
  );
}

function initialsOf(name) {
  const parts = String(name || "ST")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatClock(iso) {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function mountSchoolFlowRadio({
  containerEl,
  topNavBtnEl,
  emergencyHostEl,
  db,
  getSchoolId,
  getUserId,
  getAccessToken,
  onNavigateToRadio,
  onToast,
} = {}) {
  let activeRailTab = "channels"; // 'channels' | 'directory'
  let directoryRoleFilter = "all"; // 'all' | 'teachers'
  let mobileRailOpen = false;
  let searchQuery = "";
  let emergencyArmed = false;
  let lastError = null; // { message, code, canRetry, peerName }
  let incomingAlert = null; // { channelId, channelName, speakerName, isEmergency, overrideDnd }
  let modalMode = ""; // '' | 'create_group' | 'manage_members' | 'settings'
  let pttTimerInterval = null;
  let pttElapsedMs = 0;
  let voiceNoteTimerInterval = null;
  let voiceNoteElapsedMs = 0;
  let playingMessageId = "";
  let activeAudioEl = null;
  let autoPlayUnreadQueue = false;
  const PLAYBACK_RATES = [1, 1.25, 1.5];
  let playbackRate = (() => {
    try {
      const saved = Number(window.localStorage?.getItem("sf_radio_playback_rate"));
      return PLAYBACK_RATES.includes(saved) ? saved : 1;
    } catch {
      return 1;
    }
  })();

  const engine = createRadioEngine({
    db,
    getSchoolId,
    getUserId,
    getAccessToken,
    onStateChange: () => renderAll(),
    onError: (message, details = {}) => {
      lastError = {
        message,
        code: details.code || "",
        canRetry: Boolean(details.canRetry),
        peerName: details.payload?.peerName || "",
      };
      renderAll();
      if (typeof onToast === "function") {
        onToast(message, { type: "error", title: "SchoolFlow Radio" });
      }
    },
    onIncomingBroadcast: (payload) => {
      incomingAlert = payload;
      renderEmergencyBanner();
      if (typeof onToast === "function") {
        const audSuffix = payload.broadcastAudienceLabel
          ? ` (Audience: ${payload.broadcastAudienceLabel})`
          : "";
        onToast(
          payload.isEmergency
            ? `Emergency Broadcast from ${payload.speakerName}`
            : `${payload.speakerName} is speaking on ${payload.channelName}${audSuffix}`,
          {
            type: payload.isEmergency ? "error" : "info",
            title: payload.isEmergency ? "Emergency School Broadcast" : "SchoolFlow Radio",
          }
        );
      }
    },
    onVoiceMessageReceived: (payload) => {
      if (payload.isEmergency || isTeacherAudienceCategory(payload.channelCategory)) {
        incomingAlert = {
          channelId: payload.channelId,
          channelName: payload.channelName || (payload.isEmergency ? "School-Wide Broadcast" : "Teacher Broadcast"),
          speakerName: payload.senderName || "Staff Member",
          broadcastAudience: payload.broadcastAudience || "",
          broadcastAudienceLabel:
            payload.broadcastAudienceLabel || formatTeacherBroadcastAudienceLabel(payload.broadcastAudience) || "",
          isEmergency: Boolean(payload.isEmergency),
          overrideDnd: Boolean(payload.isEmergency),
          messageId: payload.messageId,
        };
        renderEmergencyBanner();
      }
    },
    onAutoplayBlocked: (meta = {}) => {
      lastError = {
        message: "Browser paused incoming audio. Tap 'Enable Audio' to listen immediately.",
        code: "AUTOPLAY_BLOCKED",
        canRetry: false,
      };
      if (!incomingAlert) {
        incomingAlert = {
          channelId: meta?.channelId || "",
          channelName: meta?.channelName || "SchoolFlow Radio",
          speakerName: meta?.fromName || "Staff Member",
          isEmergency: Boolean(meta?.isEmergency),
          overrideDnd: Boolean(meta?.isEmergency),
          messageId: meta?.messageId || "",
          autoplayBlocked: true,
        };
      } else {
        incomingAlert = { ...incomingAlert, autoplayBlocked: true };
      }
      renderAll();
    },
  });

  function clearError() {
    lastError = null;
    renderAll();
  }

  function startPttClock() {
    stopPttClock();
    pttElapsedMs = 0;
    const started = Date.now();
    pttTimerInterval = window.setInterval(() => {
      pttElapsedMs = Date.now() - started;
      const el = containerEl?.querySelector("#sfRadioPttTimer");
      if (el) el.textContent = formatRadioDurationMs(pttElapsedMs);
    }, 250);
  }

  function stopPttClock() {
    if (pttTimerInterval) {
      window.clearInterval(pttTimerInterval);
      pttTimerInterval = null;
    }
    pttElapsedMs = 0;
  }

  function startVoiceNoteClock() {
    stopVoiceNoteClock();
    voiceNoteElapsedMs = 0;
    const started = Date.now();
    voiceNoteTimerInterval = window.setInterval(() => {
      voiceNoteElapsedMs = Date.now() - started;
      const el = containerEl?.querySelector("#sfRadioRecTimer");
      if (el) el.textContent = `${formatRadioDurationMs(voiceNoteElapsedMs)} / 02:00`;
    }, 250);
  }

  function stopVoiceNoteClock() {
    if (voiceNoteTimerInterval) {
      window.clearInterval(voiceNoteTimerInterval);
      voiceNoteTimerInterval = null;
    }
    voiceNoteElapsedMs = 0;
  }

  function cyclePlaybackRate() {
    const idx = PLAYBACK_RATES.indexOf(playbackRate);
    playbackRate = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    try {
      window.localStorage?.setItem("sf_radio_playback_rate", String(playbackRate));
    } catch {}
    if (activeAudioEl) {
      try {
        activeAudioEl.playbackRate = playbackRate;
      } catch {}
    }
    renderAll();
  }

  function getNextUnreadMessageId(afterMessageId = "") {
    const snap = engine.getSnapshot();
    const unreadChronological = [...(snap.activeMessages || [])]
      .filter((m) => !m.listened && m.id !== afterMessageId)
      .sort((a, b) => Date.parse(a.created_at || 0) - Date.parse(b.created_at || 0));
    return unreadChronological[0]?.id || "";
  }

  async function handlePlayMessage(messageId, { continueUnreadQueue = false } = {}) {
    if (playingMessageId === messageId && activeAudioEl) {
      activeAudioEl.pause();
      playingMessageId = "";
      activeAudioEl = null;
      autoPlayUnreadQueue = false;
      renderAll();
      return;
    }
    if (activeAudioEl) {
      activeAudioEl.pause();
      activeAudioEl = null;
    }
    autoPlayUnreadQueue = Boolean(continueUnreadQueue);
    try {
      const resp = await engine.playSignedVoiceMessage(messageId, { auto: false, skipLocalPlay: true });
      if (!resp?.playbackUrl) {
        autoPlayUnreadQueue = false;
        return;
      }
      const audio = new Audio(resp.playbackUrl);
      try {
        audio.playbackRate = playbackRate;
      } catch {}
      activeAudioEl = audio;
      playingMessageId = messageId;
      audio.onended = () => {
        const finishedId = playingMessageId;
        playingMessageId = "";
        activeAudioEl = null;
        if (autoPlayUnreadQueue) {
          const nextId = getNextUnreadMessageId(finishedId);
          if (nextId) {
            handlePlayMessage(nextId, { continueUnreadQueue: true }).catch(() => {
              autoPlayUnreadQueue = false;
              renderAll();
            });
            return;
          }
          autoPlayUnreadQueue = false;
        }
        renderAll();
      };
      audio.onerror = () => {
        playingMessageId = "";
        activeAudioEl = null;
        autoPlayUnreadQueue = false;
        lastError = { message: "Audio clip could not be played on this device.", code: "PLAYBACK_ERROR" };
        renderAll();
      };
      await audio.play();
      renderAll();
    } catch (err) {
      playingMessageId = "";
      autoPlayUnreadQueue = false;
      lastError = { message: err?.message || "Could not load secure audio clip.", code: "PLAYBACK_ERROR" };
      renderAll();
    }
  }

  function renderTopNavIndicator(snap) {
    if (!topNavBtnEl) return;
    const anyLive = snap.channels.some((c) => isFloorLockActive(c.lock));
    const totalUnread = snap.channels.reduce((sum, c) => sum + (Number(c.unread_voice_count) || 0), 0);
    topNavBtnEl.classList.toggle("is-radio-live", Boolean(anyLive || snap.transmitting));
    const badge = topNavBtnEl.querySelector(".sf-radio-top-badge");
    if (badge) {
      badge.textContent = anyLive ? "LIVE" : totalUnread > 9 ? "9+" : String(totalUnread);
      badge.classList.toggle("hidden", !anyLive && totalUnread === 0);
    }
  }

  function renderEmergencyBanner() {
    if (!emergencyHostEl) return;
    const snap = engine.getSnapshot();
    const liveBroadcast = snap.channels.find(
      (c) =>
        (c.channel_type === "broadcast" || isTeacherAudienceCategory(c.channel_category)) &&
        !(c.channel_category === "teacher_admins" && snap.me?.role === "teacher") &&
        isFloorLockActive(c.lock) &&
        c.lock.active_speaker_user_id !== snap.me?.userId
    );
    const liveAudienceLabel = liveBroadcast
      ? formatTeacherBroadcastAudienceLabel(
          liveBroadcast.lock?.broadcast_audience || getTeacherAudienceForChannelCategory(liveBroadcast.channel_category)
        )
      : "";
    const pendingAutoplay = snap.hasPendingAutoplay;
    const pendingMeta = snap.pendingAutoplayMeta || {};
    const active =
      incomingAlert ||
      (liveBroadcast
        ? {
            channelId: liveBroadcast.id,
            channelName: liveBroadcast.display_name || "School-Wide Broadcast",
            speakerName: liveBroadcast.lock.active_speaker_name || "School Leadership",
            broadcastAudienceLabel: liveAudienceLabel,
            isEmergency: Boolean(liveBroadcast.lock.is_emergency),
            overrideDnd: Boolean(liveBroadcast.lock.is_emergency),
          }
        : pendingAutoplay
          ? {
              channelId: pendingMeta.channelId || "",
              channelName: pendingMeta.channelName || "SchoolFlow Radio",
              speakerName: pendingMeta.fromName || "Staff Member",
              isEmergency: Boolean(pendingMeta.isEmergency),
              overrideDnd: Boolean(pendingMeta.isEmergency),
              messageId: pendingMeta.messageId || "",
              autoplayBlocked: true,
            }
          : null);

    if (!active) {
      emergencyHostEl.innerHTML = "";
      emergencyHostEl.classList.add("hidden");
      return;
    }

    const alertAudText = active.broadcastAudienceLabel ? ` · Audience: ${active.broadcastAudienceLabel}` : "";
    const needsUnlock = Boolean(pendingAutoplay || active.autoplayBlocked);
    emergencyHostEl.classList.remove("hidden");
    emergencyHostEl.innerHTML = `
      <div class="sf-radio-alert-bar${active.isEmergency ? " is-emergency" : ""}" role="alert">
        <div class="sf-radio-alert-copy">
          <strong>${esc(active.isEmergency ? "Emergency School Broadcast" : needsUnlock ? "Tap to Hear Live Radio Audio" : active.broadcastAudienceLabel ? "Teacher Staff Broadcast" : "Incoming SchoolFlow Radio")}</strong>
          <span>${esc(active.speakerName)} · ${esc(active.channelName)}${esc(alertAudText)}${active.overrideDnd ? " · Overrides Do Not Disturb" : ""}</span>
        </div>
        <div class="sf-radio-alert-actions">
          ${
            needsUnlock
              ? `<button type="button" class="sf-radio-alert-btn" data-radio-alert-unlock="1">Enable Audio</button>`
              : ""
          }
          <button type="button" class="sf-radio-alert-btn" data-radio-alert-open="${esc(active.channelId)}">
            ${active.messageId ? "Listen Now" : "Open Radio"}
          </button>
          <button type="button" class="sf-radio-alert-dismiss" data-radio-alert-dismiss="1" aria-label="Dismiss radio alert">Dismiss</button>
        </div>
      </div>
    `;
  }

  function renderModalHtml(snap) {
    if (!modalMode || !snap.me) return "";
    const otherStaff = snap.staff.filter((s) => s.user_id !== snap.me.userId);

    if (modalMode === "settings" && snap.me.permissions?.canManageRetention) {
      return `
        <div class="sf-radio-modal-backdrop" role="dialog" aria-modal="true" aria-label="Radio retention settings">
          <div class="sf-radio-modal">
            <div class="sf-radio-modal-head">
              <h3>Radio Retention &amp; Policy</h3>
              <button type="button" class="sf-radio-icon-close" data-radio-close-modal="1" aria-label="Close">×</button>
            </div>
            <form id="sfRadioSettingsForm" class="sf-radio-modal-body">
              <p class="sf-radio-muted">Live push-to-talk conversations are never recorded by default. Configure how long recorded voice messages and broadcast clips are kept before automatic expiration.</p>
              <label class="sf-radio-field">
                <span>Voice message retention (days)</span>
                <input id="sfRadioRetentionInput" type="number" min="1" max="365" required value="${esc(snap.settings?.voice_retention_days ?? 30)}">
              </label>
              <p class="sf-radio-hint">Allowed range: 1 to 365 days (default: 30 days).</p>
              <div class="sf-radio-modal-actions">
                <button type="button" class="secondary btn-sm" data-radio-close-modal="1">Cancel</button>
                <button type="submit" class="btn-sm">Save Policy</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (modalMode === "create_group") {
      const canDept = Boolean(snap.me.permissions?.canCreateDepartmentGroup);
      const isTeacher = snap.me.role === "teacher";
      const orderedStaff = isTeacher
        ? [...otherStaff].sort((a, b) => {
            const aT = a.role === "teacher" ? 0 : 1;
            const bT = b.role === "teacher" ? 0 : 1;
            return aT - bT || String(a.full_name || "").localeCompare(String(b.full_name || ""));
          })
        : otherStaff;
      return `
        <div class="sf-radio-modal-backdrop" role="dialog" aria-modal="true" aria-label="Create radio group">
          <div class="sf-radio-modal">
            <div class="sf-radio-modal-head">
              <h3>${isTeacher ? "New Teacher Group Channel" : "New Radio Channel"}</h3>
              <button type="button" class="sf-radio-icon-close" data-radio-close-modal="1" aria-label="Close">×</button>
            </div>
            <form id="sfRadioCreateGroupForm" class="sf-radio-modal-body">
              <label class="sf-radio-field">
                <span>Channel name</span>
                <input id="sfRadioGroupName" type="text" minlength="2" maxlength="80" required placeholder="${canDept ? "e.g., Security & Gate, Primary Wing" : "e.g., Science Teachers, JSS1 Form Teachers"}">
              </label>
              <label class="sf-radio-field">
                <span>Channel type</span>
                <select id="sfRadioGroupCategory">
                  ${canDept ? `<option value="department">Official Department Channel (Leadership)</option>` : ""}
                  <option value="colleague">${isTeacher ? "Teacher / Colleague Group" : "Colleague Group"}</option>
                </select>
              </label>
              <label class="sf-radio-field">
                <span>Description (optional)</span>
                <input id="sfRadioGroupDesc" type="text" maxlength="200" placeholder="Purpose of this radio channel">
              </label>
              <div class="sf-radio-field">
                <span>${isTeacher ? "Select fellow teachers or same-school colleagues" : "Select same-school staff members"}</span>
                <div class="sf-radio-checklist">
                  ${
                    orderedStaff.length
                      ? orderedStaff
                          .map(
                            (s) => `
                          <label class="sf-radio-check-row">
                            <input type="checkbox" name="radioGroupMember" value="${esc(s.user_id)}">
                            <span><strong>${esc(s.full_name)}</strong> · ${esc(formatRadioRoleLabel(s.role))}</span>
                          </label>`
                          )
                          .join("")
                      : `<p class="sf-radio-muted">No other active staff accounts found in this school yet.</p>`
                  }
                </div>
              </div>
              <div class="sf-radio-modal-actions">
                <button type="button" class="secondary btn-sm" data-radio-close-modal="1">Cancel</button>
                <button type="submit" class="btn-sm">Create Channel</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    if (modalMode === "manage_members" && snap.activeChannel?.can_manage_members) {
      const ch = snap.activeChannel;
      const memberIds = new Set((ch.members || []).map((m) => m.user_id));
      return `
        <div class="sf-radio-modal-backdrop" role="dialog" aria-modal="true" aria-label="Manage channel members">
          <div class="sf-radio-modal">
            <div class="sf-radio-modal-head">
              <h3>Members · ${esc(ch.display_name || ch.name)}</h3>
              <button type="button" class="sf-radio-icon-close" data-radio-close-modal="1" aria-label="Close">×</button>
            </div>
            <form id="sfRadioManageMembersForm" class="sf-radio-modal-body">
              <div class="sf-radio-checklist">
                ${otherStaff
                  .map((s) => {
                    const inGroup = memberIds.has(s.user_id);
                    const isCreator = s.user_id === ch.created_by;
                    return `
                      <label class="sf-radio-check-row">
                        <input type="checkbox" name="radioManageMember" value="${esc(s.user_id)}" ${inGroup ? "checked" : ""} ${isCreator ? "disabled" : ""}>
                        <span><strong>${esc(s.full_name)}</strong> · ${esc(formatRadioRoleLabel(s.role))}${isCreator ? " (Owner)" : ""}</span>
                      </label>`;
                  })
                  .join("")}
              </div>
              <div class="sf-radio-modal-actions">
                <button type="button" class="secondary btn-sm" data-radio-close-modal="1">Cancel</button>
                <button type="submit" class="btn-sm">Save Members</button>
              </div>
            </form>
          </div>
        </div>
      `;
    }

    return "";
  }

  function renderAll() {
    const snap = engine.getSnapshot();
    renderTopNavIndicator(snap);
    renderEmergencyBanner();
    if (!containerEl) return;

    if (!snap.me) {
      containerEl.innerHTML = `
        <div class="sf-radio-empty-shell">
          <h3>Connecting SchoolFlow Radio…</h3>
          <p class="sf-radio-muted">Verifying your staff workspace and loading authorized same-school channels.</p>
        </div>
      `;
      return;
    }

    const q = searchQuery.trim().toLowerCase();
    const parentBroadcastChannels = snap.channels.filter(
      (c) => c.channel_category === "parents_broadcast"
    );
    const broadcastChannels = snap.channels.filter(
      (c) => c.channel_type === "broadcast" && c.channel_category !== "parents_broadcast"
    );
    const teacherAudienceOrder = { teacher_all_staff: 0, teacher_admins: 1, teachers: 2 };
    const teacherAudienceChannels = snap.channels
      .filter(
        (c) =>
          isTeacherAudienceCategory(c.channel_category) &&
          (!q ||
            String(c.display_name || c.name || "").toLowerCase().includes(q) ||
            formatTeacherBroadcastAudienceLabel(getTeacherAudienceForChannelCategory(c.channel_category))
              .toLowerCase()
              .includes(q))
      )
      .sort(
        (a, b) =>
          (teacherAudienceOrder[a.channel_category] ?? 9) - (teacherAudienceOrder[b.channel_category] ?? 9)
      );
    const groupChannels = snap.channels.filter(
      (c) =>
        c.channel_type === "group" &&
        !isTeacherAudienceCategory(c.channel_category) &&
        (!q || String(c.display_name || c.name || "").toLowerCase().includes(q))
    );
    const privateChannels = snap.channels.filter(
      (c) =>
        c.channel_type === "private" &&
        (!q || String(c.display_name || c.name || "").toLowerCase().includes(q))
    );
    const filteredStaff = snap.staff.filter(
      (s) =>
        s.user_id !== snap.me.userId &&
        (directoryRoleFilter !== "teachers" || s.role === "teacher") &&
        (!q ||
          String(s.full_name || "").toLowerCase().includes(q) ||
          formatRadioRoleLabel(s.role).toLowerCase().includes(q))
    );

    const activeCh = snap.activeChannel;
    const activeLock = activeCh && isFloorLockActive(activeCh.lock) ? activeCh.lock : null;
    const lockedByOther = Boolean(activeLock && activeLock.active_speaker_user_id !== snap.me.userId);
    const isTransmittingHere = snap.transmitting && snap.transmittingChannelId === activeCh?.id;
    const isRecordingHere = snap.recordingVoiceNote && snap.voiceNoteChannelId === activeCh?.id;
    const canCreateGroup = Boolean(
      snap.me.permissions?.canCreateDepartmentGroup || snap.me.permissions?.canCreateColleagueGroup
    );
    const isTeacherUser = isRadioTeacherRole(snap.me.role);
    const canSelectTeacherAudience = Boolean(
      isTeacherUser && snap.me.permissions?.canTeacherAudienceBroadcast !== false
    );
    const activeExpectedAudience = activeCh ? getTeacherAudienceForChannelCategory(activeCh.channel_category) : "";
    const activeAudienceLabel =
      activeCh?.broadcast_audience_label || formatTeacherBroadcastAudienceLabel(activeExpectedAudience);
    const requiresExplicitTeacherAudience = Boolean(
      isTeacherUser &&
        activeCh &&
        (activeCh.channel_category === "teacher_all_staff" || activeCh.channel_category === "teacher_admins")
    );
    const teacherAudienceReady =
      !requiresExplicitTeacherAudience || snap.selectedTeacherAudience === activeExpectedAudience;
    const liveTxAudienceLabel =
      snap.activeBroadcastAudienceLabel ||
      formatTeacherBroadcastAudienceLabel(activeLock?.broadcast_audience || activeExpectedAudience);
    const peerStaff =
      activeCh?.channel_type === "private" && activeCh.peer_user_id
        ? snap.staff.find((s) => s.user_id === activeCh.peer_user_id)
        : null;

    const ringScale = isTransmittingHere ? (1 + Math.min(0.28, snap.localMicLevel * 0.4)).toFixed(3) : "1";

    const channelRowHtml = (ch) => {
      const selected = ch.id === snap.activeChannelId;
      const lock = isFloorLockActive(ch.lock) ? ch.lock : null;
      const isParentsBc = ch.channel_category === "parents_broadcast";
      const isTeacherAllStaff = ch.channel_category === "teacher_all_staff";
      const isTeacherAdmins = ch.channel_category === "teacher_admins";
      const isTeachersOnly = ch.channel_category === "teachers";
      const rowAudienceLabel =
        ch.broadcast_audience_label ||
        formatTeacherBroadcastAudienceLabel(getTeacherAudienceForChannelCategory(ch.channel_category));
      const typeMeta = isParentsBc
        ? "All Parents (Receive-Only)"
        : ch.channel_type === "broadcast"
          ? "All Staff"
          : isTeacherAllStaff || isTeacherAdmins || isTeachersOnly
            ? `Audience: ${rowAudienceLabel}`
            : ch.channel_type === "private"
              ? "Private"
              : ch.channel_category === "department"
                ? "Department"
                : "Colleague Group";
      const subText = lock
        ? `${lock.active_speaker_name || "Staff"} transmitting now`
        : isParentsBc
          ? `${typeMeta} · ${ch.school_name || snap.school?.name || "Your School"}`
          : isTeacherAdmins
            ? `${typeMeta} · Admins & Head Teachers`
            : isTeacherAllStaff
              ? `${typeMeta} · ${ch.member_count || 0} staff`
              : isTeachersOnly
                ? `${typeMeta} · ${ch.member_count || 0} teachers`
                : `${typeMeta} · ${ch.member_count || 0} staff`;
      const avatarText = isParentsBc
        ? "PB"
        : isTeacherAllStaff
          ? "AS"
          : isTeacherAdmins
            ? "AO"
            : isTeachersOnly
              ? "TC"
              : ch.channel_type === "broadcast"
                ? "BC"
                : initialsOf(ch.display_name || ch.name);
      return `
        <button type="button" class="sf-radio-item${selected ? " is-selected" : ""}${lock ? " is-live" : ""}" data-radio-select-channel="${esc(ch.id)}">
          <span class="sf-radio-item-avatar">${esc(avatarText)}</span>
          <span class="sf-radio-item-copy">
            <strong>${esc(ch.display_name || ch.name)}</strong>
            <small>${esc(subText)}</small>
          </span>
          ${ch.unread_voice_count ? `<span class="sf-radio-unread-num">${esc(ch.unread_voice_count)}</span>` : ""}
        </button>
      `;
    };

    const staffRowHtml = (person) => {
      const statusText = formatAvailabilityLabel(person.availability, person.online);
      const toneClass = !person.online
        ? "is-offline"
        : person.availability === "unavailable"
          ? "is-dnd"
          : person.availability === "busy"
            ? "is-busy"
            : "is-online";
      return `
        <button type="button" class="sf-radio-item" data-radio-open-private="${esc(person.user_id)}">
          <span class="sf-radio-item-avatar">${esc(initialsOf(person.full_name))}</span>
          <span class="sf-radio-item-copy">
            <strong>${esc(person.full_name)}</strong>
            <small>${esc(formatRadioRoleLabel(person.role))} · <span class="sf-radio-status-text ${toneClass}">${esc(statusText)}</span></small>
          </span>
          <span class="sf-radio-talk-link">Talk</span>
        </button>
      `;
    };

    const teacherAudienceOptions =
      Array.isArray(snap.teacherBroadcastAudiences) && snap.teacherBroadcastAudiences.length
        ? snap.teacherBroadcastAudiences
        : [
            {
              audience: "all_staff",
              label: "All Staff",
              description: "Administrators, Head Teachers & Teachers in your school",
            },
            {
              audience: "admins_only",
              label: "Administrators Only",
              description: "Administrators & Head Teachers in your school only",
            },
            {
              audience: "teachers_only",
              label: "Teachers Only",
              description: "Fellow Teachers in your school only",
            },
          ];

    const teacherAudienceSelectorHtml = canSelectTeacherAudience
      ? `
        <div id="sfRadioTeacherAudienceSelector" class="sf-radio-audience-panel" role="radiogroup" aria-label="Broadcast audience selector">
          <div class="sf-radio-audience-head">
            <div>
              <strong>Broadcast Audience</strong>
              <span id="sfRadioSelectedAudienceStatus" class="sf-radio-audience-status">
                ${
                  isTransmittingHere && liveTxAudienceLabel
                    ? `Transmitting now to: <strong>${esc(liveTxAudienceLabel)}</strong> · School-scoped`
                    : snap.selectedTeacherAudienceLabel && activeExpectedAudience === snap.selectedTeacherAudience
                      ? `Selected audience: <strong>${esc(snap.selectedTeacherAudienceLabel)}</strong> · Ready to broadcast · Parents are never included`
                      : `Select <strong>All Staff</strong>, Administrators Only, or Teachers Only to broadcast · Parents are never included`
                }
              </span>
            </div>
          </div>
          <div class="sf-radio-audience-grid">
            ${teacherAudienceOptions
              .map((opt) => {
                const optAudience = opt.audience || opt.key || "";
                const isSelectedAud =
                  snap.selectedTeacherAudience === optAudience &&
                  activeExpectedAudience === optAudience;
                return `
                  <button
                    type="button"
                    role="radio"
                    ${optAudience === "all_staff" ? 'id="sfRadioAudienceAllStaffBtn"' : ""}
                    class="sf-radio-audience-btn${isSelectedAud ? " is-active" : ""}"
                    data-radio-select-teacher-audience="${esc(optAudience)}"
                    aria-checked="${isSelectedAud}"
                    aria-pressed="${isSelectedAud}"
                    ${snap.transmitting || snap.recordingVoiceNote ? "disabled" : ""}
                  >
                    <span class="sf-radio-audience-btn-top">
                      <span class="sf-radio-audience-dot${isSelectedAud ? " is-active" : ""}" aria-hidden="true"></span>
                      <strong>${esc(opt.label)}</strong>
                      <span class="sf-radio-audience-state">${isSelectedAud ? "Selected" : "Select"}</span>
                    </span>
                    <small>${esc(opt.description)}</small>
                  </button>
                `;
              })
              .join("")}
          </div>
        </div>
      `
      : "";

    const pttDisabled =
      !activeCh || !activeCh.can_transmit || !teacherAudienceReady || lockedByOther || snap.recordingVoiceNote;
    const pttLabel = !activeCh
      ? "Select a channel"
      : !activeCh.can_transmit
        ? "Listen Only"
        : !teacherAudienceReady
          ? "Select Audience First"
          : isTransmittingHere
            ? liveTxAudienceLabel
              ? `Transmitting (${liveTxAudienceLabel})…`
              : "Transmitting… Release to Stop"
            : lockedByOther
              ? `${activeLock.active_speaker_name || "Colleague"} Speaking`
              : activeAudienceLabel && isTeacherUser
                ? `Hold to Talk · ${activeAudienceLabel}`
                : "Hold to Talk";

    const totalUnreadCount = snap.channels.reduce((sum, c) => sum + (Number(c.unread_voice_count) || 0), 0);
    const activeUnreadCount = (snap.activeMessages || []).filter((m) => !m.listened).length;
    const isBusyOrDnd = snap.me.availability === "busy" || snap.me.availability === "unavailable";
    const quickRecentChannels = [...snap.channels]
      .filter(
        (c) =>
          !isTeacherAudienceCategory(c.channel_category) &&
          (c.channel_type === "private" || c.channel_type === "group" || Number(c.unread_voice_count) > 0)
      )
      .sort((a, b) => {
        const unreadDiff = (Number(b.unread_voice_count) || 0) - (Number(a.unread_voice_count) || 0);
        if (unreadDiff !== 0) return unreadDiff;
        const aTs = Math.max(Date.parse(a.last_message_at || 0), Date.parse(a.updated_at || 0));
        const bTs = Math.max(Date.parse(b.last_message_at || 0), Date.parse(b.updated_at || 0));
        return bTs - aTs;
      })
      .slice(0, 3);

    const quickStripHtml = `
      <div id="sfRadioQuickStrip" class="sf-radio-quick-strip" role="region" aria-label="Quick radio shortcuts">
        <button
          type="button"
          id="sfRadioMobileRailToggle"
          class="sf-radio-quick-btn sf-radio-mobile-rail-toggle${mobileRailOpen ? " is-active" : ""}"
          aria-expanded="${mobileRailOpen}"
          aria-controls="sfRadioRailPanel"
        >
          <span>${mobileRailOpen ? "Hide Channels" : "Channels & Staff"}</span>
          ${totalUnreadCount > 0 ? `<span class="sf-radio-unread-num">${esc(totalUnreadCount > 9 ? "9+" : totalUnreadCount)}</span>` : ""}
        </button>
        ${
          canSelectTeacherAudience
            ? `
          <button
            type="button"
            class="sf-radio-quick-btn${activeCh?.channel_category === "teacher_all_staff" && teacherAudienceReady ? " is-active" : ""}"
            data-radio-quick-audience="all_staff"
            ${snap.transmitting || snap.recordingVoiceNote ? "disabled" : ""}
          >All Staff</button>
          <button
            type="button"
            class="sf-radio-quick-btn${activeCh?.channel_category === "teacher_admins" && teacherAudienceReady ? " is-active" : ""}"
            data-radio-quick-audience="admins_only"
            ${snap.transmitting || snap.recordingVoiceNote ? "disabled" : ""}
          >Admins</button>
          <button
            type="button"
            class="sf-radio-quick-btn${activeCh?.channel_category === "teachers" && teacherAudienceReady ? " is-active" : ""}"
            data-radio-quick-audience="teachers_only"
            ${snap.transmitting || snap.recordingVoiceNote ? "disabled" : ""}
          >Teachers</button>
        `
            : ""
        }
        ${quickRecentChannels
          .map((ch) => {
            const isSel = ch.id === snap.activeChannelId;
            const unread = Number(ch.unread_voice_count) || 0;
            return `
              <button
                type="button"
                class="sf-radio-quick-btn${isSel ? " is-active" : ""}${unread > 0 ? " has-unread" : ""}"
                data-radio-select-channel="${esc(ch.id)}"
              >
                <span>${esc(ch.display_name || ch.name)}</span>
                ${unread > 0 ? `<span class="sf-radio-unread-num">${esc(unread)}</span>` : ""}
              </button>
            `;
          })
          .join("")}
      </div>
    `;

    const connLabel =
      snap.connectionState === "connected"
        ? "Connected"
        : snap.connectionState === "reconnecting"
          ? "Reconnecting…"
          : snap.connectionState === "offline"
            ? "Offline"
            : "Connecting…";

    containerEl.innerHTML = `
      <div class="sf-radio-shell">
        <div class="sf-radio-header">
          <div>
            <h2>SchoolFlow Radio</h2>
            <p class="sf-radio-muted">
              Staff-only push-to-talk intercom · ${esc(connLabel)} · Voice retention: ${esc(snap.settings?.voice_retention_days ?? 30)} days
            </p>
          </div>
          <div class="sf-radio-header-controls">
            <button
              type="button"
              id="sfRadioQuickBusyBtn"
              class="sf-radio-quick-busy-btn${isBusyOrDnd ? " is-busy" : ""}"
              aria-pressed="${isBusyOrDnd}"
              title="One-tap toggle between Available and In Class (Busy)"
            >${isBusyOrDnd ? "In Class · Tap Available" : "Set In Class"}</button>
            <label class="sf-radio-avail-wrap">
              <span class="sr-only">Your radio availability</span>
              <select id="sfRadioAvailabilitySelect" aria-label="Your radio availability">
                <option value="available" ${snap.me.availability === "available" ? "selected" : ""}>Available</option>
                <option value="busy" ${snap.me.availability === "busy" ? "selected" : ""}>Busy</option>
                <option value="unavailable" ${snap.me.availability === "unavailable" ? "selected" : ""}>Unavailable (DND)</option>
              </select>
            </label>
            ${
              canCreateGroup
                ? `<button type="button" class="btn-sm" id="sfRadioNewGroupBtn">New Group</button>`
                : ""
            }
            ${
              snap.me.permissions?.canManageRetention
                ? `<button type="button" class="secondary btn-sm" id="sfRadioSettingsBtn">Retention</button>`
                : ""
            }
          </div>
        </div>

        ${
          lastError
            ? `
          <div class="sf-radio-error-banner" role="alert">
            <div class="sf-radio-error-copy">
              <strong>Transmission notice</strong>
              <span>${esc(lastError.message)}</span>
            </div>
            <div class="sf-radio-error-actions">
              ${
                lastError.code === "AUTOPLAY_BLOCKED"
                  ? `<button type="button" class="btn-sm" id="sfRadioUnlockAudioBtn">Enable Audio</button>`
                  : ""
              }
              ${
                lastError.code === "RECIPIENT_UNAVAILABLE" && activeCh
                  ? `<button type="button" class="btn-sm" id="sfRadioSwitchToVoiceNoteBtn">Record Voice Message</button>`
                  : ""
              }
              ${
                lastError.canRetry && snap.pendingFailedVoiceNote
                  ? `<button type="button" class="btn-sm" id="sfRadioRetryUploadBtn">Retry Send</button>`
                  : ""
              }
              <button type="button" class="secondary btn-sm" id="sfRadioDismissErrorBtn">Dismiss</button>
            </div>
          </div>`
            : ""
        }

        <div class="sf-radio-grid">
          <aside id="sfRadioRailPanel" class="sf-radio-rail${mobileRailOpen ? " is-mobile-open" : ""}" aria-label="Radio channels and staff directory">
            <div class="sf-radio-segmented" role="tablist">
              <button type="button" role="tab" aria-selected="${activeRailTab === "channels"}" class="${activeRailTab === "channels" ? "is-active" : ""}" data-radio-rail-tab="channels">Channels</button>
              <button type="button" role="tab" aria-selected="${activeRailTab === "directory"}" class="${activeRailTab === "directory" ? "is-active" : ""}" data-radio-rail-tab="directory">Staff (${snap.staff.length - 1})</button>
            </div>

            <div class="sf-radio-search-wrap">
              <input id="sfRadioSearchInput" type="search" value="${esc(searchQuery)}" placeholder="${activeRailTab === "directory" ? "Search staff name or role…" : "Filter channels…"}" aria-label="Filter radio channels or staff">
            </div>

            <div class="sf-radio-list">
              ${
                activeRailTab === "channels"
                  ? `
                    ${
                      parentBroadcastChannels.length
                        ? `<div class="sf-radio-group-label">Parents Broadcast (Admin Only)</div>${parentBroadcastChannels.map(channelRowHtml).join("")}`
                        : ""
                    }
                    ${
                      broadcastChannels.length
                        ? `<div class="sf-radio-group-label">School-Wide Broadcast</div>${broadcastChannels.map(channelRowHtml).join("")}`
                        : ""
                    }
                    ${
                      teacherAudienceChannels.length
                        ? `<div class="sf-radio-group-label">Teacher Broadcasts</div>${teacherAudienceChannels.map(channelRowHtml).join("")}`
                        : ""
                    }
                    <div class="sf-radio-group-label">Group Channels (${groupChannels.length})</div>
                    ${
                      groupChannels.length
                        ? groupChannels.map(channelRowHtml).join("")
                        : `<p class="sf-radio-list-empty">No group channels yet.${canCreateGroup ? " Create a teacher or department group." : ""}</p>`
                    }
                    <div class="sf-radio-group-label">Private Radio (${privateChannels.length})</div>
                    ${
                      privateChannels.length
                        ? privateChannels.map(channelRowHtml).join("")
                        : `<p class="sf-radio-list-empty">Open the Staff tab to start a 1-to-1 private radio call.</p>`
                    }
                  `
                  : `
                    <div class="sf-radio-group-label" style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                      <span>Same-School Staff Directory</span>
                      <span style="display:inline-flex;gap:4px;">
                        <button type="button" class="secondary btn-sm" data-radio-dir-filter="all" style="padding:2px 8px;font-size:11px;${directoryRoleFilter === "all" ? "font-weight:700;" : "opacity:.72;"}">All</button>
                        <button type="button" class="secondary btn-sm" data-radio-dir-filter="teachers" style="padding:2px 8px;font-size:11px;${directoryRoleFilter === "teachers" ? "font-weight:700;" : "opacity:.72;"}">Teachers</button>
                      </span>
                    </div>
                    ${
                      filteredStaff.length
                        ? filteredStaff.map(staffRowHtml).join("")
                        : `<p class="sf-radio-list-empty">No matching staff colleagues found.</p>`
                    }
                  `
              }
            </div>
          </aside>

          <section class="sf-radio-stage" aria-label="Active radio channel">
            ${quickStripHtml}
            ${teacherAudienceSelectorHtml}
            ${
              activeCh
                ? `
              <div class="sf-radio-stage-head">
                <div>
                  <h3>${esc(activeCh.display_name || activeCh.name)}</h3>
                  <div class="sf-radio-stage-meta">
                    <span>${esc(
                      activeCh.channel_category === "parents_broadcast"
                        ? "Admin-to-Parent Broadcast"
                        : activeCh.channel_type === "broadcast"
                          ? "School-Wide Broadcast"
                          : activeCh.channel_category === "teacher_all_staff"
                            ? "Teacher Broadcast · Audience: All Staff"
                            : activeCh.channel_category === "teacher_admins"
                              ? "Teacher Broadcast · Audience: Administrators Only"
                              : activeCh.channel_category === "teachers"
                                ? "Teachers-Only Channel · Audience: Teachers Only"
                                : activeCh.channel_type === "private"
                                  ? "Private 1-to-1 Radio"
                                  : activeCh.channel_category === "department"
                                    ? "Official Department Channel"
                                    : "Colleague Group"
                    )}</span>
                    <span aria-hidden="true">·</span>
                    <span>${
                      activeCh.channel_category === "parents_broadcast"
                        ? esc(`All Parents · ${activeCh.school_name || snap.school?.name || "Your School"} · Receive-Only for Parents`)
                        : activeCh.channel_category === "teacher_all_staff"
                          ? `${esc(activeCh.member_count || 0)} staff · Administrators, Head Teachers & Teachers (no parents)`
                          : activeCh.channel_category === "teacher_admins"
                            ? `Administrators & Head Teachers only (isolated from other teachers & parents)`
                            : activeCh.channel_category === "teachers"
                              ? `${esc(activeCh.member_count || 0)} teachers · same-school teachers only`
                              : peerStaff
                                ? esc(
                                    `${formatRadioRoleLabel(peerStaff.role)} · ${formatAvailabilityLabel(peerStaff.availability, peerStaff.online)}`
                                  )
                                : `${esc(activeCh.member_count || 0)} staff · ${esc(snap.onlineListenerCount)} online`
                    }</span>
                  </div>
                </div>
                <div class="sf-radio-stage-actions">
                  ${
                    activeCh.can_manage_members
                      ? `<button type="button" class="secondary btn-sm" id="sfRadioManageMembersBtn">Members</button>`
                      : ""
                  }
                  ${
                    activeCh.channel_type !== "broadcast" && !isTeacherAudienceCategory(activeCh.channel_category)
                      ? `<button type="button" class="secondary btn-sm" id="sfRadioMuteChannelBtn">${activeCh.muted ? "Unmute" : "Mute"}</button>`
                      : ""
                  }
                </div>
              </div>

              <div class="sf-radio-console">
                ${
                  canSelectTeacherAudience && isTeacherAudienceCategory(activeCh.channel_category) && teacherAudienceReady
                    ? `
                  <div id="sfRadioActiveAudienceBanner" class="sf-radio-audience-banner">
                    <span><strong>Selected Broadcast Audience:</strong> ${esc(activeAudienceLabel)}</span>
                    <small>${esc(
                      activeCh.channel_category === "teacher_all_staff"
                        ? "Reaches Administrators, Head Teachers & Teachers in your school (excludes parents)"
                        : activeCh.channel_category === "teacher_admins"
                          ? "Reaches Administrators & Head Teachers in your school only"
                          : "Reaches Fellow Teachers in your school only"
                    )}</small>
                  </div>`
                    : ""
                }
                <div class="sf-radio-floor-status${isTransmittingHere ? " is-tx" : lockedByOther ? " is-rx" : ""}">
                  ${
                    isTransmittingHere
                      ? `<strong>Microphone live (${snap.activeTransportMode === "ptt_burst" ? "PTT Burst Relay" : "Direct WebRTC"})${liveTxAudienceLabel ? ` · Audience: ${esc(liveTxAudienceLabel)}` : ""}</strong> · <span id="sfRadioPttTimer" class="sf-mono-nums">${formatRadioDurationMs(pttElapsedMs)}</span>`
                      : lockedByOther
                        ? `<strong>${esc(activeLock.active_speaker_name || "Staff")} is speaking</strong>${liveTxAudienceLabel ? ` · Audience: ${esc(liveTxAudienceLabel)}` : ""}${activeLock.is_emergency ? " · Emergency Broadcast" : ""}`
                        : snap.receivingFrom && snap.receivingFrom.channelId === activeCh.id
                          ? `<strong>Receiving live voice from ${esc(snap.receivingFrom.name)}</strong>${activeAudienceLabel ? ` · Audience: ${esc(activeAudienceLabel)}` : ""}`
                          : activeCh.can_transmit
                            ? !teacherAudienceReady
                              ? `<span>Select <strong>${esc(activeAudienceLabel || "All Staff")}</strong> to enable broadcasting <button type="button" class="btn-sm sf-radio-inline-aud-btn" data-radio-select-teacher-audience="${esc(activeExpectedAudience || "all_staff")}">Select ${esc(activeAudienceLabel || "All Staff")}</button></span>`
                              : activeCh.channel_category === "parents_broadcast"
                                ? `<span>Ready to broadcast to all parents at ${esc(activeCh.school_name || snap.school?.name || "your school")} · Microphone off until you hold to talk</span>`
                                : activeAudienceLabel
                                  ? `<span>Ready to transmit · <strong>Audience: ${esc(activeAudienceLabel)}</strong> · Microphone off until you hold to talk</span>`
                                  : `<span>Channel clear · Microphone off until you hold to talk</span>`
                            : isTeacherAudienceCategory(activeCh.channel_category)
                              ? `<span>Listen-only teacher broadcast feed · <strong>Audience: ${esc(activeAudienceLabel)}</strong> · Only teachers transmit here</span>`
                              : canSelectTeacherAudience
                                ? `<span>Leadership broadcast feed (listen-only). To broadcast to All Staff, select an audience above <button type="button" class="btn-sm sf-radio-inline-aud-btn" data-radio-select-teacher-audience="all_staff">Broadcast to All Staff</button></span>`
                                : `<span>Listen-only broadcast channel · Only administrators and head teachers transmit</span>`
                  }
                </div>

                ${
                  activeCh.can_emergency_broadcast
                    ? `
                  <label class="sf-radio-emergency-toggle">
                    <input type="checkbox" id="sfRadioEmergencyCheck" ${emergencyArmed ? "checked" : ""}>
                    <span>${
                      activeCh.channel_category === "parents_broadcast"
                        ? "Urgent Parent Broadcast (highlights alert banner for all connected school parents)"
                        : "Emergency Broadcast (overrides staff Do Not Disturb and Unavailable status)"
                    }</span>
                  </label>`
                    : ""
                }

                <div class="sf-radio-ptt-wrap">
                  <div class="sf-radio-ptt-ring${isTransmittingHere ? " is-active" : ""}" style="transform:scale(${ringScale})"></div>
                  <button
                    type="button"
                    id="sfRadioPttBtn"
                    class="sf-radio-ptt-btn${isTransmittingHere ? " is-transmitting" : ""}${emergencyArmed && activeCh.can_emergency_broadcast ? " is-emergency" : ""}"
                    ${pttDisabled ? "disabled" : ""}
                    aria-pressed="${isTransmittingHere}"
                  >
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>
                    <span>${esc(pttLabel)}</span>
                  </button>
                </div>

                <p class="sf-radio-privacy-note">
                  Live conversations are not recorded. Hold the button (or press Space when focused) to talk; release to turn off your microphone immediately.
                  ${
                    activeCh.channel_type === "broadcast" ||
                    activeCh.channel_category === "teacher_all_staff" ||
                    activeCh.channel_category === "teacher_admins" ||
                    snap.onlineListenerCount > 15 ||
                    snap.webrtcFallbackActive
                      ? " Uses Instant PTT Burst Relay (1.5–3s delivery) for broadcasts and restricted networks."
                      : ""
                  }
                </p>
              </div>

              <div class="sf-radio-voicenotes">
                <div class="sf-radio-voicenotes-head">
                  <h4>Recorded Voice Messages (${snap.activeMessages.length})</h4>
                  <div class="sf-radio-vn-head-actions">
                    <button
                      type="button"
                      id="sfRadioPlaybackRateBtn"
                      class="secondary btn-sm sf-radio-speed-btn sf-mono-nums"
                      title="Change voice playback speed"
                      aria-label="Voice playback speed ${esc(playbackRate)}x"
                    >${esc(playbackRate)}x</button>
                    ${
                      activeUnreadCount > 0 || autoPlayUnreadQueue
                        ? `<button type="button" id="sfRadioPlayNextUnreadBtn" class="btn-sm sf-radio-play-unread-btn">${
                            autoPlayUnreadQueue ? "Stop Unread Queue" : `Play Unread (${esc(activeUnreadCount)})`
                          }</button>`
                        : ""
                    }
                    ${
                      activeCh.can_transmit
                        ? isRecordingHere
                          ? `
                            <div class="sf-radio-rec-controls">
                              <span id="sfRadioRecTimer" class="sf-mono-nums sf-radio-rec-timer">${formatRadioDurationMs(voiceNoteElapsedMs)} / 02:00</span>
                              <button type="button" class="secondary btn-sm" id="sfRadioCancelRecBtn">Cancel</button>
                              <button type="button" class="btn-sm" id="sfRadioSendRecBtn">Send Voice Message</button>
                            </div>`
                          : `<button type="button" class="secondary btn-sm" id="sfRadioStartRecBtn" ${snap.transmitting || !teacherAudienceReady ? "disabled" : ""}>Record Voice Message</button>`
                        : ""
                    }
                  </div>
                </div>

                <div class="sf-radio-voicenotes-list">
                  ${
                    snap.activeMessages.length
                      ? snap.activeMessages
                          .map((m) => {
                            const isMine = m.sender_user_id === snap.me.userId;
                            const canDelete = isMine || snap.me.permissions?.canManageRetention;
                            const isPlaying = playingMessageId === m.id;
                            const msgAudienceLabel =
                              m.broadcast_audience_label ||
                              formatTeacherBroadcastAudienceLabel(
                                m.broadcast_audience || getTeacherAudienceForChannelCategory(activeCh.channel_category)
                              );
                            const kindText =
                              m.message_kind === "broadcast_clip"
                                ? m.is_emergency
                                  ? "Emergency Broadcast"
                                  : "School Broadcast"
                                : m.message_kind === "ptt_burst"
                                  ? msgAudienceLabel
                                    ? "Teacher Broadcast"
                                    : "PTT Relay"
                                  : "Voice Message";
                            return `
                              <div class="sf-radio-vn-row${m.is_emergency ? " is-emergency" : ""}${!m.listened ? " is-unread" : ""}">
                                <button type="button" class="sf-radio-vn-play" data-radio-play-msg="${esc(m.id)}" aria-label="${isPlaying ? "Pause" : "Play"} voice message from ${esc(m.sender_name)}">
                                  ${isPlaying ? "Pause" : "Play"}
                                </button>
                                <div class="sf-radio-vn-meta">
                                  <strong>${esc(m.sender_name)}${msgAudienceLabel ? ` · Audience: ${esc(msgAudienceLabel)}` : ""}</strong>
                                  <span>${esc(kindText)} · <span class="sf-mono-nums">${esc(formatRadioDurationMs(m.duration_ms))}</span> · ${esc(formatClock(m.created_at))}${!m.listened ? " · New" : ""}</span>
                                </div>
                                ${
                                  canDelete
                                    ? `<button type="button" class="sf-radio-vn-del" data-radio-del-msg="${esc(m.id)}" title="Delete voice message">Delete</button>`
                                    : ""
                                }
                              </div>
                            `;
                          })
                          .join("")
                      : `<p class="sf-radio-list-empty">No recorded voice messages in this channel yet. Use Record Voice Message when a colleague is busy or offline.</p>`
                  }
                </div>
              </div>
            `
                : `
              <div class="sf-radio-empty-shell">
                <h3>Select a Staff Member or Channel</h3>
                <p class="sf-radio-muted">Choose a colleague from the Staff directory to start Private Radio, or open a Group or School-Wide Broadcast channel.</p>
              </div>
            `
            }
          </section>
        </div>
        ${renderModalHtml(snap)}
      </div>
    `;
  }

  // Event delegation on containerEl
  if (containerEl) {
    containerEl.addEventListener("click", (evt) => {
      const target = evt.target;
      if (!(target instanceof Element)) return;

      if (target.closest("#sfRadioMobileRailToggle")) {
        mobileRailOpen = !mobileRailOpen;
        renderAll();
        return;
      }

      if (target.closest("#sfRadioQuickBusyBtn")) {
        const snap = engine.getSnapshot();
        const nextAvail = snap.me?.availability === "available" ? "busy" : "available";
        engine.setAvailability(nextAvail).catch((err) => {
          lastError = { message: err?.message || "Could not update availability." };
          renderAll();
        });
        return;
      }

      if (target.closest("#sfRadioPlaybackRateBtn")) {
        cyclePlaybackRate();
        return;
      }

      if (target.closest("#sfRadioPlayNextUnreadBtn")) {
        if (autoPlayUnreadQueue && activeAudioEl) {
          activeAudioEl.pause();
          activeAudioEl = null;
          playingMessageId = "";
          autoPlayUnreadQueue = false;
          renderAll();
          return;
        }
        const nextId = getNextUnreadMessageId();
        if (nextId) {
          handlePlayMessage(nextId, { continueUnreadQueue: true }).catch(() => {});
        }
        return;
      }

      const railTabBtn = target.closest("[data-radio-rail-tab]");
      if (railTabBtn) {
        activeRailTab = railTabBtn.getAttribute("data-radio-rail-tab") || "channels";
        renderAll();
        return;
      }

      const dirFilterBtn = target.closest("[data-radio-dir-filter]");
      if (dirFilterBtn) {
        directoryRoleFilter = dirFilterBtn.getAttribute("data-radio-dir-filter") || "all";
        renderAll();
        return;
      }

      const audBtn = target.closest("[data-radio-select-teacher-audience], [data-radio-quick-audience]");
      if (audBtn && !audBtn.disabled) {
        const audience =
          audBtn.getAttribute("data-radio-select-teacher-audience") ||
          audBtn.getAttribute("data-radio-quick-audience");
        emergencyArmed = false;
        mobileRailOpen = false;
        lastError = null;
        engine.selectTeacherBroadcastAudience(audience).catch((err) => {
          lastError = {
            message: err?.message || "Could not select teacher broadcast audience.",
            code: err?.code || "",
          };
          renderAll();
        });
        return;
      }

      const selChBtn = target.closest("[data-radio-select-channel]");
      if (selChBtn) {
        const cid = selChBtn.getAttribute("data-radio-select-channel");
        emergencyArmed = false;
        mobileRailOpen = false;
        lastError = null;
        const snap = engine.getSnapshot();
        const clickedCh = snap.channels.find((c) => c.id === cid);
        const clickedTeacherAud =
          clickedCh && isRadioTeacherRole(snap.me?.role)
            ? getTeacherAudienceForChannelCategory(clickedCh.channel_category)
            : "";
        if (clickedTeacherAud) {
          engine.selectTeacherBroadcastAudience(clickedTeacherAud).catch((err) => {
            lastError = {
              message: err?.message || "Could not select broadcast audience.",
              code: err?.code || "",
            };
            renderAll();
          });
        } else {
          engine.selectChannel(cid).catch(() => {});
        }
        return;
      }

      const openPrivBtn = target.closest("[data-radio-open-private]");
      if (openPrivBtn) {
        const uid = openPrivBtn.getAttribute("data-radio-open-private");
        activeRailTab = "channels";
        mobileRailOpen = false;
        emergencyArmed = false;
        lastError = null;
        engine.openPrivateChannel(uid).catch((err) => {
          lastError = { message: err?.message || "Could not open private radio channel." };
          renderAll();
        });
        return;
      }

      if (target.closest("#sfRadioNewGroupBtn")) {
        modalMode = "create_group";
        renderAll();
        return;
      }
      if (target.closest("#sfRadioManageMembersBtn")) {
        modalMode = "manage_members";
        renderAll();
        return;
      }
      if (target.closest("#sfRadioSettingsBtn")) {
        modalMode = "settings";
        renderAll();
        return;
      }
      if (target.closest("[data-radio-close-modal]")) {
        modalMode = "";
        renderAll();
        return;
      }
      if (target.closest("#sfRadioDismissErrorBtn")) {
        clearError();
        return;
      }
      if (target.closest("#sfRadioUnlockAudioBtn")) {
        engine.unlockPendingAudioPlayback().then(() => clearError());
        return;
      }
      if (target.closest("#sfRadioRetryUploadBtn")) {
        engine.retryPendingVoiceNote().then((saved) => {
          if (saved) clearError();
        });
        return;
      }
      if (target.closest("#sfRadioSwitchToVoiceNoteBtn")) {
        const snap = engine.getSnapshot();
        clearError();
        if (snap.activeChannelId) {
          const aud = isTeacherAudienceCategory(snap.activeChannel?.channel_category)
            ? snap.selectedTeacherAudience || getTeacherAudienceForChannelCategory(snap.activeChannel?.channel_category)
            : "";
          engine.startVoiceNoteRecording(snap.activeChannelId, { broadcastAudience: aud }).then((ok) => {
            if (ok) startVoiceNoteClock();
          });
        }
        return;
      }
      if (target.closest("#sfRadioMuteChannelBtn")) {
        const snap = engine.getSnapshot();
        if (snap.activeChannel) {
          engine.toggleChannelMute(snap.activeChannel.id, !snap.activeChannel.muted).catch(() => {});
        }
        return;
      }
      if (target.closest("#sfRadioStartRecBtn")) {
        const snap = engine.getSnapshot();
        if (snap.activeChannelId) {
          const aud = isTeacherAudienceCategory(snap.activeChannel?.channel_category)
            ? snap.selectedTeacherAudience || ""
            : "";
          engine.startVoiceNoteRecording(snap.activeChannelId, { broadcastAudience: aud }).then((ok) => {
            if (ok) startVoiceNoteClock();
          });
        }
        return;
      }
      if (target.closest("#sfRadioCancelRecBtn")) {
        stopVoiceNoteClock();
        engine.cancelVoiceNoteRecording();
        return;
      }
      if (target.closest("#sfRadioSendRecBtn")) {
        stopVoiceNoteClock();
        const snap = engine.getSnapshot();
        const aud = isTeacherAudienceCategory(snap.activeChannel?.channel_category)
          ? snap.selectedTeacherAudience || ""
          : "";
        engine
          .stopAndSendVoiceNote({
            isEmergency: Boolean(emergencyArmed && snap.activeChannel?.can_emergency_broadcast),
            broadcastAudience: aud,
          })
          .catch(() => {});
        return;
      }

      const playBtn = target.closest("[data-radio-play-msg]");
      if (playBtn) {
        handlePlayMessage(playBtn.getAttribute("data-radio-play-msg")).catch(() => {});
        return;
      }

      const delBtn = target.closest("[data-radio-del-msg]");
      if (delBtn) {
        const mid = delBtn.getAttribute("data-radio-del-msg");
        const snap = engine.getSnapshot();
        engine.deleteVoiceMessage(mid, snap.activeChannelId).catch((err) => {
          lastError = { message: err?.message || "Could not delete voice message." };
          renderAll();
        });
      }
    });

    containerEl.addEventListener("input", (evt) => {
      const target = evt.target;
      if (target instanceof HTMLInputElement && target.id === "sfRadioSearchInput") {
        searchQuery = target.value;
        const caret = target.selectionStart;
        renderAll();
        const nextInput = containerEl.querySelector("#sfRadioSearchInput");
        if (nextInput) {
          nextInput.focus();
          if (typeof caret === "number") nextInput.setSelectionRange(caret, caret);
        }
      }
    });

    containerEl.addEventListener("change", (evt) => {
      const target = evt.target;
      if (target instanceof HTMLSelectElement && target.id === "sfRadioAvailabilitySelect") {
        engine.setAvailability(target.value).catch((err) => {
          lastError = { message: err?.message || "Could not update availability." };
          renderAll();
        });
      } else if (target instanceof HTMLInputElement && target.id === "sfRadioEmergencyCheck") {
        emergencyArmed = Boolean(target.checked);
        renderAll();
      }
    });

    containerEl.addEventListener("submit", (evt) => {
      const form = evt.target;
      if (!(form instanceof HTMLFormElement)) return;
      evt.preventDefault();

      if (form.id === "sfRadioSettingsForm") {
        const days = Number(form.querySelector("#sfRadioRetentionInput")?.value || 30);
        engine
          .updateRetentionDays(days)
          .then(() => {
            modalMode = "";
            renderAll();
            if (typeof onToast === "function") {
              onToast(`Voice message retention updated to ${days} days.`, { type: "success" });
            }
          })
          .catch((err) => {
            lastError = { message: err?.message || "Could not update retention policy." };
            renderAll();
          });
      } else if (form.id === "sfRadioCreateGroupForm") {
        const name = String(form.querySelector("#sfRadioGroupName")?.value || "").trim();
        const channelCategory = String(form.querySelector("#sfRadioGroupCategory")?.value || "colleague");
        const description = String(form.querySelector("#sfRadioGroupDesc")?.value || "").trim();
        const memberUserIds = [...form.querySelectorAll('input[name="radioGroupMember"]:checked')].map(
          (i) => i.value
        );
        engine
          .createGroupChannel({ name, description, channelCategory, memberUserIds })
          .then(() => {
            modalMode = "";
            activeRailTab = "channels";
            renderAll();
            if (typeof onToast === "function") {
              onToast(`Channel "${name}" created.`, { type: "success" });
            }
          })
          .catch((err) => {
            lastError = { message: err?.message || "Could not create channel." };
            renderAll();
          });
      } else if (form.id === "sfRadioManageMembersForm") {
        const snap = engine.getSnapshot();
        const ch = snap.activeChannel;
        if (!ch) return;
        const currentIds = new Set((ch.members || []).map((m) => m.user_id));
        const checkedIds = new Set(
          [...form.querySelectorAll('input[name="radioManageMember"]:checked')].map((i) => i.value)
        );
        const addUserIds = [...checkedIds].filter((id) => !currentIds.has(id));
        const removeUserIds = [...currentIds].filter(
          (id) => id !== ch.created_by && id !== snap.me?.userId && !checkedIds.has(id)
        );
        engine
          .updateGroupMembers(ch.id, { addUserIds, removeUserIds })
          .then(() => {
            modalMode = "";
            renderAll();
          })
          .catch((err) => {
            lastError = { message: err?.message || "Could not update group members." };
            renderAll();
          });
      }
    });

    // Prevent Android/mobile browser context menu when long-pressing Hold-to-Talk
    containerEl.addEventListener("contextmenu", (evt) => {
      if (evt.target instanceof Element && evt.target.closest("#sfRadioPttBtn, .sf-radio-ptt-wrap")) {
        evt.preventDefault();
      }
    });

    // Tactile Push-to-Talk pointer & keyboard handlers (microphone ONLY active while held!)
    containerEl.addEventListener("pointerdown", (evt) => {
      const btn = evt.target instanceof Element ? evt.target.closest("#sfRadioPttBtn") : null;
      if (!btn || btn.disabled) return;
      evt.preventDefault();
      try {
        btn.setPointerCapture?.(evt.pointerId);
      } catch {}
      const snap = engine.getSnapshot();
      if (!snap.activeChannelId) return;
      lastError = null;
      const aud = isTeacherAudienceCategory(snap.activeChannel?.channel_category)
        ? snap.selectedTeacherAudience || ""
        : "";
      engine
        .startTransmission(snap.activeChannelId, {
          isEmergency: Boolean(emergencyArmed && snap.activeChannel?.can_emergency_broadcast),
          broadcastAudience: aud,
        })
        .then((res) => {
          if (res?.ok) startPttClock();
        });
    });

    const releasePtt = () => {
      const snap = engine.getSnapshot();
      if (snap.transmitting || snap.txStartPending) {
        stopPttClock();
        engine.stopTransmission().catch(() => {});
      }
    };
    containerEl.addEventListener("pointerup", releasePtt);
    containerEl.addEventListener("pointercancel", releasePtt);

    containerEl.addEventListener("keydown", (evt) => {
      const btn = evt.target instanceof Element ? evt.target.closest("#sfRadioPttBtn") : null;
      if (!btn || btn.disabled || evt.repeat) return;
      if (evt.code === "Space" || evt.code === "Enter") {
        evt.preventDefault();
        const snap = engine.getSnapshot();
        if (snap.activeChannelId && !snap.transmitting) {
          lastError = null;
          const aud = isTeacherAudienceCategory(snap.activeChannel?.channel_category)
            ? snap.selectedTeacherAudience || ""
            : "";
          engine
            .startTransmission(snap.activeChannelId, {
              isEmergency: Boolean(emergencyArmed && snap.activeChannel?.can_emergency_broadcast),
              broadcastAudience: aud,
            })
            .then((res) => {
              if (res?.ok) startPttClock();
            });
        }
      }
    });

    containerEl.addEventListener("keyup", (evt) => {
      if (evt.code === "Space" || evt.code === "Enter") {
        releasePtt();
      }
    });
  }

  if (emergencyHostEl) {
    emergencyHostEl.addEventListener("click", (evt) => {
      const target = evt.target;
      if (!(target instanceof Element)) return;
      if (target.closest("[data-radio-alert-unlock]")) {
        engine.unlockPendingAudioPlayback().then(() => {
          if (lastError?.code === "AUTOPLAY_BLOCKED") lastError = null;
          if (incomingAlert?.autoplayBlocked) {
            incomingAlert = { ...incomingAlert, autoplayBlocked: false };
          }
          renderAll();
        });
        return;
      }
      const openBtn = target.closest("[data-radio-alert-open]");
      if (openBtn) {
        const cid = openBtn.getAttribute("data-radio-alert-open");
        const msgId = incomingAlert?.messageId;
        incomingAlert = null;
        renderEmergencyBanner();
        if (typeof onNavigateToRadio === "function") onNavigateToRadio();
        if (cid) engine.selectChannel(cid).catch(() => {});
        if (msgId) handlePlayMessage(msgId).catch(() => {});
        else engine.unlockPendingAudioPlayback().catch(() => {});
        return;
      }
      if (target.closest("[data-radio-alert-dismiss]")) {
        incomingAlert = null;
        renderEmergencyBanner();
      }
    });
  }

  return {
    start: () => engine.start(),
    stop: () => {
      stopPttClock();
      stopVoiceNoteClock();
      if (activeAudioEl) {
        activeAudioEl.pause();
        activeAudioEl = null;
      }
      playingMessageId = "";
      autoPlayUnreadQueue = false;
      mobileRailOpen = false;
      incomingAlert = null;
      lastError = null;
      modalMode = "";
      renderEmergencyBanner();
      engine.stop();
    },
    refresh: () => engine.refreshBootstrap(),
    getSnapshot: () => engine.getSnapshot(),
  };
}

/**
 * Receive-only Parent Broadcast Radio Receiver for the Parent Portal.
 * Parents strictly listen to official Administrator broadcasts from their own school.
 * Zero microphone, transmit, channel creation, or staff directory controls.
 */
export function mountParentRadioReceiver({
  containerEl,
  navBtnEl,
  alertHostEl,
  db,
  getSchoolId,
  getUserId,
  getAccessToken,
  onNavigateToRadio,
  onSummaryChange,
  onToast,
} = {}) {
  const SPEED_OPTIONS = [1, 1.25, 1.5];
  let lastError = null;
  let incomingAlert = null;
  let playingMessageId = "";
  let activeAudioEl = null;
  let autoPlayUnreadQueue = false;
  let lastSummaryKey = "";
  let playbackRate = 1;
  try {
    const saved = Number(localStorage.getItem("sf_parent_radio_speed"));
    if (SPEED_OPTIONS.includes(saved)) playbackRate = saved;
  } catch {
    // Ignore storage restriction
  }

  const engine = createRadioEngine({
    db,
    portal: "parent",
    getSchoolId,
    getUserId,
    getAccessToken,
    onStateChange: () => renderAll(),
    onError: (message, details = {}) => {
      lastError = { message, code: details.code || "" };
      renderAll();
    },
    onIncomingBroadcast: (payload) => {
      incomingAlert = payload;
      renderAlertBanner();
      if (typeof onToast === "function") {
        const sender = payload.speakerName || "School Administrator";
        const sch = payload.schoolName || "Your School";
        onToast(`${sender} (${sch}) sent a voice broadcast.`, {
          type: payload.isEmergency ? "error" : "info",
          title: payload.isEmergency ? "Urgent School Broadcast" : "School Broadcast",
        });
      }
    },
    onVoiceMessageReceived: (payload) => {
      incomingAlert = {
        channelId: payload.channelId,
        channelName: payload.channelName || "Parents Broadcast",
        speakerName: payload.senderName || "School Administrator",
        speakerRole: payload.senderRole || "admin",
        schoolName: payload.schoolName || "Your School",
        isEmergency: Boolean(payload.isEmergency),
        messageId: payload.messageId,
      };
      renderAlertBanner();
    },
    onAutoplayBlocked: (meta = {}) => {
      lastError = {
        message: "Tap 'Enable Audio' to listen to the live broadcast from your school.",
        code: "AUTOPLAY_BLOCKED",
      };
      if (!incomingAlert) {
        incomingAlert = {
          channelId: meta?.channelId || "",
          channelName: meta?.channelName || "Parents Broadcast",
          speakerName: meta?.fromName || "School Administrator",
          speakerRole: "admin",
          schoolName: engine.getSnapshot().school?.name || "Your School",
          isEmergency: Boolean(meta?.isEmergency),
          messageId: meta?.messageId || "",
          autoplayBlocked: true,
        };
      } else {
        incomingAlert = { ...incomingAlert, autoplayBlocked: true };
      }
      renderAll();
    },
  });

  function getUnreadOrderedMessages(snap) {
    return (Array.isArray(snap?.activeMessages) ? snap.activeMessages : [])
      .filter((m) => m && !m.listened)
      .slice()
      .sort((a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")));
  }

  function stopActivePlayback({ clearQueue = true } = {}) {
    if (clearQueue) autoPlayUnreadQueue = false;
    if (activeAudioEl) {
      activeAudioEl.onended = null;
      activeAudioEl.onerror = null;
      activeAudioEl.pause();
      activeAudioEl = null;
    }
    playingMessageId = "";
  }

  async function handlePlayBroadcast(messageId, { fromQueue = false } = {}) {
    if (!fromQueue && playingMessageId === messageId && activeAudioEl) {
      stopActivePlayback({ clearQueue: true });
      renderAll();
      return;
    }
    stopActivePlayback({ clearQueue: !fromQueue });
    try {
      const resp = await engine.playSignedVoiceMessage(messageId, { auto: false, skipLocalPlay: true });
      if (!resp?.playbackUrl) {
        autoPlayUnreadQueue = false;
        renderAll();
        return;
      }
      const audio = new Audio(resp.playbackUrl);
      audio.playbackRate = playbackRate;
      activeAudioEl = audio;
      playingMessageId = messageId;
      audio.onended = () => {
        playingMessageId = "";
        activeAudioEl = null;
        if (autoPlayUnreadQueue) {
          const nextUnread = getUnreadOrderedMessages(engine.getSnapshot()).find(
            (m) => m.id !== messageId
          );
          if (nextUnread) {
            handlePlayBroadcast(nextUnread.id, { fromQueue: true }).catch(() => {
              autoPlayUnreadQueue = false;
              renderAll();
            });
            return;
          }
          autoPlayUnreadQueue = false;
        }
        renderAll();
      };
      audio.onerror = () => {
        playingMessageId = "";
        activeAudioEl = null;
        autoPlayUnreadQueue = false;
        lastError = { message: "Could not play this school broadcast audio clip.", code: "PLAYBACK_ERROR" };
        renderAll();
      };
      await audio.play();
      renderAll();
    } catch (err) {
      playingMessageId = "";
      autoPlayUnreadQueue = false;
      lastError = { message: err?.message || "Could not load this broadcast clip.", code: "PLAYBACK_ERROR" };
      renderAll();
    }
  }

  function emitSummary(snap) {
    if (typeof onSummaryChange !== "function") return;
    const bc = snap.channels[0] || null;
    const activeLock = bc && isFloorLockActive(bc.lock) ? bc.lock : null;
    const isLive = Boolean(activeLock);
    const msgs = Array.isArray(snap.activeMessages) ? snap.activeMessages : [];
    const unreadFromMessages = msgs.filter((m) => m && !m.listened).length;
    const unreadCount = Math.max(Number(bc?.unread_voice_count) || 0, unreadFromMessages);
    const latestMsg = msgs[0] || null;
    const latestBroadcast = activeLock
      ? {
          speakerName: activeLock.active_speaker_name || "School Administrator",
          senderName: activeLock.active_speaker_name || "School Administrator",
          isEmergency: Boolean(activeLock.is_emergency),
          createdAt: activeLock.acquired_at || "",
        }
      : latestMsg
        ? {
            id: latestMsg.id,
            senderName: latestMsg.sender_name || "School Administrator",
            isEmergency: Boolean(latestMsg.is_emergency),
            createdAt: latestMsg.created_at || "",
            listened: Boolean(latestMsg.listened),
          }
        : null;
    const key = `${isLive ? 1 : 0}:${unreadCount}:${msgs.length}:${latestBroadcast?.id || latestBroadcast?.speakerName || ""}`;
    if (key === lastSummaryKey) return;
    lastSummaryKey = key;
    try {
      onSummaryChange({
        isLive,
        unreadCount,
        totalCount: msgs.length,
        latestBroadcast,
      });
    } catch {
      // Never break radio UI on callback error
    }
  }

  function renderNavIndicator(snap) {
    if (!navBtnEl) return;
    const bc = snap.channels[0];
    const isLive = Boolean(bc && isFloorLockActive(bc.lock));
    const unread = Number(bc?.unread_voice_count) || 0;
    navBtnEl.classList.toggle("is-radio-live", isLive);
    const badge = navBtnEl.querySelector(".sf-radio-top-badge");
    if (badge) {
      badge.textContent = isLive ? "LIVE" : unread > 9 ? "9+" : String(unread);
      badge.classList.toggle("hidden", !isLive && unread === 0);
    }
  }

  function renderAlertBanner() {
    if (!alertHostEl) return;
    const snap = engine.getSnapshot();
    const bc = snap.channels[0];
    const liveLock = bc && isFloorLockActive(bc.lock) ? bc.lock : null;
    const schoolLabel = snap.school?.name || bc?.school_name || "Your School";
    const pendingAutoplay = snap.hasPendingAutoplay;
    const pendingMeta = snap.pendingAutoplayMeta || {};
    const active =
      incomingAlert ||
      (liveLock
        ? {
            channelId: bc.id,
            channelName: bc.display_name || "Parents Broadcast",
            speakerName: liveLock.active_speaker_name || "School Administrator",
            speakerRole: liveLock.active_speaker_role || "admin",
            schoolName: schoolLabel,
            isEmergency: Boolean(liveLock.is_emergency),
          }
        : pendingAutoplay
          ? {
              channelId: pendingMeta.channelId || bc?.id || "",
              channelName: pendingMeta.channelName || "Parents Broadcast",
              speakerName: pendingMeta.fromName || "School Administrator",
              speakerRole: "admin",
              schoolName: schoolLabel,
              isEmergency: Boolean(pendingMeta.isEmergency),
              messageId: pendingMeta.messageId || "",
              autoplayBlocked: true,
            }
          : null);

    if (!active) {
      alertHostEl.innerHTML = "";
      alertHostEl.classList.add("hidden");
      return;
    }

    const needsUnlock = Boolean(pendingAutoplay || active.autoplayBlocked);
    alertHostEl.classList.remove("hidden");
    alertHostEl.innerHTML = `
      <div class="sf-radio-alert-bar${active.isEmergency ? " is-emergency" : ""}" role="alert">
        <div class="sf-radio-alert-copy">
          <strong>${esc(active.isEmergency ? "Urgent School Broadcast" : needsUnlock ? "Tap to Hear School Broadcast" : "Live School Broadcast")} · ${esc(active.schoolName || schoolLabel)}</strong>
          <span>From ${esc(active.speakerName)} (${esc(formatRadioRoleLabel(active.speakerRole || "admin"))})</span>
        </div>
        <div class="sf-radio-alert-actions">
          ${
            needsUnlock
              ? `<button type="button" class="sf-radio-alert-btn" data-parent-radio-unlock="1">Enable Audio</button>`
              : ""
          }
          <button type="button" class="sf-radio-alert-btn" data-parent-radio-open="1">
            ${active.messageId ? "Listen Now" : "Open Broadcasts"}
          </button>
          <button type="button" class="sf-radio-alert-dismiss" data-parent-radio-dismiss="1" aria-label="Dismiss broadcast alert">Dismiss</button>
        </div>
      </div>
    `;
  }

  function renderAll() {
    const snap = engine.getSnapshot();
    renderNavIndicator(snap);
    renderAlertBanner();
    emitSummary(snap);
    if (!containerEl) return;

    if (!snap.me) {
      containerEl.innerHTML = `
        <div class="sf-radio-empty-shell">
          <h3>Connecting School Broadcasts…</h3>
          <p class="sf-radio-muted">Verifying your parent workspace for official school administrator announcements.</p>
        </div>
      `;
      return;
    }

    const bc = snap.channels[0] || null;
    const schoolName = snap.school?.name || bc?.school_name || snap.me?.schoolName || "Your School";
    const activeLock = bc && isFloorLockActive(bc.lock) ? bc.lock : null;
    const unreadList = getUnreadOrderedMessages(snap);
    const connLabel =
      snap.connectionState === "connected"
        ? "Connected"
        : snap.connectionState === "reconnecting"
          ? "Reconnecting…"
          : snap.connectionState === "offline"
            ? "Offline"
            : "Connecting…";

    containerEl.innerHTML = `
      <div class="sf-radio-shell">
        <div class="sf-radio-header">
          <div>
            <h2>School Broadcasts</h2>
            <p class="sf-radio-muted">
              Official voice announcements from <strong>${esc(schoolName)}</strong> · Receive-only · ${esc(connLabel)}
            </p>
          </div>
          <div class="sf-radio-header-controls">
            <button type="button" class="secondary btn-sm" id="sfParentRadioSpeedBtn" aria-label="Change broadcast playback speed">Speed: ${esc(String(playbackRate))}x</button>
            <button type="button" class="secondary btn-sm" id="sfParentRadioRefreshBtn">Refresh</button>
          </div>
        </div>

        ${
          lastError
            ? `
          <div class="sf-radio-error-banner" role="alert">
            <div class="sf-radio-error-copy">
              <strong>Broadcast notice</strong>
              <span>${esc(lastError.message)}</span>
            </div>
            <div class="sf-radio-error-actions">
              ${
                lastError.code === "AUTOPLAY_BLOCKED"
                  ? `<button type="button" class="btn-sm" id="sfParentRadioUnlockBtn">Enable Audio</button>`
                  : ""
              }
              <button type="button" class="secondary btn-sm" id="sfParentRadioDismissErrBtn">Dismiss</button>
            </div>
          </div>`
            : ""
        }

        <section class="sf-radio-stage" aria-label="Official school parent broadcasts">
          <div class="sf-radio-stage-head">
            <div>
              <h3>${esc(bc?.display_name || "Parents Broadcast")}</h3>
              <div class="sf-radio-stage-meta">
                <span>${esc(schoolName)}</span>
                <span aria-hidden="true">·</span>
                <span>Administrator Announcements Only (Receive-Only)</span>
              </div>
            </div>
          </div>

          <div class="sf-radio-console" style="padding:18px 20px;">
            <div class="sf-radio-floor-status${activeLock ? " is-rx" : ""}">
              ${
                activeLock
                  ? `<strong>${esc(activeLock.active_speaker_name || "School Administrator")} (${esc(formatRadioRoleLabel(activeLock.active_speaker_role || "admin"))}) · ${esc(schoolName)} is broadcasting live now</strong>${activeLock.is_emergency ? " · Urgent" : ""}`
                  : `<span>Listening for official broadcasts from ${esc(schoolName)} administrators · Parent accounts are receive-only</span>`
              }
            </div>
          </div>

          <div class="sf-radio-voicenotes">
            <div class="sf-radio-voicenotes-head">
              <h4>Recent School Broadcasts (${snap.activeMessages.length})</h4>
              ${
                autoPlayUnreadQueue
                  ? `<button type="button" class="secondary btn-sm" id="sfParentRadioPlayUnreadBtn">Stop Queue</button>`
                  : unreadList.length > 0
                    ? `<button type="button" class="btn-sm" id="sfParentRadioPlayUnreadBtn">Play Unread (${unreadList.length})</button>`
                    : ""
              }
            </div>
            <div class="sf-radio-voicenotes-list">
              ${
                snap.activeMessages.length
                  ? snap.activeMessages
                      .map((m) => {
                        const isPlaying = playingMessageId === m.id;
                        const roleLabel = m.sender_role_label || formatRadioRoleLabel(m.sender_role || "admin");
                        const msgSchool = m.school_name || schoolName;
                        return `
                          <div class="sf-radio-vn-row${m.is_emergency ? " is-emergency" : ""}${!m.listened ? " is-unread" : ""}">
                            <button type="button" class="sf-radio-vn-play" data-parent-radio-play="${esc(m.id)}" aria-label="${isPlaying ? "Pause" : "Play"} broadcast from ${esc(m.sender_name)}">
                              ${isPlaying ? "Pause" : "Play"}
                            </button>
                            <div class="sf-radio-vn-meta">
                              <strong>${esc(m.sender_name)} · ${esc(roleLabel)}</strong>
                              <span>${esc(msgSchool)}${m.is_emergency ? " · Urgent Broadcast" : " · Official Broadcast"} · <span class="sf-mono-nums">${esc(formatRadioDurationMs(m.duration_ms))}</span> · ${esc(formatClock(m.created_at))}${!m.listened ? " · New" : ""}</span>
                            </div>
                          </div>
                        `;
                      })
                      .join("")
                  : `<p class="sf-radio-list-empty">No school voice broadcasts from ${esc(schoolName)} yet. When an administrator sends a live announcement, it will appear and play here automatically.</p>`
              }
            </div>
          </div>
        </section>
      </div>
    `;
  }

  if (containerEl) {
    containerEl.addEventListener("click", (evt) => {
      const target = evt.target;
      if (!(target instanceof Element)) return;
      if (target.closest("#sfParentRadioSpeedBtn")) {
        const idx = SPEED_OPTIONS.indexOf(playbackRate);
        playbackRate = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
        if (activeAudioEl) activeAudioEl.playbackRate = playbackRate;
        try {
          localStorage.setItem("sf_parent_radio_speed", String(playbackRate));
        } catch {
          // Ignore storage error
        }
        renderAll();
        return;
      }
      if (target.closest("#sfParentRadioPlayUnreadBtn")) {
        if (autoPlayUnreadQueue) {
          stopActivePlayback({ clearQueue: true });
          renderAll();
          return;
        }
        const unreadList = getUnreadOrderedMessages(engine.getSnapshot());
        if (unreadList.length > 0) {
          autoPlayUnreadQueue = true;
          handlePlayBroadcast(unreadList[0].id, { fromQueue: true }).catch(() => {
            autoPlayUnreadQueue = false;
            renderAll();
          });
        }
        return;
      }
      if (target.closest("#sfParentRadioRefreshBtn")) {
        engine
          .refreshBootstrap()
          .then(() => {
            const cid = engine.getSnapshot().activeChannelId;
            if (cid) return engine.loadMessages(cid);
            return null;
          })
          .catch(() => {});
        return;
      }
      if (target.closest("#sfParentRadioUnlockBtn")) {
        engine.unlockPendingAudioPlayback().then(() => {
          lastError = null;
          renderAll();
        });
        return;
      }
      if (target.closest("#sfParentRadioDismissErrBtn")) {
        lastError = null;
        renderAll();
        return;
      }
      const playBtn = target.closest("[data-parent-radio-play]");
      if (playBtn) {
        handlePlayBroadcast(playBtn.getAttribute("data-parent-radio-play")).catch(() => {});
      }
    });
  }

  if (alertHostEl) {
    alertHostEl.addEventListener("click", (evt) => {
      const target = evt.target;
      if (!(target instanceof Element)) return;
      if (target.closest("[data-parent-radio-unlock]")) {
        engine.unlockPendingAudioPlayback().then(() => {
          if (lastError?.code === "AUTOPLAY_BLOCKED") lastError = null;
          if (incomingAlert?.autoplayBlocked) {
            incomingAlert = { ...incomingAlert, autoplayBlocked: false };
          }
          renderAll();
        });
        return;
      }
      if (target.closest("[data-parent-radio-open]")) {
        const msgId = incomingAlert?.messageId;
        incomingAlert = null;
        renderAlertBanner();
        if (typeof onNavigateToRadio === "function") onNavigateToRadio();
        if (msgId) handlePlayBroadcast(msgId).catch(() => {});
        else engine.unlockPendingAudioPlayback().catch(() => {});
        return;
      }
      if (target.closest("[data-parent-radio-dismiss]")) {
        incomingAlert = null;
        renderAlertBanner();
      }
    });
  }

  return {
    start: () => engine.start(),
    stop: () => {
      stopActivePlayback({ clearQueue: true });
      incomingAlert = null;
      lastError = null;
      lastSummaryKey = "";
      renderAlertBanner();
      engine.stop();
    },
    refresh: () =>
      engine.refreshBootstrap().then((data) => {
        const cid = engine.getSnapshot().activeChannelId;
        if (cid) return engine.loadMessages(cid);
        return data;
      }),
    getSnapshot: () => engine.getSnapshot(),
  };
}
