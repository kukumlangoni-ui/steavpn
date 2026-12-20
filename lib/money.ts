/**
 * Client + SSR shared money formatter.
 * Mirror implementation of services/master-api/src/formatMoney.js.
 * Identical output contract.  Server responses JSON.stringify the display
 * strings.  This module is used by: pricing page, checkout, payment
 * success, customer dashboard, and admin order screens.
 */

const ZERO_DECIMAL = new Set<string>([
  'BIF','CLP','DJF','GNF','JPY','KMF','KRW','MGA','PYG','RWF',
  'UGX','VND','VUV','XAF','XOF','XPF',
]);

const CUSTOM_SYMBOLS: Record<string, string> = {
  CNY: '¥',
  TZS: 'TSh',
  KES: 'KSh',
  UGX: 'USh',
  RWF: 'R₩',
};

export const SUPPORTED_CURRENCIES: readonly string[] = Object.freeze([
  'CNY','USD','EUR','GBP','AED','KES','TZS','UGX','RWF',
]);

function normalize(cur: unknown): string {
  return String(cur ?? '').trim().toUpperCase();
}

export function currencySymbol(currency: unknown): string {
  const cur = normalize(currency);
  if (CUSTOM_SYMBOLS[cur]) return CUSTOM_SYMBOLS[cur];
  try {
    const parts = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: cur,
      maximumFractionDigits: 0,
    }).formatToParts(0);
    const sym = parts.find((p) => p.type === 'currency')?.value ?? '';
    if (sym) return sym;
  } catch (_) {
    /* fallthrough */
  }
  return cur;
}

function formatGroups(value: number, currency: string): string {
  const fractionDigits = ZERO_DECIMAL.has(currency) ? 0 : 2;
  return new Intl.NumberFormat('en-US', {
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

/**
 * One formatter for the entire app.
 *
 *  formatMoney(405, 'CNY')       → '¥405'
 *  formatMoney(56.99, 'USD')     → '$56.99'
 *  formatMoney(145000, 'TZS')    → 'TSh 145,000'
 *  formatMoney(7500, 'KES')      → 'KSh 7,500'
 *  formatMoney(210000, 'UGX')    → 'USh 210,000'
 *  formatMoney(312500, 'RWF')    → 'R₩ 312,500'
 */
export function formatMoney(
  amount: string | number | null | undefined,
  currency: string | null | undefined
): string {
  const cur = normalize(currency || 'CNY');
  const numeric = Number(amount);
  const value = Number.isFinite(numeric) ? numeric : 0;

  if (CUSTOM_SYMBOLS[cur]) {
    if (cur === 'CNY') {
      const formatted = formatGroups(value, cur).replace(/\.00$/, '');
      return `${CUSTOM_SYMBOLS.CNY}${formatted}`;
    }
    return `${CUSTOM_SYMBOLS[cur]} ${formatGroups(value, cur)}`.trim();
  }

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

    if (cur === 'CNY') {
      const niceNumber = number.replace(/\.00$/, '');
      return `${symbol}${niceNumber}`;
    }
    return `${symbol}${number}`;
  } catch (_) {
    return `${cur} ${formatGroups(value, cur)}`;
  }
}
