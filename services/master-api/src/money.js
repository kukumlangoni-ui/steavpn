'use strict';

const ZERO_DECIMAL_CURRENCIES = new Set([
  'BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF',
  'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF',
]);

function currencyPrecision(currency) {
  const normalized = String(currency || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(normalized)) {
    throw new Error('Invalid currency.');
  }
  return ZERO_DECIMAL_CURRENCIES.has(normalized) ? 0 : 2;
}

function toStripeMinorUnits(amount, currency) {
  const precision = currencyPrecision(currency);
  const raw = String(amount ?? '').trim();
  if (!/^\d+(\.\d+)?$/.test(raw)) {
    throw new Error('Invalid amount.');
  }
  const [wholeRaw, fracRaw = ''] = raw.split('.');
  const whole = wholeRaw.replace(/^0+(?=\d)/, '') || '0';
  if (precision === 0 && /[1-9]/.test(fracRaw)) {
    throw new Error('Currency does not support fractional minor units.');
  }
  if (fracRaw.length > precision) {
    const extra = fracRaw.slice(precision);
    if (/[1-9]/.test(extra)) throw new Error('Amount has too many decimal places.');
  }
  const frac = precision ? fracRaw.padEnd(precision, '0').slice(0, precision) : '';
  const minor = BigInt(whole + frac);
  if (minor <= 0n) throw new Error('Amount must be positive.');
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('Amount is too large.');
  return Number(minor);
}

module.exports = { currencyPrecision, toStripeMinorUnits };
