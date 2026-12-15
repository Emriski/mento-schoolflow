// SchoolFlow Printable Student ID QR Badge Engine & Direct PDF / PNG Downloader
// - Builds school-branded printable ID QR badge models from roster or class student records
// - Exports print-ready A4 cut-sheet PDF (2x3 badges per page with dashed cut guides) via jsPDF
// - Exports high-resolution standalone PNG badges via HTML5 Canvas
// - Preserves exact SF1:<student-uuid> QR payloads compatible with SchoolFlow QR & Barcode Verifiers

import { jsPDF } from "jspdf";
import { buildStudentQrPayload, generateStudentQrDataUrl } from "./qr-attendance.js";
import {
  escapeIdCardHtml,
  getStudentInitials,
  resolveIdCardTheme,
  resolveStudentBarcodeValue,
  sanitizeStudentPhotoSource,
} from "./student-id-card.js";

function sanitizeFilenameSlug(value) {
  return (
    String(value || "schoolflow")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "schoolflow"
  );
}

function detectImageFormat(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  if (dataUrl.startsWith("data:image/png")) return "PNG";
  if (dataUrl.startsWith("data:image/jpeg") || dataUrl.startsWith("data:image/jpg")) return "JPEG";
  if (dataUrl.startsWith("data:image/webp")) return "WEBP";
  return null;
}

/**
 * Generates badge data models (including crisp QR data URLs) for one or more students.
 */
export async function buildStudentQrBadgeModels(
  studentList,
  {
    classes = [],
    schoolName = "SchoolFlow",
    academicSession = "",
    getCachedPhoto = null,
    qrGenerator = generateStudentQrDataUrl,
  } = {}
) {
  const list = Array.isArray(studentList) ? studentList.filter((s) => s && s.id) : [];
  const classNameById = new Map(
    (Array.isArray(classes) ? classes : []).map((c) => [c.id, String(c.name || "").trim()])
  );
  const safeSchool = String(schoolName || "SchoolFlow").trim() || "SchoolFlow";
  const safeSession = String(academicSession || "").trim();

  return Promise.all(
    list.map(async (stu) => {
      const qrDataUrl = await qrGenerator(stu);
      const rawPhoto =
        stu.photo_url || (typeof getCachedPhoto === "function" ? getCachedPhoto(stu.id) : "") || "";
      const photoUrl = sanitizeStudentPhotoSource(rawPhoto, 240000);
      const className =
        String(stu.class_name || "").trim() ||
        classNameById.get(stu.class_id) ||
        "Unassigned class";
      const admissionCode = String(stu.student_code || "").trim();
      const barcodeFallback = resolveStudentBarcodeValue(stu);
      return {
        id: String(stu.id),
        name: String(stu.full_name || "Student").trim() || "Student",
        className,
        code: admissionCode,
        displayCode: admissionCode || barcodeFallback,
        payload: buildStudentQrPayload(stu),
        shortId: `SF1:${String(stu.id || "").slice(0, 8).toUpperCase()}`,
        photoUrl,
        initials: getStudentInitials(stu.full_name),
        schoolName: safeSchool,
        academicSession: safeSession,
        dataUrl: qrDataUrl,
      };
    })
  );
}

/**
 * Builds crisp print CSS for hidden-iframe printing of Student ID QR Badges on A4 paper.
 */
