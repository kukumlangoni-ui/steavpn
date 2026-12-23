'use client';

import { useEffect } from 'react';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    try { console.error('[STEA VPN ErrorBoundary]', error); } catch (_) {}
    // Recovery validates the hashed resource and enforces the session limit;
    // other errors continue to the regular user-controlled error screen.
    (window as Window & { __steaRecoverChunk?: (error:unknown)=>boolean }).__steaRecoverChunk?.(error);
  }, [error]);

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-16 bg-stea-bg-primary text-center">
      <div className="max-w-md mx-auto">
        <div className="w-20 h-20 rounded-3xl bg-stea-warning/10 flex items-center justify-center mx-auto mb-6">
          <div className="w-14 h-14 rounded-2xl bg-stea-warning text-white font-black flex items-center justify-center text-2xl">
            !
          </div>
        </div>
        <h1 className="text-3xl font-extrabold text-stea-text-primary tracking-tight">
          Something went wrong
        </h1>
        <p className="mt-4 text-base text-stea-text-secondary">
          STEA VPN hit an unexpected error while loading.
        </p>
        <p className="mt-2 text-sm text-stea-text-light break-all">
          {error && error.message ? error.message : 'Unknown error'}
        </p>
        <div className="mt-10 flex flex-wrap gap-3 justify-center">
          <button
            onClick={() => { try { reset(); } catch (_) { window.location.reload(); } }}
            className="inline-flex items-center h-11 px-6 rounded-xl bg-stea-primary text-white font-semibold hover:bg-stea-primary-hover transition-all shadow-stea-sm"
            type="button"
          >
            Try again
          </button>
          <button
            onClick={() => window.location.reload()}
            className="inline-flex items-center h-11 px-6 rounded-xl bg-white text-stea-text-primary font-semibold border border-stea-border hover:border-stea-primary/40 transition-all"
            type="button"
          >
            Refresh page
          </button>
        </div>
      </div>
    </div>
  );
}
