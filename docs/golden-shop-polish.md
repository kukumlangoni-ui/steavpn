# Golden shop polish — 2026-12-23

Scope: pricing/guided and all-plan catalog only. The existing brand, light and dark themes, icons, plan data, prices, filters, payment options, checkout flow, and Chinese copy are preserved. Decorative gradient border uses a non-interactive masked pseudo-element; links and enabled CTAs get hover/focus/press feedback; scroll effects are progressive enhancements, disabled with reduced motion. No third-party assets or scripts.

## Release
- PR #21 merged at `4d55b1d8aadef24e9f2907825cc13e70b832a39d` (zero diff against reviewed head `b7c9841a95d49d69536ba1e9c73fa7ff4f55ea77`).
- Guarded hosted preview `b851b2bc-847d-4764-a889-02d7b82987f6`: 19 cards rendered, gold rim with pointer-events none, no overflow, 30-day exact filter matched 3 offers; preview payments disabled.
- Production Worker `afa34e3c-34f2-4a5d-b7c9-980b84d5c65b`, 100% traffic deployed and independently browser-verified: 8 available cards, golden border, 8 enabled gradient Contact to order buttons, smooth scrolling, no overflow. Rollback: `3fa3588a-75b2-4787-8bb4-817b9e635932`.
- Typecheck, targeted lint, 64 route build and 61 automated regressions passed. 3 desktop/mobile browse journeys (including reduced motion and Chinese) plus 3 Stripe mocked browser cases passed. Legacy plan-finder-browser assertion expects an older support link lacking `match=1`; pre-existing route behavior unchanged, current browse/support journeys pass. No customer data or payment configuration changed and no live charge was made.
