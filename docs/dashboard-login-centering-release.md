# Dashboard login alignment — Dec 23, 2026

PR #26 reviewed head `9f7b94bc5f798d475e914124ee761a5b685ac5ed`, merge `9c4ba719c1b029d587b8b39851c74a11c5bcbd8d`, no file diff between head and merge. Production Worker `5c183b2b-d9cc-4653-a0fe-215e9c35b231` at 100%, rollback `ff256e4e-d0d5-4318-8bf5-ffcc43326308`.

Dashboard login was a direct child section, causing portal-specific CSS to remove its flex centering. Wrapped the login component without changing its shared authentication flow. Browser regression tested 1440 and 390 px, light and dark, no horizontal overflow. Full isolated customer claim/stock/password journey passed, typecheck, targeted lint and production build passed. Hosted live browser measured left and right card margins of 452.5px at a 1353px viewport (zero alignment error). No production database modifications. All prior authentication, Stripe, guide R2 and encrypted Climax bindings verified.

Inventory-watch correction: `wrangler deployments list` can be oldest-first, never assume first is current. Use `wrangler deployments status` for the active deployment; verified previous version was `ff256e4e...` rather than the oldest historical release. Both inventory and media bindings were present; no restoration required.
