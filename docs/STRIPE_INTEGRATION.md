# STEA VPN Stripe Integration

## Architecture

Stripe is integrated as a payment processor, not as the product catalog. STEA plans, orders, prices, currencies, subscriptions, referrals, and VPN provisioning remain authoritative in the Master API database.

Flow:

1. Customer creates or reuses a STEA order through `POST /api/orders`.
2. Customer chooses `Card & supported wallets`.
3. Master API creates or reuses a Stripe PaymentIntent through `POST /api/orders/:id/stripe-intent`.
4. Checkout renders Stripe Payment Element in the STEA UI.
5. Stripe sends `POST /api/stripe/webhook`.
6. Master API verifies the Stripe signature, validates PaymentIntent ownership, amount, and currency against the locked STEA order, then finalizes the order through the same commercial approval function used by admin approval.

Manual WeChat / Alipay payment remains available through `POST /api/orders/:id/payment`.

## Environment Variables

Master API only:

```bash
STRIPE_ENABLED=true
STRIPE_SECRET_KEY=sk_test_or_live_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

Frontend build:

```bash
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_or_live_...
```

Never expose `STRIPE_SECRET_KEY` or `STRIPE_WEBHOOK_SECRET` to browser code.

## Test Mode Setup

Use Stripe test keys first. Configure a test webhook endpoint for:

```text
payment_intent.succeeded
payment_intent.payment_failed
payment_intent.canceled
charge.refunded
```

Run a controlled test purchase and verify:

```text
Stripe test payment -> signed webhook -> order approved -> payment verified -> subscription active
```

## Webhook Endpoint

Preferred endpoint after routing verification:

```text
https://steavpn.stea.africa/api/stripe/webhook
```

Because Firebase Hosting rewrites `/api/**` to Cloud Run, verify raw body signature integrity before using the Firebase-hosted URL in Stripe. If signature verification fails through Firebase, configure Stripe to call the Cloud Run HTTPS URL directly.

The webhook route is registered with `express.raw({ type: 'application/json' })` before global JSON parsing.

## Failure Recovery

Failed card attempts update the Stripe payment state but do not approve or destroy the STEA order. Customers can retry while the order remains `pending_payment`.

Canceled PaymentIntents do not activate subscriptions.

Webhook events are persisted in `stripe_webhook_events` with a unique Stripe event ID. Duplicate processed events do not reactivate subscriptions or duplicate referral commissions.

## Refunds

Refund events are recorded as processed webhook events only. This integration does not automatically delete users, subscriptions, devices, VPN peers, or order history. Entitlement suspension for refunds should be implemented separately after the commercial policy is finalized.

## Manual Payment Coexistence

Manual payment remains:

```text
pending_payment -> payment_review -> admin approval -> approved + verified
```

Stripe payment is:

```text
pending_payment -> Stripe webhook verified -> approved + verified
```

Both converge on the same order finalization logic.

## Secret Rotation

1. Add the new Stripe secret key to Cloud Run.
2. Add the new webhook secret from the Stripe endpoint settings.
3. Deploy/restart Master API.
4. Send a test webhook.
5. Remove the old secret after verification.

## Disable Stripe

Set:

```bash
STRIPE_ENABLED=false
```

Manual checkout continues to work. Stripe endpoints return service-unavailable responses.

## Production Checklist

1. Obtain Stripe publishable and secret keys.
2. Set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` on the Master API service.
3. Set `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` during frontend build.
4. Run migrations, including `0015_stripe_payments`.
5. Verify `/api/stripe/webhook` raw body signature handling through the intended production route.
6. Build and test.
7. Configure Stripe test webhook.
8. Complete a test-mode payment end to end.
9. Only then switch to live keys and live webhook endpoint.
