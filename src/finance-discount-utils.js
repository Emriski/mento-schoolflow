// Pure calculation, validation, and note-formatting helpers for SchoolFlow Fee Discounts, Waivers & Scholarships.
// Shared between frontend modal live preview (src/portal.js), server API (api/_lib/finance-discounts.js), and tests.

export const DISCOUNT_TYPES = [
  { key: "scholarship", label: "Scholarship" },
  { key: "fee_waiver", label: "Fee Waiver" },
  { key: "sibling_discount", label: "Sibling Discount" },
  { key: "staff_concession", label: "Staff Child Concession" },
  { key: "bursary", label: "Bursary / Grant" },
  { key: "custom", label: "Custom Concession" },
];

const DISCOUNT_TYPE_MAP = new Map(DISCOUNT_TYPES.map((t) => [t.key, t.label]));

export function normalizeDiscountType(raw) {
  const key = String(raw || "scholarship")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  return DISCOUNT_TYPE_MAP.has(key) ? key : "custom";
}

export function getDiscountTypeLabel(raw) {
  const key = normalizeDiscountType(raw);
  return DISCOUNT_TYPE_MAP.get(key) || "Custom Concession";
}

export function roundMoney(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function calculateFeeDiscount({
  amountDue,
  amountPaid = 0,
  calcMode = "fixed",
  discountValue = 0,
  discountType = "scholarship",
  reason = "",
} = {}) {
  const due = roundMoney(Math.max(0, Number(amountDue || 0)));
  const paid = roundMoney(Math.max(0, Number(amountPaid || 0)));
  const currentBalance = roundMoney(Math.max(0, due - paid));
  const mode = String(calcMode || "fixed").trim().toLowerCase() === "percent" ? "percent" : "fixed";
  const value = roundMoney(Number(discountValue || 0));
  const cleanType = normalizeDiscountType(discountType);
  const cleanReason = String(reason || "").trim();

  if (due <= 0) {
    return { ok: false, error: "This fee record has no billed amount due to discount." };
  }
  if (currentBalance <= 0) {
    return { ok: false, error: "This fee record is already settled in full (zero outstanding balance)." };
  }
  if (!Number.isFinite(value) || value <= 0) {
    return {
      ok: false,
      error: mode === "percent" ? "Enter a discount percentage greater than 0%." : "Enter a discount amount greater than 0.",
    };
  }
  if (mode === "percent" && value > 100) {
    return { ok: false, error: "Percentage waiver cannot exceed 100%." };
  }

  // Percentage discounts apply against the current outstanding balance so partial payers
  // can cleanly receive e.g. a 100% waiver of remaining fees or a 25% scholarship reduction.
  const rawDeduction =
    mode === "percent" ? roundMoney((currentBalance * value) / 100) : value;

  if (rawDeduction <= 0) {
    return { ok: false, error: "Calculated discount amount must be greater than zero." };
  }
  if (rawDeduction > currentBalance) {
    return {
      ok: false,
      error: "Waiver or scholarship amount cannot exceed the student's remaining outstanding balance.",
    };
  }

  const newAmountDue = roundMoney(Math.max(paid, due - rawDeduction));
  const newBalance = roundMoney(Math.max(0, newAmountDue - paid));
  const newPaymentStatus =
    newBalance <= 0 ? "paid" : paid > 0 ? "part_payment" : "unpaid";

  if (cleanReason && (cleanReason.length < 5 || cleanReason.length > 240)) {
    return {
      ok: false,
      error: "Audit reason must be between 5 and 240 characters.",
    };
  }

  return {
    ok: true,
    preview: {
      discountType: cleanType,
      discountLabel: getDiscountTypeLabel(cleanType),
      calcMode: mode,
      discountValue: value,
      discountAmount: rawDeduction,
      previousAmountDue: due,
      amountPaid: paid,
      currentBalance,
      newAmountDue,
      newBalance,
      newPaymentStatus,
      clearsBalance: newBalance <= 0,
      reason: cleanReason,
    },
  };
}

export function appendDiscountAuditNote(existingNote, { discountLabel, discountAmount, calcMode, discountValue, reason, currencySymbol = "₦" } = {}) {
  const pctTag = calcMode === "percent" ? ` (${Number(discountValue)}%)` : "";
  const formattedAmt = Number(discountAmount || 0).toLocaleString("en-NG", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  const entry = `[${discountLabel || "Waiver"}${pctTag}: -${currencySymbol}${formattedAmt}${reason ? ` — ${String(reason).trim()}` : ""}]`;
  const base = String(existingNote || "").trim();
  const combined = base ? `${base} ${entry}` : entry;
  return combined.slice(0, 240);
}
