import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import type { Env, D1PreparedStatement } from './env';
import { parseCookies, timingSafeEqualStrings } from './auth';
import { sendReminderEmail } from './email';
import { validSupplierMethod } from '../lib/vpn-suppliers';
import { climaxStockHandler,prepareClimaxCustomerReservation } from './climax-stock';
import { readSupplierOperations } from './supplier-operations';
import { parseSupplierOffers } from '../lib/admin/supplier-decisions';
import { readPlanControls, editPlanControl } from './plan-controls';
import { stripeConfigured } from './stripe-checkout';
import {readGuideVideos,writeGuideVideo} from './guide-videos';

export const ADMIN_COOKIE = 'stea_admin_session';
const ADMIN_TTL_SECONDS = 60 * 60 * 12;
const ADMIN_ISSUER = 'steavpn';
const ADMIN_AUDIENCE = 'steavpn-admin';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CUSTOMER_STATUSES = ['Active', 'Expired', 'Pending'];

function json(data: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      // Admin data is user-scoped and must never be served from a cache.
      'Cache-Control': 'no-store',
      ...headers,
    },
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

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

async function createAdminToken(secret: string): Promise<string> {
  return new SignJWT({ role: 'admin' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ADMIN_ISSUER)
    .setAudience(ADMIN_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime(`${ADMIN_TTL_SECONDS}s`)
    .sign(secretKey(secret));
}

async function verifyAdminToken(secret: string, token: string): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(token, secretKey(secret), {
      algorithms: ['HS256'],
      issuer: ADMIN_ISSUER,
      audience: ADMIN_AUDIENCE,
    });
    return payload.role === 'admin';
  } catch {
    return false;
  }
}

function adminCookie(token: string): string {
  return `${ADMIN_COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${ADMIN_TTL_SECONDS}`;
}

