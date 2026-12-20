'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Download,
  Loader2,
  QrCode,
  RefreshCw,
  Server,
  Star,
  X,
} from 'lucide-react';
import { masterApiFetch } from '@/lib/masterApi';
import { deriveOnboardingStep } from '@/lib/onboarding';
import { useDashboard } from '@/lib/useDashboard';
import { ContextHelp, GuidedAction } from '@/components/onboarding/GuidedAction';
import { DashboardError, DashboardLoading, StatusBadge } from './DashboardUi';

export type ServerEntry = {
  code: string;
  name: string;
  country: string | null;
  city: string | null;
  region: string | null;
  tunnelName: string;
  uiName: string;
  status: 'recommended' | 'available' | 'degraded' | 'unavailable';
  profileStatus: 'ready' | 'pending' | 'failed' | 'revoked' | 'not_created';
  profileId: number | null;
  peerStatus: string | null;
  ineligibleReasons: string[];
  server: {
    id: number;
    code: string;
    name: string;
    country: string | null;
    city: string | null;
    onlineState: string;
    wireguardHealthy: boolean;
    provisioningEnabled: boolean;
    executionMode: string | null;
    maintenance: boolean;
    utilizationPct: number | null;
    capacityAvailable: boolean;
  } | null;
};

type Catalog = {
  device: { id: number; name: string; status: string };
  recommendedNodeCode: string | null;
  servers: ServerEntry[];
};

type Props = {
  deviceId: number;
  compact?: boolean;
};

function flagFromCountry(country: string | null): string {
  const c = String(country || '').trim().toUpperCase();
  const map: Record<string, string> = {
    SG: '🇸🇬',
    JP: '🇯🇵',
    KR: '🇰🇷',
    US: '🇺🇸',
    USA: '🇺🇸',
    GB: '🇬🇧',
    UK: '🇬🇧',
    DE: '🇩🇪',
    FR: '🇫🇷',
    NL: '🇳🇱',
    AE: '🇦🇪',
    KE: '🇰🇪',
    TZ: '🇹🇿',
    UG: '🇺🇬',
    RW: '🇷🇼',
    CN: '🇨🇳',
    HK: '🇭🇰',
    TW: '🇹🇼',
    AU: '🇦🇺',
    CA: '🇨🇦',
  };
  return map[c] || '🌐';
}

function serverKey(server: ServerEntry): string {
  return String(server.code || server.server?.code || server.name || '').trim();
}

function mergeServer(base: ServerEntry, next: ServerEntry): ServerEntry {
  const priority = ['ready', 'pending', 'failed', 'not_created', 'revoked'];
  const baseScore = priority.indexOf(base.profileStatus);
  const nextScore = priority.indexOf(next.profileStatus);
  const preferred = nextScore >= 0 && (baseScore < 0 || nextScore < baseScore) ? next : base;

  return {
    ...base,
    ...preferred,
    status: base.status === 'recommended' || next.status === 'recommended' ? 'recommended' : preferred.status,
    profileStatus: preferred.profileStatus,
    profileId: preferred.profileId ?? base.profileId,
    peerStatus: preferred.peerStatus ?? base.peerStatus,
    ineligibleReasons: Array.from(new Set([...(base.ineligibleReasons || []), ...(next.ineligibleReasons || [])])),
    server: preferred.server || base.server,
  };
}

function friendlyName(server: ServerEntry): string {
  const raw = server.uiName || server.name || server.tunnelName || server.code;
  return String(raw || 'STEA Server').replace(/^STEA[-\s]+/i, '');
}

function locationLabel(server: ServerEntry): string {
  return [server.city, server.country].filter(Boolean).join(', ') || server.region || 'Location available';
}

function healthTone(server: ServerEntry): 'success' | 'warning' | 'danger' | 'neutral' {
  if (server.server?.maintenance || server.status === 'unavailable') return 'danger';
  if (server.status === 'degraded' || server.server?.wireguardHealthy === false) return 'warning';
  return 'success';
}

function healthLabel(server: ServerEntry): string {
  if (server.server?.maintenance) return 'Maintenance';
  if (String(server.server?.onlineState || '').toLowerCase() === 'offline') return 'Offline';
  if (server.status === 'unavailable') return 'Unavailable';
  if (server.status === 'degraded' || server.server?.wireguardHealthy === false) return 'Degraded';
  return 'Healthy';
}

