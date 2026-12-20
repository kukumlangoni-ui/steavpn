'use client';

const STORAGE_KEY = 'stea-referral-code';
const STORAGE_TS_KEY = 'stea-referral-code-ts';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export function normalizeReferralCode(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed) return null;
  if (!/^[A-Z0-9]{4,16}$/.test(trimmed)) return null;
  return trimmed;
}

export function getStoredReferralCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const code = window.localStorage.getItem(STORAGE_KEY);
    if (!code) return null;
    const tsStr = window.localStorage.getItem(STORAGE_TS_KEY);
    if (tsStr) {
      const ts = Number(tsStr);
      if (Number.isFinite(ts) && Date.now() - ts > MAX_AGE_MS) {
        window.localStorage.removeItem(STORAGE_KEY);
        window.localStorage.removeItem(STORAGE_TS_KEY);
        return null;
      }
    }
    return code;
  } catch {
    return null;
  }
}

export function storeReferralCode(code: string): void {
  if (typeof window === 'undefined') return;
  try {
    const normalized = normalizeReferralCode(code);
    if (!normalized) return;
    window.localStorage.setItem(STORAGE_KEY, normalized);
    window.localStorage.setItem(STORAGE_TS_KEY, String(Date.now()));
  } catch {
    // ignore
  }
}

export function clearStoredReferralCode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
    window.localStorage.removeItem(STORAGE_TS_KEY);
  } catch {
    // ignore
  }
}

export function getReferralCodeFromUrl(searchParams: URLSearchParams): string | null {
  return normalizeReferralCode(searchParams.get('ref'));
}
