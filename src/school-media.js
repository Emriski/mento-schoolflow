// Shared Zero-Cost School Media Helpers
// - Safe data URL validation for uploaded receipt photos and school crests
// - Browser-side Canvas compression (keeps uploads crisp yet tiny for $0 storage)
// - Cross-portal school crest rendering in headers, sidebars, admissions, and receipts

export const SAFE_MEDIA_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
const ALLOWED_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

const DEFAULT_GRAD_CAP_SVG =
  '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/></svg>';

export function isSafeImageDataUrl(value, maxLen = 350000) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLen &&
    SAFE_MEDIA_DATA_URL_RE.test(value)
  );
}

export function estimateDataUrlKb(dataUrl) {
  if (!dataUrl || typeof dataUrl !== "string") return 0;
  const idx = dataUrl.indexOf(",");
  if (idx < 0) return 0;
  const bytes = Math.round(((dataUrl.length - idx - 1) * 3) / 4);
  return Math.max(1, Math.round(bytes / 1024));
}

function loadImageFromFile(file, maxRawBytes) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error("Please choose an image file."));
      return;
    }
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      reject(new Error("Please upload a PNG, JPG, or WebP image."));
      return;
    }
    if (file.size > maxRawBytes) {
      reject(
        new Error(
          `Image is too large (max ${Math.round(maxRawBytes / (1024 * 1024))} MB before compression).`
        )
      );
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read the selected image file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Selected file is not a valid image."));
      img.onload = () => resolve(img);
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

export async function compressReceiptImageToDataUrl(file) {
  const img = await loadImageFromFile(file, 8 * 1024 * 1024);
  const maxEdgeSteps = [1100, 900, 720];
  const qualitySteps = [0.76, 0.62, 0.5];
  const maxLen = 190000;

  for (let s = 0; s < maxEdgeSteps.length; s++) {
    const maxEdge = maxEdgeSteps[s];
    const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 1) * scale));
    const h = Math.max(1, Math.round((img.height || 1) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser image processing is unavailable.");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    for (const q of qualitySteps) {
      const dataUrl = canvas.toDataURL("image/jpeg", q);
      if (isSafeImageDataUrl(dataUrl, maxLen)) {
        return dataUrl;
      }
    }
  }
  throw new Error("Could not compress receipt photo enough. Please try a clearer, cropped photo.");
}

