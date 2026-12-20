'use strict';

process.env.NODE_ENV = 'test';

const test = require('node:test');
const assert = require('node:assert/strict');
const createAdminCleanup = require('../src/adminCleanup');

function _likeEscapeAndBuild(pattern) {
  var p = String(pattern);
  // Escape regex specials
  var specials = /[.+^$()|[\]\\]/g;
  var escaped = p.replace(specials, '\\$&');
  // Also literal '{' and '}' just in case (they're not specials but fine escaped)
  escaped = escaped.replace(/[{]/g, '\\{').replace(/[}]/g, '\\}');
  escaped = escaped.replace(/%/g, '.*');
  escaped = escaped.replace(/_/g, '.');
  return new RegExp('^' + escaped + '$', 'i');
}

function makeMockPool(arg) {
  var opts = arg || {};
  var seedTables = opts.tables || {};
  var overrides = opts.overrides || {};
  var DEFAULT_TABLES = {
    users: [], subscriptions: [], vpn_devices: [], vpn_wg_peers: [],
    orders: [], payments: [], provisioning_jobs: [], provisioning_job_results: [],
    subscription_access_tokens: [], referral_codes: [], referral_attributions: [],
    referral_commissions: [], audit_logs: [], order_status_history: [],
    receipt_cleanup_queue: [], sessions: [], plans: [], vpn_nodes: [],
    subscriptions_tokens: [],
  };
  var mutableTables = {};
  Object.keys(DEFAULT_TABLES).forEach(function(k){ mutableTables[k] = []; });
  Object.keys(seedTables).forEach(function(k){ mutableTables[k] = seedTables[k] ? seedTables[k].slice ? seedTables[k].slice() : seedTables[k] : []; });
  Object.keys(DEFAULT_TABLES).forEach(function(k){ if (!mutableTables[k]) mutableTables[k] = []; });
  var auditRecords = mutableTables.audit_logs;

  function isWordChar(c){ return c != null && /[A-Za-z0-9_]/.test(c); }
  function matchingParenWrap(s) {
    var depth = 0;
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      if (depth <= 0 && i < s.length - 1) return false;
    }
    return depth === 0;
  }
  function splitTopLevel(expr, kw) {
    var out = [];
    var depth = 0, start = 0, i = 0;
    var s = String(expr);
    var len = kw.length;
    while (i < s.length) {
      var ch = s[i];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (depth === 0 && s.slice(i, i + len).toLowerCase() === kw.toLowerCase()) {
        var beforeOk = !isWordChar(s[i - 1]);
        var afterOk = !isWordChar(s[i + len]);
        if (beforeOk && afterOk) { out.push(s.slice(start, i)); i += len; start = i; continue; }
      }
      i++;
    }
    out.push(s.slice(start));
    return out;
  }
  function substitute(query, params) {
    var idx = 0;
    return String(query).replace(/\?/g, function () {
      var raw = params[idx++];
      if (raw === null || raw === undefined) return 'NULL';
      if (typeof raw === 'string') return "'" + raw.replace(/'/g, "''") + "'";
      if (raw instanceof Date) return "'" + raw.toISOString() + "'";
      if (Buffer.isBuffer(raw)) return "X'" + raw.toString('hex') + "'";
      return String(raw);
    });
  }
  function literalVal(tok) {
    var t = String(tok).trim();
    if (t === 'NULL' || t === 'null') return null;
    if (/^'[^']*'$/.test(t)) return t.slice(1, -1);
    if (/^-?\d+(?:\.\d+)?$/.test(t)) return Number(t);
    return t;
  }

  // Guard against infinite recursion when sub-queries re-enter evalAtomic with another sub-query.
  var __subDepth = 0;
  function evalSubSelect(subSql, _ctxRow, _tag) {
    if (__subDepth > 6) { __subDepth = 0; return []; }
    __subDepth++;
    try {
      var inner = String(subSql).trim();
      if (!/^SELECT\b/i.test(inner)) inner = 'SELECT ' + inner;
      var res = runSelectFn(inner, []);
      if (res && Array.isArray(res[0])) { __subDepth--; return res[0]; }
      __subDepth--;
      return [];
    } catch (e) { __subDepth = 0; return []; }
  }
  // Bound later
  var runSelectFn = function(){ return [[]]; };
  var _defaultExecute = function(){ return Promise.resolve([[]]); };

  function evalAtomic(expr, row) {
    var p = String(expr).trim();
    if (!p) return true;
    var q = p;
    while (q.startsWith('(') && q.endsWith(')') && matchingParenWrap(q)) q = q.slice(1, -1).trim();
    var orParts = splitTopLevel(q, 'OR');
    if (orParts.length > 1) {
      for (var i = 0; i < orParts.length; i++) if (evalAtomic(orParts[i], row)) return true;
      return false;
    }
    var m;
    if ((m = q.match(/^(\w+(?:\.\w+)?)\s+LIKE\s+(.+)$/i))) {
      var col = m[1].split('.').pop();
      var pat = m[2].trim();
      if (/^'[^']*'$/.test(pat)) pat = pat.slice(1, -1);
      return _likeEscapeAndBuild(pat).test(String(row[col] == null ? '' : row[col]));
    }
    if ((m = q.match(/^(\w+(?:\.\w+)?)\s+IS\s+NOT\s+NULL$/i))) {
      var c1 = m[1].split('.').pop();
      return row[c1] !== null && row[c1] !== undefined;
    }
    if ((m = q.match(/^(\w+(?:\.\w+)?)\s+IS\s+NULL$/i))) {
      var c2 = m[1].split('.').pop();
      return row[c2] === null || row[c2] === undefined;
    }
    if ((m = q.match(/^(\w+(?:\.\w+)?)\s*(!=|<>)\s*(.+)$/))) {
      var c3 = m[1].split('.').pop();
      var ex3 = literalVal(m[3].trim());
      return String(row[c3]) !== String(ex3);
    }
    if ((m = q.match(/^(\w+(?:\.\w+)?)\s*=\s*(.+)$/))) {
      var c4 = m[1].split('.').pop();
      var rhs = m[2].trim();
      var expect = literalVal(rhs);
      if (expect === null) return row[c4] === null || row[c4] === undefined;
      if (typeof expect === 'string' && /^(?:\w+\.)?\w+$/.test(rhs) && row.hasOwnProperty(expect.split('.').pop())) {
        var bare = expect.split('.').pop();
        return String(row[c4]) === String(row[bare]);
      }
      return String(row[c4]) === String(expect);
    }
    var insq;
    // col IN (SELECT ...) / col NOT IN (SELECT ...)
    if ((insq = findParenEqReplacement(q))) {
      var subResults = evalSubSelect(insq.inner, row, `${insq.column} value subQ`);
      var vals = subResults.map(function (rr) {
        // take first column value
        var keys = Object.keys(rr);
        return keys.length > 0 ? rr[keys[0]] : undefined;
      });
      var cv = row[insq.column.split('.').pop()];
      var found = false;
      for (var vi = 0; vi < vals.length; vi++) {
        if (String(cv) === String(vals[vi])) { found = true; break; }
      }
      if (insq.op.indexOf('NOT') >= 0) return !found;
      return found;
    }
    if ((m = q.match(/^(\w+(?:\.\w+)?)\s+IN\s*\(([^)]+)\)$/i))) {
      var c5 = m[1].split('.').pop();
      var opts5 = m[2].split(',').map(function(s){ return literalVal(s.trim()); });
      for (var j = 0; j < opts5.length; j++) {
        var o = opts5[j];
        if (o === null) { if (row[c5] === null || row[c5] === undefined) return true; }
        else if (String(row[c5]) === String(o)) return true;
      }
      return false;
    }
    if ((m = q.match(/^(\w+(?:\.\w+)?)\s+NOT\s+IN\s*\(([^)]+)\)$/i))) {
      var c6 = m[1].split('.').pop();
      var opts6 = m[2].split(',').map(function(s){ return literalVal(s.trim()); });
      for (var k = 0; k < opts6.length; k++) {
        if (String(row[c6]) === String(opts6[k])) return false;
      }
      return true;
    }

  // IN (SELECT ...) — match top-level paren-balanced subquery
  function findParenEqReplacement(expr) {
    // expr like "col IN (SELECT ...)" or "col = ANY (SELECT ...)" or "col NOT IN (SELECT ...)"
    var re = /^(\w+(?:\.\w+)?)(\s+(?:NOT\s+)?IN)\s*\(/i;
    var m = expr.match(re);
    if (!m) return null;
    var prefix = m[0].length - 1; // index of '('
    var depth = 0;
    var start = prefix;
    for (var i = start; i < expr.length; i++) {
      var ch = expr[i];
      if (ch === '(') depth++;
      else if (ch === ')') { depth--; if (depth === 0) {
        // Check it's a SELECT (not a value list)
        var inner = expr.slice(start + 1, i).trim();
        if (/^SELECT\b/i.test(inner)) {
          return { column: m[1], op: m[2].replace(/\s+/g, ' ').toUpperCase(), inner: inner, afterExpr: expr.slice(0, start) + expr.slice(i + 1), start: start, end: i };
        }
        return null;
      } }
    }
    return null;
  }
  // Equivalent for = ANY (SELECT...) / != ALL (SELECT...) etc.

    var cmpRe
    var cmpRe = /^(\w+(?:\.\w+)?)\s*(<=|<|>=|>)\s*(.+)$/;
    if ((m = q.match(cmpRe))) {
      var c7 = m[1].split('.').pop(); var op = m[2]; var rhs7 = m[3].trim();
      if (/^(NOW\(\)|CURRENT_TIMESTAMP)/i.test(rhs7)) {
        var v7 = row[c7]; if (!v7) return false;
        var tcol = new Date(v7).getTime(); var now = Date.now();
        if (op === '<=') return tcol <= now;
        if (op === '<') return tcol < now;
        if (op === '>=') return tcol >= now;
        if (op === '>') return tcol > now;
        return false;
      }
      var rhsVal = literalVal(rhs7);
      var colVal = row[c7];
      if (colVal === undefined || colVal === null) return false;
      var a = colVal, b = rhsVal;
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
    }
    return true;
  }
  function evalWhere(whereSql, row) {
    var w = String(whereSql).trim();
    if (!w) return true;
    var parts = splitTopLevel(w, 'AND');
    for (var i = 0; i < parts.length; i++) if (!evalAtomic(parts[i], row)) return false;
    return true;
  }
  function extractWhere(query) {
    var q = String(query);
    var m = q.match(/WHERE\s+([\s\S]*?)(?:\s+ORDER\s+BY|\s+GROUP\s+BY|\s+LIMIT|\s*$)/i);
    return m ? m[1].trim() : '';
  }


  function runDelete(query, params) {
    var q = String(query);
    var fm = q.match(/FROM\s+(\w+)/i);
    var table = fm ? fm[1] : null;
    if (!table || !mutableTables[table]) return [{ affectedRows: 0, insertId: 0 }];
    var whereSql = substitute(extractWhere(q), params);
    var rows = mutableTables[table];
    var keep = []; var removed = 0;
    for (var i = 0; i < rows.length; i++) {
      if (evalWhere(whereSql, rows[i])) removed++;
      else keep.push(rows[i]);
    }
    mutableTables[table] = keep;
    return [{ affectedRows: removed, insertId: 0 }];
  }
  function paramsOffsetForAssignment(target, assignments, _params) {
    var offset = 0;
    for (var i = 0; i < assignments.length; i++) {
      if (assignments[i] === target) return offset;
      var m = assignments[i].match(/\?/g);
      offset += m ? m.length : 0;
    }
    return offset;
  }
  function runUpdate(query, params) {
    var q = String(query);
    var m = q.match(/UPDATE\s+(\w+)\s+SET\s+([\s\S]+?)(?:\s+WHERE\s+([\s\S]+?))?(?:\s+LIMIT|$)/i);
    if (!m) return [{ affectedRows: 0, insertId: 0 }];
    var table = m[1];
    if (!mutableTables[table]) return [{ affectedRows: 0, insertId: 0 }];
    var setClause = m[2];
    var whereRaw = m[3] || '';
    var assignments = [];
    var depth = 0; var cur = '';
    for (var ci = 0; ci < setClause.length; ci++) {
      var ch = setClause[ci];
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      if (ch === ',' && depth === 0) { assignments.push(cur.trim()); cur = ''; }
      else cur += ch;
    }
    if (cur.trim()) assignments.push(cur.trim());
    var setQMatch = setClause.match(/\?/g);
    var setQCount = setQMatch ? setQMatch.length : 0;
    var whereEvaluated = substitute(whereRaw || '1=1', params.slice(setQCount));
    var setAs = [];
    for (var ai = 0; ai < assignments.length; ai++) {
      var a = assignments[ai];
      var mm = a.match(/^(\w+)\s*=\s*(.+)$/);
      if (!mm) continue;
      var col = mm[1];
      var valExpr = substitute(mm[2].trim(), params.slice(paramsOffsetForAssignment(a, assignments, params)));
      setAs.push({ col: col, valExpr: valExpr });
    }
    var affected = 0;
    var trows = mutableTables[table];
    for (var ri = 0; ri < trows.length; ri++) {
      var row = trows[ri];
      if (!evalWhere(whereEvaluated, row)) continue;
      affected++;
      for (var si = 0; si < setAs.length; si++) {
        var sa = setAs[si];
        if (/^NULL$/i.test(sa.valExpr)) row[sa.col] = null;
        else if (/^'[^']*'$/.test(sa.valExpr)) row[sa.col] = sa.valExpr.slice(1, -1);
        else if (/^-?\d+(?:\.\d+)?$/.test(sa.valExpr)) row[sa.col] = Number(sa.valExpr);
        else if (/^CURRENT_TIMESTAMP/i.test(sa.valExpr) || /^NOW\(\)/i.test(sa.valExpr)) row[sa.col] = new Date();
        else row[sa.col] = sa.valExpr;
      }
      row.updated_at = new Date();
    }
    return [{ affectedRows: affected, insertId: 0 }];
  }
  function runInsert(query, params) {
    var q = String(query);
    var m = q.match(/INTO\s+(\w+)\s*\(([^)]+)\)\s*VALUES\s*\(([^)]+)\)/i);
    if (!m) return [{ affectedRows: 0, insertId: 0 }];
    var table = m[1];
    if (!mutableTables[table]) return [{ affectedRows: 0, insertId: 0 }];
    var cols = m[2].split(',').map(function(c){ return c.trim(); });
    var vals = m[3].split(',').map(function(v){ return v.trim(); });
    var row = {};
    var pIdx = 0;
    for (var i = 0; i < cols.length; i++) {
      var val = vals[i];
      if (val === '?') row[cols[i]] = params[pIdx++];
      else if (/^'[^']*'$/.test(val)) row[cols[i]] = val.slice(1, -1);
      else if (/^-?\d+(?:\.\d+)?$/.test(val)) row[cols[i]] = Number(val);
      else if (/^NULL$/i.test(val)) row[cols[i]] = null;
      else if (/^CURRENT_TIMESTAMP/i.test(val) || /^NOW\(\)/i.test(val)) row[cols[i]] = new Date();
      else row[cols[i]] = val;
    }
    if (!row.id) {
      var mx = 0;
      for (var j = 0; j < mutableTables[table].length; j++) {
        var r = mutableTables[table][j];
        if (Number(r.id) > mx) mx = Number(r.id);
      }
      row.id = mx + 1;
    }
    mutableTables[table].push(row);
    return [{ affectedRows: 1, insertId: Number(row.id) || 0 }];
  }

  // Intercept JSON audit_logs metadata and parse it for tests (use var assignment, not duplicate function declaration)
  var _origRunInsert = runInsert;
  runInsert = function runInsert(query, params) {
    var res = _origRunInsert(query, params);
    var q = String(query);
    if (/INSERT\s+INTO\s+audit_logs/i.test(q) && mutableTables.audit_logs.length > 0) {
      var last = mutableTables.audit_logs[mutableTables.audit_logs.length - 1];
      if (typeof last.metadata === 'string') {
        try { last.metadata = JSON.parse(last.metadata); } catch (e) { /* keep string */ }
      }
    }
    return res;
  };

