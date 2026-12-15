// SchoolFlow QR Code Attendance Scanner & Printable Student QR Badges
// 100% client-side, zero-cost, cross-browser (Chrome, Safari iOS, Firefox, Edge).

import jsQR from "jsqr";
import QRCode from "qrcode";
import {
  acquireCameraStream,
  getOppositeCameraFacingMode,
  normalizeCameraFacingMode,
} from "./id-card-scanner.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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

export function matchStudentFromQr(rawValue, classStudents, allStudents) {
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

export function createCameraQrScanner({ videoEl, onDecode, onStateChange }) {
  let stream = null;
  let rafId = null;
  let running = false;
  let switching = false;
  let facingMode = "environment";
  let activeDeviceId = "";
  let cameraCount = 0;
  let lastTick = 0;
  let frameCount = 0;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

  function emitState(state, message = "") {
    if (typeof onStateChange === "function") {
      onStateChange({ state, message, facingMode, activeDeviceId, cameraCount, running, switching });
    }
  }

  function stopTracksOnly() {
    running = false;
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

    // Downscale wide feeds for crisp, low-latency jsQR decoding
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
    if (result?.data && typeof onDecode === "function") {
      onDecode(result.data);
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
      emitState("scanning", "Camera live — point at a student's SchoolFlow QR badge.");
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

  return {
    start,
    stop,
    toggleCamera,
    isRunning: () => running,
    getFacingMode: () => facingMode,
    getCameraCount: () => cameraCount,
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
