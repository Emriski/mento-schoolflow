// SchoolFlow Camera Barcode Scanner & Student ID Card Verification Engine
// - 3-tier zero-cost client-side decoding:
//     1) Native browser BarcodeDetector API (Code 128, Code 39, EAN-13, QR) when available
//     2) Pure-JS ISO/IEC 15417 Code 128 (A/B/C) scanline decoder with mod-103 checksum verification
//     3) jsQR fallback for SchoolFlow QR badges (SF1:<student-uuid>)
// - Multi-format student record lookup & enrollment verification against school-scoped directory
// - Camera stream lifecycle, camera switching, mobile torch/flashlight toggle & photo file scanning

import jsQR from "jsqr";
import {
  CODE128_PATTERNS,
  getStudentInitials,
  resolveStudentBarcodeValue,
  sanitizeStudentPhotoSource,
} from "./student-id-card.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const START_A = 103;
const START_B = 104;
const START_C = 105;
const CODE_C = 99;
const CODE_B = 100;
const CODE_A = 101;
const SHIFT = 98;
const STOP_PATTERN_NUMS = [2, 3, 3, 1, 1, 1, 2];

// Precomputed lookup tables for fast ISO/IEC 15417 Code 128 pattern matching
const PATTERN6_EXACT = new Map();
const PATTERN6_NUMS = [];
for (let i = 0; i <= 105; i++) {
  const p = CODE128_PATTERNS[i];
  PATTERN6_EXACT.set(p, i);
  PATTERN6_NUMS.push([
    Number(p[0]),
    Number(p[1]),
    Number(p[2]),
    Number(p[3]),
    Number(p[4]),
    Number(p[5]),
  ]);
}

function matchCode128Symbol6(runs, offset) {
  let total = 0;
  for (let k = 0; k < 6; k++) total += runs[offset + k];
  if (total < 6) return -1;

  const unit = total / 11;
  let exactKey = "";
  let sumQ = 0;
  const normalized = [0, 0, 0, 0, 0, 0];

  for (let k = 0; k < 6; k++) {
    const f = runs[offset + k] / unit;
    normalized[k] = f;
    const q = Math.max(1, Math.min(4, Math.round(f)));
    sumQ += q;
    exactKey += String(q);
  }

  if (sumQ === 11) {
    const hit = PATTERN6_EXACT.get(exactKey);
    if (hit !== undefined) {
      let maxErr = 0;
      const target = PATTERN6_NUMS[hit];
      for (let k = 0; k < 6; k++) {
        const err = Math.abs(normalized[k] - target[k]);
        if (err > maxErr) maxErr = err;
      }
      if (maxErr <= 0.62) return hit;
    }
  }

  // Nearest-neighbor fallback for mild lens blur or slight perspective distortion
  let bestIdx = -1;
  let bestScore = 1.45;
  for (let idx = 0; idx <= 105; idx++) {
    const pat = PATTERN6_NUMS[idx];
    let score = 0;
    let valid = true;
    for (let k = 0; k < 6; k++) {
      const diff = Math.abs(normalized[k] - pat[k]);
      if (diff > 0.62) {
        valid = false;
        break;
      }
      score += diff;
      if (score >= bestScore) {
        valid = false;
        break;
      }
    }
    if (valid) {
      bestScore = score;
      bestIdx = idx;
    }
  }
  return bestIdx;
}

function isCode128Stop7(runs, offset) {
  if (offset + 7 > runs.length) return false;
  let total = 0;
  for (let k = 0; k < 7; k++) total += runs[offset + k];
  if (total < 7) return false;

  const unit = total / 13;
  let score = 0;
  for (let k = 0; k < 7; k++) {
    const diff = Math.abs(runs[offset + k] / unit - STOP_PATTERN_NUMS[k]);
    if (diff > 0.65) return false;
    score += diff;
  }
  return score <= 1.75;
}

function decodeCode128SymbolValues(symbols) {
  if (!Array.isArray(symbols) || symbols.length < 3) return null;
  const start = symbols[0];
  let set = start === START_A ? "A" : start === START_B ? "B" : start === START_C ? "C" : "";
  if (!set) return null;

  // Verify ISO/IEC 15417 mod-103 checksum
  const checkVal = symbols[symbols.length - 1];
  let sum = start;
  for (let i = 1; i < symbols.length - 1; i++) {
    sum += symbols[i] * i;
  }
  if (sum % 103 !== checkVal) return null;

  let out = "";
  let shiftOnce = false;
  for (let i = 1; i < symbols.length - 1; i++) {
    const val = symbols[i];
    if (val >= 103) return null;

    if (set === "C") {
      if (val === CODE_A) {
        set = "A";
        continue;
      }
      if (val === CODE_B) {
        set = "B";
        continue;
      }
      if (val <= 99) {
        out += String(val).padStart(2, "0");
      }
      continue;
    }

    if (val === CODE_C) {
      set = "C";
      shiftOnce = false;
      continue;
    }
    if (val === CODE_A && set === "B") {
      set = "A";
      shiftOnce = false;
      continue;
    }
    if (val === CODE_B && set === "A") {
      set = "B";
      shiftOnce = false;
      continue;
    }
    if (val === SHIFT) {
      shiftOnce = true;
      continue;
    }
    if (val >= 95) {
      // FNC1-4 / special control symbols: ignore cleanly
      shiftOnce = false;
      continue;
    }

    const activeSet = shiftOnce ? (set === "A" ? "B" : "A") : set;
    shiftOnce = false;

    if (activeSet === "B") {
      out += String.fromCharCode(val + 32);
    } else if (activeSet === "A") {
      if (val <= 63) {
        out += String.fromCharCode(val + 32);
      } else {
        // ASCII control chars 0..31 are non-printable for ID cards; skip
        out += "";
      }
    }
  }

  const trimmed = out.trim();
  if (!trimmed) return null;
  return {
    text: trimmed,
    format: "code_128",
    checksum: checkVal,
  };
}

