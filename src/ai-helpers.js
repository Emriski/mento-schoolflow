// Shared client-side helpers for Gemini audio transcription and multi-turn Assistant UI.
// All Gemini API calls run server-side through /api/ai/* endpoints.

const PREFERRED_AUDIO_MIMES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
];

function pickRecordingMimeType() {
  if (typeof MediaRecorder === "undefined") return "";
  if (typeof MediaRecorder.isTypeSupported !== "function") return "";
  for (const mime of PREFERRED_AUDIO_MIMES) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return "";
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || "");
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Could not read recorded audio."));
    reader.readAsDataURL(blob);
  });
}

let aiAuthTokenProvider = null;
let featureFlagsPromise = null;

export function setAiAuthTokenProvider(fn) {
  aiAuthTokenProvider = typeof fn === "function" ? fn : null;
}

export async function fetchFeatureFlags({ force = false } = {}) {
  if (force) featureFlagsPromise = null;
  if (!featureFlagsPromise) {
    featureFlagsPromise = (async () => {
      try {
        const res = await fetch("/api/config/features", { cache: "no-store" });
        if (!res.ok) return { aiChat: true, aiChatReady: false, aiTranscribe: false, maps: false };
        const data = await res.json().catch(() => ({}));
        return {
          aiChat: data?.aiChat !== false,
          aiChatReady: Boolean(data?.aiChatReady),
          aiTranscribe: Boolean(data?.aiTranscribe),
          maps: Boolean(data?.maps),
        };
      } catch {
        return { aiChat: true, aiChatReady: false, aiTranscribe: false, maps: false };
      }
    })();
  }
  return featureFlagsPromise;
}

async function getAiAuthHeaders() {
  if (!aiAuthTokenProvider) {
    throw new Error("Please sign in to use SchoolFlow voice transcription.");
  }
  const token = String((await aiAuthTokenProvider()) || "").trim();
  if (!token) {
    throw new Error("Please sign in to use SchoolFlow voice transcription.");
  }
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
}

async function getOptionalAiChatHeaders() {
  const headers = {
    "Content-Type": "application/json",
    Accept: "text/event-stream, application/json",
  };
  if (aiAuthTokenProvider) {
    try {
      const token = String((await aiAuthTokenProvider()) || "").trim();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {
      // Guest/support fallback when no active session token exists
    }
  }
  return headers;
}

export async function transcribeAudioBlob(blob, context = "general") {
  if (!blob || blob.size < 100) {
    throw new Error("Recording was too short. Please speak clearly and try again.");
  }
  const headers = await getAiAuthHeaders();
  const audioBase64 = await blobToBase64(blob);
  const mimeType = (blob.type || "audio/webm").split(";")[0].trim() || "audio/webm";
  const res = await fetch("/api/ai/transcribe", {
    method: "POST",
    headers,
    body: JSON.stringify({ audioBase64, mimeType, context }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "Could not transcribe audio. Please try again.");
  }
  return String(data.transcript || "").trim();
}

export function createAudioRecorder({ context = "general", onStateChange, onTranscript, onError }) {
  let mediaRecorder = null;
  let stream = null;
  let chunks = [];
  let recording = false;

  const stopTracks = () => {
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
  };

  async function start() {
    if (recording) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      throw new Error("Microphone recording is not supported in this browser.");
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      throw new Error(
        err?.name === "NotAllowedError"
          ? "Microphone permission was denied. Allow microphone access in your browser and try again."
          : "Could not access the microphone. Check your device settings and try again."
      );
    }

    chunks = [];
    const mimeType = pickRecordingMimeType();
    mediaRecorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };

    mediaRecorder.onerror = () => {
      recording = false;
      stopTracks();
      onStateChange?.("idle");
      onError?.(new Error("Audio recording stopped unexpectedly. Please try again."));
    };

    mediaRecorder.onstop = async () => {
      recording = false;
      const finalMime = mediaRecorder?.mimeType || mimeType || "audio/webm";
      stopTracks();
      onStateChange?.("transcribing");
      try {
        const blob = new Blob(chunks, { type: finalMime });
        const transcript = await transcribeAudioBlob(blob, context);
        if (!transcript) {
          throw new Error("No speech was detected in the recording. Please try again.");
        }
        onTranscript?.(transcript);
      } catch (err) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      } finally {
        onStateChange?.("idle");
      }
    };

    recording = true;
    mediaRecorder.start();
    onStateChange?.("recording");
  }

  function stop() {
    if (mediaRecorder && recording && mediaRecorder.state !== "inactive") {
      mediaRecorder.stop();
    }
  }

  return {
    start,
    stop,
    isRecording: () => recording,
  };
}

