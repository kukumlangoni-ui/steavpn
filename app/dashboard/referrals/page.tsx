'use client';

import { useCallback, useEffect, useState } from 'react';
import { Gift, Copy, Check, Share2, Users, CheckCircle2, Clock, Wallet } from 'lucide-react';
import { masterApiFetch } from '@/lib/masterApi';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import CustomerPortalShell from '@/components/customer/CustomerPortalShell';
import { DashboardError, DashboardLoading, DashboardPageHeader } from '@/components/customer/DashboardUi';

interface ReferralSummary {
  referralCode: string;
  invitedCount: number;
  paidCustomers: number;
  pendingCommission: string;
  paidCommission: string;
  totalEarned: string;
  currency: string;
}

interface ReferralItem {
  referredEmail: string;
  referredRegisteredAt: string;
  converted: boolean;
  commissionStatus: string | null;
  commissionAmount: string | null;
  currency: string | null;
  qualifyingOrderNumber: string | null;
  commissionCreatedAt: string | null;
  commissionPaidAt: string | null;
}

function formatDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' });
  } catch {
    return '—';
  }
}

function maskEmail(email: string | null | undefined, fallback = 'Anonymous user'): string {
  if (!email) return fallback;
  const trimmed = String(email).trim();
  if (!trimmed) return fallback;
  const at = trimmed.indexOf('@');
  if (at <= 0) return trimmed;
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at);
  const head = local.slice(0, 1) || 'u';
  return `${head}***${domain}`;
}

function formatMoney(amount: string | null, currency: string | null): string {
  const cur = currency || 'CNY';
  const val = Number(amount || 0);
  return new Intl.NumberFormat('en', { style: 'currency', currency: cur }).format(val);
}

