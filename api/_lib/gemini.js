// Shared server-side handlers for /api/ai/chat, /api/ai/transcribe, and /api/config/maps.
// Used identically by Vercel Serverless Functions (/api/*) and local Node dev (server.mjs).

import { GoogleGenAI, Type } from "@google/genai";
import { selectRelevantKnowledge } from "./support-knowledge.js";
import { authenticateSupabaseRequest } from "./auth.js";
import { enforceRateLimit, getClientIp } from "./rate-limit.js";

const MAX_CHAT_BODY_BYTES = 512 * 1024; // 512 KB
const MAX_AUDIO_BODY_BYTES = 15 * 1024 * 1024; // 15 MB

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/mp4",
  "audio/mpeg",
  "audio/mp3",
  "audio/wav",
  "audio/x-wav",
  "audio/aac",
  "audio/flac",
]);

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

function isFeatureEnabled(envName, defaultValue = false) {
  const raw = process.env[envName];
  if (raw === undefined || raw === null || String(raw).trim() === "") {
    return defaultValue;
  }
  return ["1", "true", "on", "yes", "enabled"].includes(
    String(raw).trim().toLowerCase()
  );
}

export function getFeatureFlagsStatus() {
  const hasGeminiKey = Boolean(String(process.env.GEMINI_API_KEY || "").trim());
  const hasMapsKey = Boolean(getMapsApiKey());
  const aiChatEnabled = isFeatureEnabled("FEATURE_AI_CHAT", false);
  return {
    aiChat: aiChatEnabled,
    aiChatReady: aiChatEnabled && hasGeminiKey,
    aiTranscribe: isFeatureEnabled("FEATURE_AI_TRANSCRIBE", false) && hasGeminiKey,
    maps: isFeatureEnabled("FEATURE_MAPS", false) && hasMapsKey,
  };
}

function getAiClient() {
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    const err = new Error(
      "Gemini API key is not configured yet. Add GEMINI_API_KEY in Settings > Secrets to activate live replies."
    );
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
}

function getMapsApiKey() {
  return String(
    process.env.GOOGLE_MAPS_API_KEY ||
      process.env.VITE_GOOGLE_MAPS_API_KEY ||
      process.env.MAPS_API_KEY ||
      ""
  ).trim();
}

export function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(self), geolocation=(self), microphone=(self), payment=()",
    ...extraHeaders,
  };
  res.writeHead(statusCode, headers);
  res.end(body);
}

export async function readJsonBody(req, maxBytes = 64 * 1024) {
  const safeMaxBytes = Number.isFinite(Number(maxBytes)) && Number(maxBytes) > 0 ? Number(maxBytes) : 64 * 1024;
  // Vercel Node runtime may pre-parse req.body
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === "object" && !Buffer.isBuffer(req.body)) {
      const serialized = JSON.stringify(req.body);
      if (Buffer.byteLength(serialized, "utf8") > safeMaxBytes) {
        const err = new Error("Request payload is too large.");
        err.statusCode = 413;
        throw err;
      }
      return req.body;
    }
    const rawStr = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : String(req.body);
    if (Buffer.byteLength(rawStr, "utf8") > safeMaxBytes) {
      const err = new Error("Request payload is too large.");
      err.statusCode = 413;
      throw err;
    }
    if (!rawStr.trim()) return {};
    try {
      return JSON.parse(rawStr);
    } catch {
      const err = new Error("Invalid JSON request body.");
      err.statusCode = 400;
      throw err;
    }
  }

  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > safeMaxBytes) {
      const err = new Error("Request payload is too large.");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error("Invalid JSON request body.");
    err.statusCode = 400;
    throw err;
  }
}

function normalizeAudioMime(rawMime) {
  const base = String(rawMime || "audio/webm")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (!ALLOWED_AUDIO_MIMES.has(base)) {
    const err = new Error(`Unsupported audio format: ${base}`);
    err.statusCode = 400;
    throw err;
  }
  return base === "audio/x-wav" ? "audio/wav" : base;
}