export function getQrBadgesPrintCss(themeInput = "navy", customColors = null) {
  const theme = resolveIdCardTheme(themeInput, customColors);
  return `
@page { size: A4 portrait; margin: 10mm; }
* { box-sizing: border-box; }
body {
  font-family: "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: #0f172a;
  margin: 0;
  padding: 0;
  background: #ffffff;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}
.sheet-head {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 12px;
  border-bottom: 1.5px solid #cbd5e1;
  padding-bottom: 7px;
  margin-bottom: 12px;
}
.sheet-head h1 { font-size: 15px; margin: 0; color: #0f172a; }
.sheet-head span { font-size: 11.5px; color: #475569; }
.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10mm;
}
.badge {
  border: 1.2px dashed #94a3b8;
  border-radius: 10px;
  overflow: hidden;
  background: #ffffff;
  break-inside: avoid;
  page-break-inside: avoid;
  display: flex;
  flex-direction: column;
}
.badge-head {
  background: ${theme.primary};
  color: ${theme.headerInk};
  padding: 8px 11px;
  border-bottom: 2.5px solid ${theme.accent};
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}
.badge-school {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.badge-tag {
  font-size: 9px;
  font-weight: 600;
  opacity: 0.9;
  white-space: nowrap;
}
.badge-body {
  padding: 11px 12px 10px;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
}
.badge-student-row {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  text-align: left;
  padding-bottom: 6px;
  border-bottom: 1px solid #e2e8f0;
}
.badge-avatar {
  width: 34px;
  height: 34px;
  border-radius: 7px;
  object-fit: cover;
  border: 1px solid #cbd5e1;
  flex-shrink: 0;
}
.badge-avatar--initials {
  display: flex;
  align-items: center;
  justify-content: center;
  background: ${theme.primarySoft};
  color: ${theme.primary};
  font-size: 12px;
  font-weight: 700;
}
.badge-name {
  font-size: 13px;
  font-weight: 700;
  color: #0f172a;
  line-height: 1.25;
}
.badge-meta {
  font-size: 11px;
  color: #475569;
  margin-top: 1px;
}
.badge-qr {
  width: 134px;
  height: 134px;
  display: block;
  padding: 4px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
}
.badge-code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-variant-numeric: tabular-nums;
  font-size: 10.5px;
  font-weight: 700;
  color: #1e293b;
  letter-spacing: 0.03em;
}
`;
}

/**
 * Builds escaped print sheet HTML for Student ID QR Badges.
 */
export function buildQrBadgesPrintSheetHtml(
  badgeItems,
  { sheetTitle = "Student ID QR Badges", subtitle = "Cut along dashed borders & laminate" } = {}
) {
  const items = Array.isArray(badgeItems) ? badgeItems : [];
  const cardsHtml = items
    .map((item) => {
      const safePhoto = sanitizeStudentPhotoSource(item.photoUrl || "", 240000);
      const avatarHtml = safePhoto
        ? `<img class="badge-avatar" src="${escapeIdCardHtml(safePhoto)}" alt="${escapeIdCardHtml(item.name)}">`
        : `<span class="badge-avatar badge-avatar--initials" aria-hidden="true">${escapeIdCardHtml(item.initials || getStudentInitials(item.name))}</span>`;
      const metaParts = [item.className, item.code].filter(Boolean).map(escapeIdCardHtml).join(" · ");
      return `
      <article class="badge">
        <div class="badge-head">
          <span class="badge-school">${escapeIdCardHtml(item.schoolName || "SchoolFlow")}</span>
          <span class="badge-tag">${escapeIdCardHtml(item.academicSession || "Student QR ID")}</span>
        </div>
        <div class="badge-body">
          <div class="badge-student-row">
            ${avatarHtml}
            <div style="min-width:0;flex:1">
              <div class="badge-name">${escapeIdCardHtml(item.name)}</div>
              <div class="badge-meta">${metaParts || "Student"}</div>
            </div>
          </div>
          <img class="badge-qr" src="${escapeIdCardHtml(item.dataUrl)}" alt="QR badge for ${escapeIdCardHtml(item.name)}">
          <div class="badge-code">${escapeIdCardHtml(item.displayCode || item.shortId)} · ${escapeIdCardHtml(item.shortId)}</div>
        </div>
      </article>`;
    })
    .join("");

  return `
    <div class="sheet-head">
      <h1>${escapeIdCardHtml(sheetTitle)}</h1>
      <span>${escapeIdCardHtml(subtitle)}</span>
    </div>
    <div class="grid">${cardsHtml}</div>`;
}

