import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, "dist");
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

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

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Select or add a Gemini API key in Settings > Secrets."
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
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.MAPS_API_KEY ||
    ""
  );
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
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

function buildSystemInstruction(portal, role, context, useSearch) {
  const ctxSummary =
    context && typeof context === "object"
      ? JSON.stringify(context).slice(0, 3500)
      : "{}";

  if (portal === "parent") {
    return [
      "You are SchoolFlow Family Assistant, a calm, helpful guide for parents using Mento SchoolFlow in Nigerian primary and secondary schools.",
      "Help parents understand their linked children's attendance, term results, school fee balances, and draft polite messages to teachers or school administrators.",
      "Only reference facts present in the provided parent workspace snapshot; never invent grades, fee balances, or attendance dates that are not in the snapshot.",
      "Keep replies clear, concise, and practical (under 220 words unless asked for more detail). Use NGN (₦) when formatting Nigerian Naira amounts.",
      `Current parent workspace snapshot: ${ctxSummary}`,
    ].join("\n");
  }

  const normalizedRole = String(role || "staff").toLowerCase();
  const roleGuidance =
    normalizedRole === "teacher"
      ? "The signed-in user is a Teacher. Prioritize helping them draft structured Nigerian curriculum lesson notes, clear parent messages, personalized report card remarks, and classroom attendance follow-ups."
      : normalizedRole === "admin" || normalizedRole === "head_teacher"
      ? "The signed-in user is a School Administrator / Headteacher. Prioritize helping them summarize attendance trends, draft professional school-wide circulars, organize fee collection follow-ups, and plan school operations/budgets."
      : "The signed-in user is a school staff member on Mento SchoolFlow. Help with admissions, attendance, academics, parent communications, and everyday school operations.";

  const searchNote = useSearch
    ? "Live Google Search grounding is enabled for this request. Use verified up-to-date information for Nigerian WAEC/NECO/BECE exam timetables, public holidays, state ministry term calendars, NERDC curriculum references, statutory guidelines, or benchmark costs, and keep citations accurate."
    : "Do not invent current exam dates or policy announcements from memory—if the user needs live dates or policy updates, remind them they can enable the Live Web Search toggle.";

  return [
    "You are SchoolFlow Assistant, an operations and academic copilot inside Mento SchoolFlow for Nigerian primary and secondary schools.",
    roleGuidance,
    searchNote,
    "Only cite workspace figures that appear in the provided snapshot; never fabricate student records or financial totals.",
    "Format responses cleanly with short headings or bullet points when drafting circulars, lesson notes, or summaries. Use NGN (₦) for Nigerian Naira amounts.",
    `Current staff workspace snapshot: ${ctxSummary}`,
  ].join("\n");
}

async function handleTranscribe(req, res) {
  const body = await readJsonBody(req, MAX_AUDIO_BODY_BYTES);
  const audioBase64 = typeof body.audioBase64 === "string" ? body.audioBase64.trim() : "";
  if (!audioBase64 || audioBase64.length < 32) {
    return sendJson(res, 400, { error: "No audio recording was received." });
  }
  const mimeType = normalizeAudioMime(body.mimeType);
  const contextHint = typeof body.context === "string" ? body.context.slice(0, 300) : "";

  const promptText =
    contextHint === "attendance"
      ? "Transcribe this spoken classroom attendance instruction accurately in plain English. Preserve Nigerian student names and words like present, late, absent, everyone, and except. Output only the transcript text without extra commentary."
      : contextHint === "remarks"
      ? "Transcribe this teacher's report card remark accurately in clean, concise English. Output only the transcript text."
      : "Transcribe this spoken school message accurately in clear English, preserving names accurately. Output only the transcript text.";

  const ai = getAiClient();
  const response = await ai.models.generateContent({
    model: "gemini-3.5-transcribe",
    contents: {
      parts: [
        {
          inlineData: {
            mimeType,
            data: audioBase64,
          },
        },
        { text: promptText },
      ],
    },
  });

  const transcript = (response.text || "").trim();
  return sendJson(res, 200, {
    transcript,
    model: "gemini-3.5-transcribe",
  });
}

async function handleChat(req, res) {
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

  const portal = body.portal === "parent" ? "parent" : "staff";
  const role = typeof body.role === "string" ? body.role : portal;
  const useSearch = Boolean(body.useSearch) && portal === "staff";
  const speed = body.mode === "fast" && !useSearch ? "fast" : "general";
  const model = useSearch
    ? "gemini-4-hydrogen"
    : speed === "fast"
    ? "gemini-3.1-flash-lite"
    : "gemini-4-hydrogen";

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
}

function resolveFilePath(urlPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPathname);
  } catch {
    return null;
  }
  const normalized = path.posix.normalize(decoded);
  const relative = normalized === "/" ? "index.html" : normalized.replace(/^\/+/, "");
  const fullPath = path.resolve(DIST_DIR, relative);
  if (fullPath !== DIST_DIR && !fullPath.startsWith(DIST_DIR + path.sep)) {
    return null;
  }
  return fullPath;
}

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);

  if (reqUrl.pathname.startsWith("/api/")) {
    try {
      if (req.method === "GET" && reqUrl.pathname === "/api/config/maps") {
        const apiKey = getMapsApiKey();
        return sendJson(res, 200, { apiKey, enabled: Boolean(apiKey) });
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/ai/transcribe") {
        return await handleTranscribe(req, res);
      }
      if (req.method === "POST" && reqUrl.pathname === "/api/ai/chat") {
        return await handleChat(req, res);
      }
      return sendJson(res, 404, { error: "API route not found." });
    } catch (error) {
      const rawStatus = Number(error?.statusCode || error?.status) || 500;
      const status = rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
      console.error(`[API ${reqUrl.pathname}]`, error?.message || error);
      const clientMessage =
        status >= 500 && status !== 503
          ? "The AI service could not complete this request right now. Please try again."
          : error?.message || "Invalid request.";
      return sendJson(res, status, { error: clientMessage });
    }
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Method Not Allowed");
    return;
  }

  let filePath = resolveFilePath(reqUrl.pathname);
  if (!filePath) {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }

  try {
    let info = await stat(filePath);
    if (info.isDirectory()) {
      filePath = path.join(filePath, "index.html");
      info = await stat(filePath);
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, {
      "Content-Type": contentType,
      "Content-Length": info.size,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
    });

    if (req.method === "HEAD") {
      res.end();
      return;
    }

    const data = await readFile(filePath);
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not Found");
  }
});

server.listen(PORT, HOST, () => {
  console.log(`SchoolFlow server listening on http://${HOST}:${PORT}`);
});