function sanitizeSafeHttpUrl(raw) {
  try {
    const parsed = new URL(String(raw || ""));
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
  } catch {
    // ignore malformed URLs
  }
  return null;
}

function buildCurrencyNote(context) {
  const code = String(context?.currencyCode || "NGN").trim().slice(0, 8) || "NGN";
  const symbol = String(context?.currencySymbol || "₦").trim().slice(0, 6) || "₦";
  return `Format monetary amounts using the school's configured currency: ${code} (${symbol}).`;
}

function buildSystemInstruction(portal, role, context, useSearch, messages = []) {
  const safeContext =
    context && typeof context === "object"
      ? { ...context, role }
      : { role };
  const ctxSummary = JSON.stringify(safeContext).slice(0, 4000);
  const currencyNote = buildCurrencyNote(safeContext);
  const knowledgeBlock = selectRelevantKnowledge({
    messages,
    portal,
    context: safeContext,
    maxArticles: 5,
  });

  if (portal === "apply") {
    return [
      "You are SchoolFlow Admissions Guide, a warm, structured support assistant helping parents complete an online student admission application.",
      "Guide the parent step by step through selecting the right class, checking required fields (student full name, class, guardian name, phone/WhatsApp, optional date of birth and email), and understanding what happens after submission (instant application reference code, review by the school office, and 100% free Parent Portal access once admitted).",
      "Remember details the parent shares earlier in this conversation (such as child's name, age, or preferred class) so you can help smoothly across multiple turns.",
      "Only reference the school name and published classes present in the provided context snapshot; never invent tuition amounts, exam dates, or policies not in the snapshot.",
      "Keep replies clear, friendly, and practical (under 200 words unless asked for more detail).",
      knowledgeBlock,
      `Current admissions page context: ${ctxSummary}`,
    ].join("\n");
  }

  if (portal === "support") {
    return [
      "You are SchoolFlow Support Agent, a context-aware product specialist and troubleshooting guide for Mento SchoolFlow.",
      "Remember previous turns in this conversation so you can walk users step-by-step through multi-step tasks such as: creating a new school workspace, accepting a staff invitation, troubleshooting sign-in or password recovery, linking a parent account to a child, using the QR badge attendance scanner, working offline with queued marks, printing report cards, or understanding pricing (schools subscribe; teachers and parents use the portal free).",
      "Ask one clear follow-up question when troubleshooting an issue whose cause is not yet known, and give concrete click-by-click steps matching the page the user is currently on.",
      "Never fabricate private student records or claim to have modified the database directly—guide the user to the exact control in the interface.",
      "Keep replies concise, structured with short bullets or numbered steps when helpful (under 220 words unless more detail is requested).",
      knowledgeBlock,
      `Current page context: ${ctxSummary}`,
    ].join("\n");
  }

  if (portal === "parent") {
    return [
      "You are SchoolFlow Family Assistant, a calm, context-aware support guide for parents using Mento SchoolFlow.",
      "Remember the full conversation so you can help across multi-step tasks: understanding linked children's attendance, term results, timetables, homework, school fee balances, troubleshooting portal issues, or drafting polite messages to teachers or the school office.",
      "Only reference facts present in the provided parent workspace snapshot; never invent grades, fee balances, or attendance dates that are not in the snapshot.",
      `Keep replies clear, concise, and practical (under 220 words unless asked for more detail). ${currencyNote}`,
      knowledgeBlock,
      `Current parent workspace snapshot: ${ctxSummary}`,
    ].join("\n");
  }

  const normalizedRole = String(role || "staff").toLowerCase();
  const roleGuidance =
    normalizedRole === "teacher"
      ? "The signed-in user is a Teacher. Prioritize helping them take attendance (including QR badge scanning and offline queueing), draft structured curriculum lesson notes, write personalized report card remarks, post homework, and compose clear parent messages."
      : normalizedRole === "admin" || normalizedRole === "head_teacher"
      ? "The signed-in user is a School Administrator / Headteacher. Prioritize helping them troubleshoot school setup, admissions workflows, staff invitations, attendance trends, QR badge printing, professional school-wide circulars, fee collection follow-ups, CSV exports, and operations/budgets."
      : "The signed-in user is a school staff member on Mento SchoolFlow. Help with admissions, attendance, QR badge scanning, academics, parent communications, troubleshooting, and everyday school operations.";

  const searchNote = useSearch
    ? "Live Google Search grounding is enabled for this request. Use verified up-to-date information for exam timetables, public holidays, ministry term calendars, curriculum references, statutory guidelines, or benchmark costs, and keep citations accurate."
    : "Do not invent current exam dates or policy announcements from memory—if the user needs live dates or policy updates, remind them they can enable the Live Google Search toggle.";

  return [
    "You are SchoolFlow Assistant, a context-aware operations, academic, and troubleshooting agent inside Mento SchoolFlow.",
    "Remember earlier turns in this conversation so you can guide multi-step workflows (such as onboarding a new class, reviewing admissions, troubleshooting attendance or fees, or refining a drafted circular).",
    roleGuidance,
    searchNote,
    "Only cite workspace figures that appear in the provided snapshot; never fabricate student records or financial totals.",
    `Format responses cleanly with short headings, numbered steps, or bullet points when drafting circulars, troubleshooting, or summarizing. ${currencyNote}`,
    knowledgeBlock,
    `Current staff workspace snapshot: ${ctxSummary}`,
  ].join("\n");
}

