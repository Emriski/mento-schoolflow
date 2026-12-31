// SchoolFlow Radio — Real-Time WebRTC PTT, Instant PTT-Burst Relay, Presence & Voice Recorder Engine
//
// Core guarantees:
// 1. Microphone is ONLY activated after the server grants an atomic floor lock during intentional PTT
//    (or explicit Record Voice Message), and ALL MediaStreamTracks are stopped immediately on release.
// 2. Live WebRTC conversations are NEVER recorded by default.
// 3. Real WebRTC audio-only P2P transmission (Opus, public STUN + optional Cloudflare TURN via /api/radio)
//    between authenticated same-school staff accounts, with automatic $0 PTT-burst fallback & SFU-ready adapter seam.
// 4. Clear, user-facing transmission error reporting (mic denied, busy channel, DND, offline, ICE failure).

import { createAudioLevelMonitor } from "./classroom-whiteboard.js";
import {
  RADIO_DEFAULT_STUN_SERVERS,
  RADIO_MAX_AUDIO_BYTES,
  RADIO_MAX_VOICE_DURATION_MS,
  RADIO_STORAGE_BUCKET,
  computeRadioReconnectDelayMs,
  formatTeacherBroadcastAudienceLabel,
  getTeacherAudienceForChannelCategory,
  isFloorLockActive,
  isParentTargetingAudience,
  isTeacherAudienceCategory,
  normalizeAudioMimeType,
  normalizeTeacherBroadcastAudience,
  pickSupportedRecorderMimeType,
  selectRecommendedRadioTransport,
  shouldDeliverRadioAudioAlert,
} from "./radio-utils.js";

async function blobToBase64(blob) {
  if (typeof FileReader !== "undefined") {
    return await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const str = String(reader.result || "");
        const idx = str.indexOf(",");
        resolve(idx >= 0 ? str.slice(idx + 1) : str);
      };
      reader.onerror = () => reject(new Error("Could not encode recorded audio."));
      reader.readAsDataURL(blob);
    });
  }
  if (blob && typeof blob.arrayBuffer === "function") {
    const buf = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (let i = 0; i < buf.length; i += 1) {
      binary += String.fromCharCode(buf[i]);
    }
    if (typeof btoa === "function") return btoa(binary);
    if (typeof Buffer !== "undefined") return Buffer.from(buf).toString("base64");
  }
  return "";
}

function playRadioTone(kind = "roger") {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;

    if (kind === "emergency") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.setValueAtTime(660, now + 0.14);
      osc.frequency.setValueAtTime(880, now + 0.28);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
      osc.start(now);
      osc.stop(now + 0.45);
    } else if (kind === "start") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(740, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.08);
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.11);
    } else {
      // Roger beep
      osc.type = "sine";
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.08);
      gain.gain.setValueAtTime(0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.start(now);
      osc.stop(now + 0.11);
    }
    window.setTimeout(() => {
      ctx.close?.().catch?.(() => {});
    }, 600);
  } catch {
    // Ignore autoplay/AudioContext restrictions before user gesture
  }
}

function triggerRadioHaptic(patternMs) {
  try {
    if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      navigator.vibrate(patternMs);
    }
  } catch {
    // Ignore devices or browsers without Vibration API support
  }
}

function mapMicErrorMessage(err) {
  const name = String(err?.name || "");
  if (name === "NotAllowedError" || name === "PermissionDeniedError") {
    return "Microphone access was denied. Allow microphone permission in your browser settings and try again.";
  }
  if (name === "NotFoundError" || name === "DevicesNotFoundError") {
    return "No microphone was detected on this device. Connect a microphone or headset to transmit.";
  }
  if (name === "NotReadableError" || name === "TrackStartError") {
    return "Your microphone is currently in use by another app or call. Close the other app and try again.";
  }
  if (name === "OverconstrainedError") {
    return "Your microphone could not be started with the requested audio settings.";
  }
  return err?.message || "Could not start your microphone for transmission.";
}

const ICE_FALLBACK_TTL_MS = 2 * 60 * 1000; // 2 minutes per channel; never permanently latched globally

function isJwtExpiringSoon(token, skewSeconds = 45) {
  const raw = String(token || "").trim();
  if (!raw.startsWith("eyJ")) return false;
  const parts = raw.split(".");
  if (parts.length < 2) return false;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const decodedStr =
      typeof atob === "function"
        ? atob(padded)
        : typeof Buffer !== "undefined"
          ? Buffer.from(padded, "base64").toString("utf8")
          : "";
    if (!decodedStr) return false;
    const payload = JSON.parse(decodedStr);
    const expSec = Number(payload?.exp || 0);
    if (!Number.isFinite(expSec) || expSec <= 0) return false;
    return expSec * 1000 <= Date.now() + skewSeconds * 1000;
  } catch {
    return false;
  }
}

/**
 * Create a self-contained SchoolFlow Radio engine for one authenticated staff session.
 * All external media/network primitives can be injected for deterministic automated testing.
 */
