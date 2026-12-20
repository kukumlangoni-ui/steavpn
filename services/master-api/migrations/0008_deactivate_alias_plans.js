'use strict';

exports.version = '0008';
exports.name = 'deactivate_alias_plans';

/**
 * Idempotent cleanup:
 *
 *   - The 0002 seed created SEVEN plan rows, but only FOUR codes are actually
 *     used in the UI: trial (free) + 200gb / 500gb / 1000gb (paid canonical).
 *
 *   - The extra aliases (starter ≡ 200gb, pro ≡ 500gb, ultimate ≡ 1000gb)
 *     are numeric-code doppelgängers with identical pricing / bandwidth /
 *     features.  In production they cause TWO customer-facing problems:
 *       (a) the pricing page renders 6 paid cards instead of 3 (duplicates),
 *       (b) clicking an alias card links to /checkout/starter etc., but
 *           the static export only prerenders /checkout/200gb|500gb|1000gb,
 *           so customers hit a 404 and cannot buy anything.
 *
 *   - This migration sets is_active = 0 on the three alias codes so they
 *     disappear from GET /api/plans listActive(), and re-numbers the
 *     canonical paid plans to sort_order 2/3/4 directly after the trial
 *     (which stays at sort_order = 1).
 *
 * All DML is plain UPDATE — safe to re-run on every migration invocation
 * (idempotent) and safe even on databases that never had the aliases.
 */
exports.up = async ({ conn, log }) => {
  async function columnExists(table, column) {
    const [[row]] = await conn.execute(
      `SELECT COUNT(*) AS c FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`,
      [table, column]
    );
    return row.c > 0;
  }

  log('deactivating legacy alias plans (starter, pro, ultimate)');
  const [deactivateResult] = await conn.execute(
    `UPDATE plans SET is_active = 0, updated_at = CURRENT_TIMESTAMP(6)
      WHERE code IN ('starter', 'pro', 'ultimate')`
  );
  log(`  rows updated: ${deactivateResult.affectedRows}`);

  // Re-sort canonical paid plans so their sort_order is a tight sequence
  // right after the trial plan (which sits at sort_order = 1).
  log('re-sequencing canonical paid plan sort_order → 2, 3, 4');

  if (await columnExists('plans', 'code')) {
    await conn.execute(
      `UPDATE plans SET sort_order = 2, updated_at = CURRENT_TIMESTAMP(6)
        WHERE code = '200gb' AND is_active = 1`
    );
    await conn.execute(
      `UPDATE plans SET sort_order = 3, updated_at = CURRENT_TIMESTAMP(6)
        WHERE code = '500gb' AND is_active = 1`
    );
    await conn.execute(
      `UPDATE plans SET sort_order = 4, updated_at = CURRENT_TIMESTAMP(6)
        WHERE code = '1000gb' AND is_active = 1`
    );
  }

  log('migration 0008 complete');
};
