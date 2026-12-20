'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Star,
  QrCode,
  Download,
  Loader2,
  Plus,
  CheckCircle2,
  AlertTriangle,
  X,
  ShieldAlert,
  Globe,
  RefreshCw,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { masterApiFetch } from '@/lib/masterApi';
import { useTranslation } from '@/lib/i18n/I18nProvider';

/**
 * Multi-Server WireGuard — customer "My VPN Servers" section (Phase 8).
 *
 * Shows the recommended server prominently, then "More servers" so a
 * customer can lazily add additional WireGuard profiles on other nodes.
 * Each profile lives on a separate server but belongs to the SAME device —
 * device entitlement is never inflated by adding server profiles.
 *
 * IMPORTANT UX RULES:
 *  - Never promises speed/latency unless real measurements exist.
 *  - Never uses window.location.reload/assign — refreshes client state only.
 *  - QR/config delivery uses node-scoped endpoints (deviceId + nodeCode).
 *  - Object URLs for QR blobs are revoked when the modal closes.
 */

type ServerEntry = {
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
  deviceName: string;
};



function flagFromCountry(country: string | null): string {
  if (!country) return '';
  const c = String(country).trim().toUpperCase();
  const map: Record<string, string> = {
    SG: '🇸🇬', JP: '🇯🇵', KR: '🇰🇷', US: '🇺🇸', USA: '🇺🇸',
    GB: '🇬🇧', UK: '🇬🇧', DE: '🇩🇪', FR: '🇫🇷', NL: '🇳🇱',
    AE: '🇦🇪', KE: '🇰🇪', TZ: '🇹🇿', UG: '🇺🇬', RW: '🇷🇼',
    CN: '🇨🇳', HK: '🇭🇰', TW: '🇹🇼', IN: '🇮🇳', AU: '🇦🇺',
    CA: '🇨🇦', ZA: '🇿🇦', NG: '🇳🇬', EG: '🇪🇬', MA: '🇲🇦',
  };
  return map[c] || '';
}


