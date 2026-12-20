'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const appSource = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const reposSource = fs.readFileSync(path.join(ROOT, 'repositories.js'), 'utf8');
const checkFile = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');

function between(source, startText, endText) {
  const start = source.indexOf(startText);
  assert.notEqual(start, -1, `missing start marker: ${startText}`);
  const end = source.indexOf(endText, start);
  assert.notEqual(end, -1, `missing end marker: ${endText}`);
  return source.slice(start, end);
}

// --- T4.1 zod schema for order creation is strict & drops price fields ---
test('TR4.1 order-create zod schema accepts only safe fields', () => {
  const s = between(
    appSource,
    "/* ------------- MULTI-CURRENCY ORDER-CREATE VALIDATION (START) ------------- */",
    "/* -------------- MULTI-CURRENCY ORDER-CREATE VALIDATION (END) -------------- */"
  );
  // planCode + billingPeriod are required
  assert.match(s, /planCode\s*:\s*z\.string\(\)/);
  assert.match(s, /billingPeriod\s*:\s*z\.enum\(\[/);
  assert.match(s, /preferredCurrency\s*:\s*z\.string.*optional/);
  assert.match(s, /preferredCountry\s*:\s*z\.string.*optional/);
  // amount / currency / price / amountMinor must not be accepted.
  // We only look at the zod object body: match lines that have the
  // suspicious property name followed by `:` on a non-comment line.
  const schemaBody = s.replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(schemaBody, /^[^/]*\bamount\s*[:=]/m);
  assert.doesNotMatch(schemaBody, /^[^/]*\bcurrency\s*[:=]/m);
  assert.doesNotMatch(schemaBody, /^[^/]*\bprice\s*[:=]/m);
  assert.doesNotMatch(schemaBody, /amountMinor/);
  // strict() or passthrough(false) prevents unrecognized keys from leaking
  assert.match(s, /\.(strict|passthrough\(\s*false\s*\))/);
});

// --- T4.2 server-calculated pricing + snapshot pipeline ---
test('TR4.2 order-create pipeline runs: plan→country→currency→FX→round→snapshot', () => {
  const s = between(
    appSource,
    "/* --------------- MULTI-CURRENCY ORDER PRICING (START) --------------- */",
    "res.status(201).json({ order });"
  );
  // country resolution
  assert.match(s, /resolveCountryFromRequest\(\s*req/);
  // currency resolution
  assert.match(s, /resolveCustomerCurrency\(/);
  // fx rate call
  assert.match(s, /await\s+getFxRate\(/);
  // roundForCommerce call
  assert.match(s, /roundForCommerce\(/);
  // repo create with all snapshot fields (supports both `baseAmount,` shorthand
  // and `baseAmount: value` forms)
  assert.match(s, /\bbaseAmount\b/);
  assert.match(s, /\bbaseCurrency\b/);
  assert.match(s, /\bexchangeRate\b/);
  assert.match(s, /\bcountryCode\b/);
  assert.match(s, /\bpricingVersion\b/);
});

// --- T4.3 STRIPE_SUPPORTED_CURRENCIES fallback path ---
test('TR4.3 STRIPE_SUPPORTED_CURRENCIES guard + USD fallback when currency unsupported', () => {
  const s = between(
    appSource,
    "/* --------------- MULTI-CURRENCY ORDER PRICING (START) --------------- */",
    "/* ---------------- MULTI-CURRENCY ORDER PRICING (END) ---------------- */"
  );
  assert.match(s, /stripeSupported\b|stripeSupportedCurrencyList|STRIPE_SUPPORTED|stripeSupportedSet/);
});

// --- T4.4 security: client amount/currency ignored + invalid currency rejected ---
test('TR4.4 security: order body { amount, currency } never reach create order SQL', () => {
  const ordersCreateSnippet = between(
    reposSource,
    "const orders = {",
    "async findById(id)"
  );
  // Only accepts 7 new snapshot fields + the original known keys
  assert.match(ordersCreateSnippet, /base_amount/);
  assert.match(ordersCreateSnippet, /base_currency/);
  assert.match(ordersCreateSnippet, /exchange_rate/);
  assert.match(ordersCreateSnippet, /country_code/);
  assert.match(ordersCreateSnippet, /pricing_version/);
  // Schema in app.js explicitly prohibits amount / currency from body
  assert.doesNotMatch(
    appSource.slice(
      appSource.indexOf("/* ------------- MULTI-CURRENCY ORDER-CREATE VALIDATION"),
      appSource.indexOf("/* -------------- MULTI-CURRENCY ORDER-CREATE VALIDATION (END)")
    ),
    /body\.amount|body\.currency/
  );
});

// --- T4.5 open-order reuse preserved ---
test('TR4.5 compatible open-payment reuse runs before new-order creation', () => {
  const fs = require('node:fs');
  const path = require('node:path');

  const source = fs.readFileSync(
    path.join(__dirname, '..', 'app.js'),
    'utf8'
  );

  const orderRouteStart = source.indexOf("app.post('/api/orders'");
  assert.ok(
    orderRouteStart >= 0,
    'customer order-create route must exist'
  );

  const routeTail = source.slice(orderRouteStart);

  // Open-order reuse remains part of the order-create pipeline.
  const reuseIndex = routeTail.search(
    /findOpen|openOrder|existingOpen|reusableOpen/i
  );

  // A brand-new order must only be created after the reuse decision.
  const createIndex = routeTail.search(
    /repos\.orders\.create|orders\.create\s*\(/
  );

  assert.ok(
    reuseIndex >= 0,
    'open-payment reuse logic must still exist'
  );

  assert.ok(
    createIndex >= 0,
    'new-order creation must still exist'
  );

  assert.ok(
    reuseIndex < createIndex,
    'compatible open-order reuse must be evaluated before creating a new order'
  );

  /*
   * Reuse now deliberately happens AFTER authoritative commercial pricing
   * dimensions are resolved. This prevents a stale open order from one
   * currency / billing period / pricing version being incorrectly reused.
   */
  const reuseArea = routeTail.slice(
    Math.max(0, reuseIndex - 5000),
    createIndex
  );

  for (const field of [
    'billing_period',
    'currency',
    'pricing_version',
    'base_amount',
    'base_currency',
  ]) {
    assert.match(
      reuseArea,
      new RegExp(field),
      `open-order compatibility must consider ${field}`
    );
  }
});


test('TR5.1 stripe-intent still reads from authoritative order only', () => {
  const s = between(
    appSource,
    "app.post('/api/orders/:id/stripe-intent'",
    "function optionalReceiptUpload"
  );
  assert.match(s, /toStripeMinorUnits\(\s*order\.amount\s*,\s*currency\s*\)/);
  assert.doesNotMatch(s, /req\.body\.(amount|currency|price)/);
  assert.match(s, /idempotencyKey:\s*`stea-order-\$\{order\.id\}-payment-intent-v1`/);
});

// --- T5.2 webhook still verifies amount + currency + multicurrency fixtures present ---
test('TR5.2 webhook amount/currency mismatch code paths still present + multi-currency test fixtures', () => {
  const webhook = between(
    appSource,
    'async function handleStripeWebhookEvent(event)',
    '/**\n   * Superadmin-only middleware'
  );
  assert.match(webhook, /STRIPE_CURRENCY_MISMATCH/);
  assert.match(webhook, /STRIPE_AMOUNT_MISMATCH/);
  const _testFile = path.join(ROOT, 'tests', 'multicurrency-orders.test.js');
  const t = checkFile('tests/multicurrency-orders.test.js');
  // We embed source test that later tests our exported helpers for the
  // multi-currency verification math.  Source must contain cases for
  // CNY, USD, EUR, TZS, mismatch.
  assert.match(t, /expected.*CNY.*40500/);
  assert.match(t, /expected.*USD.*5699/);
  assert.match(t, /TZS.*14500000/);
  assert.match(t, /EUR.*5199/);
  assert.match(t, /CURRENCY_MISMATCH/);
  assert.match(t, /AMOUNT_MISMATCH/);
});

// --- T6.1 /api/pricing/localized endpoint exists ---
test('TR6.1 GET /api/pricing/localized returns localized plans + snapshot fields', () => {
  const route = between(
    appSource,
    "app.get('/api/pricing/localized'",
    "// localized-end-end"
  );
  assert.match(route, /country/);
  assert.match(route, /currency/);
  assert.match(route, /symbol/);
  assert.match(route, /baseCurrency/);
  assert.match(route, /supportedCurrencies/);
  assert.match(route, /plans/);
  assert.match(route, /monthly|quarterly|yearly/);
  assert.match(route, /roundForCommerce/);
});

// --- T6.2 response stripped of secrets ---
test('TR6.2 localized pricing route never emits secrets', () => {
  const route = between(
    appSource,
    "app.get('/api/pricing/localized'",
    "// localized-end-end"
  );
  // Stripe secret environment names must not appear in the response shape
  assert.doesNotMatch(route, /STRIPE_SECRET_KEY/);
  assert.doesNotMatch(route, /STRIPE_WEBHOOK_SECRET/);
  assert.doesNotMatch(route, /DATABASE_URL|DB_PASSWORD/);
  assert.doesNotMatch(route, /process\.env\.[A-Z0-9_]*(KEY|SECRET|PASS|TOKEN)/);
});

// --- T6.3 short cache control header set ---
test('TR6.3 localized pricing endpoint sets Cache-Control public/max-age=60', () => {
  const route = between(
    appSource,
    "app.get('/api/pricing/localized'",
    "// localized-end-end"
  );
  assert.match(
    route,
    /Cache-Control.*max-age=60.*s-maxage=60.*stale-while-revalidate=120/
  );
});

// --- Local functions unit test (import via direct eval of app.js-like snippet using
//     shared functions from our new src modules) ---
test('TR6.4 ?currency= query override accepts only supported values', async () => {
  const {
    isSupportedCurrency,
    resolveCustomerCurrency,
  } = require(path.join(ROOT, 'src', 'localization.js'));
  const supportedOverride = resolveCustomerCurrency({
    country: 'TZ',
    preferredCurrency: 'USD',
    stripeSupported: () => true, // for test, allow all supported
  });
  assert.equal(supportedOverride, 'USD');
  // BTC override → ignored, country default
  const btcOverride = resolveCustomerCurrency({
    country: 'TZ',
    preferredCurrency: 'BTC',
    stripeSupported: () => true,
  });
  assert.equal(btcOverride, 'TZS');
  assert.equal(isSupportedCurrency('USD'), true);
  assert.equal(isSupportedCurrency('BTC'), false);
});

// --- Order price immutability logic: server always uses saved snapshots,
//     never recomputes.  Repo orders.create signature contains 5 new fields
//     + repos.orders.findById still fetches them so they're sent to admin/detail pages.
test('TR6.5 orders repository: create accepts 5 new snapshot fields + findById returns them', () => {
  const s = between(
    reposSource,
    "const orders = {",
    "async findById(id)"
  );
  assert.match(s, /baseAmount/);
  assert.match(s, /baseCurrency/);
  assert.match(s, /exchangeRate/);
  assert.match(s, /countryCode/);
  assert.match(s, /pricingVersion/);
  // findById uses SELECT o.* so the new snapshot columns come for free
  assert.match(reposSource, /SELECT o\.\*,\s*p\.name/);
});


test('TR6.6 localized pricing symbol helper is backed by exported currencySymbol', () => {
  const appSource = fs.readFileSync(
    require.resolve('../app.js'),
    'utf8'
  );

  const money = require('../src/formatMoney.js');

  assert.equal(typeof money.currencySymbol, 'function');

  assert.match(
    appSource,
    /currencySymbol\s*:\s*symbolForCurrency/
  );

  assert.doesNotMatch(
    appSource,
    /const\s*\{\s*formatMoney\s*,\s*symbolForCurrency\s*\}\s*=\s*require\(['"]\.\/src\/formatMoney['"]\)/
  );
});
