# STEA VPN Admin UX Audit

## Canonical route map

- `/admin/dashboard` — business overview
- `/admin/users` — customer list
- `/admin/users/new` — create customer
- `/admin/user?id=<id>` — Customer 360
- `/admin/access?userId=<id>` — VPN credential delivery
- `/admin/orders` — Orders & Payments list
- `/admin/order?id=<id>` — order detail
- `/admin/vpn/clients` — VPN technical operations
- `/admin/servers` — server operations
- `/admin/plans` — plans
- `/admin/referrals` — agents & commissions
- `/admin/data-cleanup` — cleanup
- `/admin/vpn/settings` — VPN controls
- `/admin/payment-settings` — payment settings
- `/admin/settings` — general settings
- `/admin/settings/security` — security

## Action rules

### Customers
- Open → Customer 360
- VPN Access → Access Center
- More → destructive/secondary actions only

### VPN Clients
- Technical quick actions only
- Customer management belongs in Customer 360
- Credential delivery belongs in Access Center

### Orders
- One canonical order-detail action

## Fixes
- Removed duplicate `Open details` action where present.
- Standardized customer detail route to `/admin/user?id=<id>`.
- Standardized VPN credential route to `/admin/access?userId=<id>`.
- Added defensive missing-customer states.
- Removed detail-only routes from sidebar where present.

## Intentional overlaps
Customer 360 can show VPN summary, but VPN Access remains the dedicated credential-delivery screen.
VPN Clients remains technical operations, not full customer management.
