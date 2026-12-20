#!/usr/bin/env node
'use strict';
// Dump Cloud Run job list shape to confirm correct nested template structure for v2 API.
const { api, PROJECT, REGION } = require('./gcp.js');
(async () => {
  const list = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/jobs`);
  console.log('jobs count:', list.body?.jobs?.length || 0);
  for (const j of list.body?.jobs || []) {
    console.log('--- job name:', j.name);
    console.log(JSON.stringify(j, null, 2).slice(0, 3500));
  }
})().catch(e => { console.error(e); process.exit(1); });
