// Shared server-side handlers for /api/ai/chat, /api/ai/transcribe, and /api/config/maps.
// Used identically by Vercel Serverless Functions (/api/*) and local Node dev (server.mjs).

import { GoogleGenAI } from "@google/genai";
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
  return {
    aiChat: isFeatureEnabled("FEATURE_AI_CHAT", false) && hasGeminiKey,
    aiTranscribe: isFeatureEnabled("FEATURE_AI_TRANSCRIBE", false) && hasGeminiKey,
    maps: isFeatureEnabled("FEATURE_MAPS", false) && hasMapsKey,
  };
}

function getAiClient() {
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Add a Gemini API key in your server environment settings."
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

function buildSystemInstruction(portal, role, context, useSearch) {
  const safeContext =
    context && typeof context === "object"
      ? { ...context, role }
      : { role };
  const ctxSummary = JSON.stringify(safeContext).slice(0, 3500);
  const currencyNote = buildCurrencyNote(safeContext);

  if (portal === "parent") {
    return [
      "You are SchoolFlow Family Assistant, a calm, helpful guide for parents using Mento SchoolFlow.",
      "Help parents understand their linked children's attendance, term results, school fee balances, and draft polite messages to teachers or school administrators.",
      "Only reference facts present in the provided parent workspace snapshot; never invent grades, fee balances, or attendance dates that are not in the snapshot.",
      `Keep replies clear, concise, and practical (under 220 words unless asked for more detail). ${currencyNote}`,
      `Current parent workspace snapshot: ${ctxSummary}`,
    ].join("\n");
  }

  const normalizedRole = String(role || "staff").toLowerCase();
  const roleGuidance =
    normalizedRole === "teacher"
      ? "The signed-in user is a Teacher. Prioritize helping them draft structured curriculum lesson notes, clear parent messages, personalized report card remarks, and classroom attendance follow-ups."
      : normalizedRole === "admin" || normalizedRole === "head_teacher"
      ? "The signed-in user is a School Administrator / Headteacher. Prioritize helping them summarize attendance trends, draft professional school-wide circulars, organize fee collection follow-ups, and plan school operations/budgets."
      : "The signed-in user is a school staff member on Mento SchoolFlow. Help with admissions, attendance, academics, parent communications, and everyday school operations.";

  const searchNote = useSearch
    ? "Live Google Search grounding is enabled for this request. Use verified up-to-date information for exam timetables, public holidays, ministry term calendars, curriculum references, statutory guidelines, or benchmark costs, and keep citations accurate."
    : "Do not invent current exam dates or policy announcements from memory—if the user needs live dates or policy updates, remind them they can enable the Live Web Search toggle.";

  return [
    "You are SchoolFlow Assistant, an operations and academic copilot inside Mento SchoolFlow.",
    roleGuidance,
    searchNote,
    "Only cite workspace figures that appear in the provided snapshot; never fabricate student records or financial totals.",
    `Format responses cleanly with short headings or bullet points when drafting circulars, lesson notes, or summaries. ${currencyNote}`,
    `Current staff workspace snapshot: ${ctxSummary}`,
  ].join("\n");
}

function handleApiError(res, routeLabel, error) {
  const rawStatus = Number(error?.statusCode || error?.status) || 500;
  const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
  console.error(`[API ${routeLabel}]`, error?.message || error);

  const extraHeaders = {};
  if (status === 429 && error?.retryAfterSec) {
    extraHeaders["Retry-After"] = String(error.retryAfterSec);
  }

  const clientMessage =
    status >= 500 && status !== 503
      ? "The service could not complete this request right now. Please try again."
      : error?.message || "Invalid request.";
  return sendJson(res, status, { error: clientMessage }, extraHeaders);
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

export async function handleChatRequest(req, res) {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed." });
  }
  try {
    if (!isFeatureEnabled("FEATURE_AI_CHAT", false)) {
      return sendJson(res, 503, { error: "SchoolFlow Assistant is currently disabled." });
    }
    const auth = await authenticateSupabaseRequest(req);
    enforceRateLimit({
      bucket: "ai-chat-user",
      key: auth.userId,
      limit: Number(process.env.AI_CHAT_RATE_LIMIT) || 30,
      windowMs: 15 * 60 * 1000,
    });
    enforceRateLimit({
      bucket: "ai-chat-ip",
      key: getClientIp(req),
      limit: 90,
      windowMs: 15 * 60 * 1000,
    });

    const body = await readJsonBody(req, MAX_CHAT_BODY_BYTES);
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const messages = rawMessages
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
        parts: [{ text: m.text.trim().slice(0, 4000) }],
      }));

    if (!messages.length || messages[messages.length - 1].role !== "user") {
      return sendJson(res, 400, { error: "Please enter a message to send." });
    }

    // Derive portal, role, and search permission strictly from the verified Supabase account.
    const portal = auth.portal;
    const role = auth.role;
    const useSearch = Boolean(body.useSearch) && portal === "staff";
    const speed = body.mode === "fast" && !useSearch ? "fast" : "general";

    const generalModel = String(process.env.GEMINI_CHAT_MODEL || "gemini-4-hydrogen").trim();
    const fastModel = String(process.env.GEMINI_FAST_MODEL || "gemini-3.1-flash-lite").trim();
    const model = useSearch ? generalModel : speed === "fast" ? fastModel : generalModel;

    const systemInstruction = buildSystemInstruction(
      portal,
      role,
      body.context,
      useSearch
    );

    const ai = getAiClient();
    const config = { systemInstruction };
    if (useSearch) {
      config.tools = [{ googleSearch: {} }];
    }

    const response = await ai.models.generateContent({
      model,
      contents: messages,
      config,
    });

    const rawChunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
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
