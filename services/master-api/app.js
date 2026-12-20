const express = require('express');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const { z } = require('zod');
const crypto = require('node:crypto');
const multer = require('multer');
const Stripe = require('stripe');
const DodoPayments = require('dodopayments');
const QRCode = require('qrcode');
const { ADMIN_ROLES } = require('./auth');
const { calculateExpiryDate, TRIAL_DURATION_HOURS } = require('./config');
const { createRepositories } = require('./repositories');
const { createNodeAuthMiddleware, generateNodeToken, hashRawToken } = require('./src/nodeAuth');
const referral = require('./src/referral');
const {
  ensureEncryptionKey,
  encryptProfileMaterial,
  readCachedWireGuardConfig,
} = require('./src/profileCrypto');
const createAdminCleanup = require('./src/adminCleanup');
const { parseWireGuardConfig, buildSingBoxSubscription, buildMihomoSubscription } = require('./src/wireguardProfile');
const {
  validateTokenShape,
  evaluateAccess,
  selectPrimaryPeer,
  peerBelongsToSubscription,
} = require('./src/subscriptionAccessPolicy');
const { toStripeMinorUnits } = require('./src/money');
const {
  resolveCountryFromRequest,
  resolveCustomerCurrency,
  currencyForCountry,
  SUPPORTED_CURRENCIES,
  stripeSupportedCurrencyList,
} = require('./src/localization');
const { getFxRate, getFxRateInfo } = require('./src/fxRates');
const { roundForCommerce } = require('./src/commercialRounding');
const {
  formatMoney,
  currencySymbol: symbolForCurrency,
} = require('./src/formatMoney');
const {
  computeNodeHealthState,
  isNodeEligibleForCustomers,
  evaluateVpnNode,
  recommendNode,
  safeNodeFields,
  classifyProfileStatus,
  classifyServerStatus,
  formatProfileDisplayName,
  formatProfileTunnelName,
  formatConfigFilename,
  formatProfileUiName,
} = require('./multiServerVpn');
const BASE_CURRENCY = 'CNY';
const PRICING_VERSION = 'v1-fx-rounded';

/* ========================================================================
 * Connection-state — strict handshake semantics (FINAL CONNECTION STATE FIX)
 * ========================================================================
 *
 * CONNECTED = a REAL, RECENT WireGuard handshake has been observed by the
 * live VPN node. Never derived from:
 *   - peer status === 'active'                (only means peer row exists)
 *   - device status === 'active'              (only means registration ok)
 *   - latestMetricsAt is non-null             (historical bytes; could be stale)
 *   - profileStatus === 'ready'               (config was delivered)
 *
 * Single source of truth: nodeRuntimeState peer inventory's
 * latestHandshakeSeconds reported by the actual running wg0 on the node.
 * ====================================================================== */

/** WireGuard typically rekeys every 2 minutes; 180s gives a 60s grace. */
const WG_HANDSHAKE_FRESH_SECONDS = 180;

/**
 * Centralized predicate: is this peer currently connected based on the
 * seconds-since-last-handshake reported by the live node?
 *
 * latestHandshakeSeconds semantics (per WireGuard `wg show json` and the
 * STEA node agent):
 *   - null / undefined → no handshake ever or data unavailable
 *   - negative number → no completed handshake (wg uses -1 convention)
 *   - 0 → handshake happened within this second
 *   - N → N seconds since the most recent completed handshake
 *
 * @param {number|null|undefined} latestHandshakeSeconds
 * @param {number} [threshold] — override for tests only
 * @returns {boolean}
 */
function isRecentHandshakeSeconds(latestHandshakeSeconds, threshold = WG_HANDSHAKE_FRESH_SECONDS) {
  // IMPORTANT: Reject null/undefined/empty/object BEFORE calling Number(),
  // because Number(null) === 0, Number('') === 0, Number([]) === 0, and 0
  // means "a handshake occurred within the last second" — a real positive
  // signal. Treating "data absent" as 0 would falsely claim "just connected"
  // on every peer where nodeRuntimeState has no inventory entry — that is the
  // EXACT FALSE-CONNECTED production bug this fix eliminates.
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

/**
 * Look up the live peer inventory entry for a provisioned peer from the
 * in-memory runtime state map. The peer inventory is written by the node's
 * authenticated heartbeat payload (peerInventory[]).
 *
 * Correlation (safe, first match wins):
 *   1. inventory.id === peer.wg_peer_id (string compare) — the stable WireGuard
 *      public-key–less identifier the node uses internally.
 *   2. inventory.publicKey === peer.wg_public_key — fallback, works even if
 *      the node renumbers its internal peer id table.
 *
 * Returns the raw inventory entry or null. Caller must project ONLY safe
 * fields (handshake/rx/tx/observedAt) into customer responses.
 *
 * @param {{ node_id: number|string|null, wg_peer_id?: string|number|null, wg_public_key?: string|null }} peer
 * @returns {object|null} runtime peer inventory entry (or null)
 */
function resolvePeerRuntimeInventory(peer, nodeRuntimeState) {
  if (!peer) return null;
  const nid = Number(peer.node_id);
  if (!Number.isFinite(nid) || nid <= 0) return null;
  const runtime = nodeRuntimeState.get(nid);
  if (!runtime) return null;
  const inventory = Array.isArray(runtime.peerInventory) ? runtime.peerInventory : [];
  if (inventory.length === 0) return null;
  const wgPeerIdStr = peer.wg_peer_id == null ? null : String(peer.wg_peer_id);
  const pubKey = peer.wg_public_key ? String(peer.wg_public_key).trim() : null;
  for (let i = 0; i < inventory.length; i++) {
    const entry = inventory[i] || {};
    if (wgPeerIdStr && entry.id != null && String(entry.id) === wgPeerIdStr) return entry;
    if (pubKey && entry.publicKey && String(entry.publicKey).trim() === pubKey) return entry;
  }
  return null;
}

/**
 * Build the SAFE customer-facing connection-telemetry projection for a peer.
 *
 * NEVER include: private key, preshared key, node secret, full WireGuard
 * config, any value that could identify another user's device.
 *
 * @param {object} peer — vpn_wg_peers row (must contain ownership fields for
 *   validation by caller; this helper only projects runtime + basic state).
 * @returns {{
 *   latestHandshakeSeconds: number|null,
 *   rxBytes: number|null,
 *   txBytes: number|null,
 *   telemetryObservedAt: string|null,
 *   hasRecentHandshake: boolean,
 * }}
 */
function buildSafePeerTelemetry(peer, nodeRuntimeState) {
  const empty = {
    latestHandshakeSeconds: null,
    rxBytes: null,
    txBytes: null,
    telemetryObservedAt: null,
    hasRecentHandshake: false,
  };
  if (!peer) return empty;
  const runtime = Number(peer.node_id) ? nodeRuntimeState.get(Number(peer.node_id)) : null;
  const entry = resolvePeerRuntimeInventory(peer, nodeRuntimeState);
  if (!entry) {
    // Fall back to stored DB metrics (rx/tx only) — no handshake because DB
    // doesn't store latest_handshake_at directly. Use DB values so the
    // customer can see usage even when the node has no heartbeat in memory.
    const rx = peer.latest_rx_bytes != null ? Number(peer.latest_rx_bytes) : null;
    const tx = peer.latest_tx_bytes != null ? Number(peer.latest_tx_bytes) : null;
    const observedAt = peer.latest_metrics_at ? new Date(peer.latest_metrics_at).toISOString() : null;
    return {
      latestHandshakeSeconds: null,
      rxBytes: Number.isFinite(rx) ? rx : null,
      txBytes: Number.isFinite(tx) ? tx : null,
      telemetryObservedAt: observedAt || null,
      hasRecentHandshake: false,
    };
  }
  const rawHs = entry.latestHandshakeSeconds;

  let hs = null;
  if (
    rawHs !== null &&
    rawHs !== undefined &&
    typeof rawHs !== 'boolean' &&
    typeof rawHs !== 'object'
  ) {
    if (typeof rawHs === 'string') {
      const trimmed = rawHs.trim();
      if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
        const parsed = Number(trimmed);
        if (Number.isFinite(parsed) && parsed >= 0) hs = parsed;
      }
    } else {
      const parsed = Number(rawHs);
      if (Number.isFinite(parsed) && parsed >= 0) hs = parsed;
    }
  }

  const rx = entry.rxBytes == null ? null : Number(entry.rxBytes);
  const tx = entry.txBytes == null ? null : Number(entry.txBytes);

  let observedAt = null;
  let observationAgeSeconds = null;

  if (runtime && runtime.observedAt) {
    const observedMs = Date.parse(runtime.observedAt);

    if (Number.isFinite(observedMs)) {
      const rawObservationAgeSeconds = (Date.now() - observedMs) / 1000;

      // Allow only small clock skew. A timestamp more than 30 seconds
      // in the future is not trustworthy connection telemetry.
      if (rawObservationAgeSeconds >= -30) {
        observationAgeSeconds = Math.max(0, rawObservationAgeSeconds);
        observedAt = new Date(observedMs).toISOString();
      }
    }
  }

  // The node reports handshake age relative to runtime.observedAt.
  // Convert it to age relative to NOW so a stale runtime snapshot can
  // never remain falsely "Connected".
  const effectiveHandshakeSeconds =
    hs !== null && observationAgeSeconds !== null
      ? hs + observationAgeSeconds
      : null;

  return {
    latestHandshakeSeconds: effectiveHandshakeSeconds,
    rxBytes: Number.isFinite(rx) ? rx : null,
    txBytes: Number.isFinite(tx) ? tx : null,
    telemetryObservedAt: observedAt,
    hasRecentHandshake: isRecentHandshakeSeconds(effectiveHandshakeSeconds),
  };
}

/**
 * Aggregate a device-level "currently connected" signal from the device's
 * peers across every node. Returns the MOST RECENT handshake across all of
 * this device's peers, because a device can have at most one active tunnel
 * at a time in the current STEA single-selected-server UX.
 *
 * @param {Array<object>} peersOfDevice — vpn_wg_peers rows filtered to one device
 * @returns {{
 *   latestHandshakeSeconds: number|null,
 *   rxBytesTotal: number,
 *   txBytesTotal: number,
 *   telemetryObservedAt: string|null,
 *   hasRecentHandshake: boolean,
 * }}
 */
function aggregateDeviceTelemetry(peersOfDevice, nodeRuntimeState) {
  const out = {
    latestHandshakeSeconds: null,
    rxBytesTotal: 0,
    txBytesTotal: 0,
    telemetryObservedAt: null,
    hasRecentHandshake: false,
  };
  if (!Array.isArray(peersOfDevice) || peersOfDevice.length === 0) return out;
  let bestHandshake = null;
  let newestObserved = null;
  for (const peer of peersOfDevice) {
    const t = buildSafePeerTelemetry(peer, nodeRuntimeState);
    out.rxBytesTotal += Math.max(0, Number(t.rxBytes) || 0);
    out.txBytesTotal += Math.max(0, Number(t.txBytes) || 0);
    if (t.latestHandshakeSeconds != null) {
      if (bestHandshake == null || t.latestHandshakeSeconds < bestHandshake) {
        bestHandshake = t.latestHandshakeSeconds;
      }
    }
    if (t.telemetryObservedAt) {
      if (!newestObserved || new Date(t.telemetryObservedAt) > new Date(newestObserved)) {
        newestObserved = t.telemetryObservedAt;
      }
    }
    if (t.hasRecentHandshake) out.hasRecentHandshake = true;
  }
  out.latestHandshakeSeconds = bestHandshake;
  out.telemetryObservedAt = newestObserved;
  if (out.latestHandshakeSeconds != null) {
    out.hasRecentHandshake = isRecentHandshakeSeconds(out.latestHandshakeSeconds);
  }
  return out;
}

const credentialsSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(6).max(128),
});
const portalAccessSchema = z.object({
  email: z.string().email().max(254),
  password: z.string().min(6).max(128),
});
const adminResetCustomerPasswordSchema = z.object({
  password: z.string().min(6).max(128),
});
const passwordChangeSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(1).max(128),
});
/* ------------- MULTI-CURRENCY ORDER-CREATE VALIDATION (START) ------------- */
// The browser is allowed to ask for: planCode, billingPeriod, and an
// optional preferredCurrency / preferredCountry.  It NEVER sends price
// data.  The schema below is strict — unknown keys (e.g. the attacker
// sending amount / currency / price / amountMinor) are dropped entirely.
const orderCreateSchema = z.object({
  planCode: z.string().min(1).max(64),
  billingPeriod: z.enum(['trial', 'monthly', 'quarterly', 'yearly']),
  preferredCurrency: z.string().max(16).optional(),
  preferredCountry: z.string().max(8).optional(),
  customerNote: z.string().max(500).optional().nullable(),
}).strict();
/* -------------- MULTI-CURRENCY ORDER-CREATE VALIDATION (END) -------------- */
const paymentSubmitSchema = z.object({
  payerName: z.string().max(128).optional().nullable(),
  paymentReference: z.string().max(128).optional().nullable(),
  method: z.string().max(32).optional().default('manual_wechat'),
  proofStoragePath: z.string().max(255).optional().nullable(),
  proofOriginalName: z.string().max(255).optional().nullable(),
  proofMimeType: z.string().max(64).optional().nullable(),
  amountClaimed: z.coerce.number().positive().optional().nullable(),
});
const deviceCreateSchema = z.object({
  deviceName: z.string().min(1).max(128),
  platform: z.string().max(64).optional().nullable(),
});

const planCreateSchema = z.object({
  code: z.string().min(1).max(64),
  name: z.string().min(1).max(128),
  description: z.string().max(2000).optional().nullable(),
  shortDescription: z.string().max(255).optional().nullable(),
  bandwidthLimitGb: z.number().int().positive(),
  maxDevices: z.number().int().min(0),
  monthlyPrice: z.number().min(0),
  quarterlyPrice: z.number().min(0),
  yearlyPrice: z.number().min(0),
  currency: z.string().min(1).max(10).default('CNY'),
  isTrial: z.boolean().optional().default(false),
  trialDays: z.number().int().min(0).optional().default(0),
  featured: z.boolean().optional().default(false),
  badgeText: z.string().max(64).optional().nullable(),
  isActive: z.boolean().optional().default(true),
  sortOrder: z.number().int().optional().default(0),
});

const planUpdateSchema = planCreateSchema.partial().omit({ code: true });

const paymentMethodUpdateSchema = z.object({
  displayName: z.string().min(1).max(128).optional(),
  enabled: z.boolean().optional(),
  recipientName: z.string().max(128).optional().nullable(),
  instructions: z.string().max(2000).optional().nullable(),
  sortOrder: z.number().int().optional(),
});

const businessSettingsSchema = z.object({
  default_currency: z.string().max(10).optional(),
  payment_instructions: z.string().max(2000).optional(),
  payment_support_text: z.string().max(500).optional(),
  order_expiry_hours: z.string().max(10).optional(),
  trial_enabled: z.string().max(5).optional(),
  trial_duration_hours: z.string().max(10).optional(),
  checkout_notice: z.string().max(500).optional().nullable(),
}).strict();

const vpnSettingsSchema = z.object({
  provisioning_enabled: z.boolean().optional(),
  automatic_node_assignment: z.boolean().optional(),
  default_node_code: z.string().max(32).optional().nullable(),
  customer_device_registration_enabled: z.boolean().optional(),
  customer_qr_enabled: z.boolean().optional(),
  customer_config_download_enabled: z.boolean().optional(),
  usage_monitoring_enabled: z.boolean().optional(),
  auto_disable_expired: z.boolean().optional(),
  auto_disable_exhausted: z.boolean().optional(),
  heartbeat_online_seconds: z.coerce.number().int().min(10).max(600).optional(),
  heartbeat_offline_seconds: z.coerce.number().int().min(20).max(3600).optional(),
  provisioning_lease_seconds: z.coerce.number().int().min(20).max(600).optional(),
  provisioning_max_attempts: z.coerce.number().int().min(1).max(20).optional(),
  global_maintenance_mode: z.boolean().optional(),
}).strict();

const manualCustomerSchema = z.object({
  fullName: z.string().trim().min(2).max(160),
  email: z.union([z.string().email().max(254), z.literal('')]).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  whatsappNumber: z.string().trim().max(40).optional().nullable(),
  wechatId: z.string().trim().max(100).optional().nullable(),
  country: z.string().trim().max(100).optional().nullable(),
  preferredLanguage: z.enum(['en', 'zh-CN']).default('en'),

  mode: z.enum(['account', 'subscription', 'vpn']).default('vpn'),
  planId: z.coerce.number().int().positive().optional(),
  billingPeriod: z.enum(['monthly','quarterly','yearly','trial']).default('monthly'),
  expiresAt: z.string().optional().nullable(),
  bandwidthGb: z.coerce.number().min(0).optional(),

  paymentAmount: z.coerce.number().min(0).optional(),
  paymentCurrency: z.string().trim().min(2).max(8).optional().nullable(),
  paymentMethod: z.string().trim().max(32).optional().nullable(),

  deviceName: z.string().min(1).max(128).optional(),
  platform: z.string().max(64).optional().nullable(),
  nodeCode: z.string().max(32).optional().nullable(),
  adminNote: z.string().max(1000).optional().nullable(),
}).superRefine((v, ctx) => {
  const hasContact = Boolean(
    String(v.email || '').trim() ||
    String(v.phone || '').trim() ||
    String(v.whatsappNumber || '').trim() ||
    String(v.wechatId || '').trim()
  );

  if (!hasContact) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['phone'],
      message: 'Add at least one contact: phone, WhatsApp, WeChat or email.'
    });
  }
  if (v.mode !== 'account' && !v.planId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['planId'],
      message: 'Plan required.'
    });
  }
  if (v.mode === 'vpn' && !v.deviceName) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['deviceName'],
      message: 'Device name required.'
    });
  }
});

const manualVpnClientSchema = z.object({
  userId: z.coerce.number().int().positive(),
  subscriptionId: z.coerce.number().int().positive(),
  deviceName: z.string().min(1).max(128),
  platform: z.string().max(64).optional().nullable(),
  nodeCode: z.string().max(32).optional().nullable(),
});

const adminSubscriptionBandwidthSchema = z.object({
  gb: z.coerce.number().positive().max(100000),
});

const adminSubscriptionPlanSchema = z.object({
  planId: z.coerce.number().int().positive(),
});

const adminSubscriptionExtendSchema = z.object({
  months: z.coerce.number().int().min(1).max(36),
});

const adminSubscriptionExpirySchema = z.object({
  expiresAt: z.string().min(1),
});

const adminCustomerProfileSchema = z.object({
  fullName: z.string().max(160).optional().nullable(),
  email: z.string().email().max(254).optional(),
  phone: z.string().max(40).optional().nullable(),
  whatsappNumber: z.string().max(40).optional().nullable(),
  wechatId: z.string().max(100).optional().nullable(),
  country: z.string().max(100).optional().nullable(),
  customerClass: z.enum(['normal','vip','business','staff','test']).optional(),
  preferredLanguage: z.enum(['en','zh-CN']).optional(),
  adminNotes: z.string().max(5000).optional().nullable(),
}).strict();

const customerProfileSchema = z.object({
  fullName: z.string().min(1).max(160).optional(),
  phone: z.string().max(40).optional().nullable(),
  whatsappNumber: z.string().max(40).optional().nullable(),
  wechatId: z.string().max(100).optional().nullable(),
  country: z.string().max(100).optional().nullable(),
  preferredLanguage: z.enum(['en','zh-CN']).optional(),
}).strict();

function normalizePreferredLanguage(value) {
  return value === 'zh-CN' || value === 'zh' ? 'zh-CN' : 'en';
}


const IMAGE_ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);
const IMAGE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  if (typeof req.headers['x-real-ip'] === 'string' && req.headers['x-real-ip']) return req.headers['x-real-ip'];
  return req.socket && req.socket.remoteAddress ? req.socket.remoteAddress : undefined;
}
function hashString(value, secret) {
  if (!value) return null;
  const key = String(secret || '').padEnd(32, '_');
  return crypto.createHmac('sha256', key.slice(0, 32)).update(String(value)).digest('hex').slice(0, 32);
}

function generateOrderNumber() {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randHex = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `STEA-${dateStr}-${randHex}`;
}

function isManagedEmail(email) {
  return String(email || '').trim().toLowerCase().endsWith('@managed.steavpn.local');
}

function hasPortalCredentials(user) {
  return Boolean(
    user &&
    user.role === 'customer' &&
    user.status === 'active' &&
    !isManagedEmail(user.email) &&
    String(user.password_hash || '').startsWith('scrypt$')
  );
}

function createApp({ config, auth, sessions, pool }) {
  // Runtime observations reported by authenticated VPN nodes.
  // No credentials or WireGuard configs are stored here.
  const nodeRuntimeState = new Map();
  const repos = createRepositories(pool);
  const cleanup = createAdminCleanup({ pool, repos });
  const stripeEnabled = /^(1|true|yes|on)$/i.test(String(process.env.STRIPE_ENABLED || ''));
  const stripeSecretKey = String(process.env.STRIPE_SECRET_KEY || '').trim();
  const stripeWebhookSecret = String(process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  const stripeExpectedLivemode = stripeSecretKey.startsWith('sk_live_');
  const stripe = stripeEnabled && stripeSecretKey
    ? new Stripe(stripeSecretKey, { apiVersion: '2024-06-20' })
    : null;

  const app = express();
  app.disable('x-powered-by');

  // Validate encrypted-profile-cache key early in createApp lifecycle.
  // Bad key length/encoding → refuse startup (process.exit(1)).
  // Missing key → transient-only mode, startup OK with one informational notice.
  (() => {
    try {
      const s = ensureEncryptionKey();
      if (!s.available) {
        console.log('[profileCrypto] CONFIG_ENCRYPTION_KEY not set — encrypted profile cache unavailable (transient-only delivery).');
      }
    } catch (_) {
      // ensureEncryptionKey calls process.exit(1) on invalid key length/encoding internally.
      // Extra belt: ensure we never continue if validator threw.
      console.error('[profileCrypto] Key validation error — refusing startup.');
      process.exit(1);
    }
  })();

  // Firebase Hosting / Cloud Run sit behind Google reverse proxies.
  // Trust exactly one proxy hop so Express resolves the real client IP
  // instead of treating every request as the Cloud Run proxy.
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Cache-Control': 'no-store',
    });
    next();
  });
  app.use(cors({ origin: config.allowedOrigin, credentials: true, methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] }));
  app.post('/api/stripe/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!stripe || !stripeWebhookSecret) {
      return res.status(503).json({ error: 'Stripe payments are unavailable.' });
    }

    const signature = req.headers['stripe-signature'];
    if (!signature) return res.status(400).json({ error: 'Missing Stripe signature.' });

    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, signature, stripeWebhookSecret);
    } catch (err) {
      console.error('[stripe] webhook signature verification failed', { code: err?.code || undefined });
      return res.status(400).json({ error: 'Invalid Stripe signature.' });
    }

    try {
      const result = await handleStripeWebhookEvent(event);
      return res.status(200).json({ received: true, result });
    } catch (err) {
      console.error('[stripe] webhook processing failed', {
        eventId: event?.id,
        type: event?.type,
        code: err?.code || undefined,
        message: err?.safeMessage || err?.message || 'webhook failed',
      });
      return res.status(500).json({ error: 'Webhook processing failed.' });
    }
  });
  // Node credential delivery can contain a generated WireGuard QR SVG.
  // Keep a bounded limit: large enough for QR delivery, but not unlimited.
  // Node credential delivery can contain a generated WireGuard QR SVG.
  // Keep a bounded limit: large enough for QR delivery, but not unlimited.
  app.use(express.json({ limit: '2mb' }));
  app.use((req, _res, next) => {
    req.cookies = Object.fromEntries(
      String(req.headers.cookie || '').split(';').map((part) => part.trim().split('=').map(decodeURIComponent)).filter((pair) => pair.length === 2)
    );
    next();
  });

  // Public Dodo Payments checkout for the marketing pricing page. The client
  // sends a product cart plus billing currency; the hosted checkout collects
  // the customer details. WeChat Pay appears automatically for eligible CNY
  // sessions, and credit/debit are always allowed as the card fallback.
  const dodoApiKey = String(process.env.DODO_PAYMENTS_API_KEY || '').trim();
  const dodoEnvironment =
    String(process.env.DODO_PAYMENTS_ENVIRONMENT || '').trim() === 'live_mode'
      ? 'live_mode'
      : 'test_mode';
  const dodo = dodoApiKey
    ? new DodoPayments({ bearerToken: dodoApiKey, environment: dodoEnvironment })
    : null;

  const checkoutBodySchema = z.object({
    product_cart: z
      .array(
        z.object({
          product_id: z.string().trim().min(1).max(64),
          quantity: z.number().int().min(1).max(20),
        })
      )
      .min(1)
      .max(20),
    billing_currency: z.enum(['USD', 'CNY', 'AED', 'TZS']),
    customer: z
      .object({
        email: z.string().trim().email().max(254),
        name: z.string().trim().min(1).max(120).optional(),
      })
      .optional(),
  });
  const checkoutLimiter = rateLimit({ windowMs: 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false });

  app.post('/api/checkout', checkoutLimiter, async (req, res) => {
    if (!dodo) {
      return res.status(503).json({ error: 'Dodo Payments are unavailable.' });
    }

    const parsed = checkoutBodySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid checkout request.' });
    }

    const siteOrigin = String(
      process.env.NEXT_PUBLIC_SITE_URL || process.env.APP_BASE_URL || req.headers.origin || ''
    )
      .trim()
      .replace(/\/+$/, '');
    const returnUrl = String(
      process.env.DODO_PAYMENTS_RETURN_URL || (siteOrigin ? `${siteOrigin}/success` : '')
    ).trim();
    if (!/^https?:\/\/[^\s]+$/.test(returnUrl)) {
      return res.status(503).json({ error: 'Checkout return URL is not configured.' });
    }

    try {
      const session = await dodo.checkoutSessions.create({
        product_cart: parsed.data.product_cart,
        billing_currency: parsed.data.billing_currency,
        ...(parsed.data.customer ? { customer: parsed.data.customer } : {}),
        return_url: returnUrl,
        allowed_payment_method_types: ['credit', 'debit', 'we_chat_pay'],
        metadata: { source: 'pricing-page' },
      });
      if (!session?.checkout_url) {
        return res.status(502).json({ error: 'Dodo did not return a checkout URL.' });
      }
      return res.status(200).json({ checkout_url: session.checkout_url });
    } catch (err) {
      console.error('[dodo] checkout session creation failed', {
        type: err?.type || err?.name || undefined,
        status: err?.status || undefined,
      });
      return res.status(502).json({ error: 'Unable to start checkout.' });
    }
  });

  const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false });
  const cookieName = config.cookieName;

  function setScopedSession(req, res, scope, token) {
    const merged = sessions.mergeCookie(
      req.cookies[cookieName],
      scope,
      token
    );

    res.cookie(cookieName, merged, sessions.sharedCookie);
  }

  function clearScopedSession(req, res, scope) {
    const remaining = sessions.removeFromCookie(
      req.cookies[cookieName],
      scope
    );

    if (remaining) {
      res.cookie(cookieName, remaining, sessions.sharedCookie);
      return;
    }

    res.clearCookie(cookieName, {
      httpOnly: true,
      secure: config.environment === 'production',
      sameSite: 'lax',
      path: '/',
    });
  }

  const ipHashSecret = config.authSecret;
  // ---- Referral system helpers (V1) ---------------------------------------
  // Pure business logic for attribution + commission, kept here so they share
  // the same `pool` / `repos` / audit closure as the rest of the app.
  //
  // Design notes:
  //   - applyReferralAttribution runs AFTER a new user is created (not inside
  //     the auth.js register path) so registration never fails because of an
  //     invalid referral code. The UNIQUE(referred_user_id) constraint on
  //     referral_attributions is the safety net for any race.
  //   - createReferralCommissionForApproval runs INSIDE the order approval
  //     transaction (it receives `conn`). It must be idempotent: the
  //     UNIQUE(attribution_id) and UNIQUE(qualifying_order_id) constraints
  //     guarantee no duplicate commission even if approval is replayed.
  //   - Money math uses integer cents (see src/referral.js). No float ever
  //     touches commission_amount. Rate is snapshotted as a string.

  /**
   * Ensure every customer has a referral code. Lazy-creates on first access.
   * Safe to call repeatedly (idempotent via UNIQUE(user_id)).
   */
  async function ensureCustomerReferralCode(userId) {
    return repos.referralCodes.ensureForUser(userId, {
      generate: referral.generateReferralCode,
      maxRetries: referral.REFERRAL_CODE_MAX_RETRIES,
    });
  }

  /**
   * Apply referral attribution to a newly-registered customer.
   * - Always ensures the new user has their own referral code.
   * - Validates the submitted code against the DB (not the browser).
   * - Rejects self-referral, invalid/revoked codes, and already-attributed
   *   users silently (registration succeeds regardless).
   * - Records audit events for every decision branch.
   *
   * Returns { attributed, reason, referrerUserId }.
   */
  async function applyReferralAttribution(newUserId, rawCode, auditMeta = {}, registrationSource = 'email') {
    // 1. Ensure the new user always gets their own shareable code.
    try {
      await ensureCustomerReferralCode(newUserId);
    } catch (err) {
      // Code generation failure must NOT block registration. Audit + continue.
      console.error('[referral] ensureCustomerReferralCode failed', {
        userId: newUserId,
        code: err?.code || undefined,
      });
    }

    // 2. No code submitted -> nothing to attribute.
    if (!rawCode || !referral.isValidReferralCodeShape(rawCode)) {
      if (rawCode) {
        await repos.audit.record('REFERRAL_CODE_INVALID', {
          actorUserId: newUserId,
          ipHash: auditMeta?.ipHash || null,
          metadata: { reason: 'invalid_shape', source: registrationSource },
        });
      }
      return { attributed: false, reason: 'no_valid_code' };
    }

    const normalized = referral.normalizeReferralCode(rawCode);
    const codeRow = await repos.referralCodes.findByCode(normalized);

    if (!codeRow) {
      await repos.audit.record('REFERRAL_CODE_INVALID', {
        actorUserId: newUserId,
        ipHash: auditMeta?.ipHash || null,
        metadata: { reason: 'not_found', source: registrationSource },
      });
      return { attributed: false, reason: 'code_not_found' };
    }

    // 3. Self-referral: the new user cannot be referred by their own code.
    //    (Their own code was just created above, so this catches that path.)
    if (Number(codeRow.user_id) === Number(newUserId)) {
      await repos.audit.record('REFERRAL_SELF_REFERRAL_BLOCKED', {
        actorUserId: newUserId,
        targetUserId: codeRow.user_id,
        ipHash: auditMeta?.ipHash || null,
        metadata: { source: registrationSource },
      });
      return { attributed: false, reason: 'self_referral_blocked' };
    }

    // 4. Referrer must be an active user (not disabled/suspended).
    if (codeRow.referrer_user_status && codeRow.referrer_user_status !== 'active') {
      await repos.audit.record('REFERRAL_CODE_INVALID', {
        actorUserId: newUserId,
        targetUserId: codeRow.user_id,
        ipHash: auditMeta?.ipHash || null,
        metadata: { reason: 'referrer_inactive', source: registrationSource },
      });
      return { attributed: false, reason: 'referrer_inactive' };
    }

    // 5. Create the immutable attribution. The UNIQUE(referred_user_id)
    //    constraint is the ultimate guarantee: if a race or retry tries to
    //    create a second attribution, the DB rejects it and we treat that as
    //    a safe no-op.
    try {
      await repos.referralAttributions.create({
        referredUserId: newUserId,
        referrerUserId: codeRow.user_id,
        referralCodeId: codeRow.id,
        registrationSource,
      });
      await repos.audit.record('REFERRAL_ATTRIBUTION_CREATED', {
        actorUserId: newUserId,
        targetUserId: codeRow.user_id,
        ipHash: auditMeta?.ipHash || null,
        metadata: { source: registrationSource, code: normalized },
      });
      return { attributed: true, reason: 'created', referrerUserId: codeRow.user_id };
    } catch (err) {
      if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
        // Already attributed (race or retry). Not an error.
        return { attributed: false, reason: 'already_attributed' };
      }
      // Unexpected error — log without secrets, do not block registration.
      console.error('[referral] attribution insert failed', {
        userId: newUserId,
        code: err?.code || undefined,
      });
      return { attributed: false, reason: 'insert_error' };
    }
  }

  /**
   * Create a referral commission for an order that just became approved.
   * MUST be called inside the admin approval transaction (receives `conn`).
   *
   * V1 rules enforced:
   *   - Only the FIRST approved+verified order for a referred user creates a
   *     commission (subsequent approvals are no-ops).
   *   - Rate 0.3000 is snapshotted; amount is computed from the authoritative
   *     order row (never from the request body).
   *   - Idempotent: UNIQUE(attribution_id) + UNIQUE(qualifying_order_id)
   *     guarantee no duplicate even on approval replay.
   *
   * Returns { created, commissionId, reason }.
   */
  async function createReferralCommissionForApproval(conn, order, adminUser) {
    if (!order || !order.user_id || !order.id || !order.amount) {
      return { created: false, reason: 'invalid_order' };
    }

    // 1. Find attribution for this user. No attribution -> not a referred
    //    customer -> no commission.
    const [attrRows] = await conn.execute(
      `SELECT id, referrer_user_id, referred_user_id, status
         FROM referral_attributions
        WHERE referred_user_id = ? AND status = 'active' LIMIT 1`,
      [order.user_id]
    );
    const attribution = attrRows && attrRows[0];
    if (!attribution) {
      return { created: false, reason: 'no_attribution' };
    }

    // 2. Idempotency check: commission already exists for this ORDER?
    const [existingOrderRows] = await conn.execute(
      `SELECT id FROM referral_commissions WHERE qualifying_order_id = ? LIMIT 1`,
      [order.id]
    );
    if (existingOrderRows && existingOrderRows[0]) {
      return { created: false, reason: 'commission_already_exists', commissionId: existingOrderRows[0].id };
    }

    // 3. V1 first-purchase rule: only the FIRST approved order qualifies.
    const [firstOrderRows] = await conn.execute(
      `SELECT id FROM orders
        WHERE user_id = ? AND status = 'approved' AND payment_status = 'verified'
        ORDER BY approved_at ASC, id ASC LIMIT 1`,
      [order.user_id]
    );
    const firstApproved = firstOrderRows && firstOrderRows[0];
    if (!firstApproved || Number(firstApproved.id) !== Number(order.id)) {
      return { created: false, reason: 'not_first_purchase' };
    }

    // 4. Race guard: attribution already has a commission.
    const [existingAttrRows] = await conn.execute(
      `SELECT id FROM referral_commissions WHERE attribution_id = ? LIMIT 1`,
      [attribution.id]
    );
    if (existingAttrRows && existingAttrRows[0]) {
      return { created: false, reason: 'commission_already_exists', commissionId: existingAttrRows[0].id };
    }

    // 5. Compute commission from the authoritative order amount (integer math).
    const orderAmount = String(order.amount); // DECIMAL comes as string from mysql2
    const orderCurrency = order.currency || 'CNY';
    const commissionAmountStr = referral.computeCommissionAmount(
      orderAmount,
      referral.REFERRAL_COMMISSION_BPS
    );
    if (!commissionAmountStr) {
      console.error('[referral] commission amount computation failed', {
        orderId: order.id,
        orderAmount: orderAmount,
      });
      return { created: false, reason: 'amount_computation_failed' };
    }

    // 6. Insert the commission row. The UNIQUE constraints are the final
    //    backstop; if a race slips past checks 2+3, the DB rejects the insert.
    try {
      const [insertRes] = await conn.execute(
        `INSERT INTO referral_commissions
           (attribution_id, referrer_user_id, referred_user_id, qualifying_order_id,
            order_amount, order_currency, commission_rate, commission_amount, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [
          attribution.id,
          attribution.referrer_user_id,
          attribution.referred_user_id,
          order.id,
          orderAmount,
          orderCurrency,
          referral.REFERRAL_COMMISSION_RATE,
          commissionAmountStr,
        ]
      );
      // 7. Audit the creation (inside the same transaction).
      await conn.execute(
        `INSERT INTO audit_logs (event_type, actor_user_id, target_user_id, metadata, created_at)
         VALUES ('REFERRAL_COMMISSION_CREATED', ?, ?, ?, CURRENT_TIMESTAMP(6))`,
        [
          adminUser ? adminUser.id : null,
          attribution.referrer_user_id,
          JSON.stringify({
            commissionId: insertRes.insertId,
            orderId: order.id,
            attributionId: attribution.id,
            orderAmount: orderAmount,
            currency: orderCurrency,
            rate: referral.REFERRAL_COMMISSION_RATE,
            amount: commissionAmountStr,
          }),
        ]
      );
      return { created: true, reason: 'created', commissionId: insertRes.insertId };
    } catch (err) {
      if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
        // Race lost to another concurrent approval. Safe no-op.
        return { created: false, reason: 'race_lost' };
      }
      throw err; // Propagate to roll back the approval transaction.
    }
  }

  async function finalizeVerifiedOrder(conn, {
    order,
    actorUserId = null,
    actorRole = 'system',
    source = 'admin',
    note = 'Order approved',
    paymentId = null,
    externalPaymentId = null,
  }) {
    if (!order || !order.id) throw new Error('Order is required.');

    const [[lockedOrder]] = await conn.execute(`SELECT * FROM orders WHERE id = ? FOR UPDATE`, [order.id]);
    if (!lockedOrder) throw new Error('Order not found.');

    if (lockedOrder.status === 'approved' && lockedOrder.payment_status === 'verified') {
      const [[existingSub]] = await conn.execute(`SELECT * FROM subscriptions WHERE order_id = ? LIMIT 1`, [lockedOrder.id]);
      const [[existingJob]] = await conn.execute(`SELECT * FROM provisioning_jobs WHERE subscription_id = ? LIMIT 1`, [existingSub?.id || 0]);
      const [[existingPayment]] = await conn.execute(
        `SELECT id, order_id, receipt_storage_path FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1`,
        [lockedOrder.id]
      );
      return {
        order: lockedOrder,
        subscriptionId: existingSub?.id || lockedOrder.subscription_id || null,
        subscription: existingSub || null,
        provisioningJob: existingJob || null,
        paymentRow: existingPayment || null,
        idempotent: true,
      };
    }

    if (!['pending_payment', 'payment_review'].includes(lockedOrder.status)) {
      const err = new Error('Order is not eligible for approval.');
      err.safeMessage = 'Order is not eligible for approval.';
      err.code = 'ORDER_NOT_APPROVABLE';
      throw err;
    }

    const [[plan]] = await conn.execute(`SELECT * FROM plans WHERE id = ?`, [lockedOrder.plan_id]);
    if (!plan) {
      const err = new Error('Plan record missing.');
      err.safeMessage = 'Plan record missing.';
      err.code = 'PLAN_MISSING';
      throw err;
    }

    if (paymentId) {
      await conn.execute(
        `UPDATE payments
            SET status = 'verified',
                external_payment_status = COALESCE(external_payment_status, 'succeeded'),
                reviewed_at = CURRENT_TIMESTAMP(6),
                reviewed_by = ?,
                verified_at = CURRENT_TIMESTAMP(6),
                admin_note = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND order_id = ?`,
        [actorUserId, note, paymentId, lockedOrder.id]
      );
    } else {
      await conn.execute(
        `UPDATE payments
            SET status = 'verified',
                reviewed_at = CURRENT_TIMESTAMP(6),
                reviewed_by = ?,
                verified_at = CURRENT_TIMESTAMP(6),
                admin_note = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE order_id = ?`,
        [actorUserId, note, lockedOrder.id]
      );
    }

    const now = new Date();

    const [[existingSub]] = await conn.execute(
      `SELECT * FROM subscriptions WHERE user_id = ? AND plan_id = ? ORDER BY id DESC LIMIT 1`,
      [lockedOrder.user_id, lockedOrder.plan_id],
    );

    /*
     * Renewal policy:
     *
     * - New / already-expired subscription -> purchased period starts now.
     * - Existing subscription with future time remaining -> extend from its
     *   current expiry so the customer never loses paid time.
     *
     * This applies equally to Stripe and admin-approved purchases because both
     * paths use this shared commercial finalizer.
     */
    let renewalBase = now;

    if (existingSub?.expires_at) {
      const currentExpiry = new Date(existingSub.expires_at);

      if (
        Number.isFinite(currentExpiry.getTime()) &&
        currentExpiry.getTime() > now.getTime()
      ) {
        renewalBase = currentExpiry;
      }
    }

    const expiresAt = calculateExpiryDate(
      renewalBase,
      lockedOrder.billing_period,
      lockedOrder.billing_period === 'trial' ? TRIAL_DURATION_HOURS : plan.trial_days
    );
    let subscriptionId;
    if (existingSub && (existingSub.status === 'expired' || existingSub.status === 'exhausted' || existingSub.status === 'active')) {
      subscriptionId = existingSub.id;
      await conn.execute(
        `UPDATE subscriptions
            SET status = 'active',
                order_id = ?,
                bandwidth_limit_gb = ?,
                bandwidth_used_gb = 0,
                billing_period = ?,
                expires_at = ?,
                activated_at = COALESCE(activated_at, CURRENT_TIMESTAMP(6)),
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [lockedOrder.id, plan.bandwidth_limit_gb, lockedOrder.billing_period, expiresAt, existingSub.id],
      );
      const [peerRows] = await conn.execute(
        `SELECT * FROM vpn_wg_peers WHERE subscription_id = ? AND status IN ('disabled','exhausted','expired')`,
        [existingSub.id],
      );
      for (const peer of peerRows) {
        await conn.execute(
          `UPDATE vpn_wg_peers SET status = 'active', disabled_at = NULL, revoked_at = NULL, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
          [peer.id],
        );
        const idemE = `enable_peer_${peer.id}_${Date.now()}_${Math.floor(Math.random()*1e6)}`;
        await conn.execute(
          `INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot)
           VALUES (?, ?, ?, ?, 'enable_peer', 'pending', ?, ?)`,
          [peer.user_id, existingSub.id, peer.device_id, peer.node_id, idemE, peer.wg_peer_id],
        );
      }
    } else {
      const [subRes] = await conn.execute(
        `INSERT INTO subscriptions (user_id, plan_id, order_id, status, bandwidth_limit_gb, bandwidth_used_gb, billing_period, starts_at, expires_at, activated_at)
         VALUES (?, ?, ?, 'active', ?, 0, ?, ?, ?, CURRENT_TIMESTAMP(6))`,
        [lockedOrder.user_id, lockedOrder.plan_id, lockedOrder.id, plan.bandwidth_limit_gb, lockedOrder.billing_period, now, expiresAt]
      );
      subscriptionId = subRes.insertId;
    }

    /*
     * Keep VPN peers attached to the subscription that now owns the
     * customer's entitlement.
     *
     * This is especially important when a customer changes plan. A
     * cross-plan purchase creates a new subscription row, while existing
     * WireGuard peers previously remained attached to the old subscription.
     * Bandwidth deltas would therefore continue accumulating on the old row
     * while the dashboard displayed the new row as 0 GB used.
     *
     * IMPORTANT: latest_rx_bytes/latest_tx_bytes are intentionally preserved.
     * The next heartbeat will therefore account only the new delta after the
     * entitlement switch instead of charging historical traffic again.
     */
    const [reboundPeers] = await conn.execute(
      `SELECT id, user_id, device_id, node_id, wg_peer_id, status
         FROM vpn_wg_peers
        WHERE user_id = ?
          AND subscription_id <> ?
          AND status IN ('pending','active','disabled')`,
      [lockedOrder.user_id, subscriptionId],
    );

    if (reboundPeers.length > 0) {
      await conn.execute(
        `UPDATE vpn_wg_peers
            SET subscription_id = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE user_id = ?
            AND subscription_id <> ?
            AND status IN ('pending','active','disabled')`,
        [subscriptionId, lockedOrder.user_id, subscriptionId],
      );

      // A peer disabled because the previous entitlement was exhausted or
      // expired becomes usable again under the newly purchased entitlement.
      for (const peer of reboundPeers) {
        if (peer.status !== 'disabled') continue;

        await conn.execute(
          `UPDATE vpn_wg_peers
              SET status = 'active',
                  disabled_at = NULL,
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE id = ?`,
          [peer.id],
        );

        const idemRebind =
          `enable_peer_rebind_${peer.id}_${subscriptionId}_${Date.now()}_${Math.floor(Math.random()*1e6)}`;

        await conn.execute(
          `INSERT INTO provisioning_jobs
             (user_id, subscription_id, device_id, node_id, job_type,
              status, idempotency_key, wg_peer_id_snapshot)
           VALUES (?, ?, ?, ?, 'enable_peer', 'pending', ?, ?)`,
          [
            peer.user_id,
            subscriptionId,
            peer.device_id,
            peer.node_id,
            idemRebind,
            peer.wg_peer_id,
          ],
        );
      }
    }

    await conn.execute(
      `UPDATE orders
          SET status = 'approved',
              payment_status = 'verified',
              subscription_id = ?,
              admin_note = ?,
              approved_at = CURRENT_TIMESTAMP(6),
              updated_at = CURRENT_TIMESTAMP(6)
        WHERE id = ?`,
      [subscriptionId, note, lockedOrder.id]
    );

    await conn.execute(
      `INSERT INTO order_status_history (order_id, old_status, new_status, actor_user_id, actor_role, note)
       VALUES (?, ?, 'approved', ?, ?, ?)`,
      [lockedOrder.id, lockedOrder.status, actorUserId, actorRole, note]
    );

    const auditMeta = JSON.stringify({
      orderId: lockedOrder.id,
      subscriptionId,
      jobId: null,
      source,
      paymentId,
      externalPaymentId,
    });
    await conn.execute(
      `INSERT INTO audit_logs (event_type, actor_user_id, target_user_id, metadata, created_at)
       VALUES ('ORDER_APPROVED', ?, ?, ?, CURRENT_TIMESTAMP(6))`,
      [actorUserId, lockedOrder.user_id, auditMeta]
    );
    await conn.execute(
      `INSERT INTO audit_logs (event_type, actor_user_id, target_user_id, metadata, created_at)
       VALUES ('SUBSCRIPTION_ACTIVATED', ?, ?, ?, CURRENT_TIMESTAMP(6))`,
      [actorUserId, lockedOrder.user_id, auditMeta]
    );
    if (source === 'stripe') {
      await conn.execute(
        `INSERT INTO audit_logs (event_type, actor_user_id, target_user_id, metadata, created_at)
         VALUES ('ORDER_AUTO_APPROVED_STRIPE', ?, ?, ?, CURRENT_TIMESTAMP(6))`,
        [actorUserId, lockedOrder.user_id, auditMeta]
      );
    }

    const [[paymentRow]] = await conn.execute(
      `SELECT id, order_id, receipt_storage_path FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1`,
      [lockedOrder.id]
    );

    await createReferralCommissionForApproval(conn, lockedOrder, { id: actorUserId, role: actorRole });

    return {
      order: lockedOrder,
      subscriptionId,
      subscription: null,
      provisioningJob: null,
      paymentRow: paymentRow || null,
      idempotent: false,
    };
  }

  function stripeMetadataOrderId(paymentIntent) {
    const raw = paymentIntent?.metadata?.stea_order_id;
    const id = Number(raw);
    return Number.isFinite(id) && id > 0 ? id : null;
  }

  async function findStripePaymentForIntent(conn, paymentIntentId) {
    const [rows] = await conn.execute(
      `SELECT * FROM payments
        WHERE provider = 'stripe' AND external_payment_id = ?
        LIMIT 1 FOR UPDATE`,
      [paymentIntentId]
    );
    return rows[0] || null;
  }

  async function handleStripeWebhookEvent(event) {
    const paymentIntent = event?.data?.object || {};

    /*
     * payment_intent.* events contain a PaymentIntent as data.object.
     * charge.refunded contains a Charge, whose payment_intent field points
     * back to the real PaymentIntent.
     */
    const paymentIntentId =
      event?.type === 'charge.refunded'
        ? (
            typeof paymentIntent.payment_intent === 'string'
              ? paymentIntent.payment_intent
              : paymentIntent.payment_intent?.id || null
          )
        : (
            typeof paymentIntent.id === 'string'
              ? paymentIntent.id
              : null
          );

    const metadataOrderId =
      event?.type === 'charge.refunded'
        ? null
        : stripeMetadataOrderId(paymentIntent);
    const supported = new Set([
      'payment_intent.succeeded',
      'payment_intent.payment_failed',
      'payment_intent.canceled',
      'charge.refunded',
    ]);

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      try {
        await conn.execute(
          `INSERT INTO stripe_webhook_events
             (stripe_event_id, event_type, payment_intent_id, order_id, status)
           VALUES (?, ?, ?, ?, 'processing')`,
          [event.id, event.type, paymentIntentId, metadataOrderId]
        );
      } catch (err) {
        if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
          const [[existing]] = await conn.execute(
            `SELECT status FROM stripe_webhook_events WHERE stripe_event_id = ? LIMIT 1`,
            [event.id]
          );
          if (existing?.status !== 'failed') {
            await conn.commit();
            return { duplicate: true, status: existing?.status || 'processed' };
          }
          await conn.execute(
            `UPDATE stripe_webhook_events
                SET status = 'processing', last_error = NULL, updated_at = CURRENT_TIMESTAMP(6)
              WHERE stripe_event_id = ?`,
            [event.id]
          );
          const [[retryRow]] = await conn.execute(
            `SELECT id FROM stripe_webhook_events WHERE stripe_event_id = ? LIMIT 1 FOR UPDATE`,
            [event.id]
          );
          if (!retryRow) throw err;
        }
        else {
          throw err;
        }
      }

      if (!supported.has(event.type)) {
        await conn.execute(
          `UPDATE stripe_webhook_events
              SET status = 'ignored', processed_at = CURRENT_TIMESTAMP(6), updated_at = CURRENT_TIMESTAMP(6)
            WHERE stripe_event_id = ?`,
          [event.id]
        );
        await conn.commit();
        return { ignored: true };
      }

      if (event.type === 'charge.refunded') {
        let refundOrderId = null;
        let refundUserId = null;

        if (paymentIntentId) {
          const refundPayment = await findStripePaymentForIntent(
            conn,
            paymentIntentId
          );

          if (refundPayment) {
            refundOrderId = refundPayment.order_id || null;
            refundUserId = refundPayment.user_id || null;

            await conn.execute(
              `UPDATE payments
                  SET external_payment_status = 'refunded',
                      updated_at = CURRENT_TIMESTAMP(6)
                WHERE id = ?`,
              [refundPayment.id]
            );

            await conn.execute(
              `INSERT INTO audit_logs
                 (event_type, actor_user_id, target_user_id, metadata, created_at)
               VALUES
                 ('STRIPE_REFUND_OBSERVED', NULL, ?, ?, CURRENT_TIMESTAMP(6))`,
              [
                refundUserId,
                JSON.stringify({
                  orderId: refundOrderId,
                  paymentIntentId,
                  stripeEventId: event.id,
                }),
              ]
            );
          }
        }

        await conn.execute(
          `UPDATE stripe_webhook_events
              SET status = 'processed',
                  payment_intent_id = COALESCE(?, payment_intent_id),
                  order_id = COALESCE(?, order_id),
                  processed_at = CURRENT_TIMESTAMP(6),
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE stripe_event_id = ?`,
          [paymentIntentId, refundOrderId, event.id]
        );

        await conn.commit();

        return {
          processed: true,
          refundObserved: true,
          entitlementChanged: false,
        };
      }

      if (!paymentIntentId) {
        throw Object.assign(new Error('Stripe event missing PaymentIntent ID.'), { code: 'STRIPE_EVENT_NO_INTENT' });
      }

      const paymentRow = await findStripePaymentForIntent(conn, paymentIntentId);
      if (!paymentRow) {
        throw Object.assign(new Error('Stripe PaymentIntent is not mapped to a STEA payment.'), { code: 'STRIPE_PAYMENT_UNMAPPED' });
      }

      const [[order]] = await conn.execute(`SELECT * FROM orders WHERE id = ? FOR UPDATE`, [paymentRow.order_id]);
      if (!order) {
        throw Object.assign(new Error('Mapped STEA order not found.'), { code: 'STRIPE_ORDER_MISSING' });
      }

      if (metadataOrderId && Number(metadataOrderId) !== Number(order.id)) {
        throw Object.assign(new Error('Stripe metadata order mismatch.'), { code: 'STRIPE_ORDER_METADATA_MISMATCH' });
      }
      if (String(paymentRow.user_id) !== String(order.user_id)) {
        throw Object.assign(new Error('Stripe payment user mismatch.'), { code: 'STRIPE_PAYMENT_USER_MISMATCH' });
      }

      const expectedCurrency = String(order.currency || '').toLowerCase();
      const actualCurrency = String(paymentIntent.currency || '').toLowerCase();
      if (actualCurrency !== expectedCurrency) {
        throw Object.assign(new Error('Stripe currency mismatch.'), { code: 'STRIPE_CURRENCY_MISMATCH' });
      }

      const expectedAmount = toStripeMinorUnits(order.amount, order.currency);
      const actualAmount = Number(paymentIntent.amount_received || paymentIntent.amount || 0);
      if (actualAmount !== expectedAmount) {
        throw Object.assign(new Error('Stripe amount mismatch.'), { code: 'STRIPE_AMOUNT_MISMATCH' });
      }
      if (typeof paymentIntent.livemode === 'boolean' && paymentIntent.livemode !== stripeExpectedLivemode) {
        throw Object.assign(new Error('Stripe livemode mismatch.'), { code: 'STRIPE_LIVEMODE_MISMATCH' });
      }

      if (event.type === 'payment_intent.payment_failed') {
        const failureCode = paymentIntent.last_payment_error?.code || paymentIntent.last_payment_error?.type || 'payment_failed';
        await conn.execute(
          `UPDATE payments
              SET external_payment_status = ?,
                  provider_metadata = ?,
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE id = ?`,
          [
            paymentIntent.status || 'requires_payment_method',
            JSON.stringify({ failure_code: failureCode }),
            paymentRow.id,
          ]
        );
        await conn.execute(
          `INSERT INTO audit_logs (event_type, actor_user_id, target_user_id, metadata, created_at)
           VALUES ('STRIPE_PAYMENT_FAILED', NULL, ?, ?, CURRENT_TIMESTAMP(6))`,
          [order.user_id, JSON.stringify({ orderId: order.id, paymentIntentId, failureCode })]
        );
        await conn.execute(
          `UPDATE stripe_webhook_events
              SET status = 'processed', order_id = ?, processed_at = CURRENT_TIMESTAMP(6), updated_at = CURRENT_TIMESTAMP(6)
            WHERE stripe_event_id = ?`,
          [order.id, event.id]
        );
        await conn.commit();
        return { processed: true, activated: false };
      }

      if (event.type === 'payment_intent.canceled') {
        await conn.execute(
          `UPDATE payments
              SET external_payment_status = 'canceled',
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE id = ?`,
          [paymentRow.id]
        );
        await conn.execute(
          `INSERT INTO audit_logs (event_type, actor_user_id, target_user_id, metadata, created_at)
           VALUES ('STRIPE_PAYMENT_CANCELED', NULL, ?, ?, CURRENT_TIMESTAMP(6))`,
          [order.user_id, JSON.stringify({ orderId: order.id, paymentIntentId })]
        );
        await conn.execute(
          `UPDATE stripe_webhook_events
              SET status = 'processed', order_id = ?, processed_at = CURRENT_TIMESTAMP(6), updated_at = CURRENT_TIMESTAMP(6)
            WHERE stripe_event_id = ?`,
          [order.id, event.id]
        );
        await conn.commit();
        return { processed: true, activated: false };
      }

      if (event.type !== 'payment_intent.succeeded' || paymentIntent.status !== 'succeeded') {
        throw Object.assign(new Error('Stripe PaymentIntent did not succeed.'), { code: 'STRIPE_NOT_SUCCEEDED' });
      }

      await conn.execute(
        `UPDATE payments
            SET status = 'verified',
                external_payment_status = 'succeeded',
                amount_claimed = ?,
                currency = ?,
                reviewed_at = CURRENT_TIMESTAMP(6),
                reviewed_by = NULL,
                verified_at = CURRENT_TIMESTAMP(6),
                admin_note = 'Verified automatically by Stripe webhook',
                provider_metadata = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [
          order.amount,
          String(order.currency || '').toUpperCase(),
          JSON.stringify({
            payment_method_types: paymentIntent.payment_method_types || [],
            livemode: !!paymentIntent.livemode,
          }),
          paymentRow.id,
        ]
      );

      await conn.execute(
        `INSERT INTO audit_logs (event_type, actor_user_id, target_user_id, metadata, created_at)
         VALUES ('STRIPE_PAYMENT_SUCCEEDED', NULL, ?, ?, CURRENT_TIMESTAMP(6))`,
        [order.user_id, JSON.stringify({ orderId: order.id, paymentIntentId })]
      );

      const finalized = await finalizeVerifiedOrder(conn, {
        order,
        actorUserId: null,
        actorRole: 'system',
        source: 'stripe',
        note: 'Verified automatically by Stripe webhook',
        paymentId: paymentRow.id,
        externalPaymentId: paymentIntentId,
      });

      await conn.execute(
        `UPDATE stripe_webhook_events
            SET status = 'processed', order_id = ?, processed_at = CURRENT_TIMESTAMP(6), updated_at = CURRENT_TIMESTAMP(6)
          WHERE stripe_event_id = ?`,
        [order.id, event.id]
      );
      await conn.commit();
      return { processed: true, activated: !finalized.idempotent, idempotent: finalized.idempotent };
    } catch (err) {
      /*
       * CRITICAL TRANSACTION RULE:
       *
       * Never commit a partially-applied Stripe payment transaction.
       * If anything fails after payment verification begins, roll back ALL
       * order/payment/subscription/referral changes first.
       */
      try {
        await conn.rollback();
      } catch (_) {}

      /*
       * Record the failed webhook separately, outside the rolled-back
       * commercial transaction. Stripe can then safely retry the event.
       */
      try {
        const lastError = String(
          err?.code || err?.message || 'webhook_failed'
        ).slice(0, 500);

        if (event?.id) {
          await pool.execute(
            `INSERT INTO stripe_webhook_events
               (stripe_event_id, event_type, payment_intent_id,
                order_id, status, last_error)
             VALUES (?, ?, ?, ?, 'failed', ?)
             ON DUPLICATE KEY UPDATE
               event_type = VALUES(event_type),
               payment_intent_id =
                 COALESCE(VALUES(payment_intent_id), payment_intent_id),
               order_id =
                 COALESCE(VALUES(order_id), order_id),
               status = 'failed',
               last_error = VALUES(last_error),
               processed_at = NULL,
               updated_at = CURRENT_TIMESTAMP(6)`,
            [
              event.id,
              event.type || 'unknown',
              paymentIntentId,
              metadataOrderId,
              lastError,
            ]
          );
        }
      } catch (recordErr) {
        console.error('[stripe] failed to persist webhook failure state', {
          eventId: event?.id,
          code: recordErr?.code || undefined,
        });
      }

      throw err;
    } finally {
      conn.release();
    }
  }

  /**
   * Superadmin-only middleware. Layered on top of requireAdmin.
   */
  async function requireSuperAdmin(req, res, next) {
    if (!req.adminUser || req.adminUser.role !== 'superAdmin') {
      return res.status(403).json({ error: 'Superadmin access required.' });
    }
    next();
  }

  const VPN_SETTING_DEFAULTS = Object.freeze({
    provisioning_enabled: true,
    automatic_node_assignment: true,
    default_node_code: 'USA-01',
    customer_device_registration_enabled: true,
    customer_qr_enabled: true,
    customer_config_download_enabled: true,
    usage_monitoring_enabled: true,
    auto_disable_expired: true,
    auto_disable_exhausted: true,
    heartbeat_online_seconds: 45,
    heartbeat_offline_seconds: 120,
    provisioning_lease_seconds: 90,
    provisioning_max_attempts: 3,
    global_maintenance_mode: false,
  });

  function settingBool(value, fallback) {
    if (value === undefined || value === null || value === '') return fallback;
    return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
  }

  function settingNumber(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? n : fallback;
  }

  async function getVpnSettings() {
    const all = await repos.businessSettings.getAll();

    return {
      provisioning_enabled: settingBool(all.vpn_provisioning_enabled, VPN_SETTING_DEFAULTS.provisioning_enabled),
      automatic_node_assignment: settingBool(all.vpn_automatic_node_assignment, VPN_SETTING_DEFAULTS.automatic_node_assignment),
      default_node_code: all.vpn_default_node_code || VPN_SETTING_DEFAULTS.default_node_code,
      customer_device_registration_enabled: settingBool(all.vpn_customer_device_registration_enabled, VPN_SETTING_DEFAULTS.customer_device_registration_enabled),
      customer_qr_enabled: settingBool(all.vpn_customer_qr_enabled, VPN_SETTING_DEFAULTS.customer_qr_enabled),
      customer_config_download_enabled: settingBool(all.vpn_customer_config_download_enabled, VPN_SETTING_DEFAULTS.customer_config_download_enabled),
      usage_monitoring_enabled: settingBool(all.vpn_usage_monitoring_enabled, VPN_SETTING_DEFAULTS.usage_monitoring_enabled),
      auto_disable_expired: settingBool(all.vpn_auto_disable_expired, VPN_SETTING_DEFAULTS.auto_disable_expired),
      auto_disable_exhausted: settingBool(all.vpn_auto_disable_exhausted, VPN_SETTING_DEFAULTS.auto_disable_exhausted),
      heartbeat_online_seconds: settingNumber(all.vpn_heartbeat_online_seconds, VPN_SETTING_DEFAULTS.heartbeat_online_seconds),
      heartbeat_offline_seconds: settingNumber(all.vpn_heartbeat_offline_seconds, VPN_SETTING_DEFAULTS.heartbeat_offline_seconds),
      provisioning_lease_seconds: settingNumber(all.vpn_provisioning_lease_seconds, VPN_SETTING_DEFAULTS.provisioning_lease_seconds),
      provisioning_max_attempts: settingNumber(all.vpn_provisioning_max_attempts, VPN_SETTING_DEFAULTS.provisioning_max_attempts),
      global_maintenance_mode: settingBool(all.vpn_global_maintenance_mode, VPN_SETTING_DEFAULTS.global_maintenance_mode),
    };
  }

  function nodeHealth(node, settings) {
    if (!node || node.status !== 'active') return 'offline';
    if (!node.last_heartbeat_at && !node.lastHeartbeatAt) return 'offline';

    const last = new Date(node.last_heartbeat_at || node.lastHeartbeatAt).getTime();
    if (!Number.isFinite(last)) return 'offline';

    const ageSeconds = Math.max(0, (Date.now() - last) / 1000);

    if (ageSeconds <= settings.heartbeat_online_seconds) return 'online';
    if (ageSeconds <= settings.heartbeat_offline_seconds) return 'degraded';
    return 'offline';
  }

  async function selectProvisioningNode({ preferredNodeCode = null } = {}) {
    const settings = await getVpnSettings();

    if (!settings.provisioning_enabled || settings.global_maintenance_mode) {
      return { node: null, settings, reason: 'provisioning_disabled' };
    }

    const nodes = await repos.vpnNodes.list();

    const healthy = nodes
      .filter((node) => nodeHealth(node, settings) === 'online')
      .filter((node) => {
        /*
         * A fresh heartbeat alone does NOT prove customer traffic works.
         *
         * Nodes must also report:
         *   - provisioning enabled
         *   - WireGuard healthy
         *   - LIVE execution mode
         *
         * This prevents a node such as TOKYO-01 from receiving new
         * customers while the agent is alive but the VPN engine is broken.
         */
        const runtime =
          nodeRuntimeState.get(Number(node.id)) || {};

        const provisioningEnabled =
          node.provisioningEnabled ??
          node.provisioning_enabled ??
          true;

        const wireguardHealthy =
          runtime.wireguardHealthy ??
          node.wireguardHealthy ??
          node.wireguard_healthy ??
          null;

        const executionMode =
          runtime.executionMode ??
          node.executionMode ??
          node.execution_mode ??
          null;

        if (wireguardHealthy !== true) {
          return false;
        }

        if (executionMode !== 'live') {
          return false;
        }

        if (
          provisioningEnabled === false ||
          provisioningEnabled === 0 ||
          provisioningEnabled === '0'
        ) {
          return false;
        }

        const reportedCapacity =
          Number(node.peerCapacity ?? node.peer_capacity ?? 0);

        const adminCapacity =
          Number(node.peerCapacityAdmin ?? node.peer_capacity_admin ?? 0);

        const effectiveCapacity =
          adminCapacity > 0
            ? (
                reportedCapacity > 0
                  ? Math.min(reportedCapacity, adminCapacity)
                  : adminCapacity
              )
            : reportedCapacity;

        const current =
          Number(node.peerCountCurrent ?? node.peer_count_current ?? 0);

        return effectiveCapacity <= 0 || current < effectiveCapacity;
      });

    if (!healthy.length) {
      return { node: null, settings, reason: 'no_healthy_nodes' };
    }

    if (preferredNodeCode) {
      const preferred = healthy.find(
        (node) => String(node.code).toUpperCase() === String(preferredNodeCode).toUpperCase()
      );
      if (preferred) return { node: preferred, settings, reason: 'preferred' };
    }

    if (!settings.automatic_node_assignment && settings.default_node_code) {
      const defaultNode = healthy.find(
        (node) => String(node.code).toUpperCase() === String(settings.default_node_code).toUpperCase()
      );
      if (defaultNode) return { node: defaultNode, settings, reason: 'default' };
    }

    healthy.sort((a, b) => {
      const capacityFor = (node) => {
        const reported =
          Number(node.peerCapacity ?? node.peer_capacity ?? 0);

        const admin =
          Number(node.peerCapacityAdmin ?? node.peer_capacity_admin ?? 0);

        if (admin > 0 && reported > 0) return Math.min(admin, reported);
        if (admin > 0) return admin;
        return reported;
      };

      const aCapacity = capacityFor(a);
      const bCapacity = capacityFor(b);

      const aPeers =
        Number(a.peerCountCurrent ?? a.peer_count_current ?? 0);

      const bPeers =
        Number(b.peerCountCurrent ?? b.peer_count_current ?? 0);

      const aUtil = aCapacity > 0 ? aPeers / aCapacity : aPeers;
      const bUtil = bCapacity > 0 ? bPeers / bCapacity : bPeers;

      return aUtil - bUtil || Number(a.id) - Number(b.id);
    });

    return { node: healthy[0], settings, reason: 'automatic' };
  }

  // ── Multer (in-memory file upload for images) ──
  const imageUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: IMAGE_MAX_BYTES },
    fileFilter: (_req, file, cb) => {
      if (IMAGE_ALLOWED_MIME.has(file.mimetype)) return cb(null, true);
      cb(new Error('Invalid file type. Allowed: PNG, JPEG, WEBP.'));
    },
  });

  // ── GCS Storage helpers ──
  let _storage = null;
  function getStorage() {
    if (_storage) return _storage;
    const { Storage } = require('@google-cloud/storage');
    _storage = new Storage();
    return _storage;
  }
  const GCS_BUCKET = process.env.GCS_BUCKET || 'steavpn.firebasestorage.app';
  const QR_PREFIX = 'business/payment-methods';
  const RECEIPT_PREFIX = 'payment-receipts/temporary';

  function imageExtensionForMime(mimeType) {
    if (mimeType === 'image/png') return 'png';
    if (mimeType === 'image/webp') return 'webp';
    return 'jpg';
  }

  async function uploadObjectToGcs(path, buffer, mimeType, { cacheControl = 'private, max-age=3600' } = {}) {
    const storage = getStorage();
    const bucket = storage.bucket(GCS_BUCKET);
    const file = bucket.file(path);
    await file.save(buffer, {
      metadata: { contentType: mimeType, cacheControl },
      public: false,
    });
    return { path, bucket: GCS_BUCKET };
  }

  async function uploadQrToGcs(methodCode, buffer, mimeType) {
    const ext = imageExtensionForMime(mimeType);
    const filename = `${QR_PREFIX}/${methodCode}/${crypto.randomUUID()}.${ext}`;
    return uploadObjectToGcs(filename, buffer, mimeType);
  }

  async function uploadReceiptToGcs(orderId, buffer, mimeType) {
    const ext = imageExtensionForMime(mimeType);
    const filename = `${RECEIPT_PREFIX}/${orderId}/${crypto.randomUUID()}.${ext}`;
    return uploadObjectToGcs(filename, buffer, mimeType, { cacheControl: 'private, max-age=3600' });
  }

  async function deleteGcsObject(path) {
    if (!path) return { deleted: false, reason: 'no-path' };
    try {
      const storage = getStorage();
      await storage.bucket(GCS_BUCKET).file(path).delete({ ignoreNotFound: true });
      return { deleted: true };
    } catch (err) {
      console.error('GCS delete failed (non-fatal):', err.message);
      return { deleted: false, error: err.message };
    }
  }

  async function getSignedUrl(path, { action = 'read', expiresMs = 10 * 60 * 1000 } = {}) {
    if (!path) return null;
    const storage = getStorage();
    const [url] = await storage.bucket(GCS_BUCKET).file(path).getSignedUrl({
      version: 'v4',
      action,
      expires: Date.now() + expiresMs,
    });
    return url;
  }

  async function recordCleanupRetry(objectPath, source, { paymentId = null, orderId = null } = {}) {
    try {
      await repos.receiptCleanupQueue.enqueue({ objectPath, source, paymentId, orderId });
    } catch (err) {
      console.error('Failed to record cleanup retry:', err.message);
    }
  }

  async function deleteTemporaryReceipt(payment, source) {
    if (!payment || !payment.receipt_storage_path) return { deleted: true, reason: 'no-receipt' };
    const objectPath = payment.receipt_storage_path;
    const result = await deleteGcsObject(objectPath);
    if (result.deleted) {
      await repos.payments.clearReceipt(payment.id, { cleanupPending: false });
      return { deleted: true, objectPath };
    }
    await repos.payments.setCleanupPending(payment.id, true);
    await recordCleanupRetry(objectPath, source, { paymentId: payment.id, orderId: payment.order_id });
    return { deleted: false, objectPath, cleanupPending: true };
  }
  app.set('pool', pool);
  app.set('repos', repos);
  // --- job_type ENUM startup-widener (additive, idempotent-safe) ---
  // If Phase 2 production DB has 0003 applied from before fetch_config/fetch_qrcode were
  // added to the DDL, ensure this master can still enqueue those transient job types.
  (async () => {
    try {
      await pool.execute(`ALTER TABLE provisioning_jobs
         MODIFY COLUMN job_type ENUM(
           'provision_subscription',
           'create_peer',
           'disable_peer',
           'enable_peer',
           'revoke_peer',
           'report_usage',
           'fetch_config',
           'fetch_qrcode',
           'health_check',
           'refresh_metrics',
           'sync_peers',
           'restart_agent'
         ) NOT NULL DEFAULT 'provision_subscription'`);
    } catch (e) { /* ignore — DBA may restrict ALTER; worst-case the 2 transient types fail */ }
  })().catch(() => {});
  // --- end startup-widener ---
  const requireNode = createNodeAuthMiddleware({ repos, pool });

  const nodeLimiter = rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false });

  async function requireAuth(req, res, next) {
    const token = sessions.tokenFromCookie(
      req.cookies[cookieName],
      'customer'
    );

    if (!token) return res.status(401).json({ error: 'Unauthorized' });

    const user = await auth.authenticateToken(token);

    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    if (user.role !== 'customer') {
      return res.status(403).json({ error: 'Forbidden' });
    }

    req.user = user;
    next();
  }

  async function requireAdmin(req, res, next) {
    const token = sessions.tokenFromCookie(
      req.cookies[cookieName],
      'admin'
    );

    if (!token) return res.status(401).json({ error: 'Unauthorized' });

    const user = await auth.authenticateToken(token);

    if (!user) return res.status(401).json({ error: 'Unauthorized' });
    if (!ADMIN_ROLES.has(user.role)) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    req.adminUser = user;
    req.user = user;
    next();
  }

  app.get('/api/health', async (_req, res) => {
    let database = 'unknown';
    if (pool) {
      try {
        const [rows] = await pool.execute('SELECT 1 AS ok');
        database = rows && rows[0] && rows[0].ok ? 'connected' : 'queryFailed';
      } catch (e) {
        database = 'error';
      }
    }
    res.json({ status: 'ok', service: 'stea-master-api', database });
  });

  // --- Auth endpoints ---
  app.post('/api/auth/register', loginLimiter, async (req, res) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid email or password.' });
    const auditMeta = { ipHash: hashString(clientIp(req), ipHashSecret), ua: String(req.headers['user-agent'] || '').slice(0, 160) || undefined };
    const result = await auth.registerCustomer(parsed.data.email, parsed.data.password, auditMeta);
    if (!result.ok) return res.status(400).json({ error: result.error || 'Registration failed.' });
    setScopedSession(req, res, 'customer', result.token);
    // Referral attribution: best-effort, never blocks registration.
    // The referralCode field is read directly from the body (not part of the
    // credentials schema) so an invalid/expired code is silently ignored.
    const referralCode = req.body?.referralCode ? String(req.body.referralCode) : null;
    try {
      await applyReferralAttribution(result.user.id, referralCode, auditMeta, 'email');
    } catch (err) {
      console.error('[referral] post-register attribution failed', { code: err?.code || undefined });
    }
    res.json({ user: result.user });
  });

  app.post('/api/auth/google', loginLimiter, async (req, res) => {
    try {
      const idToken = String(req.body?.idToken || '');

      if (!idToken) {
        return res.status(400).json({
          error: 'Google sign-in token is required.'
        });
      }

      const {
        getApps,
        initializeApp,
        applicationDefault,
      } = require('firebase-admin/app');

      const { getAuth } = require('firebase-admin/auth');

      const adminApp =
        getApps()[0] ||
        initializeApp({
          credential: applicationDefault(),
          projectId: process.env.GOOGLE_CLOUD_PROJECT || 'steavpn',
        });

      const decoded = await getAuth(adminApp).verifyIdToken(idToken);

      const email = String(decoded?.email || '')
        .trim()
        .toLowerCase();

      const provider = decoded?.firebase?.sign_in_provider;

      if (
        !email ||
        decoded?.email_verified !== true ||
        provider !== 'google.com'
      ) {
        return res.status(401).json({
          error: 'Google authentication failed.'
        });
      }

      const auditMeta = {
        ipHash: hashString(clientIp(req), ipHashSecret),
        ua: String(req.headers['user-agent'] || '')
          .slice(0, 160) || undefined,
      };

      const result = await auth.googleCustomerLogin(
        email,
        auditMeta
      );

      if (!result) {
        return res.status(401).json({
          error: 'Google authentication failed.'
        });
      }

      setScopedSession(req, res, 'customer', result.token);
      // Referral attribution: best-effort, never blocks Google login.
      const referralCode = req.body?.referralCode ? String(req.body.referralCode) : null;
      try {
        await applyReferralAttribution(result.user.id, referralCode, auditMeta, 'google');
      } catch (err) {
        console.error('[referral] post-google attribution failed', { code: err?.code || undefined });
      }
      res.json({ user: result.user });
    } catch (error) {
      const short = String(error?.code || error?.message || 'error').slice(0, 120);
      // NOTE: NEVER include idToken, decoded payload contents, stack traces, or
      // Firebase credential internals in logs. The short string above is limited
      // to a bounded error code/message for triage.
      console.error('[auth/google] verify failed —', short);

      res.status(401).json({
        error: 'Google authentication failed.'
      });
    }
  });

  app.post('/api/auth/login', loginLimiter, async (req, res) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(401).json({ error: 'Invalid email or password.' });
    const auditMeta = { ipHash: hashString(clientIp(req), ipHashSecret), ua: String(req.headers['user-agent'] || '').slice(0, 160) || undefined };
    const result = await auth.customerLogin(parsed.data.email, parsed.data.password, auditMeta);
    if (!result) return res.status(401).json({ error: 'Invalid email or password.' });
    setScopedSession(req, res, 'customer', result.token);
    res.json({ user: result.user });
  });

  app.post('/api/auth/admin/login', loginLimiter, async (req, res) => {
    const parsed = credentialsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(401).json({ error: 'Invalid email or password.' });
    const auditMeta = { ipHash: hashString(clientIp(req), ipHashSecret), ua: String(req.headers['user-agent'] || '').slice(0, 160) || undefined };
    const result = await auth.login(parsed.data.email, parsed.data.password, auditMeta);
    if (!result) return res.status(401).json({ error: 'Invalid email or password.' });
    setScopedSession(req, res, 'admin', result.token);
    res.json({ user: result.user });
  });

  app.post('/api/auth/logout', requireAuth, async (req, res) => {
    try { await pool.execute('UPDATE users SET auth_version = auth_version + 1, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?', [req.user.id]); } catch (_) {}
    clearScopedSession(req, res, 'customer');
    res.status(204).end();
    try {
      await repos.audit.record('USER_LOGOUT', { actorUserId: req.user.id, metadata: { reason: 'userInitiated', versionBump: true } });
    } catch (_) {}
  });

  app.post('/api/auth/admin/logout', requireAdmin, async (req, res) => {
    try {
      await pool.execute(
        'UPDATE users SET auth_version = auth_version + 1, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?',
        [req.adminUser.id]
      );
    } catch (_) {}

    clearScopedSession(req, res, 'admin');
    res.status(204).end();

    try {
      await repos.audit.record('ADMIN_LOGOUT', {
        actorUserId: req.adminUser.id,
        metadata: {
          reason: 'userInitiated',
          versionBump: true,
        },
      });
    } catch (_) {}
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ user: auth.publicUser(req.user) });
  });

  app.post('/api/auth/change-password', requireAuth, async (req, res) => {
    const parsed = passwordChangeSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Password change failed.',
      });
    }

    if (req.user.role !== 'customer') {
      return res.status(403).json({
        error: 'Customer account required.',
      });
    }

    const result = await auth.changeCustomerPassword(
      req.user,
      parsed.data.currentPassword,
      parsed.data.newPassword
    );

    if (!result.ok) {
      return res.status(400).json({
        error:
          result.code === 'WEAK_PASSWORD'
            ? 'Password needs at least 6 characters.'
            : 'Current password is incorrect.',
        code: result.code,
      });
    }

    setScopedSession(req, res, 'customer', result.token);

    res.set('Cache-Control', 'no-store');
    res.json({
      success: true,
      user: result.user,
    });
  });

  app.post('/api/auth/admin/change-password', requireAdmin, async (req, res) => {
    const parsed = passwordChangeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Password change failed.' });
    const result = await auth.changePassword(
      req.adminUser,
      parsed.data.currentPassword,
      parsed.data.newPassword
    );
    if (!result.ok) {
      return res.status(400).json({
        error: result.code === 'WEAK_PASSWORD'
          ? 'Use at least 12 characters with upper, lower, number, and symbol.'
          : 'Password change failed.',
      });
    }
    setScopedSession(req, res, 'admin', result.token);
    res.json({ user: result.user });
  });

  // Temporary-password customers may authenticate only so they can
  // replace the administrator-issued password. Business/customer API access
  // remains blocked until the password has been changed.
  app.use('/api/customer', requireAuth, (req, res, next) => {
    if (Number(req.user?.must_change_password || 0) === 1) {
      res.set('Cache-Control', 'no-store');
      return res.status(428).json({
        error: 'Password change required.',
        code: 'PASSWORD_CHANGE_REQUIRED',
        mustChangePassword: true,
      });
    }

    next();
  });

  // --- Plans API ---
  app.get('/api/plans', async (_req, res) => {
    try {
      const activePlans = await repos.plans.listActive();
      res.json(activePlans);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch plans.' });
    }
  });

  // --- Public Payment Methods API (for checkout) ---
  app.get('/api/payment-methods', async (_req, res) => {
    try {
      const methods = await repos.paymentMethods.listEnabled();
      const withUrls = await Promise.all(
        methods.map(async (m) => ({
          code: m.code,
          displayName: m.display_name,
          recipientName: m.recipient_name,
          instructions: m.instructions,
          qrUrl: await getSignedUrl(m.qr_storage_path, { expiresMs: 60 * 60 * 1000 }),
          sortOrder: m.sort_order,
        }))
      );
      res.json(withUrls);
    } catch (err) {
      console.error('Public payment methods failed:', err.message);
      res.status(500).json({ error: 'Failed to fetch payment methods.' });
    }
  });

  // --- Public Business Settings API (subset for checkout) ---
  app.get('/api/business-settings', async (_req, res) => {
    try {
      const all = await repos.businessSettings.getAll();
      // Only expose checkout-relevant settings, not admin internals
      res.json({
        default_currency: all.default_currency || 'CNY',
        payment_instructions: all.payment_instructions || '',
        payment_support_text: all.payment_support_text || '',
        checkout_notice: all.checkout_notice || '',
        trial_enabled: all.trial_enabled || '1',
      });
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch business settings.' });
    }
  });

  // --- Admin VPN operational settings ---
  app.get('/api/admin/vpn/settings', requireAdmin, async (_req, res) => {
    try {
      const settings = await getVpnSettings();
      res.set('Cache-Control', 'no-store');
      res.json(settings);
    } catch (err) {
      console.error('VPN settings read failed', { message: err.message || String(err) });
      res.status(500).json({ error: 'Unable to load VPN settings.' });
    }
  });

  app.put('/api/admin/vpn/settings', requireAdmin, async (req, res) => {
    try {
      const parsed = vpnSettingsSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid VPN settings.' });
      }

      const map = {
        provisioning_enabled: 'vpn_provisioning_enabled',
        automatic_node_assignment: 'vpn_automatic_node_assignment',
        default_node_code: 'vpn_default_node_code',
        customer_device_registration_enabled: 'vpn_customer_device_registration_enabled',
        customer_qr_enabled: 'vpn_customer_qr_enabled',
        customer_config_download_enabled: 'vpn_customer_config_download_enabled',
        usage_monitoring_enabled: 'vpn_usage_monitoring_enabled',
        auto_disable_expired: 'vpn_auto_disable_expired',
        auto_disable_exhausted: 'vpn_auto_disable_exhausted',
        heartbeat_online_seconds: 'vpn_heartbeat_online_seconds',
        heartbeat_offline_seconds: 'vpn_heartbeat_offline_seconds',
        provisioning_lease_seconds: 'vpn_provisioning_lease_seconds',
        provisioning_max_attempts: 'vpn_provisioning_max_attempts',
        global_maintenance_mode: 'vpn_global_maintenance_mode',
      };

      for (const [key, value] of Object.entries(parsed.data)) {
        if (!(key in map)) continue;

        const stored =
          typeof value === 'boolean'
            ? (value ? '1' : '0')
            : value == null
              ? ''
              : String(value);

        await repos.businessSettings.set(map[key], stored, req.adminUser?.id || req.user?.id || null);
      }

      await repos.audit.record('VPN_SETTINGS_UPDATED', {
        actorUserId: req.adminUser?.id || req.user?.id || null,
        metadata: { fields: Object.keys(parsed.data) },
      });

      res.set('Cache-Control', 'no-store');
      res.json(await getVpnSettings());
    } catch (err) {
      console.error('VPN settings update failed', { message: err.message || String(err) });
      res.status(500).json({ error: 'Unable to update VPN settings.' });
    }
  });


  // --- Admin VPN node execution mode ---------------------------------
  //
  // Desired mode is persisted in business_settings, while actual mode
  // is reported by the authenticated node heartbeat.
  //
  // IMPORTANT:
  // - No wg-easy password/token/config is exposed to the browser.
  // - LIVE requires an explicit per-node confirmation phrase.
  // - SAFE is always allowed immediately.
  //
  const nodeExecutionModeSchema = z.object({
    mode: z.enum(['safe', 'live']),
    confirmation: z.string().max(100).optional().nullable(),
  });

  app.post('/api/admin/servers/:id/execution-mode', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);

      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid server id.' });
      }

      const parsed = nodeExecutionModeSchema.safeParse(req.body || {});

      if (!parsed.success) {
        return res.status(400).json({ error: 'Invalid execution mode request.' });
      }

      const node = await repos.vpnNodes.findById(id);

      if (!node) {
        return res.status(404).json({ error: 'Server not found.' });
      }

      const mode = parsed.data.mode;
      const runtime = nodeRuntimeState.get(id) || null;

      if (mode === 'live') {
        const expected = `ENABLE ${String(node.code || '').toUpperCase()}`;
        const supplied = String(parsed.data.confirmation || '').trim().toUpperCase();

        if (supplied !== expected) {
          return res.status(400).json({
            error: `Type "${expected}" to enable LIVE execution.`,
            confirmationRequired: expected,
          });
        }

        if (node.status !== 'active') {
          return res.status(409).json({
            error: 'Server must be active before LIVE execution can be enabled.'
          });
        }

        if (!node.provisioning_enabled) {
          return res.status(409).json({
            error: 'Provisioning must be enabled for this server before LIVE execution can be enabled.'
          });
        }

        if (!runtime || runtime.wireguardHealthy !== true) {
          return res.status(409).json({
            error: 'WireGuard engine health must be confirmed before LIVE execution can be enabled.'
          });
        }
      }

      const settingKey = `vpn_node_execution_mode_${String(node.code).toLowerCase()}`;

      await repos.businessSettings.set(
        settingKey,
        mode,
        req.adminUser?.id || req.user?.id || null
      );

      await repos.audit.record(
        mode === 'live'
          ? 'VPN_NODE_EXECUTION_LIVE_REQUESTED'
          : 'VPN_NODE_EXECUTION_SAFE_REQUESTED',
        {
          actorUserId: req.adminUser?.id || req.user?.id || null,
          metadata: {
            nodeId: id,
            nodeCode: node.code,
            requestedMode: mode,
          },
        }
      );

      res.set('Cache-Control', 'no-store');
      res.json({
        ok: true,
        nodeId: id,
        nodeCode: node.code,
        desiredExecutionMode: mode,
        currentExecutionMode: runtime?.executionMode || 'unknown',
      });
    } catch (err) {
      console.error('VPN node execution-mode update failed', {
        message: err.message || String(err)
      });
      res.status(500).json({ error: 'Unable to change node execution mode.' });
    }
  });

  // --- Customer Orders API ---
  // --- Public Localized Pricing API (read-only, short-lived cache, no secrets) ---
  app.get('/api/pricing/localized', async (req, res) => {
    try {
      const stripeSupportedSet = stripeSupportedCurrencyList();
      const stripeSupported = (c) => stripeSupportedSet.has(String(c).toUpperCase());
      const country = resolveCountryFromRequest(req, {
        preferredCountry: req.query.country ? String(req.query.country) : null,
      });
      let currency = resolveCustomerCurrency({
        country,
        preferredCurrency: req.query.currency ? String(req.query.currency) : null,
        stripeSupported,
      });
      if (!stripeSupported(currency)) currency = stripeSupported('USD') ? 'USD' : BASE_CURRENCY;
      // Use CNY for CN regardless of override — keeps existing behavior clean.
      if (country === 'CN') currency = 'CNY';
      const countryForDisplay = country || 'ZZ';
      const detectedCurrencyDefault = currencyForCountry(country);
      const detectedSymbol = symbolForCurrency(detectedCurrencyDefault);
      const symbol = symbolForCurrency(currency);

      const plansRows = await repos.plans.listActive();
      const { updatedAt: rateUpdatedAt } = await getFxRateInfo(BASE_CURRENCY, 'USD');
      // Compute per-period localized amounts using the FX path.
      const plans = await Promise.all(plansRows.map(async (p) => {
        const planBaseCurrency = String(p.currency || BASE_CURRENCY).toUpperCase();
        const priceForPeriod = async (period) => {
          const raw = Number(
            period === 'monthly' ? p.monthly_price :
            period === 'quarterly' ? p.quarterly_price :
            period === 'yearly' ? p.yearly_price :
            0
          );
          if (String(planBaseCurrency).toUpperCase() === String(currency).toUpperCase()) {
            return { amount: raw, formatted: formatMoney(raw, currency) };
          }
          const rate = await getFxRate(planBaseCurrency, currency);
          const converted = Number((raw * rate).toFixed(10));
          const rounded = roundForCommerce(converted, currency);
          return { amount: rounded, formatted: formatMoney(rounded, currency) };
        };
        const [monthly, quarterly, yearly] = await Promise.all([
          priceForPeriod('monthly'),
          priceForPeriod('quarterly'),
          priceForPeriod('yearly'),
        ]);
        return {
          id: p.id,
          code: p.code,
          name: p.name,
          bandwidthLimitGb: Number(p.bandwidth_limit_gb),
          maxDevices: Number(p.max_devices),
          isTrial: !!p.is_trial,
          baseCurrency: planBaseCurrency,
          monthly,
          quarterly,
          yearly,
        };
      }));

      res.set('Cache-Control', 'public, max-age=60, s-maxage=60, stale-while-revalidate=120, must-revalidate');
      return res.json({
        country: countryForDisplay,
        currency,
        symbol,
        detectedDefault: {
          country: countryForDisplay,
          currency: detectedCurrencyDefault,
          symbol: detectedSymbol,
        },
        baseCurrency: BASE_CURRENCY,
        rateUpdatedAt: rateUpdatedAt || new Date(0).toISOString(),
        supportedCurrencies: Array.from(SUPPORTED_CURRENCIES).filter((c) => stripeSupported(c)),
        plans,
      });
    } catch (err) {
      return res.status(503).json({ error: 'Pricing temporarily unavailable.' });
    }
  });
  // localized-end-end
  // --- Customer Orders API ---
  app.post('/api/orders', requireAuth, async (req, res) => {
    const parsed = orderCreateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid order parameters.' });

    const plan = await repos.plans.findByCode(parsed.data.planCode);
    if (!plan || !plan.is_active) return res.status(404).json({ error: 'Plan not found or inactive.' });

    /* --------------- MULTI-CURRENCY ORDER PRICING (START) --------------- */
    // Server-authoritative pricing.  The browser never decides the price.
    const billingPeriod = parsed.data.billingPeriod;
    let baseAmount;
    if (billingPeriod === 'trial') {
      if (!plan.is_trial) return res.status(400).json({ error: 'Plan does not support trial billing.' });
      baseAmount = 0;
    } else if (billingPeriod === 'monthly') {
      baseAmount = Number(plan.monthly_price);
    } else if (billingPeriod === 'quarterly') {
      baseAmount = Number(plan.quarterly_price);
    } else if (billingPeriod === 'yearly') {
      baseAmount = Number(plan.yearly_price);
    } else {
      return res.status(400).json({ error: 'Invalid billing period.' });
    }
    if (!Number.isFinite(baseAmount) || baseAmount < 0) {
      return res.status(500).json({ error: 'Plan pricing unavailable.' });
    }

    const baseCurrency = String(plan.currency || BASE_CURRENCY).toUpperCase();
    const stripeSupportedSet = stripeSupportedCurrencyList();
    const stripeSupported = (c) => stripeSupportedSet.has(String(c).toUpperCase());

    const countryCode = resolveCountryFromRequest(req, {
      preferredCountry: parsed.data.preferredCountry,
      savedCountry: (req.user && req.user.preferred_country) ? req.user.preferred_country : null,
    });
    let currency = resolveCustomerCurrency({
      country: countryCode,
      preferredCurrency: parsed.data.preferredCurrency,
      stripeSupported,
    });
    if (!stripeSupported(currency)) {
      const fallback = stripeSupported('USD')
        ? 'USD'
        : stripeSupported(baseCurrency)
          ? baseCurrency
          : 'USD';
      currency = fallback;
    }

    let finalAmount;
    let exchangeRate;
    if (String(baseCurrency).toUpperCase() === String(currency).toUpperCase()) {
      exchangeRate = 1;
      finalAmount = baseAmount;
    } else {
      exchangeRate = await getFxRate(baseCurrency, currency);
      const converted = Number((Number(baseAmount) * Number(exchangeRate)).toFixed(10));
      finalAmount = roundForCommerce(converted, currency);
    }
    if (!Number.isFinite(finalAmount) || finalAmount < 0) {
      return res.status(503).json({ error: 'Pricing temporarily unavailable.  Please try again shortly.' });
    }

    const amount = finalAmount;
    /* ---------------- MULTI-CURRENCY ORDER PRICING (END) ---------------- */

    // Reuse only an unfinished order with the same commercial snapshot.
    // A pending order for a different plan, billing period, currency or
    // pricing version must not silently drive the next checkout amount.
    const [openOrders] = await pool.execute(
      `SELECT o.*, p.name AS plan_name, p.code AS plan_code
         FROM orders o
         JOIN plans p ON p.id = o.plan_id
        WHERE o.user_id = ?
          AND o.plan_id = ?
          AND o.billing_period = ?
          AND UPPER(o.currency) = ?
          AND o.status IN ('pending_payment', 'payment_review')
          AND (o.pricing_version = ? OR o.pricing_version IS NULL)
          AND (o.base_amount = ? OR o.base_amount IS NULL)
          AND (UPPER(o.base_currency) = ? OR o.base_currency IS NULL)
        ORDER BY o.id DESC
        LIMIT 1`,
      [
        req.user.id,
        plan.id,
        billingPeriod,
        String(currency).toUpperCase(),
        PRICING_VERSION,
        baseAmount,
        String(baseCurrency).toUpperCase(),
      ]
    );

    if (openOrders.length > 0) {
      return res.status(200).json({
        order: openOrders[0],
        reused: true,
        existingOpenOrder: true,
      });
    }

    const orderNumber = generateOrderNumber();
    const order = await repos.orders.create({
      orderNumber,
      userId: req.user.id,
      planId: plan.id,
      billingPeriod,
      amount,
      currency,
      customerNote: parsed.data.customerNote || null,
      planNameSnapshot: plan.name,
      planCodeSnapshot: plan.code,
      bandwidthGbSnapshot: plan.bandwidth_limit_gb,
      maxDevicesSnapshot: plan.max_devices,
      baseAmount,
      baseCurrency,
      exchangeRate,
      countryCode,
      pricingVersion: PRICING_VERSION,
    });

    await repos.orderStatusHistory.record({
      orderId: order.id,
      oldStatus: null,
      newStatus: 'pending_payment',
      actorUserId: req.user.id,
      actorRole: req.user.role,
      note: 'Order created',
    });

    await repos.audit.record('ORDER_CREATED', {
      actorUserId: req.user.id,
      metadata: {
        orderNumber,
        planCode: plan.code,
        billingPeriod,
        baseAmount,
        baseCurrency,
        amount,
        currency,
        countryCode,
        exchangeRate,
        pricingVersion: PRICING_VERSION,
      },
    });

    res.status(201).json({ order });
  });

  app.get('/api/orders', requireAuth, async (req, res) => {
    const customerOrders = await repos.orders.listByUser(req.user.id);
    res.json(customerOrders);
  });

  app.get('/api/orders/:id', requireAuth, async (req, res) => {
    const order = await repos.orders.findById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    // IDOR protection: customers can only view their own orders
    if (!ADMIN_ROLES.has(req.user.role) && String(order.user_id) !== String(req.user.id)) {
      return res.status(404).json({ error: 'Order not found.' });
    }
    const payment = await repos.payments.findByOrderId(order.id);
    res.json({ order, payment });
  });

  app.post('/api/orders/:id/stripe-intent', requireAuth, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!stripe) return res.status(503).json({ error: 'Secure payment is temporarily unavailable.' });

    try {
      const order = await repos.orders.findById(req.params.id);
      if (!order) return res.status(404).json({ error: 'Order not found.' });
      if (String(order.user_id) !== String(req.user.id)) return res.status(404).json({ error: 'Order not found.' });
      if (order.status !== 'pending_payment') {
        return res.status(409).json({ error: 'This order is not awaiting online payment.' });
      }

      const currency = String(order.currency || '').trim().toUpperCase();
      const amountMinor = toStripeMinorUnits(order.amount, currency);
      const existingPayment = await repos.payments.findByOrderId(order.id);
      if (
        existingPayment &&
        existingPayment.provider === 'stripe' &&
        existingPayment.external_payment_id &&
        !['succeeded', 'canceled'].includes(String(existingPayment.external_payment_status || '').toLowerCase())
      ) {
        let existingIntent = null;

        try {
          existingIntent = await stripe.paymentIntents.retrieve(
            existingPayment.external_payment_id
          );
        } catch (retrieveErr) {
          if (retrieveErr?.code !== 'resource_missing') {
            throw retrieveErr;
          }

          await repos.audit.record('STRIPE_PAYMENT_INTENT_STALE', {
            actorUserId: req.user.id,
            targetUserId: order.user_id,
            metadata: {
              orderId: order.id,
              stalePaymentIntentId: existingPayment.external_payment_id,
            },
          });
        }

        if (
          existingIntent &&
          existingIntent.client_secret &&
          existingIntent.status !== 'canceled'
        ) {
          await repos.audit.record('STRIPE_PAYMENT_INTENT_REUSED', {
            actorUserId: req.user.id,
            targetUserId: order.user_id,
            metadata: { orderId: order.id, paymentIntentId: existingIntent.id },
          });

          return res.json({
            clientSecret: existingIntent.client_secret,
            paymentIntentId: existingIntent.id,
            orderId: order.id,
            orderNumber: order.order_number,
            amount: order.amount,
            currency,
          });
        }
      }

      const intent = await stripe.paymentIntents.create({
        amount: amountMinor,
        currency: currency.toLowerCase(),
        automatic_payment_methods: { enabled: true },
        receipt_email: order.user_email || req.user.email || undefined,
        metadata: {
          stea_order_id: String(order.id),
          stea_order_number: String(order.order_number || ''),
          stea_user_id: String(order.user_id),
          plan_code: String(order.plan_code || ''),
          billing_period: String(order.billing_period || ''),
        },
      }, {
        idempotencyKey: `stea-order-${order.id}-payment-intent-v1`,
      });

      if (
        existingPayment &&
        ['manual', 'stripe'].includes(String(existingPayment.provider || '').toLowerCase())
      ) {
        await pool.execute(
          `UPDATE payments
              SET method = 'stripe',
                  provider = 'stripe',
                  external_payment_id = ?,
                  external_payment_status = ?,
                  amount_claimed = ?,
                  currency = ?,
                  provider_metadata = ?,
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE id = ? AND order_id = ?`,
          [
            intent.id,
            intent.status,
            order.amount,
            currency,
            JSON.stringify({
              paymentIntentId: intent.id,
              createdFrom: 'customer_checkout',
              replacedStaleIntent:
                existingPayment.provider === 'stripe'
                  ? existingPayment.external_payment_id || null
                  : null,
            }),
            existingPayment.id,
            order.id,
          ]
        );
      } else {
        await repos.payments.create({
          orderId: order.id,
          userId: order.user_id,
          method: 'stripe',
          provider: 'stripe',
          externalPaymentId: intent.id,
          externalPaymentStatus: intent.status,
          amountClaimed: order.amount,
          currency,
          providerMetadata: { paymentIntentId: intent.id, createdFrom: 'customer_checkout' },
        });
      }

      await repos.audit.record('STRIPE_PAYMENT_INTENT_CREATED', {
        actorUserId: req.user.id,
        targetUserId: order.user_id,
        metadata: { orderId: order.id, paymentIntentId: intent.id, amount: order.amount, currency },
      });

      return res.json({
        clientSecret: intent.client_secret,
        paymentIntentId: intent.id,
        orderId: order.id,
        orderNumber: order.order_number,
        amount: order.amount,
        currency,
      });
    } catch (err) {
      /*
       * STRIPE INTENT RACE RECOVERY
       *
       * Two near-simultaneous checkout requests can both reach Stripe before
       * either request persists the payment row. Stripe's stable idempotency
       * key correctly returns the SAME PaymentIntent to both requests.
       *
       * The first request stores that intent. The second request can then hit
       * the database UNIQUE(provider, external_payment_id) constraint.
       *
       * That duplicate is not a payment failure. Re-read the order payment
       * mapping and return the already persisted Stripe intent.
       */
      if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
        try {
          const racedOrder = await repos.orders.findById(req.params.id);

          if (
            racedOrder &&
            String(racedOrder.user_id) === String(req.user.id) &&
            racedOrder.status === 'pending_payment'
          ) {
            const racedPayment = await repos.payments.findByOrderId(racedOrder.id);

            if (
              racedPayment &&
              racedPayment.provider === 'stripe' &&
              racedPayment.external_payment_id
            ) {
              const racedIntent = await stripe.paymentIntents.retrieve(
                racedPayment.external_payment_id
              );

              if (
                racedIntent &&
                racedIntent.client_secret &&
                racedIntent.status !== 'canceled'
              ) {
                await repos.audit.record('STRIPE_PAYMENT_INTENT_RACE_REUSED', {
                  actorUserId: req.user.id,
                  targetUserId: racedOrder.user_id,
                  metadata: {
                    orderId: racedOrder.id,
                    paymentIntentId: racedIntent.id,
                  },
                });

                const racedCurrency = String(
                  racedOrder.currency || ''
                ).trim().toUpperCase();

                return res.json({
                  clientSecret: racedIntent.client_secret,
                  paymentIntentId: racedIntent.id,
                  orderId: racedOrder.id,
                  orderNumber: racedOrder.order_number,
                  amount: racedOrder.amount,
                  currency: racedCurrency,
                });
              }
            }
          }
        } catch (recoveryErr) {
          console.error('[stripe] intent race recovery failed', {
            orderId: req.params.id,
            userId: req.user?.id,
            code: recoveryErr?.code || undefined,
          });
        }
      }

      console.error('[stripe] intent creation failed', {
        orderId: req.params.id,
        userId: req.user?.id,
        code: err?.code || undefined,
      });

      return res.status(500).json({
        error: 'Secure payment is temporarily unavailable.',
      });
    }
  });

  function optionalReceiptUpload(req, res, next) {
    const contentType = req.headers['content-type'] || '';
    if (contentType.includes('multipart/form-data')) {
      return imageUpload.single('receipt')(req, res, next);
    }
    next();
  }

  app.post('/api/orders/:id/payment', requireAuth, optionalReceiptUpload, async (req, res) => {
    const order = await repos.orders.findById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (String(order.user_id) !== String(req.user.id)) return res.status(404).json({ error: 'Order not found.' });
    if (order.status !== 'pending_payment') {
      if (order.status === 'payment_review') {
        return res.status(409).json({
          error: 'Payment is already under review.',
          code: 'PAYMENT_ALREADY_SUBMITTED',
        });
      }
      return res.status(400).json({ error: 'Order is not awaiting payment submission.' });
    }

    const parsed = paymentSubmitSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid payment details.' });

    // Handle receipt file upload if present
    let receiptStoragePath = null;
    let receiptContentType = null;
    let receiptSizeBytes = null;
    let receiptOriginalName = parsed.data.proofOriginalName || null;

    if (req.file) {
      if (!IMAGE_ALLOWED_MIME.has(req.file.mimetype)) {
        return res.status(400).json({ error: 'Invalid receipt file type. Allowed: PNG, JPEG, WEBP.' });
      }
      if (req.file.size > IMAGE_MAX_BYTES) {
        return res.status(400).json({ error: 'Receipt file too large. Max 5 MB.' });
      }
      try {
        const uploadResult = await uploadReceiptToGcs(order.id, req.file.buffer, req.file.mimetype);
        receiptStoragePath = uploadResult.path;
        receiptContentType = req.file.mimetype;
        receiptSizeBytes = req.file.size;
        receiptOriginalName = req.file.originalname || receiptOriginalName;
      } catch (uploadErr) {
        console.error('Receipt upload failed:', uploadErr.message);
        return res.status(500).json({ error: 'Receipt upload failed. Please try again.' });
      }
    }

    // If customer is replacing an existing receipt before review, delete the old one
    const existingPayment = await repos.payments.findByOrderId(order.id);
    if (existingPayment && existingPayment.receipt_storage_path && receiptStoragePath) {
      await deleteTemporaryReceipt(existingPayment, 'replacement');
    }

    let payment;
    if (existingPayment) {
      payment = await repos.payments.updateReceipt(existingPayment.id, {
        receiptStoragePath,
        receiptContentType,
        receiptSizeBytes,
      });
      if (receiptStoragePath) {
        await pool.execute(
          `UPDATE payments SET payer_name = ?, payment_reference = ?, proof_original_name = ?, amount_claimed = ?, method = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
          [parsed.data.payerName || existingPayment.payer_name || null,
           parsed.data.paymentReference || existingPayment.payment_reference || null,
           receiptOriginalName,
           order.amount,
           parsed.data.method,
           existingPayment.id]
        );
        payment = await repos.payments.findById(existingPayment.id);
      }
    } else {
      payment = await repos.payments.create({
        orderId: order.id,
        userId: req.user.id,
        method: parsed.data.method,
        payerName: parsed.data.payerName || null,
        paymentReference: parsed.data.paymentReference || null,
        proofStoragePath: null,
        proofOriginalName: receiptOriginalName,
        proofMimeType: receiptContentType,
        receiptStoragePath,
        receiptContentType,
        receiptSizeBytes,
        amountClaimed: order.amount,
        currency: order.currency,
      });
    }

    await pool.execute(
      `UPDATE orders SET status = 'payment_review', payment_status = 'submitted', updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
      [order.id]
    );

    await repos.orderStatusHistory.record({
      orderId: order.id,
      oldStatus: order.status,
      newStatus: 'payment_review',
      actorUserId: req.user.id,
      actorRole: req.user.role,
      note: receiptStoragePath ? 'Payment receipt submitted by customer' : 'Payment proof submitted by customer',
    });

    await repos.audit.record(receiptStoragePath ? 'PAYMENT_RECEIPT_UPLOADED' : 'PAYMENT_SUBMITTED', {
      actorUserId: req.user.id,
      metadata: { orderId: order.id, paymentId: payment.id, hasReceipt: !!receiptStoragePath },
    });

    const updatedOrder = await repos.orders.findById(order.id);
    res.json({ order: updatedOrder, payment });
  });

  // --- Customer receipt replacement (dedicated endpoint for clarity) ---
  app.post('/api/orders/:id/receipt', requireAuth, imageUpload.single('receipt'), async (req, res) => {
    const order = await repos.orders.findById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (String(order.user_id) !== String(req.user.id)) return res.status(404).json({ error: 'Order not found.' });
    if (order.status !== 'pending_payment' && order.status !== 'payment_review') {
      return res.status(400).json({ error: 'Order is not awaiting payment submission.' });
    }
    if (!req.file) return res.status(400).json({ error: 'No receipt file uploaded.' });
    if (!IMAGE_ALLOWED_MIME.has(req.file.mimetype)) {
      return res.status(400).json({ error: 'Invalid receipt file type. Allowed: PNG, JPEG, WEBP.' });
    }

    let payment = await repos.payments.findByOrderId(order.id);
    if (payment && payment.receipt_storage_path) {
      await deleteTemporaryReceipt(payment, 'replacement');
    }

    try {
      const uploadResult = await uploadReceiptToGcs(order.id, req.file.buffer, req.file.mimetype);
      if (payment) {
        payment = await repos.payments.updateReceipt(payment.id, {
          receiptStoragePath: uploadResult.path,
          receiptContentType: req.file.mimetype,
          receiptSizeBytes: req.file.size,
        });
        await pool.execute(
          `UPDATE payments SET proof_original_name = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
          [req.file.originalname || null, payment.id]
        );
        payment = await repos.payments.findById(payment.id);
      } else {
        payment = await repos.payments.create({
          orderId: order.id,
          userId: req.user.id,
          method: 'manual_wechat',
          proofOriginalName: req.file.originalname || null,
          proofMimeType: req.file.mimetype,
          receiptStoragePath: uploadResult.path,
          receiptContentType: req.file.mimetype,
          receiptSizeBytes: req.file.size,
          amountClaimed: order.amount,
          currency: order.currency,
        });
      }
    } catch (uploadErr) {
      console.error('Receipt upload failed:', uploadErr.message);
      return res.status(500).json({ error: 'Receipt upload failed. Please try again.' });
    }

    await repos.audit.record('PAYMENT_RECEIPT_REPLACED', {
      actorUserId: req.user.id,
      metadata: { orderId: order.id, paymentId: payment.id },
    });

    res.json({ order: await repos.orders.findById(order.id), payment });
  });

  // --- Authenticated free-trial endpoint ---
  //
  // Trial entitlement is strictly server-authoritative:
  //   - server decides when trial started / expires (TRIAL_DURATION_HOURS = 3)
  //   - server enforces one trial per user via transaction + user row FOR UPDATE lock +
  //     BOTH subscriptions + orders tables billing_period='trial' eligibility check
  //   - server reuses the shared commercial finalizeVerifiedOrder pipeline
  //   - browser never supplies planId, duration, startsAt, expiresAt, subscriptionId, entitlement
  //
  // Unauthenticated account creation from email-only input is NOT supported.
  //   * /trial routes unauthenticated users to the EXISTING /register page with email
  //     prefilled as initial value and next=/trial/claim. Secure password is chosen by user.
  //   * After registration or login with next=/trial/claim the now-authenticated user
  //     lands on /trial/claim which calls POST /api/trial/claim exactly once.
  //   * Account with existing session visits /trial and claims directly.
  //
  // Financial guard: trial orders are filtered from paid-sales KPIs using the canonical
  // condition billing_period <> 'trial'.

    /**
   * Authoritative trial eligibility + finalization helper.
   *
   * Server-authoritative only.  Caller MUST NOT supply planId, expiry,
   * duration, entitlement IDs, or subscription IDs.  All of those are
   * decided inside this transaction.
   *
   * Rules enforced:
   *   1. business_settings.trial_enabled === '1'.
   *   2. plans.code='trial' exists AND is_active = 1.
   *   3. ROW LOCK on users row (SELECT ... FOR UPDATE) serialises
   *      concurrent claims for the SAME account so two parallel requests
   *      cannot each slip through the eligibility check.
   *   4. WHILE holding the lock we check BOTH:
   *        subscriptions.user_id = ? AND billing_period = 'trial'
   *        orders.user_id = ? AND billing_period = 'trial'
   *      The order-side check protects against half-finished legacy
   *      states where a trial order was written but finalization bailed.
   *   5. Creates the zero-cost order using the EXACT canonical initial
   *      status that the commercial pipeline uses: status='pending_payment',
   *      payment_status='unpaid'.  Creating it with status='approved'
   *      caused the earlier critical bug where finalizeVerifiedOrder
   *      short-circuited the idempotent-return path BEFORE writing a
   *      subscription.
   *   6. Inserts a payments row so finalizeVerifiedOrder's generic
   *      UPDATE payments ... WHERE order_id = ? has a row to promote.
   *   7. Calls finalizeVerifiedOrder(conn, ...) with the real order.
   *      That function promotes payments→verified, order→approved,
   *      writes subscription with billing_period='trial', expires_at=
   *      server-start + TRIAL_DURATION_HOURS, peers rebound, audit rows.
   *   8. ASSERT Number(finalized.subscriptionId) > 0.  If missing we
   *      THROW so the transaction rolls back and the API never returns
   *      TRIAL_ACTIVATED without a real subscription.
   *   9. Re-reads created subscription FOR UPDATE, verifies: user_id
   *      matches, billing_period='trial', status='active', and that
   *      expires_at - starts_at ≈ 3 hours within ±60s tolerance.
   */
  async function claimTrialForUser(conn, { userId, actorUserId = null, source = 'free_trial' }) {
    if (!userId) throw new Error('userId required.');

    // 1. feature gate
    const settings = await repos.businessSettings.getAll();
    if (String(settings.trial_enabled || '1') !== '1') {
      const err = new Error('Trials are temporarily disabled.');
      err.code = 'TRIAL_DISABLED';
      throw err;
    }

    // 2. canonical trial plan
    const trialPlan = await repos.plans.findByCode('trial');
    if (!trialPlan || !trialPlan.is_active) {
      const err = new Error('Trial plan is currently unavailable.');
      err.code = 'TRIAL_PLAN_UNAVAILABLE';
      throw err;
    }

    // 3. Serialize claims for this account with a row-level user lock.
    //    This is the contract that makes the concurrent-request race safe.
    const [[lockedUser]] = await conn.execute(
      `SELECT id, email, status, role FROM users WHERE id = ? LIMIT 1 FOR UPDATE`,
      [userId]
    );
    if (!lockedUser) {
      const err = new Error('User not found.');
      err.code = 'ACCOUNT_REQUIRED';
      throw err;
    }
    if (String(lockedUser.status || '') !== 'active') {
      const err = new Error('Account is not active.');
      err.code = 'ACCOUNT_REQUIRED';
      throw err;
    }

    // 4. One-trial-per-user: BOTH subscriptions AND orders tables.
    //    Locking + ORDER checks together block the case where the legacy
    //    bug left approved orders with no subscription.
    const [[priorTrialSub]] = await conn.execute(
      `SELECT s.id
         FROM subscriptions s
        WHERE s.user_id = ?
          AND s.billing_period = 'trial'
        ORDER BY s.id DESC
        LIMIT 1`,
      [userId]
    );
    if (priorTrialSub) {
      const err = new Error('This account has already claimed its free trial.');
      err.code = 'TRIAL_ALREADY_USED';
      throw err;
    }

    const [[priorTrialOrder]] = await conn.execute(
      `SELECT o.id
         FROM orders o
        WHERE o.user_id = ?
          AND o.billing_period = 'trial'
        ORDER BY o.id DESC
        LIMIT 1`,
      [userId]
    );
    if (priorTrialOrder) {
      const err = new Error('This account has already claimed its free trial.');
      err.code = 'TRIAL_ALREADY_USED';
      throw err;
    }

    // 5. Canonical initial order state (matches repos.orders.create).
    //    status pending_payment + payment_status unpaid so
    //    finalizeVerifiedOrder enters its real approval path.
    const orderNumber = generateOrderNumber();
    const currency = String(trialPlan.currency || 'CNY');
    const [orderIns] = await conn.execute(
      `INSERT INTO orders
         (order_number, user_id, plan_id, plan_name_snapshot, plan_code_snapshot,
          bandwidth_gb_snapshot, max_devices_snapshot, billing_period,
          amount, currency, base_amount, base_currency, exchange_rate,
          pricing_version, status, payment_status, payment_provider,
          payment_reference, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'trial',
               0, ?, 0, ?, 1,
               ?, 'pending_payment', 'unpaid', 'free_trial',
               CONCAT('free-trial-', ?),
               CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
      [
        orderNumber,
        userId,
        trialPlan.id,
        trialPlan.name,
        trialPlan.code,
        trialPlan.bandwidth_limit_gb,
        trialPlan.max_devices,
        currency,
        currency,
        'legacy',
        orderNumber,
      ]
    );
    const orderId = Number(orderIns.insertId);

    // 6. Payments row so finalizeVerifiedOrder's UPDATE ... WHERE order_id
    //    block has a row to promote when paymentId = null.
    await conn.execute(
      `INSERT INTO payments
         (order_id, user_id, method, payer_name, payment_reference,
          status, created_at, updated_at)
       VALUES (?, ?, 'free_trial', 'free_trial', CONCAT('free-trial-pay-', ?),
               'submitted', CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
      [orderId, userId, orderNumber]
    );

    const order = { id: orderId };

    // 7. Canonical commercial pipeline.
    const finalized = await finalizeVerifiedOrder(conn, {
      order,
      actorUserId: actorUserId || userId,
      actorRole: 'customer',
      source,
      note: 'Free trial auto-approved (zero cost, 3-hour entitlement)',
      paymentId: null,
      externalPaymentId: null,
    });

    // 8. Hard assertion: no subscription id → throw → rollback → never
    //    TRIAL_ACTIVATED.  This fixes the earlier critical bug.
    const finalSubId = Number(finalized && finalized.subscriptionId);
    if (!Number.isFinite(finalSubId) || finalSubId <= 0) {
      const err = new Error('Trial finalization did not produce a subscription id.');
      err.code = 'TRIAL_SERVER_ERROR';
      throw err;
    }

    // 9. Re-read subscription FOR UPDATE, validate server-written values
    //    and 3-hour expiry math within ±60s tolerance.
    const [[subRow]] = await conn.execute(
      `SELECT id, user_id, plan_id, billing_period, status, starts_at, expires_at
         FROM subscriptions
        WHERE id = ?
        LIMIT 1
        FOR UPDATE`,
      [finalSubId]
    );
    if (!subRow) {
      const err = new Error('Subscription row missing after finalization.');
      err.code = 'TRIAL_SERVER_ERROR';
      throw err;
    }
    if (Number(subRow.user_id) !== Number(userId)) {
      const err = new Error('Subscription user_id mismatch after finalization.');
      err.code = 'TRIAL_SERVER_ERROR';
      throw err;
    }
    if (String(subRow.billing_period) !== 'trial') {
      const err = new Error('Subscription billing_period is not trial after finalization.');
      err.code = 'TRIAL_SERVER_ERROR';
      throw err;
    }
    if (String(subRow.status) !== 'active') {
      const err = new Error('Subscription status is not active after finalization.');
      err.code = 'TRIAL_SERVER_ERROR';
      throw err;
    }

    const startsAt = subRow.starts_at instanceof Date ? subRow.starts_at : new Date(subRow.starts_at);
    const expiresAt = subRow.expires_at instanceof Date ? subRow.expires_at : new Date(subRow.expires_at);
    const deltaMs = expiresAt.getTime() - startsAt.getTime();
    const expectedMs = TRIAL_DURATION_HOURS * 60 * 60 * 1000;
    if (Math.abs(deltaMs - expectedMs) > 60_000) {
      const err = new Error(
        `Trial expiry window not ≈ 3h (deltaMs=${deltaMs}, expected=${expectedMs})`
      );
      err.code = 'TRIAL_SERVER_ERROR';
      throw err;
    }

    // Refresh finalized.order so callers see post-approval state.
    const [[refreshedOrder]] = await conn.execute(
      `SELECT * FROM orders WHERE id = ? LIMIT 1`,
      [orderId]
    );
    finalized.order = refreshedOrder || finalized.order;
    finalized.subscription = subRow;

    return { trialPlan, order: finalized.order, finalized };
  }


  // Authenticated fallback: a user who already has an account lands here via
  // the /login?next=/trial/claim round-trip and claims their first trial.
  app.post('/api/trial/claim', requireAuth, async (req, res) => {
    const userId = Number(req.user.id);

    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();

      const result = await claimTrialForUser(connection, {
        userId,
        actorUserId: userId,
        source: 'free_trial_claim',
      });

      await connection.commit();

      try {
        await repos.audit.record('TRIAL_ACTIVATED', {
          actorUserId: userId,
          targetUserId: userId,
          metadata: {
            orderId: result.order?.id,
            subscriptionId: result.finalized?.subscriptionId,
            durationHours: TRIAL_DURATION_HOURS,
            via: 'claim',
          },
        });
      } catch (_) {}

      return res.status(201).json({
        code: 'TRIAL_ACTIVATED',
        message: 'Your 3-hour free trial is ready.',
        redirectTo: '/dashboard',
        durationHours: TRIAL_DURATION_HOURS,
      });
    } catch (err) {
      if (connection) {
        try { await connection.rollback(); } catch (_) {}
      }

      const code = String(err.code || '');

      if (code === 'TRIAL_DISABLED') {
        return res.status(403).json({
          code: 'TRIAL_DISABLED',
          error: 'Free trials are temporarily disabled. Please check back later.',
        });
      }

      if (code === 'TRIAL_PLAN_UNAVAILABLE') {
        return res.status(404).json({
          code: 'TRIAL_PLAN_UNAVAILABLE',
          error: 'Trial is currently unavailable. Please try again shortly.',
        });
      }

      if (code === 'TRIAL_ALREADY_USED') {
        return res.status(409).json({
          code: 'TRIAL_ALREADY_USED',
          error: 'You have already used your free trial.',
          redirectTo: '/trial/expired/',
        });
      }

      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({
          code: 'TRIAL_ALREADY_USED',
          error: 'You have already used your free trial.',
          redirectTo: '/trial/expired/',
        });
      }

      console.error('[trial/claim] failed', {
        userId,
        code: err?.code || undefined,
        message: String(err?.message || '').slice(0, 200),
      });

      return res.status(503).json({
        code: 'TRIAL_SERVER_ERROR',
        error: 'We couldn\u2019t start your trial right now. Please try again in a moment.',
      });
    } finally {
      if (connection) {
        try { connection.release(); } catch (_) {}
      }
    }
  });

  // --- Customer Dashboard & Devices API ---
  app.get('/api/dashboard', requireAuth, async (req, res) => {
    const activeSub = await repos.subscriptions.findActiveByUserId(req.user.id);
    const userOrders = await repos.orders.listByUser(req.user.id);
    const userDevices = await repos.devices.listByUser(req.user.id);
    const assignedUpstream = activeSub
      ? await repos.subscriptions.getAssignedUpstreamForCustomer(activeSub.id, req.user.id)
      : null;
    res.json({
      user: auth.publicUser(req.user),
      subscription: activeSub,
      assignedUpstream: assignedUpstream
        ? {
            id: assignedUpstream.id,
            name: assignedUpstream.name,
            subscriptionUrl: assignedUpstream.subscription_url,
            status: assignedUpstream.status,
            expiryDate: assignedUpstream.expiry_date,
            assignedAt: assignedUpstream.assigned_at,
          }
        : null,
      orders: userOrders,
      devices: userDevices,
    });
  });

  app.get('/api/devices', requireAuth, async (req, res) => {
    const userDevices = await repos.devices.listByUser(req.user.id);
    const userPeers = await repos.vpnWgPeers.listByUserId(req.user.id);
    const peersByDevice = new Map();
    for (const p of userPeers) {
      const did = Number(p.device_id);
      if (!did) continue;
      const arr = peersByDevice.get(did) || [];
      arr.push(p);
      peersByDevice.set(did, arr);
    }
    const devicesWithTelemetry = userDevices.map((d) => {
      const did = Number(d.id);
      const dt = aggregateDeviceTelemetry(peersByDevice.get(did) || [], nodeRuntimeState);
      return {
        ...d,
        latestHandshakeSeconds: dt.latestHandshakeSeconds,
        telemetryObservedAt: dt.telemetryObservedAt,
        hasRecentHandshake: dt.hasRecentHandshake,
        rxBytesTotal: dt.rxBytesTotal,
        txBytesTotal: dt.txBytesTotal,
      };
    });
    res.json(devicesWithTelemetry);
  });

  app.post('/api/devices', requireAuth, async (req, res) => {
    const parsed = deviceCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid device name.' });
    }

    const activeSub = await repos.subscriptions.findActiveByUserId(req.user.id);

    if (
      !activeSub ||
      activeSub.status !== 'active' ||
      (activeSub.expires_at && new Date(activeSub.expires_at).getTime() <= Date.now())
    ) {
      return res.status(400).json({
        error: 'Active subscription required to register a device.'
      });
    }

    const conn = await pool.getConnection();

    try {
      await conn.beginTransaction();

      // STEA_DEVICE_LIMIT_ECOSYSTEM_FINAL
      // Lock the subscription while counting pending/active devices so
      // simultaneous registrations cannot oversubscribe the customer's plan.
      const [[lockedSub]] = await conn.execute(
        `SELECT s.id, s.user_id, s.plan_id, s.order_id, s.status, s.expires_at,
                GREATEST(
                  1,
                  COALESCE(
                    NULLIF(o.max_devices_snapshot, 0),
                    NULLIF(p.max_devices, 0),
                    1
                  )
                ) AS max_devices
           FROM subscriptions s
           JOIN plans p ON p.id = s.plan_id
           LEFT JOIN orders o ON o.id = s.order_id
          WHERE s.id = ? AND s.user_id = ?
          LIMIT 1
          FOR UPDATE`,
        [activeSub.id, req.user.id]
      );

      if (
        !lockedSub ||
        lockedSub.status !== 'active' ||
        (lockedSub.expires_at && new Date(lockedSub.expires_at).getTime() <= Date.now())
      ) {
        await conn.rollback();
        return res.status(400).json({
          error: 'Active subscription required to register a device.'
        });
      }

      const maxDevices = Math.max(1, Number(lockedSub.max_devices || 1));

      const [[countRow]] = await conn.execute(
        `SELECT COUNT(*) AS n
           FROM vpn_devices
          WHERE user_id = ?
            AND subscription_id = ?
            AND status IN ('pending','active')`,
        [req.user.id, lockedSub.id]
      );

      if (Number(countRow?.n || 0) >= maxDevices) {
        await conn.rollback();
        return res.status(409).json({
          error: `Your plan supports ${maxDevices} device${maxDevices === 1 ? '' : 's'}. Remove an existing device to add another.`,
          code: 'DEVICE_LIMIT_REACHED',
          maxDevices,
          currentDevices: Number(countRow?.n || 0),
        });
      }

      const nodeSelection = await selectProvisioningNode();
      const node = nodeSelection.node;

      if (!nodeSelection.settings.customer_device_registration_enabled) {
        await conn.rollback();
        return res.status(503).json({
          error: 'Device registration is temporarily disabled.'
        });
      }

      if (!node) {
        await conn.rollback();
        return res.status(503).json({
          error: 'No healthy VPN server is currently available. Please try again shortly.'
        });
      }

      const [deviceResult] = await conn.execute(
        `INSERT INTO vpn_devices
            (user_id, subscription_id, node_id, device_name, platform, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [
          req.user.id,
          lockedSub.id,
          node.id,
          parsed.data.deviceName,
          parsed.data.platform || null,
        ]
      );

      const deviceId = Number(deviceResult.insertId);
      const idempotencyKey = `device_${deviceId}_provision_${lockedSub.id}`;

      const [jobResult] = await conn.execute(
        `INSERT INTO provisioning_jobs
            (user_id, subscription_id, device_id, node_id,
             job_type, status, idempotency_key,
             node_code_assignment, dry_run,
             created_at, updated_at)
         VALUES (?, ?, ?, ?, 'provision_subscription', 'pending',
                 ?, ?, 0, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [
          req.user.id,
          lockedSub.id,
          deviceId,
          node.id,
          idempotencyKey,
          node.code,
        ]
      );

      await conn.commit();

      const device = await repos.devices.findById(deviceId);

      await repos.audit.record('DEVICE_CREATED', {
        actorUserId: req.user.id,
        metadata: {
          deviceId,
          subscriptionId: lockedSub.id,
          provisioningJobId: Number(jobResult.insertId),
          nodeCode: node.code,
        },
      });

      return res.status(201).json({
        ...device,
        provisioningJobId: Number(jobResult.insertId),
        nodeCode: node.code,
        provisioningStatus: 'pending',
      });
    } catch (err) {
      try { await conn.rollback(); } catch (_) {}

      console.error('Device provisioning registration failed', {
        name: err.name,
        code: err.code || undefined,
      });

      return res.status(500).json({
        error: 'Unable to prepare VPN access for this device.'
      });
    } finally {
      conn.release();
    }
  });


  // ==========================================================
  // CUSTOMER PROFILE
  // ==========================================================

  app.get('/api/customer/profile', requireAuth, async (req, res) => {
    try {
      const [[user]] = await pool.execute(
        `SELECT
           id,
           email,
           full_name,
           phone,
           whatsapp_number,
           wechat_id,
           country,
           customer_class,
           preferred_language,
           status,
           created_at,
           last_login_at
         FROM users
         WHERE id = ?
         LIMIT 1`,
        [req.user.id]
      );

      if (!user) {
        return res.status(404).json({
          error: 'Customer profile not found.'
        });
      }

      const complete =
        Boolean(String(user.full_name || '').trim()) &&
        Boolean(String(user.country || '').trim()) &&
        Boolean(
          String(user.phone || '').trim() ||
          String(user.whatsapp_number || '').trim()
        );

      res.set('Cache-Control', 'no-store');

      res.json({
        id: user.id,
        email: user.email,
        fullName: user.full_name || '',
        phone: user.phone || '',
        whatsappNumber: user.whatsapp_number || '',
        wechatId: user.wechat_id || '',
        country: user.country || '',
        customerClass: user.customer_class || 'normal',
        preferredLanguage: normalizePreferredLanguage(user.preferred_language),
        status: user.status,
        createdAt: user.created_at,
        lastLoginAt: user.last_login_at,
        profileComplete: complete,
      });
    } catch (err) {
      console.error('Customer profile load failed', {
        name: err.name,
        code: err.code || undefined,
        message: err.message || String(err),
      });

      res.status(500).json({
        error: 'Unable to load profile.'
      });
    }
  });

  app.patch('/api/customer/profile', requireAuth, async (req, res) => {
    try {
      const parsed = customerProfileSchema.safeParse(req.body || {});

      if (!parsed.success) {
        return res.status(400).json({
          error: 'Invalid profile information.',
          details: parsed.error.issues,
        });
      }

      const p = parsed.data;
      const fields = [];
      const values = [];

      const put = (column, value) => {
        fields.push(`${column} = ?`);
        values.push(value);
      };

      if (p.fullName !== undefined) {
        put('full_name', p.fullName.trim() || null);
      }

      if (p.phone !== undefined) {
        put('phone', String(p.phone || '').trim() || null);
      }

      if (p.whatsappNumber !== undefined) {
        put('whatsapp_number', String(p.whatsappNumber || '').trim() || null);
      }

      if (p.wechatId !== undefined) {
        put('wechat_id', String(p.wechatId || '').trim() || null);
      }

      if (p.country !== undefined) {
        put('country', String(p.country || '').trim() || null);
      }

      if (p.preferredLanguage !== undefined) {
        put('preferred_language', p.preferredLanguage);
      }

      if (!fields.length) {
        return res.status(400).json({
          error: 'Nothing to update.'
        });
      }

      fields.push('updated_at = CURRENT_TIMESTAMP(6)');
      values.push(req.user.id);

      await pool.execute(
        `UPDATE users
            SET ${fields.join(', ')}
          WHERE id = ?`,
        values
      );

      await repos.audit.record('CUSTOMER_PROFILE_UPDATED', {
        actorUserId: req.user.id,
        targetUserId: req.user.id,
        metadata: {
          fields: Object.keys(p),
        },
      });

      const [[updated]] = await pool.execute(
        `SELECT
           id,
           email,
           full_name,
           phone,
           whatsapp_number,
           wechat_id,
           country,
           customer_class,
           preferred_language,
           status
         FROM users
         WHERE id = ?
         LIMIT 1`,
        [req.user.id]
      );

      const complete =
        Boolean(String(updated?.full_name || '').trim()) &&
        Boolean(String(updated?.country || '').trim()) &&
        Boolean(
          String(updated?.phone || '').trim() ||
          String(updated?.whatsapp_number || '').trim()
        );

      res.json({
        ok: true,
        profile: {
          id: updated.id,
          email: updated.email,
          fullName: updated.full_name || '',
          phone: updated.phone || '',
          whatsappNumber: updated.whatsapp_number || '',
          wechatId: updated.wechat_id || '',
          country: updated.country || '',
          customerClass: updated.customer_class || 'normal',
          preferredLanguage: normalizePreferredLanguage(updated.preferred_language),
          status: updated.status,
          profileComplete: complete,
        },
      });
    } catch (err) {
      console.error('Customer profile update failed', {
        name: err.name,
        code: err.code || undefined,
        message: err.message || String(err),
      });

      res.status(500).json({
        error: 'Unable to update profile.'
      });
    }
  });



  // ==========================================================
  // ADMIN CUSTOMER VPN ACCESS URL
  // ==========================================================
  //
  // Admin-only equivalent of customer subscription-link creation.
  // Plaintext token is returned only in this response and never stored.
  //
  app.post('/api/admin/users/:id/subscription-link', requireAdmin, async (req, res) => {
    try {
      const targetUserId = Number(req.params.id);

      if (!Number.isFinite(targetUserId) || targetUserId <= 0) {
        return res.status(400).json({
          error: 'Invalid customer id.'
        });
      }

      const [[targetUser]] = await pool.execute(
        `SELECT id, role, status, full_name, email
           FROM users
          WHERE id = ?
          LIMIT 1`,
        [targetUserId]
      );

      if (!targetUser || String(targetUser.role) !== 'customer') {
        return res.status(404).json({
          error: 'Customer not found.'
        });
      }

      const activeSub =
        await repos.subscriptions.findActiveByUserId(targetUserId);

      if (!activeSub) {
        return res.status(404).json({
          error: 'No VPN subscription found.'
        });
      }

      if (
        String(activeSub.status || '').toLowerCase() !== 'active' ||
        (
          activeSub.expires_at &&
          new Date(activeSub.expires_at).getTime() <= Date.now()
        )
      ) {
        return res.status(409).json({
          error: 'An active VPN subscription is required.'
        });
      }

      // Unlimited-device model:
      // every generated admin link represents one hidden installation.
      // Existing installation links remain valid and keep independent WG keys.
      let installation = await repos.devices.create({
        userId: targetUserId,
        subscriptionId: activeSub.id,
        deviceName: 'STEA Installation',
        platform: 'subscription-link',
        nodeId: null,
      });

      await repos.devices.setStatus(installation.id, 'active');
      installation = await repos.devices.findById(installation.id);

      if (!installation) {
        throw Object.assign(
          new Error('Installation creation failed.'),
          { code: 'INSTALLATION_CREATE_FAILED' }
        );
      }

      const rawToken =
        crypto.randomBytes(32).toString('base64url');

      const tokenHash = crypto
        .createHash('sha256')
        .update(rawToken, 'utf8')
        .digest('hex');

      const tokenPrefix = rawToken.slice(0, 12);

      await repos.subscriptionAccessTokens.create({
        userId: targetUserId,
        subscriptionId: activeSub.id,
        deviceId: installation.id,
        tokenHash,
        tokenPrefix,
      });

      await ensureInstallationServerProfiles({
        userId: targetUserId,
        subscription: activeSub,
        device: installation,
        actor: req.adminUser.id,
      });

      const requestOrigin =
        String(req.get('origin') || '').replace(/\/$/, '');

      const publicBase =
        requestOrigin && /^https?:\/\//i.test(requestOrigin)
          ? requestOrigin
          : 'https://steavpn.stea.africa';

      const encoded =
        encodeURIComponent(rawToken);

      const profileUrl =
        `${publicBase}/api/subscription/${encoded}`;

      const wireguardUrl =
        `${profileUrl}/wireguard`;

      const singboxUrl =
        `${profileUrl}/singbox`;

      const mihomoUrl =
        `${profileUrl}/mihomo`;

      await repos.audit.record(
        'ADMIN_SUBSCRIPTION_ACCESS_URL_CREATED',
        {
          actorUserId: req.adminUser.id,
          targetUserId,
          metadata: {
            subscriptionId: activeSub.id,
            tokenPrefix,
          },
        }
      );

      res.set('Cache-Control', 'no-store');

      return res.status(201).json({
        ok: true,
        userId: targetUserId,
        subscriptionId: activeSub.id,
        profileUrl,
        wireguardUrl,
        singboxUrl,
        mihomoUrl,
        tokenPrefix,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Admin subscription access URL creation failed', {
        name: err?.name,
        code: err?.code || undefined,
        message: err?.message || String(err),
      });

      return res.status(500).json({
        error: 'Unable to create VPN access links.'
      });
    }
  });


  // ==========================================================
  // CUSTOMER SUBSCRIPTION / PROFILE ACCESS URL
  // ==========================================================
  //
  // Security model:
  // - customer must be authenticated to create/reset a URL
  // - plaintext token is returned only at creation time
  // - MySQL stores SHA-256(token), never the plaintext token
  // - rotating the URL revokes all previous links for that subscription
  //
  // The public token URL becomes the foundation for:
  //   /api/subscription/:token
  //   /api/subscription/:token/wireguard
  //   /api/subscription/:token/wireguard/:peerId
  //   /api/subscription/:token/singbox
  //   /api/subscription/:token/mihomo
  //
  app.post('/api/customer/subscription-link', requireAuth, async (req, res) => {
    try {
      const activeSub = await repos.subscriptions.findActiveByUserId(req.user.id);

      if (!activeSub) {
        return res.status(404).json({
          error: 'No VPN subscription found.'
        });
      }

      if (
        String(activeSub.status || '').toLowerCase() !== 'active' ||
        (
          activeSub.expires_at &&
          new Date(activeSub.expires_at).getTime() <= Date.now()
        )
      ) {
        return res.status(409).json({
          error: 'An active VPN subscription is required.'
        });
      }

      // Unlimited-device model:
      // every generated subscription link represents one hidden installation.
      // Existing installation links stay active and keep their own WG keys.
      let installation = await repos.devices.create({
        userId: req.user.id,
        subscriptionId: activeSub.id,
        deviceName: 'STEA Installation',
        platform: 'subscription-link',
        nodeId: null,
      });

      await repos.devices.setStatus(installation.id, 'active');
      installation = await repos.devices.findById(installation.id);

      if (!installation) {
        throw Object.assign(
          new Error('Installation creation failed.'),
          { code: 'INSTALLATION_CREATE_FAILED' }
        );
      }

      const rawToken = crypto.randomBytes(32).toString('base64url');

      const tokenHash = crypto
        .createHash('sha256')
        .update(rawToken, 'utf8')
        .digest('hex');

      const tokenPrefix = rawToken.slice(0, 12);

      await repos.subscriptionAccessTokens.create({
        userId: req.user.id,
        subscriptionId: activeSub.id,
        deviceId: installation.id,
        tokenHash,
        tokenPrefix,
      });

      // Prepare every currently eligible STEA server for this installation.
      // This never disables profiles belonging to another installation.
      await ensureInstallationServerProfiles({
        userId: req.user.id,
        subscription: activeSub,
        device: installation,
        actor: req.user.id,
      });

      // Prefer the browser origin because production uses same-origin
      // Firebase Hosting -> Cloud Run rewrites.
      const requestOrigin = String(req.get('origin') || '').replace(/\/$/, '');

      const publicBase =
        requestOrigin && /^https?:\/\//i.test(requestOrigin)
          ? requestOrigin
          : 'https://steavpn.web.app';

      const profileUrl =
        `${publicBase}/api/subscription/${encodeURIComponent(rawToken)}`;

      const wireguardUrl =
        `${publicBase}/api/subscription/${encodeURIComponent(rawToken)}/wireguard`;

      const singboxUrl =
        `${publicBase}/api/subscription/${encodeURIComponent(rawToken)}/singbox`;

      const mihomoUrl =
        `${publicBase}/api/subscription/${encodeURIComponent(rawToken)}/mihomo`;

      await repos.audit.record('SUBSCRIPTION_ACCESS_URL_ROTATED', {
        actorUserId: req.user.id,
        targetUserId: req.user.id,
        metadata: {
          subscriptionId: activeSub.id,
          tokenPrefix,
        },
      });

      res.set('Cache-Control', 'no-store');

      return res.status(201).json({
        ok: true,
        subscriptionId: activeSub.id,

        // Generic STEA profile URL.
        profileUrl,

        // WireGuard .conf delivery endpoint (primary device).
        wireguardUrl,

        // sing-box JSON profile (Hiddify / NekoBox / sing-box clients).
        singboxUrl,

        // Mihomo / Clash.Meta YAML proxy (Clash Verge Rev / Mihomo Party).
        mihomoUrl,

        tokenPrefix,
        generatedAt: new Date().toISOString(),
      });
    } catch (err) {
      console.error('Subscription access URL creation failed', {
        name: err?.name,
        code: err?.code || undefined,
        message: err?.message || String(err),
      });

      return res.status(500).json({
        error: 'Unable to create VPN profile URL.'
      });
    }
  });


  app.delete('/api/customer/subscription-link', requireAuth, async (req, res) => {
    try {
      const activeSub = await repos.subscriptions.findActiveByUserId(req.user.id);

      if (!activeSub) {
        return res.status(404).json({
          error: 'No VPN subscription found.'
        });
      }

      const result =
        await repos.subscriptionAccessTokens.revokeAllForSubscription({
          userId: req.user.id,
          subscriptionId: activeSub.id,
        });

      await repos.audit.record('SUBSCRIPTION_ACCESS_URL_REVOKED', {
        actorUserId: req.user.id,
        targetUserId: req.user.id,
        metadata: {
          subscriptionId: activeSub.id,
          revokedCount: result.revokedCount,
        },
      });

      res.set('Cache-Control', 'no-store');

      return res.json({
        ok: true,
        revokedCount: result.revokedCount,
      });
    } catch (err) {
      console.error('Subscription access URL revoke failed', {
        name: err?.name,
        code: err?.code || undefined,
      });

      return res.status(500).json({
        error: 'Unable to revoke VPN profile URL.'
      });
    }
  });


  // Public token resolver.
  //
  // IMPORTANT:
  // This endpoint intentionally exposes no customer email, phone,
  // private key, config, QR, or internal database identifiers.
  //
  // It proves that the profile URL is valid and returns safe
  // subscription capabilities. Credential-producing subroutes are
  // implemented separately.
  app.get('/api/subscription/:token', async (req, res) => {
    try {
      const rawToken = String(req.params.token || '');

      if (
        rawToken.length < 32 ||
        rawToken.length > 128 ||
        !/^[A-Za-z0-9_-]+$/.test(rawToken)
      ) {
        return res.status(404).json({
          error: 'Subscription profile not found.'
        });
      }

      const tokenHash = crypto
        .createHash('sha256')
        .update(rawToken, 'utf8')
        .digest('hex');

      const access =
        await repos.subscriptionAccessTokens.findActiveByHash(tokenHash);

      if (!access) {
        return res.status(404).json({
          error: 'Subscription profile not found.'
        });
      }

      const subscription =
        await repos.subscriptions.findById(access.subscription_id);

      if (
        !subscription ||
        String(subscription.user_id) !== String(access.user_id)
      ) {
        return res.status(404).json({
          error: 'Subscription profile not found.'
        });
      }

      if (
        String(subscription.status || '').toLowerCase() !== 'active' ||
        (
          subscription.expires_at &&
          new Date(subscription.expires_at).getTime() <= Date.now()
        )
      ) {
        return res.status(410).json({
          error: 'This VPN subscription is no longer active.'
        });
      }

      // Best effort only. A failed last-used timestamp must never make
      // an otherwise valid subscription URL unavailable.
      try {
        await repos.subscriptionAccessTokens.touchLastUsed(access.id);
      } catch (_) {}

      const encodedToken = encodeURIComponent(rawToken);

      // Resolve the active WireGuard peers for this subscription so the
      // generic profile metadata can advertise safe per-device endpoints.
      // Only device id / name / platform are exposed — no keys, addresses,
      // or PII. Ownership is re-verified on every credential request.
      // Token metadata is installation-scoped. Never reveal peer IDs from
      // another installation, even when it belongs to the same subscription.
      const installationId = Number(access.device_id || 0);

      if (!Number.isFinite(installationId) || installationId <= 0) {
        return res.status(410).json({
          error: 'This VPN installation link must be regenerated.',
        });
      }

      const installation = await repos.devices.findById(installationId);

      if (
        !installation ||
        String(installation.user_id) !== String(access.user_id) ||
        String(installation.subscription_id) !== String(access.subscription_id) ||
        String(installation.status || '').toLowerCase() === 'revoked'
      ) {
        return res.status(404).json({
          error: 'Subscription profile not found.',
        });
      }

      const peerRows = (await repos.vpnWgPeers.listByDeviceId(installationId))
        .filter(
          (peer) =>
            String(peer.status || '').toLowerCase() === 'active' &&
            String(peer.subscription_id) === String(access.subscription_id) &&
            String(peer.user_id) === String(access.user_id)
        );

      const primaryPeer = selectPrimaryPeer(peerRows);

      // Kept as `devices` for backwards API compatibility for now, although
      // these rows are server profiles belonging to one hidden installation.
      const devices = peerRows.map((p) => ({
        peerId: Number(p.id),
        nodeCode: p.node_code || p.nodeCode || null,
        name: p.peer_name || null,
        primary: primaryPeer
          ? Number(p.id) === Number(primaryPeer.id)
          : false,
        wireguardUrl:
          `/api/subscription/${encodedToken}/wireguard/${Number(p.id)}`,
      }));

      res.set('Cache-Control', 'no-store');

      return res.json({
        service: 'STEA VPN',
        protocol: 'wireguard',
        status: String(subscription.status),
        plan: subscription.plan_name || subscription.plan_code || null,
        expiresAt: subscription.expires_at || null,
        bandwidthLimitGb: Number(subscription.bandwidth_limit_gb || 0),
        bandwidthUsedGb: Number(subscription.bandwidth_used_gb || 0),

        // Only formats that STEA can genuinely produce from its real
        // WireGuard infrastructure are advertised. VLESS/VMess/Trojan/
        // Shadowsocks/Hysteria2/TUIC are intentionally absent: STEA has
        // no such server infrastructure.
        profiles: {
          wireguard: {
            available: true,
            contentType: 'text/plain',
            // Primary (oldest active) device config. Per-device URLs are
            // listed under `devices` below.
            url: `/api/subscription/${encodedToken}/wireguard`,
          },
          singbox: {
            available: true,
            contentType: 'application/json',
            url: `/api/subscription/${encodedToken}/singbox`,
          },
          mihomo: {
            available: true,
            contentType: 'application/yaml',
            url: `/api/subscription/${encodedToken}/mihomo`,
          },
        },

        devices,
      });
    } catch (err) {
      console.error('Public subscription URL resolution failed', {
        name: err?.name,
        code: err?.code || undefined,
      });

      return res.status(500).json({
        error: 'Unable to load VPN subscription.'
      });
    }
  });

  // ==========================================================
  // WIREGUARD PROFILE FORMAT HELPERS
  // ==========================================================
  //
  // STEA runs real WireGuard infrastructure only. The pure format
  // helpers (parseWireGuardConfig / buildSingBoxConfig /
  // buildMihomoConfig) are imported from src/wireguardProfile.js and
  // unit-tested in isolation. They turn the transient WireGuard .conf
  // fetched from the node into the other client formats that genuinely
  // support a WireGuard outbound:
  //   - sing-box JSON profile  (Hiddify / NekoBox / sing-box)
  //   - Mihomo YAML proxy      (Clash Verge Rev / Mihomo Party)
  // No VLESS/VMess/Trojan/Shadowsocks/Hysteria2/TUIC values are ever
  // synthesised — there is no such server infrastructure.

  // Resolve + validate a subscription access token. Returns
  // { ok, access, subscription, encodedToken } on success, or
  // { ok: false, status, message } for 404/410. Centralised so every
  // /api/subscription/:token/* endpoint applies identical rules.
  // The pure shape/ownership/status rules live in
  // src/subscriptionAccessPolicy.js and are unit-tested in isolation.
  async function resolveSubscriptionAccess(rawToken) {
    const shape = validateTokenShape(rawToken);
    if (!shape.ok) return shape;
    const tokenHash = crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
    const access = await repos.subscriptionAccessTokens.findActiveByHash(tokenHash);
    if (!access) {
      return { ok: false, status: 404, message: 'Subscription profile not found.' };
    }
    const subscription = await repos.subscriptions.findById(access.subscription_id);
    const evalResult = evaluateAccess(access, subscription);
    if (!evalResult.ok) return evalResult;

    // New unlimited-device architecture:
    // every token belongs to exactly one hidden installation.
    // Legacy tokens without device_id are intentionally not credential-valid.
    const installationId = Number(access.device_id || 0);

    if (!Number.isFinite(installationId) || installationId <= 0) {
      return {
        ok: false,
        status: 410,
        message: 'This VPN installation link must be regenerated.',
      };
    }

    const installation = await repos.devices.findById(installationId);

    if (
      !installation ||
      String(installation.user_id) !== String(access.user_id) ||
      String(installation.subscription_id) !== String(access.subscription_id) ||
      String(installation.status || '').toLowerCase() === 'revoked'
    ) {
      return {
        ok: false,
        status: 404,
        message: 'Subscription profile not found.',
      };
    }

    return {
      ok: true,
      access,
      subscription: evalResult.subscription,
      installation,
      encodedToken: encodeURIComponent(rawToken),
    };
  }

  // Resolve the primary active/provisioned peer belonging ONLY to the
  // installation encoded into this token.
  async function resolvePrimaryPeer(access) {
    const rows = await repos.vpnWgPeers.listByDeviceId(access.device_id);

    return selectPrimaryPeer(
      rows.filter(
        (peer) =>
          String(peer.status || '').toLowerCase() === 'active' &&
          String(peer.subscription_id) === String(access.subscription_id) &&
          String(peer.user_id) === String(access.user_id)
      )
    );
  }

  // Shared token-based delivery: validate token, resolve primary peer
  // (when peerId omitted), then reuse the existing transient delivery
  // helper. Ownership is enforced in two layers:
  //   1. peerBelongsToSubscription() — the per-device endpoint
  //      refuses a peer that does not belong to the token's
  //      subscription (multi-device ownership gate).
  //   2. deliverTransientPayload() — refuses a peer that does not
  //      belong to the token's user.
  async function deliverSubscriptionProfile({ rawToken, peerId, jobType, extractor, res }) {
    const guard = await resolveSubscriptionAccess(rawToken);
    if (!guard.ok) {
      if (!res.headersSent) res.status(guard.status).json({ error: guard.message });
      return;
    }
    const { access } = guard;
    let resolvedPeerId = peerId;

    if (!resolvedPeerId) {
      const primary = await resolvePrimaryPeer(access);

      if (!primary) {
        if (!res.headersSent) {
          res.status(404).json({
            error: 'No active WireGuard profile is ready for this installation.',
          });
        }
        return;
      }

      resolvedPeerId = primary.id;
    } else {
      const peer = await repos.vpnWgPeers.findById(resolvedPeerId);

      // Strong installation boundary:
      // matching subscription alone is NOT sufficient because multiple
      // installations intentionally share one paid subscription.
      if (
        !peer ||
        !peerBelongsToSubscription(peer, access) ||
        String(peer.device_id) !== String(access.device_id) ||
        String(peer.user_id) !== String(access.user_id)
      ) {
        if (!res.headersSent) {
          res.status(404).json({
            error: 'Subscription profile not found.',
          });
        }
        return;
      }
    }

    return deliverTransientPayload({
      peerId: resolvedPeerId,
      userId: access.user_id,
      jobType,
      extractor,
      res,
      forceLive: true,
    });
  }

  // WireGuard .conf via secure token (primary device).
  app.get('/api/subscription/:token/wireguard', async (req, res) => {
    await deliverSubscriptionProfile({
      rawToken: req.params.token,
      jobType: 'fetch_config',
      extractor: (payload) => {
        const configText = payload?.config || payload?.configText || '';
        if (!configText || !/\[Interface\]/i.test(String(configText))) {
          if (!res.headersSent) return res.status(502).json({ error: 'Config unavailable from node.' });
          return;
        }
        res.set({
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'inline; filename="stea-vpn.conf"',
          'Cache-Control': 'no-store, no-cache',
        });
        if (!res.headersSent) res.send(String(configText));
      },
      res,
    });
  });

  // WireGuard .conf for a specific device (ownership verified).
  app.get('/api/subscription/:token/wireguard/:peerId', async (req, res) => {
    await deliverSubscriptionProfile({
      rawToken: req.params.token,
      peerId: req.params.peerId,
      jobType: 'fetch_config',
      extractor: (payload) => {
        const configText = payload?.config || payload?.configText || '';
        if (!configText || !/\[Interface\]/i.test(String(configText))) {
          if (!res.headersSent) return res.status(502).json({ error: 'Config unavailable from node.' });
          return;
        }
        res.set({
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': 'inline; filename="stea-vpn.conf"',
          'Cache-Control': 'no-store, no-cache',
        });
        if (!res.headersSent) res.send(String(configText));
      },
      res,
    });
  });

  function formatSubscriptionServerName(node) {
    const code = String(node?.code || '').toUpperCase();
    const rawName = String(node?.name || node?.code || 'Server').trim();

    if (code.startsWith('USA') || code.startsWith('US')) return '🇺🇸 STEA USA';
    if (code.startsWith('SG') || code.includes('SGP')) return '🇸🇬 STEA Singapore';
    if (code.startsWith('KR') || code.includes('KOREA')) return '🇰🇷 STEA Korea';
    if (code.startsWith('JP') || code.includes('TOKYO')) return '🇯🇵 STEA Tokyo';

    return `STEA ${rawName}`;
  }

  /**
   * Reuse deliverTransientPayload without exposing a partial HTTP response.
   * Successful configs remain transient/encrypted exactly like the existing
   * profile delivery path.
   */
  async function fetchSubscriptionWireGuardConfig({ peer, userId }) {
    let configText = '';
    let failure = null;

    const sink = {
      headersSent: false,
      statusCode: 200,
      status(code) {
        this.statusCode = Number(code) || 500;
        return this;
      },
      json(body) {
        failure = {
          status: this.statusCode || 500,
          body,
        };
        this.headersSent = true;
        return body;
      },
      send(body) {
        this.headersSent = true;
        return body;
      },
      set() {
        return this;
      },
    };

    await deliverTransientPayload({
      peerId: peer.id,
      userId,
      jobType: 'fetch_config',
      extractor: (payload) => {
        const text = String(payload?.config || payload?.configText || '');
        if (/\[Interface\]/i.test(text) && /\[Peer\]/i.test(text)) {
          configText = text;
        }
        return text;
      },
      res: sink,
      forceLive: true,
    });

    return {
      configText,
      failure,
    };
  }

  async function waitForInstallationActivePeers({
    installationId,
    subscriptionId,
    desiredNodeIds,
    timeoutMs = 12000,
  }) {
    const desired = new Set(
      (desiredNodeIds || [])
        .map(Number)
        .filter((id) => Number.isFinite(id) && id > 0)
    );

    const deadline = Date.now() + Math.max(0, Number(timeoutMs) || 0);

    while (true) {
      const rows = (await repos.vpnWgPeers.listByDeviceId(installationId))
        .filter(
          (peer) =>
            String(peer.status || '').toLowerCase() === 'active' &&
            String(peer.subscription_id) === String(subscriptionId) &&
            peer.wg_peer_id &&
            peer.node_id
        );

      if (!desired.size) return rows;

      const activeNodeIds = new Set(
        rows.map((peer) => Number(peer.node_id))
      );

      const complete = Array.from(desired).every(
        (nodeId) => activeNodeIds.has(nodeId)
      );

      if (complete || Date.now() >= deadline) {
        return rows;
      }

      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }

  async function collectInstallationSubscriptionEntries({ rawToken, res }) {
    const guard = await resolveSubscriptionAccess(rawToken);

    if (!guard.ok) {
      res.status(guard.status).json({ error: guard.message });
      return null;
    }

    const { access, subscription, installation } = guard;

    const usedGb = Number(subscription.bandwidth_used_gb || 0);
    const limitGb = Number(subscription.bandwidth_limit_gb || 0);

    if (limitGb > 0 && usedGb >= limitGb) {
      res.status(410).json({
        error: 'This VPN subscription has exhausted its data allowance.',
        code: 'BANDWIDTH_EXHAUSTED',
      });
      return null;
    }

    const ensured = await ensureInstallationServerProfiles({
      userId: access.user_id,
      subscription,
      device: installation,
      actor: access.user_id,
    });

    const rows = await waitForInstallationActivePeers({
      installationId: installation.id,
      subscriptionId: access.subscription_id,
      desiredNodeIds: ensured.eligibleNodeIds,
      timeoutMs: 12000,
    });

    const byNode = new Map();

    for (const peer of rows) {
      if (!peer?.wg_peer_id || !peer?.node_id) continue;
      if (String(peer.user_id) !== String(access.user_id)) continue;
      const key = String(peer.node_id);
      if (!byNode.has(key)) byNode.set(key, peer);
    }

    const peers = Array.from(byNode.values());

    if (!peers.length) {
      res.status(404).json({
        error: 'No active STEA server profiles are ready yet.',
      });
      return null;
    }

    const nodes = await repos.vpnNodes.list();
    const nodeById = new Map(
      nodes.map((node) => [String(node.id), node])
    );

    const fetched = await Promise.all(
      peers.map(async (peer) => {
        const result = await fetchSubscriptionWireGuardConfig({
          peer,
          userId: access.user_id,
        });

        if (!result.configText) return null;

        const parsed = parseWireGuardConfig(result.configText);
        if (!parsed) return null;

        const node = nodeById.get(String(peer.node_id));

        return {
          name: formatSubscriptionServerName(node),
          parsed,
        };
      })
    );

    const entries = fetched.filter(Boolean);

    if (!entries.length) {
      res.status(502).json({
        error: 'No STEA server configuration is currently available.',
      });
      return null;
    }

    try {
      await repos.subscriptionAccessTokens.touchLastUsed(access.id);
    } catch (_) {}

    return { access, subscription, installation, entries };
  }

  // sing-box JSON subscription containing every active, provisioned STEA
  // WireGuard server for this installation. Fetching this URL never creates
  // a new installation; it only repairs/finishes server profiles for the
  // installation already bound to the token.
  app.get('/api/subscription/:token/singbox', async (req, res) => {
    try {
      const collected = await collectInstallationSubscriptionEntries({
        rawToken: req.params.token,
        res,
      });

      if (!collected || res.headersSent) return;

      const profile = buildSingBoxSubscription(collected.entries);

      if (!profile) {
        return res.status(502).json({
          error: 'No STEA server configuration is currently available.',
        });
      }

      let jsonStr;
      try {
        jsonStr = JSON.stringify(profile);
        JSON.parse(jsonStr);
      } catch (_) {
        return res.status(500).json({
          error: 'Failed to build sing-box profile.',
        });
      }

      res.set({
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': 'inline; filename="stea-singbox.json"',
        'Profile-Title': 'STEA VPN',
        'Profile-Update-Interval': '1',
        'Cache-Control': 'no-store, no-cache',
      });

      return res.send(jsonStr);
    } catch (err) {
      console.error('sing-box subscription delivery failed', {
        name: err?.name,
        code: err?.code || undefined,
      });

      if (!res.headersSent) {
        return res.status(500).json({
          error: 'Unable to deliver sing-box subscription.',
        });
      }
    }
  });

  // One Mihomo / Clash.Meta subscription containing every active,
  // provisioned STEA WireGuard server for this subscription.
  app.get('/api/subscription/:token/mihomo', async (req, res) => {
    try {
      const collected = await collectInstallationSubscriptionEntries({
        rawToken: req.params.token,
        res,
      });

      if (!collected || res.headersSent) return;

      const yamlStr = buildMihomoSubscription(collected.entries);

      if (!yamlStr) {
        return res.status(502).json({
          error: 'No STEA server configuration is currently available.',
        });
      }

      res.set({
        'Content-Type': 'application/yaml; charset=utf-8',
        'Content-Disposition': 'inline; filename="stea-vpn.yaml"',
        'Profile-Title': 'STEA VPN',
        'Profile-Update-Interval': '1',
        'Cache-Control': 'no-store, no-cache',
      });

      return res.send(yamlStr);
    } catch (err) {
      console.error('multi-server subscription delivery failed', {
        name: err?.name,
        code: err?.code || undefined,
      });

      if (!res.headersSent) {
        return res.status(500).json({
          error: 'Unable to build STEA VPN subscription.',
        });
      }
    }
  });


  // --- Customer: device rename + revoke + VPN config delivery + usage ---
  app.put('/api/devices/:id', requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid device id.' });
      const newName = req.body?.deviceName;
      const renamed = await repos.devices.rename(id, req.user.id, newName);
      if (!renamed) return res.status(404).json({ error: 'Device not found.' });
      await repos.audit.record('DEVICE_RENAMED', { actorUserId: req.user.id, metadata: { deviceId: id, newName: String(newName||'').slice(0,128) } });
      res.json(renamed);
    } catch (err) {
      res.status(500).json({ error: 'Failed to rename device.' });
    }
  });

  app.post('/api/devices/:id/revoke', requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid device id.' });
      const dev = await repos.devices.findById(id);
      if (!dev || String(dev.user_id) !== String(req.user.id)) return res.status(404).json({ error: 'Device not found.' });

      // MULTI-SERVER: a device may now have peers on MANY nodes. Revoke must
      // reach every non-revoked peer so no orphan WireGuard peer is left
      // active on any node. (Phase 16)
      const allPeers = await repos.vpnWgPeers.listByDeviceId(id);
      const peersToRevoke = allPeers.filter(
        (p) => p.status !== 'revoked' && p.wg_peer_id && p.node_id
      );

      // repos.devices.revoke() flips the device + ALL its peer rows to
      // revoked (WHERE device_id = ?, no LIMIT) — safe for multi-peer.
      const revoked = await repos.devices.revoke(id, req.user.id);

      // Enqueue a revoke_peer job on each owning node. Best-effort per node;
      // the DB row is already revoked, so a node-agent failure leaves a
      // revoked peer row (not an active orphan) — reconciled on next sync.
      const enqueued = [];
      for (const peer of peersToRevoke) {
        try {
          const job = await repos.provisioningJobs.enqueueJobForPeer({ peer, jobType: 'revoke_peer' });
          enqueued.push({ peerId: peer.id, nodeId: peer.node_id, jobId: job && job.id });
        } catch (_) { /* best effort; row already revoked */ }
      }

      await repos.audit.record('DEVICE_REVOKED', {
        actorUserId: req.user.id,
        metadata: { deviceId: id, peerCount: allPeers.length, enqueuedJobs: enqueued.length },
      });
      res.json({ ...revoked, peersRevoked: allPeers.length, enqueuedJobs: enqueued });
    } catch (err) {
      res.status(500).json({ error: 'Failed to revoke device.' });
    }
  });

  app.delete('/api/devices/:id', requireAuth, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid device id.' });
      const dev = await repos.devices.findById(id);
      if (!dev || String(dev.user_id) !== String(req.user.id)) return res.status(404).json({ error: 'Device not found.' });

      const allPeers = await repos.vpnWgPeers.listByDeviceId(id);
      const peersToRevoke = allPeers.filter(
        (p) => p.status !== 'revoked' && p.wg_peer_id && p.node_id
      );

      const _revoked = await repos.devices.revoke(id, req.user.id);

      const enqueued = [];
      for (const peer of peersToRevoke) {
        try {
          const job = await repos.provisioningJobs.enqueueJobForPeer({ peer, jobType: 'revoke_peer' });
          enqueued.push({ peerId: peer.id, nodeId: peer.node_id, jobId: job && job.id });
        } catch (_) { /* best effort */ }
      }

      await repos.audit.record('DEVICE_DELETED', {
        actorUserId: req.user.id,
        metadata: { deviceId: id, peerCount: allPeers.length, enqueuedJobs: enqueued.length },
      });

      res.json({ ok: true, deviceId: id, status: 'revoked', enqueuedJobs: enqueued.length });
    } catch (err) {
      console.error('device delete failed', err && err.message);
      res.status(500).json({ error: 'Failed to delete device.' });
    }
  });

  // Authenticated owner-only usage breakdown: per-device + subscription total.
  app.get('/api/customer/usage', requireAuth, async (req, res) => {
    try {
      const sub = await repos.subscriptions.findActiveByUserId(req.user.id);
      if (!sub) return res.json({ subscription: null, devices: [], totalUsedGb: 0, totalLimitGb: 0 });
      const peers = await repos.vpnWgPeers.listBySubscriptionId(sub.id);
      // Sum per subscription (master authoritative)
      const subUsed = Number(sub.bandwidth_used_gb || 0);
      const subLimit = Number(sub.bandwidth_limit_gb || 0);
      // Device-level breakdown
      const deviceMap = new Map();
      for (const p of peers) {
        if (!p.device_id) continue;
        const prior = deviceMap.get(p.device_id) || { deviceId: p.device_id, rxBytes: 0, txBytes: 0, peers: 0 };
        prior.rxBytes += Number(p.latest_rx_bytes || 0);
        prior.txBytes += Number(p.latest_tx_bytes || 0);
        prior.peers += 1;
        deviceMap.set(p.device_id, prior);
      }
      const devices = await repos.devices.listByUser(req.user.id);
      const deviceUsage = devices.map((d) => {
        const u = deviceMap.get(d.id) || { rxBytes: 0, txBytes: 0, peers: 0 };
        const usedGb = (u.rxBytes + u.txBytes) / 1_000_000_000;
        return {
          deviceId: d.id,
          deviceName: d.device_name,
          platform: d.platform,
          status: d.status,
          peerStatus: d.peerStatus || d.peer_status || null,
          nodeCode: d.nodeCode || d.node_code || null,
          nodeCountry: d.nodeCountry || d.node_country || null,
          usedGb: Math.round(usedGb * 1000) / 1000,
          latestMetricsAt: d.latestMetricsAt || d.latest_metrics_at || null,
        };
      });
      res.set('Cache-Control', 'no-store');
      res.json({
        subscription: {
          id: sub.id,
          status: sub.status,
          planName: sub.plan_name,
          planCode: sub.plan_code,
          expiresAt: sub.expires_at,
          totalUsedGb: Math.round(subUsed * 1000) / 1000,
          totalLimitGb: subLimit,
          remainingGb: Math.max(0, Math.round((subLimit - subUsed) * 1000) / 1000),
        },
        devices: deviceUsage,
      });
    } catch (err) {
      res.status(500).json({ error: 'Failed to load usage.' });
    }
  });

  // Owner-only VPN config delivery. Creates a transient fetch_config job
  // pinned to the node that owns this peer, waits for the node agent to
  // claim + respond, returns the config text. Scrubs stored result after
  // delivery.
  //
  // `peerId` and `userId` are passed explicitly so the same helper backs
  // both the authenticated customer endpoints (/api/customer/*) and the
  // public tokenized profile endpoints (/api/subscription/:token/*).
  // Ownership is always enforced against `userId`.
  function normalizeWireGuardEndpoint(configText, peer) {
  const host = String(peer?.node_public_hostname || '').trim();
  // Use node_wireguard_port if valid, otherwise default to 51820.
  const port = Number.isInteger(peer?.node_wireguard_port) && peer?.node_wireguard_port >= 1 && peer?.node_wireguard_port <= 65535
    ? Number(peer?.node_wireguard_port)
    : 51820;

  if (
    !host ||
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    !/\[Interface\]/i.test(String(configText || '')) ||
    !/\[Peer\]/i.test(String(configText || ''))
  ) {
    return configText;
  }

  const endpointHost = host.includes(':') && !host.startsWith('[')
    ? `[${host}]`
    : host;

  const endpointLine = `Endpoint = ${endpointHost}:${port}`;
  const parsed = parseWireGuardConfig(configText);

  if (!parsed) {
    return configText;
  }

  const privateKeyMatch = String(configText).match(/^PrivateKey\s*=\s*(.+)$/mi);
  const presharedKeyMatch = String(configText).match(/^PresharedKey\s*=\s*(.+)$/mi);
  const formattedAddresses = (parsed.addresses || []).map((addr) => {
    const trimmed = String(addr || '').trim();
    if (/\d+\.\d+\.\d+\.\d+/.test(trimmed)) {
      return trimmed.replace(/\/\d+$/, '') + '/32';
    }
    if (trimmed.includes(':')) {
      return trimmed.replace(/\/\d+$/, '') + '/128';
    }
    return trimmed;
  }).filter(Boolean);
  const address = formattedAddresses.join(', ');

  if (!privateKeyMatch || !address || !parsed.publicKey) {
      return configText;
    }

    const interfaceLines = [
      '[Interface]',
      `PrivateKey = ${privateKeyMatch[1].trim()}`,
      `Address = ${address}`,
      'DNS = 1.1.1.1, 8.8.8.8',
      'MTU = 1380',
    ];

    const peerLines = [
      '[Peer]',
      `PublicKey = ${parsed.publicKey}`,
    ];

    if (presharedKeyMatch) {
      peerLines.push(`PresharedKey = ${presharedKeyMatch[1].trim()}`);
    }

    peerLines.push(
      'AllowedIPs = 0.0.0.0/0',
      'PersistentKeepalive = 25',
      endpointLine,
    );

    return `${interfaceLines.join('\n')}\n\n${peerLines.join('\n')}\n`;
  }

  async function wireGuardQrSvgFromConfig(configText) {
    return QRCode.toString(String(configText), {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 2,
      scale: 4,
    });
  }

  async function deliverTransientPayload({ peerId, userId, jobType, extractor, res, forceLive = false }) {
    try {
      const pid = Number(peerId);
      if (!Number.isFinite(pid) || pid <= 0) return res.status(400).json({ error: 'Invalid peer id.' });
      const peer = await repos.vpnWgPeers.findByIdWithOwner(pid);
      if (!peer) return res.status(404).json({ error: 'Peer not found.' });
      // IDOR: caller must own the device tied to this peer.
      const ownerId = peer.device_user_id ?? peer.user_id;
      if (String(ownerId) !== String(userId)) return res.status(404).json({ error: 'Peer not found.' });
      if (!peer.wg_peer_id || !peer.node_id) return res.status(400).json({ error: 'Peer not provisioned yet.' });
      if (peer.status === 'revoked') return res.status(410).json({ error: 'Peer revoked.' });

      const ownershipTuple = {
        peer_id: peer.id,
        device_id: peer.device_id,
        user_id: peer.user_id,
        subscription_id: peer.subscription_id,
        node_id: peer.node_id,
      };

      // QR remains a distinct transient fetch_qrcode operation. Only config
      // delivery may use the encrypted profile cache.
      const cachedConfig = forceLive
        ? null
        : readCachedWireGuardConfig({ peerRow: peer, userId, jobType });

      if (cachedConfig) {
        return await extractor({
          config: cachedConfig,
          __profileFastPath: true,
        });
      }

      const transient = await repos.provisioningJobs.enqueueTransientPeerJob({ jobType, peer, userId: ownerId });
      // Poll up to ~90s
      const deadline = Date.now() + 90000;
      let finalRow = null;
      while (Date.now() < deadline) {
        // Poll only the small provisioning_jobs row. Do not sort rows containing
        // result_json because QR SVG/config payloads can be large.
        const [jobRows] = await pool.execute(
          `SELECT id, status, completed_at, last_error_code, last_error_message
             FROM provisioning_jobs
            WHERE id = ?
            LIMIT 1`,
          [transient.id],
        );

        const row = jobRows[0];

        if (row && (row.status === 'completed' || row.status === 'failed')) {
          // Resolve the newest result ID first, without loading/sorting its
          // potentially large credential payload.
          const [resultRows] = await pool.execute(
            `SELECT id AS r_id, result_status, safe_summary, result_json,
                    created_at AS rc_at
               FROM provisioning_job_results
              WHERE id = (
                SELECT MAX(id)
                  FROM provisioning_job_results
                 WHERE job_id = ?
                   AND result_status IN ('succeeded','failed','dry-run')
              )
              LIMIT 1`,
            [transient.id],
          );

          finalRow = {
            ...row,
            ...(resultRows[0] || {}),
          };
          break;
        }
        await new Promise(r => setTimeout(r, 500));
      }
      if (!finalRow) return res.status(504).json({ error: 'Node not responding. Try again later.' });
      if (finalRow.status === 'failed') return res.status(502).json({ error: 'Node failed to retrieve config.', code: finalRow.last_error_code });
      let payload = null;
      try { payload = finalRow.result_json ? (typeof finalRow.result_json === 'string' ? JSON.parse(finalRow.result_json) : finalRow.result_json) : null; } catch (_) { payload = null; }
      if (jobType === 'fetch_config') {
        const configText = String(payload?.config || payload?.configText || '');
        if (/\[Interface\]/i.test(configText) && /\[Peer\]/i.test(configText)) {
          const normalizedConfigText = normalizeWireGuardEndpoint(configText, peer);
          payload = {
            ...(payload || {}),
            config: normalizedConfigText,
            configText: normalizedConfigText,
          };
          const generatedAt = new Date();
          const encrypted = encryptProfileMaterial({
            plaintextObj: {
              wireguardConfig: normalizedConfigText,
              profileGeneratedAt: generatedAt.toISOString(),
              configSha256: crypto.createHash('sha256').update(normalizedConfigText, 'utf8').digest('hex'),
            },
            ownershipTuple,
          });
          if (encrypted) {
            await repos.vpnWgPeers.updateProfileMaterial(peer.id, {
              encryptedBlob: encrypted.blob,
              version: encrypted.version,
              generatedAt,
            });
          }
        }
      }
      const out = await extractor(payload || {});
      // Scrub stored result_json so plaintext config is never retained beyond delivery
      try { if (finalRow.r_id) await pool.execute(`UPDATE provisioning_job_results SET result_json = NULL WHERE id = ?`, [finalRow.r_id]); } catch (_) {}
      return out;
    } catch (err) {
      console.error('transient payload error', err && err.message);
      if (!res.headersSent) res.status(500).json({ error: 'Delivery failed.' });
    }
  }

  app.get('/api/customer/config/:peerId', requireAuth, async (req, res) => {
    await deliverTransientPayload({ peerId: req.params.peerId, userId: req.user.id, jobType: 'fetch_config', extractor: (payload) => {
      const configText = payload?.config || payload?.configText || '';
      if (!configText || !/\[Interface\]/i.test(String(configText))) {
        if (!res.headersSent) return res.status(502).json({ error: 'Config unavailable from node.' });
        return;
      }
      res.set({
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': 'attachment; filename="stea-vpn.conf"',
        'Cache-Control': 'no-store, no-cache',
      });
      if (!res.headersSent) res.send(String(configText));
    }, res });
  });

  app.get('/api/customer/qrcode/:peerId', requireAuth, async (req, res) => {
    await deliverTransientPayload({ peerId: req.params.peerId, userId: req.user.id, jobType: 'fetch_config', extractor: async (payload) => {
      const configText = payload?.config || payload?.configText || '';
      if (!configText || !/\[Interface\]/i.test(String(configText))) {
        if (!res.headersSent) return res.status(502).json({ error: 'Config unavailable from node.' });
        return;
      }
      const qr = await wireGuardQrSvgFromConfig(configText);
      res.set({
        'Content-Type': 'image/svg+xml',
        'Cache-Control': 'no-store, no-cache',
      });
      if (!res.headersSent) res.send(String(qr));
    }, res });
  });

  // =====================================================================
  // MULTI-SERVER WIREGUARD - customer server catalog + per-server profile
  // lifecycle. Lazy provisioning: a peer is created only when the customer
  // requests it for a specific server, never en masse. (Phases 4/5/6/9/12)
  // =====================================================================

  // Build the customer server catalog. Safe fields only - never secrets.
  // When deviceId is provided, profileStatus is per-device; otherwise it
  // reflects the best profile the customer has on that node.
  async function buildServerCatalog({ userId, deviceId = null }) {
    const settings = await getVpnSettings();
    const nodes = await repos.vpnNodes.list();

    let peers = [];
    if (deviceId) {
      peers = await repos.vpnWgPeers.listByDeviceId(deviceId);
    } else {
      peers = await repos.vpnWgPeers.listByUserId(userId);
    }
    const peerByNode = new Map();
    const rank = { ready: 4, pending: 3, failed: 2, revoked: 1, not_created: 0 };
    for (const p of peers) {
      if (String(p.user_id) !== String(userId)) continue;
      const ps = classifyProfileStatus(p);
      const prior = peerByNode.get(Number(p.node_id));
      if (!prior || rank[ps] > rank[prior.profileStatus]) {
        peerByNode.set(Number(p.node_id), { peer: p, profileStatus: ps });
      }
    }

    const evaluations = nodes.map((node) =>
      evaluateVpnNode(node, nodeRuntimeState.get(Number(node.id)) || {}, settings)
    );

    const eligible = evaluations.filter((e) => e.eligible);
    const rec = recommendNode(eligible, {});
    const recommendedCode = rec ? rec.node.code : null;

    const servers = evaluations.map((e) => {
      const entry = peerByNode.get(Number(e.node.id));
      const profileStatus = entry ? entry.profileStatus : 'not_created';
      const eligibleFlag = e.eligible;
      let status = classifyServerStatus({ eligible: eligibleFlag, profileStatus });
      if (eligibleFlag && recommendedCode && String(e.node.code) === String(recommendedCode)) {
        status = 'recommended';
      }
      // Safe connection telemetry for THIS CUSTOMER'S OWN peer on this node.
      // Empty/defaults if no peer exists OR runtime inventory has no entry.
      const telemetry = entry && entry.peer ? buildSafePeerTelemetry(entry.peer, nodeRuntimeState) : {
        latestHandshakeSeconds: null,
        rxBytes: null,
        txBytes: null,
        telemetryObservedAt: null,
        hasRecentHandshake: false,
      };
      return {
        code: e.node.code,
        name: formatProfileDisplayName(e.node),
        country: e.node.country || null,
        city: e.node.city || null,
        region: e.node.region || null,
        tunnelName: formatProfileTunnelName(e.node),
        uiName: formatProfileUiName(e.node),
        status,
        profileStatus,
        profileId: entry ? entry.peer.id : null,
        peerStatus: entry ? entry.peer.status : null,
        ineligibleReasons: eligibleFlag ? [] : e.reasons,
        // FINAL CONNECTION STATE FIX — real handshake telemetry.
        // ONLY includes: handshake seconds age, rx/tx counters, observedAt,
        // and a derived hasRecentHandshake flag. No keys, no full config.
        latestHandshakeSeconds: telemetry.latestHandshakeSeconds,
        rxBytes: telemetry.rxBytes,
        txBytes: telemetry.txBytes,
        telemetryObservedAt: telemetry.telemetryObservedAt,
        hasRecentHandshake: telemetry.hasRecentHandshake,
        server: safeNodeFields(e.node, e.health),
      };
    });

    const order = { recommended: 0, available: 1, degraded: 2, unavailable: 3 };
    servers.sort((a, b) => {
      const o = (order[a.status] ?? 9) - (order[b.status] ?? 9);
      if (o) return o;
      return String(a.code).localeCompare(String(b.code));
    });

    return { recommendedNodeCode: recommendedCode, servers };
  }

  // GET /api/customer/vpn/servers - customer server catalog (Phase 4).
  // Optional ?deviceId= scopes profileStatus to one physical device.
  app.get('/api/customer/vpn/servers', requireAuth, async (req, res) => {
    try {
      const sub = await repos.subscriptions.findActiveByUserId(req.user.id);
      if (!sub) return res.status(403).json({ error: 'Active subscription required.' });

      let deviceId = null;
      if (req.query.deviceId) {
        deviceId = Number(req.query.deviceId);
        if (!Number.isFinite(deviceId) || deviceId <= 0) {
          return res.status(400).json({ error: 'Invalid device id.' });
        }
        const dev = await repos.devices.findById(deviceId);
        if (!dev || String(dev.user_id) !== String(req.user.id)) {
          return res.status(404).json({ error: 'Device not found.' });
        }
      }

      const catalog = await buildServerCatalog({ userId: req.user.id, deviceId });
      res.set('Cache-Control', 'no-store');
      res.json(catalog);
    } catch (err) {
      console.error('server catalog failed', err && err.message);
      res.status(500).json({ error: 'Failed to load server catalog.' });
    }
  });

  // GET /api/customer/vpn/devices/:deviceId/servers - per-device catalog.
  app.get('/api/customer/vpn/devices/:deviceId/servers', requireAuth, async (req, res) => {
    try {
      const deviceId = Number(req.params.deviceId);
      if (!Number.isFinite(deviceId) || deviceId <= 0) {
        return res.status(400).json({ error: 'Invalid device id.' });
      }
      const dev = await repos.devices.findById(deviceId);
      if (!dev || String(dev.user_id) !== String(req.user.id)) {
        return res.status(404).json({ error: 'Device not found.' });
      }
      const sub = await repos.subscriptions.findActiveByUserId(req.user.id);
      if (!sub) return res.status(403).json({ error: 'Active subscription required.' });

      const catalog = await buildServerCatalog({ userId: req.user.id, deviceId });
      res.set('Cache-Control', 'no-store');
      res.json({ device: { id: dev.id, name: dev.device_name, status: dev.status }, ...catalog });
    } catch (err) {
      console.error('device server catalog failed', err && err.message);
      res.status(500).json({ error: 'Failed to load device servers.' });
    }
  });

  // Reconcile a device's stale subscription_id binding after a renewal or a
  // new subscription purchase by the SAME authenticated user.
  //
  // Rules:
  //   - device.user_id must match authenticated userId (defense in depth;
  //     route already enforces this via findById + ownership check BEFORE
  //     calling this helper — if somehow the route leaks, the helper still
  //     won't rebind a device belonging to someone else).
  //   - activeSubscription.user_id must match userId (reject if the caller
  //     somehow supplied a subscription owned by a different user).
  //   - device.subscription_id missing/null → write the current active one.
  //   - device.subscription_id === activeSubscription.id → no-op.
  //   - device.subscription_id points to ANOTHER subscription owned by the
  //     SAME user → safe rebind (device row + associated peer rows).
  //   - device.subscription_id points to a subscription owned by a DIFFERENT
  //     user → THROW (never silently reassign someone else's device).
  //   - After rebind, we re-count vpn_devices currently attached to the
  //     active subscription. vpn_devices now represents hidden installation
  //     identity; paid-plan device-count limits are not enforced here.
  //
  // Preserves existing peer byte baselines: vpn_wg_peers.latest_rx_bytes /
  // latest_tx_bytes are never overwritten by the rebind (only
  // subscription_id and updated_at move).
  //
  // Returns the (possibly updated) device row + metadata about the rebind:
  //   { device, rebound: boolean, peersRebound: number, beforeSubId, afterSubId }
  async function reconcileDeviceSubscription({ userId, device, activeSubscription }) {
    if (!device) throw Object.assign(new Error('device required'), { http: 404, code: 'DEVICE_MISSING' });
    if (!activeSubscription) throw Object.assign(new Error('active subscription required'), { http: 403, code: 'NO_ACTIVE_SUB' });
    if (String(device.user_id) !== String(userId)) {
      throw Object.assign(new Error('device not owned by authenticated user'), { http: 404, code: 'DEVICE_IDOR' });
    }
    if (String(activeSubscription.user_id) !== String(userId)) {
      // If this ever fires, the caller (route) passed a subscription that
      // isn't owned by the authenticated user. Reject — never silently
      // rebind devices onto subscriptions owned by other accounts.
      throw Object.assign(new Error('subscription not owned by authenticated user'), { http: 403, code: 'SUB_IDOR' });
    }

    const beforeSubId = device.subscription_id ? String(device.subscription_id) : null;
    const afterSubId = String(activeSubscription.id);
    if (beforeSubId === afterSubId) {
      return { device, rebound: false, peersRebound: 0, beforeSubId, afterSubId };
    }

    // If the device points at an older subscription owned by another user,
    // reject. This should not happen because route-level findById rejects
    // devices where dev.user_id !== req.user.id. Defense in depth.
    if (beforeSubId) {
      const [[prevSub]] = await pool.execute(
        `SELECT user_id FROM subscriptions WHERE id = ? LIMIT 1`,
        [beforeSubId]
      );
      if (prevSub && String(prevSub.user_id) !== String(userId)) {
        throw Object.assign(new Error('Device subscription mismatch.'), { http: 403, code: 'CROSS_USER_DEVICE_BIND' });
      }
    }

    // --- Perform the rebind inside a transaction so we can enforce the   ---
    // --- plan's device max limit AFTER the rebind and rollback if it's  ---
    // --- violated.                                                       ---
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      // Rebind device row. Only succeeds where user_id matches userId.
      const [updDev] = await conn.execute(
        `UPDATE vpn_devices
            SET subscription_id = ?, updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND user_id = ?`,
        [afterSubId, device.id, userId]
      );
      let peersRebound = 0;
      if (Number(updDev.affectedRows || 0) > 0) {
        // Rebind same-user peers for this device. Never resets RX/TX baselines.
        const [updPeers] = await conn.execute(
          `UPDATE vpn_wg_peers
              SET subscription_id = ?,
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE device_id = ? AND user_id = ?`,
          [afterSubId, device.id, userId]
        );
        peersRebound = Number(updPeers.affectedRows || 0);
      }

      // Unlimited-device product: vpn_devices is an internal
      // installation identity. Subscription ownership, expiry and shared
      // bandwidth are enforced instead of a plan device-count limit.

      await conn.commit();
      const nextDevice = await repos.devices.findById(device.id);
      return {
        device: nextDevice || device,
        rebound: true,
        peersRebound,
        beforeSubId,
        afterSubId,
      };
    } catch (err) {
      try { await conn.rollback(); } catch (_) { /* no-op */ }
      throw err;
    } finally {
      conn.release();
    }
  }

  // Ensure a provisioning job exists for a device+node (shared by customer +
  // admin paths). Idempotent: reuses an existing active/pending peer, blocks
  // duplicate pending jobs. Returns { peer, profileStatus, created, jobId }.
  async function ensureServerProfile({ device, node, subscription, actor }) {
    const settings = await getVpnSettings();
    const evaluation = evaluateVpnNode(node, nodeRuntimeState.get(Number(node.id)) || {}, settings);
    if (!evaluation.eligible) {
      const err = new Error('node_not_eligible');
      err.reasons = evaluation.reasons;
      err.code = 'NODE_NOT_ELIGIBLE';
      throw err;
    }

    const existing = await repos.vpnWgPeers.findByDeviceAndNode(device.id, node.id);

    if (existing && ['active', 'pending'].includes(String(existing.status))) {
      return {
        peer: existing,
        profileStatus: classifyProfileStatus(existing),
        created: false,
        jobId: null,
      };
    }

    // Multi-server model: an old profile disabled by the former
    // single-active-server switcher should be restored instead of
    // forcing every other server offline.
    if (existing && String(existing.status) === 'disabled' && existing.wg_peer_id) {
      const [enableRows] = await pool.execute(
        `SELECT id
           FROM provisioning_jobs
          WHERE device_id = ?
            AND node_id = ?
            AND job_type = 'enable_peer'
            AND status IN ('pending','processing')
          ORDER BY id DESC
          LIMIT 1`,
        [device.id, node.id],
      );

      let jobId = enableRows[0] ? Number(enableRows[0].id) : null;

      if (!jobId) {
        const idemKey = `multiserver_enable_device_${device.id}_node_${node.id}_${Date.now()}`;
        const [ins] = await pool.execute(
          `INSERT INTO provisioning_jobs
             (user_id, subscription_id, device_id, node_id,
              job_type, status, idempotency_key, wg_peer_id_snapshot,
              created_at, updated_at)
           VALUES (?, ?, ?, ?, 'enable_peer', 'pending', ?, ?,
                   CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
          [
            device.user_id,
            subscription.id,
            device.id,
            node.id,
            idemKey,
            existing.wg_peer_id,
          ],
        );
        jobId = Number(ins.insertId);
      }

      return {
        peer: existing,
        profileStatus: 'pending',
        created: false,
        jobId,
        restoring: true,
      };
    }

    const [pendingRows] = await pool.execute(
      `SELECT id, status FROM provisioning_jobs
        WHERE device_id = ? AND node_id = ?
          AND job_type IN ('provision_subscription','create_peer')
          AND status IN ('pending','processing')
        ORDER BY id DESC LIMIT 1`,
      [device.id, node.id],
    );
    if (pendingRows[0]) {
      return {
        peer: existing || null,
        profileStatus: 'pending',
        created: false,
        jobId: pendingRows[0].id,
        inFlight: true,
      };
    }

    const idempotency = `msprofile_device_${device.id}_node_${node.id}_${Date.now()}`;
    const [ins] = await pool.execute(
      `INSERT INTO provisioning_jobs
         (user_id, subscription_id, device_id, node_id,
          job_type, status, idempotency_key,
          node_code_assignment, dry_run,
          created_at, updated_at)
       VALUES (?, ?, ?, ?, 'provision_subscription', 'pending',
               ?, ?, 0, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
      [device.user_id, subscription.id, device.id, node.id, idempotency, node.code || null],
    );

    await repos.audit.record('MS_PROFILE_ENSURED', {
      actorUserId: actor,
      targetUserId: device.user_id,
      metadata: { deviceId: device.id, nodeId: node.id, nodeCode: node.code, jobId: Number(ins.insertId) },
    });

    return {
      peer: null,
      profileStatus: 'pending',
      created: true,
      jobId: Number(ins.insertId),
    };
  }


  async function ensureInstallationServerProfiles({
    userId,
    subscription,
    device,
    actor,
  }) {
    if (!subscription || !device) {
      throw Object.assign(
        new Error('Subscription installation unavailable.'),
        { http: 404, code: 'INSTALLATION_MISSING' }
      );
    }

    if (
      String(subscription.user_id) !== String(userId) ||
      String(device.user_id) !== String(userId) ||
      String(device.subscription_id) !== String(subscription.id)
    ) {
      throw Object.assign(
        new Error('Subscription installation not found.'),
        { http: 404, code: 'INSTALLATION_IDOR' }
      );
    }

    if (
      String(subscription.status || '').toLowerCase() !== 'active' ||
      (
        subscription.expires_at &&
        new Date(subscription.expires_at).getTime() <= Date.now()
      )
    ) {
      throw Object.assign(
        new Error('Subscription is not active.'),
        { http: 410, code: 'SUBSCRIPTION_INACTIVE' }
      );
    }

    const limitGb = Number(subscription.bandwidth_limit_gb || 0);
    const usedGb = Number(subscription.bandwidth_used_gb || 0);

    if (limitGb > 0 && usedGb >= limitGb) {
      throw Object.assign(
        new Error('VPN bandwidth exhausted.'),
        { http: 410, code: 'BANDWIDTH_EXHAUSTED' }
      );
    }

    const settings = await getVpnSettings();

    if (
      !settings.provisioning_enabled ||
      settings.global_maintenance_mode
    ) {
      return {
        eligibleNodeIds: [],
        results: [],
        skipped: true,
      };
    }

    const nodes = await repos.vpnNodes.list();

    let eligible = nodes
      .map((node) =>
        evaluateVpnNode(
          node,
          nodeRuntimeState.get(Number(node.id)) || {},
          settings
        )
      )
      .filter((entry) => entry.eligible);

    const trial =
      subscription.billing_period === 'trial' ||
      String(subscription.plan_code || '').toLowerCase().includes('trial');

    if (trial) {
      eligible = eligible.filter((entry) => {
        const code = String(entry.node?.code || '').toUpperCase();
        return code.startsWith('USA') || code.startsWith('US');
      });
    }

    const results = [];

    for (const entry of eligible) {
      try {
        const ensured = await ensureServerProfile({
          device,
          node: entry.node,
          subscription,
          actor: actor || userId,
        });

        results.push({
          nodeId: Number(entry.node.id),
          nodeCode: entry.node.code,
          ok: true,
          profileStatus: ensured.profileStatus,
          jobId: ensured.jobId || null,
          restoring: !!ensured.restoring,
          created: !!ensured.created,
        });
      } catch (err) {
        results.push({
          nodeId: Number(entry.node.id),
          nodeCode: entry.node.code,
          ok: false,
          code: err?.code || 'PROFILE_ENSURE_FAILED',
        });
      }
    }

    return {
      eligibleNodeIds: eligible.map((entry) => Number(entry.node.id)),
      results,
      skipped: false,
    };
  }


  async function switchDeviceServer({ userId, deviceId, nodeCode, actor }) {
    const did = Number(deviceId);
    if (!Number.isFinite(did) || did <= 0) {
      const err = new Error('Invalid device id.');
      err.status = 400;
      throw err;
    }

    const code = String(nodeCode || '').trim();
    if (!code) {
      const err = new Error('nodeCode is required.');
      err.status = 400;
      throw err;
    }

    const dev = await repos.devices.findById(did);
    if (!dev || String(dev.user_id) !== String(userId) || dev.status === 'revoked') {
      const err = new Error('Device not found.');
      err.status = 404;
      throw err;
    }

    const sub = await repos.subscriptions.findActiveByUserId(userId);
    if (
      !sub ||
      String(sub.status).toLowerCase() !== 'active' ||
      (sub.expires_at && new Date(sub.expires_at).getTime() <= Date.now())
    ) {
      const err = new Error('Active subscription required.');
      err.status = 403;
      throw err;
    }

    const usedGb = Number(sub.bandwidth_used_gb || 0);
    const limitGb = Number(sub.bandwidth_limit_gb || 0);

    if (limitGb > 0 && usedGb >= limitGb) {
      const err = new Error('VPN data allowance exhausted.');
      err.status = 403;
      err.code = 'BANDWIDTH_EXHAUSTED';
      throw err;
    }

    const reconcileResult = await reconcileDeviceSubscription({
      userId,
      device: dev,
      activeSubscription: sub,
    }).catch((err) => {
      const status = Number(err.http || err.status) || 500;
      const e = new Error(err.message || 'Device reconciliation failed.');
      e.status = status;
      e.code = err.code;
      throw e;
    });

    const boundDevice = reconcileResult ? reconcileResult.device : dev;

    const nodes = await repos.vpnNodes.list();
    const targetNode = nodes.find(
      (n) => String(n.code).toUpperCase() === String(code).toUpperCase()
    );

    if (!targetNode) {
      const err = new Error('Server not found.');
      err.status = 404;
      throw err;
    }

    // Keep current free-trial location restriction.
    const isTrial =
      sub.billing_period === 'trial' ||
      String(sub.plan_code || '').toLowerCase().includes('trial');

    if (isTrial) {
      const targetUpper = String(targetNode.code).toUpperCase();
      if (!targetUpper.startsWith('USA') && !targetUpper.startsWith('US')) {
        const err = new Error(
          'Free trial accounts are restricted to the USA-01 server location.'
        );
        err.status = 403;
        err.code = 'TRIAL_LOCATION_RESTRICTED';
        throw err;
      }
    }

    // Multi-server architecture:
    // selecting one node only creates/restores that node's profile.
    // It NEVER disables profiles on any other node.
    const result = await ensureServerProfile({
      device: boundDevice,
      node: targetNode,
      subscription: sub,
      actor: actor || userId,
    });

    await repos.audit.record('SERVER_PROFILE_ENSURED', {
      actorUserId: actor || userId,
      targetUserId: userId,
      metadata: {
        deviceId: boundDevice.id,
        nodeId: targetNode.id,
        nodeCode: targetNode.code,
        profileId: result.peer ? result.peer.id : null,
        jobId: result.jobId || null,
      },
    });

    return {
      deviceId: boundDevice.id,
      nodeCode: targetNode.code,
      profileStatus: result.profileStatus,
      created: !!result.created,
      jobId: result.jobId || null,
      profileId: result.peer ? result.peer.id : null,
      restoring: !!result.restoring,
      rebound: !!reconcileResult?.rebound,
    };
  }

  // POST /api/customer/vpn/profiles - lazily create/reuse a server profile.
  // Multi-server model: creating/selecting one profile never disables another.
  app.post('/api/customer/vpn/profiles', requireAuth, async (req, res) => {
    try {
      const deviceId = Number(req.body?.deviceId);
      const nodeCode = String(req.body?.nodeCode || '').trim();

      const result = await switchDeviceServer({
        userId: req.user.id,
        deviceId,
        nodeCode,
        actor: req.user.id,
      });

      res.set('Cache-Control', 'no-store');
      res.json(result);
    } catch (err) {
      const status = Number(err.status) || 500;
      if (err.reasons) {
        return res.status(status).json({ error: err.message, reasons: err.reasons });
      }
      if (err.code) {
        return res.status(status).json({ error: err.message, code: err.code });
      }
      console.error('switch device server failed', err && err.message);
      res.status(status).json({ error: err.message || 'Failed to prepare server profile.' });
    }
  });

  // Resolve a peer by device+node for the authenticated customer.
  // Ownership/subscription/profile state are enforced; there is no
  // single-active-server restriction.
  async function resolveOwnedPeerByDeviceNode({ userId, deviceId, nodeCode }) {
    const did = Number(deviceId);
    if (!Number.isFinite(did) || did <= 0) return { error: 400, message: 'Invalid device id.' };
    const dev = await repos.devices.findById(did);
    if (!dev || String(dev.user_id) !== String(userId) || dev.status === 'revoked') {
      return { error: 404, message: 'Device not found.' };
    }
    const sub = await repos.subscriptions.findActiveByUserId(userId);
    if (!sub || sub.status !== 'active' || (sub.expires_at && new Date(sub.expires_at).getTime() <= Date.now())) {
      return { error: 403, message: 'Active subscription required.' };
    }
    const nodes = await repos.vpnNodes.list();
    const node = nodes.find(
      (n) => String(n.code).toUpperCase() === String(String(nodeCode)).toUpperCase()
    );
    if (!node) return { error: 404, message: 'Server not found.' };

    const peer = await repos.vpnWgPeers.findByDeviceAndNode(did, node.id);
    if (!peer || String(peer.user_id) !== String(userId)) {
      return { error: 404, message: 'No profile on this server yet.' };
    }

    if (['disabled', 'revoked', 'failed'].includes(String(peer.status))) {
      return {
        error: 409,
        code: 'PROFILE_NOT_ACTIVE_FOR_DEVICE',
        message: 'This server profile is disabled or revoked.',
      };
    }

    return { peer, node };
  }

  // GET /api/customer/vpn/profiles/:deviceId/:nodeCode/config (Phase 6)
  app.get('/api/customer/vpn/profiles/:deviceId/:nodeCode/config', requireAuth, async (req, res) => {
    const resolved = await resolveOwnedPeerByDeviceNode({
      userId: req.user.id, deviceId: req.params.deviceId, nodeCode: req.params.nodeCode,
    });
    if (resolved.error) {
      return res.status(resolved.error).json({ error: resolved.message, code: resolved.code || undefined });
    }
    const { peer, node } = resolved;
    await deliverTransientPayload({
      peerId: peer.id, userId: req.user.id, jobType: 'fetch_config',
      extractor: (payload) => {
        const configText = payload?.config || payload?.configText || '';
        if (!configText || !/\[Interface\]/i.test(String(configText))) {
          if (!res.headersSent) return res.status(502).json({ error: 'Config unavailable from node.' });
          return;
        }
        res.set({
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Disposition': `attachment; filename="${formatConfigFilename(node)}"`,
          'Cache-Control': 'no-store, no-cache',
        });
        if (!res.headersSent) res.send(String(configText));
      }, res,
      forceLive: true,
    });
  });

  // GET /api/customer/vpn/profiles/:deviceId/:nodeCode/qr (Phase 6)
  app.get('/api/customer/vpn/profiles/:deviceId/:nodeCode/qr', requireAuth, async (req, res) => {
    const resolved = await resolveOwnedPeerByDeviceNode({
      userId: req.user.id, deviceId: req.params.deviceId, nodeCode: req.params.nodeCode,
    });
    if (resolved.error) {
      return res.status(resolved.error).json({ error: resolved.message, code: resolved.code || undefined });
    }
    const { peer } = resolved;
    await deliverTransientPayload({
      peerId: peer.id, userId: req.user.id, jobType: 'fetch_config',
      extractor: async (payload) => {
        const configText = payload?.config || payload?.configText || '';
        if (!configText || !/\[Interface\]/i.test(String(configText))) {
          if (!res.headersSent) return res.status(502).json({ error: 'Config unavailable from node.' });
          return;
        }
        const qr = await wireGuardQrSvgFromConfig(configText);
        res.set({ 'Content-Type': 'image/svg+xml', 'Cache-Control': 'no-store, no-cache' });
        if (!res.headersSent) res.send(String(qr));
      }, res,
      forceLive: true,
    });
  });

  // --- Admin API ---
  app.get('/api/admin/access', requireAdmin, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ allowed: true, role: req.adminUser.role, email: req.adminUser.email });
  });

  // =====================================================================
  // MULTI-SERVER WIREGUARD - admin profile management (Phases 10 / 11 / 17)
  // =====================================================================

  // POST /api/admin/devices/:id/profiles - admin adds a server profile for a
  // customer's device without disturbing existing profiles (Phase 11).
  app.post('/api/admin/devices/:id/profiles', requireAdmin, async (req, res) => {
    try {
      const deviceId = Number(req.params.id);
      const nodeCode = String(req.body?.nodeCode || '').trim();
      if (!Number.isFinite(deviceId) || deviceId <= 0) {
        return res.status(400).json({ error: 'Invalid device id.' });
      }
      if (!nodeCode) return res.status(400).json({ error: 'nodeCode is required.' });

      const dev = await repos.devices.findById(deviceId);
      if (!dev) return res.status(404).json({ error: 'Device not found.' });
      const sub = await repos.subscriptions.findById(dev.subscription_id);
      if (!sub) return res.status(409).json({ error: 'Device has no subscription.' });

      const nodes = await repos.vpnNodes.list();
      const node = nodes.find(
        (n) => String(n.code).toUpperCase() === String(nodeCode).toUpperCase()
      );
      if (!node) return res.status(404).json({ error: 'Server not found.' });

      let sent = false;
      const result = await ensureServerProfile({
        device: dev, node, userId: dev.user_id, subscription: sub, actor: req.adminUser.id,
      }).catch((err) => {
        if (err.code === 'NODE_NOT_ELIGIBLE') {
          res.status(409).json({ error: 'Server is currently unavailable for new profiles.', reasons: err.reasons });
          sent = true;
          return { __sent: true };
        }
        throw err;
      });
      if (sent || (result && result.__sent)) return;

      res.set('Cache-Control', 'no-store');
      res.json({
        deviceId: dev.id, nodeCode: node.code,
        profileStatus: result.profileStatus,
        created: !!result.created, jobId: result.jobId || null,
        profileId: result.peer ? result.peer.id : null,
      });
    } catch (err) {
      console.error('admin ensure profile failed', err && err.message);
      res.status(500).json({ error: 'Failed to prepare server profile.' });
    }
  });

  // POST /api/admin/peers/:id/revoke - revoke ONE server profile only
  // (Phase 17). Does NOT touch the device's other profiles on other nodes.
  app.post('/api/admin/peers/:id/revoke', requireAdmin, async (req, res) => {
    try {
      const peerId = Number(req.params.id);
      if (!Number.isFinite(peerId) || peerId <= 0) {
        return res.status(400).json({ error: 'Invalid peer id.' });
      }
      const peer = await repos.vpnWgPeers.findById(peerId);
      if (!peer) return res.status(404).json({ error: 'Profile not found.' });
      if (peer.status === 'revoked') {
        return res.json({ ok: true, id: peerId, status: 'revoked', alreadyRevoked: true });
      }
      await repos.vpnWgPeers.setStatus(peerId, 'revoked');
      if (peer.wg_peer_id && peer.node_id) {
        try {
          await repos.provisioningJobs.enqueueJobForPeer({ peer, jobType: 'revoke_peer' });
        } catch (_) { /* best effort; status already flipped */ }
      }
      await repos.audit.record('MS_PROFILE_REVOKED', {
        actorUserId: req.adminUser.id,
        targetUserId: peer.user_id,
        metadata: { peerId, deviceId: peer.device_id, nodeId: peer.node_id },
      });
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, id: peerId, status: 'revoked' });
    } catch (err) {
      console.error('admin single profile revoke failed', err && err.message);
      res.status(500).json({ error: 'Failed to revoke profile.' });
    }
  });

  // GET /api/admin/devices/:id/profiles - admin view of all server profiles
  // for one device (Phase 10). Safe fields only.
  app.get('/api/admin/devices/:id/profiles', requireAdmin, async (req, res) => {
    try {
      const deviceId = Number(req.params.id);
      if (!Number.isFinite(deviceId) || deviceId <= 0) {
        return res.status(400).json({ error: 'Invalid device id.' });
      }
      const dev = await repos.devices.findById(deviceId);
      if (!dev) return res.status(404).json({ error: 'Device not found.' });

      const settings = await getVpnSettings();
      const nodes = await repos.vpnNodes.list();
      const nodeById = new Map(nodes.map((n) => [Number(n.id), n]));
      const peers = await repos.vpnWgPeers.listByDeviceId(deviceId);

      const profiles = peers.map((p) => {
        const node = nodeById.get(Number(p.node_id)) || null;
        const evaluation = node
          ? evaluateVpnNode(node, nodeRuntimeState.get(Number(node.id)) || {}, settings)
          : null;
        return {
          peerId: p.id,
          nodeCode: node ? node.code : null,
          nodeName: node ? formatProfileDisplayName(node) : null,
          tunnelName: node ? formatProfileTunnelName(node) : null,
          peerStatus: p.status,
          profileStatus: classifyProfileStatus(p),
          wgPeerId: p.wg_peer_id || null,
          nodeEligible: evaluation ? evaluation.eligible : false,
          ineligibleReasons: evaluation ? evaluation.reasons : [],
          createdAt: p.created_at,
          updatedAt: p.updated_at,
        };
      });

      // Also list eligible nodes the customer does NOT yet have a profile on,
      // so admin can add them (Phase 11).
      const existingNodeIds = new Set(peers.map((p) => Number(p.node_id)));
      const addable = nodes
        .map((node) => evaluateVpnNode(node, nodeRuntimeState.get(Number(node.id)) || {}, settings))
        .filter((e) => e.eligible && !existingNodeIds.has(Number(e.node.id)))
        .map((e) => ({
          code: e.node.code,
          name: formatProfileDisplayName(e.node),
          country: e.node.country || null,
          city: e.node.city || null,
        }));

      res.set('Cache-Control', 'no-store');
      res.json({ device: { id: dev.id, name: dev.device_name, status: dev.status }, profiles, addable });
    } catch (err) {
      console.error('admin device profiles failed', err && err.message);
      res.status(500).json({ error: 'Failed to load device profiles.' });
    }
  });

  // Safe self-info for the currently authenticated admin only.
  // No password_hash or secret values are exposed.
  app.get('/api/admin/me', requireAdmin, async (req, res) => {
    try {
      const u = await repos.users.findById(req.adminUser.id);
      if (!u) return res.status(404).json({ error: 'Admin account not found.' });
      res.set('Cache-Control', 'no-store');
      res.json({
        id: u.id,
        email: u.email,
        role: u.role,
        status: u.status,
        auth_version: u.auth_version,
        created_at: u.created_at,
        updated_at: u.updated_at,
        last_login_at: u.last_login_at,
      });
    } catch (err) {
      console.error('Admin self-info fetch failed', { name: err.name, code: err.code || undefined, message: err.message || String(err) });
      res.status(500).json({ error: 'Admin self-info fetch failed.' });
    }
  });

  // Real dashboard KPIs derived only from the database.
  // No percentages or trends are invented.
  app.get('/api/admin/dashboard', requireAdmin, async (_req, res) => {
    try {
      const realUserWhere = `COALESCE(u.account_type, 'unknown') <> 'test'
        AND LOWER(u.email) NOT LIKE '%@phase2.stea.local%'
        AND LOWER(u.email) NOT LIKE '%stea-phase1-test+%'
        AND LOWER(u.email) NOT LIKE '%accept-real-%'
        AND LOWER(u.email) NOT LIKE '%accept-dry-%'
        AND LOWER(u.email) NOT LIKE '%@example.%'
        AND LOWER(u.email) NOT LIKE '%@example.com%'`;
      const [[userCounts]] = await pool.execute(
        `SELECT COUNT(*) AS total_users,
                SUM(created_at >= DATE_SUB(CURRENT_TIMESTAMP(6), INTERVAL 30 DAY)) AS new_users_30d
           FROM users u
          WHERE ${realUserWhere}`
      );
      const [[orderCounts]] = await pool.execute(
        `SELECT
           SUM(status = 'pending_payment') AS pending_payment_orders,
           SUM(status = 'payment_review') AS payment_review_orders,
           SUM(status = 'approved' AND billing_period <> 'trial') AS approved_orders,
           SUM(status IN ('approved','rejected','cancelled','expired') = FALSE AND status NOT IN ('pending_payment','payment_review','approved')) AS other_orders,
           COALESCE(SUM(CASE WHEN status = 'approved' AND billing_period <> 'trial' THEN amount ELSE 0 END), 0) AS total_revenue,
           COALESCE(MAX(currency), 'CNY') AS currency
         FROM orders o
         JOIN users u ON u.id = o.user_id
        WHERE ${realUserWhere}`
      );
      const [[subCounts]] = await pool.execute(
        `SELECT COUNT(*) AS active_subscriptions,
                SUM(expires_at BETWEEN CURRENT_TIMESTAMP(6) AND DATE_ADD(CURRENT_TIMESTAMP(6), INTERVAL 7 DAY)) AS expiring_soon
           FROM subscriptions s
           JOIN users u ON u.id = s.user_id
          WHERE s.status = 'active' AND ${realUserWhere}`
      );
      const [[provCounts]] = await pool.execute(
        `SELECT SUM(status = 'pending') AS pending_jobs
           FROM provisioning_jobs j
           JOIN users u ON u.id = j.user_id
          WHERE ${realUserWhere}`
      );
      let nodeRows = [];
      try {
        nodeRows = await repos.vpnNodes.list();
      } catch (_) {
        nodeRows = [];
      }
      const vpnSettings = await getVpnSettings();
      const activeNodes = nodeRows.filter((n) => nodeHealth(n, vpnSettings) === 'online').length;
      const degradedNodes = nodeRows.filter((n) => nodeHealth(n, vpnSettings) === 'degraded').length;
      const offlineNodes = nodeRows.filter((n) => nodeHealth(n, vpnSettings) === 'offline').length;

      const [recentOrders] = await pool.execute(
        `SELECT o.*, p.name AS plan_name, p.code AS plan_code, u.email AS user_email,
                pay.status AS payment_status
           FROM orders o
           JOIN plans p ON o.plan_id = p.id
           JOIN users u ON o.user_id = u.id
           LEFT JOIN payments pay ON pay.order_id = o.id
          WHERE ${realUserWhere}
          ORDER BY o.id DESC LIMIT 5`
      );
      const [[provSummary]] = await pool.execute(
        `SELECT
           SUM(status='pending') AS pending_count,
           SUM(status='processing') AS processing_count,
           SUM(status='failed') AS failed_count,
           SUM(status='completed') AS completed_count
         FROM provisioning_jobs j
         JOIN users u ON u.id = j.user_id
        WHERE ${realUserWhere}`
      );
      const [[testDataCounts]] = await pool.execute(
        `SELECT
           SUM(COALESCE(account_type, 'unknown') = 'test') AS marked_test_users,
           SUM(COALESCE(account_type, 'unknown') = 'unknown') AS unknown_users
         FROM users`
      );
      const [[activePlansCount]] = await pool.execute(
        `SELECT COUNT(*) AS active_plans FROM plans WHERE is_active = 1`
      );

      res.set('Cache-Control', 'no-store');
      res.json({
        stats: {
          totalUsers: Number(userCounts?.total_users ?? 0),
          newUsers: Number(userCounts?.new_users_30d ?? 0),
          pendingOrders: Number(orderCounts?.pending_payment_orders ?? 0) + Number(orderCounts?.payment_review_orders ?? 0),
          paymentReviewOrders: Number(orderCounts?.payment_review_orders ?? 0),
          pendingPaymentOrders: Number(orderCounts?.pending_payment_orders ?? 0),
          approvedOrders: Number(orderCounts?.approved_orders ?? 0),
          totalRevenue: Number(orderCounts?.total_revenue ?? 0),
          currency: orderCounts?.currency || 'CNY',
          activeSubscriptions: Number(subCounts?.active_subscriptions ?? 0),
          expiringSoon: Number(subCounts?.expiring_soon ?? 0),
          pendingProvisioningJobs: Number(provCounts?.pending_jobs ?? 0),
          provisioningPending: Number(provSummary?.pending_count ?? 0),
          provisioningProcessing: Number(provSummary?.processing_count ?? 0),
          provisioningFailed: Number(provSummary?.failed_count ?? 0),
          provisioningCompleted: Number(provSummary?.completed_count ?? 0),
          activeNodes,
          degradedNodes,
          offlineNodes,
          activePlans: Number(activePlansCount?.active_plans ?? 0),
          testDataUsers: Number(testDataCounts?.marked_test_users ?? 0),
          uncertainUsers: Number(testDataCounts?.unknown_users ?? 0),
        },
        recentOrders: Array.isArray(recentOrders) ? recentOrders : [],
        servers: Array.isArray(nodeRows) ? nodeRows : [],
      });
    } catch (err) {
      console.error('Admin dashboard failed', { name: err.name, code: err.code || undefined, message: err.message || String(err) });
      res.status(500).json({ error: 'Dashboard failed to load.' });
    }
  });

  // VPN nodes — read only. Single source of truth = vpn_nodes table.
  // Until Phase 2 registers nodes, this returns an empty array.
  app.get('/api/admin/servers', requireAdmin, async (_req, res) => {
    try {
      const rows = await repos.vpnNodes.list();

      const allSettings = await repos.businessSettings.getAll();
      const settings = await getVpnSettings();

      const enriched = rows.map((node) => {
        const runtime = nodeRuntimeState.get(Number(node.id)) || null;
        const desiredExecutionMode =
          allSettings[`vpn_node_execution_mode_${String(node.code).toLowerCase()}`] === 'live'
            ? 'live'
            : 'safe';

        // Phase 18: granular, truthful health signals (no invented data).
        const health = computeNodeHealthState(node, runtime || {}, settings);
        const eligible = isNodeEligibleForCustomers(health);
        // Traffic readiness is "Unknown" until the node-agent egress probe is
        // deployed and reports a boolean. Never invent "Ready".
        const trafficReadiness = {
          dnsReachable: runtime ? runtime.dnsReachable : null,
          egressReachable: runtime ? runtime.egressReachable : null,
          internetReachable: runtime ? runtime.internetReachable : null,
          label:
            runtime && runtime.internetReachable === true ? 'ready'
              : runtime && runtime.internetReachable === false ? 'failed'
              : 'unknown',
        };

        return {
          ...node,
          desiredExecutionMode,
          health: {
            onlineState: health.onlineState,
            wireguardHealthy: health.wireguardHealthy,
            executionMode: health.executionMode,
            provisioningEnabled: health.provisioningEnabled,
            maintenance: health.maintenance,
            capacityAvailable: health.capacityAvailable,
            effectiveCapacity: health.effectiveCapacity,
            peerCountCurrent: health.peerCountCurrent,
            utilizationPct: health.utilizationPct,
            heartbeatAgeSeconds: health.heartbeatAgeSeconds,
            eligible,
            ineligibleReasons: eligible ? [] : evaluateVpnNode(node, runtime || {}, settings).reasons,
          },
          trafficReadiness,
          // Customer assignment is enabled only when the node is fully eligible.
          customerAssignment: eligible ? 'enabled' : 'blocked',
          engine: runtime
            ? {
                executionMode: runtime.executionMode,
                dryRun: runtime.dryRun,
                wireguardHealthy: runtime.wireguardHealthy,
                peerCountCurrent: runtime.peerCountCurrent,
                peerEnabledCount: runtime.peerEnabledCount,
                peerConnectedCount: runtime.peerConnectedCount,
                observedAt: runtime.observedAt,
              }
            : null,
        };
      });

      res.set('Cache-Control', 'no-store');
      res.json(enriched);
    } catch (err) {
      console.error('Admin servers list failed', { name: err.name, code: err.code || undefined, message: err.message || String(err) });
      res.status(500).json({ error: 'Servers list failed.' });
    }
  });

  // Admin: register (or re-issue a SINGLE active credential for) a VPN node.
  // Idempotent by code: if row missing, creates with minimal canonical fields.
  // Returns raw token exactly once in JSON response (never stored plaintext).
  // Default body for Phase 2 = USA-01 against existing VM stea-vpn-test-01.
  const nodeRegisterSchema = z.object({
    code: z.string().min(2).max(32),
    name: z.string().min(2).max(128).optional(),
    country: z.string().max(3).optional(),
    city: z.string().max(64).optional(),
    provider: z.string().max(64).optional(),
    environment: z.enum(['production','test','staging']).optional(),
    publicHostname: z.string().max(254).optional(),
    wireguardPort: z.coerce.number().int().min(1).max(65535).optional(),
    protocol: z.enum(['wireguard']).optional(),
    status: z.enum(['active','inactive','maintenance']).optional(),
    rotate: z.boolean().optional(),
  });
  app.post('/api/admin/nodes/register', requireAdmin, async (req, res) => {
    try {
      const parsed = nodeRegisterSchema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid payload.' });
      const p = parsed.data;
      const code = p.code;
      let node = await repos.vpnNodes.findByCode(code);
      if (!node) {
        const [ins] = await pool.execute(
          `INSERT INTO vpn_nodes
             (code, name, country, city, provider, status, public_hostname, protocol, environment, wireguard_port)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            code,
            p.name || code,
            p.country || null,
            p.city || null,
            p.provider || null,
            p.status || 'active',
            p.publicHostname || null,
            p.protocol || 'wireguard',
            p.environment || 'production',
            p.wireguardPort || 51820,
          ],
        );
        node = await repos.vpnNodes.findById(ins.insertId);
      } else {
        // Soft normalize a few fields if missing (never overwrite provider/status if already set to a non-null real value).
        const patch = {};
        if (!node.name && p.name) patch.name = p.name;
        if (!node.country && p.country) patch.country = p.country;
        if (!node.city && p.city) patch.city = p.city;
        if ((!node.provider || /^(GCP|gcp|google)$/i.test(node.provider)) && p.provider) {
          patch.provider = p.provider;
        }
        if (!node.public_hostname && p.publicHostname) patch.public_hostname = p.publicHostname;
        if (!node.wireguard_port && p.wireguardPort) patch.wireguard_port = p.wireguardPort;
        if (!node.protocol && p.protocol) patch.protocol = p.protocol;
        if (p.environment && !node.environment) patch.environment = p.environment;
        if (Object.keys(patch).length) {
          const sets = Object.keys(patch).map(k => `${k} = ?`);
          const vals = Object.values(patch);
          vals.push(node.id);
          await pool.execute(`UPDATE vpn_nodes SET ${sets.join(', ')} WHERE id = ?`, vals);
        }
        node = await repos.vpnNodes.findById(node.id);
      }
      if (!node) return res.status(500).json({ error: 'Node not resolvable.' });

      // Decide secret version:
      //   rotate=true → bump current max secret_version + 1, revoke previous active explicitly, issue new.
      //   else if ANY active version exists → error "already issued"; use rotate=true to force.
      const actives = await repos.nodeSecrets.listActiveByNode(node.id);
      const currentActive = actives.find(a => a.status === 'active');
      if (currentActive && !p.rotate) {
        return res.status(409).json({
          error: 'A node secret already exists for this node. Pass rotate=true to revoke current and issue a new version.',
          current: {
            id: currentActive.id, secretVersion: currentActive.secret_version,
            tokenPrefix: currentActive.token_prefix, status: currentActive.status,
            issuedAt: currentActive.issued_at,
          },
        });
      }
      const nextVersion = p.rotate
        ? (Math.max(0, ...actives.map(a => Number(a.secret_version) || 0)) + 1)
        : 1;
      if (p.rotate && currentActive) {
        await repos.nodeSecrets.revoke(node.id, Number(currentActive.secret_version));
      }
      // Always bump vpn_nodes.node_secret_version to reflect latest issued version
      await pool.execute(
        `UPDATE vpn_nodes SET node_secret_version = GREATEST(COALESCE(node_secret_version,0), ?), updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
        [nextVersion, node.id],
      );

      // Generate token, write hash ONLY, return raw token once.
      const tok = generateNodeToken();
      const hash = hashRawToken(tok.raw);
      await repos.nodeSecrets.issue(node.id, {
        tokenHash: hash, tokenPrefix: tok.prefix, version: nextVersion, expiresAt: null,
      });

      // No plaintext logs. No plaintext storage (only hash written above).
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      res.json({
        ok: true,
        node: { id: node.id, code: node.code, name: node.name },
        secretVersion: nextVersion,
        tokenPrefix: tok.prefix,
        // THE RAW TOKEN IS RETURNED EXACTLY ONCE. REQUESTER MUST STORE SECURELY.
        token: tok.raw,
      });
    } catch (err) {
      console.error('Admin node register failed', { name: err.name, code: err.code || undefined, message: err.message || String(err) });
      res.status(500).json({ error: 'Node register failed.' });
    }
  });

  // Admin: trigger bandwidth sweep (mark exhausted + enqueue disable jobs)
  // Intended to be invoked from a lightweight scheduled mechanism every few minutes.
  app.post('/api/admin/enforcement/bandwidth-sweep', requireAdmin, async (_req, res) => {
    try {
      const result = await repos.subscriptions.sweepBandwidthExhaustion();
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, ...result });
    } catch (err) {
      console.error('Bandwidth sweep failed', err);
      res.status(500).json({ error: 'Bandwidth sweep failed.' });
    }
  });
  // Admin: trigger expiry sweep (active subscriptions whose expires_at is past → expired + disable peers)
  app.post('/api/admin/enforcement/expiry-sweep', requireAdmin, async (_req, res) => {
    try {
      const result = await repos.subscriptions.sweepSubscriptionExpiry();
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, ...result });
    } catch (err) {
      console.error('Expiry sweep failed', err);
      res.status(500).json({ error: 'Expiry sweep failed.' });
    }
  });

  // Admin: manually create customer, optional subscription and VPN device.
  app.post('/api/admin/users/manual', requireAdmin, async (req, res) => {
    const parsed = manualCustomerSchema.safeParse(req.body || {});

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid customer data.',
        details: parsed.error.issues,
      });
    }

    const p = parsed.data;

    const suppliedEmail = String(p.email || '').trim().toLowerCase();
    const managedAccount = !suppliedEmail;

    // Keep users.email as the stable authentication identity without forcing
    // an email address on admin-managed VPN customers.
    const email = suppliedEmail || (
      `managed-${Date.now()}-${crypto.randomBytes(5).toString('hex')}@managed.steavpn.local`
    );

    if (suppliedEmail) {
      const existing = await repos.users.findByEmail(email);
      if (existing) {
        return res.status(409).json({
          error: 'An account with this email already exists.'
        });
      }
    }

    // Admin-managed customers do not need a login password.
    // A strong random credential keeps the existing auth schema valid and
    // is never returned to the browser or shown to the administrator.
    const generatedPassword = crypto.randomBytes(32).toString('base64url');
    const { hashPassword } = require('./password');
    const passwordHash = await hashPassword(generatedPassword);

    const conn = await pool.getConnection();

    try {
      await conn.beginTransaction();

      const [userResult] = await conn.execute(
        `INSERT INTO users
           (email, password_hash, role, status, auth_version,
            full_name, phone, whatsapp_number, wechat_id, country,
            preferred_language, admin_notes,
            created_at, updated_at)
         VALUES (?, ?, 'customer', 'active', 1,
                 ?, ?, ?, ?, ?, ?, ?,
                 CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [
          email,
          passwordHash,
          p.fullName,
          p.phone || null,
          p.whatsappNumber || null,
          p.wechatId || null,
          p.country || null,
          normalizePreferredLanguage(p.preferredLanguage),
          p.adminNote || null,
        ]
      );

      const userId = Number(userResult.insertId);

      let subscriptionId = null;
      let deviceId = null;
      let provisioningJobId = null;
      let nodeCode = null;

      if (p.mode !== 'account') {
        const [[plan]] = await conn.execute(
          `SELECT * FROM plans WHERE id = ? AND is_active = 1 LIMIT 1`,
          [p.planId]
        );

        if (!plan) {
          await conn.rollback();
          return res.status(400).json({ error: 'Selected plan is unavailable.' });
        }

        const now = new Date();

        let expiresAt;
        if (p.expiresAt && p.billingPeriod !== 'trial') {
          expiresAt = new Date(p.expiresAt);
          if (!Number.isFinite(expiresAt.getTime()) || expiresAt <= now) {
            await conn.rollback();
            return res.status(400).json({ error: 'Expiry date must be in the future.' });
          }
        } else {
          expiresAt = calculateExpiryDate(
            now,
            p.billingPeriod,
            p.billingPeriod === 'trial' ? TRIAL_DURATION_HOURS : Number(plan.trial_days || 0)
          );
        }

        const bandwidthGb =
          p.bandwidthGb !== undefined
            ? Number(p.bandwidthGb)
            : Number(plan.bandwidth_limit_gb || 0);

        const [subResult] = await conn.execute(
          `INSERT INTO subscriptions
             (user_id, plan_id, order_id, status,
              bandwidth_limit_gb, bandwidth_used_gb,
              billing_period, starts_at, expires_at,
              activated_at, created_at, updated_at)
           VALUES (?, ?, 0, 'active', ?, 0, ?, ?, ?,
                   CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
          [
            userId,
            plan.id,
            bandwidthGb,
            p.billingPeriod,
            now,
            expiresAt,
          ]
        );

        subscriptionId = Number(subResult.insertId);

        const orderNumber = generateOrderNumber();

        const [orderResult] = await conn.execute(
          `INSERT INTO orders
             (order_number, user_id, plan_id, subscription_id,
              status, payment_status, billing_period,
              amount, currency, payment_provider,
              payment_ref, duration_months, bandwidth_gb,
              admin_note, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'approved', 'verified', ?,
                   ?, ?, ?, ?, 1, ?, ?,
                   CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
          [
            orderNumber,
            userId,
            plan.id,
            subscriptionId,
            p.billingPeriod,
            p.paymentAmount !== undefined ? Number(p.paymentAmount) : 0,
            p.paymentCurrency || plan.currency || 'CNY',
            p.paymentMethod || 'manual_admin',
            `admin-manual-${Date.now()}`,
            bandwidthGb,
            p.adminNote || 'Customer created manually by administrator.',
          ]
        );

        await conn.execute(
          `UPDATE subscriptions
              SET order_id = ?
            WHERE id = ? LIMIT 1`,
          [Number(orderResult.insertId), subscriptionId]
        );

        if (p.mode === 'vpn') {
          const nodeSelection = await selectProvisioningNode({
            preferredNodeCode: p.nodeCode || null
          });

          const node = nodeSelection.node;

          if (!node) {
            await conn.rollback();
            return res.status(503).json({
              error:
                nodeSelection.reason === 'provisioning_disabled'
                  ? 'VPN provisioning is currently disabled.'
                  : 'No healthy VPN node is available.'
            });
          }

          nodeCode = node.code;

          const [deviceResult] = await conn.execute(
            `INSERT INTO vpn_devices
               (user_id, subscription_id, node_id,
                device_name, platform, status,
                created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'pending',
                     CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
            [
              userId,
              subscriptionId,
              node.id,
              p.deviceName,
              p.platform || null,
            ]
          );

          deviceId = Number(deviceResult.insertId);

          const [jobResult] = await conn.execute(
            `INSERT INTO provisioning_jobs
               (user_id, subscription_id, device_id, node_id,
                job_type, status, idempotency_key,
                node_code_assignment, dry_run,
                created_at, updated_at)
             VALUES (?, ?, ?, ?, 'provision_subscription', 'pending',
                     ?, ?, 0,
                     CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
            [
              userId,
              subscriptionId,
              deviceId,
              node.id,
              `admin_manual_device_${deviceId}_${subscriptionId}`,
              node.code,
            ]
          );

          provisioningJobId = Number(jobResult.insertId);
        }
      }

      await conn.commit();

      await repos.audit.record('ADMIN_CUSTOMER_CREATED', {
        actorUserId: req.adminUser.id,
        targetUserId: userId,
        metadata: {
          mode: p.mode,
          managedAccount,
          subscriptionId,
          deviceId,
          provisioningJobId,
          nodeCode,
        }
      });

      return res.status(201).json({
        ok: true,
        userId,
        managedAccount,
        subscriptionId,
        deviceId,
        provisioningJobId,
        nodeCode,
      });
    } catch (err) {
      try { await conn.rollback(); } catch (_) {}

      console.error('Manual customer creation failed', {
        name: err.name,
        code: err.code || undefined,
        message: err.message || String(err),
      });

      return res.status(500).json({
        error: 'Unable to create customer.'
      });
    } finally {
      conn.release();
    }
  });


  // ------------------------------------------------------------
  // Admin Customer Control Center — subscription operations.
  // All actions are admin-only and audited.
  // ------------------------------------------------------------

  app.post('/api/admin/subscriptions/:id/add-bandwidth', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = adminSubscriptionBandwidthSchema.safeParse(req.body || {});
      if (!Number.isFinite(id) || id <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'Invalid subscription or bandwidth.' });
      }

      const before = await repos.subscriptions.findById(id);
      if (!before) return res.status(404).json({ error: 'Subscription not found.' });

      const subscription = await repos.subscriptions.addBandwidthAllowance(id, parsed.data.gb);

      await repos.audit.record('ADMIN_SUBSCRIPTION_BANDWIDTH_ADDED', {
        actorUserId: req.adminUser.id,
        targetUserId: before.user_id,
        metadata: { subscriptionId: id, gbAdded: parsed.data.gb },
      });

      res.json({ ok: true, subscription });
    } catch (err) {
      console.error('Admin add bandwidth failed', { code: err.code, message: err.message });
      res.status(500).json({ error: 'Unable to add bandwidth.' });
    }
  });

  app.post('/api/admin/subscriptions/:id/reset-bandwidth', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const before = await repos.subscriptions.findById(id);
      if (!before) return res.status(404).json({ error: 'Subscription not found.' });

      await repos.subscriptions.resetBandwidth(id);
      const subscription = await repos.subscriptions.findById(id);

      await repos.audit.record('ADMIN_SUBSCRIPTION_BANDWIDTH_RESET', {
        actorUserId: req.adminUser.id,
        targetUserId: before.user_id,
        metadata: { subscriptionId: id },
      });

      res.json({ ok: true, subscription });
    } catch (err) {
      res.status(500).json({ error: 'Unable to reset bandwidth.' });
    }
  });

  app.patch('/api/admin/subscriptions/:id/plan', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = adminSubscriptionPlanSchema.safeParse(req.body || {});
      if (!Number.isFinite(id) || id <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'Invalid subscription or plan.' });
      }

      const before = await repos.subscriptions.findById(id);
      if (!before) return res.status(404).json({ error: 'Subscription not found.' });

      const plan = await repos.plans.findById(parsed.data.planId);
      if (!plan || !plan.is_active) {
        return res.status(400).json({ error: 'Selected plan is unavailable.' });
      }

      const subscription = await repos.subscriptions.changePlan(id, parsed.data.planId);

      await repos.audit.record('ADMIN_SUBSCRIPTION_PLAN_CHANGED', {
        actorUserId: req.adminUser.id,
        targetUserId: before.user_id,
        metadata: {
          subscriptionId: id,
          oldPlanId: before.plan_id,
          newPlanId: parsed.data.planId,
        },
      });

      res.json({ ok: true, subscription });
    } catch (err) {
      console.error('Admin change plan failed', { code: err.code, message: err.message });
      res.status(500).json({ error: 'Unable to change plan.' });
    }
  });

  app.post('/api/admin/subscriptions/:id/extend', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = adminSubscriptionExtendSchema.safeParse(req.body || {});

      if (!Number.isFinite(id) || id <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'Invalid subscription extension.' });
      }

      const before = await repos.subscriptions.findById(id);
      if (!before) return res.status(404).json({ error: 'Subscription not found.' });

      const currentExpiry = before.expires_at ? new Date(before.expires_at) : new Date();
      const base = currentExpiry.getTime() > Date.now() ? currentExpiry : new Date();

      const next = new Date(base);
      next.setUTCMonth(next.getUTCMonth() + parsed.data.months);

      await repos.subscriptions.extendExpiry(id, next);
      await repos.subscriptions.reactivate(id);

      const subscription = await repos.subscriptions.findById(id);

      await repos.audit.record('ADMIN_SUBSCRIPTION_EXTENDED', {
        actorUserId: req.adminUser.id,
        targetUserId: before.user_id,
        metadata: {
          subscriptionId: id,
          months: parsed.data.months,
          expiresAt: next.toISOString(),
        },
      });

      res.json({ ok: true, subscription });
    } catch (err) {
      res.status(500).json({ error: 'Unable to extend subscription.' });
    }
  });

  app.post('/api/admin/subscriptions/:id/set-expiry', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = adminSubscriptionExpirySchema.safeParse(req.body || {});

      if (!Number.isFinite(id) || id <= 0 || !parsed.success) {
        return res.status(400).json({ error: 'Invalid expiry date.' });
      }

      const expiresAt = new Date(parsed.data.expiresAt);

      if (!Number.isFinite(expiresAt.getTime())) {
        return res.status(400).json({ error: 'Invalid expiry date.' });
      }

      const before = await repos.subscriptions.findById(id);
      if (!before) return res.status(404).json({ error: 'Subscription not found.' });

      await repos.subscriptions.extendExpiry(id, expiresAt);

      if (expiresAt.getTime() > Date.now() && before.status === 'expired') {
        await repos.subscriptions.reactivate(id);
      }

      const subscription = await repos.subscriptions.findById(id);

      await repos.audit.record('ADMIN_SUBSCRIPTION_EXPIRY_CHANGED', {
        actorUserId: req.adminUser.id,
        targetUserId: before.user_id,
        metadata: { subscriptionId: id, expiresAt: expiresAt.toISOString() },
      });

      res.json({ ok: true, subscription });
    } catch (err) {
      res.status(500).json({ error: 'Unable to change expiry.' });
    }
  });

  for (const [routeAction, repoAction, auditEvent] of [
    ['suspend', 'suspend', 'ADMIN_SUBSCRIPTION_SUSPENDED'],
    ['reactivate', 'reactivate', 'ADMIN_SUBSCRIPTION_REACTIVATED'],
    ['cancel', 'cancel', 'ADMIN_SUBSCRIPTION_CANCELLED'],
  ]) {
    app.post(`/api/admin/subscriptions/:id/${routeAction}`, requireAdmin, async (req, res) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isFinite(id) || id <= 0) {
          return res.status(400).json({ error: 'Invalid subscription.' });
        }

        const before = await repos.subscriptions.findById(id);
        if (!before) return res.status(404).json({ error: 'Subscription not found.' });

        const subscription = await repos.subscriptions[repoAction](id);

        await repos.audit.record(auditEvent, {
          actorUserId: req.adminUser.id,
          targetUserId: before.user_id,
          metadata: { subscriptionId: id },
        });

        res.json({ ok: true, subscription });
      } catch (err) {
        res.status(500).json({ error: `Unable to ${routeAction} subscription.` });
      }
    });
  }

  // Full user detail (account + subscriptions + orders + devices + provisioning)
  // for the admin's "user detail" page. No hashes/secrets.
  app.get('/api/admin/users/:id', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);

      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid user id.' });
      }

      const detail = await repos.users.getDetailForAdmin(id);

      if (!detail) {
        return res.status(404).json({ error: 'User not found.' });
      }

      const [[crm]] = await pool.execute(
        `SELECT id, full_name, email, password_hash, role, status,
                phone, whatsapp_number, wechat_id,
                country, customer_class, preferred_language, admin_notes,
                deactivated_at
           FROM users
          WHERE id = ?
          LIMIT 1`,
        [id]
      );

      detail.user = {
        ...detail.user,
        full_name: crm?.full_name ?? null,
        email: crm?.email ?? detail.user.email,
        phone: crm?.phone ?? null,
        whatsapp_number: crm?.whatsapp_number ?? null,
        wechat_id: crm?.wechat_id ?? null,
        country: crm?.country ?? null,
        customer_class: crm?.customer_class ?? 'normal',
        preferred_language: crm?.preferred_language ?? 'en',
        admin_notes: crm?.admin_notes ?? null,
        deactivated_at: crm?.deactivated_at ?? null,
        portalEnabled: hasPortalCredentials(crm),
      };

      res.set('Cache-Control', 'no-store');
      res.json(detail);
    } catch (err) {
      console.error('Admin user detail failed', {
        name: err.name,
        code: err.code || undefined,
        message: err.message || String(err)
      });

      res.status(500).json({
        error: 'User detail failed to load.'
      });
    }
  });


  // ==========================================================
  // CUSTOMER CRM / ACCOUNT MANAGEMENT
  // ==========================================================

  app.post('/api/admin/users/:id/portal-access', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = portalAccessSchema.safeParse(req.body || {});

      if (!Number.isFinite(id) || id <= 0 || !parsed.success) {
        return res.status(400).json({
          error: 'Invalid portal access request.',
          details: parsed.success ? undefined : parsed.error.issues,
        });
      }

      const { customerPasswordPolicy, hashPassword } = require('./password');
      const email = parsed.data.email.trim().toLowerCase();

      if (!customerPasswordPolicy(parsed.data.password)) {
        return res.status(400).json({ error: 'Password needs at least 6 characters.' });
      }

      const [[target]] = await pool.execute(
        `SELECT id, email, role, status FROM users WHERE id = ? LIMIT 1`,
        [id]
      );

      if (!target) return res.status(404).json({ error: 'Customer not found.' });
      if (target.role !== 'customer') return res.status(403).json({ error: 'Only customers can use portal access.' });

      const [[dup]] = await pool.execute(
        `SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND id <> ? LIMIT 1`,
        [email, id]
      );

      if (dup) {
        return res.status(409).json({ error: 'Another account already uses this email.' });
      }

      const passwordHash = await hashPassword(parsed.data.password);

      await pool.execute(
        `UPDATE users
            SET email = ?,
                password_hash = ?,
                must_change_password = 1,
                auth_version = auth_version + 1,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [email, passwordHash, id]
      );

      await repos.audit.record('ADMIN_CUSTOMER_PORTAL_ACCESS_ENABLED', {
        actorUserId: req.adminUser.id,
        targetUserId: id,
        metadata: {
          previousManagedAccount: isManagedEmail(target.email),
        },
      });

      res.json({
        success: true,
        userId: id,
        email,
        portalEnabled: true,
      });
    } catch (err) {
      console.error('Enable customer portal access failed', {
        code: err.code,
        message: err.message,
      });
      res.status(500).json({ error: 'Unable to enable portal access.' });
    }
  });

  app.post('/api/admin/users/:id/reset-password', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = adminResetCustomerPasswordSchema.safeParse(req.body || {});

      if (!Number.isFinite(id) || id <= 0 || !parsed.success) {
        return res.status(400).json({
          error: 'Invalid password reset request.',
          details: parsed.success ? undefined : parsed.error.issues,
        });
      }

      const { customerPasswordPolicy, hashPassword } = require('./password');

      if (!customerPasswordPolicy(parsed.data.password)) {
        return res.status(400).json({ error: 'Password needs at least 6 characters.' });
      }

      const [[target]] = await pool.execute(
        `SELECT id, email, role FROM users WHERE id = ? LIMIT 1`,
        [id]
      );

      if (!target) return res.status(404).json({ error: 'Customer not found.' });
      if (target.role !== 'customer') return res.status(403).json({ error: 'Only customer passwords can be reset here.' });

      const passwordHash = await hashPassword(parsed.data.password);

      await pool.execute(
        `UPDATE users
            SET password_hash = ?,
                must_change_password = 1,
                auth_version = auth_version + 1,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [passwordHash, id]
      );

      await repos.audit.record('ADMIN_CUSTOMER_PASSWORD_RESET', {
        actorUserId: req.adminUser.id,
        targetUserId: id,
      });

      res.json({
        success: true,
        userId: id,
        email: target.email,
        portalEnabled: !isManagedEmail(target.email),
      });
    } catch (err) {
      console.error('Admin customer password reset failed', {
        code: err.code,
        message: err.message,
      });
      res.status(500).json({ error: 'Unable to reset password.' });
    }
  });

  app.post('/api/admin/users/:id/disable-portal-access', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);

      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid user id.' });
      }

      const [[target]] = await pool.execute(
        `SELECT id, email, role FROM users WHERE id = ? LIMIT 1`,
        [id]
      );

      if (!target) return res.status(404).json({ error: 'Customer not found.' });
      if (target.role !== 'customer') return res.status(403).json({ error: 'Only customer portal access can be disabled here.' });

      const disabledPasswordMarker = `portal-disabled$${crypto.randomBytes(32).toString('base64url')}`;

      await pool.execute(
        `UPDATE users
            SET password_hash = ?,
                auth_version = auth_version + 1,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [disabledPasswordMarker, id]
      );

      await repos.audit.record('ADMIN_CUSTOMER_PORTAL_ACCESS_DISABLED', {
        actorUserId: req.adminUser.id,
        targetUserId: id,
      });

      res.json({
        success: true,
        userId: id,
        email: target.email,
        portalEnabled: false,
      });
    } catch (err) {
      console.error('Disable customer portal access failed', {
        code: err.code,
        message: err.message,
      });
      res.status(500).json({ error: 'Unable to disable portal access.' });
    }
  });

  app.patch('/api/admin/users/:id/account-type', requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const accountType = String(req.body?.accountType || req.body?.account_type || '').trim();
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid user id.' });
      }
      if (!['production', 'test', 'unknown'].includes(accountType)) {
        return res.status(400).json({ error: 'accountType must be production, test, or unknown.' });
      }
      const [result] = await pool.execute(
        `UPDATE users
            SET account_type = ?, updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND role = 'customer'`,
        [accountType, id]
      );
      if (!result.affectedRows) {
        return res.status(404).json({ error: 'Customer not found.' });
      }
      try {
        await pool.execute(
          `INSERT INTO audit_logs (event_type, actor_user_id, target_user_id, metadata, created_at)
           VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(6))`,
          [
            'ADMIN_USER_ACCOUNT_TYPE_CHANGED',
            Number(req.adminUser.id),
            id,
            JSON.stringify({ accountType }),
          ]
        );
      } catch (_) {}
      res.json({ ok: true, userId: id, accountType });
    } catch (err) {
      console.error('Account type update failed', { code: err?.code || undefined, message: err?.message || String(err) });
      res.status(500).json({ error: 'Unable to update account type.' });
    }
  });

  app.patch('/api/admin/users/:id/profile', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      const parsed = adminCustomerProfileSchema.safeParse(req.body || {});

      if (!Number.isFinite(id) || id <= 0 || !parsed.success) {
        return res.status(400).json({
          error: 'Invalid customer profile.',
          details: parsed.success ? undefined : parsed.error.issues,
        });
      }

      const [[target]] = await pool.execute(
        `SELECT id, email, role FROM users WHERE id = ? LIMIT 1`,
        [id]
      );

      if (!target) return res.status(404).json({ error: 'Customer not found.' });

      if (!['customer'].includes(target.role)) {
        return res.status(403).json({
          error: 'Admin accounts cannot be edited from Customer CRM.'
        });
      }

      const p = parsed.data;

      if (p.email) {
        const [[dup]] = await pool.execute(
          `SELECT id FROM users
            WHERE LOWER(email) = LOWER(?)
              AND id <> ?
            LIMIT 1`,
          [p.email.trim(), id]
        );

        if (dup) {
          return res.status(409).json({
            error: 'Another account already uses this email.'
          });
        }
      }

      const fields = [];
      const values = [];

      const put = (column, value) => {
        fields.push(`${column} = ?`);
        values.push(value);
      };

      if (p.fullName !== undefined) put('full_name', p.fullName || null);
      if (p.email !== undefined) put('email', p.email.trim().toLowerCase());
      if (p.phone !== undefined) put('phone', p.phone || null);
      if (p.whatsappNumber !== undefined) put('whatsapp_number', p.whatsappNumber || null);
      if (p.wechatId !== undefined) put('wechat_id', p.wechatId || null);
      if (p.country !== undefined) put('country', p.country || null);
      if (p.customerClass !== undefined) put('customer_class', p.customerClass);
      if (p.preferredLanguage !== undefined) put('preferred_language', p.preferredLanguage);
      if (p.adminNotes !== undefined) put('admin_notes', p.adminNotes || null);

      if (!fields.length) {
        return res.status(400).json({ error: 'Nothing to update.' });
      }

      fields.push('updated_at = CURRENT_TIMESTAMP(6)');
      values.push(id);

      await pool.execute(
        `UPDATE users SET ${fields.join(', ')} WHERE id = ?`,
        values
      );

      await repos.audit.record('ADMIN_CUSTOMER_PROFILE_UPDATED', {
        actorUserId: req.adminUser.id,
        targetUserId: id,
        metadata: {
          fields: Object.keys(p),
        },
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Customer profile update failed', {
        code: err.code,
        message: err.message,
      });

      res.status(500).json({
        error: 'Unable to update customer.'
      });
    }
  });

  app.post('/api/admin/users/:id/deactivate', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);

      const [[user]] = await pool.execute(
        `SELECT id, role FROM users WHERE id = ? LIMIT 1`,
        [id]
      );

      if (!user) return res.status(404).json({ error: 'Customer not found.' });
      if (user.role !== 'customer') return res.status(403).json({ error: 'Forbidden.' });

      await pool.execute(
        `UPDATE users
            SET status = 'disabled',
                deactivated_at = CURRENT_TIMESTAMP(6),
                auth_version = auth_version + 1,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [id]
      );

      const subs = await repos.subscriptions.listByUser(id);

      for (const sub of subs) {
        if (sub.status === 'active') {
          await repos.subscriptions.suspend(sub.id);
        }
      }

      await repos.audit.record('ADMIN_CUSTOMER_DEACTIVATED', {
        actorUserId: req.adminUser.id,
        targetUserId: id,
      });

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: 'Unable to deactivate customer.' });
    }
  });

  app.post('/api/admin/users/:id/reactivate', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);

      const [[user]] = await pool.execute(
        `SELECT id, role FROM users WHERE id = ? LIMIT 1`,
        [id]
      );

      if (!user) return res.status(404).json({ error: 'Customer not found.' });
      if (user.role !== 'customer') return res.status(403).json({ error: 'Forbidden.' });

      await pool.execute(
        `UPDATE users
            SET status = 'active',
                deactivated_at = NULL,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [id]
      );

      await repos.audit.record('ADMIN_CUSTOMER_REACTIVATED', {
        actorUserId: req.adminUser.id,
        targetUserId: id,
      });

      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: 'Unable to reactivate customer.' });
    }
  });



  // =====================================================================
  // Super Admin only: PREVIEWS + HARD DELETES (data cleanup / permanent delete)
  // Require explicit requestor to be role === 'superAdmin' for every one of these.
  // =====================================================================

  // -------- Users hard delete: preview + action ----------------------------------
  app.get('/api/admin/users/:id/delete-preview', requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid user id.' });
      const preview = await cleanup.userDeletePreview(id, { selfAdminUserId: req.adminUser.id });
      if (!preview) return res.status(404).json({ error: 'Customer not found.' });
      res.json({ ok: true, preview });
    } catch (err) {
      res.status(500).json({ error: 'Unable to build delete preview.' });
    }
  });

  app.delete('/api/admin/users/:id', requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid user id.' });

      // Require typed confirmation for destructive actions unless test env opts-out.
      const confText = req.body && typeof req.body.confirmationText === 'string' ? req.body.confirmationText : '';
      if (confText !== 'DELETE' && process.env.NODE_ENV !== 'test') {
        return res.status(400).json({
          error: 'Confirmation required.',
          confirmHint: 'Body field { confirmationText: "DELETE" } must be sent before permanent deletion.',
        });
      }

      const preview = await cleanup.userDeletePreview(id, { selfAdminUserId: req.adminUser.id });
      if (!preview) return res.status(404).json({ error: 'Customer not found.' });
      if (preview.blockers && preview.blockers.length > 0) {
        return res.status(409).json({
          error: 'Cannot delete customer: blockers detected. Resolve listed issues first.',
          blockers: preview.blockers,
          preview,
        });
      }

      // Before transaction: enqueue revoke_peer for every live peer so the node
      // agent actually deletes them from wg-easy. This mirrors POST /api/devices/:id/revoke.
      const revokedPeerIds = [];
      for (const need of preview.revocationsNeeded || []) {
        try {
          const [peerRows] = await pool.execute(`SELECT * FROM vpn_wg_peers WHERE id = ? LIMIT 1`, [need.peerId]);
          const peer = peerRows[0];
          if (peer && peer.status !== 'revoked' && peer.wg_peer_id) {
            await repos.vpnWgPeers.setStatus(peer.id, 'revoked');
            await repos.vpnWgPeers.clearProfileMaterial(peer.id);
            await repos.provisioningJobs.enqueueJobForPeer({ peer, jobType: 'revoke_peer' });
            revokedPeerIds.push(peer.id);
          }
        } catch (_) { /* best effort, continue */ }
      }

      const result = await cleanup.userHardDelete(id, { actorUserId: req.adminUser.id });
      if (!result || !result.ok) {
        return res.status(409).json({
          error: result?.reason || 'Delete failed or was blocked.',
          blockers: result?.blockers || null,
        });
      }
      res.json({
        ok: true,
        message: 'Customer permanently deleted.',
        deletedCounts: result.deletedCounts || {},
        revokedPeerIds,
      });
    } catch (err) {
      res.status(500).json({ error: 'Unable to delete customer.' });
    }
  });

  // -------- VPN peers hard delete: preview + action ---------------------------------
  app.get('/api/admin/vpn/clients/:peerId/delete-preview', requireSuperAdmin, async (req, res) => {
    try {
      const peerId = Number(req.params.peerId);
      if (!Number.isFinite(peerId) || peerId <= 0) return res.status(400).json({ error: 'Invalid peer id.' });
      const preview = await cleanup.vpnPeerDeletePreview(peerId);
      if (!preview) return res.status(404).json({ error: 'VPN client not found.' });
      res.json({ ok: true, preview });
    } catch (err) {
      res.status(500).json({ error: 'Unable to build VPN client delete preview.' });
    }
  });

  app.delete('/api/admin/vpn/clients/:peerId', requireSuperAdmin, async (req, res) => {
    try {
      const peerId = Number(req.params.peerId);
      if (!Number.isFinite(peerId) || peerId <= 0) return res.status(400).json({ error: 'Invalid peer id.' });
      const confText = req.body && typeof req.body.confirmationText === 'string' ? req.body.confirmationText : '';
      if (confText !== 'DELETE' && process.env.NODE_ENV !== 'test') {
        return res.status(400).json({
          error: 'Confirmation required.',
          confirmHint: 'Body field { confirmationText: "DELETE" } required.',
        });
      }

      const preview = await cleanup.vpnPeerDeletePreview(peerId);
      if (!preview) return res.status(404).json({ error: 'VPN client not found.' });

      // Enqueue revoke_peer if engine target still live.
      const revokedPeerIds = [];
      for (const need of preview.revocationsNeeded || []) {
        try {
          const [peerRows] = await pool.execute(`SELECT * FROM vpn_wg_peers WHERE id = ? LIMIT 1`, [need.peerId]);
          const peer = peerRows[0];
          if (peer && peer.status !== 'revoked' && peer.wg_peer_id) {
            await repos.vpnWgPeers.setStatus(peer.id, 'revoked');
            await repos.vpnWgPeers.clearProfileMaterial(peer.id);
            await repos.provisioningJobs.enqueueJobForPeer({ peer, jobType: 'revoke_peer' });
            revokedPeerIds.push(peer.id);
          }
        } catch (_) { /* best effort */ }
      }

      const result = await cleanup.vpnPeerHardDelete(peerId, { actorUserId: req.adminUser.id });
      if (!result || !result.ok) {
        return res.status(409).json({ error: result?.reason || 'VPN client delete failed.' });
      }
      res.json({ ok: true, message: 'VPN client removed.', counts: result.counts || {}, revokedPeerIds });
    } catch (err) {
      res.status(500).json({ error: 'Unable to delete VPN client.' });
    }
  });

  // -------- Orders hard delete: preview + action ----------------------------------
  app.get('/api/admin/orders/:id/delete-preview', requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid order id.' });
      const preview = await cleanup.orderDeletePreview(id);
      if (!preview) return res.status(404).json({ error: 'Order not found.' });
      res.json({ ok: true, preview });
    } catch (err) {
      res.status(500).json({ error: 'Unable to build order delete preview.' });
    }
  });

  app.delete('/api/admin/orders/:id', requireSuperAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isFinite(id) || id <= 0) return res.status(400).json({ error: 'Invalid order id.' });
      const forceGuarded = !!(req.body && req.body.forceGuarded === true);
      const confText = req.body && typeof req.body.confirmationText === 'string' ? req.body.confirmationText : '';

      const preview = await cleanup.orderDeletePreview(id);
      if (!preview) return res.status(404).json({ error: 'Order not found.' });
      const requiresTypeDelete = forceGuarded || preview.classification === 'financial_requires_guarded_action';
      if (requiresTypeDelete && confText !== 'DELETE' && process.env.NODE_ENV !== 'test') {
        return res.status(400).json({
          error: 'Confirmation required for financial records.',
          confirmHint: 'Body { confirmationText: "DELETE", forceGuarded: true } required to delete approved/paid records.',
        });
      }

      const result = await cleanup.orderHardDelete(id, { actorUserId: req.adminUser.id, forceGuarded });
      if (!result || !result.ok) {
        return res.status(409).json({
          error: result?.reason || 'Order delete refused or failed.',
          blockers: result?.blockers || null,
          classification: result?.classification || preview?.classification,
        });
      }
      res.json({
        ok: true,
        message: 'Order permanently deleted.',
        counts: result.counts || {},
        classification: result.classification,
        forceGuarded,
      });
    } catch (err) {
      res.status(500).json({ error: 'Unable to delete order.' });
    }
  });

  // -------- Provisioning jobs cleanup: single + bulk --------------------------------
  app.get('/api/admin/provisioning/cleanup-preview', requireSuperAdmin, async (req, res) => {
    try {
      const q = req.query || {};
      const statuses = (typeof q.statuses === 'string' && q.statuses) ? q.statuses.split(',').map(s => s.trim()).filter(Boolean) : null;
      const ids = (typeof q.ids === 'string' && q.ids) ? q.ids.split(',').map(x => Number(x)).filter(n => Number.isFinite(n) && n > 0) : null;
      const result = await cleanup.provisioningJobsPreviewCleanup({ statuses, ids });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(500).json({ error: 'Unable to build job cleanup preview.' });
    }
  });

  app.post('/api/admin/provisioning/cleanup', requireSuperAdmin, async (req, res) => {
    try {
      const body = req.body || {};
      const scope = String(body.scope || 'list'); // one | completed | failed | cancelled | list
      if (!['one','completed','failed','cancelled','list'].includes(scope)) {
        return res.status(400).json({ error: 'Invalid scope.' });
      }
      let ids = null;
      let statuses = null;
      if (scope === 'one') {
        const jid = Number(body.jobId);
        if (!Number.isFinite(jid) || jid <= 0) return res.status(400).json({ error: 'jobId required for scope=one.' });
        ids = [jid];
        // Single-job delete: if it's pending/processing, refuse outright (matches spec AC-7).
        const pre = await cleanup.provisioningJobsPreviewCleanup({ ids });
        if (pre && pre.protectedCount > 0 && pre.ids.length === 0) {
          return res.status(409).json({
            error: 'Pending or processing jobs cannot be deleted. Wait for completion or cancel first.',
            protectedCount: pre.protectedCount,
          });
        }
        ids = pre.ids;
      } else if (scope === 'completed' || scope === 'failed' || scope === 'cancelled') {
        statuses = [scope];
        const pre = await cleanup.provisioningJobsPreviewCleanup({ statuses });
        ids = pre.ids;
      } else { // list
        if (!Array.isArray(body.ids) || !body.ids.length) {
          return res.status(400).json({ error: 'ids array required for scope=list.' });
        }
        const castIds = body.ids.map(x => Number(x)).filter(n => Number.isFinite(n) && n > 0);
        const pre = await cleanup.provisioningJobsPreviewCleanup({ ids: castIds });
        ids = pre.ids;
      }

      const ack = process.env.NODE_ENV === 'test' ? true : !!(body.acknowledged === true || String(body.confirmText || '') === 'DELETE');
      if (!ack) {
        return res.status(400).json({ error: 'Bulk deletion requires acknowledged=true or confirmationText=DELETE.' });
      }

      const result = await cleanup.provisioningJobsCleanupByIds({ ids, actorUserId: req.adminUser.id, scope });
      if (!result || !result.ok) {
        return res.status(409).json({ error: result?.reason || 'Job cleanup failed.' });
      }
      const scopedMessage =
        scope === 'failed' ? `${result.deletedJobCount} failed jobs removed.` :
        scope === 'completed' ? `${result.deletedJobCount} completed jobs removed.` :
        scope === 'cancelled' ? `${result.deletedJobCount} cancelled jobs removed.` :
        `${result.deletedJobCount} jobs removed.`;
      res.json({
        ok: true,
        message: scopedMessage,
        deletedJobCount: result.deletedJobCount,
        deletedResultCount: result.deletedResultCount,
        deletedIds: result.deletedIds || [],
        protectedSkipped: result.protectedSkipped || 0,
      });
    } catch (err) {
      res.status(500).json({ error: 'Unable to perform job cleanup.' });
    }
  });

  // -------- Potential test data / duplicate order review endpoints (Super Admin) --------
  app.get('/api/admin/data-cleanup/potential-test-users', requireSuperAdmin, async (_req, res) => {
    try {
      const rows = await cleanup.cleanupCandidates.listPotentialTestUsers({ limit: 300 });
      res.json({ ok: true, matches: rows, count: rows.length });
    } catch (err) {
      res.status(500).json({ error: 'Unable to list potential test users.' });
    }
  });

  app.get('/api/admin/data-cleanup/potential-test-vpn-clients', requireSuperAdmin, async (_req, res) => {
    try {
      const rows = await cleanup.cleanupCandidates.listPotentialTestVpnClients({ limit: 300 });
      res.json({ ok: true, matches: rows, count: rows.length });
    } catch (err) {
      res.status(500).json({ error: 'Unable to list potential test VPN clients.' });
    }
  });

  app.get('/api/admin/data-cleanup/rejected-test-orders', requireSuperAdmin, async (_req, res) => {
    try {
      const rows = await cleanup.cleanupCandidates.listRejectedTestOrders({ limit: 300 });
      res.json({ ok: true, matches: rows, count: rows.length });
    } catch (err) {
      res.status(500).json({ error: 'Unable to list rejected/test orders.' });
    }
  });

  app.get('/api/admin/data-cleanup/possible-duplicate-orders', requireSuperAdmin, async (_req, res) => {
    try {
      const groups = await cleanup.duplicateOrderDetector.findGroups({ bucketMinutes: 60 });
      res.json({ ok: true, groups, totalGroups: groups.length });
    } catch (err) {
      res.status(500).json({ error: 'Unable to detect duplicate orders.' });
    }
  });

  app.get('/api/admin/data-cleanup/classification-report', requireSuperAdmin, async (req, res) => {
    try {
      const report = await cleanup.cleanupCandidates.classificationReport({ limit: req.query.limit || 500 });
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, ...report });
    } catch (err) {
      console.error('Classification report failed', { code: err?.code || undefined, message: err?.message || String(err) });
      res.status(500).json({ error: 'Unable to build classification report.' });
    }
  });

  app.post('/api/admin/data-cleanup/bulk', requireSuperAdmin, async (req, res) => {
    try {
      const body = req.body || {};
      const operation = String(body.operation || '');
      const ack = process.env.NODE_ENV === 'test' ? true : (body.acknowledged === true || String(body.confirmText || '') === 'DELETE');
      if (!ack) {
        return res.status(400).json({ error: 'Bulk cleanup requires acknowledged=true or confirmationText=DELETE.' });
      }
      if (!Array.isArray(body.ids) || body.ids.length === 0) {
        return res.status(400).json({ error: 'ids array required.' });
      }
      if (!['deleteUsers','deleteVpnPeers','deleteOrders','cleanupJobs'].includes(operation)) {
        return res.status(400).json({ error: 'Invalid operation.' });
      }
      const ids = body.ids.map(x => Number(x)).filter(n => Number.isFinite(n) && n > 0);
      if (ids.length === 0) return res.status(400).json({ error: 'No valid ids provided.' });

      const results = [];
      const totals = { users: 0, vpnPeers: 0, orders: 0, jobs: 0, skipped: 0, errors: 0 };

      for (const id of ids) {
        const entry = { id, ok: false, error: null };
        try {
          if (operation === 'deleteUsers') {
            // Safety: build preview first to ensure self/super blockers surface.
            const preview = await cleanup.userDeletePreview(id, { selfAdminUserId: req.adminUser.id });
            if (!preview) { entry.error = 'not_found'; totals.skipped++; continue; }
            if (preview.blockers && preview.blockers.length) { entry.error = 'blockers'; results.push(entry); totals.errors++; continue; }
            // Enqueue revoke_peer for live peers (mirror single user delete)
            for (const need of preview.revocationsNeeded || []) {
              try {
                const [peerRows] = await pool.execute(`SELECT * FROM vpn_wg_peers WHERE id = ? LIMIT 1`, [need.peerId]);
                const peer = peerRows[0];
                if (peer && peer.status !== 'revoked' && peer.wg_peer_id) {
                  await repos.vpnWgPeers.setStatus(peer.id, 'revoked');
                  await repos.vpnWgPeers.clearProfileMaterial(peer.id);
                  await repos.provisioningJobs.enqueueJobForPeer({ peer, jobType: 'revoke_peer' });
                }
              } catch (_) { /* best effort */ }
            }
            const r = await cleanup.userHardDelete(id, { actorUserId: req.adminUser.id, requireTestMarked: true });
            if (r && r.ok) { entry.ok = true; totals.users++; } else { entry.error = r?.reason || 'delete_failed'; totals.errors++; }
          } else if (operation === 'deleteVpnPeers') {
            const preview = await cleanup.vpnPeerDeletePreview(id);
            if (!preview) { entry.error = 'not_found'; totals.skipped++; continue; }
            for (const need of preview.revocationsNeeded || []) {
              try {
                const [peerRows] = await pool.execute(`SELECT * FROM vpn_wg_peers WHERE id = ? LIMIT 1`, [need.peerId]);
                const peer = peerRows[0];
                if (peer && peer.status !== 'revoked' && peer.wg_peer_id) {
                  await repos.vpnWgPeers.setStatus(peer.id, 'revoked');
                  await repos.vpnWgPeers.clearProfileMaterial(peer.id);
                  await repos.provisioningJobs.enqueueJobForPeer({ peer, jobType: 'revoke_peer' });
                }
              } catch (_) { /* best effort */ }
            }
            const r = await cleanup.vpnPeerHardDelete(id, { actorUserId: req.adminUser.id });
            if (r && r.ok) { entry.ok = true; totals.vpnPeers++; } else { entry.error = r?.reason || 'delete_failed'; totals.errors++; }
          } else if (operation === 'deleteOrders') {
            const preview = await cleanup.orderDeletePreview(id);
            if (!preview) { entry.error = 'not_found'; totals.skipped++; continue; }
            const safeToDelete = preview.classification === 'freely_deletable';
            if (!safeToDelete) { entry.error = `classification:${preview.classification}`; totals.errors++; results.push(entry); continue; }
            const r = await cleanup.orderHardDelete(id, { actorUserId: req.adminUser.id, forceGuarded: false });
            if (r && r.ok) { entry.ok = true; totals.orders++; } else { entry.error = r?.reason || 'delete_failed'; totals.errors++; }
          } else if (operation === 'cleanupJobs') {
            const r = await cleanup.provisioningJobsCleanupByIds({ ids: [id], actorUserId: req.adminUser.id, scope: 'bulk_list' });
            if (r && r.ok && r.deletedJobCount > 0) { entry.ok = true; totals.jobs += r.deletedJobCount; } else if (r && r.protectedSkipped) { entry.error = 'protected_pending_processing'; totals.skipped++; } else { entry.error = r?.reason || 'noop'; totals.skipped++; }
          }
        } catch (e) { entry.error = String(e.message || e).slice(0,140); totals.errors++; }
        results.push(entry);
      }

      // Aggregate audit entry
      try {
        const sampleIds = ids.length > 50 ? [...ids.slice(0, 20), ...ids.slice(-20)] : ids;
        await repos.audit.record('ADMIN_BULK_TEST_DATA_CLEANUP', {
          actorUserId: req.adminUser.id,
          metadata: { operation, totalSubmitted: ids.length, totals, sampleIds, totalDeleted: totals.users + totals.vpnPeers + totals.orders + totals.jobs },
        });
      } catch (_) { /* non-fatal */ }

      res.json({ ok: true, message: `${totals.users + totals.vpnPeers + totals.orders + totals.jobs} records processed in batch.`, totals, results });
    } catch (err) {
      res.status(500).json({ error: 'Bulk cleanup failed.' });
    }
  });

  // =====================================================================
  // End of Super Admin hard delete block
  // =====================================================================

  // Admin VPN client inventory.
  app.get('/api/admin/vpn/clients', requireAdmin, async (_req, res) => {
    try {
      const [rows] = await pool.execute(
        `SELECT
           d.id AS deviceId,
           d.device_name AS deviceName,
           d.platform,
           d.status AS deviceStatus,
           d.created_at AS createdAt,

           u.id AS userId,
           u.email,
           u.full_name AS fullName,
           u.phone,
           u.whatsapp_number AS whatsappNumber,
           u.wechat_id AS wechatId,
           u.country,

           s.id AS subscriptionId,
           s.status AS subscriptionStatus,
           s.expires_at AS expiresAt,
           s.bandwidth_limit_gb AS bandwidthLimitGb,
           s.bandwidth_used_gb AS bandwidthUsedGb,

           pl.name AS planName,
           pl.code AS planCode,

           peer.id AS peerId,
           peer.wg_peer_id AS wgPeerId,
           peer.status AS peerStatus,
           peer.address_assigned AS addressAssigned,
           peer.latest_rx_bytes AS latestRxBytes,
           peer.latest_tx_bytes AS latestTxBytes,
           peer.latest_metrics_at AS latestMetricsAt,

           n.id AS nodeId,
           n.code AS nodeCode,
           n.name AS nodeName,
           n.country AS nodeCountry,
           n.city AS nodeCity

         FROM vpn_devices d
         JOIN users u ON u.id = d.user_id
         JOIN subscriptions s ON s.id = d.subscription_id
         JOIN plans pl ON pl.id = s.plan_id
         LEFT JOIN vpn_wg_peers peer ON peer.device_id = d.id
         LEFT JOIN vpn_nodes n ON n.id = COALESCE(peer.node_id, d.node_id)
         ORDER BY d.id DESC
         LIMIT 500`
      );

      res.set('Cache-Control', 'no-store');
      res.json(rows);
    } catch (err) {
      console.error('Admin VPN clients failed', err);
      res.status(500).json({ error: 'Unable to load VPN clients.' });
    }
  });


  // Read-only wg-easy peer inventory reported by authenticated node agents.
  // This lets Admin see peers that existed before STEA database management.
  app.get('/api/admin/vpn/peers', requireAdmin, async (_req, res) => {
    try {
      const [mappedRows] = await pool.execute(
        `SELECT
           p.wg_peer_id AS wgPeerId,
           d.id AS deviceId,
           d.device_name AS deviceName,
           u.id AS userId,
           u.email,
           n.code AS nodeCode
         FROM vpn_wg_peers p
         LEFT JOIN vpn_devices d ON d.id = p.device_id
         LEFT JOIN users u ON u.id = d.user_id
         LEFT JOIN vpn_nodes n ON n.id = p.node_id`
      );

      const mapped = new Map();

      for (const row of mappedRows) {
        if (row.wgPeerId == null) continue;

        mapped.set(String(row.wgPeerId), {
          deviceId: row.deviceId || null,
          deviceName: row.deviceName || null,
          userId: row.userId || null,
          email: row.email || null,
          nodeCode: row.nodeCode || null,
        });
      }

      const rows = [];

      for (const runtime of nodeRuntimeState.values()) {
        const inventory =
          Array.isArray(runtime.peerInventory)
            ? runtime.peerInventory
            : [];

        for (const peer of inventory) {
          const peerId =
            peer?.id == null
              ? null
              : String(peer.id);

          const mapping =
            peerId
              ? mapped.get(peerId) || null
              : null;

          rows.push({
            wgPeerId: peerId,
            peerName: peer?.name || null,
            publicKey: peer?.publicKey || null,
            enabled:
              typeof peer?.enabled === 'boolean'
                ? peer.enabled
                : null,
            ipv4Address: peer?.ipv4Address || null,
            ipv6Address: peer?.ipv6Address || null,
            latestHandshakeSeconds:
              peer?.latestHandshakeSeconds ?? null,
            rxBytes: peer?.rxBytes ?? null,
            txBytes: peer?.txBytes ?? null,
            nodeCode:
              runtime.nodeCode ||
              mapping?.nodeCode ||
              null,
            mapped: !!mapping,
            deviceId: mapping?.deviceId || null,
            deviceName: mapping?.deviceName || null,
            userId: mapping?.userId || null,
            email: mapping?.email || null,
            observedAt: runtime.observedAt || null,
          });
        }
      }

      rows.sort((a, b) => {
        if (a.mapped !== b.mapped) {
          return a.mapped ? -1 : 1;
        }

        return String(a.peerName || '').localeCompare(
          String(b.peerName || '')
        );
      });

      res.set('Cache-Control', 'no-store');
      res.json(rows);
    } catch (err) {
      console.error('Admin VPN engine peer inventory failed', {
        message: err.message || String(err),
      });

      res.status(500).json({
        error: 'Unable to load WireGuard engine peers.',
      });
    }
  });

  app.post('/api/admin/vpn/clients', requireAdmin, async (req, res) => {
    const parsed = manualVpnClientSchema.safeParse(req.body || {});

    if (!parsed.success) {
      return res.status(400).json({
        error: 'Invalid VPN client data.',
        details: parsed.error.issues,
      });
    }

    const p = parsed.data;

    const [[subscription]] = await pool.execute(
      `SELECT s.*,
              GREATEST(
                1,
                COALESCE(
                  NULLIF(o.max_devices_snapshot, 0),
                  NULLIF(pl.max_devices, 0),
                  1
                )
              ) AS max_devices
         FROM subscriptions s
         JOIN plans pl ON pl.id = s.plan_id
         LEFT JOIN orders o ON o.id = s.order_id
        WHERE s.id = ?
          AND s.user_id = ?
        LIMIT 1`,
      [p.subscriptionId, p.userId]
    );

    if (
      !subscription ||
      subscription.status !== 'active' ||
      (subscription.expires_at &&
       new Date(subscription.expires_at).getTime() <= Date.now())
    ) {
      return res.status(400).json({
        error: 'An active customer subscription is required.'
      });
    }

    const [[countRow]] = await pool.execute(
      `SELECT COUNT(*) AS n
         FROM vpn_devices
        WHERE user_id = ?
          AND subscription_id = ?
          AND status IN ('pending','active')`,
      [p.userId, p.subscriptionId]
    );

    if (
      Number(subscription.max_devices || 0) > 0 &&
      Number(countRow?.n || 0) >= Number(subscription.max_devices)
    ) {
      return res.status(409).json({
        error: `Plan device limit reached (${subscription.max_devices}).`
      });
    }

    const nodeSelection = await selectProvisioningNode({
      preferredNodeCode: p.nodeCode || null
    });

    const node = nodeSelection.node;

    if (!node) {
      return res.status(503).json({
        error:
          nodeSelection.reason === 'provisioning_disabled'
            ? 'VPN provisioning is currently disabled.'
            : 'No healthy VPN node is available.'
      });
    }

    const conn = await pool.getConnection();

    try {
      await conn.beginTransaction();

      const [deviceResult] = await conn.execute(
        `INSERT INTO vpn_devices
           (user_id, subscription_id, node_id,
            device_name, platform, status,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending',
                 CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [
          p.userId,
          p.subscriptionId,
          node.id,
          p.deviceName,
          p.platform || null,
        ]
      );

      const deviceId = Number(deviceResult.insertId);

      const [jobResult] = await conn.execute(
        `INSERT INTO provisioning_jobs
           (user_id, subscription_id, device_id, node_id,
            job_type, status, idempotency_key,
            node_code_assignment, dry_run,
            created_at, updated_at)
         VALUES (?, ?, ?, ?, 'provision_subscription', 'pending',
                 ?, ?, 0,
                 CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [
          p.userId,
          p.subscriptionId,
          deviceId,
          node.id,
          `admin_vpn_client_${deviceId}_${p.subscriptionId}`,
          node.code,
        ]
      );

      await conn.commit();

      await repos.audit.record('ADMIN_VPN_CLIENT_CREATED', {
        actorUserId: req.adminUser.id,
        targetUserId: p.userId,
        metadata: {
          subscriptionId: p.subscriptionId,
          deviceId,
          provisioningJobId: Number(jobResult.insertId),
          nodeCode: node.code,
        }
      });

      return res.status(201).json({
        ok: true,
        deviceId,
        provisioningJobId: Number(jobResult.insertId),
        nodeCode: node.code,
      });
    } catch (err) {
      try { await conn.rollback(); } catch (_) {}

      console.error('Admin VPN client creation failed', err);

      return res.status(500).json({
        error: 'Unable to create VPN client.'
      });
    } finally {
      conn.release();
    }
  });


  // ------------------------------------------------------------
  // Admin VPN credential delivery.
  // Same transient node-job model as the customer endpoints.
  // Sensitive payload is returned once and scrubbed from DB.
  // ------------------------------------------------------------
  async function deliverAdminTransientPayload(req, res, jobType, extractor) {
    try {
      const peerId = Number(req.params.peerId);

      if (!Number.isFinite(peerId) || peerId <= 0) {
        return res.status(400).json({ error: 'Invalid peer id.' });
      }

      const peer = await repos.vpnWgPeers.findByIdWithOwner(peerId);

      if (!peer) {
        return res.status(404).json({ error: 'VPN peer not found.' });
      }

      if (!peer.wg_peer_id || !peer.node_id) {
        return res.status(400).json({ error: 'Peer is not provisioned yet.' });
      }

      if (peer.status === 'revoked') {
        return res.status(410).json({ error: 'Peer has been revoked.' });
      }

      const transient = await repos.provisioningJobs.enqueueTransientPeerJob({
        jobType,
        peer,
        userId: peer.user_id || peer.device_user_id,
      });

      const deadline = Date.now() + 90000;
      let finalRow = null;

      while (Date.now() < deadline) {
        const [rows] = await pool.execute(
          `SELECT j.id, j.status, j.last_error_code, j.last_error_message,
                  r.id AS result_id, r.result_json
             FROM provisioning_jobs j
             LEFT JOIN provisioning_job_results r
               ON r.job_id = j.id
              AND r.result_status IN ('succeeded','failed','dry-run')
            WHERE j.id = ?
            ORDER BY r.id DESC
            LIMIT 1`,
          [transient.id]
        );

        const row = rows[0];

        if (row && (row.status === 'completed' || row.status === 'failed')) {
          finalRow = row;
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, 500));
      }

      if (!finalRow) {
        return res.status(504).json({
          error: 'VPN node did not respond in time.'
        });
      }

      if (finalRow.status === 'failed') {
        return res.status(502).json({
          error: 'VPN node could not retrieve the requested credential.',
          code: finalRow.last_error_code || undefined,
        });
      }

      let payload = null;

      try {
        payload = finalRow.result_json
          ? (
              typeof finalRow.result_json === 'string'
                ? JSON.parse(finalRow.result_json)
                : finalRow.result_json
            )
          : null;
      } catch (_) {
        payload = null;
      }

      if (jobType === 'fetch_config') {
        const configText = String(payload?.config || payload?.configText || '');
        if (/\[Interface\]/i.test(configText) && /\[Peer\]/i.test(configText)) {
          const normalizedConfigText = normalizeWireGuardEndpoint(configText, peer);
          payload = {
            ...(payload || {}),
            config: normalizedConfigText,
            configText: normalizedConfigText,
          };
        }
      }

      const result = await extractor(payload || {}, peer);

      try {
        if (finalRow.result_id) {
          await pool.execute(
            `UPDATE provisioning_job_results
                SET result_json = NULL
              WHERE id = ?`,
            [finalRow.result_id]
          );
        }
      } catch (_) {}

      await repos.audit.record(
        jobType === 'fetch_qrcode'
          ? 'ADMIN_VPN_QR_ACCESSED'
          : 'ADMIN_VPN_CONFIG_ACCESSED',
        {
          actorUserId: req.adminUser.id,
          targetUserId: peer.user_id || peer.device_user_id || null,
          metadata: {
            peerId,
            nodeId: peer.node_id,
          },
        }
      ).catch(() => {});

      return result;
    } catch (err) {
      console.error('Admin VPN credential delivery failed', {
        name: err.name,
        code: err.code || undefined,
      });

      if (!res.headersSent) {
        res.status(500).json({ error: 'Credential delivery failed.' });
      }
    }
  }

  app.get(
    '/api/admin/vpn/clients/:peerId/qrcode',
    requireAdmin,
    async (req, res) => {
      await deliverAdminTransientPayload(
        req,
        res,
        'fetch_config',
        async (payload) => {
          const configText = payload?.config || payload?.configText || '';

          if (!configText || !/\[Interface\]/i.test(String(configText))) {
            return res.status(502).json({
              error: 'VPN configuration is unavailable.'
            });
          }

          const qr = await wireGuardQrSvgFromConfig(configText);

          res.set({
            'Content-Type': 'image/svg+xml',
            'Cache-Control': 'no-store, no-cache',
          });

          res.send(String(qr));
        }
      );
    }
  );

  app.get(
    '/api/admin/vpn/clients/:peerId/config',
    requireAdmin,
    async (req, res) => {
      await deliverAdminTransientPayload(
        req,
        res,
        'fetch_config',
        (payload, peer) => {
          const configText = payload?.config || payload?.configText || '';

          if (
            !configText ||
            !/\[Interface\]/i.test(String(configText))
          ) {
            return res.status(502).json({
              error: 'VPN configuration is unavailable.'
            });
          }

          const safeNode = String(peer.node_code || 'VPN')
            .replace(/[^A-Za-z0-9_-]/g, '-');

          res.set({
            'Content-Type': 'text/plain; charset=utf-8',
            'Content-Disposition':
              `attachment; filename="STEA-VPN-${safeNode}.conf"`,
            'Cache-Control': 'no-store, no-cache',
          });

          res.send(String(configText));
        }
      );
    }
  );

  async function getAdminPeer(peerId) {
    const peer = await repos.vpnWgPeers.findByIdWithOwner(peerId);
    return peer || null;
  }

  async function queuePeerAction(req, res, jobType, auditEvent) {
    try {
      const peerId = Number(req.params.peerId);

      if (!Number.isFinite(peerId) || peerId <= 0) {
        return res.status(400).json({ error: 'Invalid peer id.' });
      }

      const peer = await getAdminPeer(peerId);

      if (!peer) {
        return res.status(404).json({ error: 'VPN peer not found.' });
      }

      if (!peer.wg_peer_id || !peer.node_id) {
        return res.status(400).json({
          error: 'VPN peer has not been provisioned yet.'
        });
      }

      if (jobType !== 'revoke_peer' && peer.status === 'revoked') {
        return res.status(410).json({
          error: 'VPN peer has already been revoked.'
        });
      }

      const job = await repos.provisioningJobs.enqueueJobForPeer({
        peer,
        jobType,
      });

      await repos.audit.record(auditEvent, {
        actorUserId: req.adminUser.id,
        targetUserId: peer.user_id || peer.device_user_id || null,
        metadata: {
          peerId,
          deviceId: peer.device_id || null,
          nodeId: peer.node_id,
          provisioningJobId: job?.id || null,
        },
      });

      res.status(202).json({
        ok: true,
        peerId,
        action: jobType,
        provisioningJobId: job?.id || null,
        status: 'queued',
      });
    } catch (err) {
      console.error('Admin peer action failed', {
        name: err.name,
        code: err.code || undefined,
      });

      res.status(500).json({
        error: 'Unable to queue VPN action.'
      });
    }
  }

  app.post(
    '/api/admin/vpn/clients/:peerId/disable',
    requireAdmin,
    async (req, res) => {
      await queuePeerAction(
        req,
        res,
        'disable_peer',
        'ADMIN_VPN_PEER_DISABLE_QUEUED'
      );
    }
  );

  app.post(
    '/api/admin/vpn/clients/:peerId/enable',
    requireAdmin,
    async (req, res) => {
      await queuePeerAction(
        req,
        res,
        'enable_peer',
        'ADMIN_VPN_PEER_ENABLE_QUEUED'
      );
    }
  );

  app.post(
    '/api/admin/vpn/clients/:peerId/revoke',
    requireAdmin,
    async (req, res) => {
      await queuePeerAction(
        req,
        res,
        'revoke_peer',
        'ADMIN_VPN_PEER_REVOKE_QUEUED'
      );
    }
  );

  // Retry most recent failed device provisioning.
  app.post(
    '/api/admin/vpn/clients/device/:deviceId/retry',
    requireAdmin,
    async (req, res) => {
      try {
        const deviceId = Number(req.params.deviceId);

        if (!Number.isFinite(deviceId) || deviceId <= 0) {
          return res.status(400).json({ error: 'Invalid device id.' });
        }

        const [[device]] = await pool.execute(
          `SELECT d.*, n.code AS node_code
             FROM vpn_devices d
             LEFT JOIN vpn_nodes n ON n.id = d.node_id
            WHERE d.id = ?
            LIMIT 1`,
          [deviceId]
        );

        if (!device) {
          return res.status(404).json({ error: 'Device not found.' });
        }

        const [[job]] = await pool.execute(
          `SELECT *
             FROM provisioning_jobs
            WHERE device_id = ?
              AND job_type IN ('provision_subscription','create_peer')
            ORDER BY id DESC
            LIMIT 1`,
          [deviceId]
        );

        if (
          job &&
          ['pending','processing'].includes(String(job.status))
        ) {
          return res.status(409).json({
            error: 'Provisioning is already running for this device.'
          });
        }

        const idempotency =
          `admin_retry_device_${deviceId}_${Date.now()}`;

        const [ins] = await pool.execute(
          `INSERT INTO provisioning_jobs
             (user_id, subscription_id, device_id, node_id,
              job_type, status, idempotency_key,
              node_code_assignment, dry_run,
              created_at, updated_at)
           VALUES (?, ?, ?, ?, 'provision_subscription', 'pending',
                   ?, ?, 0,
                   CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
          [
            device.user_id,
            device.subscription_id,
            device.id,
            device.node_id,
            idempotency,
            device.node_code || null,
          ]
        );

        await repos.devices.setStatus(deviceId, 'pending');

        await repos.audit.record('ADMIN_VPN_PROVISION_RETRY', {
          actorUserId: req.adminUser.id,
          targetUserId: device.user_id,
          metadata: {
            deviceId,
            provisioningJobId: Number(ins.insertId),
          },
        });

        res.status(202).json({
          ok: true,
          provisioningJobId: Number(ins.insertId),
        });
      } catch (err) {
        console.error('Admin provisioning retry failed', err);
        res.status(500).json({
          error: 'Unable to retry provisioning.'
        });
      }
    }
  );

  // ------------------------------------------------------------
  // Server CRUD / operations.
  // These endpoints never provide SSH or arbitrary shell access.
  // ------------------------------------------------------------

  const adminServerCreateSchema = z.object({
    code: z.string().min(2).max(32),
    name: z.string().min(2).max(128),
    country: z.string().max(3).optional().nullable(),
    city: z.string().max(64).optional().nullable(),
    region: z.string().max(64).optional().nullable(),
    provider: z.string().max(64).optional().nullable(),
    publicHostname: z.string().max(254).optional().nullable(),
    wireguardPort: z.coerce.number().int().min(1).max(65535).default(51820),
    environment: z.enum(['production','test','staging']).default('production'),
    peerCapacityAdmin: z.coerce.number().int().min(0).max(100000).optional().nullable(),
    provisioningEnabled: z.boolean().default(true),
  });

  const adminServerUpdateSchema = adminServerCreateSchema.partial().omit({
    code: true,
  });

  app.post('/api/admin/servers', requireAdmin, async (req, res) => {
    try {
      const parsed = adminServerCreateSchema.safeParse(req.body || {});

      if (!parsed.success) {
        return res.status(400).json({
          error: 'Invalid server data.',
          details: parsed.error.issues,
        });
      }

      const existing = await repos.vpnNodes.findByCode(parsed.data.code);

      if (existing) {
        return res.status(409).json({
          error: 'A server with this code already exists.'
        });
      }

      const node = await repos.vpnNodes.create({
        ...parsed.data,
        status: 'active',
      });

      await repos.audit.record('VPN_NODE_CREATED', {
        actorUserId: req.adminUser.id,
        metadata: {
          nodeId: node.id,
          nodeCode: node.code,
        },
      });

      res.status(201).json(node);
    } catch (err) {
      console.error('Admin server create failed', err);
      res.status(500).json({ error: 'Unable to create server.' });
    }
  });

  app.patch('/api/admin/servers/:id', requireAdmin, async (req, res) => {
    try {
      const id = Number(req.params.id);

      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid server id.' });
      }

      const parsed = adminServerUpdateSchema.safeParse(req.body || {});

      if (!parsed.success) {
        return res.status(400).json({
          error: 'Invalid server data.',
          details: parsed.error.issues,
        });
      }

      const existing = await repos.vpnNodes.findById(id);

      if (!existing) {
        return res.status(404).json({ error: 'Server not found.' });
      }

      const node = await repos.vpnNodes.update(id, parsed.data);

      await repos.audit.record('VPN_NODE_UPDATED', {
        actorUserId: req.adminUser.id,
        metadata: {
          nodeId: id,
          fields: Object.keys(parsed.data),
        },
      });

      res.json(node);
    } catch (err) {
      console.error('Admin server update failed', err);
      res.status(500).json({ error: 'Unable to update server.' });
    }
  });

  app.post(
    '/api/admin/servers/:id/maintenance',
    requireAdmin,
    async (req, res) => {
      try {
        const id = Number(req.params.id);
        const enabled = Boolean(req.body?.enabled);
        const note = String(req.body?.note || '').slice(0, 500) || null;

        const node = await repos.vpnNodes.findById(id);

        if (!node) {
          return res.status(404).json({ error: 'Server not found.' });
        }

        const updated = await repos.vpnNodes.setStatus(
          id,
          enabled ? 'maintenance' : 'active',
          note
        );

        if (enabled) {
          await repos.vpnNodes.setProvisioningEnabled(id, false);
        }

        await repos.audit.record(
          enabled
            ? 'VPN_NODE_MAINTENANCE_ENABLED'
            : 'VPN_NODE_MAINTENANCE_DISABLED',
          {
            actorUserId: req.adminUser.id,
            metadata: {
              nodeId: id,
              nodeCode: node.code,
            },
          }
        );

        res.json(updated);
      } catch (err) {
        res.status(500).json({
          error: 'Unable to change maintenance mode.'
        });
      }
    }
  );

  app.post(
    '/api/admin/servers/:id/provisioning',
    requireAdmin,
    async (req, res) => {
      try {
        const id = Number(req.params.id);
        const enabled = Boolean(req.body?.enabled);

        const node = await repos.vpnNodes.findById(id);

        if (!node) {
          return res.status(404).json({ error: 'Server not found.' });
        }

        if (node.status === 'maintenance' && enabled) {
          return res.status(409).json({
            error: 'Disable maintenance mode before enabling provisioning.'
          });
        }

        const updated =
          await repos.vpnNodes.setProvisioningEnabled(id, enabled);

        await repos.audit.record(
          enabled
            ? 'VPN_NODE_PROVISIONING_ENABLED'
            : 'VPN_NODE_PROVISIONING_DISABLED',
          {
            actorUserId: req.adminUser.id,
            metadata: {
              nodeId: id,
              nodeCode: node.code,
            },
          }
        );

        res.json(updated);
      } catch (err) {
        res.status(500).json({
          error: 'Unable to change provisioning state.'
        });
      }
    }
  );

  // ------------------------------------------------------------
  // Provisioning queue administration.
  // ------------------------------------------------------------

  app.post(
    '/api/admin/provisioning/:id/retry',
    requireAdmin,
    async (req, res) => {
      try {
        const id = Number(req.params.id);

        const [[job]] = await pool.execute(
          `SELECT *
             FROM provisioning_jobs
            WHERE id = ?
            LIMIT 1`,
          [id]
        );

        if (!job) {
          return res.status(404).json({ error: 'Job not found.' });
        }

        if (job.status !== 'failed') {
          return res.status(409).json({
            error: 'Only failed jobs can be retried.'
          });
        }

        if (
          ['provision_subscription','create_peer'].includes(job.job_type) &&
          !job.device_id
        ) {
          return res.status(409).json({
            error: 'Legacy device-less peer jobs cannot be retried.'
          });
        }

        await pool.execute(
          `UPDATE provisioning_jobs
              SET status = 'pending',
                  attempt_count = 0,
                  started_at = NULL,
                  completed_at = NULL,
                  last_error_code = NULL,
                  last_error_message = NULL,
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE id = ?
              AND status = 'failed'`,
          [id]
        );

        await repos.audit.record('PROVISIONING_JOB_RETRIED', {
          actorUserId: req.adminUser.id,
          metadata: { provisioningJobId: id },
        });

        res.json({ ok: true, id, status: 'pending' });
      } catch (err) {
        console.error('Provisioning retry failed', err);
        res.status(500).json({ error: 'Unable to retry job.' });
      }
    }
  );

  app.post(
    '/api/admin/provisioning/:id/cancel',
    requireAdmin,
    async (req, res) => {
      try {
        const id = Number(req.params.id);

        const [result] = await pool.execute(
          `UPDATE provisioning_jobs
              SET status = 'cancelled',
                  completed_at = CURRENT_TIMESTAMP(6),
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE id = ?
              AND status IN ('pending','failed')`,
          [id]
        );

        if (!result.affectedRows) {
          return res.status(409).json({
            error: 'Only pending or failed jobs can be cancelled.'
          });
        }

        await repos.audit.record('PROVISIONING_JOB_CANCELLED', {
          actorUserId: req.adminUser.id,
          metadata: { provisioningJobId: id },
        });

        res.json({ ok: true, id, status: 'cancelled' });
      } catch (err) {
        res.status(500).json({ error: 'Unable to cancel job.' });
      }
    }
  );

  app.post(
    '/api/admin/provisioning/archive-legacy',
    requireAdmin,
    requireSuperAdmin,
    async (req, res) => {
      try {
        const [result] = await pool.execute(
          `UPDATE provisioning_jobs
              SET status = 'cancelled',
                  last_error_code = 'LEGACY_DEVICELESS',
                  last_error_message =
                    'Archived legacy device-less provisioning job.',
                  completed_at = CURRENT_TIMESTAMP(6),
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE device_id IS NULL
              AND job_type IN ('provision_subscription','create_peer')
              AND status IN ('pending','failed')`
        );

        const count = Number(result.affectedRows || 0);

        await repos.audit.record('LEGACY_PROVISIONING_JOBS_ARCHIVED', {
          actorUserId: req.adminUser.id,
          metadata: { count },
        });

        res.json({
          ok: true,
          archived: count,
        });
      } catch (err) {
        console.error('Legacy provisioning archive failed', err);
        res.status(500).json({
          error: 'Unable to archive legacy jobs.'
        });
      }
    }
  );

  app.post('/api/admin/provisioning/cleanup-terminal', requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
      const ageDays = Math.max(7, Math.min(3650, Number(req.body?.ageDays) || 30));
      if (String(req.body?.confirmation || '') !== 'CLEAN TERMINAL JOBS') {
        return res.status(400).json({ error: 'Typed confirmation is required.' });
      }
      const conn = await pool.getConnection();
      let count = 0;
      try {
        await conn.beginTransaction();
        const [rows] = await conn.execute(
          `SELECT id FROM provisioning_jobs
            WHERE status IN ('completed','failed','cancelled')
              AND updated_at < DATE_SUB(UTC_TIMESTAMP(6), INTERVAL ? DAY)
            FOR UPDATE`,
          [ageDays]
        );
        const ids = rows.map((row) => Number(row.id)).filter(Number.isFinite);
        if (ids.length) {
          const placeholders = ids.map(() => '?').join(',');
          await conn.execute(`DELETE FROM provisioning_job_results WHERE job_id IN (${placeholders})`, ids);
          const [result] = await conn.execute(
            `DELETE FROM provisioning_jobs
              WHERE id IN (${placeholders})
                AND status IN ('completed','failed','cancelled')`,
            ids
          );
          count = Number(result.affectedRows || 0);
        }
        await conn.commit();
      } catch (err) {
        await conn.rollback();
        throw err;
      } finally {
        conn.release();
      }
      await repos.audit.record('TERMINAL_PROVISIONING_JOBS_CLEANED', {
        actorUserId: req.adminUser.id,
        metadata: { count, ageDays, statuses: ['completed','failed','cancelled'] },
      });
      res.json({ ok: true, deleted: count, ageDays });
    } catch (err) {
      console.error('Terminal provisioning cleanup failed', { code: err?.code || undefined });
      res.status(500).json({ error: 'Unable to clean terminal jobs.' });
    }
  });

  // Admin plans list — includes inactive/trial rows for the full admin view.
  app.get('/api/admin/plans', requireAdmin, async (_req, res) => {
    try {
      const rows = await repos.plans.listAll();
      res.set('Cache-Control', 'no-store');
      res.json(rows);
    } catch (err) {
      console.error('Admin plans list failed', { name: err.name, code: err.code || undefined, message: err.message || String(err) });
      res.status(500).json({ error: 'Plans list failed.' });
    }
  });

  // ── Plan CRUD (admin) ──
  app.post('/api/admin/plans', requireAdmin, async (req, res) => {
    try {
      const parsed = planCreateSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid plan data.', details: parsed.error.issues });
      const existing = await repos.plans.findByCode(parsed.data.code);
      if (existing) return res.status(409).json({ error: 'Plan code already exists.' });
      const plan = await repos.plans.create(parsed.data);
      await repos.audit.record('PLAN_CREATED', { actorUserId: req.adminUser.id, metadata: { planId: plan.id, code: plan.code } });
      res.status(201).json({ plan });
    } catch (err) {
      console.error('Plan create failed', err.message);
      res.status(500).json({ error: 'Plan creation failed.' });
    }
  });

  app.patch('/api/admin/plans/:id', requireAdmin, async (req, res) => {
    try {
      const planId = Number(req.params.id);
      if (!Number.isFinite(planId)) return res.status(400).json({ error: 'Invalid plan id.' });
      const existing = await repos.plans.findById(planId);
      if (!existing) return res.status(404).json({ error: 'Plan not found.' });
      if (existing.archived_at) return res.status(400).json({ error: 'Cannot edit an archived plan.' });
      const parsed = planUpdateSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid plan data.', details: parsed.error.issues });
      const plan = await repos.plans.update(planId, parsed.data);
      await repos.audit.record('PLAN_UPDATED', { actorUserId: req.adminUser.id, metadata: { planId, code: existing.code, fields: Object.keys(parsed.data) } });
      res.json({ plan });
    } catch (err) {
      console.error('Plan update failed', err.message);
      res.status(500).json({ error: 'Plan update failed.' });
    }
  });

  app.post('/api/admin/plans/:id/activate', requireAdmin, async (req, res) => {
    try {
      const planId = Number(req.params.id);
      const plan = await repos.plans.findById(planId);
      if (!plan) return res.status(404).json({ error: 'Plan not found.' });
      if (plan.archived_at) return res.status(400).json({ error: 'Cannot activate an archived plan. Unarchive first.' });
      const updated = await repos.plans.setActive(planId, true);
      await repos.audit.record('PLAN_ACTIVATED', { actorUserId: req.adminUser.id, metadata: { planId, code: plan.code } });
      res.json({ plan: updated });
    } catch (err) {
      res.status(500).json({ error: 'Plan activation failed.' });
    }
  });

  app.post('/api/admin/plans/:id/deactivate', requireAdmin, async (req, res) => {
    try {
      const planId = Number(req.params.id);
      const plan = await repos.plans.findById(planId);
      if (!plan) return res.status(404).json({ error: 'Plan not found.' });
      const updated = await repos.plans.setActive(planId, false);
      await repos.audit.record('PLAN_DEACTIVATED', { actorUserId: req.adminUser.id, metadata: { planId, code: plan.code } });
      res.json({ plan: updated });
    } catch (err) {
      res.status(500).json({ error: 'Plan deactivation failed.' });
    }
  });

  app.post('/api/admin/plans/:id/archive', requireAdmin, async (req, res) => {
    try {
      const planId = Number(req.params.id);
      const plan = await repos.plans.findById(planId);
      if (!plan) return res.status(404).json({ error: 'Plan not found.' });
      if (plan.archived_at) return res.status(400).json({ error: 'Plan is already archived.' });
      const hasOrders = await repos.plans.hasOrders(planId);
      if (hasOrders) {
        // Archive but don't delete — orders still reference plan_id
        const updated = await repos.plans.archive(planId);
        await repos.audit.record('PLAN_ARCHIVED', { actorUserId: req.adminUser.id, metadata: { planId, code: plan.code, hadOrders: true } });
        return res.json({ plan: updated });
      }
      const updated = await repos.plans.archive(planId);
      await repos.audit.record('PLAN_ARCHIVED', { actorUserId: req.adminUser.id, metadata: { planId, code: plan.code } });
      res.json({ plan: updated });
    } catch (err) {
      res.status(500).json({ error: 'Plan archive failed.' });
    }
  });

  // ── Payment Methods (admin) ──
  app.get('/api/admin/payment-methods', requireAdmin, async (_req, res) => {
    try {
      const rows = await repos.paymentMethods.listAll();
      res.set('Cache-Control', 'no-store');
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: 'Payment methods list failed.' });
    }
  });

  app.patch('/api/admin/payment-methods/:code', requireAdmin, async (req, res) => {
    try {
      const code = String(req.params.code).toLowerCase().slice(0, 32);
      const existing = await repos.paymentMethods.findByCode(code);
      if (!existing) return res.status(404).json({ error: 'Payment method not found.' });
      const parsed = paymentMethodUpdateSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid payment method data.', details: parsed.error.issues });
      const updated = await repos.paymentMethods.update(code, { ...parsed.data, updatedBy: req.adminUser.id });
      const auditEvent = parsed.data.enabled === true ? 'PAYMENT_METHOD_ENABLED'
        : parsed.data.enabled === false ? 'PAYMENT_METHOD_DISABLED'
        : 'PAYMENT_INSTRUCTIONS_UPDATED';
      await repos.audit.record(auditEvent, { actorUserId: req.adminUser.id, metadata: { code } });
      res.json({ paymentMethod: updated });
    } catch (err) {
      res.status(500).json({ error: 'Payment method update failed.' });
    }
  });

  app.post('/api/admin/payment-methods/:code/qr', requireAdmin, imageUpload.single('qr'), async (req, res) => {
    let newPath = null;
    try {
      const code = String(req.params.code).toLowerCase().slice(0, 32);
      const existing = await repos.paymentMethods.findByCode(code);
      if (!existing) return res.status(404).json({ error: 'Payment method not found.' });
      if (!req.file) return res.status(400).json({ error: 'No QR image uploaded. Use field name "qr".' });
      if (!IMAGE_ALLOWED_MIME.has(req.file.mimetype)) {
        return res.status(400).json({ error: 'Invalid file type. Allowed: PNG, JPEG, WEBP.' });
      }
      // 1. Upload new QR to GCS first (never delete old before new succeeds)
      const uploadResult = await uploadQrToGcs(code, req.file.buffer, req.file.mimetype);
      newPath = uploadResult.path;
      // 2. Update DB to new path
      const updated = await repos.paymentMethods.setQr(code, uploadResult.path, req.file.mimetype, req.file.size, req.adminUser.id);
      // 3. Delete old QR from GCS only after DB commit succeeded
      if (existing.qr_storage_path && existing.qr_storage_path !== newPath) {
        const delResult = await deleteGcsObject(existing.qr_storage_path);
        if (!delResult.deleted) {
          await recordCleanupRetry(existing.qr_storage_path, 'qr_replacement', { paymentId: null, orderId: null });
        }
      }
      await repos.audit.record('PAYMENT_QR_UPDATED', { actorUserId: req.adminUser.id, metadata: { code, bucket: GCS_BUCKET } });
      res.json({ paymentMethod: updated });
    } catch (err) {
      // If new upload succeeded but DB failed, attempt to clean up the orphaned new object
      if (newPath) {
        await deleteGcsObject(newPath).catch(() => {});
      }
      console.error('QR upload failed:', err.message);
      res.status(500).json({ error: 'QR upload failed: ' + String(err.message || err).slice(0, 200) });
    }
  });

  app.delete('/api/admin/payment-methods/:code/qr', requireAdmin, async (req, res) => {
    try {
      const code = String(req.params.code).toLowerCase().slice(0, 32);
      const existing = await repos.paymentMethods.findByCode(code);
      if (!existing) return res.status(404).json({ error: 'Payment method not found.' });
      if (existing.qr_storage_path) {
        await deleteGcsObject(existing.qr_storage_path);
      }
      const updated = await repos.paymentMethods.removeQr(code, req.adminUser.id);
      await repos.audit.record('PAYMENT_QR_REMOVED', { actorUserId: req.adminUser.id, metadata: { code } });
      res.json({ paymentMethod: updated });
    } catch (err) {
      res.status(500).json({ error: 'QR removal failed.' });
    }
  });

  // Admin QR preview — short-lived signed URL (do not expose storage path)
  app.get('/api/admin/payment-methods/:code/qr', requireAdmin, async (req, res) => {
    try {
      const code = String(req.params.code).toLowerCase().slice(0, 32);
      const existing = await repos.paymentMethods.findByCode(code);
      if (!existing) return res.status(404).json({ error: 'Payment method not found.' });
      if (!existing.qr_storage_path) return res.status(404).json({ error: 'No QR uploaded for this method.' });
      const signedUrl = await getSignedUrl(existing.qr_storage_path, { expiresMs: 10 * 60 * 1000 });
      res.json({ signedUrl, contentType: existing.qr_mime_type, sizeBytes: existing.qr_size_bytes });
    } catch (err) {
      console.error('Admin QR preview failed:', err.message);
      res.status(500).json({ error: 'Failed to generate QR preview URL.' });
    }
  });

  // ── Business Settings (admin) ──
  app.get('/api/admin/business-settings', requireAdmin, async (_req, res) => {
    try {
      const settings = await repos.businessSettings.getAll();
      res.set('Cache-Control', 'no-store');
      res.json(settings);
    } catch (err) {
      res.status(500).json({ error: 'Business settings fetch failed.' });
    }
  });

  app.patch('/api/admin/business-settings', requireAdmin, async (req, res) => {
    try {
      const parsed = businessSettingsSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: 'Invalid settings data.', details: parsed.error.issues });
      const settings = await repos.businessSettings.setMany(parsed.data, req.adminUser.id);
      await repos.audit.record('BUSINESS_SETTINGS_UPDATED', { actorUserId: req.adminUser.id, metadata: { fields: Object.keys(parsed.data) } });
      res.json(settings);
    } catch (err) {
      res.status(500).json({ error: 'Business settings update failed.' });
    }
  });

  app.get('/api/admin/orders', requireAdmin, async (req, res) => {
    try {
      const status = req.query.status ? String(req.query.status) : null;
      const search = req.query.search ? String(req.query.search) : null;
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const offset = req.query.offset ? Number(req.query.offset) : 0;

      const allOrders = await repos.orders.listAll({ status, search, limit, offset });
      res.json(allOrders);
    } catch (err) {
      console.error('Admin orders list failed', { name: err.name, code: err.code || undefined, message: err.message || String(err) });
      res.status(500).json({ error: 'Admin orders list failed.' });
    }
  });

  app.get('/api/admin/orders/:id', requireAdmin, async (req, res) => {
    try {
      const order = await repos.orders.findById(req.params.id);
      if (!order) return res.status(404).json({ error: 'Order not found.' });
      const payment = await repos.payments.findByOrderId(order.id);
      const [history] = await pool.execute(
        `SELECT * FROM order_status_history WHERE order_id = ? ORDER BY id ASC`,
        [order.id]
      );
      res.json({ order, payment, history });
    } catch (err) {
      console.error('Admin order detail failed', { name: err.name, code: err.code || undefined, message: err.message || String(err) });
      res.status(500).json({ error: 'Admin order detail failed.' });
    }
  });

  // --- Admin receipt viewing (short-lived signed URL, generated on demand) ---
  app.get('/api/admin/orders/:id/receipt', requireAdmin, async (req, res) => {
    try {
      const order = await repos.orders.findById(req.params.id);
      if (!order) return res.status(404).json({ error: 'Order not found.' });
      const payment = await repos.payments.findByOrderId(order.id);
      if (!payment || !payment.receipt_storage_path) {
        return res.status(404).json({ error: 'Receipt not found or already deleted.' });
      }
      const signedUrl = await getSignedUrl(payment.receipt_storage_path, { expiresMs: 10 * 60 * 1000 });
      await repos.audit.record('PAYMENT_RECEIPT_VIEWED', {
        actorUserId: req.adminUser.id,
        targetUserId: order.user_id,
        metadata: { orderId: order.id, paymentId: payment.id },
      });
      res.json({ signedUrl, contentType: payment.receipt_content_type, sizeBytes: payment.receipt_size_bytes });
    } catch (err) {
      console.error('Admin receipt view failed:', err.message);
      res.status(500).json({ error: 'Failed to generate receipt URL.' });
    }
  });

  // ================================================================
  // Node Agent API — authenticated per-node endpoints (Phase 2A)
  //
  // Nodes connect OUTBOUND. Master never initiates connections to
  // wg-easy or a node's control port.
  // ================================================================
  const hbSchema = z.object({
    nodeCode: z.string().max(64).optional().nullable(),
    environment: z.string().max(16).optional().nullable(),
    agentVersion: z.string().max(32).optional().nullable(),
    wgEasyVersion: z.string().max(32).optional().nullable(),
    cpuPercent: z.number().int().min(0).max(100).optional().nullable(),
    ramPercent: z.number().int().min(0).max(100).optional().nullable(),
    diskPercent: z.number().int().min(0).max(100).optional().nullable(),
    hostname: z.string().max(255).optional().nullable(),
    uptimeSec: z.number().int().min(0).optional().nullable(),
    wireguardHealthy: z.boolean().optional().nullable(),
    // Phase 14: customer-traffic readiness (real probes, reported only).
    dnsReachable: z.boolean().optional().nullable(),
    egressReachable: z.boolean().optional().nullable(),
    internetReachable: z.boolean().optional().nullable(),
    peerCountCurrent: z.number().int().min(0).optional().nullable(),
    peerEnabledCount: z.number().int().min(0).optional().nullable(),
    peerConnectedCount: z.number().int().min(0).optional().nullable(),
    trafficRxBytes: z.number().int().min(0).optional().nullable(),
    trafficTxBytes: z.number().int().min(0).optional().nullable(),
    perPeerUsage: z.array(z.object({
      publicKey: z.string().max(128),
      rxBytes: z.number().int().min(0),
      txBytes: z.number().int().min(0),
    })).max(5000).optional().nullable(),
    dryRun: z.boolean().optional().nullable(),
    executionMode: z.enum(['safe','live']).optional().nullable(),
    peerInventory: z.array(
      z.object({
        id: z.string().nullable().optional(),
        name: z.string().nullable().optional(),
        publicKey: z.string().nullable().optional(),
        enabled: z.boolean().nullable().optional(),
        ipv4Address: z.string().nullable().optional(),
        ipv6Address: z.string().nullable().optional(),
        latestHandshakeSeconds: z.number().nullable().optional(),
        rxBytes: z.number().nullable().optional(),
        txBytes: z.number().nullable().optional(),
      })
    ).max(5000).nullable().optional(),

  });
  const claimSchema = z.object({
    leaseSec: z.number().int().min(20).max(3600).optional().default(90),
    jobTypes: z.array(z.string()).max(16).optional().nullable(),
    maxConcurrent: z.number().int().min(1).max(32).optional().default(1),
  });
  const completeSchema = z.object({
    resultStatus: z.enum(['succeeded','dry-run']).optional().default('succeeded'),
    safeSummary: z.string().max(512).min(1),
    resultJson: z.record(z.any()).optional().nullable(),
  });
  const failSchema = z.object({
    errorCode: z.string().max(64).optional().default('EXECUTION_ERROR'),
    errorMessage: z.string().max(2000).optional().nullable(),
    safeSummary: z.string().max(512).min(1),
    resultJson: z.record(z.any()).optional().nullable(),
  });

  app.post('/api/node/heartbeat', nodeLimiter, requireNode, async (req, res) => {
    try {
      const parsed = hbSchema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid heartbeat payload.' });
      // Resolve the node's ACTUAL reported execution mode once so both
      // shared DB state and this Cloud Run instance's runtime cache agree.
      // Missing mode remains conservatively SAFE.
      const reportedExecutionMode =
        parsed.data.executionMode ||
        (parsed.data.dryRun === false ? 'live' : 'safe');

      // If node identified by code AND the authenticated node row's code
      // differs because we haven't named it yet, accept the heartbeat update.
      const updated = await repos.vpnNodes.updateHeartbeat(req.node.id, {
        ...parsed.data,
        executionMode: reportedExecutionMode,
      });

      nodeRuntimeState.set(Number(req.node.id), {
        dryRun:
          typeof parsed.data.dryRun === 'boolean'
            ? parsed.data.dryRun
            : reportedExecutionMode === 'safe',
        executionMode: reportedExecutionMode,
        wireguardHealthy: parsed.data.wireguardHealthy ?? null,
        // Phase 14: customer-traffic readiness (reported only, not a hard
        // eligibility gate yet — probe is not deployed/verified in prod).
        dnsReachable: parsed.data.dnsReachable ?? null,
        egressReachable: parsed.data.egressReachable ?? null,
        internetReachable: parsed.data.internetReachable ?? null,
        peerCountCurrent: parsed.data.peerCountCurrent ?? null,
        peerEnabledCount: parsed.data.peerEnabledCount ?? null,
        peerConnectedCount: parsed.data.peerConnectedCount ?? null,
        nodeCode:
          updated?.code ||
          req.node.code ||
          parsed.data.nodeCode ||
          null,
        peerInventory:
          Array.isArray(parsed.data.peerInventory)
            ? parsed.data.peerInventory
            : [],
        observedAt: new Date().toISOString(),
      });

      // Apply per-peer usage deltas before acknowledging the heartbeat.
      //
      // Individual peer failures remain non-fatal so one malformed/stale peer
      // cannot stop the node heartbeat, but successful usage accounting is no
      // longer left running after the HTTP response has already completed.
      if (Array.isArray(parsed.data.perPeerUsage) && parsed.data.perPeerUsage.length) {
        for (const entry of parsed.data.perPeerUsage.slice(0, 5000)) {
          try {
            if (!entry || !entry.publicKey) continue;

            const peer =
              await repos.vpnWgPeers.findByPublicKeyAndNode(
                entry.publicKey,
                req.node.id
              );

            if (!peer) continue;

            await repos.vpnWgPeers.recordMetricsWithDelta(
              req.node.id,
              peer.wg_peer_id,
              {
                rxBytes: entry.rxBytes,
                txBytes: entry.txBytes,
              }
            );
          } catch (usageErr) {
            console.warn('[usage] peer accounting skipped', {
              nodeId: req.node.id,
              message:
                usageErr && usageErr.message
                  ? usageErr.message
                  : String(usageErr),
            });
          }
        }
      }
      // Optional: let master steer lease duration per node
      const currentNodeCode = updated?.code || req.node.code;
      const executionSettingKey =
        `vpn_node_execution_mode_${String(currentNodeCode || '').toLowerCase()}`;

      const desiredExecutionMode =
        String(await repos.businessSettings.get(executionSettingKey) || 'safe') === 'live'
          ? 'live'
          : 'safe';

      res.set('Cache-Control', 'no-store');
      res.json({
        ok: true,
        node: { id: req.node.id, code: currentNodeCode },
        leaseSec: 90,
        desiredExecutionMode,
        executionMode: desiredExecutionMode,
      });
    } catch (err) {
      console.error('Node heartbeat failed', { node: req.node, name: err.name, code: err.code || undefined });
      res.status(500).json({ error: 'Heartbeat rejected.' });
    }
  });

  app.post('/api/node/jobs/claim', nodeLimiter, requireNode, async (req, res) => {
    try {
      const parsed = claimSchema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid claim payload.' });
      const job = await repos.provisioningJobs.claimPending({
        nodeId: req.node.id,
        leaseSec: parsed.data.leaseSec,
        jobTypes: parsed.data.jobTypes || null,
      });
      if (job) {
        await repos.provisioningJobs.appendResult(job.id, req.node.id, {
          resultStatus: 'claimed',
          safeSummary: `claimed by node ${req.node.code || req.node.id} attempt=${job.attempt_count}`,
          resultJson: { leaseSec: parsed.data.leaseSec, nodeCode: req.node.code || null },
        }).catch(() => {});
      }
      res.set('Cache-Control', 'no-store');
      res.json({ job: job || null, claimedAt: new Date().toISOString() });
    } catch (err) {
      console.error('Job claim failed', { node: req.node, name: err.name, code: err.code || undefined });
      res.status(500).json({ error: 'Claim failed.' });
    }
  });

  app.post('/api/node/jobs/:id/complete', nodeLimiter, requireNode, async (req, res) => {
    try {
      const jobId = Number(req.params.id);
      if (!Number.isFinite(jobId) || jobId <= 0) return res.status(400).json({ error: 'Invalid job id.' });
      const parsed = completeSchema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid complete payload.' });

      // Determine the real job type from Master state. Never trust a
      // job type supplied by the node when deciding whether credentials
      // may temporarily cross the completion boundary.
      const completingJob = await repos.provisioningJobs.findById(jobId);

      if (!completingJob) {
        return res.status(404).json({ error: 'Job not found.' });
      }

      const nodeOwnsJob =
        Number(completingJob.node_id) === Number(req.node.id) &&
        String(completingJob.lease_owner || '') === String(req.node.id);

      if (!nodeOwnsJob) {
        return res.status(409).json({ error: 'Job is not owned by this node.' });
      }

      const transientConfigJob =
        completingJob.job_type === 'fetch_config';

      const transientQrJob =
        completingJob.job_type === 'fetch_qrcode';

      let resultJson = parsed.data.resultJson || null;
      let scrubbed = false;

      if (resultJson && typeof resultJson === 'object') {
        if (transientConfigJob) {
          // Narrow allow-list: config delivery may contain only the
          // WireGuard config and non-secret integrity metadata.
          resultJson = {
            config:
              typeof resultJson.config === 'string'
                ? resultJson.config
                : null,
            configSha256:
              typeof resultJson.configSha256 === 'string'
                ? resultJson.configSha256
                : null,
            configBytes:
              Number.isFinite(Number(resultJson.configBytes))
                ? Number(resultJson.configBytes)
                : null,
            dryRun: Boolean(resultJson.dryRun),
          };
        } else if (transientQrJob) {
          // QR SVG contains the same credential material, so it receives
          // the same narrow transient treatment.
          resultJson = {
            qr:
              typeof resultJson.qr === 'string'
                ? resultJson.qr
                : null,
            qrSha256:
              typeof resultJson.qrSha256 === 'string'
                ? resultJson.qrSha256
                : null,
            qrBytes:
              Number.isFinite(Number(resultJson.qrBytes))
                ? Number(resultJson.qrBytes)
                : null,
            dryRun: Boolean(resultJson.dryRun),
          };
        } else {
          // Ordinary provisioning results must never persist VPN
          // credentials or private-key material.
          const bodyStr = JSON.stringify(resultJson);
          const hasSensitiveFields =
            Object.prototype.hasOwnProperty.call(resultJson, 'config') ||
            Object.prototype.hasOwnProperty.call(resultJson, 'privateKey') ||
            Object.prototype.hasOwnProperty.call(resultJson, 'private_key') ||
            Object.prototype.hasOwnProperty.call(resultJson, 'qr') ||
            Object.prototype.hasOwnProperty.call(resultJson, 'qrSvg');

          const hasPrivateKeyMaterial =
            /PrivateKey\s*=/i.test(bodyStr) ||
            /-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY/i.test(bodyStr);

          if (hasSensitiveFields || hasPrivateKeyMaterial) {
            resultJson = { ...resultJson };
            delete resultJson.config;
            delete resultJson.privateKey;
            delete resultJson.private_key;
            delete resultJson.qr;
            delete resultJson.qrSvg;
            scrubbed = true;
            resultJson.__sensitive_scrubbed = true;
          }
        }

        // Existing peer-provisioning jobs can still map their public peer
        // metadata into vpn_wg_peers.
        const peer = resultJson.peer || null;
        if (peer && peer.id) {
          const job = completingJob;
          if (job && job.device_id && (parsed.data.resultStatus !== 'dry-run')) {
            const mappedPeer = await repos.vpnWgPeers.upsert({
              nodeId: job.node_id || req.node.id,
              deviceId: job.device_id,
              subscriptionId: job.subscription_id,
              userId: job.user_id,
              wgPeerId: peer.id,
              peerName: peer.name || `STEA-job-${jobId}`,
              publicKey: peer.publicKey || null,
              ipv4: peer.ipv4Address || null,
              ipv6: peer.ipv6Address || null,
              status: peer.enabled === false ? 'disabled' : 'active',
            }).catch((upsertErr) => {
              console.error('wg peer upsert failed on complete', {
                jobId,
                node: req.node.id,
                err: upsertErr.message,
              });
              return null;
            });

            // A device only becomes ACTIVE after a real wg-easy peer
            // has been successfully mapped back to it.
            if (mappedPeer) {
              await repos.devices.setStatus(job.device_id, 'active');
            }
          }
        }
      }

      const finalSummary = scrubbed
        ? parsed.data.safeSummary + ' [sensitive scrubbed]'
        : parsed.data.safeSummary;
      const wgPeerSnapshot = resultJson?.peer?.id || null;
      const final = await repos.provisioningJobs.complete(jobId, req.node.id, {
        safeSummary: finalSummary,
        resultJson,
        wgPeerSnapshot,
      });

      // Synchronize peer/device lifecycle after successful node operations.
      try {
        const completedJob = await repos.provisioningJobs.findById(jobId);

        if (
          completedJob &&
          completedJob.device_id &&
          ['disable_peer','enable_peer','revoke_peer'].includes(completedJob.job_type)
        ) {
          const [peerRows] = await pool.execute(
            `SELECT id
               FROM vpn_wg_peers
              WHERE device_id = ?
                AND node_id = ?
                AND wg_peer_id = ?
              ORDER BY id DESC
              LIMIT 1`,
            [
              completedJob.device_id,
              completedJob.node_id || req.node.id,
              completedJob.wg_peer_id_snapshot,
            ]
          );

          let mapped = peerRows[0];
          if (!mapped && !completedJob.wg_peer_id_snapshot) {
            const [legacyPeerRows] = await pool.execute(
              `SELECT id
                 FROM vpn_wg_peers
                WHERE device_id = ?
                  AND node_id = ?
                ORDER BY id DESC
                LIMIT 1`,
              [
                completedJob.device_id,
                completedJob.node_id || req.node.id,
              ]
            );
            mapped = legacyPeerRows[0];
          }

          if (mapped) {
            if (completedJob.job_type === 'disable_peer') {
              await repos.vpnWgPeers.setStatus(mapped.id, 'disabled');
            } else if (completedJob.job_type === 'enable_peer') {
              await repos.vpnWgPeers.setStatus(mapped.id, 'active');
              await repos.devices.setStatus(completedJob.device_id, 'active');
            } else if (completedJob.job_type === 'revoke_peer') {
              await repos.vpnWgPeers.setStatus(mapped.id, 'revoked');
              await repos.devices.setStatus(completedJob.device_id, 'revoked');
            }
          }
        }
      } catch (syncErr) {
        console.error('Peer lifecycle sync failed', {
          jobId,
          code: syncErr.code || undefined,
        });
      }
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, job: final ? { id: final.id, status: final.status } : null });
    } catch (err) {
      console.error('Job complete failed', { node: req.node, name: err.name, code: err.code || undefined });
      res.status(500).json({ error: 'Complete failed.' });
    }
  });

  app.post('/api/node/jobs/:id/fail', nodeLimiter, requireNode, async (req, res) => {
    try {
      const jobId = Number(req.params.id);
      if (!Number.isFinite(jobId) || jobId <= 0) return res.status(400).json({ error: 'Invalid job id.' });
      const parsed = failSchema.safeParse(req.body || {});
      if (!parsed.success) return res.status(400).json({ error: 'Invalid fail payload.' });
      const final = await repos.provisioningJobs.fail(jobId, req.node.id, {
        errorCode: parsed.data.errorCode,
        errorMessage: parsed.data.errorMessage,
        safeSummary: parsed.data.safeSummary,
        resultJson: parsed.data.resultJson || null,
      });
      res.set('Cache-Control', 'no-store');
      res.json({ ok: true, job: final ? { id: final.id, status: final.status, retryable: final.status === 'pending' } : null });
    } catch (err) {
      console.error('Job fail failed', { node: req.node, name: err.name, code: err.code || undefined });
      res.status(500).json({ error: 'Fail failed.' });
    }
  });

  app.post('/api/admin/orders/:id/approve', requireAdmin, async (req, res) => {
    const orderId = req.params.id;
    const adminNote = req.body?.adminNote || 'Approved by admin';

    const conn = await pool.getConnection();
    let finalized;
    try {
      await conn.beginTransaction();

      const [[order]] = await conn.execute(`SELECT * FROM orders WHERE id = ? FOR UPDATE`, [orderId]);
      if (!order) {
        await conn.rollback();
        conn.release();
        return res.status(404).json({ error: 'Order not found.' });
      }

      finalized = await finalizeVerifiedOrder(conn, {
        order,
        actorUserId: req.adminUser.id,
        actorRole: req.adminUser.role,
        source: 'admin',
        note: adminNote,
      });

      await conn.commit();
      conn.release();

      // AFTER successful business transaction: delete temporary receipt.
      // Storage outage must NOT corrupt the approval.
      let receiptDeleteResult = { deleted: false, reason: 'no-receipt' };
      if (finalized.paymentRow && finalized.paymentRow.receipt_storage_path) {
        receiptDeleteResult = await deleteTemporaryReceipt(
          { id: finalized.paymentRow.id, order_id: finalized.paymentRow.order_id, receipt_storage_path: finalized.paymentRow.receipt_storage_path },
          'approval'
        );
      }

      const updatedOrder = await repos.orders.findById(order.id);
      const subscription = finalized.subscriptionId ? await repos.subscriptions.findById(finalized.subscriptionId) : finalized.subscription;
      const provisioningJob = finalized.provisioningJob || null;

      await repos.audit.record('PAYMENT_APPROVED', {
        actorUserId: req.adminUser.id,
        targetUserId: order.user_id,
        metadata: { orderId: order.id, paymentId: finalized.paymentRow?.id, receiptDeleted: receiptDeleteResult.deleted },
      });

      res.json({
        ok: true,
        order: updatedOrder,
        subscription,
        provisioningJob,
        idempotent: finalized.idempotent,
        receipt: receiptDeleteResult.deleted
          ? { deleted: true }
          : { deleted: false, cleanupPending: receiptDeleteResult.cleanupPending },
      });
    } catch (err) {
      await conn.rollback();
      conn.release();
      console.error('Order approval failed', err);
      res.status(500).json({ error: 'Order approval failed.' });
    }
  });

  app.post('/api/admin/orders/:id/reject', requireAdmin, async (req, res) => {
    const orderId = req.params.id;
    const adminNote = req.body?.adminNote || 'Rejected by admin';

    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();

      const [[order]] = await conn.execute(`SELECT * FROM orders WHERE id = ? FOR UPDATE`, [orderId]);
      if (!order) {
        await conn.rollback();
        conn.release();
        return res.status(404).json({ error: 'Order not found.' });
      }

      await conn.execute(
        `UPDATE payments SET status = 'rejected', reviewed_at = CURRENT_TIMESTAMP(6), reviewed_by = ?, admin_note = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE order_id = ?`,
        [req.adminUser.id, adminNote, order.id]
      );

      await conn.execute(
        `UPDATE orders SET status = 'rejected', payment_status = 'rejected', admin_note = ?, rejected_at = CURRENT_TIMESTAMP(6), updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
        [adminNote, order.id]
      );

      await conn.execute(
        `INSERT INTO order_status_history (order_id, old_status, new_status, actor_user_id, actor_role, note)
         VALUES (?, ?, 'rejected', ?, ?, ?)`,
        [order.id, order.status, req.adminUser.id, req.adminUser.role, adminNote]
      );

      // Capture payment receipt path before commit so we can delete after.
      const [[paymentRow]] = await conn.execute(
        `SELECT id, order_id, receipt_storage_path FROM payments WHERE order_id = ? LIMIT 1`,
        [order.id]
      );

      await conn.execute(
        `INSERT INTO audit_logs (event_type, actor_user_id, target_user_id, metadata, created_at)
         VALUES ('ORDER_REJECTED', ?, ?, ?, CURRENT_TIMESTAMP(6))`,
        [req.adminUser.id, order.user_id, JSON.stringify({ orderId: order.id, adminNote })]
      );

      await conn.commit();
      conn.release();

      // AFTER successful business transaction: delete temporary receipt.
      let receiptDeleteResult = { deleted: false, reason: 'no-receipt' };
      if (paymentRow && paymentRow.receipt_storage_path) {
        receiptDeleteResult = await deleteTemporaryReceipt(
          { id: paymentRow.id, order_id: paymentRow.order_id, receipt_storage_path: paymentRow.receipt_storage_path },
          'rejection'
        );
      }

      await repos.audit.record('PAYMENT_REJECTED', {
        actorUserId: req.adminUser.id,
        targetUserId: order.user_id,
        metadata: { orderId: order.id, paymentId: paymentRow?.id, receiptDeleted: receiptDeleteResult.deleted },
      });

      const updatedOrder = await repos.orders.findById(order.id);
      res.json({
        ok: true,
        order: updatedOrder,
        receipt: receiptDeleteResult.deleted
          ? { deleted: true }
          : { deleted: false, cleanupPending: receiptDeleteResult.cleanupPending },
      });
    } catch (err) {
      await conn.rollback();
      conn.release();
      console.error('Order rejection failed', err);
      res.status(500).json({ error: 'Order rejection failed.' });
    }
  });

  /* ========================================================================
   * STEA VPN Reseller MVP API Routes
   * ======================================================================== */

  // 1. Customer API: Get assigned VPN subscription details
  app.get('/api/customer/vpn-subscription', requireAuth, async (req, res) => {
    try {
      const activeSub = await repos.subscriptions.findActiveByUserId(req.user.id);
      if (!activeSub) {
        return res.json({
          ok: true,
          hasActiveSubscription: false,
          subscription: null,
          assignedUpstream: null,
        });
      }

      const assignedUpstream = await repos.subscriptions.getAssignedUpstreamForCustomer(
        activeSub.id,
        req.user.id
      );

      return res.json({
        ok: true,
        hasActiveSubscription: true,
        subscription: {
          id: activeSub.id,
          status: activeSub.status,
          planName: activeSub.plan_name,
          planCode: activeSub.plan_code,
          billingPeriod: activeSub.billing_period,
          startsAt: activeSub.starts_at,
          expiresAt: activeSub.expires_at,
          upstreamAssigned: Boolean(assignedUpstream),
        },
        // SECURITY RULE: Exposes ONLY customer-safe fields (id, name, subscription_url, status, expiry_date, assigned_at)
        assignedUpstream: assignedUpstream
          ? {
              id: assignedUpstream.id,
              name: assignedUpstream.name,
              subscriptionUrl: assignedUpstream.subscription_url,
              status: assignedUpstream.status,
              expiryDate: assignedUpstream.expiry_date,
              assignedAt: assignedUpstream.assigned_at,
            }
          : null,
      });
    } catch (err) {
      console.error('Failed to get customer vpn subscription:', err);
      res.status(500).json({ error: 'Failed to retrieve VPN subscription.' });
    }
  });

  // 2. Admin API: Reseller Summary Dashboard
  app.get('/api/admin/reseller/summary', requireAdmin, async (req, res) => {
    try {
      const summary = await repos.resellerAdmin.getDashboardSummary();
      res.json({ ok: true, summary });
    } catch (err) {
      console.error('Failed to get reseller summary:', err);
      res.status(500).json({ error: 'Failed to retrieve reseller summary.' });
    }
  });

  // 3. Admin API: List Reseller Customers
  app.get('/api/admin/reseller/customers', requireAdmin, async (req, res) => {
    try {
      const customers = await repos.resellerAdmin.listCustomersForAdmin({
        search: req.query.search,
        status: req.query.status,
        limit: req.query.limit,
        offset: req.query.offset,
      });
      res.json({ ok: true, customers });
    } catch (err) {
      console.error('Failed to list reseller customers:', err);
      res.status(500).json({ error: 'Failed to list reseller customers.' });
    }
  });

  // 4. Admin API: Upstream Subscriptions List
  app.get('/api/admin/upstream-subscriptions', requireAdmin, async (req, res) => {
    try {
      const filter = req.query.activeOnly === 'true' ? 'active' : 'all';
      const items = filter === 'active'
        ? await repos.upstreamSubscriptions.listActive()
        : await repos.upstreamSubscriptions.listAll();
      res.json({ ok: true, items });
    } catch (err) {
      console.error('Failed to list upstream subscriptions:', err);
      res.status(500).json({ error: 'Failed to list upstream subscriptions.' });
    }
  });

  // 5. Admin API: Upstream Subscription Detail
  app.get('/api/admin/upstream-subscriptions/:id', requireAdmin, async (req, res) => {
    try {
      const item = await repos.upstreamSubscriptions.findById(req.params.id);
      if (!item) return res.status(404).json({ error: 'Upstream subscription not found.' });
      res.json({ ok: true, item });
    } catch (err) {
      console.error('Failed to get upstream subscription detail:', err);
      res.status(500).json({ error: 'Failed to get upstream subscription detail.' });
    }
  });

  // 6. Admin API: Create Upstream Subscription
  app.post('/api/admin/upstream-subscriptions', requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        name: z.string().min(1, 'Name is required'),
        provider: z.string().min(1, 'Provider is required'),
        subscriptionUrl: z.string().nullable().optional(),
        cost: z.number().nonnegative().optional().default(0),
        currency: z.string().optional().default('CNY'),
        purchaseDate: z.string().nullable().optional(),
        expiryDate: z.string().nullable().optional(),
        status: z.enum(['active', 'suspended', 'expired']).optional().default('active'),
        capacityNotes: z.string().nullable().optional(),
        internalNotes: z.string().nullable().optional(),
      });

      const parsed = schema.parse(req.body);
      const created = await repos.upstreamSubscriptions.create(parsed);

      await repos.audit.record('UPSTREAM_SUBSCRIPTION_CREATED', {
        actorUserId: req.adminUser.id,
        metadata: { upstreamSubscriptionId: created.id, name: created.name, provider: created.provider },
      });

      res.json({ ok: true, item: created });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ error: 'Validation error', details: err.errors });
      }
      console.error('Failed to create upstream subscription:', err);
      res.status(500).json({ error: 'Failed to create upstream subscription.' });
    }
  });

  // 7. Admin API: Update Upstream Subscription
  app.put('/api/admin/upstream-subscriptions/:id', requireAdmin, async (req, res) => {
    try {
      const schema = z.object({
        name: z.string().min(1, 'Name is required'),
        provider: z.string().min(1, 'Provider is required'),
        subscriptionUrl: z.string().nullable().optional(),
        cost: z.number().nonnegative().optional().default(0),
        currency: z.string().optional().default('CNY'),
        purchaseDate: z.string().nullable().optional(),
        expiryDate: z.string().nullable().optional(),
        status: z.enum(['active', 'suspended', 'expired']).optional().default('active'),
        capacityNotes: z.string().nullable().optional(),
        internalNotes: z.string().nullable().optional(),
      });

      const parsed = schema.parse(req.body);
      const updated = await repos.upstreamSubscriptions.update(req.params.id, parsed);

      await repos.audit.record('UPSTREAM_SUBSCRIPTION_UPDATED', {
        actorUserId: req.adminUser.id,
        metadata: { upstreamSubscriptionId: req.params.id, name: updated.name },
      });

      res.json({ ok: true, item: updated });
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ error: 'Validation error', details: err.errors });
      }
      console.error('Failed to update upstream subscription:', err);
      res.status(500).json({ error: 'Failed to update upstream subscription.' });
    }
  });

  // 8. Admin API: Delete Upstream Subscription
  app.delete('/api/admin/upstream-subscriptions/:id', requireAdmin, async (req, res) => {
    try {
      await repos.upstreamSubscriptions.delete(req.params.id);

      await repos.audit.record('UPSTREAM_SUBSCRIPTION_DELETED', {
        actorUserId: req.adminUser.id,
        metadata: { upstreamSubscriptionId: req.params.id },
      });

      res.json({ ok: true });
    } catch (err) {
      console.error('Failed to delete upstream subscription:', err);
      res.status(400).json({ error: err.message || 'Failed to delete upstream subscription.' });
    }
  });

  // 9. Admin API: Assign Upstream Subscription to Customer
  app.post('/api/admin/subscriptions/:id/assign-upstream', requireAdmin, async (req, res) => {
    try {
      const subscriptionId = req.params.id;
      const upstreamSubscriptionId = req.body?.upstreamSubscriptionId;
      if (!upstreamSubscriptionId) {
        return res.status(400).json({ error: 'upstreamSubscriptionId is required.' });
      }

      const upstream = await repos.upstreamSubscriptions.findById(upstreamSubscriptionId);
      if (!upstream) {
        return res.status(404).json({ error: 'Upstream subscription not found.' });
      }

      const updatedSub = await repos.subscriptions.assignUpstream(
        subscriptionId,
        upstreamSubscriptionId,
        req.adminUser.id
      );

      await repos.audit.record('UPSTREAM_SUBSCRIPTION_ASSIGNED', {
        actorUserId: req.adminUser.id,
        targetUserId: updatedSub.user_id,
        metadata: {
          subscriptionId,
          upstreamSubscriptionId,
          upstreamName: upstream.name,
        },
      });

      res.json({ ok: true, subscription: updatedSub });
    } catch (err) {
      console.error('Failed to assign upstream subscription:', err);
      res.status(500).json({ error: 'Failed to assign upstream subscription.' });
    }
  });

  // 10. Admin API: Remove Upstream Subscription Assignment
  app.post('/api/admin/subscriptions/:id/unassign-upstream', requireAdmin, async (req, res) => {
    try {
      const subscriptionId = req.params.id;
      const updatedSub = await repos.subscriptions.removeUpstream(
        subscriptionId,
        req.adminUser.id
      );

      await repos.audit.record('UPSTREAM_SUBSCRIPTION_UNASSIGNED', {
        actorUserId: req.adminUser.id,
        targetUserId: updatedSub.user_id,
        metadata: { subscriptionId },
      });

      res.json({ ok: true, subscription: updatedSub });
    } catch (err) {
      console.error('Failed to unassign upstream subscription:', err);
      res.status(500).json({ error: 'Failed to unassign upstream subscription.' });
    }
  });

  // 11. Admin API: Customer Action — Change Status (Activate / Suspend)
  app.post('/api/admin/reseller/customers/:userId/status', requireAdmin, async (req, res) => {
    try {
      const userId = req.params.userId;
      const { status } = req.body || {};
      if (!['active', 'suspended'].includes(status)) {
        return res.status(400).json({ error: 'Invalid status. Must be active or suspended.' });
      }

      await pool.execute('UPDATE users SET status = ? WHERE id = ?', [status, userId]);

      const userSub = await repos.subscriptions.findActiveByUserId(userId) || (await repos.subscriptions.listByUser(userId))[0];
      if (userSub) {
        await repos.subscriptions.setStatus(userSub.id, status);
      }

      await repos.audit.record('CUSTOMER_STATUS_UPDATED', {
        actorUserId: req.adminUser.id,
        targetUserId: userId,
        metadata: { newStatus: status },
      });

      res.json({ ok: true, status });
    } catch (err) {
      console.error('Failed to update customer status:', err);
      res.status(500).json({ error: 'Failed to update customer status.' });
    }
  });

  // 12. Admin API: Customer Action — Extend Expiry
  app.post('/api/admin/reseller/customers/:subscriptionId/extend', requireAdmin, async (req, res) => {
    try {
      const subscriptionId = req.params.subscriptionId;
      const { expiresAt } = req.body || {};
      if (!expiresAt) {
        return res.status(400).json({ error: 'expiresAt ISO date string is required.' });
      }

      await repos.subscriptions.extendExpiry(subscriptionId, new Date(expiresAt));

      const sub = await repos.subscriptions.findById(subscriptionId);

      await repos.audit.record('CUSTOMER_EXPIRY_EXTENDED', {
        actorUserId: req.adminUser.id,
        targetUserId: sub.user_id,
        metadata: { subscriptionId, newExpiresAt: expiresAt },
      });

      res.json({ ok: true, subscription: sub });
    } catch (err) {
      console.error('Failed to extend customer expiry:', err);
      res.status(500).json({ error: 'Failed to extend customer expiry.' });
    }
  });

  // --- Receipt cleanup worker (idempotent, safe to run repeatedly) ---
  app.post('/api/admin/receipts/cleanup', requireAdmin, async (req, res) => {
    try {
      const limit = Number(req.query.limit) || 100;
      const dryRun = req.query.dryRun === 'true';
      const results = { queue: { processed: 0, deleted: 0, failed: 0 }, abandoned: { processed: 0, deleted: 0, failed: 0 }, finalized: { processed: 0, deleted: 0, failed: 0 } };

      // 1. Process explicit cleanup queue (failed previous deletions)
      const pendingQueue = await repos.receiptCleanupQueue.listPending({ limit });
      for (const item of pendingQueue) {
        results.queue.processed++;
        if (!dryRun) {
          const delResult = await deleteGcsObject(item.object_path);
          if (delResult.deleted) {
            await repos.receiptCleanupQueue.resolve(item.id);
            results.queue.deleted++;
          } else {
            await repos.receiptCleanupQueue.markAttempt(item.id, delResult.error || 'unknown');
            results.queue.failed++;
          }
        }
      }

      // 2. Delete receipts for finalized payments that still have a path
      const finalized = await repos.payments.listPendingCleanup({ limit });
      for (const payment of finalized) {
        results.finalized.processed++;
        if (!dryRun && payment.receipt_storage_path) {
          const source = payment.status === 'verified' ? 'approval_retry' : 'rejection_retry';
          const delResult = await deleteTemporaryReceipt(payment, source);
          if (delResult.deleted) results.finalized.deleted++;
          else results.finalized.failed++;
        }
      }

      // 3. Delete abandoned receipts for stale submitted payments (e.g. expired/cancelled orders)
      const abandoned = await repos.payments.listAbandoned({ olderThanMinutes: 30, limit });
      for (const payment of abandoned) {
        results.abandoned.processed++;
        if (!dryRun && payment.receipt_storage_path) {
          const delResult = await deleteTemporaryReceipt(payment, 'abandoned');
          if (delResult.deleted) results.abandoned.deleted++;
          else results.abandoned.failed++;
        }
      }

      await repos.audit.record('PAYMENT_RECEIPT_CLEANUP_RETRY', {
        actorUserId: req.adminUser.id,
        metadata: { dryRun, ...results },
      });

      res.json({ ok: true, dryRun, results });
    } catch (err) {
      console.error('Receipt cleanup failed:', err.message);
      res.status(500).json({ error: 'Receipt cleanup failed.' });
    }
  });

  // --- Storage status for admin dashboard (DB metadata only, no bucket scan) ---
  app.get('/api/admin/storage-status', requireAdmin, async (_req, res) => {
    try {
      const [[receiptStats]] = await pool.execute(
        `SELECT
           SUM(receipt_storage_path IS NOT NULL AND receipt_deleted_at IS NULL) AS stored_receipts,
           SUM(receipt_cleanup_pending = 1) AS pending_cleanup
         FROM payments`
      );
      const [methodRows] = await pool.execute(
        `SELECT code, qr_storage_path IS NOT NULL AS has_qr FROM payment_methods ORDER BY sort_order ASC`
      );
      res.json({
        temporaryReceiptsStored: Number(receiptStats?.stored_receipts || 0),
        pendingCleanup: Number(receiptStats?.pending_cleanup || 0),
        merchantQr: methodRows.reduce((acc, m) => ({ ...acc, [m.code]: !!m.has_qr }), {}),
      });
    } catch (err) {
      console.error('Storage status failed:', err.message);
      res.status(500).json({ error: 'Storage status failed.' });
    }
  });

  app.get('/api/admin/provisioning', requireAdmin, async (req, res) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const offset = req.query.offset ? Number(req.query.offset) : 0;
      const jobs = await repos.provisioningJobs.list(limit, offset);
      res.json(jobs);
    } catch (err) {
      console.error('Admin provisioning list failed', { name: err.name, code: err.code || undefined, message: err.message || String(err) });
      res.status(500).json({ error: 'Admin provisioning list failed.' });
    }
  });

  // Phase 2 safety: lock legacy pending rows so USA-01 dry-run claim skips them forever (or until admin unlocks).
  app.post('/api/admin/provisioning/lock-legacy', requireAdmin, async (req, res) => {
    try {
      const dryRun = req.body?.dryRun !== false; // default true to be safe
      // Rows to lock: either (a) pending/status historical with no node_code_assignment,
      // or (b) already targeted to a node that doesn't exist.
      const countSql = `SELECT COUNT(*) AS n FROM provisioning_jobs
         WHERE status IN ('pending','processing','failed','completed')
           AND (node_code_assignment IS NULL OR node_code_assignment NOT IN (SELECT code FROM vpn_nodes WHERE code IS NOT NULL))
           AND COALESCE(meta->>'$.\"PHASE2-ACCEPT\"', meta->>'$.purpose', '') <> 'phase2-accept-dryrun'
           AND status <> 'revoked'`;
      const [[{ n }]] = await pool.execute(countSql);
      if (dryRun) {
        return res.json({ ok: true, dryRun: true, wouldLockCount: Number(n || 0) });
      }
      const [upd] = await pool.execute(
        `UPDATE provisioning_jobs
            SET node_code_assignment = '__LEGACY__',
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE status IN ('pending','processing','failed','completed')
            AND (node_code_assignment IS NULL OR node_code_assignment NOT IN (SELECT code FROM vpn_nodes WHERE code IS NOT NULL))
            AND COALESCE(meta->>'$.\"PHASE2-ACCEPT\"', meta->>'$.purpose', '') <> 'phase2-accept-dryrun'
            AND status <> 'revoked'
         LIMIT 10000`,
      );
      res.json({ ok: true, lockedCount: Number(upd.affectedRows || 0), scanned: Number(n || 0) });
    } catch (err) {
      console.error('lock-legacy failed', err);
      res.status(500).json({ error: 'lock-legacy failed.' });
    }
  });

  // Phase 2 dry-run seeding: admin-only endpoint to create disposable
  // PHASE2-ACCEPT dry-run customer/device/provisioning job targeted at a
  // specific node code (USA-01). Returns public IDs only — no secrets.
  app.post('/api/admin/provisioning/seed-dryrun', requireAdmin, async (req, res) => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      // Commit or rollback will release TIL row locks deterministically; keep TX short.
      const now = new Date();
      const ts = Math.floor(now.getTime() / 1000);
      const nodeCode = String(req.body?.nodeCode || 'USA-01').toUpperCase().slice(0, 32);
      const [[nodeRow]] = await conn.execute(`SELECT id FROM vpn_nodes WHERE code = ? LIMIT 1 FOR UPDATE`, [nodeCode]);
      if (!nodeRow) { await conn.rollback(); return res.status(404).json({ error: `Node code ${nodeCode} not found.` }); }
      const nodeId = Number(nodeRow.id);

      // Test customer — clearly labeled, disposable email.
      const testEmail = `accept-dry-${ts}@phase2.stea.local`;
      const { hashPassword } = require('./password');
      const pwHash = await hashPassword('AcceptP2!12345');
      const [insUser] = await conn.execute(
        `INSERT INTO users (email, password_hash, role, status, auth_version, created_at, updated_at)
         VALUES (?, ?, 'user', 'active', 1, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [testEmail, pwHash],
      );
      const userId = Number(insUser.insertId);

      // Test plan lookup — use existing monthly-100gb if present, else any active plan.
      let planId = null; const [[planRow]] = await conn.query(`SELECT id FROM plans WHERE code = ? AND is_active = 1 LIMIT 1`, ['monthly-100gb']);
      planId = Number(planRow?.id || 0);
      if (!planId) {
        const [[p2]] = await conn.query(`SELECT id FROM plans WHERE is_active = 1 ORDER BY sort_order ASC, id ASC LIMIT 1`);
        planId = Number(p2?.id || 0);
      }
      if (!planId) { await conn.rollback(); return res.status(500).json({ error: 'No active plans.' }); }

      // Subscription — tiny, short, clearly labeled. order_id placeholder updated after order INSERT below.
      const bandwidthGb = 100;
      const startsAt = new Date(Date.now() - 1000);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      const [insSub] = await conn.execute(
        `INSERT INTO subscriptions (user_id, plan_id, order_id, status, bandwidth_limit_gb, bandwidth_used_gb, billing_period, starts_at, expires_at, created_at, updated_at, meta)
         VALUES (?, ?, 0, 'active', ?, 0, 'monthly', ?, ?, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6), ?)`,
        [userId, planId, bandwidthGb, startsAt, expiresAt, JSON.stringify({ 'PHASE2-ACCEPT': true, purpose: 'phase2-accept-dryrun' })],
      );
      const subscriptionId = Number(insSub.insertId);

      // Order record for audit — billing_period NOT NULL, order_number NOT NULL.
      const orderNumber = `P2A${ts}`;
      const [insOrder] = await conn.execute(
        `INSERT INTO orders (order_number, user_id, plan_id, subscription_id, status, payment_status, billing_period, amount, currency, payment_provider, payment_ref, duration_months, bandwidth_gb, admin_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'approved', 'verified', 'monthly', 0.01, 'USD', 'manual', ?, 1, ?, 'Phase 2 dry-run seeded; auto-approved.', CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [orderNumber, userId, planId, subscriptionId, `phase2-accept-dryrun-${ts}`, bandwidthGb],
      );
      const orderId = Number(insOrder.insertId);

      // Back-fill order_id on subscriptions since orders fk ↔ subs fk is circular (both NOT NULL columns).
      await conn.execute(`UPDATE subscriptions SET order_id = ?, activated_at = CURRENT_TIMESTAMP(6) WHERE id = ? LIMIT 1`, [orderId, subscriptionId]);

      // Device — targeted to node USA-01 via meta.
      const deviceName = 'Phase2-Accept-DryRun-01';
      const [insDevice] = await conn.execute(
        `INSERT INTO vpn_devices (user_id, subscription_id, node_id, device_name, status, public_key, meta, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'pending', NULL, ?, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [userId, subscriptionId, nodeId, deviceName, JSON.stringify({ 'PHASE2-ACCEPT': true, purpose: 'phase2-accept-dryrun' })],
      );
      const deviceId = Number(insDevice.insertId);

      // Provisioning job — status pending, node_id=USA-01, node_code_assignment=USA-01 (double-lock), marked dry-run via meta/dry_run flag col.
      const idem = `dryrun_${nodeCode}_${ts}`;
      const [insJob] = await conn.execute(
        `INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, node_code_assignment, meta, dry_run, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'provision_subscription', 'pending', ?, ?, ?, 1, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [userId, subscriptionId, deviceId, nodeId, idem, nodeCode, JSON.stringify({ 'PHASE2-ACCEPT': true, purpose: 'phase2-accept-dryrun', nodeCode, seededBy: req.user?.id || null })],
      );
      const jobId = Number(insJob.insertId);

      await conn.commit();
      res.json({ ok: true, dryRun: true, userId, orderId, subscriptionId, deviceId, provisioningJobId: jobId, nodeCode, nodeId, testEmail });
    } catch (err) {
      try { await conn.rollback(); } catch (_) {}
      console.error('seed-dryrun failed', err);
      res.status(500).json({ error: 'seed-dryrun failed: ' + String(err.message || err).slice(0, 200) });
    } finally {
      conn.release();
    }
  });

  // Phase 2 REAL-ACCEPT seeding: creates ONE disposable real pending
  // provisioning job explicitly targeted to a node (USA-01) with
  // dry_run=0, clearly labeled so it can be revoked later.
  // NO wg-easy call is made by this endpoint (pure DB seeding).
  app.post('/api/admin/provisioning/seed-realaccept', requireAdmin, async (req, res) => {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      const now = new Date();
      const ts = Math.floor(now.getTime() / 1000);
      const nodeCode = String(req.body?.nodeCode || 'USA-01').toUpperCase().slice(0, 32);
      const [[nodeRow]] = await conn.execute(`SELECT id FROM vpn_nodes WHERE code = ? LIMIT 1 FOR UPDATE`, [nodeCode]);
      if (!nodeRow) { await conn.rollback(); return res.status(404).json({ error: `Node code ${nodeCode} not found.` }); }
      const nodeId = Number(nodeRow.id);

      // Disposable test customer — clearly labeled.
      const testEmail = `accept-real-${ts}@phase2.stea.local`;
      const { hashPassword } = require('./password');
      const pwHash = await hashPassword('AcceptP2Real!12345');
      const [insUser] = await conn.execute(
        `INSERT INTO users (email, password_hash, role, status, auth_version, created_at, updated_at)
         VALUES (?, ?, 'user', 'active', 1, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [testEmail, pwHash],
      );
      const userId = Number(insUser.insertId);

      let planId = null; const [[planRow]] = await conn.query(`SELECT id FROM plans WHERE code = ? AND is_active = 1 LIMIT 1`, ['monthly-100gb']);
      planId = Number(planRow?.id || 0);
      if (!planId) {
        const [[p2]] = await conn.query(`SELECT id FROM plans WHERE is_active = 1 ORDER BY sort_order ASC, id ASC LIMIT 1`);
        planId = Number(p2?.id || 0);
      }
      if (!planId) { await conn.rollback(); return res.status(500).json({ error: 'No active plans.' }); }

      const bandwidthGb = 100;
      const startsAt = new Date(Date.now() - 1000);
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
      const [insSub] = await conn.execute(
        `INSERT INTO subscriptions (user_id, plan_id, order_id, status, bandwidth_limit_gb, bandwidth_used_gb, billing_period, starts_at, expires_at, created_at, updated_at, meta)
         VALUES (?, ?, 0, 'active', ?, 0, 'monthly', ?, ?, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6), ?)`,
        [userId, planId, bandwidthGb, startsAt, expiresAt, JSON.stringify({ 'PHASE2-REAL-ACCEPT': true, purpose: 'phase2-real-acceptance', disposable: true })],
      );
      const subscriptionId = Number(insSub.insertId);

      const orderNumber = `P2R${ts}`;
      const [insOrder] = await conn.execute(
        `INSERT INTO orders (order_number, user_id, plan_id, subscription_id, status, payment_status, billing_period, amount, currency, payment_provider, payment_ref, duration_months, bandwidth_gb, admin_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'approved', 'verified', 'monthly', 0.01, 'USD', 'manual', ?, 1, ?, 'Phase 2 REAL ACCEPTANCE seeded; auto-approved; disposable/revocable.', CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [orderNumber, userId, planId, subscriptionId, `phase2-real-accept-${ts}`, bandwidthGb],
      );
      const orderId = Number(insOrder.insertId);

      await conn.execute(`UPDATE subscriptions SET order_id = ?, activated_at = CURRENT_TIMESTAMP(6) WHERE id = ? LIMIT 1`, [orderId, subscriptionId]);

      const deviceName = 'Phase2-Real-Accept-01';
      const [insDevice] = await conn.execute(
        `INSERT INTO vpn_devices (user_id, subscription_id, node_id, device_name, status, public_key, meta, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'pending', NULL, ?, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [userId, subscriptionId, nodeId, deviceName, JSON.stringify({ 'PHASE2-REAL-ACCEPT': true, purpose: 'phase2-real-acceptance', disposable: true })],
      );
      const deviceId = Number(insDevice.insertId);

      // Exactly ONE pending provisioning job — targeted to USA-01 via BOTH
      // node_id and node_code_assignment. dry_run = 0 (REAL job).
      const idem = `realaccept_${nodeCode}_${ts}`;
      const [insJob] = await conn.execute(
        `INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, node_code_assignment, meta, dry_run, created_at, updated_at)
         VALUES (?, ?, ?, ?, 'provision_subscription', 'pending', ?, ?, ?, 0, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
        [userId, subscriptionId, deviceId, nodeId, idem, nodeCode, JSON.stringify({ 'PHASE2-REAL-ACCEPT': true, purpose: 'phase2-real-acceptance', nodeCode, disposable: true, seededBy: req.user?.id || null })],
      );
      const jobId = Number(insJob.insertId);

      await conn.commit();
      res.json({ ok: true, dryRun: false, userId, orderId, subscriptionId, deviceId, provisioningJobId: jobId, nodeCode, nodeId, testEmail });
    } catch (err) {
      try { await conn.rollback(); } catch (_) {}
      console.error('seed-realaccept failed', err);
      res.status(500).json({ error: 'seed-realaccept failed: ' + String(err.message || err).slice(0, 200) });
    } finally {
      conn.release();
    }
  });

  app.get('/api/admin/users', requireAdmin, async (req, res) => {
    try {
      const limit = req.query.limit ? Number(req.query.limit) : 50;
      const offset = req.query.offset ? Number(req.query.offset) : 0;
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 50));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      const account = String(req.query.account || 'real').toLowerCase();
      const statusFilter = String(req.query.status || '').toLowerCase();
      const server = String(req.query.server || '').trim();
      const search = String(req.query.search || '').trim();
      const where = [`u.role = 'customer'`];
      const params = [];

      const strongTestEmail = `(
        LOWER(u.email) LIKE '%@phase2.stea.local%'
        OR LOWER(u.email) LIKE '%stea-phase1-test+%'
        OR LOWER(u.email) LIKE '%accept-real-%'
        OR LOWER(u.email) LIKE '%accept-dry-%'
        OR LOWER(u.email) LIKE '%@example.%'
        OR LOWER(u.email) LIKE '%@example.com%'
        OR LOWER(u.email) REGEXP '(^|[+._-])(test|demo|dev|example)([+._-]|@|$)'
      )`;

      if (account === 'test') {
        where.push(`(COALESCE(u.account_type, 'unknown') = 'test' OR ${strongTestEmail})`);
      } else if (account !== 'all') {
        where.push(`COALESCE(u.account_type, 'unknown') <> 'test' AND NOT ${strongTestEmail}`);
      }

      if (statusFilter === 'active-subscription') where.push(`s.id IS NOT NULL AND s.status = 'active' AND s.billing_period <> 'trial'`);
      if (statusFilter === 'trial') where.push(`s.id IS NOT NULL AND s.billing_period = 'trial'`);
      if (statusFilter === 'expired') where.push(`(s.status = 'expired' OR s.expires_at < CURRENT_TIMESTAMP(6))`);
      if (statusFilter === 'no-subscription') where.push(`s.id IS NULL`);
      if (statusFilter === 'active-device') where.push(`COALESCE(ds.active_devices, 0) > 0`);
      if (statusFilter === 'disabled') where.push(`u.status <> 'active'`);
      if (server) {
        where.push(`ns.node_code = ?`);
        params.push(server);
      }
      if (search) {
        where.push(`(u.email LIKE ? OR u.full_name LIKE ? OR u.phone LIKE ? OR CAST(u.id AS CHAR) = ?)`);
        params.push(`%${search}%`, `%${search}%`, `%${search}%`, search);
      }

      const [enrichedUserList] = await pool.query(
        `SELECT u.id, u.email, u.password_hash, u.role, u.status, u.created_at, u.last_login_at,
                u.full_name, u.phone, u.whatsapp_number, u.wechat_id, u.country,
                u.customer_class, u.account_type,
                s.id AS subscription_id, s.status AS subscription_status, s.billing_period,
                s.expires_at AS expiry_date, s.bandwidth_limit_gb, s.bandwidth_used_gb,
                p.name AS plan_name, p.code AS plan_code,
                COALESCE(ds.device_count, 0) AS device_count,
                COALESCE(ds.active_devices, 0) AS active_devices,
                COALESCE(ps.peer_count, 0) AS peer_count,
                COALESCE(ps.active_peers, 0) AS active_peers,
                COALESCE(ps.bandwidth_used_bytes, 0) AS bandwidth_used_bytes,
                ns.node_code, ns.node_name
           FROM users u
           LEFT JOIN subscriptions s ON s.id = (
             SELECT s2.id FROM subscriptions s2
              WHERE s2.user_id = u.id
              ORDER BY (s2.status = 'active') DESC, s2.id DESC
              LIMIT 1
           )
           LEFT JOIN plans p ON p.id = s.plan_id
           LEFT JOIN (
             SELECT user_id, COUNT(*) AS device_count,
                    SUM(status = 'active') AS active_devices
               FROM vpn_devices GROUP BY user_id
           ) ds ON ds.user_id = u.id
           LEFT JOIN (
             SELECT user_id, COUNT(*) AS peer_count,
                    SUM(status = 'active') AS active_peers,
                    SUM(COALESCE(latest_rx_bytes, 0) + COALESCE(latest_tx_bytes, 0)) AS bandwidth_used_bytes
               FROM vpn_wg_peers GROUP BY user_id
           ) ps ON ps.user_id = u.id
           LEFT JOIN (
             SELECT p3.user_id, MIN(n.code) AS node_code, MIN(n.name) AS node_name
               FROM vpn_wg_peers p3
               LEFT JOIN vpn_nodes n ON n.id = p3.node_id
              WHERE p3.status IN ('active','disabled','pending')
              GROUP BY p3.user_id
           ) ns ON ns.user_id = u.id
          WHERE ${where.join(' AND ')}
          ORDER BY u.id DESC LIMIT ${lim} OFFSET ${off}`,
        params
      );

      const rows = Array.isArray(enrichedUserList)
        ? enrichedUserList.map((row) => ({ ...row, portalEnabled: hasPortalCredentials(row) }))
        : [];

      res.set('Cache-Control', 'no-store');
      res.json(rows);
    } catch (err) {
      console.error('Admin users list failed', { name: err.name, code: err.code || undefined, message: err.message || String(err) });
      res.status(500).json({ error: 'Admin users list failed.' });
    }
  });

  // --- Internal admin sweep endpoints (bandwidth + expiry) ---
  app.post('/api/internal/sweep-bandwidth', requireAdmin, async (_req, res) => {
    try {
      const candidates = await repos.subscriptions.listExhaustedCandidates();
      const actions = [];
      for (const s of candidates) {
        try {
          await repos.subscriptions.setStatus(s.id, 'exhausted');
          const jobIds = await repos.provisioningJobs.enqueueJobsForSubPeersByStatus({
            subscriptionId: s.id, statuses: ['active'], jobType: 'disable_peer',
          });
          actions.push({ subscriptionId: s.id, userId: s.user_id, jobs: jobIds.length });
        } catch (e) { actions.push({ subscriptionId: s.id, error: e.message }); }
      }
      res.json({ ok: true, scanned: candidates.length, actions });
    } catch (err) {
      res.status(500).json({ error: 'Sweep failed.' });
    }
  });

  app.post('/api/internal/sweep-expiry', requireAdmin, async (_req, res) => {
    try {
      const candidates = await repos.subscriptions.listExpiredCandidates();
      const actions = [];
      for (const s of candidates) {
        try {
          await repos.subscriptions.setStatus(s.id, 'expired');
          const jobIds = await repos.provisioningJobs.enqueueJobsForSubPeersByStatus({
            subscriptionId: s.id, statuses: ['active'], jobType: 'disable_peer',
          });
          actions.push({ subscriptionId: s.id, userId: s.user_id, jobs: jobIds.length });
        } catch (e) { actions.push({ subscriptionId: s.id, error: e.message }); }
      }
      const reconciliationJobIds = await repos.provisioningJobs.enqueueExpiryDisableJobsForActiveExpiredPeers();
      res.json({ ok: true, scanned: candidates.length, actions, reconciliationJobs: reconciliationJobIds.length });
    } catch (err) {
      res.status(500).json({ error: 'Expiry sweep failed.' });
    }
  });

  // --- Admin ops: idempotently apply Phase 3 commercial seed data (0006) ---
  // Required because Cloud Run Job stdout isn't accessible from the REST API,
  // and the first migration run partially applied DDL without DML seeds.
  // Safe to call multiple times; superadmin-only.
  app.post('/api/admin/ops/apply-0006-seed', requireAdmin, async (req, res) => {
    try {
      const report = { applied: [], skipped: [], warnings: [] };

      // --- 1. Plan commercial columns (max_devices / featured / badge / short_description) ---
      const planTargets = [
        ['trial',    1, 0, null,           'Try STEA VPN free for 3 hours.'],
        ['starter',  2, 0, null,           'Perfect for everyday browsing and light streaming.'],
        ['200gb',    2, 0, null,           'Perfect for everyday browsing and light streaming.'],
        ['pro',      5, 1, 'Most Popular', 'Best value for most users with streaming and AI access.'],
        ['500gb',    5, 1, 'Most Popular', 'Best value for most users with streaming and AI access.'],
        ['ultimate', 8, 0, null,           'Maximum capacity for power users and heavy streaming.'],
        ['1000gb',   8, 0, null,           'Maximum capacity for power users and heavy streaming.'],
      ];
      for (const [code, maxDev, feat, badge, shortDesc] of planTargets) {
        const [res2] = await pool.execute(
          `UPDATE plans SET max_devices = ?,
                             featured = ?,
                             badge_text = ?,
                             short_description = COALESCE(short_description, ?)
           WHERE code = ?`,
          [maxDev, feat, badge, shortDesc, code]
        );
        if (res2.affectedRows === 0) report.skipped.push(`plans[${code}] (no row)`);
        else report.applied.push(`plans[${code}] max_devices=${maxDev} featured=${feat}`);
      }

      // --- 2. Payment methods ---
      const payTargets = [
        ['alipay', 'Alipay', 'Scan the QR code with Alipay to pay the exact amount shown.', 1],
        ['wechat_pay', 'WeChat Pay', 'Scan the QR code with WeChat to pay the exact amount shown.', 2],
      ];
      for (const [code, display, instr, sort] of payTargets) {
        const [[e]] = await pool.execute(`SELECT COUNT(*) as c FROM payment_methods WHERE code = ?`, [code]);
        if (e.c === 0) {
          await pool.execute(
            `INSERT INTO payment_methods (code, display_name, enabled, instructions, sort_order)
             VALUES (?, ?, 0, ?, ?)`,
            [code, display, instr, sort]
          );
          report.applied.push(`payment_methods.insert(${code})`);
        } else {
          await pool.execute(
            `UPDATE payment_methods SET display_name = COALESCE(display_name, ?),
                                        instructions = COALESCE(instructions, ?),
                                        sort_order = COALESCE(NULLIF(sort_order, 0), ?)
              WHERE code = ?`,
            [display, instr, sort, code]
          );
          report.applied.push(`payment_methods.patch(${code})`);
        }
      }

      // --- 3. Business settings ---
      const bsDefaults = [
        ['default_currency', 'CNY'],
        ['payment_instructions', 'Please pay the exact amount and include your order number in the payment note.'],
        ['payment_support_text', 'If you have trouble paying, contact support via WhatsApp or email.'],
        ['order_expiry_hours', '24'],
        ['trial_enabled', '1'],
        ['trial_duration_hours', String(TRIAL_DURATION_HOURS)],
        ['checkout_notice', ''],
      ];
      for (const [k, v] of bsDefaults) {
        const [[cur]] = await pool.execute(`SELECT setting_value AS v FROM business_settings WHERE setting_key = ?`, [k]);
        if (!cur) {
          await pool.execute(`INSERT INTO business_settings (setting_key, setting_value) VALUES (?, ?)`, [k, v]);
          report.applied.push(`business_settings.insert(${k})`);
        } else if (cur.v == null || cur.v === '') {
          await pool.execute(`UPDATE business_settings SET setting_value = ? WHERE setting_key = ?`, [v, k]);
          report.applied.push(`business_settings.update(${k})`);
        } else {
          report.skipped.push(`business_settings[${k}]`);
        }
      }

      // --- 4. Audit log entries ---
      try {
        await repos.auditLogs.create({ actorId: req.user.id, action: 'PLAN_SEED_APPLIED',
          entity: 'plans', entityCode: 'phase3', metadataJson: JSON.stringify({
            planCount: planTargets.length,
            payCount: payTargets.length,
            bsCount: bsDefaults.length,
          }) });
      } catch (_) { /* ignore audit failure */ }

      res.json({ ok: true, report });
    } catch (e) {
      console.error('apply-0006-seed FAIL', e.code, e.message);
      res.status(500).json({ error: 'Seed apply failed: ' + (e.code || e.message) });
    }
  });

  app.use((err, _req, res, _next) => {
    console.error('Master API request failed', { name: err.name, code: err.code || undefined });
    res.status(500).json({ error: 'Request failed.' });
  });

  // ---- Built-in background sweeper (Step 12): auto bandwidth + expiry enforcement ----
  //
  // Uses MySQL GET_LOCK() per sweep name to ensure ONLY ONE active process runs a
  // given sweep (Cloud Run can scale to multiple instances). Each sweep is guarded
  // by a per-lease timeout so a crashed instance releases the lock within 2 minutes.
  //
  // Only started when process.env.STEA_DISABLE_SCHEDULER !== 'true' and
  // either NODE_ENV === 'production' or STEA_ENABLE_SCHEDULER === 'true'.
  {
    const isProd = process.env.NODE_ENV === 'production';
    const explicitlyEnabled = /^(1|true|yes|on)$/i.test(String(process.env.STEA_ENABLE_SCHEDULER || ''));
    const explicitlyDisabled = /^(1|true|yes|on)$/i.test(String(process.env.STEA_DISABLE_SCHEDULER || ''));
    if (!explicitlyDisabled && (isProd || explicitlyEnabled)) {
      const SWEEP_INTERVAL_MS = 60_000;
      const LOCK_HOLD_MAX_MS = 110_000; // must be > sweep worst-case runtime; < 2x SWEEP_INTERVAL_MS
      const sweepers = [
        {
          name: 'stea_sweep_bandwidth',
          async run() {
            try { return await repos.subscriptions.sweepBandwidthExhaustion(); }
            catch (err) { console.error('[scheduler] sweepBandwidthExhaustion failed', { msg: err.message }); throw err; }
          },
        },
        {
          name: 'stea_sweep_expiry',
          async run() {
            try { return await repos.subscriptions.sweepSubscriptionExpiry(); }
            catch (err) { console.error('[scheduler] sweepSubscriptionExpiry failed', { msg: err.message }); throw err; }
          },
        },
      ];
      async function withNamedLock(lockName, fn) {
        // Use pooled connection for the duration of the lock; MySQL locks are per-connection.
        // A connection-level failure automatically releases the lock.
        const conn = await pool.getConnection();
        let held = false;
        try {
          const [rows] = await conn.execute(`SELECT GET_LOCK(?, 1) AS got`, [lockName]);
          const got = Number(rows?.[0]?.got || 0);
          if (got !== 1) return { skipped: true, reason: 'another-holder' };
          held = true;
          // Safety watchdog: release lock forcibly after LOCK_HOLD_MAX_MS even if fn hangs.
          let watchdogDone = false;
          const watchdog = setTimeout(async () => {
            watchdogDone = true;
            try { await conn.execute(`SELECT RELEASE_LOCK(?)`, [lockName]); } catch (_) {}
            try { conn.destroy(); } catch (_) {}
          }, LOCK_HOLD_MAX_MS);
          if (typeof watchdog.unref === 'function') watchdog.unref();
          try {
            const result = await fn();
            if (!watchdogDone) { clearTimeout(watchdog); return { ok: true, result }; }
            return { ok: false, error: 'sweep-watchdog-killed' };
          } finally {
            if (!watchdogDone) clearTimeout(watchdog);
          }
        } finally {
          if (held) {
            try { await conn.execute(`SELECT RELEASE_LOCK(?)`, [lockName]).catch(() => {}); } catch (_) {}
          }
          try { conn.release(); } catch (_) { try { conn.destroy(); } catch (__) {} }
        }
      }
      for (const s of sweepers) {
        (async (sweeper) => {
          // First run ~5s after boot, then every SWEEP_INTERVAL_MS. Jitter slightly so concurrent
          // instances don't all collide on GET_LOCK at the same instant.
          const jitter = () => Math.floor(Math.random() * 5000);
          const tick = async () => {
            try {
              const r = await withNamedLock(sweeper.name, async () => sweeper.run());
              if (r.skipped) return; // another instance won the lock; fine
              if (r.ok) {
                const summary = Object.fromEntries(Object.entries(r.result || {}).filter(([, v]) => typeof v !== 'object' || v === null));
                console.log('[scheduler]', sweeper.name, 'ok', JSON.stringify(summary));
              } else {
                console.error('[scheduler]', sweeper.name, 'fail', JSON.stringify(r));
              }
            } catch (err) {
              console.error('[scheduler]', sweeper.name, 'tick-error', err.message);
            }
          };
          setTimeout(() => { tick(); setInterval(tick, SWEEP_INTERVAL_MS + jitter()); }, 5000 + jitter());
        })(s);
      }
      console.log('[scheduler] STEA background sweeper started. intervalMs=' + SWEEP_INTERVAL_MS + ' sweeps=' + sweepers.map(s => s.name).join(','));
    } else {
      console.log('[scheduler] sweeper disabled (STEA_DISABLE_SCHEDULER or not production)');
    }
  }

  // ===== Referral API endpoints (V1) ======================================

  // ---- Public: resolve a referral code (no auth) ----
  // Returns only { valid, code } — never the referrer's email or user ID.
  // Used by the registration landing page to show "referred by ...".
  app.get('/api/referrals/resolve/:code', async (req, res) => {
    const raw = String(req.params.code || '');
    if (!referral.isValidReferralCodeShape(raw)) {
      return res.json({ valid: false });
    }
    const codeRow = await repos.referralCodes.findByCode(referral.normalizeReferralCode(raw));
    if (!codeRow) return res.json({ valid: false });
    // Mask the referrer email for a safe preview.
    const masked = codeRow.referrer_email ? referral.maskEmail(codeRow.referrer_email) : '';
    return res.json({ valid: true, code: codeRow.code, referrerDisplayName: masked });
  });

  // ---- Customer: referral summary ----
  // IDOR-safe: userId comes from the session (req.user.id), never the request.
  app.get('/api/customer/referrals/summary', requireAuth, async (req, res) => {
    try {
      const userId = req.user.id;
      // Lazy-create the customer's own code if they predate the referral system.
      let codeRow = await repos.referralCodes.findByUserId(userId);
      if (!codeRow) {
        try {
          codeRow = await ensureCustomerReferralCode(userId);
        } catch (err) {
          console.error('[referral] summary: code creation failed', { code: err?.code || undefined });
          return res.status(500).json({ error: 'Could not generate referral code.' });
        }
      }

      const summary = await repos.referralCommissions.getSummaryForReferrer(userId);
      const invitedCount = await repos.referralAttributions.countActiveByReferrerUserId(userId);

      const currency = summary.currency || 'CNY';
      const toDecimal = (v) => (v === null || v === undefined ? '0.00' : String(v));

      return res.json({
        referralCode: codeRow ? codeRow.code : null,
        referralUrl: codeRow ? `/r/${codeRow.code}` : null,
        invitedCount,
        paidCustomers: Number(summary.paid_customers || 0),
        pendingCommission: toDecimal(summary.pending_commission),
        paidCommission: toDecimal(summary.paid_commission),
        totalEarned: toDecimal(summary.total_earned),
        currency,
      });
    } catch (err) {
      console.error('[referral] summary failed', { code: err?.code || undefined });
      return res.status(500).json({ error: 'Referral summary unavailable.' });
    }
  });

  // ---- Customer: referral history (paginated, masked) ----
  // IDOR-safe: userId from session. Referred emails are masked.
  app.get('/api/customer/referrals', requireAuth, async (req, res) => {
    try {
      const userId = req.user.id;
      const limit = parseInt(req.query.limit, 10) || 50;
      const offset = parseInt(req.query.offset, 10) || 0;

      const attributions = await repos.referralAttributions.listByReferrerUserId(userId, { limit, offset });
      const commissions = await repos.referralCommissions.listByReferrerUserId(userId, { limit, offset });

      // Build a merged view: each attribution + its commission (if any).
      const commByReferred = {};
      for (const c of commissions) {
        commByReferred[c.referred_user_id] = c;
      }

      const items = attributions.map((a) => {
        const comm = commByReferred[a.referred_user_id];
        return {
          referredEmail: referral.maskEmail(a.referred_email || ''),
          referredRegisteredAt: a.referred_registered_at || a.attributed_at,
          converted: !!comm,
          commissionStatus: comm ? comm.status : null,
          commissionAmount: comm ? String(comm.commission_amount) : null,
          currency: comm ? comm.order_currency : null,
          qualifyingOrderNumber: comm ? comm.qualifying_order_number : null,
          commissionCreatedAt: comm ? comm.created_at : null,
          commissionPaidAt: comm ? comm.paid_at : null,
        };
      });

      return res.json({ items, limit, offset });
    } catch (err) {
      console.error('[referral] history failed', { code: err?.code || undefined });
      return res.status(500).json({ error: 'Referral history unavailable.' });
    }
  });

  // ---- Admin: referral commissions list ----
  app.get('/api/admin/referrals', requireAdmin, async (req, res) => {
    try {
      const { status, q, limit, offset } = req.query;
      const allowedStatuses = new Set(['pending', 'paid', 'voided']);
      const statusFilter = allowedStatuses.has(status) ? status : null;

      const commissions = await repos.referralCommissions.listForAdmin({
        status: statusFilter,
        search: q ? String(q).slice(0, 128) : null,
        limit: parseInt(limit, 10) || 50,
        offset: parseInt(offset, 10) || 0,
      });

      return res.json({
        items: commissions.map((c) => ({
          id: c.id,
          referrerUserId: c.referrer_user_id,
          referrerEmail: c.referrer_email,
          referredUserId: c.referred_user_id,
          referredEmail: c.referred_email,
          qualifyingOrderId: c.qualifying_order_id,
          qualifyingOrderNumber: c.qualifying_order_number,
          orderAmount: String(c.order_amount),
          orderCurrency: c.order_currency,
          commissionRate: String(c.commission_rate),
          commissionAmount: String(c.commission_amount),
          status: c.status,
          createdAt: c.created_at,
          paidAt: c.paid_at,
          paidBy: c.paid_by,
          payoutReference: c.payout_reference,
          payoutNote: c.payout_note,
          voidedAt: c.voided_at,
          voidedBy: c.voided_by,
          voidedReason: c.voided_reason,
        })),
        limit: parseInt(limit, 10) || 50,
        offset: parseInt(offset, 10) || 0,
      });
    } catch (err) {
      console.error('[admin/referrals] list failed', { code: err?.code || undefined });
      return res.status(500).json({ error: 'Failed to load referrals.' });
    }
  });

  // ---- Admin: referral commissions summary (aggregate totals) ----
  app.get('/api/admin/referrals/summary', requireAdmin, async (req, res) => {
    try {
      const row = await repos.referralCommissions.getSummaryForAdmin();
      const safe = row || {};
      return res.json({
        totalReferrers: Number(safe.total_referrers || 0),
        totalReferredCustomers: Number(safe.total_referred_customers || 0),
        totalCommissions: Number(safe.total_commissions || 0),
        pendingCount: Number(safe.pending_count || 0),
        paidCount: Number(safe.paid_count || 0),
        voidedCount: Number(safe.voided_count || 0),
        pendingCommission: String(safe.pending_commission ?? '0'),
        paidCommission: String(safe.paid_commission ?? '0'),
        currency: safe.currency || 'CNY',
      });
    } catch (err) {
      console.error('[admin/referrals] summary failed', { code: err?.code || undefined });
      return res.status(500).json({ error: 'Failed to load referral summary.' });
    }
  });

  // ---- Admin: single referral commission detail ----
  app.get('/api/admin/referrals/:id', requireAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid referral id.' });
      }
      const c = await repos.referralCommissions.findById(id);
      if (!c) return res.status(404).json({ error: 'Referral commission not found.' });
      return res.json({
        id: c.id,
        attributionId: c.attribution_id,
        referrerUserId: c.referrer_user_id,
        referredUserId: c.referred_user_id,
        qualifyingOrderId: c.qualifying_order_id,
        orderAmount: String(c.order_amount),
        orderCurrency: c.order_currency,
        commissionRate: String(c.commission_rate),
        commissionAmount: String(c.commission_amount),
        status: c.status,
        createdAt: c.created_at,
        paidAt: c.paid_at,
        paidBy: c.paid_by,
        payoutReference: c.payout_reference,
        payoutNote: c.payout_note,
        voidedAt: c.voided_at,
        voidedBy: c.voided_by,
        voidedReason: c.voided_reason,
      });
    } catch (err) {
      console.error('[admin/referrals] detail failed', { code: err?.code || undefined });
      return res.status(500).json({ error: 'Failed to load referral.' });
    }
  });

  // ---- Admin: mark commission paid (idempotent) ----
  app.post('/api/admin/referrals/:id/mark-paid', requireAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid referral id.' });
      }
      const existing = await repos.referralCommissions.findById(id);
      if (!existing) return res.status(404).json({ error: 'Referral commission not found.' });

      // Idempotent: already paid -> return the row unchanged.
      if (existing.status === 'paid') {
        return res.json({ ok: true, idempotent: true, commission: existing });
      }
      if (existing.status === 'voided') {
        return res.status(409).json({ error: 'Cannot mark a voided commission as paid. Restore to pending first.' });
      }

      const payoutReference = req.body?.payoutReference ? String(req.body.payoutReference).slice(0, 255) : null;
      const payoutNote = req.body?.payoutNote ? String(req.body.payoutNote).slice(0, 2000) : null;

      const updated = await repos.referralCommissions.markPaid(id, {
        paidBy: req.adminUser.id,
        payoutReference,
        payoutNote,
      });

      await repos.audit.record('REFERRAL_COMMISSION_PAID', {
        actorUserId: req.adminUser.id,
        targetUserId: existing.referrer_user_id,
        metadata: {
          commissionId: id,
          payoutReference: payoutReference || null,
          hasNote: !!payoutNote,
        },
      });

      return res.json({ ok: true, idempotent: false, commission: updated });
    } catch (err) {
      console.error('[admin/referrals] mark-paid failed', { code: err?.code || undefined });
      return res.status(500).json({ error: 'Failed to mark commission paid.' });
    }
  });

  // ---- Admin: void commission (pending or paid -> voided) ----
  app.post('/api/admin/referrals/:id/void', requireAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid referral id.' });
      }
      const existing = await repos.referralCommissions.findById(id);
      if (!existing) return res.status(404).json({ error: 'Referral commission not found.' });
      if (existing.status === 'voided') {
        return res.json({ ok: true, idempotent: true, commission: existing });
      }

      const reason = req.body?.reason ? String(req.body.reason).slice(0, 255) : null;
      const updated = await repos.referralCommissions.markVoided(id, {
        voidedBy: req.adminUser.id,
        reason,
      });

      await repos.audit.record('REFERRAL_COMMISSION_VOIDED', {
        actorUserId: req.adminUser.id,
        targetUserId: existing.referrer_user_id,
        metadata: { commissionId: id, reason: reason || null },
      });

      return res.json({ ok: true, idempotent: false, commission: updated });
    } catch (err) {
      console.error('[admin/referrals] void failed', { code: err?.code || undefined });
      return res.status(500).json({ error: 'Failed to void commission.' });
    }
  });

  // ---- Superadmin only: restore voided -> pending ----
  app.post('/api/admin/referrals/:id/restore-pending', requireAdmin, requireSuperAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (!Number.isFinite(id) || id <= 0) {
        return res.status(400).json({ error: 'Invalid referral id.' });
      }
      const existing = await repos.referralCommissions.findById(id);
      if (!existing) return res.status(404).json({ error: 'Referral commission not found.' });
      if (existing.status === 'pending') {
        return res.json({ ok: true, idempotent: true, commission: existing });
      }
      if (existing.status === 'paid') {
        return res.status(409).json({ error: 'Cannot restore a paid commission. Void first if needed.' });
      }

      const updated = await repos.referralCommissions.restorePending(id);

      await repos.audit.record('REFERRAL_COMMISSION_RESTORED', {
        actorUserId: req.adminUser.id,
        targetUserId: existing.referrer_user_id,
        metadata: { commissionId: id },
      });

      return res.json({ ok: true, idempotent: false, commission: updated });
    } catch (err) {
      console.error('[admin/referrals] restore failed', { code: err?.code || undefined });
      return res.status(500).json({ error: 'Failed to restore commission.' });
    }
  });

  // Expose trial helpers for integration tests ONLY.
  app.__trialHelpersForTests = {
    claimTrialForUser,
    finalizeVerifiedOrder,
    calculateExpiryDate: require('./config').calculateExpiryDate,
    TRIAL_DURATION_HOURS: require('./config').TRIAL_DURATION_HOURS,
    repos,
    sessions,
    auth,
  };

  return app;
}

module.exports = { createApp };
