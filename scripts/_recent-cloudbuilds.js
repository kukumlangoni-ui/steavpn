#!/usr/bin/env node
'use strict';
/**
 * List 10 most recent Cloud Builds in project steavpn; find SUCCESS builds whose images are stea-master-api.
 * Use: choose most recent reusable image for sweeper redeploy (skip rebuild if completed already).
 */
const { api, PROJECT } = require('./gcp.js');
(async () => {
  const r = await api('GET', 'cloudbuild', `/v1/projects/${PROJECT}/builds?pageSize=10&orderBy=create_time+dsc`, null);
  if (r.statusCode !== 200) throw new Error('list builds HTTP ' + r.statusCode);
  console.log('Cloud Builds (most recent 10):');
  const builds = r.body?.builds || [];
  for (const b of builds) {
    const created = b.createTime;
    const status = b.status;
    const images = b.images || [];
    const steps = b.steps || [];
    console.log(`  status=${status}  created=${created}  images=${images.join(', ') || '(none)'}  steps=${steps.length}`);
    if (status === 'SUCCESS' && images.length) {
      const master = images.find(i => /stea-master-api:/.test(i));
      if (master) { console.log('    >>> CANDIDATE SWEEPER MASTER IMAGE:', master); }
    }
  }
})().catch(e => { console.error(e && e.message || e); process.exit(1); });