function clampPercent(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

export default function MyVpnServers({ deviceId, deviceName }: Props) {
  const { t } = useTranslation();
  const serverCenter = t.serverCenter;
  const REASON_LABELS: Record<string, string> = {
    heartbeat_offline: t.myVpnServers.reasonLabels.heartbeat_offline,
    heartbeat_degraded: t.myVpnServers.reasonLabels.heartbeat_degraded,
    wireguard_unhealthy: t.myVpnServers.reasonLabels.wireguard_unhealthy,
    wireguard_unknown: t.myVpnServers.reasonLabels.wireguard_unknown,
    execution_safe: t.myVpnServers.reasonLabels.execution_safe,
    execution_unknown: t.myVpnServers.reasonLabels.execution_unknown,
    provisioning_disabled: t.myVpnServers.reasonLabels.provisioning_disabled,
    maintenance: t.myVpnServers.reasonLabels.maintenance,
    capacity_full: t.myVpnServers.reasonLabels.capacity_full,
  };
  const copy = (t as { myVpnServers?: MyVpnCopy }).myVpnServers || defaultCopy;

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyCode, setBusyCode] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [qrServerName, setQrServerName] = useState('');
  const qrObjectRef = useRef<string | null>(null);

  const loadCatalog = useCallback(async () => {
    setError('');
    try {
      const res = await masterApiFetch(
        `/api/customer/vpn/devices/${deviceId}/servers`,
        { cache: 'no-store' },
      );
      if (res.status === 401) return; // auth shell will redirect
      if (!res.ok) {
        throw new Error('load_failed');
      }
      const json = (await res.json()) as Catalog;
      setCatalog(json);
    } catch {
      setError(copy.loadError);
    } finally {
      setLoading(false);
    }
  }, [deviceId, copy.loadError]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const res = await masterApiFetch(
          `/api/customer/vpn/devices/${deviceId}/servers`,
          { cache: 'no-store' },
        );
        if (cancelled) return;
        if (res.status === 401) return;
        if (!res.ok) throw new Error('load_failed');
        const json = (await res.json()) as Catalog;
        setCatalog(json);
      } catch {
        if (!cancelled) setError(copy.loadError);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deviceId]);

  // Poll while any server is provisioning so the UI advances automatically.
  useEffect(() => {
    const provisioning = catalog?.servers.some((s) => s.profileStatus === 'pending');
    if (!provisioning) return;
    const id = setInterval(() => {
      loadCatalog();
    }, 6000);
    return () => clearInterval(id);
  }, [catalog, loadCatalog]);

  // Revoke any QR object URL on unmount.
  useEffect(() => {
    return () => {
      if (qrObjectRef.current) {
        URL.revokeObjectURL(qrObjectRef.current);
        qrObjectRef.current = null;
      }
    };
  }, []);

  const closeQr = useCallback(() => {
    if (qrObjectRef.current) {
      URL.revokeObjectURL(qrObjectRef.current);
      qrObjectRef.current = null;
    }
    setQrUrl(null);
    setQrServerName('');
  }, []);

  const getProfile = useCallback(
    async (nodeCode: string) => {
      setActionError('');
      setBusyCode(nodeCode);
      try {
        const res = await masterApiFetch('/api/customer/vpn/profiles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ deviceId, nodeCode }),
        });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg =
            json?.error ||
            (res.status === 409 ? copy.unavailableNow : copy.createFailed);
          throw new Error(msg);
        }
        // Refresh catalog (client state only — no full page reload).
        await loadCatalog();
      } catch (e) {
        setActionError(e instanceof Error ? e.message : copy.createFailed);
      } finally {
        setBusyCode(null);
      }
    },
    [deviceId, loadCatalog, copy.unavailableNow, copy.createFailed],
  );

  const showQr = useCallback(
    async (server: ServerEntry) => {
      setActionError('');
      setBusyCode(server.code);
      try {
        const res = await masterApiFetch(
          `/api/customer/vpn/profiles/${deviceId}/${encodeURIComponent(server.code)}/qr`,
          { cache: 'no-store' },
        );
        if (!res.ok) {
          throw new Error(copy.qrFailed);
        }
        const blob = await res.blob();
        if (qrObjectRef.current) URL.revokeObjectURL(qrObjectRef.current);
        const url = URL.createObjectURL(blob);
        qrObjectRef.current = url;
        setQrUrl(url);
        setQrServerName(server.uiName || server.name);
      } catch (e) {
        setActionError(e instanceof Error ? e.message : copy.qrFailed);
      } finally {
        setBusyCode(null);
      }
    },
    [deviceId, copy.qrFailed],
  );

  const downloadConfig = useCallback(
    async (server: ServerEntry) => {
      setActionError('');
      setBusyCode(server.code);
      try {
        const res = await masterApiFetch(
          `/api/customer/vpn/profiles/${deviceId}/${encodeURIComponent(server.code)}/config`,
          { cache: 'no-store' },
        );
        if (!res.ok) {
          throw new Error(copy.configFailed);
        }
        const text = await res.text();
        const filename = `STEA-VPN-${server.name.replace(/\s+/g, '-')}.conf`;
        const blob = new Blob([text], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch (e) {
        setActionError(e instanceof Error ? e.message : copy.configFailed);
      } finally {
        setBusyCode(null);
      }
    },
    [deviceId, copy.configFailed],
  );

  const renderServerCard = (server: ServerEntry, featured: boolean) => {
    const flag = flagFromCountry(server.country);
    const isRecommended = server.status === 'recommended';
    const ready = server.profileStatus === 'ready';
    const pending = server.profileStatus === 'pending';
    const failed = server.profileStatus === 'failed';
    const notCreated = server.profileStatus === 'not_created';
    const unavailable = server.status === 'unavailable';
    const degraded = server.status === 'degraded';
    const busy = busyCode === server.code;

    const utilization = clampPercent(server.server?.utilizationPct);
    const onlineState = String(server.server?.onlineState || '').toLowerCase();
    const maintenance = Boolean(server.server?.maintenance);
    const healthy =
      !maintenance &&
      onlineState !== 'offline' &&
      server.server?.wireguardHealthy !== false &&
      server.status !== 'unavailable';
    const capacityAvailable = server.server?.capacityAvailable !== false;

    const reasons = (server.ineligibleReasons || [])
      .map((r) => REASON_LABELS[r] || r)
      .filter(Boolean);

    const online = onlineState === 'online' || server.server?.wireguardHealthy === true;
    const offline = onlineState === 'offline';
    const wgUnhealthy = !online && offline === false && !maintenance && server.server?.wireguardHealthy === false;

    // WireGuard health state derived from real API values (no invented
    // speed/latency/ping/uptime/speed-test claims). A server is marked "Offline"
    // when its heartbeat reports offline, "Maintenance" when the admin has
    // flipped the maintenance flag, and "WireGuard unhealthy" when the
    // wireguard agent reports unhealthy. Otherwise Healthy.
    const healthLabel = maintenance
      ? serverCenter.maintenance
      : offline
        ? serverCenter.offline
        : wgUnhealthy
          ? `${serverCenter.unavailable}`
          : healthy
            ? serverCenter.healthy
            : serverCenter.degraded;

    return (
      <div
        key={server.code}
        className={[
          'rounded-2xl border p-4 transition',
          featured
            ? 'border-stea-primary/50 bg-[linear-gradient(135deg,rgba(232,138,30,.09),rgba(255,255,255,.02))] shadow-[0_18px_60px_rgba(232,138,30,0.14)] ring-1 ring-stea-primary/10'
            : isRecommended
              ? 'border-stea-primary/40 bg-stea-primary/[0.06] shadow-[0_12px_40px_rgba(232,138,30,0.10)]'
              : ready
                ? 'border-white/10 bg-white/[0.04]'
                : unavailable
                  ? 'border-white/8 bg-white/[0.015] opacity-75'
                  : 'border-white/10 bg-white/[0.03]',
        ].join(' ')}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className="text-2xl leading-none flex-shrink-0" aria-hidden>
              {flag}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-black text-white truncate">
                  {server.name}
                </p>
                {isRecommended && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-stea-primary/15 border border-stea-primary/30 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.12em] text-stea-primary">
                    <Star size={9} />
                    {copy.recommended}
                  </span>
                )}
                {ready && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-400/10 border border-emerald-400/20 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.12em] text-emerald-300">
                    <CheckCircle2 size={9} />
                    {copy.installed}
                  </span>
                )}
                {pending && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/10 border border-amber-400/25 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.12em] text-amber-300">
                    <Loader2 size={9} className="animate-spin" />
                    {copy.preparing}
                  </span>
                )}
                {failed && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-400/10 border border-red-400/25 px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.12em] text-red-300">
                    <AlertTriangle size={9} />
                    {copy.failed}
                  </span>
                )}
              </div>
              <p className="mt-1 text-[11px] text-white/55 truncate">
                {[server.city, server.country].filter(Boolean).join(', ') || server.region || server.uiName || server.tunnelName}
              </p>
              <p className="mt-1 text-[11px] font-mono text-white/35 truncate">
                {server.tunnelName}
              </p>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                {/* Health badge — label uses healthLabel derived from real API fields */}
                <span
                  className={[
                    'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.08em]',
                    maintenance
                      ? 'border-amber-400/25 bg-amber-500/10 text-amber-300'
                      : offline
                        ? 'border-red-400/20 bg-red-500/10 text-red-300'
                        : wgUnhealthy
                          ? 'border-red-400/20 bg-red-500/10 text-red-300'
                          : healthy
                            ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300'
                            : 'border-amber-400/20 bg-amber-500/10 text-amber-300',
                  ].join(' ')}
                >
                  {server.server && offline === false && server.server.onlineState ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" aria-hidden />
                  ) : maintenance ? null : (
                    <span className="h-1.5 w-1.5 rounded-full bg-current opacity-60" aria-hidden />
                  )}
                  {healthLabel}
                </span>

                {/* WireGuard health (uses real wireguardHealthy field when API returns it) */}
                {server.server && typeof server.server.wireguardHealthy === 'boolean' && (
                  <span
                    className={[
                      'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold',
                      server.server.wireguardHealthy
                        ? 'border-emerald-400/15 bg-emerald-400/[0.06] text-emerald-300'
                        : 'border-red-400/15 bg-red-500/10 text-red-300',
                    ].join(' ')}
                  >
                    {server.server.wireguardHealthy ? (
                      <Wifi size={9} />
                    ) : (
                      <WifiOff size={9} />
                    )}
                    WireGuard
                  </span>
                )}

                <span
                  className={[
                    'inline-flex items-center rounded-full border px-2 py-0.5 text-[9px] font-bold',
                    capacityAvailable
                      ? 'border-white/10 bg-white/[0.035] text-white/55'
                      : 'border-red-400/20 bg-red-500/10 text-red-300',
                  ].join(' ')}
                >
                  {capacityAvailable
                    ? serverCenter.capacityAvailable
                    : serverCenter.capacityFull}
                </span>

                {utilization !== null && (
                  <span className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.035] px-2 py-0.5 text-[9px] font-bold text-white/55">
                    {serverCenter.utilization}: {utilization}%
                  </span>
                )}
              </div>
              {(unavailable || degraded) && reasons.length > 0 && (
                <p className="mt-1 text-[10px] font-semibold text-white/40">
                  {copy.currentlyUnavailable} · {reasons.join(', ')}
                </p>
              )}
              {ready && unavailable && (
                <p className="mt-1 text-[10px] font-semibold text-amber-300/80">
                  {copy.tryAnother}
                </p>
              )}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {ready && (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => showQr(server)}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 text-[11px] font-black text-[#04120a] transition hover:bg-emerald-400 disabled:opacity-50"
              >
                {busy ? <Loader2 size={12} className="animate-spin" /> : <QrCode size={12} />}
                {copy.showQr}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => downloadConfig(server)}
                className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-3 text-[11px] font-bold text-white/80 transition hover:border-emerald-400/30 hover:text-emerald-300 disabled:opacity-50"
              >
                <Download size={12} />
                {copy.downloadConfig}
              </button>
            </>
          )}

          {pending && (
            <button
              type="button"
              disabled
              className="inline-flex min-h-9 cursor-not-allowed items-center justify-center gap-1.5 rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 text-[11px] font-bold text-amber-200"
            >
              <Loader2 size={12} className="animate-spin" />
              {copy.preparingProfile}
            </button>
          )}

          {notCreated && !unavailable && (
            <button
              type="button"
              disabled={busy}
              onClick={() => getProfile(server.code)}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-stea-primary px-3 text-[11px] font-black text-white transition hover:bg-stea-primary-hover disabled:opacity-50"
            >
              <Loader2 size={12} className={busy ? 'animate-spin' : 'hidden'} />
              {busy ? <Plus size={12} className="hidden" /> : <Plus size={12} />}
              {busy ? copy.preparingProfile : copy.getProfile}
            </button>
          )}

          {notCreated && unavailable && (
            <button
              type="button"
              disabled
              className="inline-flex min-h-9 cursor-not-allowed items-center justify-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.02] px-3 text-[11px] font-bold text-white/40"
            >
              {copy.unavailable}
            </button>
          )}

          {failed && (
            <button
              type="button"
              disabled={busy}
              onClick={() => getProfile(server.code)}
              className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-stea-primary/30 bg-stea-primary/10 px-3 text-[11px] font-bold text-stea-primary transition hover:bg-stea-primary/15 disabled:opacity-50"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
              {copy.retry}
            </button>
          )}
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="rounded-3xl border border-white/10 bg-[#0d111c] p-5 sm:p-6 shadow-stea-sm">
        <div className="flex items-center gap-2 text-white/55">
          <Loader2 size={16} className="animate-spin text-stea-primary" />
          <p className="text-sm font-semibold">{copy.loading}</p>
        </div>
      </div>
    );
  }

  if (error && !catalog) {
    return (
      <div className="rounded-3xl border border-white/10 bg-[#0d111c] p-5 sm:p-6 shadow-stea-sm">
        <div className="flex items-start gap-3 text-red-200">
          <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" />
          <div>
            <p className="text-sm font-bold">{copy.loadError}</p>
            <button
              type="button"
              onClick={loadCatalog}
              className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-3 text-[11px] font-bold text-white/80 transition hover:border-stea-primary/30 hover:text-stea-primary"
            >
              <RefreshCw size={12} />
              {copy.retry}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!catalog) return null;

  const servers = catalog.servers || [];
  const recommended = servers.find((s) => s.status === 'recommended');

  // Installed = any server with a profile (ready, pending, failed, revoked)
  // BUT the recommended card is shown separately, so in the installed list we
  // include the others. If the recommended server has a profile it will appear
  // in both sections so user has the QR/Download actions clearly on the
  // "Recommended" featured card.
  const installed = servers.filter(
    (s) =>
      s.profileStatus === 'ready' ||
      s.profileStatus === 'pending' ||
      s.profileStatus === 'failed'
  );

  // Eligible other servers: not_recommended and profile not_created + status available/degraded
  const otherEligible = servers.filter((s) => {
    if (s === recommended) return false;
    if (installed.includes(s)) return false;
    return s.status !== 'unavailable';
  });

  const unavailable = servers.filter((s) => s.status === 'unavailable' && s !== recommended && !installed.includes(s));

  const regionList = [
    { key: 'networkRegionAfrica', countries: '🇰🇪 🇳🇬 🇿🇦' },
    { key: 'networkRegionEurope', countries: '🇬🇧 🇩🇪 🇫🇷 🇳🇱' },
    { key: 'networkRegionAsia', countries: '🇸🇬 🇯🇵 🇰🇷 🇹🇼 🇮🇳' },
    { key: 'networkRegionAmericas', countries: '🇺🇸 🇨🇦' },
    { key: 'networkRegionOceania', countries: '🇦🇺' },
    { key: 'networkRegionMiddleEast', countries: '🇦🇪' },
  ];

  return (
    <div className="space-y-4 motion-safe:animate-[fadeSlideIn_360ms_ease-out_both]">
      <div className="rounded-3xl border border-white/10 bg-[#0d111c] p-5 sm:p-6 shadow-stea-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-stea-primary/12 text-stea-primary">
              <Star size={17} />
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-stea-primary">
                {deviceName}
              </p>
              <h3 className="text-lg font-black text-white">{copy.title}</h3>
            </div>
          </div>
          <button
            type="button"
            onClick={loadCatalog}
            disabled={busyCode !== null}
            aria-label={copy.refresh}
            title={copy.refresh}
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/55 transition hover:border-stea-primary/30 hover:text-stea-primary disabled:opacity-50"
          >
            <RefreshCw size={14} className={busyCode ? 'animate-spin' : ''} />
          </button>
        </div>

        <p className="mb-4 text-xs leading-relaxed text-white/55">
          {copy.subtitle}
        </p>

        {actionError && (
          <div className="mb-3 rounded-xl border border-red-400/25 bg-red-500/10 p-3 text-xs font-semibold text-red-200">
            {actionError}
          </div>
        )}

        {servers.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5 text-center">
            <p className="text-sm text-white/55">{copy.noServers}</p>
          </div>
        ) : (
          <div className="space-y-5">
            {/* A — Recommended */}
            {recommended && (
              <div>
                <div className="mb-2 flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.14em] text-stea-primary">
                      {serverCenter.recommendedForYou}
                    </p>
                    <p className="mt-1 max-w-xl text-[11px] leading-relaxed text-white/45">
                      {serverCenter.recommendedExplanation}
                    </p>
                  </div>
                </div>
                {renderServerCard(recommended, true)}
              </div>
            )}

            {/* B — Installed */}
            <div>
              <p className="mb-2 text-[10px] font-black uppercase tracking-[0.14em] text-emerald-300/80">
                {serverCenter.installedServer}
              </p>
              {installed.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.015] p-4 text-center text-xs text-white/45">
                  {serverCenter.installedEmpty}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {installed.map((s) => renderServerCard(s, false))}
                </div>
              )}
            </div>

            {/* C — Other eligible */}
            {otherEligible.length > 0 && (
              <div>
                <p className="mb-2 text-[10px] font-black uppercase tracking-[0.14em] text-white/50">
                  {serverCenter.availableToAdd}
                </p>
                <div className="space-y-2.5">
                  {otherEligible.map((s) => renderServerCard(s, false))}
                </div>
              </div>
            )}

            {/* D — Unavailable (small row) */}
            {unavailable.length > 0 && (
              <div>
                <p className="mb-2 text-[10px] font-black uppercase tracking-[0.14em] text-white/30">
                  {serverCenter.notAvailable}
                </p>
                <div className="space-y-2.5">
                  {unavailable.map((s) => renderServerCard(s, false))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Honest expanding network region section (no fake selectable nodes) */}
      <section className="rounded-3xl border border-white/10 bg-[radial-gradient(circle_at_top,rgba(16,185,129,0.06),transparent_40%),#0d111c] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-emerald-300/80">
              {serverCenter.networkEyebrow}
            </p>
            <h3 className="mt-1 text-lg font-black text-white">
              {serverCenter.networkTitle}
            </h3>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-white/50">
              {serverCenter.networkSubtitle}
            </p>
          </div>
          <Globe className="h-7 w-7 text-emerald-300/60" />
        </div>

        <ul className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3" aria-label="Network regions">
          {regionList.map((region) => (
            <li
              key={region.key}
              className="flex items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.02] p-3"
            >
              <span className="text-xl leading-none" aria-hidden>
                {region.countries}
              </span>
              <span className="text-xs font-bold text-white/70">
                {(serverCenter as unknown as Record<string, string>)[region.key] || region.key}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <div className="rounded-2xl border border-white/8 bg-white/[0.02] p-4">
        <p className="text-[11px] font-bold text-white/70">{copy.helpTitle}</p>
        <p className="mt-1.5 text-[11px] leading-relaxed text-white/50">
          {copy.helpBody}
        </p>
        <p className="mt-2 text-[10px] leading-relaxed text-white/35">
          {copy.helpSafety}
        </p>
      </div>

      {qrUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={closeQr}
        >
          <div
            className="relative w-full max-w-xs rounded-3xl border border-white/10 bg-[#0b1018] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={closeQr}
              aria-label={copy.close}
              className="absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-white/60 transition hover:text-white"
            >
              <X size={15} />
            </button>
            <div className="text-center">
              <p className="text-[10px] font-black uppercase tracking-[0.16em] text-stea-primary">
                {copy.qrFor}
              </p>
              <p className="mt-1 text-sm font-black text-white">{qrServerName}</p>
            </div>
            <div className="mt-4 flex justify-center rounded-2xl border border-white/10 bg-white p-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrUrl}
                alt={`QR code for ${qrServerName}`}
                className="h-56 w-56 object-contain"
              />
            </div>
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-left">
              <ShieldAlert size={14} className="mt-0.5 flex-shrink-0 text-amber-300" />
              <p className="text-[11px] leading-relaxed text-amber-100/85">
                {copy.qrSecurity}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

type MyVpnCopy = {
  title: string;
  subtitle: string;
  loading: string;
  loadError: string;
  noServers: string;
  recommended: string;
  installed: string;
  preparing: string;
  preparingProfile: string;
  failed: string;
  bestAvailable: string;
  moreServers: string;
  showAll: string;
  showLess: string;
  more: string;
  getProfile: string;
  showQr: string;
  downloadConfig: string;
  retry: string;
  unavailable: string;
  unavailableNow: string;
  currentlyUnavailable: string;
  tryAnother: string;
  createFailed: string;
  qrFailed: string;
  configFailed: string;
  qrFor: string;
  qrSecurity: string;
  close: string;
  refresh: string;
  helpTitle: string;
  helpBody: string;
  helpSafety: string;
};

const defaultCopy: MyVpnCopy = {
  title: 'My VPN Servers',
  subtitle: 'Choose the server that works best for your network.',
  loading: 'Loading your servers…',
  loadError: 'Unable to load your VPN servers right now.',
  noServers: 'No VPN servers are available yet.',
  recommended: 'Recommended',
  installed: 'Installed',
  preparing: 'Preparing',
  preparingProfile: 'Preparing profile…',
  failed: 'Failed',
  bestAvailable: 'Best available',
  moreServers: 'More servers',
  showAll: 'Show all',
  showLess: 'Show less',
  more: 'more',
  getProfile: 'Get Profile',
  showQr: 'Show QR',
  downloadConfig: 'Download Config',
  retry: 'Retry Profile',
  unavailable: 'Unavailable',
  unavailableNow: 'Server is currently unavailable for new profiles.',
  currentlyUnavailable: 'Currently unavailable',
  tryAnother: 'Try another server.',
  createFailed: 'Failed to prepare profile.',
  qrFailed: 'Failed to load QR code.',
  configFailed: 'Failed to download configuration.',
  qrFor: 'QR code for',
  qrSecurity:
    'This QR code contains your private VPN credentials. Do not share it.',
  close: 'Close',
  refresh: 'Refresh',
  helpTitle: 'Using multiple STEA servers',
  helpBody:
    'You can save several STEA VPN profiles in WireGuard. Turn ON the server you want to use. For full-tunnel configurations, turn OFF your current STEA profile before switching to another one. If one server feels slow on your network, try another available server.',
  helpSafety:
    'Use one STEA VPN tunnel at a time. WireGuard does not switch tunnels automatically.',
};
