'use strict';
/**
 * Apply Phase 3 commercial seed data via the LIVE Master API.
 * Uses the bootstrap secret from Secret Manager to authenticate as superAdmin,
 * then calls existing PATCH endpoints to fix plan data + business settings.
 *
 * For payment_methods (which need INSERT, not PATCH), this script will report
 * the gap so the owner can run the seed endpoint after a rebuild.
 *
 * No secrets are printed. No DB credentials are used.
 */
const https = require('node:https');
const { URL } = require('node:url');
const { api } = require('./gcp.js');

const PROJECT = process.env.STEA_PROJECT || 'steavpn';
const BASE = process.env.STEA_BASE || 'https://steavpn.web.app';
const TARGET_EMAIL = 'stea.africa@gmail.com';

function httpRequest(method, path, opts = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(BASE + path);
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json',
      ...(opts.headers || {}),
    };
    if (opts.cookie) headers.cookie = opts.cookie;
    const payload = opts.body ? JSON.stringify(opts.body) : null;
    if (payload) headers['content-length'] = Buffer.byteLength(payload);
    const req = https.request({
      method,
      host: url.hostname,
      port: 443,
      path: url.pathname + url.search,
      headers,
      timeout: 30000,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode,
        body: Buffer.concat(chunks).toString('utf8'),
        setCookies: Array.isArray(res.headers['set-cookie']) ? res.headers['set-cookie'] : [],
      }));
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('timeout')));
    if (payload) req.write(payload);
    req.end();
  });
}

function extractCookie(setCookies) {
  const hit = (setCookies.find(c => /^__session=/i.test(c)) || setCookies[0] || '');
  return hit.split(';')[0];
}

