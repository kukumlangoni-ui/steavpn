'use client';

import { useEffect, useRef } from 'react';
import { getFirebaseApp, getFirebaseAnalytics, logEventSafe } from '@/lib/firebase';

/**
 * Mounted once from RootLayout to initialize the client-side Firebase SDK
 * and (when available / browser allows) start Google Analytics for Firebase.
 * No-ops on the server.
 */
export default function FirebaseInit() {
  const didInit = useRef(false);

  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;

    const app = getFirebaseApp();
    if (!app) return;

    // Attempt analytics init. If browser doesn't support it (or DNT is on), we bail out silently.
    getFirebaseAnalytics()
      .then(async (analytics) => {
        if (!analytics) return;
        try {
          // log a single page_view-style init event (GA4 auto page_view is usually automatic)
          await logEventSafe('app_init', {
            location: typeof location !== 'undefined' ? location.pathname : undefined,
          });
        } catch {
          /* noop */
        }
      })
      .catch(() => {
        /* analytics is best-effort */
      });
  }, []);

  return null;
}
