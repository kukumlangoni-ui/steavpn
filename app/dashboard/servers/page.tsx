'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import CustomerPortalShell from '@/components/customer/CustomerPortalShell';
import {
  DashboardError,
  DashboardLoading,
  DashboardPageHeader,
  StatusBadge,
} from '@/components/customer/DashboardUi';
import { masterApiFetch } from '@/lib/masterApi';
import { useDashboard } from '@/lib/useDashboard';

type CatalogServer = {
  code: string;
  name: string;
  country: string | null;
  city: string | null;
  region: string | null;
  tunnelName: string;
  uiName: string;
  status: 'recommended' | 'available' | 'degraded' | 'unavailable';
  profileStatus: 'ready' | 'pending' | 'failed' | 'revoked' | 'not_created';
  ineligibleReasons?: string[];
  server?: {
    code?: string;
    hostname?: string | null;
    online?: string;
    wireguardHealthy?: boolean;
    maintenance?: boolean;
    capacityAvailable?: boolean;
    peerLoadPct?: number | null;
  } | null;
};

type ServerCatalog = {
  recommendedNodeCode: string | null;
  servers: CatalogServer[];
};

type UsagePayload = {
  subscription: {
    totalUsedGb?: number;
    totalLimitGb?: number;
    remainingGb?: number;
    expiresAt?: string | null;
    status?: string;
    planName?: string;
  } | null;
};

type InstallLinks = {
  profileUrl: string;
  wireguardUrl?: string;
  singboxUrl?: string;
  generatedAt?: string;
};

type TokenDevicePeer = {
  peerId: number;
  nodeCode?: string | null;
  name?: string | null;
  wireguardUrl: string;
};

type TokenResolverData = {
  service?: string;
  status?: string;
  plan?: string;
  expiresAt?: string;
  bandwidthLimitGb?: number;
  bandwidthUsedGb?: number;
  devices?: TokenDevicePeer[];
};

function countryFlag(country: string | null | undefined): string {
  const c = String(country || '').trim().toUpperCase();
  const map: Record<string, string> = {
    US: '🇺🇸',
    USA: '🇺🇸',
    JP: '🇯🇵',
    JAPAN: '🇯🇵',
    SG: '🇸🇬',
    SINGAPORE: '🇸🇬',
    KR: '🇰🇷',
    KOREA: '🇰🇷',
    'SOUTH KOREA': '🇰🇷',
  };
  return map[c] || '🌐';
}

function serverName(server: CatalogServer): string {
  const raw = server.uiName || server.name || server.city || server.region || server.code;
  return String(raw || 'STEA Server').replace(/^STEA[-\s]+VPN[-\s]*/i, '').replace(/^STEA[-\s]+/i, '');
}

function isServerLive(server: CatalogServer): boolean {
  if (server.status === 'unavailable') return false;
  if (server.server?.maintenance) return false;
  if (server.server?.capacityAvailable === false) return false;
  return true;
}

