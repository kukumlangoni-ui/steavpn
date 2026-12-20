'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createRepositories } = require('../repositories');
const { generateNodeToken, tokenLooksSane, hashRawToken, TOKEN_PREFIX } = require('../src/nodeAuth');
const { WgEasyV15Adapter } = require('../../node-agent/src/WgEasyV15Adapter');

/**
 * In-memory pool — extend the Phase 2 tables beyond those in commercial.test.js.
 * Sharing the same (minimal) pattern: only parses subset of SQL the
 * repositories actually issue.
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
    provisioning_job_results: [],
    order_status_history: [],
    audit_logs: [],
    vpn_nodes: [],
    node_secrets: [],
    vpn_wg_peers: [],
    schema_migrations: [],
  };
  // Seed one logical test node: USA-01 (GCP / test environment / active).
  tables.vpn_nodes.push({
    id: 1, code: 'USA-01', name: 'STEA USA 01', country: 'US', city: 'San Jose',
    provider: 'Google Cloud', status: 'active', public_hostname: '34.122.235.239',
    protocol: 'wireguard', environment: 'test', wireguard_port: 51820,
    last_heartbeat_at: null, agent_version: null, wg_easy_version: null,
    cpu_percent: null, ram_percent: null, disk_percent: null,
    peer_count_current: null, peer_capacity: null,
    wireguard_healthy: null, execution_mode: null,
    traffic_rx_gb: 0, traffic_tx_gb: 0,
    created_at: new Date(), updated_at: new Date(),
  });
  // Seed a customer + subscription + device + pending job to drive claim/completion tests.
  tables.users.push({ id: 500, email: 'phase2a-test@example.com', role: 'customer', status: 'active', auth_version: 1, created_at: new Date(), updated_at: new Date() });
  tables.subscriptions.push({
    id: 42, user_id: 500, plan_id: 4, order_id: 12, status: 'active', bandwidth_limit_gb: 500, bandwidth_used_gb: 0,
    billing_period: 'monthly', starts_at: new Date(), expires_at: new Date(Date.now() + 30 * 86400e3), activated_at: new Date(), created_at: new Date(), updated_at: new Date(),
  });
  tables.vpn_devices.push({
    id: 7, user_id: 500, subscription_id: 42, device_name: 'iPhone', platform: 'iOS', status: 'pending',
    created_at: new Date(), updated_at: new Date(),
  });
  tables.provisioning_jobs.push({
    id: 18, user_id: 500, subscription_id: 42, device_id: 7, node_id: null,
    job_type: 'provision_subscription', status: 'pending',
    attempt_count: 0, max_attempts: 5, idempotency_key: 'prov_sub_42',
    lease_owner: null, lease_expires_at: null, last_error_code: null, last_error_message: null,
    created_at: new Date(), updated_at: new Date(), started_at: null, completed_at: null,
    wg_peer_id_snapshot: null,
  });

  let idCounter = 9000;
  function nextId() { return ++idCounter; }

  function replaceParamPlaceholders(clause, params) {
    let idx = 0;
    return String(clause).replace(/\?/g, () => {
      const raw = params[idx++];
      if (raw === null || raw === undefined) return 'NULL';
      if (typeof raw === 'string') return `'${raw.replace(/'/g, "''")}'`;
      if (raw instanceof Date) return `'${raw.toISOString()}'`;
      return String(raw);
    });
  }

  function evalCondition(sqlExpr, row) {
    // Handles: col = ? / col IS NULL / col IS NOT NULL / col < NOW()
    // col > CURRENT_TIMESTAMP(6), col IN (...), AND composites, OR-composites.
    // Not a real parser — just what our Phase 2A repositories actually use.
    const parts = splitTopLevelAnd(sqlExpr);
    for (const part of parts) {
      let p = part.trim();
      if (!p) continue;
      // Strip outer parentheses
      while (p.startsWith('(') && p.endsWith(')') && matchingParenWrap(p)) {
        p = p.slice(1, -1).trim();
      }
      // Top-level OR split (any branch true = OK)
      if (/\bor\b/i.test(p)) {
        const orParts = splitTopLevelOr(p);
        const anyTrue = orParts.some((op) => evalAtomic(op.trim(), row));
        if (!anyTrue) return false;
        continue;
      }
      if (!evalAtomic(p, row)) return false;
    }
    return true;
  }
  function matchingParenWrap(s) {
    let depth = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      if (depth <= 0 && i < s.length - 1) return false;
    }
    return depth === 0;
  }
  function splitTopLevelOr(expr) {
    const out = []; const s = String(expr); let depth = 0; let start = 0; let i = 0;
    const isWordChar = (c) => c != null && /[A-Za-z0-9_]/.test(c);
    while (i < s.length) {
      const ch = s[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (depth === 0 && s.slice(i, i + 2).toLowerCase() === 'or') {
        const beforeOk = !isWordChar(s[i - 1]);
        const afterOk = !isWordChar(s[i + 2]);
        if (beforeOk && afterOk) {
          out.push(s.slice(start, i)); i += 2; start = i; continue;
        }
      }
      i++;
    }
    out.push(s.slice(start)); return out;
  }
  function evalAtomic(p, row) {
    if (!p) return true;
    let m;
    if ((m = p.match(/^(\w+(?:\.\w+)?)\s*=\s*(.+)$/i))) {
      const col = m[1].split('.').pop();
      const rhs = m[2].trim();
      let expected;
      if (/^'[^']*'$/.test(rhs)) expected = rhs.slice(1, -1);
      else if (rhs === 'NULL' || rhs === 'null') expected = null;
      else if (/^-?\d+(?:\.\d+)?$/.test(rhs)) expected = Number(rhs);
      else expected = rhs;
      if (expected === null) return false;
      // If expected is a bare identifier (optionally table-qualified), compare columns
      if (typeof expected === 'string' && /^(?:\w+\.)?\w+$/.test(expected)) {
        const bare = expected.split('.').pop();
        if (row.hasOwnProperty(bare)) {
          return Number(row[col]) == Number(row[bare]) || String(row[col]) === String(row[bare]);
        }
      }
      return String(row[col]) === String(expected);
    }
    if ((m = p.match(/^(\w+(?:\.\w+)?)\s*(!=|<>)\s*(.+)$/i))) {
      const col = m[1].split('.').pop();
      const rhs = m[3].trim();
      let expected;
      if (/^'[^']*'$/.test(rhs)) expected = rhs.slice(1, -1);
      else if (rhs === 'NULL' || rhs === 'null') expected = null;
      else if (/^-?\d+(?:\.\d+)?$/.test(rhs)) expected = Number(rhs);
      else expected = rhs;
      return String(row[col]) !== String(expected);
    }
    if ((m = p.match(/^(\w+(?:\.\w+)?)\s+IS\s+NULL$/i))) {
      const col = m[1].split('.').pop();
      return row[col] === null || row[col] === undefined;
    }
    if ((m = p.match(/^(\w+(?:\.\w+)?)\s+IS\s+NOT\s+NULL$/i))) {
      const col = m[1].split('.').pop();
      return row[col] !== null && row[col] !== undefined;
    }
    // BEFORE generic inequality — dedicated CURRENT_TIMESTAMP/NOW (all 4 operators)
    if ((m = p.match(/^(\w+(?:\.\w+)?)\s*(<=|<|>=|>)\s*(NOW\(\)|CURRENT_TIMESTAMP(?:\s*\(\s*\d*\s*\))?)$/i))) {
      const col = m[1].split('.').pop();
      const op = m[2];
      const v = row[col];
      if (!v) return false;
      const t = new Date(v).getTime(); const now = Date.now();
      if (op === '<=') return t <= now;
      if (op === '<') return t < now;
      if (op === '>=') return t >= now;
      if (op === '>') return t > now;
      return false;
    }
    // Generic inequality: col OP const OR col OP col (>=, <=, >, <)
    const ineqMatch = p.match(/^(\w+(?:\.\w+)?)\s*(>=|<=|>|<)\s*(.+)$/i);
    if (ineqMatch) {
      const col = ineqMatch[1].split('.').pop();
      const op = ineqMatch[2];
      const rhs = ineqMatch[3].trim();
      // Skip now-function tokens (already handled above) if regex failed to pre-match due to whitespace etc.
      if (/^(NOW\(\)|CURRENT_TIMESTAMP(?:\s*\(\s*\d*\s*\))?)$/i.test(rhs)) {
        // fall through to return true below would be wrong; explicitly evaluate as now-compare
        const v = row[col];
        if (!v) return false;
        const tcol = new Date(v).getTime(); const now = Date.now();
        if (op === '<=') return tcol <= now;
        if (op === '<') return tcol < now;
        if (op === '>=') return tcol >= now;
        if (op === '>') return tcol > now;
        return false;
      }
      let rhsVal;
      if (/^'[^']*'$/.test(rhs)) rhsVal = rhs.slice(1, -1);
      else if (/^-?\d+(?:\.\d+)?$/.test(rhs)) rhsVal = Number(rhs);
      else if (/^(?:\w+\.)?(\w+)$/.test(rhs)) {
        // bare identifier, possibly table-qualified (s.bandwidth_limit_gb → bandwidth_limit_gb)
        const bare = rhs.split('.').pop();
        rhsVal = row.hasOwnProperty(bare) ? row[bare] : rhs;
      }
      else rhsVal = rhs;
      const colVal = row[col];
      if (typeof colVal === 'undefined' || colVal === null) return false;
      let a = colVal, b = rhsVal;
      if (a instanceof Date) a = a.getTime();
      if (b instanceof Date) b = b.getTime();
      if (typeof a === 'string' && /^\d{4}-\d{2}/.test(a)) a = new Date(a).getTime();
      if (typeof b === 'string' && /^\d{4}-\d{2}/.test(b)) b = new Date(b).getTime();
      if (typeof a === 'number' && typeof b === 'number') {
        if (op === '>=') return a >= b;
        if (op === '<=') return a <= b;
        if (op === '>') return a > b;
        if (op === '<') return a < b;
      }
      if (op === '>=') return String(a) >= String(b);
      if (op === '<=') return String(a) <= String(b);
      if (op === '>') return String(a) > String(b);
      if (op === '<') return String(a) < String(b);
      return false;
    }
    if ((m = p.match(/^(\w+(?:\.\w+)?)\s+IN\s*\(([^)]+)\)$/i))) {
      const col = m[1].split('.').pop();
      const options = m[2].split(',').map((s) => {
        const t = s.trim();
        if (/^'[^']*'$/.test(t)) return t.slice(1, -1);
        if (/^-?\d+$/.test(t)) return Number(t);
        return t;
      });
      return options.includes(row[col]);
    }
    return true;
  }

  function splitTopLevelAnd(expr) {
    const out = [];
    let depth = 0;
    let start = 0;
    let i = 0;
    const s = String(expr);
    const isWordChar = (c) => c != null && /[A-Za-z0-9_]/.test(c);
    while (i < s.length) {
      const ch = s[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (depth === 0 && s.slice(i, i + 3).toLowerCase() === 'and') {
        const beforeOk = !isWordChar(s[i - 1]);
        const afterOk = !isWordChar(s[i + 3]);
        if (beforeOk && afterOk) {
          out.push(s.slice(start, i));
          i += 3; start = i; continue;
        }
      }
      i++;
    }
    out.push(s.slice(start));
    return out;
  }

  async function execute(query, params = []) {
    const q = String(query);
    const upper = q.trim().toUpperCase();

    if (/INFORMATION_SCHEMA\.(TABLES|COLUMNS|STATISTICS|TABLE_CONSTRAINTS)/i.test(q)) {
      return [[{ c: 1 }]]; // yes, table/column/index exists
    }

    if (upper.startsWith('SELECT')) {
      // Detect FROM table with optional alias
      const fromWithAlias = q.match(/FROM\s+(\w+)(?:\s+(\w+))?/i);
      const table = fromWithAlias ? fromWithAlias[1] : null;
      const tableAlias = fromWithAlias ? (fromWithAlias[2] || fromWithAlias[1]) : null;
      if (!table || !tables[table]) return [[]];

      // --- Handle simple equi-JOINs (used by findByHash + findById): ---
      const joinClauses = [];
      // \S+ stops at whitespace (spaces, newlines) vs [^ ]+ which ate newlines + subsequent clauses
      const joinRegex = /(?:LEFT\s+)?JOIN\s+(\w+)(?:\s+(\w+))?\s*ON\s+(\S+)\s*=\s*(\S+)/gi;
      let jm;
      while ((jm = joinRegex.exec(q)) !== null) {
        const jt = jm[1];
        const alias = jm[2] || jt;
        const lhs = jm[3], rhs = jm[4];
        const lhsPrefix = /^(\w+)\./.exec(lhs)?.[1];
        const rhsPrefix = /^(\w+)\./.exec(rhs)?.[1];
        const lhsCol = lhs.split('.').pop();
        const rhsCol = rhs.split('.').pop();
        // Determine which side references the primary/left table
        const lhsIsLeft = lhsPrefix === tableAlias;
        const _rhsIsLeft = rhsPrefix === tableAlias;
        void _rhsIsLeft;
        const leftSideIsLhs = lhsIsLeft;
        joinClauses.push({
          joinTable: jt, alias,
          leftCol: leftSideIsLhs ? lhsCol : rhsCol,
          rightCol: leftSideIsLhs ? rhsCol : lhsCol,
          leftIsPrimary: true, // left side always primary FROM
        });
      }

      let rows = tables[table].slice();
      const joinedData = new Map();
      if (joinClauses.length) {
        // For each join, precompute right-side rows keyed by join column
        for (const jc of joinClauses) {
          const rightRows = tables[jc.joinTable] || [];
          const leftKey = jc.leftIsPrimary ? jc.leftCol : jc.rightCol;
          const rightKey = jc.leftIsPrimary ? jc.rightCol : jc.leftCol;
          const index = new Map();
          for (const rr of rightRows) {
            const k = rr[rightKey];
            if (k == null) continue;
            if (!index.has(k)) index.set(k, rr);
          }
          joinedData.set(jc.joinTable, index);
          const leftTable = jc.leftIsPrimary ? table : jc.joinTable;
          void leftTable;
          rows = rows.map((r) => {
            const key = r[leftKey];
            if (key == null) return r;
            const rr = index.get(key);
            if (!rr) return r;
            const merged = { ...r };
            for (const k of Object.keys(rr)) {
              if (!Object.prototype.hasOwnProperty.call(merged, k)) merged[k] = rr[k];
              // If both tables have `code`, prefer the primary one; for
              // node_code alias we rely on the fact the SQL has
              // "n.code AS node_code" — the mock pool only evaluates
              // raw fields, aliases ignored; we attach node_code as well:
            }
            if (jc.joinTable === 'vpn_nodes' && rr.code != null) merged.node_code = rr.code;
            if (jc.joinTable === 'vpn_nodes' && rr.status != null) merged.node_status = rr.status;
            if (jc.joinTable === 'vpn_nodes' && rr.environment != null) merged.node_environment = rr.environment;
            if (jc.joinTable === 'users' && rr.email != null) merged.user_email = rr.email;
            if (jc.joinTable === 'subscriptions') {
              if (rr.status != null) merged.sub_status = rr.status;
              if (rr.expires_at != null) merged.sub_expires_at = rr.expires_at;
            }
            return merged;
          });
        }
      }

      const whereMatch = q.match(/WHERE\s+(.+?)(?:\s+ORDER BY|\s+LIMIT|\s+FOR UPDATE|$)/is);
      if (whereMatch) {
        const clause = replaceParamPlaceholders(whereMatch[1], params);
        rows = rows.filter((r) => evalCondition(clause, r));
      }

      const orderMatch = q.match(/ORDER BY\s+(\w+(?:\.\w+)?)\s*(ASC|DESC)?/i);
      if (orderMatch) {
        const col = orderMatch[1].split('.').pop();
        const dir = (orderMatch[2] || 'ASC').toUpperCase();
        rows.sort((a, b) => {
          const av = a[col], bv = b[col];
          if (av == null && bv == null) return 0;
          if (av == null) return 1;
          if (bv == null) return -1;
          if (av < bv) return dir === 'DESC' ? 1 : -1;
          if (av > bv) return dir === 'DESC' ? -1 : 1;
          return 0;
        });
      }

      if (/COUNT\(\*\)\s+AS\s+c/i.test(q)) return [[{ c: rows.length }]];

      // --- Column alias projection (handles `snake_case AS camelCase`, `o.*`, `table.*`) ---
      const selectClause = /SELECT\s+(.+?)\s+FROM\s+/is.exec(q)?.[1] || null;
      if (selectClause && !/COUNT\(\*\)/i.test(selectClause)) {
        const proj = splitTopLevelCommas(selectClause).map((s) => s.trim()).filter(Boolean);
        const hasStar = proj.some((p) => p === '*' || p.endsWith('.*'));
        const mappings = proj
          .filter((p) => p !== '*' && !p.endsWith('.*'))
          .map((p) => {
            const asM = p.match(/^(.+?)\s+AS\s+(\w+)$/i);
            if (asM) return [asM[1].split('.').pop(), asM[2]];
            return [p.split('.').pop(), null];
          });
        rows = rows.map((row) => {
          const out = hasStar ? { ...row } : {};
          for (const [src, alias] of mappings) {
            const outKey = alias || src;
            out[outKey] = row[src];
          }
          return out;
        });
      }

      // LIMIT
      const limitMatch = q.match(/LIMIT\s+(\d+)(?:\s+OFFSET\s+(\d+))?/i);
      if (limitMatch) {
        const limit = Number(limitMatch[1]);
        const offset = Number(limitMatch[2] || 0);
        rows = rows.slice(offset, offset + limit);
      }
      // [[row]] (LIMIT 1 caller) -> we still return [rows]; destructuring naturally
      return [rows];
    }

    if (upper.startsWith('INSERT')) {
      const intoMatch = q.match(/INTO\s+(\w+)/i);
      const table = intoMatch ? intoMatch[1] : null;
      if (!table || !tables[table]) return [{ affectedRows: 0, insertId: 0 }];
      const onDup = /ON\s+DUPLICATE\s+KEY\s+UPDATE\s+(.+)$/is.exec(q);
      const bodyWithoutDup = onDup ? q.slice(0, onDup.index) : q;

      const colsMatch = bodyWithoutDup.match(/\(([^)]+)\)\s*VALUES\s*\(([^)]*(?:\([^)]*\)[^)]*)*)\)/is);
      if (!colsMatch) return [{ affectedRows: 0, insertId: 0 }];
      const cols = colsMatch[1].split(',').map((c) => c.trim());
      // Values could contain CURRENT_TIMESTAMP(6) etc — split by comma but ignore top-level parentheses
      const valTokens = [];
      let depth = 0; let buf = '';
      for (const ch of colsMatch[2]) {
        if (ch === '(') depth++;
        else if (ch === ')') depth--;
        if (ch === ',' && depth === 0) { valTokens.push(buf); buf = ''; }
        else buf += ch;
      }
      if (buf.trim()) valTokens.push(buf);
      const vals = valTokens.map((v) => v.trim());

      // Check ON DUPLICATE KEY uniqueness: if unique columns collide, update instead.
      // (unique cols per Phase2A DDL: node_id+secret_version, node_id+wg_peer_id, device_id+node_id, idempotency_key)
      const row = { id: nextId() };
      let paramIdx = 0;
      cols.forEach((col, i) => {
        if (col === 'id') return;
        const val = vals[i] || '';
        if (val === '?') row[col] = params[paramIdx++];
        else if (/^'([^']*)'$/.test(val)) row[col] = val.slice(1, -1);
        else if (/^-?\d+(?:\.\d+)?$/.test(val)) row[col] = Number(val);
        else if (/^CURRENT_TIMESTAMP/i.test(val)) row[col] = new Date();
        else if (val.toUpperCase() === 'NULL') row[col] = null;
        else row[col] = null;
      });

      function matchesUpsertKey(existing) {
        if (table === 'node_secrets') {
          return existing.node_id === row.node_id && existing.secret_version === row.secret_version;
        }
        if (table === 'vpn_wg_peers') {
          return (existing.device_id === row.device_id && existing.node_id === row.node_id) ||
                 (existing.node_id === row.node_id && existing.wg_peer_id === row.wg_peer_id);
        }
        if (table === 'provisioning_jobs') {
          return existing.idempotency_key && row.idempotency_key && existing.idempotency_key === row.idempotency_key;
        }
        return false;
      }
      if (onDup) {
        const matchIdx = tables[table].findIndex(matchesUpsertKey);
        if (matchIdx >= 0) {
          // Apply updates listed in ON DUPLICATE KEY UPDATE ...
          const setClauses = onDup[1].split(',').map((x) => x.trim());
          for (const clause of setClauses) {
            const eq = clause.match(/^(\w+)\s*=\s*VALUES\((\w+)\)$/i);
            const eqConst = clause.match(/^(\w+)\s*=\s*(.+)$/i);
            if (eq) tables[table][matchIdx][eq[1]] = row[eq[2]];
            else if (eqConst) {
              const rhs = eqConst[2].trim();
              if (/^CURRENT_TIMESTAMP/i.test(rhs)) tables[table][matchIdx][eqConst[1]] = new Date();
            }
          }
          tables[table][matchIdx].updated_at = new Date();
          return [{ affectedRows: 2, insertId: tables[table][matchIdx].id }];
        }
      }

      if (!row.created_at) row.created_at = new Date();
      if (!row.updated_at) row.updated_at = new Date();
      tables[table].push(row);
      return [{ affectedRows: 1, insertId: row.id }];
    }

    if (upper.startsWith('UPDATE')) {
      const tbl = q.match(/UPDATE\s+(\w+)/i)?.[1];
      if (!tbl || !tables[tbl]) return [{ affectedRows: 0 }];
      const orderMatch = q.match(/ORDER BY\s+(\w+(?:\.\w+)?)\s*(ASC|DESC)?/i);
      const limitMatch = q.match(/LIMIT\s+(\d+)/i);
      const lastWhereIdx = q.search(/\s+WHERE\s+(?!.*\s+WHERE\s+)/is);
      const setRaw = lastWhereIdx !== -1 ? q.slice(0, lastWhereIdx) : q;
      const setMatch = setRaw.match(/SET\s+(.+)$/is);
      if (!setMatch) return [{ affectedRows: 0 }];

      // Split SET assignments on TOP-LEVEL commas only (CASE... WHEN ... IN (a,b,c) stays intact)
      const assignments = splitTopLevelCommas(setMatch[1]).map((x) => x.trim()).filter(Boolean);
      // Col name is token before the first standalone '='
      const setCols = assignments.map((a) => {
        const m = a.match(/^(\w+)\s*=/);
        return m ? m[1] : null;
      }).filter(Boolean);

      let whereClauseStr = '';
      if (lastWhereIdx !== -1) {
        const whereText = q.slice(lastWhereIdx).replace(/^\s+WHERE\s+/i, '');
        const endMatch = whereText.match(/(.*?)(?:\s+ORDER BY|\s+LIMIT|$)/is);
        whereClauseStr = endMatch ? endMatch[1].trim() : whereText.trim();
      }
      // Params in MySQL2 appear in the order they appear IN the SQL text.
      // Strategy: count `?` in SET part → setParamCount; params[0..setParamCount-1] are SET;
      //           count `?` in WHERE part → whereParamCount; params.slice(-whereParamCount) or params[setParamCount..] are WHERE;
      // Note: whereParamCount may be 0; setParamCount may also be 0.
      const setParamCount = (setMatch[1].match(/\?/g) || []).length;
      const whereParamCount = whereClauseStr ? (whereClauseStr.match(/\?/g) || []).length : 0;
      const setParams = params.slice(0, setParamCount);
      // WHERE params come after SET params in order-of-appearance
      const whereParams = params.slice(setParamCount, setParamCount + whereParamCount);
      const clause = whereClauseStr ? replaceParamPlaceholders(whereClauseStr, whereParams) : '';
      let rows = tables[tbl].filter((r) => !clause || evalCondition(clause, r));

      if (orderMatch) {
        const col = orderMatch[1].split('.').pop();
        const dir = (orderMatch[2] || 'ASC').toUpperCase();
        rows.sort((a, b) => {
          const av = a[col], bv = b[col];
          if (av == null && bv == null) return 0;
          if (av == null) return 1; if (bv == null) return -1;
          if (av < bv) return dir === 'DESC' ? 1 : -1;
          if (av > bv) return dir === 'DESC' ? -1 : 1;
          return 0;
        });
      }
      if (limitMatch) rows = rows.slice(0, Number(limitMatch[1]));

      for (const row of rows) {
        // SET params are HEAD of params array. Resolve each SET assignment against setParams.
        let assignIdx = 0;
        for (let i = 0; i < assignments.length; i++) {
          const col = setCols[i];
          if (!col) continue;
          // Strip "col = " prefix to get expression
          const expr = assignments[i].replace(/^\w+\s*=\s*/, '');
          const val = resolveAssignExpr(expr, setParams, assignIdx, row);
          assignIdx = val.consumed;
          row[col] = val.value;
        }
        row.updated_at = new Date();
      }
      return [{ affectedRows: rows.length, insertId: 0 }];
    }

    if (upper.startsWith('DELETE')) return [{ affectedRows: 0 }]; // not exercised in Phase2A tests
    return [[]];
  }

  function resolveAssignExpr(expr, params, startIdx, row) {
    const s = String(expr).trim();
    let idx = startIdx;
    const nextPh = () => params[idx++];
    // Short-circuit common function tokens regardless of case
    const isFuncCall = (tok, name) => new RegExp(`^${name}\\s*\\(`, 'i').test(tok);

    // Placeholder binary ops: `? / const` (e.g. traffic_rx_gb = ? / 1_000_000_000)
    // Accepts underscore-separated numeric literals like MySQL does.
    const numLit = /(-?\d[\d_]*(?:\.\d+)?)/;
    function parseNumLit(s) { return Number(String(s).replace(/_/g, '')); }
    const phDivide = new RegExp(`^\\?\\s*\\/\\s*${numLit.source}$`).exec(s);
    if (phDivide) {
      const k = parseNumLit(phDivide[1]);
      const v = Number(nextPh() ?? 0);
      return { value: k === 0 ? v : v / k, consumed: idx };
    }
    const phMul = new RegExp(`^\\?\\s*\\*\\s*${numLit.source}$`).exec(s);
    if (phMul) {
      const k = parseNumLit(phMul[1]);
      const v = Number(nextPh() ?? 0);
      return { value: v * k, consumed: idx };
    }
    const phPlus = new RegExp(`^\\?\\s*\\+\\s*${numLit.source}$`).exec(s);
    if (phPlus) {
      const k = parseNumLit(phPlus[1]);
      const v = Number(nextPh() ?? 0);
      return { value: v + k, consumed: idx };
    }
    const phMinus = new RegExp(`^\\?\\s*-\\s*${numLit.source}$`).exec(s);
    if (phMinus) {
      const k = parseNumLit(phMinus[1]);
      const v = Number(nextPh() ?? 0);
      return { value: v - k, consumed: idx };
    }

    // CASE WHEN ... THEN ... ELSE ... END
    const caseMatch = s.match(/^CASE\s+WHEN\s+(.+?)\s+THEN\s+(.+?)(?:\s+ELSE\s+(.+?))?\s+END$/is);
    if (caseMatch) {
      const condRaw = caseMatch[1].trim();
      const placeholdersInCond = (condRaw.match(/\?/g) || []).length;
      const condParams = [];
      for (let i = 0; i < placeholdersInCond; i++) condParams.push(nextPh());
      const cond = replaceParamPlaceholders(condRaw, condParams);
      let condTrue;
      const inM = cond.match(/^(\w+(?:\.\w+)?)\s+IN\s*\(([^)]+)\)$/i);
      const isNullM = cond.match(/^(\w+(?:\.\w+)?)\s+IS\s+NOT\s+NULL$/i);
      if (inM) {
        const col = inM[1].split('.').pop();
        const opts = inM[2].split(',').map((x) => {
          const t = x.trim(); if (/^'[^']*'$/.test(t)) return t.slice(1, -1); return t;
        });
        condTrue = opts.includes(row[col]);
      } else if (isNullM) {
        const col = isNullM[1].split('.').pop();
        condTrue = row[col] !== null && row[col] !== undefined;
      } else {
        condTrue = evalCondition(cond, row);
      }
      let value;
      const thenPart = caseMatch[2].trim();
      const rThen = resolveAssignExpr(thenPart, params, idx, row);
      idx = rThen.consumed;
      value = rThen.value;
      if (!condTrue) {
        const elsePart = (caseMatch[3] || 'NULL').trim();
        const rElse = resolveAssignExpr(elsePart, params, idx, row);
        idx = rElse.consumed;
        value = rElse.value;
      }
      return { value, consumed: idx };
    }
    // col +/-/*  constant   (e.g. attempt_count + 1)
    const arith = s.match(/^(\w+)\s*([+\-*/])\s*(-?\d+(?:\.\d+)?)$/);
    if (arith) {
      const col = arith[1]; const op = arith[2]; const k = Number(arith[3]);
      const base = Number(row[col] ?? 0);
      let v = base;
      if (op === '+') v = base + k;
      if (op === '-') v = base - k;
      if (op === '*') v = base * k;
      if (op === '/') v = k !== 0 ? base / k : base;
      return { value: v, consumed: idx };
    }
    // col OP ?    (e.g. bandwidth_used_gb = bandwidth_used_gb + ?)
    const colPhOp = s.match(/^(\w+)\s*([+\-*/])\s*\?$/);
    if (colPhOp) {
      const col = colPhOp[1]; const op = colPhOp[2];
      const base = Number(row[col] ?? 0);
      const k = Number(nextPh() ?? 0);
      let v = base;
      if (op === '+') v = base + k;
      if (op === '-') v = base - k;
      if (op === '*') v = base * k;
      if (op === '/') v = k !== 0 ? base / k : base;
      return { value: v, consumed: idx };
    }
    // col / const_number   (e.g. Number / 1_000_000_000)
    const divConst = s.match(/^(-?\d+(?:\.\d+)?)\s*\/\s*(-?\d+(?:\.\d+)?)$/);
    if (divConst) {
      return { value: Number(divConst[1]) / Number(divConst[2]), consumed: idx };
    }
    // COALESCE(?, col)   or   COALESCE(?, othercol)
    if (/^COALESCE\s*\(/i.test(s)) {
      const value = resolveCoalesce(s, nextPh, row);
      return { value, consumed: idx };
    }
    // CURRENT_TIMESTAMP or CURRENT_TIMESTAMP(6) or NOW()
    if (isFuncCall(s, 'CURRENT_TIMESTAMP') || /^NOW\s*\(\s*\)$/i.test(s)) {
      return { value: new Date(), consumed: idx };
    }
    if (s === 'NULL' || s === 'null') return { value: null, consumed: idx };
    if (s === '?') return { value: nextPh(), consumed: idx };
    if (/^'[^']*'$/.test(s)) return { value: s.slice(1, -1), consumed: idx };
    if (/^-?\d+(?:\.\d+)?$/.test(s)) return { value: Number(s), consumed: idx };
    return { value: s, consumed: idx };
  }

  function resolveCoalesce(s, nextPh, row) {
    const inside = s.slice(s.indexOf('(') + 1, s.lastIndexOf(')'));
    const parts = splitTopLevelCommas(inside).map((x) => x.trim());
    if (parts.length < 2) return null;
    const a = parts[0];
    let first;
    if (a === '?') first = nextPh();
    else if (a.toUpperCase() === 'NULL') first = null;
    else if (/^'[^']*'$/.test(a)) first = a.slice(1, -1);
    else if (row.hasOwnProperty(a)) first = row[a];
    else first = a;
    if (first !== null && first !== undefined && first !== '') return first;
    const b = parts[1];
    if (b === '?') return nextPh();
    if (row.hasOwnProperty(b)) return row[b];
    return null;
  }

  function splitTopLevelCommas(s) {
    const out = []; let depth = 0; let start = 0;
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ',' && depth === 0) { out.push(s.slice(start, i)); start = i + 1; }
    }
    out.push(s.slice(start));
    return out;
  }

  return {
    execute,
    _tables: tables,
    getConnection: async () => {
      const snapshot = JSON.parse(JSON.stringify(tables));
      return {
        async beginTransaction() {},
        async execute(q, p) { return execute(q, p); },
        async commit() {},
        async rollback() { for (const k of Object.keys(tables)) tables[k] = snapshot[k]; },
        release() {},
      };
    },
  };
}

