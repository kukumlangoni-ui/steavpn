'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const referral = require('../src/referral');
const { createRepositories } = require('../repositories');

// ===========================================================================
// Part 1: Pure helper tests (no DB)
// ===========================================================================

test('generateReferralCode produces 8-char uppercase code from safe alphabet', () => {
  for (let i = 0; i < 100; i++) {
    const code = referral.generateReferralCode();
    assert.equal(code.length, 8, `code length: ${code}`);
    assert.match(code, /^[A-Z0-9]+$/, `code not uppercase alnum: ${code}`);
    assert.ok(!/[0O1IL]/.test(code), `ambiguous char in ${code}`);
  }
});

test('generateReferralCode produces unique codes across many calls', () => {
  const codes = new Set();
  for (let i = 0; i < 1000; i++) {
    codes.add(referral.generateReferralCode());
  }
  assert.equal(codes.size, 1000, 'duplicate codes generated');
});

test('isValidReferralCodeShape accepts valid codes, rejects junk', () => {
  assert.ok(referral.isValidReferralCodeShape('ISAYA7K'));
  assert.ok(referral.isValidReferralCodeShape('isaya7k'));
  assert.ok(referral.isValidReferralCodeShape('ABCDEFGH'));
  assert.ok(!referral.isValidReferralCodeShape(''));
  assert.ok(!referral.isValidReferralCodeShape('AB'));
  assert.ok(!referral.isValidReferralCodeShape('abc!@#'));
  assert.ok(!referral.isValidReferralCodeShape(null));
  assert.ok(!referral.isValidReferralCodeShape(12345));
  assert.ok(!referral.isValidReferralCodeShape('ABCDEFGHIJKLMNOPQ'));
});

test('normalizeReferralCode uppercases and trims', () => {
  assert.equal(referral.normalizeReferralCode(' isaya7k '), 'ISAYA7K');
  assert.equal(referral.normalizeReferralCode('AbCdE123'), 'ABCDE123');
  assert.equal(referral.normalizeReferralCode(null), '');
  assert.equal(referral.normalizeReferralCode(undefined), '');
});

test('computeCommissionAmount: 75.00 -> 22.50 (30%)', () => {
  assert.equal(referral.computeCommissionAmount('75.00', referral.REFERRAL_COMMISSION_BPS), '22.50');
});

test('computeCommissionAmount: 28.00 -> 8.40 (30%)', () => {
  assert.equal(referral.computeCommissionAmount('28.00', referral.REFERRAL_COMMISSION_BPS), '8.40');
});

test('computeCommissionAmount: 0.10 -> 0.03 (30%, round up from 0.3c)', () => {
  assert.equal(referral.computeCommissionAmount('0.10', referral.REFERRAL_COMMISSION_BPS), '0.03');
});

test('computeCommissionAmount: 0.05 -> 0.02 (30%, round up from 1.5c)', () => {
  assert.equal(referral.computeCommissionAmount('0.05', referral.REFERRAL_COMMISSION_BPS), '0.02');
});

test('computeCommissionAmount: 100.00 -> 30.00', () => {
  assert.equal(referral.computeCommissionAmount('100.00', referral.REFERRAL_COMMISSION_BPS), '30.00');
});

test('computeCommissionAmount: 999999.99 -> 300000.00 (no float drift)', () => {
  const result = referral.computeCommissionAmount('999999.99', referral.REFERRAL_COMMISSION_BPS);
  assert.equal(result, '300000.00');
});

test('computeCommissionAmount: rejects invalid input', () => {
  assert.equal(referral.computeCommissionAmount(null, 3000), null);
  assert.equal(referral.computeCommissionAmount('', 3000), null);
  assert.equal(referral.computeCommissionAmount('abc', 3000), null);
  assert.equal(referral.computeCommissionAmount('75.00', -1), null);
});

test('computeCommissionAmount: never produces float artifacts across 10000 amounts', () => {
  for (let cents = 1; cents <= 10000; cents++) {
    const amount = referral.centsToDecimal(cents);
    const comm = referral.computeCommissionAmount(amount, 3000);
    assert.match(comm, /^\d+\.\d{2}$/, `bad format for ${amount}: ${comm}`);
    assert.ok(!comm.includes('e'), `scientific notation for ${amount}: ${comm}`);
  }
});

test('decimalToCents / centsToDecimal round-trip correctly', () => {
  assert.equal(referral.decimalToCents('0.01'), 1);
  assert.equal(referral.decimalToCents('0.99'), 99);
  assert.equal(referral.decimalToCents('1.00'), 100);
  assert.equal(referral.decimalToCents('75.00'), 7500);
  assert.equal(referral.decimalToCents('75.5'), 7550);
  assert.equal(referral.centsToDecimal(1), '0.01');
  assert.equal(referral.centsToDecimal(99), '0.99');
  assert.equal(referral.centsToDecimal(7500), '75.00');
  assert.equal(referral.centsToDecimal(0), '0.00');
});

test('maskEmail masks local part, keeps domain', () => {
  assert.equal(referral.maskEmail('isaya@stea.africa'), 'i***a@stea.africa');
  assert.equal(referral.maskEmail('ab@stea.africa'), 'a***b@stea.africa');
  assert.equal(referral.maskEmail('a@stea.africa'), 'a***a@stea.africa');
  assert.equal(referral.maskEmail(''), '');
  assert.equal(referral.maskEmail(null), '');
  assert.equal(referral.maskEmail('notanemail'), '***');
  assert.ok(!referral.maskEmail('verylongname@stea.africa').includes('verylongname'));
});

test('REFERRAL_COMMISSION_RATE is the string 0.3000 (snapshot-ready)', () => {
  assert.equal(referral.REFERRAL_COMMISSION_RATE, '0.3000');
  assert.equal(referral.REFERRAL_COMMISSION_BPS, 3000);
});

// ===========================================================================
// Part 2: Referral-aware mock pool
// ===========================================================================

