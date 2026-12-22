# Supplier decision dashboard

The admin directory groups research by next action, with app/link, device, unlimited-data, cost sorting, and a single hypothetical selling-price field. It never activates or purchases access. Existing supplier IDs and allowed handoff methods are preserved.

## Private quotes

The repo and exported JavaScript are public. Negotiated pricing and correspondence must not be committed or bundled. Supply two JSON-object string bindings, SUPPLIER_RESEARCH_JSON and SUPPLIER_RESEARCH_EXTRA_JSON, through Cloudflare Worker secrets. Each object maps existing supplier IDs to the schema in lib/admin/supplier-decisions.ts. Both must exist for the authenticated GET /api/admin/supplier-research; unauthenticated requests return 401 and responses are no-store. Use the existing admin session; no database migration. When the private source is absent, the UI visibly falls back to public research. Never store supplier credentials, access links, or customer records in research.

## Verify before release

Run targeted lint, typecheck, node --experimental-strip-types --test tests/supplier-briefs.test.cjs tests/supplier-decisions.test.cjs, production build, browser smoke with desktop/mobile. Verify unauthenticated research endpoint returns 401, authenticated endpoint returns expected updated quotes, and new prices aren't present in static JS. Preserve current Worker deployment and do not merge the unrelated original main branch. No D1 writes.
