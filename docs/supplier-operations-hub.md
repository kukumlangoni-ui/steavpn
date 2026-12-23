# Supplier Operations hub
- Research stays at /admin/suppliers/ with Available and Activated tabs; only activated supplier cards link to the operational workspace.
- /admin/supplier-operations/ selects founder-active providers plus providers with recorded orders/customers or configured API connection results. Unassigned records remain separate; research-only leads are not automatically activated.
- Climax's existing stock workflow is rendered only when Climax is selected. The stock list, reservation, private credential reveal, and delivery still use the existing authenticated API and existing confirmation checks. Changing supplier unmounts the stock workflow; it does not allocate anything.
- Customers, Orders and Plans link to the shared panel with supplier, order/customer, and optional stock context. The old /admin/climax/ route redirects to the same location preserving those query parameters; old links remain usable.
- Other providers have internal record totals, known read-only balance connection status, and shortcuts to existing management screens. No new third-party integrations, purchases, balances, credentials, payment modes, migrations, or automatic renewal are introduced.
- English and Simplified Chinese and current light/dark theme remain supported.
- Release from the tested source on the existing Worker only. Retain prior Worker version and all live vars, binding identities and secret names; no D1 changes. Verify authenticated supplier selection, 30 existing stock entries and adjacent read-only routes after deploy.
