'use strict';
/**
 * STEA VPN — Phase 3 commercial control plane: DB diagnostic + DML fix.
 *
 * Reads DB state (schema_migrations, plans, payment_methods, business_settings)
 * and applies idempotent DML from migration 0006 to ensure the production data
 * contains the required commercial seed values.
 *
 * Writes the result report to a GCS bucket so the operator can read it back
 * from outside the Cloud Run sandbox (since stdout isn't exposed via the
 * tasks API).
 */
const { Storage } = require('@google-cloud/storage');

(async () => {
  const reportLines = [];
  const log = (...a) => reportLines.push(a.map(String).join(' '));
  const PROJECT = process.env.GCP_PROJECT_ID || 'steavpn';
  const BUCKET = process.env.STEA_REPORT_BUCKET || (PROJECT + '-cloudbuild-source');
  const REPORT_PATH = 'ops/phase3-db-report-' + Date.now() + '.json';

  const { getPool, closePool } = require('../services/master-api/src/db');
  const pool = getPool();
  try {
    // ── STEP 1: diagnostics ───────────────────────────────────────
    const [[db]] = await pool.execute('SELECT DATABASE() as d');
    log('DATABASE=' + db.d);

    const [sm] = await pool.execute('SELECT version, name, applied_at FROM schema_migrations ORDER BY version');
    log('SCHEMA_MIGRATIONS_COUNT=' + sm.length);
    for (const r of sm) log('SM|' + r.version + '|' + r.name + '|' + String(r.applied_at));

    const [plansCols] = await pool.execute(
      `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='plans'
        ORDER BY ORDINAL_POSITION`);
    log('PLANS_COLS=' + plansCols.map(c => c.COLUMN_NAME).join(','));

    const [[pmCount]] = await pool.execute(
      `SELECT COUNT(*) as c FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='payment_methods'`);
    const [[bsCount]] = await pool.execute(
      `SELECT COUNT(*) as c FROM INFORMATION_SCHEMA.TABLES
        WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='business_settings'`);
    log('PAYMENT_METHODS_TABLE=' + (pmCount.c > 0 ? 'yes' : 'no'));
    log('BUSINESS_SETTINGS_TABLE=' + (bsCount.c > 0 ? 'yes' : 'no'));

    const [plansBefore] = await pool.execute(
      `SELECT id,code,name,bandwidth_limit_gb,max_devices,featured,badge_text,short_description,
              monthly_price,quarterly_price,yearly_price,sort_order,is_active
         FROM plans ORDER BY sort_order`);
    log('PLANS_BEFORE_BEGIN');
    for (const p of plansBefore) log('P|' + JSON.stringify(p));
    log('PLANS_BEFORE_END');

    let pmRowsBefore = [];
    if (pmCount.c > 0) {
      [pmRowsBefore] = await pool.execute('SELECT * FROM payment_methods ORDER BY sort_order');
      log('PM_BEFORE_BEGIN');
      for (const r of pmRowsBefore) log('PM|' + JSON.stringify(r));
      log('PM_BEFORE_END');
    }
    let bsRowsBefore = [];
    if (bsCount.c > 0) {
      [bsRowsBefore] = await pool.execute('SELECT * FROM business_settings ORDER BY setting_key');
      log('BS_BEFORE_BEGIN');
      for (const r of bsRowsBefore) log('BS|' + r.setting_key + '=' + r.setting_value);
      log('BS_BEFORE_END');
    }

    // ── STEP 2: idempotent DML to enforce migration 0006 target values ──
    // Note: DDL (new columns / create tables) is skipped since the schema
    // already has the correct shape per API responses returning new columns
    // and business_settings already returning the correct initial seed.

    // 2a. Update plan commercial columns (max_devices, featured, badge, short_desc)
    async function upsertPlanFields(code, patch) {
      const [res] = await pool.execute(
        `UPDATE plans SET ${patch.setSql} WHERE code = ?`,
        [...patch.params, code]
      );
      log(`UPSERT_PLANS code=${code} affectedRows=${res.affectedRows} changedRows=${res.changedRows}`);
    }

    await upsertPlanFields('trial', {
      setSql: 'max_devices = ?, short_description = COALESCE(short_description, ?)',
      params: [1, 'Try STEA VPN free for 3 hours.'],
    });
    await upsertPlanFields('starter', {
      setSql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = COALESCE(short_description, ?)',
      params: [2, 0, null, 'Perfect for everyday browsing and light streaming.'],
    });
    await upsertPlanFields('200gb', {
      setSql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = COALESCE(short_description, ?)',
      params: [2, 0, null, 'Perfect for everyday browsing and light streaming.'],
    });
    await upsertPlanFields('pro', {
      setSql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = COALESCE(short_description, ?)',
      params: [5, 1, 'Most Popular', 'Best value for most users with streaming and AI access.'],
    });
    await upsertPlanFields('500gb', {
      setSql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = COALESCE(short_description, ?)',
      params: [5, 1, 'Most Popular', 'Best value for most users with streaming and AI access.'],
    });
    await upsertPlanFields('ultimate', {
      setSql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = COALESCE(short_description, ?)',
      params: [8, 0, null, 'Maximum capacity for power users and heavy streaming.'],
    });
    await upsertPlanFields('1000gb', {
      setSql: 'max_devices = ?, featured = ?, badge_text = ?, short_description = COALESCE(short_description, ?)',
      params: [8, 0, null, 'Maximum capacity for power users and heavy streaming.'],
    });

    // 2b. Seed payment_methods (idempotent — INSERT IGNORE + UPDATE)
    if (pmCount.c > 0) {
      const payInserts = [
        ['alipay', 'Alipay', 'Scan the QR code with Alipay to pay the exact amount shown.', 1],
        ['wechat_pay', 'WeChat Pay', 'Scan the QR code with WeChat to pay the exact amount shown.', 2],
      ];
      for (const [code, displayName, instructions, sortOrder] of payInserts) {
        const [[existing]] = await pool.execute(`SELECT COUNT(*) as c FROM payment_methods WHERE code = ?`, [code]);
        if (existing.c === 0) {
          await pool.execute(
            `INSERT INTO payment_methods (code, display_name, enabled, instructions, sort_order)
             VALUES (?, ?, 0, ?, ?)`,
            [code, displayName, instructions, sortOrder]
          );
          log(`PM_INSERTED code=${code}`);
        } else {
          // Keep any existing admin edits; only fill in nullable missing fields
          await pool.execute(
            `UPDATE payment_methods
                SET display_name = COALESCE(display_name, ?),
                    instructions = COALESCE(instructions, ?),
                    sort_order    = COALESCE(NULLIF(sort_order, 0), ?)
              WHERE code = ?`,
            [displayName, instructions, sortOrder, code]
          );
          log(`PM_PATCHED code=${code}`);
        }
      }
    }

    // 2c. Fill in any missing business_settings keys that are required in
    // migration 0006 seed (idempotent).
    if (bsCount.c > 0) {
      const required = [
        ['default_currency', 'CNY'],
        ['payment_instructions', 'Please pay the exact amount and include your order number in the payment note.'],
        ['payment_support_text', 'If you have trouble paying, contact support via WhatsApp or email.'],
        ['order_expiry_hours', '24'],
        ['trial_enabled', '1'],
        ['trial_duration_hours', '3'],
        ['checkout_notice', ''],
      ];
      for (const [k, v] of required) {
        const [[cur]] = await pool.execute(`SELECT setting_value AS v FROM business_settings WHERE setting_key = ?`, [k]);
        if (!cur) {
          await pool.execute(
            `INSERT INTO business_settings (setting_key, setting_value) VALUES (?, ?)`,
            [k, v]
          );
          log(`BS_INSERTED ${k}=${v}`);
        } else {
          log(`BS_EXISTS ${k}=${cur.v ?? 'null'}`);
        }
      }
    }

    // ── STEP 3: post-fix diagnostics ───────────────────────────────
    const [plansAfter] = await pool.execute(
      `SELECT id,code,name,bandwidth_limit_gb,max_devices,featured,badge_text,short_description,
              monthly_price,quarterly_price,yearly_price,sort_order,is_active
         FROM plans ORDER BY sort_order`);
    log('PLANS_AFTER_BEGIN');
    for (const p of plansAfter) log('P2|' + JSON.stringify(p));
    log('PLANS_AFTER_END');

    if (pmCount.c > 0) {
      const [pmRowsAfter] = await pool.execute('SELECT * FROM payment_methods ORDER BY sort_order');
      log('PM_AFTER_BEGIN');
      for (const r of pmRowsAfter) log('PM2|' + JSON.stringify(r));
      log('PM_AFTER_END');
    }
    if (bsCount.c > 0) {
      const [bsRowsAfter] = await pool.execute('SELECT * FROM business_settings ORDER BY setting_key');
      log('BS_AFTER_BEGIN');
      for (const r of bsRowsAfter) log('BS2|' + r.setting_key + '=' + r.setting_value);
      log('BS_AFTER_END');
    }

    log('FIX_OK=true');
  } catch (e) {
    log('FIX_ERR | ' + e.code + ' | ' + e.message + ' | ' + (e.stack || '').split('\n')[0]);
    process.exitCode = 5;
  } finally {
    try { await closePool(pool); } catch (_) {}
  }

  // ── STEP 4: write report to GCS ─────────────────────────────────
  try {
    const storage = new Storage({ projectId: PROJECT });
    const report = {
      generated_at: new Date().toISOString(),
      exit_code: process.exitCode || 0,
      body: reportLines.join('\n'),
      lines: reportLines,
    };
    await storage.bucket(BUCKET).file(REPORT_PATH).save(JSON.stringify(report, null, 2), {
      contentType: 'application/json',
      metadata: { cacheControl: 'no-cache' },
    });
    console.log('REPORT=gs://' + BUCKET + '/' + REPORT_PATH);
  } catch (e) {
    console.error('REPORT_WRITE_FAIL', e.code, e.message);
    // Fallback: print raw lines for anyone with logging access
    for (const l of reportLines) console.log('R|' + l);
    process.exitCode = process.exitCode || 6;
  }
})();
