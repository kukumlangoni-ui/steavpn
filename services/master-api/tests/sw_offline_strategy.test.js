'use strict';

// ---------------------------------------------------------------------------
// Service-worker offline strategy unit tests.
//
// The build script (scripts/build-offline-sw.js) exposes its route
// classification + precache-filtering primitives via require() so that
// failing-build mistakes (e.g. "someone accidentally put /dashboard into
// PRECACHE") are caught before deploy.
//
// We only import the build-time predicate functions, we do not run the
// full generator here (that is covered by the build itself).
// ---------------------------------------------------------------------------

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const fs = require('node:fs');

const BUILD_SCRIPT = path.resolve(
  __dirname,
  '..',
  '..',
  '..',
  'scripts',
  'build-offline-sw.js'
);

/**
 * Run build-offline-sw.js inside a sandbox and return the exported primitives.
 *
 * We do NOT execute the generator (it would try to read `out/`, create
 * files etc.).  Instead we append a tiny shim that captures the helpers
 * only if they have been exported via `globalThis.STEA_SW_PRIMITIVES`.
 */
function loadPrimitives() {
  let src = fs.readFileSync(BUILD_SCRIPT, 'utf8');

  /*
   * The build script ends by assigning a huge template literal
   *   `const sw = \`... generated SW code ...\`; fs.writeFileSync(...)`
   * which contains placeholders like `${JSON.stringify(LIVE_ROUTE_PREFIXES)}`
   * and `${cacheName}` plus arbitrary SW code.  Evaluating that big
   * template inside the VM would try to interpolate those values before
   * the capture block runs, and can throw from template content.
   *
   * We only need the top-level predicate/filter declarations.  So we
   * stop evaluation just before the big `const sw =` template and
   * append our capture block instead.
   */
  const stopAt = src.indexOf('\nconst sw =');
  if (stopAt > 0) {
    src = src.slice(0, stopAt);
  }

  const capture =
    src +
    `
      ;(function __expose() {
        globalThis.STEA_SW_EXPORTS = {
          isLiveApplicationRoute:
            typeof isLiveApplicationRoute !== 'undefined'
              ? isLiveApplicationRoute
              : null,
          shouldPrecacheEntry:
            typeof shouldPrecacheEntry !== 'undefined'
              ? shouldPrecacheEntry
              : null,
          LIVE_ROUTE_PREFIXES:
            typeof LIVE_ROUTE_PREFIXES !== 'undefined'
              ? LIVE_ROUTE_PREFIXES
              : null,
          isFirebaseReservedRoute:
            typeof isFirebaseReservedRoute !== 'undefined'
              ? isFirebaseReservedRoute
              : null,
        };
      })();
    `;

  const context = {
    console: { ...console, log: () => {} },
    process: {
      ...process,
      exit: () => {
        throw new Error('BUILD_STOP');
      },
    },
    Buffer,
    __dirname: path.dirname(BUILD_SCRIPT),
    __filename: BUILD_SCRIPT,
    require: (id) => {
      switch (id) {
        case 'node:fs':
          return {
            existsSync: () => true,
            readdirSync: () => [],
            statSync: () => ({ size: 0 }),
            writeFileSync: () => undefined,
          };
        case 'node:path':
          return path;
        case 'node:crypto':
          return {
            createHash: () => ({
              update: () => ({
                digest: () => ({ slice: () => 'abc123' }),
              }),
            }),
          };
        default:
          return require(id);
      }
    },
  };
  context.globalThis = context;
  vm.createContext(context);

  try {
    vm.runInContext(capture, context, { filename: BUILD_SCRIPT });
  } catch (err) {
    if (err && err.message !== 'BUILD_STOP') {
      throw err;
    }
  }

  const exp = context.STEA_SW_EXPORTS || {};

  return {
    isLiveApplicationRoute: exp.isLiveApplicationRoute,
    shouldPrecacheEntry: exp.shouldPrecacheEntry,
    LIVE_ROUTE_PREFIXES: exp.LIVE_ROUTE_PREFIXES,
    isFirebaseReservedRoute: exp.isFirebaseReservedRoute,
  };
}