function createReferralMockPool() {
  const tables = {
    users: [],
    orders: [],
    referral_codes: [],
    referral_attributions: [],
    referral_commissions: [],
    audit_logs: [],
  };
  let idCounter = 5000;
  const nextId = () => ++idCounter;

  const uniqueConstraints = {
    referral_codes: [['user_id'], ['code']],
    referral_attributions: [['referred_user_id']],
    referral_commissions: [['attribution_id'], ['qualifying_order_id']],
  };

  function checkUnique(table, row) {
    const constraints = uniqueConstraints[table] || [];
    for (const cols of constraints) {
      for (const existing of tables[table]) {
        if (cols.every((c) => existing[c] === row[c] && row[c] !== undefined && row[c] !== null)) {
          const err = new Error('Duplicate entry');
          err.code = 'ER_DUP_ENTRY';
          err.errno = 1062;
          return err;
        }
      }
    }
    return null;
  }

  function parseWhere(query, params, paramOffset) {
    const offset = Number.isInteger(paramOffset) ? paramOffset : 0;
    const whereMatch = query.match(/WHERE\s+(.+?)(?:\s+ORDER BY|\s+LIMIT|$)/i);
    if (!whereMatch) return () => true;
    const clause = whereMatch[1];
    const conditions = clause.split(/\s+AND\s+/i);
    return (row) => {
      let pIdx = offset;
      for (const cond of conditions) {
        const eqPlaceholder = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*\?$/);
        const eqLiteralStr = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*'([^']*)'$/i);
        const eqLiteralNum = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*(\d+(?:\.\d+)?)$/);
        const inClause = cond.match(/^(\w+(?:\.\w+)?)\s+IN\s*\(([^)]+)\)/i);
        if (eqPlaceholder) {
          const col = eqPlaceholder[1].split('.').pop();
          if (String(row[col]) !== String(params[pIdx])) return false;
          pIdx++;
        } else if (eqLiteralStr) {
          const col = eqLiteralStr[1].split('.').pop();
          if (String(row[col]) !== eqLiteralStr[2]) return false;
        } else if (eqLiteralNum) {
          const col = eqLiteralNum[1].split('.').pop();
          if (Number(row[col]) !== Number(eqLiteralNum[2])) return false;
        } else if (inClause) {
          const col = inClause[1].split('.').pop();
          const parts = inClause[2].split(',').map((v) => v.trim());
          const vals = [];
          for (const p of parts) {
            if (p === '?') { vals.push(String(params[pIdx])); pIdx++; }
            else vals.push(p.replace(/'/g, ''));
          }
          if (!vals.includes(String(row[col]))) return false;
        }
      }
      return true;
    };
  }

  function doJoin(q, baseRows) {
    const joins = [];
    const joinRegex = /JOIN\s+(\w+)\s+(\w+)\s+ON\s+(\w+)\.(\w+)\s*=\s*(\w+)\.(\w+)/gi;
    let m;
    while ((m = joinRegex.exec(q)) !== null) {
      joins.push({ table: m[1], alias: m[2], leftAlias: m[3], leftCol: m[4], rightAlias: m[5], rightCol: m[6] });
    }
    if (joins.length === 0) return baseRows;
    const fromMatch = q.match(/FROM\s+(\w+)\s+(\w+)/i);
    const baseAlias = fromMatch ? fromMatch[2] : null;
    return baseRows.map((row) => {
      const merged = { ...row };
      for (const j of joins) {
        const joinRows = tables[j.table] || [];
        let baseCol, joinCol;
        if (j.leftAlias === baseAlias) { baseCol = j.leftCol; joinCol = j.rightCol; }
        else if (j.rightAlias === baseAlias) { baseCol = j.rightCol; joinCol = j.leftCol; }
        else { baseCol = j.leftCol; joinCol = j.rightCol; }
        const baseVal = row[baseCol] !== undefined ? row[baseCol] : merged[baseCol];
        const match = joinRows.find((jr) => String(jr[joinCol]) === String(baseVal));
        if (match) {
          const aliasPattern = new RegExp(`${j.alias}\\.(\\w+)\\s+AS\\s+(\\w+)`, 'gi');
          let am;
          while ((am = aliasPattern.exec(q)) !== null) {
            merged[am[2]] = match[am[1]];
          }
          // Also handle unaliased column references from joined tables
          const unaliasedPattern = new RegExp(`${j.alias}\\.(\\w+)`, 'gi');
          let um;
          while ((um = unaliasedPattern.exec(q)) !== null) {
            if (!merged[um[1]]) merged[um[1]] = match[um[1]];
          }
        }
      }
      return merged;
    });
  }

  async function execute(query, params = []) {
    const q = String(query);
    const upper = q.trim().toUpperCase();

    if (upper.startsWith('SELECT')) {
      if (/INFORMATION_SCHEMA\.TABLES/i.test(q)) return [[{ c: 1 }]];
      if (/COUNT\(\*\)\s+AS/i.test(q)) {
        const fromMatch = q.match(/FROM\s+(\w+)/i);
        const table = fromMatch ? fromMatch[1] : null;
        if (!table || !tables[table]) return [[{ c: 0 }]];
        let rows = tables[table].slice();
        rows = rows.filter(parseWhere(q, params));
        if (/SUM\s*\(\s*CASE/i.test(q)) {
          if (/COUNT\s*\(\s*DISTINCT/i.test(q)) {
            const referrers = new Set(rows.map((r) => r.referrer_user_id));
            const referred = new Set(rows.map((r) => r.referred_user_id));
            return [[{
              total_commissions: rows.length,
              total_referrers: referrers.size,
              total_referred_customers: referred.size,
              pending_count: rows.filter((r) => r.status === 'pending').length,
              paid_count: rows.filter((r) => r.status === 'paid').length,
              voided_count: rows.filter((r) => r.status === 'voided').length,
              pending_commission: rows.filter((r) => r.status === 'pending').reduce((s, r) => s + Number(r.commission_amount || 0), 0),
              paid_commission: rows.filter((r) => r.status === 'paid').reduce((s, r) => s + Number(r.commission_amount || 0), 0),
              currency: rows.length ? rows[0].order_currency : null,
            }]];
          }
          return [[{
            invited_count: rows.length,
            paid_customers: rows.filter((r) => r.status === 'paid').length,
            pending_count: rows.filter((r) => r.status === 'pending').length,
            paid_commission: rows.filter((r) => r.status === 'paid').reduce((s, r) => s + Number(r.commission_amount || 0), 0),
            pending_commission: rows.filter((r) => r.status === 'pending').reduce((s, r) => s + Number(r.commission_amount || 0), 0),
            total_earned: rows.filter((r) => ['pending', 'paid'].includes(r.status)).reduce((s, r) => s + Number(r.commission_amount || 0), 0),
            currency: rows.length ? rows[0].order_currency : null,
          }]];
        }
        return [[{ c: rows.length }]];
      }
      const fromMatch = q.match(/FROM\s+(\w+)/i);
      const table = fromMatch ? fromMatch[1] : null;
      if (!table || !tables[table]) return [[]];
      let rows = tables[table].slice();
      rows = rows.filter(parseWhere(q, params));
      rows = doJoin(q, rows);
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
      const limitMatch = q.match(/LIMIT\s+(\d+)(?:\s+OFFSET\s+(\d+))?/i);
      if (limitMatch) {
        const limit = parseInt(limitMatch[1], 10);
        const off = limitMatch[2] ? parseInt(limitMatch[2], 10) : 0;
        rows = rows.slice(off, off + limit);
      }
      return [rows];
    }

    if (upper.startsWith('INSERT')) {
      const intoMatch = q.match(/INTO\s+(\w+)/i);
      const table = intoMatch ? intoMatch[1] : null;
      if (!table || !tables[table]) return [{ affectedRows: 0, insertId: 0 }];
      const row = { id: nextId() };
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
            row[col] = val.replace(/^'|'$/g, '');
          } else if (/^-?\d+(?:\.\d+)?$/.test(val)) {
            row[col] = Number(val);
          } else if (/^(CURRENT_TIMESTAMP|COALESCE|NOW)/i.test(val)) {
            row[col] = new Date();
          } else {
            row[col] = null;
          }
        });
      }
      if (!row.created_at) row.created_at = new Date();
      if (!row.updated_at) row.updated_at = new Date();
      const uniqueErr = checkUnique(table, row);
      if (uniqueErr) throw uniqueErr;
      tables[table].push(row);
      return [{ affectedRows: 1, insertId: row.id }];
    }

    if (upper.startsWith('UPDATE')) {
      const intoMatch = q.match(/UPDATE\s+(\w+)/i);
      const table = intoMatch ? intoMatch[1] : null;
      if (!table || !tables[table]) return [{ affectedRows: 0 }];
      const setMatch = q.match(/SET\s+([\s\S]+?)(?:\s+WHERE)/i);
      const setClause = setMatch ? setMatch[1] : '';
      const assignments = [];
      let depth = 0;
      let cur = '';
      for (const ch of setClause) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        if (ch === ',' && depth === 0) { assignments.push(cur.trim()); cur = ''; }
        else cur += ch;
      }
      if (cur.trim()) assignments.push(cur.trim());
      const setAssignments = assignments.map((a) => {
        const m = a.match(/^(\w+)\s*=\s*(.+)$/);
        return m ? { col: m[1], expr: m[2].trim() } : null;
      }).filter(Boolean);
      const setParamCount = setAssignments.reduce((n, a) => n + (a.expr === '?' ? 1 : 0), 0);
      const predicate = parseWhere(q, params, setParamCount);
      const matching = tables[table].filter(predicate);
      for (const row of matching) {
        let pIdx = 0;
        for (const a of setAssignments) {
          if (a.expr === '?') {
            row[a.col] = params[pIdx++];
          } else if (/^'([^']*)'$/.test(a.expr)) {
            row[a.col] = a.expr.replace(/^'|'$/g, '');
          } else if (/^NULL$/i.test(a.expr)) {
            row[a.col] = null;
          } else if (/^-?\d+(?:\.\d+)?$/.test(a.expr)) {
            row[a.col] = Number(a.expr);
          } else if (/^CURRENT_TIMESTAMP/i.test(a.expr) || /^NOW\(\)/i.test(a.expr)) {
            row[a.col] = new Date();
          } else if (/^COALESCE\(/i.test(a.expr)) {
            const colMatch = a.expr.match(/COALESCE\((\w+)/i);
            if (!colMatch || row[colMatch[1]] == null) {
              if (/CURRENT_TIMESTAMP/i.test(a.expr)) row[a.col] = new Date();
            }
          }
        }
        row.updated_at = new Date();
      }
      return [{ affectedRows: matching.length, insertId: 0 }];
    }

    return [[]];
  }

  return {
    execute,
    query: execute,
    _tables: tables,
    getConnection: async () => ({
      beginTransaction() { return Promise.resolve(); },
      execute,
      commit() { return Promise.resolve(); },
      rollback() { return Promise.resolve(); },
      release() {},
    }),
  };
}