export default function ServerCenter({ deviceId, compact = false }: Props) {
  const dashboard = useDashboard();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [openCode, setOpenCode] = useState<string | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrTitle, setQrTitle] = useState('');
  const qrObjectRef = useRef<string | null>(null);

  const closeQr = useCallback(() => {
    if (qrObjectRef.current) URL.revokeObjectURL(qrObjectRef.current);
    qrObjectRef.current = null;
    setQrUrl(null);
    setQrTitle('');
  }, []);

  const loadCatalog = useCallback(async () => {
    setError('');
    try {
      const res = await masterApiFetch(
        `/api/customer/vpn/devices/${deviceId}/servers`,
        { cache: 'no-store' },
      );
      if (res.status === 401) return;
      if (!res.ok) throw new Error('load_failed');
      const json = (await res.json()) as Catalog;
      setCatalog(json);
    } catch {
      setError('Server list could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, [deviceId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setCatalog(null);
    setOpenCode(null);
    setActionError('');

    (async () => {
      await loadCatalog();
      if (cancelled) return;
    })();

    return () => {
      cancelled = true;
    };
  }, [loadCatalog]);

  useEffect(() => {
    return closeQr;
  }, [closeQr]);

  useEffect(() => {
    const hasPending = catalog?.servers?.some((server) => server.profileStatus === 'pending');
    if (!hasPending) return;
    const interval = window.setInterval(loadCatalog, 6000);
    return () => window.clearInterval(interval);
  }, [catalog?.servers, loadCatalog]);

  const servers = useMemo(() => {
    const map = new Map<string, ServerEntry>();
    for (const server of catalog?.servers || []) {
      const key = serverKey(server);
      if (!key) continue;
      const existing = map.get(key);
      map.set(key, existing ? mergeServer(existing, server) : server);
    }
    return Array.from(map.values()).sort((a, b) => {
      const aReady = a.profileStatus === 'ready' ? 0 : 1;
      const bReady = b.profileStatus === 'ready' ? 0 : 1;
      if (aReady !== bReady) return aReady - bReady;
      const aRec = a.status === 'recommended' ? 0 : 1;
      const bRec = b.status === 'recommended' ? 0 : 1;
      if (aRec !== bRec) return aRec - bRec;
      return friendlyName(a).localeCompare(friendlyName(b));
    });
  }, [catalog?.servers]);

  const readyCount = servers.filter((server) => server.profileStatus === 'ready').length;
  const pendingCount = servers.filter((server) => server.profileStatus === 'pending').length;
  const onboarding = deriveOnboardingStep({
    dashboard: dashboard.data,
    profileComplete: null,
    serverProfiles: servers.map((server) => ({ profileStatus: server.profileStatus, status: server.status })),
  });
  const firstPrepareCode = serverKey(servers.find((server) => server.profileStatus === 'not_created' && server.status !== 'unavailable') || ({} as ServerEntry));
  const firstFailedCode = serverKey(servers.find((server) => server.profileStatus === 'failed') || ({} as ServerEntry));
  const firstReadyCode = serverKey(servers.find((server) => server.profileStatus === 'ready') || ({} as ServerEntry));

  const getProfile = async (server: ServerEntry) => {
    const nodeCode = serverKey(server);
    if (!nodeCode) return;
    setActionError('');
    setBusyCode(nodeCode);
    try {
      const res = await masterApiFetch('/api/customer/vpn/profiles', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceId, nodeCode }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error || 'Profile could not be prepared.');
      await loadCatalog();
      setOpenCode(nodeCode);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Profile could not be prepared.');
    } finally {
      setBusyCode(null);
    }
  };

  const showQr = async (server: ServerEntry) => {
    const nodeCode = serverKey(server);
    if (!nodeCode) return;
    setActionError('');
    setBusyCode(nodeCode);
    try {
      const res = await masterApiFetch(
        `/api/customer/vpn/profiles/${deviceId}/${encodeURIComponent(nodeCode)}/qr`,
        { cache: 'no-store' },
      );
      if (!res.ok) throw new Error('QR code is unavailable.');
      const blob = await res.blob();
      if (qrObjectRef.current) URL.revokeObjectURL(qrObjectRef.current);
      const url = URL.createObjectURL(blob);
      qrObjectRef.current = url;
      setQrUrl(url);
      setQrTitle(friendlyName(server));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'QR code is unavailable.');
    } finally {
      setBusyCode(null);
    }
  };

  const downloadConfig = async (server: ServerEntry) => {
    const nodeCode = serverKey(server);
    if (!nodeCode) return;
    setActionError('');
    setBusyCode(nodeCode);
    try {
      const res = await masterApiFetch(
        `/api/customer/vpn/profiles/${deviceId}/${encodeURIComponent(nodeCode)}/config`,
        { cache: 'no-store' },
      );
      if (!res.ok) throw new Error('Configuration is unavailable.');
      const text = await res.text();
      const blob = new Blob([text], { type: 'text/plain' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `STEA-VPN-${friendlyName(server).replace(/[^A-Za-z0-9_.-]/g, '-')}.conf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Configuration is unavailable.');
    } finally {
      setBusyCode(null);
    }
  };

  if (loading) return <DashboardLoading label="Loading server center" />;
  if (error) return <DashboardError message={error} onRetry={loadCatalog} />;

  return (
    <section className={compact ? 'space-y-3' : 'space-y-5'}>
      {!compact && (
        <div className="rounded-2xl border border-white/10 bg-[#0d111c] p-4">
          <p className="text-[11px] font-black uppercase tracking-[0.14em] text-white/35">
            Server profiles
          </p>
          <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-stea-primary/10 text-stea-primary" aria-hidden>
                <Server size={20} />
              </span>
              <div className="min-w-0">
                <p className="truncate text-lg font-black text-white">
                  {readyCount > 0 ? `${readyCount} ready profile${readyCount === 1 ? '' : 's'}` : 'Choose a server'}
                </p>
                <p className="text-sm text-white/50">
                  {pendingCount > 0
                    ? `${pendingCount} profile${pendingCount === 1 ? '' : 's'} preparing`
                    : 'Download or scan a specific server profile below.'}
                </p>
              </div>
            </div>
            <StatusBadge tone={readyCount > 0 ? 'success' : pendingCount > 0 ? 'warning' : 'neutral'}>
              {readyCount > 0 ? 'VPN Ready' : pendingCount > 0 ? 'Preparing' : 'Not configured'}
            </StatusBadge>
          </div>
        </div>
      )}

      {actionError && <DashboardError message={actionError} />}

      <div className="grid gap-3">
        {servers.map((server) => {
          const nodeCode = serverKey(server);
          const isOpen = openCode === nodeCode;
          const busy = busyCode === nodeCode;
          const ready = server.profileStatus === 'ready';
          const pending = server.profileStatus === 'pending';
          const failed = server.profileStatus === 'failed';
          const unavailable = server.status === 'unavailable';

          return (
            <article
              key={nodeCode}
              className="rounded-2xl border border-white/10 bg-[#0d111c] p-4 transition hover:border-stea-primary/25"
            >
              <button
                type="button"
                onClick={() => setOpenCode(isOpen ? null : nodeCode)}
                className="flex min-h-16 w-full items-center justify-between gap-3 text-left"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="text-2xl" aria-hidden>
                    {flagFromCountry(server.country)}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-base font-black text-white">
                        {friendlyName(server)}
                      </h3>
                      {server.status === 'recommended' && (
                        <StatusBadge tone="brand">
                          <Star size={10} />
                          Recommended
                        </StatusBadge>
                      )}
                      {ready && (
                        <StatusBadge tone="success">
                          <CheckCircle2 size={10} />
                          Installed
                        </StatusBadge>
                      )}
                    </div>
                    <p className="mt-1 text-sm text-white/50">{locationLabel(server)}</p>
                  </div>
                </div>
                <div className="flex flex-shrink-0 items-center gap-2">
                  <StatusBadge tone={healthTone(server)}>{healthLabel(server)}</StatusBadge>
                  <ChevronDown
                    size={17}
                    className={`text-white/45 transition ${isOpen ? 'rotate-180' : ''}`}
                  />
                </div>
              </button>

              {isOpen && (
                <div className="mt-3 border-t border-white/10 pt-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {ready ? (
                      <>
                        <GuidedAction
                          step={onboarding}
                          target="server_download"
                          label="Scan QR or download setup"
                          disabled={busy || firstReadyCode !== nodeCode}
                        >
                          <button
                            type="button"
                            onClick={() => showQr(server)}
                            disabled={busy}
                            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-stea-primary px-4 text-xs font-bold text-white transition hover:bg-stea-primary-hover disabled:opacity-60"
                          >
                            {busy ? <Loader2 size={14} className="animate-spin" /> : <QrCode size={14} />}
                            Show QR
                          </button>
                        </GuidedAction>
                        <button
                          type="button"
                          onClick={() => downloadConfig(server)}
                          disabled={busy}
                          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.045] px-4 text-xs font-bold text-white transition hover:border-stea-primary/35 disabled:opacity-60"
                        >
                          <Download size={14} />
                          Download Config
                        </button>
                      </>
                    ) : pending ? (
                      <span className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 text-xs font-bold text-amber-200">
                        <Loader2 size={14} className="animate-spin" />
                        Preparing profile...
                      </span>
                    ) : failed ? (
                      <GuidedAction
                        step={onboarding}
                        target="server_retry"
                        label="Retry setup"
                        disabled={busy || firstFailedCode !== nodeCode}
                      >
                        <button
                          type="button"
                          onClick={() => getProfile(server)}
                          disabled={busy}
                          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-red-500 px-4 text-xs font-bold text-white transition hover:bg-red-400 disabled:opacity-60"
                        >
                          {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
                          Retry
                        </button>
                      </GuidedAction>
                    ) : unavailable ? (
                      <span className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-4 text-xs font-bold text-white/45">
                        <AlertTriangle size={14} />
                        Unavailable
                      </span>
                    ) : (
                      <GuidedAction
                        step={onboarding}
                        target="server_prepare"
                        label="Get VPN Setup"
                        disabled={busy || firstPrepareCode !== nodeCode}
                      >
                        <button
                          type="button"
                          onClick={() => getProfile(server)}
                          disabled={busy}
                          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-stea-primary px-4 text-xs font-bold text-white transition hover:bg-stea-primary-hover disabled:opacity-60"
                        >
                          {busy ? <Loader2 size={14} className="animate-spin" /> : <Server size={14} />}
                          Get VPN Setup
                        </button>
                      </GuidedAction>
                    )}
                  </div>

                  <details className="mt-3 text-xs text-white/40">
                    <summary className="cursor-pointer font-semibold text-white/50">
                      Details
                    </summary>
                    <p className="mt-2 font-mono">{nodeCode}</p>
                    {server.ineligibleReasons?.length > 0 && (
                      <p className="mt-1">{server.ineligibleReasons.join(', ')}</p>
                    )}
                  </details>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <details className="rounded-2xl border border-white/10 bg-white/[0.025] p-4">
        <summary className="cursor-pointer text-sm font-bold text-white">
          How server switching works
        </summary>
        <p className="mt-2 text-sm leading-6 text-white/50">
          WireGuard does not automatically switch tunnels. Download or scan the
          profile for the server you want, then select that tunnel in the
          WireGuard app.
        </p>
      </details>

      {readyCount > 0 && (
        <ContextHelp
          step={onboarding}
          title="How do I install this?"
          body="Mobile users can scan the QR code. Desktop users can download the setup file, import it in the VPN app, then switch the tunnel on."
        />
      )}

      {qrUrl && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0b1018] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-black uppercase tracking-[0.16em] text-stea-primary">
                  WireGuard QR
                </p>
                <h3 className="mt-1 text-lg font-black text-white">{qrTitle}</h3>
              </div>
              <button
                type="button"
                onClick={closeQr}
                aria-label="Close QR code"
                className="rounded-xl p-2 text-white/60 transition hover:bg-white/10 hover:text-white"
              >
                <X size={17} />
              </button>
            </div>
            <div className="mt-4 rounded-2xl bg-white p-4">
              <img src={qrUrl} alt="STEA VPN WireGuard QR code" className="w-full" />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
