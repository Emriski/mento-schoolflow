// Vector CR80 Student ID Card PDF Generator (A4 print-ready sheet with cut marks)
// Uses jsPDF to draw exact 85.6mm x 53.98mm (or portrait) ID cards with crisp vector Gate QR codes,
// vector Code 128B barcodes, custom color themes, school watermarks, emergency contact field toggles,
// and embedded photos + school crests.

import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import {
  buildEmergencyContactEntries,
  checkIdCardPrintReadiness,
  encodeCode128B,
  getStudentInitials,
  resolveEffectiveIssueDate,
  resolveEffectiveSignatureConfig,
  resolveIdCardTheme,
  resolveStudentBarcodeValue,
  resolveStudentQrPayload,
  sanitizeStudentPhotoSource,
} from "./student-id-card.js";

function detectJsPdfImageFormat(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  if (dataUrl.startsWith("data:image/png;base64,")) return "PNG";
  if (dataUrl.startsWith("data:image/jpeg;base64,")) return "JPEG";
  if (dataUrl.startsWith("data:image/webp;base64,")) return "WEBP";
  return null;
}

function drawCropMarks(doc, x, y, w, h) {
  const len = 2.5;
  const gap = 0.8;
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.18);
  // Top-left
  doc.line(x - gap - len, y, x - gap, y);
  doc.line(x, y - gap - len, x, y - gap);
  // Top-right
  doc.line(x + w + gap, y, x + w + gap + len, y);
  doc.line(x + w, y - gap - len, x + w, y - gap);
  // Bottom-left
  doc.line(x - gap - len, y + h, x - gap, y + h);
  doc.line(x, y + h + gap, x, y + h + gap + len);
  // Bottom-right
  doc.line(x + w + gap, y + h, x + w + gap + len, y + h);
  doc.line(x + w, y + h + gap, x + w, y + h + gap + len);
}

function drawWatermarkInBody(doc, x, bodyY, w, bodyH, opts) {
  const safeWm = sanitizeStudentPhotoSource(opts.watermarkUrl || "", 220000);
  const wmFmt = detectJsPdfImageFormat(safeWm);
  if (!wmFmt || bodyH <= 6) return;

  const opacity = Math.max(0.04, Math.min(0.3, Number(opts.watermarkOpacity) || 0.1));
  const placement = opts.watermarkPlacement || "center";

  const drawImg = (ix, iy, iw, ih) => {
    try {
      doc.addImage(safeWm, wmFmt, ix, iy, iw, ih);
    } catch {
      // ignore invalid image data
    }
  };

  try {
    if (typeof doc.saveGraphicsState === "function" && typeof doc.GState === "function") {
      doc.saveGraphicsState();
      doc.setGState(new doc.GState({ opacity }));
    }
    if (placement === "corner") {
      const size = Math.min(14, bodyH - 3);
      drawImg(x + w - size - 2.4, bodyY + bodyH - size - 1.6, size, size);
    } else if (placement === "tiled") {
      const cols = 3;
      const rows = 2;
      const tileSize = Math.min(9.5, bodyH / 2.4);
      const cellW = w / cols;
      const cellH = bodyH / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const tx = x + c * cellW + (cellW - tileSize) / 2;
          const ty = bodyY + r * cellH + (cellH - tileSize) / 2;
          drawImg(tx, ty, tileSize, tileSize);
        }
      }
    } else {
      const size = Math.min(22, bodyH - 3);
      drawImg(x + (w - size) / 2, bodyY + (bodyH - size) / 2, size, size);
    }
  } finally {
    if (typeof doc.restoreGraphicsState === "function") {
      try {
        doc.restoreGraphicsState();
      } catch {
        // ignore restore errors
      }
    }
  }
}

function drawVectorCode128(doc, value, x, y, maxWidth, barHeight, fontSize = 6) {
  const encoded = encodeCode128B(value, { quietModules: 10 });
  const moduleWidth = maxWidth / encoded.totalModules;

  // Pure white quiet-zone backing for high scanner contrast
  doc.setFillColor(255, 255, 255);
  doc.rect(x, y, maxWidth, barHeight, "F");

  doc.setFillColor(15, 23, 42);
  for (const bar of encoded.bars) {
    doc.rect(x + bar.x * moduleWidth, y, bar.width * moduleWidth, barHeight, "F");
  }

  doc.setFont("courier", "bold");
  doc.setFontSize(fontSize);
  doc.setTextColor(15, 23, 42);
  doc.text(encoded.text, x + maxWidth / 2, y + barHeight + 2.4, { align: "center" });
}

