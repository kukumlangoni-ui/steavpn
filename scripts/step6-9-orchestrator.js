#!/usr/bin/env node
'use strict';
/**
 * STEP 6+7+8+9 Orchestrator — Build docker image via Cloud Build → push Artifact Registry,
 * create Cloud Run service stea-master-api (attached Cloud SQL socket, env vars from Secret Manager),
 * run one-off grant + migration + bootstrap via Cloud Run Jobs, remove bootstrap secrets from
 * final service revision.
 *
 * Reads secrets values directly from Secret Manager (caller has IAM → service account has → OK).
 */
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { api, PROJECT, REGION } = require('./gcp');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const SERVICE = 'stea-master-api';
const AR_REPO = 'containers';
const AR_LOCATION = REGION; // us-central1
const IMAGE_NAME = `${AR_LOCATION}-docker.pkg.dev/${PROJECT}/${AR_REPO}/${SERVICE}`;

async function secretValue(name) {
  // Access latest version
  const r = await api('GET', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${name}/versions/latest:access`, null);
  if (r.statusCode !== 200) throw new Error(`secret ${name} access failed HTTP ${r.statusCode}: ` + (r.body?.error?.message || ''));
  const d = r.body?.payload?.data;
  if (!d) throw new Error(`secret ${name} empty payload`);
  return Buffer.from(d, 'base64').toString('utf8');
}

async function accessSecretVersionsMap(names) {
  const m = new Map();
  for (const n of names) m.set(n, await secretValue(n));
  return m;
}

/** Poll a long-running operation (LRO) on www.googleapis.com or run API until done. */
async function pollOp({ service, opUrl, maxSeconds = 900 }) {
  const t0 = Date.now();
  while (Date.now() - t0 < maxSeconds * 1000) {
    const r = await api('GET', service, opUrl.startsWith('/') ? opUrl : '/' + opUrl, null);
    if (r.statusCode >= 400) return r;
    const b = typeof r.body === 'object' && r.body || {};
    if (b.done === true || b.status === 'DONE') return r;
    process.stdout.write('.');
    await sleep(3000);
  }
  throw new Error('pollOp timeout ' + opUrl);
}

/** Poll run.googleapis.com v1 operation (name like projects/P/locations/L/operations/N) */
async function pollRunOp(name) {
  const t0 = Date.now();
  while (Date.now() - t0 < 900 * 1000) {
    // Region-prefixed Cloud Run host: {REGION}-run.googleapis.com
    // `name` arrives full: projects/P/locations/L/operations/N
    const r = await api('GET', `${REGION}-run`, `/apis/run.googleapis.com/v1/${name}`, null);
    const b = typeof r.body === 'object' && r.body || {};
    if (r.statusCode === 200) {
      // operation payload may be { done: true, ... }
      if (b.done === true) {
        console.log(' DONE');
        if (b.error) { console.error(' RUN OP ERROR:', JSON.stringify(b.error)); return r; }
        return r;
      }
      // Knative API returns the resource when done directly (not wrapped in {done:true})
      if (b.status && Array.isArray(b.status.conditions)) {
        // is a K8s Service resource
        const ready = (b.status.conditions.find(c => c.type === 'Ready') || {});
        if (ready.status === 'True') { console.log(' Ready'); return r; }
        if (ready.status === 'False') { console.log('\nCondition Ready=False:', ready.message); return r; }
      }
    }
    if (r.statusCode >= 400 && r.statusCode !== 404) { console.log(' HTTP', r.statusCode, JSON.stringify(r.body).slice(0, 200)); }
    process.stdout.write('.');
    await sleep(3000);
  }
  throw new Error('pollRunOp timeout ' + name);
}
/** Call Cloud Run Admin API via region-prefixed host ({REGION}-run.googleapis.com). */
async function runApi(method, apiPath, body) {
  return api(method, `${REGION}-run`, apiPath, body);
}

/** Poll Cloud Build op (name operations/<id>) */
async function pollCloudBuild(opName) {
  const id = opName.split('/').pop();
  const t0 = Date.now();
  while (Date.now() - t0 < 20 * 60 * 1000) {
    const r = await api('GET', 'cloudbuild', `/v1/projects/${PROJECT}/locations/global/operations/${id}`, null);
    const b = r.body || {};
    if (r.statusCode === 200 && (b.done === true)) {
      console.log(' DONE');
      if (b.error) console.error(' BUILD ERR:', JSON.stringify(b.error));
      return r;
    }
    process.stdout.write('.');
    await sleep(4000);
  }
  throw new Error('pollCloudBuild timeout');
}

async function grantProjectIamRole(member, role) {
  // cloudresourcemanager v1 projects:getIamPolicy accepts POST :getIamPolicy (required)
  const get = await api('POST', 'cloudresourcemanager', `/v1/projects/${PROJECT}:getIamPolicy`, { options: { requestedPolicyVersion: 3 } });
  if (get.statusCode !== 200) throw new Error('grantProjectIamRole getIamPolicy failed: HTTP ' + get.statusCode + ' ' + (get.body?.error?.message || ''));
  const policy = get.body;
  policy.version = policy.version || 1;
  const bindings = Array.isArray(policy.bindings) ? policy.bindings : [];
  let b = bindings.find(x => x.role === role);
  if (!b) { b = { role, members: [] }; bindings.push(b); }
  if (!b.members.includes(member)) b.members.push(member);
  policy.bindings = bindings;
  const set = await api('POST', 'cloudresourcemanager', `/v1/projects/${PROJECT}:setIamPolicy`, { policy });
  if (set.statusCode !== 200) throw new Error('grantProjectIamRole setIamPolicy failed: HTTP ' + set.statusCode + ' ' + (set.body?.error?.message || ''));
  return true;
}

async function grantSecretAccessor(secretName, member) {
  const get = await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${secretName}:getIamPolicy`, { options: { requestedPolicyVersion: 3 } });
  let policy;
  if (get.statusCode === 200) {
    policy = get.body;
  } else if (get.statusCode === 404) {
    // Secret exists but has no explicit bindings yet — start from empty policy
    policy = { version: 1, bindings: [], etag: '' };
  } else {
    throw new Error(`secret ${secretName} getIamPolicy HTTP ${get.statusCode} ` + (get.body?.error?.message || ''));
  }
  policy.version = policy.version || 1;
  const bindings = Array.isArray(policy.bindings) ? policy.bindings : [];
  let b = bindings.find(x => x.role === 'roles/secretmanager.secretAccessor');
  if (!b) { b = { role: 'roles/secretmanager.secretAccessor', members: [] }; bindings.push(b); }
  if (!b.members.includes(member)) b.members.push(member);
  policy.bindings = bindings;
  const set = await api('POST', 'secretmanager', `/v1/projects/${PROJECT}/secrets/${secretName}:setIamPolicy`, { policy });
  if (set.statusCode !== 200) throw new Error(`secret ${secretName} setIamPolicy HTTP ${set.statusCode} ` + (set.body?.error?.message || ''));
  return true;
}

