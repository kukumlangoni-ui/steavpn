# Live pricing controls

Admin → Plans displays the eight verified manual setup-link plans; inquiry-only and future offers cannot be enabled for sale by this editor. Each card has a CNY price, revision, and ordering mode:

- Contact first: no gateway session may be created. The customer opens the official support page with the selected plan prefilled, confirms availability, and arranges direct payment using the merchant's supported channels. No payment is represented as received merely by contacting support. Record the verified manual payment using the existing Orders workflow.
- Card checkout: Stripe creates a one-time checkout at the authoritative CNY price, with no automatic renewal.
- Card or contact: both options are offered.
- Paused: not shown as a buyable plan; the backend also rejects checkout.

Original unchanged plans retain their existing checkout and card path, with an additional manual contact choice. Editing a plan retires its legacy fixed-price checkout (we do not create or change Dodo VPN products). New card checkout has an application minimum ¥5 to avoid very small charges; actual processor eligibility and fees vary. WeChat/Alipay gateway integrations remain unavailable; contact is not an automated wallet gateway and no claim of fee-free payment is made. Displayed FX estimates remain estimates and Stripe collects CNY.

A stale browser must reload and reconfirm the price; Stripe checkout saves an immutable amount, currency and plan reference. Payment webhooks reconcile that snapshot even if the admin later changes the price or pauses the plan. Existing orders and payments are not rewritten. Concurrent admin edits are versioned and stale revisions rejected. Checkout and admin writes fail closed if the plan table cannot be read.

Release: apply only additive migration `0008_plan_controls.sql` after recording the production rollback and backing up schema. No rows are inserted by migration; all previous prices remain unchanged. Confirm all eight defaults and Stripe live state immediately after release. If reverting after edits, pause new checkout first and preserve the table and payment sessions; do not restore an old checkout that bypasses edits. No production pricing tests using fabricated purchases.

## Production verification — 2026-12-23

- PR #13 merged as `3dc3a514c16a663a90d674890884f18fd00ce2bd`; remote comparison against reviewed branch showed zero changed files. Guarded hosted preview `d893f822` verified three monthly cards and disabled checkout with separate Android inquiry. Targeted lint, typecheck, 63-route production export, 58 automated tests and isolated desktop/mobile browser tests passed. Stripe browser English/Chinese passed; direct contact and changed price tests used isolated fixtures only.
- Additive migration 0008 applied following schema backup and D1 recovery bookmark `00000132-00000002-0000514a-29a174d134ff778c73d2104297fad5d0`. Zero override rows confirmed. No real prices or orders changed.
- Production version `2b6f7ce3-c96b-4697-9990-2c61a5f6b412` deployed to 100%, rollback `86c52ae1-ce37-431d-8475-4e4f4dc6321c`. Both encrypted Stripe bindings and enabled live mode preserved. Live API returned eight original prices and Stripe available; unauthenticated admin API denied (401) and admin page redirected to login (302). Browser confirmed ¥5.99 with Stripe, legacy and contact options; fresh support page prefilled the selected plan. Existing PWA caches may require one refresh after upgrade. No transaction was initiated and no production admin edits were performed.
