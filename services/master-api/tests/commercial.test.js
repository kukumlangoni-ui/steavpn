const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateExpiryDate, TRIAL_DURATION_HOURS } = require('../config');
const { createAuthService } = require('../auth');
const { createSessionService } = require('../session');
const { createRepositories } = require('../repositories');

// ---------------------------------------------------------------------------
// Pure function tests
// ---------------------------------------------------------------------------

test('calculateExpiryDate correctly computes billing cycle extensions', () => {
  const base = new Date('2026-08-16T00:00:00.000Z');

  const trialExp = calculateExpiryDate(base, 'trial');
  assert.equal(trialExp.getTime() - base.getTime(), TRIAL_DURATION_HOURS * 60 * 60 * 1000);

  const monthExp = calculateExpiryDate(base, 'monthly');
  assert.equal(monthExp.toISOString().slice(0, 10), '2026-09-16');

  const qtrExp = calculateExpiryDate(base, 'quarterly');
  assert.equal(qtrExp.toISOString().slice(0, 10), '2026-11-16');

  const yrExp = calculateExpiryDate(base, 'yearly');
  assert.equal(yrExp.toISOString().slice(0, 10), '2027-08-16');
});

test('calculateExpiryDate uses custom trial hours and accepts Date or undefined', () => {
  const base = new Date('2026-01-01T00:00:00.000Z');
  assert.equal(calculateExpiryDate(base, 'trial', 5).toISOString(), '2026-01-01T05:00:00.000Z');
  assert.equal(calculateExpiryDate(base, 'trial').toISOString(), '2026-01-01T03:00:00.000Z');
  // Falls back to "now" when startDate is not a Date
  const exp = calculateExpiryDate(undefined, 'monthly');
  assert.ok(exp instanceof Date);
});

test('calculateExpiryDate returns a Date instance and does not mutate the input', () => {
  const base = new Date('2026-08-16T00:00:00.000Z');
  const original = new Date(base);
  const exp = calculateExpiryDate(base, 'monthly');
  assert.ok(exp instanceof Date);
  assert.deepEqual(base, original);
});

// ---------------------------------------------------------------------------
// In-memory mock pool for repository tests
// ---------------------------------------------------------------------------

/**
 * Minimal in-memory pool that understands the SELECT/INSERT/UPDATE patterns
 * used by repositories.js. Not a real SQL engine — just enough to exercise
 * the data-access layer without a database.
 */