function seedUser(pool, { id, email, status = 'active', role = 'customer' }) {
  const user = { id, email, status, role, password_hash: 'x', auth_version: 1, created_at: new Date(), updated_at: new Date() };
  pool._tables.users.push(user);
  return user;
}

function seedOrder(pool, { id, userId, amount = '75.00', currency = 'CNY', status = 'approved', paymentStatus = 'verified', approvedAt = null }) {
  const order = {
    id, user_id: userId, amount, currency, status, payment_status: paymentStatus,
    approved_at: approvedAt || new Date(), order_number: `STEA-${id}`,
    created_at: new Date(), updated_at: new Date(),
  };
  pool._tables.orders.push(order);
  return order;
}

// ===========================================================================
// Part 3: Repository tests
// ===========================================================================

test('referralCodes.ensureForUser creates a code for a new user', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 101, email: 'alice@test.com' });
  const repos = createRepositories(pool);
  const code = await repos.referralCodes.ensureForUser(101, {
    generate: referral.generateReferralCode, maxRetries: 12,
  });
  assert.ok(code);
  assert.equal(code.user_id, 101);
  assert.equal(code.code.length, 8);
  assert.equal(code.status, 'active');
});

test('referralCodes.ensureForUser is idempotent: one code per user', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 102, email: 'bob@test.com' });
  const repos = createRepositories(pool);
  const first = await repos.referralCodes.ensureForUser(102, { generate: referral.generateReferralCode, maxRetries: 12 });
  const second = await repos.referralCodes.ensureForUser(102, { generate: referral.generateReferralCode, maxRetries: 12 });
  assert.equal(first.code, second.code);
  assert.equal(pool._tables.referral_codes.length, 1);
});

test('referralCodes.findByCode finds active codes with referrer email', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 103, email: 'carol@test.com' });
  const repos = createRepositories(pool);
  await repos.referralCodes.ensureForUser(103, { generate: () => 'TESTCODE', maxRetries: 1 });
  const found = await repos.referralCodes.findByCode('TESTCODE');
  assert.ok(found);
  assert.equal(found.user_id, 103);
  assert.equal(found.referrer_email, 'carol@test.com');
  assert.equal(found.referrer_user_status, 'active');
});