function decodeCode128FromRuns(runs) {
  if (!runs || runs.length < 25) return null;

  // Even indices are dark bars; odd indices are light spaces
  for (let startIdx = 0; startIdx + 24 < runs.length; startIdx += 2) {
    const startSym = matchCode128Symbol6(runs, startIdx);
    if (startSym !== START_A && startSym !== START_B && startSym !== START_C) continue;

    // Require a reasonable leading quiet zone (or scanline start)
    let startWidth = 0;
    for (let k = 0; k < 6; k++) startWidth += runs[startIdx + k];
    const moduleW = startWidth / 11;
    if (startIdx > 0 && runs[startIdx - 1] < moduleW * 2.2) continue;

    const symbols = [startSym];
    let pos = startIdx + 6;
    let foundStop = false;

    while (pos + 6 <= runs.length && symbols.length <= 64) {
      if (pos + 7 <= runs.length && isCode128Stop7(runs, pos)) {
        foundStop = true;
        break;
      }
      const sym = matchCode128Symbol6(runs, pos);
      if (sym < 0 || sym >= 103) break;
      symbols.push(sym);
      pos += 6;
    }

    if (foundStop && symbols.length >= 3) {
      const decoded = decodeCode128SymbolValues(symbols);
      if (decoded) return decoded;
    }
  }
  return null;
}

function extractDarkFirstRunsFromBinary(binary) {
  const n = binary.length;
  let i = 0;
  // Skip leading white pixels so runs[0] is always the first dark bar
  while (i < n && binary[i] === 0) i++;
  if (i >= n) return null;

  const runs = [];
  let cur = 1;
  let count = 0;
  for (; i < n; i++) {
    if (binary[i] === cur) {
      count += 1;
    } else {
      runs.push(count);
      cur = binary[i];
      count = 1;
    }
  }
  if (count > 0) runs.push(count);
  return runs;
}

function binarizeLuminanceGlobal(row) {
  const n = row.length;
  let min = 255;
  let max = 0;
  for (let i = 0; i < n; i++) {
    const v = row[i];
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (max - min < 26) return null;
  const threshold = (min + max) * 0.5;
  const bin = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    bin[i] = row[i] < threshold ? 1 : 0;
  }
  return bin;
}

function binarizeLuminanceAdaptive(row) {
  const n = row.length;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    prefix[i + 1] = prefix[i] + row[i];
  }
  const halfWin = Math.max(18, Math.min(48, Math.round(n / 18)));
  const bin = new Uint8Array(n);
  let darkCount = 0;
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - halfWin);
    const hi = Math.min(n, i + halfWin + 1);
    const mean = (prefix[hi] - prefix[lo]) / (hi - lo);
    if (row[i] < mean - 6) {
      bin[i] = 1;
      darkCount += 1;
    }
  }
  if (darkCount < 16 || darkCount > n - 16) return null;
  return bin;
}

/**
 * Decodes an ISO/IEC 15417 Code 128 barcode from a single 1D grayscale luminance scanline.
 * Supports both normal and upside-down (reversed) scan orientations and adaptive lighting.
 */
export function decodeCode128FromLuminanceRow(row) {
  if (!row || row.length < 40) return null;

  const methods = [binarizeLuminanceGlobal, binarizeLuminanceAdaptive];
  for (const binarize of methods) {
    const bin = binarize(row);
    if (!bin) continue;

    const runs = extractDarkFirstRunsFromBinary(bin);
    if (runs && runs.length >= 25) {
      const forward = decodeCode128FromRuns(runs);
      if (forward) return forward;

      // Try reversed orientation (upside-down card)
      const revRuns =
        runs.length % 2 === 1 ? [...runs].reverse() : runs.slice(0, runs.length - 1).reverse();
      const backward = decodeCode128FromRuns(revRuns);
      if (backward) return backward;
    }
  }
  return null;
}

