'use client';

import { useCallback, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Globe2,
  Loader2,
  LockKeyhole,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Save,
  ShieldCheck,
  User,
} from 'lucide-react';

import CustomerPortalShell from '@/components/customer/CustomerPortalShell';
import {
  DashboardError,
  DashboardLoading,
  DashboardPageHeader,
  StatusBadge,
} from '@/components/customer/DashboardUi';
import { useTranslation } from '@/lib/i18n/I18nProvider';
import { normalizeLocale } from '@/lib/i18n/config';
import { masterApiFetch } from '@/lib/masterApi';

type Profile = {
  id: number;
  email: string;
  fullName: string;
  phone: string;
  whatsappNumber: string;
  wechatId: string;
  country: string;
  customerClass: string;
  preferredLanguage: string;
  status: string;
  profileComplete: boolean;
  createdAt?: string | null;
  lastLoginAt?: string | null;
};

function formatDate(value?: string | null) {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not recorded';

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function FieldIcon({ children }: { children: ReactNode }) {
  return (
    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-white/35">
      {children}
    </span>
  );
}

export default function CustomerSettingsPage() {
  const { t } = useTranslation();
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [wechatId, setWechatId] = useState('');
  const [country, setCountry] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState('en');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const res = await masterApiFetch('/api/customer/profile');

      if (res.status === 401) {
        router.replace('/login');
        return;
      }

      if (!res.ok) {
        throw new Error(t.settings.loadError);
      }

      const data = await res.json();

      setProfile(data);
      setFullName(data.fullName || '');
      setPhone(data.phone || '');
      setWhatsappNumber(data.whatsappNumber || '');
      setWechatId(data.wechatId || '');
      setCountry(data.country || '');
      setPreferredLanguage(normalizeLocale(data.preferredLanguage) || 'en');
    } catch (err: any) {
      setError(err?.message || t.settings.loadError);
    } finally {
      setLoading(false);
    }
  }, [router, t.settings.loadError]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  async function saveProfile() {
    setSaving(true);
    setMessage('');
    setError('');

    try {
      const res = await masterApiFetch('/api/customer/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          fullName,
          phone,
          whatsappNumber,
          wechatId,
          country,
          preferredLanguage,
        }),
      });

      if (!res.ok) {
        let msg = t.settings.saveError;

        try {
          const data = await res.json();
          msg = data.error || msg;
        } catch {}

        throw new Error(msg);
      }

      const data = await res.json();

      setProfile((prev) => ({
        ...(prev || ({} as Profile)),
        ...data.profile,
      }));

      setMessage(t.settings.savedSuccess);
    } catch (err: any) {
      setError(err?.message || t.settings.saveError);
    } finally {
      setSaving(false);
    }
  }

  return (
    <CustomerPortalShell email={profile?.email}>
      <div className="space-y-5">
        <DashboardPageHeader
          eyebrow={t.settings.eyebrow}
          title={t.settings.title}
          subtitle={t.settings.subtitle}
          action={
            <button
              onClick={loadProfile}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2 text-sm font-bold text-white transition hover:border-white/20 hover:bg-white/[0.07] disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              {t.settings.refresh}
            </button>
          }
        />

        {message && (
          <div className="flex items-center gap-2 rounded-2xl border border-green-400/20 bg-green-500/10 px-4 py-3 text-sm font-semibold text-green-100">
            <CheckCircle2 className="h-4 w-4 text-green-300" />
            {message}
          </div>
        )}

        {error && <DashboardError message={error} />}

        {loading && !profile ? (
          <DashboardLoading label="Loading account settings..." />
        ) : profile ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void saveProfile();
            }}
            className="grid gap-5 lg:grid-cols-[1.04fr_0.96fr]"
          >
            <section className="rounded-2xl border border-white/10 bg-[#0d111c] p-5 shadow-[0_20px_60px_rgba(0,0,0,0.24)]">
              <div className="mb-5 flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-sm font-black text-white">
                    <User className="h-4 w-4 text-stea-primary" />
                    Profile
                  </div>
                  <p className="mt-1 text-xs text-white/45">
                    {t.settings.emailLockedHint}
                  </p>
                </div>

                <StatusBadge tone={profile.profileComplete ? 'success' : 'warning'}>
                  {profile.profileComplete ? 'Complete' : 'Incomplete'}
                </StatusBadge>
              </div>

              {!profile.profileComplete && (
                <div className="mb-5 rounded-xl border border-amber-300/20 bg-amber-400/10 p-4">
                  <p className="text-sm font-black text-amber-100">
                    {t.settings.incompleteTitle}
                  </p>
                  <p className="mt-1 text-xs text-amber-100/75">
                    {t.settings.incompleteBody}
                  </p>
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-xs font-bold uppercase tracking-[0.14em] text-white/45">
                    {t.settings.labelFullName}
                  </span>
                  <div className="relative">
                    <FieldIcon>
                      <User className="h-4 w-4" />
                    </FieldIcon>
                    <input
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      placeholder={t.settings.placeholderFullName}
                      className="w-full rounded-xl border border-white/10 bg-[#090b12] py-3 pl-10 pr-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-stea-primary/50"
                    />
                  </div>
                </label>

                <label className="space-y-1.5 sm:col-span-2">
                  <span className="text-xs font-bold uppercase tracking-[0.14em] text-white/45">
                    {t.settings.labelEmail}
                  </span>
                  <div className="relative">
                    <FieldIcon>
                      <Mail className="h-4 w-4" />
                    </FieldIcon>
                    <input
                      value={profile.email}
                      readOnly
                      className="w-full rounded-xl border border-white/10 bg-white/[0.03] py-3 pl-10 pr-3 text-sm text-white/60"
                    />
                  </div>
                </label>

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-white/40">
                    {t.settings.labelCustomerClass}
                  </p>
                  <p className="mt-2 text-sm font-black capitalize text-white">
                    {profile.customerClass || t.settings.placeholderCustomerClassNormal}
                  </p>
                  <p className="mt-1 text-[11px] text-white/40">
                    {t.settings.customerClassManaged}
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <p className="text-xs font-bold uppercase tracking-[0.14em] text-white/40">
                    Status
                  </p>
                  <p className="mt-2 text-sm font-black capitalize text-white">
                    {profile.status || 'active'}
                  </p>
                  <p className="mt-1 text-[11px] text-white/40">
                    Managed by STEA account access.
                  </p>
                </div>
              </div>
            </section>

            <div className="space-y-5">
              <section className="rounded-2xl border border-white/10 bg-[#0d111c] p-5 shadow-[0_20px_60px_rgba(0,0,0,0.24)]">
                <div className="mb-5 flex items-center gap-2 text-sm font-black text-white">
                  <Phone className="h-4 w-4 text-stea-primary" />
                  Contact information
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="space-y-1.5">
                    <span className="text-xs font-bold uppercase tracking-[0.14em] text-white/45">
                      {t.settings.labelPhone}
                    </span>
                    <div className="relative">
                      <FieldIcon>
                        <Phone className="h-4 w-4" />
                      </FieldIcon>
                      <input
                        value={phone}
                        onChange={(event) => setPhone(event.target.value)}
                        placeholder={t.settings.placeholderPhone}
                        className="w-full rounded-xl border border-white/10 bg-[#090b12] py-3 pl-10 pr-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-stea-primary/50"
                      />
                    </div>
                  </label>

                  <label className="space-y-1.5">
                    <span className="text-xs font-bold uppercase tracking-[0.14em] text-white/45">
                      {t.settings.labelCountry}
                    </span>
                    <div className="relative">
                      <FieldIcon>
                        <Globe2 className="h-4 w-4" />
                      </FieldIcon>
                      <input
                        value={country}
                        onChange={(event) => setCountry(event.target.value)}
                        placeholder={t.settings.placeholderCountry}
                        className="w-full rounded-xl border border-white/10 bg-[#090b12] py-3 pl-10 pr-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-stea-primary/50"
                      />
                    </div>
                  </label>

                  <label className="space-y-1.5">
                    <span className="text-xs font-bold uppercase tracking-[0.14em] text-white/45">
                      {t.settings.labelWhatsapp}
                    </span>
                    <div className="relative">
                      <FieldIcon>
                        <MessageCircle className="h-4 w-4" />
                      </FieldIcon>
                      <input
                        value={whatsappNumber}
                        onChange={(event) => setWhatsappNumber(event.target.value)}
                        placeholder={t.settings.placeholderWhatsapp}
                        className="w-full rounded-xl border border-white/10 bg-[#090b12] py-3 pl-10 pr-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-stea-primary/50"
                      />
                    </div>
                  </label>

                  <label className="space-y-1.5">
                    <span className="text-xs font-bold uppercase tracking-[0.14em] text-white/45">
                      {t.settings.labelWechatId}
                    </span>
                    <input
                      value={wechatId}
                      onChange={(event) => setWechatId(event.target.value)}
                      placeholder={t.settings.placeholderWechatId}
                      className="w-full rounded-xl border border-white/10 bg-[#090b12] px-3 py-3 text-sm text-white outline-none transition placeholder:text-white/25 focus:border-stea-primary/50"
                    />
                  </label>
                </div>
              </section>

              <section className="rounded-2xl border border-white/10 bg-[#0d111c] p-5">
                <div className="mb-4 flex items-center gap-2 text-sm font-black text-white">
                  <Globe2 className="h-4 w-4 text-stea-primary" />
                  Language
                </div>
                <select
                  value={preferredLanguage}
                  onChange={(event) => setPreferredLanguage(event.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-[#090b12] px-3 py-3 text-sm text-white outline-none transition focus:border-stea-primary/50"
                >
                  <option value="en">{t.settings.langEnglish}</option>
                  <option value="zh-CN">{t.settings.langChinese}</option>
                </select>
              </section>

              <section className="rounded-2xl border border-white/10 bg-[#0d111c] p-5">
                <div className="mb-4 flex items-center gap-2 text-sm font-black text-white">
                  <LockKeyhole className="h-4 w-4 text-stea-primary" />
                  Security and session
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-white/40">
                      Created
                    </p>
                    <p className="mt-2 text-sm font-bold text-white">
                      {formatDate(profile.createdAt)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
                    <p className="text-xs font-bold uppercase tracking-[0.14em] text-white/40">
                      Last login
                    </p>
                    <p className="mt-2 text-sm font-bold text-white">
                      {formatDate(profile.lastLoginAt)}
                    </p>
                  </div>
                </div>

                <div className="mt-4 flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-green-300" />
                  <p className="text-xs leading-5 text-white/50">
                    Session logout is handled from the dashboard header and uses the
                    current account session endpoint.
                  </p>
                </div>
              </section>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving || !fullName.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-stea-primary px-5 py-3 text-sm font-black text-white shadow-[0_14px_32px_rgba(249,115,22,0.22)] transition hover:-translate-y-0.5 hover:bg-orange-500 disabled:translate-y-0 disabled:opacity-50"
                >
                  {saving ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {saving ? t.settings.saving : t.settings.saveProfile}
                </button>
              </div>
            </div>
          </form>
        ) : null}
      </div>
    </CustomerPortalShell>
  );
}