function applyJoins(query, baseRows) {
    var out = [];
    var joinRegex = /(?:LEFT\s+)?JOIN\s+(\w+)(?:\s+(\w+))?\s*ON\s+(\S+)\s*=\s*(\S+)/gi;
    var joins = []; var jm;
    while ((jm = joinRegex.exec(query)) !== null) {
      joins.push({ table: jm[1], alias: jm[2] || jm[1], leftSide: jm[3], rightSide: jm[4] });
    }
    for (var br = 0; br < baseRows.length; br++) {
      var baseRow = baseRows[br];
      var merged = {};
      Object.keys(baseRow).forEach(function(k){ merged[k] = baseRow[k]; });
      for (var ji = 0; ji < joins.length; ji++) {
        var j = joins[ji];
        var joinRows = mutableTables[j.table] || [];
        var leftCol = j.leftSide.split('.').pop();
        var rightCol = j.rightSide.split('.').pop();
        var leftPrefMatch = /^(\w+)\./.exec(j.leftSide);
        var leftPref = leftPrefMatch ? leftPrefMatch[1] : null;
        var rightPrefMatch = /^(\w+)\./.exec(j.rightSide);
        var rightPref = rightPrefMatch ? rightPrefMatch[1] : null;
        var baseCol, jcol;
        if (rightPref && rightPref === j.alias) { baseCol = leftCol; jcol = rightCol; }
        else if (leftPref && leftPref === j.alias) { baseCol = rightCol; jcol = leftCol; }
        else { baseCol = leftCol; jcol = rightCol; }
        var baseVal = merged[baseCol];
        if (baseVal === undefined) baseVal = merged[jcol];
        var bv = (baseVal == null) ? '' : String(baseVal);
        var match = null;
        for (var jr = 0; jr < joinRows.length; jr++) {
          var jrow = joinRows[jr];
          var jv = (jrow[jcol] == null) ? '' : String(jrow[jcol]);
          if (jv === bv) { match = jrow; break; }
        }
        if (match) {
          var aliasPattern = new RegExp(j.alias + '\\.(\\w+)\\s+AS\\s+(\\w+)', 'gi');
          var am;
          while ((am = aliasPattern.exec(query)) !== null) merged[am[2]] = match[am[1]];
          var bare = new RegExp(j.alias + '\\.(\\w+)', 'gi');
          var bm;
          while ((bm = bare.exec(query)) !== null) {
            if (!(bm[1] in merged)) merged[bm[1]] = match[bm[1]];
          }
        }
      }
      out.push(merged);
    }
    return out;
  }


  function aggregateListUsers(query, likes) {
    var q = String(query);
    if (!/subscriptions_active_count/i.test(q) || !/FROM\s+users\s+u/i.test(q)) return null;
    var rows = [];
    for (var i = 0; i < mutableTables.users.length; i++) {
      var u = mutableTables.users[i];
      var email = String(u.email || '');
      var ok = false;
      for (var li = 0; li < likes.length; li++) if (_likeEscapeAndBuild(likes[li]).test(email)) { ok = true; break; }
      if (ok) rows.push(u);
    }
    var sac = {}, oc = {}, vpc = {}, jc = {};
    for (var s = 0; s < mutableTables.subscriptions.length; s++) {
      var ss = mutableTables.subscriptions[s];
      if (ss.status === 'active' || ss.status === 'exhausted' || ss.status === 'expired' || ss.status === 'suspended')
        sac[ss.user_id] = (sac[ss.user_id] || 0) + 1;
    }
    for (var o = 0; o < mutableTables.orders.length; o++) oc[mutableTables.orders[o].user_id] = (oc[mutableTables.orders[o].user_id] || 0) + 1;
    for (var vp = 0; vp < mutableTables.vpn_wg_peers.length; vp++) vpc[mutableTables.vpn_wg_peers[vp].user_id] = (vpc[mutableTables.vpn_wg_peers[vp].user_id] || 0) + 1;
    for (var jj = 0; jj < mutableTables.provisioning_jobs.length; jj++) jc[mutableTables.provisioning_jobs[jj].user_id] = (jc[mutableTables.provisioning_jobs[jj].user_id] || 0) + 1;
    var enriched = [];
    for (var k = 0; k < rows.length; k++) {
      var uu = rows[k];
      var merged = {};
      Object.keys(uu).forEach(function(key){ merged[key] = uu[key]; });
      merged.subscriptions_active_count = sac[uu.id] || 0;
      merged.orders_count = oc[uu.id] || 0;
      merged.vpn_peers_count = vpc[uu.id] || 0;
      merged.jobs_count = jc[uu.id] || 0;
      enriched.push(merged);
    }
    enriched.sort(function(a,b){ return new Date(b.created_at) - new Date(a.created_at); });
    var lm = q.match(/LIMIT\s+(\d+)/i);
    var lim = lm ? Number(lm[1]) : enriched.length;
    return [enriched.slice(0, lim)];
  }
  function listVpnClients(query, params) {
    var q = String(query);
    if (!/FROM\s+vpn_wg_peers\s+p/i.test(q) || !/LEFT\s+JOIN\s+users\s+u/i.test(q)) return null;
    var inRe = /p\.user_id\s+IN\s*\(([^)]+)\)/i;
    var userIdCount = inRe.test(q) ? (q.match(inRe)[1].match(/\?/g) || []).length : 0;
    var userIdVals = params.slice(0, userIdCount).map(function(n){ return String(n); });
    var likes = params.slice(userIdCount);
    var usersIndex = new Map(mutableTables.users.map(function(u){ return [u.id, u]; }));
    var devicesIndex = new Map(mutableTables.vpn_devices.map(function(d){ return [d.id, d]; }));
    var subsIndex = new Map(mutableTables.subscriptions.map(function(s){ return [s.id, s]; }));
    var plansIndex = new Map(mutableTables.plans.map(function(pp){ return [pp.id, pp]; }));
    var nodesIndex = new Map(mutableTables.vpn_nodes.map(function(nn){ return [nn.id, nn]; }));
    var filtered = [];
    for (var i = 0; i < mutableTables.vpn_wg_peers.length; i++) {
      var p = mutableTables.vpn_wg_peers[i];
      var keep = false;
      if (userIdVals.length && userIdVals.indexOf(String(p.user_id)) >= 0) keep = true;
      if (!keep && likes.length) {
        var u = usersIndex.get(p.user_id);
        var em = String(u && u.email ? u.email : '');
        for (var li = 0; li < likes.length; li++) if (_likeEscapeAndBuild(likes[li]).test(em)) { keep = true; break; }
      }
      if (keep) filtered.push(p);
    }
    var mapped = filtered.map(function(p) {
      var u = usersIndex.get(p.user_id);
      var d = devicesIndex.get(p.device_id);
      var s = subsIndex.get(p.subscription_id);
      var pl = s ? plansIndex.get(s.plan_id) : undefined;
      var n = nodesIndex.get(p.node_id);
      return { peerId: p.id, wgPeerId: p.wg_peer_id, status: p.status, peerName: p.peer_name,
        userId: p.user_id, userEmail: u ? u.email : undefined, deviceId: p.device_id,
        deviceName: d ? d.device_name : undefined, subscriptionId: p.subscription_id,
        planCode: pl ? pl.code : undefined, nodeCode: n ? n.code : undefined, createdAt: p.created_at };
    });
    mapped.sort(function(a,b){ return Number(b.peerId) - Number(a.peerId); });
    var lm = q.match(/LIMIT\s+(\d+)/i);
    var lim = lm ? Number(lm[1]) : mapped.length;
    return [mapped.slice(0, lim)];
  }
  function listRejectedOrders(query, params) {
    var q = String(query);
    if (!/FROM\s+orders\s+o/i.test(q) || !/JOIN\s+plans\s+p\s+ON/i.test(q) || !/_email_for_pattern/i.test(q)) return null;
    var inRe = /o\.user_id\s+IN\s*\(([^)]+)\)/i;
    var userIdCount = inRe.test(q) ? (q.match(inRe)[1].match(/\?/g) || []).length : 0;
    var userIdVals = params.slice(0, userIdCount).map(function(n){ return String(n); });
    var likes = params.slice(userIdCount);
    var dryRunOnly = /o\.dry_run\s*=\s*1/i.test(q);
    var usersIndex = new Map(mutableTables.users.map(function(u){ return [u.id, u]; }));
    var plansIndex = new Map(mutableTables.plans.map(function(pl){ return [pl.id, pl]; }));
    var allowedStatus = { rejected:1, cancelled:1, expired:1, pending_payment:1 };
    var allowedPayment = { unpaid:1, rejected:1 };
    var filtered = [];
    for (var i = 0; i < mutableTables.orders.length; i++) {
      var o = mutableTables.orders[i];
      if (!allowedStatus[o.status]) continue;
      if (!allowedPayment[o.payment_status]) continue;
      if (dryRunOnly && !(o.dry_run === 1 || o.dry_run === true)) continue;
      var keep = false;
      if (userIdVals.length && userIdVals.indexOf(String(o.user_id)) >= 0) keep = true;
      if (!keep && likes.length) {
        var u = usersIndex.get(o.user_id);
        var em = String(u && u.email ? u.email : '');
        for (var li = 0; li < likes.length; li++) if (_likeEscapeAndBuild(likes[li]).test(em)) { keep = true; break; }
      }
      if (keep) filtered.push(o);
    }
    var mapped = filtered.map(function(o) {
      var u = usersIndex.get(o.user_id);
      var pl = plansIndex.get(o.plan_id);
      return { id: o.id, orderNumber: o.order_number, status: o.status, paymentStatus: o.payment_status,
        amount: o.amount, currency: o.currency, planCode: pl ? pl.code : undefined,
        billingPeriod: o.billing_period, createdAt: o.created_at, userId: o.user_id,
        userEmail: u ? u.email : undefined, subscriptionId: o.subscription_id, dryRun: o.dry_run,
        _email_for_pattern: u ? u.email : undefined };
    });
    mapped.sort(function(a,b){ return Number(b.id) - Number(a.id); });
    var lm = q.match(/LIMIT\s+(\d+)/i);
    var lim = lm ? Number(lm[1]) : mapped.length;
    return [mapped.slice(0, lim)];
  }
  // Apply explicit column aliases (e.g. "o.id AS orderId", "p.id AS peerId") to rows
  function applySelectAliases(query, rows) {
    var q = String(query);
    var fromM = q.match(/\sFROM\s/i);
    if (!fromM) return rows;
    var selectPart = q.slice(0, fromM.index);
    var aliases = [];
    var am;
    var aliasRe = /(?:(\w+)\.)?(\w+)\s+AS\s+(\w+)/gi;
    while ((am = aliasRe.exec(selectPart)) !== null) {
      aliases.push({ tablePrefix: am[1] || null, source: am[2], alias: am[3] });
    }
    if (aliases.length === 0) return rows;
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      for (var ai = 0; ai < aliases.length; ai++) {
        var a = aliases[ai];
        if (row.hasOwnProperty(a.source) && !row.hasOwnProperty(a.alias)) {
          row[a.alias] = row[a.source];
        }
      }
    }
    return rows;
  }

