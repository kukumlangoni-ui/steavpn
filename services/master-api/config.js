const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index < 1) continue;
    const key = line.slice(0, index).trim();
    const value = line.slice(index + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (!(key in process.env)) process.env[key] = value;
  }
}

/**
 * In production (Cloud Run) we load .env ONLY from the local WORKDIR copy of
 * .env.example (which has no secrets). Secrets are injected by Cloud Run via
 * env vars / Secret Manager references. The .env in the repo is NEVER copied
 * into the container image — so this still supports local dev with
 * `node services/master-api/index.js` reading project root .env.
 */
const ROOT_CANDIDATES = [
  process.env.STEA_MASTER_API_ROOT,
  path.resolve(__dirname, '../../'),
  process.cwd(),
].filter(Boolean);

for (const candidate of ROOT_CANDIDATES) {
  const dotEnv = path.join(candidate, '.env');
  const dotEnvExample = path.join(candidate, '.env.example');
  if (process.env.NODE_ENV === 'production') {
    // Never load real .env in production; only .env.example as default fallback
    loadEnvFile(dotEnvExample);
    break;
  } else {
    loadEnvFile(dotEnv);
    break;
  }
}

function required(name) {
  const value = process.env[name];
  if (value === undefined || value === null) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function defaultPort() {
  // Cloud Run convention: injects PORT env (usually 8080) that the service MUST bind.
  // Fall back to MASTER_API_PORT (local dev) and finally 5000 for legacy.
  if (process.env.PORT) return Number(process.env.PORT);
  if (process.env.MASTER_API_PORT) return Number(process.env.MASTER_API_PORT);
  return 5000;
}

function defaultAllowedOrigin() {
  const explicit = process.env.ADMIN_ALLOWED_ORIGIN;
  if (explicit) return explicit;
  if (process.env.NODE_ENV === 'production') {
    // Same-origin deployment (Firebase Hosting rewrites /api → Cloud Run).
    // Allow the deployed production domain + localhost for temporary debug.
    return 'https://steavpn.web.app';
  }
  return 'http://localhost:3000';
}

function loadConfig({ requireDatabase = true } = {}) {
  const authSecret = required('AUTH_SECRET');
  if (authSecret.length < 32) throw new Error('AUTH_SECRET must contain at least 32 characters');

  function defaultCloudSqlSocketPath() {
    const conn = process.env.CLOUD_SQL_CONNECTION_NAME;
    if (!conn) return undefined;
    // Cloud Run / Cloud Functions / Cloud Run Jobs mount the proxy at a fixed path: /cloudsql/<CONNECTION_NAME>
    if (process.env.GOOGLE_CLOUD_PROJECT || process.env.K_SERVICE || process.env.K_CONFIGURATION || process.env.K_REVISION || process.env.NODE_ENV === 'production') {
      return '/cloudsql/' + conn;
    }
    // Local development fallback — Auth Proxy may run mounted at tmpdir/cloudsql
    return path.join(os.tmpdir(), 'cloudsql', conn);
  }

  const config = {
    environment: process.env.NODE_ENV || 'development',
    port: defaultPort(),
    allowedOrigin: defaultAllowedOrigin(),
    authSecret,
    cookieName: process.env.AUTH_COOKIE_NAME || '__session',
    // Customer sessions stay convenient; privileged admin sessions stay short.
    customerSessionTtlSeconds: Number(process.env.CUSTOMER_SESSION_TTL_SECONDS || 2592000), // 30 days
    adminSessionTtlSeconds: Number(process.env.ADMIN_SESSION_TTL_SECONDS || 604800), // 7 days

    // Backwards-compatible alias for older tests/tools.
    sessionTtlSeconds: Number(process.env.CUSTOMER_SESSION_TTL_SECONDS || 2592000),
    hostname: process.env.NODE_ENV === 'production' ? '0.0.0.0' : undefined,
    database: null,
    cloudSqlSocket: process.env.DB_SOCKET_PATH || defaultCloudSqlSocketPath()
      ? { socketPath: process.env.DB_SOCKET_PATH || defaultCloudSqlSocketPath() }
      : undefined,
  };

  if (requireDatabase) {
    if (config.cloudSqlSocket && config.cloudSqlSocket.socketPath) {
      // Cloud SQL Unix socket — SSL unused, hostname is ignored.
      config.database = {
        user: required('DB_USER'),
        password: required('DB_PASSWORD'),
        database: required('DB_NAME'),
        socketPath: config.cloudSqlSocket.socketPath,
      };
    } else {
      const host = required('DB_HOST');
      config.database = {
        host,
        port: Number(process.env.DB_PORT || 3306),
        user: required('DB_USER'),
        password: required('DB_PASSWORD'),
        database: required('DB_NAME'),
        ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined,
      };
    }
  }

  return config;
}

const TRIAL_DURATION_HOURS = 3;

function calculateExpiryDate(startDateInput, billingPeriod, trialHours = TRIAL_DURATION_HOURS) {
  const start = startDateInput instanceof Date ? new Date(startDateInput) : new Date();
  const expires = new Date(start);
  if (billingPeriod === 'trial') {
    expires.setTime(expires.getTime() + (Number(trialHours) || TRIAL_DURATION_HOURS) * 60 * 60 * 1000);
  } else if (billingPeriod === 'monthly') {
    expires.setMonth(expires.getMonth() + 1);
  } else if (billingPeriod === 'quarterly') {
    expires.setMonth(expires.getMonth() + 3);
  } else if (billingPeriod === 'yearly') {
    expires.setFullYear(expires.getFullYear() + 1);
  }
  return expires;
}

module.exports = { loadConfig, loadEnvFile, calculateExpiryDate, TRIAL_DURATION_HOURS };