function classifyGeminiClientError(error) {
  const rawStatus = Number(error?.statusCode || error?.status) || 500;
  const rawMsg = String(error?.message || "");
  const upper = rawMsg.toUpperCase();

  if (
    rawStatus === 403 ||
    upper.includes("API_KEY_INVALID") ||
    upper.includes("PERMISSION_DENIED") ||
    upper.includes("API KEY NOT VALID")
  ) {
    return {
      status: 503,
      message:
        "Gemini could not authenticate this request. Please check your GEMINI_API_KEY in Settings > Secrets.",
    };
  }
  if (rawStatus === 429 || upper.includes("RESOURCE_EXHAUSTED") || upper.includes("QUOTA")) {
    return {
      status: 429,
      message:
        "The assistant has reached its current Gemini usage limit. Wait a moment and try again, or check your API key quota in Settings > Secrets.",
    };
  }
  if (rawStatus === 404 || upper.includes("NOT_FOUND")) {
    return {
      status: 502,
      message:
        "The configured Gemini model could not be reached. Please try again in a moment.",
    };
  }
  const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
  const message =
    status >= 500 && status !== 503
      ? "The assistant could not complete this request right now. Please try again."
      : rawMsg || "Invalid request.";
  return { status, message };
}

function isTransientUpstreamError(error) {
  const status = Number(error?.statusCode || error?.status) || 0;
  if (status === 502 || status === 503 || status === 504) return true;
  const msg = String(error?.message || "").toLowerCase();
  return msg.includes("fetch failed") || msg.includes("econnreset") || msg.includes("etimedout");
}

function extractGroundingSources(responseLike) {
  const rawChunks =
    responseLike?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const seen = new Set();
  const sources = [];
  for (const chunk of rawChunks) {
    const uri = sanitizeSafeHttpUrl(chunk?.web?.uri);
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    sources.push({
      title: String(chunk?.web?.title || uri).slice(0, 140),
      uri,
    });
  }
  return sources;
}

function handleApiError(res, routeLabel, error) {
  const mapped = classifyGeminiClientError(error);
  console.error(`[API ${routeLabel}]`, error?.message || error);

  const extraHeaders = {};
  if (mapped.status === 429 && error?.retryAfterSec) {
    extraHeaders["Retry-After"] = String(error.retryAfterSec);
  }
  return sendJson(res, mapped.status, { error: mapped.message }, extraHeaders);
}

export async function handleFeaturesConfigRequest(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  return sendJson(res, 200, getFeatureFlagsStatus());
}