function drawVectorQrCode(doc, value, boxX, boxY, boxW, boxH, themePrimaryRgb = [15, 42, 92]) {
  const payload = String(value || "").trim() || "SF-STUDENT";
  const qr = QRCode.create(payload, { errorCorrectionLevel: "M" });
  const modulesCount = qr.modules.size;
  const quietModules = 2;
  const totalModules = modulesCount + quietModules * 2;

  // Crisp pure-white rounded card container for maximum camera scan contrast
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.28);
  doc.roundedRect(boxX, boxY, boxW, boxH, 1.4, 1.4, "FD");

  const captionSpace = 3.2;
  const innerPad = 1.1;
  const qrAreaSize = Math.min(boxW - innerPad * 2, boxH - innerPad - captionSpace);
  const qrOriginX = boxX + (boxW - qrAreaSize) / 2;
  const qrOriginY = boxY + innerPad;
  const moduleMm = qrAreaSize / totalModules;

  // Draw crisp vector dark modules (slight +0.02mm overlap prevents sub-pixel hairline gaps in PDF viewers)
  doc.setFillColor(15, 23, 42);
  for (let row = 0; row < modulesCount; row++) {
    for (let col = 0; col < modulesCount; col++) {
      if (qr.modules.get(row, col)) {
        const mx = qrOriginX + (col + quietModules) * moduleMm;
        const my = qrOriginY + (row + quietModules) * moduleMm;
        doc.rect(mx, my, moduleMm + 0.02, moduleMm + 0.02, "F");
      }
    }
  }

  const [pr, pg, pb] = themePrimaryRgb;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(4.8);
  doc.setTextColor(pr, pg, pb);
  doc.text("GATE QR", boxX + boxW / 2, boxY + boxH - 1.35, { align: "center" });
}

