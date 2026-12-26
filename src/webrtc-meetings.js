// Zero-Cost Built-In SchoolFlow Virtual Classroom & WebRTC Meeting Room
// - Real-time P2P Audio/Video Mesh (RTCPeerConnection + public STUN servers, unlimited duration, $0 cost)
// - Dual-path real-time sync: Supabase Realtime Broadcast/Presence + WebRTC RTCDataChannel with idempotent deduplication
// - Pre-Join Green Room (camera preview, live mic meter, device selector, low-data audio-only toggle)
// - Classroom Spotlight / Grid / Pin layout + Active Speaker detection (Web Audio API)
// - Collaborative Real-Time Classroom Whiteboard (with late-joiner sync, host lock, PNG export)
// - Live Classroom Chat, Participants Roster, Floating Reactions, and Host Classroom Controls

import {
  WHITEBOARD_COLORS,
  WHITEBOARD_SIZES,
  mountClassroomWhiteboard,
  createAudioLevelMonitor,
} from "./classroom-whiteboard.js";

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

const REACTION_CHOICES = [
  { key: "thumbs", emoji: "👍", label: "Thumbs up" },
  { key: "clap", emoji: "👏", label: "Applause" },
  { key: "idea", emoji: "💡", label: "Great point" },
  { key: "heart", emoji: "❤️", label: "Appreciate" },
  { key: "question", emoji: "❓", label: "Question" },
];

function escHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch])
  );
}

function escapeCssAttr(value) {
  const str = String(value ?? "");
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
    return CSS.escape(str);
  }
  return str.replace(/[^a-zA-Z0-9_-]/g, "\\$&");
}

function getUserMediaWithTimeout(constraints, timeoutMs = 8000) {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
    return Promise.reject(new Error("MediaDevices unavailable"));
  }
  let timer = null;
  const mediaPromise = navigator.mediaDevices.getUserMedia(constraints);
  const timeoutPromise = new Promise((_, reject) => {
    timer = window.setTimeout(() => {
      const err = new Error("Camera or microphone request timed out");
      err.name = "TimeoutError";
      reject(err);
    }, timeoutMs);
  });
  return Promise.race([mediaPromise, timeoutPromise]).finally(() => {
    if (timer !== null) window.clearTimeout(timer);
  });
}

export function formatMeetingAudience(audienceType) {
  const map = {
    staff_only: "Staff Only",
    direct_parent: "Parent Conference",
    direct_student: "Student Session (Verified ID)",
    custom_invitees: "Invited Participants",
    class_parents: "Virtual Classroom · Class Parents",
    school_community: "Whole School / PTA",
  };
  return map[audienceType] || "Virtual Classroom";
}

