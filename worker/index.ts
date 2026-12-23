import bcrypt from 'bcryptjs';
import type { Env, SessionUser } from './env';
import {
  DEVICE_COOKIE,
  DEVICE_TTL_SECONDS,
  clearDeviceCookie,
  clearSessionCookie,
  createSessionToken,
  deviceCookie,
  getSession,
  parseCookies,
  randomTokenHex,
  sessionCookie,
  sha256Hex,
  timingSafeEqualStrings,
} from './auth';
import { sendOtpEmail, sendPasswordResetEmail } from './email';
import { CheckoutNotConfiguredError, DODO_PRODUCTS, createCheckoutUrl, verifyDodoWebhook } from './dodo';
import { handleAdminApi, hasAdminSession } from './admin';
import { stripeConfigured, stripePlan, createStripeCheckout, verifyStripeWebhook, recordStripePayment } from './stripe-checkout';
import { readPlanControls, readPlanControl } from './plan-controls';
import { readGuideVideos,streamGuideVideo } from './guide-videos';
import { customerClimaxLogin } from './climax-stock';
import { liveBasePlans } from '../lib/plan-controls';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function json(data: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = (await request.json()) as unknown;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
    return body as Record<string, unknown>;
  } catch {
    return null;
  }
}

function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeEmail(value: unknown): string {
  return str(value).toLowerCase();
}

function siteUrl(env: Env): string {
  return (env.SITE_URL || 'https://steavpn.stea.africa').replace(/\/+$/, '');
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  created_at: string;
  email_verified?: number;
}

interface OrderRow {
  id: string;
  plan_name: string;
  plan_code: string | null;
  vpn_link: string | null;
  status: string;
  created_at: string;
  amount_cents: number | null;
  currency: string | null;
}

const OTP_TTL_MS = 10 * 60 * 1000;

function generateOtp(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  return String(bytes[0] % 1_000_000).padStart(6, '0');
}

async function issueOtp(env: Env, email: string): Promise<boolean> {
  const code = generateOtp();
  const expiresAt = Date.now() + OTP_TTL_MS;
  await env.DB.prepare(
    `INSERT INTO otp_codes (email, code, expires_at) VALUES (?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET code = excluded.code, expires_at = excluded.expires_at`,
  )
    .bind(email, code, expiresAt)
    .run();
  return sendOtpEmail(env, email, code);
}

function jsonWithCookies(data: unknown, status: number, cookies: string[]): Response {
  const headers = new Headers({ 'Content-Type': 'application/json; charset=utf-8' });
  for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  return new Response(JSON.stringify(data), { status, headers });
}

/**
 * Resolve the remembered-device cookie to a user id.
 * Returns null when the cookie is missing, unknown, revoked or expired.
 */
async function getTrustedDeviceUserId(env: Env, request: Request): Promise<string | null> {
  const token = parseCookies(request.headers.get('cookie'))[DEVICE_COOKIE];
  if (!token) return null;
  try {
    const tokenHash = await sha256Hex(token);
    const row = await env.DB.prepare(
      `SELECT user_id, expires_at FROM trusted_devices
        WHERE token_hash = ? AND revoked_at IS NULL`,
    )
      .bind(tokenHash)
      .first<{ user_id: string; expires_at: number }>();
    if (!row) return null;
    if (Number(row.expires_at) <= Date.now()) {
      // Expired: clean it up so the row cannot be revived.
      await env.DB.prepare('DELETE FROM trusted_devices WHERE token_hash = ?').bind(tokenHash).run();
      return null;
    }
    await env.DB.prepare(
      "UPDATE trusted_devices SET last_used_at = datetime('now') WHERE token_hash = ?",
    )
      .bind(tokenHash)
      .run();
    return row.user_id;
  } catch {
    // Table missing / transient DB error: behave as "no remembered device"
    // instead of failing the auth request outright.
    return null;
  }
}

