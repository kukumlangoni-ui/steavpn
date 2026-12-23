# Clash Plus iPhone/iPad client
December 23, 2026. Founder requested replacing Clash Lite with Clash Plus in STEA VPN.
- Official App Store listing: https://apps.apple.com/app/clash-plus-smart-proxy-tool/id6774378761 (Vextralis LLC).
- Official client site: https://clashplus.io/en/ (iOS/iPadOS 16 or later; subscription URL import).
- Icon from Apple's listing artwork, resized locally to WebP. New asset path avoids stale cached Clash Lite icons.
- Updated pricing examples, guided plan recommendation, guide hub and iOS guide, English/Chinese copy and SEO metadata. No change to Android/desktop recommendations, prices, payment, infrastructure, or customer records.
- The actual native iOS connection and specific provider configuration are not verified here; guide avoids claiming a connection before the user's check.

## Release verification
- PR #19 merged at `124e4b1ec2e2242850e40b34b0384c82e6c5689c`; Worker version `98ef8edc-6934-443c-98ff-de953887d1fc` deployed 100%. Hosted pricing cards and iOS guide verified name, official icon, and App Store link.
- PR #20 merged at `ad1676e25a22a948ceb7f00f0b9c2dd534cd87b2`; Worker version `3fa3588a-75b2-4787-8bb4-817b9e635932` deployed 100%. Rollback: `98ef8edc-6934-443c-98ff-de953887d1fc`.
- Transparent SVG presentation on pricing cards clips the source art to the cat silhouette with a readable teal outline; full app icon remains on setup guide for authentic recognition. 61 tests, typecheck, targeted lint, and 3 browser journeys passed; noindex preview and production browser confirmed 12 rendered transparent icons, refreshed older cached app successfully. No changes to DB, prices, payment configuration or customer data.