/**
 * Decodes an ISO/IEC 15417 Code 128 barcode from an RGBA ImageData frame (camera or image file).
 * Samples multiple horizontal scanlines across the target region (plus vertical scanlines for
 * rotated portrait cards).
 */
export function decodeCode128FromImageData(imageData, { scanVertical = false } = {}) {
  const width = imageData?.width || 0;
  const height = imageData?.height || 0;
  const data = imageData?.data;
  if (!data || width < 60 || height < 20) return null;

  const rowBuf = new Uint8Array(width);
  const sampleFractions = [
    0.5, 0.45, 0.55, 0.4, 0.6, 0.35, 0.65, 0.3, 0.7, 0.22, 0.78, 0.15, 0.85,
  ];

  for (const frac of sampleFractions) {
    const y = Math.max(0, Math.min(height - 1, Math.floor(height * frac)));
    const rowOffset = y * width * 4;
    for (let x = 0; x < width; x++) {
      const idx = rowOffset + x * 4;
      rowBuf[x] = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
    }
    const found = decodeCode128FromLuminanceRow(rowBuf);
    if (found) return found;
  }

  if (scanVertical && height >= 60) {
    const colBuf = new Uint8Array(height);
    const colFractions = [0.5, 0.4, 0.6, 0.3, 0.7];
    for (const frac of colFractions) {
      const x = Math.max(0, Math.min(width - 1, Math.floor(width * frac)));
      for (let y = 0; y < height; y++) {
        const idx = (y * width + x) * 4;
        colBuf[y] = (data[idx] * 77 + data[idx + 1] * 150 + data[idx + 2] * 29) >> 8;
      }
      const found = decodeCode128FromLuminanceRow(colBuf);
      if (found) return found;
    }
  }

  return null;
}

/**
 * Parses a raw scanned barcode or QR payload into structured lookup tokens.
 */
export function parseScannedIdPayload(rawValue) {
  const raw = String(rawValue || "").trim();
  if (!raw) return null;

  if (/^SF1:/i.test(raw)) {
    const rest = raw.slice(4).trim();
    const token = rest.split(/[|\s,;]/)[0].trim();
    if (UUID_RE.test(token)) {
      return { raw, studentId: token.toLowerCase(), studentCode: "", kind: "qr_badge" };
    }
    if (token) {
      return { raw, studentId: "", studentCode: token, kind: "qr_badge" };
    }
  }

  if (raw.startsWith("{") && raw.endsWith("}")) {
    try {
      const parsed = JSON.parse(raw);
      const sid = String(parsed?.sid || parsed?.student_id || parsed?.id || "").trim();
      const code = String(parsed?.code || parsed?.student_code || "").trim();
      if (UUID_RE.test(sid) || code) {
        return {
          raw,
          studentId: UUID_RE.test(sid) ? sid.toLowerCase() : "",
          studentCode: code,
          kind: "json",
        };
      }
    } catch {
      // Fall through to plain barcode text
    }
  }

  if (UUID_RE.test(raw)) {
    return { raw, studentId: raw.toLowerCase(), studentCode: "", kind: "uuid" };
  }

  return { raw, studentId: "", studentCode: raw, kind: "barcode" };
}

function compactCodeKey(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "");
}

/**
 * Looks up a student record from a scanned ID card barcode (Code 128 admission number,
 * fallback SF-<ID> barcode, or SchoolFlow QR payload) and builds a complete verification report.
 */