/** Mint a remembered-device token; only its hash is persisted. */
async function createTrustedDevice(env: Env, userId: string): Promise<string | null> {
  try {
    const token = randomTokenHex(32);
    const tokenHash = await sha256Hex(token);
    await env.DB.prepare(
      'INSERT INTO trusted_devices (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    )
      .bind(tokenHash, userId, Date.now() + DEVICE_TTL_SECONDS * 1000)
      .run();
    return deviceCookie(token);
  } catch {
    // Never block a successful login because the device could not be
    // remembered; the user simply gets the OTP next time.
    return null;
  }
}

/** Security events (e.g. password reset) revoke every remembered device. */
async function revokeAllTrustedDevices(env: Env, userId: string): Promise<void> {
  await env.DB.prepare(
    "UPDATE trusted_devices SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL",
  )
    .bind(userId)
    .run();
}

async function revokeCurrentTrustedDevice(env: Env, request: Request): Promise<void> {
  const token = parseCookies(request.headers.get('cookie'))[DEVICE_COOKIE];
  if (!token) return;
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare('DELETE FROM trusted_devices WHERE token_hash = ?').bind(tokenHash).run();
}

async function handleSignup(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const email = normalizeEmail(body.email);
  const password = str(body.password);
  if (!EMAIL_RE.test(email) || email.length > 254) return json({ error: 'Please enter a valid email address.' }, 400);
  if (password.length < 8 || password.length > 72 || new TextEncoder().encode(password).length > 72) {
    return json({ error: 'Password must be between 8 and 72 characters.' }, 400);
  }

  const existing = await env.DB.prepare('SELECT id, email_verified FROM users WHERE lower(email) = lower(?)').bind(email).first<{id:string;email_verified:number}>();
  if (existing && Number(existing.email_verified) !== 0) {
    return json({ error: 'An account with this email already exists.' }, 409);
  }

  // Never store a password chosen by someone who has not proved ownership
  // of the email. An unverified placeholder permits resend and recovery.
  if (!existing) {
    const unusableHash = await bcrypt.hash(crypto.randomUUID(), 10);
    await env.DB.prepare(
      'INSERT INTO users (id, email, password_hash, email_verified) VALUES (?, ?, ?, 0) ON CONFLICT(email) DO NOTHING',
    ).bind(crypto.randomUUID(), email, unusableHash).run();
  }

  const sent = await issueOtp(env, email);
  if (!sent) return json({ error: 'Unable to send your login code. Please try again.' }, 502);
  return json({ otp_required: true, email }, 200);
}

async function handleLogin(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const email = normalizeEmail(body.email);
  const password = str(body.password);
  if (!EMAIL_RE.test(email) || !password) return json({ error: 'Invalid email or password.' }, 401);

  // SELECT * keeps this resilient if the email_verified column has not been
  // migrated yet (missing column => treated as verified).
  const user = await env.DB.prepare('SELECT * FROM users WHERE lower(email) = ?')
    .bind(email)
    .first<UserRow>();
  if (!user || Number(user.email_verified) === 0) return json({ error: 'Invalid email or password.' }, 401);

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) return json({ error: 'Invalid email or password.' }, 401);

  // Password is correct: sign in immediately. No OTP for returning users.
  const token = await createSessionToken(env.AUTH_SECRET, { id: user.id, email: user.email });
  const cookies = [sessionCookie(token)];

  // "Remember this device" (default on) keeps a 30-day trusted session so a
  // returning browser can be re-authenticated silently by /api/auth/me.
  const rememberDevice = body.rememberDevice !== false;
  await revokeCurrentTrustedDevice(env, request).catch(() => {});
  if (rememberDevice) {
    const deviceCookieValue = await createTrustedDevice(env, user.id);
    if (deviceCookieValue) cookies.push(deviceCookieValue);
  } else {
    cookies.push(clearDeviceCookie());
  }

  return jsonWithCookies(
    { user: { id: user.id, email: user.email }, otp_required: false },
    200,
    cookies,
  );
}

