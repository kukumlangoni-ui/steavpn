'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');

const SRC = path.resolve(__dirname, '..', 'src');

// Load primitives (will fail until implementations exist)
const loc = require(path.join(SRC, 'localization.js'));
const fx = require(path.join(SRC, 'fxRates.js'));
const round = require(path.join(SRC, 'commercialRounding.js'));
const money = require(path.join(SRC, 'formatMoney.js'));

// ---------- localization ----------
test('TR1.1 currencyForCountry maps production countries', () => {
  const cases = {
    TZ: 'TZS', CN: 'CNY', US: 'USD', GB: 'GBP',
    DE: 'EUR', FR: 'EUR', AE: 'AED', KE: 'KES',
    UG: 'UGX', RW: 'RWF',
  };
  for (const [cc, cur] of Object.entries(cases)) {
    assert.equal(loc.currencyForCountry(cc), cur, `country ${cc}`);
  }
});

test('TR1.1 unknown country falls back to USD', () => {
  assert.equal(loc.currencyForCountry('XX'), 'USD');
  assert.equal(loc.currencyForCountry('XQ'), 'USD');
});

test('TR1.2 isSupportedCurrency allows 10 currencies case-insensitively', () => {
  const good = ['CNY', 'USD', 'EUR', 'GBP', 'AED', 'KES', 'TZS', 'UGX', 'RWF', 'cny', 'Usd'];
  for (const c of good) assert.equal(loc.isSupportedCurrency(c), true, `accept ${c}`);
  const bad = ['BTC', 'XXX', '', 'cny ', 'CNYY', '123', null, undefined];
  for (const c of bad) assert.equal(loc.isSupportedCurrency(c), false, `reject ${String(c)}`);
});

test('TR1.2 normalizeCountryCode is uppercase two-alpha', () => {
  assert.equal(loc.normalizeCountryCode(' tz '), 'TZ');
  assert.equal(loc.normalizeCountryCode('us'), 'US');
  assert.equal(loc.normalizeCountryCode(null), null);
  assert.equal(loc.normalizeCountryCode('XXL'), null);
});

test('TR1.3 resolveCountryFromRequest priority: CF-IPCountry first', () => {
  const r1 = { headers: { 'cf-ipcountry': 'TZ', 'x-appengine-country': 'US' } };
  assert.equal(loc.resolveCountryFromRequest(r1), 'TZ');
  const r2 = { headers: { 'x-appengine-country': 'KE' } };
  assert.equal(loc.resolveCountryFromRequest(r2), 'KE');
  const r3 = { headers: {} };
  assert.equal(loc.resolveCountryFromRequest(r3), 'US');
  const r4 = { headers: { 'cf-ipcountry': 'XX' } };
  assert.equal(loc.resolveCountryFromRequest(r4), 'US');
});

test('TR1.3 resolveCustomerCurrency allowlist: BTC → USD fallback', () => {
  assert.equal(
    loc.resolveCustomerCurrency({ country: 'CN', preferredCurrency: 'BTC' }),
    'CNY'
  );
});

// ---------- fx rates ----------
test('TR1.3 getFxRate CNY->CNY equals exactly 1', () => {
  assert.equal(fx.getFxRateSync('CNY', 'CNY'), 1);
});

test('TR1.4 getFxRate CNY->USD returns plausible positive rate', async () => {
  const r = await fx.getFxRate('CNY', 'USD');
  assert.ok(Number.isFinite(r) && r > 0.05 && r < 10, `got ${r}`);
});

test('TR1.4 getFxRate CNY->TZS is ≥ 10 (plausibility window)', async () => {
  const r = await fx.getFxRate('CNY', 'TZS');
  assert.ok(Number.isFinite(r) && r >= 10, `got ${r}`);
});

test('TR1.4 getFxRate validates bad rates (rejects zero / negative / non-finite)', () => {
  assert.throws(() => fx.validateRate(0));
  assert.throws(() => fx.validateRate(-1));
  assert.throws(() => fx.validateRate(NaN));
  assert.throws(() => fx.validateRate(Infinity));
  // sanity ceiling
  assert.throws(() => fx.validateRate(2e9));
});

// ---------- commercial rounding ----------
test('TR1.5 roundForCommerce handles all supported currencies', () => {
  assert.equal(round.roundForCommerce(405.00, 'CNY'), 405);
  assert.equal(round.roundForCommerce(56.37, 'USD'), 56.99);
  assert.equal(round.roundForCommerce(51.82, 'EUR'), 51.99);
  assert.equal(round.roundForCommerce(44.31, 'GBP'), 44.99);
  assert.equal(round.roundForCommerce(143782, 'TZS'), 145000);
  assert.equal(round.roundForCommerce(7431, 'KES'), 7500);
  assert.equal(round.roundForCommerce(208410, 'UGX'), 210000);
  assert.equal(round.roundForCommerce(312400, 'RWF'), 312500);
  // AED rule (two-decimal N.99 like USD/EUR/GBP): 150.20 → 150.99
  assert.equal(round.roundForCommerce(150.20, 'AED'), 150.99);
});

test('TR1.5 roundForCommerce enforces minimum positive amount', () => {
  // USD floor ~ 0.50 equivalent.  0.30 USD should bump to min.
  const usdMin = round.minimumForCurrency('USD');
  const r = round.roundForCommerce(0.30, 'USD');
  assert.ok(r >= usdMin, `expected >= ${usdMin}, got ${r}`);
});

// ---------- format money ----------
test('TR1.6 formatMoney renders canonical strings per currency', () => {
  assert.equal(money.formatMoney(405, 'CNY'), '¥405');
  assert.equal(money.formatMoney(56.99, 'USD'), '$56.99');
  assert.match(money.formatMoney(145000, 'TZS'), /TSh/);
  assert.match(money.formatMoney(7500, 'KES'), /KSh/);
  assert.match(money.formatMoney(210000, 'UGX'), /USh/);
  assert.match(money.formatMoney(312500, 'RWF'), /RWF|R₩/);
});

test('TR1.7 custom symbols for zero-decimal africa currencies', () => {
  const symbols = {
    TZS: 'TSh', KES: 'KSh', UGX: 'USh', RWF: 'R₩',
  };
  for (const [cur, sym] of Object.entries(symbols)) {
    assert.ok(
      money.currencySymbol(cur) === sym,
      `${cur} expects symbol ${sym}, got ${money.currencySymbol(cur)}`
    );
  }
});

test('formatMoney legacy-backward compatibility: CNY amounts with decimals', () => {
  assert.equal(money.formatMoney('252.00', 'CNY'), '¥252');
  assert.equal(money.formatMoney(0, 'CNY'), '¥0');
});

// source checks
test('country→currency map lives in one file: services/master-api/src/localization.js', () => {
  const src = fs.readFileSync(path.join(SRC, 'localization.js'), 'utf8');
  assert.match(src, /TZ[S]?[^A-Za-z]*['"]?TZS/);
  assert.match(src, /currencyForCountry/);
  assert.match(src, /SUPPORTED_CURRENCIES/);
});
