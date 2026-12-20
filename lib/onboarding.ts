import type { DashboardData, DashboardDevice, DashboardSubscription } from './useDashboard';

/* =========================================================================
 * STEA VPN — Premium Focus Tour (Onboarding V2, Parts 1–43)
 *
 * Central state engine.  All customer-facing "what do I do next?" decisions
 * live here so every page derives the same answer.  Backend / dashboard /
 * provisioning logic remain the source of truth; this module only arranges
 * the display decisions.
 *
 * Four customer-facing stages (shown in progress cards):
 *   1. Add Device
 *   2. Prepare VPN
 *   3. Install
 *   4. Connect
 *
 * Account/subscription readiness appear as prerequisite check-marks that are
 * already completed before the 1–4 customer journey begins, so progress
 * never shows "3/4" while the UI still says "Add device".
 * ======================================================================= */

/**
 * FINAL CONNECTION STATE FIX — centralized handshake freshness rule.
 *
 * WireGuard "Connected" = the customer's live VPN node recently observed a
 * completed handshake via the runtime peer inventory, and that observation
 * happened no more than WG_HANDSHAKE_FRESH_SECONDS seconds ago.
 *
 * WireGuard normally rekeys every 120s; 180s gives a 60s grace so transient
 * client-sleep / NAT-idle gaps don't flash "disconnected".
 *
 * NOT SUFFICIENT (must never mark onboarding complete from these alone):
 *   - device.status = 'active'                (device record ok)
 *   - peer.status = 'active'                  (peer row exists)
 *   - profileStatus = 'ready'                 (config was delivered)
 *   - latestMetricsAt != null                 (historical counters, stale ok)
 */
export const WG_HANDSHAKE_FRESH_SECONDS = 180;

export function isRecentHandshakeSeconds(
  latestHandshakeSeconds: unknown,
  threshold: number = WG_HANDSHAKE_FRESH_SECONDS,
): boolean {
  // IMPORTANT: null/undefined/empty/object → NOT connected. Do NOT coerce
  // through Number() because Number(null)=0, Number('')=0, Number([])=0 mean
  // "just connected" and would falsely complete onboarding.
  if (latestHandshakeSeconds === null || latestHandshakeSeconds === undefined) return false;
  if (typeof latestHandshakeSeconds === 'boolean') return false;
  if (typeof latestHandshakeSeconds === 'object') return false; // {} or []
  if (typeof latestHandshakeSeconds === 'string') {
    const s = latestHandshakeSeconds.trim();
    if (s === '') return false;
    if (!/^-?\d+(?:\.\d+)?$/.test(s)) return false;
  }
  const n = Number(latestHandshakeSeconds);
  if (!Number.isFinite(n)) return false;
  if (n < 0) return false;
  return n <= Math.max(0, Number(threshold) || 0);
}

export type OnboardingStepId =
  | 'prerequisite_subscription'        // no active subscription — point to pricing/trial
  | 'device_limit'                     // slots exhausted (Part 27)
  | 'journey_add_device'               // 1 of 4
  | 'journey_device_name'              // add-device modal → name
  | 'journey_platform_select'          // add-device modal → platform
  | 'journey_create_device'            // add-device modal → submit
  | 'journey_prepare_vpn'              // 2 of 4 — waiting (no target)
  | 'journey_retry_setup'              // 2 of 4 — provisioning failed → retry
  | 'journey_pick_server'              // 2 of 4 → server prepare button
  | 'journey_install'                  // 3 of 4 → show QR / download (Part 15)
  | 'journey_connect'                  // 4 of 4 → "finish connecting"
  | 'complete';                        // telemetry connected

/**
 * Guided target names match `data-onboarding-target="…"` attributes mounted
 * on real page elements by each screen.  One target = one spotlight at a
 * time.  Target 'none' means waiting state (no clickable glow, use tour card).
 */
