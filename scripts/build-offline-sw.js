#!/usr/bin/env node

'use strict';

const fs =
  require('node:fs');

const path =
  require('node:path');

const crypto =
  require('node:crypto');

const ROOT =
  path.resolve(__dirname, '..');

const OUT =
  path.join(ROOT, 'out');

if (!fs.existsSync(OUT)) {
  console.error(
    '[offline] out/ does not exist.'
  );

  process.exit(1);
}

/*
 * Files larger than this are not automatically
 * precached unless explicitly marked critical.
 *
 * This prevents one accidental giant asset from
 * consuming all mobile browser storage.
 */
const MAX_AUTO_BYTES =
  900 * 1024;

/*
 * Heavy decorative images are excluded from the install-time
 * precache (they are still cached on demand at runtime). In
 * bandwidth-constrained networks an eager ~20MB background
 * download is worse than losing offline access to a few
 * marketing images.
 */
const CRITICAL_LARGE_ASSETS =
  new Set([
    '/icon-192.png',
    '/icon-512.png',
    '/maskable-icon-512.png',
  ]);

const SKIP_EXTENSIONS =
  new Set([
    '.map',
  ]);

/*
 * Routes that depend on live authentication, account data,
 * payment state or private customer data.  These are NEVER
 * served from offline cache and are NEVER precached as HTML.
 *
 * IMPORTANT: Keep the SW copy below in sync.  Tests also
 * validate these strings are present.
 */
const LIVE_ROUTE_PREFIXES = [
  '/dashboard',
  '/admin',
  '/checkout',
  '/login',
  '/change-password',
  '/register',
  '/trial',
];

/*
 * Firebase Hosting owns the '/__/' reserved namespace:
 * authentication handlers, SDK loader, hosted config files,
 * identity platform callbacks etc.  The service worker MUST
 * NOT intercept these requests in any way, and they must
 * NEVER be placed in PRECACHE.
 *
 * Safe prefix check: the namespace is exactly '/__/'.  This
 * deliberately does NOT match look-alikes such as
 * `/_next/static/...` or `/____reserved/...`.
 */
const isFirebaseReservedRoute =
  (rawPathname) => {
    if (!rawPathname) return false;

    const pathname =
      String(rawPathname);

    if (
      pathname === '/__' ||
      pathname.startsWith('/__/')
    ) {
      return true;
    }

    return false;
  };

/**
 * Returns true when `pathname` is an authenticated / live
 * application route.  Used both (a) at build-time to prune
 * PRECACHE and (b) inside the generated SW at fetch time.
 *
 * This predicate must match EXACT prefixes only; e.g.
 * `/dashboarding` must NOT return true just because
 * `/dashboard` does.
 */
const isLiveApplicationRoute =
  (rawPathname) => {
    if (!rawPathname) return false;

    let pathname =
      String(rawPathname);

    /*
     * Strip HTML extensions and trailing slashes so the
     * same rule works for `/dashboard`, `/dashboard/`,
     * `/dashboard/index.html` and `/dashboard.html`.
     */
    if (
      pathname.endsWith('/index.html')
    ) {
      pathname =
        pathname.slice(
          0,
          -'/index.html'.length
        ) || '/';
    } else if (
      pathname.endsWith('.html')
    ) {
      pathname =
        pathname.slice(0, -5);
    }

    if (
      pathname.length > 1 &&
      pathname.endsWith('/')
    ) {
      pathname =
        pathname.slice(0, -1);
    }

    for (
      const prefix
      of LIVE_ROUTE_PREFIXES
    ) {
      if (pathname === prefix) {
        return true;
      }

      if (
        pathname.startsWith(
          prefix + '/'
        )
      ) {
        return true;
      }
    }

    return false;
  };

/**
 * Build-time filter: true = include in precache manifest.
 *
 * Excludes:
 *   - the generated sw.js itself
 *   - any live-application HTML document (clean or raw forms)
 *   - extensionless live routes (e.g. `/dashboard` alias)
 *   - Next static-export `.txt` metadata under live routes
 */