function clearAdminCookie(): string {
  return `${ADMIN_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export async function hasAdminSession(env: Env, request: Request): Promise<boolean> {
  if (!env.AUTH_SECRET) return false;
  const token = parseCookies(request.headers.get('cookie'))[ADMIN_COOKIE];
  if (!token) return false;
  return verifyAdminToken(env.AUTH_SECRET, token);
}

/**
 * Admin API gate: accepts the admin session cookie or the legacy
 * ADMIN_API_TOKEN bearer (kept for scripted use).
 */
async function requireAdmin(env: Env, request: Request): Promise<boolean> {
  if (await hasAdminSession(env, request)) return true;
  const authorization = request.headers.get('authorization') || '';
  const bearer = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length).trim() : '';
  const provided = bearer || (request.headers.get('x-admin-token') || '').trim();
  if (!provided || !env.ADMIN_API_TOKEN) return false;
  return timingSafeEqualStrings(provided, env.ADMIN_API_TOKEN);
}

interface AdminRow {
  id: string;
  password_hash: string;
  is_first_login: number;
}

async function getAdminRow(env: Env): Promise<AdminRow | null> {
  try {
    return await env.DB.prepare(
      'SELECT id, password_hash, is_first_login FROM admins LIMIT 1',
    ).first<AdminRow>();
  } catch {
    return null;
  }
}

interface CustomerRow {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  plan_name: string | null;
  start_date: string | null;
  due_date: string | null;
  status: string;
  vpn_link: string | null;
  supplier_id?: string | null;
  access_method?: 'link' | 'app';
  last_reminder_sent: string | null;
  notes: string | null;
  created_at: string;
}

interface OrderRow {
  id: string;
  email: string;
  plan_name: string;
  plan_code: string | null;
  vpn_link: string | null;
  supplier_id?: string | null;
  access_method?: 'link' | 'app';
  status: string;
  amount_cents: number | null;
  currency: string | null;
  dodo_payment_id: string | null;
  created_at: string;
}

function validatePassword(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 72) return 'Password must be 72 characters or fewer.';
  return null;
}

async function handleAdminStatus(request: Request, env: Env): Promise<Response> {
  const row = await getAdminRow(env);
  const setupRequired = !row || Number(row.is_first_login) === 1;
  const authenticated = await requireAdmin(env, request);
  return json({ setup_required: setupRequired, authenticated });
}

async function handleAdminSetup(request: Request, env: Env): Promise<Response> {
  if (!env.AUTH_SECRET) return json({ error: 'Admin auth is not configured.' }, 503);
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const password = str(body.password);
  const passwordError = validatePassword(password);
  if (passwordError) return json({ error: passwordError }, 400);

  const existing = await getAdminRow(env);
  if (existing && Number(existing.is_first_login) === 0) {
    return json({ error: 'Admin access is already configured. Please sign in.' }, 409);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await env.DB.prepare(
    `INSERT INTO admins (id, password_hash, is_first_login) VALUES ('admin', ?, 0)
     ON CONFLICT(id) DO UPDATE SET password_hash = excluded.password_hash, is_first_login = 0`,
  )
    .bind(passwordHash)
    .run();

  const token = await createAdminToken(env.AUTH_SECRET);
  return json({ ok: true }, 200, { 'Set-Cookie': adminCookie(token) });
}

async function handleAdminLogin(request: Request, env: Env): Promise<Response> {
  if (!env.AUTH_SECRET) return json({ error: 'Admin auth is not configured.' }, 503);
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const password = str(body.password);
  if (!password) return json({ error: 'Please enter your admin password.' }, 400);

  const row = await getAdminRow(env);
  if (!row) {
    return json({ error: 'Admin password is not configured yet.', setup_required: true }, 409);
  }
  const valid = await bcrypt.compare(password, row.password_hash);
  if (!valid) return json({ error: 'Incorrect password.' }, 401);

  const token = await createAdminToken(env.AUTH_SECRET);
  return json({ ok: true }, 200, { 'Set-Cookie': adminCookie(token) });
}

async function handleAdminChangePassword(request: Request, env: Env): Promise<Response> {
  if (!env.AUTH_SECRET) return json({ error: 'Admin auth is not configured.' }, 503);
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const currentPassword = str(body.current_password);
  const newPassword = str(body.new_password);
  const passwordError = validatePassword(newPassword);
  if (passwordError) return json({ error: passwordError }, 400);

  const row = await getAdminRow(env);
  if (!row) return json({ error: 'Admin password is not configured yet.', setup_required: true }, 409);
  const valid = await bcrypt.compare(currentPassword, row.password_hash);
  if (!valid) return json({ error: 'Current password is incorrect.' }, 401);

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await env.DB.prepare('UPDATE admins SET password_hash = ?, is_first_login = 0 WHERE id = ?')
    .bind(passwordHash, row.id)
    .run();

  const token = await createAdminToken(env.AUTH_SECRET);
  return json({ ok: true }, 200, { 'Set-Cookie': adminCookie(token) });
}

async function handleListCustomers(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    'SELECT * FROM customers ORDER BY created_at DESC LIMIT 500',
  ).all<CustomerRow>();
  return json({ customers: results });
}

function readCustomerFields(body: Record<string, unknown>): {
  fields: Record<string, string | null>;
  error?: string;
} {
  const fields: Record<string, string | null> = {};
  if ('email' in body) {
    const email = normalizeEmail(body.email);
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return { fields, error: 'A valid customer email is required.' };
    }
    fields.email = email;
  }
  if ('name' in body) fields.name = str(body.name) || null;
  if ('plan_name' in body) fields.plan_name = str(body.plan_name) || null;
  if ('start_date' in body) {
    const startDate = str(body.start_date);
    if (startDate && !DATE_RE.test(startDate)) return { fields, error: 'start_date must use YYYY-MM-DD.' };
    fields.start_date = startDate || null;
  }
  if ('due_date' in body) {
    const dueDate = str(body.due_date);
    if (dueDate && !DATE_RE.test(dueDate)) return { fields, error: 'due_date must use YYYY-MM-DD.' };
    fields.due_date = dueDate || null;
  }
  if ('status' in body) {
    const status = str(body.status);
    if (!CUSTOMER_STATUSES.includes(status)) {
      return { fields, error: 'status must be Active, Expired or Pending.' };
    }
    fields.status = status;
  }
  // Optional: an empty value simply clears the number.
  if ('phone' in body) fields.phone = str(body.phone) || null;
  if ('vpn_link' in body) fields.vpn_link = str(body.vpn_link) || null;
  if ('notes' in body) fields.notes = str(body.notes) || null;
  if ('supplier_id' in body || 'access_method' in body) {
    const supplier = str(body.supplier_id) || null;
    const method = str(body.access_method) || 'link';
    if ((method !== 'link' && method !== 'app') || !validSupplierMethod(supplier, method)) {
      return { fields, error: 'Select a valid supplier and delivery method.' };
    }
    if (method === 'app') {
      if (fields.vpn_link) return { fields, error: 'Do not place app credentials or links in the VPN link field.' };
      if (fields.status === 'Active' && body.manual_handoff_confirmed !== true) {
        return { fields, error: 'Confirm that the tested, authorized app account was delivered separately.' };
      }
      fields.vpn_link = null;
    }
    fields.supplier_id = supplier;
    fields.access_method = method;
  }
  return { fields };
}

/** Prepare a password write only when an authenticated administrator explicitly
 * supplies one. The customer edit and initial credential are committed together.
 * Never echo or cache the password; a blank field does not change an account. */
async function customerPasswordStatements(env: Env, email: string, body: Record<string,unknown>):
  Promise<{statements:D1PreparedStatement[];error?:string;status?:number}> {
  const password = typeof body.initial_password === 'string' ? body.initial_password.trim() : '';
  if (!password) return {statements:[]};
  if (password.length < 8 || password.length > 72 || new TextEncoder().encode(password).length > 72) {
    return {statements:[],error:'Initial password must be 8–72 characters (up to 72 UTF-8 bytes).',status:400};
  }
  const existing=await env.DB.prepare('SELECT id,email_verified FROM users WHERE lower(email)=lower(?)').bind(email).first<{id:string;email_verified:number}>();
  if(existing && Number(existing.email_verified)!==0 && body.replace_existing_password!==true){
    return {statements:[],error:'This email already has an account. Confirm password replacement or leave it blank.',status:409};
  }
  const hash=await bcrypt.hash(password,10);
  const userId=existing?.id??crypto.randomUUID();
  const save=existing
    ? env.DB.prepare('UPDATE users SET password_hash=?,email_verified=1 WHERE id=?').bind(hash,userId)
    : env.DB.prepare('INSERT INTO users(id,email,password_hash,email_verified) VALUES(?,?,?,1)').bind(userId,email,hash);
  return {statements:[
    save,
    env.DB.prepare("UPDATE trusted_devices SET revoked_at=datetime('now') WHERE user_id=? AND revoked_at IS NULL").bind(userId),
    env.DB.prepare('DELETE FROM password_resets WHERE user_id=?').bind(userId),
    env.DB.prepare('DELETE FROM otp_codes WHERE lower(email)=lower(?)').bind(email),
  ]};
}

async function handleCreateCustomer(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const { fields, error } = readCustomerFields(body);
  if (error) return json({ error }, 400);
  if (!fields.email) return json({ error: 'A valid customer email is required.' }, 400);
  if (fields.access_method === 'app' && (fields.status ?? 'Active') === 'Active') {
    if (body.manual_handoff_confirmed !== true || !fields.start_date || !fields.due_date || fields.due_date < fields.start_date) {
      return json({ error: 'Confirm manual delivery and the actual start and expiry dates.' }, 400);
    }
  }

  const passwordWrite=await customerPasswordStatements(env,String(fields.email),body);
  if(passwordWrite.error)return json({error:passwordWrite.error},passwordWrite.status);
  const id = crypto.randomUUID();
  const reservation=await prepareClimaxCustomerReservation(env,id,body,fields);
  if(reservation.error)return json({error:reservation.error},400);
  const insert = env.DB.prepare(
    `INSERT INTO customers (id, email, name, phone, plan_name, start_date, due_date, status, vpn_link, notes, supplier_id, access_method)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      fields.email,
      fields.name ?? null,
      fields.phone ?? null,
      fields.plan_name ?? null,
      fields.start_date ?? null,
      fields.due_date ?? null,
      fields.status ?? 'Active',
      fields.vpn_link ?? null,
      fields.notes ?? null,
      fields.supplier_id ?? null,
      fields.access_method ?? 'link',
    );
  if(passwordWrite.statements.length||reservation.statement){
    try{await env.DB.batch([insert,...passwordWrite.statements,...(reservation.statement?[reservation.statement]:[])]);}
    catch{if(reservation.statement)return json({error:'Account or reference already assigned; refresh inventory'},409);throw Error('Customer could not be saved');}
  }else await insert.run();

  const customer = await env.DB.prepare('SELECT * FROM customers WHERE id = ?')
    .bind(id)
    .first<CustomerRow>();
  return json({ customer }, 201);
}

