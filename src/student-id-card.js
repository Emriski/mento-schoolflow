// SchoolFlow Printable Student ID Card Engine
// - Standards-compliant ISO/IEC 15417 Code 128B vector SVG barcode encoder
// - Synchronous vector SVG Gate QR code encoder (SF1:<student-id>) embedded directly on every ID card
// - Safe student photo, school crest & watermark URL sanitization
// - Custom color themes (preset + custom hex colors with WCAG contrast calculation)
// - School watermark placement (center / corner / tiled) & opacity controls
// - Granular emergency contact & back-side field toggles
// - CR80 standard physical ID card (85.6mm x 53.98mm) Front & Back HTML/CSS renderers (Landscape & Portrait)
// - Print-ready A4 multi-card cut-sheet generator with corner crop marks

import QRCode from "qrcode";

const CODE128_START_B = 104;
const CODE128_STOP = 106;

// ISO/IEC 15417 Code 128 bar/space width patterns (indices 0..106)
// Entries 0..105: 6 widths summing to 11 (even bar sum, odd space sum)
// Entry 106 (STOP): 7 widths summing to 13
export const CODE128_PATTERNS = Object.freeze([
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213",
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132",
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211",
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313",
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331",
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111",
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214",
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111",
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141",
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141",
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112",
]);

export const ID_CARD_THEMES = Object.freeze({
  navy: {
    id: "navy",
    label: "Royal Navy",
    primary: "#0f2a5c",
    primaryRgb: [15, 42, 92],
    primarySoft: "#eef3fb",
    accent: "#c59b27",
    accentRgb: [197, 155, 39],
    surface: "#ffffff",
    surfaceRgb: [255, 255, 255],
    headerInk: "#ffffff",
    headerInkRgb: [255, 255, 255],
    ink: "#0f172a",
    muted: "#475569",
    border: "#cbd5e1",
  },
  emerald: {
    id: "emerald",
    label: "Academic Emerald",
    primary: "#0f4c3a",
    primaryRgb: [15, 76, 58],
    primarySoft: "#edf7f3",
    accent: "#c99b2e",
    accentRgb: [201, 155, 46],
    surface: "#ffffff",
    surfaceRgb: [255, 255, 255],
    headerInk: "#ffffff",
    headerInkRgb: [255, 255, 255],
    ink: "#0f172a",
    muted: "#475569",
    border: "#cbd5e1",
  },
  burgundy: {
    id: "burgundy",
    label: "Heritage Burgundy",
    primary: "#6b1426",
    primaryRgb: [107, 20, 38],
    primarySoft: "#fbf0f2",
    accent: "#c59535",
    accentRgb: [197, 149, 53],
    surface: "#ffffff",
    surfaceRgb: [255, 255, 255],
    headerInk: "#ffffff",
    headerInkRgb: [255, 255, 255],
    ink: "#0f172a",
    muted: "#475569",
    border: "#cbd5e1",
  },
  slate: {
    id: "slate",
    label: "Modern Slate",
    primary: "#1e293b",
    primaryRgb: [30, 41, 59],
    primarySoft: "#f1f5f9",
    accent: "#2563eb",
    accentRgb: [37, 99, 235],
    surface: "#ffffff",
    surfaceRgb: [255, 255, 255],
    headerInk: "#ffffff",
    headerInkRgb: [255, 255, 255],
    ink: "#0f172a",
    muted: "#475569",
    border: "#cbd5e1",
  },
});

export const DEFAULT_EMERGENCY_FIELDS = Object.freeze({
  showGuardianName: true,
  showGuardianPhone: true,
  showGuardianEmail: false,
  showSchoolAddress: true,
  showEmergencyHotline: false,
  emergencyHotline: "",
  showReturnNotice: true,
  showSignatures: true,
});

export const DEFAULT_ISSUE_DATE_CONFIG = Object.freeze({
  showIssueDate: true,
  mode: "today", // "today" | "custom"
  customDate: "",
  format: "iso", // "iso" (2026-12-14) | "short" (14 Dec 2026) | "slash" (14/12/2026)
  placement: "back", // "back" | "front" | "both"
  label: "Issued",
});

export const DEFAULT_SIGNATURE_CONFIG = Object.freeze({
  enabled: true,
  showAuthoritySignature: true,
  authorityLabel: "Authorised Signatory",
  authoritySignatureUrl: "",
  showStudentSignature: true,
  studentLabel: "Student Signature",
});

export const DEFAULT_ID_CARD_CUSTOMIZATION = Object.freeze({
  theme: "navy",
  customColors: {
    primary: "#0f2a5c",
    accent: "#c59b27",
    surface: "#ffffff",
  },
  watermarkUrl: "",
  watermarkOpacity: 0.1,
  watermarkPlacement: "center",
  defaultIncludeBack: true,
  emergencyFields: { ...DEFAULT_EMERGENCY_FIELDS },
  issueDateConfig: { ...DEFAULT_ISSUE_DATE_CONFIG },
  signatureConfig: { ...DEFAULT_SIGNATURE_CONFIG },
});

const SAFE_DATA_IMAGE_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const SAFE_HTTPS_URL_RE = /^https:\/\/[^\s"'<>\\]+$/i;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const VALID_WATERMARK_PLACEMENTS = new Set(["center", "corner", "tiled"]);
const VALID_ISSUE_DATE_MODES = new Set(["today", "custom"]);
const VALID_ISSUE_DATE_FORMATS = new Set(["iso", "short", "slash"]);
const VALID_ISSUE_DATE_PLACEMENTS = new Set(["back", "front", "both"]);
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function escapeIdCardHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function isValidHexColor(value) {
  return typeof value === "string" && HEX_COLOR_RE.test(value.trim());
}

export function normalizeHexColor(value, fallback = "#0f2a5c") {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  const withHash = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
  if (HEX_COLOR_RE.test(withHash)) return withHash.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(withHash)) {
    const [, r, g, b] = withHash;
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

export function hexToRgb(hex, fallback = [15, 42, 92]) {
  const clean = normalizeHexColor(hex, "");
  if (!clean) return [...fallback];
  return [
    parseInt(clean.slice(1, 3), 16),
    parseInt(clean.slice(3, 5), 16),
    parseInt(clean.slice(5, 7), 16),
  ];
}

function rgbToHex([r, g, b]) {
  return (
    "#" +
    [r, g, b]
      .map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0"))
      .join("")
  );
}

function mixWithWhite(rgb, ratio = 0.9) {
  return rgb.map((c) => Math.round(c + (255 - c) * ratio));
}

/**
 * Returns WCAG-accessible foreground ink (#ffffff or #0f172a) for any hex background color.
 */
export function getContrastTextColor(hex) {
  const [r, g, b] = hexToRgb(hex, [15, 42, 92]);
  const toLinear = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return lum > 0.42 ? "#0f172a" : "#ffffff";
}

export function sanitizeStudentPhotoSource(value, maxDataUrlLen = 240000) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.length <= maxDataUrlLen && SAFE_DATA_IMAGE_RE.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.length <= 2048 && SAFE_HTTPS_URL_RE.test(trimmed)) {
    return trimmed;
  }
  return "";
}

