# Guided Shop: exact terms and self-service comparison

The guided Shop still begins with the user's country, device, connection and desired period. Existing production checkout products, price values/IDs, status and payment handling are unchanged.

The results now expose four compact controls at every viewport: exact duration, data allowance (including specific GB per month / total, unlimited and one-time), maximum total price, and display currency. The existing preferences initialize these controls; reset restores the original preferences. Subsequent filter changes are remembered in the same browser session, and currency preference is saved locally. Exact 30-day plans no longer silently include 90-day or annual plans. The price filter is strict even if that means an empty result. An explicit button can change a short trip to 30 days, or show all compatible plans; the system never changes the filter silently.

Available plans, confirmation-only Android access and planned services appear in distinct blocks. Unknown allowances cannot satisfy unlimited-only or GB filters. Confirm-only and upcoming plans retain their inquiry/non-purchase actions. Existing currency conversions remain indicative (checkout is authoritative).

Design references reviewed on the official provider sites: [Throughwire](https://www.throughwire.net/) emphasizes straightforward plan comparison (its personal order page was not available through public search); [Mullvad pricing](https://mullvad.net/en/pricing) makes term and monetary amount explicit; [Airalo](https://www.airalo.com/) separates data package selection and currency choice. These informed concise controls and readable total/term presentation, not pricing, brand or service guarantees.

Tests: `node --test tests/shop-filters.test.cjs` verifies exact durations, capped/unlimited data with unit periods, previous checkout allowlist, strict price and invalid filter restoration. The actual Shop browser scenario in `tests/plan-finder-browser.cjs` checks guided preferences, explicit term switching, inquiry/future purchase protection, synthetic checkout, price/currency filtering, persistence, EN/中文 and light/dark controls across 1440, 768 and 390 px.

## Confirmation-only data exception

For the existing Android app inquiry only, an exact 30-day Android/app-compatible offer within the selected estimated price limit can appear in a **May fit — confirm data & device limit** section even when the requested monthly data or unlimited allowance is unconfirmed. It does not satisfy the data filter and is never included in the available-to-order count. The inquiry is a separate support action, not a checkout. No supplier brand, confirmed unlimited claim, new product ID, new price, or payment path is added. iPhone, incompatible connection, other durations, price under the quote, and one-time/total data alternatives are not broadened. The inquiry appears above the empty and planned sections.
