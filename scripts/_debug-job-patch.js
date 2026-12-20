#!/usr/bin/env node
'use strict';
// Test: try patch Cloud Run job with a no-op to inspect response shape
const { api, PROJECT, REGION } = require('./gcp.js');
const JOB = process.env.MIGRATE_JOB || 'stea-master-migrate';
const IMAGE = process.env.IMAGE || 'us-central1-docker.pkg.dev/steavpn/containers/stea-master-api:rev_1786917475551';

(async () => {
  const list = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs`);
  const existing = (list.body?.jobs || []).find(j => (j.name || '').endsWith('/jobs/' + JOB));
  if (!existing) { console.error('no job'); process.exit(2); }
  const jobSpec = {
    labels: existing.labels || { app: 'stea', role: 'migrate' },
    template: {
      taskCount: 1,
      template: {
        ...existing.template.template,
        containers: existing.template.template.containers.map(c => ({ ...c, image: IMAGE })),
      },
    },
  };
  const r = await api('PATCH', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs/${JOB}`, jobSpec);
  console.log('statusCode:', r.statusCode);
  console.log('keys:', Object.keys(r.body || {}));
  console.log('name:', r.body?.name);
  console.log('response slice 0..600:', JSON.stringify(r.body).slice(0, 600));
})().catch(e => { console.error(e); process.exit(1); });
