// Client-side official PDF Subscription Invoice & Payment Receipt generator for SchoolFlow.
// Uses jsPDF + jspdf-autotable for direct browser downloads without popups or document.write().

import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { formatCurrencyAscii } from "./finance-export-utils.js";

const PLAN_DETAILS = {
  annual: {
    name: "SchoolFlow Annual Premium Plan",
    cadence: "12 Months (Annual Billing)",
    graceDays: 10,
    unitAmount: 70000,
  },
  monthly: {
    name: "SchoolFlow Monthly Plan",
    cadence: "1 Month (Monthly Billing)",
    graceDays: 5,
    unitAmount: 10000,
  },
};

const PROVIDER_LABELS = {
  paystack: "Paystack (Card / Bank / USSD)",
  bank_transfer: "Direct Bank Transfer",
  manual: "Manual Verification",
};

function sanitizeSlug(raw, fallback = "school") {
  const clean = String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return clean || fallback;
}

function formatDateDisplay(rawDate) {
  if (!rawDate) return "—";
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatDateTimeDisplay(rawDate) {
  if (!rawDate) return "—";
  const d = new Date(rawDate);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function buildSubscriptionInvoiceModel(
  payment,
  {
    schoolName = "SchoolFlow School",
    schoolId = "",
    adminEmail = "",
    subscription = null,
    currencyCode = "NGN",
  } = {}
) {
  const p = payment || {};
  const sub = subscription || {};
  const status = String(p.status || "pending").trim().toLowerCase();
  const isVerified = status === "verified";
  const isRejected = status === "rejected";

  const planCode = String(p.plan_code || sub.plan_code || "monthly").trim().toLowerCase() === "annual"
    ? "annual"
    : "monthly";
  const planMeta = PLAN_DETAILS[planCode];

  const code = String(p.currency || currencyCode || "NGN").trim().toUpperCase();
  const amount = Math.round(Math.max(0, Number(p.amount_ngn ?? p.amount ?? planMeta.unitAmount)) * 100) / 100;
  const amountFormatted = formatCurrencyAscii(amount, code);

  const rawDate = p.verified_at || p.created_at || p.transfer_date || new Date().toISOString();
  const refDate = new Date(rawDate);
  const year = !Number.isNaN(refDate.getTime()) ? refDate.getUTCFullYear() : new Date().getUTCFullYear();

  const refSource = String(p.reference || p.id || "SF").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  const refToken = (refSource.slice(-8) || "000001").padStart(6, "0");
  const docPrefix = isVerified ? "RCP-SF" : "INV-SF";
  const invoiceNumber = `${docPrefix}-${year}-${refToken}`;

  const rawMethod = String(p.provider || (p.payment_method === "card" ? "paystack" : p.payment_method) || "paystack")
    .trim()
    .toLowerCase();
  const providerKey = rawMethod || "paystack";
  const providerLabel = PROVIDER_LABELS[providerKey] || providerKey.replace(/_/g, " ").toUpperCase();

  const documentTitle = isVerified
    ? "Official Subscription Payment Receipt"
    : isRejected
      ? "Voided Subscription Submission"
      : "Subscription Proforma Invoice";

  const statusLabel = isVerified
    ? "PAID & VERIFIED"
    : isRejected
      ? "REJECTED / VOID"
      : "PENDING VERIFICATION";

  const cleanSchoolName = String(schoolName || "SchoolFlow School").trim();
  const filename = `schoolflow-${isVerified ? "receipt" : "invoice"}-${sanitizeSlug(cleanSchoolName)}-${sanitizeSlug(refToken, "ref")}.pdf`;

  const periodStartDisplay = formatDateDisplay(p.period_start || p.verified_at || p.transfer_date || p.created_at);
  const periodEndDisplay = formatDateDisplay(p.period_end || sub.current_period_end);
  const coverageLabel =
    periodStartDisplay !== "—" && periodEndDisplay !== "—"
      ? `${periodStartDisplay} to ${periodEndDisplay}`
      : planMeta.cadence;

  const payerDetail = [p.payer_name, p.payer_bank].filter(Boolean).join(" · ");
  const combinedNotes = [String(p.notes || "").trim(), payerDetail ? `Sender: ${payerDetail}` : ""]
    .filter(Boolean)
    .join(" | ");

  return {
    invoiceNumber,
    documentTitle,
    status,
    statusLabel,
    isVerified,
    isRejected,
    filename,
    sellerName: "Mento Solutions (SchoolFlow)",
    sellerTagline: "School Operating System — Academics, Attendance & Finance",
    sellerEmail: "billing@schoolflow.app",
    buyerName: cleanSchoolName,
    schoolId: String(schoolId || p.school_id || "").trim(),
    adminEmail: String(adminEmail || "").trim(),
    planCode,
    planName: planMeta.name,
    planCadence: planMeta.cadence,
    graceDays: planMeta.graceDays,
    currencyCode: code,
    amount,
    amountFormatted,
    providerKey,
    providerLabel,
    reference: String(p.reference || "—").trim(),
    dateIssuedDisplay: formatDateDisplay(new Date().toISOString()),
    dateRecordedDisplay: formatDateTimeDisplay(p.created_at || p.transfer_date),
    dateVerifiedDisplay: p.verified_at ? formatDateTimeDisplay(p.verified_at) : "Awaiting confirmation",
    coverageLabel,
    notes: combinedNotes,
  };
}

export function downloadSubscriptionInvoicePdf(model) {
  const m = model && model.invoiceNumber ? model : buildSubscriptionInvoiceModel(model || {});
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 42;
  const contentWidth = pageWidth - marginX * 2;

  // Executive navy header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 88, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text("SchoolFlow", marginX, 34);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(m.sellerName, marginX, 50);
  doc.text(m.sellerTagline, marginX, 64);

  // Right-aligned document title & number
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(m.documentTitle.toUpperCase(), pageWidth - marginX, 34, { align: "right" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(203, 213, 225);
  doc.text(`Document No: ${m.invoiceNumber}`, pageWidth - marginX, 50, { align: "right" });
  doc.text(`Issued: ${m.dateIssuedDisplay}`, pageWidth - marginX, 64, { align: "right" });

  // Status banner strip
  const statusY = 104;
  const isPaid = m.isVerified;
  doc.setFillColor(isPaid ? 236 : 254, isPaid ? 253 : 243, isPaid ? 245 : 199);
  doc.setDrawColor(isPaid ? 167 : 252, isPaid ? 243 : 211, isPaid ? 208 : 77);
  doc.roundedRect(marginX, statusY, contentWidth, 34, 6, 6, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(isPaid ? 6 : 146, isPaid ? 95 : 64, isPaid ? 70 : 14);
  doc.text(`STATUS: ${m.statusLabel}`, marginX + 12, statusY + 21);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`TOTAL: ${m.amountFormatted}`, pageWidth - marginX - 12, statusY + 21, { align: "right" });

  // Two-column Seller & Billed-To block
  const blockY = statusY + 50;
  const colGap = 18;
  const colW = (contentWidth - colGap) / 2;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, blockY, colW, 92, 6, 6, "FD");
  doc.roundedRect(marginX + colW + colGap, blockY, colW, 92, 6, 6, "FD");

  // Left: Billed To
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text("BILLED TO (SCHOOL INSTITUTION)", marginX + 12, blockY + 18);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(m.buyerName.slice(0, 42), marginX + 12, blockY + 36);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  if (m.adminEmail) {
    doc.text(`Billing Contact: ${m.adminEmail.slice(0, 38)}`, marginX + 12, blockY + 52);
  }
  if (m.schoolId) {
    doc.text(`School ID: ${m.schoolId.slice(0, 26)}`, marginX + 12, blockY + 67);
  }
  doc.text("Teachers & Parents Access: NGN 0.00 (Included)", marginX + 12, blockY + 82);

  // Right: Payment & Settlement Details
  const rightX = marginX + colW + colGap;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text("PAYMENT & SETTLEMENT DETAILS", rightX + 12, blockY + 18);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(`Reference: ${m.reference.slice(0, 30)}`, rightX + 12, blockY + 36);
  doc.text(`Channel: ${m.providerLabel.slice(0, 32)}`, rightX + 12, blockY + 51);
  doc.text(`Recorded: ${m.dateRecordedDisplay}`, rightX + 12, blockY + 66);
  doc.text(`Verified: ${m.dateVerifiedDisplay}`, rightX + 12, blockY + 81);

  // Line item table
  const tableStartY = blockY + 112;
  autoTable(doc, {
    startY: tableStartY,
    margin: { left: marginX, right: marginX },
    head: [["Description", "Billing Cycle & Coverage", "Qty", "Amount"]],
    body: [
      [
        `${m.planName}\nFull multi-tenant school portal (unlimited teachers, students & parent portal)`,
        `${m.planCadence}\nCoverage: ${m.coverageLabel}`,
        "1",
        m.amountFormatted,
      ],
    ],
    styles: {
      font: "helvetica",
      fontSize: 9.5,
      cellPadding: 9,
      textColor: [30, 41, 59],
      lineColor: [226, 232, 240],
      lineWidth: 0.5,
      valign: "top",
    },
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 9,
    },
    columnStyles: {
      0: { cellWidth: 220 },
      1: { cellWidth: 165 },
      2: { halign: "center", cellWidth: 36 },
      3: { halign: "right", fontStyle: "bold", cellWidth: 90 },
    },
  });

  const finalY = (doc.lastAutoTable && doc.lastAutoTable.finalY) ? doc.lastAutoTable.finalY : tableStartY + 80;

  // Totals summary box (right aligned)
  const totalsW = 220;
  const totalsX = pageWidth - marginX - totalsW;
  const totalsY = finalY + 16;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(totalsX, totalsY, totalsW, 68, 6, 6, "FD");

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text("Subtotal", totalsX + 12, totalsY + 20);
  doc.text(m.amountFormatted, totalsX + totalsW - 12, totalsY + 20, { align: "right" });

  doc.text("Platform Fees / Add-ons", totalsX + 12, totalsY + 37);
  doc.text(formatCurrencyAscii(0, m.currencyCode), totalsX + totalsW - 12, totalsY + 37, { align: "right" });

  doc.setDrawColor(203, 213, 225);
  doc.line(totalsX + 12, totalsY + 45, totalsX + totalsW - 12, totalsY + 45);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text(m.isVerified ? "Total Paid" : "Total Due", totalsX + 12, totalsY + 60);
  doc.text(m.amountFormatted, totalsX + totalsW - 12, totalsY + 60, { align: "right" });

  // Terms & Audit note box
  const termsY = totalsY + 90;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(marginX, termsY, contentWidth, m.notes ? 92 : 76, 6, 6, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text("SUBSCRIPTION TERMS & GRACE POLICY", marginX + 12, termsY + 18);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `• Includes ${m.graceDays}-day post-expiry grace period (${m.planCode === "annual" ? "Annual Premium" : "Monthly"} plan).`,
    marginX + 12,
    termsY + 34
  );
  doc.text(
    "• Teachers, staff, parents, and students never pay subscription fees on SchoolFlow.",
    marginX + 12,
    termsY + 48
  );
  doc.text(
    `• Issued electronically by ${m.sellerName}. Retain this document for school bursary and audit records.`,
    marginX + 12,
    termsY + 62
  );
  if (m.notes) {
    doc.text(`• Reference Note: ${m.notes.slice(0, 88)}`, marginX + 12, termsY + 78);
  }

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.line(marginX, pageHeight - 48, pageWidth - marginX, pageHeight - 48);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${m.sellerName} · ${m.sellerEmail} · System-generated official subscription document`,
    marginX,
    pageHeight - 32
  );
  doc.text(m.invoiceNumber, pageWidth - marginX, pageHeight - 32, { align: "right" });

  doc.save(m.filename);
  return m;
}