/**
 * Zero-friction sign-in: customers are pre-provisioned in the admin panel, so
 * the only credential is the email address. The account may exist only in
 * `customers` (never signed in before) or already in `users`.
 */
async function handleRequestCode(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const email = normalizeEmail(body.email);
  if (!EMAIL_RE.test(email)) return json({ error: 'Please enter a valid email address.' }, 400);

  const account = await env.DB.prepare(
    'SELECT id FROM users WHERE lower(email) = lower(?)',
  )
    .bind(email)
    .first<{ id: string }>();

  const customer = account
    ? null
    : await env.DB.prepare('SELECT id FROM customers WHERE lower(email) = lower(?)')
        .bind(email)
        .first<{ id: string }>();

  if (!account && !customer) {
    return json({ error: 'No account found. Please contact support.' }, 404);
  }

  const sent = await issueOtp(env, email);
  if (!sent) {
    return json({ error: 'Unable to send your login code. Please try again.' }, 502);
  }
  return json({ otp_required: true, email }, 200);
}

async function handleVerifyOtp(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const email = normalizeEmail(body.email);
  const code = str(body.code);
  const chosenPassword = typeof body.password === 'string' ? str(body.password) : undefined;
  if (chosenPassword !== undefined && (chosenPassword.length < 8 || chosenPassword.length > 72 || new TextEncoder().encode(chosenPassword).length > 72)) return json({ error: 'Password must be between 8 and 72 characters.' }, 400);
  if (!EMAIL_RE.test(email) || !/^\d{6}$/.test(code)) {
    return json({ error: 'Invalid or expired code.' }, 401);
  }

  const row = await env.DB.prepare(
    'SELECT code, expires_at FROM otp_codes WHERE email = ?',
  )
    .bind(email)
    .first<{ code: string; expires_at: number }>();
  if (!row || !timingSafeEqualStrings(row.code, code) || Number(row.expires_at) < Date.now()) {
    return json({ error: 'Invalid or expired code.' }, 401);
  }

  const consumed = await env.DB.prepare('DELETE FROM otp_codes WHERE email = ? AND code = ? AND expires_at = ?').bind(email,row.code,row.expires_at).run();
  if (!consumed.meta.changes) return json({ error: 'Invalid or expired code.' }, 401);

  let user = await env.DB.prepare('SELECT * FROM users WHERE lower(email) = lower(?)')
    .bind(email)
    .first<UserRow>();

  if (!user) {
    // First verified sign-in for an admin-provisioned customer. If they
    // don't choose a password, retain passwordless email-code sign-in.
    const newId = crypto.randomUUID();
    const verifiedHash = await bcrypt.hash(chosenPassword ?? crypto.randomUUID(), 10);
    try {
      await env.DB.prepare(
        'INSERT INTO users (id, email, password_hash, email_verified) VALUES (?, ?, ?, 1)',
      )
        .bind(newId, email, verifiedHash)
        .run();
    } catch {
      return json({ error: 'Unable to complete sign-in. Please try again.' }, 500);
    }
    user = { id: newId, email } as UserRow;
  }

  // Discard any pre-verification legacy password. The only password that
  // activates an unverified account is supplied with a valid, consumed OTP.
  if (Number(user.email_verified) === 0) {
    const verifiedHash = await bcrypt.hash(chosenPassword ?? crypto.randomUUID(), 10);
    await env.DB.prepare('UPDATE users SET password_hash = ?, email_verified = 1 WHERE id = ? AND email_verified = 0')
      .bind(verifiedHash, user.id).run();
  }

  const token = await createSessionToken(env.AUTH_SECRET, { id: user.id, email: user.email });
  const cookies = [sessionCookie(token)];

  // "Remember this device" defaults to ON. When declined, no persistent
  // device token is stored, so the next sign-in requires an OTP again.
  const rememberDevice = body.rememberDevice !== false;
  if (rememberDevice) {
    const deviceCookieValue = await createTrustedDevice(env, user.id);
    if (deviceCookieValue) cookies.push(deviceCookieValue);
  } else {
    // User explicitly declined: forget this browser so an older token cannot
    // silently sign them back in next time.
    await revokeCurrentTrustedDevice(env, request).catch(() => {});
    cookies.push(clearDeviceCookie());
  }

  return jsonWithCookies(
    { user: { id: user.id, email: user.email }, trusted_device: rememberDevice },
    200,
    cookies,
  );
}

