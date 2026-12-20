'use strict';

/**
 * Regression tests for the STEA payment-method UX fix.
 *
 * Verifies:
 *   1. PaymentElement (not Elements) has layout: tabs
 *   2. paymentMethodOrder includes card, link, alipay, wechat_pay
 *   3. wallets.link is 'auto' (valid Stripe type, not invalid object)
 *   4. No GeoIP-based payment-method filtering on frontend
 *   5. Checkout amount display uses server-authoritative order data
 *   6. No Stripe secrets exposed client-side
 *   7. Subheading does not imply region-based filtering
 *   8. PaymentElement options are passed via options prop (not on Elements)
 *   9. automatic_payment_methods remains enabled on backend
 *  10. Dashboard loading uses CustomerPortalShell (not big skeleton blocks)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CHECKOUT = path.join(ROOT, 'app', 'checkout', '[plan]', 'CheckoutClient.tsx');
const DASHBOARD = path.join(ROOT, 'app', 'dashboard', 'page.tsx');
const APP_JS = path.join(ROOT, 'services', 'master-api', 'app.js');

const src = fs.readFileSync(CHECKOUT, 'utf8');
const dashSrc = fs.readFileSync(DASHBOARD, 'utf8');
const appSrc = fs.readFileSync(APP_JS, 'utf8');

// --- TR-PM-1: PaymentElement (not Elements) uses tabs layout ---
test('TR-PM-1 PaymentElement options use layout type tabs', () => {
  // paymentElementOptions must be a separate memo, not inside stripeElementsOptions
  assert.match(src, /paymentElementOptions\s*=\s*useMemo/, 'missing paymentElementOptions memo');
  assert.match(src, /type\s*:\s*['"]tabs['"]/, 'layout type must be tabs');
  // Must be passed to PaymentElement via options prop
  assert.match(src, /<PaymentElement\s+options=\{paymentElementOptions\}/, 'PaymentElement must receive options prop');
});

// --- TR-PM-2: paymentMethodOrder exposes all methods ---
test('TR-PM-2 paymentMethodOrder includes card, link, alipay, wechat_pay', () => {
  assert.match(src, /paymentMethodOrder\s*:\s*\[/);
  assert.match(src, /'card'/);
  assert.match(src, /'link'/);
  assert.match(src, /'alipay'/);
  assert.match(src, /'wechat_pay'/);
});

// --- TR-PM-3: wallets.link is 'auto' (valid Stripe type) ---
test('TR-PM-3 wallets.link = auto (valid PaymentWalletOption type)', () => {
  assert.match(src, /wallets\s*:\s*\{/);
  assert.match(src, /link\s*:\s*['"]auto['"]/);
  assert.match(src, /type\s+StripePaymentElementOptions/);
  // Must NOT use the invalid { displayIfAvailable: 'always' } form
  assert.doesNotMatch(src, /displayIfAvailable/);
});

// --- TR-PM-4: no GeoIP-based payment method filtering ---
test('TR-PM-4 no country-based payment method filtering on frontend', () => {
  assert.doesNotMatch(src, /country\s*===?\s*['"]JP['"]/i);
  assert.doesNotMatch(src, /country\s*===?\s*['"]CN['"]/i);
  assert.doesNotMatch(src, /country\s*===?\s*['"]US['"]/i);
  assert.doesNotMatch(src, /if.*country.*alipay/i);
  assert.doesNotMatch(src, /if.*country.*wechat/i);
  assert.doesNotMatch(src, /filter.*payment.*method.*country/i);
});

// --- TR-PM-5: checkout amount uses server-authoritative order data ---
test('TR-PM-5 checkout total uses stripeIntent amount + currency', () => {
  assert.match(src, /stripeIntent\s*\?[^?]*formatMoney\(stripeIntent\.amount,\s*stripeIntent\.currency\)/s);
});

// --- TR-PM-6: no Stripe secrets exposed ---
test('TR-PM-6 no Stripe secret keys in client bundle', () => {
  assert.doesNotMatch(src, /STRIPE_SECRET_KEY/i);
  assert.doesNotMatch(src, /STRIPE_WEBHOOK_SECRET/i);
  assert.doesNotMatch(src, /process\.env\.STRIPE_SECRET/i);
  assert.match(src, /NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY/);
});

// --- TR-PM-7: subheading does not imply region-based filtering ---
test('TR-PM-7 pay-with subheading does not mention region/device filtering', () => {
  const m = src.match(/(Pay with|t\.checkout\.payWith)[\s\S]*?<\/div>/);
  assert.ok(m, 'missing Pay with section');
  const sub = m[0];
  assert.doesNotMatch(sub, /for your device and region/i);
  assert.doesNotMatch(sub, /based on.*location/i);
  assert.doesNotMatch(sub, /based on.*country/i);
  assert.match(src, /payWithSubtitle/);
});

// --- TR-PM-8: PaymentElement options NOT on Elements options ---
test('TR-PM-8 stripeElementsOptions does not contain layout/paymentMethodOrder/wallets', () => {
  const elemOptsMatch = src.match(/stripeElementsOptions\s*=\s*useMemo[\s\S]*?\n\s*\};/);
  assert.ok(elemOptsMatch, 'missing stripeElementsOptions');
  const elemOpts = elemOptsMatch[0];
  // These belong on PaymentElement options, not Elements options
  assert.doesNotMatch(elemOpts, /layout\s*:/);
  assert.doesNotMatch(elemOpts, /paymentMethodOrder\s*:/);
  assert.doesNotMatch(elemOpts, /wallets\s*:/);
  assert.match(elemOpts, /loader\s*:\s*['"]auto['"]/);
});

// --- TR-PM-9: backend still uses automatic_payment_methods ---
test('TR-PM-9 backend PaymentIntent uses automatic_payment_methods', () => {
  assert.match(appSrc, /automatic_payment_methods\s*:\s*\{\s*enabled:\s*true\s*\}/);
});

// --- TR-PM-10: dashboard loading uses CustomerPortalShell, not big skeleton ---
test('TR-PM-10 dashboard loading state uses CustomerPortalShell (not big skeleton blocks)', () => {
  const loadingMatch = dashSrc.match(/if\s*\([\s\S]*?dashboard\.loading[\s\S]*?\)\s*\{[\s\S]*?return\s*\([\s\S]*?\);[\s\S]*?\}/);
  assert.ok(loadingMatch, 'missing loading state');
  const loadingBlock = loadingMatch[0];
  // Must use CustomerPortalShell, not bare skeleton divs
  assert.match(loadingBlock, /CustomerPortalShell/);
  assert.match(loadingBlock, /DashboardLoading/);
  // Must NOT contain the old big skeleton blocks
  assert.doesNotMatch(loadingBlock, /h-\[360px\]/);
  assert.doesNotMatch(loadingBlock, /h-\[220px\]/);
  assert.doesNotMatch(loadingBlock, /h-\[210px\]/);
  assert.doesNotMatch(loadingBlock, /h-\[150px\]/);
  assert.doesNotMatch(loadingBlock, /STEA_CUSTOMER_PORTAL_LOADING_POLISH/);
});

test('TR-PM-11 open order reuse requires matching commercial dimensions', () => {
  const orderCreateStart = appSrc.indexOf("app.post('/api/orders'");
  const intentStart = appSrc.indexOf("app.post('/api/orders/:id/stripe-intent'");
  assert.ok(orderCreateStart >= 0 && intentStart > orderCreateStart, 'missing order-create block');

  const orderCreateBlock = appSrc.slice(orderCreateStart, intentStart);
  assert.match(orderCreateBlock, /o\.plan_id\s*=\s*\?/);
  assert.match(orderCreateBlock, /o\.billing_period\s*=\s*\?/);
  assert.match(orderCreateBlock, /UPPER\(o\.currency\)\s*=\s*\?/);
  assert.match(orderCreateBlock, /o\.pricing_version\s*=\s*\?/);
  assert.match(orderCreateBlock, /o\.base_amount\s*=\s*\?/);
  assert.match(orderCreateBlock, /UPPER\(o\.base_currency\)\s*=\s*\?/);
});

test('TR-PM-12 pricing purchase flow starts checkout payment directly', () => {
  assert.match(src, /void startStripeCheckout\(\)/);
  assert.doesNotMatch(src, /Continue to Secure Checkout/);
  assert.doesNotMatch(src, /Continue to STEA Secure Checkout/);
});

test('TR-PM-13 order detail remains accessible and uses resume/payment-safe copy', () => {
  assert.match(dashSrc, /CustomerPortalShell/);
  const detailSrc = fs.readFileSync(path.join(ROOT, 'app', 'dashboard', 'order', 'CustomerOrderDetailClient.tsx'), 'utf8');
  assert.match(detailSrc, /Complete this pending payment securely with the available payment methods/);
  assert.match(detailSrc, /Resume secure payment/);
  assert.doesNotMatch(detailSrc, /available for your device and region/);
});

test('TR-PM-14 customer payment statuses do not expose raw Stripe enums', () => {
  const detailSrc = fs.readFileSync(path.join(ROOT, 'app', 'dashboard', 'order', 'CustomerOrderDetailClient.tsx'), 'utf8');
  assert.match(detailSrc, /requires_payment_method:\s*['"]Awaiting payment method['"]/);
  assert.match(detailSrc, /requires_action:\s*['"]Additional confirmation required['"]/);
  assert.match(detailSrc, /processing:\s*['"]Processing['"]/);
  assert.match(detailSrc, /succeeded:\s*['"]Paid['"]/);
  assert.match(detailSrc, /canceled:\s*['"]Cancelled['"]/);
  assert.doesNotMatch(detailSrc, /\{payment\.external_payment_status\s*\|\|/);
});