function runSelect(query, params) {
    var q = String(query);
    var r;
    r = aggregateListUsers(q, params);
    if (r) return r;
    if (/FROM\s+vpn_wg_peers\s+p/i.test(q) && /LEFT\s+JOIN\s+users\s+u/i.test(q) && /planCode/i.test(q)) {
      r = listVpnClients(q, params);
      if (r) return r;
    }
    if (/_email_for_pattern/i.test(q)) {
      r = listRejectedOrders(q, params);
      if (r) return r;
    }
    if (/LENGTH\s*\(\s*encrypted_profile_material\s*\)\s+AS\s+len/i.test(q)) {
      var fm = q.match(/FROM\s+(\w+)/i);
      var table = fm ? fm[1] : null;
      if (table && mutableTables[table]) {
        var whereSql = substitute(extractWhere(q), params);
        var row = null;
        for (var i = 0; i < mutableTables[table].length; i++) if (evalWhere(whereSql, mutableTables[table][i])) { row = mutableTables[table][i]; break; }
        var mat = row && row.encrypted_profile_material;
        var len = (mat == null) ? 0 : (Buffer.isBuffer(mat) ? mat.length : String(mat).length);
        return [[{ len: len }]];
      }
      return [[{ len: 0 }]];
    }
    var dryMatch1 = q.match(/SELECT\s+dry_run\s+AS\s+dryRun\s+FROM\s+orders\s+WHERE\s+id\s*=\s*\?\s+LIMIT\s+1/i);
    if (dryMatch1) {
      var uid = Number(params[0]);
      var ord = null;
      for (var oi = 0; oi < mutableTables.orders.length; oi++) if (Number(mutableTables.orders[oi].id) === uid) { ord = mutableTables.orders[oi]; break; }
      return ord ? [[{ dryRun: (ord.dry_run == null) ? null : ord.dry_run }]] : [[{ dryRun: null }]];
    }
    if (/SELECT\s+dry_run\s+FROM\s+orders\s+LIMIT\s+1/i.test(q)) {
      var fst = mutableTables.orders[0];
      if (fst && 'dry_run' in fst) return [[{ dry_run: (fst.dry_run == null) ? null : fst.dry_run }]];
      var err = new Error("Unknown column 'dry_run' in 'field list'");
      err.code = 'ER_BAD_FIELD_ERROR';
      throw err;
    }
    var fromMatch = q.match(/FROM\s+(\w+)(?:\s+(\w+))?/i);
    var table = fromMatch ? fromMatch[1] : null;
    if (!table || !mutableTables[table]) return [[]];
    var whereRaw = extractWhere(q);
    var whereSubstituted = whereRaw ? substitute(whereRaw, params) : '';
    var rows = mutableTables[table].slice();
    if (whereSubstituted) {
      var kept = [];
      for (var ri = 0; ri < rows.length; ri++) if (evalWhere(whereSubstituted, rows[ri])) kept.push(rows[ri]);
      rows = kept;
    }
    rows = applyJoins(q, rows);
    var om = q.match(/ORDER\s+BY\s+(\w+(?:\.\w+)?)(?:\s+(ASC|DESC))?/i);
    if (om) {
      var col = om[1].split('.').pop();
      var dir = (om[2] || 'ASC').toUpperCase();
      rows.sort(function(a,b) {
        var va = a[col]; var vb = b[col];
        if (va === vb) return 0;
        if (va == null) return 1;
        if (vb == null) return -1;
        if (va < vb) return dir === 'DESC' ? 1 : -1;
        if (va > vb) return dir === 'DESC' ? -1 : 1;
        return 0;
      });
    }
    var lm = q.match(/LIMIT\s+(\d+)(?:\s+OFFSET\s+(\d+))?/i);
    if (lm) {
      var lim = Number(lm[1]);
      var off = lm[2] ? Number(lm[2]) : 0;
      rows = rows.slice(off, off + lim);
    }
    rows = applySelectAliases(q, rows);
    var csm = q.match(/COUNT\s*\(\s*\*\s*\)\s+AS\s+(\w+)/i);
    if (csm) { var alias = csm[1]; var o1 = {}; o1[alias] = rows.length; return [[o1]]; }
    var cany = q.match(/COUNT\s*\([^)]+\)\s+AS\s+(\w+)/i);
    if (cany) {
      var alias2 = cany[1];
      if (/COUNT\s*\(\s*DISTINCT\s+/i.test(q)) {
        var cm2 = q.match(/COUNT\s*\(\s*DISTINCT\s+(\w+(?:\.\w+)?)\s*\)\s+AS\s+(\w+)/i);
        if (cm2) {
          var ccol = cm2[1].split('.').pop();
          var set = {};
          for (var si = 0; si < rows.length; si++) set[String(rows[si][ccol])] = true;
          var sz = Object.keys(set).length;
          var o2 = {}; o2[alias2] = sz; return [[o2]];
        }
      }
      var o3 = {}; o3[alias2] = rows.length; return [[o3]];
    }
    rows = applySelectAliases(q, rows);
    return [rows];
  }
  async function execute(query, params) {
    var q = String(query);
    var args = (params == null) ? [] : params;
    if (overrides && typeof overrides.execute === 'function') {
      var rr = overrides.execute(q, args, { tables: mutableTables, defaultExecute: doDefault });
      if (rr !== undefined) return Promise.resolve(rr);
    }
    return doDefault(q, args);
  }
  runSelectFn = runSelect;
  function doDefault(q, params) {
    var upper = q.trim().toUpperCase();  _defaultExecute = doDefault;

    if (upper.indexOf('INSERT') === 0) return Promise.resolve(runInsert(q, params));
    if (upper.indexOf('DELETE') === 0) return Promise.resolve(runDelete(q, params));
    if (upper.indexOf('UPDATE') === 0) return Promise.resolve(runUpdate(q, params));
    if (upper.indexOf('SELECT') === 0) return Promise.resolve(runSelect(q, params));
    if (/INFORMATION_SCHEMA/i.test(q)) return Promise.resolve([[{ c: 1 }]]);
    return Promise.resolve([[]]);
  }
  async function getConnection() {
    return {
      execute: execute,
      beginTransaction: async function () {},
      commit: async function () {},
      rollback: async function () {},
      release: function () {},
    };
  }
  var pool = { execute: execute, query: execute, getConnection: getConnection };
  var repos = {
    audit: {
      record: async function (event, opts) {
        var options = (opts == null) ? {} : opts;
        var actor = options.actorUserId;
        if (actor == null) actor = options.actor_user_id;
        var target = options.targetUserId;
        if (target == null) target = options.target_user_id;
        var meta = options.metadata;
        if (meta == null && options != null && typeof options === 'object') meta = options;
        var rec = { event_type: event, actor_user_id: actor == null ? null : actor,
          target_user_id: target == null ? null : target, metadata: meta, created_at: new Date() };
        auditRecords.push(rec);
        /* auditRecords already mirrors mutableTables.audit_logs */
      }
    },
    vpnWgPeers: {
      setStatus: async function (id, status) {
        for (var i = 0; i < mutableTables.vpn_wg_peers.length; i++) {
          var pp = mutableTables.vpn_wg_peers[i];
          if (Number(pp.id) === Number(id)) {
            pp.status = status; pp.revoked_at = new Date(); pp.updated_at = new Date(); return;
          }
        }
      },
      clearProfileMaterial: async function (id) {
        for (var i = 0; i < mutableTables.vpn_wg_peers.length; i++) {
          var pp = mutableTables.vpn_wg_peers[i];
          if (Number(pp.id) === Number(id)) {
            pp.encrypted_profile_material = null;
            pp.profile_material_version = 0;
            pp.profile_material_generated_at = null;
            return;
          }
        }
      }
    }
  };
  return { pool: pool, repos: repos, tables: mutableTables, auditRecords: auditRecords };
}


