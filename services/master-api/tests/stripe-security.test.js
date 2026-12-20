'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const appSource = fs.readFileSync(
  path.join(ROOT, 'app.js'),
  'utf8'
);

const migrationSource = fs.readFileSync(
  path.join(ROOT, 'migrations/0015_stripe_payments.js'),
  'utf8'
);

const returnPageSource = fs.readFileSync(
  path.resolve(
    __dirname,
    '../../../app/checkout/stripe-return/page.tsx'
  ),
  'utf8'
);

function between(source, startText, endText) {
  const start = source.indexOf(startText);

  assert.notEqual(
    start,
    -1,
    `Expected start marker: ${startText}`
  );

  const end = source.indexOf(endText, start);

  assert.notEqual(
    end,
    -1,
    `Expected end marker: ${endText}`
  );

  return source.slice(start, end);
}

test('Stripe webhook is registered before global express.json parser', () => {
  const webhook = appSource.indexOf(
    "app.post('/api/stripe/webhook'"
  );

  const jsonParser = appSource.indexOf(
    "app.use(express.json({ limit: '2mb' }))"
  );

  assert.ok(webhook >= 0, 'Stripe webhook route missing');
  assert.ok(jsonParser >= 0, 'global JSON parser missing');

  assert.ok(
    webhook < jsonParser,
    'Stripe webhook MUST be registered before express.json'
  );

  const snippet = appSource.slice(webhook, jsonParser);

  assert.match(
    snippet,
    /express\.raw\(\{\s*type:\s*'application\/json'\s*\}\)/
  );

  assert.match(
    snippet,
    /stripe\.webhooks\.constructEvent/
  );

  assert.match(
    snippet,
    /stripe-signature/
  );
});

test('Stripe intent endpoint requires authenticated order ownership', () => {
  const snippet = between(
    appSource,
    "app.post('/api/orders/:id/stripe-intent'",
    'function optionalReceiptUpload'
  );

  assert.match(
    snippet,
    /requireAuth/
  );

  assert.match(
    snippet,
    /String\(order\.user_id\)\s*!==\s*String\(req\.user\.id\)/
  );

  assert.match(
    snippet,
    /order\.status\s*!==\s*'pending_payment'/
  );
});

test('Stripe amount and currency come from authoritative STEA order', () => {
  const snippet = between(
    appSource,
    "app.post('/api/orders/:id/stripe-intent'",
    'function optionalReceiptUpload'
  );

  assert.match(
    snippet,
    /toStripeMinorUnits\(order\.amount,\s*currency\)/
  );

  assert.match(
    snippet,
    /amount:\s*amountMinor/
  );

  assert.match(
    snippet,
    /currency:\s*currency\.toLowerCase\(\)/
  );

  assert.match(
    snippet,
    /idempotencyKey:\s*`stea-order-\$\{order\.id\}-payment-intent-v1`/
  );

  assert.doesNotMatch(
    snippet,
    /req\.body\.(amount|currency|price)/
  );
});

