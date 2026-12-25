'use client';

/**
 * Captures the browser's PWA install prompt as early as the bundle loads, so a
 * menu item can trigger the native "Install app" dialog instead of sending the
 * user to an instructions page.
 *
 * The event only exists in Chromium-based browsers and only after the PWA
 * install criteria are met. When it is unavailable (iOS Safari, already
 * installed, or criteria not met yet) callers should fall back to /download.
 */

type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice?: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function notify() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch {
      /* a broken subscriber must not break the install flow */
    }
  });
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Keep the event so we can replay it from our own button.
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    notify();
  });
}

/** True when the native install dialog can be shown right now. */
export function canPromptInstall(): boolean {
  return deferredPrompt !== null;
}

/** Subscribe to changes in install availability. Returns an unsubscribe fn. */
export function subscribeInstallPrompt(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Show the native install dialog. Resolves to 'unavailable' when unsupported. */
export async function promptPwaInstall(): Promise<InstallOutcome> {
  const event = deferredPrompt;
  if (!event) return 'unavailable';
  try {
    await event.prompt();
    const choice = await event.userChoice;
    const outcome = choice?.outcome ?? 'dismissed';
    if (outcome === 'accepted') {
      deferredPrompt = null;
      notify();
    }
    return outcome;
  } catch {
    return 'unavailable';
  }
}
