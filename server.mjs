import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  handleChatRequest,
  handleFeaturesConfigRequest,
  handleMapsConfigRequest,
  handleTranscribeRequest,
  sendJson,
} from "./api/_lib/gemini.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, "dist");
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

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
    if (reqUrl.pathname === "/api/config/features") {
      return await handleFeaturesConfigRequest(req, res);
    }
    if (reqUrl.pathname === "/api/config/maps") {
      return await handleMapsConfigRequest(req, res);
    }
    if (reqUrl.pathname === "/api/ai/transcribe") {
      return await handleTranscribeRequest(req, res);
    }
    if (reqUrl.pathname === "/api/ai/chat") {
      return await handleChatRequest(req, res);
    }
    return sendJson(res, 404, { error: "API route not found." });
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
