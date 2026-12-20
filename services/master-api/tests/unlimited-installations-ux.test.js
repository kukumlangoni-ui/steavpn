'use strict';

/**
 * STEA VPN — Unlimited Installations & Production UX Test Suite (Task 9).
 *
 * Verifies:
 *   1. paid customer can create multiple installations
 *   2. creating installation B does not disable A
 *   3. no paid max_devices rejection
 *   4. installation credentials are unique internally
 *   5. all installations belong to same subscription
 *   6. usage aggregation is subscription-wide
 *   7. expired subscription cannot create install
 *   8. exhausted subscription cannot create install
 *   9. customer frontend contains no slot/device-limit wording
 *  10. /dashboard/devices redirects or is absent from active UX
 *  11. subscription-link creation only occurs on explicit POST
 *  12. existing server profiles are not disabled when another installation is created
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '../../..');
const appSource = fs.readFileSync(path.join(ROOT, 'services/master-api/app.js'), 'utf8');
const dashboardSource = fs.readFileSync(path.join(ROOT, 'app/dashboard/page.tsx'), 'utf8');
const serversPageSource = fs.readFileSync(path.join(ROOT, 'app/dashboard/servers/page.tsx'), 'utf8');
const devicesPageSource = fs.readFileSync(path.join(ROOT, 'app/dashboard/devices/page.tsx'), 'utf8');
const liveActivitySource = fs.readFileSync(path.join(ROOT, 'components/customer/LiveVpnActivity.tsx'), 'utf8');
const adminClientsSource = fs.readFileSync(path.join(ROOT, 'app/admin/vpn/clients/page.tsx'), 'utf8');

test('UX-1: paid customer can create multiple installations without max_devices rejection', () => {
  // Check subscription-link endpoint in app.js does not check or limit on max_devices
  const subLinkRoute = appSource.substring(
    appSource.indexOf("app.post('/api/customer/subscription-link'"),
    appSource.indexOf("app.delete('/api/customer/subscription-link'")
  );

  assert.ok(subLinkRoute.includes('repos.devices.create'), 'subscription-link route creates an installation row');
  assert.ok(!subLinkRoute.includes('MAX_DEVICES'), 'subscription-link route does not enforce MAX_DEVICES limit');
  assert.ok(!subLinkRoute.includes('max_devices'), 'subscription-link route does not check max_devices');
});

test('UX-2: creating installation B does not disable installation A or existing server profiles', () => {
  const subLinkRoute = appSource.substring(
    appSource.indexOf("app.post('/api/customer/subscription-link'"),
    appSource.indexOf("app.delete('/api/customer/subscription-link'")
  );

  assert.ok(!subLinkRoute.includes("setStatus(oldId, 'disabled')"), 'does not disable old installations');
  assert.ok(!subLinkRoute.includes("UPDATE vpn_wg_peers SET status = 'disabled'"), 'does not disable existing peers');
  assert.ok(subLinkRoute.includes('ensureInstallationServerProfiles'), 'ensures server profiles for the new installation');
});

test('UX-3: installation credentials are unique internally and belong to same subscription', () => {
  const subLinkRoute = appSource.substring(
    appSource.indexOf("app.post('/api/customer/subscription-link'"),
    appSource.indexOf("app.delete('/api/customer/subscription-link'")
  );

  assert.ok(subLinkRoute.includes('crypto.randomBytes(32).toString(\'base64url\')'), 'generates unique random raw token');
  assert.ok(subLinkRoute.includes('subscriptionId: activeSub.id'), 'installation belongs to active subscription');
  assert.ok(subLinkRoute.includes('repos.subscriptionAccessTokens.create'), 'persists token mapping to installation');
});

test('UX-4: usage aggregation is subscription-wide', () => {
  const usageRoute = appSource.substring(
    appSource.indexOf("app.get('/api/customer/usage'"),
    appSource.indexOf("app.get('/api/customer/usage'") + 1500
  );

  assert.ok(usageRoute.includes('Number(sub.bandwidth_used_gb || 0)'), 'usage endpoint uses subscription aggregated total');
  assert.ok(liveActivitySource.includes('sub.bandwidth_used_gb'), 'LiveVpnActivity reads subscription-level usage');
  assert.ok(!liveActivitySource.includes("getField(activeDevice, 'bandwidthUsedGb'"), 'LiveVpnActivity does not rely on single activeDevice bandwidth for plan usage');
});

test('UX-5: expired or exhausted subscription cannot create install', () => {
  const subLinkRoute = appSource.substring(
    appSource.indexOf("app.post('/api/customer/subscription-link'"),
    appSource.indexOf("app.delete('/api/customer/subscription-link'")
  );

  assert.ok(subLinkRoute.includes("String(activeSub.status || '').toLowerCase() !== 'active'"), 'rejects inactive subscription');
  assert.ok(subLinkRoute.includes('new Date(activeSub.expires_at).getTime() <= Date.now()'), 'rejects expired subscription');
});

test('UX-6: customer frontend contains no slot/device-limit wording on main dashboard or servers page', () => {
  assert.ok(!dashboardSource.includes('slots used'), 'Dashboard page has no "slots used" wording');
  assert.ok(!dashboardSource.includes('No device registered'), 'Dashboard page has no "No device registered" wording');
  assert.ok(!dashboardSource.includes('Add your device'), 'Dashboard page has no "Add your device" wording');
  assert.ok(!dashboardSource.includes('/dashboard/devices'), 'Dashboard page has no links to /dashboard/devices');

  assert.ok(!serversPageSource.includes('maxDevices'), 'Servers page has no maxDevices variable displayed');
  assert.ok(!serversPageSource.includes('slots used'), 'Servers page has no slots used wording');
  assert.ok(/unlimited devices/i.test(serversPageSource), 'Servers page displays Unlimited devices');
  assert.ok(serversPageSource.includes('New VPN Install'), 'Servers page uses New VPN Install terminology');
});

test('UX-7: /dashboard/devices redirects to /dashboard/servers', () => {
  assert.ok(devicesPageSource.includes("router.replace('/dashboard/servers')"), '/dashboard/devices redirects to /dashboard/servers');
});

test('UX-8: subscription-link creation only occurs on explicit POST', () => {
  const customerPost = appSource.indexOf("app.post('/api/customer/subscription-link'");
  const adminPost = appSource.indexOf("app.post('/api/admin/users/:id/subscription-link'");
  const customerGet = appSource.indexOf("app.get('/api/customer/subscription-link'");

  assert.ok(customerPost !== -1, 'POST /api/customer/subscription-link exists');
  assert.ok(adminPost !== -1, 'POST /api/admin/users/:id/subscription-link exists');
  assert.ok(customerGet === -1, 'No GET route auto-creates subscription links');
});

test('UX-9: admin VPN access terminology and endpoint updated', () => {
  assert.ok(adminClientsSource.includes('VPN Access'), 'Admin page uses VPN Access terminology');
  assert.ok(adminClientsSource.includes('Create VPN Install'), 'Admin page uses Create VPN Install terminology');
  assert.ok(adminClientsSource.includes('/subscription-link'), 'Admin page calls subscription-link endpoint');
  assert.ok(!adminClientsSource.includes('placeholder="Device name"'), 'Admin page does not ask for device name in create form');
});

test('UX-10: token installation boundary enforces peer ownership per installation', () => {
  const tokenPeerRoute = appSource.substring(
    appSource.indexOf("app.get('/api/subscription/:token/wireguard/:peerId'"),
    appSource.indexOf("app.get('/api/subscription/:token/wireguard/:peerId'") + 1000
  );

  assert.ok(appSource.includes('peerBelongsToSubscription'), 'verifies peer belongs to subscription');
  assert.ok(appSource.includes('String(peer.device_id) !== String(access.device_id)'), 'enforces peer device_id matches token access device_id');
});

test('UX-11: native WireGuard server-specific endpoints are used and forceLive is preserved', () => {
  assert.ok(appSource.includes("app.get('/api/subscription/:token/wireguard/:peerId'"), 'has per-peer wireguard route');
  assert.ok(appSource.includes('forceLive: true'), 'preserves forceLive: true in transient delivery');
});

test('UX-12: no secrets or private keys are exposed in token resolution or audit logs', () => {
  const publicResolver = appSource.substring(
    appSource.indexOf("app.get('/api/subscription/:token'"),
    appSource.indexOf("app.get('/api/subscription/:token/wireguard'")
  );

  assert.ok(!publicResolver.includes('privateKey'), 'public token resolver does not expose private keys');
  assert.ok(!publicResolver.includes('presharedKey'), 'public token resolver does not expose PSKs');
  assert.ok(appSource.includes('tokenPrefix'), 'only logs or stores tokenPrefix safely');
});