async function handleResendOtp(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const email = normalizeEmail(body.email);
  if (!EMAIL_RE.test(email)) return json({ error: 'Please enter a valid email address.' }, 400);

  const account = await env.DB.prepare('SELECT id FROM users WHERE lower(email) = lower(?)')
    .bind(email)
    .first<{ id: string }>();
  const customer = account
    ? null
    : await env.DB.prepare('SELECT id FROM customers WHERE lower(email) = lower(?)')
        .bind(email)
        .first<{ id: string }>();
  if (account || customer) {
    const sent = await issueOtp(env, email);
    if (!sent) return json({ error: 'Unable to send your login code. Please try again.' }, 502);
  }
  return json({ ok: true });
}

async function handleMe(request: Request, env: Env): Promise<Response> {
  const session = await getSession(env, request);
  if (session) {
    const user = await env.DB.prepare('SELECT id, email, created_at FROM users WHERE id = ?')
      .bind(session.id)
      .first<{ id: string; email: string; created_at: string }>();
    if (user) return json({ user: { ...user, role: 'customer' } });
  }

  // No valid session cookie — a remembered device can silently re-establish
  // one, so returning users never see the OTP screen again.
  const deviceUserId = await getTrustedDeviceUserId(env, request);
  if (deviceUserId) {
    const user = await env.DB.prepare('SELECT id, email, created_at FROM users WHERE id = ?')
      .bind(deviceUserId)
      .first<{ id: string; email: string; created_at: string }>();
    if (user) {
      const token = await createSessionToken(env.AUTH_SECRET, { id: user.id, email: user.email });
      return jsonWithCookies({ user: { ...user, role: 'customer' } }, 200, [sessionCookie(token)]);
    }
  }
  return json({ error: 'Not authenticated.' }, 401);
}

async function handleLogout(request: Request, env: Env): Promise<Response> {
  // Logging out must also forget this device, otherwise the next sign-in
  // would skip the OTP via the remembered-device cookie.
  await revokeCurrentTrustedDevice(env, request).catch(() => {});
  return jsonWithCookies({ ok: true }, 200, [clearSessionCookie(), clearDeviceCookie()]);
}

async function handleOrders(request: Request, env: Env): Promise<Response> {
  const session = await getSession(env, request);
  if (!session) return json({ error: 'Not authenticated.' }, 401);
  const { results } = await env.DB.prepare(
    `SELECT o.id, o.plan_name, o.plan_code, o.vpn_link, o.supplier_id, o.access_method, o.status, o.created_at,
            o.amount_cents, o.currency,
            (SELECT c.due_date FROM customers c
              WHERE lower(c.email) = lower(o.email)
              ORDER BY c.created_at DESC LIMIT 1) AS due_date
       FROM orders o
      WHERE lower(o.email) = ?
      ORDER BY o.created_at DESC`,
  )
    .bind(session.email.toLowerCase())
    .all<OrderRow & { due_date: string | null }>();
  return json({ orders: results },200,{'Cache-Control':'no-store'});
}

/**
 * The signed-in customer's plan, read from the admin-managed `customers`
 * table. Pre-provisioned accounts have no `orders` row, so the dashboard
 * must be able to resolve their plan straight from this record.
 */