export function lookupStudentByBarcode(
  rawValue,
  {
    students = [],
    classes = [],
    guardians = [],
    todayAttendanceByStudent = null,
    feeBalanceByStudent = null,
    source = "camera",
    format = "code_128",
    now = new Date(),
  } = {}
) {
  const parsed = parseScannedIdPayload(rawValue);
  const verifiedAt = now instanceof Date ? now.toISOString() : new Date().toISOString();

  if (!parsed) {
    return {
      status: "invalid",
      statusLabel: "Empty barcode",
      statusDetail: "Enter or scan a valid student admission number or ID barcode.",
      scannedValue: "",
      format,
      source,
      matchMethod: "",
      student: null,
      className: "",
      barcodeValue: "",
      photoUrl: "",
      initials: "",
      guardians: [],
      todayAttendance: "",
      feeSummary: null,
      verifiedAt,
    };
  }

  const list = Array.isArray(students) ? students : [];
  let matched = null;
  let matchMethod = "";

  // 1. Direct UUID match (QR badge / UUID barcode)
  if (parsed.studentId) {
    matched = list.find((s) => String(s?.id || "").toLowerCase() === parsed.studentId) || null;
    if (matched) matchMethod = "student_id";
  }

  // 2. Exact admission number (student_code) match, case-insensitive
  if (!matched && parsed.studentCode) {
    const targetLower = parsed.studentCode.trim().toLowerCase();
    matched =
      list.find((s) => String(s?.student_code || "").trim().toLowerCase() === targetLower) || null;
    if (matched) matchMethod = "admission_number";
  }

  // 3. Exact canonical ID card barcode value match (handles SF-XXXXXXXX fallback codes)
  if (!matched && parsed.studentCode) {
    const targetLower = parsed.studentCode.trim().toLowerCase();
    matched =
      list.find((s) => resolveStudentBarcodeValue(s).trim().toLowerCase() === targetLower) || null;
    if (matched) matchMethod = "card_barcode";
  }

  // 4. Compact whitespace-insensitive fallback (e.g. "SF / 2026 / 001" vs "SF/2026/001")
  if (!matched && parsed.studentCode) {
    const compactTarget = compactCodeKey(parsed.studentCode);
    if (compactTarget.length >= 3) {
      matched =
        list.find(
          (s) =>
            compactCodeKey(s?.student_code) === compactTarget ||
            compactCodeKey(resolveStudentBarcodeValue(s)) === compactTarget
        ) || null;
      if (matched) matchMethod = "normalized_code";
    }
  }

  if (!matched) {
    return {
      status: "not_found",
      statusLabel: "Unrecognized ID Card",
      statusDetail: `No student record in this school matched barcode "${parsed.raw.slice(0, 48)}".`,
      scannedValue: parsed.raw,
      format,
      source,
      matchMethod: "",
      student: null,
      className: "",
      barcodeValue: "",
      photoUrl: "",
      initials: "",
      guardians: [],
      todayAttendance: "",
      feeSummary: null,
      verifiedAt,
    };
  }

  const admStatus = String(matched.admission_status || "admitted").toLowerCase();
  const isActive = matched.active !== false;

  let status = "verified";
  let statusLabel = "ID Card Verified";
  let statusDetail = "Active enrolled student confirmed in school directory.";

  if (admStatus === "pending") {
    status = "pending";
    statusLabel = "Pending Admission";
    statusDetail = "Student record exists but admission has not been finalized yet.";
  } else if (!isActive || admStatus === "rejected") {
    status = "inactive";
    statusLabel = admStatus === "rejected" ? "Admission Rejected" : "Inactive / Archived Card";
    statusDetail =
      admStatus === "rejected"
        ? "This student application was rejected and is not cleared for campus entry."
        : "This student record is archived and no longer active in the current directory.";
  }

  const cls = Array.isArray(classes) ? classes.find((c) => c?.id === matched.class_id) : null;
  const studentGuardians = Array.isArray(guardians)
    ? guardians.filter((g) => g?.student_id === matched.id)
    : [];

  const todayAttendance =
    todayAttendanceByStudent && typeof todayAttendanceByStudent.get === "function"
      ? String(todayAttendanceByStudent.get(matched.id) || "")
      : "";
  const feeSummary =
    feeBalanceByStudent && typeof feeBalanceByStudent.get === "function"
      ? feeBalanceByStudent.get(matched.id) || null
      : null;

  return {
    status,
    statusLabel,
    statusDetail,
    scannedValue: parsed.raw,
    format,
    source,
    matchMethod,
    student: matched,
    className: cls?.name || "Unassigned class",
    barcodeValue: resolveStudentBarcodeValue(matched),
    photoUrl: sanitizeStudentPhotoSource(matched.photo_url || "", 240000),
    initials: getStudentInitials(matched.full_name),
    guardians: studentGuardians,
    todayAttendance,
    feeSummary,
    verifiedAt,
  };
}

let cachedNativeDetector = undefined;
async function getNativeBarcodeDetector() {
  if (cachedNativeDetector !== undefined) return cachedNativeDetector;
  if (typeof window === "undefined" || typeof window.BarcodeDetector !== "function") {
    cachedNativeDetector = null;
    return null;
  }
  try {
    const supported =
      typeof window.BarcodeDetector.getSupportedFormats === "function"
        ? await window.BarcodeDetector.getSupportedFormats()
        : ["code_128", "code_39", "ean_13", "qr_code"];
    const desired = ["code_128", "code_39", "code_93", "ean_13", "ean_8", "qr_code"].filter((f) =>
      supported.includes(f)
    );
    cachedNativeDetector = desired.length
      ? new window.BarcodeDetector({ formats: desired })
      : new window.BarcodeDetector();
    return cachedNativeDetector;
  } catch {
    cachedNativeDetector = null;
    return null;
  }
}

/**
 * Decodes a 1D Code 128 barcode or QR code from an uploaded photo/screenshot of a student ID card.
 */
