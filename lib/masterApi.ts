const MASTER_API_URL = String(process.env.NEXT_PUBLIC_MASTER_API_URL || '').replace(/\/$/, '');

export function masterApiUrl(path: string) {
  // If NEXT_PUBLIC_MASTER_API_URL is empty, rely on Next/Firebase rewrites
  // to proxy same-origin `/api/**` to the master API.
  return MASTER_API_URL ? `${MASTER_API_URL}${path}` : path;
}

export function masterApiFetch(path: string, init: RequestInit = {}) {
  return fetch(masterApiUrl(path), { ...init, credentials: 'include' });
}
