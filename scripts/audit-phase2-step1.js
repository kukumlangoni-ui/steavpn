#!/usr/bin/env node
'use strict';
/**
 * STEA VPN Phase 2 — Step 1 LIVE audit (read-only, no mutations).
 *
 * Audits:
 *   CONTROL PROJECT steavpn:
 *     Cloud Run service stea-master-api
 *     Cloud SQL steavpn-prod
 *   VPN PROJECT steavpn-505519:
 *     VM stea-vpn-test-01 in us-central1-a
 *     Static IP 34.122.235.239
 *     Firewall: UDP 51820 public, TCP 51821 NOT public
 *     (wg-easy container health + existing STEA-Test-01 peer can only be verified via SSH/on-VM; we flag required.)
 */
const https = require('node:https');
const { api, REGION, ZONE } = require('./gcp.js');

const CONTROL = 'steavpn';
const VPN_PROJECT = 'steavpn-505519';
const EXPECTED_IP = '34.122.235.239';
const VM_NAME = 'stea-vpn-test-01';
const CLOUDSQL = 'steavpn-prod';
const SERVICE = 'stea-master-api';

const results = {};

function httpGetJson(url, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ ok: false, error: 'timeout' }), timeoutMs);
    const req = https.get(url, { timeout: timeoutMs }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        clearTimeout(t);
        resolve({ ok: true, status: res.statusCode, len: data.length });
      });
    });
    req.on('error', (e) => {
      clearTimeout(t);
      resolve({ ok: false, error: String(e && e.code || e.message || e) });
    });
  });
}

async function projectExists(p) {
  try {
    const r = await api('GET', 'cloudresourcemanager', `/v3/projects/${p}`);
    if (r.statusCode === 200) return { ok: true, info: r.body?.projectId || r.body?.name || p };
    return { ok: false, info: `HTTP ${r.statusCode}` };
  } catch (e) {
    return { ok: false, info: String(e.message || e).slice(0, 200) };
  }
}

async function cloudRunExists(p) {
  try {
    const r = await api('GET', 'run', `v2/projects/${p}/locations/${REGION}/services/${SERVICE}`);
    if (r.statusCode === 200) return { ok: true, uri: r.body?.uri, ingress: r.body?.ingress };
    return { ok: false, info: `HTTP ${r.statusCode}` };
  } catch (e) {
    return { ok: false, info: String(e.message || e).slice(0, 200) };
  }
}

async function cloudSqlExists(p) {
  try {
    const r = await api('GET', 'sqladmin', `v1/projects/${p}/instances/${CLOUDSQL}`);
    if (r.statusCode === 200) return { ok: true, state: r.body?.state, region: r.body?.region, tier: r.body?.settings?.tier };
    return { ok: false, info: `HTTP ${r.statusCode}` };
  } catch (e) {
    return { ok: false, info: String(e.message || e).slice(0, 200) };
  }
}

async function _vmExists(p, zone) {
  try {
    const r = await api('GET', 'compute', `compute/v1/projects/${p}/zones/${zone}/instances/${VM_NAME}`);
    if (r.statusCode === 200) {
      const ni = r.body?.networkInterfaces || [];
      const accessConfigs = ni[0]?.accessConfigs || [];
      const publicIp = accessConfigs[0]?.natIP;
      return { ok: true, status: r.body?.status, ip: publicIp, zone: r.body?.zone };
    }
    return { ok: false, info: `HTTP ${r.statusCode}` };
  } catch (e) {
    return { ok: false, info: String(e.message || e).slice(0, 200) };
  }
}

async function _listFirewalls(p) {
  try {
    const r = await api('GET', 'compute', `compute/v1/projects/${p}/global/firewalls`);
    if (r.statusCode !== 200) return { ok: false, info: `HTTP ${r.statusCode}` };
    return { ok: true, items: r.body?.items || [] };
  } catch (e) {
    return { ok: false, info: String(e.message || e).slice(0, 200) };
  }
}

function firewallSummary(items, port) {
  const hits = [];
  for (const fw of items) {
    const rules = fw.allowed || [];
    for (const r of rules) {
      const proto = r.IPProtocol || 'tcp';
      const ports = r.ports || [];
      if (ports.includes(String(port))) hits.push({
        name: fw.name,
        proto,
        direction: fw.direction,
        ranges: fw.sourceRanges || [],
      });
    }
  }
  return hits;
}

