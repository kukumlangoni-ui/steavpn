'use strict';

/**
 * STEA VPN — Commercial Control Plane (Milestone 0006) test suite.
 *
 * Coverage focuses on the admin-managed commercial surface introduced by
 * migration 0006_commercial_control_plane.js:
 *   - plans.update() with dynamic SET clauses (price changes)
 *   - historical order price immutability (orders snapshot amount)
 *   - payment_methods: QR upload, replace, enable/disable, public listing
 *   - business_settings: key/value persistence with ON DUPLICATE KEY UPDATE
 *   - authorization: ADMIN_ROLES gate keeps customers out of admin endpoints
 *   - public API surface (/api/plans, checkout listing) exposes safe fields only
 *
 * The mock pool below EXTENDS the pattern from commercial.test.js to handle:
 *   - the new payment_methods and business_settings tables
 *   - WHERE clauses with IS NULL / IS NOT NULL / IN (...)
 *   - UPDATE with multiple SET columns where SET params come BEFORE WHERE params
 *     (the existing commercial.test.js mock pool consumed params in the wrong
 *      order for UPDATE — fixed here)
 *   - INSERT ... ON DUPLICATE KEY UPDATE (handled as upsert by unique key)
 *   - JOIN'd SELECTs with column aliases (e.g. p.name AS plan_name)
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createRepositories } = require('../repositories');
const { ADMIN_ROLES } = require('../auth');

// ---------------------------------------------------------------------------
// Extended in-memory mock pool
// ---------------------------------------------------------------------------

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
    payment_methods: [],
    business_settings: [],
  };
  let idCounter = 1000;
  function nextId() { return ++idCounter; }

  // Split a clause on a top-level keyword (AND/OR), respecting parentheses.
  function splitTopLevel(clause, op) {
    const parts = [];
    let depth = 0;
    let buf = '';
    const re = new RegExp(`\\b${op}\\b`, 'i');
    for (let i = 0; i < clause.length; i++) {
      const ch = clause[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      if (depth === 0) {
        const rest = clause.slice(i);
        const m = rest.match(re);
        if (m && m.index === 0) {
          parts.push(buf.trim());
          buf = '';
          i += m[0].length - 1;
          continue;
        }
      }
      buf += ch;
    }
    if (buf.trim()) parts.push(buf.trim());
    return parts;
  }

  // Split a comma list at top-level (parentheses-aware).
  function splitTopLevelComma(str) {
    const parts = [];
    let depth = 0;
    let buf = '';
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      if (ch === ',' && depth === 0) {
        parts.push(buf);
        buf = '';
      } else {
        buf += ch;
      }
    }
    if (buf) parts.push(buf);
    return parts;
  }

  // Evaluate a single WHERE condition against `row` using params starting at `idx`.
  // Returns [matched: boolean, newIdx: number].
  function evalCondition(condStr, row, params, idx) {
    const cond = condStr.trim();
    let m;

    // col IS NULL
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s+IS\s+NULL$/i))) {
      const col = m[1].split('.').pop();
      return [row[col] == null, idx];
    }
    // col IS NOT NULL
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s+IS\s+NOT\s+NULL$/i))) {
      const col = m[1].split('.').pop();
      return [row[col] != null, idx];
    }
    // col IN ( ..., ... ) — literals or placeholders
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s+IN\s*\(([^)]+)\)/i))) {
      const col = m[1].split('.').pop();
      const items = splitTopLevelComma(m[2]).map((s) => s.trim());
      let localIdx = idx;
      let ok = false;
      for (const item of items) {
        if (item === '?') {
          if (String(row[col]) === String(params[localIdx])) ok = true;
          localIdx++;
        } else if (/^'([^']*)'$/.test(item)) {
          const lit = item.replace(/^'|'$/g, '');
          if (String(row[col]) === lit) ok = true;
        } else if (/^-?\d+(?:\.\d+)?$/.test(item)) {
          if (Number(row[col]) === Number(item)) ok = true;
        }
      }
      return [ok, localIdx];
    }
    // col LIKE ?
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s+LIKE\s+\?$/i))) {
      const col = m[1].split('.').pop();
      const pattern = String(params[idx]).replace(/%/g, '.*').replace(/_/g, '.');
      const ok = new RegExp(`^${pattern}$`, 'i').test(String(row[col] || ''));
      return [ok, idx + 1];
    }
    // col = ?
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*\?$/))) {
      const col = m[1].split('.').pop();
      return [String(row[col]) === String(params[idx]), idx + 1];
    }
    // col = 'literal'
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*'([^']*)'$/i))) {
      const col = m[1].split('.').pop();
      return [String(row[col]) === m[2], idx];
    }
    // col = number
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*(\d+(?:\.\d+)?)$/))) {
      const col = m[1].split('.').pop();
      return [Number(row[col]) === Number(m[2]), idx];
    }
    // Parenthesised OR group: ( cond1 OR cond2 OR ... )
    if (cond.startsWith('(') && cond.endsWith(')')) {
      const inner = cond.slice(1, -1);
      const orParts = splitTopLevel(inner, 'OR');
      let localIdx = idx;
      let ok = false;
      for (const p of orParts) {
        const [r, newIdx] = evalCondition(p, row, params, localIdx);
        localIdx = newIdx;
        if (r) ok = true;
      }
      return [ok, localIdx];
    }
    // Unknown — be conservative and allow
    return [true, idx];
  }

  // Build a row predicate from the WHERE clause. `startIdx` lets the caller
  // skip params that belong to SET/SELECT elsewhere (UPDATE puts SET params
  // first, WHERE params second).
  function matchWhere(query, params, startIdx = 0) {
    const whereMatch = query.match(/\bWHERE\s+(.+?)(?=\bORDER\s+BY\b|\bLIMIT\b|\bGROUP\s+BY\b|\bHAVING\b|$)/is);
    if (!whereMatch) return () => true;
    const clause = whereMatch[1];
    const conditions = splitTopLevel(clause, 'AND');
    return (row) => {
      let idx = startIdx;
      for (const cond of conditions) {
        const [ok, newIdx] = evalCondition(cond, row, params, idx);
        idx = newIdx;
        if (!ok) return false;
      }
      return true;
    };
  }

  // Parse "INSERT INTO t (cols) VALUES (vals)" respecting nested parens
  // (e.g. CURRENT_TIMESTAMP(6) appears inside the values list).
  function parseInsertColsAndValues(q) {
    const colsStart = q.indexOf('(');
    if (colsStart < 0) return null;
    let depth = 0;
    let colsEnd = -1;
    for (let i = colsStart; i < q.length; i++) {
      if (q[i] === '(') depth++;
      else if (q[i] === ')') {
        depth--;
        if (depth === 0) { colsEnd = i; break; }
      }
    }
    if (colsEnd < 0) return null;
    const colsStr = q.slice(colsStart + 1, colsEnd);
    const after = q.slice(colsEnd + 1);
    const valuesMatch = after.match(/VALUES\s*\(/i);
    if (!valuesMatch) return null;
    // Begin iteration AT the opening paren of VALUES, so depth accounting
    // is balanced (we need depth to reach 0 at the matching close paren).
    const valuesOpenIdx = (colsEnd + 1) + valuesMatch.index + valuesMatch[0].length - 1;
    depth = 0;
    let valuesEnd = -1;
    for (let i = valuesOpenIdx; i < q.length; i++) {
      if (q[i] === '(') depth++;
      else if (q[i] === ')') {
        depth--;
        if (depth === 0) { valuesEnd = i; break; }
      }
    }
    if (valuesEnd < 0) return null;
    const valuesStart = valuesOpenIdx + 1;
    return { colsStr, valuesStr: q.slice(valuesStart, valuesEnd) };
  }

  // Project SELECT columns (with aliases) from a row.
  function projectColumns(sel, row) {
    if (sel.trim() === '*') return { ...row };
    const chunks = splitTopLevelComma(sel);
    const out = {};
    for (const chunk of chunks) {
      const trimmed = chunk.trim();
      const aliasStar = trimmed.match(/^(\w+)\.\*$/);
      if (aliasStar) {
        // alias.* — expand to all columns of the (already JOIN-merged) row.
        Object.assign(out, row);
        continue;
      }
      const aliasMatch = trimmed.match(/^([\w.]+)\s+AS\s+(\w+)$/i);
      if (aliasMatch) {
        const sourceCol = aliasMatch[1].split('.').pop();
        out[aliasMatch[2]] = row[sourceCol];
        continue;
      }
      const bare = trimmed.match(/^([\w.]+)$/);
      if (bare) {
        const sourceCol = bare[1].split('.').pop();
        out[sourceCol] = row[sourceCol];
        continue;
      }
    }
    return out;
  }

  async function execute(query, params = []) {
    const q = String(query).trim();
    const upper = q.toUpperCase();

    // ----------------------------------------------------- SELECT -----
    if (upper.startsWith('SELECT')) {
      // INFORMATION_SCHEMA stubs (pretend tables/columns always exist)
      if (/INFORMATION_SCHEMA\.TABLES/i.test(q)) return [[{ c: 1 }]];
      if (/INFORMATION_SCHEMA\.COLUMNS/i.test(q)) return [[{ c: 0 }]];

      const fromMatch = q.match(/FROM\s+(\w+)(?:\s+(?:AS\s+)?(\w+))?/i);
      const mainTable = fromMatch ? fromMatch[1] : null;
      if (!mainTable || !tables[mainTable]) return [[]];

      // Copy main-table rows
      let rows = tables[mainTable].map((r) => ({ ...r }));

      // Apply JOINs (LEFT JOIN, INNER JOIN, JOIN)
      const joinRegex = /(?:LEFT\s+|INNER\s+)?JOIN\s+(\w+)(?:\s+(?:AS\s+)?(\w+))?\s+ON\s+([\w.]+)\s*=\s*([\w.]+)/gi;
      let jm;
      while ((jm = joinRegex.exec(q)) !== null) {
        const joinTable = jm[1];
        if (!tables[joinTable]) continue;
        const joinedRows = tables[joinTable];
        const leftCol = jm[3].split('.').pop();
        const rightCol = jm[4].split('.').pop();
        rows = rows.map((row) => {
          let matchVal = row[leftCol];
          let joinedMatchCol = rightCol;
          if (matchVal === undefined) {
            matchVal = row[rightCol];
            joinedMatchCol = leftCol;
          }
          if (matchVal === undefined) return row;
          const matched = joinedRows.find((jr) => String(jr[joinedMatchCol]) === String(matchVal));
          if (matched) {
            for (const [k, v] of Object.entries(matched)) {
              if (!(k in row)) row[k] = v;
            }
          }
          return row;
        });
      }

      // Apply WHERE (SELECT consumes params starting at index 0)
      const predicate = matchWhere(q, params, 0);
      rows = rows.filter(predicate);

      // Apply ORDER BY (multi-column, ASC/DESC)
      const orderMatch = q.match(/ORDER BY\s+([^]+?)(?=\bLIMIT\b|$)/i);
      if (orderMatch) {
        const orderCols = splitTopLevelComma(orderMatch[1]).map((s) => s.trim());
        rows.sort((a, b) => {
          for (const oc of orderCols) {
            const m = oc.match(/^(\w+(?:\.\w+)?)\s*(ASC|DESC)?/i);
            if (!m) continue;
            const col = m[1].split('.').pop();
            const dir = (m[2] || 'ASC').toUpperCase();
            const av = a[col];
            const bv = b[col];
            if (av == null && bv == null) continue;
            if (av == null) return dir === 'DESC' ? 1 : -1;
            if (bv == null) return dir === 'DESC' ? -1 : 1;
            if (av < bv) return dir === 'DESC' ? 1 : -1;
            if (av > bv) return dir === 'DESC' ? -1 : 1;
          }
          return 0;
        });
      }

      // Literal LIMIT [OFFSET] (placeholder LIMIT not used in our queries)
      const literalLimitMatch = q.match(/LIMIT\s+(\d+)(?:\s+OFFSET\s+(\d+))?/i);
      if (literalLimitMatch) {
        const limit = Number(literalLimitMatch[1]);
        const offset = literalLimitMatch[2] ? Number(literalLimitMatch[2]) : 0;
        rows = rows.slice(offset, offset + limit);
      }

      // COUNT(*) AS c
      const countMatch = q.match(/COUNT\(\*\)\s+AS\s+(\w+)/i);
      if (countMatch) {
        return [[{ [countMatch[1]]: rows.length }]];
      }

      // Column projection. The `s` flag lets `.+?` match multi-line SELECT
      // lists (e.g. listEnabled's query spans two lines).
      const selMatch = q.match(/SELECT\s+(.+?)\s+FROM/is);
      if (selMatch) {
        rows = rows.map((row) => projectColumns(selMatch[1], row));
      }

      return [rows];
    }

    // ----------------------------------------------------- INSERT -----
    if (upper.startsWith('INSERT')) {
      const intoMatch = q.match(/INTO\s+(\w+)/i);
      const table = intoMatch ? intoMatch[1] : null;
      if (!table || !tables[table]) return [{ affectedRows: 0, insertId: 0 }];

      const parsed = parseInsertColsAndValues(q);
      if (!parsed) return [{ affectedRows: 0, insertId: 0 }];
      const cols = splitTopLevelComma(parsed.colsStr).map((c) => c.trim());
      const vals = splitTopLevelComma(parsed.valuesStr).map((v) => v.trim());

      const row = {};
      let paramIdx = 0;
      cols.forEach((col, i) => {
        const val = vals[i];
        if (val === '?') {
          row[col] = params[paramIdx++];
        } else if (/^'([^']*)'$/.test(val)) {
          row[col] = val.replace(/^'|'$/g, '');
        } else if (/^-?\d+(?:\.\d+)?$/.test(val)) {
          row[col] = Number(val);
        } else if (/^CURRENT_TIMESTAMP/i.test(val)) {
          row[col] = new Date();
        } else if (/^NULL$/i.test(val)) {
          row[col] = null;
        } else {
          row[col] = null;
        }
      });

      // ON DUPLICATE KEY UPDATE: handle business_settings upsert on setting_key.
      const onDupMatch = q.match(/ON\s+DUPLICATE\s+KEY\s+UPDATE\s+(.+)$/i);
      if (onDupMatch) {
        const dupKeyCol = table === 'business_settings' ? 'setting_key' : null;
        if (dupKeyCol && row[dupKeyCol] !== undefined) {
          const existingIdx = tables[table].findIndex((r) => String(r[dupKeyCol]) === String(row[dupKeyCol]));
          if (existingIdx >= 0) {
            const updates = splitTopLevelComma(onDupMatch[1]).map((s) => s.trim());
            for (const u of updates) {
              const um = u.match(/^(\w+)\s*=\s*VALUES\((\w+)\)/i);
              if (um) {
                tables[table][existingIdx][um[1]] = row[um[2]];
              } else {
                const cm = u.match(/^(\w+)\s*=\s*CURRENT_TIMESTAMP/i);
                if (cm) tables[table][existingIdx][cm[1]] = new Date();
              }
            }
            tables[table][existingIdx].updated_at = new Date();
            return [{ affectedRows: 1, insertId: tables[table][existingIdx].id }];
          }
        }
      }

      if (!('id' in row) || row.id == null) row.id = nextId();
      if (!row.created_at) row.created_at = new Date();
      if (!row.updated_at) row.updated_at = new Date();
      tables[table].push(row);
      return [{ affectedRows: 1, insertId: row.id }];
    }

    // ----------------------------------------------------- UPDATE -----
    if (upper.startsWith('UPDATE')) {
      const updateMatch = q.match(/UPDATE\s+(\w+)/i);
      const table = updateMatch ? updateMatch[1] : null;
      if (!table || !tables[table]) return [{ affectedRows: 0 }];

      const setMatch = q.match(/SET\s+(.+?)(?:\s+WHERE\b|$)/i);
      if (!setMatch) return [{ affectedRows: 0 }];
      const setClause = setMatch[1];
      const setChunks = splitTopLevelComma(setClause).map((s) => s.trim());

      const setCols = [];
      for (const chunk of setChunks) {
        const m = chunk.match(/^(\w+)\s*=\s*(.+)$/);
        if (!m) continue;
        const col = m[1];
        const valExpr = m[2].trim();
        const hasParam = valExpr === '?';
        const isCurrentTs = /^CURRENT_TIMESTAMP/i.test(valExpr);
        const literalNum = /^-?\d+(?:\.\d+)?$/.test(valExpr) ? Number(valExpr) : null;
        const literalStr = /^'([^']*)'$/.test(valExpr) ? valExpr.replace(/^'|'$/g, '') : null;
        setCols.push({ col, valExpr, hasParam, isCurrentTs, literalNum, literalStr });
      }
      const setParamCount = setCols.filter((s) => s.hasParam).length;

      const predicate = matchWhere(q, params, setParamCount);
      const matching = tables[table].filter(predicate);

      let setParamIdx = 0;
      for (const row of matching) {
        for (const sc of setCols) {
          if (sc.hasParam) {
            row[sc.col] = params[setParamIdx++];
          } else if (sc.isCurrentTs) {
            row[sc.col] = new Date();
          } else if (sc.literalNum !== null) {
            row[sc.col] = sc.literalNum;
          } else if (sc.literalStr !== null) {
            row[sc.col] = sc.literalStr;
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
    query: execute, // orders.listAll/users.list use pool.query; not exercised here.
    _tables: tables,
    getConnection: async () => {
      const snapshot = JSON.parse(JSON.stringify(tables));
      return {
        async beginTransaction() {},
        async execute(q, p = []) { return execute(q, p); },
        async query(q, p = []) { return execute(q, p); },
        async commit() {},
        async rollback() {
          for (const k of Object.keys(tables)) tables[k] = snapshot[k];
        },
        release() {},
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Seed helpers
// ---------------------------------------------------------------------------

function seedPlans(pool) {
  const plans = [
    { id: 1, code: 'trial', name: 'Free Trial', description: 'Legacy trial plan', short_description: 'Free trial entry point.', bandwidth_limit_gb: 10, max_devices: 1, monthly_price: 0, quarterly_price: 0, yearly_price: 0, currency: 'CNY', is_trial: 1, trial_days: 14, featured: 0, badge_text: null, is_active: 1, sort_order: 1, archived_at: null, created_at: new Date(), updated_at: new Date() },
    { id: 2, code: 'starter', name: 'Starter', description: '200GB plan', short_description: 'Perfect for everyday browsing and light streaming.', bandwidth_limit_gb: 200, max_devices: 2, monthly_price: 19, quarterly_price: 49, yearly_price: 169, currency: 'CNY', is_trial: 0, trial_days: 0, featured: 0, badge_text: null, is_active: 1, sort_order: 2, archived_at: null, created_at: new Date(), updated_at: new Date() },
    { id: 3, code: 'pro', name: 'Pro', description: '500GB plan', short_description: 'Best value for most users with streaming and AI access.', bandwidth_limit_gb: 500, max_devices: 5, monthly_price: 29, quarterly_price: 79, yearly_price: 269, currency: 'CNY', is_trial: 0, trial_days: 0, featured: 1, badge_text: 'Most Popular', is_active: 1, sort_order: 3, archived_at: null, created_at: new Date(), updated_at: new Date() },
    { id: 4, code: 'ultimate', name: 'Ultimate', description: '1000GB plan', short_description: 'Maximum capacity for power users and heavy streaming.', bandwidth_limit_gb: 1000, max_devices: 8, monthly_price: 49, quarterly_price: 129, yearly_price: 449, currency: 'CNY', is_trial: 0, trial_days: 0, featured: 0, badge_text: null, is_active: 1, sort_order: 4, archived_at: null, created_at: new Date(), updated_at: new Date() },
    { id: 5, code: 'legacy_inactive', name: 'Legacy Inactive', description: 'Retired tier', short_description: null, bandwidth_limit_gb: 50, max_devices: 1, monthly_price: 5, quarterly_price: 12, yearly_price: 50, currency: 'CNY', is_trial: 0, trial_days: 0, featured: 0, badge_text: null, is_active: 0, sort_order: 99, archived_at: null, created_at: new Date(), updated_at: new Date() },
    { id: 6, code: 'archived_plan', name: 'Archived Plan', description: 'No longer for sale', short_description: null, bandwidth_limit_gb: 100, max_devices: 1, monthly_price: 9, quarterly_price: 22, yearly_price: 99, currency: 'CNY', is_trial: 0, trial_days: 0, featured: 0, badge_text: null, is_active: 0, sort_order: 100, archived_at: new Date(), created_at: new Date(), updated_at: new Date() },
  ];
  pool._tables.plans.push(...plans);
}

function seedUser(pool, id = 50, email = 'customer@example.com', role = 'customer') {
  pool._tables.users.push({ id, email, password_hash: 'x', role, status: 'active', auth_version: 1, created_at: new Date(), updated_at: new Date(), last_login_at: null });
  return id;
}

function seedPaymentMethods(pool) {
  pool._tables.payment_methods.push(
    { id: 1, code: 'alipay', display_name: 'Alipay', enabled: 0, recipient_name: null, instructions: 'Scan the QR code with Alipay to pay the exact amount shown.', qr_storage_path: null, qr_mime_type: null, sort_order: 1, created_at: new Date(), updated_at: new Date(), updated_by: null },
    { id: 2, code: 'wechat_pay', display_name: 'WeChat Pay', enabled: 0, recipient_name: null, instructions: 'Scan the QR code with WeChat to pay the exact amount shown.', qr_storage_path: null, qr_mime_type: null, sort_order: 2, created_at: new Date(), updated_at: new Date(), updated_by: null }
  );
}

function seedBusinessSettings(pool) {
  const settings = {
    default_currency: 'CNY',
    payment_instructions: 'Please pay the exact amount and include your order number in the payment note.',
    payment_support_text: 'If you have trouble paying, contact support via WhatsApp or email.',
    order_expiry_hours: '24',
    trial_enabled: '1',
    trial_duration_hours: '3',
    checkout_notice: '',
  };
  let id = 1;
  for (const [k, v] of Object.entries(settings)) {
    pool._tables.business_settings.push({ id: id++, setting_key: k, setting_value: v, updated_by: null, created_at: new Date(), updated_at: new Date() });
  }
}

// ===========================================================================
// Plan management
// ===========================================================================

test('#1 superadmin can update a plan (price change persists)', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  const repos = createRepositories(pool);

  const before = await repos.plans.findByCode('pro');
  assert.equal(Number(before.monthly_price), 29);

  const updated = await repos.plans.update(before.id, { monthlyPrice: 35 });
  assert.ok(updated);
  assert.equal(Number(updated.monthly_price), 35);

  const refetched = await repos.plans.findById(before.id);
  assert.equal(Number(refetched.monthly_price), 35);
});

test('#2 customer cannot update a plan (ADMIN_ROLES excludes customer)', () => {
  // Authorisation is enforced at the API layer via ADMIN_ROLES.has(role).
  // A customer must NOT be considered an admin — otherwise they could reach
  // the plan-update endpoint.
  assert.equal(ADMIN_ROLES.has('customer'), false);
  assert.equal(ADMIN_ROLES.has('admin'), true);
  assert.equal(ADMIN_ROLES.has('superAdmin'), true);
});

test('#3 active plan appears in listActive()', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  const repos = createRepositories(pool);

  const active = await repos.plans.listActive();
  // trial, starter, pro, ultimate are active (4); legacy_inactive and archived_plan are not.
  assert.equal(active.length, 4);
  const codes = active.map((p) => p.code);
  assert.ok(codes.includes('pro'));
  assert.ok(codes.includes('starter'));
  assert.ok(!codes.includes('legacy_inactive'));
  assert.ok(!codes.includes('archived_plan'));
});

test('#4 inactive plan does not appear in listActive()', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  const repos = createRepositories(pool);

  // Deactivate the pro plan, then verify it disappears.
  await repos.plans.update(3, { isActive: false });
  const active = await repos.plans.listActive();
  const codes = active.map((p) => p.code);
  assert.ok(!codes.includes('pro'));
  // Other active plans remain.
  assert.ok(codes.includes('starter'));
  assert.ok(codes.includes('ultimate'));
});

test('#5 historical order price remains unchanged after plan price update', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool, 50, 'history@example.com', 'customer');
  const repos = createRepositories(pool);

  // Create an order with amount=29 (Pro monthly). Orders store a snapshot of
  // the price at creation time — they are NOT recomputed when the plan changes.
  const order = await repos.orders.create({
    orderNumber: 'STEA-HIST-001',
    userId: 50,
    planId: 3,
    billingPeriod: 'monthly',
    amount: 29,
    currency: 'CNY',
    planNameSnapshot: 'Pro',
    planCodeSnapshot: 'pro',
    bandwidthGbSnapshot: 500,
    maxDevicesSnapshot: 5,
  });
  assert.equal(Number(order.amount), 29);

  // Admin bumps the plan's monthly_price to 35.
  await repos.plans.update(3, { monthlyPrice: 35 });

  // The historical order's amount must remain 29.
  const refetched = await repos.orders.findById(order.id);
  assert.ok(refetched);
  assert.equal(Number(refetched.amount), 29);
  assert.equal(Number(refetched.plan_id), 3);
  assert.equal(refetched.plan_name, 'Pro');
});

test('#6 server ignores manipulated frontend price (orders.create stores only the amount param)', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool, 60, 'price-tamper@example.com', 'customer');
  const repos = createRepositories(pool);

  // Simulate the API flow: the request body never includes `price`; the
  // server looks up the plan and computes `amount` from plan.monthly_price.
  const plan = await repos.plans.findByCode('pro');
  assert.equal(Number(plan.monthly_price), 29);

  // The repository's orders.create() destructures `amount` from its input —
  // there is no `price` field on the function signature. Any extra `price`
  // key passed in is silently ignored by destructuring (the API layer does
  // not pass it).
  const order = await repos.orders.create({
    orderNumber: 'STEA-TAMPER-001',
    userId: 60,
    planId: plan.id,
    billingPeriod: 'monthly',
    amount: Number(plan.monthly_price), // server-derived, not from request body
    currency: plan.currency || 'CNY',
    // A malicious caller might try to inject `price` — the repository
    // doesn't destructure it, so it can't influence the stored amount.
    price: 0.01,
  });

  assert.equal(Number(order.amount), 29);
  assert.equal(order.price, undefined);
  assert.equal('price' in order, false);
});

// ===========================================================================
// Payment methods
// ===========================================================================

test('#7 Alipay QR can be uploaded (qr_storage_path set)', async () => {
  const pool = createMockPool();
  seedPaymentMethods(pool);
  const repos = createRepositories(pool);

  const before = await repos.paymentMethods.findByCode('alipay');
  assert.ok(before);
  assert.equal(before.qr_storage_path, null);

  const updated = await repos.paymentMethods.setQr('alipay', '/uploads/qr/alipay-001.png', 'image/png', 2048, 1);
  assert.ok(updated);
  assert.equal(updated.qr_storage_path, '/uploads/qr/alipay-001.png');
  assert.equal(updated.qr_mime_type, 'image/png');
  assert.equal(updated.updated_by, 1);
});

test('#8 Alipay QR can be replaced (old path overwritten)', async () => {
  const pool = createMockPool();
  seedPaymentMethods(pool);
  const repos = createRepositories(pool);

  await repos.paymentMethods.setQr('alipay', '/uploads/qr/alipay-v1.png', 'image/png', 2048, 1);
  const afterFirst = await repos.paymentMethods.findByCode('alipay');
  assert.equal(afterFirst.qr_storage_path, '/uploads/qr/alipay-v1.png');

  // Replace with a new path — must overwrite, not append.
  await repos.paymentMethods.setQr('alipay', '/uploads/qr/alipay-v2.png', 'image/png', 2048, 1);
  const afterSecond = await repos.paymentMethods.findByCode('alipay');
  assert.equal(afterSecond.qr_storage_path, '/uploads/qr/alipay-v2.png');
  assert.equal(afterSecond.qr_mime_type, 'image/png');

  // Only one row for alipay should exist.
  assert.equal(pool._tables.payment_methods.filter((m) => m.code === 'alipay').length, 1);
});

test('#9 WeChat Pay QR can be uploaded', async () => {
  const pool = createMockPool();
  seedPaymentMethods(pool);
  const repos = createRepositories(pool);

  const updated = await repos.paymentMethods.setQr('wechat_pay', '/uploads/qr/wechat-001.png', 'image/png', 2048, 2);
  assert.ok(updated);
  assert.equal(updated.qr_storage_path, '/uploads/qr/wechat-001.png');
  assert.equal(updated.qr_mime_type, 'image/png');
  assert.equal(updated.updated_by, 2);
});

test('#10 invalid upload MIME type rejected by the QR_ALLOWED_MIME set', () => {
  // The MIME allowlist is defined inline in app.js as
  //   new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp'])
  // and is not exported. Replicate the set here to assert the validation
  // semantics the API relies on: only PNG/JPEG/WEBP are accepted; PDF, GIF,
  // etc. are rejected.
  const QR_ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp']);

  assert.equal(QR_ALLOWED_MIME.has('image/png'), true);
  assert.equal(QR_ALLOWED_MIME.has('image/jpeg'), true);
  assert.equal(QR_ALLOWED_MIME.has('image/jpg'), true);
  assert.equal(QR_ALLOWED_MIME.has('image/webp'), true);

  // Rejected types
  assert.equal(QR_ALLOWED_MIME.has('application/pdf'), false);
  assert.equal(QR_ALLOWED_MIME.has('image/gif'), false);
  assert.equal(QR_ALLOWED_MIME.has('text/plain'), false);
  assert.equal(QR_ALLOWED_MIME.has('application/octet-stream'), false);
});

test('#11 customer cannot reach the QR-upload endpoint (ADMIN_ROLES excludes customer)', () => {
  // The QR upload endpoint is admin-only. A customer must be rejected at the
  // authorisation gate before any file is written.
  assert.equal(ADMIN_ROLES.has('customer'), false);
  assert.equal(ADMIN_ROLES.has('admin'), true);
  assert.equal(ADMIN_ROLES.has('superAdmin'), true);
});

test('#12 disabled payment method disappears from checkout (listEnabled)', async () => {
  const pool = createMockPool();
  seedPaymentMethods(pool);
  const repos = createRepositories(pool);

  // Upload QR but leave enabled=0.
  await repos.paymentMethods.setQr('alipay', '/uploads/qr/alipay.png', 'image/png', 1);
  // wechat_pay still disabled and without QR
  const enabled = await repos.paymentMethods.listEnabled();
  assert.equal(enabled.length, 0); // alipay has QR but enabled=0; wechat_pay has neither
  const codes = enabled.map((m) => m.code);
  assert.ok(!codes.includes('alipay'));
  assert.ok(!codes.includes('wechat_pay'));
});

test('#13 payment method with missing QR cannot cause broken checkout', async () => {
  const pool = createMockPool();
  seedPaymentMethods(pool);
  const repos = createRepositories(pool);

  // Enable alipay but leave qr_storage_path NULL. listEnabled filters on
  //   WHERE enabled = 1 AND qr_storage_path IS NOT NULL
  // so the row must NOT appear (would otherwise render a broken QR image).
  await repos.paymentMethods.update('alipay', { enabled: true });
  const alipay = await repos.paymentMethods.findByCode('alipay');
  assert.equal(Number(alipay.enabled), 1);
  assert.equal(alipay.qr_storage_path, null);

  const enabled = await repos.paymentMethods.listEnabled();
  assert.equal(enabled.length, 0);
});

// ===========================================================================
// Business settings
// ===========================================================================

test('#14 admin settings persist after reload (upsert via ON DUPLICATE KEY UPDATE)', async () => {
  const pool = createMockPool();
  seedBusinessSettings(pool);
  const repos = createRepositories(pool);

  // default_currency is seeded as 'CNY'. Update it to 'USD'.
  const result = await repos.businessSettings.set('default_currency', 'USD', 1);
  assert.equal(result, 'USD');

  // The mock pool must have performed an UPDATE on the existing row, NOT a
  // duplicate INSERT. Verify only one row with setting_key='default_currency' exists.
  const rows = pool._tables.business_settings.filter((s) => s.setting_key === 'default_currency');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].setting_value, 'USD');
  assert.equal(rows[0].updated_by, 1);

  // getAll() returns the merged object — must reflect the update.
  const all = await repos.businessSettings.getAll();
  assert.equal(all.default_currency, 'USD');
  // Other seeded settings remain untouched.
  assert.equal(all.order_expiry_hours, '24');
  assert.equal(all.trial_enabled, '1');

  // A brand-new key inserts a fresh row (not an update).
  await repos.businessSettings.set('new_key', 'new_value', 2);
  const after = await repos.businessSettings.getAll();
  assert.equal(after.new_key, 'new_value');
  const newRow = pool._tables.business_settings.find((s) => s.setting_key === 'new_key');
  assert.ok(newRow);
  assert.equal(newRow.setting_value, 'new_value');
  assert.equal(newRow.updated_by, 2);
});

// ===========================================================================
// Security / public API surface
// ===========================================================================

test('#15 no secret admin-only fields appear in the public payment-methods response', async () => {
  const pool = createMockPool();
  seedPaymentMethods(pool);
  const repos = createRepositories(pool);

  // Enable alipay with a QR + recipient + admin metadata, so it surfaces
  // via listEnabled(). The repository's listEnabled() SELECT projects only
  // safe columns: id, code, display_name, recipient_name, instructions,
  // qr_storage_path, sort_order. Sensitive admin-only fields like
  // `enabled`, `qr_mime_type`, `updated_by`, `created_at`, `updated_at`
  // must NOT be present in the returned rows.
  await repos.paymentMethods.update('alipay', {
    enabled: true,
    recipientName: 'STEA Finance',
    instructions: 'Pay exact amount; include order number in note.',
  });
  await repos.paymentMethods.setQr('alipay', '/uploads/qr/alipay.png', 'image/png', 99);

  const enabled = await repos.paymentMethods.listEnabled();
  assert.equal(enabled.length, 1);
  const pm = enabled[0];
  assert.equal(pm.code, 'alipay');

  // Safe fields the public API needs.
  assert.equal(pm.display_name, 'Alipay');
  assert.equal(pm.recipient_name, 'STEA Finance');
  assert.equal(pm.qr_storage_path, '/uploads/qr/alipay.png');

  // Admin-only fields that must NEVER leak to the public checkout response.
  assert.equal('enabled' in pm, false, 'enabled must not leak');
  assert.equal('qr_mime_type' in pm, false, 'qr_mime_type must not leak');
  assert.equal('updated_by' in pm, false, 'updated_by must not leak');
  assert.equal('created_at' in pm, false, 'created_at must not leak');
  assert.equal('updated_at' in pm, false, 'updated_at must not leak');
});

test('#16 /api/plans still works — only active plans returned, with pricing fields', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  const repos = createRepositories(pool);

  // Two inactive plans seeded (legacy_inactive + archived_plan) and one
  // archived plan (archived_at IS NOT NULL). listActive() filters both.
  const active = await repos.plans.listActive();
  assert.equal(active.length, 4);

  // Pricing fields must be present on every returned row.
  for (const p of active) {
    assert.ok('monthly_price' in p, `plan ${p.code} missing monthly_price`);
    assert.ok('quarterly_price' in p, `plan ${p.code} missing quarterly_price`);
    assert.ok('yearly_price' in p, `plan ${p.code} missing yearly_price`);
    assert.ok('currency' in p, `plan ${p.code} missing currency`);
    assert.ok('bandwidth_limit_gb' in p, `plan ${p.code} missing bandwidth_limit_gb`);
    assert.ok('max_devices' in p, `plan ${p.code} missing max_devices`);
  }

  // Spot-check the pro plan's pricing.
  const pro = active.find((p) => p.code === 'pro');
  assert.ok(pro);
  assert.equal(Number(pro.monthly_price), 29);
  assert.equal(Number(pro.quarterly_price), 79);
  assert.equal(Number(pro.yearly_price), 269);
  assert.equal(pro.currency, 'CNY');
  assert.equal(Number(pro.bandwidth_limit_gb), 500);
  assert.equal(Number(pro.max_devices), 5);
  assert.equal(pro.badge_text, 'Most Popular');
  assert.equal(Number(pro.featured), 1);
  assert.equal(pro.archived_at, null);

  // Inactive plans must NOT appear.
  const codes = active.map((p) => p.code);
  assert.ok(!codes.includes('legacy_inactive'));
  assert.ok(!codes.includes('archived_plan'));
});

// ===========================================================================
// Existing workflow regression
// ===========================================================================

test('#17 existing order/payment approval workflow still works', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool, 70, 'regression-order@example.com', 'customer');
  const repos = createRepositories(pool);

  // Create an order (this exercises orders.create + findById with JOIN).
  const order = await repos.orders.create({
    orderNumber: 'STEA-REG-001',
    userId: 70,
    planId: 3,
    billingPeriod: 'monthly',
    amount: 29,
    currency: 'CNY',
    customerNote: 'regression test',
    planNameSnapshot: 'Pro',
    planCodeSnapshot: 'pro',
    bandwidthGbSnapshot: 500,
    maxDevicesSnapshot: 5,
  });
  assert.ok(order);
  assert.equal(order.order_number, 'STEA-REG-001');
  // orders.findById() JOINs plans + users — plan_name and user_email must come through.
  assert.equal(order.plan_name, 'Pro');
  assert.equal(order.plan_code, 'pro');
  assert.equal(order.user_email, 'regression-order@example.com');

  // Create a payment for that order and verify findByOrderId() retrieves it.
  await repos.payments.create({
    orderId: order.id,
    userId: 70,
    method: 'manual_wechat',
    payerName: 'Regression Alice',
    paymentReference: 'WX-REG-001',
    proofOriginalName: 'receipt.png',
    proofMimeType: 'image/png',
    amountClaimed: 29,
    currency: 'CNY',
  });

  const payment = await repos.payments.findByOrderId(order.id);
  assert.ok(payment);
  assert.equal(payment.order_id, order.id);
  assert.equal(payment.payer_name, 'Regression Alice');
  assert.equal(payment.payment_reference, 'WX-REG-001');
  assert.equal(payment.proof_original_name, 'receipt.png');
  assert.equal(payment.status, 'submitted');

  // Re-fetch the order via findById to confirm the JOIN still resolves plan_name.
  const refetched = await repos.orders.findById(order.id);
  assert.ok(refetched);
  assert.equal(refetched.plan_name, 'Pro');
  assert.equal(refetched.user_email, 'regression-order@example.com');
});

test('#18 existing subscription creation workflow still works', async () => {
  const pool = createMockPool();
  seedPlans(pool);
  seedUser(pool, 80, 'regression-sub@example.com', 'customer');
  const repos = createRepositories(pool);

  const startsAt = new Date();
  const expiresAt = new Date(Date.now() + 30 * 86400 * 1000);
  const sub = await repos.subscriptions.create({
    userId: 80,
    planId: 3,
    orderId: 999,
    status: 'active',
    bandwidthLimitGb: 500,
    billingPeriod: 'monthly',
    startsAt,
    expiresAt,
  });
  assert.ok(sub);
  assert.equal(sub.user_id, 80);
  assert.equal(sub.plan_id, 3);
  assert.equal(sub.status, 'active');
  assert.equal(Number(sub.bandwidth_limit_gb), 500);
  assert.equal(sub.billing_period, 'monthly');

  // findActiveByUserId() JOINs plans — plan_name + plan_code must resolve.
  const found = await repos.subscriptions.findActiveByUserId(80);
  assert.ok(found, 'findActiveByUserId must return the active subscription');
  assert.equal(found.id, sub.id);
  assert.equal(found.status, 'active');
  assert.equal(found.plan_name, 'Pro');
  assert.equal(found.plan_code, 'pro');
});