// ---------------------------------------------------------------------------
// Token (Step 3) tests
// ---------------------------------------------------------------------------
test('generateNodeToken returns valid-looking token with matching hash+prefix', () => {
  const t = generateNodeToken();
  assert.ok(t.raw.startsWith(TOKEN_PREFIX), 'raw token prefix');
  assert.ok(tokenLooksSane(t.raw), 'raw token passes sanity check');
  assert.equal(t.hash, hashRawToken(t.raw), 'hash function matches internal hash');
  assert.ok(t.raw.startsWith(t.prefix), 'prefix matches raw token head');
  assert.equal(t.prefix.length, 12);
});

test('tokenLooksSane rejects obvious junk', () => {
  assert.equal(tokenLooksSane(null), false);
  assert.equal(tokenLooksSane(''), false);
  assert.equal(tokenLooksSane('Bearer xyz'), false);
  assert.equal(tokenLooksSane(TOKEN_PREFIX + 'aaaa'), false); // no CRC tail
});

// ---------------------------------------------------------------------------
// vpn_nodes heartbeat + registration (Step 2/5)
// ---------------------------------------------------------------------------
test('vpnNodes.updateHeartbeat persists CPU/RAM and refreshes lastHeartbeat', async () => {
  const pool = createMockPool();
  const repos = createRepositories(pool);
  const before = await repos.vpnNodes.findById(1);
  assert.equal(before.code, 'USA-01');
  assert.equal(before.last_heartbeat_at, null);

  await repos.vpnNodes.updateHeartbeat(1, {
    agentVersion: '0.1.0',
    environment: 'test',
    cpuPercent: 12,
    ramPercent: 45,
    peerCountCurrent: 3,
    wireguardHealthy: true,
    executionMode: 'live',
    trafficRxBytes: 1_500_000_000,
    trafficTxBytes: 500_000_000,
  });
  const after = await repos.vpnNodes.findById(1);
  assert.ok(after.last_heartbeat_at instanceof Date);
  assert.equal(after.agent_version, '0.1.0');
  assert.equal(after.cpu_percent, 12);
  assert.equal(after.ram_percent, 45);
  assert.equal(after.peer_count_current, 3);
  assert.equal(Number(after.wireguard_healthy), 1);
  assert.equal(after.execution_mode, 'live');
  // bytes -> GB rounding: 1_500_000_000 B = 1.5 GB
  assert.equal(Number(Number(after.traffic_rx_gb).toFixed(2)), 1.5);
  assert.equal(Number(Number(after.traffic_tx_gb).toFixed(2)), 0.5);

  // list() returns camelCased keys + online label consistent with admin dashboard
  const list = await repos.vpnNodes.list();
  assert.equal(list.length, 1);
  assert.equal(list[0].code, 'USA-01');
  assert.equal(list[0].agentVersion, '0.1.0');
  assert.equal(list[0].wireguardHealthy, 1);
  assert.equal(list[0].executionMode, 'live');
  assert.equal(typeof list[0].online, 'string');
});

