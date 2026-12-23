# Live pricing controls

Admin → Plans displays the eight verified manual setup-link plans; inquiry-only and future offers cannot be enabled for sale by this editor. Each card has a CNY price, revision, and ordering mode:

- Contact first: no gateway session may be created. The customer opens the official support page with the selected plan prefilled, confirms availability, and arranges direct payment using the merchant's supported channels. No payment is represented as received merely by contacting support. Record the verified manual payment using the existing Orders workflow.
- Card checkout: Stripe creates a one-time checkout at the authoritative CNY price, with no automatic renewal.
- Card or contact: both options are offered.
- Paused: not shown as a buyable plan; the backend also rejects checkout.

Original unchanged plans retain their existing checkout and card path, with an additional manual contact choice. Editing a plan retires its legacy fixed-price checkout (we do not create or change Dodo VPN products). New card checkout has an application minimum ¥5 to avoid very small charges; actual processor eligibility and fees vary. WeChat/Alipay gateway integrations remain unavailable; contact is not an automated wallet gateway and no claim of fee-free payment is made. Displayed FX estimates remain estimates and Stripe collects CNY.

A stale browser must reload and reconfirm the price; Stripe checkout saves an immutable amount, currency and plan reference. Payment webhooks reconcile that snapshot even if the admin later changes the price or pauses the plan. Existing orders and payments are not rewritten. Concurrent admin edits are versioned and stale revisions rejected. Checkout and admin writes fail closed if the plan table cannot be read.

Release: apply only additive migration `0008_plan_controls.sql` after recording the production rollback and backing up schema. No rows are inserted by migration; all previous prices remain unchanged. Confirm all eight defaults and Stripe live state immediately after release. If reverting after edits, pause new checkout first and preserve the table and payment sessions; do not restore an old checkout that bypasses edits. No production pricing tests using fabricated purchases.
