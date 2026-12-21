# Manual supplier routing (candidate)
 
Base: sync/steavpn-local-updates at c680fc59. The older main branch is unrelated and must not be replaced or force-pushed. This is a separate candidate branch, not deployed.

## Admin workflow
1. Suppliers shows the research snapshot, current review status, published terms, platform support, delivery method and official website. Filter by platform and status.
2. Confirm the provider authorizes resale in each intended market; obtain an individual, tested customer account or subscription. Never share retail accounts or free trial credentials commercially without supplier permission. No supplier purchase, API call, trial issuance or payment occurs from this panel.
3. Select supplier and link or app delivery in Customers / Orders. For an app login, deliver the unique credentials to the customer through a secure separate channel; confirm that action and actual expiry before marking active/delivered. No upstream password, PIN or API key is stored by this feature.
4. App customers see a separate app-access instruction and an official download link where known; subscription-link customers keep the existing access flow. The app-based handoff is manual, not automated provisioning.

Enova: verify pay-after-sale and precise wholesale pricing, simultaneous device limit, unlimited traffic, API, region authorization and free premium tests. Climax: Android-only confirmed, free test inventory does not prove paid resale rights or quality. WorldVPN stays on hold until affordable; no automated WorldVPN API calls yet.

## Release gate
- New migration 0005 adds nullable supplier_id and default link access_method to existing orders/customers. Production D1 has historical tables not fully captured in 0001. Backup production and confirm actual schema first; apply only in a truly isolated staging D1 before assessing migration to production.
- No live D1, Worker, payment integration, customer account or unrelated application changes. Do not use package scripts `deploy` / `deploy:ci` (legacy Firebase). Do not use production bindings for previews. Preserve previous worker deployment and rollback: an additive migration allows prior code to continue using the old columns; never remove these columns to roll back code.
- Targeted test: `node --test tests/manual-supplier-routing.test.cjs` with Node 24+ and locked repo dependencies; SQLite fixture only, tests actual admin handler via bundled source. Existing legacy suite has eight known failures on this snapshot, existing lint has eleven warnings. Verify hosted admin flow using synthetic records in isolated D1; verify each supplier independently before any customer access.

Browser smoke harness: `node tests/manual-supplier-browser.cjs` after installing/accessing Playwright and a Chromium browser (outside production dependencies). Uses only localhost synthetic API data. Current environment lacked a usable Chromium binary; the browser download returned 403. Hosted/browser verification remains a release gate. Do not describe the candidate as deployed or ready for real customer fulfillment.
