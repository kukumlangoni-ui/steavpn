'use strict';

/**
 * STEA VPN — Device entitlement snapshot backfill.
 *
 * Historical orders created before max_devices_snapshot was populated
 * may contain NULL/0. Repair only missing snapshots.
 *
 * Existing non-zero snapshots are immutable purchase history and are
 * NEVER overwritten.
 */

exports.version = '0014';
exports.name = 'device_entitlement_backfill';

exports.up = async ({ conn, log }) => {
  const [result] = await conn.execute(
    `UPDATE orders o
        JOIN plans p ON p.id = o.plan_id
        SET o.max_devices_snapshot =
          GREATEST(
            1,
            COALESCE(NULLIF(p.max_devices, 0), 1)
          )
      WHERE (
        o.max_devices_snapshot IS NULL
        OR o.max_devices_snapshot = 0
      )
        AND (
          o.subscription_id IS NOT NULL
          OR o.status = 'approved'
          OR o.payment_status = 'verified'
        )`
  );

  log(
    'backfilled missing device entitlement snapshots:',
    Number(result && result.affectedRows || 0)
  );
};