export type GuidedTarget =
  // Dashboard overview
  | 'dashboard_devices'
  | 'dashboard_servers'
  // Devices page (top bar is not a tour target → header variant disabled so empty state is the ONE target)
  | 'devices_add'
  | 'devices_add_header'
  | 'devices_refresh'
  | 'devices_servers'     // VPN Setup CTA on every row
  // Add-device modal (three-step, single glow at a time → Part 12)
  | 'add_device_name'
  | 'add_device_platform'
  | 'add_device_create'
  // Servers page (stage 2 → 3 transitions)
  | 'servers_prepare'
  | 'servers_connect'        // NEW: single primary Connect to VPN CTA on device card (opens modal)
  | 'servers_qr'
  | 'servers_download'
  | 'servers_download_file'
  | 'servers_appstore'
  | 'servers_playstore'
  // Legacy ServerCenter names (keep for compatibility)
  | 'server_prepare'
  | 'server_retry'
  | 'server_qr'
  | 'server_download'
  | 'guide_help'
  | `device_${string}_download`
  | 'none';

export const ONBOARDING_TARGETS = {
  dashboardDevices: 'dashboard_devices',
  dashboardServers: 'dashboard_servers',
  devicesAdd: 'devices_add',
  devicesAddHeader: 'devices_add_header',
  devicesRefresh: 'devices_refresh',
  devicesServers: 'devices_servers',
  addDeviceName: 'add_device_name',
  addDevicePlatform: 'add_device_platform',
  addDeviceCreate: 'add_device_create',
  serversPrepare: 'servers_prepare',
  serversConnect: 'servers_connect',
  serversQr: 'servers_qr',
  serversDownload: 'servers_download',
  serversDownloadFile: 'servers_download_file',
  serversAppstore: 'servers_appstore',
  serversPlaystore: 'servers_playstore',
  serverPrepare: 'server_prepare',
  serverRetry: 'server_retry',
  serverQr: 'server_qr',
  serverDownload: 'server_download',
  guideHelp: 'guide_help',
  none: 'none',
} as const satisfies Record<string, GuidedTarget>;

export type JourneyStageStatus = 'done' | 'current' | 'pending' | 'waiting' | 'blocked';

export type JourneyStep = { id: 'add' | 'prepare' | 'install' | 'connect'; label: string; status: JourneyStageStatus };

export type OnboardingStage = 'add' | 'prepare' | 'install' | 'connected' | 'blocked' | 'inactive';

export type OnboardingStep = {
  id: OnboardingStepId;
  /**
   * target for the Focus Tour spotlight.  `none` = waiting state, no clickable
   * element should glow (tour card stays visible with spinner).
   */
  target: GuidedTarget;
  /** Short title shown in tour popover (Part 8). */
  title: string;
  /** Supporting 1–2 line explanation — canonical body field. */
  body: string;
  /** Alias of `body` kept for page-level UI convenience so consumers don't
   *  need to write `step.description || step.body`. */
  description: string;
  /** Which customer-journey stage the step is in — useful for quick filters
   *  that render success cards or waiting spinners in page components. */
  stage: OnboardingStage;
  /** Optional CTA label for progress / help; does not duplicate the real button. */
  ctaLabel?: string;
  /** Optional destination when the current step needs a cross-page jump. */
  href?: string;
  /** Customer journey 4-stage view (Part 31). */
  journey: {
    currentIndex: number;           // 0..3 — which of the 4 stages is "current"
    total: 4;
    steps: JourneyStep[];
    /** Prerequisites rendered as completed chip-row above the journey. */
    prerequisites: Array<{ id: 'account' | 'subscription' | 'trial_claim'; label: string; done: boolean; hint?: string }>;
  };
  /** True when the 4-stage customer journey is fully finished. */
  complete: boolean;
  /**
   * True when a step must not auto-prompt an overlay because the user has
   * hit a non-setup blocker (expired plan, device limit).
   */
  blocked?: boolean;
};

export type OnboardingInput = {
  dashboard: DashboardData | null | undefined;
  profileComplete?: boolean | null;
  /** Server profiles as seen by the currently open ServerCenter. */
  serverProfiles?: Array<{ profileStatus?: string | null; status?: string | null }>;
  /** Current browser route pathname, used to choose between cross-page targets. */
  pathname?: string;
  /** Open Add Device modal state supplied by the Devices page. */
  deviceModal?: { open: boolean; deviceName: string; platformSelected: boolean };
  /** Platform associated with the primary device (for install→QR vs download). */
  primaryPlatform?: string | null | undefined;
};