export async function compressSchoolLogoToDataUrl(file) {
  const img = await loadImageFromFile(file, 4 * 1024 * 1024);
  const maxEdge = 240;
  const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
  const w = Math.max(1, Math.round((img.width || 1) * scale));
  const h = Math.max(1, Math.round((img.height || 1) * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser image processing is unavailable.");
  ctx.drawImage(img, 0, 0, w, h);

  const preferredMime = file.type === "image/jpeg" ? "image/jpeg" : "image/png";
  let dataUrl = canvas.toDataURL(preferredMime, 0.88);
  if (!isSafeImageDataUrl(dataUrl, 200000)) {
    dataUrl = canvas.toDataURL("image/webp", 0.84);
  }
  if (!isSafeImageDataUrl(dataUrl, 200000)) {
    ctx.fillStyle = "#ffffff";
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillRect(0, 0, w, h);
    dataUrl = canvas.toDataURL("image/jpeg", 0.82);
  }
  if (!isSafeImageDataUrl(dataUrl, 200000)) {
    throw new Error("Logo image is still too large after resizing. Try a simpler crest image.");
  }
  return dataUrl;
}

export async function compressStudentPhotoToDataUrl(file) {
  const img = await loadImageFromFile(file, 6 * 1024 * 1024);
  const srcW = Math.max(1, img.width || 1);
  const srcH = Math.max(1, img.height || 1);

  // Target crisp 3:4 portrait aspect ratio (300 x 400 px) with head-friendly top-biased crop
  const targetRatio = 3 / 4;
  const srcRatio = srcW / srcH;
  let cropX = 0;
  let cropY = 0;
  let cropW = srcW;
  let cropH = srcH;

  if (srcRatio > targetRatio) {
    cropW = Math.round(srcH * targetRatio);
    cropX = Math.max(0, Math.round((srcW - cropW) / 2));
  } else if (srcRatio < targetRatio) {
    cropH = Math.round(srcW / targetRatio);
    cropY = Math.max(0, Math.round((srcH - cropH) * 0.22));
  }

  const sizeSteps = [
    [300, 400],
    [240, 320],
  ];
  const qualitySteps = [0.84, 0.72, 0.6];
  const maxLen = 175000;

  for (const [targetW, targetH] of sizeSteps) {
    const canvas = document.createElement("canvas");
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser image processing is unavailable.");
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, cropX, cropY, cropW, cropH, 0, 0, targetW, targetH);

    for (const q of qualitySteps) {
      const dataUrl = canvas.toDataURL("image/jpeg", q);
      if (isSafeImageDataUrl(dataUrl, maxLen)) {
        return dataUrl;
      }
    }
  }
  throw new Error("Could not compress student photo enough. Please try a smaller PNG or JPG portrait.");
}

export async function prepareStaffProfilePhotoBlob(file) {
  const maxRawBytes = 6 * 1024 * 1024;
  const img = await loadImageFromFile(file, maxRawBytes);
  const rawMime = String(file.type || "").toLowerCase();
  const targetMime =
    rawMime === "image/png"
      ? "image/png"
      : rawMime === "image/webp"
        ? "image/webp"
        : "image/jpeg";
  const ext =
    targetMime === "image/png" ? "png" : targetMime === "image/webp" ? "webp" : "jpg";

  const srcW = Math.max(1, img.width || 1);
  const srcH = Math.max(1, img.height || 1);
  const side = Math.min(srcW, srcH);
  const cropX = Math.max(0, Math.round((srcW - side) / 2));
  const cropY = Math.max(0, Math.round((srcH - side) * 0.22));
  const outSize = Math.min(512, side);

  const canvas = document.createElement("canvas");
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return {
      blob: file,
      contentType: targetMime,
      ext,
      previewDataUrl: "",
    };
  }
  if (targetMime === "image/jpeg") {
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, outSize, outSize);
  } else {
    ctx.clearRect(0, 0, outSize, outSize);
  }
  ctx.drawImage(img, cropX, cropY, side, side, 0, 0, outSize, outSize);

  const quality = targetMime === "image/png" ? undefined : 0.88;
  const blob = await new Promise((resolve) => {
    if (typeof canvas.toBlob === "function") {
      canvas.toBlob((b) => resolve(b || file), targetMime, quality);
    } else {
      resolve(file);
    }
  });

  if (blob && blob.size > maxRawBytes) {
    throw new Error("Processed profile photo exceeds the 6 MB upload limit.");
  }

  let previewDataUrl = "";
  try {
    const candidate = canvas.toDataURL(targetMime, quality);
    if (isSafeImageDataUrl(candidate, 350000)) {
      previewDataUrl = candidate;
    }
  } catch {
    previewDataUrl = "";
  }

  return {
    blob: blob || file,
    contentType: blob?.type || targetMime,
    ext,
    previewDataUrl,
  };
}

