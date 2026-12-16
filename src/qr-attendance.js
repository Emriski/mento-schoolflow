// SchoolFlow Camera-Based QR Code Attendance & Instant Gate Check-In Engine
// 100% client-side, zero-cost, cross-browser (Chrome, Safari iOS, Firefox, Edge).
// Supports both school-wide Instant Gate Check-In (all classes) and single-class
// roll call, automatic late-cutoff classification, live QR bounding-box overlay,
// hardware BarcodeDetector fast-path with jsQR fallback, and torch/flashlight control.

import jsQR from "jsqr";
import QRCode from "qrcode";
import {
  acquireCameraStream,
  getOppositeCameraFacingMode,
  normalizeCameraFacingMode,
} from "./id-card-scanner.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const DEFAULT_GATE_LATE_CUTOFF = "08:00";

export function normalizeGateCutoffTime(value, fallback = DEFAULT_GATE_LATE_CUTOFF) {
  const cleaned = String(value || "").trim();
  if (HHMM_RE.test(cleaned)) return cleaned;
  return HHMM_RE.test(fallback) ? fallback : DEFAULT_GATE_LATE_CUTOFF;
}

/**
 * Resolves attendance status ("present" | "late") for a gate or classroom QR scan.
 * In "auto" mode, arrivals before the school cutoff (HH:MM) are marked "present"
 * and arrivals at/after the cutoff are marked "late".
 */
export function resolveGateCheckinStatus({
  mode = "auto",
  lateCutoffTime = DEFAULT_GATE_LATE_CUTOFF,
  now = new Date(),
} = {}) {
  const normalizedMode = String(mode || "auto").trim().toLowerCase();
  if (normalizedMode === "present") {
    return { status: "present", reason: "manual_present", cutoff: normalizeGateCutoffTime(lateCutoffTime) };
  }
  if (normalizedMode === "late") {
    return { status: "late", reason: "manual_late", cutoff: normalizeGateCutoffTime(lateCutoffTime) };
  }
  const cutoff = normalizeGateCutoffTime(lateCutoffTime);
  const [cutH, cutM] = cutoff.split(":").map(Number);
  const dt = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const currentMins = dt.getHours() * 60 + dt.getMinutes();
  const cutoffMins = cutH * 60 + cutM;
  const isLate = currentMins >= cutoffMins;
  return {
    status: isLate ? "late" : "present",
    reason: isLate ? "after_cutoff" : "on_time",
    cutoff,
  };
}

/**
 * Computes summary counts for an active gate or classroom QR check-in session.
 */
export function computeGateSessionStats(scans = []) {
  const list = Array.isArray(scans) ? scans : [];
  let presentCount = 0;
  let lateCount = 0;
  const classNames = new Set();
  for (const item of list) {
    if (!item || item.undone) continue;
    if (item.tone === "late" || item.status === "late") lateCount += 1;
    else presentCount += 1;
    if (item.className) classNames.add(String(item.className));
  }
  return {
    total: presentCount + lateCount,
    presentCount,
    lateCount,
    uniqueClassesCount: classNames.size,
  };
}

/**
 * Formats gate check-in session rows into RFC-4180 CSV with formula-injection protection.
 */