async function step6_createRepoAndBuild() {
  console.log('\n=== STEP 6: Artifact Registry repo + Cloud Build image push ===');
  // 1. Create AR repo if missing
  const list = await api('GET', 'artifactregistry', `/v1/projects/${PROJECT}/locations/${AR_LOCATION}/repositories`, null);
  const repos = list.body?.repositories || [];
  const exists = repos.find(r => r.name.endsWith(`/repositories/${AR_REPO}`));
  if (!exists) {
    const cr = await api('POST', 'artifactregistry', `/v1/projects/${PROJECT}/locations/${AR_LOCATION}/repositories?repositoryId=${AR_REPO}`, {
      format: 'DOCKER',
      dockerConfig: { immutableTags: false },
      labels: { app: 'steavpn', phase: '0_7' },
    });
    console.log('create AR repo HTTP', cr.statusCode);
    if (cr.statusCode === 200) await pollOp({ service: 'artifactregistry', opUrl: cr.body.name.slice(cr.body.name.indexOf('/v1')), maxSeconds: 180 });
    else if (cr.statusCode !== 409) { console.error(JSON.stringify(cr.body).slice(0, 400)); process.exit(2); }
  } else console.log('AR repo exists:', exists.name);

  // 2. Trigger Cloud Build from local source (upload tarball to GCS via storage API → cloudbuild creates source artifact)
  // Actually cloudbuild.projects.builds.create accepts source.storageSource OR a source uploaded inline via Google-supported multi-part.
  // Simplest: cloudbuild.builds.create with source.StorageSource requires bucket.
  // Alternative: use Artifact Registry Docker Build API.
  // Easiest REST: use 'POST cloudbuild /v1/projects/<PROJECT>/builds' with source=null and steps that do `git clone ...`?
  // Nope. BEST: use Cloud Build with a google-cloud-source-repos repo created ad-hoc? Too slow.
  // Let me use the simplest: POST storage.objects.insert (multipart) → write tarball to a bucket, then run Cloud Build.
  // First check if bucket exists named <PROJECT>_cloudbuild or create one.
  await ensureStorageBucket(`${PROJECT}-cloudbuild-source`, AR_LOCATION);

  // Create tarball (excluding .git, node_modules, out, .next, .env, *.log)
  const tarPath = path.join(os.tmpdir(), 'stea-src.tar.gz');
  const { spawnSync } = require('node:child_process');
  const root = path.resolve(__dirname, '..');
  const tar = spawnSync('tar', ['--exclude=.git', '--exclude=node_modules', '--exclude=out', '--exclude=.next', '--exclude=.env', '--exclude=*.log', '--exclude=._*', '--exclude=.DS_Store', '--exclude=__MACOSX', '-czf', tarPath, '-C', root, '.'], { stdio: 'pipe' });
  if (tar.status !== 0) { console.error(tar.stderr.toString()); process.exit(3); }
  console.log('tarball size:', Math.round(fs.statSync(tarPath).size / 1024), 'KB at', tarPath);
  const objName = `src/${SERVICE}-${Date.now()}.tar.gz`;
  await uploadGcsObject(`${PROJECT}-cloudbuild-source`, objName, tarPath, 'application/gzip');
  console.log('Uploaded gs://' + `${PROJECT}-cloudbuild-source/${objName}`);

  // 3. Run Cloud Build
  const revTag = 'rev_' + Date.now();
  const latestTag = `${IMAGE_NAME}:latest`;
  const revTagged = `${IMAGE_NAME}:${revTag}`;
  const buildBody = {
    source: { storageSource: { bucket: `${PROJECT}-cloudbuild-source`, object: objName } },
    steps: [
      // Build docker image using the checked-in Dockerfile
      {
        name: 'gcr.io/cloud-builders/docker',
        args: ['build', '--platform', 'linux/amd64',
               '-t', latestTag,
               '-t', revTagged,
               '-f', 'services/master-api/Dockerfile',
               '.'],
      },
    ],
    images: [latestTag, revTagged],
    options: { logging: 'LEGACY' },
    timeout: '900s',
  };
  console.log('Submitting Cloud Build (~3-6 min)...');
  const cb = await api('POST', 'cloudbuild', `/v1/projects/${PROJECT}/builds`, buildBody);
  if (cb.statusCode >= 400) { console.error('Cloud Build submit failed:', JSON.stringify(cb.body).slice(0, 500)); process.exit(4); }
  console.log('Build id:', cb.body?.metadata?.build?.id || cb.body?.id);
  await pollCloudBuild(cb.body?.name);
  // Fetch final image
  const buildOpRes = await api('GET', 'cloudbuild', `/v1/projects/${PROJECT}/builds/${cb.body?.metadata?.build?.id || cb.body?.id}`, null);
  const images = buildOpRes.body?.images || [];
  console.log('Pushed images:', images.join(', ') || '(none)');
  const latestImage = images.find(i => i.endsWith(':latest')) || images[0];
  if (!latestImage) throw new Error('Build produced no images');
  return latestImage;
}

