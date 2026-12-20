'use client';

import { useEffect } from 'react';

export default function OfflineRegistrar() {
  useEffect(() => {
    /*
     * Do NOT register the service worker during npm run dev.
     * Development service workers create stale-cache problems.
     */
    if (
      process.env.NODE_ENV !== 'production'
    ) {
      return;
    }

    if (
      !('serviceWorker' in navigator)
    ) {
      return;
    }

    let cancelled = false;

    const register = async () => {
      try {
        const registration =
          await navigator.serviceWorker.register(
            '/sw.js',
            {
              scope: '/',
              updateViaCache: 'none',
            }
          );

        if (cancelled) return;

        // Check for new versions whenever the app opens.
        registration.update().catch(
          () => undefined
        );
      } catch (error) {
        /*
         * Offline support must never prevent
         * the normal website from working.
         */
        console.warn(
          '[STEA offline] Service worker registration skipped:',
          error
        );
      }
    };

    register();

    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