test('Stripe successful webhook verifies mapped order amount and currency', () => {
  const snippet = between(
    appSource,
    'async function handleStripeWebhookEvent(event)',
    '/**\n   * Superadmin-only middleware'
  );

  assert.match(
    snippet,
    /findStripePaymentForIntent/
  );

  assert.match(
    snippet,
    /SELECT \* FROM orders WHERE id = \? FOR UPDATE/
  );

  assert.match(
    snippet,
    /STRIPE_CURRENCY_MISMATCH/
  );

  assert.match(
    snippet,
    /STRIPE_AMOUNT_MISMATCH/
  );

  assert.match(
    snippet,
    /payment_intent\.succeeded/
  );

  assert.match(
    snippet,
    /finalizeVerifiedOrder\(conn/
  );
});

test('Stripe webhook rejects test/live mode mismatch before finalization', () => {
  const snippet = between(
    appSource,
    'async function handleStripeWebhookEvent(event)',
    "if (event.type === 'payment_intent.payment_failed')"
  );

  assert.match(
    appSource,
    /stripeExpectedLivemode\s*=\s*stripeSecretKey\.startsWith\('sk_live_'\)/
  );

  assert.match(
    snippet,
    /paymentIntent\.livemode\s*!==\s*stripeExpectedLivemode/
  );

  assert.match(
    snippet,
    /STRIPE_LIVEMODE_MISMATCH/
  );

  assert.doesNotMatch(
    snippet,
    /finalizeVerifiedOrder/
  );
});

test('Stripe webhook failure rolls back before separate failure persistence', () => {
  const start = appSource.indexOf(
    '* CRITICAL TRANSACTION RULE:'
  );

  assert.ok(start >= 0, 'critical rollback section missing');

  const end = appSource.indexOf(
    'throw err;',
    start
  );

  assert.ok(end > start);

  const snippet = appSource.slice(start, end);

  const rollbackIndex = snippet.indexOf(
    'await conn.rollback()'
  );

  const separateWriteIndex = snippet.indexOf(
    'await pool.execute('
  );

  assert.ok(
    rollbackIndex >= 0,
    'commercial transaction rollback missing'
  );

  assert.ok(
    separateWriteIndex >= 0,
    'separate webhook failure persistence missing'
  );

  assert.ok(
    rollbackIndex < separateWriteIndex,
    'rollback MUST happen before separate failed-event persistence'
  );

  assert.doesNotMatch(
    snippet,
    /await conn\.commit\(\)/
  );
});

test('Stripe webhook event IDs are uniquely persisted for replay protection', () => {
  assert.match(
    migrationSource,
    /stripe_event_id\s+VARCHAR\(255\)\s+NOT NULL/
  );

  assert.match(
    migrationSource,
    /UNIQUE KEY ux_stripe_events_event_id \(stripe_event_id\)/
  );

  assert.match(
    appSource,
    /ER_DUP_ENTRY/
  );

  assert.match(
    appSource,
    /duplicate:\s*true/
  );
});

test('Stripe PaymentIntent cannot be attached twice through provider external ID', () => {
  assert.match(
    migrationSource,
    /UNIQUE KEY ux_payments_provider_external \(provider, external_payment_id\)/
  );
});


test('Stripe intent duplicate-write race reuses the persisted PaymentIntent', () => {
  const snippet = between(
    appSource,
    "app.post('/api/orders/:id/stripe-intent'",
    'function optionalReceiptUpload'
  );

  assert.match(
    snippet,
    /ER_DUP_ENTRY/
  );

  assert.match(
    snippet,
    /repos\.payments\.findByOrderId\(racedOrder\.id\)/
  );

  assert.match(
    snippet,
    /stripe\.paymentIntents\.retrieve/
  );

  assert.match(
    snippet,
    /STRIPE_PAYMENT_INTENT_RACE_REUSED/
  );

  assert.match(
    snippet,
    /clientSecret:\s*racedIntent\.client_secret/
  );
});

test('failed Stripe payment cannot execute commercial finalization branch', () => {
  const snippet = between(
    appSource,
    "if (event.type === 'payment_intent.payment_failed')",
    "if (event.type === 'payment_intent.canceled')"
  );

  assert.doesNotMatch(
    snippet,
    /finalizeVerifiedOrder/
  );

  assert.match(
    snippet,
    /activated:\s*false/
  );
});

test('canceled Stripe payment cannot execute commercial finalization branch', () => {
  const snippet = between(
    appSource,
    "if (event.type === 'payment_intent.canceled')",
    "if (event.type !== 'payment_intent.succeeded'"
  );

  assert.doesNotMatch(
    snippet,
    /finalizeVerifiedOrder/
  );

  assert.match(
    snippet,
    /activated:\s*false/
  );
});

test('refund observation does not automatically remove VPN entitlement', () => {
  const snippet = between(
    appSource,
    "if (event.type === 'charge.refunded')",
    'if (!paymentIntentId)'
  );

  assert.match(
    snippet,
    /STRIPE_REFUND_OBSERVED/
  );

  assert.match(
    snippet,
    /entitlementChanged:\s*false/
  );

  assert.doesNotMatch(
    snippet,
    /DELETE FROM subscriptions/
  );

  assert.doesNotMatch(
    snippet,
    /DELETE FROM vpn_/
  );
});

test('shared finalizer preserves future paid subscription time', () => {
  const snippet = between(
    appSource,
    '* Renewal policy:',
    'let subscriptionId;'
  );

  assert.match(
    snippet,
    /existingSub\?\.expires_at/
  );

  assert.match(
    snippet,
    /currentExpiry\.getTime\(\)\s*>\s*now\.getTime\(\)/
  );

  assert.match(
    snippet,
    /renewalBase\s*=\s*currentExpiry/
  );

  assert.match(
    snippet,
    /calculateExpiryDate\(\s*renewalBase/
  );
});

test('trial expiry is fixed to server-side 3 hours and ignores request or legacy plan days', () => {
  const configSource = fs.readFileSync(path.join(ROOT, 'config.js'), 'utf8');

  assert.match(configSource, /const\s+TRIAL_DURATION_HOURS\s*=\s*3/);
  assert.match(
    configSource,
    /expires\.setTime\(expires\.getTime\(\)\s*\+\s*\(Number\(trialHours\)\s*\|\|\s*TRIAL_DURATION_HOURS\)\s*\*\s*60\s*\*\s*60\s*\*\s*1000\)/
  );
  assert.match(
    appSource,
    /lockedOrder\.billing_period\s*===\s*'trial'\s*\?\s*TRIAL_DURATION_HOURS\s*:\s*plan\.trial_days/
  );
  assert.match(
    appSource,
    /p\.billingPeriod\s*===\s*'trial'\s*\?\s*TRIAL_DURATION_HOURS\s*:\s*Number\(plan\.trial_days\s*\|\|\s*0\)/
  );
  assert.match(
    appSource,
    /if\s*\(p\.expiresAt\s*&&\s*p\.billingPeriod\s*!==\s*'trial'\)\s*\{/
  );
  assert.doesNotMatch(
    appSource,
    /lockedOrder\.billing_period\s*===\s*'trial'\s*\?\s*plan\.trial_days/
  );
});

test('Stripe return page trusts backend approved+verified state, not URL alone', () => {
  assert.match(
    returnPageSource,
    /currentOrder\.status === 'approved'/
  );

  assert.match(
    returnPageSource,
    /currentOrder\.payment_status === 'verified'/
  );

  assert.match(
    returnPageSource,
    /masterApiFetch/
  );

  assert.doesNotMatch(
    returnPageSource,
    /search\?\.get\(['"]payment_status['"]\)/
  );
});

test('Stripe browser code never contains server secret environment names', () => {
  const checkoutSource = fs.readFileSync(
    path.resolve(
      __dirname,
      '../../../app/checkout/[plan]/CheckoutClient.tsx'
    ),
    'utf8'
  );

  assert.doesNotMatch(
    checkoutSource,
    /STRIPE_SECRET_KEY/
  );

  assert.doesNotMatch(
    checkoutSource,
    /STRIPE_WEBHOOK_SECRET/
  );

  assert.match(
    checkoutSource,
    /NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY/
  );
});

// ==========================================================================
// Stale PaymentIntent recovery regressions (prod 500 / resource_missing fix)
// ==========================================================================

// 1. Existing Stripe payment with valid retrievable intent → reused, no new create
test('STALE-01: retrievable Stripe intent is reused (no new PaymentIntent created)', () => {
  const snippet = between(
    appSource,
    "app.post('/api/orders/:id/stripe-intent'",
    'function optionalReceiptUpload'
  );

  // Retrieve happens BEFORE create in the source text ordering.
  const retrieveIdx = snippet.indexOf('stripe.paymentIntents.retrieve');
  const createIdx = snippet.indexOf('stripe.paymentIntents.create');
  assert.ok(retrieveIdx >= 0, 'paymentIntents.retrieve must exist');
  assert.ok(createIdx >= 0, 'paymentIntents.create must exist');
  assert.ok(
    retrieveIdx < createIdx,
    'retrieve must be attempted before create so valid intents are reused'
  );

  // Valid + non-canceled intent → return early with client_secret of the
  // existing intent. No intent.create is reached on this code path.
  const reuseBlock = snippet.slice(retrieveIdx, createIdx);
  assert.match(
    reuseBlock,
    /existingIntent\s*&&\s*existingIntent\.client_secret\s*&&\s*existingIntent\.status\s*!==\s*'canceled'/,
    'reuse path requires existingIntent + client_secret + non-canceled'
  );
  assert.match(
    reuseBlock,
    /STRIPE_PAYMENT_INTENT_REUSED/,
    'reuse must audit STRIPE_PAYMENT_INTENT_REUSED'
  );
  assert.match(
    reuseBlock,
    /clientSecret:\s*existingIntent\.client_secret/,
    'reuse returns the existing client_secret, not a new one'
  );
  assert.doesNotMatch(
    reuseBlock,
    /stripe\.paymentIntents\.create/,
    'reuse path must NOT reach paymentIntents.create'
  );
});

// 2. resource_missing → stale recovery: audit STALE, create fresh intent,
//    UPDATE existing payment row, return fresh clientSecret / id
test('STALE-02: resource_missing triggers stale recovery (fresh intent, UPDATE row, STALE audit)', () => {
  const snippet = between(
    appSource,
    "app.post('/api/orders/:id/stripe-intent'",
    'function optionalReceiptUpload'
  );

  // Catch distinguishes resource_missing from any other stripe error.
  assert.match(
    snippet,
    /retrieveErr\?\.code\s*!==\s*'resource_missing'/
  );

  // resource_missing is explicitly recorded as STRIPE_PAYMENT_INTENT_STALE
  assert.match(
    snippet,
    /repos\.audit\.record\(\s*'STRIPE_PAYMENT_INTENT_STALE'/
  );

  // After stale recovery we still call stripe.paymentIntents.create (fresh intent).
  assert.match(
    snippet,
    /stripe\.paymentIntents\.create\(/
  );

  // Existing stripe/manual payment row is UPDATED in place — no duplicate row.
  assert.match(
    snippet,
    /\['manual',\s*'stripe'\]\.includes\(String\(existingPayment\.provider\s*\|\|\s*''\)\.toLowerCase\(\)\)/
  );
  assert.match(
    snippet,
    /UPDATE payments[\s\S]{0,800}WHERE id = \? AND order_id = \?/,
    'existing stripe/manual payments are UPDATE-ed, not INSERT-ed twice'
  );

  // provider_metadata tracks replacedStaleIntent, only for stripe provider.
  assert.match(
    snippet,
    /replacedStaleIntent:\s*\n?\s*existingPayment\.provider\s*===\s*'stripe'/
  );

  // Response uses the freshly created intent (intent.id / intent.client_secret).
  const afterCreateBlock = snippet.slice(
    snippet.indexOf('stripe.paymentIntents.create'),
    snippet.indexOf('function optionalReceiptUpload')
  );
  assert.match(
    afterCreateBlock,
    /clientSecret:\s*intent\.client_secret/,
    'stale-recovery response returns FRESH intent client_secret'
  );
  assert.match(
    afterCreateBlock,
    /paymentIntentId:\s*intent\.id/,
    'stale-recovery response returns FRESH intent id'
  );
});

// 3. Non-resource_missing errors (e.g. authentication_error) still throw
//    → no replacement intent, request fails normally.
test('STALE-03: non-resource_missing retrieve errors are re-thrown (no hidden replacement)', () => {
  const snippet = between(
    appSource,
    "app.post('/api/orders/:id/stripe-intent'",
    'function optionalReceiptUpload'
  );

  // Inside the retrieve catch: if code != resource_missing → throw retrieveErr.
  const catchStart = snippet.indexOf("retrieveErr?.code !== 'resource_missing'");
  assert.ok(catchStart >= 0, 'retrieveErr code guard must exist');
  const catchBlock = snippet.slice(catchStart, catchStart + 500);
  assert.match(
    catchBlock,
    /throw retrieveErr;/,
    'non-resource-missing errors must still throw, not be swallowed'
  );

  // The stale audit must NOT appear before / outside the resource_missing path.
  // (i.e. the STRIPE_PAYMENT_INTENT_STALE record must happen ONLY inside the
  // catch after the code check, not unconditionally).
  const staleAuditIdx = snippet.indexOf("'STRIPE_PAYMENT_INTENT_STALE'");
  const throwIdx = snippet.indexOf("throw retrieveErr;");
  assert.ok(
    staleAuditIdx > throwIdx ||
      // Alternative ordering: if inside the else-branch after the throw,
      // staleAudit should be AFTER the throw in the catch text block.
      catchBlock.indexOf("throw retrieveErr;") < catchBlock.indexOf("STRIPE_PAYMENT_INTENT_STALE"),
    'stale audit must be conditional on code === resource_missing'
  );
});

// 4. Stale replacement path preserves authoritative amount/currency from order
test('STALE-04: stale replacement path preserves authoritative order amount/currency', () => {
  const snippet = between(
    appSource,
    "app.post('/api/orders/:id/stripe-intent'",
    'function optionalReceiptUpload'
  );

  // Create uses amountMinor (= toStripeMinorUnits(order.amount, currency)).
  assert.match(
    snippet,
    /stripe\.paymentIntents\.create\(\{[\s\S]{0,200}amount:\s*amountMinor/
  );
  assert.match(
    snippet,
    /stripe\.paymentIntents\.create\(\{[\s\S]{0,300}currency:\s*currency\.toLowerCase\(\)/
  );

  // UPDATE uses authoritative order.amount and order.currency-derived value.
  const updateIdx = snippet.indexOf(
    "['manual', 'stripe'].includes(String(existingPayment.provider"
  );
  assert.ok(updateIdx >= 0);
  const updateBlock = snippet.slice(updateIdx, updateIdx + 1500);
  assert.match(
    updateBlock,
    /amount_claimed\s*=\s*\?,\s*\n?\s*currency\s*=\s*\?/,
    'UPDATE writes amount_claimed and currency from authoritative order params'
  );
  // Parameters for UPDATE: index of order.amount and currency binding.
  assert.match(
    updateBlock,
    /order\.amount,\s*\n?\s*currency,/
  );

  // Both success JSON responses return order.amount + currency (authoritative).
  assert.match(
    snippet,
    /return res\.json\(\{[\s\S]{0,200}amount:\s*order\.amount,\s*\n?\s*currency,/
  );

  // STRIPE_PAYMENT_INTENT_CREATED audit contains order.amount + currency.
  assert.match(
    snippet,
    /STRIPE_PAYMENT_INTENT_CREATED[\s\S]{0,220}amount:\s*order\.amount,\s*currency/
  );
});

// 5. Concurrent stale-replacement requests still race-safe.
test('STALE-05: concurrent replacement requests stay race-safe (ER_DUP_ENTRY → reuse)', () => {
  const snippet = between(
    appSource,
    "app.post('/api/orders/:id/stripe-intent'",
    'function optionalReceiptUpload'
  );

  // Outer catch still handles ER_DUP_ENTRY + errno === 1062.
  assert.match(
    snippet,
    /err\s*&&\s*\(err\.code\s*===\s*'ER_DUP_ENTRY'\s*\|\|\s*err\.errno\s*===\s*1062\)/
  );

  // Race recovery path re-reads order fresh, then re-reads payment from DB
  // (not the stale existingPayment variable).
  assert.match(
    snippet,
    /racedOrder\s*=\s*await repos\.orders\.findById\(req\.params\.id\)/
  );
  assert.match(
    snippet,
    /racedPayment\s*=\s*await repos\.payments\.findByOrderId\(racedOrder\.id\)/
  );

  // Race winner's intent is retrieved from Stripe and returned to the caller.
  assert.match(
    snippet,
    /STRIPE_PAYMENT_INTENT_RACE_REUSED/
  );
  assert.match(
    snippet,
    /racedIntent\s*=\s*await stripe\.paymentIntents\.retrieve\(/
  );
  assert.match(
    snippet,
    /clientSecret:\s*racedIntent\.client_secret/
  );

  // No separate repos.payments.create in the race-recovery path → only the
  // original winner's payment row exists.
  const raceStart = snippet.indexOf('intent race recovery');
  const raceBlock = snippet.slice(raceStart, raceStart + 4000);
  assert.doesNotMatch(
    raceBlock,
    /repos\.payments\.create\(/,
    'race recovery path must not INSERT another payment row'
  );
});

// 6. Paid/succeeded order/payment cannot trigger stale replacement.
test('STALE-06: paid/succeeded orders or payments cannot accidentally trigger stale replacement', () => {
  const snippet = between(
    appSource,
    "app.post('/api/orders/:id/stripe-intent'",
    'function optionalReceiptUpload'
  );

  // Entry guard: order.status must equal pending_payment.
  // Anything else → 409 with "not awaiting online payment" BEFORE any Stripe calls.
  const statusGuardIdx = snippet.indexOf("order.status !== 'pending_payment'");
  assert.ok(statusGuardIdx >= 0, 'order.status pending_payment guard must exist');
  const statusBlock = snippet.slice(statusGuardIdx, statusGuardIdx + 500);
  assert.match(
    statusBlock,
    /This order is not awaiting online payment\./,
    'non-pending orders return 409 before any Stripe I/O'
  );
  assert.match(
    statusBlock,
    /return res\.status\(409\)/,
    '409 HTTP status for orders that are not pending_payment'
  );

  // The existing-Stripe intent block additionally excludes succeeded/canceled.
  const retrieveEntryIdx = snippet.indexOf("existingPayment &&");
  assert.ok(retrieveEntryIdx >= 0);
  const retrieveEntryBlock = snippet.slice(retrieveEntryIdx, retrieveEntryIdx + 900);
  assert.match(
    retrieveEntryBlock,
    /!\['succeeded',\s*'canceled'\]\.includes\(String\(existingPayment\.external_payment_status/,
    'succeeded/canceled external payment status short-circuits the stale retrieve path'
  );

  // Guard index < any retrieve index: paid path cannot even reach Stripe.retrieve
  const firstRetrieve = snippet.indexOf('stripe.paymentIntents.retrieve');
  assert.ok(
    statusGuardIdx < firstRetrieve,
    'order.status guard MUST fire before any stripe.paymentIntents.retrieve'
  );
});