test('build-offline-sw.js exports isLiveApplicationRoute', async () => {
  const { isLiveApplicationRoute } = loadPrimitives();
  assert.ok(
    typeof isLiveApplicationRoute === 'function',
    'Expected isLiveApplicationRoute to be declared as a top-level const'
  );
});

test('isLiveApplicationRoute classifies all live sections correctly', () => {
  const { isLiveApplicationRoute } = loadPrimitives();
  if (!isLiveApplicationRoute) {
    assert.fail('isLiveApplicationRoute missing');
  }

  // Exact matches
  assert.equal(isLiveApplicationRoute('/dashboard'), true, '/dashboard');
  assert.equal(isLiveApplicationRoute('/admin'), true, '/admin');
  assert.equal(isLiveApplicationRoute('/checkout'), true, '/checkout');
  assert.equal(isLiveApplicationRoute('/login'), true, '/login');
  assert.equal(isLiveApplicationRoute('/register'), true, '/register');
  assert.equal(isLiveApplicationRoute('/trial'), true, '/trial');

  // Nested / sub-routes
  assert.equal(isLiveApplicationRoute('/dashboard/'), true, '/dashboard/');
  assert.equal(isLiveApplicationRoute('/dashboard/devices'), true);
  assert.equal(isLiveApplicationRoute('/dashboard/order/x'), true);
  assert.equal(isLiveApplicationRoute('/admin/'), true);
  assert.equal(isLiveApplicationRoute('/admin/users'), true);
  assert.equal(isLiveApplicationRoute('/admin/vpn/clients'), true);
  assert.equal(isLiveApplicationRoute('/admin/settings/security'), true);
  assert.equal(isLiveApplicationRoute('/checkout/'), true);
  assert.equal(isLiveApplicationRoute('/checkout/starter'), true);
  assert.equal(isLiveApplicationRoute('/checkout/pending'), true);
  assert.equal(isLiveApplicationRoute('/checkout/stripe-return'), true);
  assert.equal(isLiveApplicationRoute('/trial/expired'), true);
  assert.equal(isLiveApplicationRoute('/trial/success'), true);

  // Normalized forms (trailing slash stripped)
  assert.equal(isLiveApplicationRoute('/dashboard/index.html'), true);
  assert.equal(isLiveApplicationRoute('/checkout/200gb.html'), true);

  // NOT live
  assert.equal(isLiveApplicationRoute('/'), false);
  assert.equal(isLiveApplicationRoute('/about'), false);
  assert.equal(isLiveApplicationRoute('/download'), false);
  assert.equal(isLiveApplicationRoute('/faq'), false);
  assert.equal(isLiveApplicationRoute('/guide'), false);
  assert.equal(isLiveApplicationRoute('/pricing'), false);
  assert.equal(isLiveApplicationRoute('/servers'), false);
  assert.equal(isLiveApplicationRoute('/support'), false);
  assert.equal(isLiveApplicationRoute('/features'), false);
  assert.equal(isLiveApplicationRoute('/offline.html'), false);

  // Assets / API should fall through to other handling, but not be live
  assert.equal(isLiveApplicationRoute('/_next/static/abc.js'), false);
  assert.equal(isLiveApplicationRoute('/api/auth/me'), false);

  // Avoid false positives: /dashboarding should NOT match.
  assert.equal(isLiveApplicationRoute('/dashboarding'), false);
  assert.equal(isLiveApplicationRoute('/administrator'), false);
});

