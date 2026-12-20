const test = require('node:test');
const assert = require('node:assert/strict');
const { currencyPrecision, toStripeMinorUnits } = require('../src/money');

test('toStripeMinorUnits converts common decimal currencies exactly', () => {
  assert.equal(toStripeMinorUnits('252.00', 'CNY'), 25200);
  assert.equal(toStripeMinorUnits('28', 'usd'), 2800);
  assert.equal(toStripeMinorUnits('75.5', 'EUR'), 7550);
  assert.equal(toStripeMinorUnits('0001.20', 'CNY'), 120);
  assert.equal(toStripeMinorUnits('56.99', 'USD'), 5699);
  assert.equal(toStripeMinorUnits('51.99', 'EUR'), 5199);
  assert.equal(toStripeMinorUnits('44.99', 'GBP'), 4499);
  assert.equal(toStripeMinorUnits('150.99', 'AED'), 15099);
});

test('toStripeMinorUnits handles zero-decimal currencies', () => {
  assert.equal(currencyPrecision('JPY'), 0);
  assert.equal(toStripeMinorUnits('1200', 'JPY'), 1200);
  assert.throws(() => toStripeMinorUnits('1200.01', 'JPY'), /fractional/);
  // East-African zero-decimal (per Stripe): UGX and RWF
  assert.equal(currencyPrecision('UGX'), 0);
  assert.equal(currencyPrecision('RWF'), 0);
  assert.equal(toStripeMinorUnits('210000', 'UGX'), 210000);
  assert.equal(toStripeMinorUnits('312500', 'RWF'), 312500);
  assert.throws(() => toStripeMinorUnits('210000.1', 'UGX'), /fractional/);
  assert.throws(() => toStripeMinorUnits('312500.50', 'RWF'), /fractional/);
  // KES and TZS are TWO-decimal currencies on Stripe even though local
  // convention does not typically use cents.  RoundForCommerce produces
  // clean integers, so minor unit is integer*100 (no cents component).
  assert.equal(currencyPrecision('KES'), 2);
  assert.equal(currencyPrecision('TZS'), 2);
  assert.equal(toStripeMinorUnits('405', 'CNY'), 40500); // sanity decimal
  assert.equal(toStripeMinorUnits('145000', 'TZS'), 14500000); // 145000.00
  assert.equal(toStripeMinorUnits('7500', 'KES'), 750000);      // 7500.00
  // KES/TZS do accept sub-shilling cents when explicitly passed
  assert.equal(toStripeMinorUnits('7500.99', 'KES'), 750099);
  assert.equal(toStripeMinorUnits('145000.50', 'TZS'), 14500050);
});

test('toStripeMinorUnits rejects malformed or unsafe money values', () => {
  assert.throws(() => toStripeMinorUnits('0.00', 'CNY'), /positive/);
  assert.throws(() => toStripeMinorUnits('-1.00', 'CNY'), /Invalid amount/);
  assert.throws(() => toStripeMinorUnits('12.345', 'CNY'), /decimal places/);
  assert.throws(() => toStripeMinorUnits('12.00', 'CNYY'), /Invalid currency/);
});