export async function handleMapsConfigRequest(req, res) {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const auth = await authenticateSupabaseRequest(req);
    enforceRateLimit({
      bucket: "maps-config",
      key: auth.userId,
      limit: 60,
      windowMs: 15 * 60 * 1000,
    });
    if (!isFeatureEnabled("FEATURE_MAPS", false)) {
      return sendJson(res, 200, { apiKey: "", enabled: false });
    }
    const apiKey = getMapsApiKey();
    return sendJson(res, 200, { apiKey, enabled: Boolean(apiKey) });
  } catch (error) {
    return handleApiError(res, "/api/config/maps", error);
  }
}

export async function handleTranscribeRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    if (!isFeatureEnabled("FEATURE_AI_TRANSCRIBE", false)) {
      return sendJson(res, 503, { error: "Voice transcription is currently disabled." });
    }
    const auth = await authenticateSupabaseRequest(req);
    enforceRateLimit({
      bucket: "ai-transcribe-user",
      key: auth.userId,
      limit: Number(process.env.AI_TRANSCRIBE_RATE_LIMIT) || 20,
      windowMs: 15 * 60 * 1000,
    });
    enforceRateLimit({
      bucket: "ai-transcribe-ip",
      key: getClientIp(req),
      limit: 60,
      windowMs: 15 * 60 * 1000,
    });

    const body = await readJsonBody(req, MAX_AUDIO_BODY_BYTES);
    const rawBase64 = typeof body.audioBase64 === "string" ? body.audioBase64.replace(/\s+/g, "") : "";
    if (!rawBase64 || rawBase64.length < 32 || !BASE64_PATTERN.test(rawBase64)) {
      return sendJson(res, 400, { error: "Invalid or empty audio recording." });
    }
    const mimeType = normalizeAudioMime(body.mimeType);

    // Derive allowed transcription context strictly from server-verified portal role.
    const requestedContext = typeof body.context === "string" ? body.context.trim().toLowerCase() : "general";
    let contextHint = "general";
    if (auth.portal === "staff" && (requestedContext === "attendance" || requestedContext === "remarks")) {
      contextHint = requestedContext;
    }

    const promptText =
      contextHint === "attendance"
        ? "Transcribe this spoken classroom attendance instruction accurately in plain English. Preserve student names and words like present, late, absent, everyone, and except. Output only the transcript text without extra commentary."
        : contextHint === "remarks"
        ? "Transcribe this teacher's report card remark accurately in clean, concise English. Output only the transcript text."
        : "Transcribe this spoken school message accurately in clear English, preserving names accurately. Output only the transcript text.";

    const model = String(process.env.GEMINI_TRANSCRIBE_MODEL || "gemini-3.5-transcribe").trim();
    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model,
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: rawBase64,
            },
          },
          { text: promptText },
        ],
      },
    });

    const transcript = (response.text || "").trim();
    return sendJson(res, 200, { transcript, model });
  } catch (error) {
    return handleApiError(res, "/api/ai/transcribe", error);
  }
}

function normalizeChatHistory(rawMessages) {
  const cleaned = (Array.isArray(rawMessages) ? rawMessages : [])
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
      text: m.text.trim().slice(0, 4000),
    }));

  // Ensure the history begins with a user turn and merges consecutive same-role messages cleanly
  const normalized = [];
  for (const item of cleaned) {
    if (!normalized.length && item.role !== "user") continue;
    const prev = normalized[normalized.length - 1];
    if (prev && prev.role === item.role) {
      prev.text = `${prev.text}\n${item.text}`.slice(0, 4000);
    } else {
      normalized.push({ role: item.role, text: item.text });
    }
  }
  return normalized;
}