export async function decodeBarcodeFromImageFile(file) {
  if (!file || !String(file.type || "").startsWith("image/")) {
    throw new Error("Choose a valid PNG, JPG, or WebP photo of a student ID card.");
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected image."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Could not decode the selected image."));
      img.onload = async () => {
        try {
          const maxSide = 1400;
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

          // 1. Try native BarcodeDetector first
          const detector = await getNativeBarcodeDetector();
          if (detector) {
            try {
              const found = await detector.detect(canvas);
              if (found?.length && found[0]?.rawValue) {
                resolve({
                  text: String(found[0].rawValue).trim(),
                  format: String(found[0].format || "code_128"),
                });
                return;
              }
            } catch {
              // Fall through to pure-JS decoder
            }
          }

          // 2. Pure-JS ISO/IEC 15417 Code 128 decoder (horizontal + vertical scanlines)
          const imageData = ctx.getImageData(0, 0, w, h);
          const code128 = decodeCode128FromImageData(imageData, { scanVertical: true });
          if (code128?.text) {
            resolve({ text: code128.text, format: "code_128" });
            return;
          }

          // 3. jsQR fallback for SchoolFlow QR badges
          const qr = jsQR(imageData.data, w, h, { inversionAttempts: "attemptBoth" });
          if (qr?.data) {
            resolve({ text: String(qr.data).trim(), format: "qr_code" });
            return;
          }

          reject(
            new Error(
              "No readable barcode or QR code detected in that photo. Ensure the Code 128 barcode is sharp and well-lit."
            )
          );
        } catch (err) {
          reject(err instanceof Error ? err : new Error("Could not scan that photo."));
        }
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Live device-camera barcode scanner controller for student ID card verification.
 * Supports rear/front switching, mobile torch/flashlight toggle, native BarcodeDetector,
 * pure-JS Code 128 scanline decoding, and jsQR fallback.
 */
const REAR_CAMERA_LABEL_RE = /\b(back|rear|environment|world|main|tele|wide)\b/i;
const FRONT_CAMERA_LABEL_RE = /\b(front|user|selfie|facetime|face|integrated|webcam)\b/i;

export function normalizeCameraFacingMode(mode) {
  return String(mode || "").trim().toLowerCase() === "user" ? "user" : "environment";
}

export function getOppositeCameraFacingMode(mode) {
  return normalizeCameraFacingMode(mode) === "environment" ? "user" : "environment";
}

/**
 * Selects the best videoinput device for a requested front ("user") or rear ("environment")
 * camera lens, with deterministic round-robin cycling when device labels are generic.
 */
export function pickVideoDeviceForFacingMode(devices, targetFacing, currentDeviceId = "") {
  const videoInputs = (Array.isArray(devices) ? devices : []).filter(
    (d) => d && d.kind === "videoinput" && d.deviceId
  );
  const cameraCount = videoInputs.length;
  if (!cameraCount) {
    return { deviceId: "", label: "", cameraCount: 0 };
  }

  const normalizedFacing = normalizeCameraFacingMode(targetFacing);
  const matcher = normalizedFacing === "user" ? FRONT_CAMERA_LABEL_RE : REAR_CAMERA_LABEL_RE;
  const distinct = videoInputs.filter((d) => d.deviceId !== currentDeviceId);

  const labelMatchDistinct = distinct.find((d) => matcher.test(String(d.label || "")));
  if (labelMatchDistinct) {
    return {
      deviceId: labelMatchDistinct.deviceId,
      label: String(labelMatchDistinct.label || ""),
      cameraCount,
    };
  }

  const labelMatchAny = videoInputs.find((d) => matcher.test(String(d.label || "")));
  if (labelMatchAny && labelMatchAny.deviceId !== currentDeviceId) {
    return {
      deviceId: labelMatchAny.deviceId,
      label: String(labelMatchAny.label || ""),
      cameraCount,
    };
  }

  // Round-robin fallback for dual USB/desktop webcams without front/rear labels
  if (distinct.length > 0) {
    const curIdx = videoInputs.findIndex((d) => d.deviceId === currentDeviceId);
    const next = curIdx >= 0 ? videoInputs[(curIdx + 1) % videoInputs.length] : distinct[0];
    return {
      deviceId: next.deviceId,
      label: String(next.label || ""),
      cameraCount,
    };
  }

  return {
    deviceId: videoInputs[0].deviceId,
    label: String(videoInputs[0].label || ""),
    cameraCount,
  };
}

/**
 * Acquires a MediaStream for the requested front/rear lens, trying exact facingMode first
 * when toggling so mobile browsers immediately flip lenses, then falling back to
 * enumerated deviceId cycling and ideal constraints on desktop/multi-webcam setups.
 */
export async function acquireCameraStream({
  facingMode = "environment",
  currentDeviceId = "",
  preferSwitch = false,
} = {}) {
  const target = normalizeCameraFacingMode(facingMode);
  const baseResolution = { width: { ideal: 1280 }, height: { ideal: 720 } };

  let devices = [];
  if (typeof navigator.mediaDevices?.enumerateDevices === "function") {
    try {
      devices = await navigator.mediaDevices.enumerateDevices();
    } catch {
      devices = [];
    }
  }
  const picked = pickVideoDeviceForFacingMode(devices, target, currentDeviceId);

  const attempts = [];
  if (preferSwitch) {
    attempts.push({ video: { facingMode: { exact: target }, ...baseResolution }, audio: false });
    if (picked.deviceId && picked.deviceId !== currentDeviceId) {
      attempts.push({ video: { deviceId: { exact: picked.deviceId }, ...baseResolution }, audio: false });
    }
    attempts.push({ video: { facingMode: { ideal: target }, ...baseResolution }, audio: false });
  } else {
    attempts.push({ video: { facingMode: { ideal: target }, ...baseResolution }, audio: false });
    if (picked.deviceId) {
      attempts.push({ video: { deviceId: { exact: picked.deviceId }, ...baseResolution }, audio: false });
    }
  }
  attempts.push({ video: true, audio: false });

  let acquired = null;
  let lastErr = null;
  for (const constraints of attempts) {
    try {
      acquired = await navigator.mediaDevices.getUserMedia(constraints);
      break;
    } catch (err) {
      lastErr = err;
      if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
        throw err;
      }
    }
  }
  if (!acquired) {
    throw lastErr || new Error("Could not open camera stream.");
  }

  const videoTrack = acquired.getVideoTracks()[0] || null;
  const settings = videoTrack && typeof videoTrack.getSettings === "function" ? videoTrack.getSettings() : {};
  const activeDeviceId = String(settings?.deviceId || picked.deviceId || "");
  const trackLabel = String(videoTrack?.label || picked.label || "");

  let resolvedFacing = target;
  if (settings?.facingMode === "user" || settings?.facingMode === "environment") {
    resolvedFacing = settings.facingMode;
  } else if (FRONT_CAMERA_LABEL_RE.test(trackLabel) && !REAR_CAMERA_LABEL_RE.test(trackLabel)) {
    resolvedFacing = "user";
  } else if (REAR_CAMERA_LABEL_RE.test(trackLabel)) {
    resolvedFacing = "environment";
  }

  // Re-enumerate after permission is granted so cameraCount is accurate
  let cameraCount = picked.cameraCount;
  if (typeof navigator.mediaDevices?.enumerateDevices === "function") {
    try {
      const postDevices = await navigator.mediaDevices.enumerateDevices();
      const postCount = postDevices.filter((d) => d && d.kind === "videoinput").length;
      if (postCount > 0) cameraCount = postCount;
    } catch {
      // ignore
    }
  }

  return {
    stream: acquired,
    facingMode: resolvedFacing,
    activeDeviceId,
    cameraLabel: trackLabel || (resolvedFacing === "user" ? "Front camera" : "Rear camera"),
    cameraCount,
  };
}

