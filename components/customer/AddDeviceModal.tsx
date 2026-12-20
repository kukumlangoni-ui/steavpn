'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Check, Loader2, Smartphone } from 'lucide-react';
import { Modal } from '@/components/customer/DashboardUi';
import { GuidedAction } from '@/components/onboarding/GuidedAction';
import { createDeviceRequest } from '@/lib/devices';
import { deriveOnboardingStep, type OnboardingStep } from '@/lib/onboarding';
import { useDashboard } from '@/lib/useDashboard';

type PlatformOption = {
  id: string;
  label: string;
  hint: string;
  kind: 'mobile' | 'desktop' | 'router' | 'other';
  icon: string;
};

const PLATFORMS: PlatformOption[] = [
  { id: 'ios', label: 'iPhone / iPad', hint: 'iOS 15+', kind: 'mobile', icon: 'iOS' },
  { id: 'macos', label: 'Mac', hint: 'macOS 12+', kind: 'desktop', icon: 'macOS' },
  { id: 'android', label: 'Android', hint: 'Android 9+', kind: 'mobile', icon: 'Android' },
  { id: 'windows', label: 'Windows', hint: 'Windows 10+', kind: 'desktop', icon: 'Windows' },
  { id: 'linux', label: 'Linux', hint: 'Ubuntu, Debian, Fedora…', kind: 'desktop', icon: 'Linux' },
  { id: 'router', label: 'Router', hint: 'GL.iNet, Mikrotik…', kind: 'router', icon: 'Router' },
];

export type AddDeviceModalProps = {
  trigger: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  onCreated?: (result: { id: string; platform: string; name: string }) => void;
};

function useOnboarding() {
  const dashboard = useDashboard();
  const data = dashboard.data;
  return useMemo<OnboardingStep>(() => deriveOnboardingStep({
    dashboard: data,
    profileComplete: null,
    pathname: '/dashboard/devices',
    primaryPlatform: null,
  }), [data]);
}

export function AddDeviceModal({
  trigger,
  open: controlledOpen,
  onOpenChange,
  disabled,
  onCreated,
}: AddDeviceModalProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (next: boolean) => {
    if (controlledOpen === undefined) setInternalOpen(next);
    onOpenChange?.(next);
  };
  const onboarding = useOnboarding();

  const [name, setName] = useState('');
  const [platformId, setPlatformId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const justCreatedRef = useRef<{ id: string; name: string; platform: string } | null>(null);

  const selected = PLATFORMS.find((p) => p.id === platformId) || null;
  const canSubmit = Boolean(name.trim()) && Boolean(selected) && !submitting && !disabled;

  // Reset whenever the modal opens fresh so "resume tour" doesn't keep stale values.
  useEffect(() => {
    if (open) {
      setName('');
      setPlatformId(null);
      setError(null);
      setSubmitting(false);
    }
  }, [open]);

  const submit = async () => {
    if (!canSubmit || !selected) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await createDeviceRequest({
        name: name.trim(),
        platform: selected.id,
      });
      const created = {
        id: String(res?.id || String(Math.random())),
        name: name.trim(),
        platform: selected.id,
      };
      justCreatedRef.current = created;
      onCreated?.(created);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add your device right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      trigger={
        <span className={disabled ? 'inline-flex' : ''}>
          {trigger}
        </span>
      }
      open={open}
      onOpenChange={setOpen}
      title="Add your device"
      subtitle="Give it a short name and pick the kind of device you want to protect."
      size="md"
      closeLabel="Close"
    >
      <div className="space-y-4">
        {/* NAME — target `add_device_name` */}
        <GuidedAction step={onboarding} target="add_device_name" form>
          <div>
            <label htmlFor="stea-add-device-name" className="mb-1.5 block text-xs font-black uppercase tracking-[0.12em] text-white/60">
              Device name
            </label>
            <input
              id="stea-add-device-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && canSubmit) {
                  e.preventDefault();
                  void submit();
                }
              }}
              placeholder="e.g. Aisha's iPhone"
              className="block min-h-11 w-full rounded-xl border border-white/10 bg-white/[0.035] px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-stea-primary/40 focus:outline-none"
              data-onboarding-target="add_device_name"
              autoComplete="off"
              aria-describedby={onboarding.target === 'add_device_name' ? 'tour-popover-body' : undefined}
            />
            <p className="mt-1 text-[11px] text-white/40">
              Letters, numbers and spaces only — no personal information required.
            </p>
          </div>
        </GuidedAction>

        {/* PLATFORM — target `add_device_platform` once name is non-empty. */}
        <GuidedAction
          step={onboarding}
          target="add_device_platform"
          // Only activate glow on the whole selection grid when the tour says
          // "platform".  Keep name glowing until there's a name.
        >
          <div data-onboarding-target="add_device_platform">
            <p className="mb-1.5 block text-xs font-black uppercase tracking-[0.12em] text-white/60">
              Platform
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              {PLATFORMS.map((platform) => {
                const active = platform.id === platformId;
                return (
                  <button
                    type="button"
                    key={platform.id}
                    onClick={() => setPlatformId(platform.id)}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                      active
                        ? 'border-emerald-400/40 bg-emerald-400/10 shadow-stea-sm'
                        : 'border-white/10 bg-white/[0.03] hover:border-stea-primary/35'
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-black text-white">{platform.label}</span>
                      <span className="block truncate text-[11px] text-white/45">{platform.hint}</span>
                    </span>
                    {active ? (
                      <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-200">
                        <Check size={14} />
                      </span>
                    ) : (
                      <span className="inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-white/[0.04] text-[10px] font-extrabold uppercase tracking-[0.1em] text-white/45">
                        {platform.icon.slice(0, 3)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </GuidedAction>

        {/* ERROR */}
        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-200">
            <p className="font-bold">Something went wrong</p>
            <p className="mt-0.5 text-rose-200/80">{error}</p>
          </div>
        )}

        {/* CREATE — target `add_device_create` once both are set. */}
        <GuidedAction step={onboarding} target="add_device_create">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-white/50">
              {submitting
                ? 'Registering device…'
                : canSubmit
                  ? `Tap Create to set up ${name.trim()}.`
                  : 'Complete the fields above.'}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="min-h-11 rounded-xl border border-white/10 bg-white/[0.035] px-4 text-xs font-bold text-white/65 transition hover:border-rose-500/30 hover:text-rose-200"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!canSubmit}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-stea-primary px-4 text-sm font-bold text-white transition hover:bg-stea-primary-hover disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/45"
                data-onboarding-target="add_device_create"
                aria-describedby={onboarding.target === 'add_device_create' ? 'tour-popover-body' : undefined}
              >
                {submitting ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    Creating…
                  </>
                ) : (
                  <>
                    <Smartphone size={15} />
                    Create device
                  </>
                )}
              </button>
            </div>
          </div>
        </GuidedAction>
      </div>
    </Modal>
  );
}

export default AddDeviceModal;
