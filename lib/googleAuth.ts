// Google Sign-In helper: popup first with redirect fallback for mobile Safari
// / popup-blocked browsers. Persists `next` + referral context across the
// redirect roundtrip and exposes a dedicated error mapper so login and
// register pages can present helpful messages.

import { getFirebaseApp } from '@/lib/firebase';
import type { FirebaseApp } from 'firebase/app';
import { masterApiFetch } from '@/lib/masterApi';

export interface GoogleSignInOptions {
  /** URL to redirect to after a successful backend session handshake. */
  next: string;
  /** Optional referral code (only used during registration flows). */
  referralCode?: string | null;
  /** Callback to show loading state while the popup/redirect runs. */
  onLoading?: (loading: boolean) => void;
  /** Callback invoked with a human-friendly error message. */
  onError?: (message: string) => void;
  /**
   * Callback invoked when the backend session cookie has been set and the
   * caller should navigate away. Not called in redirect flows (navigation
   * is handled by the redirect roundtrip + getRedirectResult handler).
   */
  onSuccess?: () => void;
  /** Callback invoked to trigger an auth state refetch after backend success. */
  onAuthRefetch?: () => Promise<any> | void;
  /** Router `replace` helper so the helper can navigate on popup success. */
  replace: (url: string) => void;
}

const GOOGLE_PENDING_KEY = 'stea_google_pending_signin_v1';
const GOOGLE_REDIRECT_ERR_KEY = 'stea_google_redirect_error_v1';

interface PendingRedirect {
  next: string;
  referralCode?: string | null;
  startedAt: number;
}

export function isMobileOrPopupHostile(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator?.userAgent || '';
  const isIOS = /iPhone|iPad|iPod/i.test(ua);
  const isMobile = /Android|Mobile|Silk|BlackBerry|Opera Mini|IEMobile/i.test(ua);
  const isSafari = /^((?!chrome|android|crios|fxios).)*safari/i.test(ua);
  // Standalone / home-screen apps are also hostile to popups.
  const isStandalone =
    // @ts-ignore
    (typeof navigator !== 'undefined' && (navigator as any).standalone === true) ||
    (typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(display-mode: standalone)').matches);
  return isIOS || isStandalone || (isMobile && isSafari);
}

function readPendingRedirect(): PendingRedirect | null {
  try {
    const raw = window.sessionStorage.getItem(GOOGLE_PENDING_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as PendingRedirect;
  } catch {
    return null;
  }
}

function writePendingRedirect(data: PendingRedirect) {
  try {
    window.sessionStorage.setItem(GOOGLE_PENDING_KEY, JSON.stringify(data));
  } catch {
    /* storage unavailable */
  }
}

function clearPendingRedirect() {
  try {
    window.sessionStorage.removeItem(GOOGLE_PENDING_KEY);
  } catch {
    /* ignore */
  }
}

export function setStoredRedirectError(message: string) {
  try {
    window.sessionStorage.setItem(GOOGLE_REDIRECT_ERR_KEY, message);
  } catch {
    /* ignore */
  }
}

export function consumeStoredRedirectError(): string | null {
  try {
    const v = window.sessionStorage.getItem(GOOGLE_REDIRECT_ERR_KEY);
    window.sessionStorage.removeItem(GOOGLE_REDIRECT_ERR_KEY);
    return v;
  } catch {
    return null;
  }
}

/**
 * Maps Firebase / STEA Google auth error codes to user-facing messages.
 */
export function mapGoogleError(err: unknown): string {
  const code = typeof (err as any)?.code === 'string' ? String((err as any).code) : '';
  const msg = typeof (err as any)?.message === 'string' ? String((err as any).message) : '';

  if (code.includes('popup-closed-by-user') || code.includes('cancelled-by-user')) {
    return 'Google sign-in was cancelled.';
  }
  if (code.includes('popup-blocked')) {
    return 'Your browser blocked the Google sign-in popup. Please allow popups for this site or try again — this browser will automatically use a redirect instead.';
  }
  if (code.includes('unauthorized-domain')) {
    return 'This domain is not yet authorized for Google sign-in. Please try again later or use email sign-in.';
  }
  if (code.includes('operation-not-allowed')) {
    return 'Google sign-in is temporarily unavailable. Please use email sign-in instead.';
  }
  if (code.includes('network-request-failed')) {
    return 'Network error. Please check your connection and try again.';
  }
  if (code.includes('account-exists-with-different-credential')) {
    return 'An account with this email already exists. Sign in with your original method first.';
  }
  if (code.includes('credential-already-in-use')) {
    return 'This Google account is already linked to another STEA account.';
  }
  if (code.includes('timeout')) {
    return 'Google sign-in timed out. Please try again.';
  }
  if (msg === 'google-backend-fail' || code === 'google-backend-fail') {
    return 'We could not complete Google sign-in on our end. Please try again or use email sign-in.';
  }
  if (msg.includes('Google sign-in is unavailable')) {
    return 'Google sign-in is currently unavailable. Please try again in a moment.';
  }
  return 'Unable to sign in with Google. Please try again.';
}

async function exchangeIdToken(
  idToken: string,
  referralCode: string | null | undefined,
): Promise<void> {
  const response = await masterApiFetch('/api/auth/google', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ idToken, referralCode: referralCode || undefined }),
  });
  await response.json().catch(() => ({}));
  if (!response.ok) {
    const e: any = new Error('google-backend-fail');
    e.code = 'google-backend-fail';
    throw e;
  }
}

