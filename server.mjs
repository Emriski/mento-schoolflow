import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  handleAcademicAiToolRequest,
  handleChatRequest,
  handleFeaturesConfigRequest,
  handleMapsConfigRequest,
  handleTranscribeRequest,
  sendJson,
} from "./api/_lib/gemini.js";
import {
  handleBankTransferApproveRequest,
  handleBankTransferSubmitRequest,
  handleBillingCheckoutRequest,
  handleBillingStatusRequest,
  handleBillingVerifyRequest,
  handlePaystackWebhookRequest,
  handlePlatformBillingQueueRequest,
} from "./api/_lib/billing.js";
import { handleAcademicsBoardRequest } from "./api/_lib/academics-board.js";
import { handleFeeTransferProofRequest } from "./api/_lib/fees-proof.js";
import {
  handlePublicApplyRequest,
  handlePublicSchoolInfoRequest,
} from "./api/_lib/public-admissions.js";
import { handleMeetingsRequest } from "./api/_lib/meetings.js";
import { handleAnnouncementsRequest } from "./api/_lib/announcements.js";
import { handleSchoolBrandingRequest } from "./api/_lib/school-branding.js";
import { handleClassesManageRequest } from "./api/_lib/classes-manage.js";
import { handleFinanceReconciliationRequest } from "./api/_lib/finance-reconciliation.js";
import { handleFinanceDiscountsRequest } from "./api/_lib/finance-discounts.js";
import {
  handleAdmissionNumberConfigRequest,
  handleRegisterStudentRequest,
} from "./api/_lib/admission-numbers.js";
import { handleAttendanceAlertsRequest } from "./api/_lib/attendance-alerts.js";
import { handleLearnRequest } from "./api/_lib/learn.js";
import { handleStudentDashboardRequest } from "./api/_lib/student-dashboard.js";
import { handleNotificationsRequest } from "./api/_lib/notifications.js";
import { handleRadioRequest } from "./api/_lib/radio.js";
import { handleDailyPlannerRequest } from "./api/_lib/daily-planner.js";
import { handleCalendarRequest } from "./api/_lib/calendar.js";
import { handleReportCardsRequest } from "./api/_lib/report-cards.js";
import { handleFinanceSettingsRequest } from "./api/_lib/finance-settings.js";
import { blockReadOnlyPreviewMutation } from "./api/_lib/preview-guard.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, "dist");
const requestedPort = Number(process.env.PORT);
const nginxPort = Number(process.env.NGINX_PORT);
const PORT =
  Number.isFinite(requestedPort) && requestedPort > 0 && requestedPort !== nginxPort
    ? requestedPort
    : Number(process.env.DEFAULT_APP_PORT) || 3000;
const HOST = "0.0.0.0";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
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

const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((err) => {
    console.error("[SchoolFlow server] Unhandled request error:", err?.message || err);
    if (!res.headersSent) {
      try {
        sendJson(res, 500, { error: "Internal server error." });
      } catch {
        res.destroy();
      }
    } else if (!res.writableEnded) {
      res.end();
    }
  });
});

