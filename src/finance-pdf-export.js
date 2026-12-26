// Client-side PDF report generator for SchoolFlow School Fee Payments table.
// Uses jsPDF + jspdf-autotable for clean, direct browser downloads without popups or document.write().

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { formatCurrencyAscii } from "./finance-export-utils.js";

export function downloadFeePaymentsPdf({
  filename = "schoolflow-fee-payments.pdf",
  schoolName = "SchoolFlow",
  reportTitle = "School Fee Payments Ledger",
  subtitle = "",
  currencyCode = "NGN",
  rows = [],
  summary = {},
} = {}) {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "pt",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 36;
  const generatedOn = new Date().toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  // Clean executive header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 66, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(String(schoolName || "SchoolFlow").slice(0, 72), marginX, 28);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10.5);
  doc.setTextColor(203, 213, 225);
  doc.text(String(reportTitle || "School Fee Payments Ledger"), marginX, 46);

  doc.setFontSize(9);
  doc.text(`Generated: ${generatedOn}`, pageWidth - marginX, 28, { align: "right" });
  if (subtitle) {
    doc.text(String(subtitle).slice(0, 64), pageWidth - marginX, 46, { align: "right" });
  }

  // Summary strip
  const kpiY = 82;
  const kpiGap = 10;
  const kpiWidth = (pageWidth - marginX * 2 - kpiGap * 3) / 4;
  const kpis = [
    { label: "TOTAL RECEIPTS", value: String(summary.totalCount ?? rows.length) },
    { label: "POSTED RECEIPTS", value: String(summary.postedCount ?? rows.length) },
    { label: "NET COLLECTED", value: formatCurrencyAscii(summary.netCollected || 0, currencyCode) },
    {
      label: "REVERSED",
      value: `${summary.reversedCount || 0} (${formatCurrencyAscii(summary.totalReversed || 0, currencyCode)})`,
    },
  ];

  kpis.forEach((item, idx) => {
    const x = marginX + idx * (kpiWidth + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, kpiY, kpiWidth, 44, 6, 6, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, x + 10, kpiY + 15);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(String(item.value).slice(0, 32), x + 10, kpiY + 33);
  });

  // Payments table
  const tableRows = rows.map((r) => [
    r.dateDisplay || r.dateIso || "—",
    r.studentCode ? `${r.studentName} (${r.studentCode})` : r.studentName || "Student",
    r.className || "—",
    [r.academicYear, r.term].filter(Boolean).join(" · ") || "—",
    r.methodLabel || "Other",
    r.reference || "—",
    r.amountFormatted || formatCurrencyAscii(r.amount || 0, currencyCode),
    r.status || "Posted",
    r.note || "—",
  ]);

  autoTable(doc, {
    startY: kpiY + 58,
    margin: { left: marginX, right: marginX, bottom: 36 },
    head: [[
      "Date",
      "Student",
      "Class",
      "Session / Term",
      "Method",
      "Reference",
      "Amount",
      "Status",
      "Note / Audit",
    ]],
    body: tableRows,
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      cellPadding: 5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.4,
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 8.5,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 64 },
      1: { cellWidth: 112 },
      2: { cellWidth: 58 },
      3: { cellWidth: 88 },
      4: { cellWidth: 68 },
      5: { cellWidth: 82 },
      6: { cellWidth: 88, halign: "right", fontStyle: "bold" },
      7: { cellWidth: 52, halign: "center" },
      8: { cellWidth: "auto" },
    },
    didParseCell(data) {
      if (data.section === "body" && data.column.index === 7) {
        if (String(data.cell.raw).toLowerCase() === "reversed") {
          data.cell.styles.textColor = [185, 28, 28];
          data.cell.styles.fontStyle = "bold";
        } else {
          data.cell.styles.textColor = [5, 150, 105];
          data.cell.styles.fontStyle = "bold";
        }
      }
    },
    didDrawPage(data) {
      const pageCount = doc.internal.getNumberOfPages();
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${schoolName || "SchoolFlow"} · Fee Payments Ledger (Reversed entries are excluded from Net Collected)`,
        marginX,
        pageHeight - 16
      );
      doc.text(`Page ${data.pageNumber} of ${pageCount}`, pageWidth - marginX, pageHeight - 16, {
        align: "right",
      });
    },
  });

  doc.save(filename);
}

function parseHexColorRgb(hex, fallback = [15, 23, 42]) {
  const clean = String(hex || "").trim().replace(/^#/, "");
  if (!/^[0-9a-f]{6}$/i.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function downloadFeePaymentReceiptPdf(
  receipt,
  { logoDataUrl = "", brandColor = "#0f172a" } = {}
) {
  const r = receipt || {};
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 44;
  const contentWidth = pageWidth - marginX * 2;
  const headerRgb = parseHexColorRgb(brandColor, [15, 23, 42]);

  // Executive school header band
  doc.setFillColor(headerRgb[0], headerRgb[1], headerRgb[2]);
  doc.rect(0, 0, pageWidth, 94, "F");

  let textStartX = marginX;
  const safeLogo = String(logoDataUrl || "").trim();
  if (safeLogo.startsWith("data:image/png;base64,") || safeLogo.startsWith("data:image/jpeg;base64,")) {
    try {
      const imgType = safeLogo.startsWith("data:image/png") ? "PNG" : "JPEG";
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(marginX, 20, 52, 52, 6, 6, "F");
      doc.addImage(safeLogo, imgType, marginX + 4, 24, 44, 44);
      textStartX = marginX + 64;
    } catch {
      textStartX = marginX;
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text(String(r.schoolName || "SchoolFlow").slice(0, 54), textStartX, 38);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(226, 232, 240);
  if (r.schoolAddress) {
    doc.text(String(r.schoolAddress).slice(0, 68), textStartX, 54);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text("OFFICIAL SCHOOL FEE PAYMENT RECEIPT", textStartX, 72);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text("OFFICIAL SCHOOL FEE PAYMENT RECEIPT", textStartX, 58);
  }

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(255, 255, 255);
  doc.text(String(r.receiptNo || "RCP-00000000"), pageWidth - marginX, 38, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(226, 232, 240);
  doc.text(`Issued: ${r.issuedDateDisplay || "—"}`, pageWidth - marginX, 54, { align: "right" });

  // Amount received callout card
  const amountY = 116;
  const amountH = 74;
  if (r.isReversed) {
    doc.setFillColor(254, 242, 242);
    doc.setDrawColor(252, 165, 165);
  } else {
    doc.setFillColor(240, 253, 250);
    doc.setDrawColor(153, 246, 228);
  }
  doc.roundedRect(marginX, amountY, contentWidth, amountH, 8, 8, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(r.isReversed ? "REVERSED PAYMENT AMOUNT" : "AMOUNT RECEIVED", marginX + 18, amountY + 24);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(22);
  doc.setTextColor(r.isReversed ? 185 : 15, r.isReversed ? 28 : 23, r.isReversed ? 28 : 42);
  doc.text(String(r.amountFormatted || "NGN 0.00"), marginX + 18, amountY + 54);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(r.isReversed ? 185 : 5, r.isReversed ? 28 : 150, r.isReversed ? 28 : 105);
  doc.text(String(r.statusLabel || "POSTED / RECEIVED"), pageWidth - marginX - 18, amountY + 42, {
    align: "right",
  });

  // Student & Transaction details table
  const detailRows = [
    ["Student Name", r.studentName || "Student"],
    ["Student ID", r.studentCode || "Not assigned"],
    ["Class", r.className || "Unassigned"],
    ["Academic Session & Term", r.sessionTermLabel || "—"],
    ["Date Paid", r.datePaidDisplay || "—"],
    ["Payment Method", r.methodLabel || "Other"],
    ["Payment Reference", r.reference || "—"],
  ];
  if (r.note) {
    detailRows.push([r.isReversed ? "Reversal Reason" : "Payment Note", r.note]);
  }

  autoTable(doc, {
    startY: amountY + amountH + 22,
    margin: { left: marginX, right: marginX },
    head: [["Receipt Details", "Recorded Value"]],
    body: detailRows,
    styles: {
      font: "helvetica",
      fontSize: 10,
      cellPadding: { top: 8, bottom: 8, left: 10, right: 10 },
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
    },
    headStyles: {
      fillColor: [241, 245, 249],
      textColor: [15, 23, 42],
      fontStyle: "bold",
      fontSize: 9.5,
    },
    columnStyles: {
      0: { cellWidth: 175, fontStyle: "bold", textColor: [71, 85, 105] },
      1: { cellWidth: "auto", textColor: [15, 23, 42] },
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
  });

  // Term Fee Balance Summary (when linked fee record totals are available)
  let nextY = (doc.lastAutoTable?.finalY || 420) + 22;
  if (r.hasFeeSummary) {
    autoTable(doc, {
      startY: nextY,
      margin: { left: marginX, right: marginX },
      head: [["Term Fee Account Summary", "Amount"]],
      body: [
        ["Total Fee Billed", r.totalBilledFormatted || "NGN 0.00"],
        ["Total Paid to Date", r.totalPaidFormatted || "NGN 0.00"],
        ["Remaining Balance", r.remainingBalanceFormatted || "NGN 0.00"],
      ],
      styles: {
        font: "helvetica",
        fontSize: 10,
        cellPadding: { top: 8, bottom: 8, left: 10, right: 10 },
        textColor: [30, 41, 59],
        lineColor: [226, 232, 240],
        lineWidth: 0.5,
      },
      headStyles: {
        fillColor: [30, 58, 138],
        textColor: [255, 255, 255],
        fontStyle: "bold",
        fontSize: 9.5,
      },
      columnStyles: {
        0: { cellWidth: "auto", fontStyle: "bold" },
        1: { cellWidth: 170, halign: "right", fontStyle: "bold" },
      },
      didParseCell(data) {
        if (data.section === "body" && data.row.index === 2) {
          data.cell.styles.fillColor = [248, 250, 252];
          data.cell.styles.textColor = r.remainingBalance <= 0 ? [5, 150, 105] : [30, 58, 138];
        }
      },
    });
    nextY = (doc.lastAutoTable?.finalY || nextY + 110) + 24;
  }

  // Verification & signature footer
  const sigY = Math.min(pageHeight - 96, Math.max(nextY + 12, pageHeight - 132));
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.75);
  doc.line(marginX, sigY, marginX + 190, sigY);
  doc.line(pageWidth - marginX - 190, sigY, pageWidth - marginX, sigY);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text("Bursar / Accounts Officer", marginX, sigY + 14);
  doc.text("Official School Stamp & Date", pageWidth - marginX, sigY + 14, { align: "right" });

  doc.setDrawColor(226, 232, 240);
  doc.line(marginX, pageHeight - 44, pageWidth - marginX, pageHeight - 44);
  doc.setFontSize(8);
  doc.text(
    `Generated electronically for ${r.schoolName || "SchoolFlow"} · Receipt Ref ${r.receiptNo || "—"}`,
    marginX,
    pageHeight - 28
  );
  doc.text(
    r.isReversed ? "VOIDED / REVERSED RECORD" : "Official Payment Receipt",
    pageWidth - marginX,
    pageHeight - 28,
    { align: "right" }
  );

  doc.save(r.filename || "schoolflow-fee-receipt.pdf");
}

/**
 * Generates an official landscape A4 PDF combining the Class-by-Class Fee Collection
 * breakdown and the Outstanding Debtors & Defaulters Register.
 */
export function downloadClassCollectionAndDebtorsPdf({
  filename = "schoolflow-class-collection-debtors.pdf",
  schoolName = "SchoolFlow",
  scopeLabel = "All years · All terms",
  currencyCode = "NGN",
  totals = {},
  classBreakdown = [],
  debtors = [],
  logoDataUrl = "",
  brandColor = "#0f172a",
} = {}) {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "pt",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const marginX = 36;
  const headerRgb = parseHexColorRgb(brandColor, [15, 23, 42]);
  const generatedOn = new Date().toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  // Executive school header band
  doc.setFillColor(headerRgb[0], headerRgb[1], headerRgb[2]);
  doc.rect(0, 0, pageWidth, 68, "F");

  let titleX = marginX;
  const safeLogo = String(logoDataUrl || "").trim();
  if (safeLogo.startsWith("data:image/png;base64,") || safeLogo.startsWith("data:image/jpeg;base64,")) {
    try {
      const imgType = safeLogo.startsWith("data:image/png") ? "PNG" : "JPEG";
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(marginX, 14, 40, 40, 5, 5, "F");
      doc.addImage(safeLogo, imgType, marginX + 3, 17, 34, 34);
      titleX = marginX + 50;
    } catch {
      titleX = marginX;
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15.5);
  doc.text(String(schoolName || "SchoolFlow").slice(0, 68), titleX, 28);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(226, 232, 240);
  doc.text("Class Fee Collection & Debtors Report", titleX, 47);

  doc.setFontSize(9);
  doc.text(`Generated: ${generatedOn}`, pageWidth - marginX, 28, { align: "right" });
  doc.text(String(scopeLabel || "All terms").slice(0, 64), pageWidth - marginX, 47, { align: "right" });

  // 4-column summary strip
  const kpiY = 82;
  const kpiGap = 10;
  const kpiWidth = (pageWidth - marginX * 2 - kpiGap * 3) / 4;
  const rateStr = `${Number(totals.collectionRate || 0).toFixed(1)}%`;
  const kpis = [
    { label: "EXPECTED FEES", value: formatCurrencyAscii(totals.expectedTotal || 0, currencyCode) },
    { label: "COLLECTED TO DATE", value: formatCurrencyAscii(totals.collectedTotal || 0, currencyCode) },
    { label: "OUTSTANDING ARREARS", value: formatCurrencyAscii(totals.outstandingTotal || 0, currencyCode) },
    { label: "COLLECTION RATE & DEBTORS", value: `${rateStr} · ${Number(totals.debtorCount || debtors.length)} owing` },
  ];

  kpis.forEach((item, idx) => {
    const x = marginX + idx * (kpiWidth + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, kpiY, kpiWidth, 44, 6, 6, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, x + 10, kpiY + 15);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(idx === 2 && Number(totals.outstandingTotal || 0) > 0 ? 185 : 15, idx === 2 && Number(totals.outstandingTotal || 0) > 0 ? 28 : 23, idx === 2 && Number(totals.outstandingTotal || 0) > 0 ? 28 : 42);
    doc.text(String(item.value).slice(0, 34), x + 10, kpiY + 33);
  });

  let nextY = kpiY + 62;

  // Section 1: Class-by-Class Collection Breakdown
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text("1. Class-by-Class Fee Collection Breakdown", marginX, nextY);
  nextY += 8;

  const classRows = (Array.isArray(classBreakdown) ? classBreakdown : []).map((c) => [
    c.className || "—",
    String(c.billedCount ?? 0),
    String(c.paidCount ?? 0),
    String(c.partPaidCount ?? 0),
    String(c.unpaidCount ?? 0),
    formatCurrencyAscii(c.expectedTotal || 0, currencyCode),
    formatCurrencyAscii(c.collectedTotal || 0, currencyCode),
    formatCurrencyAscii(c.outstandingTotal || 0, currencyCode),
    `${Number(c.collectionRate || 0).toFixed(1)}%`,
  ]);

  if (classRows.length) {
    classRows.push([
      "TOTAL",
      String(totals.billedCount ?? 0),
      String(totals.paidCount ?? 0),
      String(totals.partPaidCount ?? 0),
      String(totals.unpaidCount ?? 0),
      formatCurrencyAscii(totals.expectedTotal || 0, currencyCode),
      formatCurrencyAscii(totals.collectedTotal || 0, currencyCode),
      formatCurrencyAscii(totals.outstandingTotal || 0, currencyCode),
      rateStr,
    ]);
  }

  autoTable(doc, {
    startY: nextY,
    margin: { left: marginX, right: marginX, bottom: 36 },
    head: [[
      "Class",
      "Billed",
      "Paid",
      "Part",
      "Unpaid",
      "Expected",
      "Collected",
      "Outstanding",
      "Rate",
    ]],
    body: classRows.length ? classRows : [["No billed classes in selected scope", "0", "0", "0", "0", "—", "—", "—", "0.0%"]],
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      cellPadding: 5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.4,
    },
    headStyles: {
      fillColor: [30, 58, 138],
      textColor: [255, 255, 255],
      fontStyle: "bold",
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      1: { halign: "right", cellWidth: 48 },
      2: { halign: "right", cellWidth: 44 },
      3: { halign: "right", cellWidth: 44 },
      4: { halign: "right", cellWidth: 50 },
      5: { halign: "right", cellWidth: 108 },
      6: { halign: "right", cellWidth: 108 },
      7: { halign: "right", cellWidth: 108, fontStyle: "bold" },
      8: { halign: "right", cellWidth: 56, fontStyle: "bold" },
    },
    didParseCell(data) {
      if (data.section === "body" && classRows.length > 1 && data.row.index === classRows.length - 1) {
        data.cell.styles.fillColor = [241, 245, 249];
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.textColor = [15, 23, 42];
      }
    },
  });

  nextY = (doc.lastAutoTable?.finalY || nextY + 90) + 22;
  if (nextY > doc.internal.pageSize.getHeight() - 120) {
    doc.addPage();
    nextY = 48;
  }

  // Section 2: Outstanding Debtors & Defaulters Register
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`2. Outstanding Debtors Register (${debtors.length})`, marginX, nextY);
  nextY += 8;

  const debtorRows = (Array.isArray(debtors) ? debtors : []).map((d) => [
    d.studentCode ? `${d.studentName} (${d.studentCode})` : d.studentName || "Student",
    d.className || "—",
    [d.academicYear, d.term].filter(Boolean).join(" · ") || "—",
    d.statusLabel || "Unpaid",
    formatCurrencyAscii(d.due || 0, currencyCode),
    formatCurrencyAscii(d.paid || 0, currencyCode),
    formatCurrencyAscii(d.balance || 0, currencyCode),
    [d.guardianName, d.guardianPhone].filter(Boolean).join(" · ") || "—",
  ]);

  autoTable(doc, {
    startY: nextY,
    margin: { left: marginX, right: marginX, bottom: 36 },
    head: [[
      "Student",
      "Class",
      "Session / Term",
      "Status",
      "Total Due",
      "Paid",
      "Balance Owed",
      "Guardian Contact",
    ]],
    body: debtorRows.length
      ? debtorRows
      : [["All billed accounts in this scope are paid in full.", "", "", "", "", "", "", ""]],
    styles: {
      font: "helvetica",
      fontSize: 8.5,
      cellPadding: 5,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.4,
      overflow: "linebreak",
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: "bold",
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 138 },
      1: { cellWidth: 68 },
      2: { cellWidth: 92 },
      3: { cellWidth: 68 },
      4: { cellWidth: 90, halign: "right" },
      5: { cellWidth: 90, halign: "right" },
      6: { cellWidth: 96, halign: "right", fontStyle: "bold" },
      7: { cellWidth: "auto" },
    },
    didParseCell(data) {
      if (data.section === "body" && debtorRows.length > 0 && data.column.index === 6) {
        data.cell.styles.textColor = [185, 28, 28];
      }
    },
    didDrawPage(data) {
      const pageCount = doc.internal.getNumberOfPages();
      const pageHeight = doc.internal.pageSize.getHeight();
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `${schoolName || "SchoolFlow"} · Bursar Class Collection & Debtors Report`,
        marginX,
        pageHeight - 16
      );
      doc.text(`Page ${data.pageNumber} of ${pageCount}`, pageWidth - marginX, pageHeight - 16, {
        align: "right",
      });
    },
  });

  doc.save(filename);
}