export function attachMicDictationButton(
  buttonEl,
  targetEl,
  { context = "general", statusEl = null, append = true, idleLabel = "🎙️ Dictate" } = {}
) {
  if (!buttonEl || !targetEl) return null;
  const setStatus = (text) => {
    if (statusEl) statusEl.textContent = text;
  };

  const recorder = createAudioRecorder({
    context,
    onStateChange(state) {
      if (state === "recording") {
        buttonEl.textContent = "⏹ Stop";
        buttonEl.classList.add("mic-recording");
        buttonEl.disabled = false;
        buttonEl.setAttribute("aria-pressed", "true");
        setStatus("Recording… tap Stop to transcribe.");
      } else if (state === "transcribing") {
        buttonEl.textContent = "Transcribing…";
        buttonEl.classList.remove("mic-recording");
        buttonEl.disabled = true;
        buttonEl.setAttribute("aria-pressed", "false");
        setStatus("Transcribing audio with Gemini…");
      } else {
        buttonEl.textContent = idleLabel;
        buttonEl.classList.remove("mic-recording");
        buttonEl.disabled = false;
        buttonEl.setAttribute("aria-pressed", "false");
      }
    },
    onTranscript(transcript) {
      const existing = targetEl.value.trim();
      targetEl.value = append && existing ? `${existing} ${transcript}` : transcript;
      targetEl.dispatchEvent(new Event("input", { bubbles: true }));
      targetEl.focus();
      setStatus("Transcription added. Review before saving or sending.");
    },
    onError(err) {
      setStatus(err.message || "Could not transcribe audio.");
    },
  });

  buttonEl.addEventListener("click", async () => {
    if (targetEl.disabled) return;
    if (recorder.isRecording()) {
      recorder.stop();
      return;
    }
    try {
      await recorder.start();
    } catch (err) {
      setStatus(err.message || "Could not start recording.");
    }
  });

  return recorder;
}

function appendFormattedText(parentEl, rawText) {
  const lines = String(rawText || "").split(/\r?\n/);
  let listEl = null;
  let listType = null;

  const flushList = () => {
    if (listEl) {
      parentEl.appendChild(listEl);
      listEl = null;
      listType = null;
    }
  };

  const appendInline = (container, text) => {
    // Safely parse **bold** and `code` spans without innerHTML
    const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    for (const part of parts) {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        const strong = document.createElement("strong");
        strong.textContent = part.slice(2, -2);
        container.appendChild(strong);
      } else if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
        const code = document.createElement("code");
        code.className = "ai-inline-code";
        code.textContent = part.slice(1, -1);
        container.appendChild(code);
      } else if (part) {
        container.appendChild(document.createTextNode(part));
      }
    }
  };

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushList();
      continue;
    }
    const bulletMatch = /^[-*•]\s+(.*)$/.exec(trimmed);
    if (bulletMatch) {
      if (!listEl || listType !== "ul") {
        flushList();
        listEl = document.createElement("ul");
        listEl.className = "ai-list";
        listType = "ul";
      }
      const li = document.createElement("li");
      appendInline(li, bulletMatch[1]);
      listEl.appendChild(li);
      continue;
    }
    const numMatch = /^\d+[.)]\s+(.*)$/.exec(trimmed);
    if (numMatch) {
      if (!listEl || listType !== "ol") {
        flushList();
        listEl = document.createElement("ol");
        listEl.className = "ai-list ai-olist";
        listType = "ol";
      }
      const li = document.createElement("li");
      appendInline(li, numMatch[1]);
      listEl.appendChild(li);
      continue;
    }
    flushList();
    const headingMatch = /^#{1,3}\s+(.*)$/.exec(trimmed);
    if (headingMatch) {
      const h = document.createElement("div");
      h.className = "ai-heading";
      h.textContent = headingMatch[1];
      parentEl.appendChild(h);
      continue;
    }
    const p = document.createElement("p");
    p.className = "ai-para";
    appendInline(p, trimmed);
    parentEl.appendChild(p);
  }
  flushList();
}