function iso(offsetMinutes, base) {
  var b = (base == null) ? iso.BASE : Number(base);
  var d = new Date(b + (offsetMinutes || 0) * 60000);
  return d.toISOString();
}
iso.BASE = 1700000000000;

function _isoSeries(offsets) {
  return offsets.map(function (n) { return iso(n); });
}

function seedUser42(tables) {
  var base = iso.BASE;
  function iso2(n) { return iso(n, base); }
  tables.users.push({
    id: 42, email: 'stea-phase1-test+john@phase2.stea.local', role: 'customer', status: 'active',
    full_name: 'John Test', country: 'TZ', customer_class: 'standard',
    created_at: iso2(-90), updated_at: iso2(-5), last_login_at: iso2(-10),
  });
  tables.plans.push(
    { id: 1, code: 'monthly_500gb', display_name: 'M 500GB', amount: '75.00', currency: 'CNY', status: 'active' },
    { id: 2, code: 'annual_4tb', display_name: 'A 4TB', amount: '720.00', currency: 'CNY', status: 'active' }
  );
  tables.subscriptions.push(
    { id: 11, user_id: 42, plan_id: 1, status: 'active', starts_at: iso2(-30*1440), expires_at: iso2(10*1440), activated_at: iso2(-30*1440), created_at: iso2(-30*1440), updated_at: iso2(-10) },
    { id: 12, user_id: 42, plan_id: 1, status: 'cancelled', starts_at: iso2(-90*1440), expires_at: iso2(-60*1440), activated_at: iso2(-90*1440), created_at: iso2(-90*1440), updated_at: iso2(-60*1440) }
  );
  tables.vpn_devices.push(
    { id: 101, user_id: 42, subscription_id: 11, device_name: 'Laptop', platform: 'macOS', status: 'active', created_at: iso2(-60), updated_at: iso2(-10) },
    { id: 102, user_id: 42, subscription_id: 11, device_name: 'Phone', platform: 'iOS', status: 'active', created_at: iso2(-40), updated_at: iso2(-8) }
  );
  tables.vpn_nodes.push(
    { id: 1, code: 'USA-01', status: 'active', environment: 'test', created_at: iso2(-200), updated_at: iso2(-1) },
    { id: 2, code: 'UK-01', status: 'active', environment: 'test', created_at: iso2(-200), updated_at: iso2(-1) }
  );
  tables.vpn_wg_peers.push(
    { id: 201, user_id: 42, device_id: 101, subscription_id: 11, node_id: 1, wg_peer_id: 'WGLIVE_PEER_42_A', status: 'active', peer_name: 'Laptop Peer', encrypted_profile_material: Buffer.from('ab'), profile_material_version: 1, profile_material_generated_at: iso2(-20), created_at: iso2(-50), updated_at: iso2(-10), revoked_at: null },
    { id: 202, user_id: 42, device_id: 101, subscription_id: 11, node_id: 2, wg_peer_id: 'WGFAIL_PEER_42_B', status: 'failed', peer_name: 'Laptop Failed', encrypted_profile_material: null, profile_material_version: 0, created_at: iso2(-30), updated_at: iso2(-20), revoked_at: null },
    { id: 203, user_id: 42, device_id: 102, subscription_id: 11, node_id: 1, wg_peer_id: 'WGREV_PEER_42_C', status: 'revoked', peer_name: 'Phone Revoked', encrypted_profile_material: null, profile_material_version: 0, created_at: iso2(-25), updated_at: iso2(-5), revoked_at: iso2(-4) }
  );
  tables.orders.push(
    { id: 301, user_id: 42, plan_id: 1, order_number: 'ORD-CANCELLED', status: 'cancelled', payment_status: 'unpaid', amount: '75.00', currency: 'CNY', billing_period: 'monthly', created_at: iso2(-120), updated_at: iso2(-120), subscription_id: null, dry_run: 0 },
    { id: 302, user_id: 42, plan_id: 1, order_number: 'ORD-PENDING', status: 'pending_payment', payment_status: 'unpaid', amount: '75.00', currency: 'CNY', billing_period: 'monthly', created_at: iso2(-90), updated_at: iso2(-90), subscription_id: null, dry_run: 0 },
    { id: 303, user_id: 42, plan_id: 1, order_number: 'ORD-APPROVED', status: 'approved', payment_status: 'verified', amount: '75.00', currency: 'CNY', billing_period: 'monthly', created_at: iso2(-60), updated_at: iso2(-55), subscription_id: 99, dry_run: 0 }
  );
  tables.payments.push(
    { id: 401, user_id: 42, order_id: 301, status: 'rejected', amount: '75.00', currency: 'CNY', created_at: iso2(-120) },
    { id: 402, user_id: 42, order_id: 302, status: 'rejected', amount: '75.00', currency: 'CNY', created_at: iso2(-90) },
    { id: 403, user_id: 42, order_id: 303, status: 'verified', amount: '75.00', currency: 'CNY', created_at: iso2(-55) }
  );
  tables.provisioning_jobs.push(
    { id: 501, user_id: 42, job_type: 'create_peer', status: 'failed', wg_peer_id_snapshot: 'WGLIVE_PEER_42_A', device_id: 101, created_at: iso2(-40) },
    { id: 502, user_id: 42, job_type: 'fetch_config', status: 'failed', wg_peer_id_snapshot: 'WGLIVE_PEER_42_A', device_id: 101, created_at: iso2(-35) },
    { id: 503, user_id: 42, job_type: 'disable_peer', status: 'failed', wg_peer_id_snapshot: null, device_id: 101, created_at: iso2(-30) },
    { id: 504, user_id: 42, job_type: 'enable_peer', status: 'failed', wg_peer_id_snapshot: null, device_id: 101, created_at: iso2(-25) },
    { id: 505, user_id: 42, job_type: 'create_peer', status: 'pending', wg_peer_id_snapshot: null, device_id: 102, created_at: iso2(-10) }
  );
  tables.provisioning_job_results.push(
    { id: 601, job_id: 501, result: 'FAILED', created_at: iso2(-39) },
    { id: 602, job_id: 502, result: 'FAILED', created_at: iso2(-34) },
    { id: 603, job_id: 503, result: 'FAILED', created_at: iso2(-29) },
    { id: 604, job_id: 504, result: 'FAILED', created_at: iso2(-24) }
  );
  tables.subscription_access_tokens.push(
    { id: 701, user_id: 42, subscription_id: 11, token: 'tk_a', status: 'active', created_at: iso2(-30), expires_at: iso2(60*24*30) },
    { id: 702, user_id: 42, subscription_id: 11, token: 'tk_r', status: 'revoked', created_at: iso2(-40), expires_at: iso2(-10) }
  );
  tables.referral_codes.push({ id: 801, user_id: 42, code: 'USER42RF', created_at: iso2(-80) });
  tables.referral_attributions.push({ id: 901, referrer_user_id: 1, referred_user_id: 42, code_used: 'SUPERADM1N', created_at: iso2(-100) });
  tables.referral_commissions.push({ id: 1001, referrer_user_id: 1, referred_user_id: 42, qualifying_order_id: 303, status: 'pending', commission_amount: '22.50', order_currency: 'CNY', attribution_id: 901, created_at: iso2(-50) });
  tables.order_status_history.push(
    { id: 1101, order_id: 301, from_status: 'pending_payment', to_status: 'cancelled', created_at: iso2(-115) },
    { id: 1102, order_id: 303, from_status: 'pending_payment', to_status: 'approved', created_at: iso2(-55) }
  );
  tables.receipt_cleanup_queue.push({ id: 1201, order_id: 303, payment_id: 403, created_at: iso2(-54) });
  tables.sessions.push({ id: 1301, user_id: 42, token: 'abc', expires_at: iso2(20), created_at: iso2(-10) });
  tables.subscriptions_tokens.push({ id: 1401, subscription_id: 11, token: 'subtoken42', created_at: iso2(-20) });
}

