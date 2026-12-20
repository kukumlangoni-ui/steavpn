'use client';

/**
 * STEA VPN — Customer Real-Time VPN Analytics Component.
 *
 * Displays live WireGuard connection telemetry:
 *   • Connected server & status
 *   • Handshake freshness
 *   • Transfer volume (Downloaded / Uploaded)
 *   • Plan usage (Used / Limit / Remaining)
 *   • Real traffic rate derived strictly from RX/TX counter deltas over time
 *
 * Pauses auto-refresh when tab is hidden. Never fabricates speed test values.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Clock,
  HardDrive,
  ShieldCheck,
  Smartphone,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { useDashboard, type DashboardDevice } from '@/lib/useDashboard';

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatRate(bytesPerSec: number | null): string {
  if (bytesPerSec == null || !Number.isFinite(bytesPerSec) || bytesPerSec < 0) return '—';
  if (bytesPerSec < 1024) return `${bytesPerSec.toFixed(0)} B/s`;
  if (bytesPerSec < 1024 * 1024) return `${(bytesPerSec / 1024).toFixed(1)} KB/s`;
  return `${(bytesPerSec / (1024 * 1024)).toFixed(2)} MB/s`;
}

function formatHandshake(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return 'No handshake';
  if (seconds < 60) return `${Math.round(seconds)}s ago`;
  if (seconds < 3600) return `${Math.round(seconds / 60)}m ago`;
  return `${Math.round(seconds / 3600)}h ago`;
}

function getField(device: DashboardDevice, ...keys: string[]): unknown {
  const d = device as Record<string, unknown>;
  for (const key of keys) {
    if (d[key] !== undefined && d[key] !== null) return d[key];
  }
  return null;
}

interface CounterSnapshot {
  rxBytes: number;
  txBytes: number;
  ts: number;
}

export function LiveVpnActivity({ className }: { className?: string }) {
  const dashboard = useDashboard();
  const data = dashboard.data as any;

  const prevSnapshot = useRef<CounterSnapshot | null>(null);
  const [rxBps, setRxBps] = useState<number | null>(null);
  const [txBps, setTxBps] = useState<number | null>(null);
  const [rxHistory, setRxHistory] = useState<number[]>([]);
  const [txHistory, setTxHistory] = useState<number[]>([]);

  // 6-second refresh interval while active
  const poll = useCallback(() => {
    if (document.visibilityState === 'hidden') return;
    dashboard.refetch();
  }, [dashboard]);

  useEffect(() => {
    const interval = setInterval(poll, 6000);
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        dashboard.refetch();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [poll, dashboard]);

  const devices = ((data?.devices || []) as DashboardDevice[]).filter(
    (d) => String(d.status || '').toLowerCase() !== 'revoked',
  );
  const activeDevice = devices[0] || null;

  useEffect(() => {
    if (!activeDevice) return;
    const rxRaw = Number(getField(activeDevice, 'rxBytes', 'rx_bytes', 'latestRxBytes'));
    const txRaw = Number(getField(activeDevice, 'txBytes', 'tx_bytes', 'latestTxBytes'));

    if (!Number.isFinite(rxRaw) || !Number.isFinite(txRaw) || rxRaw < 0 || txRaw < 0) return;

    const now = Date.now();
    const curr: CounterSnapshot = { rxBytes: rxRaw, txBytes: txRaw, ts: now };

    if (prevSnapshot.current) {
      const elapsedSec = (now - prevSnapshot.current.ts) / 1000;
      if (elapsedSec >= 1 && elapsedSec <= 120) {
        const rxDelta = rxRaw - prevSnapshot.current.rxBytes;
        const txDelta = txRaw - prevSnapshot.current.txBytes;
        if (rxDelta >= 0 && txDelta >= 0) {
          const calculatedRxRate = rxDelta / elapsedSec;
          const calculatedTxRate = txDelta / elapsedSec;
          setRxBps(calculatedRxRate);
          setTxBps(calculatedTxRate);
          setRxHistory((prev) => [...prev.slice(-11), calculatedRxRate]);
          setTxHistory((prev) => [...prev.slice(-11), calculatedTxRate]);
        }
      }
    }
    prevSnapshot.current = curr;
  }, [activeDevice]);

  if (!activeDevice) return null;

  const handshakeSec = getField(activeDevice, 'latestHandshakeSeconds', 'latest_handshake_seconds');
  const hasHandshake = Boolean(getField(activeDevice, 'hasRecentHandshake', 'has_recent_handshake'));
  const rxBytes = Number(getField(activeDevice, 'rxBytes', 'rx_bytes', 'latestRxBytes'));
  const txBytes = Number(getField(activeDevice, 'txBytes', 'tx_bytes', 'latestTxBytes'));
  const nodeCode = String(getField(activeDevice, 'nodeCode', 'node_code') || 'Asia-Pacific Node');
  const deviceName = String(activeDevice.name || activeDevice.platform || 'Primary Device');
  const isConnected = hasHandshake || (typeof handshakeSec === 'number' && handshakeSec < 180);

  // Bandwidth limit & used (Authoritative subscription-wide usage)
  const sub = data?.subscription;
  const limitGb = sub ? Number(sub.bandwidth_limit_gb ?? sub.bandwidthLimitGb ?? sub.totalLimitGb ?? 0) : 0;
  const usedGb = sub ? Number(sub.bandwidth_used_gb ?? sub.bandwidthUsedGb ?? sub.totalUsedGb ?? 0) : 0;
  const remainingGb = Math.max(0, limitGb - usedGb);
  const percentage = limitGb > 0 ? (usedGb / limitGb) * 100 : 0;
  const hasBandwidthLimit = limitGb > 0;

  return (
    <section
      className={`rounded-2xl border border-white/10 bg-[#0d111c] p-5 shadow-stea-sm ${className ?? ''}`}
      aria-label="Live VPN Activity"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl ${
              isConnected ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-white/40'
            }`}
          >
            {isConnected ? <Wifi size={18} /> : <WifiOff size={18} />}
          </div>
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.14em] text-stea-primary">
              Live VPN Activity
            </p>
            <h3 className="text-base font-black text-white">{nodeCode}</h3>
          </div>
        </div>

        <div
          className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-xs font-bold ${
            isConnected
              ? 'border border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
              : 'border border-white/10 bg-white/5 text-white/50'
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${isConnected ? 'bg-emerald-400 animate-pulse' : 'bg-white/40'}`} />
          {isConnected ? 'Connected' : 'Disconnected'}
        </div>
      </div>

      {/* Telemetry Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-white/5 bg-white/[0.025] p-3">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-white/35">Connected Server</p>
          <p className="mt-1 text-sm font-bold text-white truncate">{nodeCode}</p>
        </div>

        <div className="rounded-xl border border-white/5 bg-white/[0.025] p-3">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-white/35">Latest Handshake</p>
          <p className={`mt-1 text-sm font-bold ${isConnected ? 'text-emerald-300' : 'text-white/40'}`}>
            {typeof handshakeSec === 'number' ? formatHandshake(handshakeSec) : '—'}
          </p>
        </div>

        <div className="rounded-xl border border-white/5 bg-white/[0.025] p-3">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-white/35">Downloaded</p>
          <p className="mt-1 text-sm font-bold text-blue-300">
            {Number.isFinite(rxBytes) ? formatBytes(rxBytes) : '—'}
          </p>
        </div>

        <div className="rounded-xl border border-white/5 bg-white/[0.025] p-3">
          <p className="text-[10px] font-extrabold uppercase tracking-wider text-white/35">Uploaded</p>
          <p className="mt-1 text-sm font-bold text-purple-300">
            {Number.isFinite(txBytes) ? formatBytes(txBytes) : '—'}
          </p>
        </div>
      </div>

      {/* Plan Usage */}
      {hasBandwidthLimit && (
        <div className="mt-4 rounded-xl border border-white/5 bg-white/[0.025] p-3.5">
          <div className="flex flex-wrap items-center justify-between text-xs mb-2 gap-2">
            <span className="font-extrabold text-white/40 uppercase tracking-wider text-[10px]">Plan Usage</span>
            <span className="font-bold text-white/80">
              {usedGb.toFixed(1)} GB used of {limitGb.toFixed(0)} GB ({percentage.toFixed(1)}%)
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full bg-stea-primary transition-all duration-500 rounded-full"
              style={{
                width: `${Math.min(100, percentage)}%`,
              }}
            />
          </div>
          <p className="mt-1.5 text-[11px] text-white/45">
            {remainingGb.toFixed(1)} GB remaining
          </p>
        </div>
      )}

      {/* Real Throughput Sparklines */}
      {(rxBps !== null || txBps !== null) && (
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-300">
                <ArrowDown size={12} /> Download Traffic Rate
              </span>
              <span className="text-xs font-black text-blue-200">{formatRate(rxBps)}</span>
            </div>
            {rxHistory.length > 1 && (
              <div className="flex h-6 items-end gap-1 pt-1">
                {rxHistory.map((val, i) => {
                  const max = Math.max(...rxHistory, 1);
                  const pct = Math.max(8, (val / max) * 100);
                  return (
                    <div
                      key={i}
                      className="flex-1 rounded-xs bg-blue-400/60 transition-all duration-300"
                      style={{ height: `${pct}%` }}
                    />
                  );
                })}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-purple-500/20 bg-purple-500/5 p-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-300">
                <ArrowUp size={12} /> Upload Traffic Rate
              </span>
              <span className="text-xs font-black text-purple-200">{formatRate(txBps)}</span>
            </div>
            {txHistory.length > 1 && (
              <div className="flex h-6 items-end gap-1 pt-1">
                {txHistory.map((val, i) => {
                  const max = Math.max(...txHistory, 1);
                  const pct = Math.max(8, (val / max) * 100);
                  return (
                    <div
                      key={i}
                      className="flex-1 rounded-xs bg-purple-400/60 transition-all duration-300"
                      style={{ height: `${pct}%` }}
                    />
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
