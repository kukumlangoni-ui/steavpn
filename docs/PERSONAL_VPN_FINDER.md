# STEA VPN: Personal VPN finder and multi-provider roadmap

Status: preview only. Existing live manual Dodo product IDs and prices are preserved. The finder collects selected country, primary device, device count, link vs native app, data preference, duration and optional total budget. No IP geolocation, no signup requirement and no provider API calls. Preferences stay in the browser session. Results show existing manual offers first; exact incompatibilities are excluded, unknown device/region support requires confirmation. No plan claims it works in a country before testing.

## Product lanes

- Existing monthly/yearly data and one-time Data Saver: unchanged checkout IDs, human delivery, confirm compatibility and stock.
- Unlimited Link: proposed short 7/30/60/90-day plans, two devices, Coming soon. Candidate Artemida; actual regional eligibility, wallet minimum, data, live quality and renewal must be verified before approval.
- Unlimited App: proposed 1/3/6/12-month plans, up to ten devices, Coming soon. Candidate ResellPortal; iOS not labeled as a native-app match. Test 24h trial, supplier identity, account branding, wallet, minimum and legal markets.
- No-expiry data packs: research only, no price or checkout until a verified product/license/expiry policy exists. Existing Data Saver's exact validity needs confirmation.

## Safe automation path (not active)

1. Admin selects approved provider per plan and records commercial rights, permitted markets, device/platform test evidence, exact retail contract and real supplier quote. All new providers default disabled.
2. Backend takes authoritative quote and checks wallet before checkout; reserve available credit atomically. Manual offers retain existing flow. Never show payment for Coming soon.
3. On verified payment webhook, deduplicate by immutable payment ID; store a fulfillment job and unique idempotency key. Recheck actual payment product, amount, currency, provider approval, eligibility, quote lifetime and available credit. Pure gate/adapter contract is in worker/provider-fulfillment.ts; there is deliberately no connection from the payment webhook to a supplier yet.
4. Future adapter creates the account/key at most once and records provider order ID, expiry and access method; customer sees authorized access securely. If activation fails, mark pending, notify admin and resolve/refund. Never repeat an ambiguous paid operation before checking status.
5. Renew only after customer pays and checks pass. Do not auto-top-up; low-balance notice and suspension on insufficient funds. No secrets in GitHub or public clients.
6. Before enabling: isolated D1 schema and idempotency exercises, sandbox API tests, legitimate live trial, legal/payment eligibility, real-device and region checks, no double charge, insufficient-balance and failure recovery, operational rollback.

Preview guard blocks every API/admin/dashboard route on workers.dev or STEA_PREVIEW=1. A staging version uses the guard for every public request and a noindex header. Existing production custom-domain behavior must remain unchanged.