const shouldPrecacheEntry =
  (url) => {
    if (!url) return false;
    if (url === '/sw.js') return false;

    /*
     * Firebase Hosting's reserved namespace ('/__/*') must
     * never be precached.  These files are generated server-
     * side by Firebase and must be fetched fresh.
     */
    if (
      isFirebaseReservedRoute(url)
    ) {
      return false;
    }

    /*
     * First, strip the raw "document/metadata extensions" so the
     * live-route predicate sees `/dashboard` regardless of whether
     * the on-disk file is dashboard.html, /dashboard/index.html,
     * or Next's static metadata file /dashboard/index.txt.
     *
     * We do this here only to decide whether to include the file
     * in the offline manifest — the raw url is still used for
     * actual cache keys later.
     */
    let probe =
      String(url);

    if (
      probe.endsWith('/index.html')
    ) {
      probe =
        probe.slice(
          0,
          -'/index.html'.length
        ) || '/';
    } else if (
      probe.endsWith('/index.txt')
    ) {
      probe =
        probe.slice(
          0,
          -'/index.txt'.length
        ) || '/';
    } else if (
      probe.endsWith('.html')
    ) {
      probe =
        probe.slice(0, -5);
    } else if (
      probe.endsWith('.txt')
    ) {
      probe =
        probe.slice(0, -4);
    }

    if (
      isLiveApplicationRoute(probe)
    ) {
      return false;
    }

    return true;
  };

function walk(directory) {
  const result = [];

  for (
    const entry
    of fs.readdirSync(
      directory,
      { withFileTypes: true }
    )
  ) {
    const absolute =
      path.join(
        directory,
        entry.name
      );

    if (entry.isDirectory()) {
      result.push(
        ...walk(absolute)
      );

      continue;
    }

    result.push(absolute);
  }

  return result;
}

const files =
  walk(OUT);

const urls = [];

let totalBytes = 0;

for (const absolute of files) {
  const relative =
    path.relative(
      OUT,
      absolute
    );

  if (
    relative === 'sw.js'
  ) {
    continue;
  }

  const extension =
    path.extname(relative);

  if (
    SKIP_EXTENSIONS.has(extension)
  ) {
    continue;
  }

  const url =
    '/' +
    relative
      .split(path.sep)
      .join('/');

  const stat =
    fs.statSync(absolute);

  if (
    stat.size > MAX_AUTO_BYTES &&
    !CRITICAL_LARGE_ASSETS.has(url)
  ) {
    console.log(
      `[offline] skip large asset ${url} (${Math.round(stat.size / 1024 / 1024)}MB)`
    );

    continue;
  }

  /*
   * Private / live-application documents are NOT part of
   * the offline precache even as raw files.  They also
   * should not contribute to totalBytes.
   */
  if (
    !shouldPrecacheEntry(url)
  ) {
    continue;
  }

  urls.push(url);
  totalBytes += stat.size;
}

/*
 * Add clean route aliases.
 *
 * This lets /guide work even if Next exported:
 *   guide.html
 * or
 *   guide/index.html
 *
 * Private / live-application aliases are never added.
 */
for (const url of [...urls]) {
  if (
    url.endsWith('/index.html')
  ) {
    const clean =
      url.slice(
        0,
        -'/index.html'.length
      ) || '/';

    if (
      shouldPrecacheEntry(clean)
    ) {
      urls.push(clean);
    }
  }

  if (
    url.endsWith('.html') &&
    !url.endsWith('/index.html')
  ) {
    const clean =
      url.slice(0, -5);

    if (
      shouldPrecacheEntry(
        clean || '/'
      )
    ) {
      urls.push(
        clean || '/'
      );
    }
  }
}

const unique =
  [...new Set(urls)]
    .sort();

const version =
  crypto
    .createHash('sha256')
    .update(
      unique.join('\n')
    )
    .digest('hex')
    .slice(0, 12);

const cacheName =
  `stea-vpn-offline-${version}`;