export default function ReferralsPage() {
  const [summary, setSummary] = useState<ReferralSummary | null>(null);
  const [items, setItems] = useState<ReferralItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  const { t } = useTranslation();

  function statusBadge(status: string | null) {
    if (!status) {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.045] px-2 py-0.5 text-[10px] font-bold text-white/45">
          <Clock size={10} /> {t.referrals.fallbackNoPurchase}
        </span>
      );
    }
    if (status === 'paid') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-green-50 px-2 py-0.5 text-[10px] font-bold text-green-700">
          <CheckCircle2 size={10} /> {t.referrals.statusPaid}
        </span>
      );
    }
    if (status === 'pending') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
          <Clock size={10} /> {t.referrals.statusPending}
        </span>
      );
    }
    if (status === 'voided') {
      return (
        <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-600">
          {t.referrals.statusVoided}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.045] px-2 py-0.5 text-[10px] font-bold text-white/45 capitalize">
        {status}
      </span>
    );
  }

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [sumRes, listRes] = await Promise.all([
        masterApiFetch('/api/customer/referrals/summary', { cache: 'no-store' }),
        masterApiFetch('/api/customer/referrals?limit=50', { cache: 'no-store' }),
      ]);
      if (!sumRes.ok || !listRes.ok) throw new Error('fetch-failed');
      const [sumData, listData] = await Promise.all([sumRes.json(), listRes.json()]);
      setSummary(sumData);
      setItems(listData?.items || []);
    } catch {
      setError(t.referrals.loadError);
    } finally {
      setLoading(false);
    }
  }, [t.referrals.loadError]);

  useEffect(() => { fetchData(); }, [fetchData]);

  const referralLink = summary
    ? `${typeof window !== 'undefined' ? window.location.origin : ''}/r/${summary.referralCode}`
    : '';

  async function copyLink() {
    if (!referralLink) return;
    try {
      await navigator.clipboard.writeText(referralLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  async function shareLink() {
    if (!referralLink) return;
    const shareData = {
      title: t.referrals.shareTitle,
      text: t.referrals.shareText,
      url: referralLink,
    };
    if (typeof navigator !== 'undefined' && navigator.share) {
      try { await navigator.share(shareData); return; } catch {}
    }
    await copyLink();
  }

  if (loading) {
    return (
      <CustomerPortalShell>
        <DashboardLoading label="Loading referrals" />
      </CustomerPortalShell>
    );
  }

  if (error) {
    return (
      <CustomerPortalShell>
        <DashboardError message={error} retryLabel={t.referrals.retry} onRetry={fetchData} />
      </CustomerPortalShell>
    );
  }

  const cur = summary?.currency || 'CNY';

  return (
    <CustomerPortalShell>
      <DashboardPageHeader
        eyebrow={t.referrals.eyebrow}
        title={t.referrals.title}
        subtitle={t.referrals.subtitle}
      />

      {/* Referral Link Card */}
      <div className="rounded-3xl border border-white/10 bg-[#0d111c] p-5 sm:p-6 shadow-stea-sm">
        <div className="flex items-center gap-2.5 mb-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-stea-primary/10 text-stea-primary">
            <Gift size={18} />
          </div>
          <p className="text-sm font-bold text-white">{t.referrals.yourReferralLink}</p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="flex-1 min-w-0 rounded-xl border border-white/10 bg-stea-bg-primary px-3.5 py-3">
            <p className="truncate font-mono text-[12px] font-semibold text-white break-all">
              {referralLink}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={copyLink}
              className="inline-flex min-h-10 flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl bg-stea-primary px-4 text-xs font-bold text-white transition hover:bg-stea-primary-hover"
            >
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? t.referrals.copied : t.referrals.copyLink}
            </button>
            <button
              type="button"
              onClick={shareLink}
              className="inline-flex min-h-10 flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl border border-white/10 bg-[#0d111c] px-4 text-xs font-bold text-white transition hover:border-stea-primary/30"
            >
              <Share2 size={14} /> {t.referrals.share}
            </button>
          </div>
        </div>
      </div>

      {/* Stats Grid */}
      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-[#0d111c] p-4 shadow-stea-sm">
          <div className="flex items-center gap-2 text-white/40">
            <Users size={14} />
            <p className="text-[10px] font-bold uppercase tracking-wider">{t.referrals.statsInvited}</p>
          </div>
          <p className="mt-1.5 text-2xl font-bold text-white">{summary?.invitedCount ?? 0}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0d111c] p-4 shadow-stea-sm">
          <div className="flex items-center gap-2 text-green-600">
            <CheckCircle2 size={14} />
            <p className="text-[10px] font-bold uppercase tracking-wider">{t.referrals.statsPaid}</p>
          </div>
          <p className="mt-1.5 text-2xl font-bold text-green-700">{summary?.paidCustomers ?? 0}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0d111c] p-4 shadow-stea-sm">
          <div className="flex items-center gap-2 text-amber-600">
            <Clock size={14} />
            <p className="text-[10px] font-bold uppercase tracking-wider">{t.referrals.statsPending}</p>
          </div>
          <p className="mt-1.5 text-lg font-bold text-amber-600">
            {formatMoney(summary?.pendingCommission || '0', cur)}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0d111c] p-4 shadow-stea-sm">
          <div className="flex items-center gap-2 text-green-600">
            <Wallet size={14} />
            <p className="text-[10px] font-bold uppercase tracking-wider">{t.referrals.statsTotalEarned}</p>
          </div>
          <p className="mt-1.5 text-lg font-bold text-green-700">
            {formatMoney(summary?.totalEarned || '0', cur)}
          </p>
        </div>
      </div>

      {/* Referral History */}
      <div className="mt-6">
        <h3 className="text-base font-bold text-white mb-3">{t.referrals.historyTitle}</h3>

        {items.length === 0 ? (
          <div className="rounded-2xl border border-white/10 bg-[#0d111c] p-6 text-center shadow-stea-sm">
            <Users className="mx-auto text-white/40 mb-3" size={32} />
            <p className="text-sm font-semibold text-white/60">
              {t.referrals.emptyTitle}
            </p>
            <p className="mt-2 text-xs text-white/40">
              {t.referrals.emptyHint}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((item) => (
              <div
                key={`${item.referredEmail || 'anonymous'}-${item.referredRegisteredAt || item.qualifyingOrderNumber || 'pending'}`}
                className="rounded-2xl border border-white/10 bg-[#0d111c] p-4 shadow-stea-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">
                      {maskEmail(item.referredEmail, t.referrals.anonymousUser)}
                    </p>
                    <p className="mt-0.5 text-xs text-white/40">
                      {t.referrals.joinedPrefix}{formatDate(item.referredRegisteredAt)}
                    </p>
                  </div>
                  {statusBadge(item.commissionStatus)}
                </div>

                {item.converted && item.commissionAmount && (
                  <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-white/10-subtle pt-3 text-xs">
                    <div>
                      <span className="text-white/40">{t.referrals.firstPurchaseLabel}</span>
                      <span className="font-semibold text-white">
                        {item.qualifyingOrderNumber || t.referrals.completedFallback}
                      </span>
                    </div>
                    <div>
                      <span className="text-white/40">{t.referrals.commissionLabel}</span>
                      <span className="font-bold text-stea-primary">
                        {formatMoney(item.commissionAmount, item.currency)}
                      </span>
                    </div>
                    {item.commissionPaidAt && (
                      <div>
                        <span className="text-white/40">{t.referrals.paidLabel}</span>
                        <span className="font-semibold text-green-700">
                          {formatDate(item.commissionPaidAt)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </CustomerPortalShell>
  );
}