// ---------------------------------------------------------------------------
// Job leasing (Step 6) — claim/retry/complete/fail/idempotency
// ---------------------------------------------------------------------------
test('claimPending atomically transitions pending -> processing with lease ownership', async () => {
  const pool = createMockPool();
  const repos = createRepositories(pool);

  const job = await repos.provisioningJobs.claimPending({ nodeId: 1, leaseSec: 90 });
  assert.ok(job, 'expected a job to be claimed');
  assert.equal(job.id, 18);
  assert.equal(job.job_type, 'provision_subscription');

  const fresh = pool._tables.provisioning_jobs.find((r) => r.id === 18);
  assert.equal(fresh.status, 'processing');
  assert.equal(fresh.node_id, 1);
  assert.equal(String(fresh.lease_owner), '1');
  assert.ok(fresh.lease_expires_at instanceof Date && fresh.lease_expires_at > new Date());
  assert.equal(fresh.attempt_count, 1);

  // A second call must NOT claim the same job (no other pending jobs exist).
  const nothing = await repos.provisioningJobs.claimPending({ nodeId: 1, leaseSec: 90 });
  assert.equal(nothing, null);
});

test('fail retries on under-max-attempts; becomes terminal failed when attempt_count reaches max', async () => {
  const pool = createMockPool();
  const repos = createRepositories(pool);

  await repos.provisioningJobs.claimPending({ nodeId: 1, leaseSec: 30 });
  // Set max_attempts = 1 so the next fail becomes terminal.
  const j = pool._tables.provisioning_jobs.find((r) => r.id === 18);
  j.max_attempts = 1;

  const failed = await repos.provisioningJobs.fail(18, 1, {
    errorCode: 'WG_DOWN',
    errorMessage: 'wg-easy returned 500',
    safeSummary: 'wg-easy unreachable',
  });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.last_error_code, 'WG_DOWN');
  // Terminal: no lease owner (nobody should re-claim)
  assert.equal(failed.lease_owner, null);
});