const CHAT_STORAGE_PREFIX = "sf_gemini_chat_v1:";

function loadStoredChatHistory(storageKey) {
  if (!storageKey) return [];
  try {
    const raw = localStorage.getItem(CHAT_STORAGE_PREFIX + storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .slice(-24)
      .filter(
        (m) =>
          m &&
          (m.role === "user" || m.role === "model") &&
          typeof m.text === "string" &&
          m.text.trim().length > 0
      )
      .map((m) => ({
        role: m.role,
        text: m.text,
        sources: Array.isArray(m.sources) ? m.sources : [],
        grounded: Boolean(m.grounded),
      }));
  } catch {
    return [];
  }
}

function saveStoredChatHistory(storageKey, history) {
  if (!storageKey) return;
  try {
    const compact = history
      .filter((m) => !m.streaming && m.text && m.text.trim())
      .slice(-24)
      .map((m) => ({
        role: m.role,
        text: m.text,
        sources: Array.isArray(m.sources) ? m.sources : [],
        grounded: Boolean(m.grounded),
      }));
    if (!compact.length) {
      localStorage.removeItem(CHAT_STORAGE_PREFIX + storageKey);
    } else {
      localStorage.setItem(CHAT_STORAGE_PREFIX + storageKey, JSON.stringify(compact));
    }
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function mountGeminiAssistant({
  portal = "staff",
  title = "SchoolFlow Assistant",
  subtitle = "Context-aware support that remembers your conversation.",
  allowSearch = false,
  showFloatingButton = true,
  floatingLabel = "Support Chat",
  storageKey = "",
  triggerButtons = [],
  getPortal = null,
  getContext = () => ({}),
  getContextLabel = () => "",
  getQuickPrompts = () => [],
  getWelcomeCopy = null,
}) {
  let currentStorageKey = storageKey || portal || "default";
  let history = loadStoredChatHistory(currentStorageKey);
  let sending = false;
  let activeAbort = null;

  const backdrop = document.createElement("div");
  backdrop.className = "ai-drawer-backdrop hidden";
  backdrop.setAttribute("aria-hidden", "true");

  const drawer = document.createElement("aside");
  drawer.className = "ai-drawer hidden";
  drawer.setAttribute("role", "dialog");
  drawer.setAttribute("aria-label", title);
  drawer.setAttribute("aria-modal", "true");

  drawer.innerHTML = `
    <div class="ai-drawer-head">
      <div>
        <div class="ai-eyebrow">GEMINI SUPPORT AGENT</div>
        <h2 class="ai-title"></h2>
        <p class="ai-sub"></p>
      </div>
      <div class="ai-head-actions">
        <button type="button" class="secondary btn-sm ai-clear-btn" title="Start a fresh conversation">New chat</button>
        <button type="button" class="secondary btn-sm ai-close-btn" aria-label="Close assistant">✕</button>
      </div>
    </div>
    <div class="ai-context-bar hidden" aria-live="polite">
      <span class="ai-context-dot" aria-hidden="true"></span>
      <span class="ai-context-text"></span>
      <span class="ai-memory-tag">Remembers chat</span>
    </div>
    <div class="ai-toolbar">
      <label class="ai-mode-wrap">
        <span>Model</span>
        <select class="ai-mode-select">
          <option value="general">Balanced (Gemini 4)</option>
          <option value="fast">Fast (Flash Lite)</option>
        </select>
      </label>
      ${
        allowSearch
          ? `<label class="ai-search-toggle">
               <input type="checkbox" class="ai-search-checkbox">
               <span>Live Google Search</span>
             </label>`
          : ""
      }
    </div>
    <div class="ai-quick-prompts"></div>
    <div class="ai-thread" aria-live="polite"></div>
    <div class="ai-status" role="status"></div>
    <form class="ai-compose">
      <textarea class="ai-input" rows="2" maxlength="4000" placeholder="Ask a question, troubleshoot an issue, or walk through a step…"></textarea>
      <div class="ai-compose-actions">
        <button type="button" class="secondary btn-sm ai-mic-btn hidden" aria-pressed="false" title="Dictate message">🎙️ Speak</button>
        <div class="ai-compose-right">
          <button type="button" class="secondary btn-sm ai-stop-btn hidden">Stop</button>
          <button type="submit" class="ai-send-btn">Send</button>
        </div>
      </div>
    </form>
  `;

  document.body.appendChild(backdrop);
  document.body.appendChild(drawer);

  let fabBtn = null;
  if (showFloatingButton) {
    fabBtn = document.createElement("button");
    fabBtn.type = "button";
    fabBtn.className = "ai-fab";
    fabBtn.setAttribute("aria-label", `Open ${title}`);
    fabBtn.setAttribute("aria-haspopup", "dialog");
    fabBtn.innerHTML = `
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
        <path d="M8 10h8"/>
        <path d="M8 14h5"/>
      </svg>
      <span></span>
    `;
    fabBtn.querySelector("span").textContent = floatingLabel;
    fabBtn.addEventListener("click", () => open());
    document.body.appendChild(fabBtn);
  }

  drawer.querySelector(".ai-title").textContent = title;
  drawer.querySelector(".ai-sub").textContent = subtitle;

  const threadEl = drawer.querySelector(".ai-thread");
  const quickEl = drawer.querySelector(".ai-quick-prompts");
  const statusEl = drawer.querySelector(".ai-status");
  const formEl = drawer.querySelector(".ai-compose");
  const inputEl = drawer.querySelector(".ai-input");
  const sendBtn = drawer.querySelector(".ai-send-btn");
  const stopBtn = drawer.querySelector(".ai-stop-btn");
  const micBtn = drawer.querySelector(".ai-mic-btn");
  const modeSelect = drawer.querySelector(".ai-mode-select");
  const searchToggleWrap = drawer.querySelector(".ai-search-toggle");
  const searchCheckbox = drawer.querySelector(".ai-search-checkbox");
  const closeBtn = drawer.querySelector(".ai-close-btn");
  const clearBtn = drawer.querySelector(".ai-clear-btn");
  const contextBarEl = drawer.querySelector(".ai-context-bar");
  const contextTextEl = drawer.querySelector(".ai-context-text");

  attachMicDictationButton(micBtn, inputEl, {
    context: "general",
    statusEl,
    append: true,
    idleLabel: "🎙️ Speak",
  });

  function updateContextBanner() {
    const label = String(getContextLabel() || "").trim();
    if (label && contextBarEl && contextTextEl) {
      contextTextEl.textContent = label;
      contextBarEl.classList.remove("hidden");
    } else if (contextBarEl) {
      contextBarEl.classList.add("hidden");
    }
    if (searchToggleWrap) {
      const effectivePortal = typeof getPortal === "function" ? getPortal() : portal;
      searchToggleWrap.classList.toggle("hidden", effectivePortal !== "staff");
      if (effectivePortal !== "staff" && searchCheckbox) {
        searchCheckbox.checked = false;
      }
    }
  }

  function renderQuickPrompts() {
    const prompts = getQuickPrompts() || [];
    quickEl.replaceChildren();
    quickEl.classList.toggle("hidden", !prompts.length);
    for (const item of prompts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ai-chip";
      btn.textContent = item.label;
      btn.addEventListener("click", () => {
        if (searchCheckbox && typeof item.useSearch === "boolean") {
          searchCheckbox.checked = item.useSearch;
        }
        if (item.autoSend !== false) {
          sendMessage(item.prompt);
        } else {
          inputEl.value = item.prompt;
          inputEl.focus();
        }
      });
      quickEl.appendChild(btn);
    }
  }

  function renderThread() {
    threadEl.replaceChildren();
    if (!history.length) {
      const empty = document.createElement("div");
      empty.className = "ai-empty";
      const heading = document.createElement("strong");
      heading.textContent = "How can I help today?";
      const copy = document.createElement("p");
      const customWelcome = typeof getWelcomeCopy === "function" ? getWelcomeCopy() : "";
      copy.textContent =
        customWelcome ||
        (allowSearch
          ? "Pick a quick prompt above or type your question. I remember our conversation across steps so we can troubleshoot issues, draft school documents, or plan workflows together."
          : "Pick a quick prompt above or ask a question. I remember our conversation across steps so you can troubleshoot or complete tasks smoothly.");
      empty.appendChild(heading);
      empty.appendChild(copy);
      threadEl.appendChild(empty);
      return;
    }

    for (const msg of history) {
      const wrap = document.createElement("div");
      wrap.className = `ai-msg ${msg.role === "user" ? "ai-msg-user" : "ai-msg-model"}`;

      const metaRow = document.createElement("div");
      metaRow.className = "ai-msg-meta-row";

      const meta = document.createElement("div");
      meta.className = "ai-msg-meta";
      meta.textContent =
        msg.role === "user"
          ? "You"
          : msg.grounded
          ? `${title} · Live Search`
          : title;
      metaRow.appendChild(meta);

      if (msg.role === "model" && !msg.streaming && msg.text) {
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "ai-copy-btn";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", async () => {
          try {
            await navigator.clipboard.writeText(msg.text);
            copyBtn.textContent = "Copied";
            setTimeout(() => {
              copyBtn.textContent = "Copy";
            }, 1600);
          } catch {
            copyBtn.textContent = "Failed";
            setTimeout(() => {
              copyBtn.textContent = "Copy";
            }, 1600);
          }
        });
        metaRow.appendChild(copyBtn);
      }

      wrap.appendChild(metaRow);

      const body = document.createElement("div");
      body.className = "ai-msg-body";
      if (msg.role === "user") {
        body.textContent = msg.text;
      } else if (msg.streaming && !msg.text) {
        const typing = document.createElement("span");
        typing.className = "ai-typing";
        typing.innerHTML = "<span></span><span></span><span></span>";
        body.appendChild(typing);
      } else {
        appendFormattedText(body, msg.text);
        if (msg.streaming) {
          const cursor = document.createElement("span");
          cursor.className = "ai-stream-cursor";
          cursor.setAttribute("aria-hidden", "true");
          body.appendChild(cursor);
        }
      }
      wrap.appendChild(body);

      if (msg.role === "model" && Array.isArray(msg.sources) && msg.sources.length) {
        const srcBox = document.createElement("div");
        srcBox.className = "ai-sources";
        const srcLabel = document.createElement("div");
        srcLabel.className = "ai-sources-label";
        srcLabel.textContent = "Sources";
        srcBox.appendChild(srcLabel);
        for (const src of msg.sources.slice(0, 6)) {
          const a = document.createElement("a");
          a.href = src.uri;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.className = "ai-source-link";
          a.textContent = src.title || src.uri;
          srcBox.appendChild(a);
        }
        wrap.appendChild(srcBox);
      }

      threadEl.appendChild(wrap);
    }
    threadEl.scrollTop = threadEl.scrollHeight;
  }

  async function sendMessage(textOverride = null) {
    if (sending) return;
    const text = (textOverride ?? inputEl.value).trim();
    if (!text) return;

    updateContextBanner();
    const effectivePortal = typeof getPortal === "function" ? getPortal() : portal;
    const useSearch = Boolean(searchCheckbox?.checked) && effectivePortal === "staff";
    const mode = modeSelect?.value || "general";
    const ctx = getContext() || {};

    history.push({ role: "user", text });
    const outgoingMessages = history.map((m) => ({ role: m.role, text: m.text }));
    const assistantMsg = {
      role: "model",
      text: "",
      sources: [],
      grounded: false,
      streaming: true,
    };
    history.push(assistantMsg);

    if (textOverride === null) inputEl.value = "";
    renderThread();

    sending = true;
    sendBtn.disabled = true;
    stopBtn?.classList.remove("hidden");
    statusEl.textContent = useSearch
      ? "Searching the web and drafting answer…"
      : "Thinking…";

    const controller = new AbortController();
    activeAbort = controller;

    try {
      const headers = await getOptionalAiChatHeaders();
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          portal: effectivePortal,
          role: ctx.role || effectivePortal,
          mode,
          useSearch,
          stream: true,
          context: ctx,
          messages: outgoingMessages,
        }),
      });

      const contentType = String(res.headers.get("content-type") || "").toLowerCase();
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Could not get a response from the assistant.");
      }

      if (contentType.includes("text/event-stream") && res.body) {
        statusEl.textContent = "Replying…";
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() || "";

          for (const frame of frames) {
            const dataLine = frame
              .split("\n")
              .filter((line) => line.startsWith("data:"))
              .map((line) => line.slice(5).trim())
              .join("");
            if (!dataLine) continue;

            let evt;
            try {
              evt = JSON.parse(dataLine);
            } catch {
              continue;
            }
            if (evt.type === "delta" && typeof evt.text === "string") {
              assistantMsg.text += evt.text;
              renderThread();
            } else if (evt.type === "done") {
              if (evt.text) assistantMsg.text = evt.text;
              assistantMsg.sources = Array.isArray(evt.sources) ? evt.sources : [];
              assistantMsg.grounded = Boolean(evt.grounded);
            } else if (evt.type === "error") {
              throw new Error(evt.error || "Assistant stream interrupted.");
            }
          }
        }
      } else {
        const data = await res.json().catch(() => ({}));
        assistantMsg.text = data.text || "I could not generate a reply for that request.";
        assistantMsg.sources = Array.isArray(data.sources) ? data.sources : [];
        assistantMsg.grounded = Boolean(data.grounded);
      }

      assistantMsg.streaming = false;
      if (!assistantMsg.text.trim()) {
        assistantMsg.text = "I could not generate a reply for that request. Please try rephrasing.";
      }
      saveStoredChatHistory(currentStorageKey, history);
      statusEl.textContent = "";
      renderThread();
    } catch (err) {
      if (err?.name === "AbortError") {
        assistantMsg.streaming = false;
        if (!assistantMsg.text.trim()) {
          history.pop();
        } else {
          saveStoredChatHistory(currentStorageKey, history);
        }
        statusEl.textContent = "Response stopped.";
        renderThread();
      } else {
        // Remove empty placeholder + user turn so user can edit and retry without duplication
        history.pop();
        history.pop();
        inputEl.value = text;
        renderThread();
        statusEl.textContent = err?.message || "Assistant request failed.";
      }
    } finally {
      sending = false;
      activeAbort = null;
      sendBtn.disabled = false;
      stopBtn?.classList.add("hidden");
    }
  }

  function open({ presetPrompt = "", useSearch = null } = {}) {
    updateContextBanner();
    renderQuickPrompts();
    renderThread();
    backdrop.classList.remove("hidden");
    drawer.classList.remove("hidden");
    if (fabBtn) fabBtn.classList.add("is-open");
    if (searchCheckbox && typeof useSearch === "boolean") {
      searchCheckbox.checked = useSearch;
    }
    if (presetPrompt) {
      inputEl.value = presetPrompt;
    }
    setTimeout(() => inputEl.focus(), 40);
  }

  function close() {
    backdrop.classList.add("hidden");
    drawer.classList.add("hidden");
    if (fabBtn) fabBtn.classList.remove("is-open");
  }

  function setStorageKey(nextKey) {
    const cleaned = String(nextKey || portal || "default").trim();
    if (cleaned === currentStorageKey) return;
    currentStorageKey = cleaned;
    history = loadStoredChatHistory(currentStorageKey);
    statusEl.textContent = "";
    updateContextBanner();
    renderQuickPrompts();
    renderThread();
  }

  function setVisible(visible) {
    if (fabBtn) fabBtn.classList.toggle("hidden", !visible);
    if (!visible) close();
  }

  closeBtn.addEventListener("click", close);
  backdrop.addEventListener("click", close);
  stopBtn?.addEventListener("click", () => {
    if (activeAbort) activeAbort.abort();
  });
  clearBtn.addEventListener("click", () => {
    if (activeAbort) activeAbort.abort();
    history = [];
    saveStoredChatHistory(currentStorageKey, history);
    statusEl.textContent = "";
    renderThread();
  });
  formEl.addEventListener("submit", (e) => {
    e.preventDefault();
    sendMessage();
  });
  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !drawer.classList.contains("hidden")) close();
  });

  triggerButtons.forEach((btn) => {
    if (btn) btn.addEventListener("click", () => open());
  });

  function setMicEnabled(enabled) {
    micBtn?.classList.toggle("hidden", !enabled);
  }

  updateContextBanner();
  renderQuickPrompts();
  renderThread();

  return {
    open,
    close,
    refreshPrompts: () => {
      updateContextBanner();
      renderQuickPrompts();
    },
    setMicEnabled,
    setStorageKey,
    setVisible,
  };
}