function writeSseEvent(res, payload) {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

export async function handleChatRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  if (!isFeatureEnabled("FEATURE_AI_CHAT", false)) {
    return sendJson(res, 503, { error: "AI chat is currently disabled for this SchoolFlow environment." });
  }
  try {
    const clientIp = getClientIp(req);
    const hasAuthHeader = Boolean(String(req.headers.authorization || "").trim());
    let auth = null;

    if (hasAuthHeader) {
      auth = await authenticateSupabaseRequest(req);
      enforceRateLimit({
        bucket: "ai-chat-user",
        key: auth.userId,
        limit: Number(process.env.AI_CHAT_RATE_LIMIT) || 35,
        windowMs: 15 * 60 * 1000,
      });
      enforceRateLimit({
        bucket: "ai-chat-ip",
        key: clientIp,
        limit: 90,
        windowMs: 15 * 60 * 1000,
      });
    } else {
      // Guest support / public admissions mode — strictly rate-limited per IP and zero private data access
      enforceRateLimit({
        bucket: "ai-chat-guest-ip",
        key: clientIp,
        limit: Number(process.env.AI_CHAT_GUEST_RATE_LIMIT) || 25,
        windowMs: 15 * 60 * 1000,
      });
    }

    const body = await readJsonBody(req, MAX_CHAT_BODY_BYTES);
    const normalized = normalizeChatHistory(body.messages);
    if (!normalized.length || normalized[normalized.length - 1].role !== "user") {
      return sendJson(res, 400, { error: "Please enter a message to send." });
    }

    const latestUserMessage = normalized[normalized.length - 1].text;
    const priorHistory = normalized.slice(0, -1).map((m) => ({
      role: m.role,
      parts: [{ text: m.text }],
    }));

    // Derive portal, role, and search permission strictly from the verified Supabase account (or guest scope).
    const requestedPortal = String(body.portal || "").trim().toLowerCase();
    const portal = auth
      ? auth.portal
      : requestedPortal === "apply"
      ? "apply"
      : "support";
    const role = auth ? auth.role : "guest";
    const useSearch = Boolean(body.useSearch) && Boolean(auth) && portal === "staff";
    const speed = body.mode === "fast" && !useSearch ? "fast" : "general";

    const generalModel = String(process.env.GEMINI_CHAT_MODEL || "gemini-4-hydrogen").trim();
    const fastModel = String(process.env.GEMINI_FAST_MODEL || "gemini-3.5-flash-lite").trim();
    const model = useSearch ? generalModel : speed === "fast" ? fastModel : generalModel;

    const systemInstruction = buildSystemInstruction(
      portal,
      role,
      body.context,
      useSearch,
      normalized
    );

    const ai = getAiClient();
    const config = { systemInstruction };
    if (useSearch) {
      config.tools = [{ googleSearch: {} }];
    }

    const wantsStream =
      Boolean(body.stream) ||
      String(req.headers.accept || "").toLowerCase().includes("text/event-stream");

    const createChat = () =>
      ai.chats.create({
        model,
        history: priorHistory,
        config,
      });

    if (wantsStream) {
      let streamIterator;
      try {
        streamIterator = await createChat().sendMessageStream({
          message: latestUserMessage,
        });
      } catch (firstErr) {
        if (!isTransientUpstreamError(firstErr)) throw firstErr;
        await new Promise((r) => setTimeout(r, 450));
        streamIterator = await createChat().sendMessageStream({
          message: latestUserMessage,
        });
      }

      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-store, must-revalidate",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Permissions-Policy": "camera=(self), geolocation=(self), microphone=(self), payment=()",
      });

      let fullText = "";
      let sources = [];
      try {
        for await (const chunk of streamIterator) {
          const piece = typeof chunk?.text === "string" ? chunk.text : "";
          if (piece) {
            fullText += piece;
            writeSseEvent(res, { type: "delta", text: piece });
          }
          const chunkSources = extractGroundingSources(chunk);
          if (chunkSources.length) {
            sources = chunkSources;
          }
        }
        writeSseEvent(res, {
          type: "done",
          text: fullText.trim(),
          sources,
          model,
          grounded: useSearch && sources.length > 0,
        });
      } catch (streamErr) {
        const mapped = classifyGeminiClientError(streamErr);
        console.error("[API /api/ai/chat stream]", streamErr?.message || streamErr);
        writeSseEvent(res, { type: "error", error: mapped.message });
      } finally {
        if (!res.writableEnded) res.end();
      }
      return;
    }

    let response;
    try {
      response = await createChat().sendMessage({ message: latestUserMessage });
    } catch (firstErr) {
      if (!isTransientUpstreamError(firstErr)) throw firstErr;
      await new Promise((r) => setTimeout(r, 450));
      response = await createChat().sendMessage({ message: latestUserMessage });
    }

    const sources = extractGroundingSources(response);
    return sendJson(res, 200, {
      text: (response.text || "").trim(),
      sources,
      model,
      grounded: useSearch && sources.length > 0,
    });
  } catch (error) {
    return handleApiError(res, "/api/ai/chat", error);
  }
}