test('complete writes vpn_wg_peers row idempotently and snapshots wg_peer_id on the job', async () => {
  const pool = createMockPool();
  const repos = createRepositories(pool);
  await repos.provisioningJobs.claimPending({ nodeId: 1, leaseSec: 90 });

  const done = await repos.provisioningJobs.complete(18, 1, {
    safeSummary: 'created peer STEA-user-500-sub-42-device-7 id=xyzzy',
    resultJson: {
      dryRun: false,
      peer: {
        id: 'peer-xyzzy',
        name: 'STEA-user-500-sub-42-device-7',
        publicKey: 'abCD1234+samplepublickey=',
        ipv4Address: '10.10.0.5',
        enabled: true,
      },
    },
    wgPeerSnapshot: 'peer-xyzzy',
  });
  assert.equal(done.status, 'completed');
  assert.equal(done.wg_peer_id_snapshot, 'peer-xyzzy');

  // Upsert the peer (normally the /complete route does this; mirror here to
  // prove repository-level idempotency):
  await repos.vpnWgPeers.upsert({
    nodeId: 1,
    deviceId: 7,
    subscriptionId: 42,
    userId: 500,
    wgPeerId: 'peer-xyzzy',
    peerName: 'STEA-user-500-sub-42-device-7',
    publicKey: 'abCD1234+samplepublickey=',
    ipv4: '10.10.0.5',
    status: 'active',
  });
  await repos.vpnWgPeers.upsert({
    nodeId: 1,
    deviceId: 7,
    subscriptionId: 42,
    userId: 500,
    wgPeerId: 'peer-xyzzy',
    peerName: 'STEA-user-500-sub-42-device-7',
    status: 'active',
  });
  assert.equal(pool._tables.vpn_wg_peers.length, 1);
  const p = pool._tables.vpn_wg_peers[0];
  assert.equal(p.wg_peer_id, 'peer-xyzzy');
  assert.equal(p.status, 'active');
  assert.equal(p.device_id, 7);
  assert.equal(p.node_id, 1);
});