test('referralCodes.findByCode does not return revoked codes', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 104, email: 'dave@test.com' });
  const repos = createRepositories(pool);
  await repos.referralCodes.ensureForUser(104, { generate: () => 'DAVECODE', maxRetries: 1 });
  await repos.referralCodes.deactivate(104);
  const found = await repos.referralCodes.findByCode('DAVECODE');
  assert.equal(found, null);
});

test('referralAttributions.create inserts and finds by referred user', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 201, email: 'ref@test.com' });
  seedUser(pool, { id: 202, email: 'new@test.com' });
  const repos = createRepositories(pool);
  const code = await repos.referralCodes.ensureForUser(201, { generate: () => 'REFCODE1', maxRetries: 1 });
  const attr = await repos.referralAttributions.create({
    referredUserId: 202, referrerUserId: 201, referralCodeId: code.id, registrationSource: 'email',
  });
  assert.ok(attr);
  assert.equal(attr.referred_user_id, 202);
  assert.equal(attr.referrer_user_id, 201);
  assert.equal(attr.status, 'active');
  const found = await repos.referralAttributions.findByReferredUserId(202);
  assert.ok(found);
  assert.equal(found.referrer_user_id, 201);
});

test('referralAttributions: UNIQUE(referred_user_id) prevents duplicate', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 301, email: 'ref2@test.com' });
  seedUser(pool, { id: 302, email: 'new2@test.com' });
  const repos = createRepositories(pool);
  const code = await repos.referralCodes.ensureForUser(301, { generate: () => 'REFCODE2', maxRetries: 1 });
  await repos.referralAttributions.create({ referredUserId: 302, referrerUserId: 301, referralCodeId: code.id });
  await assert.rejects(
    () => repos.referralAttributions.create({ referredUserId: 302, referrerUserId: 301, referralCodeId: code.id }),
    (err) => err.code === 'ER_DUP_ENTRY'
  );
});