function drawFrontCard(doc, stu, x, y, opts) {
  const isPortrait = opts.orientation === "portrait";
  const w = isPortrait ? 53.98 : 85.6;
  const h = isPortrait ? 85.6 : 53.98;
  const theme = resolveIdCardTheme(opts.theme, opts.customColors);
  const [pr, pg, pb] = theme.primaryRgb;
  const [ar, ag, ab] = theme.accentRgb;
  const [sr, sg, sb] = theme.surfaceRgb || [255, 255, 255];
  const [hr, hg, hb] = theme.headerInkRgb || [255, 255, 255];

  const schoolName = String(opts.schoolName || "SchoolFlow Academy").trim().toUpperCase();
  const fullName = String(stu?.full_name || "Student").trim();
  const className = String(stu?.class_name || opts.className || "Unassigned").trim();
  const barcodeValue = resolveStudentBarcodeValue(stu);
  const qrPayload = resolveStudentQrPayload(stu);
  const displayCode = String(stu?.student_code || "").trim() || barcodeValue;
  const academicSession = String(opts.academicSession || "").trim();
  const validThru = String(opts.validThru || "").trim();

  // Outer card background & border
  doc.setFillColor(sr, sg, sb);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.28);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, "FD");

  // Header band
  const headerH = isPortrait ? 12.2 : 11.4;
  doc.setFillColor(pr, pg, pb);
  doc.roundedRect(x, y, w, headerH, 2.5, 2.5, "F");
  doc.rect(x, y + headerH - 2.5, w, 2.5, "F");

  // Metallic accent stripe
  doc.setFillColor(ar, ag, ab);
  doc.rect(x, y + headerH, w, 0.9, "F");

  // Draw optional school watermark behind body content (above card surface, below barcode band)
  const bandH = isPortrait ? 14 : 12.2;
  const bandY = y + h - bandH;
  drawWatermarkInBody(doc, x, y + headerH + 1, w, bandY - (y + headerH + 1), opts);

  // School crest
  const crestX = x + 3;
  const crestY = y + 2;
  const crestSize = 7.4;
  const safeLogo = sanitizeStudentPhotoSource(opts.schoolLogoUrl || "", 240000);
  const logoFmt = detectJsPdfImageFormat(safeLogo);
  if (logoFmt) {
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(crestX, crestY, crestSize, crestSize, 1.2, 1.2, "F");
    try {
      doc.addImage(safeLogo, logoFmt, crestX + 0.3, crestY + 0.3, crestSize - 0.6, crestSize - 0.6);
    } catch {
      // ignore invalid image data
    }
  } else {
    doc.setDrawColor(hr, hg, hb);
    doc.setLineWidth(0.25);
    doc.roundedRect(crestX, crestY, crestSize, crestSize, 1.2, 1.2, "S");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(hr, hg, hb);
    doc.text(schoolName.slice(0, 2) || "SF", crestX + crestSize / 2, crestY + 4.9, { align: "center" });
  }

  // School title
  const titleX = crestX + crestSize + 2.2;
  const titleMaxW = isPortrait ? w - (titleX - x) - 3 : w - (titleX - x) - 18;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(isPortrait ? 7.2 : 8.2);
  doc.setTextColor(hr, hg, hb);
  doc.text(doc.splitTextToSize(schoolName, titleMaxW)[0] || schoolName, titleX, y + 5.6);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(5.4);
  doc.setTextColor(hr, hg, hb);
  doc.text("OFFICIAL STUDENT IDENTITY CARD", titleX, y + 8.8);

  if (!isPortrait) {
    doc.setDrawColor(hr, hg, hb);
    doc.setLineWidth(0.22);
    doc.roundedRect(x + w - 16.5, y + 3.4, 13.5, 4.6, 0.8, 0.8, "S");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.5);
    doc.setTextColor(hr, hg, hb);
    doc.text("STUDENT", x + w - 9.75, y + 6.45, { align: "center" });
  }

  // Photo box + Gate QR code box
  const photoW = isPortrait ? 21 : 18.5;
  const photoH = isPortrait ? 24.5 : 24;
  const photoX = isPortrait ? x + 3.2 : x + 2.8;
  const photoY = y + headerH + 3.0;

  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.3);
  doc.roundedRect(photoX, photoY, photoW, photoH, 1.5, 1.5, "FD");

  const safePhoto = sanitizeStudentPhotoSource(stu?.photo_url || "", 240000);
  const photoFmt = detectJsPdfImageFormat(safePhoto);
  if (photoFmt) {
    try {
      doc.addImage(safePhoto, photoFmt, photoX + 0.35, photoY + 0.35, photoW - 0.7, photoH - 0.7);
    } catch {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(13);
      doc.setTextColor(pr, pg, pb);
      doc.text(getStudentInitials(fullName), photoX + photoW / 2, photoY + photoH / 2 + 2, { align: "center" });
    }
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.setTextColor(pr, pg, pb);
    doc.text(getStudentInitials(fullName), photoX + photoW / 2, photoY + photoH / 2 + 2, { align: "center" });
  }

  // Embedded scannable Gate QR code (automatically printed right on the ID card)
  const qrBoxW = isPortrait ? 22.2 : 19.6;
  const qrBoxH = isPortrait ? 24.5 : 22.8;
  const qrBoxX = isPortrait ? x + w - 3.2 - qrBoxW : x + w - 2.8 - qrBoxW;
  const qrBoxY = isPortrait ? photoY : photoY + 0.6;
  drawVectorQrCode(doc, qrPayload, qrBoxX, qrBoxY, qrBoxW, qrBoxH, [pr, pg, pb]);

  const resolvedIssueDate = resolveEffectiveIssueDate(opts);

  // Details block
  if (isPortrait) {
    let cursorY = photoY + photoH + 5.0;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.2);
    doc.setTextColor(15, 23, 42);
    const nameLines = doc.splitTextToSize(fullName, w - 7).slice(0, 2);
    doc.text(nameLines, x + w / 2, cursorY, { align: "center" });
    cursorY += nameLines.length * 3.7 + 1.5;

    const leftColX = x + 4;
    const rightColX = x + w / 2 + 1;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.0);
    doc.setTextColor(100, 116, 139);
    doc.text("ADMISSION NO.", leftColX, cursorY);
    doc.setFont("courier", "bold");
    doc.setFontSize(7.4);
    doc.setTextColor(15, 23, 42);
    doc.text(displayCode.slice(0, 24), leftColX, cursorY + 3.0);

    cursorY += 6.4;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.0);
    doc.setTextColor(100, 116, 139);
    doc.text("CLASS", leftColX, cursorY);
    if (academicSession) doc.text("SESSION", rightColX, cursorY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.0);
    doc.setTextColor(15, 23, 42);
    doc.text(className.slice(0, 16), leftColX, cursorY + 2.9);
    if (academicSession) doc.text(academicSession.slice(0, 14), rightColX, cursorY + 2.9);

    if (resolvedIssueDate.showOnFront || validThru) {
      cursorY += 6.0;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(5.0);
      doc.setTextColor(100, 116, 139);
      if (resolvedIssueDate.showOnFront) {
        doc.text(resolvedIssueDate.label.toUpperCase().slice(0, 14), leftColX, cursorY);
      }
      if (validThru) {
        doc.text("VALID THRU", resolvedIssueDate.showOnFront ? rightColX : leftColX, cursorY);
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.9);
      doc.setTextColor(15, 23, 42);
      if (resolvedIssueDate.showOnFront) {
        doc.text(resolvedIssueDate.formatted.slice(0, 14), leftColX, cursorY + 2.9);
      }
      if (validThru) {
        doc.text(validThru.slice(0, 14), resolvedIssueDate.showOnFront ? rightColX : leftColX, cursorY + 2.9);
      }
    }
  } else {
    const infoX = photoX + photoW + 2.4;
    const infoW = Math.max(24, qrBoxX - infoX - 2.0);
    let cursorY = photoY + 3.4;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.0);
    doc.setTextColor(15, 23, 42);
    const nameLines = doc.splitTextToSize(fullName, infoW).slice(0, 2);
    doc.text(nameLines, infoX, cursorY);
    cursorY += nameLines.length * 3.7 + 1.2;

    doc.setFont("helvetica", "bold");
    doc.setFontSize(4.9);
    doc.setTextColor(100, 116, 139);
    doc.text("ADMISSION NO.", infoX, cursorY);
    doc.setFont("courier", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(15, 23, 42);
    doc.text(displayCode.slice(0, 20), infoX, cursorY + 2.9);

    cursorY += 6.1;
    const col2X = infoX + infoW * 0.52;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(4.9);
    doc.setTextColor(100, 116, 139);
    doc.text("CLASS", infoX, cursorY);
    if (academicSession) doc.text("SESSION", col2X, cursorY);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(15, 23, 42);
    doc.text(className.slice(0, 13), infoX, cursorY + 2.8);
    if (academicSession) doc.text(academicSession.slice(0, 11), col2X, cursorY + 2.8);

    if (resolvedIssueDate.showOnFront || validThru) {
      cursorY += 5.5;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(4.9);
      doc.setTextColor(100, 116, 139);
      if (resolvedIssueDate.showOnFront) {
        doc.text(resolvedIssueDate.label.toUpperCase().slice(0, 12), infoX, cursorY);
      }
      if (validThru) {
        doc.text("VALID THRU", resolvedIssueDate.showOnFront ? col2X : infoX, cursorY);
      }
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.7);
      doc.setTextColor(15, 23, 42);
      if (resolvedIssueDate.showOnFront) {
        doc.text(resolvedIssueDate.formatted.slice(0, 12), infoX, cursorY + 2.7);
      }
      if (validThru) {
        doc.text(validThru.slice(0, 12), resolvedIssueDate.showOnFront ? col2X : infoX, cursorY + 2.7);
      }
    }
  }

  // Optional compact signature strip on front face when printing front-only with an admin signature
  const resolvedFrontSig = resolveEffectiveSignatureConfig(opts);
  const showFrontSig = !opts.includeBack && resolvedFrontSig.hasVisibleLine && Boolean(resolvedFrontSig.authoritySignatureUrl);
  const effectiveBandH = showFrontSig ? (isPortrait ? 12.2 : 10.4) : bandH;
  const effectiveBandY = y + h - effectiveBandH;

  if (showFrontSig) {
    const stripH = 6.0;
    const stripY = effectiveBandY - stripH;
    doc.setFillColor(sr, sg, sb);
    doc.rect(x + 0.4, stripY, w - 0.8, stripH, "F");
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.18);
    doc.line(x + 2, stripY, x + w - 2, stripY);

    const padX = x + 3.2;
    const innerW = w - 6.4;
    const frontSlots = [];
    if (resolvedFrontSig.showAuthoritySignature) {
      frontSlots.push({
        label: resolvedFrontSig.authorityLabel,
        imgUrl: resolvedFrontSig.authoritySignatureUrl,
      });
    }
    if (resolvedFrontSig.showStudentSignature) {
      frontSlots.push({
        label: resolvedFrontSig.studentLabel,
        imgUrl: sanitizeStudentPhotoSource(stu?.signature_url || "", 160000),
      });
    }
    const lineY = stripY + 3.9;
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.2);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(4.5);
    doc.setTextColor(100, 116, 139);
    const colW = frontSlots.length === 1 ? innerW * 0.6 : (innerW - 4) / 2;
    frontSlots.forEach((slot, idx) => {
      const sx = frontSlots.length === 1 ? x + (w - colW) / 2 : (idx === 0 ? padX : padX + colW + 4);
      const fmt = detectJsPdfImageFormat(slot.imgUrl);
      if (fmt) {
        try {
          doc.addImage(slot.imgUrl, fmt, sx + colW * 0.1, lineY - 3.4, colW * 0.8, 3.1);
        } catch {
          // ignore invalid image
        }
      }
      doc.line(sx, lineY, sx + colW, lineY);
      doc.text(slot.label.slice(0, 22), sx + colW / 2, lineY + 1.8, { align: "center" });
    });
  }

  // Pure white bottom barcode strip
  doc.setFillColor(255, 255, 255);
  doc.rect(x + 0.4, effectiveBandY, w - 0.8, effectiveBandH - 0.4, "F");
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.22);
  doc.line(x + 1.5, effectiveBandY, x + w - 1.5, effectiveBandY);

  const bcW = isPortrait ? w - 8 : 66;
  const bcH = showFrontSig ? (isPortrait ? 6.8 : 5.4) : (isPortrait ? 8.2 : 6.9);
  drawVectorCode128(doc, barcodeValue, x + (w - bcW) / 2, effectiveBandY + 1.2, bcW, bcH, 5.6);

  if (opts.showCropMarks !== false) {
    drawCropMarks(doc, x, y, w, h);
  }
}