async function handleRequest(req, res) {
  let reqUrl;
  try {
    const rawHost = String(req.headers.host || "localhost").split(",")[0].trim() || "localhost";
    reqUrl = new URL(req.url || "/", `http://${rawHost}`);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Bad Request");
    return;
  }

  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Cache-Control": "no-store" });
    res.end();
    return;
  }

  if (reqUrl.pathname.startsWith("/api/")) {
    if (reqUrl.pathname === "/api/config/features") {
      return await handleFeaturesConfigRequest(req, res);
    }
    if (reqUrl.pathname === "/api/config/maps") {
      return await handleMapsConfigRequest(req, res);
    }
    const allowReadMethods =
      reqUrl.pathname === "/api/billing/status" ||
      reqUrl.pathname === "/api/billing/platform-queue" ||
      reqUrl.pathname === "/api/academics/board" ||
      reqUrl.pathname === "/api/fees/transfer-proof" ||
      reqUrl.pathname === "/api/admissions/public-school" ||
      reqUrl.pathname === "/api/meetings" ||
      reqUrl.pathname === "/api/announcements" ||
      reqUrl.pathname === "/api/school/branding" ||
      reqUrl.pathname === "/api/finance/reconciliation" ||
      reqUrl.pathname === "/api/finance/discounts" ||
      reqUrl.pathname === "/api/finance/settings" ||
      reqUrl.pathname === "/api/settings/admission-numbers" ||
      reqUrl.pathname === "/api/attendance/absent-alerts" ||
      reqUrl.pathname === "/api/learn" ||
      reqUrl.pathname === "/api/student/dashboard" ||
      reqUrl.pathname === "/api/notifications" ||
      reqUrl.pathname === "/api/radio" ||
      reqUrl.pathname === "/api/daily-planner" ||
      reqUrl.pathname === "/api/calendar" ||
      reqUrl.pathname === "/api/report-cards";
    if (blockReadOnlyPreviewMutation(req, res, { allowReadMethods })) {
      return;
    }
    if (reqUrl.pathname === "/api/ai/transcribe") {
      return await handleTranscribeRequest(req, res);
    }
    if (reqUrl.pathname === "/api/ai/chat") {
      return await handleChatRequest(req, res);
    }
    if (reqUrl.pathname === "/api/ai/academic") {
      return await handleAcademicAiToolRequest(req, res);
    }
    if (reqUrl.pathname === "/api/billing/status") {
      return await handleBillingStatusRequest(req, res);
    }
    if (reqUrl.pathname === "/api/billing/checkout") {
      return await handleBillingCheckoutRequest(req, res);
    }
    if (reqUrl.pathname === "/api/billing/verify") {
      return await handleBillingVerifyRequest(req, res);
    }
    if (reqUrl.pathname === "/api/billing/webhook") {
      return await handlePaystackWebhookRequest(req, res);
    }
    if (reqUrl.pathname === "/api/billing/bank-transfer") {
      return await handleBankTransferSubmitRequest(req, res);
    }
    if (reqUrl.pathname === "/api/billing/approve") {
      return await handleBankTransferApproveRequest(req, res);
    }
    if (reqUrl.pathname === "/api/billing/platform-queue") {
      return await handlePlatformBillingQueueRequest(req, res);
    }
    if (reqUrl.pathname === "/api/academics/board") {
      return await handleAcademicsBoardRequest(req, res);
    }
    if (reqUrl.pathname === "/api/fees/transfer-proof") {
      return await handleFeeTransferProofRequest(req, res);
    }
    if (reqUrl.pathname === "/api/admissions/public-school") {
      return await handlePublicSchoolInfoRequest(req, res);
    }
    if (reqUrl.pathname === "/api/admissions/public-apply") {
      return await handlePublicApplyRequest(req, res);
    }
    if (reqUrl.pathname === "/api/meetings") {
      return await handleMeetingsRequest(req, res);
    }
    if (reqUrl.pathname === "/api/announcements") {
      return await handleAnnouncementsRequest(req, res);
    }
    if (reqUrl.pathname === "/api/school/branding") {
      return await handleSchoolBrandingRequest(req, res);
    }
    if (reqUrl.pathname === "/api/classes/manage") {
      return await handleClassesManageRequest(req, res);
    }
    if (reqUrl.pathname === "/api/finance/reconciliation") {
      return await handleFinanceReconciliationRequest(req, res);
    }
    if (reqUrl.pathname === "/api/finance/discounts") {
      return await handleFinanceDiscountsRequest(req, res);
    }
    if (reqUrl.pathname === "/api/finance/settings") {
      return await handleFinanceSettingsRequest(req, res);
    }
    if (reqUrl.pathname === "/api/settings/admission-numbers") {
      return await handleAdmissionNumberConfigRequest(req, res);
    }
    if (reqUrl.pathname === "/api/admissions/register-student") {
      return await handleRegisterStudentRequest(req, res);
    }
    if (reqUrl.pathname === "/api/attendance/absent-alerts") {
      return await handleAttendanceAlertsRequest(req, res);
    }
    if (reqUrl.pathname === "/api/learn") {
      return await handleLearnRequest(req, res);
    }
    if (reqUrl.pathname === "/api/student/dashboard") {
      return await handleStudentDashboardRequest(req, res);
    }
    if (reqUrl.pathname === "/api/notifications") {
      return await handleNotificationsRequest(req, res);
    }
    if (reqUrl.pathname === "/api/radio") {
      return await handleRadioRequest(req, res);
    }
    if (reqUrl.pathname === "/api/daily-planner") {
      return await handleDailyPlannerRequest(req, res);
    }
    if (reqUrl.pathname === "/api/calendar") {
      return await handleCalendarRequest(req, res);
    }
    if (reqUrl.pathname === "/api/report-cards") {
      return await handleReportCardsRequest(req, res);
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
      "Permissions-Policy": "camera=(self), geolocation=(self), microphone=(self), payment=()",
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
}

server.on("clientError", (err, socket) => {
  if (err?.code === "ECONNRESET" || !socket.writable) return;
  socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
});

let listenRetries = 0;
server.on("error", (err) => {
  if (err?.code === "EADDRINUSE" && listenRetries < 8) {
    listenRetries += 1;
    setTimeout(() => {
      server.listen(PORT, HOST);
    }, 300);
    return;
  }
  console.error("[SchoolFlow server] Server error:", err?.message || err);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`SchoolFlow server listening on http://${HOST}:${PORT}`);
});

function shutdown() {
  if (typeof server.closeIdleConnections === "function") {
    server.closeIdleConnections();
  }
  if (typeof server.closeAllConnections === "function") {
    server.closeAllConnections();
  }
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