test('referralCommissions.create inserts with correct snapshotted values', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const comm = await repos.referralCommissions.create({
    attributionId: 501, referrerUserId: 301, referredUserId: 302,
    qualifyingOrderId: 999, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  assert.ok(comm);
  assert.equal(comm.attribution_id, 501);
  assert.equal(comm.qualifying_order_id, 999);
  assert.equal(comm.order_amount, '75.00');
  assert.equal(comm.commission_rate, '0.3000');
  assert.equal(comm.commission_amount, '22.50');
  assert.equal(comm.status, 'pending');
});

test('referralCommissions: UNIQUE(attribution_id) prevents duplicate', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  await repos.referralCommissions.create({
    attributionId: 601, referrerUserId: 301, referredUserId: 302,
    qualifyingOrderId: 1001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await assert.rejects(
    () => repos.referralCommissions.create({
      attributionId: 601, referrerUserId: 301, referredUserId: 302,
      qualifyingOrderId: 1002, orderAmount: '75.00', orderCurrency: 'CNY',
      commissionRate: '0.3000', commissionAmount: '22.50',
    }),
    (err) => err.code === 'ER_DUP_ENTRY'
  );
});

test('referralCommissions: UNIQUE(qualifying_order_id) prevents duplicate by order', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  await repos.referralCommissions.create({
    attributionId: 701, referrerUserId: 301, referredUserId: 302,
    qualifyingOrderId: 2001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await assert.rejects(
    () => repos.referralCommissions.create({
      attributionId: 702, referrerUserId: 301, referredUserId: 303,
      qualifyingOrderId: 2001, orderAmount: '75.00', orderCurrency: 'CNY',
      commissionRate: '0.3000', commissionAmount: '22.50',
    }),
    (err) => err.code === 'ER_DUP_ENTRY'
  );
});

test('referralCommissions.findByOrderId finds existing commission', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  await repos.referralCommissions.create({
    attributionId: 801, referrerUserId: 301, referredUserId: 302,
    qualifyingOrderId: 3001, orderAmount: '28.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '8.40',
  });
  const found = await repos.referralCommissions.findByOrderId(3001);
  assert.ok(found);
  assert.equal(found.commission_amount, '8.40');
});

test('referralCommissions.markPaid transitions pending -> paid', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const comm = await repos.referralCommissions.create({
    attributionId: 901, referrerUserId: 301, referredUserId: 302,
    qualifyingOrderId: 4001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  const paid = await repos.referralCommissions.markPaid(comm.id, {
    paidBy: 999, payoutReference: 'WECHAT-TXN-123', payoutNote: 'Paid via WeChat',
  });
  assert.equal(paid.status, 'paid');
  assert.equal(paid.paid_by, 999);
  assert.equal(paid.payout_reference, 'WECHAT-TXN-123');
  assert.equal(paid.payout_note, 'Paid via WeChat');
  assert.ok(paid.paid_at);
});

test('referralCommissions.markPaid is idempotent on already-paid rows', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const comm = await repos.referralCommissions.create({
    attributionId: 1001, referrerUserId: 301, referredUserId: 302,
    qualifyingOrderId: 5001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await repos.referralCommissions.markPaid(comm.id, { paidBy: 999, payoutReference: 'TXN1', payoutNote: 'first' });
  const second = await repos.referralCommissions.markPaid(comm.id, { paidBy: 999, payoutReference: 'TXN2', payoutNote: 'second' });
  assert.equal(second.status, 'paid');
  assert.equal(second.payout_reference, 'TXN1', 'second call overwrote payout_reference');
});

test('referralCommissions.markVoided transitions pending -> voided', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const comm = await repos.referralCommissions.create({
    attributionId: 1101, referrerUserId: 301, referredUserId: 302,
    qualifyingOrderId: 6001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  const voided = await repos.referralCommissions.markVoided(comm.id, { voidedBy: 888, reason: 'fraud' });
  assert.equal(voided.status, 'voided');
  assert.equal(voided.voided_by, 888);
  assert.equal(voided.voided_reason, 'fraud');
  assert.ok(voided.voided_at);
});

test('referralCommissions.restorePending transitions voided -> pending', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const comm = await repos.referralCommissions.create({
    attributionId: 1201, referrerUserId: 301, referredUserId: 302,
    qualifyingOrderId: 7001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await repos.referralCommissions.markVoided(comm.id, { voidedBy: 888, reason: 'review' });
  const restored = await repos.referralCommissions.restorePending(comm.id);
  assert.equal(restored.status, 'pending');
  assert.equal(restored.voided_by, null);
  assert.equal(restored.voided_reason, null);
});

test('referralCommissions.getSummaryForReferrer aggregates correctly', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 401, email: 'sumref@test.com' });
  const repos = createRepositories(pool);
  await repos.referralCommissions.create({
    attributionId: 1, referrerUserId: 401, referredUserId: 501,
    qualifyingOrderId: 101, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await repos.referralCommissions.create({
    attributionId: 2, referrerUserId: 401, referredUserId: 502,
    qualifyingOrderId: 102, orderAmount: '28.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '8.40',
  });
  const comm3 = await repos.referralCommissions.create({
    attributionId: 3, referrerUserId: 401, referredUserId: 503,
    qualifyingOrderId: 103, orderAmount: '100.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '30.00',
  });
  await repos.referralCommissions.markPaid(comm3.id, { paidBy: 999 });
  const summary = await repos.referralCommissions.getSummaryForReferrer(401);
  assert.equal(summary.invited_count, 3);
  assert.equal(summary.paid_customers, 1);
  assert.equal(summary.pending_count, 2);
  assert.equal(Number(summary.paid_commission), 30.00);
  assert.equal(Number(summary.pending_commission), 30.90);
  assert.equal(Number(summary.total_earned), 60.90);
  assert.equal(summary.currency, 'CNY');
});

test('referralCommissions.getSummaryForAdmin aggregates global totals', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 701, email: 'admin_ref_a@test.com' });
  seedUser(pool, { id: 702, email: 'admin_ref_b@test.com' });
  seedUser(pool, { id: 801, email: 'invitee_a@test.com' });
  seedUser(pool, { id: 802, email: 'invitee_b@test.com' });
  seedUser(pool, { id: 803, email: 'invitee_c@test.com' });
  const repos = createRepositories(pool);

  await repos.referralCommissions.create({
    attributionId: 2001, referrerUserId: 701, referredUserId: 801,
    qualifyingOrderId: 9001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await repos.referralCommissions.create({
    attributionId: 2002, referrerUserId: 701, referredUserId: 802,
    qualifyingOrderId: 9002, orderAmount: '28.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '8.40',
  });
  const comm3 = await repos.referralCommissions.create({
    attributionId: 2003, referrerUserId: 702, referredUserId: 803,
    qualifyingOrderId: 9003, orderAmount: '100.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '30.00',
  });
  await repos.referralCommissions.markPaid(comm3.id, { paidBy: 999 });

  const summary = await repos.referralCommissions.getSummaryForAdmin();
  assert.equal(Number(summary.total_commissions), 3);
  assert.equal(Number(summary.total_referrers), 2);
  assert.equal(Number(summary.total_referred_customers), 3);
  assert.equal(Number(summary.pending_count), 2);
  assert.equal(Number(summary.paid_count), 1);
  assert.equal(Number(summary.voided_count), 0);
  assert.equal(Number(summary.pending_commission), 30.90);
  assert.equal(Number(summary.paid_commission), 30.00);
  assert.equal(summary.currency, 'CNY');
});

test('referralCommissions.getSummaryForAdmin returns zeroed row when no commissions exist', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const summary = await repos.referralCommissions.getSummaryForAdmin();
  assert.equal(Number(summary.total_commissions), 0);
  assert.equal(Number(summary.total_referrers), 0);
  assert.equal(Number(summary.total_referred_customers), 0);
  assert.equal(Number(summary.pending_commission), 0);
  assert.equal(Number(summary.paid_commission), 0);
});

// ===========================================================================
// Part 4: Business-flow integration tests
// ===========================================================================

async function simApplyAttribution(repos, newUserId, rawCode, registrationSource = 'email') {
  try {
    await repos.referralCodes.ensureForUser(newUserId, { generate: referral.generateReferralCode, maxRetries: 12 });
  } catch (e) { /* non-blocking */ }
  if (!rawCode || !referral.isValidReferralCodeShape(rawCode)) return { attributed: false, reason: 'no_valid_code' };
  const normalized = referral.normalizeReferralCode(rawCode);
  const codeRow = await repos.referralCodes.findByCode(normalized);
  if (!codeRow) return { attributed: false, reason: 'code_not_found' };
  if (Number(codeRow.user_id) === Number(newUserId)) return { attributed: false, reason: 'self_referral_blocked' };
  if (codeRow.referrer_user_status && codeRow.referrer_user_status !== 'active') return { attributed: false, reason: 'referrer_inactive' };
  try {
    await repos.referralAttributions.create({
      referredUserId: newUserId, referrerUserId: codeRow.user_id,
      referralCodeId: codeRow.id, registrationSource,
    });
    return { attributed: true, reason: 'created', referrerUserId: codeRow.user_id };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return { attributed: false, reason: 'already_attributed' };
    return { attributed: false, reason: 'insert_error' };
  }
}

async function simCreateCommission(conn, order, _adminUser) {
  if (!order || !order.user_id || !order.id || !order.amount) return { created: false, reason: 'invalid_order' };
  const [attrRows] = await conn.execute(
    "SELECT id, referrer_user_id, referred_user_id, status FROM referral_attributions WHERE referred_user_id = ? AND status = 'active' LIMIT 1",
    [order.user_id]
  );
  const attribution = attrRows && attrRows[0];
  if (!attribution) return { created: false, reason: 'no_attribution' };
  const [existingOrder] = await conn.execute('SELECT id FROM referral_commissions WHERE qualifying_order_id = ? LIMIT 1', [order.id]);
  if (existingOrder && existingOrder[0]) return { created: false, reason: 'commission_already_exists', commissionId: existingOrder[0].id };
  const [firstRows] = await conn.execute(
    "SELECT id FROM orders WHERE user_id = ? AND status = 'approved' AND payment_status = 'verified' ORDER BY approved_at ASC, id ASC LIMIT 1",
    [order.user_id]
  );
  const firstApproved = firstRows && firstRows[0];
  if (!firstApproved || Number(firstApproved.id) !== Number(order.id)) return { created: false, reason: 'not_first_purchase' };
  const [existing] = await conn.execute('SELECT id FROM referral_commissions WHERE attribution_id = ? LIMIT 1', [attribution.id]);
  if (existing && existing[0]) return { created: false, reason: 'commission_already_exists', commissionId: existing[0].id };
  const orderAmount = String(order.amount);
  const orderCurrency = order.currency || 'CNY';
  const commissionAmountStr = referral.computeCommissionAmount(orderAmount, referral.REFERRAL_COMMISSION_BPS);
  if (!commissionAmountStr) return { created: false, reason: 'amount_failed' };
  try {
    const [res] = await conn.execute(
      "INSERT INTO referral_commissions (attribution_id, referrer_user_id, referred_user_id, qualifying_order_id, order_amount, order_currency, commission_rate, commission_amount, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')",
      [attribution.id, attribution.referrer_user_id, attribution.referred_user_id, order.id, orderAmount, orderCurrency, referral.REFERRAL_COMMISSION_RATE, commissionAmountStr]
    );
    return { created: true, reason: 'created', commissionId: res.insertId };
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') return { created: false, reason: 'race_lost' };
    throw err;
  }
}

test('Attribution flow: valid referral code creates attribution', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 1001, email: 'referrer@test.com' });
  seedUser(pool, { id: 1002, email: 'newuser@test.com' });
  const repos = createRepositories(pool);
  await repos.referralCodes.ensureForUser(1001, { generate: () => 'SHARE01', maxRetries: 1 });
  const result = await simApplyAttribution(repos, 1002, 'share01', 'email');
  assert.equal(result.attributed, true);
  assert.equal(result.reason, 'created');
  assert.equal(result.referrerUserId, 1001);
});