function drawBackCard(doc, stu, x, y, opts) {
  const isPortrait = opts.orientation === "portrait";
  const w = isPortrait ? 53.98 : 85.6;
  const h = isPortrait ? 85.6 : 53.98;
  const theme = resolveIdCardTheme(opts.theme, opts.customColors);
  const [pr, pg, pb] = theme.primaryRgb;
  const [sr, sg, sb] = theme.surfaceRgb || [255, 255, 255];
  const [hr, hg, hb] = theme.headerInkRgb || [255, 255, 255];

  const schoolName = String(opts.schoolName || "SchoolFlow Academy").trim();
  const barcodeValue = resolveStudentBarcodeValue(stu);
  const emergency = buildEmergencyContactEntries(stu, opts);
  const resolvedIssueDate = resolveEffectiveIssueDate(opts);
  const resolvedSignature = resolveEffectiveSignatureConfig(opts);

  doc.setFillColor(sr, sg, sb);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.28);
  doc.roundedRect(x, y, w, h, 2.5, 2.5, "FD");

  // Header strip
  const headerH = 7;
  doc.setFillColor(pr, pg, pb);
  doc.roundedRect(x, y, w, headerH, 2.5, 2.5, "F");
  doc.rect(x, y + headerH - 2.5, w, 2.5, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(5.7);
  doc.setTextColor(hr, hg, hb);
  doc.text("EMERGENCY & VERIFICATION", x + 3.2, y + 4.5);
  if (resolvedIssueDate.showOnBack) {
    doc.setFont("helvetica", "normal");
    doc.text(`${resolvedIssueDate.label} ${resolvedIssueDate.formatted}`.slice(0, 28), x + w - 3.2, y + 4.5, { align: "right" });
  }

  const bandH = 11.4;
  const bandY = y + h - bandH;
  drawWatermarkInBody(doc, x, y + headerH + 0.5, w, bandY - (y + headerH + 0.5), opts);

  let cursorY = y + headerH + 4;
  const padX = x + 3.2;
  const innerW = w - 6.4;

  // Guardian emergency contact
  if (emergency.hasAnyGuardianToggle) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.1);
    doc.setTextColor(100, 116, 139);
    doc.text("EMERGENCY GUARDIAN CONTACT", padX, cursorY);
    const emergencyText =
      emergency.guardianParts.map((p) => p.text).join(" · ") ||
      "Contact school administration office";
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.7);
    doc.setTextColor(15, 23, 42);
    const emLines = doc.splitTextToSize(emergencyText, innerW).slice(0, 2);
    doc.text(emLines, padX, cursorY + 2.8);
    cursorY += emLines.length * 3 + 3;
  }

  // Optional school emergency hotline
  if (emergency.hotline) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.1);
    doc.setTextColor(100, 116, 139);
    doc.text("SCHOOL EMERGENCY HOTLINE", padX, cursorY);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.7);
    doc.setTextColor(15, 23, 42);
    doc.text(emergency.hotline.slice(0, 42), padX, cursorY + 2.8);
    cursorY += 5.8;
  }

  // Optional school campus address
  if (emergency.schoolAddress) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(5.1);
    doc.setTextColor(100, 116, 139);
    doc.text("SCHOOL CAMPUS", padX, cursorY);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.3);
    doc.setTextColor(30, 41, 59);
    const addrLines = doc.splitTextToSize(emergency.schoolAddress, innerW).slice(0, 2);
    doc.text(addrLines, padX, cursorY + 2.7);
    cursorY += addrLines.length * 2.8 + 2.8;
  }

  // Optional return notice
  if (emergency.fields.showReturnNotice) {
    const notice = `This card remains the property of ${schoolName}. It is non-transferable and must be presented on campus. If found, please return to the school administration office.`;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.5);
    doc.setTextColor(71, 85, 105);
    const noticeLines = doc.splitTextToSize(notice, innerW).slice(0, isPortrait ? 5 : 3);
    doc.text(noticeLines, padX, cursorY);
  }

  // Optional signature lines & uploaded digital authority signature
  if (resolvedSignature.hasVisibleLine) {
    const sigY = bandY - 4.2;
    const slots = [];
    if (resolvedSignature.showAuthoritySignature) {
      slots.push({
        label: resolvedSignature.authorityLabel,
        imgUrl: resolvedSignature.authoritySignatureUrl,
      });
    }
    if (resolvedSignature.showStudentSignature) {
      slots.push({
        label: resolvedSignature.studentLabel,
        imgUrl: sanitizeStudentPhotoSource(stu?.signature_url || "", 160000),
      });
    }
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.22);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(5.1);
    doc.setTextColor(100, 116, 139);

    if (slots.length === 1) {
      const slotW = innerW * 0.62;
      const sx = x + (w - slotW) / 2;
      const imgFmt = detectJsPdfImageFormat(slots[0].imgUrl);
      if (imgFmt) {
        try {
          doc.addImage(slots[0].imgUrl, imgFmt, sx + slotW * 0.15, sigY - 4.6, slotW * 0.7, 4.2);
        } catch {
          // ignore invalid image
        }
      }
      doc.line(sx, sigY, sx + slotW, sigY);
      doc.text(slots[0].label.slice(0, 28), sx + slotW / 2, sigY + 2.4, { align: "center" });
    } else {
      const sigColW = (innerW - 5) / 2;
      slots.forEach((slot, sIdx) => {
        const sx = sIdx === 0 ? padX : padX + sigColW + 5;
        const imgFmt = detectJsPdfImageFormat(slot.imgUrl);
        if (imgFmt) {
          try {
            doc.addImage(slot.imgUrl, imgFmt, sx + sigColW * 0.1, sigY - 4.6, sigColW * 0.8, 4.2);
          } catch {
            // ignore invalid image
          }
        }
        doc.line(sx, sigY, sx + sigColW, sigY);
        doc.text(slot.label.slice(0, 24), sx + sigColW / 2, sigY + 2.4, { align: "center" });
      });
    }
  }

  // Secondary pure-white barcode strip
  doc.setFillColor(255, 255, 255);
  doc.rect(x + 0.4, bandY, w - 0.8, bandH - 0.4, "F");
  doc.setDrawColor(226, 232, 240);
  doc.line(x + 1.5, bandY, x + w - 1.5, bandY);
  const bcW = isPortrait ? w - 8 : 60;
  drawVectorCode128(doc, barcodeValue, x + (w - bcW) / 2, bandY + 1.2, bcW, 6.2, 5.5);

  if (opts.showCropMarks !== false) {
    drawCropMarks(doc, x, y, w, h);
  }
}