// ========== PART A ==========
test('A1. groupOrders empty -> []', function() {
  var cleanup = createAdminCleanup({});
  assert.deepEqual(cleanup.duplicateOrderDetector.groupOrders([]), []);
  assert.deepEqual(cleanup.duplicateOrderDetector.groupOrders(null), []);
  assert.deepEqual(cleanup.duplicateOrderDetector.groupOrders('x'), []);
});

test('A2. groupOrders 3 orders 30m apart -> 1 group, oldest preserved', function() {
  var cleanup = createAdminCleanup({});
  var rows = [
    { id: 1, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-60) },
    { id: 2, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-30) },
    { id: 3, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(0) },
  ];
  var groups = cleanup.duplicateOrderDetector.groupOrders(rows);
  assert.equal(groups.length, 1);
  var g = groups[0];
  assert.equal(g.totalCount, 3);
  assert.equal(g.candidatePreserveOrderId, 1);
  assert.equal(g.candidatePreserveReason, 'oldest_created');
  assert.deepEqual(g.orderIds, [1,2,3]);
  assert.deepEqual(g.candidateDeleteOrderIds, [2,3]);
});

test('A3. groupOrders verified_payment row -> candidate, reason=verified_payment', function() {
  var cleanup = createAdminCleanup({});
  var rows = [
    { id: 10, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'approved', payment_status: 'unpaid', created_at: iso(-60) },
    { id: 11, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending', payment_status: 'verified', created_at: iso(-30) },
    { id: 12, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'approved', payment_status: 'verified', created_at: iso(0) },
  ];
  var g = cleanup.duplicateOrderDetector.groupOrders(rows)[0];
  assert.equal(g.candidatePreserveOrderId, 11);
  assert.equal(g.candidatePreserveReason, 'verified_payment');
});

test('A4. groupOrders no verified, one approved -> approved_order preserved', function() {
  var cleanup = createAdminCleanup({});
  var rows = [
    { id: 21, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-60) },
    { id: 22, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'approved', payment_status: 'unpaid', created_at: iso(-30) },
    { id: 23, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'cancelled', payment_status: 'unpaid', created_at: iso(0) },
  ];
  var g = cleanup.duplicateOrderDetector.groupOrders(rows)[0];
  assert.equal(g.candidatePreserveOrderId, 22);
  assert.equal(g.candidatePreserveReason, 'approved_order');
});