(async () => {
  console.log('STEA VPN — Apply Phase 3 seed via LIVE API');
  console.log('Project:', PROJECT);
  console.log('Base:', BASE);
  console.log('');

  // 1. Fetch bootstrap secret
  console.log('[1/5] Fetching bootstrap secret from Secret Manager...');
  let password;
  try {
    const sec = await api('GET', 'secretmanager', `/v1/projects/${PROJECT}/secrets/steavpn-admin-bootstrap-password/versions/latest:access`, null);
    if (sec.statusCode !== 200) throw new Error('HTTP ' + sec.statusCode);
    password = Buffer.from(sec.body.payload.data, 'base64').toString('utf8');
    console.log('      OK (secret not printed)');
  } catch (e) {
    console.error('FAILED to fetch secret:', e.message);
    process.exit(1);
  }

  // 2. Login as superAdmin
  console.log('[2/5] Logging in as superAdmin...');
  const login = await httpRequest('POST', '/api/auth/admin/login', { body: { email: TARGET_EMAIL, password } });
  if (login.status !== 200) {
    console.error('LOGIN FAIL HTTP', login.status, login.body);
    process.exit(2);
  }
  const cookie = extractCookie(login.setCookies);
  console.log('      OK — session cookie obtained');

  // 3. Fetch current plans
  console.log('[3/5] Fetching current plans...');
  const plansRes = await httpRequest('GET', '/api/admin/plans', { cookie });
  if (plansRes.status !== 200) {
    console.error('GET /api/admin/plans FAIL HTTP', plansRes.status, plansRes.body);
    process.exit(3);
  }
  const plans = JSON.parse(plansRes.body);
  console.log('      ', plans.length, 'plans found');

  // 4. PATCH each plan with target commercial values
  console.log('[4/5] PATCHing plans with commercial values...');
  const targets = {
    trial:    { maxDevices: 1, featured: false, badgeText: null,           shortDescription: 'Try STEA VPN free for 3 hours.' },
    starter:  { maxDevices: 2, featured: false, badgeText: null,           shortDescription: 'Perfect for everyday browsing and light streaming.' },
    '200gb':  { maxDevices: 2, featured: false, badgeText: null,           shortDescription: 'Perfect for everyday browsing and light streaming.' },
    pro:      { maxDevices: 5, featured: true,  badgeText: 'Most Popular', shortDescription: 'Best value for most users with streaming and AI access.' },
    '500gb':  { maxDevices: 5, featured: true,  badgeText: 'Most Popular', shortDescription: 'Best value for most users with streaming and AI access.' },
    ultimate: { maxDevices: 8, featured: false, badgeText: null,           shortDescription: 'Maximum capacity for power users and heavy streaming.' },
    '1000gb': { maxDevices: 8, featured: false, badgeText: null,           shortDescription: 'Maximum capacity for power users and heavy streaming.' },
  };

  let patched = 0, skipped = 0, failed = 0;
  for (const plan of plans) {
    const target = targets[plan.code];
    if (!target) {
      console.log('      SKIP', plan.code, '(no target)');
      skipped++;
      continue;
    }
    const patchRes = await httpRequest('PATCH', `/api/admin/plans/${plan.id}`, {
      cookie,
      body: target,
    });
    if (patchRes.status === 200) {
      console.log('      OK', plan.code, '(id=' + plan.id + ')');
      patched++;
    } else {
      console.log('      FAIL', plan.code, 'HTTP', patchRes.status, patchRes.body.slice(0, 200));
      failed++;
    }
  }
  console.log('      Summary: patched=' + patched + ' skipped=' + skipped + ' failed=' + failed);

  // 5. Ensure business_settings has all required keys
  console.log('[5/5] Checking business_settings...');
  const bsRes = await httpRequest('GET', '/api/business-settings');
  let currentBs = {};
  if (bsRes.status === 200) {
    try { currentBs = JSON.parse(bsRes.body); } catch (_) {}
  }
  const required = {
    default_currency: 'CNY',
    payment_instructions: 'Please pay the exact amount and include your order number in the payment note.',
    payment_support_text: 'If you have trouble paying, contact support via WhatsApp or email.',
    order_expiry_hours: '24',
    trial_enabled: '1',
    trial_duration_hours: '3',
    checkout_notice: '',
  };
  let bsPatched = 0, bsSkipped = 0;
  for (const [k, v] of Object.entries(required)) {
    const cur = currentBs[k];
    if (cur == null || cur === '') {
      // Need to set it — use PATCH /api/admin/business-settings with just this key
      const r = await httpRequest('PATCH', '/api/admin/business-settings', { cookie, body: { [k]: v } });
      if (r.status === 200) { console.log('      OK', k, '=', v); bsPatched++; }
      else { console.log('      FAIL', k, 'HTTP', r.status, r.body.slice(0, 200)); }
    } else {
      console.log('      EXISTS', k, '=', cur);
      bsSkipped++;
    }
  }
  console.log('      Summary: patched=' + bsPatched + ' skipped=' + bsSkipped);

  // 6. Check payment_methods (can only report, not fix via API)
  console.log('');
  console.log('=== payment_methods status ===');
  const pmRes = await httpRequest('GET', '/api/payment-methods');
  let pm = [];
  if (pmRes.status === 200) {
    try { pm = JSON.parse(pmRes.body); } catch (_) {}
  }
  console.log('Public /api/payment-methods count:', pm.length);
  if (pm.length === 0) {
    console.log('WARNING: payment_methods table is empty.');
    console.log('         The existing PATCH endpoint cannot INSERT new rows.');
    console.log('         The seed endpoint POST /api/admin/ops/apply-0006-seed');
    console.log('         (in app.js source but not yet deployed) would fix this.');
    console.log('         Alternative: deploy rev_1786964367435+ with the seed endpoint,');
    console.log('         or run scripts/phase3-db-fix-and-report.js as a Cloud Run Job.');
  } else {
    for (const m of pm) console.log('  -', m.code, m.display_name, m.enabled ? 'ENABLED' : 'disabled');
  }

  // 7. Final verification
  console.log('');
  console.log('=== FINAL VERIFICATION ===');
  const finalPlansRes = await httpRequest('GET', '/api/plans');
  if (finalPlansRes.status === 200) {
    const finalPlans = JSON.parse(finalPlansRes.body);
    for (const p of finalPlans) {
      console.log(`  ${p.code.padEnd(10)} devices=${p.max_devices} featured=${p.featured} badge=${p.badge_text || '-'} short_desc=${p.short_description ? 'YES' : 'NO'}`);
    }
  }
  console.log('');
  console.log('DONE.');
})();