export function buildGateCheckinCsv(scans = [], { schoolName = "SchoolFlow", date = "" } = {}) {
  const safeCell = (val) => {
    let s = String(val ?? "").replace(/\r?\n/g, " ").trim();
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const header = ["School", "Date", "Time", "Student Name", "Admission ID", "Class", "Status", "Source"];
  const rows = [header.map(safeCell).join(",")];
  for (const item of Array.isArray(scans) ? scans : []) {
    if (!item || item.undone) continue;
    rows.push(
      [
        schoolName,
        item.date || date,
        item.time || "",
        item.name || "",
        item.studentCode || "",
        item.className || "",
        item.badge || item.status || "Present",
        item.source || "camera",
      ]
        .map(safeCell)
        .join(",")
    );
  }
  return rows.join("\r\n");
}

export function buildStudentQrPayload(student) {
  if (!student?.id) return "";
  return `SF1:${String(student.id).trim()}`;
}

export function decodeStudentQrPayload(rawValue) {
  const raw = String(rawValue || "").trim();
  if (!raw) return null;

  // Format 1: Compact SchoolFlow badge payload "SF1:<student-uuid>"
  if (/^SF1:/i.test(raw)) {
    const rest = raw.slice(4).trim();
    const firstToken = rest.split(/[|\s,;]/)[0].trim();
    if (UUID_RE.test(firstToken)) {
      return { studentId: firstToken.toLowerCase(), studentCode: "", raw };
    }
    if (firstToken) {
      return { studentId: "", studentCode: firstToken, raw };
    }
  }

  // Format 2: JSON payload { sf: 1, sid: "...", code: "..." }
  if (raw.startsWith("{") && raw.endsWith("}")) {
    try {
      const parsed = JSON.parse(raw);
      const sid = String(parsed?.sid || parsed?.student_id || parsed?.id || "").trim();
      const code = String(parsed?.code || parsed?.student_code || "").trim();
      if (UUID_RE.test(sid) || code) {
        return {
          studentId: UUID_RE.test(sid) ? sid.toLowerCase() : "",
          studentCode: code,
          raw,
        };
      }
    } catch {
      // Fall through to plain-text parsing
    }
  }

  // Format 3: Bare student UUID
  if (UUID_RE.test(raw)) {
    return { studentId: raw.toLowerCase(), studentCode: "", raw };
  }

  // Format 4: Plain admission number / student_code (works with existing school ID cards & USB scanners)
  return { studentId: "", studentCode: raw, raw };
}

export function matchStudentFromQr(rawValue, classStudents, allStudents, { scope = "class" } = {}) {
  const decoded = decodeStudentQrPayload(rawValue);
  if (!decoded) return { status: "invalid", decoded: null, student: null };

  const normCode = decoded.studentCode.trim().toLowerCase();
  const findIn = (list) => {
    if (!Array.isArray(list)) return null;
    if (decoded.studentId) {
      const byId = list.find((s) => String(s.id || "").toLowerCase() === decoded.studentId);
      if (byId) return byId;
    }
    if (normCode) {
      const byCode = list.find(
        (s) => String(s.student_code || "").trim().toLowerCase() === normCode
      );
      if (byCode) return byCode;
    }
    return null;
  };

  if (scope === "gate") {
    const inSchool = findIn(allStudents) || findIn(classStudents);
    if (inSchool) {
      return { status: "matched", decoded, student: inSchool };
    }
    return { status: "not_found", decoded, student: null };
  }

  const inClass = findIn(classStudents);
  if (inClass) {
    return { status: "matched", decoded, student: inClass };
  }
  const inSchool = findIn(allStudents);
  if (inSchool) {
    return { status: "wrong_class", decoded, student: inSchool };
  }
  return { status: "not_found", decoded, student: null };
}

let sharedAudioCtx = null;
export function playScanTone(kind = "success") {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!sharedAudioCtx) sharedAudioCtx = new AudioCtx();
    if (sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume().catch(() => {});
    }
    const now = sharedAudioCtx.currentTime;
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);

    if (kind === "success") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(784, now);
      osc.frequency.setValueAtTime(1046.5, now + 0.065);
      gain.gain.setValueAtTime(0.08, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.start(now);
      osc.stop(now + 0.2);
    } else if (kind === "info") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(620, now);
      gain.gain.setValueAtTime(0.055, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.start(now);
      osc.stop(now + 0.13);
    } else {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.setValueAtTime(220, now + 0.09);
      gain.gain.setValueAtTime(0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      osc.start(now);
      osc.stop(now + 0.25);
    }
  } catch {
    // Audio feedback is optional; ignore autoplay restrictions gracefully
  }
}

export async function generateStudentQrDataUrl(student) {
  const payload = buildStudentQrPayload(student);
  if (!payload) return "";
  return QRCode.toDataURL(payload, {
    width: 240,
    margin: 1,
    errorCorrectionLevel: "M",
    color: {
      dark: "#0f172a",
      light: "#ffffff",
    },
  });
}