function createMockPool() {
  const tables = {
    users: [],
    plans: [],
    orders: [],
    payments: [],
    subscriptions: [],
    vpn_devices: [],
    provisioning_jobs: [],
    order_status_history: [],
    audit_logs: [],
  };
  let idCounter = 1000;
  function nextId() { return ++idCounter; }

  function matchWhere(query, params) {
    // Returns a predicate (row) => boolean based on the simple WHERE patterns we use
    // Supports: WHERE col = ?  /  WHERE col = ? AND col2 = ?  /  WHERE col LIKE ?
    //           WHERE col = 'literal'  /  WHERE col = 1
    return (row) => {
      // Extract "WHERE ... " clause (after the first WHERE, before ORDER/LIMIT)
      const whereMatch = query.match(/WHERE\s+(.+?)(?:\s+ORDER BY|\s+LIMIT|$)/i);
      if (!whereMatch) return true;
      const clause = whereMatch[1];
      // Split on AND (top-level, no parentheses in our queries)
      const conditions = clause.split(/\s+AND\s+/i);
      let paramIdx = 0;
      for (const cond of conditions) {
        const eqPlaceholder = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*\?$/);
        const eqLiteralStr = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*'([^']*)'$/i);
        const eqLiteralNum = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*(\d+(?:\.\d+)?)$/);
        const like = cond.match(/^(\w+(?:\.\w+)?)\s+LIKE\s+\?$/i);
        if (eqPlaceholder) {
          const col = eqPlaceholder[1].split('.').pop();
          if (row[col] != params[paramIdx]) return false;
          paramIdx++;
        } else if (eqLiteralStr) {
          const col = eqLiteralStr[1].split('.').pop();
          if (String(row[col]) !== eqLiteralStr[2]) return false;
        } else if (eqLiteralNum) {
          const col = eqLiteralNum[1].split('.').pop();
          if (Number(row[col]) !== Number(eqLiteralNum[2])) return false;
        } else if (like) {
          const col = like[1].split('.').pop();
          const pattern = String(params[paramIdx]).replace(/%/g, '.*');
          if (!new RegExp(`^${pattern}$`, 'i').test(String(row[col] || ''))) return false;
          paramIdx++;
        } else {
          // Unknown condition — be conservative and allow
        }
      }
      return true;
    };
  }

  async function execute(query, params = []) {
    const q = String(query);
    const upper = q.trim().toUpperCase();

    if (upper.startsWith('SELECT')) {
      // Determine target table(s) — take the first table name after FROM/JOIN
      const fromMatch = q.match(/FROM\s+(\w+)/i);
      const table = fromMatch ? fromMatch[1] : null;
      if (!table || !tables[table]) return [[]];
      let rows = tables[table].slice();
      const predicate = matchWhere(q, params);
      rows = rows.filter(predicate);
      // ORDER BY (simple single-column)
      const orderMatch = q.match(/ORDER BY\s+(\w+(?:\.\w+)?)\s*(ASC|DESC)?/i);
      if (orderMatch) {
        const col = orderMatch[1].split('.').pop();
        const dir = (orderMatch[2] || 'ASC').toUpperCase();
        rows.sort((a, b) => {
          if (a[col] < b[col]) return dir === 'DESC' ? 1 : -1;
          if (a[col] > b[col]) return dir === 'DESC' ? -1 : 1;
          return 0;
        });
      }
      // LIMIT / OFFSET
      const limitMatch = q.match(/LIMIT\s+\?\s*(?:OFFSET\s+\?)?/i);
      if (limitMatch) {
        const limitIdx = params.findIndex((p) => typeof p === 'number');
        if (limitIdx >= 0) {
          const limit = Number(params[limitIdx]);
          const offset = params[limitIdx + 1] !== undefined && typeof params[limitIdx + 1] === 'number' ? Number(params[limitIdx + 1]) : 0;
          rows = rows.slice(offset, offset + limit);
        }
      }
      // COUNT(*) AS c
      if (/COUNT\(\*\)\s+AS\s+c/i.test(q)) {
        return [[{ c: rows.length }]];
      }
      // INFORMATION_SCHEMA TABLES check
      if (/INFORMATION_SCHEMA\.TABLES/i.test(q)) {
        return [[{ c: 1 }]]; // pretend all tables exist
      }
      return [rows];
    }

    if (upper.startsWith('INSERT')) {
      const intoMatch = q.match(/INTO\s+(\w+)/i);
      const table = intoMatch ? intoMatch[1] : null;
      if (!table || !tables[table]) return [{ affectedRows: 0, insertId: 0 }];
      const row = { id: nextId() };
      // Extract column names from (col1, col2, ...) and values from VALUES (...)
      const colsMatch = q.match(/\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
      if (colsMatch) {
        const cols = colsMatch[1].split(',').map((c) => c.trim());
        const vals = colsMatch[2].split(',').map((v) => v.trim());
        let paramIdx = 0;
        cols.forEach((col, i) => {
          if (col === 'id') return;
          const val = vals[i];
          if (val === '?') {
            row[col] = params[paramIdx++];
          } else if (/^'([^']*)'$/.test(val)) {
            // String literal
            row[col] = val.replace(/^'|'$/g, '');
          } else if (/^-?\d+(?:\.\d+)?$/.test(val)) {
            // Numeric literal
            row[col] = Number(val);
          } else if (/^CURRENT_TIMESTAMP/i.test(val)) {
            row[col] = new Date();
          } else {
            // Unknown literal (function call, etc.) — store null
            row[col] = null;
          }
        });
      }
      // Default created_at/updated_at
      if (!row.created_at) row.created_at = new Date();
      if (!row.updated_at) row.updated_at = new Date();
      tables[table].push(row);
      return [{ affectedRows: 1, insertId: row.id }];
    }

    if (upper.startsWith('UPDATE')) {
      const intoMatch = q.match(/UPDATE\s+(\w+)/i);
      const table = intoMatch ? intoMatch[1] : null;
      if (!table || !tables[table]) return [{ affectedRows: 0 }];
      const predicate = matchWhere(q, params);
      const matching = tables[table].filter(predicate);
      // Extract SET col1 = ?, col2 = ? ... (before WHERE)
      const setMatch = q.match(/SET\s+(.+?)(?:\s+WHERE|$)/i);
      let setCols = [];
      if (setMatch) {
        setCols = setMatch[1].split(',').map((c) => c.trim().match(/^(\w+)/)[1]);
      }
      // The params for an UPDATE come after any WHERE params. We can't easily
      // distinguish them in this mock, so we apply SET values to the first
      // matching row by position.
      let paramIdx = 0;
      // Count WHERE params first
      const whereMatch = q.match(/WHERE\s+(.+?)(?:\s+ORDER BY|\s+LIMIT|$)/i);
      let whereParamCount = 0;
      if (whereMatch) {
        whereParamCount = (whereMatch[1].match(/\?/g) || []).length;
      }
      paramIdx = whereParamCount;
      for (const row of matching) {
        setCols.forEach((col) => {
          row[col] = params[paramIdx++];
        });
        row.updated_at = new Date();
      }
      return [{ affectedRows: matching.length, insertId: 0 }];
    }

    return [[]];
  }

  return {
    execute,
    _tables: tables,
    getConnection: async () => {
      // Simplified connection that delegates to the same in-memory store
      const snapshot = JSON.parse(JSON.stringify(tables));
      return {
        async beginTransaction() {},
        async execute(query, params = []) { return execute(query, params); },
        async commit() {},
        async rollback() {
          // Restore snapshot
          for (const k of Object.keys(tables)) {
            tables[k] = snapshot[k];
          }
        },
        release() {},
      };
    },
  };
}

