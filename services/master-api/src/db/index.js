'use strict';

const mysql = require('mysql2/promise');
const os = require('node:os');
const path = require('node:path');

let pool = null;

function loadEnvForDb() {
  const fs = require('node:fs');
  const envPath = path.resolve(__dirname, '../../.env');
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith('#')) continue;
    const i = line.indexOf('='); if (i < 1) continue;
    const k = line.slice(0, i).trim();
    const v = line.slice(i + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    if (!(k in process.env)) process.env[k] = v;
  }
}

loadEnvForDb();

function buildDatabaseConfig() {
  const user = process.env.DB_USER || 'root';
  const password = process.env.DB_PASSWORD || '';
  const database = process.env.DB_NAME || 'steavpn_dev';
  if (!database) throw new Error('DB_NAME must be set');

  // Cloud SQL socket path — takes precedence over host/port in production.
  let socketPath = process.env.DB_SOCKET_PATH;
  if (!socketPath && process.env.CLOUD_SQL_CONNECTION_NAME) {
    const conn = process.env.CLOUD_SQL_CONNECTION_NAME;
    const onCloudRun = !!process.env.K_SERVICE || !!process.env.K_CONFIGURATION || !!process.env.K_REVISION || process.env.NODE_ENV === 'production';
    // Cloud Run / managed Google Cloud environments mount the sidecar socket at /cloudsql/<conn>
    // Local dev runs the Cloud SQL Auth Proxy which defaults to /tmp/cloudsql/<conn> (os.tmpdir())
    socketPath = onCloudRun ? '/cloudsql/' + conn : path.join(os.tmpdir(), 'cloudsql', conn);
  }
  if (socketPath) {
    return { user, password, database, socketPath };
  }
  const host = process.env.DB_HOST || 'localhost';
  const port = Number(process.env.DB_PORT || 3306);
  const ssl = process.env.DB_SSL === 'true' ? { rejectUnauthorized: true } : undefined;
  return { host, port, user, password, database, ssl };
}

function getPool(config) {
  if (pool) return pool;
  const cfg = config || buildDatabaseConfig();
  pool = mysql.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    socketPath: cfg.socketPath,
    ssl: cfg.ssl,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0,
    connectTimeout: 10000,
  });
  return pool;
}

function createPool(database) {
  return mysql.createPool({
    ...database,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    connectTimeout: 5000,
  });
}

async function healthCheck(poolOverride) {
  const p = poolOverride || getPool();
  const t0 = Date.now();
  const [rows] = await p.execute('SELECT 1 AS ping, VERSION() AS serverVersion, NOW(6) AS ts');
  return {
    ok: true,
    latencyMs: Date.now() - t0,
    serverVersion: String(rows[0].serverVersion || ''),
    timestamp: rows[0].ts,
    database: p.pool?.config?.connectionConfig?.database ||
              (p.pool && p.pool.config && p.pool.config.connectionConfig ? p.pool.config.connectionConfig.database : undefined),
  };
}

async function closePool(poolOverride) {
  const p = poolOverride || pool;
  if (!p) return;
  await p.end();
  if (pool === p) pool = null;
}

module.exports = {
  getPool,
  createPool,
  healthCheck,
  closePool,
  buildDatabaseConfig,
};
