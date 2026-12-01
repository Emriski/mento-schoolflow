// Shared currency formatting utilities for SchoolFlow Staff & Parent portals.
// Always derives currency symbol & ISO code from the school's configuration
// (schools.currency_code / schools.currency_symbol) with safe NGN fallback.

const DEFAULT_CURRENCY_CODE = "NGN";
const DEFAULT_CURRENCY_SYMBOL = "₦";

export function normalizeCurrency(currency = {}) {
  const code = String(currency?.code || currency?.currency_code || DEFAULT_CURRENCY_CODE)
    .trim()
    .toUpperCase() || DEFAULT_CURRENCY_CODE;
  const symbol = String(currency?.symbol || currency?.currency_symbol || DEFAULT_CURRENCY_SYMBOL)
    .trim() || DEFAULT_CURRENCY_SYMBOL;
  return { code, symbol };
}

export function formatCurrency(amount, options = {}) {
  const num = Number(amount);
  const safeNum = Number.isFinite(num) ? num : 0;
  const { symbol } = normalizeCurrency(options);
  const minimumFractionDigits =
    typeof options.minimumFractionDigits === "number"
      ? options.minimumFractionDigits
      : options.alwaysDecimals
      ? 2
      : 0;
  const maximumFractionDigits =
    typeof options.maximumFractionDigits === "number"
      ? options.maximumFractionDigits
      : options.alwaysDecimals
      ? 2
      : safeNum % 1 === 0
      ? 0
      : 2;

  const sign = safeNum < 0 ? "-" : "";
  const formatted = Math.abs(safeNum).toLocaleString("en-NG", {
    minimumFractionDigits,
    maximumFractionDigits,
  });
  return `${sign}${symbol}${formatted}`;
}

export function formatCurrencyExact(amount, options = {}) {
  return formatCurrency(amount, {
    ...options,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
