'use strict';
const { api, PROJECT } = require('./gcp.js');

async function main() {
  const PAGE = 15;
  console.log('Recent Cloud Build builds (project=%s, pageSize=%d):', PROJECT, PAGE);
  const r = await api('GET', 'cloudbuild', `/v1/projects/${PROJECT}/builds?pageSize=${PAGE}`, null);
  if (r.statusCode >= 400) {
    console.error('LIST HTTP', r.statusCode, JSON.stringify(r.body).slice(0, 500));
    process.exit(2);
  }
  const builds = r.body?.builds || [];
  console.log('Found %d builds\n', builds.length);
  builds.forEach((b, i) => {
    const id = (b.id || '').slice(0, 12);
    const status = b.status || '?';
    const start = b.startTime ? new Date(b.startTime).toISOString().replace('T',' ').slice(0,19) : '?';
    const fin = b.finishTime ? new Date(b.finishTime).toISOString().replace('T',' ').slice(0,19) : '-';
    const durMs = (b.startTime && b.finishTime)
      ? Math.round((new Date(b.finishTime) - new Date(b.startTime))/1000) + 's'
      : '-';
    const src = b.source?.storageSource?.object ||
                (b.source?.repoSource ? `repo:${b.source.repoSource.repoName}` : '?');
    const imgs = b.results?.images?.map(im => im.name + (im.digest ? '@' + im.digest.slice(0,18) + '…' : '')).join(' | ') || '-';
    const tags = (b.tags || []).join(',');
    const err = b.failureInfo?.detail ? (' FAIL: ' + String(b.failureInfo.detail).slice(0,140)) : '';
    console.log(`#${i} [${status.padEnd(10)}] dur=${String(durMs).padEnd(6)} start=${start} fin=${fin}`);
    console.log(`    id=…${id}  src=${src}  tags=${tags || '-'}`);
    console.log(`    images=${imgs}${err}`);
    console.log();
  });
}
main().catch(e => { console.error('probe error:', e?.message || e); process.exit(1); });