// Seed canonical plans (mirrors 0002_commercial_core.js seed)
function seedPlans(pool) {
  const plans = [
    { id: 1, code: 'trial', name: 'Free Trial', description: 'Legacy trial plan', bandwidth_limit_gb: 10, monthly_price: 0, quarterly_price: 0, yearly_price: 0, currency: 'CNY', is_trial: 1, trial_days: 14, is_active: 1, sort_order: 1 },
    { id: 2, code: 'starter', name: '200GB Plan', description: '200GB', bandwidth_limit_gb: 200, monthly_price: 15, quarterly_price: 40, yearly_price: 135, currency: 'CNY', is_trial: 0, trial_days: 0, is_active: 1, sort_order: 2 },
    { id: 3, code: '200gb', name: '200GB Plan', description: '200GB', bandwidth_limit_gb: 200, monthly_price: 15, quarterly_price: 40, yearly_price: 135, currency: 'CNY', is_trial: 0, trial_days: 0, is_active: 1, sort_order: 3 },
    { id: 4, code: 'pro', name: '500GB Plan', description: '500GB', bandwidth_limit_gb: 500, monthly_price: 28, quarterly_price: 75, yearly_price: 252, currency: 'CNY', is_trial: 0, trial_days: 0, is_active: 1, sort_order: 4 },
    { id: 5, code: '500gb', name: '500GB Plan', description: '500GB', bandwidth_limit_gb: 500, monthly_price: 28, quarterly_price: 75, yearly_price: 252, currency: 'CNY', is_trial: 0, trial_days: 0, is_active: 1, sort_order: 5 },
    { id: 6, code: 'ultimate', name: '1000GB Plan', description: '1000GB', bandwidth_limit_gb: 1000, monthly_price: 45, quarterly_price: 121, yearly_price: 405, currency: 'CNY', is_trial: 0, trial_days: 0, is_active: 1, sort_order: 6 },
    { id: 7, code: '1000gb', name: '1000GB Plan', description: '1000GB', bandwidth_limit_gb: 1000, monthly_price: 45, quarterly_price: 121, yearly_price: 405, currency: 'CNY', is_trial: 0, trial_days: 0, is_active: 1, sort_order: 7 },
  ];
  pool._tables.plans.push(...plans);
}