export function normalizeEmergencyFields(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  return {
    showGuardianName: src.showGuardianName !== undefined ? Boolean(src.showGuardianName) : true,
    showGuardianPhone: src.showGuardianPhone !== undefined ? Boolean(src.showGuardianPhone) : true,
    showGuardianEmail: Boolean(src.showGuardianEmail),
    showSchoolAddress: src.showSchoolAddress !== undefined ? Boolean(src.showSchoolAddress) : true,
    showEmergencyHotline: Boolean(src.showEmergencyHotline),
    emergencyHotline: String(src.emergencyHotline || "").trim().slice(0, 60),
    showReturnNotice: src.showReturnNotice !== undefined ? Boolean(src.showReturnNotice) : true,
    showSignatures: src.showSignatures !== undefined ? Boolean(src.showSignatures) : true,
  };
}

export function normalizeIssueDateConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const modeRaw = String(src.mode || "today").trim().toLowerCase();
  const mode = VALID_ISSUE_DATE_MODES.has(modeRaw) ? modeRaw : "today";
  const formatRaw = String(src.format || "iso").trim().toLowerCase();
  const format = VALID_ISSUE_DATE_FORMATS.has(formatRaw) ? formatRaw : "iso";
  const placementRaw = String(src.placement || "back").trim().toLowerCase();
  const placement = VALID_ISSUE_DATE_PLACEMENTS.has(placementRaw) ? placementRaw : "back";
  const customDateRaw = String(src.customDate || "").trim();
  const customDate = ISO_DATE_RE.test(customDateRaw) ? customDateRaw : "";
  const label = String(src.label ?? "Issued").trim().slice(0, 24) || "Issued";
  return {
    showIssueDate: src.showIssueDate !== undefined ? Boolean(src.showIssueDate) : true,
    mode,
    customDate,
    format,
    placement,
    label,
  };
}

export function normalizeSignatureConfig(raw, legacyShowSignatures = undefined) {
  const src = raw && typeof raw === "object" ? raw : {};
  const enabled =
    src.enabled !== undefined
      ? Boolean(src.enabled)
      : legacyShowSignatures !== undefined
        ? Boolean(legacyShowSignatures)
        : true;
  const showAuthoritySignature =
    src.showAuthoritySignature !== undefined ? Boolean(src.showAuthoritySignature) : true;
  const showStudentSignature =
    src.showStudentSignature !== undefined ? Boolean(src.showStudentSignature) : true;
  const authorityLabel =
    String(src.authorityLabel ?? "Authorised Signatory").trim().slice(0, 32) || "Authorised Signatory";
  const studentLabel =
    String(src.studentLabel ?? "Student Signature").trim().slice(0, 32) || "Student Signature";
  const authoritySignatureUrl = sanitizeStudentPhotoSource(src.authoritySignatureUrl || "", 160000);
  return {
    enabled,
    showAuthoritySignature,
    authorityLabel,
    authoritySignatureUrl,
    showStudentSignature,
    studentLabel,
  };
}

export function formatIdCardDate(isoDate, format = "iso") {
  const raw = String(isoDate || "").trim();
  if (!ISO_DATE_RE.test(raw)) return raw;
  const [y, m, d] = raw.split("-");
  const monthIdx = Number(m) - 1;
  if (format === "short" && monthIdx >= 0 && monthIdx < 12) {
    return `${d} ${SHORT_MONTHS[monthIdx]} ${y}`;
  }
  if (format === "slash") {
    return `${d}/${m}/${y}`;
  }
  return raw;
}

export function resolveEffectiveIssueDate(options = {}) {
  const cfg = normalizeIssueDateConfig(options.issueDateConfig);
  if (!cfg.showIssueDate) {
    return {
      visible: false,
      showOnFront: false,
      showOnBack: false,
      isoDate: "",
      formatted: "",
      label: cfg.label,
      config: cfg,
    };
  }
  const overrideRaw = String(options.issueDate || "").trim();
  const todayIso = new Date().toISOString().slice(0, 10);
  let isoDate = "";
  if (ISO_DATE_RE.test(overrideRaw)) {
    isoDate = overrideRaw;
  } else if (cfg.mode === "custom" && cfg.customDate) {
    isoDate = cfg.customDate;
  } else {
    isoDate = overrideRaw || todayIso;
  }
  const formatted = formatIdCardDate(isoDate, cfg.format);
  return {
    visible: Boolean(formatted),
    showOnFront: Boolean(formatted) && (cfg.placement === "front" || cfg.placement === "both"),
    showOnBack: Boolean(formatted) && (cfg.placement === "back" || cfg.placement === "both"),
    isoDate,
    formatted,
    label: cfg.label,
    config: cfg,
  };
}

export function resolveEffectiveSignatureConfig(options = {}) {
  const legacyFlag =
    options.emergencyFields && options.emergencyFields.showSignatures !== undefined
      ? Boolean(options.emergencyFields.showSignatures)
      : undefined;
  const cfg = normalizeSignatureConfig(options.signatureConfig, legacyFlag);
  const hasVisibleLine = cfg.enabled && (cfg.showAuthoritySignature || cfg.showStudentSignature);
  return {
    ...cfg,
    hasVisibleLine,
  };
}

/**
 * Checks whether a Student ID card is ready to be printed or exported as PDF.
 * A saved School Admin signature is mandatory before printing/downloading;
 * a student signature is optional (a blank signing line is printed if unsigned).
 */