const ACTIVE_SUBSCRIPTION_STATUSES = new Set(['active', 'trialing']);
const EXPIRED_OR_INACTIVE = new Set(['expired', 'cancelled', 'inactive', 'past_due']);
const TRIAL_PLAN_CODES = new Set(['free_trial', 'trial', 'free-trial']);

function lower(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

function isActiveSubscription(sub: DashboardSubscription | null | undefined): boolean {
  return Boolean(sub && ACTIVE_SUBSCRIPTION_STATUSES.has(lower(sub.status)));
}

function isTrialSubscription(sub: DashboardSubscription | null | undefined): boolean {
  return Boolean(
    sub &&
      (TRIAL_PLAN_CODES.has(lower(sub.plan_code)) ||
        lower((sub as Record<string, unknown>)?.plan_name).includes('trial')),
  );
}

function activeDevices(devices: DashboardDevice[] | undefined): DashboardDevice[] {
  return (devices || []).filter((device) => lower(device.status) !== 'revoked');
}

function countUsedSlots(devices: DashboardDevice[] | undefined): number {
  return (devices || []).filter((device) => {
    const status = lower(device.status);
    return status === 'active' || status === 'pending';
  }).length;
}

function deviceReady(device: DashboardDevice): boolean {
  const d = device as Record<string, unknown>;
  const activePeerCount = Number(d.activePeerCount ?? d.active_peer_count ?? 0);
  const peerStatus = lower(device.peerStatus ?? d.peer_status ?? '');
  if (activePeerCount > 0 || Boolean(d.hasActivePeer ?? d.has_active_peer)) {
    return lower(device.status) === 'active';
  }
  return (
    lower(device.status) === 'active' &&
    peerStatus === 'active' &&
    Boolean(device.peerId ?? d.peer_id ?? d.nodeCode ?? d.node_code)
  );
}

/**
 * FINAL CONNECTION STATE FIX — device connected = REAL handshake.
 *
 * Onboarding must NOT complete merely because historical metrics exist.
 * False "Connected" is worse than waiting — customers disconnect without
 * being aware, lose trust, and support tickets spike.
 *
 * Source of truth: latestHandshakeSeconds (seconds age of most recent
 * completed WireGuard handshake reported by the live node's peer
 * inventory) OR the hasRecentHandshake flag pre-computed on the backend.
 *
 * latestMetricsAt / latest_metrics_at are historical byte counters and are
 * DELIBERATELY NOT used as proof of current connection.
 */
function deviceConnected(device: DashboardDevice): boolean {
  if (!deviceReady(device)) return false;
  const d = device as Record<string, unknown>;

  // Strongest signal: backend pre-computed flag from runtime peer inventory.
  if (d.hasRecentHandshake === true) return true;

  // Fallback: evaluate raw seconds age directly against the freshness window.
  const handshakeAge = d.latestHandshakeSeconds ?? d.latest_handshake_seconds;
  if (isRecentHandshakeSeconds(handshakeAge)) return true;

  return false;
}

function hasUsablePlatform(device: DashboardDevice): boolean {
  const platform = lower(device.platform);
  return Boolean(platform && platform !== 'other' && platform !== 'device');
}

function isMobilePlatform(platform: string | null | undefined): boolean {
  const p = lower(platform);
  return p.includes('iphone') || p.includes('ipad') || p.includes('android') || p === 'ios';
}

function hasProfileReady(input: OnboardingInput, devices: DashboardDevice[]): boolean {
  if ((input.serverProfiles || []).some((profile) => lower(profile.profileStatus || profile.status) === 'ready')) {
    return true;
  }
  return devices.some(deviceReady);
}

function hasPendingProvisioning(input: OnboardingInput, devices: DashboardDevice[]): boolean {
  return (
    devices.some((device) =>
      ['pending', 'processing'].includes(lower((device as Record<string, unknown>).provisioningStatus || device.status)),
    ) ||
    (input.serverProfiles || []).some((profile) =>
      ['pending', 'processing'].includes(lower(profile.profileStatus || profile.status)),
    )
  );
}

function hasProvisioningFailure(input: OnboardingInput, devices: DashboardDevice[]): boolean {
  return (
    devices.some((device) => lower((device as Record<string, unknown>).provisioningStatus || device.status) === 'failed') ||
    (input.serverProfiles || []).some((profile) => lower(profile.profileStatus || profile.status) === 'failed')
  );
}

/**
 * Build the customer journey view.  `stageIndex` drives which of the 4
 * customer-visible stages is highlighted now, with separate `waiting` and
 * `blocked` sub-states used by the progress cards (Part 9 / Part 31).
 */
function journey(stageIndex: 0 | 1 | 2 | 3, state: JourneyStageStatus = 'current'): OnboardingStep['journey'] {
  const base: JourneyStep[] = [
    { id: 'add', label: 'Install VPN', status: 'pending' },
    { id: 'prepare', label: 'Prepare VPN', status: 'pending' },
    { id: 'install', label: 'Install & Connect', status: 'pending' },
    { id: 'connect', label: 'Connected', status: 'pending' },
  ];
  for (let i = 0; i < 4; i++) {
    base[i].status = i < stageIndex ? 'done' : i === stageIndex ? state : 'pending';
  }
  return {
    currentIndex: stageIndex,
    total: 4,
    steps: base,
    prerequisites: [
      { id: 'account', label: 'Account ready', done: true },
      { id: 'subscription', label: 'Plan active', done: true },
    ],
  };
}

/**
 * Blocked-journey helper — when subscription/plan isn't active or device
 * limit is reached we still show the progress bar to orient users, but the
 * highlighted stage is blocked (not an active tour target).
 */
function blockedJourney(reason: 'subscription' | 'limit'): OnboardingStep['journey'] {
  const steps: JourneyStep[] = [
    { id: 'add', label: 'Add Device', status: reason === 'limit' ? 'blocked' : 'pending' },
    { id: 'prepare', label: 'Prepare VPN', status: 'pending' },
    { id: 'install', label: 'Install & Connect', status: 'pending' },
    { id: 'connect', label: 'Connected', status: 'pending' },
  ];
  return {
    currentIndex: reason === 'limit' ? 0 : -1 as unknown as 0,
    total: 4,
    steps,
    prerequisites: [
      { id: 'account', label: 'Account ready', done: true },
      {
        id: 'subscription',
        label: 'Plan active',
        done: reason === 'limit',
        hint: reason === 'subscription' ? 'Choose a plan or renew to continue setup.' : undefined,
      },
    ],
  };
}

/**
 * Pure function: given dashboard + current route + optional modal context,
 * return the single onboarding step the UI should honour right now.
 *
 * Rules honoured (by Part number):
 *   - 27  max_devices reached → device_limit target, never guide Add Device
 *   - 28  expired / inactive sub → stop setup tour, direct to plan action
 *   - 29  already connected → complete; no overlay/glow
 *   -  9  truthful 4-stage journey: Add → Prepare → Install → Connect
 *   - 30  simple copy (no robotic "Step 1 — Add this device" phrasing)
 */
function deriveOnboardingStepInner(input: OnboardingInput): Omit<OnboardingStep, 'description' | 'stage'> {
  const data = input.dashboard;
  const sub = data?.subscription ?? null;
  const devices = activeDevices(data?.devices);
  const usedDevices = countUsedSlots(devices);
  const maxDevices = Math.max(1, Number(sub?.max_devices ?? 1));

  // --- Prerequisite: subscription must be alive.
  if (!isActiveSubscription(sub)) {
    const trialOrder = (data?.orders || []).some(
      (order) =>
        lower(order.plan_code).includes('trial') ||
        lower((order as Record<string, unknown>).plan_name).includes('trial'),
    );
    // Was a trial subscription that has now expired → explicitly tell user.
    const expired = sub && EXPIRED_OR_INACTIVE.has(lower(sub.status));
    return {
      id: 'prerequisite_subscription',
      target: ONBOARDING_TARGETS.guideHelp,
      title: expired ? 'Free trial ended' : trialOrder ? 'Choose a plan' : 'Start a free trial',
      body: expired
        ? 'Your trial has ended. Choose a plan to add devices and connect.'
        : trialOrder
          ? 'Activate a plan to prepare your VPN setup.'
          : 'Claim your free trial to add a device and get connected.',
      ctaLabel: expired ? 'View Plans' : trialOrder ? 'Choose Plan' : 'Start Free Trial',
      href: expired ? '/pricing' : trialOrder ? '/pricing' : '/trial',
      journey: blockedJourney('subscription'),
      complete: false,
      blocked: true,
    };
  }

  // --- Stage 1: Install STEA VPN → point to /dashboard/servers
  if (devices.length === 0) {
    return {
      id: 'journey_add_device',
      target: ONBOARDING_TARGETS.dashboardServers,
      title: 'Install STEA VPN',
      body: 'Create a fresh install link for each phone or computer you set up.',
      ctaLabel: 'Install STEA VPN',
      href: '/dashboard/servers',
      journey: journey(0),
      complete: false,
    };
  }

  // --- Stage 2: have device(s).  Primary is the first non-revoked that is
  // still actionable (oldest pending → first ready → first non-connected).
  // Reordered intentionally so telemetry-connected wins downstream in stage 4.
  const pendingDevice = devices.find((d) =>
    ['pending', 'processing'].includes(lower((d as Record<string, unknown>).provisioningStatus || d.status)),
  );
  const failedDevice = devices.find((d) =>
    lower((d as Record<string, unknown>).provisioningStatus || d.status) === 'failed',
  );
  const readyDevice = devices.find(deviceReady);
  const primaryDevice =
    devices.find((d) => deviceConnected(d)) || readyDevice || pendingDevice || failedDevice || devices[0];

  // --- Part 29: returning connected user → complete, no tour.
  if (devices.some(deviceConnected)) {
    return {
      id: 'complete',
      target: ONBOARDING_TARGETS.none,
      title: 'You’re protected',
      body: 'STEA VPN is connected and running.',
      journey: {
        currentIndex: 3,
        total: 4,
        steps: journey(3).steps.map((item) => ({ ...item, status: 'done' as const })),
        prerequisites: journey(3).prerequisites,
      },
      complete: true,
    };
  }

  // Stage 2: provisioning pending → "Preparing your VPN…".  No clickable target.
  if (pendingDevice || hasPendingProvisioning(input, devices)) {
    return {
      id: 'journey_prepare_vpn',
      target: 'none',
      title: 'Preparing your VPN…',
      body: 'We’re creating your secure connection. This usually takes less than a minute. No action needed.',
      journey: journey(1, 'waiting'),
      complete: false,
    };
  }

  // Stage 2 (failure): provisioning failed → highlight Retry only.
  if (failedDevice || hasProvisioningFailure(input, devices)) {
    return {
      id: 'journey_retry_setup',
      target: ONBOARDING_TARGETS.serverRetry,
      title: 'Setup needs attention',
      body: 'We couldn’t finish preparing your VPN. Retry setup to continue.',
      ctaLabel: 'Retry Setup',
      href: `/dashboard/servers?device=${primaryDevice?.id ?? ''}`,
      journey: journey(1, 'blocked'),
      complete: false,
      blocked: true,
    };
  }

  // Stage 2 → 3 transition:
  //   - No server profiles created yet → pick server (Get VPN Setup) target.
  //   - Server profiles ready → Install & Connect (stage 3).
  if (!hasProfileReady(input, devices)) {
    const path = lower(input.pathname);
    const onServersPage = path.includes('/dashboard/servers');
    if (onServersPage) {
      return {
        id: 'journey_pick_server',
        target: ONBOARDING_TARGETS.serversPrepare,
        title: 'Prepare your VPN',
        body: 'Choose a server location and we’ll build your secure configuration.',
        journey: journey(1),
        complete: false,
      };
    }
    return {
      id: 'journey_pick_server',
      target: ONBOARDING_TARGETS.dashboardServers,
      title: 'Your VPN is ready',
      body: 'Finish setup on your device. We’ll take you to the correct server workflow.',
      ctaLabel: 'VPN Setup',
      href: `/dashboard/servers?device=${primaryDevice?.id ?? ''}`,
      journey: journey(1),
      complete: false,
    };
  }

  // Stage 3: Profiles ready.  Install/connect — one target only, chosen by
  // platform (QR for mobile, download for desktop).
  const platform = input.primaryPlatform ?? primaryDevice?.platform ?? '';
  const mobile = isMobilePlatform(platform);
  const target: GuidedTarget = mobile ? ONBOARDING_TARGETS.serversQr : ONBOARDING_TARGETS.serversDownload;
  const path = lower(input.pathname);
  if (!path.includes('/dashboard/servers')) {
    return {
      id: 'journey_install',
      target: ONBOARDING_TARGETS.dashboardServers,
      title: 'Your VPN is ready',
      body: 'Finish setup on this device. We’ll show you the install instructions.',
      ctaLabel: 'VPN Setup',
      href: `/dashboard/servers?device=${primaryDevice?.id ?? ''}`,
      journey: journey(2),
      complete: false,
    };
  }
  return {
    id: 'journey_install',
    target,
    title: mobile ? 'Scan to install' : 'Install & connect',
    body: mobile
      ? 'Scan this QR code with the WireGuard app on your phone.'
      : 'Download the setup file and import it in your VPN app.',
    journey: journey(2),
    complete: false,
  };
}

/**
 * Public wrapper: normalises the onboarding step, guarantees the
 * `description` and `stage` convenience fields are populated, and ensures
 * every return is assignable to `OnboardingStep`.  The internal decisions
 * live in `deriveOnboardingStepInner` so we don't patch 16+ return sites.
 */
export function deriveOnboardingStep(input: OnboardingInput): OnboardingStep {
  const raw = deriveOnboardingStepInner(input);
  const stage: OnboardingStage = (() => {
    if (raw.blocked) return 'blocked';
    if (raw.complete) return 'connected';
    switch (raw.journey.currentIndex) {
      case 0: return 'add';
      case 1: return 'prepare';
      case 2: return 'install';
      case 3: return raw.complete ? 'connected' : 'add';
      default: return 'inactive';
    }
  })();
  return {
    ...raw,
    description: raw.body,
    stage,
  };
}

/* =========================================================================
 * Tour preference helpers (Parts 17–18).
 *   - UI dismissal is stored ONLY in localStorage (never mutates backend).
 *   - "Skip/Close" does NOT mark technical progress complete (Part 39).
 *   - Provides a way to resume the guide via `resumeTour()`.
 * ======================================================================= */

export const ONBOARDING_TOUR_KEY = 'stea_vpn_onboarding_v3_dismissed';
export const ONBOARDING_SUCCESS_SEEN_KEY = 'stea_vpn_onboarding_v3_success_seen';

export function isTourDismissedSync(): boolean {
  try {
    return Boolean(typeof window !== 'undefined' && window.localStorage.getItem(ONBOARDING_TOUR_KEY));
  } catch {
    return false;
  }
}

export function dismissTourSync(): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(ONBOARDING_TOUR_KEY, '1');
  } catch {
    /* ignore storage errors (Safari private mode, quota, etc.) */
  }
}

export function resumeTourSync(): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.removeItem(ONBOARDING_TOUR_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Returns true when the interactive Focus Tour overlay should auto-show for
 * the given step right now.  Factors:
 *   - step must not be complete or blocked / awaiting prerequisites.
 *   - user has not dismissed the guide (Part 18).
 *   - a returning configured user should not see the guide (Part 29).
 */
export function shouldAutoShowTour(step: OnboardingStep | null | undefined): boolean {
  if (!step || step.complete || step.blocked) return false;
  if (step.target === 'none' && step.id !== 'journey_prepare_vpn') return false;
  try {
    if (typeof window !== 'undefined' && window.localStorage.getItem(ONBOARDING_TOUR_KEY)) return false;
  } catch {
    /* no-op */
  }
  return true;
}

/** Convenience helper to map target → data attribute string used in DOM. */
export function targetAttr(target: GuidedTarget): { 'data-onboarding-target': GuidedTarget } {
  return { 'data-onboarding-target': target };
}