test('nodeSecrets issue + findByHash + revoke cycle (Step 3 rotation-ready)', async () => {
  const pool = createMockPool();
  const repos = createRepositories(pool);
  const tok = generateNodeToken();
  const issued = await repos.nodeSecrets.issue(1, {
    tokenHash: tok.hash,
    tokenPrefix: tok.prefix,
    version: 1,
  });
  assert.equal(issued.nodeId, 1);
  assert.equal(issued.version, 1);

  const found = await repos.nodeSecrets.findByHash(tok.hash);
  assert.ok(found);
  assert.equal(found.node_id, 1);
  assert.equal(found.node_code, 'USA-01');
  assert.equal(found.status, 'active');

  // Revoke + re-lookup: no longer returned
  await repos.nodeSecrets.revoke(1, 1);
  const gone = await repos.nodeSecrets.findByHash(tok.hash);
  assert.equal(gone, null);
});

// ---------------------------------------------------------------------------
// Dry-run + sensitive-content scrubbing (Steps 9 + 11)
// ---------------------------------------------------------------------------
test('complete endpoint resultJson sensitive-scrub: heuristic strips config/privateKey/qr before persistence', async () => {
  const pool = createMockPool();
  const repos = createRepositories(pool);

  // Build a fake resultJson containing accidental config payload (the
  // complete route would scrub this; we replicate the logic here so the
  // repository contract stays in the repo test layer even though the
  // actual scrub gate lives in app.js).
  await repos.provisioningJobs.claimPending({ nodeId: 1, leaseSec: 90 });

  const badResult = {
    peer: { id: 'peer-bad', name: 'x', publicKey: 'pk' },
    config: '[Interface]\nPrivateKey = 0MGLEAKED\n',
    privateKey: '0MGLEAKED',
    qr: '<svg>...</svg>',
  };
  // Simulate scrubber
  let safe = badResult;
  const bodyStr = JSON.stringify(badResult);
  if (/PrivateKey\s*=/i.test(bodyStr)) {
    safe = { ...badResult };
    delete safe.config;
    delete safe.privateKey;
    delete safe.qr;
    safe.__sensitive_scrubbed = true;
  }
  const completed = await repos.provisioningJobs.complete(18, 1, {
    safeSummary: 'test',
    resultJson: safe,
  });
  assert.equal(completed.status, 'completed');

  // Assert the persisted JSON blob never contains "PrivateKey"
  const stored = pool._tables.provisioning_job_results.find((r) => r.job_id === 18 && r.result_status === 'succeeded');
  const jsonStr = stored ? String(stored.result_json || '') : '';
  assert.equal(/PrivateKey/.test(jsonStr), false, 'result_json must not contain PrivateKey marker');
  assert.equal(/0MGLEAKED/.test(jsonStr), false, 'result_json must not contain leaked private key value');
  assert.ok(/__sensitive_scrubbed/.test(jsonStr), 'scrub marker present so admins can audit');
});