test('A5. groupOrders 4 rows two buckets due to >60m gap -> 2 groups', function() {
  var cleanup = createAdminCleanup({});
  var rows = [
    { id: 31, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-180) },
    { id: 32, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-121) },
    { id: 33, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-59) },
    { id: 34, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-20) },
  ];
  var groups = cleanup.duplicateOrderDetector.groupOrders(rows);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].totalCount, 2);
  assert.equal(groups[1].totalCount, 2);
});

test('A6. groupOrders different user_id -> separate groups', function() {
  var cleanup = createAdminCleanup({});
  var rows = [
    { id: 41, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(0) },
    { id: 42, user_id: 2, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(1) },
  ];
  assert.equal(cleanup.duplicateOrderDetector.groupOrders(rows).length, 2);
});

test('A7. groupOrders sorts DESC by totalCount', function() {
  var cleanup = createAdminCleanup({});
  var rows = [
    { id: 51, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(0) },
    { id: 52, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(1) },
    { id: 53, user_id: 2, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(2) },
    { id: 54, user_id: 2, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(3) },
    { id: 55, user_id: 2, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(4) },
    { id: 56, user_id: 2, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(5) },
    { id: 57, user_id: 3, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(6) },
  ];
  var groups = cleanup.duplicateOrderDetector.groupOrders(rows);
  var counts = groups.map(function(g){ return g.totalCount; });
  assert.deepEqual(counts, [4, 2, 1]);
});


// ========== PART B ==========
test('B1. userDeletePreview(42): counts/revocations/commission/deletion order/warnings', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var p = await cleanup.userDeletePreview(42);
  assert.ok(p);
  assert.equal(p.user.id, 42);
  assert.equal(p.user.email, 'stea-phase1-test+john@phase2.stea.local');
  var c = p.counts;
  assert.equal(c.subscriptions, 2);
  assert.equal(c.vpnDevices, 2);
  assert.equal(c.vpnWgPeers, 3);
  assert.equal(c.vpnWgPeersLive, 1);
  assert.equal(c.orders, 3);
  assert.equal(c.ordersPaidOrApproved, 1);
  assert.equal(c.payments, 3);
  assert.equal(c.provisioningJobs, 5);
  assert.equal(c.provisioningJobResults, 4);
  assert.equal(c.subscriptionAccessTokens, 2);
  assert.equal(c.referralCodes, 1);
  assert.equal(c.referralAttributionsAsReferrer, 0);
  assert.equal(c.referralAttributionsAsReferred, 1);
  assert.equal(c.referralCommissionsTotal, 1);
  assert.equal(c.referralCommissionsPaidPending, 1);
  assert.equal(c.receiptCleanupQueue, 1);
  assert.equal(c.orderStatusHistory, 2);
  var sum = 0;
  Object.keys(c).forEach(function(k){ sum += Number(c[k] || 0); });
  assert.ok(sum > 0, 'sum ' + sum);
  assert.equal(p.revocationsNeeded.length, 1);
  assert.equal(p.revocationsNeeded[0].wgPeerId, 'WGLIVE_PEER_42_A');
  var blk = p.blockers.find(function(b){ return b.code === 'COMMISSION_LOCKS_ORDER'; });
  assert.ok(blk);
  assert.equal(blk.details.length, 1);
  var d = blk.details[0];
  assert.equal(d.commissionId, 1001);
  assert.equal(d.qualifyingOrderId, 303);
  assert.equal(d.commissionStatus, 'pending');
  assert.equal(d.orderNumber, 'ORD-APPROVED');
  assert.deepEqual(blk.commissionQualifyingOrderIds, [303]);
  assert.equal(p.databaseDeletionOrder.length, 14);
  assert.deepEqual(p.databaseDeletionOrder.map(function(e){ return e.table; }), [
    'subscription_access_tokens','provisioning_job_results','provisioning_jobs','vpn_wg_peers',
    'vpn_devices','subscriptions','receipt_cleanup_queue','payments','order_status_history',
    'referral_commissions','orders','referral_attributions','referral_codes','users']);
  var liveWarn = p.warnings.find(function(w){ return w.code === 'LIVE_PEERS_REQUIRE_REVOCATION'; });
  assert.ok(liveWarn);
  assert.ok(/revoke/i.test(liveWarn.message));
  assert.equal(liveWarn.count, 1);
});

