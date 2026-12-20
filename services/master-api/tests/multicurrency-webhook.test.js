'use strict';

/**
 * Multi-currency webhook verification unit tests.
 *
 * These directly exercise the same helper path used inside the webhook
 * (toStripeMinorUnits + comparison logic) with fixtures covering every
 * production currency plus mismatch rejections.  Source-reading companion
 * tests live in `multicurrency-orders.test.js` to ensure the route-level
 * code still wires STRIPE_CURRENCY_MISMATCH + STRIPE_AMOUNT_MISMATCH.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { toStripeMinorUnits } = require('../src/money.js');

function simulateWebhookCompare({ order, paymentIntent }) {
  const expectedCurrency = String(order.currency || '').toLowerCase();
  const actualCurrency = String(paymentIntent.currency || '').toLowerCase();
  if (actualCurrency !== expectedCurrency) {
    return { ok: false, code: 'STRIPE_CURRENCY_MISMATCH' };
  }
  const expected = toStripeMinorUnits(order.amount, order.currency);
  const actual = Number(paymentIntent.amount_received || paymentIntent.amount || 0);
  if (actual !== expected) {
    return { ok: false, code: 'STRIPE_AMOUNT_MISMATCH' };
  }
  return { ok: true };
}

test('CNY order webhook amount/currency compare matches minor 40500', () => {
  const order = { amount: '405', currency: 'CNY' };
  const pi = { currency: 'cny', amount: 40500, amount_received: 40500 };
  assert.deepEqual(simulateWebhookCompare({ order, paymentIntent: pi }), { ok: true });
  // expected CNY 40500 fixture matches spec AC8
  assert.equal(toStripeMinorUnits(order.amount, order.currency), 40500);
});

test('USD order matches minor 5699', () => {
  const order = { amount: '56.99', currency: 'USD' };
  const pi = { currency: 'usd', amount: 5699, amount_received: 5699 };
  assert.deepEqual(simulateWebhookCompare({ order, paymentIntent: pi }), { ok: true });
  assert.equal(toStripeMinorUnits(order.amount, order.currency), 5699);
});

test('EUR order matches minor 5199', () => {
  const order = { amount: '51.99', currency: 'EUR' };
  const pi = { currency: 'eur', amount: 5199, amount_received: 5199 };
  assert.deepEqual(simulateWebhookCompare({ order, paymentIntent: pi }), { ok: true });
  assert.equal(toStripeMinorUnits(order.amount, order.currency), 5199);
});

test('TZS order (2-decimal Stripe) matches minor 14500000 (145000.00)', () => {
  const order = { amount: '145000', currency: 'TZS' };
  // amount_received for 145000 TZS = 145000 * 100 = 14,500,000
  const pi = { currency: 'tzs', amount: 14500000, amount_received: 14500000 };
  assert.deepEqual(simulateWebhookCompare({ order, paymentIntent: pi }), { ok: true });
  assert.equal(toStripeMinorUnits(order.amount, order.currency), 14500000);
});

test('UGX order (zero-decimal) matches exactly: 210000 UGX → 210000', () => {
  const order = { amount: '210000', currency: 'UGX' };
  const pi = { currency: 'ugx', amount: 210000, amount_received: 210000 };
  assert.deepEqual(simulateWebhookCompare({ order, paymentIntent: pi }), { ok: true });
  assert.equal(toStripeMinorUnits(order.amount, order.currency), 210000);
});

test('currency mismatch (wrong PI currency) triggers STRIPE_CURRENCY_MISMATCH', () => {
  const order = { amount: '405', currency: 'CNY' };
  const pi = { currency: 'usd', amount: 40500, amount_received: 40500 };
  const r = simulateWebhookCompare({ order, paymentIntent: pi });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'STRIPE_CURRENCY_MISMATCH');
});

test('amount mismatch triggers STRIPE_AMOUNT_MISMATCH', () => {
  const order = { amount: '56.99', currency: 'USD' };
  const pi = { currency: 'usd', amount: 5600, amount_received: 5600 };
  const r = simulateWebhookCompare({ order, paymentIntent: pi });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'STRIPE_AMOUNT_MISMATCH');
});