interface FirebaseAuthModule {
  getAuth: (app: FirebaseApp) => any;
  GoogleAuthProvider: any;
  signInWithPopup: any;
  signInWithRedirect: any;
  getRedirectResult: any;
  signOut: any;
}

async function loadFirebaseAuthModule(): Promise<FirebaseAuthModule> {
  const mod: any = await import('firebase/auth');
  return {
    getAuth: mod.getAuth,
    GoogleAuthProvider: mod.GoogleAuthProvider,
    signInWithPopup: mod.signInWithPopup,
    signInWithRedirect: mod.signInWithRedirect,
    getRedirectResult: mod.getRedirectResult,
    signOut: mod.signOut,
  };
}

export async function signOutGoogleClient(): Promise<void> {
  if (typeof window === 'undefined') return;
  const app = getFirebaseApp();
  if (!app) return;
  const mod = await loadFirebaseAuthModule();
  const auth = mod.getAuth(app);
  await mod.signOut(auth);
}

async function startRedirect(opts: GoogleSignInOptions): Promise<void> {
  const app = getFirebaseApp();
  if (!app) throw new Error('Google sign-in is unavailable.');
  const mod = await loadFirebaseAuthModule();
  const auth = mod.getAuth(app);
  const provider = new mod.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  writePendingRedirect({
    next: opts.next,
    referralCode: opts.referralCode ?? null,
    startedAt: Date.now(),
  });
  await mod.signInWithRedirect(auth, provider);
}

/**
 * Try popup first. On popup-blocked or hostile contexts degrade to
 * signInWithRedirect + sessionStorage so the return path can finish the
 * backend handshake.
 */
export async function startGoogleSignIn(opts: GoogleSignInOptions): Promise<void> {
  opts.onLoading?.(true);
  opts.onError?.('');
  try {
    const app = getFirebaseApp();
    if (!app) {
      throw new Error('Google sign-in is unavailable.');
    }
    const mod = await loadFirebaseAuthModule();
    const auth = mod.getAuth(app);
    const provider = new mod.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    if (isMobileOrPopupHostile()) {
      await startRedirect(opts);
      return;
    }

    let result: any;
    try {
      result = await mod.signInWithPopup(auth, provider);
    } catch (popupErr: any) {
      const code = String(popupErr?.code || '');
      if (
        code.includes('popup-blocked') ||
        code.includes('web-storage-unsupported') ||
        code.includes('internal-error') && isMobileOrPopupHostile()
      ) {
        await startRedirect(opts);
        return;
      }
      throw popupErr;
    }

    const user = result?.user;
    if (!user) {
      const e: any = new Error('google-backend-fail');
      e.code = 'google-backend-fail';
      throw e;
    }
    const idToken = await user.getIdToken();
    await exchangeIdToken(idToken, opts.referralCode);
    await opts.onAuthRefetch?.();
    opts.onSuccess?.();
    opts.replace(opts.next);
  } catch (err) {
    opts.onError?.(mapGoogleError(err));
    opts.onLoading?.(false);
  }
  // Note: redirect path never comes back past `await signInWithRedirect`,
  // so we leave loading=true until the redirect carries us away.
}

/**
 * Handle a Google redirect roundtrip on page load. Call this inside
 * useEffect in login/register pages before any user-triggered action.
 *
 * Returns `true` if a pending redirect result was handled (so the caller
 * can skip firing duplicate flows).
 */
export async function handleGoogleRedirectResult(opts: {
  onAuthRefetch?: () => Promise<any> | void;
  replace: (url: string) => void;
  onError?: (message: string) => void;
  referralCode?: string | null;
}): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const app = getFirebaseApp();
  if (!app) return false;

  const pending = readPendingRedirect();

  let mod: FirebaseAuthModule;
  try {
    mod = await loadFirebaseAuthModule();
  } catch {
    return false;
  }
  const auth = mod.getAuth(app);

  let result: any;
  try {
    result = await mod.getRedirectResult(auth);
  } catch (err) {
    clearPendingRedirect();
    const message = mapGoogleError(err);
    setStoredRedirectError(message);
    opts.onError?.(message);
    const target = pending?.next || '/dashboard';
    opts.replace(
      `/login?next=${encodeURIComponent(target)}`,
    );
    return true;
  }

  const user = result?.user;
  if (!user) return false;

  clearPendingRedirect();
  try {
    const idToken = await user.getIdToken();
    const referral = (opts.referralCode ?? null) ?? (pending?.referralCode ?? null);
    await exchangeIdToken(idToken, referral);
    await opts.onAuthRefetch?.();
    const next = pending?.next || '/dashboard';
    opts.replace(next);
    return true;
  } catch (err) {
    const message = mapGoogleError(err);
    setStoredRedirectError(message);
    opts.onError?.(message);
    opts.replace('/login');
    return true;
  }
}