test('B2. userDeletePreview self -> IS_SELF first', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var p = await cleanup.userDeletePreview(42, { selfAdminUserId: 42 });
  assert.equal(p.blockers[0].code, 'IS_SELF');
});

test('B3. superAdmin preview -> IS_SUPERADMIN blocker', async function() {
  var m = makeMockPool();
  m.tables.users.push({ id: 1, email: 'admin@stea.com', role: 'superAdmin', status: 'active', created_at: iso(-200), updated_at: iso(-1), last_login_at: iso(-10) });
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var p = await cleanup.userDeletePreview(1, { selfAdminUserId: 99 });
  assert.ok(p.blockers.some(function(b){ return b.code === 'IS_SUPERADMIN'; }));
});

test('B4. vpnPeerDeletePreview peer A -> data/canDeleteFromEngine', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var p = await cleanup.vpnPeerDeletePreview(201);
  assert.ok(p);
  assert.equal(p.peer.id, 201);
  assert.equal(p.peer.status, 'active');
  assert.ok(p.counts.provisioningJobs > 0);
  assert.equal(p.revocationsNeeded.length, 1);
  assert.equal(p.canDeleteFromEngine, true);
});

test('B5. orderDeletePreview cancelled order -> freely_deletable', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var p = await cleanup.orderDeletePreview(301);
  assert.equal(p.classification, 'freely_deletable');
  assert.equal(p.order.isTestPattern, true);
  assert.deepEqual(p.blockers, []);
});

test('B6. orderDeletePreview approved order -> commission blocker', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var p = await cleanup.orderDeletePreview(303);
  assert.equal(p.classification, 'needs_commission_void_first');
  assert.equal(p.blockers.length, 1);
  assert.equal(p.blockers[0].code, 'REFERRAL_COMMISSION_NOT_VOIDED');
  assert.deepEqual(p.blockers[0].commissionIds, [1001]);
});

test('B7. orderDeletePreview after void commissions -> subscription_generated', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  m.tables.referral_commissions.forEach(function(rc) { if (rc.qualifying_order_id === 303) rc.status = 'voided'; });
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var p = await cleanup.orderDeletePreview(303);
  assert.equal(p.classification, 'subscription_generated_refuse_normal_delete');
});

test('B8. provisioningJobsPreviewCleanup failed only -> correct stats', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var r = await cleanup.provisioningJobsPreviewCleanup({ statuses: ['failed'] });
  assert.equal(r.totalMatches, 4);
  assert.equal(r.byStatus.failed, 4);
  assert.equal(r.protectedCount, 0);
  assert.equal(r.ids.length, 4);
});

test('B9. provisioningJobsPreviewCleanup pending+fails -> protected pending', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var r = await cleanup.provisioningJobsPreviewCleanup({ statuses: ['pending','failed','completed'] });
  assert.equal(r.totalMatches, 5);
  assert.equal(r.protectedCount, 1);
  assert.equal(r.ids.length, 4);
  assert.ok(r.ids.indexOf(505) === -1);
});

test('B10. provisioningJobsPreviewCleanup ids[all 5] -> protected 1', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var r = await cleanup.provisioningJobsPreviewCleanup({ ids: [501,502,503,504,505] });
  assert.equal(r.totalMatches, 5);
  assert.equal(r.protectedCount, 1);
  assert.equal(r.ids.length, 4);
  assert.ok(r.ids.indexOf(505) === -1);
});

// ========== PART C ==========
test('C1. userHardDelete clean user no commissions -> counts, user gone, audit', async function() {
  var m = makeMockPool();
  var t = m.tables;
  t.users.push({ id: 999, email: 'stea-phase1-test+clean999@phase2.stea.local', role: 'customer', status: 'active', created_at: iso(-200), updated_at: iso(-1), last_login_at: iso(-10) });
  t.plans.push({ id: 10, code: 'clean_plan', amount: '10.00', currency: 'USD', status: 'active' });
  t.subscriptions.push(
    { id: 910, user_id: 999, plan_id: 10, status: 'active', starts_at: iso(-100), expires_at: iso(100), created_at: iso(-100) },
    { id: 911, user_id: 999, plan_id: 10, status: 'cancelled', starts_at: iso(-200), expires_at: iso(-100), created_at: iso(-200) }
  );
  t.vpn_devices.push(
    { id: 920, user_id: 999, subscription_id: 910, device_name: 'D1', platform: 'windows', status: 'active', created_at: iso(-50) },
    { id: 921, user_id: 999, subscription_id: 910, device_name: 'D2', platform: 'linux', status: 'active', created_at: iso(-40) }
  );
  t.vpn_nodes.push({ id: 90, code: 'N1', status: 'active', created_at: iso(-200) });
  t.vpn_wg_peers.push(
    { id: 930, user_id: 999, device_id: 920, subscription_id: 910, node_id: 90, wg_peer_id: 'WG_CLEAN_A_01234567890_FULL', status: 'active', peer_name: 'P1', created_at: iso(-20), encrypted_profile_material: null },
    { id: 931, user_id: 999, device_id: 921, subscription_id: 910, node_id: 90, wg_peer_id: 'WG_CLEAN_B_01234567890_FULL', status: 'revoked', peer_name: 'P2', created_at: iso(-10) }
  );
  t.orders.push(
    { id: 940, user_id: 999, plan_id: 10, order_number: 'OCA', status: 'pending_payment', payment_status: 'unpaid', amount: '10.00', currency: 'USD', billing_period: 'monthly', created_at: iso(-40), subscription_id: null, dry_run: 0 },
    { id: 941, user_id: 999, plan_id: 10, order_number: 'OCB', status: 'cancelled', payment_status: 'unpaid', amount: '10.00', currency: 'USD', billing_period: 'monthly', created_at: iso(-30), subscription_id: null, dry_run: 0 }
  );
  t.payments.push({ id: 950, user_id: 999, order_id: 940, status: 'rejected', amount: '10.00', currency: 'USD', created_at: iso(-35) });
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var r = await cleanup.userHardDelete(999, { actorUserId: 99 });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.deletedCounts.subscriptions, 2);
  assert.equal(r.deletedCounts.vpn_devices, 2);
  assert.equal(r.deletedCounts.vpn_wg_peers, 2);
  assert.equal(r.deletedCounts.orders, 2);
  assert.equal(r.deletedCounts.payments, 1);
  assert.equal(r.deletedCounts.users, 1);
  assert.equal(t.users.find(function(u){ return Number(u.id) === 999; }), undefined);
  var adelete = m.auditRecords.filter(function(a){ return a.event_type === 'ADMIN_USER_PERMANENTLY_DELETED'; });
  assert.equal(adelete.length, 1);
  var meta = adelete[0].metadata || {};
  assert.deepEqual(meta.deletedCounts, r.deletedCounts);
  assert.ok(Array.isArray(meta.revokedPeerIds));
  assert.equal(meta.revokedPeerIds[0], 930);
  var s = JSON.stringify(meta);
  assert.ok(s.indexOf('WG_CLEAN_A_01234567890_FULL') === -1);
});

test('C2. vpnPeerHardDelete live peer -> cachedBytes non-zero; peer gone; audit wg_peer_id prefix only', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var before = m.tables.vpn_wg_peers.find(function(p){ return Number(p.id) === 201; });
  assert.equal(before.status, 'active');
  assert.ok(Buffer.isBuffer(before.encrypted_profile_material));
  assert.ok(before.encrypted_profile_material.length > 0);
  var pre = await cleanup.vpnPeerDeletePreview(201);
  assert.ok(pre.counts.cachedEncryptedProfileMaterialBytes > 0);
  var r = await cleanup.vpnPeerHardDelete(201, { actorUserId: 99 });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(m.tables.vpn_wg_peers.find(function(p){ return Number(p.id) === 201; }), undefined);
  var evts = m.auditRecords.filter(function(a){ return a.event_type === 'ADMIN_VPN_PEER_PERMANENTLY_DELETED'; });
  assert.equal(evts.length, 1);
  var metaPeer = (evts[0].metadata && evts[0].metadata.peer) || null;
  assert.ok(metaPeer);
  var prefix = metaPeer.wg_peer_id_prefix;
  assert.equal(typeof prefix, 'string');
  assert.equal(prefix.length, 12);
  assert.equal(prefix, 'WGLIVE_PEER_');
  assert.notEqual(prefix, 'WGLIVE_PEER_42_A');
});