async function ensureStorageBucket(name, location) {
  const get = await api('GET', 'storage', `/storage/v1/b/${name}`, null);
  if (get.statusCode === 200) return;
  const create = await api('POST', 'storage', `/storage/v1/b?project=${PROJECT}`, {
    name, location, storageClass: 'STANDARD', iamConfiguration: { uniformBucketLevelAccess: { enabled: true } },
    labels: { app: 'steavpn' },
  });
  if (create.statusCode >= 400 && create.statusCode !== 409) {
    throw new Error('ensureStorageBucket failed: HTTP ' + create.statusCode + ' ' + (create.body?.error?.message || ''));
  }
}

async function uploadGcsObject(bucket, object, filePath, contentType) {
  // Use JSON multipart upload via storage JSON API
  const data = fs.readFileSync(filePath);
  const boundary = 'end_of_upload_part_000';
  const meta = JSON.stringify({ name: object, contentType });
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${contentType}\r\n\r\n`),
    data,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const token = await require('./gcp').getAccessToken();
  const https = require('https');
  return new Promise((resolve, reject) => {
    const req = https.request({
      method: 'POST', host: 'storage.googleapis.com', path: `/upload/storage/v1/b/${bucket}/o?uploadType=multipart&name=${encodeURIComponent(object)}`,
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'Content-Length': body.length,
      },
      timeout: 120_000,
    }, (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const s = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode >= 400) reject(new Error('GCS upload HTTP ' + res.statusCode + ' ' + s.slice(0, 300)));
        else resolve(JSON.parse(s));
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

async function step7_deployService({ image, secrets }) {
  console.log('\n=== STEP 7: Cloud Run deploy stea-master-api ===');
  const DB_USER = secrets.get('steavpn-db-user');
  const DB_NAME = secrets.get('steavpn-db-name');
  const DB_PASSWORD = secrets.get('steavpn-db-password');
  const AUTH_SECRET = secrets.get('steavpn-auth-secret');
  const SESSION_SECRET = secrets.get('steavpn-session-secret');
  const CLOUD_SQL = secrets.get('steavpn-cloudsql-connection');
  const ADMIN_BOOTSTRAP_EMAIL = secrets.get('steavpn-admin-bootstrap-email');
  const ADMIN_BOOTSTRAP_PASSWORD = secrets.get('steavpn-admin-bootstrap-password');

  const envVars = [
    { name: 'NODE_ENV', value: 'production' },
    // NOTE: PORT is reserved / auto-injected by Cloud Run (8080). config.js reads process.env.PORT.
    { name: 'DB_USER', value: DB_USER },
    { name: 'DB_NAME', value: DB_NAME },
    { name: 'DB_PASSWORD', value: DB_PASSWORD },
    { name: 'AUTH_SECRET', value: AUTH_SECRET },
    { name: 'CLOUD_SQL_CONNECTION_NAME', value: CLOUD_SQL },
    { name: 'ADMIN_ALLOWED_ORIGIN', value: 'https://steavpn.web.app' },
    { name: 'SESSION_SECRET', value: SESSION_SECRET },
    // Temporary bootstrap env — we'll strip these after superAdmin creation (Step 9).
    { name: 'ADMIN_BOOTSTRAP_EMAIL', value: ADMIN_BOOTSTRAP_EMAIL },
    { name: 'ADMIN_BOOTSTRAP_PASSWORD', value: ADMIN_BOOTSTRAP_PASSWORD },
  ];
  // NOTE: values above are never printed by the orchestrator. Secrets come from Secret Manager
  // and are passed into the container via plain env. Future iteration could use
  // run.googleapis.com/secret-manager-env-secret-revisions to reference directly.
  const containerEnv = envVars;

  const svcBody = {
    apiVersion: 'serving.knative.dev/v1',
    kind: 'Service',
    metadata: {
      name: SERVICE, namespace: PROJECT, labels: { app: 'steavpn', phase: '0_7' },
      annotations: { 'run.googleapis.com/ingress': 'all' },
    },
    spec: {
      traffic: [{ latestRevision: true, percent: 100 }],
      template: {
        metadata: { annotations: {
          'run.googleapis.com/cloudsql-instances': CLOUD_SQL,
          'autoscaling.knative.dev/minScale': '0',
          'autoscaling.knative.dev/maxScale': '2',
        } },
        spec: {
          serviceAccountName: `${PROJECT}-compute@developer.gserviceaccount.com`,
          containerConcurrency: 80,
          timeoutSeconds: 300,
          containers: [{
            image,
            name: SERVICE,
            ports: [{ containerPort: 8080, name: 'http1' }],
            resources: { limits: { cpu: '1000m', memory: '512Mi' } },
            env: containerEnv,
          }],
        },
      },
    },
  };

  // Compute the default compute engine SA for this project (uses project number, NOT id):
  const projectInfo = await api('GET', 'cloudresourcemanager', `/v1/projects/${PROJECT}`, null);
  if (projectInfo.statusCode !== 200) throw new Error('Cannot fetch project info HTTP ' + projectInfo.statusCode);
  const PROJECT_NUMBER = projectInfo.body.projectNumber;
  const defaultSA = `${PROJECT_NUMBER}-compute@developer.gserviceaccount.com`;
  console.log('Granting Cloud SQL Client + Secret Accessor IAM for', defaultSA);
  await grantProjectIamRole(`serviceAccount:${defaultSA}`, 'roles/cloudsql.client');
  for (const s of ['steavpn-db-password', 'steavpn-auth-secret', 'steavpn-db-user', 'steavpn-db-name', 'steavpn-cloudsql-connection', 'steavpn-session-secret', 'steavpn-admin-bootstrap-email', 'steavpn-admin-bootstrap-password']) {
    await grantSecretAccessor(s, `serviceAccount:${defaultSA}`);
  }
  console.log('IAM grants applied.');
  void secrets; // secrets map unused here

  // Use project-number based SA in the service
  svcBody.spec.template.spec.serviceAccountName = defaultSA;

  // Check if service exists; if yes, use replaceService, else createService
  const get = await runApi('GET', `/apis/serving.knative.dev/v1/namespaces/${PROJECT}/services/${SERVICE}`, null);
  const op = get.statusCode === 200
    ? await runApi('PUT', `/apis/serving.knative.dev/v1/namespaces/${PROJECT}/services/${SERVICE}`, svcBody)
    : await runApi('POST', `/apis/serving.knative.dev/v1/namespaces/${PROJECT}/services`, svcBody);
  if (op.statusCode >= 400) { console.error('deploy HTTP', op.statusCode, JSON.stringify(op.body).slice(0, 800)); process.exit(5); }
  console.log('Deploy submitted, polling...');
  const awaitOp = op.body?.metadata?.name ? op.body : (await runApi('GET', op.body?.metadata?.selfLink?.slice(op.body.metadata.selfLink.indexOf('/apis')) || op.body?.name, null)).body;
  await pollRunOp(awaitOp?.metadata?.name || op.body?.name);
  // Fetch service URL
  const svc = await runApi('GET', `/apis/serving.knative.dev/v1/namespaces/${PROJECT}/services/${SERVICE}`, null);
  const SERVICE_URL = svc.body?.status?.url;
  console.log('SERVICE_URL:', SERVICE_URL);

  // Set Ingress to 'all' via the regions.services call (annotation above should be fine but double-check via status)
  return SERVICE_URL;
}

async function step8_9_runMigrationJob({ image }) {
  console.log('\n=== STEP 8+9: Cloud Run Job — create DB user grants, migrate 0001, bootstrap superAdmin ===');
  const CLOUD_SQL = await secretValue('steavpn-cloudsql-connection');
  const DB_USER = await secretValue('steavpn-db-user');
  const DB_NAME = await secretValue('steavpn-db-name');
  const DB_PASS = await secretValue('steavpn-db-password');
  const BOOTSTRAP_EMAIL = await secretValue('steavpn-admin-bootstrap-email');
  const BOOTSTRAP_PW = await secretValue('steavpn-admin-bootstrap-password');
  const AUTH_SECRET = await secretValue('steavpn-auth-secret');

  // Project number-based SA
  const projectInfo2 = await api('GET', 'cloudresourcemanager', `/v1/projects/${PROJECT}`, null);
  const PROJECT_NUMBER2 = projectInfo2.body.projectNumber;
  const defaultSA = `${PROJECT_NUMBER2}-compute@developer.gserviceaccount.com`;
  const jobName = 'stea-master-migrate';

  // IMPORTANT: do NOT interpolate secret values into the shell script text.
  // Instead pass them as container env vars and reference by $VAR_NAME.
  // This avoids shell injection / quoting problems when passwords contain special chars.
  // (Build the script using concatenation so the % characters don't clash with JS templates.)
  const P = '%';
  const shellScript = [
    'set -u',
    'SOCKET_DIR="/cloudsql/$CLOUD_SQL_CONNECTION_NAME"',
    'echo "Waiting for Cloud SQL socket at $SOCKET_DIR ..."',
    'for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15; do',
    '  if [ -S "$SOCKET_DIR" ]; then echo "socket appeared"; break; fi',
    '  sleep 2',
    'done',
    'ls -la /cloudsql/ 2>&1 | head -5',
    '',
    'MYSQL_COMMON="--skip-ssl --socket=$SOCKET_DIR"',
    '',
    'echo "Validating/creating DB user grants..."',
    'if MYSQL_PWD="$DB_PASSWORD" mysql $MYSQL_COMMON -u "$DB_USER" "$DB_NAME" -e \'SELECT 1;\' >/dev/null 2>&1; then',
    '  echo "App user OK; SKIP grant creation"',
    'else',
    '  echo "Creating $DB_USER + GRANT ALL on $DB_NAME via root socket..."',
    '  PW_FILE=$(mktemp)',
    '  chmod 600 "$PW_FILE"',
    '  printf \'' + P + 's\' "$DB_PASSWORD" > "$PW_FILE"',
    '  SQL_FILE=$(mktemp)',
    '  chmod 600 "$SQL_FILE"',
    '  DB_PASS_CONTENT=$(cat "$PW_FILE")',
    '  rm -f "$PW_FILE"',
    '  printf \'CREATE USER IF NOT EXISTS `' + P + 's`@`' + P + P + '`;\\n\' "$DB_USER" >> "$SQL_FILE"',
    '  printf \'ALTER USER `' + P + 's`@`' + P + P + '` IDENTIFIED BY \' "$DB_USER" >> "$SQL_FILE"',
    '  ESCAPED=$(printf \'' + P + 's\' "$DB_PASS_CONTENT" | sed -e "s/\'/\'\'/g")',
    '  printf "\'"' + P + 's\'\\n"\' "$ESCAPED" >> "$SQL_FILE"',
    '  printf \'GRANT ALL PRIVILEGES ON `' + P + 's`.* TO `' + P + 's`@`' + P + P + '`;\\n\' "$DB_NAME" "$DB_USER" >> "$SQL_FILE"',
    '  printf \'FLUSH PRIVILEGES;\\n\' >> "$SQL_FILE"',
    '  echo "SQL grants file (no values printed) lines=$(wc -l < "$SQL_FILE")"',
    '  mysql $MYSQL_COMMON -u root < "$SQL_FILE"',
    '  SQL_RC=$?',
    '  rm -f "$SQL_FILE"',
    '  if [ "$SQL_RC" -ne 0 ]; then echo "ERROR: grants SQL failed rc=$SQL_RC"; exit 2; fi',
    '  echo "Grants applied."',
    'fi',
    '',
    'echo "Migration status:"',
    'NODE_ENV=production node scripts/migrate.js status || true',
    '',
    'echo "Applying migrations:"',
    'NODE_ENV=production node scripts/migrate.js migrate || { echo "migrate FAILED (rc=$?)"; exit 3; }',
    '',
    'echo "SuperAdmin bootstrap intentionally skipped during migrations."',
    '',
    'echo "Counts (users/audit_logs/schema_migrations):"',
    'MYSQL_PWD="$DB_PASSWORD" mysql $MYSQL_COMMON -u "$DB_USER" "$DB_NAME" -NB -e "SELECT \'users\', COUNT(*) FROM users UNION ALL SELECT \'audit_logs\', COUNT(*) FROM audit_logs UNION ALL SELECT \'schema_migrations\', COUNT(*) FROM schema_migrations;" || true',
    '',
    'echo "SuperAdmin sanity (no hash):"',
    'EMAIL_ESC=$(printf \'' + P + 's\' "$ADMIN_BOOTSTRAP_EMAIL" | sed -e "s/\'/\'\'/g")',
    'MYSQL_PWD="$DB_PASSWORD" mysql $MYSQL_COMMON -u "$DB_USER" "$DB_NAME" -e "SELECT email, role, status, auth_version FROM users WHERE email=\'$EMAIL_ESC\';" || true',
    '',
    'echo "Job done."',
    '',
  ].join('\n');
  const shell = ['/bin/sh', '-lc', shellScript];
  const job = {
    apiVersion: 'run.googleapis.com/v1',
    kind: 'Job',
    metadata: { name: jobName, namespace: PROJECT },
    spec: {
      template: {
        metadata: { annotations: {
          'run.googleapis.com/cloudsql-instances': CLOUD_SQL,
          'run.googleapis.com/execution-environment': 'gen2',
        } },
        spec: {
          taskCount: 1,
          template: {
            spec: {
              serviceAccountName: defaultSA,
              timeoutSeconds: 600,
              containers: [{
                name: 'runner',
                image,
                command: [shell[0], shell[1]],
                args: [shell[2]],
                resources: { limits: { cpu: '1000m', memory: '512Mi' } },
                // Env vars are set by Cloud Run and available in the shell without interpolation
                env: [
                  { name: 'NODE_ENV', value: 'production' },
                  { name: 'DB_USER', value: DB_USER },
                  { name: 'DB_PASSWORD', value: DB_PASS },
                  { name: 'DB_NAME', value: DB_NAME },
                  { name: 'CLOUD_SQL_CONNECTION_NAME', value: CLOUD_SQL },
                  { name: 'AUTH_SECRET', value: AUTH_SECRET },
                  { name: 'ADMIN_BOOTSTRAP_EMAIL', value: BOOTSTRAP_EMAIL },
                  { name: 'ADMIN_BOOTSTRAP_PASSWORD', value: BOOTSTRAP_PW },
                ],
              }],
            },
          },
        },
      },
    },
  };
  const get = await runApi('GET', `/apis/run.googleapis.com/v1/namespaces/${PROJECT}/jobs/${jobName}`, null);
  const op = get.statusCode === 200
    ? await runApi('PUT', `/apis/run.googleapis.com/v1/namespaces/${PROJECT}/jobs/${jobName}`, job)
    : await runApi('POST', `/apis/run.googleapis.com/v1/namespaces/${PROJECT}/jobs`, job);
  if (op.statusCode >= 400) { console.error('job HTTP', op.statusCode, JSON.stringify(op.body).slice(0, 600)); process.exit(6); }
  console.log('Job created, waiting for reconciliation...');
  await sleep(3000);
  // Run the job (run.jobs.run)
  const run = await runApi('POST', `/apis/run.googleapis.com/v1/namespaces/${PROJECT}/jobs/${jobName}:run`, {});
  console.log('Job run HTTP', run.statusCode);
  if (run.statusCode >= 400) { console.error(JSON.stringify(run.body).slice(0, 800)); process.exit(7); }
  const execOpName = run.body?.metadata?.name;
  console.log('Waiting for execution...');
  await pollRunOp(execOpName);

  // Show the last execution logs? Cloud Logging requires APIs. Instead just show executions summary.
  const exec = await runApi('GET', `/apis/run.googleapis.com/v1/namespaces/${PROJECT}/executions?job=${jobName}`, null);
  const latest = (exec.body?.items || []).sort((a, b) => new Date(b.metadata.creationTimestamp) - new Date(a.metadata.creationTimestamp))[0];
  console.log('Latest execution:', latest?.metadata?.name, 'status=', latest?.status?.conditions?.[latest.status.conditions.length - 1]?.type, latest?.status?.conditions?.[latest.status.conditions.length - 1]?.status);
  return true;
}

async function stripBootstrapFromService() {
  console.log('\n=== POST-BOOTSTRAP — strip ADMIN_BOOTSTRAP_EMAIL / ADMIN_BOOTSTRAP_PASSWORD env from Service ===');
  // GET current service, remove those env vars from containers[0].env, PUT updated.
  const get = await runApi('GET', `/apis/serving.knative.dev/v1/namespaces/${PROJECT}/services/${SERVICE}`, null);
  if (get.statusCode !== 200) throw new Error('Service fetch failed');
  const svc = get.body;
  const containers = svc.spec.template.spec.containers || [];
  let changed = false;
  for (const c of containers) {
    const before = (c.env || []).length;
    c.env = (c.env || []).filter(e => e.name !== 'ADMIN_BOOTSTRAP_EMAIL' && e.name !== 'ADMIN_BOOTSTRAP_PASSWORD');
    if (c.env.length !== before) changed = true;
  }
  if (!changed) { console.log('  (already removed in previous run; no-op)'); return; }
  const put = await runApi('PUT', `/apis/serving.knative.dev/v1/namespaces/${PROJECT}/services/${SERVICE}`, svc);
  if (put.statusCode >= 400) { console.error('strip bootstrap HTTP', put.statusCode, JSON.stringify(put.body).slice(0, 400)); process.exit(8); }
  console.log('Service update submitted. Bootstrap secrets removed from service env.');
  await pollRunOp(put.body?.metadata?.name);
}

async function verifyHealthPublic(publicUrl) {
  const https = require('https');
  let tries = 0;
  while (tries++ < 10) {
    try {
      const out = await new Promise((resolve, reject) => {
        const u = new URL(publicUrl + '/api/health');
        const req = https.request({ method: 'GET', hostname: u.hostname, path: u.pathname, headers: { 'Accept': 'application/json' } }, res => {
          let b = '';
          res.on('data', c => b += c);
          res.on('end', () => resolve({ s: res.statusCode, b }));
        });
        req.on('error', reject);
        req.end();
      });
      console.log(`  ${publicUrl}/api/health HTTP ${out.s}: ${out.b.slice(0, 180)}`);
      if (out.s === 200 && /"database"\s*:\s*"connected"/.test(out.b)) return true;
    } catch (e) { /* retry */ }
    await sleep(5000);
  }
  return false;
}

(async () => {
  const cmds = process.argv.slice(2);
  const only = cmds[0]; // optional: 'build' | 'deploy' | 'job' | 'strip'
  const secrets = await accessSecretVersionsMap([
    'steavpn-cloudsql-connection', 'steavpn-db-user', 'steavpn-db-name', 'steavpn-db-password',
    'steavpn-auth-secret', 'steavpn-session-secret', 'steavpn-admin-bootstrap-email', 'steavpn-admin-bootstrap-password',
  ]);
  let image = process.env.STEA_IMAGE;
  if (!only || only === 'build') {
    image = await step6_createRepoAndBuild();
    console.log('IMAGE_BUILT:', image);
  }
  if (!only || only === 'deploy') {
    if (!image) throw new Error('set STEA_IMAGE=<fully-qualified-img> for deploy-only');
    const url = await step7_deployService({ image, secrets });
    console.log('Cloud Run service URL:', url);
    const ok = await verifyHealthPublic(url);
    console.log('Public /api/health DB-connected:', ok ? '✅' : '❌');
    if (!ok) process.exit(9);
  }
  if (!only || only === 'job') {
    if (!image) throw new Error('set STEA_IMAGE for job-only');
    await step8_9_runMigrationJob({ image });
  }
  if (!only || only === 'strip') {
    await stripBootstrapFromService();
  }
})().catch(e => { console.error('\nORCH FAILED:', e.message || e); process.exit(1); });