const sw = `
/*
 * STEA VPN OFFLINE ENGINE
 * Generated automatically at build time.
 *
 * Cache version:
 * ${cacheName}
 */

const CACHE_NAME =
  ${JSON.stringify(cacheName)};

const PRECACHE =
  ${JSON.stringify(unique, null, 2)};

const OFFLINE_PAGE =
  '/offline.html';

/*
 * ---------------------------------------------------------------------------
 * LIVE APPLICATION ROUTES
 *
 * These pages depend on authentication, account data, payment state
 * or private customer information.  They MUST be served NETWORK ONLY.
 * The service worker is NOT allowed to return cached HTML for them,
 * even when offline, because a stale dashboard/login/checkout shell
 * can reference an old build's JavaScript chunks and cause an
 * infinite skeleton↔404 remount loop.
 * ---------------------------------------------------------------------------
 */

const LIVE_ROUTE_PREFIXES =
  ${JSON.stringify(LIVE_ROUTE_PREFIXES)};

/*
 * Firebase Hosting reserved namespace.  Paths under the
 * '/__/' prefix (auth handler, auth iframe, firebase/init
 * payloads, SDK loader files) are served directly by
 * Firebase Hosting itself, not our static export.  The
 * service worker must never intercept them.
 */
function isFirebaseReservedRoute(rawPathname) {
  if (!rawPathname) return false;
  const pathname = String(rawPathname);
  const RESERVED = '/__/';
  if (pathname === '/__' || pathname.indexOf(RESERVED) === 0) {
    return true;
  }
  return false;
}

function isLiveApplicationRoute(rawPathname) {
  if (!rawPathname) return false;

  let pathname = String(rawPathname);

  if (pathname.endsWith('/index.html')) {
    pathname =
      pathname.slice(
        0,
        -'/index.html'.length
      ) || '/';
  } else if (pathname.endsWith('.html')) {
    pathname =
      pathname.slice(0, -5);
  }

  if (
    pathname.length > 1 &&
    pathname.endsWith('/')
  ) {
    pathname =
      pathname.slice(0, -1);
  }

  for (
    let i = 0;
    i < LIVE_ROUTE_PREFIXES.length;
    i += 1
  ) {
    const prefix =
      LIVE_ROUTE_PREFIXES[i];

    if (pathname === prefix) {
      return true;
    }

    if (
      pathname.startsWith(
        prefix + '/'
      )
    ) {
      return true;
    }
  }

  return false;
}

function sameOrigin(url) {
  return (
    url.origin === self.location.origin
  );
}

async function liveNavigationNetworkOnly(
  request
) {
  const cache =
    await caches.open(CACHE_NAME);

  try {
    const response =
      await fetch(
        request,
        {
          cache: 'no-store',
        }
      );

    if (
      response &&
      (response.ok ||
        (response.status >= 400 &&
          response.status < 600))
    ) {
      /*
       * Pass through.  We NEVER cache.put a live
       * application navigation response.
       */
      return response;
    }

    return response;
  } catch (err) {
    /*
     * Real network failure only.
     *
     * We still must NOT return a stale dashboard shell.
     * Show the branded offline page, or else a clean
     * plain-text 503 offline response.
     */
    const fallback =
      await cache.match(
        OFFLINE_PAGE
      );

    if (fallback) {
      return fallback;
    }

    return new Response(
      'STEA VPN is offline.',
      {
        status: 503,
        headers: {
          'Content-Type':
            'text/plain; charset=utf-8',
          'Retry-After': '0',
        },
      }
    );
  }
}

async function safePrecache() {
  const cache =
    await caches.open(CACHE_NAME);

  let success = 0;
  let failed = 0;

  await Promise.allSettled(
    PRECACHE.map(
      async (url) => {
        try {
          const response =
            await fetch(
              url,
              {
                cache: 'reload',
              }
            );

          if (
            response &&
            response.ok
          ) {
            await cache.put(
              url,
              response.clone()
            );

            success += 1;
          } else {
            failed += 1;
          }
        } catch {
          failed += 1;
        }
      }
    )
  );

  console.log(
    '[STEA offline]',
    'precache complete',
    {
      success,
      failed,
    }
  );
}

self.addEventListener(
  'install',
  (event) => {
    event.waitUntil(
      safePrecache()
        .then(() =>
          self.skipWaiting()
        )
    );
  }
);

self.addEventListener(
  'activate',
  (event) => {
    event.waitUntil(
      Promise.all([
        caches
          .keys()
          .then(
            (keys) =>
              Promise.all(
                keys.map(
                  (key) => {
                    if (
                      key.startsWith(
                        'stea-vpn-offline-'
                      ) &&
                      key !== CACHE_NAME
                    ) {
                      return caches.delete(
                        key
                      );
                    }

                    return undefined;
                  }
                )
              )
          ),

        self.clients.claim(),
      ])
    );
  }
);

async function navigationFallback(
  request
) {
  const cache =
    await caches.open(CACHE_NAME);

  const url =
    new URL(request.url);

  const pathname =
    url.pathname.replace(
      /\\/$/,
      ''
    ) || '/';

  /*
   * Cache-first for public static content.
   *
   * Immediately return saved content,
   * then update it in the background when
   * network is available.
   */
  const candidates = [
    request,
    pathname,
    pathname + '.html',
    pathname + '/index.html',
  ];

  for (
    const candidate
    of candidates
  ) {
    const cached =
      await cache.match(candidate);

    if (cached) {
      /*
       * Refresh silently.
       */
      fetch(request)
        .then(
          (response) => {
            if (
              response &&
              response.ok
            ) {
              cache.put(
                request,
                response.clone()
              );
            }
          }
        )
        .catch(
          () => undefined
        );

      return cached;
    }
  }

  /*
   * If not cached yet, attempt network
   * with a short timeout.
   */
  try {
    const controller =
      new AbortController();

    const timeout =
      setTimeout(
        () =>
          controller.abort(),
        3500
      );

    const response =
      await fetch(
        request,
        {
          signal:
            controller.signal,
        }
      );

    clearTimeout(timeout);

    if (
      response &&
      response.ok
    ) {
      await cache.put(
        request,
        response.clone()
      );

      return response;
    }
  } catch {
    // Continue to branded fallback.
  }

  return (
    (await cache.match(
      OFFLINE_PAGE
    )) ||
    new Response(
      'STEA VPN is offline.',
      {
        status: 503,
        headers: {
          'Content-Type':
            'text/plain; charset=utf-8',
        },
      }
    )
  );
}

async function assetResponse(
  request
) {
  const cache =
    await caches.open(CACHE_NAME);

  const cached =
    await cache.match(request);

  if (cached) {
    return cached;
  }

  try {
    const response =
      await fetch(request);

    if (
      response &&
      response.ok
    ) {
      await cache.put(
        request,
        response.clone()
      );
    }

    return response;
  } catch {
    return new Response(
      '',
      {
        status: 504,
      }
    );
  }
}

self.addEventListener(
  'fetch',
  (event) => {
    const request =
      event.request;

    if (
      request.method !== 'GET'
    ) {
      return;
    }

    const url =
      new URL(request.url);

    if (
      !sameOrigin(url)
    ) {
      /*
       * Never make offline access depend
       * on Google/CDN/external services.
       */
      return;
    }

    /*
     * FIREBASE HOSTING RESERVED NAMESPACE.
     *
     * Paths under the '/__/' prefix (auth handler,
     * auth iframe, firebase/init.json, SDK loader
     * files, etc.) are served directly by Firebase
     * Hosting and must bypass every offline path:
     *   - no navigation fallback
     *   - no cache lookup
     *   - no assetResponse
     *   - no cache.put
     *
     * This check runs BEFORE any other fetch
     * branch so PWA code never shadows a
     * Firebase-owned URL.
     */
    if (
      isFirebaseReservedRoute(
        url.pathname
      )
    ) {
      return;
    }

    /*
     * API responses contain live/private data.
     * Never serve stale cached API responses.
     */
    if (
      url.pathname.startsWith('/api/')
    ) {
      return;
    }

    if (
      request.mode === 'navigate'
    ) {
      if (
        isLiveApplicationRoute(
          url.pathname
        )
      ) {
        /*
         * Dashboard / admin / checkout / login /
         * register / trial pages: NETWORK ONLY.
         *
         * The service worker MUST NOT return a
         * stale cached document here.  Old shells
         * reference old chunk hashes, which would
         * make Next import missing bundles and
         * flash skeleton ↔ 404 forever.
         */
        event.respondWith(
          liveNavigationNetworkOnly(
            request
          )
        );

        return;
      }

      /*
       * Public navigation (/about, /guide/*, …)
       * keeps the existing offline fallback so
       * marketing and docs remain readable when
       * the network is unavailable.
       */
      event.respondWith(
        navigationFallback(request)
      );

      return;
    }

    event.respondWith(
      assetResponse(request)
    );
  }
);
`;

fs.writeFileSync(
  path.join(
    OUT,
    'sw.js'
  ),
  sw
);

console.log('');
console.log(
  '========================================'
);
console.log(
  '⚡ STEA OFFLINE PRECACHE GENERATED'
);
console.log(
  '========================================'
);
console.log(
  `Cache: ${cacheName}`
);
console.log(
  `Files/routes: ${unique.length}`
);
console.log(
  `Approx size: ${(totalBytes / 1024 / 1024).toFixed(1)} MB`
);
console.log(
  '✅ out/sw.js generated'
);