async function handleUpdateCustomer(request: Request, env: Env, customerId: string): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const { fields, error } = readCustomerFields(body);
  if (error) return json({ error }, 400);
  const previous = await env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(customerId).first<CustomerRow>();
  if (!previous) return json({ error: 'Customer not found.' }, 404);
  const nextMethod = fields.access_method ?? previous.access_method ?? 'link';
  const nextSupplier = 'supplier_id' in fields ? fields.supplier_id : previous.supplier_id ?? null;
  if ((nextMethod !== 'link' && nextMethod !== 'app') || !validSupplierMethod(nextSupplier, nextMethod)) {
    return json({ error: 'Select a valid supplier and delivery method.' }, 400);
  }
  if (nextMethod === 'app') {
    if (fields.vpn_link) return json({ error: 'App credentials cannot be stored in the VPN link field.' }, 400);
    const nextStatus = fields.status ?? previous.status;
    const nextStart = 'start_date' in fields ? fields.start_date : previous.start_date;
    const nextDue = 'due_date' in fields ? fields.due_date : previous.due_date;
    const changesDelivery = previous.access_method !== 'app' || previous.supplier_id !== nextSupplier ||
      previous.status !== 'Active' || nextStart !== previous.start_date || nextDue !== previous.due_date;
    if (nextStatus === 'Active' && ((!nextStart || !nextDue || nextDue < nextStart) ||
      (changesDelivery && body.manual_handoff_confirmed !== true))) {
      return json({ error: 'Confirm manual delivery and the actual start and expiry dates.' }, 400);
    }
  }
  const keys = Object.keys(fields);
  if (keys.length === 0) return json({ error: 'No fields to update.' }, 400);

  const email=String(fields.email??previous.email);
  if(body.initial_password && email.toLowerCase()!==previous.email.toLowerCase())return json({error:'Save the corrected email before setting a password.'},400);
  const passwordWrite=await customerPasswordStatements(env,email,body);
  if(passwordWrite.error)return json({error:passwordWrite.error},passwordWrite.status);
  const assignments = keys.map((key) => `${key} = ?`).join(', ');
  const values = keys.map((key) => fields[key]);
  const update = env.DB.prepare(`UPDATE customers SET ${assignments} WHERE id = ?`).bind(...values,customerId);
  const [result] = passwordWrite.statements.length?await env.DB.batch([update,...passwordWrite.statements]):[await update.run()];
  if (Number(result.meta?.changes ?? 0) === 0) {
    return json({ error: 'Customer not found.' }, 404);
  }

  const customer = await env.DB.prepare('SELECT * FROM customers WHERE id = ?')
    .bind(customerId)
    .first<CustomerRow>();
  return json({ customer });
}

