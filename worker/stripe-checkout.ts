import type { Env, SessionUser } from './env';
import { timingSafeEqualStrings } from './auth';
import { PLANS } from '../lib/plan-finder';
import { hasCard } from '../lib/plan-controls';
import { readPlanControl } from './plan-controls';

const TAG = 'steavpn-card-v1';
const CHECKOUT_HOST = 'checkout.stripe.com';
const object = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const string = (v: unknown) => typeof v === 'string' ? v : '';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sessionId = /^cs_(?:test|live)_[A-Za-z0-9]+$/;
const intentId = /^pi_[A-Za-z0-9_]+$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const encode = (s: string) => new TextEncoder().encode(s);

export function stripeConfigured(env: Env): boolean {
  const mode = env.STRIPE_CARD_MODE;
  const key = env.STRIPE_SECRET_KEY ?? '';
  const signing = env.STRIPE_WEBHOOK_SECRET ?? '';
  // Test mode cannot accept payments through the production site's Worker.
  const site = (env.SITE_URL ?? 'https://steavpn.stea.africa').replace(/\/+$/, '');
  return env.STRIPE_CARD_CHECKOUT_ENABLED === '1' && /^whsec_\S+$/.test(signing) &&
    ((mode === 'live' && /^(?:sk|rk)_live_\S+$/.test(key)) ||
     (mode === 'test' && /^(?:sk|rk)_test_\S+$/.test(key) && site !== 'https://steavpn.stea.africa'));
}

export function stripePlan(planId: string) {
  const plan = PLANS.find(p => p.id === planId && p.status === 'manual' && p.productId && p.priceCny !== undefined);
  if (!plan || !Number.isSafeInteger(Math.round(plan.priceCny! * 100)) || plan.priceCny! <= 0) return null;
  return { id: plan.id, name: plan.title, zhName: plan.zhTitle, amount: Math.round(plan.priceCny! * 100), currency: 'cny' };
}

export async function createStripeCheckout(env: Env, user: SessionUser, planId: string, locale: string, expectedAmount?: number): Promise<string> {
  if (!stripeConfigured(env)) throw new Error('STRIPE_DISABLED');
  const plan = stripePlan(planId);
  const current=await readPlanControl(env,planId);
  if (!plan || !current || !hasCard(current.mode) || !emailPattern.test(user.email)) throw new Error('UNKNOWN_PLAN');
  if ((current.revision>0 || expectedAmount!==undefined) && expectedAmount!==current.amountMinor) throw new Error('PRICE_CHANGED');
  plan.amount=current.amountMinor;
  const reference = crypto.randomUUID();
  const site = (env.SITE_URL ?? 'https://steavpn.stea.africa').replace(/\/+$/, '');
  await env.DB.prepare(`INSERT INTO stripe_checkout_sessions (id,user_id,email,plan_code,plan_name,amount_minor,currency) VALUES (?,?,?,?,?,?,?)`)
    .bind(reference,user.id,user.email.toLowerCase(),plan.id,plan.name,plan.amount,plan.currency).run();
  const form = new URLSearchParams({
    mode: 'payment',
    'payment_method_types[0]': 'card',
    'line_items[0][quantity]': '1',
    'line_items[0][price_data][currency]': plan.currency,
    'line_items[0][price_data][unit_amount]': String(plan.amount),
    'line_items[0][price_data][product_data][name]': `STEA VPN – ${locale === 'zh-CN' ? plan.zhName : plan.name}`,
    'line_items[0][price_data][product_data][description]': locale === 'zh-CN' ? '一次性 VPN 套餐付款，确认后人工交付。' : 'One-time VPN access payment. Manually delivered after confirmation.',
    customer_email: user.email,
    client_reference_id: reference,
    'metadata[integration]': TAG,
    'metadata[order_reference]': reference,
    'payment_intent_data[metadata][integration]': TAG,
    'payment_intent_data[metadata][order_reference]': reference,
    locale: locale === 'zh-CN' ? 'zh' : 'en',
    success_url: `${site}/success/?payment=stripe`,
    cancel_url: `${site}/pricing/?match=1&plan=${encodeURIComponent(plan.id)}`,
    expires_at: String(Math.floor(Date.now()/1000)+60*60),
  });
  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Idempotency-Key': `steavpn-${reference}` },
    body: form,
  });
  if (!response.ok) throw new Error('STRIPE_SESSION_REJECTED');
  const session = object(await response.json());
  const id = string(session.id);
  const url = new URL(string(session.url));
  const expectedPrefix = env.STRIPE_CARD_MODE === 'live' ? 'cs_live_' : 'cs_test_';
  if (!sessionId.test(id) || !id.startsWith(expectedPrefix) || url.protocol !== 'https:' || url.hostname !== CHECKOUT_HOST) throw new Error('INVALID_STRIPE_SESSION');
  const saved = await env.DB.prepare('UPDATE stripe_checkout_sessions SET session_id=? WHERE id=? AND session_id IS NULL').bind(id,reference).run();
  if (saved.meta?.changes !== 1) throw new Error('STRIPE_SESSION_NOT_SAVED');
  return url.toString();
}