// ---------------------------------------------------------------------------
// Repository tests
// ---------------------------------------------------------------------------

test('plans.listActive returns only active plans sorted by sort_order', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  pool._tables.plans[0].is_active = 0; // deactivate trial

  const repos = createRepositories(pool);
  const active = await repos.plans.listActive();
  assert.equal(active.length, 6);
  assert.equal(active[0].code, 'starter');
  assert.equal(active[5].code, '1000gb');
});

test('plans.findByCode returns the matching plan or null', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  const repos = createRepositories(pool);

  const pro = await repos.plans.findByCode('pro');
  assert.ok(pro);
  assert.equal(pro.bandwidth_limit_gb, 500);
  assert.equal(Number(pro.monthly_price), 28);

  const missing = await repos.plans.findByCode('nonexistent');
  assert.equal(missing, null);
});

test('orders.create inserts an order with pending_payment status and returns the joined row', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  pool._tables.users.push({ id: 50, email: 'customer@example.com', role: 'customer', status: 'active', auth_version: 1 });
  const repos = createRepositories(pool);

  const order = await repos.orders.create({
    orderNumber: 'STEA-20260816-ABC123',
    userId: 50,
    planId: 4,
    billingPeriod: 'monthly',
    amount: 28,
    currency: 'CNY',
    customerNote: 'please activate quickly',
  });

  assert.ok(order);
  assert.equal(order.order_number, 'STEA-20260816-ABC123');
  assert.equal(order.user_id, 50);
  assert.equal(order.plan_id, 4);
  assert.equal(order.billing_period, 'monthly');
  assert.equal(Number(order.amount), 28);
  assert.equal(pool._tables.orders.length, 1);
});

test('orders.listByUser returns only the requesting user orders (IDOR-safe)', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  pool._tables.orders.push(
    { id: 1, order_number: 'STEA-A', user_id: 50, plan_id: 4, billing_period: 'monthly', amount: 28, currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: new Date() },
    { id: 2, order_number: 'STEA-B', user_id: 51, plan_id: 4, billing_period: 'monthly', amount: 28, currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: new Date() },
    { id: 3, order_number: 'STEA-C', user_id: 50, plan_id: 4, billing_period: 'yearly', amount: 252, currency: 'CNY', status: 'approved', payment_status: 'verified', created_at: new Date() },
  );
  const repos = createRepositories(pool);

  const user50Orders = await repos.orders.listByUser(50);
  assert.equal(user50Orders.length, 2);
  // listByUser uses ORDER BY o.id DESC, so the higher id comes first
  assert.equal(user50Orders[0].order_number, 'STEA-C');
  assert.equal(user50Orders[1].order_number, 'STEA-A');
});

test('payments.create stores the proof metadata and findByOrderId retrieves the latest', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  const repos = createRepositories(pool);

  await repos.payments.create({
    orderId: 1,
    userId: 50,
    method: 'manual_wechat',
    payerName: 'Alice',
    paymentReference: 'WX-12345',
    proofOriginalName: 'receipt.png',
    amountClaimed: 28,
    currency: 'CNY',
  });

  const payment = await repos.payments.findByOrderId(1);
  assert.ok(payment);
  assert.equal(payment.payer_name, 'Alice');
  assert.equal(payment.payment_reference, 'WX-12345');
  assert.equal(payment.proof_original_name, 'receipt.png');
  assert.equal(payment.status, 'submitted');
});

test('provisioningJobs.create stores an idempotency key and findByIdempotencyKey retrieves it', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  const repos = createRepositories(pool);

  await repos.provisioningJobs.create({
    userId: 50,
    subscriptionId: 9,
    idempotencyKey: 'prov_sub_9',
  });

  const job = await repos.provisioningJobs.findByIdempotencyKey('prov_sub_9');
  assert.ok(job);
  assert.equal(job.subscription_id, 9);
  assert.equal(job.status, 'pending');
  assert.equal(job.idempotency_key, 'prov_sub_9');

  const missing = await repos.provisioningJobs.findByIdempotencyKey('prov_sub_999');
  assert.equal(missing, null);
});

