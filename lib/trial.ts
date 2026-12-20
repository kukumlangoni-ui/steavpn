/**
 * STEA VPN — production free-trial client helpers.
 *
 * All trial entitlement decisions are server-authoritative via the
 * stea-master-api authenticated POST /api/trial/claim endpoint. There is
 * NO unauthenticated account creation or email-based trial start API.
 *
 * Architecture:
 *   - Unauthenticated user on /trial enters email → frontend redirects to
 *     the existing secure /register page with email prefilled as an initial
 *     form value, next=/trial/claim.
 *   - After registration or login (existing secure auth/session flows),
 *     the now-authenticated user arrives at /trial/claim and calls
 *     claimTrialRequest() exactly once.
 *   - Already-authenticated users on /trial skip the redirect and call
 *     claimTrialRequest() directly.
 *
 * Server-side guarantees enforced in claimTrialForUser:
 *   - SELECT users.id FOR UPDATE row lock serialises claims per user
 *   - BOTH subscriptions + orders tables are checked for billing_period=trial
 *   - Order starts in status='pending_payment' payment_status='unpaid' so
 *     finalizeVerifiedOrder runs the full subscription-creation pipeline
 *   - Hard assertion Number(finalized.subscriptionId) > 0 → otherwise throw
 *     and rollback
 *   - Expiry is TRIAL_DURATION_HOURS=3, server-authoritative
 *
 * Client never sends: planId, duration, startsAt, expiresAt, subscriptionId,
 * entitlement, or any Firestore prototype code.
 */

const TRIAL_TIMEOUT_MS = 12_000;

export type TrialErrorCode =
  | 'INVALID_EMAIL'
  | 'TRIAL_DISABLED'
  | 'TRIAL_PLAN_UNAVAILABLE'
  | 'TRIAL_ALREADY_USED'
  | 'ACCOUNT_REQUIRED'
  | 'TRIAL_SERVER_ERROR'
  | 'RATE_LIMITED'
  | 'TIMEOUT'
  | 'NETWORK';

export type TrialCode =
  | 'TRIAL_ACTIVATED'
  | TrialErrorCode;

export interface TrialResponse {
  code: TrialCode;
  message?: string;
  error?: string;
  redirectTo?: string;
  durationHours?: number;
}

/**
 * POST /api/trial/claim — authenticated endpoint.
 *
 * The shared `__session` cookie issued by /api/auth/register or
 * /api/auth/login is automatically sent via credentials: 'include'.
 *
 * Without a valid customer session the middleware responds 401 →
 * callers should treat that as ACCOUNT_REQUIRED and redirect to
 * /login?next=/trial/claim.
 */
export async function claimTrialRequest(): Promise<TrialResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TRIAL_TIMEOUT_MS);

  try {
    const response = await fetch('/api/trial/claim', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      credentials: 'include',
      signal: controller.signal,
      cache: 'no-store',
    });

    let parsed: TrialResponse;
    try {
      parsed = (await response.json()) as TrialResponse;
    } catch {
      parsed = { code: 'TRIAL_SERVER_ERROR', error: 'Unexpected response from the server.' };
    }

    if (response.status === 401) {
      parsed.code = 'ACCOUNT_REQUIRED';
    }
    if (response.status === 429) {
      parsed.code = parsed.code || 'RATE_LIMITED';
    }

    if (!parsed.code) {
      if (response.status === 403) parsed.code = 'TRIAL_DISABLED';
      else if (response.status === 404) parsed.code = 'TRIAL_PLAN_UNAVAILABLE';
      else if (response.status === 409) parsed.code = 'TRIAL_ALREADY_USED';
      else parsed.code = 'TRIAL_SERVER_ERROR';
    }

    return parsed;
  } catch (err) {
    const name = (err && (err as { name?: string }).name) || '';
    if (name === 'AbortError') {
      return {
        code: 'TIMEOUT',
        error: 'Starting your trial is taking longer than expected. Please try again.',
      };
    }
    return {
      code: 'NETWORK',
      error: 'We couldn\u2019t reach the server. Please check your connection and try again.',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Client-only email validator. Used on /trial before redirecting to the
 * secure /register page so typos (missing @, empty string, etc.) can be
 * surfaced immediately without a round-trip. This does NOT replace the
 * server's zod validation on /api/auth/register.
 *
 * Returns null when valid, or a short localized-friendly enum key.
 */
export function validateTrialEmail(raw: string): null | 'INVALID_EMAIL' {
  const email = String(raw || '').trim();
  if (email.length < 5 || email.length > 200) return 'INVALID_EMAIL';
  // Minimal structural check — same shape used for registration prefill.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return 'INVALID_EMAIL';
  return null;
}

/**
 * Build the secure registration redirect URL used by /trial when user is
 * not logged in.  Email is used ONLY as the registration form's initial
 * value (searchParams.get('email') on /register reads and pre-fills it).
 * The registration page still runs full validation and requires the user
 * to choose their own password using the existing policy before an
 * account is created.
 *
 * `next` is a URL path relative to the site root that the registration
 * flow already uses for safe post-registration redirects via the
 * existing safeNext guard.
 */
export function buildRegisterRedirectUrl(email: string, nextPath = '/trial/claim'): string {
  const encodedEmail = encodeURIComponent(String(email || '').trim().toLowerCase());
  const encodedNext = encodeURIComponent(nextPath);
  return `/register?email=${encodedEmail}&next=${encodedNext}`;
}