test('Attribution flow: invalid code does not block registration', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 2001, email: 'newuser2@test.com' });
  const repos = createRepositories(pool);
  const result = await simApplyAttribution(repos, 2001, 'BOGUSXX', 'email');
  assert.equal(result.attributed, false);
  assert.equal(result.reason, 'code_not_found');
  const ownCode = await repos.referralCodes.findByUserId(2001);
  assert.ok(ownCode, 'user did not get their own code');
});

test('Attribution flow: self-referral is rejected', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 3001, email: 'selfref@test.com' });
  const repos = createRepositories(pool);
  await repos.referralCodes.ensureForUser(3001, { generate: () => 'SELFREF1', maxRetries: 1 });
  const result = await simApplyAttribution(repos, 3001, 'SELFREF1', 'email');
  assert.equal(result.attributed, false);
  assert.equal(result.reason, 'self_referral_blocked');
});

test('Attribution flow: duplicate attribution is idempotent', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 4001, email: 'ref@test.com' });
  seedUser(pool, { id: 4002, email: 'dup@test.com' });
  const repos = createRepositories(pool);
  await repos.referralCodes.ensureForUser(4001, { generate: () => 'DUPREF1', maxRetries: 1 });
  const first = await simApplyAttribution(repos, 4002, 'DUPREF1', 'email');
  assert.equal(first.attributed, true);
  const second = await simApplyAttribution(repos, 4002, 'DUPREF1', 'email');
  assert.equal(second.attributed, false);
  assert.equal(second.reason, 'already_attributed');
});

test('Attribution flow: Google registration source is recorded', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 5001, email: 'googleref@test.com' });
  seedUser(pool, { id: 5002, email: 'googlenew@test.com' });
  const repos = createRepositories(pool);
  await repos.referralCodes.ensureForUser(5001, { generate: () => 'GOOG0001', maxRetries: 1 });
  const result = await simApplyAttribution(repos, 5002, 'GOOG0001', 'google');
  assert.equal(result.attributed, true);
  const attr = await repos.referralAttributions.findByReferredUserId(5002);
  assert.equal(attr.registration_source, 'google');
});

test('Commission flow: first approved order creates 30% commission', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 6001, email: 'ref@test.com' });
  seedUser(pool, { id: 6002, email: 'cust@test.com' });
  const repos = createRepositories(pool);
  const conn = await pool.getConnection();
  await repos.referralCodes.ensureForUser(6001, { generate: () => 'COMM0001', maxRetries: 1 });
  await repos.referralAttributions.create({
    referredUserId: 6002, referrerUserId: 6001,
    referralCodeId: (await repos.referralCodes.findByCode('COMM0001')).id, registrationSource: 'email',
  });
  seedOrder(pool, { id: 7001, userId: 6002, amount: '75.00' });
  const result = await simCreateCommission(conn, { id: 7001, user_id: 6002, amount: '75.00', currency: 'CNY' }, { id: 999 });
  assert.equal(result.created, true);
  assert.equal(result.reason, 'created');
  const comm = await repos.referralCommissions.findById(result.commissionId);
  assert.equal(comm.order_amount, '75.00');
  assert.equal(comm.commission_rate, '0.3000');
  assert.equal(comm.commission_amount, '22.50');
  assert.equal(comm.status, 'pending');
});

test('Commission flow: second approved order does NOT create commission', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 7001, email: 'ref@test.com' });
  seedUser(pool, { id: 7002, email: 'cust@test.com' });
  const repos = createRepositories(pool);
  const conn = await pool.getConnection();
  await repos.referralCodes.ensureForUser(7001, { generate: () => 'COMM0002', maxRetries: 1 });
  await repos.referralAttributions.create({
    referredUserId: 7002, referrerUserId: 7001,
    referralCodeId: (await repos.referralCodes.findByCode('COMM0002')).id, registrationSource: 'email',
  });
  seedOrder(pool, { id: 8001, userId: 7002, amount: '75.00' });
  await simCreateCommission(conn, { id: 8001, user_id: 7002, amount: '75.00', currency: 'CNY' }, { id: 999 });
  seedOrder(pool, { id: 8002, userId: 7002, amount: '100.00' });
  const result2 = await simCreateCommission(conn, { id: 8002, user_id: 7002, amount: '100.00', currency: 'CNY' }, { id: 999 });
  assert.equal(result2.created, false, 'second commission was created');
  assert.equal(result2.reason, 'not_first_purchase');
});