export function createRadioEngine({
  db,
  portal = "staff",
  getSchoolId,
  getUserId,
  getAccessToken,
  refreshAccessToken,
  apiFetch,
  rtcpcFactory,
  getUserMediaFn,
  mediaRecorderFactory,
  onStateChange,
  onError,
  onIncomingBroadcast,
  onVoiceMessageReceived,
  onAutoplayBlocked,
} = {}) {
  const portalMode = String(portal || "staff").trim().toLowerCase() === "parent" ? "parent" : "staff";
  let running = false;
  let storageMode = "supabase";
  let schoolId = "";
  let schoolInfo = { id: "", name: "" };
  let userId = "";
  let me = null;
  let settings = { voice_retention_days: 30, allow_teacher_groups: true };
  let staff = [];
  let channels = [];
  let teacherBroadcastAudiences = [];
  let selectedTeacherAudience = "";
  let activeChannelId = "";
  let messagesByChannel = new Map();

  let connectionState = "disconnected"; // disconnected | connecting | connected | reconnecting | offline
  let realtimeUsePrivate = true;
  let iceServers = RADIO_DEFAULT_STUN_SERVERS.map((s) => ({ ...s }));
  let turnEnabled = false;
  // Per-channel expiring ICE fallback timestamps (channelId -> expiresAtMs) so one flaky peer
  // never permanently disables WebRTC across other channels or after reconnecting.
  const iceFallbackUntilByChannel = new Map();

  // Live Realtime Presence map: userId -> { userId, fullName, role, availability, statusNote, activeChannelId, online }
  const onlinePresenceByUser = new Map();

  // Active PTT Transmission state
  let transmitting = false;
  let txStartPending = false;
  let txStartSeq = 0;
  let transmittingChannelId = "";
  let activeTransmissionId = "";
  let activeTransportMode = "webrtc"; // 'webrtc' | 'ptt_burst'
  let activeIsEmergency = false;
  let activeBroadcastAudience = "";
  let txStartedMs = 0;
  let localMicStream = null;
  let localAudioMonitor = null;
  let localMicLevel = 0;
  let pttBurstRecorder = null;
  let pttBurstChunks = [];
  let pttBurstMime = "audio/webm";
  // Ephemeral in-memory standby capture during WebRTC PTT: discarded immediately as soon as any peer
  // connects (preserving zero-recording for live WebRTC), and only relayed if ZERO peers connected
  // (e.g., strict NAT/firewall or short burst released before ICE finished).
  let anySenderPeerConnected = false;
  let webrtcStartedWithOnlineListeners = false;
  let webrtcStandbyRecorder = null;
  let webrtcStandbyChunks = [];
  let webrtcStandbyMime = "audio/webm";
  let leaseRenewTimer = null;
  let leaseMaxTimer = null;
  let iceFallbackTimer = null;

  // Incoming live reception state
  let receivingFrom = null; // { channelId, userId, name, transmissionId, isEmergency, mode }
  let pendingAutoplayStream = null;
  let pendingAutoplayMeta = null;
  let sharedAudioCtx = null;

  // Deduplication caches (bounded) so dual-topic signaling & postgres_changes never duplicate peers/audio
  const handledOfferTxIds = new Set();
  const autoPlayedMessageIds = new Set();
  const notifiedIncomingTxIds = new Set();

  // Explicit Recorded Voice Message state (strictly opt-in, separate from live PTT)
  let recordingVoiceNote = false;
  let voiceNoteRecorder = null;
  let voiceNoteStream = null;
  let voiceNoteChunks = [];
  let voiceNoteMime = "audio/webm";
  let voiceNoteStartedMs = 0;
  let voiceNoteTimer = null;
  let voiceNoteChannelId = "";
  let voiceNoteBroadcastAudience = "";
  let pendingFailedVoiceNote = null; // { channelId, blob, mimeType, durationMs, messageKind, isEmergency, broadcastAudience }

  // WebRTC PeerConnections keyed by `${channelId}:${remoteUserId}`
  const peers = new Map(); // key -> { pc, channelId, remoteUserId, role: 'sender'|'receiver', stream, audioEl, pendingCandidates, seenCandidates, connected }

  // Supabase Realtime & Auth subscriptions
  let schoolChannel = null;
  let parentBroadcastChannel = null;
  let activeSignalChannel = null;
  let activeSignalChannelId = "";
  let authSubscription = null;
  let reconnectAttempts = 0;
  let reconnectTimer = null;
  let pollFallbackTimer = null;
  let bootstrapRefreshTimer = null;
  let inflightBootstrapRefresh = null;
  let inflightTokenRefresh = null;

  function isParentReceiveOnly() {
    return portalMode === "parent" || me?.role === "parent" || Boolean(me?.receiveOnly);
  }

  function isChannelWebrtcFallbackActive(channelId) {
    if (!channelId) return false;
    const exp = iceFallbackUntilByChannel.get(channelId) || 0;
    if (!exp) return false;
    if (exp <= Date.now()) {
      iceFallbackUntilByChannel.delete(channelId);
      return false;
    }
    return true;
  }

  function markChannelWebrtcFallback(channelId) {
    if (!channelId) return;
    iceFallbackUntilByChannel.set(channelId, Date.now() + ICE_FALLBACK_TTL_MS);
  }

  function clearChannelWebrtcFallback(channelId) {
    if (!channelId) return;
    iceFallbackUntilByChannel.delete(channelId);
  }

  function emitState() {
    if (typeof onStateChange === "function") {
      onStateChange(getSnapshot());
    }
  }

  function emitError(message, details = {}) {
    const clean = String(message || "Radio transmission failed.");
    if (typeof onError === "function") {
      onError(clean, details);
    }
  }

  function syncRealtimeAuth(token) {
    if (token && db?.realtime && typeof db.realtime.setAuth === "function") {
      try {
        db.realtime.setAuth(token);
      } catch {
        // Ignore if realtime client has not initialized socket yet
      }
    }
  }

  async function getFreshAccessToken({ forceRefresh = false } = {}) {
    let token = "";
    if (!forceRefresh && typeof getAccessToken === "function") {
      token = String((await getAccessToken()) || "").trim();
    }
    if (!token || forceRefresh || isJwtExpiringSoon(token)) {
      if (!inflightTokenRefresh) {
        inflightTokenRefresh = (async () => {
          try {
            if (typeof refreshAccessToken === "function") {
              const refreshed = String((await refreshAccessToken()) || "").trim();
              if (refreshed) {
                syncRealtimeAuth(refreshed);
                return refreshed;
              }
            }
            if (db?.auth && typeof db.auth.refreshSession === "function") {
              const { data } = await db.auth.refreshSession();
              const refreshed = String(data?.session?.access_token || "").trim();
              if (refreshed) {
                syncRealtimeAuth(refreshed);
                return refreshed;
              }
            }
          } catch {
            // Fall through to getAccessToken fallback below
          }
          if (typeof getAccessToken === "function") {
            const fallbackTok = String((await getAccessToken()) || "").trim();
            if (fallbackTok) {
              syncRealtimeAuth(fallbackTok);
              return fallbackTok;
            }
          }
          return "";
        })().finally(() => {
          inflightTokenRefresh = null;
        });
      }
      const refreshedToken = await inflightTokenRefresh;
      if (refreshedToken) {
        token = refreshedToken;
      }
    }
    return token;
  }

  async function requestApi(path, { method = "GET", body = null, _retriedAuth = false } = {}) {
    const latestSid =
      (typeof getSchoolId === "function" ? String(getSchoolId() || "").trim() : "") || schoolId;
    const latestUid =
      (typeof getUserId === "function" ? String(getUserId() || "").trim() : "") || userId;
    if (latestSid && schoolId && latestSid !== schoolId) {
      // School workspace changed dynamically: reset cached channel state to prevent cross-school stale IDs
      schoolId = latestSid;
      channels = [];
      teacherBroadcastAudiences = [];
      selectedTeacherAudience = "";
      activeChannelId = "";
      messagesByChannel.clear();
      iceFallbackUntilByChannel.clear();
    } else if (latestSid) {
      schoolId = latestSid;
    }
    if (latestUid) userId = latestUid;

    const token = await getFreshAccessToken({ forceRefresh: _retriedAuth });
    if (!token || !schoolId) {
      const err = new Error("Your sign-in session has expired. Please sign in again to continue using SchoolFlow Radio.");
      err.statusCode = 401;
      err.code = "SESSION_EXPIRED";
      throw err;
    }
    const fetcher = typeof apiFetch === "function" ? apiFetch : fetch;
    const headers = {
      Authorization: `Bearer ${token}`,
      "x-schoolflow-school-id": schoolId,
      "x-schoolflow-portal": portalMode,
      Accept: "application/json",
    };
    const opts = { method, headers };
    if (body !== null) {
      headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const res = await fetcher(path, opts);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && !_retriedAuth) {
      const refreshed = await getFreshAccessToken({ forceRefresh: true });
      if (refreshed && refreshed !== token) {
        return await requestApi(path, { method, body, _retriedAuth: true });
      }
      const err = new Error(
        data?.error || "Your sign-in session has expired. Please sign in again to continue using SchoolFlow Radio."
      );
      err.statusCode = 401;
      err.code = "SESSION_EXPIRED";
      err.payload = data;
      throw err;
    }
    if (!res.ok) {
      const err = new Error(data?.error || `Radio request failed (${res.status}).`);
      err.statusCode = res.status;
      err.code = data?.code || (res.status === 401 ? "SESSION_EXPIRED" : "");
      err.payload = data;
      throw err;
    }
    return data;
  }

  function createPeerConnectionInstance() {
    if (typeof rtcpcFactory === "function") {
      return rtcpcFactory({ iceServers });
    }
    if (typeof RTCPeerConnection === "undefined") {
      throw new Error("Real-time WebRTC audio is not supported by this browser.");
    }
    return new RTCPeerConnection({ iceServers });
  }

  async function acquireMicrophoneTrack() {
    const constraints = {
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
      video: false,
    };
    if (typeof getUserMediaFn === "function") {
      return await getUserMediaFn(constraints);
    }
    if (!navigator?.mediaDevices?.getUserMedia) {
      throw new Error("Microphone capture is unavailable in this browser.");
    }
    return await navigator.mediaDevices.getUserMedia(constraints);
  }

  function releaseLocalMicImmediately() {
    if (localAudioMonitor) {
      try {
        localAudioMonitor.stop();
      } catch {}
      localAudioMonitor = null;
    }
    localMicLevel = 0;
    if (localMicStream) {
      try {
        for (const track of localMicStream.getTracks()) {
          track.stop();
        }
      } catch {}
      localMicStream = null;
    }
  }

  function closePeerByKey(key) {
    const entry = peers.get(key);
    if (!entry) return;
    peers.delete(key);
    try {
      if (entry.audioEl) {
        entry.audioEl.pause?.();
        entry.audioEl.srcObject = null;
        entry.audioEl.remove?.();
      }
    } catch {}
    try {
      entry.pc?.close?.();
    } catch {}
  }

  function closeAllPeersForChannel(channelId, roleFilter = "") {
    for (const [key, entry] of [...peers.entries()]) {
      if (entry.channelId === channelId && (!roleFilter || entry.role === roleFilter)) {
        closePeerByKey(key);
      }
    }
  }

  function closeAllPeers() {
    for (const key of [...peers.keys()]) {
      closePeerByKey(key);
    }
  }

  function rememberBounded(set, key, maxSize = 120) {
    if (!key) return;
    set.add(key);
    if (set.size > maxSize) {
      const oldest = set.values().next().value;
      if (oldest !== undefined) set.delete(oldest);
    }
  }

  function getChannelById(channelId) {
    return channels.find((c) => c.id === channelId) || null;
  }

  async function ensureChannelKnown(channelId) {
    if (!channelId) return null;
    const existing = getChannelById(channelId);
    if (existing) return existing;
    if (!running) return null;
    try {
      if (!inflightBootstrapRefresh) {
        inflightBootstrapRefresh = refreshBootstrap().finally(() => {
          inflightBootstrapRefresh = null;
        });
      }
      await inflightBootstrapRefresh;
    } catch {
      return null;
    }
    return getChannelById(channelId);
  }

  function discardWebrtcStandbyRecorder() {
    const rec = webrtcStandbyRecorder;
    webrtcStandbyRecorder = null;
    webrtcStandbyChunks = [];
    if (rec) {
      try {
        rec.ondataavailable = null;
        rec.onstop = null;
        if (rec.state !== "inactive") {
          rec.stop();
        }
      } catch {}
    }
  }

  function getOnlineListenersForChannel(channelId) {
    const ch = getChannelById(channelId);
    if (!ch) return [];
    const results = [];
    for (const [uid, p] of onlinePresenceByUser.entries()) {
      if (!uid || uid === userId || !p.online) continue;
      if (ch.channel_type === "broadcast") {
        results.push(uid);
      } else if (ch.channel_type === "private" && ch.peer_user_id && ch.peer_user_id === uid) {
        results.push(uid);
      } else if (Array.isArray(ch.members) && ch.members.some((m) => m.user_id === uid)) {
        results.push(uid);
      } else if (ch.channel_category === "teachers" && p.role === "teacher") {
        results.push(uid);
      }
    }
    return results;
  }

  function sendChannelSignal(event, payload) {
    if (!activeSignalChannel || !running) return;
    Promise.resolve(
      activeSignalChannel.send({
        type: "broadcast",
        event,
        payload: {
          ...payload,
          fromUserId: userId,
          fromName: me?.fullName || "Staff Member",
          schoolId,
        },
      })
    ).catch(() => {});
  }

  function sendSchoolSignal(event, payload) {
    if (!schoolChannel || !running || isParentReceiveOnly()) return;
    Promise.resolve(
      schoolChannel.send({
        type: "broadcast",
        event,
        payload: {
          ...payload,
          fromUserId: userId,
          fromName: me?.fullName || "Staff Member",
          fromRole: me?.role || "staff",
          schoolName: schoolInfo?.name || me?.schoolName || "",
          schoolId,
        },
      })
    ).catch(() => {});
  }

  // Send targeted WebRTC signaling over BOTH the active channel topic AND the already-subscribed
  // school presence topic so online listeners hear live audio even when viewing another tab/channel.
  function sendWebrtcSignal(event, payload) {
    if (!running || !payload?.channelId || isParentReceiveOnly()) return;
    const ch = getChannelById(payload.channelId);
    if (ch?.channel_category === "teacher_admins" || ch?.channel_category === "parents_broadcast") {
      return;
    }
    if (activeSignalChannel && activeSignalChannelId === payload.channelId) {
      sendChannelSignal(event, payload);
    }
    if (schoolChannel) {
      sendSchoolSignal(event, payload);
    }
  }

  function sendParentBroadcastSignal(event, payload) {
    if (!parentBroadcastChannel || !running || isParentReceiveOnly() || !me?.permissions?.canBroadcastParents) return;
    Promise.resolve(
      parentBroadcastChannel.send({
        type: "broadcast",
        event,
        payload: {
          ...payload,
          fromUserId: userId,
          fromName: me?.fullName || "School Administrator",
          fromRole: me?.role || "admin",
          schoolName: schoolInfo?.name || me?.schoolName || "Your School",
          schoolId,
        },
      })
    ).catch(() => {});
  }

  function primeAudioOnUserGesture() {
    try {
      if (typeof window !== "undefined") {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
            sharedAudioCtx = new AudioCtx();
          }
          if (sharedAudioCtx.state === "suspended") {
            sharedAudioCtx.resume?.().catch?.(() => {});
          }
        }
      }
    } catch {
      // Ignore AudioContext restriction errors
    }
    if (pendingAutoplayStream) {
      unlockPendingAudioPlayback().catch(() => {});
    }
  }

  function attachRemoteAudioStream(entry, stream, meta = {}) {
    entry.stream = stream;
    if (typeof document === "undefined") return;
    if (!entry.audioEl) {
      const audioEl = document.createElement("audio");
      audioEl.autoplay = true;
      audioEl.playsInline = true;
      audioEl.muted = false;
      audioEl.volume = 1;
      audioEl.className = "sr-only";
      audioEl.dataset.radioPeer = entry.remoteUserId;
      document.body.appendChild(audioEl);
      entry.audioEl = audioEl;
    }
    entry.audioEl.muted = false;
    entry.audioEl.volume = 1;
    entry.audioEl.srcObject = stream;
    const playPromise = entry.audioEl.play?.();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        pendingAutoplayStream = entry.audioEl;
        pendingAutoplayMeta = {
          channelId: entry.channelId,
          fromUserId: entry.remoteUserId,
          fromName: meta.fromName || "Staff Member",
          channelName: meta.channelName || "SchoolFlow Radio",
          isEmergency: Boolean(meta.isEmergency),
        };
        emitState();
        if (typeof onAutoplayBlocked === "function") {
          onAutoplayBlocked(pendingAutoplayMeta);
        }
      });
    }
  }

  async function unlockPendingAudioPlayback() {
    try {
      if (sharedAudioCtx && sharedAudioCtx.state === "suspended") {
        await sharedAudioCtx.resume?.();
      }
    } catch {}
    if (!pendingAutoplayStream) return true;
    try {
      pendingAutoplayStream.muted = false;
      pendingAutoplayStream.volume = 1;
      await pendingAutoplayStream.play();
      pendingAutoplayStream = null;
      pendingAutoplayMeta = null;
      emitState();
      return true;
    } catch {
      return false;
    }
  }

  // Create outbound WebRTC audio offer to a specific online listener while holding floor
  async function sendOfferToListener(channelId, remoteUserId, transmissionId, stream) {
    const key = `${channelId}:${remoteUserId}`;
    closePeerByKey(key);
    const pc = createPeerConnectionInstance();
    const entry = {
      pc,
      channelId,
      remoteUserId,
      role: "sender",
      transmissionId,
      stream: null,
      audioEl: null,
      pendingCandidates: [],
      seenCandidates: new Set(),
      connected: false,
    };
    peers.set(key, entry);

    for (const track of stream.getAudioTracks()) {
      pc.addTrack(track, stream);
    }

    pc.onicecandidate = (evt) => {
      if (evt.candidate) {
        const candJson = typeof evt.candidate.toJSON === "function" ? evt.candidate.toJSON() : evt.candidate;
        sendWebrtcSignal("radio:webrtc-ice", {
          channelId,
          toUserId: remoteUserId,
          transmissionId,
          candidate: candJson,
        });
      }
    };

    const onConnChange = () => {
      const st = pc.connectionState || pc.iceConnectionState;
      if (st === "connected" || st === "completed") {
        entry.connected = true;
        anySenderPeerConnected = true;
        // Live WebRTC is connected — discard ephemeral standby buffer immediately (zero recording!)
        discardWebrtcStandbyRecorder();
        clearChannelWebrtcFallback(channelId);
        if (iceFallbackTimer) {
          clearTimeout(iceFallbackTimer);
          iceFallbackTimer = null;
        }
        emitState();
      } else if (st === "failed") {
        entry.connected = false;
        markChannelWebrtcFallback(channelId);
        emitError(
          "Direct audio connection could not traverse this network. Switched to automatic Instant PTT Burst Relay ($0).",
          { code: "ICE_FAILED_FALLBACK", channelId }
        );
        emitState();
      }
    };
    pc.onconnectionstatechange = onConnChange;
    pc.oniceconnectionstatechange = onConnChange;

    const offer = await pc.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false });
    await pc.setLocalDescription(offer);
    sendWebrtcSignal("radio:webrtc-offer", {
      channelId,
      toUserId: remoteUserId,
      transmissionId,
      isEmergency: activeIsEmergency,
      sdp: pc.localDescription,
    });
  }

  // Listener receives an authorized WebRTC audio offer from the active floor holder
  async function handleIncomingOffer(payload) {
    if (!running || !payload || payload.toUserId !== userId) return;
    if (payload.schoolId && schoolId && payload.schoolId !== schoolId) return;
    const { channelId, fromUserId, fromName, transmissionId, isEmergency, sdp } = payload;
    if (!channelId || !fromUserId || !sdp) return;

    const offerDedupKey = transmissionId ? `${channelId}:${fromUserId}:${transmissionId}` : "";
    if (offerDedupKey && handledOfferTxIds.has(offerDedupKey)) return;
    if (offerDedupKey) rememberBounded(handledOfferTxIds, offerDedupKey);

    const ch = await ensureChannelKnown(channelId);
    if (!ch) {
      if (offerDedupKey) handledOfferTxIds.delete(offerDedupKey);
      return;
    }
    if (ch.channel_category === "teacher_admins" && me?.role === "teacher") return;
    if (ch.channel_category === "parents_broadcast" && isParentReceiveOnly()) return;

    // Respect availability & mute unless this is an authorized emergency broadcast
    const delivery = shouldDeliverRadioAudioAlert({
      channelType: ch.channel_type,
      isEmergency: Boolean(isEmergency),
      recipientAvailability: me?.availability || "available",
      channelMuted: Boolean(ch.muted),
    });
    if (!delivery.deliver) return;

    const key = `${channelId}:${fromUserId}`;
    closePeerByKey(key);
    const pc = createPeerConnectionInstance();
    const entry = {
      pc,
      channelId,
      remoteUserId: fromUserId,
      role: "receiver",
      transmissionId,
      stream: null,
      audioEl: null,
      pendingCandidates: [],
      seenCandidates: new Set(),
      connected: false,
    };
    peers.set(key, entry);

    pc.onicecandidate = (evt) => {
      if (evt.candidate) {
        const candJson = typeof evt.candidate.toJSON === "function" ? evt.candidate.toJSON() : evt.candidate;
        sendWebrtcSignal("radio:webrtc-ice", {
          channelId,
          toUserId: fromUserId,
          transmissionId,
          candidate: candJson,
        });
      }
    };

    pc.ontrack = (evt) => {
      const remoteStream = (evt.streams && evt.streams[0]) || (typeof MediaStream !== "undefined" ? new MediaStream([evt.track]) : null);
      if (remoteStream) {
        attachRemoteAudioStream(entry, remoteStream, {
          fromName: fromName || "Staff Member",
          channelName: ch.display_name || ch.name || "SchoolFlow Radio",
          isEmergency: Boolean(isEmergency),
        });
      }
      entry.connected = true;
      receivingFrom = {
        channelId,
        channelName: ch.display_name || ch.name || "SchoolFlow Radio",
        userId: fromUserId,
        name: fromName || "Staff Member",
        transmissionId,
        isEmergency: Boolean(isEmergency),
        mode: "webrtc",
      };
      if (
        typeof onIncomingBroadcast === "function" &&
        (!transmissionId || !notifiedIncomingTxIds.has(transmissionId))
      ) {
        if (transmissionId) rememberBounded(notifiedIncomingTxIds, transmissionId);
        onIncomingBroadcast({
          channelId,
          channelType: ch.channel_type,
          channelCategory: ch.channel_category || "",
          channelName: ch.display_name || ch.name || "SchoolFlow Radio",
          speakerName: fromName || "Staff Member",
          isEmergency: Boolean(isEmergency),
          overrideDnd: Boolean(delivery.overrideDnd),
          transmissionId,
        });
      }
      if (isEmergency) playRadioTone("emergency");
      else playRadioTone("start");
      emitState();
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState || pc.iceConnectionState;
      if (st === "closed" || st === "disconnected" || st === "failed") {
        if (receivingFrom?.transmissionId === transmissionId) {
          receivingFrom = null;
          emitState();
        }
      }
    };

    await pc.setRemoteDescription(
      typeof RTCSessionDescription !== "undefined" ? new RTCSessionDescription(sdp) : sdp
    );
    for (const cand of entry.pendingCandidates.splice(0)) {
      await pc
        .addIceCandidate(typeof RTCIceCandidate !== "undefined" ? new RTCIceCandidate(cand) : cand)
        .catch(() => {});
    }
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    sendWebrtcSignal("radio:webrtc-answer", {
      channelId,
      toUserId: fromUserId,
      transmissionId,
      sdp: pc.localDescription,
    });
  }

  async function handleIncomingAnswer(payload) {
    if (!running || !payload || payload.toUserId !== userId) return;
    if (payload.schoolId && schoolId && payload.schoolId !== schoolId) return;
    const key = `${payload.channelId}:${payload.fromUserId}`;
    const entry = peers.get(key);
    if (!entry || entry.role !== "sender" || !payload.sdp) return;
    try {
      if (entry.pc.signalingState === "have-local-offer") {
        await entry.pc.setRemoteDescription(
          typeof RTCSessionDescription !== "undefined"
            ? new RTCSessionDescription(payload.sdp)
            : payload.sdp
        );
        for (const cand of entry.pendingCandidates.splice(0)) {
          await entry.pc
            .addIceCandidate(typeof RTCIceCandidate !== "undefined" ? new RTCIceCandidate(cand) : cand)
            .catch(() => {});
        }
      }
    } catch {
      // Ignore stale answers
    }
  }

  async function handleIncomingIce(payload) {
    if (!running || !payload || payload.toUserId !== userId || !payload.candidate) return;
    if (payload.schoolId && schoolId && payload.schoolId !== schoolId) return;
    const key = `${payload.channelId}:${payload.fromUserId}`;
    const entry = peers.get(key);
    if (!entry) return;
    const candKey =
      typeof payload.candidate === "string"
        ? payload.candidate
        : JSON.stringify({
            c: payload.candidate.candidate || "",
            m: payload.candidate.sdpMid || "",
            i: payload.candidate.sdpMLineIndex ?? "",
          });
    if (entry.seenCandidates && entry.seenCandidates.has(candKey)) return;
    entry.seenCandidates?.add(candKey);
    try {
      if (entry.pc.remoteDescription && entry.pc.remoteDescription.type) {
        await entry.pc.addIceCandidate(
          typeof RTCIceCandidate !== "undefined"
            ? new RTCIceCandidate(payload.candidate)
            : payload.candidate
        );
      } else {
        entry.pendingCandidates.push(payload.candidate);
      }
    } catch {
      // Ignore late/stale candidate
    }
  }

  // Validate & resolve teacher-controlled broadcast audience before touching the microphone or API
  function resolveTeacherAudienceForTransmit(ch, explicitAudience = "") {
    if (explicitAudience && isParentTargetingAudience(explicitAudience)) {
      return {
        ok: false,
        code: "PARENT_BROADCAST_ADMIN_ONLY",
        error: "Teachers cannot transmit to parents or guardians. Only school administrators can use the Parents Broadcast channel.",
      };
    }
    if (ch?.channel_category === "parents_broadcast" && me?.role === "teacher") {
      return {
        ok: false,
        code: "PARENT_BROADCAST_ADMIN_ONLY",
        error: "Teachers cannot join or transmit on the Parents Broadcast channel.",
      };
    }
    const category = String(ch?.channel_category || "").trim().toLowerCase();
    if (!isTeacherAudienceCategory(category)) {
      if (explicitAudience) {
        return {
          ok: false,
          code: "AUDIENCE_CHANNEL_MISMATCH",
          error: "Broadcast audience selection applies only to teacher broadcast channels.",
        };
      }
      return { ok: true, audience: "" };
    }
    if (me?.role !== "teacher") {
      return {
        ok: false,
        code: "TEACHER_BROADCAST_ONLY",
        error: "Only teachers can transmit on teacher broadcast audience channels.",
      };
    }
    const expectedAudience = getTeacherAudienceForChannelCategory(category);
    const provided = explicitAudience ? normalizeTeacherBroadcastAudience(explicitAudience) : "";
    if (explicitAudience && !provided) {
      return {
        ok: false,
        code: "INVALID_TEACHER_AUDIENCE",
        error: "Select a valid staff broadcast audience: All Staff, Administrators Only, or Teachers Only.",
      };
    }
    if (category === "teacher_all_staff" || category === "teacher_admins") {
      const effective = provided || normalizeTeacherBroadcastAudience(selectedTeacherAudience);
      if (!effective) {
        return {
          ok: false,
          code: "TEACHER_AUDIENCE_REQUIRED",
          error: "Select a broadcast audience (All Staff, Administrators Only, or Teachers Only) before transmitting.",
        };
      }
      if (effective !== expectedAudience) {
        return {
          ok: false,
          code: "AUDIENCE_CHANNEL_MISMATCH",
          error: "Selected broadcast audience does not match this channel. Choose the intended audience first.",
        };
      }
      return { ok: true, audience: effective };
    }
    // Teachers-only channel ("teachers")
    if (provided && provided !== expectedAudience) {
      return {
        ok: false,
        code: "AUDIENCE_CHANNEL_MISMATCH",
        error: "Selected broadcast audience does not match the Teachers Channel.",
      };
    }
    return { ok: true, audience: expectedAudience };
  }

  // Upload a recorded audio Blob through the server upload-intent workflow
  async function uploadRecordedAudioClip({
    channelId,
    blob,
    mimeType,
    durationMs,
    messageKind = "voice_note",
    isEmergency = false,
    broadcastAudience = "",
  }) {
    const cleanMime = normalizeAudioMimeType(mimeType || blob?.type || "audio/webm") || "audio/webm";
    const normalizedAudience = normalizeTeacherBroadcastAudience(broadcastAudience);
    const size = Number(blob?.size || 0);
    if (!size || size > RADIO_MAX_AUDIO_BYTES) {
      throw new Error("Audio clip is empty or exceeds the 5 MB limit.");
    }
    const safeDuration = Math.max(500, Math.min(Number(durationMs) || 1000, RADIO_MAX_VOICE_DURATION_MS));

    let intentResp;
    try {
      intentResp = await requestApi("/api/radio", {
        method: "POST",
        body: {
          action: "create_upload_intent",
          channelId,
          mimeType: cleanMime,
          fileSizeBytes: size,
          durationMs: safeDuration,
          messageKind,
          isEmergency,
          ...(normalizedAudience ? { broadcastAudience: normalizedAudience } : {}),
        },
      });
    } catch (err) {
      if (err?.code === "CHANNEL_NOT_FOUND_OR_DENIED") {
        await refreshBootstrap().catch(() => {});
        const refreshedCh = getChannelById(channelId);
        if (refreshedCh && refreshedCh.can_transmit) {
          intentResp = await requestApi("/api/radio", {
            method: "POST",
            body: {
              action: "create_upload_intent",
              channelId: refreshedCh.id,
              mimeType: cleanMime,
              fileSizeBytes: size,
              durationMs: safeDuration,
              messageKind,
              isEmergency: Boolean(isEmergency && refreshedCh.can_emergency_broadcast),
              ...(normalizedAudience ? { broadcastAudience: normalizedAudience } : {}),
            },
          });
        } else {
          throw err;
        }
      } else {
        throw err;
      }
    }

    const intent = intentResp.intent;
    let audioBase64 = "";

    if (intentResp.storage === "supabase" && db?.storage) {
      if (intent.signedUploadUrl) {
        const putRes = await fetch(intent.signedUploadUrl, {
          method: "PUT",
          headers: { "Content-Type": cleanMime },
          body: blob,
        });
        if (!putRes.ok) {
          throw new Error("Could not upload recorded voice clip to private storage.");
        }
      } else {
        const { error: upErr } = await db.storage
          .from(intent.bucket || RADIO_STORAGE_BUCKET)
          .upload(intent.storagePath, blob, {
            contentType: cleanMime,
            upsert: false,
          });
        if (upErr) {
          throw new Error(upErr.message || "Could not upload recorded voice clip.");
        }
      }
    } else {
      audioBase64 = await blobToBase64(blob);
    }

    const finResp = await requestApi("/api/radio", {
      method: "POST",
      body: {
        action: "finalize_voice_message",
        intentId: intent.id,
        durationMs: safeDuration,
        fileSizeBytes: size,
        isEmergency,
        audioBase64,
        ...(normalizedAudience ? { broadcastAudience: normalizedAudience } : {}),
      },
    });

    const saved = finResp.message;
    if (saved) {
      const targetCh = getChannelById(channelId);
      const existing = messagesByChannel.get(channelId) || [];
      messagesByChannel.set(channelId, [saved, ...existing.filter((m) => m.id !== saved.id)]);
      const resolvedAudience = saved.broadcast_audience || normalizedAudience || null;
      const resolvedAudienceLabel =
        saved.broadcast_audience_label || formatTeacherBroadcastAudienceLabel(resolvedAudience) || "";
      if (targetCh?.channel_category === "parents_broadcast") {
        sendParentBroadcastSignal("radio:parent-clip-ready", {
          channelId,
          channelName: targetCh.display_name || targetCh.name || "Parents Broadcast",
          messageId: saved.id,
          messageKind,
          isEmergency: Boolean(saved.is_emergency),
          senderName: saved.sender_name,
          senderRole: saved.sender_role,
          schoolName: saved.school_name || schoolInfo?.name || targetCh.school_name || "Your School",
          durationMs: saved.duration_ms,
        });
      } else if (
        targetCh?.channel_category !== "teacher_admins" &&
        (messageKind === "broadcast_clip" ||
          messageKind === "ptt_burst" ||
          isTeacherAudienceCategory(targetCh?.channel_category))
      ) {
        // Never leak Administrators Only metadata onto the all-staff school presence topic;
        // admin/head_teacher recipients receive teacher_admins updates via RLS-filtered postgres_changes.
        sendSchoolSignal("radio:clip-ready", {
          channelId,
          channelCategory: targetCh?.channel_category || "",
          channelName: targetCh?.display_name || targetCh?.name || "",
          broadcastAudience: resolvedAudience,
          broadcastAudienceLabel: resolvedAudienceLabel,
          messageId: saved.id,
          messageKind,
          isEmergency: Boolean(saved.is_emergency),
          senderName: saved.sender_name,
          senderRole: saved.sender_role,
          schoolName: saved.school_name || schoolInfo?.name || "",
          durationMs: saved.duration_ms,
        });
      }
      emitState();
    }
    return saved;
  }

  async function playSignedVoiceMessage(
    messageId,
    { auto = false, isEmergency = false, skipLocalPlay = false, meta = null } = {}
  ) {
    if (auto && messageId && autoPlayedMessageIds.has(messageId)) {
      return { skipped: true, duplicate: true };
    }
    if (auto && messageId) {
      rememberBounded(autoPlayedMessageIds, messageId);
    }
    try {
      const resp = await requestApi("/api/radio", {
        method: "POST",
        body: { action: "playback_url", messageId },
      });
      if (!resp?.playbackUrl) {
        throw new Error("Audio link unavailable.");
      }
      if (!skipLocalPlay && typeof Audio !== "undefined") {
        const audio = new Audio(resp.playbackUrl);
        audio.muted = false;
        audio.volume = 1;
        if (isEmergency) playRadioTone("emergency");
        const p = audio.play();
        if (p && typeof p.catch === "function") {
          await p.catch(() => {
            pendingAutoplayStream = audio;
            pendingAutoplayMeta = {
              messageId,
              isEmergency: Boolean(isEmergency),
              auto: Boolean(auto),
              channelId: meta?.channelId || "",
              channelName: meta?.channelName || "",
              fromName: meta?.fromName || "",
            };
            emitState();
            if (typeof onAutoplayBlocked === "function") {
              onAutoplayBlocked(pendingAutoplayMeta);
            }
          });
        }
      }
      requestApi("/api/radio", {
        method: "POST",
        body: { action: "mark_listened", messageId },
      }).catch(() => {});
      return resp;
    } catch (err) {
      if (auto && messageId) autoPlayedMessageIds.delete(messageId);
      if (!auto) emitError(err?.message || "Could not play voice message.");
      throw err;
    }
  }

  // -------------------------------------------------------------------------
  // Public PTT Control: Hold-to-Talk Start & Release
  // -------------------------------------------------------------------------
  async function startTransmission(channelId, { isEmergency = false, broadcastAudience = "" } = {}) {
    if (isParentReceiveOnly()) {
      const msg = "Parents have receive-only access to school broadcasts and cannot transmit audio.";
      emitError(msg, { code: "PARENT_RECEIVE_ONLY", statusCode: 403 });
      return { ok: false, error: msg, code: "PARENT_RECEIVE_ONLY" };
    }
    if (!running) {
      emitError("Radio is not connected yet.");
      return { ok: false, error: "Radio is not connected yet." };
    }
    if (transmitting || txStartPending) {
      return { ok: false, error: "Already transmitting." };
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      const msg = "You are offline. Reconnect to the internet to transmit on SchoolFlow Radio.";
      emitError(msg, { code: "OFFLINE" });
      return { ok: false, error: msg };
    }

    let ch = getChannelById(channelId);
    if (!ch) {
      // Refresh channel state once in case membership was just updated
      await refreshBootstrap().catch(() => {});
      ch = getChannelById(channelId);
    }
    if (!ch) {
      const msg = "Select a valid radio channel before transmitting.";
      emitError(msg, { code: "CHANNEL_NOT_FOUND" });
      return { ok: false, error: msg, code: "CHANNEL_NOT_FOUND" };
    }

    // Strictly validate teacher-controlled staff broadcast audience BEFORE touching floor or mic
    const audienceCheck = resolveTeacherAudienceForTransmit(ch, broadcastAudience);
    if (!audienceCheck.ok) {
      emitError(audienceCheck.error, {
        code: audienceCheck.code,
        statusCode: audienceCheck.code === "TEACHER_AUDIENCE_REQUIRED" || audienceCheck.code === "INVALID_TEACHER_AUDIENCE" ? 400 : 403,
        channelId: ch.id,
      });
      return { ok: false, error: audienceCheck.error, code: audienceCheck.code };
    }
    const effectiveAudience = audienceCheck.audience || "";

    // Never carry emergency flag across non-broadcast channels
    const effectiveEmergency = Boolean(isEmergency && ch.channel_type === "broadcast");

    // Ensure signaling channel is subscribed to this channel (skipped for teacher on teacher_admins)
    if (activeSignalChannelId !== ch.id && !(ch.channel_category === "teacher_admins" && me?.role === "teacher")) {
      subscribeChannelSignaling(ch.id);
    }

    const onlineListeners = getOnlineListenersForChannel(ch.id);
    const chosenTransport = selectRecommendedRadioTransport({
      channelType: ch.channel_type,
      channelCategory: ch.channel_category || "",
      onlineListenerCount: onlineListeners.length,
      webrtcFailed: isChannelWebrtcFallbackActive(ch.id),
      isEmergency: effectiveEmergency,
    });

    const mySeq = ++txStartSeq;
    txStartPending = true;
    emitState();

    // Step 1: Acquire server-authoritative floor lock BEFORE touching the microphone!
    let lockResp;
    try {
      lockResp = await requestApi("/api/radio", {
        method: "POST",
        body: {
          action: "acquire_floor",
          channelId: ch.id,
          isEmergency: effectiveEmergency,
          transportMode: chosenTransport,
          ...(effectiveAudience ? { broadcastAudience: effectiveAudience } : {}),
        },
      });
    } catch (err) {
      if (err?.code === "CHANNEL_NOT_FOUND_OR_DENIED" && mySeq === txStartSeq && running) {
        await refreshBootstrap().catch(() => {});
        const refreshed = getChannelById(ch.id);
        if (refreshed && refreshed.can_transmit && mySeq === txStartSeq && running) {
          try {
            lockResp = await requestApi("/api/radio", {
              method: "POST",
              body: {
                action: "acquire_floor",
                channelId: refreshed.id,
                isEmergency: Boolean(effectiveEmergency && refreshed.can_emergency_broadcast),
                transportMode: chosenTransport,
                ...(effectiveAudience ? { broadcastAudience: effectiveAudience } : {}),
              },
            });
            ch = refreshed;
          } catch (retryErr) {
            err = retryErr;
          }
        }
      }
      if (!lockResp) {
        if (mySeq === txStartSeq) {
          txStartPending = false;
          emitState();
        }
        emitError(err?.message || "Could not acquire radio channel.", {
          code: err?.code || (err?.statusCode === 401 ? "SESSION_EXPIRED" : "FLOOR_DENIED"),
          statusCode: err?.statusCode,
          channelId: ch.id,
          payload: err?.payload,
        });
        return { ok: false, error: err?.message, code: err?.code || (err?.statusCode === 401 ? "SESSION_EXPIRED" : "FLOOR_DENIED") };
      }
    }

    const lock = lockResp.lock || {};
    const txId = lock.transmission_id || `tx-${Date.now()}`;

    // If user released PTT, switched channels, or stopped Radio while acquire_floor was in flight:
    // release the floor immediately without ever activating the microphone!
    if (mySeq !== txStartSeq || !running) {
      requestApi("/api/radio", {
        method: "POST",
        body: { action: "release_floor", channelId: ch.id, transmissionId: txId },
      }).catch(() => {});
      return { ok: false, cancelled: true };
    }

    // Step 2: Activate microphone ONLY now that server confirmed intentional PTT floor ownership
    let stream;
    try {
      stream = await acquireMicrophoneTrack();
    } catch (err) {
      if (mySeq === txStartSeq) {
        txStartPending = false;
        emitState();
      }
      // Release server floor lock immediately if mic failed!
      requestApi("/api/radio", {
        method: "POST",
        body: { action: "release_floor", channelId: ch.id, transmissionId: txId },
      }).catch(() => {});
      const micMsg = mapMicErrorMessage(err);
      emitError(micMsg, { code: "MIC_ERROR", channelId: ch.id });
      return { ok: false, error: micMsg, code: "MIC_ERROR" };
    }

    // If user released PTT / switched channels while getUserMedia was resolving:
    // immediately stop all microphone tracks and release the floor lock!
    if (mySeq !== txStartSeq || !running) {
      try {
        for (const t of stream.getTracks()) t.stop();
      } catch {}
      requestApi("/api/radio", {
        method: "POST",
        body: { action: "release_floor", channelId: ch.id, transmissionId: txId },
      }).catch(() => {});
      return { ok: false, cancelled: true };
    }

    txStartPending = false;
    transmitting = true;
    transmittingChannelId = ch.id;
    activeTransmissionId = txId;
    activeTransportMode = chosenTransport;
    activeIsEmergency = effectiveEmergency;
    activeBroadcastAudience = lock.broadcast_audience || effectiveAudience || "";
    txStartedMs = Date.now();
    localMicStream = stream;

    // Local channel lock optimistic update
    ch.lock = {
      active_speaker_user_id: userId,
      active_speaker_name: me?.fullName || "You",
      active_speaker_role: me?.role || "staff",
      transmission_id: txId,
      floor_epoch: lock.floor_epoch || 1,
      is_emergency: activeIsEmergency,
      transport_mode: chosenTransport,
      broadcast_audience: activeBroadcastAudience || null,
      locked_at: new Date().toISOString(),
      lock_expires_at: lock.lock_expires_at || new Date(Date.now() + 45000).toISOString(),
    };

    try {
      localAudioMonitor = createAudioLevelMonitor(stream, {
        onLevel: (norm) => {
          localMicLevel = norm;
          emitState();
        },
      });
    } catch {
      localAudioMonitor = null;
    }

    playRadioTone(activeIsEmergency ? "emergency" : "start");
    triggerRadioHaptic(activeIsEmergency ? [35, 40, 35] : 25);

    // Broadcast floor start to listeners across school/channel (or parent broadcast topic)
    if (ch.channel_category === "parents_broadcast") {
      sendParentBroadcastSignal("radio:parent-floor-start", {
        channelId: ch.id,
        channelName: ch.display_name || ch.name || "Parents Broadcast",
        transmissionId: txId,
        isEmergency: activeIsEmergency,
        transportMode: chosenTransport,
      });
    } else if (ch.channel_category === "teacher_admins") {
      // Do NOT broadcast teacher_admins floor metadata onto the shared all-staff presence topic;
      // admins & head teachers receive floor state via RLS-filtered radio_channel_locks postgres_changes.
    } else {
      sendChannelSignal("radio:floor-start", {
        channelId: ch.id,
        transmissionId: txId,
        floorEpoch: lock.floor_epoch || 1,
        isEmergency: activeIsEmergency,
        transportMode: chosenTransport,
        broadcastAudience: activeBroadcastAudience || null,
        broadcastAudienceLabel: formatTeacherBroadcastAudienceLabel(activeBroadcastAudience) || "",
      });
      if (
        ch.channel_type === "broadcast" ||
        ch.channel_type === "private" ||
        ch.channel_type === "group" ||
        ch.channel_category === "teacher_all_staff" ||
        ch.channel_category === "teachers"
      ) {
        sendSchoolSignal("radio:floor-start", {
          channelId: ch.id,
          channelType: ch.channel_type,
          channelCategory: ch.channel_category || "",
          channelName: ch.display_name || ch.name,
          transmissionId: txId,
          isEmergency: activeIsEmergency,
          transportMode: chosenTransport,
          broadcastAudience: activeBroadcastAudience || null,
          broadcastAudienceLabel: formatTeacherBroadcastAudienceLabel(activeBroadcastAudience) || "",
        });
      }
    }

    // Step 3: Start actual audio transport
    anySenderPeerConnected = false;
    webrtcStartedWithOnlineListeners = onlineListeners.length > 0;
    discardWebrtcStandbyRecorder();

    if (chosenTransport === "webrtc") {
      // Live ephemeral WebRTC audio stream (NEVER recorded when WebRTC connects!).
      // Keep a purely in-memory standby capture that is immediately discarded the moment ANY
      // WebRTC peer connects, and ONLY relayed on release if ZERO peers connected (e.g., strict NAT
      // or a short walkie-talkie burst released before ICE completed).
      if (typeof mediaRecorderFactory === "function" || typeof MediaRecorder !== "undefined") {
        webrtcStandbyChunks = [];
        webrtcStandbyMime = pickSupportedRecorderMimeType();
        try {
          const standbyRec =
            typeof mediaRecorderFactory === "function"
              ? mediaRecorderFactory(stream, { mimeType: webrtcStandbyMime, audioBitsPerSecond: 24000 })
              : new MediaRecorder(stream, { mimeType: webrtcStandbyMime, audioBitsPerSecond: 24000 });
          webrtcStandbyRecorder = standbyRec;
          standbyRec.ondataavailable = (e) => {
            if (e?.data && e.data.size > 0) webrtcStandbyChunks.push(e.data);
          };
          standbyRec.start(250);
        } catch {
          discardWebrtcStandbyRecorder();
        }
      }

      for (const listenerId of onlineListeners) {
        sendOfferToListener(ch.id, listenerId, txId, stream).catch(() => {
          // Individual listener handshake error handled by ICE watchdog & standby burst relay
        });
      }
      if (onlineListeners.length > 0) {
        if (iceFallbackTimer) clearTimeout(iceFallbackTimer);
        iceFallbackTimer = setTimeout(() => {
          if (!transmitting || activeTransmissionId !== txId) return;
          const anyConnected =
            anySenderPeerConnected ||
            [...peers.values()].some((p) => p.channelId === ch.id && p.role === "sender" && p.connected);
          if (!anyConnected) {
            markChannelWebrtcFallback(ch.id);
            emitError(
              "Direct audio could not connect through the network firewall. Delivering automatically via Instant PTT Burst Relay ($0).",
              { code: "ICE_TIMEOUT_FALLBACK", channelId: ch.id }
            );
            emitState();
          }
        }, 5000);
      }
    } else {
      // $0 Instant PTT Burst Relay (School-Wide Broadcast, >15 listeners, or automatic NAT fallback)
      pttBurstChunks = [];
      pttBurstMime = pickSupportedRecorderMimeType();
      try {
        const rec =
          typeof mediaRecorderFactory === "function"
            ? mediaRecorderFactory(stream, { mimeType: pttBurstMime, audioBitsPerSecond: 24000 })
            : new MediaRecorder(stream, { mimeType: pttBurstMime, audioBitsPerSecond: 24000 });
        pttBurstRecorder = rec;
        rec.ondataavailable = (e) => {
          if (e?.data && e.data.size > 0) pttBurstChunks.push(e.data);
        };
        rec.start(250);
      } catch (err) {
        await stopTransmission({ abort: true });
        const msg = err?.message || "Could not start PTT Burst audio capture on this device.";
        emitError(msg, { code: "BURST_RECORDER_ERROR", channelId: ch.id });
        return { ok: false, error: msg };
      }
    }

    // Renew lease at 25s if still holding PTT; hard stop at 43s before 45s lease expiry
    if (leaseRenewTimer) clearInterval(leaseRenewTimer);
    leaseRenewTimer = setInterval(() => {
      if (!transmitting || activeTransmissionId !== txId) return;
      requestApi("/api/radio", {
        method: "POST",
        body: { action: "renew_floor", channelId: ch.id, transmissionId: txId },
      }).catch(() => {
        stopTransmission().catch(() => {});
      });
    }, 25000);

    if (leaseMaxTimer) clearTimeout(leaseMaxTimer);
    leaseMaxTimer = setTimeout(() => {
      if (transmitting && activeTransmissionId === txId) {
        stopTransmission().catch(() => {});
        emitError("Maximum single push-to-talk duration (43s) reached. Press again to continue.", {
          code: "MAX_LEASE_REACHED",
        });
      }
    }, 43000);

    emitState();
    return { ok: true, transmissionId: txId, transportMode: chosenTransport };
  }

  async function stopTransmission({ abort = false } = {}) {
    // Cancel any in-flight startTransmission() that hasn't finished acquiring floor/mic yet!
    if (txStartPending && !transmitting) {
      txStartSeq += 1;
      txStartPending = false;
      emitState();
      return;
    }
    if (!transmitting) return;
    txStartSeq += 1;
    txStartPending = false;
    const cid = transmittingChannelId;
    const txId = activeTransmissionId;
    const mode = activeTransportMode;
    const wasEmergency = activeIsEmergency;
    const txAudience = activeBroadcastAudience;
    const durationMs = Math.max(300, Date.now() - txStartedMs);
    const ch = getChannelById(cid);

    transmitting = false;
    transmittingChannelId = "";
    activeTransmissionId = "";
    activeIsEmergency = false;
    activeBroadcastAudience = "";

    if (leaseRenewTimer) {
      clearInterval(leaseRenewTimer);
      leaseRenewTimer = null;
    }
    if (leaseMaxTimer) {
      clearTimeout(leaseMaxTimer);
      leaseMaxTimer = null;
    }
    if (iceFallbackTimer) {
      clearTimeout(iceFallbackTimer);
      iceFallbackTimer = null;
    }

    // Finalize burst clip if we were in PTT Burst Relay mode OR if WebRTC failed to connect to any peer
    let burstBlob = null;
    let burstMimeUsed = pttBurstMime;
    const rec = pttBurstRecorder;
    pttBurstRecorder = null;
    const hadAnyConnectedPeer =
      anySenderPeerConnected ||
      [...peers.values()].some((p) => p.channelId === cid && p.role === "sender" && p.connected);
    const hadOnlineListeners = webrtcStartedWithOnlineListeners;
    anySenderPeerConnected = false;
    webrtcStartedWithOnlineListeners = false;

    if (rec && mode === "ptt_burst") {
      burstBlob = await new Promise((resolve) => {
        if (rec.state === "inactive") {
          resolve(
            pttBurstChunks.length
              ? new Blob(pttBurstChunks, { type: normalizeAudioMimeType(pttBurstMime) || "audio/webm" })
              : null
          );
          return;
        }
        rec.onstop = () => {
          const b = pttBurstChunks.length
            ? new Blob(pttBurstChunks, { type: normalizeAudioMimeType(pttBurstMime) || "audio/webm" })
            : null;
          resolve(b);
        };
        try {
          rec.stop();
        } catch {
          resolve(null);
        }
      });
    } else if (mode === "webrtc" && !abort && !hadAnyConnectedPeer && webrtcStandbyRecorder && durationMs >= 350) {
      const standbyRec = webrtcStandbyRecorder;
      const standbyMime = webrtcStandbyMime;
      webrtcStandbyRecorder = null;
      burstMimeUsed = standbyMime;
      burstBlob = await new Promise((resolve) => {
        if (standbyRec.state === "inactive") {
          resolve(
            webrtcStandbyChunks.length
              ? new Blob(webrtcStandbyChunks, { type: normalizeAudioMimeType(standbyMime) || "audio/webm" })
              : null
          );
          return;
        }
        standbyRec.onstop = () => {
          const b = webrtcStandbyChunks.length
            ? new Blob(webrtcStandbyChunks, { type: normalizeAudioMimeType(standbyMime) || "audio/webm" })
            : null;
          resolve(b);
        };
        try {
          standbyRec.stop();
        } catch {
          resolve(null);
        }
      });
      if (hadOnlineListeners && burstBlob && burstBlob.size > 0) {
        // Remember that WebRTC failed to connect on this channel so the next burst is instant
        markChannelWebrtcFallback(cid);
      }
    }
    pttBurstChunks = [];
    discardWebrtcStandbyRecorder();

    // ALWAYS stop microphone hardware tracks immediately on release!
    releaseLocalMicImmediately();
    closeAllPeersForChannel(cid, "sender");

    if (ch && ch.lock?.transmission_id === txId) {
      ch.lock = null;
    }

    playRadioTone("roger");
    triggerRadioHaptic(15);
    if (ch?.channel_category === "parents_broadcast") {
      sendParentBroadcastSignal("radio:parent-floor-end", { channelId: cid, transmissionId: txId });
    } else if (ch?.channel_category !== "teacher_admins") {
      sendChannelSignal("radio:floor-end", { channelId: cid, transmissionId: txId });
      sendSchoolSignal("radio:floor-end", { channelId: cid, transmissionId: txId });
    }

    // Release server-side atomic lock
    requestApi("/api/radio", {
      method: "POST",
      body: { action: "release_floor", channelId: cid, transmissionId: txId },
    }).catch(() => {});

    emitState();

    // Relay the PTT burst / broadcast clip after mic is cleanly released
    if (!abort && burstBlob && burstBlob.size > 0 && durationMs >= 350) {
      const kind = ch?.channel_type === "broadcast" ? "broadcast_clip" : "ptt_burst";
      try {
        await uploadRecordedAudioClip({
          channelId: cid,
          blob: burstBlob,
          mimeType: burstMimeUsed,
          durationMs,
          messageKind: kind,
          isEmergency: wasEmergency,
          broadcastAudience: txAudience,
        });
      } catch (err) {
        pendingFailedVoiceNote = {
          channelId: cid,
          blob: burstBlob,
          mimeType: burstMimeUsed,
          durationMs,
          messageKind: kind,
          isEmergency: wasEmergency,
          broadcastAudience: txAudience,
        };
        emitError(
          err?.message || "Voice transmission could not be delivered. Use Retry Send to try again.",
          { code: "UPLOAD_FAILED", canRetry: true, channelId: cid }
        );
        emitState();
      }
    }
  }

  // -------------------------------------------------------------------------
  // Explicit Recorded Voice Messages (Opt-In, Separate from Live PTT)
  // -------------------------------------------------------------------------
  async function startVoiceNoteRecording(channelId, { broadcastAudience = "" } = {}) {
    if (isParentReceiveOnly()) {
      emitError("Parents have receive-only access to school broadcasts and cannot record audio.", {
        code: "PARENT_RECEIVE_ONLY",
      });
      return false;
    }
    if (recordingVoiceNote || transmitting) {
      emitError("Finish your current transmission before recording a voice message.");
      return false;
    }
    const ch = getChannelById(channelId);
    if (!ch || !ch.can_transmit) {
      emitError("You do not have permission to send a voice message to this channel.");
      return false;
    }
    const audienceCheck = resolveTeacherAudienceForTransmit(ch, broadcastAudience);
    if (!audienceCheck.ok) {
      emitError(audienceCheck.error, { code: audienceCheck.code, channelId: ch.id });
      return false;
    }
    let stream;
    try {
      stream = await acquireMicrophoneTrack();
    } catch (err) {
      emitError(mapMicErrorMessage(err), { code: "MIC_ERROR" });
      return false;
    }

    voiceNoteChunks = [];
    voiceNoteMime = pickSupportedRecorderMimeType();
    voiceNoteStream = stream;
    voiceNoteChannelId = channelId;
    voiceNoteBroadcastAudience = audienceCheck.audience || "";
    voiceNoteStartedMs = Date.now();
    recordingVoiceNote = true;

    try {
      const rec =
        typeof mediaRecorderFactory === "function"
          ? mediaRecorderFactory(stream, { mimeType: voiceNoteMime, audioBitsPerSecond: 24000 })
          : new MediaRecorder(stream, { mimeType: voiceNoteMime, audioBitsPerSecond: 24000 });
      voiceNoteRecorder = rec;
      rec.ondataavailable = (e) => {
        if (e?.data && e.data.size > 0) voiceNoteChunks.push(e.data);
      };
      rec.start(250);
    } catch (err) {
      cancelVoiceNoteRecording();
      emitError(err?.message || "Voice message recording is not supported on this browser.");
      return false;
    }

    if (voiceNoteTimer) clearTimeout(voiceNoteTimer);
    voiceNoteTimer = setTimeout(() => {
      if (recordingVoiceNote) {
        stopAndSendVoiceNote().catch(() => {});
      }
    }, RADIO_MAX_VOICE_DURATION_MS - 1000);

    emitState();
    return true;
  }

  function cancelVoiceNoteRecording() {
    if (voiceNoteTimer) {
      clearTimeout(voiceNoteTimer);
      voiceNoteTimer = null;
    }
    try {
      if (voiceNoteRecorder && voiceNoteRecorder.state !== "inactive") {
        voiceNoteRecorder.stop();
      }
    } catch {}
    voiceNoteRecorder = null;
    if (voiceNoteStream) {
      for (const t of voiceNoteStream.getTracks()) t.stop();
      voiceNoteStream = null;
    }
    voiceNoteChunks = [];
    recordingVoiceNote = false;
    voiceNoteChannelId = "";
    voiceNoteBroadcastAudience = "";
    emitState();
  }

  async function stopAndSendVoiceNote({ isEmergency = false, broadcastAudience = "" } = {}) {
    if (!recordingVoiceNote) return null;
    if (voiceNoteTimer) {
      clearTimeout(voiceNoteTimer);
      voiceNoteTimer = null;
    }
    const cid = voiceNoteChannelId;
    const vnAudience = normalizeTeacherBroadcastAudience(broadcastAudience) || voiceNoteBroadcastAudience;
    const durationMs = Math.max(500, Date.now() - voiceNoteStartedMs);
    const rec = voiceNoteRecorder;
    const ch = getChannelById(cid);

    const blob = await new Promise((resolve) => {
      if (!rec || rec.state === "inactive") {
        resolve(
          voiceNoteChunks.length
            ? new Blob(voiceNoteChunks, { type: normalizeAudioMimeType(voiceNoteMime) || "audio/webm" })
            : null
        );
        return;
      }
      rec.onstop = () => {
        resolve(
          voiceNoteChunks.length
            ? new Blob(voiceNoteChunks, { type: normalizeAudioMimeType(voiceNoteMime) || "audio/webm" })
            : null
        );
      };
      try {
        rec.stop();
      } catch {
        resolve(null);
      }
    });

    // Always release microphone immediately
    if (voiceNoteStream) {
      for (const t of voiceNoteStream.getTracks()) t.stop();
      voiceNoteStream = null;
    }
    voiceNoteRecorder = null;
    voiceNoteChunks = [];
    recordingVoiceNote = false;
    voiceNoteChannelId = "";
    voiceNoteBroadcastAudience = "";
    emitState();

    if (!blob || blob.size === 0) {
      emitError("No audio was captured. Hold and speak closer to your microphone.");
      return null;
    }

    const messageKind = ch?.channel_type === "broadcast" ? "broadcast_clip" : "voice_note";
    try {
      const saved = await uploadRecordedAudioClip({
        channelId: cid,
        blob,
        mimeType: voiceNoteMime,
        durationMs,
        messageKind,
        isEmergency: Boolean(isEmergency),
        broadcastAudience: vnAudience,
      });
      pendingFailedVoiceNote = null;
      emitState();
      return saved;
    } catch (err) {
      pendingFailedVoiceNote = {
        channelId: cid,
        blob,
        mimeType: voiceNoteMime,
        durationMs,
        messageKind,
        isEmergency: Boolean(isEmergency),
        broadcastAudience: vnAudience,
      };
      emitError(err?.message || "Failed to send voice message. Tap Retry Send to try again.", {
        code: "UPLOAD_FAILED",
        canRetry: true,
      });
      emitState();
      return null;
    }
  }

  async function retryPendingVoiceNote() {
    if (!pendingFailedVoiceNote) return null;
    const pending = pendingFailedVoiceNote;
    try {
      const saved = await uploadRecordedAudioClip(pending);
      pendingFailedVoiceNote = null;
      emitState();
      return saved;
    } catch (err) {
      emitError(err?.message || "Retry failed. Check your internet connection.", { canRetry: true });
      return null;
    }
  }

  // -------------------------------------------------------------------------
  // Realtime Subscriptions (School Presence + Active Channel Signaling)
  // -------------------------------------------------------------------------
  function syncPresenceFromChannel() {
    if (!schoolChannel || typeof schoolChannel.presenceState !== "function") return;
    const state = schoolChannel.presenceState() || {};
    const seen = new Set();
    for (const [key, entries] of Object.entries(state)) {
      const latest = Array.isArray(entries) && entries.length ? entries[entries.length - 1] : null;
      if (!latest) continue;
      const uid = String(latest.userId || key);
      seen.add(uid);
      onlinePresenceByUser.set(uid, {
        userId: uid,
        fullName: latest.fullName || "Staff Member",
        role: latest.role || "staff",
        availability: latest.availability || "available",
        statusNote: latest.statusNote || "",
        activeChannelId: latest.activeChannelId || "",
        online: true,
      });
    }
    for (const uid of [...onlinePresenceByUser.keys()]) {
      if (!seen.has(uid)) {
        onlinePresenceByUser.delete(uid);
      }
    }
    emitState();
  }

  function trackMyPresence() {
    if (!schoolChannel || !running || !me || isParentReceiveOnly()) return;
    Promise.resolve(
      schoolChannel.track({
        userId,
        fullName: me.fullName,
        role: me.role,
        availability: me.availability || "available",
        statusNote: me.statusNote || "",
        activeChannelId,
      })
    ).catch(() => {});
  }

  function scheduleBootstrapRefresh() {
    if (!running) return;
    if (bootstrapRefreshTimer) return;
    bootstrapRefreshTimer = setTimeout(() => {
      bootstrapRefreshTimer = null;
      if (running) {
        refreshBootstrap().catch(() => {});
      }
    }, 300);
  }

  function unsubscribeChannelSignaling() {
    if (activeSignalChannel && db) {
      try {
        db.removeChannel(activeSignalChannel);
      } catch {}
    }
    activeSignalChannel = null;
    activeSignalChannelId = "";
  }

  function subscribeChannelSignaling(channelId, { usePrivate = realtimeUsePrivate, force = false } = {}) {
    if (!db || !running || !channelId) return;
    const chMeta = getChannelById(channelId);
    // Teachers transmitting to Administrators Only use PTT Burst Relay and must never subscribe to receive admin-only realtime signaling
    if (chMeta?.channel_category === "teacher_admins" && me?.role === "teacher") {
      unsubscribeChannelSignaling();
      return;
    }
    if (!force && activeSignalChannel && activeSignalChannelId === channelId) return;
    unsubscribeChannelSignaling();
    activeSignalChannelId = channelId;

    const topic = `radio-channel:${schoolId}:${channelId}`;
    const ch = db.channel(topic, {
      config: {
        private: usePrivate,
        broadcast: { self: false },
        presence: { key: userId },
      },
    });

    ch.on("broadcast", { event: "radio:webrtc-offer" }, ({ payload }) => {
      handleIncomingOffer(payload).catch(() => {});
    })
      .on("broadcast", { event: "radio:webrtc-answer" }, ({ payload }) => {
        handleIncomingAnswer(payload).catch(() => {});
      })
      .on("broadcast", { event: "radio:webrtc-ice" }, ({ payload }) => {
        handleIncomingIce(payload).catch(() => {});
      })
      .on("broadcast", { event: "radio:floor-start" }, ({ payload }) => {
        if (!payload || payload.fromUserId === userId) return;
        const target = getChannelById(payload.channelId);
        if (target) {
          target.lock = {
            active_speaker_user_id: payload.fromUserId,
            active_speaker_name: payload.fromName || "Staff Member",
            transmission_id: payload.transmissionId,
            floor_epoch: payload.floorEpoch || 1,
            is_emergency: Boolean(payload.isEmergency),
            transport_mode: payload.transportMode || "webrtc",
            lock_expires_at: new Date(Date.now() + 45000).toISOString(),
          };
          emitState();
        }
      })
      .on("broadcast", { event: "radio:floor-end" }, ({ payload }) => {
        if (!payload) return;
        const target = getChannelById(payload.channelId);
        if (target && (!payload.transmissionId || target.lock?.transmission_id === payload.transmissionId)) {
          target.lock = null;
        }
        if (receivingFrom?.transmissionId === payload.transmissionId) {
          receivingFrom = null;
          playRadioTone("roger");
        }
        closeAllPeersForChannel(payload.channelId, "receiver");
        emitState();
      });

    ch.subscribe((status) => {
      if (!running) return;
      if ((status === "CHANNEL_ERROR" || status === "TIMED_OUT") && usePrivate) {
        // Fallback smoothly if Realtime Authorization private channels aren't enabled on the Supabase project yet
        realtimeUsePrivate = false;
        subscribeChannelSignaling(channelId, { usePrivate: false, force: true });
      }
    });
    activeSignalChannel = ch;
  }

  function unsubscribeParentBroadcastChannel() {
    if (parentBroadcastChannel && db) {
      try {
        db.removeChannel(parentBroadcastChannel);
      } catch {}
    }
    parentBroadcastChannel = null;
  }

  // Dedicated topic for Admin-to-Parent Broadcast (`radio-parents:<schoolId>:broadcast`).
  // - Admin subscribes so it can publish live start/end/clip-ready alerts to same-school parents.
  // - Parents subscribe receive-only (never joining staff presence or staff channel topics).
  function connectParentBroadcastRealtime({ usePrivate = realtimeUsePrivate } = {}) {
    if (!db || !running || !schoolId) return;
    unsubscribeParentBroadcastChannel();

    const topic = `radio-parents:${schoolId}:broadcast`;
    const ch = db.channel(topic, {
      config: {
        private: usePrivate,
        broadcast: { self: false },
      },
    });

    if (isParentReceiveOnly()) {
      connectionState = reconnectAttempts > 0 ? "reconnecting" : "connecting";
      emitState();

      ch.on("broadcast", { event: "radio:parent-floor-start" }, ({ payload }) => {
        if (!payload || payload.schoolId !== schoolId) return;
        const target = getChannelById(payload.channelId) || channels[0];
        if (target) {
          target.lock = {
            active_speaker_user_id: payload.fromUserId,
            active_speaker_name: payload.fromName || "School Administrator",
            active_speaker_role: payload.fromRole || "admin",
            transmission_id: payload.transmissionId,
            is_emergency: Boolean(payload.isEmergency),
            transport_mode: "ptt_burst",
            lock_expires_at: new Date(Date.now() + 45000).toISOString(),
          };
        }
        if (typeof onIncomingBroadcast === "function") {
          onIncomingBroadcast({
            channelId: payload.channelId || target?.id || "",
            channelType: "broadcast",
            channelCategory: "parents_broadcast",
            channelName: payload.channelName || target?.display_name || "Parents Broadcast",
            speakerName: payload.fromName || "School Administrator",
            speakerRole: payload.fromRole || "admin",
            schoolName: payload.schoolName || schoolInfo?.name || target?.school_name || "Your School",
            isEmergency: Boolean(payload.isEmergency),
            overrideDnd: Boolean(payload.isEmergency),
            transmissionId: payload.transmissionId,
          });
        }
        emitState();
      })
        .on("broadcast", { event: "radio:parent-floor-end" }, ({ payload }) => {
          if (!payload) return;
          const target = getChannelById(payload.channelId) || channels[0];
          if (target && (!payload.transmissionId || target.lock?.transmission_id === payload.transmissionId)) {
            target.lock = null;
          }
          emitState();
        })
        .on("broadcast", { event: "radio:parent-clip-ready" }, ({ payload }) => {
          if (!payload || payload.schoolId !== schoolId) return;
          const target = getChannelById(payload.channelId) || channels[0];
          const cid = payload.channelId || target?.id || "";
          if (cid) {
            loadMessages(cid).catch(() => {});
          }
          if (typeof onVoiceMessageReceived === "function") {
            onVoiceMessageReceived({
              ...payload,
              schoolName: payload.schoolName || schoolInfo?.name || target?.school_name || "Your School",
            });
          }
          if (typeof onIncomingBroadcast === "function") {
            onIncomingBroadcast({
              channelId: cid,
              channelType: "broadcast",
              channelCategory: "parents_broadcast",
              channelName: payload.channelName || target?.display_name || "Parents Broadcast",
              speakerName: payload.senderName || payload.fromName || "School Administrator",
              speakerRole: payload.senderRole || payload.fromRole || "admin",
              schoolName: payload.schoolName || schoolInfo?.name || target?.school_name || "Your School",
              isEmergency: Boolean(payload.isEmergency),
              overrideDnd: Boolean(payload.isEmergency),
              messageId: payload.messageId,
            });
          }
          if (payload.messageId) {
            playSignedVoiceMessage(payload.messageId, {
              auto: true,
              isEmergency: Boolean(payload.isEmergency),
              meta: {
                channelId: cid,
                channelName: payload.channelName || target?.display_name || "Parents Broadcast",
                fromName: payload.senderName || payload.fromName || "School Administrator",
              },
            }).catch(() => {});
          }
        })
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "radio_channel_locks",
            filter: `school_id=eq.${schoolId}`,
          },
          (evt) => {
            const row = evt?.new;
            if (!row?.channel_id) return;
            const target = getChannelById(row.channel_id);
            if (target) {
              target.lock = isFloorLockActive(row) ? row : null;
              emitState();
            }
          }
        )
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "radio_voice_messages",
            filter: `school_id=eq.${schoolId}`,
          },
          (evt) => {
            const vm = evt?.new;
            if (!vm?.channel_id) return;
            const target = getChannelById(vm.channel_id);
            if (!target) return;
            const list = messagesByChannel.get(vm.channel_id) || [];
            if (!list.some((x) => x.id === vm.id)) {
              messagesByChannel.set(vm.channel_id, [
                {
                  ...vm,
                  school_name: vm.school_name || schoolInfo?.name || target.school_name || "Your School",
                  listened: false,
                },
                ...list,
              ]);
              emitState();
            }
            if (vm.id && (vm.message_kind === "broadcast_clip" || vm.message_kind === "ptt_burst")) {
              playSignedVoiceMessage(vm.id, {
                auto: true,
                isEmergency: Boolean(vm.is_emergency),
                meta: {
                  channelId: vm.channel_id,
                  channelName: target.display_name || "Parents Broadcast",
                  fromName: vm.sender_name || "School Administrator",
                },
              }).catch(() => {});
            }
          }
        );
    }

    ch.subscribe((status) => {
      if (!running) return;
      if (status === "SUBSCRIBED") {
        if (isParentReceiveOnly()) {
          reconnectAttempts = 0;
          connectionState = "connected";
          emitState();
        }
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        if (usePrivate) {
          realtimeUsePrivate = false;
          connectParentBroadcastRealtime({ usePrivate: false });
          return;
        }
        if (isParentReceiveOnly()) {
          connectionState = "reconnecting";
          emitState();
          const delay = computeRadioReconnectDelayMs(reconnectAttempts);
          reconnectAttempts += 1;
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = setTimeout(() => {
            if (running) {
              getFreshAccessToken()
                .then(() => refreshBootstrap())
                .catch(() => {})
                .finally(() => {
                  if (running) connectParentBroadcastRealtime({ usePrivate: false });
                });
            }
          }, delay);
        }
      }
    });

    parentBroadcastChannel = ch;
  }

  function connectSchoolRealtime({ usePrivate = realtimeUsePrivate } = {}) {
    if (!db || !running || !schoolId) return;
    // Parents strictly use the receive-only radio-parents topic and NEVER join staff presence!
    if (isParentReceiveOnly()) {
      connectParentBroadcastRealtime({ usePrivate });
      return;
    }
    // School administrators also connect the parent broadcast topic for live parent fan-out
    if (me?.permissions?.canBroadcastParents) {
      connectParentBroadcastRealtime({ usePrivate });
    }
    if (schoolChannel) {
      try {
        db.removeChannel(schoolChannel);
      } catch {}
      schoolChannel = null;
    }

    connectionState = reconnectAttempts > 0 ? "reconnecting" : "connecting";
    emitState();

    const topic = `radio-school:${schoolId}:presence`;
    const ch = db.channel(topic, {
      config: {
        private: usePrivate,
        broadcast: { self: false },
        presence: { key: userId },
      },
    });

    ch.on("presence", { event: "sync" }, syncPresenceFromChannel)
      .on("presence", { event: "join" }, syncPresenceFromChannel)
      .on("presence", { event: "leave" }, syncPresenceFromChannel)
      .on("broadcast", { event: "radio:webrtc-offer" }, ({ payload }) => {
        handleIncomingOffer(payload).catch(() => {});
      })
      .on("broadcast", { event: "radio:webrtc-answer" }, ({ payload }) => {
        handleIncomingAnswer(payload).catch(() => {});
      })
      .on("broadcast", { event: "radio:webrtc-ice" }, ({ payload }) => {
        handleIncomingIce(payload).catch(() => {});
      })
      .on("broadcast", { event: "radio:floor-end" }, ({ payload }) => {
        if (!payload) return;
        const target = getChannelById(payload.channelId);
        if (target && (!payload.transmissionId || target.lock?.transmission_id === payload.transmissionId)) {
          target.lock = null;
        }
        if (receivingFrom?.transmissionId === payload.transmissionId) {
          receivingFrom = null;
          playRadioTone("roger");
        }
        closeAllPeersForChannel(payload.channelId, "receiver");
        emitState();
      })
      .on("broadcast", { event: "radio:floor-start" }, ({ payload }) => {
        if (!payload || payload.fromUserId === userId) return;
        (async () => {
          const target = await ensureChannelKnown(payload.channelId);
          // Ignore events for channels this user is not authorized to access (or teacher_admins for non-leadership)
          if (!target) return;
          if (target.channel_category === "teacher_admins" && me?.role === "teacher") return;
          const audienceCode =
            payload.broadcastAudience || getTeacherAudienceForChannelCategory(target.channel_category) || null;
          const audienceLabel =
            payload.broadcastAudienceLabel || formatTeacherBroadcastAudienceLabel(audienceCode) || "";
          target.lock = {
            active_speaker_user_id: payload.fromUserId,
            active_speaker_name: payload.fromName || "Staff Member",
            transmission_id: payload.transmissionId,
            is_emergency: Boolean(payload.isEmergency),
            transport_mode: payload.transportMode || "webrtc",
            broadcast_audience: audienceCode,
            lock_expires_at: new Date(Date.now() + 45000).toISOString(),
          };
          const delivery = shouldDeliverRadioAudioAlert({
            channelType: payload.channelType || target.channel_type || "group",
            isEmergency: Boolean(payload.isEmergency),
            recipientAvailability: me?.availability || "available",
            channelMuted: Boolean(target.muted),
          });
          const shouldNotify =
            payload.channelType === "broadcast" ||
            payload.channelType === "private" ||
            payload.channelType === "group" ||
            isTeacherAudienceCategory(target.channel_category);
          if (delivery.deliver && shouldNotify) {
            if (
              typeof onIncomingBroadcast === "function" &&
              (!payload.transmissionId || !notifiedIncomingTxIds.has(payload.transmissionId))
            ) {
              if (payload.transmissionId) rememberBounded(notifiedIncomingTxIds, payload.transmissionId);
              onIncomingBroadcast({
                channelId: payload.channelId,
                channelType: payload.channelType || target.channel_type,
                channelCategory: target.channel_category || "",
                channelName: payload.channelName || target.display_name || "SchoolFlow Radio",
                speakerName: payload.fromName || "School Leadership",
                broadcastAudience: audienceCode,
                broadcastAudienceLabel: audienceLabel,
                isEmergency: Boolean(payload.isEmergency),
                overrideDnd: delivery.overrideDnd,
                transmissionId: payload.transmissionId,
              });
            }
          }
          emitState();
        })().catch(() => {});
      })
      .on("broadcast", { event: "radio:clip-ready" }, ({ payload }) => {
        if (!payload || payload.fromUserId === userId) return;
        (async () => {
          const target = await ensureChannelKnown(payload.channelId);
          if (!target) return;
          if (target.channel_category === "teacher_admins" && me?.role === "teacher") return;
          const audienceCode =
            payload.broadcastAudience || getTeacherAudienceForChannelCategory(target.channel_category) || null;
          const audienceLabel =
            payload.broadcastAudienceLabel || formatTeacherBroadcastAudienceLabel(audienceCode) || "";
          const delivery = shouldDeliverRadioAudioAlert({
            channelType: target.channel_type || (payload.messageKind === "broadcast_clip" ? "broadcast" : "group"),
            isEmergency: Boolean(payload.isEmergency),
            recipientAvailability: me?.availability || "available",
            channelMuted: Boolean(target.muted),
          });
          loadMessages(payload.channelId).catch(() => {});
          if (delivery.deliver) {
            if (typeof onVoiceMessageReceived === "function") {
              onVoiceMessageReceived({
                ...payload,
                channelCategory: target.channel_category || "",
                channelName: payload.channelName || target.display_name || "",
                broadcastAudience: audienceCode,
                broadcastAudienceLabel: audienceLabel,
              });
            }
            if (isTeacherAudienceCategory(target.channel_category) && typeof onIncomingBroadcast === "function") {
              onIncomingBroadcast({
                channelId: target.id,
                channelType: target.channel_type,
                channelCategory: target.channel_category,
                channelName: payload.channelName || target.display_name || "Teacher Broadcast",
                speakerName: payload.senderName || payload.fromName || "Teacher",
                broadcastAudience: audienceCode,
                broadcastAudienceLabel: audienceLabel,
                isEmergency: false,
                overrideDnd: false,
                messageId: payload.messageId,
              });
            }
            if (payload.messageKind === "broadcast_clip" || payload.messageKind === "ptt_burst") {
              playSignedVoiceMessage(payload.messageId, {
                auto: true,
                isEmergency: Boolean(payload.isEmergency),
                meta: {
                  channelId: target.id,
                  channelName: payload.channelName || target.display_name || "SchoolFlow Radio",
                  fromName: payload.senderName || payload.fromName || "Staff Member",
                },
              }).catch(() => {});
            }
          }
        })().catch(() => {});
      })
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "radio_channel_locks",
          filter: `school_id=eq.${schoolId}`,
        },
        (evt) => {
          const row = evt?.new;
          if (!row?.channel_id) return;
          const target = getChannelById(row.channel_id);
          if (target) {
            if (target.channel_category === "teacher_admins" && me?.role === "teacher" && row.active_speaker_user_id !== userId) {
              return;
            }
            target.lock = isFloorLockActive(row) ? row : null;
            if (
              target.channel_category === "teacher_admins" &&
              isFloorLockActive(row) &&
              row.active_speaker_user_id !== userId &&
              (me?.role === "admin" || me?.role === "head_teacher") &&
              typeof onIncomingBroadcast === "function"
            ) {
              const delivery = shouldDeliverRadioAudioAlert({
                channelType: target.channel_type,
                isEmergency: false,
                recipientAvailability: me?.availability || "available",
                channelMuted: Boolean(target.muted),
              });
              if (delivery.deliver) {
                onIncomingBroadcast({
                  channelId: target.id,
                  channelType: target.channel_type,
                  channelCategory: target.channel_category,
                  channelName: target.display_name || "Teacher Broadcast: Administrators Only",
                  speakerName: row.active_speaker_name || "Teacher",
                  broadcastAudience: "admins_only",
                  broadcastAudienceLabel: formatTeacherBroadcastAudienceLabel("admins_only"),
                  isEmergency: false,
                  overrideDnd: false,
                  transmissionId: row.transmission_id,
                });
              }
            }
            emitState();
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "staff_radio_presence",
          filter: `school_id=eq.${schoolId}`,
        },
        (evt) => {
          const row = evt?.new;
          if (!row?.user_id) return;
          const person = staff.find((s) => s.user_id === row.user_id);
          if (person) {
            person.availability = row.availability;
            person.status_note = row.status_note || "";
            person.last_seen_at = row.last_seen_at;
            emitState();
          }
        }
      )
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "radio_voice_messages",
          filter: `school_id=eq.${schoolId}`,
        },
        (evt) => {
          const vm = evt?.new;
          if (!vm?.channel_id) return;
          (async () => {
            const target = await ensureChannelKnown(vm.channel_id);
            if (!target) return;
            // Teachers must never see or auto-play another teacher's Administrators Only message
            if (target.channel_category === "teacher_admins" && me?.role === "teacher" && vm.sender_user_id !== userId) {
              return;
            }
            const audienceCode =
              vm.broadcast_audience || getTeacherAudienceForChannelCategory(target.channel_category) || null;
            const audienceLabel = formatTeacherBroadcastAudienceLabel(audienceCode) || "";
            const enrichedVm = {
              ...vm,
              broadcast_audience: audienceCode,
              broadcast_audience_label: audienceLabel,
              listened: vm.sender_user_id === userId,
            };
            const list = messagesByChannel.get(vm.channel_id) || [];
            if (!list.some((x) => x.id === vm.id)) {
              messagesByChannel.set(vm.channel_id, [enrichedVm, ...list]);
              emitState();
            }
            if (vm.sender_user_id !== userId) {
              const delivery = shouldDeliverRadioAudioAlert({
                channelType: target.channel_type,
                isEmergency: Boolean(vm.is_emergency),
                recipientAvailability: me?.availability || "available",
                channelMuted: Boolean(target.muted),
              });
              if (delivery.deliver) {
                if (
                  target.channel_category === "teacher_admins" &&
                  (me?.role === "admin" || me?.role === "head_teacher") &&
                  typeof onIncomingBroadcast === "function"
                ) {
                  onIncomingBroadcast({
                    channelId: target.id,
                    channelType: target.channel_type,
                    channelCategory: target.channel_category,
                    channelName: target.display_name || "Teacher Broadcast: Administrators Only",
                    speakerName: vm.sender_name || "Teacher",
                    broadcastAudience: "admins_only",
                    broadcastAudienceLabel: audienceLabel || "Administrators Only",
                    isEmergency: false,
                    overrideDnd: false,
                    messageId: vm.id,
                  });
                }
                if (vm.message_kind === "ptt_burst" || vm.message_kind === "broadcast_clip") {
                  playSignedVoiceMessage(vm.id, {
                    auto: true,
                    isEmergency: Boolean(vm.is_emergency),
                    meta: {
                      channelId: target.id,
                      channelName: target.display_name || "SchoolFlow Radio",
                      fromName: vm.sender_name || "Staff Member",
                    },
                  }).catch(() => {});
                }
              }
            }
          })().catch(() => {});
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "radio_channel_members",
          filter: `school_id=eq.${schoolId}`,
        },
        () => {
          // Immediately refresh channel list & transmit permissions when memberships change
          scheduleBootstrapRefresh();
        }
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "radio_channels",
          filter: `school_id=eq.${schoolId}`,
        },
        () => {
          scheduleBootstrapRefresh();
        }
      );

    ch.subscribe((status) => {
      if (!running) return;
      if (status === "SUBSCRIBED") {
        reconnectAttempts = 0;
        connectionState = "connected";
        trackMyPresence();
        if (activeChannelId) {
          subscribeChannelSignaling(activeChannelId, { usePrivate, force: true });
        }
        emitState();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        if (usePrivate) {
          realtimeUsePrivate = false;
          connectSchoolRealtime({ usePrivate: false });
          return;
        }
        connectionState = "reconnecting";
        emitState();
        const delay = computeRadioReconnectDelayMs(reconnectAttempts);
        reconnectAttempts += 1;
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = setTimeout(() => {
          if (running) {
            getFreshAccessToken()
              .then(() => refreshBootstrap())
              .catch(() => {})
              .finally(() => {
                if (running) {
                  connectSchoolRealtime({ usePrivate: false });
                }
              });
          }
        }, delay);
      }
    });

    schoolChannel = ch;
  }

  // -------------------------------------------------------------------------
  // Lifecycle & Data Actions
  // -------------------------------------------------------------------------
  async function refreshBootstrap() {
    const data = await requestApi("/api/radio?view=bootstrap");
    storageMode = data.storage || "supabase";
    if (data.school && typeof data.school === "object") {
      schoolInfo = {
        id: data.school.id || schoolId,
        name: data.school.name || schoolInfo.name || "",
      };
    }
    me = data.me || me;
    settings = data.settings || settings;
    staff = Array.isArray(data.staff) ? data.staff : [];
    channels = Array.isArray(data.channels) ? data.channels : [];
    teacherBroadcastAudiences = Array.isArray(data.teacherBroadcastAudiences)
      ? data.teacherBroadcastAudiences
      : [];
    if (me?.role !== "teacher") {
      selectedTeacherAudience = "";
    }

    // Default select Parents Broadcast (for parents), School-Wide Broadcast, or first channel
    if (!activeChannelId || !channels.some((c) => c.id === activeChannelId)) {
      const bc = isParentReceiveOnly()
        ? channels.find((c) => c.channel_category === "parents_broadcast")
        : channels.find((c) => c.channel_type === "broadcast" && c.channel_category !== "parents_broadcast") ||
          channels.find((c) => c.channel_type === "broadcast");
      activeChannelId = bc?.id || channels[0]?.id || "";
    }
    if (!isParentReceiveOnly() && activeChannelId && activeSignalChannelId !== activeChannelId && running) {
      subscribeChannelSignaling(activeChannelId);
    }
    emitState();
    return data;
  }

  async function loadMessages(channelId) {
    if (!channelId) return [];
    const data = await requestApi(`/api/radio?view=messages&channelId=${encodeURIComponent(channelId)}`);
    const list = Array.isArray(data.messages) ? data.messages : [];
    messagesByChannel.set(channelId, list);
    emitState();
    return list;
  }

  async function selectChannel(channelId) {
    if (!channelId) return;
    const prevChannelId = activeChannelId;
    if (transmitting || txStartPending) {
      await stopTransmission({ abort: true });
    }
    if (prevChannelId && prevChannelId !== channelId) {
      closeAllPeersForChannel(prevChannelId);
      if (receivingFrom && receivingFrom.channelId === prevChannelId) {
        receivingFrom = null;
      }
    }
    clearChannelWebrtcFallback(channelId);
    activeChannelId = channelId;
    subscribeChannelSignaling(channelId, { force: true });
    trackMyPresence();
    emitState();
    await loadMessages(channelId).catch(() => {});
  }

  async function leaveChannel() {
    const prevChannelId = activeChannelId;
    if (transmitting || txStartPending) {
      await stopTransmission({ abort: true });
    }
    if (prevChannelId) {
      closeAllPeersForChannel(prevChannelId);
      if (receivingFrom && receivingFrom.channelId === prevChannelId) {
        receivingFrom = null;
      }
      clearChannelWebrtcFallback(prevChannelId);
    }
    activeChannelId = "";
    unsubscribeChannelSignaling();
    trackMyPresence();
    emitState();
  }

  async function selectTeacherBroadcastAudience(audience) {
    if (isParentReceiveOnly()) {
      const msg = "Parents have receive-only access to school broadcasts.";
      emitError(msg, { code: "PARENT_RECEIVE_ONLY", statusCode: 403 });
      return { ok: false, error: msg, code: "PARENT_RECEIVE_ONLY" };
    }
    if (isParentTargetingAudience(audience)) {
      const msg =
        "Teachers cannot transmit to parents or guardians. Only school administrators can use the Parents Broadcast channel.";
      emitError(msg, { code: "PARENT_BROADCAST_ADMIN_ONLY", statusCode: 403 });
      return { ok: false, error: msg, code: "PARENT_BROADCAST_ADMIN_ONLY" };
    }
    const normalized = normalizeTeacherBroadcastAudience(audience);
    if (!normalized) {
      const msg = "Select a valid staff broadcast audience: All Staff, Administrators Only, or Teachers Only.";
      emitError(msg, { code: "INVALID_TEACHER_AUDIENCE", statusCode: 400 });
      return { ok: false, error: msg, code: "INVALID_TEACHER_AUDIENCE" };
    }
    if (transmitting || txStartPending) {
      await stopTransmission({ abort: true });
    }
    const resp = await requestApi("/api/radio", {
      method: "POST",
      body: { action: "select_teacher_audience", audience: normalized },
    });
    selectedTeacherAudience = resp.audience || normalized;
    await refreshBootstrap();
    if (resp.channelId) {
      await selectChannel(resp.channelId);
    }
    emitState();
    return { ok: true, ...resp };
  }

  async function openPrivateChannel(targetUserId) {
    const resp = await requestApi("/api/radio", {
      method: "POST",
      body: { action: "open_private", targetUserId },
    });
    await refreshBootstrap();
    if (resp.channelId) {
      await selectChannel(resp.channelId);
    }
    return resp;
  }

  async function createGroupChannel({ name, description = "", channelCategory = "colleague", memberUserIds = [] }) {
    const resp = await requestApi("/api/radio", {
      method: "POST",
      body: { action: "create_group", name, description, channelCategory, memberUserIds },
    });
    await refreshBootstrap();
    if (resp.channel?.id) {
      await selectChannel(resp.channel.id);
    }
    return resp;
  }

  async function updateGroupMembers(channelId, { addUserIds = [], removeUserIds = [] }) {
    const resp = await requestApi("/api/radio", {
      method: "POST",
      body: { action: "update_group_members", channelId, addUserIds, removeUserIds },
    });
    await refreshBootstrap();
    return resp;
  }

  async function setAvailability(availability, statusNote = "") {
    const resp = await requestApi("/api/radio", {
      method: "POST",
      body: {
        action: "set_presence",
        availability,
        statusNote,
        activeChannelId: activeChannelId || null,
      },
    });
    if (me) {
      me = { ...me, availability, statusNote };
    }
    const mine = staff.find((s) => s.user_id === userId);
    if (mine) {
      mine.availability = availability;
      mine.status_note = statusNote;
    }
    trackMyPresence();
    emitState();
    return resp;
  }

  async function toggleChannelMute(channelId, muted) {
    await requestApi("/api/radio", {
      method: "POST",
      body: { action: "toggle_channel_mute", channelId, muted: Boolean(muted) },
    });
    const ch = getChannelById(channelId);
    if (ch) ch.muted = Boolean(muted);
    emitState();
  }

  async function updateRetentionDays(voiceRetentionDays) {
    const resp = await requestApi("/api/radio", {
      method: "POST",
      body: { action: "update_settings", voiceRetentionDays: Number(voiceRetentionDays) },
    });
    if (resp.settings) settings = resp.settings;
    emitState();
    return resp;
  }

  async function deleteVoiceMessage(messageId, channelId) {
    await requestApi("/api/radio", {
      method: "POST",
      body: { action: "delete_voice_message", messageId },
    });
    if (channelId && messagesByChannel.has(channelId)) {
      messagesByChannel.set(
        channelId,
        messagesByChannel.get(channelId).filter((m) => m.id !== messageId)
      );
      emitState();
    }
  }

  // Browser safety listeners: release microphone immediately on window blur, hidden tab, or offline
  function handleVisibilityChange() {
    if (typeof document !== "undefined" && document.hidden && transmitting) {
      stopTransmission().catch(() => {});
    }
  }
  function handleWindowBlur() {
    if (transmitting) {
      stopTransmission().catch(() => {});
    }
  }
  function handleOffline() {
    connectionState = "offline";
    if (transmitting) {
      stopTransmission({ abort: true }).catch(() => {});
      emitError("Internet connection dropped during transmission. Microphone released.", { code: "OFFLINE" });
    }
    emitState();
  }
  function handleOnline() {
    if (!running) return;
    connectionState = "reconnecting";
    // Clear stale per-channel ICE fallbacks after network recovery so WebRTC can reconnect freshly
    iceFallbackUntilByChannel.clear();
    emitState();
    return getFreshAccessToken()
      .then(() => refreshBootstrap())
      .then(() => {
        if (!running) return;
        connectSchoolRealtime({ usePrivate: realtimeUsePrivate });
        if (activeChannelId) {
          subscribeChannelSignaling(activeChannelId, { usePrivate: realtimeUsePrivate, force: true });
        }
      })
      .catch((err) => {
        if (err?.statusCode === 401 || err?.code === "SESSION_EXPIRED") {
          connectionState = "disconnected";
          emitError(err.message, { code: "SESSION_EXPIRED", statusCode: 401 });
          emitState();
        }
      });
  }

  async function start() {
    schoolId = typeof getSchoolId === "function" ? String(getSchoolId() || "") : "";
    userId = typeof getUserId === "function" ? String(getUserId() || "") : "";
    if (!schoolId || !userId) return;
    if (running) return;
    running = true;

    if (typeof window !== "undefined") {
      window.addEventListener("blur", handleWindowBlur);
      window.addEventListener("offline", handleOffline);
      window.addEventListener("online", handleOnline);
      window.addEventListener("pointerdown", primeAudioOnUserGesture, { passive: true });
      window.addEventListener("keydown", primeAudioOnUserGesture, { passive: true });
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }
    if (db?.auth && typeof db.auth.onAuthStateChange === "function") {
      try {
        const { data } = db.auth.onAuthStateChange((event, session) => {
          if (!running) return;
          if (event === "SIGNED_OUT") {
            stop();
            return;
          }
          if ((event === "TOKEN_REFRESHED" || event === "SIGNED_IN") && session?.access_token) {
            syncRealtimeAuth(session.access_token);
            scheduleBootstrapRefresh();
          }
        });
        authSubscription = data?.subscription || null;
      } catch {
        authSubscription = null;
      }
    }

    try {
      const initialToken = await getFreshAccessToken();
      syncRealtimeAuth(initialToken);
      const [ice] = await Promise.all([
        requestApi("/api/radio?view=ice_servers").catch(() => null),
        refreshBootstrap(),
      ]);
      if (ice?.iceServers?.length) {
        iceServers = ice.iceServers;
        turnEnabled = Boolean(ice.turnEnabled);
      }
      connectSchoolRealtime({ usePrivate: realtimeUsePrivate });
      if (activeChannelId) {
        loadMessages(activeChannelId).catch(() => {});
      }
    } catch (err) {
      connectionState = "disconnected";
      emitError(err?.message || "Could not connect to SchoolFlow Radio.", {
        code: err?.code || (err?.statusCode === 401 ? "SESSION_EXPIRED" : ""),
        statusCode: err?.statusCode,
      });
      emitState();
    }

    // Light safety poll (20s) to keep locks & voice messages fresh even if Realtime drops briefly
    if (pollFallbackTimer) clearInterval(pollFallbackTimer);
    pollFallbackTimer = setInterval(() => {
      if (!running || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
      refreshBootstrap().catch(() => {});
    }, 20000);
  }

  function stop() {
    running = false;
    txStartSeq += 1;
    txStartPending = false;
    stopTransmission({ abort: true }).catch(() => {});
    discardWebrtcStandbyRecorder();
    cancelVoiceNoteRecording();
    closeAllPeers();
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (pollFallbackTimer) {
      clearInterval(pollFallbackTimer);
      pollFallbackTimer = null;
    }
    if (bootstrapRefreshTimer) {
      clearTimeout(bootstrapRefreshTimer);
      bootstrapRefreshTimer = null;
    }
    if (authSubscription && typeof authSubscription.unsubscribe === "function") {
      try {
        authSubscription.unsubscribe();
      } catch {}
    }
    authSubscription = null;
    if (schoolChannel && db) {
      try {
        db.removeChannel(schoolChannel);
      } catch {}
    }
    unsubscribeParentBroadcastChannel();
    unsubscribeChannelSignaling();
    schoolChannel = null;
    onlinePresenceByUser.clear();
    messagesByChannel.clear();
    iceFallbackUntilByChannel.clear();
    handledOfferTxIds.clear();
    autoPlayedMessageIds.clear();
    notifiedIncomingTxIds.clear();
    pendingAutoplayStream = null;
    pendingAutoplayMeta = null;
    if (sharedAudioCtx) {
      try {
        sharedAudioCtx.close?.().catch?.(() => {});
      } catch {}
      sharedAudioCtx = null;
    }
    channels = [];
    teacherBroadcastAudiences = [];
    selectedTeacherAudience = "";
    activeBroadcastAudience = "";
    voiceNoteBroadcastAudience = "";
    staff = [];
    activeChannelId = "";
    connectionState = "disconnected";

    if (typeof window !== "undefined") {
      window.removeEventListener("blur", handleWindowBlur);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("pointerdown", primeAudioOnUserGesture);
      window.removeEventListener("keydown", primeAudioOnUserGesture);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    emitState();
  }

  function getSnapshot() {
    const enrichedStaff = staff.map((s) => {
      const live = onlinePresenceByUser.get(s.user_id);
      const isOnline = Boolean(live?.online) || s.user_id === userId;
      return {
        ...s,
        online: isOnline,
        availability: live?.availability || s.availability || "available",
        status_note: live?.statusNote ?? s.status_note ?? "",
      };
    });

    const activeChannel = getChannelById(activeChannelId);
    const activeMessages = activeChannelId ? messagesByChannel.get(activeChannelId) || [] : [];
    const onlineListeners = activeChannelId ? getOnlineListenersForChannel(activeChannelId) : [];

    return {
      running,
      portalMode,
      receiveOnly: isParentReceiveOnly(),
      storageMode,
      connectionState,
      turnEnabled,
      webrtcFallbackActive: isChannelWebrtcFallbackActive(activeChannelId),
      school: schoolInfo,
      me,
      settings,
      staff: enrichedStaff,
      channels,
      teacherBroadcastAudiences,
      selectedTeacherAudience,
      selectedTeacherAudienceLabel: formatTeacherBroadcastAudienceLabel(selectedTeacherAudience),
      activeBroadcastAudience,
      activeBroadcastAudienceLabel: formatTeacherBroadcastAudienceLabel(activeBroadcastAudience),
      activeChannelId,
      activeChannel,
      activeMessages,
      onlineListenerCount: onlineListeners.length,
      transmitting,
      txStartPending,
      transmittingChannelId,
      activeTransmissionId,
      activeTransportMode,
      activeIsEmergency,
      localMicLevel,
      hasLiveMicStream: Boolean(localMicStream && localMicStream.getTracks().some((t) => t.readyState === "live")),
      receivingFrom,
      recordingVoiceNote,
      voiceNoteChannelId,
      pendingFailedVoiceNote: Boolean(pendingFailedVoiceNote),
      hasPendingAutoplay: Boolean(pendingAutoplayStream),
      pendingAutoplayMeta,
    };
  }

  return {
    start,
    stop,
    refreshBootstrap,
    loadMessages,
    selectChannel,
    selectTeacherBroadcastAudience,
    leaveChannel,
    openPrivateChannel,
    createGroupChannel,
    updateGroupMembers,
    setAvailability,
    toggleChannelMute,
    updateRetentionDays,
    startTransmission,
    stopTransmission,
    startVoiceNoteRecording,
    stopAndSendVoiceNote,
    cancelVoiceNoteRecording,
    retryPendingVoiceNote,
    playSignedVoiceMessage,
    deleteVoiceMessage,
    unlockPendingAudioPlayback,
    getSnapshot,
    // Expose handlers for deterministic automated integration tests
    __testHandleOffer: handleIncomingOffer,
    __testHandleAnswer: handleIncomingAnswer,
    __testHandleIce: handleIncomingIce,
    __testHandleOffline: handleOffline,
    __testHandleOnline: handleOnline,
    __testForceChannelIceFallback: (cid) => markChannelWebrtcFallback(cid),
    __testSetOnlineUsers: (ids) => {
      onlinePresenceByUser.clear();
      for (const id of ids) {
        onlinePresenceByUser.set(id, { userId: id, online: true, availability: "available" });
      }
    },
  };
}