async function handleMyPlan(request: Request, env: Env): Promise<Response> {
  const session = await getSession(env, request);
  if (!session) return json({ error: 'Not authenticated.' }, 401);
  const email = session.email.toLowerCase();

  const customer = await env.DB.prepare(
    `SELECT id, email, name, phone, plan_name, start_date, due_date, status, vpn_link, supplier_id, access_method
       FROM customers
      WHERE lower(email) = lower(?)
      ORDER BY created_at DESC
      LIMIT 1`,
  )
    .bind(email)
    .first<{
      id: string;
      email: string;
      name: string | null;
      phone: string | null;
      plan_name: string | null;
      start_date: string | null;
      due_date: string | null;
      status: string | null;
      vpn_link: string | null;
    }>();

  return json({ email: session.email, customer: customer ?? null },200,{'Cache-Control':'no-store'});
}

async function handleForgotPassword(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const email = normalizeEmail(body.email);
  if (!EMAIL_RE.test(email)) return json({ error: 'Please enter a valid email address.' }, 400);

  // Always answer ok to avoid email enumeration.
  const user = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string }>();
  if (user) {
    const token = randomTokenHex(32);
    const tokenHash = await sha256Hex(token);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    await env.DB.prepare(
      'INSERT INTO password_resets (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    )
      .bind(tokenHash, user.id, expiresAt)
      .run();
    const resetUrl = `${siteUrl(env)}/reset-password/?token=${token}`;
    await sendPasswordResetEmail(env, email, resetUrl);
  }
  return json({ ok: true });
}

