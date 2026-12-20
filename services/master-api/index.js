const { loadConfig } = require('./config');
const { createRepositories } = require('./repositories');
const { createSessionService } = require('./session');
const { createAuthService } = require('./auth');
const { createApp } = require('./app');
const { getPool, healthCheck, closePool } = require('./src/db');

async function start() {
  const config = loadConfig();
  const pool = getPool(config.database);
  let db = { ok: false, serverVersion: undefined };
  // Attempt initial DB check — do NOT crash boot on failure.
  // All callers re-check / handle DB errors via pool at query time;
  // /api/health reports status but the HTTP server is always listening.
  try {
    db = await healthCheck(pool);
  } catch (err) {
    console.warn('[startup] initial DB health check failed — serving HTTP anyway; will retry on /api/health:', err && err.code || err);
    db = { ok: false, serverVersion: undefined, errorCode: err && err.code };
  }
  const repositories = createRepositories(pool);
  const sessions = createSessionService(config);
  const auth = createAuthService({ ...repositories, sessions });
  const app = createApp({ config, auth, sessions, pool });

  const server = app.listen(config.port, config.hostname || undefined, () =>
    console.log(
      `STEA master API listening on ${config.hostname || 'localhost'}:${config.port} (env=${config.environment}, db=${db.ok ? 'connected' : 'degraded'} version=${String(db.serverVersion || 'n/a')})`
    )
  );

  let shutting = false;
  async function shutdown(signal) {
    if (shutting) return;
    shutting = true;
    console.log(`STEA master API shutting down via ${signal}`);
    try { await new Promise((res, rej) => server.close((e) => e ? rej(e) : res())); }
    catch (_) {}
    try { await closePool(pool); } catch (_) {}
    process.exit(0);
  }
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((error) => {
  console.error('STEA master API failed to start', { name: error.name, code: error.code || undefined });
  process.exit(1);
});