export function normalizeScanMode(mode) {
  const m = String(mode || "").trim().toLowerCase();
  if (m === "barcode" || m === "qr") return m;
  return "both";
}

export function matchesScanMode(format, scanMode = "both") {
  const mode = normalizeScanMode(scanMode);
  if (mode === "both") return true;
  const fmt = String(format || "").trim().toLowerCase();
  const isQr = fmt === "qr_code" || fmt === "qr" || fmt === "aztec" || fmt === "data_matrix";
  if (mode === "qr") return isQr;
  return !isQr;
}

export function formatScanFormatLabel(format, source = "camera") {
  if (source === "manual") return "Manual / USB input";
  const fmt = String(format || "").trim().toLowerCase();
  if (fmt === "qr_code" || fmt === "qr") return "QR Badge";
  if (fmt === "code_128") return "Code 128 Barcode";
  if (fmt === "code_39") return "Code 39 Barcode";
  if (fmt === "ean_13" || fmt === "ean_8") return "EAN Barcode";
  return fmt ? fmt.replace(/_/g, " ").toUpperCase() : "ID Code";
}

export function computeVerificationSessionStats(history) {
  const list = Array.isArray(history) ? history : [];
  let verified = 0;
  let pending = 0;
  let inactive = 0;
  let notFound = 0;
  for (const item of list) {
    const st = String(item?.status || "");
    if (st === "verified") verified += 1;
    else if (st === "pending") pending += 1;
    else if (st === "inactive") inactive += 1;
    else notFound += 1;
  }
  return {
    total: list.length,
    verified,
    pending,
    inactive,
    notFound,
    flagged: pending + inactive + notFound,
  };
}

function safeCsvCell(value) {
  const s = String(value ?? "").replace(/[\r\n]+/g, " ").trim();
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  return s;
}

export function buildVerificationLogCsv(history) {
  const list = Array.isArray(history) ? history : [];
  const headers = [
    "Timestamp",
    "Verdict",
    "Student Name",
    "Admission Number",
    "Class",
    "Code Type",
    "Scan Source",
    "Scanned Value",
    "Attendance Today",
  ];
  const rows = list.map((item) => [
    safeCsvCell(item?.verifiedAt || ""),
    safeCsvCell(item?.statusLabel || item?.status || ""),
    safeCsvCell(item?.student?.full_name || "Unrecognized"),
    safeCsvCell(item?.student?.student_code || item?.barcodeValue || ""),
    safeCsvCell(item?.className || ""),
    safeCsvCell(formatScanFormatLabel(item?.format, item?.source)),
    safeCsvCell(item?.source || "camera"),
    safeCsvCell(item?.scannedValue || ""),
    safeCsvCell(item?.todayAttendance || ""),
  ]);
  return { headers, rows };
}