async function handleListOrders(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT id, email, plan_name, plan_code, vpn_link, supplier_id, access_method, status, amount_cents, currency, dodo_payment_id, created_at
       FROM orders
      ORDER BY created_at DESC
      LIMIT 200`,
  ).all<OrderRow>();
  return json({ orders: results });
}

async function handleCreateOrder(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const email = normalizeEmail(body.email);
  const planName = str(body.planName);
  const planCode = str(body.planCode) || null;
  const vpnLink = str(body.vpnLink) || null;
  const status = str(body.status) || 'paid';
  const currency = str(body.currency) || null;
  const dodoPaymentId = str(body.dodoPaymentId) || null;
  const amountCents = Number.isFinite(Number(body.amountCents)) ? Math.trunc(Number(body.amountCents)) : null;

  if (!EMAIL_RE.test(email)) return json({ error: 'A valid customer email is required.' }, 400);
  if (!planName) return json({ error: 'planName is required.' }, 400);
  if (dodoPaymentId) {
    const duplicate = await env.DB.prepare('SELECT id FROM orders WHERE dodo_payment_id = ?')
      .bind(dodoPaymentId)
      .first<{ id: string }>();
    if (duplicate) {
      return json({ error: 'An order with this Dodo payment id already exists.', orderId: duplicate.id }, 409);
    }
  }

  const user = await env.DB.prepare('SELECT id FROM users WHERE email = ?')
    .bind(email)
    .first<{ id: string }>();

  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO orders (id, user_id, email, plan_code, plan_name, vpn_link, status, amount_cents, currency, dodo_payment_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, user?.id ?? null, email, planCode, planName, vpnLink, status, amountCents, currency, dodoPaymentId)
    .run();

  return json(
    {
      order: {
        id,
        userId: user?.id ?? null,
        email,
        planName,
        planCode,
        vpnLink,
        status,
        amountCents,
        currency,
        dodoPaymentId,
      },
    },
    201,
  );
}

async function handleFulfillOrder(
  request: Request,
  env: Env,
  orderId: string,
): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const supplierId = str(body.supplier_id) || null;
  const method = str(body.access_method) || 'link';
  if ((method !== 'link' && method !== 'app') || !validSupplierMethod(supplierId, method)) {
    return json({ error: 'Select a valid supplier and delivery method.' }, 400);
  }
  const vpnLink = str(body.vpn_link) || null;
  if (method === 'app' && (vpnLink || body.manual_handoff_confirmed !== true)) {
    return json({ error: 'Confirm the tested, authorized app login was delivered separately. Do not put credentials in the link.' }, 400);
  }
  const startDate = str(body.start_date);
  const dueDate = str(body.due_date);
  if (method === 'link' && !vpnLink) return json({ error: 'A VPN link is required to fulfill this order.' }, 400);
  if (startDate && !DATE_RE.test(startDate)) return json({ error: 'start_date must use YYYY-MM-DD.' }, 400);
  if (dueDate && !DATE_RE.test(dueDate)) return json({ error: 'due_date must use YYYY-MM-DD.' }, 400);
  if (method === 'app' && (!startDate || !dueDate || dueDate < startDate)) {
    return json({ error: 'App access requires the confirmed start and expiry dates.' }, 400);
  }

  const order = await env.DB.prepare('SELECT * FROM orders WHERE id = ?')
    .bind(orderId)
    .first<OrderRow>();
  if (!order) return json({ error: 'Order not found.' }, 404);
  if (!['paid', 'delivered', 'fulfilled'].includes(order.status.toLowerCase())) {
    return json({ error: 'Only paid or previously fulfilled orders can be delivered.' }, 409);
  }

  const orderUpdate = env.DB.prepare("UPDATE orders SET vpn_link = ?, supplier_id = ?, access_method = ?, status = 'delivered' WHERE id = ?")
    .bind(vpnLink, supplierId, method, orderId);

  const email = order.email.toLowerCase();
  const existing = await env.DB.prepare(
    'SELECT * FROM customers WHERE lower(email) = ? ORDER BY created_at DESC LIMIT 1',
  )
    .bind(email)
    .first<CustomerRow>();

  let customerId: string;
  if (existing) {
    customerId = existing.id;
    const customerUpdate = env.DB.prepare(
      `UPDATE customers
          SET plan_name = ?, vpn_link = ?, start_date = ?, due_date = ?, status = 'Active', supplier_id = ?, access_method = ?
        WHERE id = ?`,
    )
      .bind(
        order.plan_name || existing.plan_name,
        vpnLink,
        startDate || existing.start_date,
        dueDate || existing.due_date,
        supplierId, method, customerId,
      );
    await env.DB.batch([orderUpdate, customerUpdate]);
  } else {
    customerId = crypto.randomUUID();
    const customerInsert = env.DB.prepare(
      `INSERT INTO customers (id, email, name, plan_name, start_date, due_date, status, vpn_link, supplier_id, access_method)
       VALUES (?, ?, NULL, ?, ?, ?, 'Active', ?, ?, ?)`,
    )
      .bind(customerId, email, order.plan_name, startDate || null, dueDate || null, vpnLink, supplierId, method);
    await env.DB.batch([orderUpdate, customerInsert]);
  }

  const [updatedOrder, customer] = await Promise.all([
    env.DB.prepare('SELECT * FROM orders WHERE id = ?').bind(orderId).first<OrderRow>(),
    env.DB.prepare('SELECT * FROM customers WHERE id = ?').bind(customerId).first<CustomerRow>(),
  ]);
  return json({ ok: true, order: updatedOrder, customer });
}

async function handleSendReminder(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (!body) return json({ error: 'Invalid request body.' }, 400);
  const customerId = str(body.customer_id);
  if (!customerId) return json({ error: 'customer_id is required.' }, 400);

  const customer = await env.DB.prepare('SELECT * FROM customers WHERE id = ?')
    .bind(customerId)
    .first<CustomerRow>();
  if (!customer) return json({ error: 'Customer not found.' }, 404);
  if (!EMAIL_RE.test(customer.email)) {
    return json({ error: 'This customer has no valid email address.' }, 400);
  }

  const sent = await sendReminderEmail(env, {
    to: customer.email,
    name: customer.name,
    planName: customer.plan_name,
    dueDate: customer.due_date,
  });
  if (!sent) {
    return json({ error: 'Unable to send the reminder email. Check the Resend configuration and try again.' }, 502);
  }

  const sentAt = new Date().toISOString();
  await env.DB.prepare('UPDATE customers SET last_reminder_sent = ? WHERE id = ?')
    .bind(sentAt, customerId)
    .run();

  return json({ ok: true, sent_to: customer.email, sent_at: sentAt });
}

/**
 * Revoke every remembered ("trusted") device for one customer.
 * Used when support needs to force a fresh OTP on all of that user's browsers.
 */
async function handleRevokeTrustedDevices(env: Env, customerId: string): Promise<Response> {
  try {
    // Customer ids and login (users) ids are separate tables in this schema,
    // so resolve the account by email before revoking its devices.
    const customer = await env.DB.prepare('SELECT email FROM customers WHERE id = ?')
      .bind(customerId)
      .first<{ email: string }>();

    const account = customer?.email
      ? await env.DB.prepare('SELECT id FROM users WHERE lower(email) = lower(?)')
          .bind(customer.email)
          .first<{ id: string }>()
      : await env.DB.prepare('SELECT id FROM users WHERE id = ?')
          .bind(customerId)
          .first<{ id: string }>();

    if (!account) return json({ error: 'Account not found.' }, 404);

    const result = await env.DB.prepare(
      "UPDATE trusted_devices SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL",
    )
      .bind(account.id)
      .run();
    return json({ ok: true, revoked: result.meta?.changes ?? 0 });
  } catch {
    return json({ error: 'Unable to revoke remembered devices.' }, 500);
  }
}

export async function handleAdminApi(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, '');
  const method = request.method;

  if (path === '/api/admin/auth/status' && method === 'GET') {
    return handleAdminStatus(request, env);
  }
  if (path === '/api/admin/auth/setup' && method === 'POST') {
    return handleAdminSetup(request, env);
  }
  if (path === '/api/admin/auth/login' && method === 'POST') {
    return handleAdminLogin(request, env);
  }
  if (path === '/api/admin/auth/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': clearAdminCookie() });
  }

  if (!(await requireAdmin(env, request))) {
    return json({ error: 'Unauthorized.' }, 401);
  }

  if(path==='/api/admin/guide-videos'&&method==='GET'){
    try{return json({videos:await readGuideVideos(env),configured:!!env.GUIDE_MEDIA});}catch{return json({error:'Guide videos unavailable.'},503);}
  }
  const guideVideoMatch=path.match(/^\/api\/admin\/guide-videos\/([a-z]+)$/);
  if(guideVideoMatch&&(method==='PUT'||method==='DELETE')){
    const origin=request.headers.get('origin');if(origin&&origin!==url.origin)return json({error:'Invalid origin.'},403);
    try{
      const result=await writeGuideVideo(env,guideVideoMatch[1],request);if(result.error)return json({error:result.error},result.status);
      return json({videos:await readGuideVideos(env)});
    }catch{return json({error:'Guide videos unavailable.'},503);}
  }

  if(path==='/api/admin/plan-controls'&&method==='GET'){try{return json({plans:await readPlanControls(env),cardReady:stripeConfigured(env)});}catch{return json({error:'Plan controls unavailable.'},503);}}
  const planControlMatch=path.match(/^\/api\/admin\/plan-controls\/([a-z0-9-]+)$/);
  if(planControlMatch&&method==='PATCH'){
    const origin=request.headers.get('origin');if(origin&&origin!==url.origin)return json({error:'Invalid origin.'},403);
    const body=await readJson(request);
    if(body&&(body.mode==='card'||body.mode==='both')&&!stripeConfigured(env))return json({error:'Card checkout is not configured.'},409);
    try{const result=await editPlanControl(env,planControlMatch[1],body);return result==='updated'?json({plans:await readPlanControls(env),cardReady:stripeConfigured(env)}):json({error:result==='conflict'?'Plan changed; reload and retry.':'Invalid plan settings.'},result==='conflict'?409:400);}catch{return json({error:'Plan controls unavailable.'},503);}
  }
  if (path === '/api/admin/climax-stock') return climaxStockHandler(request,env);

  if (path === '/api/admin/supplier-operations' && method === 'GET') {
    try { return json(await readSupplierOperations(env)); }
    catch { return json({error:'Supplier operations unavailable.'},503); }
  }

  if (path === '/api/admin/supplier-research' && method === 'GET') {
    if (!env.SUPPLIER_RESEARCH_JSON || !env.SUPPLIER_RESEARCH_EXTRA_JSON) return json({ configured: false, offers: {} });
    try {
      return json({ configured: true, offers: { ...parseSupplierOffers(JSON.parse(env.SUPPLIER_RESEARCH_JSON)), ...parseSupplierOffers(JSON.parse(env.SUPPLIER_RESEARCH_EXTRA_JSON)) } });
    } catch {
      return json({ error: 'Supplier research is unavailable.' }, 503);
    }
  }

  if (path === '/api/admin/auth/change-password' && method === 'POST') {
    return handleAdminChangePassword(request, env);
  }
  if (path === '/api/admin/customers' && method === 'GET') {
    return handleListCustomers(env);
  }
  if (path === '/api/admin/customers' && method === 'POST') {
    return handleCreateCustomer(request, env);
  }
  const initialPasswordMatch=path.match(/^\/api\/admin\/customers\/([^/]+)\/password$/);
  if(initialPasswordMatch&&method==='POST'){
    if(request.headers.get('Origin')!==url.origin)return json({error:'Invalid origin.'},403);
    const body=await readJson(request);
    if(!body||typeof body.initial_password!=='string'||!body.initial_password.trim())return json({error:'Enter an initial password.'},400);
    const customer=await env.DB.prepare('SELECT id,email FROM customers WHERE id=?').bind(decodeURIComponent(initialPasswordMatch[1])).first<{id:string;email:string}>();
    if(!customer)return json({error:'Customer not found.'},404);
    const write=await customerPasswordStatements(env,customer.email.toLowerCase(),body);
    if(write.error)return json({error:write.error},write.status);
    await env.DB.batch(write.statements);
    return json({ok:true,password_saved:true});
  }
  const customerMatch = path.match(/^\/api\/admin\/customers\/([^/]+)$/);
  if (customerMatch && method === 'PATCH') {
    return handleUpdateCustomer(request, env, decodeURIComponent(customerMatch[1]));
  }
  const trustedDevicesMatch = path.match(/^\/api\/admin\/customers\/([^/]+)\/trusted-devices$/);
  if (trustedDevicesMatch && method === 'DELETE') {
    return handleRevokeTrustedDevices(env, decodeURIComponent(trustedDevicesMatch[1]));
  }
  if (path === '/api/admin/orders' && method === 'GET') {
    return handleListOrders(env);
  }
  if (path === '/api/admin/orders' && method === 'POST') {
    return handleCreateOrder(request, env);
  }
  const fulfillMatch = path.match(/^\/api\/admin\/orders\/([^/]+)\/fulfill$/);
  if (fulfillMatch && method === 'POST') {
    return handleFulfillOrder(request, env, decodeURIComponent(fulfillMatch[1]));
  }
  if (path === '/api/admin/reminders/send' && method === 'POST') {
    return handleSendReminder(request, env);
  }

  return json({ error: 'Not found.' }, 404);
}
