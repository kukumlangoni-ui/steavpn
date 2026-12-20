'use strict';
// Quick probe of Cloud Run v1 execution status for stea-master-migrate-x6vmv
const { api, PROJECT, REGION } = require('./gcp.js');
async function execName() {
  // Resolve project number via knative pattern. Simpler: use run.googleapis.com Execution via run v2 perhaps?
  // Easier — use step07-recover.js own approach: get project number then knative.
  const crm = await api('GET', 'cloudresourcemanager', `/v1/projects/${PROJECT}`);
  if (crm.statusCode !== 200) throw new Error('crm ' + crm.statusCode);
  const ns = String(crm.body.projectNumber);
  const exec = process.argv[2] || 'stea-master-migrate-x6vmv';
  const path = `/apis/run.googleapis.com/v1/namespaces/${ns}/executions/${exec}`;
  const r = await api('GET', `${REGION}-run`, path);
  console.log('Execution', exec, 'HTTP', r.statusCode);
  const c = r.body?.status?.conditions || [];
  console.log('  status.conditions:');
  c.forEach(cond => console.log('   -', cond.type, cond.status, cond.reason || '', (cond.message || '').slice(0,160)));
  console.log('  startTime=', r.body?.status?.startTime);
  console.log('  completionTime=', r.body?.status?.completionTime);
  console.log('  resourceVersion=', r.body?.metadata?.resourceVersion);
  // Also print running status reason if any
  console.log('  status.runningStatuses=', JSON.stringify(r.body?.status?.runningStatuses || {}).slice(0,300));
}
execName().catch(e => { console.error(e.message); process.exit(1); });