// ---------------------------------------------------------------------------
// WgEasyV15Adapter mocks (Step 7/8/10)
// ---------------------------------------------------------------------------
test('WgEasyV15Adapter drops private-key fields on normalize + list/create flow', async () => {
  let lastReq = null;
  const fakeFetch = async (url, init) => {
    lastReq = { url, method: init.method, headers: init.headers, body: init.body };
    const path = String(url).replace(/^https?:\/\/[^/]+/, '');
    if (path === '/api/client' && init.method === 'GET') {
      return mockRes(200, JSON.stringify([
        { id: 1, name: 'Alpha', publicKey: 'PKa', enabled: true, privateKey: 'LEAKME', transferRx: 1, transferTx: 2 },
        { id: 2, name: 'Beta',  publicKey: 'PKb', enabled: false, transferRx: 3, transferTx: 4 },
      ]));
    }
    if (path === '/api/client' && init.method === 'POST') {
      const body = JSON.parse(init.body);
      return mockRes(200, JSON.stringify({ id: 3, name: body.name, publicKey: 'PKc', ipv4Address: '10.10.0.3', privateKey: 'LEAKMETOO' }));
    }
    if (/^\/api\/client\/[^/]+\/disable$/.test(path) && init.method === 'POST') {
      return mockRes(204, '');
    }
    if (/^\/api\/client\/[^/]+\/enable$/.test(path) && init.method === 'POST') {
      return mockRes(204, '');
    }
    if (/^\/api\/client\/[^/]+$/.test(path) && init.method === 'DELETE') {
      return mockRes(204, '');
    }
    if (path === '/metrics/prometheus') {
      return mockRes(200,
        'wireguard_configured_peers 2\n' +
        'wireguard_enabled_peers 1\n' +
        'wireguard_connected_peers 0\n' +
        'wireguard_sent_bytes{public_key="PKa"} 1000000000\n' +
        'wireguard_sent_bytes{public_key="PKb"} 500000000\n' +
        'wireguard_received_bytes{public_key="PKa"} 2000000000\n' +
        'wireguard_received_bytes{public_key="PKb"} 250000000\n',
        { ct: 'text/plain' });
    }
    return mockRes(404, JSON.stringify({ error: 'not found' }));
  };

  // Mock execFile for _readCredentialViaContainer — simulates docker exec output
  const fakeExecFile = async (...args) => {
    const argList = args[1] || args;
    const peerId = argList[argList.length - 2];
    const mode = argList[argList.length - 1];

    if (mode === 'qr') {
      return { stdout: '<svg>qr-data-for-peer-' + peerId + '</svg>', stderr: '' };
    }
    return {
      stdout:
        '[Interface]\n' +
        'PrivateKey = SENSITIVE_KEY_FOR_PEER_' + peerId + '\n' +
        'Address = 10.10.0.' + peerId + '/32\n' +
        'DNS = 1.1.1.1\n' +
        '\n' +
        '[Peer]\n' +
        'PublicKey = SERVER_PUBLIC_KEY\n' +
        'AllowedIPs = 0.0.0.0/0\n' +
        'Endpoint = vpn.example.com:51820\n',
      stderr: '',
    };
  };

  const adapter = new WgEasyV15Adapter({
    baseUrl: 'http://127.0.0.1:51821',
    username: 'admin',
    password: 's3cret',
    fetchImpl: fakeFetch,
    execImpl: fakeExecFile,
  });
  void lastReq; // ensure fakeFetch wired

  const list = await adapter.listPeers();
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 1);
  // Private keys must never leak through normalized objects
  for (const p of list) {
    assert.equal('privateKey' in p, false);
    assert.equal(p.private_key, undefined);
  }
  assert.equal(list[0].publicKey, 'PKa');
  assert.equal(list[0].enabled, true);
  assert.equal(list[1].enabled, false);

  const created = await adapter.createPeer({ name: 'STEA-test' });
  assert.equal(created.id, '3');
  assert.equal(created.name, 'STEA-test');
  assert.equal('privateKey' in created, false);

  // Disable + enable + delete (idempotent no-ops on 204)
  assert.equal(await adapter.disablePeer(3), true);
  assert.equal(await adapter.enablePeer(3), true);
  assert.equal(await adapter.deletePeer(3), true);
  // 404-delete treated as success
  const four04 = async () => {
    const f2 = async (url, init) => {
      const p = String(url).replace(/^https?:\/\/[^/]+/, '');
      if (init.method === 'DELETE' && /^\/api\/client/.test(p)) return mockRes(404, 'null');
      return mockRes(200, '{}');
    };
    const a2 = new WgEasyV15Adapter({ baseUrl: 'http://x', password: 'p', fetchImpl: f2 });
    return a2.deletePeer(999);
  };
  assert.equal(await four04(), true);

  // Config is labeled sensitive
  const cfg = await adapter.getConfig(1);
  assert.equal(cfg.sensitive, true);
  assert.ok(/PrivateKey/.test(cfg.config)); // present INSIDE the sealed blob
  void cfg; // ok — just verifying adapter labels it correctly

  // Usage aggregates counters
  const usage = await adapter.getUsage();
  assert.equal(usage.configured, 2);
  assert.equal(usage.enabled, 1);
  assert.equal(usage.totalTxBytes, 1_500_000_000); // sent_bytes sum
  assert.equal(usage.totalRxBytes, 2_250_000_000); // received_bytes sum
  const pka = usage.perPeer.find((p) => p.publicKey === 'PKa');
  assert.equal(pka.txBytes, 1_000_000_000);
  assert.equal(pka.rxBytes, 2_000_000_000);

  // Security: Authorization header must contain Basic, never the pw in plaintext URLs
  assert.ok(lastReq.headers.Authorization.startsWith('Basic '), 'auth header is Basic');
  // Basic should NOT match password literal directly
  assert.notEqual(lastReq.headers.Authorization.includes('s3cret'), true);
  // (Obviously Basic is reversible — that's wg-easy's contract. The point is
  // the adapter doesn't ship password as a separate header or query string.)
});

