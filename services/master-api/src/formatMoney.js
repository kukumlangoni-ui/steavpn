'use strict';

/**
 * Server-side shared money formatter.
 * Mirror implementation lives in lib/money.ts for client + SSR.
 * Identical output contracts between both files.
 *
 * Currency symbols strategy:
 *   - ISO currencies where Intl is clean (CNY, USD, EUR, GBP, AED) → use
 *     Intl.NumberFormat with style:currency + a tiny cleanup to remove
 *     ugly whitespace / non-breaking-spaces and strip trailing .00 when
 *     the currency is zero-decimal.
 *   - TZS / KES / UGX / RWF → override to custom prefix symbols:
 *       TSh, KSh, USh, R₩ (Rwandan Franc).
 *
 * Every supported currency is tested to produce deterministic, stable
 * strings across Node environments regardless of locale data.
 */

const ZERO_DECIMAL = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF',
  'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
]);

// Custom symbol overrides.  Keys: uppercase ISO codes.
// CNY: Intl uses "CN¥" in some locales; we want the shorter "¥" so Chinese
// customers see the familiar symbol consistently (matches existing UI).
const CUSTOM_SYMBOLS = {
  CNY: '¥',
  TZS: 'TSh',
  KES: 'KSh',
  UGX: 'USh',
  RWF: 'R₩',
};

function normalize(cur) {
  return String(cur || '').trim().toUpperCase();
}

function currencySymbol(currency) {
  const cur = normalize(currency);
  if (CUSTOM_SYMBOLS[cur]) return CUSTOM_SYMBOLS[cur];
  try {
    const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: 0 });
    const formatted = fmt.format(0);
    // Strip the 0 to leave symbol + optional space
    const sym = formatted.replace(/0|,|\s/g, '');
    if (sym) return sym;
  } catch (_) {
    // fall through
  }
  return cur;
}

function formatNumberWithGroups(value, currency) {
  const cur = normalize(currency);
  const fractionDigits = ZERO_DECIMAL.has(cur) ? 0 : 2;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

function formatMoney(amount, currency) {
  const cur = normalize(currency);
  const numeric = Number(amount);
  const value = Number.isFinite(numeric) ? numeric : 0;

  if (CUSTOM_SYMBOLS[cur]) {
    // TSh 145,000  KSh 7,500  USh 210,000  R₩ 312,500
    // CNY: ¥405 (no space, no decimals when .00)
    if (cur === 'CNY') {
      const formatted = formatNumberWithGroups(value, cur).replace(/\.00$/, '');
      return `${CUSTOM_SYMBOLS.CNY}${formatted}`;
    }
    return `${CUSTOM_SYMBOLS[cur]} ${formatNumberWithGroups(value, cur)}`.trim();
  }

  // Intl formatting for ISO currencies with a clean output contract.
  // CNY: ¥405 (no decimals when .00). USD: $56.99; EUR: €51.99; GBP £44.99; AED د.إ150.99
  const fractionDigits = ZERO_DECIMAL.has(cur) ? 0 : 2;
  try {
    const parts = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: cur,
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).formatToParts(value);

    const symbol = parts.find((p) => p.type === 'currency')?.value ?? '';
    const number = parts
      .filter((p) => ['integer','group','decimal','fraction'].includes(p.type))
      .map((p) => p.value)
      .join('');

    // CNY integer: strip trailing .00 if present, keep symbol adjacent
    if (cur === 'CNY') {
      const niceNumber = number.replace(/\.00$/, '');
      return `${symbol}${niceNumber}`;
    }

    // Default: symbol + space + number for clarity
    return `${symbol}${number}`;
  } catch (_) {
    // Last ditch: "CUR 1,234.56"
    return `${cur} ${formatNumberWithGroups(value, cur)}`;
  }
}

module.exports = {
  formatMoney,
  currencySymbol,
  ZERO_DECIMAL_CURRENCIES: Array.from(ZERO_DECIMAL),
  CUSTOM_SYMBOLS: { ...CUSTOM_SYMBOLS },
};