const VALID_ACADEMIC_AI_TASKS = new Set(["lesson_plan", "quiz", "student_insights"]);

function getAcademicAiSchema(task) {
  if (task === "lesson_plan") {
    return {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        durationMinutes: { type: Type.INTEGER },
        objectives: { type: Type.ARRAY, items: { type: Type.STRING } },
        starterActivity: { type: Type.STRING },
        teachingSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
        classActivity: { type: Type.STRING },
        homeworkIdea: { type: Type.STRING },
        differentiationTip: { type: Type.STRING },
      },
      required: [
        "title",
        "durationMinutes",
        "objectives",
        "starterActivity",
        "teachingSteps",
        "classActivity",
        "homeworkIdea",
      ],
    };
  }
  if (task === "quiz") {
    return {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        instructions: { type: Type.STRING },
        questions: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              question: { type: Type.STRING },
              type: { type: Type.STRING },
              options: { type: Type.ARRAY, items: { type: Type.STRING } },
              answer: { type: Type.STRING },
              explanation: { type: Type.STRING },
            },
            required: ["question", "type", "answer"],
          },
        },
      },
      required: ["title", "instructions", "questions"],
    };
  }
  return {
    type: Type.OBJECT,
    properties: {
      summary: { type: Type.STRING },
      strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
      focusAreas: { type: Type.ARRAY, items: { type: Type.STRING } },
      actionSteps: { type: Type.ARRAY, items: { type: Type.STRING } },
      teacherRemarkDraft: { type: Type.STRING },
      principalRemarkDraft: { type: Type.STRING },
    },
    required: [
      "summary",
      "strengths",
      "focusAreas",
      "actionSteps",
      "teacherRemarkDraft",
      "principalRemarkDraft",
    ],
  };
}

