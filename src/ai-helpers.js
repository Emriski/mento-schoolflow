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
        if (!res.ok) return { aiChat: false, aiTranscribe: false, maps: false };
        const data = await res.json().catch(() => ({}));
        return {
          aiChat: Boolean(data?.aiChat),
          aiTranscribe: Boolean(data?.aiTranscribe),
          maps: Boolean(data?.maps),
        };
      } catch {
        return { aiChat: false, aiTranscribe: false, maps: false };
      }
    })();
  }
  return featureFlagsPromise;
}

async function getAiAuthHeaders() {
  if (!aiAuthTokenProvider) {
    throw new Error("Please sign in to use SchoolFlow AI features.");
  }
  const token = String((await aiAuthTokenProvider()) || "").trim();
  if (!token) {
    throw new Error("Please sign in to use SchoolFlow AI features.");
  }
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${token}`,
  };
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

  const flushList = () => {
    if (listEl) {
      parentEl.appendChild(listEl);
      listEl = null;
    }
  };

  const appendInline = (container, text) => {
    // Safely parse **bold** spans without innerHTML
    const parts = text.split(/(\*\*[^*]+\*\*)/g);
    for (const part of parts) {
      if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
        const strong = document.createElement("strong");
        strong.textContent = part.slice(2, -2);
        container.appendChild(strong);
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
      if (!listEl) {
        listEl = document.createElement("ul");
        listEl.className = "ai-list";
      }
      const li = document.createElement("li");
      appendInline(li, bulletMatch[1]);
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

export function mountGeminiAssistant({
  portal = "staff",
  title = "SchoolFlow Assistant",
  subtitle = "Ask questions, draft documents, or search live education updates.",
  allowSearch = false,
  triggerButtons = [],
  getContext = () => ({}),
  getQuickPrompts = () => [],
}) {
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
        <div class="ai-eyebrow">GEMINI ASSISTANT</div>
        <h2 class="ai-title"></h2>
        <p class="ai-sub"></p>
      </div>
      <div class="ai-head-actions">
        <button type="button" class="secondary btn-sm ai-clear-btn" title="Start a fresh conversation">Clear</button>
        <button type="button" class="secondary btn-sm ai-close-btn" aria-label="Close assistant">✕</button>
      </div>
    </div>
    <div class="ai-toolbar">
      <label class="ai-mode-wrap">
        <span>Mode</span>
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
      <textarea class="ai-input" rows="2" maxlength="4000" placeholder="Ask SchoolFlow Assistant…"></textarea>
      <div class="ai-compose-actions">
        <button type="button" class="secondary btn-sm ai-mic-btn" aria-pressed="false" title="Dictate message">🎙️ Speak</button>
        <button type="submit" class="ai-send-btn">Send</button>
      </div>
    </form>
  `;

  document.body.appendChild(backdrop);
  document.body.appendChild(drawer);

  drawer.querySelector(".ai-title").textContent = title;
  drawer.querySelector(".ai-sub").textContent = subtitle;

  const threadEl = drawer.querySelector(".ai-thread");
  const quickEl = drawer.querySelector(".ai-quick-prompts");
  const statusEl = drawer.querySelector(".ai-status");
  const formEl = drawer.querySelector(".ai-compose");
  const inputEl = drawer.querySelector(".ai-input");
  const sendBtn = drawer.querySelector(".ai-send-btn");
  const micBtn = drawer.querySelector(".ai-mic-btn");
  const modeSelect = drawer.querySelector(".ai-mode-select");
  const searchCheckbox = drawer.querySelector(".ai-search-checkbox");
  const closeBtn = drawer.querySelector(".ai-close-btn");
  const clearBtn = drawer.querySelector(".ai-clear-btn");

  attachMicDictationButton(micBtn, inputEl, {
    context: "general",
    statusEl,
    append: true,
    idleLabel: "🎙️ Speak",
  });

  const history = [];
  let sending = false;

  function renderQuickPrompts() {
    const prompts = getQuickPrompts() || [];
    quickEl.replaceChildren();
    for (const item of prompts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "ai-chip";
      btn.textContent = item.label;
      btn.addEventListener("click", () => {
        if (searchCheckbox && typeof item.useSearch === "boolean") {
          searchCheckbox.checked = item.useSearch;
        }
        inputEl.value = item.prompt;
        inputEl.focus();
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
      copy.textContent = allowSearch
        ? "Pick a quick prompt above, type a question, or toggle Live Google Search for current WAEC/NECO/BECE dates, public holidays, NERDC curriculum references, or budget benchmarks."
        : "Pick a quick prompt above or ask about your linked child's results, attendance, fees, or drafting a note to the school.";
      empty.appendChild(heading);
      empty.appendChild(copy);
      threadEl.appendChild(empty);
      return;
    }

    for (const msg of history) {
      const wrap = document.createElement("div");
      wrap.className = `ai-msg ${msg.role === "user" ? "ai-msg-user" : "ai-msg-model"}`;

      const meta = document.createElement("div");
      meta.className = "ai-msg-meta";
      meta.textContent =
        msg.role === "user"
          ? "You"
          : msg.grounded
          ? "SchoolFlow Assistant · Live Search"
          : "SchoolFlow Assistant";
      wrap.appendChild(meta);

      const body = document.createElement("div");
      body.className = "ai-msg-body";
      if (msg.role === "user") {
        body.textContent = msg.text;
      } else {
        appendFormattedText(body, msg.text);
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

    const useSearch = Boolean(searchCheckbox?.checked);
    const mode = modeSelect?.value || "general";
    const ctx = getContext() || {};

    history.push({ role: "user", text });
    if (textOverride === null) inputEl.value = "";
    renderThread();

    sending = true;
    sendBtn.disabled = true;
    statusEl.textContent = useSearch
      ? "Searching the web and drafting answer…"
      : "Thinking…";

    try {
      const headers = await getAiAuthHeaders();
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers,
        body: JSON.stringify({
          portal,
          role: ctx.role || portal,
          mode,
          useSearch,
          context: ctx,
          messages: history.map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Could not get a response from the assistant.");
      }
      history.push({
        role: "model",
        text: data.text || "I could not generate a reply for that request.",
        sources: Array.isArray(data.sources) ? data.sources : [],
        grounded: Boolean(data.grounded),
      });
      statusEl.textContent = "";
      renderThread();
    } catch (err) {
      history.pop(); // allow retry without duplicating user message
      inputEl.value = text;
      renderThread();
      statusEl.textContent = err?.message || "Assistant request failed.";
    } finally {
      sending = false;
      sendBtn.disabled = false;
    }
  }

  function open({ presetPrompt = "", useSearch = null } = {}) {
    renderQuickPrompts();
    renderThread();
    backdrop.classList.remove("hidden");
    drawer.classList.remove("hidden");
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
  }

  closeBtn.addEventListener("click", close);
  backdrop.addEventListener("click", close);
  clearBtn.addEventListener("click", () => {
    history.length = 0;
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

  renderQuickPrompts();
  renderThread();

  return { open, close, refreshPrompts: renderQuickPrompts, setMicEnabled };
}