/**
 * Generates and downloads a print-ready A4 PDF sheet containing one or more CR80 student ID cards.
 */
export function downloadStudentIdCardsPdf({
  students = [],
  schoolName = "SchoolFlow Academy",
  schoolAddress = "",
  schoolLogoUrl = "",
  orientation = "landscape",
  theme = "navy",
  customColors = null,
  watermarkUrl = "",
  watermarkOpacity = 0.1,
  watermarkPlacement = "center",
  emergencyFields = null,
  issueDateConfig = null,
  signatureConfig = null,
  academicSession = "",
  validThru = "",
  includeBack = true,
  issueDate = "",
  requireAdminSignature = false,
  filename = "schoolflow-student-id-cards.pdf",
} = {}) {
  const list = Array.isArray(students) ? students : [];
  if (!list.length) {
    throw new Error("Select at least one student to export ID cards.");
  }
  if (requireAdminSignature) {
    const readiness = checkIdCardPrintReadiness({ signatureConfig, emergencyFields });
    if (!readiness.ready) {
      throw new Error(readiness.reason);
    }
  }

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const isPortrait = orientation === "portrait";
  const cardW = isPortrait ? 53.98 : 85.6;
  const cardH = isPortrait ? 85.6 : 53.98;
  const marginX = 12;
  const marginTop = 22;
  const gapX = 10;
  const gapY = 8;
  const cols = isPortrait ? 3 : 2;
  const rowsPerPage = isPortrait ? 3 : 4;

  // Flatten card faces to render
  const faces = [];
  for (const stu of list) {
    faces.push({ side: "front", stu });
    if (includeBack) {
      faces.push({ side: "back", stu });
    }
  }

  const drawPageHeader = (pageNumber, totalPages) => {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`${String(schoolName || "SchoolFlow Academy").slice(0, 60)} — Student ID Cards`, marginX, 12);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `CR80 Standard (${isPortrait ? "53.98 x 85.6mm" : "85.6 x 53.98mm"}) · Includes Gate QR & Code 128 barcode · Print at 100% scale · Page ${pageNumber} of ${totalPages}`,
      marginX,
      16.5
    );
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, 18.5, 210 - marginX, 18.5);
  };

  const perPage = cols * rowsPerPage;
  const totalPages = Math.max(1, Math.ceil(faces.length / perPage));

  const cardOpts = {
    schoolName,
    schoolAddress,
    schoolLogoUrl,
    orientation,
    theme,
    customColors,
    watermarkUrl,
    watermarkOpacity,
    watermarkPlacement,
    emergencyFields,
    issueDateConfig,
    signatureConfig,
    academicSession,
    validThru,
    includeBack,
    issueDate,
    showCropMarks: true,
  };

  faces.forEach((face, idx) => {
    const pageIdx = Math.floor(idx / perPage);
    const slotIdx = idx % perPage;
    if (idx > 0 && slotIdx === 0) {
      doc.addPage("a4", "portrait");
    }
    if (slotIdx === 0) {
      drawPageHeader(pageIdx + 1, totalPages);
    }

    const col = slotIdx % cols;
    const row = Math.floor(slotIdx / cols);
    const x = marginX + col * (cardW + gapX);
    const y = marginTop + row * (cardH + gapY);

    if (face.side === "front") {
      drawFrontCard(doc, face.stu, x, y, cardOpts);
    } else {
      drawBackCard(doc, face.stu, x, y, cardOpts);
    }
  });

  doc.save(filename);
  return { ok: true, count: list.length, pages: totalPages, filename };
}