test('Commission flow: repeated approval does not duplicate commission', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 8001, email: 'ref@test.com' });
  seedUser(pool, { id: 8002, email: 'cust@test.com' });
  const repos = createRepositories(pool);
  const conn = await pool.getConnection();
  await repos.referralCodes.ensureForUser(8001, { generate: () => 'COMM0003', maxRetries: 1 });
  await repos.referralAttributions.create({
    referredUserId: 8002, referrerUserId: 8001,
    referralCodeId: (await repos.referralCodes.findByCode('COMM0003')).id, registrationSource: 'email',
  });
  seedOrder(pool, { id: 9001, userId: 8002, amount: '28.00' });
  const order = { id: 9001, user_id: 8002, amount: '28.00', currency: 'CNY' };
  const r1 = await simCreateCommission(conn, order, { id: 999 });
  assert.equal(r1.created, true);
  const r2 = await simCreateCommission(conn, order, { id: 999 });
  assert.equal(r2.created, false);
  assert.equal(r2.reason, 'commission_already_exists');
  const all = pool._tables.referral_commissions.filter((c) => c.qualifying_order_id === 9001);
  assert.equal(all.length, 1, 'duplicate commission row created');
});

test('Commission flow: no attribution means no commission', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 9001, email: 'norefcust@test.com' });
  const conn = await pool.getConnection();
  seedOrder(pool, { id: 10001, userId: 9001, amount: '75.00' });
  const result = await simCreateCommission(conn, { id: 10001, user_id: 9001, amount: '75.00', currency: 'CNY' }, { id: 999 });
  assert.equal(result.created, false);
  assert.equal(result.reason, 'no_attribution');
});

test('Commission flow: exact money calculation for various amounts', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const conn = await pool.getConnection();
  const amounts = [
    { order: '75.00', expected: '22.50' },
    { order: '28.00', expected: '8.40' },
    { order: '100.00', expected: '30.00' },
    { order: '15.00', expected: '4.50' },
    { order: '45.00', expected: '13.50' },
    { order: '0.10', expected: '0.03' },
    { order: '999.99', expected: '300.00' },
  ];
  for (let i = 0; i < amounts.length; i++) {
    const { order: amt, expected } = amounts[i];
    const refId = 10000 + i * 10;
    const custId = refId + 1;
    const orderId = 20000 + i;
    seedUser(pool, { id: refId, email: `ref${i}@test.com` });
    seedUser(pool, { id: custId, email: `cust${i}@test.com` });
    const codeStr = `EXACT${String(i).padStart(4, '0')}`;
    await repos.referralCodes.ensureForUser(refId, { generate: () => codeStr, maxRetries: 1 });
    await repos.referralAttributions.create({
      referredUserId: custId, referrerUserId: refId,
      referralCodeId: (await repos.referralCodes.findByCode(codeStr)).id, registrationSource: 'email',
    });
    seedOrder(pool, { id: orderId, userId: custId, amount: amt });
    const result = await simCreateCommission(conn, { id: orderId, user_id: custId, amount: amt, currency: 'CNY' }, { id: 999 });
    assert.equal(result.created, true, `commission not created for ${amt}`);
    const comm = await repos.referralCommissions.findById(result.commissionId);
    assert.equal(comm.commission_amount, expected, `wrong commission for ${amt}: expected ${expected}, got ${comm.commission_amount}`);
    assert.equal(comm.commission_rate, '0.3000');
  }
});

test('Commission flow: historical rate/amount immutable after mark-paid', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 11001, email: 'ref@test.com' });
  seedUser(pool, { id: 11002, email: 'cust@test.com' });
  const repos = createRepositories(pool);
  const conn = await pool.getConnection();
  await repos.referralCodes.ensureForUser(11001, { generate: () => 'IMMUT001', maxRetries: 1 });
  await repos.referralAttributions.create({
    referredUserId: 11002, referrerUserId: 11001,
    referralCodeId: (await repos.referralCodes.findByCode('IMMUT001')).id, registrationSource: 'email',
  });
  seedOrder(pool, { id: 30001, userId: 11002, amount: '75.00' });
  const result = await simCreateCommission(conn, { id: 30001, user_id: 11002, amount: '75.00', currency: 'CNY' }, { id: 999 });
  const comm = await repos.referralCommissions.findById(result.commissionId);
  assert.equal(comm.commission_rate, '0.3000');
  assert.equal(comm.commission_amount, '22.50');
  assert.equal(comm.order_amount, '75.00');
  await repos.referralCommissions.markPaid(comm.id, { paidBy: 999 });
  const paid = await repos.referralCommissions.findById(comm.id);
  assert.equal(paid.commission_rate, '0.3000', 'rate changed after mark-paid');
  assert.equal(paid.commission_amount, '22.50', 'amount changed after mark-paid');
});

test('Commission flow: mark paid stores payout reference and note', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const comm = await repos.referralCommissions.create({
    attributionId: 13001, referrerUserId: 11001, referredUserId: 11002,
    qualifyingOrderId: 40001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await repos.referralCommissions.markPaid(comm.id, {
    paidBy: 999, payoutReference: 'ALIPAY-2026-08-20-001',
    payoutNote: 'Manual bank transfer to referrer Alipay account',
  });
  const paid = await repos.referralCommissions.findById(comm.id);
  assert.equal(paid.payout_reference, 'ALIPAY-2026-08-20-001');
  assert.equal(paid.payout_note, 'Manual bank transfer to referrer Alipay account');
  assert.equal(paid.paid_by, 999);
  assert.ok(paid.paid_at);
});

test('Commission flow: voided commission cannot be marked paid', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const comm = await repos.referralCommissions.create({
    attributionId: 14001, referrerUserId: 11001, referredUserId: 11002,
    qualifyingOrderId: 50001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await repos.referralCommissions.markVoided(comm.id, { voidedBy: 888, reason: 'disputed' });
  const result = await repos.referralCommissions.markPaid(comm.id, { paidBy: 999 });
  assert.equal(result.status, 'voided', 'voided commission was marked paid');
});

test('Commission flow: customer summary scoped to requesting user (IDOR by design)', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 15001, email: 'refA@test.com' });
  seedUser(pool, { id: 15002, email: 'refB@test.com' });
  const repos = createRepositories(pool);
  await repos.referralCommissions.create({
    attributionId: 1, referrerUserId: 15001, referredUserId: 15003,
    qualifyingOrderId: 60001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await repos.referralCommissions.create({
    attributionId: 2, referrerUserId: 15002, referredUserId: 15004,
    qualifyingOrderId: 60002, orderAmount: '28.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '8.40',
  });
  const summaryA = await repos.referralCommissions.getSummaryForReferrer(15001);
  assert.equal(summaryA.invited_count, 1);
  assert.equal(Number(summaryA.total_earned), 22.50);
  const summaryB = await repos.referralCommissions.getSummaryForReferrer(15002);
  assert.equal(summaryB.invited_count, 1);
  assert.equal(Number(summaryB.total_earned), 8.40);
  const summaryNone = await repos.referralCommissions.getSummaryForReferrer(99999);
  assert.equal(summaryNone.invited_count, 0);
  assert.equal(Number(summaryNone.total_earned), 0);
});

test('Commission flow: voided commissions excluded from earnings total', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 16001, email: 'ref@test.com' });
  const repos = createRepositories(pool);
  const comm1 = await repos.referralCommissions.create({
    attributionId: 1, referrerUserId: 16001, referredUserId: 1,
    qualifyingOrderId: 70001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await repos.referralCommissions.create({
    attributionId: 2, referrerUserId: 16001, referredUserId: 2,
    qualifyingOrderId: 70002, orderAmount: '100.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '30.00',
  });
  await repos.referralCommissions.markVoided(comm1.id, { voidedBy: 999, reason: 'test' });
  const summary = await repos.referralCommissions.getSummaryForReferrer(16001);
  assert.equal(summary.invited_count, 2);
  assert.equal(Number(summary.total_earned), 30.00, 'voided commission included in total');
  assert.equal(Number(summary.pending_commission), 30.00);
});

