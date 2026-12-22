'use client';
import {useAdminT} from '@/lib/admin/i18n';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Loader2, LogOut, ShieldCheck } from 'lucide-react';
import AdminShell from '@/components/admin/AdminShell';
import {
  ErrorNote,
  Field,
  NoticeNote,
  ghostButton,
  inputClass,
  primaryButton,
} from '@/components/admin/ui';

export default function AdminSettingsPage() {
  const tr=useAdminT();
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setError(null);
    setNotice(null);
    if (newPassword.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      const response = await fetch('/api/admin/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        if (response.status === 401 && data?.error === 'Unauthorized.') {
          router.replace('/admin/login/');
          return;
        }
        setError(data?.error || 'Unable to change the password.');
        return;
      }
      setNotice('Admin password updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch {
      setError('Network error — please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function logout() {
    setLoggingOut(true);
    try {
      await fetch('/api/admin/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // Ignore network errors — the server-side cookie gate still applies.
    }
    router.replace('/admin/login/');
  }

  return (
    <AdminShell
      title={tr("Settings")}
      description={tr("Manage the admin password and your session.")}
    >
      {notice ? (
        <div className="mb-4 max-w-xl">
          <NoticeNote message={notice} />
        </div>
      ) : null}
      {error ? (
        <div className="mb-4 max-w-xl">
          <ErrorNote message={error} />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <section className="rounded-2xl border border-white/10 bg-[#121214] p-5">
          <div className="flex items-center gap-2">
            <KeyRound size={15} className="text-[#FB923C]" aria-hidden />
            <h2 className="text-[14px] font-bold text-white">{tr("Change admin password")}</h2>
          </div>
          <p className="mt-1.5 text-[12px] leading-5 text-white/40">
            {tr("Passwords are hashed with bcrypt and stored in your D1 database. Minimum 8 characters.")}
          </p>
          <form onSubmit={changePassword} className="mt-4 space-y-3.5">
            <Field label={tr("Current password")}>
              <input
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
                required
                className={inputClass}
              />
            </Field>
            <Field label={tr("New password")}>
              <input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
                required
                className={inputClass}
              />
            </Field>
            <Field label={tr("Confirm new password")}>
              <input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
                required
                className={inputClass}
              />
            </Field>
            <button type="submit" disabled={saving} className={primaryButton}>
              {saving ? (
                <>
                  <Loader2 size={14} className="animate-spin" aria-hidden />
                  {tr("Updating…")}
                </>
              ) : (
                tr("Update Password")
              )}
            </button>
          </form>
        </section>

        <section className="rounded-2xl border border-white/10 bg-[#121214] p-5">
          <div className="flex items-center gap-2">
            <ShieldCheck size={15} className="text-emerald-300" aria-hidden />
            <h2 className="text-[14px] font-bold text-white">{tr("Session")}</h2>
          </div>
          <p className="mt-1.5 text-[12px] leading-5 text-white/40">
            {tr("Password-only sign-in. Admin sessions last 12 hours and are stored in an HttpOnly cookie that the Worker verifies on every")} <code>/admin/*</code> {tr("page and API request.")}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void logout()}
              disabled={loggingOut}
              className={ghostButton}
            >
              {loggingOut ? (
                <Loader2 size={14} className="animate-spin" aria-hidden />
              ) : (
                <LogOut size={14} aria-hidden />
              )}
              {tr("Log Out")}
            </button>
          </div>
        </section>
      </div>
    </AdminShell>
  );
}
