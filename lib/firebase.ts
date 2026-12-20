// Client-side Firebase SDK config + lazy initializer for STEA VPN
// Hosting project: steavpn  ·  analytics: G-ST6ZMFH51D

import {
  initializeApp,
  getApps,
  type FirebaseApp,
  type FirebaseOptions,
} from 'firebase/app';

export const firebaseConfig: FirebaseOptions = {
  apiKey: 'AIzaSyDYApeg85AWnW4xH0WUxV6MglkrDEOrJ0A',
  authDomain: 'steavpn.stea.africa',
  projectId: 'steavpn',
  storageBucket: 'steavpn.firebasestorage.app',
  messagingSenderId: '611340220298',
  appId: '1:611340220298:web:7dacf865530717690ffa73',
  measurementId: 'G-ST6ZMFH51D',
};

let _app: FirebaseApp | null = null;

/**
 * Returns the STEA VPN Firebase App instance.
 * Safe to call on server (returns null) and idempotent.
 */
export function getFirebaseApp(): FirebaseApp | null {
  if (typeof window === 'undefined') return null;
  if (_app) return _app;
  const existing = getApps();
  if (existing.length > 0) {
    _app = existing[0];
  } else {
    _app = initializeApp(firebaseConfig);
  }
  return _app;
}

/**
 * Returns Firebase Analytics instance, or null when unavailable
 * (SSR, measurementId missing, DNT header, or SDK import error).
 * Imports analytics lazily to avoid bloating initial JS on clients that block it.
 */
export async function getFirebaseAnalytics() {
  const app = getFirebaseApp();
  if (!app) return null;
  try {
    // Respect DNT signals (optional, browser-only)
    if (
      typeof navigator !== 'undefined' &&
      (navigator as any).doNotTrack === '1'
    ) {
      return null;
    }
    const { getAnalytics, isSupported } = await import('firebase/analytics');
    const supported = await isSupported();
    if (!supported) return null;
    return getAnalytics(app);
  } catch {
    return null;
  }
}

/** Convenience wrapper for analytics custom events. */
export async function logEventSafe(
  eventName: string,
  params?: Record<string, any>,
) {
  const analytics = await getFirebaseAnalytics();
  if (!analytics) return;
  try {
    const { logEvent } = await import('firebase/analytics');
    logEvent(analytics, eventName, params);
  } catch {
    /* ignore analytics errors */
  }
}

/**
 * Returns the Firestore database instance.
 * Lazy-loads the Firestore module to keep initial bundle small.
 * Returns null on SSR or if Firebase failed to initialize.
 */
export async function getFirestoreDb() {
  const app = getFirebaseApp();
  if (!app) return null;
  try {
    const { getFirestore } = await import('firebase/firestore');
    return getFirestore(app);
  } catch {
    return null;
  }
}