export function formatMeetingTime(iso) {
  if (!iso) return "Now";
  try {
    return new Date(iso).toLocaleString([], {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

function formatRoleBadge(role, isHost) {
  if (isHost) return "Host";
  const r = String(role || "").toLowerCase();
  if (r === "admin") return "Admin";
  if (r === "head_teacher") return "Head Teacher";
  if (r === "teacher") return "Teacher";
  if (r === "parent") return "Parent";
  if (r === "student") return "Student";
  return "";
}

function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function getInitials(name) {
  const parts = String(name || "User")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "U";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Pure idempotent event deduplicator (bounded LRU-style Set)
 * Ensures dual-transport (RTCDataChannel + Supabase Broadcast) & reconnects never duplicate events.
 */
export function createRoomEventDeduplicator(maxEntries = 1200) {
  const seen = new Set();
  return {
    accept(eventId) {
      if (!eventId) return true;
      if (seen.has(eventId)) return false;
      seen.add(eventId);
      if (seen.size > maxEntries) {
        const first = seen.values().next().value;
        if (first !== undefined) seen.delete(first);
      }
      return true;
    },
    has(eventId) {
      return seen.has(eventId);
    },
    size: () => seen.size,
  };
}

let activeRoomController = null;

export function closeActiveMeetingRoom() {
  if (activeRoomController) {
    activeRoomController.leave({ silent: true });
    activeRoomController = null;
  }
}

export async function openMeetingRoom({
  db,
  meeting,
  participant,
  isHost = false,
  isRejoin = false,
  schoolName = "",
  skipLobby = false,
  onJoinedRoom,
  onLeave,
  onEndForAll,
}) {
  if (!db || !meeting?.id) {
    throw new Error("Virtual classroom could not be opened because the meeting details are missing.");
  }

  closeActiveMeetingRoom();

  const myPeerId = `${participant?.userId || "peer"}-${Math.random().toString(36).slice(2, 8)}`;
  const myName = String(participant?.name || "Participant").trim() || "Participant";
  const myRole = String(participant?.role || "member").trim().toLowerCase();
  const initialAudioOnly = String(meeting.call_mode || "video").toLowerCase() === "audio";

  let closed = false;
  let joinedRoom = false;
  let audioOnly = initialAudioOnly;
  let micMuted = false;
  let camOff = initialAudioOnly;
  let handRaised = false;
  let screenSharing = false;
  let mirrorSelf = true;
  let layoutMode = "grid"; // 'grid' | 'spotlight'
  let pinnedPeerId = "";
  let whiteboardOpen = false;
  let whiteboardLocked = false;
  let sidePanelTab = ""; // '' (closed) | 'chat' | 'people' | 'devices'
  let unreadChatCount = 0;
  let selectedAudioDeviceId = "";
  let selectedVideoDeviceId = "";
  let localSpeaking = false;

  let localStream = null;
  let screenStream = null;
  let channel = null;
  let timerHandle = null;
  let statsHandle = null;
  let localAudioMonitor = null;
  let whiteboardCtrl = null;
  let startedMs = Date.now();

  const dedup = createRoomEventDeduplicator(1500);
  const peers = new Map(); // remotePeerId -> { pc, dc, meta, stream, pendingCandidates, audioMonitor, speaking, linkState, rttMs }
  const presenceMeta = new Map(); // peerId -> presence object
  const chatMessages = []; // { id, fromPeerId, name, role, isHost, text, ts }

  // Build root overlay
  const overlay = document.createElement("div");
  overlay.className = "sf-call-overlay";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", `SchoolFlow Virtual Classroom: ${meeting.title || "Call"}`);

  const subtitleSchool = schoolName ? `${escHtml(schoolName)} · ` : "";

  overlay.innerHTML = `
    <div id="sfLobbyView" class="sf-lobby-shell${skipLobby ? " hidden" : ""}">
      <div class="sf-lobby-card">
        <div class="sf-lobby-preview-col">
          <div id="sfLobbyTile" class="sf-lobby-video-box">
            <video id="sfLobbyVideo" class="sf-lobby-video is-mirrored" autoplay playsinline muted></video>
            <div class="sf-call-avatar-stage">
              <div class="sf-call-avatar">${escHtml(getInitials(myName))}</div>
              <div id="sfLobbyAvatarSub" class="sf-call-avatar-sub">${camOff ? "Camera Off (Audio-Only)" : "Checking camera…"}</div>
            </div>
            <div class="sf-lobby-meter-bar" aria-label="Microphone volume level">
              <span class="sf-lobby-meter-label">Mic</span>
              <div class="sf-lobby-meter-track"><div id="sfLobbyMicFill" class="sf-lobby-meter-fill"></div></div>
            </div>
          </div>
          <div class="sf-lobby-quick-toggles">
            <button type="button" id="sfLobbyMicBtn" class="sf-call-btn" aria-pressed="false">Mic On</button>
            <button type="button" id="sfLobbyCamBtn" class="sf-call-btn" aria-pressed="${camOff ? "true" : "false"}">${camOff ? "Camera Off" : "Camera On"}</button>
            <button type="button" id="sfLobbyLowDataBtn" class="sf-call-btn${audioOnly ? " is-active" : ""}" aria-pressed="${audioOnly ? "true" : "false"}">Low-Data Audio</button>
          </div>
        </div>

        <div class="sf-lobby-info-col">
          <span class="sf-lobby-kicker">${subtitleSchool}Virtual Classroom · $0 Direct WebRTC</span>
          <h2 class="sf-lobby-title">${escHtml(meeting.title || "SchoolFlow Virtual Classroom")}</h2>
          <p class="sf-lobby-meta">
            ${escHtml(formatMeetingAudience(meeting.audience_type))} · Joining as <strong>${escHtml(myName)}</strong>${formatRoleBadge(myRole, isHost) ? ` (${escHtml(formatRoleBadge(myRole, isHost))})` : ""}
          </p>
          <div id="sfLobbyNotice" class="sf-call-notice hidden" role="status"></div>

          <div class="sf-lobby-devices">
            <label class="sf-lobby-field">
              <span>Microphone</span>
              <select id="sfLobbyMicSelect"><option value="">Default Microphone</option></select>
            </label>
            <label class="sf-lobby-field">
              <span>Camera</span>
              <select id="sfLobbyCamSelect"><option value="">Default Camera</option></select>
            </label>
          </div>

          <div class="sf-lobby-actions">
            <button type="button" id="sfLobbyJoinBtn" class="sf-lobby-join-btn">${isRejoin ? "Rejoin Virtual Classroom" : "Join Virtual Classroom"}</button>
            <button type="button" id="sfLobbyCancelBtn" class="sf-call-btn">Cancel</button>
          </div>
          <p class="sf-lobby-footnote">Direct peer-to-peer WebRTC connection with live whiteboard, screen sharing, and classroom chat. Leaving a call keeps the meeting live so you can rejoin anytime.</p>
        </div>
      </div>
    </div>

    <div id="sfRoomView" class="sf-call-shell${skipLobby ? "" : " hidden"}">
      <header class="sf-call-header">
        <div class="sf-call-title-wrap">
          <div class="sf-call-live-dot" aria-hidden="true"></div>
          <div>
            <h3 class="sf-call-title">${escHtml(meeting.title || "SchoolFlow Virtual Classroom")}</h3>
            <div class="sf-call-sub">
              <span>${escHtml(formatMeetingAudience(meeting.audience_type))}</span>
              <span aria-hidden="true">·</span>
              <span id="sfCallModeBadge">${audioOnly ? "Audio-Only (Low Data)" : "Video & Audio"}</span>
              <span aria-hidden="true">·</span>
              <span id="sfCallTimer">00:00</span>
            </div>
          </div>
        </div>
        <div class="sf-call-header-right">
          <div class="sf-call-layout-switch" role="group" aria-label="Stage layout">
            <button type="button" id="sfLayoutGridBtn" class="sf-call-mini-btn is-active" aria-pressed="true">Grid</button>
            <button type="button" id="sfLayoutSpotBtn" class="sf-call-mini-btn" aria-pressed="false">Spotlight</button>
          </div>
          <span class="sf-call-pill" id="sfCallCount">1 in classroom</span>
          <span class="sf-call-pill sf-call-conn" id="sfCallStatus">Connecting…</span>
        </div>
      </header>

      <div id="sfCallNotice" class="sf-call-notice hidden" role="status"></div>

      <div class="sf-call-body">
        <main id="sfCallStage" class="sf-call-stage">
          <div id="sfWhiteboardWrap" class="sf-wb-wrap hidden" aria-label="Collaborative classroom whiteboard">
            <div class="sf-wb-toolbar">
              <div class="sf-wb-group">
                <button type="button" class="sf-wb-tool is-active" data-wb-tool="pen">Pen</button>
                <button type="button" class="sf-wb-tool" data-wb-tool="highlighter">Highlight</button>
                <button type="button" class="sf-wb-tool" data-wb-tool="eraser">Eraser</button>
              </div>
              <div class="sf-wb-group sf-wb-colors" aria-label="Chalk colors">
                ${WHITEBOARD_COLORS.map(
                  (c, idx) =>
                    `<button type="button" class="sf-wb-swatch${idx === 0 ? " is-active" : ""}" data-wb-color="${c.hex}" title="${c.label}" aria-label="${c.label}" style="background:${c.hex}"></button>`
                ).join("")}
              </div>
              <div class="sf-wb-group">
                ${WHITEBOARD_SIZES.map(
                  (s, idx) =>
                    `<button type="button" class="sf-wb-size${idx === 1 ? " is-active" : ""}" data-wb-size="${s.width}">${s.label}</button>`
                ).join("")}
              </div>
              <div class="sf-wb-group sf-wb-actions">
                <button type="button" id="sfWbUndoBtn" class="sf-wb-tool">Undo</button>
                <button type="button" id="sfWbClearBtn" class="sf-wb-tool">Clear</button>
                <button type="button" id="sfWbSaveBtn" class="sf-wb-tool">Save PNG</button>
                ${
                  isHost
                    ? `<button type="button" id="sfWbLockBtn" class="sf-wb-tool" aria-pressed="false">Guests Can Draw</button>`
                    : `<span id="sfWbGuestLockBadge" class="sf-wb-lock-tag hidden">View Only</span>`
                }
                <button type="button" id="sfWbCloseBtn" class="sf-wb-tool">Close Board</button>
              </div>
            </div>
            <div class="sf-wb-canvas-host">
              <canvas id="sfWbCanvas" class="sf-wb-canvas"></canvas>
            </div>
          </div>

          <div id="sfCallGrid" class="sf-call-grid" data-count="1"></div>
          <div id="sfReactionLayer" class="sf-reaction-layer" aria-hidden="true"></div>
        </main>

        <aside id="sfSidePanel" class="sf-call-side hidden" aria-label="Classroom tools">
          <div class="sf-side-tabs" role="tablist">
            <button type="button" class="sf-side-tab" data-side-tab="chat" role="tab">Chat</button>
            <button type="button" class="sf-side-tab" data-side-tab="people" role="tab">People</button>
            <button type="button" class="sf-side-tab" data-side-tab="devices" role="tab">Devices</button>
            <button type="button" id="sfCloseSideBtn" class="sf-side-close" aria-label="Close side panel">×</button>
          </div>

          <div id="sfPanelChat" class="sf-side-pane hidden">
            <div id="sfChatFeed" class="sf-room-chat-feed">
              <p class="sf-side-empty">Messages sent here are shared live with everyone in the classroom and are not saved after the call ends.</p>
            </div>
            <form id="sfChatForm" class="sf-room-chat-form">
              <input id="sfChatInput" type="text" maxlength="600" placeholder="Send a message to the classroom…" autocomplete="off">
              <button type="submit" class="sf-call-mini-btn is-active">Send</button>
            </form>
          </div>

          <div id="sfPanelPeople" class="sf-side-pane hidden">
            ${
              isHost
                ? `<div class="sf-host-panel-actions">
                    <button type="button" id="sfPanelMuteAllBtn" class="sf-call-mini-btn">Mute All</button>
                    <button type="button" id="sfPanelLowerHandsBtn" class="sf-call-mini-btn">Lower Hands</button>
                  </div>`
                : ""
            }
            <div id="sfPeopleList" class="sf-people-list"></div>
          </div>

          <div id="sfPanelDevices" class="sf-side-pane hidden">
            <div class="sf-devices-form">
              <label class="sf-lobby-field">
                <span>Microphone</span>
                <select id="sfRoomMicSelect"><option value="">Default Microphone</option></select>
              </label>
              <label class="sf-lobby-field">
                <span>Camera</span>
                <select id="sfRoomCamSelect"><option value="">Default Camera</option></select>
              </label>
              <label class="sf-device-check">
                <input type="checkbox" id="sfRoomMirrorCheck" checked>
                <span>Mirror my camera preview</span>
              </label>
              <label class="sf-device-check">
                <input type="checkbox" id="sfRoomLowDataCheck"${audioOnly ? " checked" : ""}>
                <span>Low-Data Audio-Only mode (saves bandwidth)</span>
              </label>
              <div class="sf-device-info-box">
                <strong>Connection Architecture</strong>
                <p>Direct WebRTC peer-to-peer streams over encrypted DTLS/SRTP with Supabase Realtime signaling ($0/min, unlimited duration).</p>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <footer class="sf-call-controls" aria-label="Classroom controls">
        <div class="sf-call-ctrl-group">
          <button type="button" id="sfBtnMic" class="sf-call-btn" aria-pressed="false" title="Mute or unmute microphone">
            <span class="sf-call-btn-label">Mute Mic</span>
          </button>
          <button type="button" id="sfBtnCam" class="sf-call-btn" aria-pressed="${camOff ? "true" : "false"}" title="Turn camera on or off">
            <span class="sf-call-btn-label">${camOff ? "Camera Off" : "Camera On"}</span>
          </button>
          <button type="button" id="sfBtnScreen" class="sf-call-btn" aria-pressed="false" title="Share screen">
            <span class="sf-call-btn-label">Share Screen</span>
          </button>
          <button type="button" id="sfBtnWhiteboard" class="sf-call-btn" aria-pressed="false" title="Open collaborative classroom whiteboard">
            <span class="sf-call-btn-label">Whiteboard</span>
          </button>
        </div>

        <div class="sf-call-ctrl-group">
          <button type="button" id="sfBtnHand" class="sf-call-btn" aria-pressed="false" title="Raise or lower hand">
            <span class="sf-call-btn-label">Raise Hand</span>
          </button>
          <div class="sf-react-popover-wrap">
            <button type="button" id="sfBtnReact" class="sf-call-btn" aria-expanded="false" title="Send classroom reaction">
              <span class="sf-call-btn-label">React</span>
            </button>
            <div id="sfReactMenu" class="sf-react-menu hidden" role="menu">
              ${REACTION_CHOICES.map(
                (r) =>
                  `<button type="button" class="sf-react-opt" data-react-emoji="${r.emoji}" title="${r.label}" aria-label="${r.label}">${r.emoji}</button>`
              ).join("")}
            </div>
          </div>
          <button type="button" id="sfBtnChat" class="sf-call-btn" aria-pressed="false" title="Open classroom chat">
            <span class="sf-call-btn-label">Chat</span>
            <span id="sfChatUnreadBadge" class="sf-btn-badge hidden">0</span>
          </button>
          <button type="button" id="sfBtnPeople" class="sf-call-btn" aria-pressed="false" title="View participants">
            <span class="sf-call-btn-label">People</span>
          </button>
          <button type="button" id="sfBtnDevices" class="sf-call-btn" aria-pressed="false" title="Audio and video settings">
            <span class="sf-call-btn-label">Devices</span>
          </button>
        </div>

        <div class="sf-call-ctrl-group">
          ${
            isHost
              ? `<button type="button" id="sfBtnMuteAll" class="sf-call-btn sf-call-btn-warn" title="Mute all other participants">
                  <span class="sf-call-btn-label">Mute All</span>
                </button>
                <button type="button" id="sfBtnEndAll" class="sf-call-btn sf-call-btn-danger" title="End classroom for everyone">
                  <span class="sf-call-btn-label">End for All</span>
                </button>`
              : ""
          }
          <button type="button" id="sfBtnLeave" class="sf-call-btn sf-call-btn-leave" title="Leave classroom">
            <span class="sf-call-btn-label">Leave</span>
          </button>
        </div>
      </footer>
    </div>
  `;

  document.body.appendChild(overlay);
  document.body.classList.add("sf-call-open");

  // Query elements
  const lobbyView = overlay.querySelector("#sfLobbyView");
  const roomView = overlay.querySelector("#sfRoomView");
  const lobbyTile = overlay.querySelector("#sfLobbyTile");
  const lobbyVideo = overlay.querySelector("#sfLobbyVideo");
  const lobbyAvatarSub = overlay.querySelector("#sfLobbyAvatarSub");
  const lobbyMicFill = overlay.querySelector("#sfLobbyMicFill");
  const lobbyMicBtn = overlay.querySelector("#sfLobbyMicBtn");
  const lobbyCamBtn = overlay.querySelector("#sfLobbyCamBtn");
  const lobbyLowDataBtn = overlay.querySelector("#sfLobbyLowDataBtn");
  const lobbyNoticeEl = overlay.querySelector("#sfLobbyNotice");
  const lobbyMicSelect = overlay.querySelector("#sfLobbyMicSelect");
  const lobbyCamSelect = overlay.querySelector("#sfLobbyCamSelect");
  const lobbyJoinBtn = overlay.querySelector("#sfLobbyJoinBtn");
  const lobbyCancelBtn = overlay.querySelector("#sfLobbyCancelBtn");

  const stageEl = overlay.querySelector("#sfCallStage");
  const gridEl = overlay.querySelector("#sfCallGrid");
  const noticeEl = overlay.querySelector("#sfCallNotice");
  const countEl = overlay.querySelector("#sfCallCount");
  const statusEl = overlay.querySelector("#sfCallStatus");
  const timerEl = overlay.querySelector("#sfCallTimer");
  const modeBadgeEl = overlay.querySelector("#sfCallModeBadge");
  const layoutGridBtn = overlay.querySelector("#sfLayoutGridBtn");
  const layoutSpotBtn = overlay.querySelector("#sfLayoutSpotBtn");

  const wbWrap = overlay.querySelector("#sfWhiteboardWrap");
  const wbCanvas = overlay.querySelector("#sfWbCanvas");
  const wbUndoBtn = overlay.querySelector("#sfWbUndoBtn");
  const wbClearBtn = overlay.querySelector("#sfWbClearBtn");
  const wbSaveBtn = overlay.querySelector("#sfWbSaveBtn");
  const wbLockBtn = overlay.querySelector("#sfWbLockBtn");
  const wbGuestLockBadge = overlay.querySelector("#sfWbGuestLockBadge");
  const wbCloseBtn = overlay.querySelector("#sfWbCloseBtn");
  const reactionLayer = overlay.querySelector("#sfReactionLayer");

  const sidePanel = overlay.querySelector("#sfSidePanel");
  const closeSideBtn = overlay.querySelector("#sfCloseSideBtn");
  const panelChat = overlay.querySelector("#sfPanelChat");
  const panelPeople = overlay.querySelector("#sfPanelPeople");
  const panelDevices = overlay.querySelector("#sfPanelDevices");
  const chatFeedEl = overlay.querySelector("#sfChatFeed");
  const chatFormEl = overlay.querySelector("#sfChatForm");
  const chatInputEl = overlay.querySelector("#sfChatInput");
  const chatUnreadBadge = overlay.querySelector("#sfChatUnreadBadge");
  const peopleListEl = overlay.querySelector("#sfPeopleList");
  const roomMicSelect = overlay.querySelector("#sfRoomMicSelect");
  const roomCamSelect = overlay.querySelector("#sfRoomCamSelect");
  const roomMirrorCheck = overlay.querySelector("#sfRoomMirrorCheck");
  const roomLowDataCheck = overlay.querySelector("#sfRoomLowDataCheck");

  const btnMic = overlay.querySelector("#sfBtnMic");
  const btnCam = overlay.querySelector("#sfBtnCam");
  const btnScreen = overlay.querySelector("#sfBtnScreen");
  const btnWhiteboard = overlay.querySelector("#sfBtnWhiteboard");
  const btnHand = overlay.querySelector("#sfBtnHand");
  const btnReact = overlay.querySelector("#sfBtnReact");
  const reactMenu = overlay.querySelector("#sfReactMenu");
  const btnChat = overlay.querySelector("#sfBtnChat");
  const btnPeople = overlay.querySelector("#sfBtnPeople");
  const btnDevices = overlay.querySelector("#sfBtnDevices");
  const btnMuteAll = overlay.querySelector("#sfBtnMuteAll");
  const btnEndAll = overlay.querySelector("#sfBtnEndAll");
  const btnLeave = overlay.querySelector("#sfBtnLeave");
  const panelMuteAllBtn = overlay.querySelector("#sfPanelMuteAllBtn");
  const panelLowerHandsBtn = overlay.querySelector("#sfPanelLowerHandsBtn");

  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== "function") {
    btnScreen.classList.add("hidden");
  }

  function showNotice(text, tone = "info") {
    const target = joinedRoom ? noticeEl : lobbyNoticeEl;
    if (!target) return;
    if (!text) {
      target.classList.add("hidden");
      target.textContent = "";
      return;
    }
    target.textContent = text;
    target.className = `sf-call-notice sf-call-notice-${tone}`;
  }

  function nextEventId() {
    return `${myPeerId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  }

  // Send real-time room events via BOTH Supabase Realtime Broadcast AND open WebRTC DataChannels
  function broadcastRoomEvent(event, payload = {}) {
    if (closed || !joinedRoom) return null;
    const envelope = {
      ...payload,
      from: myPeerId,
      eventId: payload.eventId || nextEventId(),
    };
    dedup.accept(envelope.eventId);

    if (channel) {
      Promise.resolve(
        channel.send({
          type: "broadcast",
          event,
          payload: envelope,
        })
      ).catch(() => {});
    }

    const dcPacket = JSON.stringify({ event, payload: envelope });
    for (const entry of peers.values()) {
      if (entry.dc && entry.dc.readyState === "open") {
        try {
          entry.dc.send(dcPacket);
        } catch {
          // Fallback already covered by Supabase Realtime Broadcast
        }
      }
    }
    return envelope;
  }

  function sendSignal(event, payload) {
    if (!channel || closed) return;
    Promise.resolve(
      channel.send({
        type: "broadcast",
        event,
        payload: { ...payload, from: myPeerId },
      })
    ).catch(() => {});
  }

  async function refreshDeviceLists() {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.enumerateDevices !== "function") return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const mics = devices.filter((d) => d.kind === "audioinput");
      const cams = devices.filter((d) => d.kind === "videoinput");
      const micHtml = mics.length
        ? mics
            .map(
              (d, i) =>
                `<option value="${escHtml(d.deviceId)}">${escHtml(d.label || `Microphone ${i + 1}`)}</option>`
            )
            .join("")
        : `<option value="">Default Microphone</option>`;
      const camHtml = cams.length
        ? cams
            .map(
              (d, i) =>
                `<option value="${escHtml(d.deviceId)}">${escHtml(d.label || `Camera ${i + 1}`)}</option>`
            )
            .join("")
        : `<option value="">Default Camera</option>`;

      for (const sel of [lobbyMicSelect, roomMicSelect]) {
        if (!sel) continue;
        sel.innerHTML = micHtml;
        if (selectedAudioDeviceId && mics.some((m) => m.deviceId === selectedAudioDeviceId)) {
          sel.value = selectedAudioDeviceId;
        }
      }
      for (const sel of [lobbyCamSelect, roomCamSelect]) {
        if (!sel) continue;
        sel.innerHTML = camHtml;
        if (selectedVideoDeviceId && cams.some((c) => c.deviceId === selectedVideoDeviceId)) {
          sel.value = selectedVideoDeviceId;
        }
      }
    } catch {
      // Ignore device enumeration errors
    }
  }

  function restartLocalAudioMonitor() {
    localAudioMonitor?.stop();
    localAudioMonitor = null;
    if (!localStream || !localStream.getAudioTracks().length) {
      if (lobbyMicFill) lobbyMicFill.style.width = "0%";
      localSpeaking = false;
      return;
    }
    localAudioMonitor = createAudioLevelMonitor(localStream, {
      onLevel: (norm) => {
        const effective = micMuted ? 0 : norm;
        if (!joinedRoom && lobbyMicFill) {
          lobbyMicFill.style.width = `${Math.round(effective * 100)}%`;
        }
        const speakingNow = effective > 0.18;
        if (speakingNow !== localSpeaking) {
          localSpeaking = speakingNow;
          const myTile = gridEl?.querySelector(`[data-peer-id="${escapeCssAttr(myPeerId)}"]`);
          myTile?.classList.toggle("is-speaking", localSpeaking);
        }
      },
    });
  }

  function syncLobbyPreviewUi() {
    const hasLiveVideo = Boolean(
      localStream &&
        localStream.getVideoTracks().some((t) => t.readyState === "live" && t.enabled) &&
        !camOff
    );
    if (lobbyVideo) {
      if (localStream && lobbyVideo.srcObject !== localStream) {
        lobbyVideo.srcObject = localStream;
        lobbyVideo.play().catch(() => {});
      }
      lobbyVideo.classList.toggle("is-mirrored", mirrorSelf);
    }
    lobbyTile?.classList.toggle("is-video-active", hasLiveVideo);
    if (lobbyAvatarSub) {
      lobbyAvatarSub.textContent = audioOnly
        ? "Low-Data Audio-Only Mode"
        : camOff
          ? "Camera Off"
          : "Camera Preview Ready";
    }
    if (lobbyMicBtn) {
      lobbyMicBtn.classList.toggle("is-off", micMuted);
      lobbyMicBtn.setAttribute("aria-pressed", String(micMuted));
      lobbyMicBtn.textContent = micMuted ? "Mic Muted" : "Mic On";
    }
    if (lobbyCamBtn) {
      lobbyCamBtn.classList.toggle("is-off", camOff);
      lobbyCamBtn.setAttribute("aria-pressed", String(camOff));
      lobbyCamBtn.textContent = camOff ? "Camera Off" : "Camera On";
    }
    if (lobbyLowDataBtn) {
      lobbyLowDataBtn.classList.toggle("is-active", audioOnly);
      lobbyLowDataBtn.setAttribute("aria-pressed", String(audioOnly));
    }
  }

  function updateControlsUi() {
    btnMic.classList.toggle("is-off", micMuted);
    btnMic.setAttribute("aria-pressed", String(micMuted));
    btnMic.querySelector(".sf-call-btn-label").textContent = micMuted ? "Unmute Mic" : "Mute Mic";

    btnCam.classList.toggle("is-off", camOff);
    btnCam.setAttribute("aria-pressed", String(camOff));
    btnCam.querySelector(".sf-call-btn-label").textContent = camOff ? "Camera Off" : "Camera On";

    btnScreen.classList.toggle("is-active", screenSharing);
    btnScreen.setAttribute("aria-pressed", String(screenSharing));
    btnScreen.querySelector(".sf-call-btn-label").textContent = screenSharing
      ? "Stop Sharing"
      : "Share Screen";

    btnWhiteboard.classList.toggle("is-active", whiteboardOpen);
    btnWhiteboard.setAttribute("aria-pressed", String(whiteboardOpen));

    btnHand.classList.toggle("is-active", handRaised);
    btnHand.setAttribute("aria-pressed", String(handRaised));
    btnHand.querySelector(".sf-call-btn-label").textContent = handRaised
      ? "Lower Hand"
      : "Raise Hand";

    btnChat.classList.toggle("is-active", sidePanelTab === "chat");
    btnChat.setAttribute("aria-pressed", String(sidePanelTab === "chat"));
    btnPeople.classList.toggle("is-active", sidePanelTab === "people");
    btnPeople.setAttribute("aria-pressed", String(sidePanelTab === "people"));
    btnDevices.classList.toggle("is-active", sidePanelTab === "devices");
    btnDevices.setAttribute("aria-pressed", String(sidePanelTab === "devices"));

    if (chatUnreadBadge) {
      chatUnreadBadge.textContent = unreadChatCount > 99 ? "99+" : String(unreadChatCount);
      chatUnreadBadge.classList.toggle("hidden", unreadChatCount === 0);
    }

    if (roomLowDataCheck) roomLowDataCheck.checked = audioOnly;
    if (roomMirrorCheck) roomMirrorCheck.checked = mirrorSelf;

    layoutGridBtn?.classList.toggle("is-active", layoutMode === "grid");
    layoutGridBtn?.setAttribute("aria-pressed", String(layoutMode === "grid"));
    layoutSpotBtn?.classList.toggle("is-active", layoutMode === "spotlight");
    layoutSpotBtn?.setAttribute("aria-pressed", String(layoutMode === "spotlight"));

    modeBadgeEl.textContent = camOff && !screenSharing ? "Audio-Only (Low Data)" : "Video & Audio";
    syncLobbyPreviewUi();
  }

  function currentPresencePayload() {
    return {
      peerId: myPeerId,
      userId: participant?.userId || "",
      name: myName,
      role: myRole,
      isHost: Boolean(isHost),
      micMuted,
      camOff: camOff && !screenSharing,
      handRaised,
      screenSharing,
    };
  }

  function syncPresenceState() {
    presenceMeta.set(myPeerId, currentPresencePayload());
    if (channel && joinedRoom && !closed) {
      Promise.resolve(channel.track(currentPresencePayload())).catch(() => {});
    }
    if (joinedRoom) {
      renderGrid();
      renderPeopleList();
    }
  }

  function setSidePanel(tab) {
    sidePanelTab = sidePanelTab === tab ? "" : tab;
    const isOpen = Boolean(sidePanelTab);
    sidePanel.classList.toggle("hidden", !isOpen);
    panelChat.classList.toggle("hidden", sidePanelTab !== "chat");
    panelPeople.classList.toggle("hidden", sidePanelTab !== "people");
    panelDevices.classList.toggle("hidden", sidePanelTab !== "devices");
    overlay.querySelectorAll(".sf-side-tab").forEach((b) => {
      b.classList.toggle("is-active", b.dataset.sideTab === sidePanelTab);
    });
    if (sidePanelTab === "chat") {
      unreadChatCount = 0;
      chatInputEl?.focus();
    }
    if (sidePanelTab === "people") renderPeopleList();
    if (sidePanelTab === "devices") refreshDeviceLists().catch(() => {});
    updateControlsUi();
    if (whiteboardOpen) {
      requestAnimationFrame(() => whiteboardCtrl?.redraw());
    }
  }

  function appendChatMessage(msgObj) {
    if (!msgObj || !msgObj.id) return;
    if (chatMessages.some((m) => m.id === msgObj.id)) return;
    chatMessages.push(msgObj);
    if (chatMessages.length > 250) chatMessages.shift();

    if (sidePanelTab !== "chat" && msgObj.fromPeerId !== myPeerId) {
      unreadChatCount += 1;
      updateControlsUi();
    }
    renderChatFeed();
  }

  function renderChatFeed() {
    if (!chatFeedEl) return;
    if (!chatMessages.length) {
      chatFeedEl.innerHTML = `<p class="sf-side-empty">Messages sent here are shared live with everyone in the classroom and are not saved after the call ends.</p>`;
      return;
    }
    chatFeedEl.innerHTML = chatMessages
      .map((m) => {
        const mine = m.fromPeerId === myPeerId;
        const badge = formatRoleBadge(m.role, m.isHost);
        const timeStr = new Date(m.ts || Date.now()).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        });
        return `
          <div class="sf-room-msg${mine ? " is-mine" : ""}">
            <div class="sf-room-msg-head">
              <strong>${escHtml(mine ? "You" : m.name || "Participant")}${badge ? ` <span>${escHtml(badge)}</span>` : ""}</strong>
              <small>${escHtml(timeStr)}</small>
            </div>
            <p>${escHtml(m.text)}</p>
          </div>
        `;
      })
      .join("");
    chatFeedEl.scrollTop = chatFeedEl.scrollHeight;
  }

  function spawnFloatingReaction(emoji, senderName) {
    if (!reactionLayer || closed) return;
    const el = document.createElement("div");
    el.className = "sf-reaction-float";
    el.style.left = `${14 + Math.random() * 72}%`;
    el.innerHTML = `<span class="sf-reaction-emoji">${escHtml(emoji)}</span><span class="sf-reaction-who">${escHtml(senderName || "")}</span>`;
    reactionLayer.appendChild(el);
    window.setTimeout(() => el.remove(), 2600);
  }

  function renderPeopleList() {
    if (!peopleListEl) return;
    const list = [];
    const me = presenceMeta.get(myPeerId) || currentPresencePayload();
    list.push({ ...me, isLocal: true });
    for (const [pid, meta] of presenceMeta.entries()) {
      if (pid === myPeerId) continue;
      list.push({ ...meta, peerId: pid, isLocal: false });
    }
    list.sort((a, b) => {
      if (Boolean(b.handRaised) !== Boolean(a.handRaised)) return b.handRaised ? 1 : -1;
      if (Boolean(b.isHost) !== Boolean(a.isHost)) return b.isHost ? 1 : -1;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });

    peopleListEl.innerHTML = list
      .map((p) => {
        const badge = formatRoleBadge(p.role, p.isHost);
        const pinned = pinnedPeerId === p.peerId;
        const peerInfo = peers.get(p.peerId);
        const linkNote = p.isLocal
          ? "Local"
          : peerInfo?.linkState === "connected"
            ? peerInfo.rttMs
              ? `P2P · ${peerInfo.rttMs}ms`
              : "Direct P2P"
            : peerInfo?.linkState === "reconnecting"
              ? "Reconnecting…"
              : "Connecting…";
        return `
          <div class="sf-person-row">
            <div class="sf-person-avatar">${escHtml(getInitials(p.name))}</div>
            <div class="sf-person-meta">
              <strong>${escHtml(p.name || "Participant")}${p.isLocal ? " (You)" : ""}</strong>
              <small>${escHtml(badge || "Participant")} · ${escHtml(linkNote)}</small>
            </div>
            <div class="sf-person-flags">
              ${p.handRaised ? '<span class="sf-call-tag is-hand">Hand</span>' : ""}
              ${p.micMuted ? '<span class="sf-call-tag is-muted">Muted</span>' : ""}
              <button type="button" class="sf-call-mini-btn${pinned ? " is-active" : ""}" data-pin-peer="${escHtml(p.peerId)}">${pinned ? "Unpin" : "Pin"}</button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  function syncWhiteboardLockUi() {
    whiteboardCtrl?.setLocked(whiteboardLocked);
    if (wbLockBtn) {
      wbLockBtn.setAttribute("aria-pressed", String(whiteboardLocked));
      wbLockBtn.classList.toggle("is-active", whiteboardLocked);
      wbLockBtn.textContent = whiteboardLocked ? "Teacher-Only Board" : "Guests Can Draw";
    }
    if (wbGuestLockBadge) {
      wbGuestLockBadge.classList.toggle("hidden", !whiteboardLocked);
    }
  }

  function setWhiteboardOpen(open, { notifyPeers = false } = {}) {
    whiteboardOpen = Boolean(open);
    wbWrap.classList.toggle("hidden", !whiteboardOpen);
    stageEl.classList.toggle("is-whiteboard-open", whiteboardOpen);
    updateControlsUi();
    if (whiteboardOpen) {
      requestAnimationFrame(() => whiteboardCtrl?.redraw());
      if (notifyPeers) {
        broadcastRoomEvent("wb:open", { by: myName, locked: whiteboardLocked });
      }
      // Request full whiteboard state from peers in case we joined late
      broadcastRoomEvent("wb:sync-req", {});
    } else if (notifyPeers && isHost) {
      broadcastRoomEvent("wb:close", { by: myName });
    }
  }

  function initWhiteboard() {
    if (whiteboardCtrl || !wbCanvas) return;
    whiteboardCtrl = mountClassroomWhiteboard({
      canvas: wbCanvas,
      peerId: myPeerId,
      authorName: myName,
      isHost,
      onStrokeComplete: (stroke) => {
        broadcastRoomEvent("wb:stroke", { stroke });
      },
      onUndoStroke: (strokeId) => {
        broadcastRoomEvent("wb:undo", { strokeId });
      },
      onClearBoard: () => {
        broadcastRoomEvent("wb:clear", { by: myName });
      },
    });
    syncWhiteboardLockUi();
  }

  function ensureTile(peerId, meta, isLocal) {
    let tile = gridEl.querySelector(`[data-peer-id="${escapeCssAttr(peerId)}"]`);
    if (!tile) {
      tile = document.createElement("div");
      tile.className = `sf-call-tile ${isLocal ? "is-local" : ""}`;
      tile.dataset.peerId = peerId;
      tile.innerHTML = `
        <video class="sf-call-video" autoplay playsinline ${isLocal ? "muted" : ""}></video>
        <div class="sf-call-avatar-stage">
          <div class="sf-call-avatar">${escHtml(getInitials(meta?.name))}</div>
          <div class="sf-call-avatar-sub">Audio / Camera Off</div>
        </div>
        <button type="button" class="sf-tile-pin-btn" data-pin-peer="${escHtml(peerId)}" title="Pin to spotlight">Pin</button>
        <div class="sf-call-tile-bar">
          <span class="sf-call-name"></span>
          <span class="sf-call-badges"></span>
        </div>
      `;
      gridEl.appendChild(tile);
    }

    const nameEl = tile.querySelector(".sf-call-name");
    const badgesEl = tile.querySelector(".sf-call-badges");
    const pinBtn = tile.querySelector(".sf-tile-pin-btn");
    const roleTag = formatRoleBadge(meta?.role, meta?.isHost);
    nameEl.textContent = `${meta?.name || "Participant"}${isLocal ? " (You)" : ""}${roleTag ? ` · ${roleTag}` : ""}`;

    const isPinned = pinnedPeerId === peerId;
    if (pinBtn) {
      pinBtn.textContent = isPinned ? "Pinned" : "Pin";
      pinBtn.classList.toggle("is-active", isPinned);
    }

    badgesEl.innerHTML = "";
    if (meta?.screenSharing) {
      const b = document.createElement("span");
      b.className = "sf-call-tag is-share";
      b.textContent = "Presenting";
      badgesEl.appendChild(b);
    }
    if (meta?.handRaised) {
      const b = document.createElement("span");
      b.className = "sf-call-tag is-hand";
      b.textContent = "Hand Raised";
      badgesEl.appendChild(b);
    }
    if (meta?.micMuted) {
      const b = document.createElement("span");
      b.className = "sf-call-tag is-muted";
      b.textContent = "Muted";
      badgesEl.appendChild(b);
    }
    if (!isLocal) {
      const entry = peers.get(peerId);
      if (entry && entry.linkState && entry.linkState !== "connected") {
        const b = document.createElement("span");
        b.className = "sf-call-tag is-link";
        b.textContent = entry.linkState === "reconnecting" ? "Reconnecting" : "Connecting";
        badgesEl.appendChild(b);
      }
    }

    const videoEl = tile.querySelector("video");
    const stream = isLocal
      ? screenSharing && screenStream
        ? screenStream
        : localStream
      : peers.get(peerId)?.stream;
    if (stream && videoEl.srcObject !== stream) {
      videoEl.srcObject = stream;
      videoEl.play().catch(() => {});
    }
    videoEl.classList.toggle("is-mirrored", Boolean(isLocal && mirrorSelf && !screenSharing));
    videoEl.classList.toggle("is-screen", Boolean(meta?.screenSharing || (isLocal && screenSharing)));

    const hasActiveVideo = Boolean(
      stream &&
        stream.getVideoTracks().some((t) => t.readyState === "live" && t.enabled) &&
        !(isLocal && camOff && !screenSharing) &&
        !(!isLocal && meta?.camOff && !meta?.screenSharing)
    );
    tile.classList.toggle("is-video-active", hasActiveVideo);
    tile.classList.toggle("is-speaking", isLocal ? localSpeaking : Boolean(peers.get(peerId)?.speaking));
    return tile;
  }

  function renderGrid() {
    if (closed || !gridEl) return;
    const activeIds = new Set([myPeerId]);
    ensureTile(myPeerId, presenceMeta.get(myPeerId) || currentPresencePayload(), true);

    for (const [peerId, meta] of presenceMeta.entries()) {
      if (peerId === myPeerId) continue;
      activeIds.add(peerId);
      ensureTile(peerId, meta, false);
    }
    for (const [peerId, peer] of peers.entries()) {
      if (activeIds.has(peerId)) continue;
      activeIds.add(peerId);
      ensureTile(peerId, peer.meta || { name: "Participant" }, false);
    }

    // Remove departed peer tiles
    for (const tile of [...gridEl.querySelectorAll(".sf-call-tile")]) {
      if (!activeIds.has(tile.dataset.peerId)) {
        const v = tile.querySelector("video");
        if (v) v.srcObject = null;
        tile.remove();
      }
    }

    if (pinnedPeerId && !activeIds.has(pinnedPeerId)) {
      pinnedPeerId = "";
    }

    // Determine primary spotlight tile if in spotlight mode or someone is screen sharing
    const presenterId = [...presenceMeta.values()].find((m) => m.screenSharing)?.peerId || "";
    const hostId = [...presenceMeta.values()].find((m) => m.isHost)?.peerId || "";
    const effectiveSpotlight =
      !whiteboardOpen && (layoutMode === "spotlight" || Boolean(pinnedPeerId) || Boolean(presenterId));
    const primaryId = pinnedPeerId || presenterId || hostId || myPeerId;

    gridEl.classList.toggle("is-spotlight", effectiveSpotlight && activeIds.size > 1);
    for (const tile of gridEl.querySelectorAll(".sf-call-tile")) {
      tile.classList.toggle("is-primary", effectiveSpotlight && activeIds.size > 1 && tile.dataset.peerId === primaryId);
    }

    const total = activeIds.size;
    gridEl.dataset.count = String(Math.min(total, 6));
    countEl.textContent = `${total} ${total === 1 ? "person" : "people"} in classroom`;
    if (total > 5 && !camOff && !screenSharing) {
      showNotice(
        "Tip: With 6+ people on a $0 direct WebRTC call, switching to Low-Data Audio keeps voice crystal-clear for everyone.",
        "info"
      );
    }
  }

  async function acquireLocalMedia({ audioDeviceId = selectedAudioDeviceId, videoDeviceId = selectedVideoDeviceId } = {}) {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      camOff = true;
      micMuted = true;
      showNotice(
        "This browser does not support camera or microphone capture here. You joined in listen-only mode.",
        "warn"
      );
      syncLobbyPreviewUi();
      return;
    }

    const audioConstraint = audioDeviceId
      ? { deviceId: { exact: audioDeviceId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    const videoConstraint = audioOnly
      ? false
      : {
          ...(videoDeviceId ? { deviceId: { exact: videoDeviceId } } : {}),
          width: { ideal: 640, max: 1280 },
          height: { ideal: 360, max: 720 },
          frameRate: { ideal: 24, max: 30 },
        };

    // Stop previous tracks cleanly before replacing
    if (localStream) {
      for (const t of localStream.getTracks()) t.stop();
      localStream = null;
    }

    try {
      localStream = await getUserMediaWithTimeout({
        audio: audioConstraint,
        video: videoConstraint,
      });
      if (closed) {
        for (const t of localStream.getTracks()) t.stop();
        localStream = null;
        return;
      }
      camOff = !localStream.getVideoTracks().length;
      micMuted = !localStream.getAudioTracks().length;
      selectedAudioDeviceId = localStream.getAudioTracks()[0]?.getSettings?.().deviceId || audioDeviceId;
      selectedVideoDeviceId = localStream.getVideoTracks()[0]?.getSettings?.().deviceId || videoDeviceId;
      showNotice("");
    } catch (err) {
      if (closed) return;
      if (!audioOnly) {
        try {
          localStream = await getUserMediaWithTimeout({
            audio: audioConstraint,
            video: false,
          });
          if (closed) {
            for (const t of localStream.getTracks()) t.stop();
            localStream = null;
            return;
          }
          audioOnly = true;
          camOff = true;
          micMuted = false;
          selectedAudioDeviceId = localStream.getAudioTracks()[0]?.getSettings?.().deviceId || audioDeviceId;
          showNotice(
            "Camera was unavailable, so Audio-Only mode is active. You can still speak, view the whiteboard, and hear everyone.",
            "warn"
          );
        } catch {
          camOff = true;
          micMuted = true;
          showNotice(
            `Microphone/camera access was unavailable (${err?.name || "permission denied"}). You can still join in listen-only mode.`,
            "warn"
          );
        }
      } else {
        camOff = true;
        micMuted = true;
        showNotice(
          `Microphone access was unavailable (${err?.name || "permission denied"}). You can still join in listen-only mode.`,
          "warn"
        );
      }
    }

    if (closed) return;
    restartLocalAudioMonitor();
    await refreshDeviceLists();
    updateControlsUi();

    // If user already entered the live room while media was initializing, attach live tracks to all peers
    if (joinedRoom) {
      if (localStream) {
        const aTrack = localStream.getAudioTracks()[0];
        const vTrack = !screenSharing ? localStream.getVideoTracks()[0] : null;
        if (aTrack) await replaceLocalTrackAcrossPeers("audio", aTrack);
        if (vTrack) await replaceLocalTrackAcrossPeers("video", vTrack);
      }
      syncPresenceState();
      renderGrid();
    }
  }

  async function replaceLocalTrackAcrossPeers(kind, newTrack) {
    for (const [remoteId, entry] of peers.entries()) {
      const sender = entry.pc.getSenders().find((s) => s.track?.kind === kind);
      if (sender) {
        await sender.replaceTrack(newTrack || null).catch(() => {});
      } else if (newTrack && localStream) {
        entry.pc.addTrack(newTrack, localStream);
        await initiateOffer(remoteId).catch(() => {});
      }
    }
  }

  async function switchAudioDevice(deviceId) {
    selectedAudioDeviceId = deviceId || "";
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: selectedAudioDeviceId
          ? { deviceId: { exact: selectedAudioDeviceId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
          : { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      const nextTrack = next.getAudioTracks()[0];
      if (!nextTrack) return;
      nextTrack.enabled = !micMuted;
      if (!localStream) localStream = new MediaStream();
      for (const old of localStream.getAudioTracks()) {
        localStream.removeTrack(old);
        old.stop();
      }
      localStream.addTrack(nextTrack);
      restartLocalAudioMonitor();
      await replaceLocalTrackAcrossPeers("audio", nextTrack);
      syncLobbyPreviewUi();
      showNotice("Microphone switched.", "info");
    } catch {
      showNotice("Could not switch microphone. Check device permissions.", "warn");
    }
  }

  async function switchVideoDevice(deviceId) {
    selectedVideoDeviceId = deviceId || "";
    if (!navigator.mediaDevices?.getUserMedia || audioOnly) return;
    try {
      const next = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          ...(selectedVideoDeviceId ? { deviceId: { exact: selectedVideoDeviceId } } : {}),
          width: { ideal: 640, max: 1280 },
          height: { ideal: 360, max: 720 },
        },
      });
      const nextTrack = next.getVideoTracks()[0];
      if (!nextTrack) return;
      nextTrack.enabled = !camOff;
      if (!localStream) localStream = new MediaStream();
      for (const old of localStream.getVideoTracks()) {
        localStream.removeTrack(old);
        old.stop();
      }
      localStream.addTrack(nextTrack);
      if (!screenSharing) {
        await replaceLocalTrackAcrossPeers("video", nextTrack);
      }
      syncLobbyPreviewUi();
      renderGrid();
      showNotice("Camera switched.", "info");
    } catch {
      showNotice("Could not switch camera. Check device permissions.", "warn");
    }
  }

  function handleIncomingRoomEvent(event, payload) {
    if (closed || !payload) return;
    if (payload.from === myPeerId) return;
    if (payload.eventId && !dedup.accept(payload.eventId)) return;

    if (event === "room:chat") {
      appendChatMessage({
        id: payload.id || payload.eventId,
        fromPeerId: payload.from,
        name: payload.name || "Participant",
        role: payload.role || "",
        isHost: Boolean(payload.isHost),
        text: String(payload.text || "").slice(0, 600),
        ts: payload.ts || Date.now(),
      });
      return;
    }

    if (event === "room:react") {
      if (payload.emoji) spawnFloatingReaction(payload.emoji, payload.name || "");
      return;
    }

    if (event === "wb:open") {
      if (typeof payload.locked === "boolean") {
        whiteboardLocked = payload.locked;
        syncWhiteboardLockUi();
      }
      if (!whiteboardOpen) {
        setWhiteboardOpen(true, { notifyPeers: false });
        showNotice(`${payload.by || "A participant"} opened the classroom whiteboard.`, "info");
      }
      return;
    }

    if (event === "wb:close") {
      if (whiteboardOpen) {
        setWhiteboardOpen(false, { notifyPeers: false });
        showNotice(`${payload.by || "The host"} closed the classroom whiteboard.`, "info");
      }
      return;
    }

    if (event === "wb:stroke") {
      if (payload.stroke) whiteboardCtrl?.applyRemoteStroke(payload.stroke);
      return;
    }

    if (event === "wb:undo") {
      if (payload.strokeId) whiteboardCtrl?.applyRemoteUndo(payload.strokeId);
      return;
    }

    if (event === "wb:clear") {
      whiteboardCtrl?.applyRemoteClear();
      return;
    }

    if (event === "wb:lock") {
      whiteboardLocked = Boolean(payload.locked);
      syncWhiteboardLockUi();
      showNotice(
        whiteboardLocked
          ? "Host locked the whiteboard (teacher-only drawing)."
          : "Host enabled collaborative whiteboard drawing for everyone.",
        "info"
      );
      return;
    }

    if (event === "wb:sync-req") {
      const snap = whiteboardCtrl?.getSnapshot() || [];
      if (snap.length || whiteboardOpen || whiteboardLocked) {
        broadcastRoomEvent("wb:sync-state", {
          strokes: snap,
          open: whiteboardOpen,
          locked: whiteboardLocked,
        });
      }
      return;
    }

    if (event === "wb:sync-state") {
      if (typeof payload.locked === "boolean") {
        whiteboardLocked = payload.locked;
        syncWhiteboardLockUi();
      }
      if (Array.isArray(payload.strokes) && payload.strokes.length) {
        whiteboardCtrl?.applySnapshot(payload.strokes);
      }
      if (payload.open && !whiteboardOpen) {
        setWhiteboardOpen(true, { notifyPeers: false });
      }
      return;
    }

    if (event === "meeting:mute-all") {
      if (isHost) return;
      const audioTrack = localStream?.getAudioTracks()?.[0];
      if (audioTrack && !micMuted) {
        micMuted = true;
        audioTrack.enabled = false;
        updateControlsUi();
        syncPresenceState();
      }
      showNotice(`${payload.by || "The host"} muted all participants.`, "info");
      return;
    }

    if (event === "meeting:lower-hands") {
      if (handRaised) {
        handRaised = false;
        updateControlsUi();
        syncPresenceState();
      }
      showNotice(`${payload.by || "The host"} lowered all raised hands.`, "info");
      return;
    }

    if (event === "meeting:end") {
      showNotice(`${payload.by || "The host"} ended this virtual classroom.`, "warn");
      window.setTimeout(() => leave({ endedByHost: true }), 900);
    }
  }

  function attachDataChannel(entry, dc) {
    entry.dc = dc;
    dc.onmessage = (evt) => {
      try {
        const parsed = JSON.parse(evt.data);
        if (parsed?.event && parsed?.payload) {
          handleIncomingRoomEvent(parsed.event, parsed.payload);
        }
      } catch {
        // Ignore malformed packet
      }
    };
    dc.onopen = () => {
      // Sync whiteboard to newly connected peer if active
      const snap = whiteboardCtrl?.getSnapshot() || [];
      if (snap.length || whiteboardOpen || whiteboardLocked) {
        try {
          dc.send(
            JSON.stringify({
              event: "wb:sync-state",
              payload: {
                from: myPeerId,
                eventId: nextEventId(),
                strokes: snap,
                open: whiteboardOpen,
                locked: whiteboardLocked,
              },
            })
          );
        } catch {}
      }
    };
  }

  function closePeer(remotePeerId) {
    const entry = peers.get(remotePeerId);
    if (!entry) return;
    entry.audioMonitor?.stop();
    try {
      entry.dc?.close();
    } catch {}
    try {
      entry.pc.onicecandidate = null;
      entry.pc.ontrack = null;
      entry.pc.ondatachannel = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.close();
    } catch {}
    peers.delete(remotePeerId);
    renderGrid();
    renderPeopleList();
  }

  function getOrCreatePeer(remotePeerId, remoteMeta = null) {
    if (peers.has(remotePeerId)) {
      const existing = peers.get(remotePeerId);
      if (remoteMeta) existing.meta = { ...existing.meta, ...remoteMeta };
      return existing;
    }

    if (typeof RTCPeerConnection === "undefined") {
      showNotice("Live peer-to-peer audio/video is not supported in this browser. Chat and whiteboard remain active.", "warn");
      return null;
    }

    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const remoteStream = typeof MediaStream !== "undefined" ? new MediaStream() : null;
    const entry = {
      pc,
      dc: null,
      meta: remoteMeta || presenceMeta.get(remotePeerId) || { name: "Participant" },
      stream: remoteStream,
      pendingCandidates: [],
      audioMonitor: null,
      speaking: false,
      linkState: "connecting",
      rttMs: null,
      offerRetries: 0,
      createdAt: Date.now(),
    };
    peers.set(remotePeerId, entry);

    if (localStream) {
      for (const track of localStream.getTracks()) {
        pc.addTrack(track, localStream);
      }
    }
    if (screenSharing && screenStream) {
      const screenTrack = screenStream.getVideoTracks()[0];
      if (screenTrack) {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === "video");
        if (videoSender) {
          videoSender.replaceTrack(screenTrack).catch(() => {});
        } else {
          pc.addTrack(screenTrack, screenStream);
        }
      }
    }

    if (myPeerId < remotePeerId) {
      try {
        const dc = pc.createDataChannel("schoolflow-classroom", { ordered: true });
        attachDataChannel(entry, dc);
      } catch {}
    } else {
      pc.ondatachannel = (evt) => {
        if (evt.channel) attachDataChannel(entry, evt.channel);
      };
    }

    pc.onicecandidate = (evt) => {
      if (evt.candidate) {
        sendSignal("webrtc:ice", { to: remotePeerId, candidate: evt.candidate.toJSON() });
      }
    };

    pc.ontrack = (evt) => {
      if (evt.streams && evt.streams[0]) {
        entry.stream = evt.streams[0];
      } else if (evt.track && entry.stream) {
        entry.stream.addTrack(evt.track);
      }
      if (evt.track?.kind === "audio" && !entry.audioMonitor && entry.stream) {
        entry.audioMonitor = createAudioLevelMonitor(entry.stream, {
          onLevel: (norm) => {
            const speakingNow = norm > 0.18 && !entry.meta?.micMuted;
            if (speakingNow !== entry.speaking) {
              entry.speaking = speakingNow;
              const tile = gridEl?.querySelector(`[data-peer-id="${escapeCssAttr(remotePeerId)}"]`);
              tile?.classList.toggle("is-speaking", speakingNow);
            }
          },
        });
      }
      renderGrid();
    };

    const handleStateSync = () => {
      const state = pc.connectionState || pc.iceConnectionState;
      if (state === "connected" || state === "completed") {
        entry.linkState = "connected";
        renderGrid();
        renderPeopleList();
      } else if (state === "disconnected") {
        entry.linkState = "reconnecting";
        renderGrid();
        renderPeopleList();
      } else if (state === "failed") {
        entry.linkState = "reconnecting";
        renderGrid();
        renderPeopleList();
        if (myPeerId < remotePeerId) {
          initiateOffer(remotePeerId, { iceRestart: true }).catch(() => {});
        }
      } else if (state === "closed") {
        closePeer(remotePeerId);
      }
    };
    pc.onconnectionstatechange = handleStateSync;
    pc.oniceconnectionstatechange = handleStateSync;

    return entry;
  }

  async function initiateOffer(remotePeerId, { iceRestart = false } = {}) {
    if (closed) return;
    const entry = getOrCreatePeer(remotePeerId);
    if (!entry) return;
    try {
      const offer = await entry.pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
        iceRestart,
      });
      await entry.pc.setLocalDescription(offer);
      sendSignal("webrtc:offer", { to: remotePeerId, sdp: entry.pc.localDescription });
    } catch {
      // Peer may have disconnected mid-offer
    }
  }

  async function handleOffer({ from, sdp }) {
    if (closed || !from || !sdp) return;
    const entry = getOrCreatePeer(from);
    if (!entry) return;
    try {
      if (entry.pc.signalingState !== "stable") {
        if (myPeerId > from) {
          await entry.pc.setLocalDescription({ type: "rollback" }).catch(() => {});
        } else {
          return;
        }
      }
      await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
      for (const cand of entry.pendingCandidates.splice(0)) {
        await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      const answer = await entry.pc.createAnswer();
      await entry.pc.setLocalDescription(answer);
      sendSignal("webrtc:answer", { to: from, sdp: entry.pc.localDescription });
    } catch {
      // Ignore stale offer
    }
  }

  async function handleAnswer({ from, sdp }) {
    if (closed || !from || !sdp) return;
    const entry = peers.get(from);
    if (!entry) return;
    try {
      if (entry.pc.signalingState === "have-local-offer") {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(sdp));
        for (const cand of entry.pendingCandidates.splice(0)) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
      }
    } catch {
      // Ignore stale answer
    }
  }

  async function handleIce({ from, candidate }) {
    if (closed || !from || !candidate) return;
    const entry = getOrCreatePeer(from);
    if (!entry) return;
    try {
      if (entry.pc.remoteDescription && entry.pc.remoteDescription.type) {
        await entry.pc.addIceCandidate(new RTCIceCandidate(candidate));
      } else {
        entry.pendingCandidates.push(candidate);
      }
    } catch {
      // Ignore invalid/late candidate
    }
  }

  async function toggleCamera() {
    if (!localStream) {
      await acquireLocalMedia();
    }
    const existingTrack = localStream?.getVideoTracks()?.[0];
    if (existingTrack && existingTrack.readyState === "live") {
      camOff = !camOff;
      existingTrack.enabled = !camOff;
      if (!camOff) audioOnly = false;
    } else if (camOff) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: {
            ...(selectedVideoDeviceId ? { deviceId: { exact: selectedVideoDeviceId } } : {}),
            width: { ideal: 640, max: 1280 },
            height: { ideal: 360, max: 720 },
          },
          audio: false,
        });
        const newVideoTrack = camStream.getVideoTracks()[0];
        if (newVideoTrack) {
          if (!localStream) localStream = new MediaStream();
          localStream.addTrack(newVideoTrack);
          camOff = false;
          audioOnly = false;
          if (!screenSharing) {
            await replaceLocalTrackAcrossPeers("video", newVideoTrack);
          }
        }
      } catch {
        showNotice("Could not access your camera. Check browser permissions.", "warn");
      }
    }
    updateControlsUi();
    syncPresenceState();
  }

  function toggleMic() {
    const audioTrack = localStream?.getAudioTracks()?.[0];
    if (!audioTrack) {
      showNotice("No active microphone detected. Check browser permissions.", "warn");
      return;
    }
    micMuted = !micMuted;
    audioTrack.enabled = !micMuted;
    updateControlsUi();
    syncPresenceState();
  }

  async function setLowDataAudioOnly(enabled) {
    audioOnly = Boolean(enabled);
    if (audioOnly) {
      camOff = true;
      for (const t of localStream?.getVideoTracks() || []) {
        t.enabled = false;
      }
    } else if (!localStream?.getVideoTracks()?.length) {
      await toggleCamera();
      return;
    } else {
      camOff = false;
      for (const t of localStream.getVideoTracks()) {
        t.enabled = true;
      }
    }
    updateControlsUi();
    syncPresenceState();
  }

  async function stopScreenShare() {
    if (!screenSharing) return;
    screenSharing = false;
    if (screenStream) {
      for (const t of screenStream.getTracks()) t.stop();
      screenStream = null;
    }
    const camTrack = localStream?.getVideoTracks()?.[0] || null;
    await replaceLocalTrackAcrossPeers("video", camTrack);
    updateControlsUi();
    syncPresenceState();
  }

  async function toggleScreenShare() {
    if (screenSharing) {
      await stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== "function") {
      showNotice("Screen sharing is not supported on this device browser.", "warn");
      return;
    }
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const screenTrack = screenStream.getVideoTracks()[0];
      if (!screenTrack) return;
      screenSharing = true;
      screenTrack.onended = () => {
        stopScreenShare().catch(() => {});
      };
      await replaceLocalTrackAcrossPeers("video", screenTrack);
      updateControlsUi();
      syncPresenceState();
    } catch {
      // User cancelled screen picker
    }
  }

  function handlePresenceUpdate() {
    if (!channel || closed) return;
    const state = channel.presenceState();
    const seen = new Set();

    for (const [key, presences] of Object.entries(state || {})) {
      const latest = Array.isArray(presences) && presences.length ? presences[presences.length - 1] : null;
      if (!latest) continue;
      const pid = latest.peerId || key;
      seen.add(pid);
      presenceMeta.set(pid, latest);
      if (pid !== myPeerId && !peers.has(pid)) {
        getOrCreatePeer(pid, latest);
        if (myPeerId < pid) {
          initiateOffer(pid).catch(() => {});
        }
      } else if (pid !== myPeerId && peers.has(pid)) {
        peers.get(pid).meta = latest;
      }
    }

    for (const pid of [...presenceMeta.keys()]) {
      if (pid !== myPeerId && !seen.has(pid)) {
        presenceMeta.delete(pid);
        closePeer(pid);
      }
    }
    renderGrid();
    renderPeopleList();
  }

  async function pollPeerStats() {
    if (closed || !joinedRoom) return;
    let changed = false;
    const now = Date.now();
    for (const [remoteId, entry] of peers.entries()) {
      // Handshake watchdog: if offer was missed during Presence/Broadcast race, retry cleanly
      if (
        myPeerId < remoteId &&
        entry.linkState === "connecting" &&
        !entry.pc.remoteDescription &&
        entry.offerRetries < 3 &&
        now - (entry.createdAt || 0) > 3500
      ) {
        entry.offerRetries += 1;
        entry.createdAt = now;
        initiateOffer(remoteId, { iceRestart: entry.offerRetries > 1 }).catch(() => {});
        continue;
      }
      if (entry.pc.connectionState !== "connected" && entry.pc.iceConnectionState !== "connected") continue;
      try {
        const stats = await entry.pc.getStats();
        for (const report of stats.values()) {
          if (report.type === "candidate-pair" && report.state === "succeeded" && Number.isFinite(report.currentRoundTripTime)) {
            const ms = Math.round(report.currentRoundTripTime * 1000);
            if (entry.rttMs !== ms) {
              entry.rttMs = ms;
              changed = true;
            }
            break;
          }
        }
      } catch {}
    }
    if (changed && sidePanelTab === "people") {
      renderPeopleList();
    }
  }

  let reconnectAttempts = 0;
  let reconnectTimer = null;

  function connectSignalingChannel() {
    if (closed) return;
    if (channel) {
      try {
        db.removeChannel(channel);
      } catch {}
      channel = null;
    }

    const topic = `sf-meeting-${meeting.id}`;
    channel = db.channel(topic, {
      config: {
        presence: { key: myPeerId },
        broadcast: { self: false },
      },
    });

    channel
      .on("presence", { event: "sync" }, handlePresenceUpdate)
      .on("presence", { event: "join" }, handlePresenceUpdate)
      .on("presence", { event: "leave" }, handlePresenceUpdate)
      .on("broadcast", { event: "webrtc:ready" }, ({ payload }) => {
        const fromId = payload?.from;
        if (!fromId || fromId === myPeerId) return;
        const entry = peers.get(fromId);
        if (myPeerId < fromId && (!entry || !entry.pc.remoteDescription)) {
          initiateOffer(fromId).catch(() => {});
        }
      })
      .on("broadcast", { event: "webrtc:offer" }, ({ payload }) => {
        if (payload?.to === myPeerId) handleOffer(payload);
      })
      .on("broadcast", { event: "webrtc:answer" }, ({ payload }) => {
        if (payload?.to === myPeerId) handleAnswer(payload);
      })
      .on("broadcast", { event: "webrtc:ice" }, ({ payload }) => {
        if (payload?.to === myPeerId) handleIce(payload);
      });

    for (const evtName of [
      "room:chat",
      "room:react",
      "wb:open",
      "wb:close",
      "wb:stroke",
      "wb:undo",
      "wb:clear",
      "wb:lock",
      "wb:sync-req",
      "wb:sync-state",
      "meeting:mute-all",
      "meeting:lower-hands",
      "meeting:end",
    ]) {
      channel.on("broadcast", { event: evtName }, ({ payload }) => {
        handleIncomingRoomEvent(evtName, payload);
      });
    }

    channel.subscribe((status) => {
      if (closed) return;
      if (status === "SUBSCRIBED") {
        reconnectAttempts = 0;
        statusEl.textContent = "Connected · $0 P2P";
        statusEl.classList.add("is-ok");
        Promise.resolve(channel.track(currentPresencePayload())).catch(() => {});
        sendSignal("webrtc:ready", {});
        broadcastRoomEvent("wb:sync-req", {});
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        statusEl.textContent = "Reconnecting…";
        statusEl.classList.remove("is-ok");
        if (reconnectAttempts < 3) {
          reconnectAttempts += 1;
          showNotice(`Signaling connection interrupted. Reconnecting (attempt ${reconnectAttempts}/3)…`, "warn");
          if (reconnectTimer) window.clearTimeout(reconnectTimer);
          reconnectTimer = window.setTimeout(() => {
            if (!closed) connectSignalingChannel();
          }, 2500);
        } else {
          showNotice("Could not reach the live signaling server. Check your internet connection or refresh.", "warn");
        }
      }
    });
  }

  function enterLiveClassroom() {
    if (closed || joinedRoom) return;
    joinedRoom = true;
    startedMs = Date.now();
    lobbyView.classList.add("hidden");
    roomView.classList.remove("hidden");
    if (lobbyVideo) lobbyVideo.srcObject = null;

    initWhiteboard();
    updateControlsUi();
    presenceMeta.set(myPeerId, currentPresencePayload());
    renderGrid();
    renderPeopleList();

    timerHandle = window.setInterval(() => {
      if (timerEl) timerEl.textContent = formatDuration((Date.now() - startedMs) / 1000);
    }, 1000);
    statsHandle = window.setInterval(() => {
      pollPeerStats().catch(() => {});
    }, 4500);

    connectSignalingChannel();
    if (typeof onJoinedRoom === "function") {
      try {
        onJoinedRoom(meeting);
      } catch {}
    }
  }

  function leave({ silent = false, endedByHost = false } = {}) {
    if (closed) return;
    closed = true;
    if (timerHandle) {
      window.clearInterval(timerHandle);
      timerHandle = null;
    }
    if (statsHandle) {
      window.clearInterval(statsHandle);
      statsHandle = null;
    }
    if (reconnectTimer) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    localAudioMonitor?.stop();
    localAudioMonitor = null;
    whiteboardCtrl?.destroy();
    whiteboardCtrl = null;

    window.removeEventListener("beforeunload", onBeforeUnload);
    window.removeEventListener("keydown", onKeyDown);

    for (const pid of [...peers.keys()]) closePeer(pid);
    if (screenStream) {
      for (const t of screenStream.getTracks()) t.stop();
      screenStream = null;
    }
    if (localStream) {
      for (const t of localStream.getTracks()) t.stop();
      localStream = null;
    }
    if (channel) {
      try {
        channel.untrack();
        db.removeChannel(channel);
      } catch {}
      channel = null;
    }

    overlay.remove();
    document.body.classList.remove("sf-call-open");
    if (activeRoomController?.peerId === myPeerId) {
      activeRoomController = null;
    }
    if (!silent && typeof onLeave === "function") {
      onLeave({ endedByHost, joinedRoom });
    }
  }

  // Event bindings
  const onBeforeUnload = () => leave({ silent: true });
  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      if (!reactMenu.classList.contains("hidden")) {
        reactMenu.classList.add("hidden");
        btnReact.setAttribute("aria-expanded", "false");
        return;
      }
      if (sidePanelTab) {
        setSidePanel("");
        return;
      }
      if (!joinedRoom) leave({ silent: true });
    }
  };
  window.addEventListener("beforeunload", onBeforeUnload);
  window.addEventListener("keydown", onKeyDown);

  // Lobby bindings
  lobbyMicBtn?.addEventListener("click", toggleMic);
  lobbyCamBtn?.addEventListener("click", () => toggleCamera().catch(() => {}));
  lobbyLowDataBtn?.addEventListener("click", () => setLowDataAudioOnly(!audioOnly).catch(() => {}));
  lobbyMicSelect?.addEventListener("change", () => switchAudioDevice(lobbyMicSelect.value).catch(() => {}));
  lobbyCamSelect?.addEventListener("change", () => switchVideoDevice(lobbyCamSelect.value).catch(() => {}));
  lobbyJoinBtn?.addEventListener("click", () => enterLiveClassroom());
  lobbyCancelBtn?.addEventListener("click", () => leave({ silent: true }));

  // Room controls
  btnMic.addEventListener("click", toggleMic);
  btnCam.addEventListener("click", () => toggleCamera().catch(() => {}));
  btnScreen.addEventListener("click", () => toggleScreenShare().catch(() => {}));
  btnWhiteboard.addEventListener("click", () => setWhiteboardOpen(!whiteboardOpen, { notifyPeers: true }));
  btnHand.addEventListener("click", () => {
    handRaised = !handRaised;
    updateControlsUi();
    syncPresenceState();
  });
  btnChat.addEventListener("click", () => setSidePanel("chat"));
  btnPeople.addEventListener("click", () => setSidePanel("people"));
  btnDevices.addEventListener("click", () => setSidePanel("devices"));
  closeSideBtn.addEventListener("click", () => setSidePanel(""));
  overlay.querySelectorAll(".sf-side-tab").forEach((b) => {
    b.addEventListener("click", () => {
      const target = b.dataset.sideTab || "";
      if (sidePanelTab === target) return;
      sidePanelTab = "";
      setSidePanel(target);
    });
  });
  btnLeave.addEventListener("click", () => leave());

  // Layout switcher & Pin-to-Spotlight
  layoutGridBtn?.addEventListener("click", () => {
    layoutMode = "grid";
    pinnedPeerId = "";
    updateControlsUi();
    renderGrid();
    renderPeopleList();
  });
  layoutSpotBtn?.addEventListener("click", () => {
    layoutMode = "spotlight";
    updateControlsUi();
    renderGrid();
  });
  overlay.addEventListener("click", (e) => {
    const pinBtn = e.target.closest("[data-pin-peer]");
    if (pinBtn) {
      const targetPeer = pinBtn.dataset.pinPeer || "";
      pinnedPeerId = pinnedPeerId === targetPeer ? "" : targetPeer;
      layoutMode = pinnedPeerId ? "spotlight" : layoutMode;
      updateControlsUi();
      renderGrid();
      renderPeopleList();
    }
  });

  // Reactions menu
  btnReact.addEventListener("click", (e) => {
    e.stopPropagation();
    const opening = reactMenu.classList.contains("hidden");
    reactMenu.classList.toggle("hidden", !opening);
    btnReact.setAttribute("aria-expanded", String(opening));
  });
  reactMenu.addEventListener("click", (e) => {
    const opt = e.target.closest("[data-react-emoji]");
    if (!opt) return;
    const emoji = opt.dataset.reactEmoji;
    reactMenu.classList.add("hidden");
    btnReact.setAttribute("aria-expanded", "false");
    spawnFloatingReaction(emoji, "You");
    broadcastRoomEvent("room:react", { emoji, name: myName });
  });
  overlay.addEventListener("click", (e) => {
    if (!e.target.closest(".sf-react-popover-wrap")) {
      reactMenu.classList.add("hidden");
      btnReact.setAttribute("aria-expanded", "false");
    }
  });

  // In-room Chat
  chatFormEl?.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = (chatInputEl?.value || "").trim();
    if (!text) return;
    chatInputEl.value = "";
    const msgId = nextEventId();
    const payload = {
      id: msgId,
      eventId: msgId,
      fromPeerId: myPeerId,
      name: myName,
      role: myRole,
      isHost,
      text,
      ts: Date.now(),
    };
    appendChatMessage(payload);
    broadcastRoomEvent("room:chat", payload);
  });

  // Devices panel bindings
  roomMicSelect?.addEventListener("change", () => switchAudioDevice(roomMicSelect.value).catch(() => {}));
  roomCamSelect?.addEventListener("change", () => switchVideoDevice(roomCamSelect.value).catch(() => {}));
  roomMirrorCheck?.addEventListener("change", () => {
    mirrorSelf = Boolean(roomMirrorCheck.checked);
    renderGrid();
  });
  roomLowDataCheck?.addEventListener("change", () => {
    setLowDataAudioOnly(Boolean(roomLowDataCheck.checked)).catch(() => {});
  });

  // Whiteboard toolbar bindings
  wbWrap.addEventListener("click", (e) => {
    const toolBtn = e.target.closest("[data-wb-tool]");
    if (toolBtn) {
      whiteboardCtrl?.setTool(toolBtn.dataset.wbTool);
      wbWrap.querySelectorAll("[data-wb-tool]").forEach((b) => b.classList.toggle("is-active", b === toolBtn));
      return;
    }
    const colorBtn = e.target.closest("[data-wb-color]");
    if (colorBtn) {
      whiteboardCtrl?.setColor(colorBtn.dataset.wbColor);
      wbWrap.querySelectorAll("[data-wb-color]").forEach((b) => b.classList.toggle("is-active", b === colorBtn));
      wbWrap.querySelectorAll("[data-wb-tool]").forEach((b) =>
        b.classList.toggle("is-active", b.dataset.wbTool === "pen")
      );
      return;
    }
    const sizeBtn = e.target.closest("[data-wb-size]");
    if (sizeBtn) {
      whiteboardCtrl?.setWidth(Number(sizeBtn.dataset.wbSize));
      wbWrap.querySelectorAll("[data-wb-size]").forEach((b) => b.classList.toggle("is-active", b === sizeBtn));
    }
  });
  wbUndoBtn?.addEventListener("click", () => whiteboardCtrl?.undoMine());
  wbClearBtn?.addEventListener("click", () => whiteboardCtrl?.clearAll());
  wbSaveBtn?.addEventListener("click", () => {
    const slug = String(meeting.title || "classroom-whiteboard")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40);
    whiteboardCtrl?.exportPng(`${slug || "whiteboard"}.png`);
  });
  wbLockBtn?.addEventListener("click", () => {
    if (!isHost) return;
    whiteboardLocked = !whiteboardLocked;
    syncWhiteboardLockUi();
    broadcastRoomEvent("wb:lock", { locked: whiteboardLocked });
  });
  wbCloseBtn?.addEventListener("click", () => setWhiteboardOpen(false, { notifyPeers: isHost }));

  // Host actions
  const triggerMuteAll = () => {
    broadcastRoomEvent("meeting:mute-all", { by: myName });
    showNotice("Mute request sent to all classroom participants.", "info");
  };
  btnMuteAll?.addEventListener("click", triggerMuteAll);
  panelMuteAllBtn?.addEventListener("click", triggerMuteAll);
  panelLowerHandsBtn?.addEventListener("click", () => {
    broadcastRoomEvent("meeting:lower-hands", { by: myName });
    showNotice("Lowered all raised hands.", "info");
  });

  if (btnEndAll) {
    btnEndAll.addEventListener("click", async () => {
      btnEndAll.disabled = true;
      broadcastRoomEvent("meeting:end", { by: myName });
      try {
        if (typeof onEndForAll === "function") {
          await onEndForAll(meeting.id);
        }
      } finally {
        leave({ endedByHost: true });
      }
    });
  }

  const controller = { peerId: myPeerId, leave };
  activeRoomController = controller;

  // Render interactive controls immediately so the Green Room never blocks on slow camera permissions
  updateControlsUi();

  if (skipLobby) {
    enterLiveClassroom();
    acquireLocalMedia().catch(() => {});
  } else {
    acquireLocalMedia().catch(() => {});
  }

  return controller;
}