export async function handleAcademicAiToolRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    const auth = await authenticateSupabaseRequest(req);
    if (auth.portal !== "staff" || !["admin", "head_teacher", "teacher"].includes(auth.role)) {
      return sendJson(res, 403, {
        error: "AI teaching and academic insight tools are available to school staff only.",
      });
    }
    if (!isFeatureEnabled("FEATURE_AI_CHAT", false)) {
      return sendJson(res, 503, {
        error: "Optional AI teaching tools are disabled in this SchoolFlow environment.",
      });
    }

    enforceRateLimit({
      bucket: "ai-academic-user",
      key: auth.userId,
      limit: Number(process.env.AI_ACADEMIC_RATE_LIMIT) || 20,
      windowMs: 15 * 60 * 1000,
    });
    enforceRateLimit({
      bucket: "ai-academic-ip",
      key: getClientIp(req),
      limit: 60,
      windowMs: 15 * 60 * 1000,
    });

    const body = await readJsonBody(req, 64 * 1024);
    const task = String(body?.task || "").trim().toLowerCase();
    if (!VALID_ACADEMIC_AI_TASKS.has(task)) {
      return sendJson(res, 400, {
        error: "Choose a valid AI tool task: lesson_plan, quiz, or student_insights.",
      });
    }

    let prompt = "";
    if (task === "lesson_plan") {
      const subject = String(body?.subject || "").trim().slice(0, 80);
      const topic = String(body?.topic || "").trim().slice(0, 140);
      const className = String(body?.className || "").trim().slice(0, 40);
      const duration = Math.min(180, Math.max(15, Number(body?.durationMinutes) || 40));
      const curriculumNote = String(body?.curriculumNote || "Nigerian & West African school curriculum").trim().slice(0, 120);
      if (subject.length < 2 || topic.length < 2) {
        return sendJson(res, 400, { error: "Enter both a subject and a lesson topic." });
      }
      prompt = [
        `Create a practical, classroom-ready ${duration}-minute lesson plan for ${className || "the class"} in ${subject}.`,
        `Topic: ${topic}.`,
        `Curriculum alignment: ${curriculumNote}.`,
        "Keep every step concrete, age-appropriate, and directly usable by a busy classroom teacher without expensive lab materials.",
      ].join("\n");
    } else if (task === "quiz") {
      const subject = String(body?.subject || "").trim().slice(0, 80);
      const topic = String(body?.topic || "").trim().slice(0, 140);
      const className = String(body?.className || "").trim().slice(0, 40);
      const count = Math.min(12, Math.max(3, Math.round(Number(body?.questionCount) || 5)));
      const difficulty = String(body?.difficulty || "balanced").trim().slice(0, 24);
      if (subject.length < 2 || topic.length < 2) {
        return sendJson(res, 400, { error: "Enter both a subject and a topic for the quiz." });
      }
      prompt = [
        `Generate a ${count}-question ${difficulty} classroom quiz for ${className || "students"} on ${subject}: "${topic}".`,
        "Mix multiple-choice (4 clear options A–D) and short-answer questions appropriate for the grade level.",
        "Include the exact correct answer and a brief 1-sentence teacher explanation for each question.",
      ].join("\n");
    } else {
      const studentName = String(body?.studentName || "the student").trim().slice(0, 80);
      const className = String(body?.className || "").trim().slice(0, 40);
      const term = String(body?.term || "").trim().slice(0, 32);
      const academicYear = String(body?.academicYear || "").trim().slice(0, 24);
      const rawSubjects = Array.isArray(body?.subjects) ? body.subjects.slice(0, 20) : [];
      const subjects = rawSubjects
        .map((s) => ({
          subject: String(s?.subject || "").trim().slice(0, 60),
          percentage: Number.isFinite(Number(s?.percentage)) ? Math.round(Number(s.percentage) * 10) / 10 : null,
          grade: String(s?.grade || "").trim().slice(0, 8),
        }))
        .filter((s) => s.subject && s.percentage !== null);
      if (!subjects.length) {
        return sendJson(res, 400, {
          error: "At least one recorded subject result is required to generate student performance insights.",
        });
      }
      const overallAverage = Number.isFinite(Number(body?.overallAverage))
        ? Math.round(Number(body.overallAverage) * 10) / 10
        : Math.round((subjects.reduce((a, b) => a + b.percentage, 0) / subjects.length) * 10) / 10;
      const attendanceNote = String(body?.attendanceSummary || "").trim().slice(0, 120);

      prompt = [
        "Analyze ONLY the verified term scores provided below and return constructive, encouraging Nigerian/international school report insights.",
        "Never invent subjects, scores, or attendance figures that are not listed below.",
        `Student: ${studentName} (${className || "Class"}, ${term || "Current Term"} ${academicYear})`,
        `Overall Average: ${overallAverage}%`,
        attendanceNote ? `Attendance context: ${attendanceNote}` : "",
        `Recorded Subject Scores: ${JSON.stringify(subjects)}`,
        "Write concise, warm, specific teacherRemarkDraft (1–2 sentences) and principalRemarkDraft (1 sentence) suitable for an official printed report card.",
      ]
        .filter(Boolean)
        .join("\n");
    }

    const model = String(
      process.env.GEMINI_ACADEMIC_MODEL || process.env.GEMINI_CHAT_MODEL || "gemini-4-hydrogen"
    ).trim();
    const ai = getAiClient();
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction:
          "You are an experienced school curriculum specialist and academic advisor inside Mento SchoolFlow. Always return clean, accurate JSON matching the requested schema.",
        responseMimeType: "application/json",
        responseSchema: getAcademicAiSchema(task),
      },
    });

    const rawText = String(response.text || "").trim();
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return sendJson(res, 502, {
        error: "AI returned an unexpected format. Please try generating again.",
      });
    }

    return sendJson(res, 200, {
      ok: true,
      task,
      model,
      data: parsed,
    });
  } catch (error) {
    return handleApiError(res, "/api/ai/academic", error);
  }
}
