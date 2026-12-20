'use strict';

/**
 * Migration 0018 — align business_settings.trial_duration_hours with the
 * runtime free-trial entitlement (TRIAL_DURATION_HOURS = 3 hours).
 *
 * Migration 0006 seeded trial_duration_hours = '72' (legacy 3-day value).
 * The runtime trial length is governed by config.TRIAL_DURATION_HOURS, which
 * is now 3 hours. This migration updates the admin-visible business setting
 * so it matches the live entitlement.
 *
 * Idempotent: ON DUPLICATE KEY UPDATE makes this safe to re-run. The
 * business_settings table has a UNIQUE constraint on setting_key
 * (ux_business_settings_key, added in migration 0006), so the UPSERT is valid.
 *
 * This does NOT touch plans.trial_days — that legacy DAYS field stays
 * days-based and is not reinterpreted as hours.
 */

exports.version = '0018';
exports.name = 'trial_duration_hours';

exports.up = async ({ conn, log }) => {
  log('setting free-trial runtime duration to 3 hours');
  await conn.execute(
    `INSERT INTO business_settings (setting_key, setting_value)
     VALUES ('trial_duration_hours', '3')
     ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`
  );
};