test('Audit events: REFERRAL_COMMISSION_PAID is recorded', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const comm = await repos.referralCommissions.create({
    attributionId: 17001, referrerUserId: 17001, referredUserId: 17002,
    qualifyingOrderId: 80001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  await repos.referralCommissions.markPaid(comm.id, { paidBy: 999, payoutReference: 'TXN-AUDIT', payoutNote: 'test' });
  await repos.audit.record('REFERRAL_COMMISSION_PAID', {
    actorUserId: 999, targetUserId: 17001,
    metadata: { commissionId: comm.id, payoutReference: 'TXN-AUDIT' },
  });
  const logs = await repos.audit.list({ eventTypes: ['REFERRAL_COMMISSION_PAID'] });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].event_type, 'REFERRAL_COMMISSION_PAID');
  assert.equal(logs[0].actor_user_id, 999);
  assert.equal(logs[0].target_user_id, 17001);
});

test('No secrets in commission/referral data: verify return shapes', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 18001, email: 'ref@test.com', password_hash: 'SECRET_HASH_VALUE' });
  seedUser(pool, { id: 18002, email: 'cust@test.com', password_hash: 'ANOTHER_SECRET' });
  const repos = createRepositories(pool);
  await repos.referralCodes.ensureForUser(18001, { generate: () => 'SECRETT1', maxRetries: 1 });
  await repos.referralAttributions.create({
    referredUserId: 18002, referrerUserId: 18001,
    referralCodeId: (await repos.referralCodes.findByCode('SECRETT1')).id, registrationSource: 'email',
  });
  const attr = await repos.referralAttributions.findByReferredUserId(18002);
  const comm = await repos.referralCommissions.create({
    attributionId: attr.id, referrerUserId: 18001, referredUserId: 18002,
    qualifyingOrderId: 90001, orderAmount: '75.00', orderCurrency: 'CNY',
    commissionRate: '0.3000', commissionAmount: '22.50',
  });
  const commJson = JSON.stringify(comm);
  assert.ok(!commJson.includes('password_hash'), 'commission row contains password_hash');
  assert.ok(!commJson.includes('SECRET_HASH'), 'commission row contains password hash value');
  const code = await repos.referralCodes.findByCode('SECRETT1');
  const codeJson = JSON.stringify(code);
  assert.ok(!codeJson.includes('password_hash'), 'code row contains password_hash');
});

test('Revoked referrer code does not resolve for attribution', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 19001, email: 'revokedref@test.com' });
  seedUser(pool, { id: 19002, email: 'newcust@test.com' });
  const repos = createRepositories(pool);
  await repos.referralCodes.ensureForUser(19001, { generate: () => 'REVOKED1', maxRetries: 1 });
  await repos.referralCodes.deactivate(19001);
  const found = await repos.referralCodes.findByCode('REVOKED1');
  assert.equal(found, null, 'revoked code was returned');
  const result = await simApplyAttribution(repos, 19002, 'REVOKED1', 'email');
  assert.equal(result.attributed, false);
  assert.equal(result.reason, 'code_not_found');
});

test('Referrer with inactive user status is rejected', async () => {
  const pool = createReferralMockPool();
  seedUser(pool, { id: 20001, email: 'disabled@test.com', status: 'disabled' });
  seedUser(pool, { id: 20002, email: 'new@test.com' });
  const repos = createRepositories(pool);
  pool._tables.referral_codes.push({
    id: 555, user_id: 20001, code: 'DISABLE1', status: 'active',
    created_at: new Date(), updated_at: new Date(),
  });
  const result = await simApplyAttribution(repos, 20002, 'DISABLE1', 'email');
  assert.equal(result.attributed, false);
  assert.equal(result.reason, 'referrer_inactive');
});

test('getSummaryForReferrer returns zeros for user with no commissions', async () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  const summary = await repos.referralCommissions.getSummaryForReferrer(21001);
  assert.equal(summary.invited_count, 0);
  assert.equal(summary.paid_customers, 0);
});

test('referral helpers module exports all required functions', () => {
  assert.equal(typeof referral.generateReferralCode, 'function');
  assert.equal(typeof referral.isValidReferralCodeShape, 'function');
  assert.equal(typeof referral.normalizeReferralCode, 'function');
  assert.equal(typeof referral.computeCommissionAmount, 'function');
  assert.equal(typeof referral.decimalToCents, 'function');
  assert.equal(typeof referral.centsToDecimal, 'function');
  assert.equal(typeof referral.maskEmail, 'function');
  assert.equal(typeof referral.REFERRAL_COMMISSION_RATE, 'string');
  assert.equal(typeof referral.REFERRAL_COMMISSION_BPS, 'number');
});

test('createRepositories exposes referral repository groups + existing repos', () => {
  const pool = createReferralMockPool();
  const repos = createRepositories(pool);
  assert.ok(repos.referralCodes);
  assert.ok(repos.referralAttributions);
  assert.ok(repos.referralCommissions);
  assert.ok(repos.users);
  assert.ok(repos.orders);
  assert.ok(repos.audit);
});
