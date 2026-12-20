#!/usr/bin/env node
'use strict';
const { api, PROJECT, REGION } = require('./gcp.js');
const SERVICE = process.env.SERVICE || 'stea-master-api';
(async () => {
  const r = await api('GET', 'run', `v2/projects/${PROJECT}/locations/${REGION}/services/${SERVICE}`);
  if (r.statusCode !== 200) return console.error('HTTP', r.statusCode, r.body);
  console.log(JSON.stringify(r.body, null, 2));
})().catch(e => { console.error(e); process.exit(1); });