/**
 * Generates and downloads a print-ready A4 PDF sheet (6 ID QR badges per page, 2x3 grid)
 * with school theme colors, dashed cut guides, student portraits/initials, and crisp QR codes.
 */
export function downloadStudentQrBadgesPdf(
  badgeItems,
  {
    schoolName = "SchoolFlow",
    sheetTitle = "Student ID QR Badges",
    filenameSlug = "qr-badges",
    theme = "navy",
    customColors = null,
    schoolLogoUrl = "",
  } = {}
) {
  const items = Array.isArray(badgeItems) ? badgeItems : [];
  if (!items.length) {
    throw new Error("No student QR badges available to export.");
  }

  const resolvedTheme = resolveIdCardTheme(theme, customColors);
  const safeLogo = sanitizeStudentPhotoSource(schoolLogoUrl || "", 220000);
  const logoFmt = detectImageFormat(safeLogo);

  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageW = 210;
  const pageH = 297;
  const marginX = 12;
  const headerBottomY = 21;
  const cols = 2;
  const rowsPerPage = 3;
  const perPage = cols * rowsPerPage;
  const gapX = 10;
  const gapY = 8;
  const cardW = (pageW - marginX * 2 - gapX) / cols; // 88mm
  const cardH = (pageH - headerBottomY - 12 - gapY * (rowsPerPage - 1)) / rowsPerPage; // ~82.6mm

  const drawPageHeader = (pageIndex, totalPages) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(`${schoolName} — ${sheetTitle}`, marginX, 13);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Cut along dashed borders & laminate · Page ${pageIndex + 1} of ${totalPages}`,
      pageW - marginX,
      13,
      { align: "right" }
    );

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.line(marginX, 16.5, pageW - marginX, 16.5);
  };

  const totalPages = Math.ceil(items.length / perPage);

  items.forEach((item, idx) => {
    const pageIdx = Math.floor(idx / perPage);
    const slotIdx = idx % perPage;
    if (idx > 0 && slotIdx === 0) {
      doc.addPage();
    }
    if (slotIdx === 0) {
      drawPageHeader(pageIdx, totalPages);
    }

    const col = slotIdx % cols;
    const row = Math.floor(slotIdx / cols);
    const x = marginX + col * (cardW + gapX);
    const y = headerBottomY + row * (cardH + gapY);

    // Card background & dashed cut border
    doc.setFillColor(255, 255, 255);
    doc.rect(x, y, cardW, cardH, "F");
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.35);
    if (typeof doc.setLineDashPattern === "function") {
      doc.setLineDashPattern([2, 1.5], 0);
    }
    doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, "S");
    if (typeof doc.setLineDashPattern === "function") {
      doc.setLineDashPattern([], 0);
    }

    // Top school header band
    const headH = 10.5;
    doc.setFillColor(...resolvedTheme.primaryRgb);
    doc.rect(x + 0.3, y + 0.3, cardW - 0.6, headH, "F");
    doc.setFillColor(...resolvedTheme.accentRgb);
    doc.rect(x + 0.3, y + headH, cardW - 0.6, 1.1, "F");

    let textStartX = x + 3.5;
    if (safeLogo && logoFmt) {
      try {
        doc.addImage(safeLogo, logoFmt, x + 3, y + 1.8, 7, 7);
        textStartX = x + 11.5;
      } catch {
        // Ignore non-decodable logo data
      }
    }

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(...resolvedTheme.headerInkRgb);
    const schoolTitleTrunc = doc.splitTextToSize(String(item.schoolName || schoolName).toUpperCase(), cardW - (textStartX - x) - 22)[0] || "";
    doc.text(schoolTitleTrunc, textStartX, y + 6.6);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.text(String(item.academicSession || "STUDENT QR ID"), x + cardW - 3.2, y + 6.6, {
      align: "right",
    });

    // Student identity row (photo/initials + name + class/code)
    const idRowY = y + headH + 3;
    const avatarSize = 11.5;
    const avatarX = x + 4;
    const safePhoto = sanitizeStudentPhotoSource(item.photoUrl || "", 240000);
    const photoFmt = detectImageFormat(safePhoto);
    let drewPhoto = false;
    if (safePhoto && photoFmt) {
      try {
        doc.addImage(safePhoto, photoFmt, avatarX, idRowY, avatarSize, avatarSize);
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.25);
        doc.rect(avatarX, idRowY, avatarSize, avatarSize, "S");
        drewPhoto = true;
      } catch {
        drewPhoto = false;
      }
    }
    if (!drewPhoto) {
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.roundedRect(avatarX, idRowY, avatarSize, avatarSize, 1.8, 1.8, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(...resolvedTheme.primaryRgb);
      doc.text(
        String(item.initials || getStudentInitials(item.name)),
        avatarX + avatarSize / 2,
        idRowY + avatarSize / 2 + 1.2,
        { align: "center" }
      );
    }

    const metaX = avatarX + avatarSize + 3;
    const metaMaxW = cardW - (metaX - x) - 3.5;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    const nameLine = doc.splitTextToSize(String(item.name || "Student"), metaMaxW)[0] || "Student";
    doc.text(nameLine, metaX, idRowY + 4.5);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    const subLineText = [item.className, item.code].filter(Boolean).join(" · ") || "Student";
    const subLine = doc.splitTextToSize(subLineText, metaMaxW)[0] || "";
    doc.text(subLine, metaX, idRowY + 9.2);

    // Subtle divider under student info
    const dividerY = idRowY + avatarSize + 2.4;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(x + 4, dividerY, x + cardW - 4, dividerY);

    // High-contrast scannable QR code centered cleanly
    const qrSize = 40;
    const qrX = x + (cardW - qrSize) / 2;
    const qrY = dividerY + 2.8;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.roundedRect(qrX - 1.5, qrY - 1.5, qrSize + 3, qrSize + 3, 1.5, 1.5, "FD");
    if (item.dataUrl) {
      const qrFmt = detectImageFormat(item.dataUrl) || "PNG";
      try {
        doc.addImage(item.dataUrl, qrFmt, qrX, qrY, qrSize, qrSize);
      } catch {
        // Skip if QR image failed
      }
    }

    // Bottom code & scan instruction
    const footerY = qrY + qrSize + 5.2;
    doc.setFont("courier", "bold");
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    const codeText = item.code ? `${item.code}  ·  ${item.shortId}` : item.shortId;
    doc.text(codeText, x + cardW / 2, footerY, { align: "center" });

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text("Scan with SchoolFlow QR / ID Verifier", x + cardW / 2, footerY + 3.8, {
      align: "center",
    });
  });

  const fileName = `${sanitizeFilenameSlug(schoolName)}-${sanitizeFilenameSlug(filenameSlug)}.pdf`;
  doc.save(fileName);
  return { fileName, count: items.length, pages: totalPages };
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not load badge image asset."));
    img.src = src;
  });
}

/**
 * Renders a crisp high-resolution standalone PNG ID QR badge for a single student and downloads it.
 */
export async function downloadSingleQrBadgePng(
  badgeItem,
  {
    schoolName = "SchoolFlow",
    theme = "navy",
    customColors = null,
  } = {}
) {
  if (!badgeItem || !badgeItem.dataUrl) {
    throw new Error("QR badge data is not ready to download yet.");
  }

  const resolvedTheme = resolveIdCardTheme(theme, customColors);
  const w = 720;
  const h = 880;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas image export is unavailable in this browser.");

  // Crisp white card background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);

  // Subtle card outer border
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, w - 3, h - 3);

  // School header band + accent stripe
  ctx.fillStyle = resolvedTheme.primary;
  ctx.fillRect(0, 0, w, 112);
  ctx.fillStyle = resolvedTheme.accent;
  ctx.fillRect(0, 112, w, 10);

  ctx.fillStyle = resolvedTheme.headerInk;
  ctx.font = '700 26px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(String(badgeItem.schoolName || schoolName).toUpperCase().slice(0, 34), 36, 48);

  ctx.font = '600 18px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.globalAlpha = 0.9;
  ctx.fillText(String(badgeItem.academicSession || "Official Student ID QR Badge"), 36, 82);
  ctx.globalAlpha = 1;

  // Student identity block
  const idY = 152;
  const avSize = 96;
  const avX = 40;
  const safePhoto = sanitizeStudentPhotoSource(badgeItem.photoUrl || "", 240000);
  let drewPhoto = false;
  if (safePhoto) {
    try {
      const photoImg = await loadImageElement(safePhoto);
      ctx.save();
      ctx.beginPath();
      ctx.rect(avX, idY, avSize, avSize);
      ctx.clip();
      const ratio = Math.max(avSize / (photoImg.width || 1), avSize / (photoImg.height || 1));
      const dw = photoImg.width * ratio;
      const dh = photoImg.height * ratio;
      ctx.drawImage(photoImg, avX + (avSize - dw) / 2, idY + (avSize - dh) / 2, dw, dh);
      ctx.restore();
      ctx.strokeStyle = "#cbd5e1";
      ctx.lineWidth = 2;
      ctx.strokeRect(avX, idY, avSize, avSize);
      drewPhoto = true;
    } catch {
      drewPhoto = false;
    }
  }
  if (!drewPhoto) {
    ctx.fillStyle = resolvedTheme.primarySoft;
    ctx.fillRect(avX, idY, avSize, avSize);
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 2;
    ctx.strokeRect(avX, idY, avSize, avSize);
    ctx.fillStyle = resolvedTheme.primary;
    ctx.font = '700 32px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = "center";
    ctx.fillText(badgeItem.initials || getStudentInitials(badgeItem.name), avX + avSize / 2, idY + avSize / 2 + 2);
  }

  ctx.textAlign = "left";
  ctx.fillStyle = "#0f172a";
  ctx.font = '700 32px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(String(badgeItem.name || "Student").slice(0, 28), avX + avSize + 24, idY + 34);

  ctx.fillStyle = "#475569";
  ctx.font = '500 22px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  const metaText = [badgeItem.className, badgeItem.code].filter(Boolean).join(" · ") || "Student";
  ctx.fillText(metaText.slice(0, 40), avX + avSize + 24, idY + 72);

  // Hairline divider
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(40, 274);
  ctx.lineTo(w - 40, 274);
  ctx.stroke();

  // Sharp QR code centered on white quiet zone
  const qrSize = 420;
  const qrX = (w - qrSize) / 2;
  const qrY = 304;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(qrX - 14, qrY - 14, qrSize + 28, qrSize + 28);
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.strokeRect(qrX - 14, qrY - 14, qrSize + 28, qrSize + 28);

  const qrImg = await loadImageElement(badgeItem.dataUrl);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(qrImg, qrX, qrY, qrSize, qrSize);
  ctx.imageSmoothingEnabled = true;

  // Footer verification code
  ctx.textAlign = "center";
  ctx.fillStyle = "#0f172a";
  ctx.font = '700 24px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
  const footerCode = badgeItem.code ? `${badgeItem.code} · ${badgeItem.shortId}` : badgeItem.shortId;
  ctx.fillText(footerCode, w / 2, 786);

  ctx.fillStyle = "#64748b";
  ctx.font = '500 18px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText("Scan with SchoolFlow Attendance & ID Verification Scanner", w / 2, 826);

  const pngDataUrl = canvas.toDataURL("image/png");
  const fileName = `${sanitizeFilenameSlug(badgeItem.name)}-${sanitizeFilenameSlug(badgeItem.code || badgeItem.shortId)}-qr-badge.png`;

  const link = document.createElement("a");
  link.href = pngDataUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();

  return { fileName };
}