test('orderStatusHistory.record appends a history row', async () => {
  const pool = createMockPool();
  const repos = createRepositories(pool);

  await repos.orderStatusHistory.record({
    orderId: 1,
    oldStatus: null,
    newStatus: 'pending_payment',
    actorUserId: 50,
    actorRole: 'customer',
    note: 'Order created',
  });

  assert.equal(pool._tables.order_status_history.length, 1);
  const row = pool._tables.order_status_history[0];
  assert.equal(row.order_id, 1);
  assert.equal(row.new_status, 'pending_payment');
  assert.equal(row.actor_role, 'customer');
});

test('devices.listByUser returns only that user devices and subscriptions.findActiveByUserId returns newest visible (active|exhausted|expired)', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  pool._tables.vpn_devices.push(
    { id: 1, user_id: 50, subscription_id: 1, device_name: 'iPhone', platform: 'iOS', status: 'pending', created_at: new Date() },
    { id: 2, user_id: 51, subscription_id: 2, device_name: 'Pixel', platform: 'Android', status: 'active', created_at: new Date() },
  );
  pool._tables.subscriptions.push(
    { id: 1, user_id: 50, plan_id: 4, order_id: 1, status: 'active', bandwidth_limit_gb: 500, bandwidth_used_gb: 0, billing_period: 'monthly', starts_at: new Date(), expires_at: new Date() },
    { id: 2, user_id: 50, plan_id: 4, order_id: 2, status: 'expired', bandwidth_limit_gb: 500, bandwidth_used_gb: 0, billing_period: 'monthly', starts_at: new Date(), expires_at: new Date() },
  );
  const repos = createRepositories(pool);

  const dev = await repos.devices.listByUser(50);
  assert.equal(dev.length, 1);
  assert.equal(dev[0].device_name, 'iPhone');

  // returns newest visible (ORDER BY id DESC) — expired sub id=2 is still visible to the user.
  const sub = await repos.subscriptions.findActiveByUserId(50);
  assert.ok(sub);
  assert.ok(['active','exhausted','expired'].includes(sub.status));
  assert.equal(sub.id, 2);
});

// ---------------------------------------------------------------------------
// Auth customer registration / login tests
// ---------------------------------------------------------------------------

async function authFixture() {
  const rows = [];
  const audits = [];
  const users = {
    async findByEmail(email) { return rows.find((r) => r.email === email) || null; },
    async findById(id) { return rows.find((r) => String(r.id) === String(id)) || null; },
    async createCustomer(email, passwordHash) {
      const row = { id: rows.length + 1, email, password_hash: passwordHash, role: 'customer', status: 'active', auth_version: 1 };
      rows.push(row);
      return row;
    },
    recordLogin: async () => {},
    changePassword: async (id, hash) => { const r = rows.find((x) => x.id === id); r.password_hash = hash; return r; },
  };
  const audit = { record: async (event, data = {}) => audits.push({ event, data }) };
  const sessions = createSessionService({
    environment: 'test', authSecret: 'test-only-secret-that-is-longer-than-thirty-two-characters',
    cookieName: '__session', sessionTtlSeconds: 1800,
  });
  const auth = createAuthService({ users, audit, sessions });
  return { rows, audits, sessions, auth };
}

test('registerCustomer creates a customer with a hashed password and returns a signed session token', async () => {
  const f = await authFixture();
  const result = await f.auth.registerCustomer('customer@example.com', 'Strong-Customer-42!');

  assert.equal(result.ok, true);
  assert.ok(result.token);
  assert.equal(result.user.email, 'customer@example.com');
  assert.equal(result.user.role, 'customer');
  assert.equal('password_hash' in result.user, false);

  // The stored hash must not contain the plaintext password
  const stored = f.rows.find((r) => r.email === 'customer@example.com');
  assert.ok(stored.password_hash);
  assert.equal(stored.password_hash.includes('Strong-Customer-42!'), false);
  assert.equal(stored.role, 'customer');

  // The token must authenticate back to the same user
  const authenticated = await f.auth.authenticateToken(result.token);
  assert.equal(authenticated.email, 'customer@example.com');
  assert.equal(authenticated.role, 'customer');
});