export async function decodeQrFromImageFile(file) {
  if (!file || !String(file.type || "").startsWith("image/")) {
    throw new Error("Choose a valid PNG, JPG, or WebP photo containing a QR badge.");
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Could not decode the selected image."));
      img.onload = () => {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) {
          reject(new Error("Image processing is unavailable in this browser."));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const found = jsQR(imageData.data, w, h, { inversionAttempts: "attemptBoth" });
        if (!found?.data) {
          reject(new Error("No QR code detected in that image. Try a clearer, well-lit photo."));
          return;
        }
        resolve(found.data);
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

function drawQrDetectionOverlay(overlayCanvas, corners, srcWidth, srcHeight, isMirrored = false) {
  if (!overlayCanvas || !corners || corners.length < 4 || !srcWidth || !srcHeight) return;
  const rect = overlayCanvas.getBoundingClientRect();
  const cw = Math.max(1, Math.round(rect.width || overlayCanvas.clientWidth || 320));
  const ch = Math.max(1, Math.round(rect.height || overlayCanvas.clientHeight || 240));
  if (overlayCanvas.width !== cw || overlayCanvas.height !== ch) {
    overlayCanvas.width = cw;
    overlayCanvas.height = ch;
  }
  const octx = overlayCanvas.getContext("2d");
  if (!octx) return;
  octx.clearRect(0, 0, cw, ch);

  // Compute object-fit: cover mapping from source frame to viewport box
  const scale = Math.max(cw / srcWidth, ch / srcHeight);
  const drawW = srcWidth * scale;
  const drawH = srcHeight * scale;
  const offsetX = (cw - drawW) / 2;
  const offsetY = (ch - drawH) / 2;

  const mapPt = (pt) => {
    const px = offsetX + pt.x * scale;
    const py = offsetY + pt.y * scale;
    return { x: isMirrored ? cw - px : px, y: py };
  };
  const pts = corners.map(mapPt);

  octx.save();
  octx.beginPath();
  octx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i += 1) {
    octx.lineTo(pts[i].x, pts[i].y);
  }
  octx.closePath();
  octx.fillStyle = "rgba(22, 163, 74, 0.18)";
  octx.fill();
  octx.lineWidth = 3;
  octx.strokeStyle = "#22c55e";
  octx.lineJoin = "round";
  octx.stroke();
  octx.restore();
}

function clearQrDetectionOverlay(overlayCanvas) {
  if (!overlayCanvas) return;
  const octx = overlayCanvas.getContext("2d");
  if (octx) octx.clearRect(0, 0, overlayCanvas.width || 1, overlayCanvas.height || 1);
}

export function createCameraQrScanner({ videoEl, overlayCanvasEl = null, onDecode, onStateChange }) {
  let stream = null;
  let rafId = null;
  let running = false;
  let switching = false;
  let facingMode = "environment";
  let activeDeviceId = "";
  let cameraCount = 0;
  let torchSupported = false;
  let torchEnabled = false;
  let lastTick = 0;
  let frameCount = 0;
  let nativeDetectInFlight = false;
  let overlayClearTimer = null;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  let nativeDetector = null;
  if (typeof window !== "undefined" && typeof window.BarcodeDetector === "function") {
    try {
      nativeDetector = new window.BarcodeDetector({ formats: ["qr_code"] });
    } catch {
      nativeDetector = null;
    }
  }

  function emitState(state, message = "") {
    if (typeof onStateChange === "function") {
      onStateChange({
        state,
        message,
        facingMode,
        activeDeviceId,
        cameraCount,
        running,
        switching,
        torchSupported,
        torchEnabled,
      });
    }
  }

  function clearOverlayNow() {
    if (overlayClearTimer) {
      clearTimeout(overlayClearTimer);
      overlayClearTimer = null;
    }
    clearQrDetectionOverlay(overlayCanvasEl);
  }

  function flashDetectionPolygon(corners, srcW, srcH) {
    if (!overlayCanvasEl || !corners || corners.length < 4) return;
    drawQrDetectionOverlay(overlayCanvasEl, corners, srcW, srcH, facingMode === "user");
    if (overlayClearTimer) clearTimeout(overlayClearTimer);
    overlayClearTimer = setTimeout(() => {
      clearQrDetectionOverlay(overlayCanvasEl);
      overlayClearTimer = null;
    }, 620);
  }

  function stopTracksOnly() {
    running = false;
    torchEnabled = false;
    torchSupported = false;
    clearOverlayNow();
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (stream) {
      stream.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      stream = null;
    }
    if (videoEl) {
      try {
        videoEl.pause();
        videoEl.srcObject = null;
      } catch {
        // ignore
      }
    }
  }

  function stop() {
    switching = false;
    stopTracksOnly();
    emitState("stopped", "Camera paused.");
  }

  function scanLoop(ts) {
    if (!running) return;
    rafId = requestAnimationFrame(scanLoop);
    if (ts - lastTick < 90) return; // ~11 scans/sec — fast and battery-friendly
    lastTick = ts;

    if (!videoEl || !ctx || videoEl.readyState < 2) return;
    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    if (!vw || !vh) return;

    // Hardware-accelerated BarcodeDetector fast-path when available
    if (nativeDetector && !nativeDetectInFlight && frameCount % 2 === 0) {
      nativeDetectInFlight = true;
      frameCount += 1;
      nativeDetector
        .detect(videoEl)
        .then((codes) => {
          nativeDetectInFlight = false;
          if (!running || !Array.isArray(codes) || !codes.length) return;
          const first = codes.find((c) => c && c.rawValue);
          if (!first) return;
          if (Array.isArray(first.cornerPoints) && first.cornerPoints.length >= 4) {
            flashDetectionPolygon(first.cornerPoints, vw, vh);
          }
          if (typeof onDecode === "function") onDecode(first.rawValue);
        })
        .catch(() => {
          nativeDetectInFlight = false;
          nativeDetector = null; // Seamlessly fall back to jsQR if runtime rejects native detect
        });
      return;
    }

    // Cross-browser jsQR frame decode (Safari iOS, Firefox, Edge, Chrome)
    const maxDim = 640;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const w = Math.max(1, Math.round(vw * scale));
    const h = Math.max(1, Math.round(vh * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.drawImage(videoEl, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    frameCount += 1;
    const result = jsQR(imgData.data, w, h, {
      inversionAttempts: frameCount % 4 === 0 ? "attemptBoth" : "dontInvert",
    });
    if (result?.data) {
      if (result.location) {
        const loc = result.location;
        flashDetectionPolygon(
          [loc.topLeftCorner, loc.topRightCorner, loc.bottomRightCorner, loc.bottomLeftCorner],
          w,
          h
        );
      }
      if (typeof onDecode === "function") onDecode(result.data);
    }
  }

  async function start(preferredFacing = facingMode, { preferSwitch = false } = {}) {
    const prevDeviceId = activeDeviceId;
    const requested = normalizeCameraFacingMode(preferredFacing);
    stopTracksOnly();
    facingMode = requested;

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== "function") {
      switching = false;
      emitState(
        "unavailable",
        "Live camera access requires a secure browser context (HTTPS) with a camera. You can still upload a QR photo or scan with a handheld USB/keyboard scanner below."
      );
      return false;
    }

    emitState(
      "starting",
      preferSwitch
        ? `Switching to ${requested === "user" ? "front" : "rear"} camera…`
        : "Requesting camera access…"
    );
    try {
      const acquired = await acquireCameraStream({
        facingMode: requested,
        currentDeviceId: prevDeviceId,
        preferSwitch,
      });
      stream = acquired.stream;
      facingMode = acquired.facingMode;
      activeDeviceId = acquired.activeDeviceId;
      cameraCount = acquired.cameraCount;

      const videoTrack = stream?.getVideoTracks?.()?.[0] || null;
      const caps = typeof videoTrack?.getCapabilities === "function" ? videoTrack.getCapabilities() : null;
      torchSupported = Boolean(caps && caps.torch);
      torchEnabled = false;

      if (!videoEl) {
        stop();
        return false;
      }
      videoEl.srcObject = stream;
      videoEl.setAttribute("playsinline", "true");
      videoEl.muted = true;
      await videoEl.play();
      switching = false;
      running = true;
      emitState("scanning", "Camera live — hold a student QR badge steady inside the frame.");
      rafId = requestAnimationFrame(scanLoop);
      return true;
    } catch (err) {
      switching = false;
      stopTracksOnly();
      let friendly =
        "Could not start the camera. You can scan from a photo or type/scan the badge code below.";
      if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
        friendly =
          "Camera permission was denied. Allow camera access in your browser bar, or use Photo Scan / Badge Code input below.";
      } else if (err?.name === "NotFoundError" || err?.name === "DevicesNotFoundError") {
        friendly =
          "No camera was detected on this device. Use Photo Scan or type/scan the student's badge code below.";
      }
      emitState("error", friendly);
      return false;
    }
  }

  async function toggleCamera() {
    if (switching) return false;
    switching = true;
    const next = getOppositeCameraFacingMode(facingMode);
    return start(next, { preferSwitch: true });
  }

  async function toggleTorch() {
    if (!running || !stream || !torchSupported) return false;
    const videoTrack = stream.getVideoTracks?.()?.[0];
    if (!videoTrack || typeof videoTrack.applyConstraints !== "function") return false;
    const nextTorch = !torchEnabled;
    try {
      await videoTrack.applyConstraints({ advanced: [{ torch: nextTorch }] });
      torchEnabled = nextTorch;
      emitState("scanning", nextTorch ? "Flashlight on — scanning student badges." : "Camera live — hold a student QR badge steady inside the frame.");
      return torchEnabled;
    } catch {
      torchSupported = false;
      torchEnabled = false;
      emitState("scanning", "Camera live — hold a student QR badge steady inside the frame.");
      return false;
    }
  }

  return {
    start,
    stop,
    toggleCamera,
    toggleTorch,
    isRunning: () => running,
    getFacingMode: () => facingMode,
    getCameraCount: () => cameraCount,
    isTorchSupported: () => torchSupported,
    isTorchEnabled: () => torchEnabled,
  };
}

export function printHtmlInHiddenIframe(documentTitle, stylesCss, bodyHtml) {
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return false;
  }

  const safeTitle = String(documentTitle || "SchoolFlow QR Badges").replace(/[<>&]/g, "");
  doc.open();
  doc.write(
    `<!doctype html><html><head><meta charset="utf-8"><title>${safeTitle}</title><style>${stylesCss}</style></head><body>${bodyHtml}</body></html>`
  );
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => iframe.remove(), 1200);
    }
  };

  // Wait briefly for embedded data-URI QR images to finish layout before printing
  setTimeout(triggerPrint, 250);
  return true;
}