export async function compressIdCardWatermarkToDataUrl(file) {
  const img = await loadImageFromFile(file, 4 * 1024 * 1024);
  const edgeSteps = [340, 260, 200];
  const maxLen = 170000;

  for (const maxEdge of edgeSteps) {
    const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 1) * scale));
    const h = Math.max(1, Math.round((img.height || 1) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Browser image processing is unavailable.");
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);

    // Prefer PNG/WebP to preserve transparency on school seals & watermarks
    const pngUrl = canvas.toDataURL("image/png");
    if (isSafeImageDataUrl(pngUrl, maxLen)) {
      return pngUrl;
    }
    const webpUrl = canvas.toDataURL("image/webp", 0.82);
    if (isSafeImageDataUrl(webpUrl, maxLen)) {
      return webpUrl;
    }
    ctx.fillStyle = "#ffffff";
    ctx.globalCompositeOperation = "destination-over";
    ctx.fillRect(0, 0, w, h);
    const jpegUrl = canvas.toDataURL("image/jpeg", 0.78);
    if (isSafeImageDataUrl(jpegUrl, maxLen)) {
      return jpegUrl;
    }
  }
  throw new Error("Watermark image is still too large after resizing. Try a simpler crest or PNG seal.");
}

export async function compressSignatureImageToDataUrl(file) {
  const img = await loadImageFromFile(file, 3 * 1024 * 1024);
  const maxW = 320;
  const maxH = 110;
  const scale = Math.min(1, maxW / Math.max(1, img.width || 1), maxH / Math.max(1, img.height || 1));
  const w = Math.max(1, Math.round((img.width || 1) * scale));
  const h = Math.max(1, Math.round((img.height || 1) * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Browser image processing is unavailable.");
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const maxLen = 110000;
  const pngUrl = canvas.toDataURL("image/png");
  if (isSafeImageDataUrl(pngUrl, maxLen)) return pngUrl;

  const webpUrl = canvas.toDataURL("image/webp", 0.84);
  if (isSafeImageDataUrl(webpUrl, maxLen)) return webpUrl;

  ctx.fillStyle = "#ffffff";
  ctx.globalCompositeOperation = "destination-over";
  ctx.fillRect(0, 0, w, h);
  const jpegUrl = canvas.toDataURL("image/jpeg", 0.8);
  if (isSafeImageDataUrl(jpegUrl, maxLen)) return jpegUrl;

  throw new Error("Signature image is too large after resizing. Try a tighter crop of the signature.");
}

export function getCachedStudentPhoto(schoolId, studentId) {
  if (!schoolId || !studentId) return "";
  try {
    const raw = localStorage.getItem(`schoolflow-student-photo:${schoolId}:${studentId}`);
    return isSafeImageDataUrl(raw, 220000) ? raw : "";
  } catch {
    return "";
  }
}

export function setCachedStudentPhoto(schoolId, studentId, photoDataUrl) {
  if (!schoolId || !studentId) return;
  try {
    if (isSafeImageDataUrl(photoDataUrl, 220000)) {
      localStorage.setItem(`schoolflow-student-photo:${schoolId}:${studentId}`, photoDataUrl);
    } else {
      localStorage.removeItem(`schoolflow-student-photo:${schoolId}:${studentId}`);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedStudentSignature(schoolId, studentId) {
  if (!schoolId || !studentId) return "";
  try {
    const raw = localStorage.getItem(`schoolflow-student-signature:${schoolId}:${studentId}`);
    return isSafeImageDataUrl(raw, 160000) ? raw : "";
  } catch {
    return "";
  }
}

export function setCachedStudentSignature(schoolId, studentId, sigDataUrl) {
  if (!schoolId || !studentId) return;
  try {
    if (isSafeImageDataUrl(sigDataUrl, 160000)) {
      localStorage.setItem(`schoolflow-student-signature:${schoolId}:${studentId}`, sigDataUrl);
    } else {
      localStorage.removeItem(`schoolflow-student-signature:${schoolId}:${studentId}`);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getCachedSchoolLogo(schoolId) {
  if (!schoolId) return "";
  try {
    const direct = localStorage.getItem(`schoolflow-school-logo:${schoolId}`);
    if (isSafeImageDataUrl(direct, 220000)) return direct;
    const rawTpl = localStorage.getItem(`schoolflow-report-template:${schoolId}`);
    if (rawTpl) {
      const parsed = JSON.parse(rawTpl);
      if (isSafeImageDataUrl(parsed?.logoDataUrl, 220000)) return parsed.logoDataUrl;
    }
  } catch {
    // ignore storage errors
  }
  return "";
}

export function setCachedSchoolLogo(schoolId, logoDataUrl) {
  if (!schoolId) return;
  try {
    if (isSafeImageDataUrl(logoDataUrl, 220000)) {
      localStorage.setItem(`schoolflow-school-logo:${schoolId}`, logoDataUrl);
    } else {
      localStorage.removeItem(`schoolflow-school-logo:${schoolId}`);
    }
  } catch {
    // ignore storage errors
  }
}

export function applySchoolBrandLogo({
  logoDataUrl = "",
  schoolName = "",
  defaultName = "SchoolFlow",
  updateBrandName = false,
} = {}) {
  const safeLogo = isSafeImageDataUrl(logoDataUrl, 220000) ? logoDataUrl : "";
  const logoNodes = document.querySelectorAll(".brand .logo, .sidebar-mobile-brand .logo");
  logoNodes.forEach((node) => {
    node.innerHTML = "";
    if (safeLogo) {
      node.classList.add("has-school-crest");
      const img = document.createElement("img");
      img.src = safeLogo;
      img.alt = schoolName ? `${schoolName} crest` : "School crest";
      img.className = "sf-brand-crest-img";
      img.decoding = "async";
      img.referrerPolicy = "no-referrer";
      img.addEventListener("error", () => {
        node.classList.remove("has-school-crest");
        node.innerHTML = DEFAULT_GRAD_CAP_SVG;
      });
      node.appendChild(img);
    } else {
      node.classList.remove("has-school-crest");
      node.innerHTML = DEFAULT_GRAD_CAP_SVG;
    }
  });

  if (updateBrandName) {
    const cleanName = String(schoolName || "").trim();
    const topBrandName = document.querySelector(".topbar .brand .brand-name");
    if (topBrandName) {
      topBrandName.textContent = cleanName || defaultName;
    }
    const mobileBrandLabel = document.querySelector(".sidebar-mobile-brand > span");
    if (mobileBrandLabel) {
      mobileBrandLabel.textContent = cleanName || defaultName;
    }
  }
}

export async function fetchSchoolBrandLogo({ token, schoolId }) {
  const cached = getCachedSchoolLogo(schoolId);
  if (!token || !schoolId) return cached;
  try {
    const res = await fetch("/api/school/branding", {
      headers: {
        Authorization: `Bearer ${token}`,
        "x-schoolflow-school-id": schoolId,
      },
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      const serverLogo = isSafeImageDataUrl(json?.logoDataUrl, 220000) ? json.logoDataUrl : "";
      if (serverLogo) {
        setCachedSchoolLogo(schoolId, serverLogo);
        return serverLogo;
      }
      if (json?.persisted === true) {
        setCachedSchoolLogo(schoolId, "");
        return "";
      }
    }
  } catch {
    // offline or transient failure -> fall back to cached logo
  }
  return cached;
}

export async function saveSchoolBrandLogo({ token, schoolId, logoDataUrl }) {
  const cleanLogo = isSafeImageDataUrl(logoDataUrl, 220000) ? logoDataUrl : "";
  setCachedSchoolLogo(schoolId, cleanLogo);
  if (!token || !schoolId) return { ok: true, persisted: false, logoDataUrl: cleanLogo };
  try {
    const res = await fetch("/api/school/branding", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "x-schoolflow-school-id": schoolId,
      },
      body: JSON.stringify({ logoDataUrl: cleanLogo }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(json?.error || "Could not sync school crest.");
    }
    return {
      ok: true,
      persisted: Boolean(json?.persisted),
      migrationPending: Boolean(json?.migrationPending),
      logoDataUrl: cleanLogo,
    };
  } catch (err) {
    return {
      ok: false,
      persisted: false,
      error: err?.message || "Could not sync school crest to server.",
      logoDataUrl: cleanLogo,
    };
  }
}