/**
 * Real-time keyboard-wedge buffer for handheld USB/Bluetooth barcode & QR scanners.
 * Distinguishes rapid scanner bursts (< maxInterKeyMs between characters ending in Enter)
 * from ordinary human typing so staff can scan anywhere on the Student Management module.
 */
export function createHardwareScannerBuffer({
  maxInterKeyMs = 65,
  minLength = 4,
  maxLength = 96,
  onScan,
} = {}) {
  let buffer = "";
  let lastKeyAt = 0;

  function reset() {
    buffer = "";
    lastKeyAt = 0;
  }

  function feedKey(key, nowMs = Date.now()) {
    if (typeof key !== "string") return null;
    if (key === "Enter" || key === "Tab") {
      const elapsed = lastKeyAt ? nowMs - lastKeyAt : Infinity;
      const candidate = buffer.trim();
      reset();
      if (candidate.length >= minLength && elapsed <= maxInterKeyMs * 2.5) {
        if (typeof onScan === "function") onScan(candidate);
        return candidate;
      }
      return null;
    }
    if (key.length !== 1) {
      if (key === "Escape") reset();
      return null;
    }
    if (lastKeyAt && nowMs - lastKeyAt > maxInterKeyMs) {
      buffer = "";
    }
    if (buffer.length < maxLength) {
      buffer += key;
    }
    lastKeyAt = nowMs;
    return null;
  }

  return {
    feedKey,
    reset,
    getBuffer: () => buffer,
  };
}

/**
 * Live device-camera barcode & QR scanner controller for student ID verification.
 * Supports rapid front/rear lens toggling, mobile torch/flashlight toggle, scan mode filtering
 * (both / barcode / qr), native BarcodeDetector, pure-JS Code 128 decoding, and jsQR fallback.
 */
