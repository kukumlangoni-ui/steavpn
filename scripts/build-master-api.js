'use strict';
/**
 * Build master-api container via Cloud Build tar+GCS upload+docker steps.
 * Prints IMAGE=<exact-uri> as the last stdout line on success.
 *
 * Usage:
 *   node scripts/build-master-api.js
 */
const path = require('path');
const os = require('os');
const fs = require('fs');
const crypto = require('crypto');
const https = require('https');
const { spawnSync } = require('child_process');
const { api, getAccessToken, PROJECT } = require('./gcp.js');

const REGION = process.env.STEA_GCP_REGION || 'us-central1';
const AR_REPO = process.env.STEA_AR_REPO || 'containers';
const SERVICE = process.env.STEA_SERVICE || 'stea-master-api';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function ensureStorageBucket(name, location) {
  const tryGet = await api('GET', 'storage', `/storage/v1/b/${encodeURIComponent(name)}?project=${PROJECT}`, null);
  if (tryGet.statusCode === 200) { console.log('  bucket exists:', name); return; }
  if (tryGet.statusCode === 403) throw new Error('no storage bucket access (403)');
  if (tryGet.statusCode === 404) {
    const cr = await api('POST', 'storage', `/storage/v1/b?project=${PROJECT}&alt=json`, {
      name, location, storageClass: 'STANDARD',
      iamConfiguration: { uniformBucketLevelAccess: { enabled: true } },
    });
    if (cr.statusCode >= 400) throw new Error('bucket create HTTP ' + cr.statusCode + ' ' + JSON.stringify(cr.body).slice(0, 400));
    console.log('  created bucket', name, 'in', location);
    return;
  }
  throw new Error('bucket fetch HTTP ' + tryGet.statusCode + ' ' + JSON.stringify(tryGet.body).slice(0, 200));
}

/** GCS simple upload (small files) — POST raw bytes with uploadType=media, OAuth-authenticated */
async function simpleUploadGcs(bucket, object, filePath, contentType) {
  const token = await getAccessToken();
  const data = fs.readFileSync(filePath);
  const len = Buffer.byteLength(data);
  const reqPath = `/upload/storage/v1/b/${encodeURIComponent(bucket)}/o` +
    `?uploadType=media&name=${encodeURIComponent(object)}&alt=json`;
  return new Promise((resolve, reject) => {
    const req = https.request({
      method: 'POST',
      hostname: 'storage.googleapis.com',
      path: reqPath,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': contentType,
        'Content-Length': String(len),
        Accept: 'application/json',
      },
      timeout: 180000,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 400) reject(new Error('GCS upload HTTP ' + res.statusCode + ' ' + body.slice(0, 400)));
        else resolve(JSON.parse(body));
      });
    });
    req.on('error', reject);
    req.write(data);
    req.end();
  });
}

async function main() {
  console.log('=== BUILD master-api (Cloud Build tar upload + Docker build) ===');
  console.log('PROJECT', PROJECT, 'REGION', REGION, 'AR_REPO', AR_REPO, 'SERVICE', SERVICE);
  const tag = 'rev_' + Date.now();
  const imageName = `${REGION}-docker.pkg.dev/${PROJECT}/${AR_REPO}/${SERVICE}`;
  const latestTag = `${imageName}:latest`;
  const revTag = `${imageName}:${tag}`;

  await ensureStorageBucket(`${PROJECT}-cloudbuild-source`, REGION);
  const tarPath = path.join(os.tmpdir(), 'stea-src-' + crypto.randomBytes(6).toString('hex') + '.tar.gz');
  const root = path.resolve(__dirname, '..');
  console.log('  packing from', root);
  // Build only the exact repo-root files consumed by
  // services/master-api/Dockerfile. This keeps Cloud Build uploads small
  // and avoids local backups/frontend artifacts entering the build context.
  const tar = spawnSync('tar', [
    '-czf', tarPath,
    '-C', root,
    'package.json',
    'package-lock.json',
    'services',
    'scripts',
  ], { stdio: 'pipe' });
  if (tar.status !== 0) throw new Error('tar failed (exit ' + tar.status + '): ' + tar.stderr.toString().slice(0, 400));
  const kb = Math.round(fs.statSync(tarPath).size / 1024);
  console.log('  tarball:', kb, 'KB at', tarPath);

  const objName = `src/${SERVICE}-${tag}.tar.gz`;
  await simpleUploadGcs(`${PROJECT}-cloudbuild-source`, objName, tarPath, 'application/gzip');
  console.log('  uploaded gs://' + `${PROJECT}-cloudbuild-source/${objName}`);

  const buildBody = {
    source: { storageSource: { bucket: `${PROJECT}-cloudbuild-source`, object: objName } },
    steps: [{
      name: 'gcr.io/cloud-builders/docker',
      args: ['build', '--platform', 'linux/amd64', '-t', latestTag, '-t', revTag,
             '-f', 'services/master-api/Dockerfile', '.'],
    }],
    images: [latestTag, revTag],
    options: { logging: 'LEGACY' },
    timeout: '1200s',
  };
  console.log('  submitting Cloud Build...');
  const cb = await api('POST', 'cloudbuild', `/v1/projects/${PROJECT}/builds`, buildBody);
  if (cb.statusCode >= 400) throw new Error('Cloud Build submit HTTP ' + cb.statusCode + ' ' + JSON.stringify(cb.body).slice(0, 400));
  const opId = cb.body?.name?.split('/').pop();
  console.log('  opId', opId, '— polling every 5s (timeout 25 minutes)');
  const t0 = Date.now();
  let lastStatus = null;
  while (Date.now() - t0 < 25 * 60 * 1000) {
    const r = await api('GET', 'cloudbuild', `/v1/projects/${PROJECT}/locations/global/operations/${opId}`, null);
    const buildMeta = r.body?.metadata?.build;
    if (buildMeta?.status && buildMeta.status !== lastStatus) {
      lastStatus = buildMeta.status;
      process.stdout.write('\n  [' + lastStatus + '] ');
    }
    if (r.statusCode === 200 && r.body?.done === true) {
      if (r.body?.error) throw new Error('build error: ' + JSON.stringify(r.body.error));
      const resp = r.body?.response || {};
      console.log('\n  DONE status=' + resp.status);
      break;
    }
    process.stdout.write('.');
    await sleep(5000);
  }
  console.log('\nIMAGE=' + revTag);
}

if (require.main === module) {
  main().catch((e) => { console.error('\nBUILD FAILED:', e?.stack || String(e)); process.exit(1); });
}
module.exports = { main };