function formatGb(value: unknown): string {
  const n = Number(value);
  if (!Number.isFinite(n)) return '--';
  return n.toLocaleString(undefined, { maximumFractionDigits: n < 10 ? 2 : 1 });
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

function extractToken(profileUrl: string): string | null {
  try {
    const parts = profileUrl.split('/api/subscription/');
    if (parts.length < 2) return null;
    return decodeURIComponent(parts[1].split('/')[0]);
  } catch {
    return null;
  }
}

function ServersPage() {
  const dashboard = useDashboard();
  const data = dashboard.data;
  const [catalog, setCatalog] = useState<ServerCatalog | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [usage, setUsage] = useState<UsagePayload | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [links, setLinks] = useState<InstallLinks | null>(null);
  const [tokenData, setTokenData] = useState<TokenResolverData | null>(null);
  const [installBusy, setInstallBusy] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [qrTitle, setQrTitle] = useState<string>('STEA VPN Server');
  const [qrOpen, setQrOpen] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [downloadingNode, setDownloadingNode] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadCatalog = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setCatalogLoading(true);
    setCatalogError(null);
    try {
      const res = await masterApiFetch('/api/customer/vpn/servers', {
        cache: 'no-store',
        credentials: 'include',
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) return;
      if (res.status === 403) throw new Error('An active STEA VPN subscription is required.');
      if (res.status === 404) throw new Error('VPN servers are still being prepared for your account.');
      if (res.status === 409) throw new Error(String(body?.error || 'Server catalog changed. Refresh and try again.'));
      if (!res.ok) throw new Error(String(body?.error || `Failed to load servers (HTTP ${res.status}).`));
      setCatalog(body as ServerCatalog);
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Failed to load STEA servers.');
    } finally {
      if (!quiet) setCatalogLoading(false);
    }
  }, []);

  const loadUsage = useCallback(async () => {
    setUsageError(null);
    try {
      const res = await masterApiFetch('/api/customer/usage', {
        cache: 'no-store',
        credentials: 'include',
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) return;
      if (!res.ok) throw new Error(String(body?.error || `Usage unavailable (HTTP ${res.status}).`));
      setUsage(body as UsagePayload);
    } catch (err) {
      setUsageError(err instanceof Error ? err.message : 'Usage is temporarily unavailable.');
    }
  }, []);

  const fetchTokenData = useCallback(async (token: string) => {
    try {
      const res = await masterApiFetch(`/api/subscription/${encodeURIComponent(token)}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const body = (await res.json().catch(() => null)) as TokenResolverData | null;
        if (body) setTokenData(body);
      }
    } catch {
      /* no-op */
    }
  }, []);

  useEffect(() => {
    void loadCatalog();
    void loadUsage();
    return () => {
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [loadCatalog, loadUsage]);

  useEffect(() => {
    if (links?.profileUrl) {
      const token = extractToken(links.profileUrl);
      if (token) void fetchTokenData(token);
    }
  }, [links?.profileUrl, fetchTokenData]);

  const hasPending = useMemo(
    () => Boolean(catalog?.servers?.some((s) => s.profileStatus === 'pending')),
    [catalog?.servers],
  );

  useEffect(() => {
    if (!hasPending) return;
    let cancelled = false;
    const poll = async () => {
      await loadCatalog({ quiet: true });
      if (!cancelled) pollRef.current = setTimeout(poll, 8000);
    };
    pollRef.current = setTimeout(poll, 8000);
    return () => {
      cancelled = true;
      if (pollRef.current) clearTimeout(pollRef.current);
    };
  }, [hasPending, loadCatalog]);

  const servers = useMemo(() => {
    const rows = catalog?.servers || [];
    return [...rows].sort((a, b) => {
      const liveDelta = Number(isServerLive(b)) - Number(isServerLive(a));
      if (liveDelta) return liveDelta;
      const recDelta = Number(b.status === 'recommended') - Number(a.status === 'recommended');
      if (recDelta) return recDelta;
      return serverName(a).localeCompare(serverName(b));
    });
  }, [catalog?.servers]);

  const liveCount = servers.filter(isServerLive).length;
  const sub = data?.subscription;
  const usedGb = usage?.subscription?.totalUsedGb ?? Number(sub?.bandwidth_used_gb || 0);
  const limitGb = usage?.subscription?.totalLimitGb ?? Number(sub?.bandwidth_limit_gb || 0);
  const remainingGb = usage?.subscription?.remainingGb ?? Math.max(0, limitGb - usedGb);
  const expiresAt = usage?.subscription?.expiresAt ?? sub?.expires_at;
  const usagePct = Number.isFinite(Number(usedGb)) && Number(limitGb) > 0
    ? Math.max(0, Math.min(100, Math.round((Number(usedGb) / Number(limitGb)) * 100)))
    : null;

  const generateInstallLink = useCallback(async () => {
    setInstallBusy(true);
    setInstallError(null);
    setCopied(false);
    try {
      const res = await masterApiFetch('/api/customer/subscription-link', {
        method: 'POST',
        cache: 'no-store',
        credentials: 'include',
      });
      const body = await res.json().catch(() => ({}));
      if (res.status === 401) throw new Error('Your session has expired. Please sign in again.');
      if (res.status === 403) throw new Error('Your account is not allowed to create VPN installs.');
      if (res.status === 404) throw new Error('No active STEA VPN subscription was found.');
      if (res.status === 409) throw new Error(String(body?.error || 'An active subscription is required.'));
      if (res.status === 410) throw new Error('This install link is old. Generate a fresh one.');
      if (!res.ok) throw new Error(String(body?.error || `Install link failed (HTTP ${res.status}).`));
      if (!body?.profileUrl) throw new Error('The API did not return an install link.');
      setLinks({
        profileUrl: String(body.profileUrl),
        wireguardUrl: body.wireguardUrl ? String(body.wireguardUrl) : undefined,
        singboxUrl: body.singboxUrl ? String(body.singboxUrl) : undefined,
        generatedAt: body.generatedAt ? String(body.generatedAt) : undefined,
      });
      const token = extractToken(String(body.profileUrl));
      if (token) await fetchTokenData(token);
      await loadCatalog({ quiet: true });
      await loadUsage();
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : 'Unable to generate an install link.');
    } finally {
      setInstallBusy(false);
    }
  }, [loadCatalog, loadUsage, fetchTokenData]);

  // Peer resolution helper: find exact peer in tokenData matching node item
  const findMatchingPeer = useCallback(
    (item: CatalogServer): TokenDevicePeer | null => {
      if (!tokenData?.devices || tokenData.devices.length === 0) return null;
      const code = String(item.code || '').toUpperCase();
      const country = String(item.country || '').toUpperCase();

      // 1. Direct match on nodeCode
      const direct = tokenData.devices.find(
        (p) => String(p.nodeCode || '').toUpperCase() === code,
      );
      if (direct) return direct;

      // 2. Country / region match fallback
      const countryMatch = tokenData.devices.find((p) => {
        const c = String(p.nodeCode || '').toUpperCase();
        if (country === 'US' || country === 'USA') return c.startsWith('US');
        if (country === 'SG' || country === 'SINGAPORE') return c.startsWith('SG');
        if (country === 'KR' || country === 'KOREA') return c.startsWith('KR');
        if (country === 'JP' || country === 'JAPAN') return c.startsWith('JP');
        return false;
      });
      if (countryMatch) return countryMatch;

      // 3. If single peer present in tokenData, default to primary
      if (tokenData.devices.length === 1) return tokenData.devices[0];
      return null;
    },
    [tokenData?.devices],
  );

  const handleShowQr = useCallback(
    async (item: CatalogServer) => {
      const peer = findMatchingPeer(item);
      const url = peer?.wireguardUrl || links?.wireguardUrl || links?.profileUrl;
      if (!url) return;

      setQrLoading(true);
      setQrOpen(true);
      setQrTitle(`STEA ${serverName(item)} (${countryFlag(item.country)})`);
      setQrSvg(null);

      try {
        const res = await masterApiFetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error('Config text unavailable');
        const text = await res.text();
        if (!text || !/\[Interface\]/i.test(text)) throw new Error('Invalid config format');
        const svg = await QRCode.toString(text, {
          type: 'svg',
          margin: 2,
          width: 512,
          color: { dark: '#0f172a', light: '#ffffff' },
          errorCorrectionLevel: 'M',
        });
        setQrSvg(svg);
      } catch {
        // Fallback to QR encoding the URL if raw text fetch fails
        if (links?.profileUrl) {
          const fallbackSvg = await QRCode.toString(links.profileUrl, {
            type: 'svg',
            margin: 2,
            width: 512,
            color: { dark: '#0f172a', light: '#ffffff' },
            errorCorrectionLevel: 'M',
          }).catch(() => null);
          setQrSvg(fallbackSvg);
        }
      } finally {
        setQrLoading(false);
      }
    },
    [findMatchingPeer, links?.wireguardUrl, links?.profileUrl],
  );

  const handleDownloadConfig = useCallback(
    async (item: CatalogServer) => {
      const peer = findMatchingPeer(item);
      const url = peer?.wireguardUrl || links?.wireguardUrl;
      if (!url) return;

      setDownloadingNode(item.code);
      try {
        const res = await masterApiFetch(url, { cache: 'no-store' });
        if (!res.ok) throw new Error('Config download failed');
        const text = await res.text();
        const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = `STEA-VPN-${serverName(item).replace(/[^A-Za-z0-9_-]/g, '-')}.conf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      } catch (err) {
        setInstallError(err instanceof Error ? err.message : 'Download failed');
      } finally {
        setDownloadingNode(null);
      }
    },
    [findMatchingPeer, links?.wireguardUrl],
  );

  if (dashboard.loading || (!data && !dashboard.error)) {
    return (
      <CustomerPortalShell>
        <DashboardLoading label="Loading VPN setup" />
      </CustomerPortalShell>
    );
  }

  if (!data) {
    return (
      <CustomerPortalShell>
        <DashboardError
          message={dashboard.error || 'Server setup data could not be loaded.'}
          onRetry={() => void dashboard.refetch({ force: true })}
        />
      </CustomerPortalShell>
    );
  }

  return (
    <CustomerPortalShell email={String(data.user?.email || '')}>
      <DashboardPageHeader
        eyebrow="VPN Setup"
        title="Servers & Installations"
        subtitle="Create a fresh VPN install for each phone or computer you set up."
        actions={
          <button
            type="button"
            onClick={() => {
              void loadCatalog();
              void loadUsage();
              if (links?.profileUrl) {
                const tok = extractToken(links.profileUrl);
                if (tok) void fetchTokenData(tok);
              }
            }}
            className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.035] px-3 text-xs font-bold text-white/65 transition hover:border-stea-primary/35 hover:text-white"
          >
            <RefreshCw size={14} />
            Refresh
          </button>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <section className="rounded-2xl border border-white/10 bg-[#0d111c] p-5 shadow-stea-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-[11px] font-black uppercase tracking-[0.14em] text-stea-primary">
                STEA VPN Subscription
              </p>
              <h2 className="mt-2 text-2xl font-black tracking-tight text-white">
                {links ? 'VPN Install Ready' : 'Available STEA Servers'}
              </h2>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-white/58">
                Create a fresh install for each phone or computer you set up. Native WireGuard profiles deliver maximum speed and audit-proven security.
              </p>
            </div>
            <StatusBadge tone={liveCount > 0 ? 'success' : 'warning'}>
              {liveCount > 0 ? `${liveCount} live servers` : 'Preparing servers'}
            </StatusBadge>
          </div>

          <div className="mt-5 grid gap-3 sm:grid-cols-3">
            {[
              { label: 'Unlimited devices', icon: Smartphone },
              { label: 'Shared data allowance', icon: ShieldCheck },
              { label: 'Native WireGuard', icon: CheckCircle2 },
            ].map((item) => (
              <div key={item.label} className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <item.icon className="h-5 w-5 text-emerald-300" />
                <p className="mt-3 text-sm font-black text-white">{item.label}</p>
              </div>
            ))}
          </div>

          {hasPending && (
            <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-400/25 bg-amber-400/10 p-4 text-sm text-amber-100">
              <Loader2 className="mt-0.5 h-4 w-4 animate-spin" />
              <div>
                <p className="font-black">Preparing your STEA VPN servers...</p>
                <p className="mt-1 text-xs text-amber-100/75">This page checks again every few seconds and updates as provisioning completes.</p>
              </div>
            </div>
          )}

          {catalogError && (
            <div className="mt-5">
              <DashboardError message={catalogError} onRetry={() => void loadCatalog()} />
            </div>
          )}

          <div className="mt-6">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-black uppercase tracking-[0.12em] text-white/70">
                Available Servers
              </h3>
              {catalogLoading && (
                <span className="inline-flex items-center gap-2 text-xs font-bold text-white/45">
                  <Loader2 size={14} className="animate-spin" />
                  Loading
                </span>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {catalogLoading && servers.length === 0 ? (
                Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="h-[120px] animate-pulse rounded-xl border border-white/10 bg-white/[0.03]" />
                ))
              ) : (
                servers.map((item) => {
                  const live = isServerLive(item);
                  const ready = live && item.profileStatus !== 'pending';
                  const downloading = downloadingNode === item.code;

                  return (
                    <div
                      key={item.code}
                      className="flex flex-col justify-between rounded-xl border border-white/10 bg-white/[0.03] p-4 gap-3"
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/[0.05] text-xl font-black text-white">
                          {countryFlag(item.country)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-base font-black text-white">{serverName(item)}</p>
                          <p className="truncate text-xs text-white/45">
                            {[item.city, item.country].filter(Boolean).join(', ') || item.region || item.code}
                          </p>
                        </div>
                        <StatusBadge tone={ready ? 'success' : item.profileStatus === 'pending' ? 'warning' : 'neutral'}>
                          {ready ? 'Ready' : item.profileStatus === 'pending' ? 'Preparing' : 'Unavailable'}
                        </StatusBadge>
                      </div>

                      <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
                        <button
                          type="button"
                          onClick={() => void handleShowQr(item)}
                          disabled={!ready && !links}
                          className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.045] px-3 text-xs font-bold text-white transition hover:border-stea-primary/35 hover:text-stea-primary disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <QrCode size={14} />
                          Show QR
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleDownloadConfig(item)}
                          disabled={(!ready && !links) || downloading}
                          className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.045] px-3 text-xs font-bold text-white transition hover:border-emerald-400/35 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {downloading ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                          Config
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </section>

        <aside className="space-y-5 lg:sticky lg:top-24">
          <section className="rounded-2xl border border-white/10 bg-[#0d111c] p-5 shadow-stea-sm">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-stea-primary/15 text-stea-primary">
                <Smartphone size={20} />
              </div>
              <div>
                <p className="text-[11px] font-black uppercase tracking-[0.14em] text-stea-primary">Install STEA VPN</p>
                <h3 className="text-lg font-black text-white">
                  {links ? 'New VPN Install' : 'Install STEA VPN'}
                </h3>
              </div>
            </div>

            <div className="mt-5 space-y-2">
              <button
                type="button"
                onClick={() => void generateInstallLink()}
                disabled={installBusy}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-stea-primary px-4 text-sm font-black text-white transition hover:bg-stea-primary-hover disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/45"
              >
                {installBusy ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                {links ? 'Create fresh VPN install' : 'Install STEA VPN'}
              </button>

              <button
                type="button"
                onClick={() => links?.profileUrl && copyText(links.profileUrl).then(setCopied)}
                disabled={!links?.profileUrl}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.035] px-4 text-sm font-bold text-white/70 transition hover:border-stea-primary/35 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Copy size={16} />
                {copied ? 'Copied Link' : 'Copy Subscription Link'}
              </button>
            </div>

            {installError && (
              <div className="mt-4 flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                <AlertCircle size={14} />
                <p>{installError}</p>
              </div>
            )}

            {links?.generatedAt && (
              <p className="mt-3 text-xs text-white/40">
                Install generated {new Date(links.generatedAt).toLocaleString()}.
              </p>
            )}

            <p className="mt-4 text-xs leading-5 text-white/50 border-t border-white/10 pt-3">
              Create a fresh VPN install for each phone or computer you set up. Your bandwidth allowance is shared across all your installations.
            </p>
          </section>

          <section className="rounded-2xl border border-white/10 bg-[#0d111c] p-5 shadow-stea-sm">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-black uppercase tracking-[0.14em] text-stea-primary">Bandwidth Quota</p>
              <ShieldCheck size={18} className="text-emerald-300" />
            </div>
            {usage?.subscription ? (
              <>
                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-white/[0.03] p-3">
                    <p className="text-lg font-black text-white">{formatGb(usedGb)}</p>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">Used GB</p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] p-3">
                    <p className="text-lg font-black text-white">{formatGb(limitGb)}</p>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">Limit GB</p>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] p-3">
                    <p className="text-lg font-black text-white">{formatGb(remainingGb)}</p>
                    <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">Left GB</p>
                  </div>
                </div>
                <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full bg-stea-primary" style={{ width: `${usagePct ?? 0}%` }} />
                </div>
                <div className="mt-2 flex justify-between text-xs text-white/45">
                  <span>{usagePct == null ? 'Usage percentage unavailable' : `${usagePct}% used`}</span>
                  {Boolean(expiresAt) && <span>Expires {new Date(String(expiresAt)).toLocaleDateString()}</span>}
                </div>
              </>
            ) : (
              <p className="mt-4 text-sm text-white/55">
                {usageError || 'Bandwidth usage is unavailable for this subscription.'}
              </p>
            )}
          </section>
        </aside>
      </div>

      {qrOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/70 p-3 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setQrOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-white/10 bg-[#0d111c] p-5 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-black uppercase tracking-[0.14em] text-stea-primary">Native WireGuard QR</p>
                <h3 className="mt-1 text-lg font-black text-white">{qrTitle}</h3>
              </div>
              <button
                type="button"
                onClick={() => setQrOpen(false)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-white/10 bg-white/[0.035] text-white/60 hover:text-white"
                aria-label="Close QR"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-5 rounded-2xl bg-white p-3">
              {qrLoading ? (
                <div className="flex aspect-square items-center justify-center text-sm font-bold text-slate-600">
                  <Loader2 size={22} className="mr-2 animate-spin" />
                  Preparing WireGuard QR
                </div>
              ) : qrSvg ? (
                <div className="vpn-qr" dangerouslySetInnerHTML={{ __html: qrSvg }} />
              ) : (
                <div className="flex aspect-square items-center justify-center text-sm font-bold text-slate-600">
                  QR unavailable
                </div>
              )}
            </div>

            <p className="mt-4 text-xs leading-5 text-white/55">
              Scan this QR code directly with the WireGuard app on your phone or tablet. Create a fresh VPN install when setting up another device.
            </p>
          </div>
        </div>
      )}
    </CustomerPortalShell>
  );
}

export default function ServersPageWithSuspense() {
  return (
    <Suspense
      fallback={
        <CustomerPortalShell>
          <DashboardLoading label="Loading servers" />
        </CustomerPortalShell>
      }
    >
      <ServersPage />
    </Suspense>
  );
}