export function checkIdCardPrintReadiness(options = {}) {
  const sig = resolveEffectiveSignatureConfig(options);
  const hasAdminSignature = Boolean(sig.authoritySignatureUrl);
  if (!hasAdminSignature) {
    return {
      ready: false,
      hasAdminSignature: false,
      reason: "School admin signature is required before printing or downloading student ID cards.",
    };
  }
  if (!sig.enabled || !sig.showAuthoritySignature) {
    return {
      ready: false,
      hasAdminSignature: true,
      reason: "Enable the School Admin signature on ID cards in Customize ID Cards before printing or downloading.",
    };
  }
  return {
    ready: true,
    hasAdminSignature: true,
    reason: "",
  };
}

export function normalizeIdCardCustomization(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawTheme = String(src.theme || "navy").trim().toLowerCase();
  const theme = rawTheme === "custom" || ID_CARD_THEMES[rawTheme] ? rawTheme : "navy";
  const basePreset = ID_CARD_THEMES[theme] || ID_CARD_THEMES.navy;
  const customRaw = src.customColors && typeof src.customColors === "object" ? src.customColors : {};
  const primary = normalizeHexColor(customRaw.primary, basePreset.primary);
  const accent = normalizeHexColor(customRaw.accent, basePreset.accent);
  const surface = normalizeHexColor(customRaw.surface, "#ffffff");

  const rawOpacity = Number(src.watermarkOpacity);
  const watermarkOpacity = Number.isFinite(rawOpacity)
    ? Math.max(0.04, Math.min(0.3, Math.round(rawOpacity * 100) / 100))
    : DEFAULT_ID_CARD_CUSTOMIZATION.watermarkOpacity;

  const placementRaw = String(src.watermarkPlacement || "center").trim().toLowerCase();
  const watermarkPlacement = VALID_WATERMARK_PLACEMENTS.has(placementRaw) ? placementRaw : "center";

  const emergencyFields = normalizeEmergencyFields(src.emergencyFields);
  const issueDateConfig = normalizeIssueDateConfig(src.issueDateConfig);
  const signatureConfig = normalizeSignatureConfig(src.signatureConfig, emergencyFields.showSignatures);
  // Keep legacy emergencyFields.showSignatures synchronized with signatureConfig.enabled
  emergencyFields.showSignatures = signatureConfig.enabled;

  return {
    theme,
    customColors: { primary, accent, surface },
    watermarkUrl: sanitizeStudentPhotoSource(src.watermarkUrl || "", 220000),
    watermarkOpacity,
    watermarkPlacement,
    defaultIncludeBack: src.defaultIncludeBack !== undefined ? Boolean(src.defaultIncludeBack) : true,
    emergencyFields,
    issueDateConfig,
    signatureConfig,
  };
}

export function loadSchoolIdCardSettings(schoolId) {
  if (!schoolId) return normalizeIdCardCustomization(DEFAULT_ID_CARD_CUSTOMIZATION);
  try {
    const raw = localStorage.getItem(`schoolflow-idcard-settings:${schoolId}`);
    if (!raw) return normalizeIdCardCustomization(DEFAULT_ID_CARD_CUSTOMIZATION);
    return normalizeIdCardCustomization(JSON.parse(raw));
  } catch {
    return normalizeIdCardCustomization(DEFAULT_ID_CARD_CUSTOMIZATION);
  }
}