test('registerCustomer rejects weak passwords without creating a user', async () => {
  const f = await authFixture();
  const result = await f.auth.registerCustomer('weak@example.com', '12345');

  assert.equal(result.ok, false);
  assert.equal(result.code, 'WEAK_PASSWORD');
  assert.equal(result.error, 'Password needs at least 6 characters.');
  assert.equal(f.rows.length, 0);
  assert.equal(f.audits.some((a) => a.event === 'CUSTOMER_REGISTERED'), false);
});

test('customer accepts 6 lowercase letters', async () => {
  const f = await authFixture();
  const result = await f.auth.registerCustomer('a-cust@example.com', 'abcdef');
  assert.equal(result.ok, true);
  assert.ok(result.token);
  assert.equal(result.user.email, 'a-cust@example.com');
  assert.equal('password_hash' in result.user, false);
});

test('customer accepts 6-digit numeric password', async () => {
  const f = await authFixture();
  const result = await f.auth.registerCustomer('b-cust@example.com', '123456');
  assert.equal(result.ok, true);
  assert.ok(result.token);
  assert.equal(result.user.role, 'customer');
});

test('customer accepts 6 mixed characters with symbol', async () => {
  const f = await authFixture();
  const result = await f.auth.registerCustomer('c-cust@example.com', 'hello!');
  assert.equal(result.ok, true);
  assert.ok(result.token);
});

test('customer rejects exactly 5 characters', async () => {
  const f = await authFixture();
  const result = await f.auth.registerCustomer('d-cust@example.com', '12345');
  assert.equal(result.ok, false);
  assert.equal(result.code, 'WEAK_PASSWORD');
  assert.equal(f.rows.length, 0);
});

test('registerCustomer rejects duplicate email addresses', async () => {
  const f = await authFixture();
  const first = await f.auth.registerCustomer('dup@example.com', 'Strong-Customer-42!');
  assert.equal(first.ok, true);

  const second = await f.auth.registerCustomer('dup@example.com', 'Another-Strong-99!');
  assert.equal(second.ok, false);
  assert.equal(second.code, 'EMAIL_EXISTS');
  assert.equal(f.rows.length, 1);
});

test('customerLogin succeeds with correct password and fails with wrong password', async () => {
  const f = await authFixture();
  await f.auth.registerCustomer('login@example.com', 'Strong-Customer-42!');

  const good = await f.auth.customerLogin('login@example.com', 'Strong-Customer-42!');
  assert.ok(good);
  assert.equal(good.user.email, 'login@example.com');
  assert.ok(good.token);

  const bad = await f.auth.customerLogin('login@example.com', 'Wrong-Password-99!');
  assert.equal(bad, null);
  assert.ok(f.audits.some((a) => a.event === 'CUSTOMER_LOGIN_FAILED'));
  // Ensure the plaintext password is never stored in audit metadata
  assert.equal(JSON.stringify(f.audits).includes('Strong-Customer-42!'), false);
});

test('customerLogin fails for inactive accounts', async () => {
  const f = await authFixture();
  await f.auth.registerCustomer('inactive@example.com', 'Strong-Customer-42!');
  f.rows[0].status = 'disabled';

  const result = await f.auth.customerLogin('inactive@example.com', 'Strong-Customer-42!');
  assert.equal(result, null);
});

test('registerCustomer normalises email to lowercase before lookup and insert', async () => {
  const f = await authFixture();
  const result = await f.auth.registerCustomer('MixedCase@Example.COM', 'Strong-Customer-42!');
  assert.equal(result.ok, true);
  assert.equal(result.user.email, 'mixedcase@example.com');
  assert.equal(f.rows[0].email, 'mixedcase@example.com');
});