test('C3. orderHardDelete cancelled order -> ok, freely_deletable, audit', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var r = await cleanup.orderHardDelete(301, { actorUserId: 99 });
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.classification, 'freely_deletable');
  assert.equal(m.tables.orders.find(function(o){ return Number(o.id) === 301; }), undefined);
  var evts = m.auditRecords.filter(function(a){ return a.event_type === 'ADMIN_ORDER_PERMANENTLY_DELETED'; });
  assert.equal(evts.length, 1);
  var meta = evts[0].metadata || {};
  assert.equal(meta.orderId, 301);
  assert.equal(meta.classification, 'freely_deletable');
  assert.equal(meta.userId, 42);
});

test('C4. orderHardDelete approved before void commissions -> false, REFERRAL blocker', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var r = await cleanup.orderHardDelete(303, { actorUserId: 99, forceGuarded: true });
  assert.equal(r.ok, false);
  assert.ok(r.blockers && r.blockers.some(function(b){ return b.code === 'REFERRAL_COMMISSION_NOT_VOIDED'; }));
});

test('C5. orderHardDelete approved after void, with subscription_id -> refuse, forceGuarded irrelevant', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  m.tables.referral_commissions.forEach(function(rc) { if (rc.qualifying_order_id === 303) rc.status = 'voided'; });
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var r = await cleanup.orderHardDelete(303, { actorUserId: 99, forceGuarded: true });
  assert.equal(r.ok, false);
  assert.ok(Array.isArray(r.blockers));
});

test('C6. provisioningJobsCleanupByIds([all 5]) scope=failed -> 4 deleted, protected 1, audit', async function() {
  var m = makeMockPool();
  seedUser42(m.tables);
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var r = await cleanup.provisioningJobsCleanupByIds({ ids: [501,502,503,504,505], actorUserId: 99, scope: 'failed' });
  assert.ok(r.ok);
  assert.equal(r.deletedJobCount, 4);
  assert.equal(r.protectedSkipped, 1);
  assert.ok(m.tables.provisioning_jobs.find(function(j){ return Number(j.id) === 505; }));
  [501,502,503,504].forEach(function(id) {
    assert.equal(m.tables.provisioning_jobs.find(function(j){ return Number(j.id) === id; }), undefined);
  });
  var evts = m.auditRecords.filter(function(a){ return a.event_type === 'ADMIN_PROVISIONING_JOB_DELETED'; });
  assert.equal(evts.length, 1);
  var meta = evts[0].metadata || {};
  assert.equal(meta.scope, 'failed');
  assert.equal(meta.deletedJobCount, 4);
  assert.equal(meta.protectedSkipped, 1);
});

// ========== PART D ==========
test('D1. listPotentialTestUsers returns 4 phase-pattern rows with correct shape', async function() {
  var m = makeMockPool();
  m.tables.users.push(
    { id: 101, email: 'accept-real-1@stea.africa', role: 'customer', status: 'active', created_at: iso(-10) },
    { id: 102, email: 'accept-dry-2@stea.africa', role: 'customer', status: 'active', created_at: iso(-20) },
    { id: 103, email: 'bob@phase2.stea.local', role: 'customer', status: 'active', created_at: iso(-30) },
    { id: 104, email: 'stea-phase1-test+alice@mail.stea.local', role: 'customer', status: 'active', created_at: iso(-40) },
    { id: 105, email: 'real@stea.com', role: 'customer', status: 'active', created_at: iso(-5) }
  );
  m.tables.subscriptions.push(
    { id: 1000, user_id: 103, status: 'active', created_at: iso(-30) },
    { id: 1001, user_id: 103, status: 'cancelled', created_at: iso(-40) }
  );
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var rows = await cleanup.cleanupCandidates.listPotentialTestUsers();
  assert.equal(rows.length, 4);
  assert.ok(!rows.some(function(r){ return r.email === 'real@stea.com'; }));
  var bob = rows.find(function(r){ return r.email === 'bob@phase2.stea.local'; });
  assert.ok(bob);
  assert.equal(bob.id, 103);
  assert.equal(bob.subscriptions_active_count, 1);
  assert.ok('created_at' in bob);
});

test('D2. listRejectedTestOrders filters status+payment AND pattern OR userIds', async function() {
  var m = makeMockPool();
  m.tables.users.push(
    { id: 10, email: 'alice@phase2.stea.local', role: 'customer', status: 'active', created_at: iso(-200) },
    { id: 11, email: 'real-business@stea.com', role: 'customer', status: 'active', created_at: iso(-200) }
  );
  m.tables.plans.push({ id: 1, code: 'p_month', status: 'active', amount: '75.00', currency: 'CNY' });
  m.tables.orders.push(
    { id: 201, user_id: 10, plan_id: 1, order_number: 'A', status: 'pending_payment', payment_status: 'unpaid', amount: '75.00', currency: 'CNY', billing_period: 'monthly', created_at: iso(-10), subscription_id: null, dry_run: 0 },
    { id: 202, user_id: 10, plan_id: 1, order_number: 'B', status: 'cancelled', payment_status: 'unpaid', amount: '75.00', currency: 'CNY', billing_period: 'monthly', created_at: iso(-9), subscription_id: null, dry_run: 0 },
    { id: 203, user_id: 10, plan_id: 1, order_number: 'C', status: 'approved', payment_status: 'verified', amount: '75.00', currency: 'CNY', billing_period: 'monthly', created_at: iso(-8), subscription_id: null, dry_run: 0 },
    { id: 204, user_id: 11, plan_id: 1, order_number: 'D', status: 'rejected', payment_status: 'rejected', amount: '75.00', currency: 'CNY', billing_period: 'monthly', created_at: iso(-7), subscription_id: null, dry_run: 0 },
    { id: 205, user_id: 11, plan_id: 1, order_number: 'E', status: 'expired', payment_status: 'unpaid', amount: '75.00', currency: 'CNY', billing_period: 'monthly', created_at: iso(-6), subscription_id: null, dry_run: 0 }
  );
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var rowsA = await cleanup.cleanupCandidates.listRejectedTestOrders();
  assert.equal(rowsA.length, 2);
  assert.ok(rowsA.every(function(r){ return r.isTestPattern; }));
  rowsA.forEach(function(r){
    assert.ok(['pending_payment','cancelled'].indexOf(r.status) >= 0, r.status);
    assert.equal(r.paymentStatus, 'unpaid');
  });
  var rowsB = await cleanup.cleanupCandidates.listRejectedTestOrders({ userIds: [11] });
  assert.equal(rowsB.length, 2);
  assert.ok(rowsB.every(function(r){ return r.userId === 11; }));
  var statuses = rowsB.map(function(r){ return r.status; }).sort();
  assert.deepEqual(statuses, ['expired','rejected']);
});

test('D3. duplicateOrderDetector.findGroups returns DESC by totalCount', async function() {
  var m = makeMockPool();
  m.tables.users.push({ id: 1, email: 't@t.com', role: 'customer', status: 'active', created_at: iso(-200) });
  m.tables.plans.push({ id: 1, code: 'p', amount: '75.00', currency: 'CNY', status: 'active' });
  m.tables.orders.push(
    { id: 1, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-180), order_number: 'a' },
    { id: 2, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-150), order_number: 'b' },
    { id: 3, user_id: 1, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-120), order_number: 'c' },
    { id: 4, user_id: 2, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-60), order_number: 'd' },
    { id: 5, user_id: 2, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-55), order_number: 'e' },
    { id: 6, user_id: 3, plan_id: 1, billing_period: 'monthly', amount: '75.00', currency: 'CNY', status: 'pending_payment', payment_status: 'unpaid', created_at: iso(-30), order_number: 'f' }
  );
  var cleanup = createAdminCleanup({ pool: m.pool, repos: m.repos });
  var groups = await cleanup.duplicateOrderDetector.findGroups();
  assert.ok(Array.isArray(groups));
  var counts = groups.map(function(g){ return g.totalCount; });
  assert.ok(counts.length >= 3);
  for (var i = 1; i < counts.length; i++) assert.ok(counts[i] <= counts[i-1], JSON.stringify(counts));
  assert.equal(counts[0], 3);
  assert.equal(counts[1], 2);
});