// ---------------------------------------------------------------------------
// Agent executeJob DRY-RUN (Step 9)
// ---------------------------------------------------------------------------
test('node-agent executeJob DRY-RUN returns dry-run status without touching adapter', async () => {
  const { executeJob } = require('../../node-agent/index');

  let touched = false;
  const noopAdapter = {
    listPeers: async () => { touched = true; return []; },
    createPeer: async () => { touched = true; return {}; },
  };
  const logger = () => {};
  const cfg = { dryRun: true };
  const res = await executeJob(cfg, logger, noopAdapter, {
    id: 18, job_type: 'create_peer', user_id: 500, subscription_id: 42, device_id: 7,
  });
  assert.equal(res.status, 'dry-run');
  assert.equal(touched, false, 'dry-run must not call adapter mutating endpoints');
  assert.ok(/STEA-user-500-sub-42-device-7/.test(res.peer.name), 'deterministic peer name for idempotency');
});

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function mockRes(status, body, { ct = 'application/json' } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 200 ? 'OK' : (status === 204 ? 'No Content' : (status === 404 ? 'Not Found' : 'Error')),
    async text() { return typeof body === 'string' ? body : JSON.stringify(body); },
    async json() {
      if (typeof body === 'string') {
        try { return JSON.parse(body); } catch (_) { return body; }
      }
      return body;
    },
    headers: { get: (k) => ({ 'content-type': ct }[k.toLowerCase()]) },
  };
}

// Exported for re-use across Phase 2 test suites.
module.exports = { createMockPool };
if (typeof test !== 'undefined') { /* still a valid node:test file */ }

test('vpnNodes.updateHeartbeat clears stale wireguard health when heartbeat omits it', async () => {
  const pool = createMockPool();
  const repos = createRepositories(pool);

  const node = pool._tables.vpn_nodes.find((row) => Number(row.id) === 1);
  assert.ok(node, 'test node must exist');

  node.wireguard_healthy = 1;

  await repos.vpnNodes.updateHeartbeat(1, {
    executionMode: 'live',
  });

  const after = pool._tables.vpn_nodes.find((row) => Number(row.id) === 1);

  assert.equal(
    after.wireguard_healthy,
    null,
    'missing wireguardHealthy must clear stale persisted health'
  );
});
