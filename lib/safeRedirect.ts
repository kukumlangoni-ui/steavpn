'use client';

/**
 * Sanitize post-auth `next` redirect URLs.
 *
 * Allows ONLY same-origin relative paths that begin with `/` (and explicitly
 * rejects protocol-absolute `//host`, Windows UNC `/\`, CR/LF injection,
 * and scheme-prefixed URLs such as `https://`, `javascript:`, `file:`).
 *
 * Anything invalid falls back to the provided default (or `/dashboard`).
 *
 * Server-safe: no dependency on `window`. Works during SSR.
 */
export function toSafeNextUrl(
  input: string | null | undefined,
  fallback = '/dashboard',
): string {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (!trimmed) return fallback;

  // Reject anything that looks like an absolute URL with a protocol/scheme.
  // Examples: https://x, javascript:alert(1), file:///etc, mailto:a@b
  if (/^\s*[A-Za-z][A-Za-z0-9+.\-]*:/.test(trimmed)) return fallback;

  // Must start with `/` to be a relative path.
  if (!trimmed.startsWith('/')) return fallback;

  // Protocol relative `//evil.example` or `\\` windows network path.
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return fallback;

  // Reject CR / LF injection (header-splitting / open-redirect via newline).
  // Check both raw characters and common URL-decoded variants once decoded.
  if (/\r|\n/.test(trimmed)) return fallback;

  // Secondary sanity: decoded form also must not contain CR/LF.
  try {
    const decoded = decodeURIComponent(trimmed);
    if (/\r|\n/.test(decoded)) return fallback;
  } catch {
    // Malformed percent-encoding → unsafe
    return fallback;
  }

  // Otherwise, the trimmed relative path is safe.
  return trimmed;
}