(async () => {
  console.log('=== STEA VPN PHASE 2 — STEP 1 LIVE AUDIT (read-only) ===');
  console.log('Control project:', CONTROL, ' VPN project:', VPN_PROJECT);

  // Control project basics
  console.log('\n--- Control project (steavpn) ---');
  results.controlProject = await projectExists(CONTROL);
  console.log('control project:', results.controlProject.ok ? 'PASS' : 'FAIL', results.controlProject);
  results.cloudRun = await cloudRunExists(CONTROL);
  console.log('cloud run stea-master-api:', results.cloudRun.ok ? 'PASS' : 'FAIL', results.cloudRun);
  results.cloudSql = await cloudSqlExists(CONTROL);
  console.log('cloud sql steavpn-prod:', results.cloudSql.ok ? 'PASS' : 'FAIL', results.cloudSql);

  // VPN project basics
  console.log('\n--- VPN project (steavpn-505519) ---');
  process.env.STEA_GCP_PROJECT = VPN_PROJECT;
  // Reload PROJECT after env set isn't possible without re-require; we pass explicit via function calls instead.
  // The api() helper reads from module-level PROJECT variable; re-require to get new project:
  delete require.cache[require.resolve('./gcp.js')];
  const g = require('./gcp.js');
  async function api2(method, service, pth, body) { return g.api(method, service, pth, body); }

  results.vpnProject = await (async () => {
    try {
      const r = await api2('GET', 'cloudresourcemanager', `/v3/projects/${VPN_PROJECT}`);
      if (r.statusCode === 200) return { ok: true, info: r.body?.projectId || r.body?.name };
      return { ok: false, info: `HTTP ${r.statusCode}` };
    } catch (e) { return { ok: false, info: String(e.message || e).slice(0,200) }; }
  })();
  console.log('vpn project:', results.vpnProject.ok ? 'PASS' : 'FAIL', results.vpnProject);

  results.vm = await (async () => {
    try {
      const r = await api2('GET', 'compute', `compute/v1/projects/${VPN_PROJECT}/zones/${ZONE}/instances/${VM_NAME}`);
      if (r.statusCode === 200) {
        const ni = r.body?.networkInterfaces || [];
        const accessConfigs = ni[0]?.accessConfigs || [];
        const publicIp = accessConfigs[0]?.natIP;
        return { ok: true, status: r.body?.status, publicIp };
      }
      return { ok: false, info: `HTTP ${r.statusCode}` };
    } catch (e) { return { ok: false, info: String(e.message || e).slice(0,200) }; }
  })();
  console.log(`vm ${VM_NAME}:`, results.vm.ok ? 'PASS' : 'FAIL', results.vm);
  console.log('  static IP matches', EXPECTED_IP, '?', (results.vm.ok && results.vm.publicIp === EXPECTED_IP) ? 'PASS' : 'FAIL');

  results.fw = await (async () => {
    try {
      const r = await api2('GET', 'compute', `compute/v1/projects/${VPN_PROJECT}/global/firewalls`);
      if (r.statusCode !== 200) return { ok: false, info: `HTTP ${r.statusCode}` };
      return { ok: true, items: r.body?.items || [] };
    } catch (e) { return { ok: false, info: String(e.message || e).slice(0,200) }; }
  })();
  const udp51820 = results.fw.ok ? firewallSummary(results.fw.items, 51820) : [];
  const tcp51821 = results.fw.ok ? firewallSummary(results.fw.items, 51821) : [];
  const udpOpen = udp51820.filter(x => x.direction === 'INGRESS' && (x.ranges || []).some(r => r === '0.0.0.0/0' || r.includes('0.0.0.0')));
  const tcp51821OpenPublic = tcp51821.filter(x => x.direction === 'INGRESS' && (x.ranges || []).some(r => r === '0.0.0.0/0' || r.includes('0.0.0.0')));
  console.log('firewall UDP 51820 PUBLIC:', udpOpen.length ? 'PASS ' + udpOpen.map(x => x.name).join(',') : 'ISSUE');
  console.log('firewall TCP 51821 PUBLIC:', tcp51821OpenPublic.length ? 'ISSUE ' + tcp51821OpenPublic.map(x => x.name).join(',') : 'PASS (not 0.0.0.0 open)');

  // Reachability tests: expect WireGuard UDP to be open (best-effort we can't truly test UDP; we can test a TCP probe: WireGuard is UDP so skip).
  // For wg-easy admin: confirm TCP 51821 externally refused/filterd (not open):
  console.log('\n--- External probes (best-effort) ---');
  // Try https://IP:51821 — we expect ECONNREFUSED/timeout (not open)
  const probeAdmin = await httpGetJson(`https://${EXPECTED_IP}:51821/`, 6000);
  console.log('probe TCP 51821 (wg-easy admin, expected CLOSED):', probeAdmin.ok ? 'ISSUE — got HTTP response' : (probeAdmin.error === 'timeout' || /ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ENOTFOUND/i.test(probeAdmin.error||'') ? 'PASS (filtered/refused)' : probeAdmin.error));

  // Notes on unverifiable (need SSH):
  console.log('\n--- Requires SSH to VM to verify (wired later in Step 5/6) ---');
  console.log('- wg-easy container healthy?          → SSH: sudo docker ps | grep wg-easy');
  console.log('- STEA-Test-01 peer still exists?     → SSH: sudo docker exec wg-easy wg show OR wg-easy HTTP API on 127.0.0.1:51821');
  console.log('- wg-easy credential retrieve locally → SSH: cat docker-compose/.env or container env');
  console.log('- sudo vs sudo.ws behavior            → SSH: sudo.ws whoami; sudo whoami');

  const allPass =
    results.controlProject.ok &&
    results.cloudRun.ok &&
    results.cloudSql.ok &&
    results.vpnProject.ok &&
    results.vm.ok &&
    results.vm.publicIp === EXPECTED_IP &&
    udpOpen.length > 0 &&
    tcp51821OpenPublic.length === 0;

  console.log('\n=== AUDIT SUMMARY ===');
  console.log('Overall infra audit (excludes SSH-internal):', allPass ? 'PASS' : 'NEEDS ATTENTION');
  process.exit(allPass ? 0 : 1);
})().catch(err => {
  console.error('AUDIT FATAL:', err);
  process.exit(2);
});