export function saveSchoolIdCardSettings(schoolId, settings) {
  const normalized = normalizeIdCardCustomization(settings);
  if (!schoolId) return normalized;
  try {
    localStorage.setItem(`schoolflow-idcard-settings:${schoolId}`, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
  return normalized;
}

export function getStudentInitials(fullName) {
  const parts = String(fullName || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return "ST";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Resolves the canonical printable ASCII barcode payload for a student.
 * Prefers the student's official admission number (`student_code`), falling back
 * to a deterministic SchoolFlow student code derived from `student.id`.
 */
export function resolveStudentBarcodeValue(student) {
  const rawCode = String(student?.student_code || "").trim();
  const candidate =
    rawCode ||
    (student?.id ? `SF-${String(student.id).replace(/[^A-Za-z0-9]/g, "").slice(0, 8).toUpperCase()}` : "SF-STUDENT");
  const cleaned = candidate
    .replace(/[^\x20-\x7E]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 32);
  return cleaned || "SF-STUDENT";
}

/**
 * Resolves the canonical scannable SchoolFlow Gate QR payload for a student.
 * Encodes `SF1:<student.id>` so the Gate QR Scanner (`matchStudentFromQr`) and
 * Student ID verification scanner decode and match the student instantaneously.
 */
export function resolveStudentQrPayload(student) {
  const rawId = String(student?.id || "").trim();
  if (rawId) {
    return `SF1:${rawId}`;
  }
  return resolveStudentBarcodeValue(student);
}

/**
 * Synchronously generates a crisp, print-ready inline vector SVG QR code
 * with a pure white quiet zone for reliable gate camera scanning.
 */
export function buildQrCodeSvg(
  value,
  {
    quietModules = 2,
    darkColor = "#0f172a",
    lightColor = "#ffffff",
    ariaLabel = "",
    className = "sf-id-qr-svg",
  } = {}
) {
  const text = String(value ?? "").trim() || "SF-STUDENT";
  const qz = Math.max(1, Math.min(6, Number(quietModules) || 2));
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const size = qr.modules.size;
  const total = size + qz * 2;

  const pathSegments = [];
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      if (qr.modules.get(row, col)) {
        pathSegments.push(`M${col + qz} ${row + qz}h1v1h-1z`);
      }
    }
  }

  const labelAttr = ariaLabel || `Gate check-in QR code ${text}`;
  return (
    `<svg class="${escapeIdCardHtml(className)}" xmlns="http://www.w3.org/2000/svg" ` +
    `viewBox="0 0 ${total} ${total}" role="img" aria-label="${escapeIdCardHtml(labelAttr)}" ` +
    `data-qr-payload="${escapeIdCardHtml(text)}" shape-rendering="crispEdges">` +
    `<rect x="0" y="0" width="${total}" height="${total}" fill="${escapeIdCardHtml(lightColor)}"/>` +
    `<path d="${pathSegments.join("")}" fill="${escapeIdCardHtml(darkColor)}"/>` +
    `</svg>`
  );
}

/**
 * Encodes an ASCII string (char codes 32..126) into ISO/IEC 15417 Code 128B bar geometry.
 * Returns normalized text, symbol values, checksum, quiet zone width, total modules, and black bar rectangles.
 */
export function encodeCode128B(input, { quietModules = 10 } = {}) {
  const sanitized = String(input ?? "")
    .replace(/[^\x20-\x7E]/g, "")
    .trim()
    .slice(0, 48);
  const text = sanitized || "SF-STUDENT";
  const qz = Math.max(6, Math.min(20, Number(quietModules) || 10));

  const values = [CODE128_START_B];
  let checksumSum = CODE128_START_B;

  for (let i = 0; i < text.length; i++) {
    const val = text.charCodeAt(i) - 32;
    values.push(val);
    checksumSum += val * (i + 1);
  }

  const checksum = checksumSum % 103;
  values.push(checksum);
  values.push(CODE128_STOP);

  const bars = [];
  let cursor = qz;

  for (const val of values) {
    const pattern = CODE128_PATTERNS[val];
    for (let j = 0; j < pattern.length; j++) {
      const width = Number(pattern[j]);
      if (j % 2 === 0) {
        bars.push({ x: cursor, width });
      }
      cursor += width;
    }
  }

  const totalModules = cursor + qz;
  return {
    text,
    values,
    checksum,
    quietModules: qz,
    totalModules,
    bars,
  };
}

/**
 * Builds a crisp, print-ready inline vector SVG Code 128B barcode.
 */
export function buildCode128Svg(value, {
  height = 38,
  quietModules = 10,
  barColor = "#0f172a",
  background = "#ffffff",
  showLabel = true,
  ariaLabel = "",
} = {}) {
  const encoded = encodeCode128B(value, { quietModules });
  const barHeight = Math.max(20, Number(height) || 38);
  const rects = encoded.bars
    .map((b) => `<rect x="${b.x}" y="0" width="${b.width}" height="${barHeight}" fill="${escapeIdCardHtml(barColor)}"/>`)
    .join("");
  const labelAttr = ariaLabel || `Barcode ${encoded.text}`;

  const svg =
    `<svg class="sf-id-barcode-svg" xmlns="http://www.w3.org/2000/svg" ` +
    `viewBox="0 0 ${encoded.totalModules} ${barHeight}" preserveAspectRatio="none" ` +
    `role="img" aria-label="${escapeIdCardHtml(labelAttr)}" shape-rendering="crispEdges">` +
    `<rect x="0" y="0" width="${encoded.totalModules}" height="${barHeight}" fill="${escapeIdCardHtml(background)}"/>` +
    rects +
    `</svg>`;

  if (!showLabel) return svg;
  return (
    `<div class="sf-id-barcode-box">` +
    svg +
    `<div class="sf-id-barcode-text">${escapeIdCardHtml(encoded.text)}</div>` +
    `</div>`
  );
}

export function resolveIdCardTheme(themeKey, customColors = null) {
  if (themeKey === "custom" && customColors && typeof customColors === "object") {
    const primary = normalizeHexColor(customColors.primary, "#0f2a5c");
    const accent = normalizeHexColor(customColors.accent, "#c59b27");
    const surface = normalizeHexColor(customColors.surface, "#ffffff");
    const primaryRgb = hexToRgb(primary, [15, 42, 92]);
    const accentRgb = hexToRgb(accent, [197, 155, 39]);
    const surfaceRgb = hexToRgb(surface, [255, 255, 255]);
    const headerInk = getContrastTextColor(primary);
    const headerInkRgb = hexToRgb(headerInk, [255, 255, 255]);
    return {
      id: "custom",
      label: "Custom Theme",
      primary,
      primaryRgb,
      primarySoft: rgbToHex(mixWithWhite(primaryRgb, 0.9)),
      accent,
      accentRgb,
      surface,
      surfaceRgb,
      headerInk,
      headerInkRgb,
      ink: "#0f172a",
      muted: "#475569",
      border: "#cbd5e1",
    };
  }
  return ID_CARD_THEMES[themeKey] || ID_CARD_THEMES.navy;
}

export function getDefaultValidThruLabel(referenceDate = new Date()) {
  const d = referenceDate instanceof Date && !Number.isNaN(referenceDate.getTime()) ? referenceDate : new Date();
  const nextYear = d.getMonth() >= 7 ? d.getFullYear() + 1 : d.getFullYear();
  return `Aug ${nextYear}`;
}

function buildCrestMarkup(schoolLogoUrl, schoolName) {
  const safeLogo = sanitizeStudentPhotoSource(schoolLogoUrl, 240000);
  if (safeLogo) {
    return `<img class="sf-id-crest-img" src="${escapeIdCardHtml(safeLogo)}" alt="${escapeIdCardHtml(schoolName)} crest">`;
  }
  return (
    `<span class="sf-id-crest-fallback" aria-hidden="true">` +
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="M12 2L3 6v6c0 5.25 3.84 10.16 9 11.4 5.16-1.24 9-6.15 9-11.4V6l-9-4z"/>` +
    `<path d="M8 11l4-2 4 2-4 2-4-2z"/>` +
    `</svg></span>`
  );
}

function buildPhotoMarkup(photoUrl, fullName) {
  const safePhoto = sanitizeStudentPhotoSource(photoUrl, 240000);
  const initials = getStudentInitials(fullName);
  if (safePhoto) {
    return `<img class="sf-id-photo-img" src="${escapeIdCardHtml(safePhoto)}" alt="Photo of ${escapeIdCardHtml(fullName || "Student")}">`;
  }
  return `<div class="sf-id-photo-initials" aria-label="No student photo">${escapeIdCardHtml(initials)}</div>`;
}

function buildWatermarkMarkup(watermarkUrl, opacity, placement) {
  const safeWm = sanitizeStudentPhotoSource(watermarkUrl, 220000);
  if (!safeWm) return "";
  const clampedOpacity = Math.max(0.04, Math.min(0.3, Number(opacity) || 0.1));
  const mode = VALID_WATERMARK_PLACEMENTS.has(placement) ? placement : "center";

  if (mode === "tiled") {
    const tiles = Array.from({ length: 6 })
      .map(() => `<img class="sf-id-wm-tile-img" src="${escapeIdCardHtml(safeWm)}" alt="">`)
      .join("");
    return `<div class="sf-id-watermark sf-id-watermark--tiled" style="opacity:${clampedOpacity}" aria-hidden="true">${tiles}</div>`;
  }
  return (
    `<div class="sf-id-watermark sf-id-watermark--${mode}" style="opacity:${clampedOpacity}" aria-hidden="true">` +
    `<img class="sf-id-wm-img" src="${escapeIdCardHtml(safeWm)}" alt="">` +
    `</div>`
  );
}

/**
 * Builds the structured list of emergency contact lines for the back face of a student ID card,
 * honoring administrator-configured emergency contact toggles.
 */
export function buildEmergencyContactEntries(student, options = {}) {
  const fields = normalizeEmergencyFields(options.emergencyFields);
  const guardianParts = [];
  if (fields.showGuardianName && student?.guardian_name) {
    guardianParts.push({ type: "name", text: String(student.guardian_name).trim() });
  }
  if (fields.showGuardianPhone && student?.guardian_phone) {
    guardianParts.push({ type: "phone", text: String(student.guardian_phone).trim() });
  }
  if (fields.showGuardianEmail && student?.guardian_email) {
    guardianParts.push({ type: "email", text: String(student.guardian_email).trim() });
  }
  const hasAnyGuardianToggle = fields.showGuardianName || fields.showGuardianPhone || fields.showGuardianEmail;
  const schoolAddress = fields.showSchoolAddress ? String(options.schoolAddress || "").trim() : "";
  const hotline = fields.showEmergencyHotline && fields.emergencyHotline ? fields.emergencyHotline : "";

  return {
    fields,
    hasAnyGuardianToggle,
    guardianParts,
    schoolAddress,
    hotline,
  };
}

/**
 * Builds the HTML for a single CR80 student ID card (Front face, plus optional Back face).
 */
export function buildStudentIdCardHtml(student, options = {}) {
  const orientation = options.orientation === "portrait" ? "portrait" : "landscape";
  const theme = resolveIdCardTheme(options.theme, options.customColors);
  const schoolName = String(options.schoolName || "SchoolFlow Academy").trim() || "SchoolFlow Academy";
  const schoolLogoUrl = options.schoolLogoUrl || "";
  const academicSession = String(options.academicSession || "").trim();
  const validThru = String(options.validThru || "").trim();
  const includeBack = Boolean(options.includeBack);
  const resolvedIssueDate = resolveEffectiveIssueDate(options);
  const resolvedSignature = resolveEffectiveSignatureConfig(options);

  const fullName = String(student?.full_name || "Student").trim();
  const className = String(student?.class_name || options.className || "Unassigned").trim();
  const admissionCode = String(student?.student_code || "").trim();
  const barcodeValue = resolveStudentBarcodeValue(student);
  const qrPayload = resolveStudentQrPayload(student);
  const displayCode = admissionCode || barcodeValue;
  const photoUrl = student?.photo_url || "";

  const watermarkHtml = buildWatermarkMarkup(
    options.watermarkUrl || "",
    options.watermarkOpacity ?? 0.1,
    options.watermarkPlacement || "center"
  );

  const themeVars =
    `--id-primary:${theme.primary};` +
    `--id-primary-soft:${theme.primarySoft};` +
    `--id-accent:${theme.accent};` +
    `--id-surface:${theme.surface || "#ffffff"};` +
    `--id-header-ink:${theme.headerInk || "#ffffff"};` +
    `--id-ink:${theme.ink};` +
    `--id-muted:${theme.muted};` +
    `--id-border:${theme.border}`;

  const barcodeSvgFront = buildCode128Svg(barcodeValue, {
    height: orientation === "portrait" ? 36 : 30,
    quietModules: 10,
    showLabel: true,
    ariaLabel: `Admission barcode ${barcodeValue}`,
  });

  const qrSvgFront = buildQrCodeSvg(qrPayload, {
    quietModules: 2,
    ariaLabel: `Gate check-in QR code for ${fullName}`,
  });

  const safeStudentSigUrl = sanitizeStudentPhotoSource(student?.signature_url || "", 160000);
  const showFrontSigStrip =
    !includeBack && resolvedSignature.hasVisibleLine && Boolean(resolvedSignature.authoritySignatureUrl);
  let frontSigStripHtml = "";
  if (showFrontSigStrip) {
    const frontCols = [];
    if (resolvedSignature.showAuthoritySignature) {
      frontCols.push(
        `<div class="sf-id-front-sig-col" data-front-sig-slot="authority">` +
          `<div class="sf-id-front-sig-ink"><img class="sf-id-sig-img" src="${escapeIdCardHtml(resolvedSignature.authoritySignatureUrl)}" alt="${escapeIdCardHtml(resolvedSignature.authorityLabel)} signature"></div>` +
          `<div class="sf-id-front-sig-line"><span>${escapeIdCardHtml(resolvedSignature.authorityLabel)}</span></div>` +
        `</div>`
      );
    }
    if (resolvedSignature.showStudentSignature) {
      const stuFrontImg = safeStudentSigUrl
        ? `<img class="sf-id-sig-img sf-id-sig-img--student" src="${escapeIdCardHtml(safeStudentSigUrl)}" alt="${escapeIdCardHtml(resolvedSignature.studentLabel)}">`
        : "";
      frontCols.push(
        `<div class="sf-id-front-sig-col" data-front-sig-slot="student">` +
          `<div class="sf-id-front-sig-ink">${stuFrontImg}</div>` +
          `<div class="sf-id-front-sig-line"><span>${escapeIdCardHtml(resolvedSignature.studentLabel)}</span></div>` +
        `</div>`
      );
    }
    if (frontCols.length) {
      frontSigStripHtml = `<div class="sf-id-front-sig-strip">${frontCols.join("")}</div>`;
    }
  }

  const frontFace =
    `<article class="sf-id-card sf-id-card--${orientation} sf-id-card--front${showFrontSigStrip ? " sf-id-card--has-front-sig" : ""}" style="${themeVars}" data-student-id="${escapeIdCardHtml(student?.id || "")}">` +
      `<header class="sf-id-header">` +
        `<div class="sf-id-crest">${buildCrestMarkup(schoolLogoUrl, schoolName)}</div>` +
        `<div class="sf-id-school-meta">` +
          `<div class="sf-id-school-name">${escapeIdCardHtml(schoolName)}</div>` +
          `<div class="sf-id-card-subtitle">Official Student Identity Card</div>` +
        `</div>` +
        `<div class="sf-id-role-tag">STUDENT</div>` +
      `</header>` +
      `<div class="sf-id-accent-bar" aria-hidden="true"></div>` +
      `<div class="sf-id-body">` +
        watermarkHtml +
        `<div class="sf-id-photo-frame">${buildPhotoMarkup(photoUrl, fullName)}</div>` +
        `<div class="sf-id-details">` +
          `<div class="sf-id-student-name">${escapeIdCardHtml(fullName)}</div>` +
          `<dl class="sf-id-fields">` +
            `<div class="sf-id-field sf-id-field--wide">` +
              `<dt>Admission No.</dt>` +
              `<dd class="sf-id-mono">${escapeIdCardHtml(displayCode)}</dd>` +
            `</div>` +
            `<div class="sf-id-field">` +
              `<dt>Class</dt>` +
              `<dd>${escapeIdCardHtml(className)}</dd>` +
            `</div>` +
            (academicSession
              ? `<div class="sf-id-field"><dt>Session</dt><dd class="sf-id-tabular">${escapeIdCardHtml(academicSession)}</dd></div>`
              : "") +
            (resolvedIssueDate.showOnFront
              ? `<div class="sf-id-field" data-front-field="issue-date"><dt>${escapeIdCardHtml(resolvedIssueDate.label)}</dt><dd class="sf-id-tabular">${escapeIdCardHtml(resolvedIssueDate.formatted)}</dd></div>`
              : "") +
            (validThru
              ? `<div class="sf-id-field"><dt>Valid Thru</dt><dd class="sf-id-tabular">${escapeIdCardHtml(validThru)}</dd></div>`
              : "") +
          `</dl>` +
        `</div>` +
        `<div class="sf-id-qr-panel" title="Scan at school gate for instant attendance check-in">` +
          qrSvgFront +
          `<span class="sf-id-qr-caption">GATE QR</span>` +
        `</div>` +
      `</div>` +
      frontSigStripHtml +
      `<footer class="sf-id-barcode-band">${barcodeSvgFront}</footer>` +
    `</article>`;

  if (!includeBack) {
    return `<div class="sf-id-card-pair sf-id-card-pair--${orientation}">${frontFace}</div>`;
  }

  const barcodeSvgBack = buildCode128Svg(barcodeValue, {
    height: 24,
    quietModules: 10,
    showLabel: true,
    ariaLabel: `Verification barcode ${barcodeValue}`,
  });

  const emergency = buildEmergencyContactEntries(student, options);
  const guardianMarkup = emergency.guardianParts
    .map((p) => {
      if (p.type === "name") return `<strong>${escapeIdCardHtml(p.text)}</strong>`;
      if (p.type === "phone") return `<span class="sf-id-tabular">${escapeIdCardHtml(p.text)}</span>`;
      return `<span>${escapeIdCardHtml(p.text)}</span>`;
    })
    .join(" · ");

  const backBlocks = [];
  if (emergency.hasAnyGuardianToggle) {
    backBlocks.push(
      `<div class="sf-id-back-block" data-back-block="guardian">` +
        `<div class="sf-id-back-label">Emergency Guardian Contact</div>` +
        `<div class="sf-id-back-value">${guardianMarkup || "Contact school administration office"}</div>` +
      `</div>`
    );
  }
  if (emergency.hotline) {
    backBlocks.push(
      `<div class="sf-id-back-block" data-back-block="hotline">` +
        `<div class="sf-id-back-label">School Emergency Hotline</div>` +
        `<div class="sf-id-back-value sf-id-tabular"><strong>${escapeIdCardHtml(emergency.hotline)}</strong></div>` +
      `</div>`
    );
  }
  if (emergency.schoolAddress) {
    backBlocks.push(
      `<div class="sf-id-back-block" data-back-block="campus">` +
        `<div class="sf-id-back-label">School Campus</div>` +
        `<div class="sf-id-back-value">${escapeIdCardHtml(emergency.schoolAddress)}</div>` +
      `</div>`
    );
  }
  if (emergency.fields.showReturnNotice) {
    backBlocks.push(
      `<p class="sf-id-back-notice">This card remains the property of ${escapeIdCardHtml(schoolName)}. It is non-transferable and must be presented on campus. If found, please return to the school administration office.</p>`
    );
  }
  if (resolvedSignature.hasVisibleLine) {
    const sigCols = [];
    if (resolvedSignature.showAuthoritySignature) {
      const sigImgHtml = resolvedSignature.authoritySignatureUrl
        ? `<img class="sf-id-sig-img" src="${escapeIdCardHtml(resolvedSignature.authoritySignatureUrl)}" alt="${escapeIdCardHtml(resolvedSignature.authorityLabel)} signature">`
        : "";
      sigCols.push(
        `<div class="sf-id-sig-col" data-sig-slot="authority">` +
          `<div class="sf-id-sig-ink">${sigImgHtml}</div>` +
          `<div class="sf-id-sig-line"><span>${escapeIdCardHtml(resolvedSignature.authorityLabel)}</span></div>` +
        `</div>`
      );
    }
    if (resolvedSignature.showStudentSignature) {
      const stuSigImgHtml = safeStudentSigUrl
        ? `<img class="sf-id-sig-img sf-id-sig-img--student" src="${escapeIdCardHtml(safeStudentSigUrl)}" alt="${escapeIdCardHtml(resolvedSignature.studentLabel)}">`
        : "";
      sigCols.push(
        `<div class="sf-id-sig-col" data-sig-slot="student">` +
          `<div class="sf-id-sig-ink">${stuSigImgHtml}</div>` +
          `<div class="sf-id-sig-line"><span>${escapeIdCardHtml(resolvedSignature.studentLabel)}</span></div>` +
        `</div>`
      );
    }
    const singleMod = sigCols.length === 1 ? " sf-id-sig-row--single" : "";
    backBlocks.push(`<div class="sf-id-sig-row${singleMod}">${sigCols.join("")}</div>`);
  }

  const backFace =
    `<article class="sf-id-card sf-id-card--${orientation} sf-id-card--back" style="${themeVars}">` +
      `<header class="sf-id-back-header">` +
        `<span>EMERGENCY &amp; VERIFICATION</span>` +
        (resolvedIssueDate.showOnBack
          ? `<span class="sf-id-tabular" data-back-field="issue-date">${escapeIdCardHtml(resolvedIssueDate.label)} ${escapeIdCardHtml(resolvedIssueDate.formatted)}</span>`
          : "") +
      `</header>` +
      `<div class="sf-id-back-body">` +
        watermarkHtml +
        backBlocks.join("") +
      `</div>` +
      `<footer class="sf-id-barcode-band sf-id-barcode-band--back">${barcodeSvgBack}</footer>` +
    `</article>`;

  return `<div class="sf-id-card-pair sf-id-card-pair--${orientation}">${frontFace}${backFace}</div>`;
}

/**
 * Shared CSS for CR80 Student ID cards (used both in live preview and print-ready iframe).
 */
export function getStudentIdCardPrintCss({ orientation = "landscape", showCropMarks = true } = {}) {
  const isPortrait = orientation === "portrait";
  return `
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    body { margin: 0; padding: 0; font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; background: #ffffff; }
    .sf-id-sheet-head { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 1px solid #cbd5e1; padding-bottom: 4mm; margin-bottom: 6mm; }
    .sf-id-sheet-head h1 { margin: 0; font-size: 13pt; font-weight: 700; color: #0f172a; }
    .sf-id-sheet-head p { margin: 0; font-size: 8.5pt; color: #475569; }
    .sf-id-sheet-grid { display: flex; flex-wrap: wrap; gap: 6mm; align-items: flex-start; }
    .sf-id-card-pair { display: inline-flex; flex-wrap: wrap; gap: 4mm; break-inside: avoid; page-break-inside: avoid; }
    .sf-id-card {
      position: relative;
      display: flex;
      flex-direction: column;
      background: var(--id-surface, #ffffff);
      border: ${showCropMarks ? "0.35mm dashed #94a3b8" : "0.3mm solid #cbd5e1"};
      border-radius: 3.18mm;
      overflow: hidden;
      color: var(--id-ink, #0f172a);
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .sf-id-card--landscape { width: 85.6mm; height: 53.98mm; }
    .sf-id-card--portrait { width: 53.98mm; height: 85.6mm; }
    .sf-id-header {
      position: relative;
      z-index: 2;
      display: flex;
      align-items: center;
      gap: 2.2mm;
      padding: ${isPortrait ? "2.6mm 3mm" : "2.2mm 3.2mm"};
      background: var(--id-primary, #0f2a5c);
      color: var(--id-header-ink, #ffffff);
      flex-shrink: 0;
    }
    .sf-id-crest {
      width: 7.4mm;
      height: 7.4mm;
      border-radius: 1.6mm;
      background: rgba(255,255,255,0.16);
      border: 0.25mm solid currentColor;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      flex-shrink: 0;
    }
    .sf-id-crest-img { width: 100%; height: 100%; object-fit: cover; background: #ffffff; display: block; }
    .sf-id-crest-fallback { display: flex; align-items: center; justify-content: center; width: 5mm; height: 5mm; color: inherit; }
    .sf-id-crest-fallback svg { width: 100%; height: 100%; }
    .sf-id-school-meta { flex: 1; min-width: 0; }
    .sf-id-school-name { font-size: ${isPortrait ? "7.4pt" : "8.2pt"}; font-weight: 800; letter-spacing: 0.02em; text-transform: uppercase; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sf-id-card-subtitle { font-size: 5.5pt; letter-spacing: 0.04em; text-transform: uppercase; opacity: 0.85; margin-top: 0.4mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sf-id-role-tag { font-size: 5.6pt; font-weight: 800; letter-spacing: 0.08em; padding: 0.8mm 1.8mm; border: 0.25mm solid currentColor; border-radius: 1mm; flex-shrink: 0; opacity: 0.9; }
    .sf-id-card--portrait .sf-id-role-tag { display: none; }
    .sf-id-accent-bar { position: relative; z-index: 2; height: 0.9mm; background: var(--id-accent, #c59b27); flex-shrink: 0; }

    .sf-id-body {
      position: relative;
      flex: 1;
      display: ${isPortrait ? "grid" : "flex"};
      ${isPortrait
        ? "grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: auto 1fr; align-items: start; justify-items: center; gap: 2mm 2.2mm; padding: 2.5mm 3mm 1.6mm;"
        : "flex-direction: row; align-items: center; gap: 2.3mm; padding: 2.2mm 2.8mm 1.6mm;"}
      min-height: 0;
      background: var(--id-surface, #ffffff);
      overflow: hidden;
    }
    .sf-id-body > :not(.sf-id-watermark),
    .sf-id-back-body > :not(.sf-id-watermark) { position: relative; z-index: 1; }

    .sf-id-watermark {
      position: absolute;
      inset: 0;
      z-index: 0;
      pointer-events: none;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sf-id-watermark--center .sf-id-wm-img { width: 22mm; height: 22mm; object-fit: contain; }
    .sf-id-watermark--corner { align-items: flex-end; justify-content: flex-end; padding: 1.6mm 2.2mm; }
    .sf-id-watermark--corner .sf-id-wm-img { width: 14mm; height: 14mm; object-fit: contain; }
    .sf-id-watermark--tiled { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; padding: 2mm; align-items: center; justify-items: center; transform: rotate(-16deg) scale(1.12); }
    .sf-id-wm-tile-img { width: 10mm; height: 10mm; object-fit: contain; }

    .sf-id-photo-frame {
      ${isPortrait ? "grid-column: 1; grid-row: 1;" : ""}
      width: ${isPortrait ? "21mm" : "18.5mm"};
      height: ${isPortrait ? "24.5mm" : "24mm"};
      border-radius: 1.8mm;
      border: 0.35mm solid var(--id-border, #cbd5e1);
      background: var(--id-primary-soft, #eef3fb);
      overflow: hidden;
      flex-shrink: 0;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sf-id-photo-img { width: 100%; height: 100%; object-fit: cover; object-position: center 20%; display: block; }
    .sf-id-photo-initials { font-size: 13pt; font-weight: 800; color: var(--id-primary, #0f2a5c); letter-spacing: 0.04em; }

    .sf-id-details {
      ${isPortrait ? "grid-column: 1 / -1; grid-row: 2;" : ""}
      flex: 1;
      min-width: 0;
      width: ${isPortrait ? "100%" : "auto"};
      display: flex;
      flex-direction: column;
      justify-content: center;
      text-align: ${isPortrait ? "center" : "left"};
    }
    .sf-id-qr-panel {
      ${isPortrait ? "grid-column: 2; grid-row: 1; align-self: center;" : ""}
      width: ${isPortrait ? "22mm" : "19.5mm"};
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.8mm;
      padding: 1.1mm;
      background: #ffffff;
      border: 0.3mm solid var(--id-border, #cbd5e1);
      border-radius: 1.6mm;
    }
    .sf-id-qr-svg { width: 100%; height: auto; aspect-ratio: 1 / 1; display: block; }
    .sf-id-qr-caption { font-size: 4.8pt; font-weight: 800; letter-spacing: 0.09em; text-transform: uppercase; color: var(--id-primary, #0f2a5c); line-height: 1; }
    .sf-id-student-name {
      font-size: ${isPortrait ? "9pt" : "9.2pt"};
      font-weight: 800;
      color: var(--id-ink, #0f172a);
      line-height: 1.18;
      margin-bottom: 1.4mm;
      overflow: hidden;
      display: -webkit-box;
      -webkit-line-clamp: 2;
      -webkit-box-orient: vertical;
    }
    .sf-id-fields {
      margin: 0;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 1mm 1.8mm;
      text-align: left;
    }
    .sf-id-field { min-width: 0; }
    .sf-id-field--wide { grid-column: 1 / -1; }
    .sf-id-field dt { font-size: 4.9pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--id-muted, #475569); line-height: 1.1; }
    .sf-id-field dd { margin: 0.3mm 0 0; font-size: 7pt; font-weight: 700; color: var(--id-ink, #0f172a); line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sf-id-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-variant-numeric: tabular-nums; letter-spacing: 0.02em; }
    .sf-id-tabular { font-variant-numeric: tabular-nums; }

    .sf-id-barcode-band {
      position: relative;
      z-index: 2;
      padding: 1.2mm 3.2mm 1.6mm;
      border-top: 0.25mm solid #e2e8f0;
      background: #ffffff;
      flex-shrink: 0;
    }
    .sf-id-barcode-band--back { padding: 1mm 3.2mm 1.4mm; }
    .sf-id-barcode-box { display: flex; flex-direction: column; align-items: center; width: 100%; }
    .sf-id-barcode-svg { width: 100%; max-width: ${isPortrait ? "45mm" : "66mm"}; height: ${isPortrait ? "9mm" : "7.4mm"}; display: block; }
    .sf-id-barcode-band--back .sf-id-barcode-svg { height: 6.2mm; }
    .sf-id-barcode-text { margin-top: 0.5mm; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 6pt; font-weight: 700; letter-spacing: 0.1em; color: #0f172a; line-height: 1; font-variant-numeric: tabular-nums; }

    .sf-id-back-header {
      position: relative;
      z-index: 2;
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: 1.8mm 3.2mm;
      background: var(--id-primary, #0f2a5c);
      color: var(--id-header-ink, #ffffff);
      font-size: 5.8pt;
      font-weight: 700;
      letter-spacing: 0.06em;
      flex-shrink: 0;
    }
    .sf-id-back-body {
      position: relative;
      flex: 1;
      padding: 2.2mm 3.2mm 1.6mm;
      display: flex;
      flex-direction: column;
      gap: 1.3mm;
      min-height: 0;
      background: var(--id-surface, #ffffff);
      overflow: hidden;
    }
    .sf-id-back-label { font-size: 5.1pt; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: var(--id-muted, #475569); }
    .sf-id-back-value { font-size: 6.7pt; color: var(--id-ink, #0f172a); line-height: 1.22; margin-top: 0.25mm; overflow: hidden; text-overflow: ellipsis; }
    .sf-id-back-notice { margin: 0.3mm 0 0; font-size: 5.5pt; color: #475569; line-height: 1.3; }
    .sf-id-sig-row { margin-top: auto; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4mm; padding-top: 1mm; align-items: end; }
    .sf-id-sig-row--single { grid-template-columns: minmax(0, 1fr); max-width: 65%; margin-left: auto; margin-right: auto; width: 100%; }
    .sf-id-sig-col { display: flex; flex-direction: column; align-items: stretch; min-width: 0; }
    .sf-id-sig-ink { height: 4.5mm; display: flex; align-items: flex-end; justify-content: center; margin-bottom: 0.4mm; }
    .sf-id-sig-img { max-height: 4.4mm; max-width: 100%; object-fit: contain; display: block; }
    .sf-id-sig-line { border-top: 0.25mm solid #94a3b8; padding-top: 0.5mm; text-align: center; font-size: 5.1pt; color: #475569; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sf-id-front-sig-strip { position: relative; z-index: 2; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4mm; padding: 0.6mm 3.2mm 0.8mm; background: var(--id-surface, #ffffff); border-top: 0.2mm dashed #e2e8f0; flex-shrink: 0; }
    .sf-id-front-sig-col { display: flex; flex-direction: column; align-items: stretch; min-width: 0; }
    .sf-id-front-sig-ink { height: 3.4mm; display: flex; align-items: flex-end; justify-content: center; margin-bottom: 0.3mm; }
    .sf-id-front-sig-ink .sf-id-sig-img { max-height: 3.3mm; }
    .sf-id-front-sig-line { border-top: 0.22mm solid #94a3b8; padding-top: 0.35mm; text-align: center; font-size: 4.5pt; color: #475569; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .sf-id-card--has-front-sig .sf-id-photo-frame { height: ${isPortrait ? "22mm" : "20.5mm"}; }
    .sf-id-card--has-front-sig .sf-id-barcode-band { padding: 0.8mm 3.2mm 1.1mm; }
    .sf-id-card--has-front-sig .sf-id-barcode-svg { height: ${isPortrait ? "7.2mm" : "5.8mm"}; }

    @media print {
      .sf-id-sheet-head { margin-bottom: 5mm; }
    }
  `;
}

/**
 * Builds the full printable body HTML for one or many student ID cards on an A4 cut sheet.
 */
export function buildPrintableIdCardsSheetHtml(studentsList = [], options = {}) {
  const list = Array.isArray(studentsList) ? studentsList : [];
  const schoolName = String(options.schoolName || "SchoolFlow Academy").trim() || "SchoolFlow Academy";
  const orientation = options.orientation === "portrait" ? "portrait" : "landscape";
  const subtitle = options.subtitle || `${list.length} CR80 student ID card${list.length === 1 ? "" : "s"} (with Gate QR code & Code 128 barcode) · Cut along dashed border & laminate`;

  const cardsHtml = list.map((stu) => buildStudentIdCardHtml(stu, options)).join("");
  return (
    `<div class="sf-id-sheet">` +
      `<div class="sf-id-sheet-head">` +
        `<h1>${escapeIdCardHtml(schoolName)} — Student ID Cards</h1>` +
        `<p>${escapeIdCardHtml(subtitle)}</p>` +
      `</div>` +
      `<div class="sf-id-sheet-grid sf-id-sheet-grid--${orientation}">${cardsHtml}</div>` +
    `</div>`
  );
}
