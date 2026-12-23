# Supplier decision dashboard

The admin directory groups research by next action, with app/link, device, unlimited-data, cost sorting, and a single hypothetical selling-price field. It never activates or purchases access. Existing supplier IDs and allowed handoff methods are preserved.

## Private quotes

The repo and exported JavaScript are public. Negotiated pricing and correspondence must not be committed or bundled. Supply two JSON-object string bindings, SUPPLIER_RESEARCH_JSON and SUPPLIER_RESEARCH_EXTRA_JSON, through Cloudflare Worker secrets. Each object maps existing supplier IDs to the schema in lib/admin/supplier-decisions.ts. Both must exist for the authenticated GET /api/admin/supplier-research; unauthenticated requests return 401 and responses are no-store. Use the existing admin session; no database migration. When the private source is absent, the UI visibly falls back to public research. Never store supplier credentials, access links, or customer records in research.

## Verify before release

Run targeted lint, typecheck, node --experimental-strip-types --test tests/supplier-briefs.test.cjs tests/supplier-decisions.test.cjs, production build, browser smoke with desktop/mobile. Verify unauthenticated research endpoint returns 401, authenticated endpoint returns expected updated quotes, and new prices aren't present in static JS. Preserve current Worker deployment and do not merge the unrelated original main branch. No D1 writes.

## 23 December 2026 public research refresh

- VPNPROUS: individual app login or 30-day voucher; advertised 50-credit pack US$15, non-expiring credits. Single US$1 retail voucher does not establish retail resale permission. Android store listing verified, service not tested.
- Trust VPN: activation keys redeem into individual subscription links, published two-device unlimited-data tariffs in indicative RUB, USD wallet minimum unknown.
- RoyalPing: independent subscription links from a prepaid shared data pool; metered, not unlimited.
- Orris VPN: planned wholesale and reseller API, no live commercial access verified.
- GamersVPN: individual app credentials, Android/Windows and OpenVPN configuration guides, two evaluation credits advertised; large pack and current price need confirmation.
- Updated existing entries for ProtectedVPN, EnovaVPN, Artemida, Lumeraya without duplicating IDs or changing their existing routing methods. Conditional ten-code Lumeraya pricing remains a research reference, not a quote.

New providers are research-only (`methods: []`), never selectable for customer fulfillment, and do not modify retail plans, order processing, purchase gateways, private replies or production records. Native currency prices and dated CNY conversions are kept separate from actual provider charges. No account has been purchased or tested under this update.

## Directory and operations separation

The Suppliers page now starts with two categories: Available suppliers (not activated; research/quotes/test candidates) and Activated suppliers (the explicitly confirmed manual supplier workflows). Current manual link workflows are the Sanmao Airport reference and VPN07, while Climax is the manual Android account workflow. Do not confuse SonnetVPN with the airport provider; SonnetVPN remains research-only. A reply, trial, advertised API, or available account stock is not proof of automated provisioning or paid delivery. Switching categories resets browsing filters; no checkout or assignment privileges change.

Climax stock inventory and manual assignment remain at `/admin/climax/`, already accessible from admin navigation and customer operations. Read-only supplier balances/business records move to the separate protected `/admin/supplier-operations/` screen. Supplier research requests no stock data or supplier balance calls. Admin-only screens remain noindex; no credential/API/purchase or D1 changes are involved.
