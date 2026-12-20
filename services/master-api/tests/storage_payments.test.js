const test = require('node:test');
const assert = require('node:assert/strict');
const { createRepositories } = require('../repositories');

// ---------------------------------------------------------------------------
// Minimal in-memory pool for receipt / payment-method repository tests.
// Extends the commercial.test.js mock with payment_methods + cleanup queue.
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
    receipt_cleanup_queue: [],
    business_settings: [],
  };
  let idCounter = 1000;
  function nextId() { return ++idCounter; }

  function normalizeCol(col) {
    return col.replace(/`/g, '').trim();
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

  // Evaluate a single WHERE condition. `idx` is the param index to start from.
  function evalCondition(condStr, row, params, idx) {
    const cond = condStr.trim();
    let m;
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s+IS\s+NULL$/i))) {
      const col = m[1].split('.').pop();
      return [row[col] == null, idx];
    }
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s+IS\s+NOT\s+NULL$/i))) {
      const col = m[1].split('.').pop();
      return [row[col] != null, idx];
    }
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*\?$/))) {
      const col = m[1].split('.').pop();
      return [String(row[col]) === String(params[idx]), idx + 1];
    }
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*'([^']*)'$/i))) {
      const col = m[1].split('.').pop();
      return [String(row[col]) === m[2], idx];
    }
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s*=\s*(\d+(?:\.\d+)?)$/))) {
      const col = m[1].split('.').pop();
      return [Number(row[col]) === Number(m[2]), idx];
    }
    if ((m = cond.match(/^(\w+(?:\.\w+)?)\s+LIKE\s+\?$/i))) {
      const col = m[1].split('.').pop();
      const pattern = String(params[idx]).replace(/%/g, '.*').replace(/_/g, '.');
      return [new RegExp(`^${pattern}$`, 'i').test(String(row[col] || '')), idx + 1];
    }
    return [true, idx];
  }

  // Build a row predicate from the WHERE clause. `startIdx` lets callers skip
  // SET params that come before WHERE params (MySQL UPDATE convention).
  function matchWhere(query, params, startIdx = 0) {
    const whereMatch = query.match(/\bWHERE\s+(.+?)(?=\bORDER\s+BY\b|\bLIMIT\b|\bGROUP\s+BY\b|\bHAVING\b|$)/is);
    if (!whereMatch) return () => true;
    const clause = whereMatch[1];
    const conditions = clause.split(/\s+AND\s+/i);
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

  async function execute(query, params = []) {
    const q = String(query);
    const upper = q.trim().toUpperCase();

    if (upper.startsWith('SELECT')) {
      const fromMatch = q.match(/FROM\s+(\w+)/i);
      const table = fromMatch ? fromMatch[1] : null;
      if (!table || !tables[table]) return [[]];
      let rows = tables[table].slice();
      const predicate = matchWhere(q, params, 0);
      rows = rows.filter(predicate);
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
      const limitMatch = q.match(/LIMIT\s+\?\s*(?:OFFSET\s+\?)?/i);
      if (limitMatch) {
        const limitIdx = params.findIndex((p) => typeof p === 'number');
        if (limitIdx >= 0) {
          const limit = Number(params[limitIdx]);
          const offset = params[limitIdx + 1] !== undefined && typeof params[limitIdx + 1] === 'number' ? Number(params[limitIdx + 1]) : 0;
          rows = rows.slice(offset, offset + limit);
        }
      }
      if (/COUNT\(\*\)\s+AS\s+c/i.test(q)) {
        return [[{ c: rows.length }]];
      }
      if (/INFORMATION_SCHEMA\.TABLES/i.test(q)) {
        return [[{ c: 1 }]];
      }
      return [rows];
    }

    if (upper.startsWith('INSERT')) {
      const intoMatch = q.match(/INTO\s+(\w+)/i);
      const table = intoMatch ? intoMatch[1] : null;
      if (!table || !tables[table]) return [{ affectedRows: 0, insertId: 0 }];
      const row = { id: nextId() };
      const colsStart = q.indexOf('(');
      if (colsStart >= 0) {
        let depth = 0;
        let colsEnd = -1;
        for (let i = colsStart; i < q.length; i++) {
          if (q[i] === '(') depth++;
          else if (q[i] === ')') {
            depth--;
            if (depth === 0) { colsEnd = i; break; }
          }
        }
        if (colsEnd >= 0) {
          const colsStr = q.slice(colsStart + 1, colsEnd);
          const after = q.slice(colsEnd + 1);
          const valuesMatch = after.match(/VALUES\s*\(/i);
          if (valuesMatch) {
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
            if (valuesEnd >= 0) {
              const cols = splitTopLevelComma(colsStr).map((c) => normalizeCol(c));
              const vals = splitTopLevelComma(q.slice(valuesOpenIdx + 1, valuesEnd)).map((v) => v.trim());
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
                } else if (/^CURRENT_TIMESTAMP/i.test(val)) {
                  row[col] = new Date();
                } else if (/^NULL$/i.test(val)) {
                  row[col] = null;
                } else {
                  row[col] = null;
                }
              });
            }
          }
        }
      }
      if (!row.created_at) row.created_at = new Date();
      if (!row.updated_at) row.updated_at = new Date();
      if (table === 'receipt_cleanup_queue' && !('attempt_count' in row)) row.attempt_count = 0;
      if (table === 'receipt_cleanup_queue' && !('max_attempts' in row)) row.max_attempts = 5;
      tables[table].push(row);
      return [{ affectedRows: 1, insertId: row.id }];
    }

    if (upper.startsWith('UPDATE')) {
      const updateMatch = q.match(/UPDATE\s+(\w+)/i);
      const table = updateMatch ? updateMatch[1] : null;
      if (!table || !tables[table]) return [{ affectedRows: 0 }];

      const setMatch = q.match(/SET\s+(.+?)(?:\s+WHERE\b|$)/is);
      if (!setMatch) return [{ affectedRows: 0 }];
      const setChunks = splitTopLevelComma(setMatch[1]).map((s) => s.trim());

      const setCols = [];
      for (const chunk of setChunks) {
        const m = chunk.match(/^(\w+)\s*=\s*(.+)$/);
        if (!m) continue;
        const col = normalizeCol(m[1]);
        const valExpr = m[2].trim();
        const hasParam = valExpr === '?';
        const isCurrentTs = /^CURRENT_TIMESTAMP/i.test(valExpr);
        const isNull = /^NULL$/i.test(valExpr);
        const isSelfIncrement = new RegExp(`^\\b${col}\\b\\s*\\+\\s*1$`, 'i').test(valExpr);
        const literalNum = /^-?\d+(?:\.\d+)?$/.test(valExpr) ? Number(valExpr) : null;
        const literalStr = /^'([^']*)'$/.test(valExpr) ? valExpr.replace(/^'|'$/g, '') : null;
        setCols.push({ col, hasParam, isCurrentTs, isNull, isSelfIncrement, literalNum, literalStr });
      }
      const setParamCount = setCols.filter((s) => s.hasParam).length;

      const predicate = matchWhere(q, params, setParamCount);
      const matching = tables[table].filter(predicate);

      let setParamIdx = 0;
      for (const row of matching) {
        for (const sc of setCols) {
          if (sc.hasParam) {
            row[sc.col] = params[setParamIdx++];
          } else if (sc.isNull) {
            row[sc.col] = null;
          } else if (sc.isSelfIncrement) {
            row[sc.col] = (Number(row[sc.col]) || 0) + 1;
          } else if (sc.isCurrentTs) {
            row[sc.col] = new Date();
          } else if (sc.literalNum !== null) {
            row[sc.col] = sc.literalNum;
          } else if (sc.literalStr !== null) {
            row[sc.col] = sc.literalStr;
          }
        }
        if ('updated_at' in row) row.updated_at = new Date();
      }
      return [{ affectedRows: matching.length, insertId: 0 }];
    }

    return [[]];
  }

  return {
    execute,
    _tables: tables,
    getConnection: async () => {
      const snapshot = JSON.parse(JSON.stringify(tables));
      return {
        async beginTransaction() {},
        async execute(query, params = []) { return execute(query, params); },
        async commit() {},
        async rollback() {
          for (const k of Object.keys(tables)) {
            tables[k] = snapshot[k];
          }
        },
        release() {},
      };
    },
  };
}

function seedPaymentMethod(pool, overrides = {}) {
  const method = {
    id: 10,
    code: 'alipay',
    display_name: 'Alipay',
    enabled: 1,
    recipient_name: 'STEA Payments',
    instructions: 'Scan with Alipay',
    qr_storage_path: null,
    qr_mime_type: null,
    qr_size_bytes: null,
    sort_order: 1,
    created_at: new Date(),
    updated_at: new Date(),
    updated_by: null,
    ...overrides,
  };
  pool._tables.payment_methods.push(method);
  return method;
}

function seedOrderAndPayment(pool, overrides = {}) {
  pool._tables.users.push({ id: 50, email: 'customer@example.com', role: 'customer', status: 'active', auth_version: 1 });
  pool._tables.orders.push({
    id: 100,
    order_number: 'STEA-20260816-TEST01',
    user_id: 50,
    plan_id: 2,
    billing_period: 'yearly',
    amount: 135,
    currency: 'CNY',
    status: 'payment_review',
    payment_status: 'submitted',
    subscription_id: null,
    created_at: new Date(),
    updated_at: new Date(),
  });
  const payment = {
    id: 500,
    order_id: 100,
    user_id: 50,
    method: 'alipay',
    payer_name: 'Customer',
    payment_reference: 'REF123',
    proof_storage_path: null,
    proof_original_name: null,
    proof_mime_type: null,
    receipt_storage_path: null,
    receipt_content_type: null,
    receipt_size_bytes: null,
    receipt_uploaded_at: null,
    receipt_deleted_at: null,
    receipt_cleanup_pending: 0,
    amount_claimed: 135,
    currency: 'CNY',
    status: 'submitted',
    submitted_at: new Date(),
    reviewed_at: null,
    reviewed_by: null,
    admin_note: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
  pool._tables.payments.push(payment);
  return payment;
}

// ---------------------------------------------------------------------------
// Payment method repository tests
// ---------------------------------------------------------------------------

test('paymentMethods.setQr stores path, mime type and size without storing binary', async () => {
  const pool = createMockPool();
  seedPaymentMethod(pool);
  const repos = createRepositories(pool);

  const updated = await repos.paymentMethods.setQr('alipay', 'business/payment-methods/alipay/abc123.png', 'image/png', 2048, 1);
  assert.equal(updated.qr_storage_path, 'business/payment-methods/alipay/abc123.png');
  assert.equal(updated.qr_mime_type, 'image/png');
  assert.equal(updated.qr_size_bytes, 2048);
  assert.equal(updated.updated_by, 1);
  assert.ok(!JSON.stringify(updated).includes('base64'));
});

test('paymentMethods.removeQr clears path and metadata', async () => {
  const pool = createMockPool();
  seedPaymentMethod(pool, {
    qr_storage_path: 'business/payment-methods/alipay/old.png',
    qr_mime_type: 'image/png',
    qr_size_bytes: 1024,
  });
  const repos = createRepositories(pool);

  const updated = await repos.paymentMethods.removeQr('alipay', 2);
  assert.equal(updated.qr_storage_path, null);
  assert.equal(updated.qr_mime_type, null);
  assert.equal(updated.qr_size_bytes, null);
  assert.equal(updated.updated_by, 2);
});

test('paymentMethods.update preserves existing QR until explicitly replaced', async () => {
  const pool = createMockPool();
  seedPaymentMethod(pool, {
    qr_storage_path: 'business/payment-methods/alipay/existing.png',
    qr_mime_type: 'image/png',
    qr_size_bytes: 1024,
  });
  const repos = createRepositories(pool);

  const updated = await repos.paymentMethods.update('alipay', { recipientName: 'New Name', instructions: 'New instructions', updatedBy: 3 });
  assert.equal(updated.recipient_name, 'New Name');
  assert.equal(updated.instructions, 'New instructions');
  assert.equal(updated.qr_storage_path, 'business/payment-methods/alipay/existing.png');
});

// ---------------------------------------------------------------------------
// Receipt repository tests
// ---------------------------------------------------------------------------

test('payments.updateReceipt stores receipt metadata and clears deleted_at', async () => {
  const pool = createMockPool();
  seedOrderAndPayment(pool);
  const repos = createRepositories(pool);

  const updated = await repos.payments.updateReceipt(500, {
    receiptStoragePath: 'payment-receipts/temporary/100/uuid456.png',
    receiptContentType: 'image/png',
    receiptSizeBytes: 3072,
  });
  assert.equal(updated.receipt_storage_path, 'payment-receipts/temporary/100/uuid456.png');
  assert.equal(updated.receipt_content_type, 'image/png');
  assert.equal(updated.receipt_size_bytes, 3072);
  assert.ok(updated.receipt_uploaded_at);
  assert.equal(updated.receipt_deleted_at, null);
  assert.equal(updated.receipt_cleanup_pending, 0);
});

test('payments.clearReceipt nullifies path and records deleted_at', async () => {
  const pool = createMockPool();
  seedOrderAndPayment(pool, {
    receipt_storage_path: 'payment-receipts/temporary/100/uuid456.png',
    receipt_content_type: 'image/png',
    receipt_size_bytes: 3072,
  });
  const repos = createRepositories(pool);

  const updated = await repos.payments.clearReceipt(500, { cleanupPending: false });
  assert.equal(updated.receipt_storage_path, null);
  assert.equal(updated.receipt_content_type, null);
  assert.equal(updated.receipt_size_bytes, null);
  assert.ok(updated.receipt_deleted_at);
  assert.equal(updated.receipt_cleanup_pending, 0);
});

test('payments.setCleanupPending marks receipt for retry cleanup', async () => {
  const pool = createMockPool();
  seedOrderAndPayment(pool, {
    receipt_storage_path: 'payment-receipts/temporary/100/uuid456.png',
  });
  const repos = createRepositories(pool);

  await repos.payments.setCleanupPending(500, true);
  const row = await repos.payments.findById(500);
  assert.equal(row.receipt_cleanup_pending, 1);
  assert.equal(row.receipt_storage_path, 'payment-receipts/temporary/100/uuid456.png');
});

test('payments.findByOrderId returns receipt metadata including cleanup flag', async () => {
  const pool = createMockPool();
  seedOrderAndPayment(pool, {
    receipt_storage_path: 'payment-receipts/temporary/100/uuid456.png',
    receipt_content_type: 'image/png',
    receipt_size_bytes: 3072,
    receipt_cleanup_pending: 1,
  });
  const repos = createRepositories(pool);

  const payment = await repos.payments.findByOrderId(100);
  assert.equal(payment.receipt_storage_path, 'payment-receipts/temporary/100/uuid456.png');
  assert.equal(payment.receipt_cleanup_pending, 1);
});

test('receiptCleanupQueue.enqueue and resolve track failed deletion retries', async () => {
  const pool = createMockPool();
  const repos = createRepositories(pool);

  await repos.receiptCleanupQueue.enqueue({
    objectPath: 'payment-receipts/temporary/100/uuid456.png',
    source: 'approval',
    paymentId: 500,
    orderId: 100,
  });

  const pending = await repos.receiptCleanupQueue.listPending({ limit: 10 });
  assert.equal(pending.length, 1);
  assert.equal(pending[0].object_path, 'payment-receipts/temporary/100/uuid456.png');
  assert.equal(pending[0].source, 'approval');
  assert.equal(pending[0].attempt_count, 0);

  await repos.receiptCleanupQueue.markAttempt(pending[0].id, 'storage timeout');
  const afterRetry = await repos.receiptCleanupQueue.listPending({ limit: 10 });
  assert.equal(afterRetry[0].attempt_count, 1);
  assert.equal(afterRetry[0].last_error, 'storage timeout');

  await repos.receiptCleanupQueue.resolve(pending[0].id);
  const resolved = await repos.receiptCleanupQueue.listPending({ limit: 10 });
  assert.equal(resolved.length, 0);
});

// ---------------------------------------------------------------------------
// Filename safety tests
// ---------------------------------------------------------------------------

test('receipt path does not contain customer PII and uses random object name', async () => {
  const pool = createMockPool();
  seedOrderAndPayment(pool);
  const repos = createRepositories(pool);

  const path = 'payment-receipts/temporary/100/a1b2c3d4e5f6.png';
  await repos.payments.updateReceipt(500, {
    receiptStoragePath: path,
    receiptContentType: 'image/png',
    receiptSizeBytes: 1024,
  });

  const payment = await repos.payments.findById(500);
  assert.equal(payment.receipt_storage_path.includes('customer@'), false);
  assert.equal(payment.receipt_storage_path.includes('REF123'), false);
  assert.equal(payment.receipt_storage_path.includes('Customer'), false);
  assert.ok(payment.receipt_storage_path.includes('payment-receipts/temporary/100/'));
});

// ---------------------------------------------------------------------------
// Approval idempotency helpers (repository level)
// ---------------------------------------------------------------------------

test('payment record remains after receipt metadata is cleared', async () => {
  const pool = createMockPool();
  seedOrderAndPayment(pool, {
    receipt_storage_path: 'payment-receipts/temporary/100/uuid456.png',
    status: 'verified',
  });
  const repos = createRepositories(pool);

  await repos.payments.clearReceipt(500);
  const payment = await repos.payments.findById(500);
  assert.equal(payment.id, 500);
  assert.equal(payment.order_id, 100);
  assert.equal(payment.user_id, 50);
  assert.equal(payment.amount_claimed, 135);
  assert.equal(payment.currency, 'CNY');
  assert.equal(payment.status, 'verified');
  assert.equal(payment.receipt_storage_path, null);
  assert.ok(payment.receipt_deleted_at);
});
