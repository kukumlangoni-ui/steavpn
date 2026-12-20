#!/usr/bin/env node
'use strict';
const { api, PROJECT, REGION } = require('./gcp.js');
const SERVICE = process.env.SERVICE || 'stea-master-api';
const IMAGE = process.env.IMAGE;
if (!IMAGE) {
  console.error('IMAGE env var required');
  process.exit(1);
}
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function main() {
  console.log('=== Fetch current service ===');
  const getR = await api('GET', 'run', 'v2/projects/' + PROJECT + '/locations/' + REGION + '/services/' + SERVICE);
  if (getR.statusCode !== 200) throw new Error('GET service HTTP ' + getR.statusCode + ' ' + JSON.stringify(getR.body).slice(0, 400));
  const existing = getR.body;
  console.log('  URL:', existing.uri);

  console.log('\n=== Build PATCH body (strip pinned revision name) ===');
  const existingTemplate = { ...(existing.template || {}) };
  if (existingTemplate.revision) {
    console.log('  stripping pinned revision name:', existingTemplate.revision);
    delete existingTemplate.revision;
  }
  const containers = (existingTemplate.containers || []).map(c => ({ ...c, image: IMAGE }));
  const body = {
    template: { ...existingTemplate, containers },
    traffic: [{ type: 'TRAFFIC_TARGET_ALLOCATION_TYPE_LATEST', percent: 100 }],
  };
  console.log('  new image:', IMAGE);

  console.log('\n=== PATCH service ===');
  const patchR = await api('PATCH', 'run', 'v2/projects/' + PROJECT + '/locations/' + REGION + '/services/' + SERVICE, body);
  if (patchR.statusCode >= 400) throw new Error('service patch HTTP ' + patchR.statusCode + ' ' + JSON.stringify(patchR.body).slice(0, 600));
  const opName = patchR.body && patchR.body.name;
  if (!opName) throw new Error('no operation name returned');
  console.log('  operation:', opName);

  console.log('\n=== Wait for operation ===');
  const t0 = Date.now();
  while (Date.now() - t0 < 5 * 60 * 1000) {
    const poll = await api('GET', 'run', 'v2/' + opName, null);
    if (poll.body && poll.body.done === true) {
      if (poll.body.error) throw new Error('operation error: ' + JSON.stringify(poll.body.error).slice(0, 600));
      console.log('  operation DONE');
      break;
    }
    process.stdout.write('.');
    await sleep(3000);
  }

  console.log('\n=== Verify traffic migration ===');
  const refreshed = await api('GET', 'run', 'v2/projects/' + PROJECT + '/locations/' + REGION + '/services/' + SERVICE);
  if (refreshed.statusCode === 200 && refreshed.body && refreshed.body.status && refreshed.body.status.trafficStatuses) {
    for (const t of refreshed.body.status.trafficStatuses) {
      console.log('  -', t.revision.split('/').pop(), ':', t.percent + '%');
    }
  }

  console.log('\n=== Verify /api/health ===');
  const url = ((refreshed.body && refreshed.body.uri) || existing.uri || '').replace(/\/$/, '');
  for (let i = 0; i < 20; i++) {
    try {
      const r = await new Promise((resolve, reject) => {
        const req = require('https').get(url + '/api/health', { headers: { accept: 'application/json' }, timeout: 10000 }, (res) => {
          let d = ''; res.on('data', c => d += c); res.on('end', () => resolve({ statusCode: res.statusCode, body: d }));
        });
        req.on('error', reject); req.end();
      });
      console.log('  attempt', i + 1, 'HTTP', r.statusCode, '|', r.body.slice(0, 200));
      if (r.statusCode === 200 && /connected/.test(r.body)) {
        console.log('  HEALTH OK');
        return;
      }
    } catch (e) { console.log('  attempt', i + 1, 'net error', e.message); }
    await sleep(3500);
  }
  throw new Error('health verify failed');
}

main().catch(e => { console.error('\n[deploy-phase6-patch] FAILED:', e.message); process.exit(1); });