export async function verifyStripeWebhook(secret: string, signature: string, raw: string, now = Date.now()): Promise<boolean> {
  if (!secret || !signature || signature.length > 4096) return false;
  const pieces = signature.split(',').map(p => p.trim().split('='));
  const timestamps = pieces.filter(p=>p[0]==='t');
  if (timestamps.length !== 1 || !/^\d+$/.test(timestamps[0][1]??'')) return false;
  const timestamp = timestamps[0][1];
  const ts = Number(timestamp);
  if (!Number.isSafeInteger(ts) || Math.abs(now/1000-ts)>300) return false;
  const key = await crypto.subtle.importKey('raw',encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC',key,encode(`${timestamp}.${raw}`)));
  const expected = Array.from(mac,b=>b.toString(16).padStart(2,'0')).join('');
  return pieces.some(([version,value]) => version==='v1' && /^[0-9a-f]{64}$/i.test(value??'') && timingSafeEqualStrings(value.toLowerCase(),expected));
}

interface CheckoutRow { id:string; user_id:string; email:string; plan_code:string; plan_name:string; amount_minor:number; currency:string; session_id:string|null; payment_intent_id:string|null; }
export type StripeWebhookResult = 'ignored'|'paid'|'duplicate'|'mismatch'|'review';
export async function recordStripePayment(env: Env, event: unknown): Promise<StripeWebhookResult> {
  const e=object(event);
  if (e.livemode !== (env.STRIPE_CARD_MODE==='live')) return 'mismatch';
  if (e.type==='charge.refunded'||e.type==='charge.dispute.created') {
    const charge=object(object(e.data).object);
    const pi=string(charge.payment_intent);
    if (!intentId.test(pi)) return 'ignored';
    // Ignore unrelated Stripe payments from the same merchant account. Refund/dispute
    // events may precede Checkout completion, so preserve a review only for a known order.
    const known=await env.DB.prepare('SELECT id FROM stripe_checkout_sessions WHERE payment_intent_id=?').bind(pi).first<{id:string}>();
    if (!known) {
      // A signed charge's PaymentIntent carries our integration tag; retrieve it
      // only when a refund/dispute cannot yet be matched locally.
      if (!env.STRIPE_SECRET_KEY) throw new Error('STRIPE_REVIEW_RETRY');
      const response=await fetch('https://api.stripe.com/v1/payment_intents/'+encodeURIComponent(pi),{headers:{Authorization:`Bearer ${env.STRIPE_SECRET_KEY}`}});
      if (!response.ok) throw new Error('STRIPE_REVIEW_RETRY');
      const intent=object(await response.json());
      const md=object(intent.metadata);
      if (intent.id!==pi||md.integration!==TAG||!uuid.test(string(md.order_reference))) return 'ignored';
      const row=await env.DB.prepare('SELECT id FROM stripe_checkout_sessions WHERE id=?').bind(md.order_reference).first<{id:string}>();
      if (!row) return 'ignored';
    }
    const reason=e.type==='charge.refunded'&&charge.refunded===true?'refunded':'payment_review';
    const results=await env.DB.batch([
      env.DB.prepare(`INSERT INTO stripe_payment_reviews (payment_intent_id,reason) VALUES (?,?) ON CONFLICT(payment_intent_id) DO UPDATE SET reason=CASE WHEN stripe_payment_reviews.reason='refunded' THEN 'refunded' ELSE excluded.reason END`).bind(pi,reason),
      env.DB.prepare(`UPDATE orders SET status=(SELECT reason FROM stripe_payment_reviews WHERE payment_intent_id=?),updated_at=datetime('now') WHERE id=?`).bind(pi,'stripe_'+pi),
    ]);
    if (results.some(r=>!r.success)) throw new Error('STRIPE_REVIEW_RETRY');
    return 'review';
  }
  if (e.type !== 'checkout.session.completed' && e.type !== 'checkout.session.async_payment_succeeded') return 'ignored';
  const s=object(object(e.data).object);
  const md=object(s.metadata);
  if (md.integration !== TAG) return 'ignored';
  const reference=string(md.order_reference);
  const id=string(s.id), pi=string(s.payment_intent);
  if (!uuid.test(reference) || s.client_reference_id!==reference || !sessionId.test(id) || !intentId.test(pi) || s.mode!=='payment' || s.status!=='complete') return 'mismatch';
  if (s.payment_status!=='paid') return 'ignored';
  const row=await env.DB.prepare('SELECT * FROM stripe_checkout_sessions WHERE id=?').bind(reference).first<CheckoutRow>();
  if (!row || row.session_id!==id || s.amount_total!==row.amount_minor || s.currency!==row.currency || !Number.isSafeInteger(row.amount_minor) || row.amount_minor<=0 || (row.payment_intent_id&&row.payment_intent_id!==pi)) return 'mismatch';
  const user=await env.DB.prepare('SELECT id,email FROM users WHERE id=?').bind(row.user_id).first<{id:string;email:string}>();
  if (!user || user.email.toLowerCase()!==row.email) return 'mismatch';
  const orderId=`stripe_${pi}`;
  const results=await env.DB.batch([
    env.DB.prepare(`INSERT INTO orders (id,user_id,email,plan_code,plan_name,vpn_link,status,amount_cents,currency,dodo_payment_id) VALUES (?,?,?,?,?,NULL,COALESCE((SELECT reason FROM stripe_payment_reviews WHERE payment_intent_id=?),'paid'),?,?,NULL) ON CONFLICT(id) DO NOTHING`)
      .bind(orderId,row.user_id,row.email,row.plan_code,row.plan_name,pi,row.amount_minor,row.currency.toUpperCase()),
    env.DB.prepare(`UPDATE stripe_checkout_sessions SET payment_intent_id=?, paid_at=COALESCE(paid_at,datetime('now')) WHERE id=? AND (payment_intent_id IS NULL OR payment_intent_id=?)`).bind(pi,row.id,pi),
  ]);
  if (results.some(r=>!r.success)) throw new Error('STRIPE_RECORD_FAILED');
  return results[0].meta?.changes===1?'paid':'duplicate';
}