test('shouldPrecacheEntry excludes live routes AND their .html/index.html forms', () => {
  const { shouldPrecacheEntry } = loadPrimitives();
  if (!shouldPrecacheEntry) {
    assert.fail('shouldPrecacheEntry missing');
  }

  // Live routes → never precached
  assert.equal(
    shouldPrecacheEntry('/dashboard'),
    false,
    '/dashboard should NOT be precached'
  );
  assert.equal(shouldPrecacheEntry('/dashboard/index.html'), false);
  assert.equal(shouldPrecacheEntry('/dashboard.html'), false);
  assert.equal(shouldPrecacheEntry('/checkout/starter'), false);
  assert.equal(shouldPrecacheEntry('/checkout/pending'), false);
  assert.equal(shouldPrecacheEntry('/checkout/stripe-return'), false);
  assert.equal(shouldPrecacheEntry('/checkout/stripe-return/index.html'), false);
  assert.equal(shouldPrecacheEntry('/login'), false);
  assert.equal(shouldPrecacheEntry('/login/index.html'), false);
  assert.equal(shouldPrecacheEntry('/register'), false);
  assert.equal(shouldPrecacheEntry('/register/index.html'), false);
  assert.equal(shouldPrecacheEntry('/admin'), false);
  assert.equal(shouldPrecacheEntry('/admin/users/index.html'), false);
  assert.equal(shouldPrecacheEntry('/trial/expired'), false);
  assert.equal(shouldPrecacheEntry('/trial/success/index.html'), false);

  // Public routes → YES precached
  assert.equal(shouldPrecacheEntry('/'), true);
  assert.equal(shouldPrecacheEntry('/index.html'), true);
  assert.equal(shouldPrecacheEntry('/about'), true);
  assert.equal(shouldPrecacheEntry('/about/index.html'), true);
  assert.equal(shouldPrecacheEntry('/pricing'), true);
  assert.equal(shouldPrecacheEntry('/servers'), true);
  assert.equal(shouldPrecacheEntry('/offline.html'), true);

  // Hashed assets → YES precached
  assert.equal(
    shouldPrecacheEntry('/_next/static/chunks/app-dashboard-abc123.js'),
    true
  );
  assert.equal(shouldPrecacheEntry('/icon-512.png'), true);

  // sw.js itself → must NOT be in precache
  assert.equal(shouldPrecacheEntry('/sw.js'), false);
});

test('build-offline-sw.js exports isFirebaseReservedRoute', () => {
  const { isFirebaseReservedRoute } = loadPrimitives();
  assert.ok(
    typeof isFirebaseReservedRoute === 'function',
    'Expected isFirebaseReservedRoute declared as a top-level const'
  );
});

test('isFirebaseReservedRoute classifies Firebase reserved namespace', () => {
  const { isFirebaseReservedRoute } = loadPrimitives();
  if (!isFirebaseReservedRoute) {
    assert.fail('isFirebaseReservedRoute missing');
  }

  assert.equal(
    isFirebaseReservedRoute('/__/auth/handler'),
    true,
    '/__/auth/handler'
  );
  assert.equal(
    isFirebaseReservedRoute('/__/auth/iframe'),
    true,
    '/__/auth/iframe'
  );
  assert.equal(
    isFirebaseReservedRoute('/__/firebase/init.json'),
    true,
    '/__/firebase/init.json'
  );
  assert.equal(
    isFirebaseReservedRoute('/__/firebase/7.24.0/firebase-app.js'),
    true
  );
  assert.equal(
    isFirebaseReservedRoute('/__/'),
    true
  );

  // NOT reserved — normal routes must not match
  assert.equal(isFirebaseReservedRoute('/dashboard'), false);
  assert.equal(isFirebaseReservedRoute('/login'), false);
  assert.equal(isFirebaseReservedRoute('/api/auth/me'), false);
  assert.equal(isFirebaseReservedRoute('/offline.html'), false);
  // Avoid weird prefix false-positive for look-alikes like /_next/static
  assert.equal(isFirebaseReservedRoute('/_next/static/a.js'), false);
  assert.equal(isFirebaseReservedRoute('/_x/foo'), false);
  assert.equal(isFirebaseReservedRoute('/____reserved'), false);
});

test('shouldPrecacheEntry never includes Firebase reserved namespace', () => {
  const { shouldPrecacheEntry } = loadPrimitives();
  if (!shouldPrecacheEntry) {
    assert.fail('shouldPrecacheEntry missing');
  }

  assert.equal(
    shouldPrecacheEntry('/__/auth/handler'),
    false,
    '/__/auth/handler must NOT be precached'
  );
  assert.equal(
    shouldPrecacheEntry('/__/auth/iframe'),
    false,
    '/__/auth/iframe must NOT be precached'
  );
  assert.equal(
    shouldPrecacheEntry('/__/firebase/init.json'),
    false,
    '/__/firebase/init.json must NOT be precached'
  );
  assert.equal(
    shouldPrecacheEntry('/__/'),
    false
  );
});
