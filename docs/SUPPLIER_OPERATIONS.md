# Supplier operations control center

The existing authenticated **Admin → VPN suppliers** page shows read-only internal activity alongside supplier research and planning estimates.

## Current data and limitations

- `GET /api/admin/supplier-operations` uses the existing admin access gate and `Cache-Control: no-store`. Only grouped counts and monetary totals are returned. No customer identities, links, credentials, source responses, or payment IDs are returned. No D1 writes or migrations are required.
- Totals count all database rows, not just the previous 200-order/500-customer list limits. Paid means status `paid`; delivered means `delivered` or `fulfilled`; other statuses are excluded from monetary sums. Missing amounts/currencies are counted separately. Missing or unknown supplier identifiers are grouped together. Supplier name/currency/amount data is never combined across currencies. These are recorded order values, **not** verified bank or payment-processor settlements.
- Active customers means records with internal status Active; it does not verify provider-side activations. Activation/renewal event totals, expenses, debts, and actual profit are not available until verified provider or accounting records exist. The old supplier-comparison gross estimate remains a planning estimate only.
- No supplier accounts are automatically bought, activated, renewed, revoked or charged. Existing manual handoff, pricing, payment processing, and credentials remain unchanged.
- Climax and all other unimplemented integrations display Not connected. A successful balance check displays Connected · Balance only, never implies provisioning capability or a live connection for customers. Refresh uses the internal aggregate endpoint and optionally performs only the configured balance GETs below.

## Optional authorized balance check

No credentials are necessary for normal admin usage. Do not create provider accounts, buy credits, or enable an integration without authorization.

| Supplier | Exact Worker secret names | Official documented balance call |
|---|---|---|
| Artemida (directory ID `artemida`) | `ARTEMIDA_API_KEY` | [API docs](https://artemida.cc/api-docs); GET `https://artemida.cc/v1/balance`, Authorization Bearer; expects `{ok:true,data:{balance:number,currency:"RUB"}}` |
| Resell VPN / ResellPortal (ID `resellvpn`) | `RESELLPORTAL_API_KEY` and `RESELLPORTAL_API_SECRET` | [API docs](https://resellportal.com/api/); GET `https://panel.resellportal.com/wp-json/resellportal/v1/balance`, X-API-Key and X-API-Secret; expects `{success:true,balance:number,currency:"USD"}` |

Both adapters use fixed HTTPS URLs, GET only, no redirects, a 3.5-second abort timeout, and fail-closed response validation (HTTP success, JSON content type, finite numeric balance, expected currency, explicit success flag). Only a validated balance and check time are returned. Errors do not expose provider response bodies or secret keys. Negative returned balance is displayed as a balance, not automatically interpreted as debt. Partial configuration returns Not connected without issuing requests. Explicit `STEA_PREVIEW=1` disables both provider calls even if credentials are accidentally provided.

**Setup**: After verifying reseller authorization and receiving actual partner credentials, use the Cloudflare Dashboard → Workers & Pages → correct production Worker → Settings → Variables and Secrets → add the exact names as **Secret** (not a plain variable), or from the verified production checkout use `npx wrangler secret put ARTEMIDA_API_KEY` and the equivalent commands individually for ResellPortal. Ensure the selected Worker/account is the intended production environment. Never commit credentials or add them to preview/staging. Keep preview noindex and separate. Verify first with mocked tests and only then a real read-only balance check after explicit authorization. No automatic purchasing, deposits, or renewals are enabled by adding secrets. Remove the named secret to disconnect the corresponding adapter; keep the other configuration unchanged.

## Verification

- `node --test tests/supplier-operations.test.cjs`: 5 isolated SQLite/mocked-fetch tests passed, covering admin authorization/no-store, aggregate reconciliation, missing identifiers/currencies, strict endpoint/headers, missing credentials/preview, malformed payload/error handling and no writes.
- `node tests/supplier-operations-browser.cjs`: PASS desktop 1440px and mobile 390px against built static export with synthetic API responses, including refresh failure/recovery, connected/not-connected/failure states, separate currency amounts, Chinese, and no horizontal overflow or JS exceptions (no production connection or real credentials).
- Production build, TypeScript typecheck, and targeted lint passed.