async function handleResetPassword(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const token = str(body.token);
  const password = str(body.password);
  if (!token) return json({ error: 'This reset link is invalid or has expired.' }, 400);
  if (password.length < 8 || password.length > 72) {
    return json({ error: 'Password must be between 8 and 72 characters.' }, 400);
  }

  const tokenHash = await sha256Hex(token);
  const reset = await env.DB.prepare(
    `SELECT token_hash, user_id
       FROM password_resets
      WHERE token_hash = ?
        AND used_at IS NULL
        AND expires_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
  )
    .bind(tokenHash)
    .first<{ token_hash: string; user_id: string }>();
  if (!reset) return json({ error: 'This reset link is invalid or has expired.' }, 400);

  const passwordHash = await bcrypt.hash(password, 10);
  await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?')
    .bind(passwordHash, reset.user_id)
    .run();
  await env.DB.prepare(
    "UPDATE password_resets SET used_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE token_hash = ?",
  )
    .bind(tokenHash)
    .run();
  // Security event: a password reset invalidates every remembered device.
  await revokeAllTrustedDevices(env, reset.user_id).catch(() => {});
  return json({ ok: true });
}

async function handleStripeCheckout(request: Request, env: Env): Promise<Response> {
  const session = await getSession(env, request);
  if (!session) return json({ error: 'Please log in to complete your purchase.', login_required: true }, 401);
  if (!stripeConfigured(env) || (env.STRIPE_CARD_MODE==='test' && new URL(request.url).hostname==='steavpn.stea.africa')) return json({ error: 'Card checkout is not available.' }, 503);
  const origin = request.headers.get('origin');
  if (origin && origin !== new URL(request.url).origin) return json({ error: 'Invalid origin.' }, 403);
  const body = await readJson(request);
  const planId = str(body?.planId);
  if (!stripePlan(planId)) return json({ error: 'Unknown or unavailable plan.' }, 400);
  try { return json({ checkout_url: await createStripeCheckout(env, session, planId, str(body?.locale), typeof body?.expectedAmount==='number'?body.expectedAmount:undefined) }); }
  catch(e) { if(e instanceof Error&&['PRICE_CHANGED','UNKNOWN_PLAN'].includes(e.message))return json({error:'Plan changed. Refresh pricing before continuing.'},409);return json({ error: 'Unable to start card checkout. Please try again.' }, 502); }
}

async function handleStripeWebhook(request: Request, env: Env): Promise<Response> {
  // A paused checkout must keep accepting already-issued, signed payment events.
  if (!env.STRIPE_WEBHOOK_SECRET || !['live','test'].includes(env.STRIPE_CARD_MODE ?? '')) return json({ error: 'Webhook not configured.' }, 503);
  if (env.STRIPE_CARD_MODE === 'test' && new URL(request.url).hostname === 'steavpn.stea.africa') return json({ error: 'Test events disabled.' }, 403);
  const raw = await request.text();
  if (raw.length > 1000000 || !(await verifyStripeWebhook(env.STRIPE_WEBHOOK_SECRET, request.headers.get('stripe-signature') ?? '',raw))) return json({error:'Invalid webhook signature.'},401);
  let event:unknown;
  try { event=JSON.parse(raw); } catch { return json({error:'Invalid event.'},400); }
  try {
    const result=await recordStripePayment(env,event);
    if (result==='mismatch') return json({error:'Payment verification mismatch.'},400);
    return json({received:true});
  } catch { return json({error:'Payment recording failed; retry required.'},500); }
}

async function handleCreateCheckout(request: Request, env: Env): Promise<Response> {
  const session = await getSession(env, request);
  if (!session) {
    return json({ error: 'Please log in to complete your purchase.', login_required: true }, 401);
  }
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const productId = str(body.productId);
  if (!productId || !(productId in DODO_PRODUCTS)) {
    return json({ error: 'Unknown product.' }, 400);
  }
  const origin=request.headers.get('origin');if(origin&&origin!==new URL(request.url).origin)return json({error:'Invalid origin.'},403);
  try {
    const base=liveBasePlans.find(p=>p.productId===productId);
    const control=base&&await readPlanControl(env,base.id);
    if(!control||control.mode!=='legacy')return json({error:'Plan changed. Refresh pricing before continuing.'},409);
    const checkoutUrl = await createCheckoutUrl(env, productId, session.email);
    return json({ checkout_url: checkoutUrl });
  } catch (error) {
    if (error instanceof CheckoutNotConfiguredError) {
      return json({ error: 'Checkout is not configured yet.' }, 503);
    }
    console.error('[dodo] checkout session creation failed', error instanceof Error ? error.message : 'unknown');
    return json({ error: 'Unable to start checkout. Please try again.' }, 502);
  }
}

async function handleDodoWebhook(request: Request, env: Env): Promise<Response> {
  const secret = env.DODO_PAYMENTS_WEBHOOK_KEY;
  if (!secret) return json({ error: 'Webhook is not configured.' }, 503);

  const rawBody = await request.text();
  const valid = await verifyDodoWebhook(secret, request.headers, rawBody);
  if (!valid) return json({ error: 'Invalid webhook signature.' }, 401);

  let payload: Record<string, unknown> | null = null;
  try {
    const parsed = JSON.parse(rawBody) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>;
  } catch {
    payload = null;
  }

  const eventType = payload ? str(payload.type) : '';
  if (eventType === 'payment.succeeded') {
    const data = (payload?.data ?? {}) as Record<string, unknown>;
    const customer = (data.customer ?? {}) as Record<string, unknown>;
    const paymentId = str(data.payment_id ?? data.id);
    const email = normalizeEmail(customer.email);
    const productCart = Array.isArray(data.product_cart)
      ? (data.product_cart as Array<Record<string, unknown>>)
      : [];
    const productId = str(productCart[0]?.product_id ?? data.product_id);
    const planName = DODO_PRODUCTS[productId] || productId || 'Dodo payment';
    const amountCents = Number.isFinite(Number(data.total_amount))
      ? Math.trunc(Number(data.total_amount))
      : null;
    const currency = str(data.currency) || null;
    console.log(
      '[dodo-webhook] payment.succeeded',
      JSON.stringify({
        paymentId: paymentId || null,
        email: email || null,
        productId: productId || null,
        totalAmount: data.total_amount ?? null,
        currency,
      }),
    );

    if (paymentId && EMAIL_RE.test(email)) {
      const duplicate = await env.DB.prepare('SELECT id FROM orders WHERE dodo_payment_id = ?')
        .bind(paymentId)
        .first<{ id: string }>();
      if (duplicate) {
        console.log('[dodo-webhook] duplicate payment ignored', paymentId);
      } else {
        const user = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
          .bind(email)
          .first<{ id: string }>();
        await env.DB.prepare(
          `INSERT INTO orders (id, user_id, email, plan_code, plan_name, vpn_link, status, amount_cents, currency, dodo_payment_id)
           VALUES (?, ?, ?, ?, ?, NULL, 'paid', ?, ?, ?)`,
        )
          .bind(
            crypto.randomUUID(),
            user?.id ?? null,
            email,
            productId || null,
            planName,
            amountCents,
            currency,
            paymentId,
          )
          .run();
        console.log('[dodo-webhook] order created', JSON.stringify({ email, planName, paymentId }));
      }
    }
  } else {
    console.log('[dodo-webhook] event', eventType || 'unknown');
  }

  return json({ received: true });
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/api/admin' || url.pathname.startsWith('/api/admin/')) {
    return handleAdminApi(request, env, url);
  }
  const guideMatch=url.pathname.match(/^\/api\/guide-videos\/([a-z]+)\/?$/);
  if(guideMatch&&(request.method==='GET'||request.method==='HEAD'))return streamGuideVideo(env,guideMatch[1],request);
  const route = `${request.method} ${url.pathname.replace(/\/+$/, '')}`;
  switch (route) {
    case 'POST /api/auth/signup':
      return handleSignup(request, env);
    case 'POST /api/auth/login':
      return handleLogin(request, env);
    case 'POST /api/auth/request-code':
      return handleRequestCode(request, env);
    case 'POST /api/auth/verify-otp':
      return handleVerifyOtp(request, env);
    case 'POST /api/auth/resend-otp':
      return handleResendOtp(request, env);
    case 'GET /api/auth/me':
      return handleMe(request, env);
    case 'POST /api/auth/logout':
      return handleLogout(request, env);
    case 'POST /api/auth/forgot-password':
      return handleForgotPassword(request, env);
    case 'POST /api/auth/reset-password':
      return handleResetPassword(request, env);
    case 'GET /api/orders':
      return handleOrders(request, env);
    case 'GET /api/me/climax-login':
      return customerClimaxLogin(request,env);
    case 'GET /api/me/plan':
      return handleMyPlan(request, env);
    case 'GET /api/guide-videos':
      try{return json({videos:await readGuideVideos(env)},200,{'Cache-Control':'no-store'});}catch{return json({videos:[]},503,{'Cache-Control':'no-store'});}
    case 'GET /api/plan-controls':
      try{return json({plans:await readPlanControls(env)},200,{'Cache-Control':'no-store'});}catch{return json({error:'Pricing temporarily unavailable.'},503,{'Cache-Control':'no-store'});}
    case 'GET /api/payment-methods':
      return json({stripe_card:stripeConfigured(env)&&!(env.STRIPE_CARD_MODE==='test'&&url.hostname==='steavpn.stea.africa'),stripe_sandbox:stripeSandbox(env,url)},200,{'Cache-Control':'no-store'});
    case 'POST /api/stripe/create-checkout':
      return handleStripeCheckout(request, env);
    case 'POST /api/webhooks/stripe':
      return handleStripeWebhook(request,env);
    case 'POST /api/create-checkout':
      return handleCreateCheckout(request, env);
    case 'POST /api/webhooks/dodo':
      return handleDodoWebhook(request, env);
    default:
      return json({ error: 'Not found.' }, 404);
  }
}

function stripeSandbox(env: Env, url: URL): boolean {
  return env.STEA_STRIPE_SANDBOX === '1' && env.STRIPE_CARD_MODE === 'test' &&
    url.origin === 'https://steavpn-stripe-sandbox.kukumlangoni.workers.dev' &&
    env.SITE_URL === url.origin && !env.DODO_PAYMENTS_API_KEY && !env.DODO_PAYMENTS_WEBHOOK_KEY;
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      // Version previews must never reach production payment, auth, admin or database APIs.
      // The live custom domain is unchanged; staging can use the explicit flag as well.
      if (stripeSandbox(env,url)) {
        // Dedicated synthetic-data environment only. No existing checkout, admin,
        // supplier or production operations are exposed. All responses are noindex.
        const allowed = new Set(['GET /api/plan-controls','GET /api/payment-methods','GET /api/auth/me','POST /api/auth/login','POST /api/auth/verify-otp','POST /api/auth/logout','GET /api/orders','GET /api/me/plan','POST /api/stripe/create-checkout','POST /api/webhooks/stripe']);
        if (url.pathname.startsWith('/api/')) {
          const route=`${request.method} ${url.pathname.replace(/\/+$/, '')}`;
          const result=allowed.has(route)?await handleApi(request,env,url):json({error:'Sandbox route disabled.'},403);
          const response=new Response(result.body,result);
          response.headers.set('X-Robots-Tag','noindex, nofollow'); response.headers.set('Cache-Control','no-store');
          return response;
        }
        if(url.pathname==='/admin'||url.pathname.startsWith('/admin/')) return json({error:'Sandbox admin disabled.'},403,{'X-Robots-Tag':'noindex, nofollow'});
        const result=await env.ASSETS.fetch(request);
        const response=new Response(result.body,result);response.headers.set('X-Robots-Tag','noindex, nofollow');
        return response;
      }
      if (env.STEA_PREVIEW === '1' || url.hostname.endsWith('.workers.dev')) {
        if (url.pathname === '/api' || url.pathname.startsWith('/api/') || url.pathname === '/admin' || url.pathname.startsWith('/admin/') || url.pathname === '/dashboard' || url.pathname.startsWith('/dashboard/')) {
          return new Response(JSON.stringify({error:'Preview only: live account and checkout operations disabled.'}),{status:403,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Robots-Tag':'noindex, nofollow'}});
        }
        const asset=await env.ASSETS.fetch(request);
        const response=new Response(asset.body,asset);
        response.headers.set('X-Robots-Tag','noindex, nofollow');
        return response;
      }
      if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
        return await handleApi(request, env, url);
      }

      if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
        // Edge middleware: every /admin page except the login screen requires
        // a valid admin session cookie. Admin APIs independently enforce the
        // same check, so gating here only protects the HTML shell.
        const isLoginPage =
          url.pathname === '/admin/login' || url.pathname === '/admin/login/';
        if (!isLoginPage && !(await hasAdminSession(env, request))) {
          const loginUrl = new URL('/admin/login/', url);
          loginUrl.searchParams.set('next', url.pathname);
          return Response.redirect(loginUrl.toString(), 302);
        }
        const asset = await env.ASSETS.fetch(request);
        const response = new Response(asset.body, asset);
        response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        response.headers.set('X-Frame-Options', 'DENY');
        response.headers.set('X-Content-Type-Options', 'nosniff');
        response.headers.set('X-Robots-Tag', 'noindex, nofollow');
        return response;
      }

      if (url.pathname === '/dashboard' || url.pathname.startsWith('/dashboard/')) {
        // The Worker runs for dashboard routes: session is checked so the API
        // layer knows the visitor state, and pages are always served fresh.
        // The dashboard page renders the login/signup gate when logged out;
        // every data endpoint below independently requires the session cookie.
        await getSession(env, request);
        const asset = await env.ASSETS.fetch(request);
        const response = new Response(asset.body, asset);
        response.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0');
        response.headers.set('X-Frame-Options', 'DENY');
        response.headers.set('X-Content-Type-Options', 'nosniff');
        return response;
      }

      return await env.ASSETS.fetch(request);
    } catch (error) {
      console.error('[worker] unhandled error', error instanceof Error ? error.message : 'unknown');
      return json({ error: 'Internal error.' }, 500);
    }
  },
};

export default worker;

export type { SessionUser };