export function createCameraBarcodeScanner({
  videoEl,
  onDecode,
  onStateChange,
  onTorchChange,
  scanMode: initialScanMode = "both",
}) {
  let stream = null;
  let rafId = null;
  let running = false;
  let busy = false;
  let switching = false;
  let facingMode = "environment";
  let activeDeviceId = "";
  let cameraCount = 0;
  let torchSupported = false;
  let torchOn = false;
  let lastTick = 0;
  let frameCount = 0;
  let nativeDetector = null;
  let scanMode = normalizeScanMode(initialScanMode);

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });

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
        torchOn,
        scanMode,
      });
    }
  }

  function emitTorch() {
    if (typeof onTorchChange === "function") {
      onTorchChange({ supported: torchSupported, enabled: torchOn });
    }
  }

  function stopTracksOnly() {
    running = false;
    busy = false;
    torchSupported = false;
    torchOn = false;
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
    emitTorch();
  }

  function stop() {
    switching = false;
    stopTracksOnly();
    emitState("stopped", "Camera paused.");
  }

  function setScanMode(nextMode) {
    scanMode = normalizeScanMode(nextMode);
    return scanMode;
  }

  async function processFrame() {
    if (!running || busy || !videoEl || !ctx || videoEl.readyState < 2) return;
    const vw = videoEl.videoWidth;
    const vh = videoEl.videoHeight;
    if (!vw || !vh) return;

    busy = true;
    try {
      // 1. Native BarcodeDetector directly on video element (fastest, widest 1D/2D support)
      if (nativeDetector) {
        try {
          const hits = await nativeDetector.detect(videoEl);
          if (hits?.length) {
            const matchedHit = hits.find(
              (h) => h?.rawValue && matchesScanMode(h.format || "code_128", scanMode)
            );
            if (matchedHit?.rawValue) {
              const val = String(matchedHit.rawValue).trim();
              if (val && typeof onDecode === "function") {
                const pts = Array.isArray(matchedHit.cornerPoints) && matchedHit.cornerPoints.length >= 4
                  ? matchedHit.cornerPoints.map((p) => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }))
                  : matchedHit.boundingBox
                    ? [
                        { x: matchedHit.boundingBox.x, y: matchedHit.boundingBox.y },
                        { x: matchedHit.boundingBox.x + matchedHit.boundingBox.width, y: matchedHit.boundingBox.y },
                        { x: matchedHit.boundingBox.x + matchedHit.boundingBox.width, y: matchedHit.boundingBox.y + matchedHit.boundingBox.height },
                        { x: matchedHit.boundingBox.x, y: matchedHit.boundingBox.y + matchedHit.boundingBox.height },
                      ]
                    : null;
                onDecode({
                  text: val,
                  format: String(matchedHit.format || "code_128"),
                  bounds: pts ? { points: pts, width: vw, height: vh } : null,
                });
                return;
              }
            }
          }
        } catch {
          // Continue to canvas fallback
        }
      }

      // 2. Capture frame to offscreen canvas for Pure-JS Code 128 & jsQR decoding
      const maxDim = 960;
      const scale = Math.min(1, maxDim / Math.max(vw, vh));
      const w = Math.max(1, Math.round(vw * scale));
      const h = Math.max(1, Math.round(vh * scale));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.drawImage(videoEl, 0, 0, w, h);

      frameCount += 1;

      if (scanMode !== "qr") {
        // Crop central horizontal barcode band (faster + higher contrast)
        const bandTop = Math.floor(h * 0.2);
        const bandHeight = Math.max(40, Math.floor(h * 0.6));
        const bandData = ctx.getImageData(0, bandTop, w, bandHeight);

        const code128 = decodeCode128FromImageData(bandData, { scanVertical: frameCount % 3 === 0 });
        if (code128?.text && typeof onDecode === "function") {
          onDecode({
            text: code128.text,
            format: "code_128",
            bounds: {
              points: [
                { x: w * 0.14, y: bandTop + bandHeight * 0.25 },
                { x: w * 0.86, y: bandTop + bandHeight * 0.25 },
                { x: w * 0.86, y: bandTop + bandHeight * 0.75 },
                { x: w * 0.14, y: bandTop + bandHeight * 0.75 },
              ],
              width: w,
              height: h,
            },
          });
          return;
        }
      }

      // 3. jsQR decoding every frame in QR mode, and every 2nd frame in combined mode
      if (scanMode === "qr" || (scanMode === "both" && frameCount % 2 === 0)) {
        const fullData = ctx.getImageData(0, 0, w, h);
        const qr = jsQR(fullData.data, w, h, { inversionAttempts: "dontInvert" });
        if (qr?.data && typeof onDecode === "function") {
          const loc = qr.location;
          const pts = loc?.topLeftCorner
            ? [loc.topLeftCorner, loc.topRightCorner, loc.bottomRightCorner, loc.bottomLeftCorner]
            : null;
          onDecode({
            text: String(qr.data).trim(),
            format: "qr_code",
            bounds: pts ? { points: pts, width: w, height: h } : null,
          });
        }
      }
    } finally {
      busy = false;
    }
  }

  function scanLoop(ts) {
    if (!running) return;
    rafId = requestAnimationFrame(scanLoop);
    if (ts - lastTick < 110) return; // ~9 scans/sec — crisp response, low battery usage
    lastTick = ts;
    processFrame().catch(() => {});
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
        "Live camera access requires a secure browser context (HTTPS) with a camera. Use Photo Scan or type/scan the admission number below."
      );
      return false;
    }

    emitState(
      "starting",
      preferSwitch
        ? `Switching to ${requested === "user" ? "front" : "rear"} camera…`
        : "Requesting camera access…"
    );
    nativeDetector = await getNativeBarcodeDetector();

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

      // Check torch / flashlight support on the active video track
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack && typeof videoTrack.getCapabilities === "function") {
        try {
          const caps = videoTrack.getCapabilities();
          torchSupported = Boolean(caps && caps.torch);
        } catch {
          torchSupported = false;
        }
      }
      torchOn = false;
      emitTorch();

      videoEl.srcObject = stream;
      videoEl.setAttribute("playsinline", "true");
      videoEl.muted = true;
      await videoEl.play();

      switching = false;
      running = true;
      emitState("scanning", "Align a student ID barcode or QR badge inside the frame.");
      rafId = requestAnimationFrame(scanLoop);
      return true;
    } catch (err) {
      switching = false;
      stopTracksOnly();
      let friendly =
        "Could not start the camera. You can scan an ID photo or type/scan the admission number below.";
      if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError") {
        friendly =
          "Camera permission was denied. Allow camera access in your browser bar, or use Photo Scan / manual lookup below.";
      } else if (err?.name === "NotFoundError" || err?.name === "DevicesNotFoundError") {
        friendly =
          "No camera was detected on this device. Use Photo Scan or type/scan the student's admission number below.";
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
    if (!stream || !torchSupported) return false;
    const videoTrack = stream.getVideoTracks()[0];
    if (!videoTrack || typeof videoTrack.applyConstraints !== "function") return false;
    const next = !torchOn;
    try {
      await videoTrack.applyConstraints({ advanced: [{ torch: next }] });
      torchOn = next;
      emitTorch();
      return torchOn;
    } catch {
      torchSupported = false;
      torchOn = false;
      emitTorch();
      return false;
    }
  }

  return {
    start,
    stop,
    toggleCamera,
    toggleTorch,
    setScanMode,
    getScanMode: () => scanMode,
    isRunning: () => running,
    getFacingMode: () => facingMode,
    getCameraCount: () => cameraCount,
    isTorchSupported: () => torchSupported,
    isTorchOn: () => torchOn,
  };
}
