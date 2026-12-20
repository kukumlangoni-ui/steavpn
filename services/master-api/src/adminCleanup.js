'use strict';

/**
 * STEA VPN — Super Admin data-preview + transactional hard-delete helpers.
 *
 * Factory-style ES-module-flavored CommonJS module:
 *   module.exports = function createAdminCleanup({ pool, repos }) { ... }
 *
 * repos is expected to contain: vpnWgPeers, audit, devices
 *   (the existing createRepositories() result).
 */

const DEFAULT_TEST_PATTERNS = [
  '@phase2.stea.local',
  'stea-phase1-test+',
  'accept-real-',
  'accept-dry-',
  'test',
  'demo',
  'dev',
  'example',
  '@example.',
  '@example.com',
  '@test.',
  '@demo.',
  '@dev.',
];

const PROTECTED_INFRA_PEER_NAMES = [
  'KOREA-PHONE-TEST',
];

/** Returns true if the error looks like a missing-table MySQL error. */
function isMissingTableError(err) {
  if (!err) return false;
  if (err.code === 'ER_NO_SUCH_TABLE') return true;
  const msg = String(err.message || '');
  return (
    (msg.includes("Table '") && msg.includes("' doesn't exist")) ||
    msg.includes('exist')
  );
}

/** Safely coerce a Date or ISO string to a JS Date. */
function toDate(value) {
  if (value instanceof Date) return value;
  if (value == null) return new Date(NaN);
  return new Date(value);
}

/** Return an ISO string from a Date or ISO-like input. */
function toISO(value) {
  const d = toDate(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toISOString();
}

/**
 * Return the first 12 characters of a string (safe wg_peer_id prefix for
 * audit metadata). Returns null/empty as-is.
 */
function prefix12(value) {
  if (value == null) return value;
  const s = String(value);
  return s.length <= 12 ? s : s.slice(0, 12);
}

async function safeCount(connOrPool, sql, params, defaultCount = 0) {
  try {
    const [rows] = await connOrPool.execute(sql, params);
    const row = Array.isArray(rows) ? rows[0] : rows;
    if (!row) return defaultCount;
    const key = Object.keys(row)[0];
    return Number(row[key] || defaultCount);
  } catch (err) {
    if (isMissingTableError(err)) return defaultCount;
    throw err;
  }
}

async function safeRows(connOrPool, sql, params, defaultRows = []) {
  try {
    const [rows] = await connOrPool.execute(sql, params);
    return Array.isArray(rows) ? rows : [];
  } catch (err) {
    if (isMissingTableError(err)) return defaultRows;
    throw err;
  }
}

function splitCsvOrArray(value) {
  if (value == null || value === '') return null;
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean);
  if (typeof value === 'number') return [String(value)];
  return String(value)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function uniqueReasons(reasons) {
  return Array.from(new Set((reasons || []).filter(Boolean)));
}

function classifyEvidence(row) {
  const reasons = [];
  const email = String(row.email || row.userEmail || row.user_email || '').toLowerCase();
  const name = String(row.full_name || row.name || '').toLowerCase();
  const deviceName = String(row.device_name || row.deviceName || '').toLowerCase();
  const peerName = String(row.peer_name || row.peerName || '').toLowerCase();
  const note = String(row.admin_note || row.admin_notes || row.customer_note || '').toLowerCase();
  const orderNumber = String(row.order_number || row.orderNumber || '').toLowerCase();
  const paymentReference = String(row.payment_reference || row.paymentReference || '').toLowerCase();

  if (row.account_type === 'test') reasons.push('users.account_type is test');
  if (row.account_type === 'production') return { classification: 'REAL', reasons: ['users.account_type is production'] };

  if (/@phase2\.stea\.local/i.test(email)) reasons.push('phase2 local test email');
  if (/stea-phase1-test\+|accept-real-|accept-dry-/i.test(email)) reasons.push('known automated test email');
  if (/(^|[+._-])(test|demo|dev|example)([+._-]|@|$)/i.test(email)) reasons.push('email contains test/demo/dev/example marker');
  if (/(^|\s)(test|demo|dev|example)(\s|$)/i.test(name)) reasons.push('name contains test/demo/dev/example marker');
  if (/(test|demo|dev|example|iphone-test|android-test)/i.test(deviceName)) reasons.push('device name indicates test/demo/dev');
  if (/(test|demo|dev|example)/i.test(peerName)) reasons.push('peer name indicates test/demo/dev');
  if (/(test|demo|dev|dry run|dry-run|mock)/i.test(note)) reasons.push('note/metadata indicates test/demo/mock');
  if (/(test|demo|dev|dry|mock)/i.test(orderNumber)) reasons.push('order number indicates test/demo/dry run');
  if (/(test|demo|dev|dry|mock)/i.test(paymentReference)) reasons.push('payment reference indicates test/demo/mock');
  if (row.dryRun === 1 || row.dryRun === true || String(row.dryRun) === '1') reasons.push('record has dry_run flag');
  if (Number(row.amount) === 0 && String(row.billingPeriod || row.billing_period || '') !== 'trial') {
    reasons.push('non-trial zero-value order/payment');
  }

  if (reasons.length > 0) return { classification: 'TEST', reasons: uniqueReasons(reasons) };
  if (row.account_type === 'unknown') return { classification: 'UNCERTAIN', reasons: ['users.account_type is unknown and no strong test evidence found'] };
  return { classification: 'REAL', reasons: ['no strong test evidence found'] };
}

module.exports = function createAdminCleanup({ pool, repos }) {
  // ----------------------------------------------------------------
  // 1. duplicateOrderDetector.groupOrders — PURE FUNCTION
  // ----------------------------------------------------------------
  function groupOrders(rows, { bucketMinutes = 60 } = {}) {
    if (!Array.isArray(rows)) return [];

    const bucketMs = Math.max(1, Number(bucketMinutes) || 60) * 60 * 1000;

    const compositeMap = new Map();
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue;
      const uid = String(row.user_id ?? '');
      const pid = String(row.plan_id ?? '');
      const bp = String(row.billing_period ?? '');
      const amt = String(row.amount ?? '');
      const cur = String(row.currency ?? '');
      const key = `${uid}|${pid}|${bp}|${amt}|${cur}`;
      if (!compositeMap.has(key)) compositeMap.set(key, []);
      compositeMap.get(key).push(row);
    }

    const groups = [];

    for (const compositeRows of compositeMap.values()) {
      const sorted = [...compositeRows].sort((a, b) => {
        const da = toDate(a.created_at).getTime();
        const db = toDate(b.created_at).getTime();
        return da - db;
      });

      const clusters = [];
      let currentCluster = null;
      for (const row of sorted) {
        const rowTs = toDate(row.created_at).getTime();
        if (!currentCluster || rowTs - currentCluster.startTs > bucketMs) {
          currentCluster = { startTs: rowTs, rows: [] };
          clusters.push(currentCluster);
        }
        currentCluster.rows.push(row);
      }

      for (const cluster of clusters) {
        const clusterRows = cluster.rows;
        const first = clusterRows[0];
        const last = clusterRows[clusterRows.length - 1];

        const userId = String(first.user_id ?? '');
        const planId = String(first.plan_id ?? '');
        const billingPeriod = String(first.billing_period ?? '');
        const amount = String(first.amount ?? '');
        const currency = String(first.currency ?? '');
        const bucketStartISO = toISO(cluster.startTs);

        const orderIds = clusterRows.map((r) => Number(r.id)).filter((n) => Number.isFinite(n));
        const totalCount = orderIds.length;

        let candidatePreserveOrderId = null;
        let candidatePreserveReason = null;

        let picked = clusterRows.find((r) => r.payment_status === 'verified');
        if (picked) {
          candidatePreserveReason = 'verified_payment';
        } else {
          picked = clusterRows.find((r) => r.status === 'approved');
          if (picked) {
            candidatePreserveReason = 'approved_order';
          } else {
            picked = first;
            candidatePreserveReason = 'oldest_created';
          }
        }
        candidatePreserveOrderId = Number(picked.id);

        const candidateDeleteOrderIds = orderIds.filter((id) => id !== candidatePreserveOrderId);

        const createdAtRange = {
          first: toISO(first.created_at),
          last: toISO(last.created_at),
        };

        const groupKey = `${userId}_${planId}_${billingPeriod}_${amount}_${currency}_${bucketStartISO}`;

        groups.push({
          groupKey,
          orderIds,
          totalCount,
          candidatePreserveOrderId,
          candidatePreserveReason,
          candidateDeleteOrderIds,
          createdAtRange,
        });
      }
    }

    groups.sort((a, b) => b.totalCount - a.totalCount);
    return groups;
  }

  // ----------------------------------------------------------------
  // 13. duplicateOrderDetector.findGroups
  // ----------------------------------------------------------------
  async function findGroups({ pool: poolOverride = null, bucketMinutes = 60 } = {}) {
    const thePool = poolOverride || pool;
    const rows = await safeRows(
      thePool,
      `SELECT o.id, o.user_id, o.plan_id, o.billing_period, o.amount, o.currency,
              o.created_at, o.status, o.payment_status, o.order_number
         FROM orders o
        ORDER BY o.id DESC
        LIMIT 5000`,
      [],
      []
    );
    const groups = groupOrders(rows, { bucketMinutes });
    return groups.slice(0, 50);
  }

  // ----------------------------------------------------------------
  // 2. userDeletePreview
  // ----------------------------------------------------------------
  async function userDeletePreview(userId, { selfAdminUserId = null } = {}) {
    if (!userId) return null;
    const uid = Number(userId);
    if (!Number.isFinite(uid) || uid <= 0) return null;

    const userRows = await safeRows(
      pool,
      `SELECT id, email, role, status, created_at, updated_at, last_login_at,
              full_name, country, customer_class, account_type
         FROM users WHERE id = ? LIMIT 1`,
      [uid],
      []
    );
    const user = userRows[0];
    if (!user) return null;

    const safeUser = {
      id: Number(user.id),
      email: user.email,
      role: user.role,
      status: user.status,
      full_name: user.full_name || null,
      country: user.country || null,
      customer_class: user.customer_class || null,
      account_type: user.account_type || 'unknown',
      created_at: user.created_at,
      last_login_at: user.last_login_at || null,
    };

    const blockers = [];

    if (selfAdminUserId != null && String(selfAdminUserId) === String(uid)) {
      blockers.push({
        code: 'IS_SELF',
        message: 'A Super Admin cannot permanently delete their own account.',
      });
    }

    if (user.role === 'superAdmin') {
      blockers.push({
        code: 'IS_SUPERADMIN',
        message: 'Super Admin accounts cannot be permanently deleted via this tool.',
      });
    }

    const subscriptions = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM subscriptions WHERE user_id = ?`, [uid], 0
    );
    const vpnDevices = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM vpn_devices WHERE user_id = ?`, [uid], 0
    );
    const vpnWgPeers = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM vpn_wg_peers WHERE user_id = ?`, [uid], 0
    );
    const vpnWgPeersLive = await safeCount(
      pool,
      `SELECT COUNT(*) AS c FROM vpn_wg_peers
        WHERE user_id = ? AND status NOT IN ('revoked','failed')`,
      [uid], 0
    );
    const ordersTotal = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM orders WHERE user_id = ?`, [uid], 0
    );
    const ordersPaidOrApproved = await safeCount(
      pool,
      `SELECT COUNT(*) AS c FROM orders
        WHERE user_id = ? AND (status = 'approved' OR payment_status = 'verified')`,
      [uid], 0
    );
    const payments = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM payments WHERE user_id = ?`, [uid], 0
    );
    const provisioningJobs = await safeCount(
      pool,
      `SELECT COUNT(*) AS c FROM provisioning_jobs
        WHERE user_id = ? AND job_type NOT IN ('revoke_peer')`,
      [uid], 0
    );
    const provisioningJobResults = await safeCount(
      pool,
      `SELECT COUNT(*) AS c FROM provisioning_job_results pjr
         WHERE pjr.job_id IN (
           SELECT id FROM provisioning_jobs WHERE user_id = ? AND job_type NOT IN ('revoke_peer')
         )`,
      [uid], 0
    );
    const subscriptionAccessTokens = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM subscription_access_tokens WHERE user_id = ?`, [uid], 0
    );
    const referralCodes = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM referral_codes WHERE user_id = ?`, [uid], 0
    );
    const referralAttributionsAsReferrer = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM referral_attributions WHERE referrer_user_id = ?`, [uid], 0
    );
    const referralAttributionsAsReferred = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM referral_attributions WHERE referred_user_id = ?`, [uid], 0
    );
    const referralCommissionsTotal = await safeCount(
      pool,
      `SELECT COUNT(*) AS c FROM referral_commissions
        WHERE referrer_user_id = ? OR referred_user_id = ?`,
      [uid, uid], 0
    );
    const referralCommissionsPaidPending = await safeCount(
      pool,
      `SELECT COUNT(*) AS c FROM referral_commissions
        WHERE (referrer_user_id = ? OR referred_user_id = ?)
          AND status IN ('pending','paid')`,
      [uid, uid], 0
    );
    const receiptCleanupQueue = await safeCount(
      pool,
      `SELECT COUNT(*) AS c FROM receipt_cleanup_queue
        WHERE payment_id IN (SELECT id FROM payments WHERE user_id = ?)
           OR order_id IN (SELECT id FROM orders WHERE user_id = ?)`,
      [uid, uid], 0
    );
    const orderStatusHistory = await safeCount(
      pool,
      `SELECT COUNT(*) AS c FROM order_status_history
        WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)`,
      [uid], 0
    );

    const livePeerRows = await safeRows(
      pool,
      `SELECT p.id AS peerId, p.wg_peer_id AS wgPeerId, p.node_id AS nodeId,
              n.code AS nodeCode
         FROM vpn_wg_peers p
         LEFT JOIN vpn_nodes n ON n.id = p.node_id
        WHERE p.user_id = ? AND p.status NOT IN ('revoked','failed')
        ORDER BY p.id ASC`,
      [uid], []
    );
    const revocationsNeeded = livePeerRows.map((r) => ({
      peerId: Number(r.peerId),
      wgPeerId: r.wgPeerId,
      nodeId: r.nodeId ? Number(r.nodeId) : null,
      nodeCode: r.nodeCode || null,
    }));

    const blockingCommissionRows = await safeRows(
      pool,
      `SELECT rc.id AS commissionId, rc.qualifying_order_id AS qualifyingOrderId,
              rc.status AS commissionStatus,
              o.order_number AS orderNumber, o.status AS orderStatus
         FROM referral_commissions rc
         JOIN orders o ON o.id = rc.qualifying_order_id
        WHERE rc.status != 'voided'
          AND (rc.referrer_user_id = ? OR rc.referred_user_id = ? OR o.user_id = ?)`,
      [uid, uid, uid], []
    );

    const commissionQualifyingOrderIds = [];
    const commissionBlockerDetails = [];
    for (const r of blockingCommissionRows) {
      const qid = Number(r.qualifyingOrderId);
      if (!commissionQualifyingOrderIds.includes(qid)) {
        commissionQualifyingOrderIds.push(qid);
      }
      commissionBlockerDetails.push({
        commissionId: Number(r.commissionId),
        qualifyingOrderId: qid,
        orderNumber: r.orderNumber || null,
        orderStatus: r.orderStatus || null,
        commissionStatus: r.commissionStatus || null,
      });
    }
    if (commissionBlockerDetails.length > 0) {
      blockers.push({
        code: 'COMMISSION_LOCKS_ORDER',
        message:
          'One or more referral commissions reference orders owned by or attributed to this user via RESTRICT foreign key. Void the commissions first.',
        details: commissionBlockerDetails,
        commissionQualifyingOrderIds,
      });
    }

    const databaseDeletionOrder = [
      { table: 'subscription_access_tokens', where: `user_id = ${uid}` },
      { table: 'provisioning_job_results', where: `job_id IN (non-revoke provisioning_jobs for user)` },
      { table: 'provisioning_jobs', where: `user_id = ${uid}, job_type != 'revoke_peer', status not pending/processing` },
      { table: 'vpn_wg_peers', where: `user_id = ${uid}` },
      { table: 'vpn_devices', where: `user_id = ${uid}` },
      { table: 'subscriptions', where: `user_id = ${uid}` },
      { table: 'receipt_cleanup_queue', where: `payment_id IN (user payments) OR order_id IN (user orders)` },
      { table: 'payments', where: `user_id = ${uid}` },
      { table: 'order_status_history', where: `order_id IN (user orders)` },
      { table: 'referral_commissions', where: `referrer_user_id = ${uid} OR referred_user_id = ${uid}` },
      { table: 'orders', where: `user_id = ${uid}` },
      { table: 'referral_attributions', where: `referrer_user_id = ${uid} OR referred_user_id = ${uid}` },
      { table: 'referral_codes', where: `user_id = ${uid}` },
      { table: 'users', where: `id = ${uid}` },
    ];

    const warnings = [];
    if (vpnWgPeersLive > 0) {
      warnings.push({
        code: 'LIVE_PEERS_REQUIRE_REVOCATION',
        message: `${vpnWgPeersLive} live WireGuard peer(s) will be marked revoked and engine-instructed before DB rows are removed.`,
        count: vpnWgPeersLive,
      });
    }
    if (ordersPaidOrApproved > 0) {
      warnings.push({
        code: 'FINANCIAL_RECORDS_WILL_BE_DELETED',
        message: `${ordersPaidOrApproved} paid/approved order(s) will be permanently deleted along with financial trail.`,
        count: ordersPaidOrApproved,
      });
    }
    if (referralCommissionsPaidPending > 0) {
      warnings.push({
        code: 'REFERRAL_COMMISSIONS_INCLUDED',
        message: `${referralCommissionsPaidPending} pending/paid commission rows will be deleted.`,
        count: referralCommissionsPaidPending,
      });
    }

    return {
      user: safeUser,
      counts: {
        subscriptions,
        vpnDevices,
        vpnWgPeers,
        vpnWgPeersLive,
        orders: ordersTotal,
        ordersPaidOrApproved,
        payments,
        provisioningJobs,
        provisioningJobResults,
        subscriptionAccessTokens,
        referralCodes,
        referralAttributionsAsReferrer,
        referralAttributionsAsReferred,
        referralCommissionsTotal,
        referralCommissionsPaidPending,
        receiptCleanupQueue,
        orderStatusHistory,
      },
      blockers,
      revocationsNeeded,
      databaseDeletionOrder,
      warnings,
    };
  }

  // ----------------------------------------------------------------
  // 3. userHardDelete
  // ----------------------------------------------------------------
  async function userHardDelete(userId, { actorUserId, requireTestMarked = false } = {}) {
    const uid = Number(userId);
    if (!Number.isFinite(uid) || uid <= 0) {
      return { ok: false, reason: 'Invalid userId.' };
    }
    if (!actorUserId) {
      return { ok: false, reason: 'actorUserId is required.' };
    }

    const preview = await userDeletePreview(uid, { selfAdminUserId: actorUserId });
    if (!preview) {
      return { ok: false, reason: 'not_found' };
    }
    if (preview.blockers && preview.blockers.length > 0) {
      return { ok: false, blockers: preview.blockers };
    }
    if (requireTestMarked && preview.user.account_type !== 'test') {
      return {
        ok: false,
        blockers: [{
          code: 'NOT_MARKED_TEST',
          message: 'Cleanup deletion only allows users explicitly marked account_type=test.',
        }],
      };
    }

    const revokedPeerIds = [];
    for (const peer of preview.revocationsNeeded || []) {
      try {
        if (repos && repos.vpnWgPeers && typeof repos.vpnWgPeers.setStatus === 'function') {
          await repos.vpnWgPeers.setStatus(peer.peerId, 'revoked');
        } else {
          await pool.execute(
            `UPDATE vpn_wg_peers SET status='revoked', revoked_at=CURRENT_TIMESTAMP(6),
                    encrypted_profile_material=NULL, profile_material_version=0,
                    profile_material_generated_at=NULL, updated_at=CURRENT_TIMESTAMP(6)
              WHERE id = ?`,
            [peer.peerId]
          );
        }
        if (repos && repos.vpnWgPeers && typeof repos.vpnWgPeers.clearProfileMaterial === 'function') {
          await repos.vpnWgPeers.clearProfileMaterial(peer.peerId);
        }
        revokedPeerIds.push(Number(peer.peerId));
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
      }
    }

    let conn;
    try {
      conn = await pool.getConnection();
      try {
        await conn.beginTransaction();

        const deletedCounts = {};
        const inc = (key, n) => {
          deletedCounts[key] = (deletedCounts[key] || 0) + Number(n || 0);
        };

        {
          const [res] = await conn.execute(
            `DELETE IGNORE FROM subscription_access_tokens WHERE user_id = ?`,
            [uid]
          );
          inc('subscription_access_tokens', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(
            `DELETE IGNORE FROM provisioning_job_results
              WHERE job_id IN (
                SELECT id FROM provisioning_jobs
                 WHERE user_id = ? AND job_type NOT IN ('revoke_peer')
              )`,
            [uid]
          );
          inc('provisioning_job_results', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(
            `DELETE IGNORE FROM provisioning_jobs
              WHERE user_id = ?
                AND job_type NOT IN ('revoke_peer')
                AND status NOT IN ('pending','processing')`,
            [uid]
          );
          inc('provisioning_jobs', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(`DELETE IGNORE FROM vpn_wg_peers WHERE user_id = ?`, [uid]);
          inc('vpn_wg_peers', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(`DELETE IGNORE FROM vpn_devices WHERE user_id = ?`, [uid]);
          inc('vpn_devices', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(`DELETE IGNORE FROM subscriptions WHERE user_id = ?`, [uid]);
          inc('subscriptions', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(
            `DELETE IGNORE FROM receipt_cleanup_queue
              WHERE payment_id IN (SELECT id FROM payments WHERE user_id = ?)
                 OR order_id IN (SELECT id FROM orders WHERE user_id = ?)`,
            [uid, uid]
          );
          inc('receipt_cleanup_queue', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(`DELETE IGNORE FROM payments WHERE user_id = ?`, [uid]);
          inc('payments', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(
            `DELETE IGNORE FROM order_status_history
              WHERE order_id IN (SELECT id FROM orders WHERE user_id = ?)`,
            [uid]
          );
          inc('order_status_history', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(
            `DELETE IGNORE FROM referral_commissions
              WHERE (referrer_user_id = ? OR referred_user_id = ?)
                AND (qualifying_order_id IS NULL
                     OR qualifying_order_id IN (SELECT id FROM orders WHERE user_id = ?))`,
            [uid, uid, uid]
          );
          inc('referral_commissions', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(`DELETE IGNORE FROM orders WHERE user_id = ?`, [uid]);
          inc('orders', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(
            `DELETE IGNORE FROM referral_attributions
              WHERE referrer_user_id = ? OR referred_user_id = ?`,
            [uid, uid]
          );
          inc('referral_attributions', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(`DELETE IGNORE FROM referral_codes WHERE user_id = ?`, [uid]);
          inc('referral_codes', res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(`DELETE IGNORE FROM users WHERE id = ?`, [uid]);
          inc('users', res.affectedRows || 0);
        }

        const auditMeta = {
          deletedCounts,
          blockers: [],
          revokedPeerIds,
        };
        try {
          await conn.execute(
            `INSERT INTO audit_logs
                (event_type, actor_user_id, target_user_id, metadata, created_at)
               VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(6))`,
            [
              'ADMIN_USER_PERMANENTLY_DELETED',
              Number(actorUserId),
              uid,
              JSON.stringify(auditMeta),
            ]
          );
        } catch (auditErr) {
          if (!isMissingTableError(auditErr)) throw auditErr;
        }

        await conn.commit();

        return {
          ok: true,
          deletedCounts,
          revokedPeerIds,
        };
      } catch (txErr) {
        try { await conn.rollback(); } catch (_) { /* noop */ }
        throw txErr;
      }
    } catch (err) {
      return { ok: false, reason: String(err.message || err) };
    } finally {
      if (conn) {
        try { conn.release(); } catch (_) { /* noop */ }
      }
    }
  }

  // ----------------------------------------------------------------
  // 4. vpnPeerDeletePreview
  // ----------------------------------------------------------------
  async function vpnPeerDeletePreview(peerId) {
    const pid = Number(peerId);
    if (!Number.isFinite(pid) || pid <= 0) return null;

    const rows = await safeRows(
      pool,
      `SELECT p.id, p.wg_peer_id AS wgPeerId, p.device_id AS deviceId, p.user_id AS userId,
              p.subscription_id AS subscriptionId, p.node_id AS nodeId,
              p.status, p.peer_name AS peerName,
              d.device_name AS deviceName,
              u.email AS userEmail,
              s.status AS subscriptionStatus,
              n.code AS nodeCode, n.status AS nodeStatus
         FROM vpn_wg_peers p
         LEFT JOIN vpn_devices d ON d.id = p.device_id
         LEFT JOIN users u ON u.id = p.user_id
         LEFT JOIN subscriptions s ON s.id = p.subscription_id
         LEFT JOIN vpn_nodes n ON n.id = p.node_id
        WHERE p.id = ? LIMIT 1`,
      [pid],
      []
    );
    const r = rows[0];
    if (!r) return null;

    const jobWhere = `(
      j.wg_peer_id_snapshot = ?
      OR (j.device_id = ? AND j.user_id = ?
          AND j.job_type IN ('fetch_config','fetch_qrcode','create_peer','revoke_peer','disable_peer','enable_peer'))
    )`;

    const provisioningJobs = await safeCount(
      pool,
      `SELECT COUNT(*) AS c FROM provisioning_jobs j WHERE ${jobWhere}`,
      [r.wgPeerId || '', Number(r.deviceId) || 0, Number(r.userId) || 0],
      0
    );
    const provisioningJobResults = await safeCount(
      pool,
      `SELECT COUNT(*) AS c FROM provisioning_job_results pjr
        WHERE pjr.job_id IN (
          SELECT j.id FROM provisioning_jobs j WHERE ${jobWhere}
        )`,
      [r.wgPeerId || '', Number(r.deviceId) || 0, Number(r.userId) || 0],
      0
    );

    let cachedEncryptedProfileMaterialBytes = 0;
    try {
      const [[lenRow]] = await pool.execute(
        `SELECT LENGTH(encrypted_profile_material) AS len
           FROM vpn_wg_peers WHERE id = ? LIMIT 1`,
        [pid]
      );
      cachedEncryptedProfileMaterialBytes = Number(lenRow?.len || 0);
    } catch (err) {
      if (!isMissingTableError(err)) throw err;
    }

    const hasWgPeerId = !!(r.wgPeerId && String(r.wgPeerId).length > 0);
    const notRevokedOrFailed = r.status !== 'revoked' && r.status !== 'failed';
    const nodeActive = r.nodeStatus === 'active';
    const canDeleteFromEngine = hasWgPeerId && notRevokedOrFailed && nodeActive;

    const revocationsNeeded = [];
    if (notRevokedOrFailed) {
      revocationsNeeded.push({
        peerId: Number(r.id),
        wgPeerId: r.wgPeerId,
        nodeId: r.nodeId ? Number(r.nodeId) : null,
      });
    }

    return {
      peer: {
        id: Number(r.id),
        wgPeerId: r.wgPeerId,
        deviceId: r.deviceId ? Number(r.deviceId) : null,
        userId: r.userId ? Number(r.userId) : null,
        userEmail: r.userEmail || null,
        subscriptionId: r.subscriptionId ? Number(r.subscriptionId) : null,
        nodeId: r.nodeId ? Number(r.nodeId) : null,
        nodeCode: r.nodeCode || null,
        status: r.status,
        peerName: r.peerName || null,
      },
      counts: {
        provisioningJobs,
        provisioningJobResults,
        cachedEncryptedProfileMaterialBytes,
      },
      revocationsNeeded,
      canDeleteFromEngine,
    };
  }

  // ----------------------------------------------------------------
  // 5. vpnPeerHardDelete
  // ----------------------------------------------------------------
  async function vpnPeerHardDelete(peerId, { actorUserId }) {
    const pid = Number(peerId);
    if (!Number.isFinite(pid) || pid <= 0) {
      return { ok: false, reason: 'Invalid peerId.' };
    }
    if (!actorUserId) {
      return { ok: false, reason: 'actorUserId is required.' };
    }

    const preview = await vpnPeerDeletePreview(pid);
    if (!preview) {
      return { ok: false, reason: 'not_found' };
    }
    const peerInfo = preview.peer;

    if (preview.revocationsNeeded && preview.revocationsNeeded.length > 0) {
      try {
        if (repos && repos.vpnWgPeers && typeof repos.vpnWgPeers.setStatus === 'function') {
          await repos.vpnWgPeers.setStatus(pid, 'revoked');
        } else {
          await pool.execute(
            `UPDATE vpn_wg_peers SET status='revoked', revoked_at=CURRENT_TIMESTAMP(6),
                    encrypted_profile_material=NULL, profile_material_version=0,
                    profile_material_generated_at=NULL, updated_at=CURRENT_TIMESTAMP(6)
              WHERE id = ?`,
            [pid]
          );
        }
        if (repos && repos.vpnWgPeers && typeof repos.vpnWgPeers.clearProfileMaterial === 'function') {
          await repos.vpnWgPeers.clearProfileMaterial(pid);
        }
      } catch (err) {
        if (!isMissingTableError(err)) throw err;
      }
    }

    let conn;
    try {
      conn = await pool.getConnection();
      try {
        await conn.beginTransaction();

        const counts = {};

        const wgPeerIdForSnap = peerInfo.wgPeerId || '';
        const deviceId = peerInfo.deviceId || 0;
        const userId = peerInfo.userId || 0;
        const jobIdRows = await safeRows(
          conn,
          `SELECT j.id FROM provisioning_jobs j
            WHERE (j.wg_peer_id_snapshot = ?
               OR (j.device_id = ? AND j.user_id = ?
                   AND j.job_type IN ('fetch_config','fetch_qrcode','create_peer','revoke_peer','disable_peer','enable_peer')))
            ORDER BY j.id ASC`,
          [wgPeerIdForSnap, deviceId, userId],
          []
        );
        const jobIds = jobIdRows.map((r) => Number(r.id)).filter(Boolean);

        let deletedResults = 0;
        if (jobIds.length > 0) {
          const placeholders = jobIds.map(() => '?').join(',');
          const [res] = await conn.execute(
            `DELETE IGNORE FROM provisioning_job_results WHERE job_id IN (${placeholders})`,
            jobIds
          );
          deletedResults = Number(res.affectedRows || 0);
        }
        counts.provisioningJobResults = deletedResults;

        let deletedJobs = 0;
        if (jobIds.length > 0) {
          const placeholders = jobIds.map(() => '?').join(',');
          const [res] = await conn.execute(
            `DELETE IGNORE FROM provisioning_jobs WHERE id IN (${placeholders})`,
            jobIds
          );
          deletedJobs = Number(res.affectedRows || 0);
        }
        counts.provisioningJobs = deletedJobs;

        const [peerDel] = await conn.execute(
          `DELETE IGNORE FROM vpn_wg_peers WHERE id = ?`,
          [pid]
        );
        counts.vpnWgPeers = Number(peerDel.affectedRows || 0);

        const auditMeta = {
          counts,
          peer: {
            id: pid,
            wg_peer_id_prefix: prefix12(peerInfo.wgPeerId),
            device_id: peerInfo.deviceId || null,
            node_id: peerInfo.nodeId || null,
            user_id: peerInfo.userId || null,
          },
        };
        try {
          await conn.execute(
            `INSERT INTO audit_logs
              (event_type, actor_user_id, target_user_id, metadata, created_at)
             VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(6))`,
            [
              'ADMIN_VPN_PEER_PERMANENTLY_DELETED',
              Number(actorUserId),
              peerInfo.userId ? Number(peerInfo.userId) : null,
              JSON.stringify(auditMeta),
            ]
          );
        } catch (auditErr) {
          if (!isMissingTableError(auditErr)) throw auditErr;
        }

        await conn.commit();
        return { ok: true, counts };
      } catch (txErr) {
        try { await conn.rollback(); } catch (_) { /* noop */ }
        throw txErr;
      }
    } catch (err) {
      return { ok: false, reason: String(err.message || err) };
    } finally {
      if (conn) {
        try { conn.release(); } catch (_) { /* noop */ }
      }
    }
  }

  // ----------------------------------------------------------------
  // 6. orderDeletePreview
  // ----------------------------------------------------------------
  async function orderDeletePreview(orderId) {
    const oid = Number(orderId);
    if (!Number.isFinite(oid) || oid <= 0) return null;

    const rows = await safeRows(
      pool,
      `SELECT o.id, o.order_number AS orderNumber, o.status, o.payment_status AS paymentStatus,
              o.amount, o.currency, o.billing_period AS billingPeriod,
              o.created_at AS createdAt, o.user_id AS userId, o.subscription_id AS subscriptionId,
              p.code AS planCode,
              u.email AS userEmail
         FROM orders o
         JOIN plans p ON p.id = o.plan_id
         JOIN users u ON u.id = o.user_id
        WHERE o.id = ? LIMIT 1`,
      [oid],
      []
    );
    const base = rows[0];
    if (!base) return null;

    let dryRunFlag = null;
    try {
      const [[dryRow]] = await pool.execute(
        `SELECT dry_run AS dryRun FROM orders WHERE id = ? LIMIT 1`,
        [oid]
      );
      dryRunFlag = dryRow?.dryRun;
    } catch (_) {
      dryRunFlag = null;
    }

    const payments = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM payments WHERE order_id = ?`, [oid], 0
    );
    const statusHistoryEntries = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM order_status_history WHERE order_id = ?`, [oid], 0
    );
    const receiptCleanupQueueEntries = await safeCount(
      pool, `SELECT COUNT(*) AS c FROM receipt_cleanup_queue WHERE order_id = ?`, [oid], 0
    );
    const linkedSubscriptionCount = base.subscriptionId ? 1 : 0;

    const commissionRows = await safeRows(
      pool,
      `SELECT id FROM referral_commissions
        WHERE qualifying_order_id = ? AND status != 'voided'`,
      [oid],
      []
    );
    const qualifyingReferralCommissionIds = commissionRows.map((r) => Number(r.id));
    const referralCommissionBlocks = qualifyingReferralCommissionIds.length;

    const financialBlocker = base.status === 'approved' || base.paymentStatus === 'verified';
    const subscriptionGenerated = linkedSubscriptionCount > 0;
    const hasCommissionBlockers = qualifyingReferralCommissionIds.length > 0;

    let classification;
    if (hasCommissionBlockers) {
      classification = 'needs_commission_void_first';
    } else if (subscriptionGenerated) {
      classification = 'subscription_generated_refuse_normal_delete';
    } else if (financialBlocker) {
      classification = 'financial_requires_guarded_action';
    } else {
      classification = 'freely_deletable';
    }

    const email = String(base.userEmail || '');
    const matchesPattern =
      /(@phase2\.stea\.local|stea-phase1-test\+|accept-real-|accept-dry-)/i.test(email);
    const dryRunFromOrder =
      dryRunFlag === 1 || dryRunFlag === true || String(dryRunFlag) === '1';
    const isTestPattern = matchesPattern || dryRunFromOrder;

    const financialRetentionWarning =
      classification === 'financial_requires_guarded_action';

    const blockers = [];
    if (hasCommissionBlockers) {
      blockers.push({
        code: 'REFERRAL_COMMISSION_NOT_VOIDED',
        commissionIds: qualifyingReferralCommissionIds,
        message:
          'One or more non-voided referral commissions reference this qualifying order. Void them first.',
      });
    }

    const dryRun = dryRunFromOrder;

    return {
      order: {
        id: Number(base.id),
        orderNumber: base.orderNumber,
        status: base.status,
        paymentStatus: base.paymentStatus,
        amount: base.amount,
        currency: base.currency,
        planCode: base.planCode,
        billingPeriod: base.billingPeriod,
        createdAt: base.createdAt,
        userId: Number(base.userId),
        userEmail: base.userEmail,
        subscriptionGeneratedId: base.subscriptionId ? Number(base.subscriptionId) : null,
        qualifyingReferralCommissionIds,
        dryRun,
        isTestPattern,
      },
      counts: {
        payments,
        statusHistoryEntries,
        receiptCleanupQueueEntries,
        linkedSubscriptionCount,
        referralCommissionBlocks,
      },
      classification,
      financialRetentionWarning,
      blockers,
    };
  }

  // ----------------------------------------------------------------
  // 7. orderHardDelete
  // ----------------------------------------------------------------
  async function orderHardDelete(orderId, { actorUserId, forceGuarded = false } = {}) {
    const oid = Number(orderId);
    if (!Number.isFinite(oid) || oid <= 0) {
      return { ok: false, reason: 'Invalid orderId.' };
    }
    if (!actorUserId) {
      return { ok: false, reason: 'actorUserId is required.' };
    }

    const preview = await orderDeletePreview(oid);
    if (!preview) {
      return { ok: false, reason: 'not_found' };
    }
    const classification = preview.classification;

    if (
      classification === 'needs_commission_void_first' ||
      classification === 'subscription_generated_refuse_normal_delete'
    ) {
      return { ok: false, blockers: preview.blockers };
    }
    if (classification === 'financial_requires_guarded_action' && forceGuarded !== true) {
      return {
        ok: false,
        blockers: [
          {
            code: 'FINANCIAL_RECORDS_REQUIRE_FORCE_GUARD',
            message:
              'Approved financial records should normally be retained. Confirm via forceGuarded=true.',
          },
        ],
      };
    }

    let conn;
    try {
      conn = await pool.getConnection();
      try {
        await conn.beginTransaction();

        const counts = {};

        {
          const [res] = await conn.execute(
            `DELETE IGNORE FROM receipt_cleanup_queue
              WHERE order_id = ? OR payment_id IN (SELECT id FROM payments WHERE order_id = ?)`,
            [oid, oid]
          );
          counts.receiptCleanupQueue = Number(res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(`DELETE IGNORE FROM payments WHERE order_id = ?`, [oid]);
          counts.payments = Number(res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(
            `DELETE IGNORE FROM order_status_history WHERE order_id = ?`,
            [oid]
          );
          counts.orderStatusHistory = Number(res.affectedRows || 0);
        }

        if (preview.counts.referralCommissionBlocks > 0) {
          const [res] = await conn.execute(
            `DELETE IGNORE FROM referral_commissions WHERE qualifying_order_id = ?`,
            [oid]
          );
          counts.referralCommissions = Number(res.affectedRows || 0);
        }

        {
          const [res] = await conn.execute(`DELETE IGNORE FROM orders WHERE id = ?`, [oid]);
          counts.orders = Number(res.affectedRows || 0);
        }

        const orderNum = String(preview.order.orderNumber || '');
        const orderNumberPrefix = orderNum.length > 12 ? orderNum.slice(0, 12) : orderNum;
        const auditMeta = {
          orderId: oid,
          orderNumberPrefix,
          counts,
          classification,
          forceGuarded: !!forceGuarded,
          userId: preview.order.userId,
          dryRun: !!preview.order.dryRun,
        };
        try {
          await conn.execute(
            `INSERT INTO audit_logs
              (event_type, actor_user_id, target_user_id, metadata, created_at)
             VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP(6))`,
            [
              'ADMIN_ORDER_PERMANENTLY_DELETED',
              Number(actorUserId),
              Number(preview.order.userId),
              JSON.stringify(auditMeta),
            ]
          );
        } catch (auditErr) {
          if (!isMissingTableError(auditErr)) throw auditErr;
        }

        await conn.commit();
        return { ok: true, counts, classification };
      } catch (txErr) {
        try { await conn.rollback(); } catch (_) { /* noop */ }
        throw txErr;
      }
    } catch (err) {
      return { ok: false, reason: String(err.message || err) };
    } finally {
      if (conn) {
        try { conn.release(); } catch (_) { /* noop */ }
      }
    }
  }

  // ----------------------------------------------------------------
  // 8. provisioningJobsPreviewCleanup
  // ----------------------------------------------------------------
  async function provisioningJobsPreviewCleanup({
    statuses = null,
    ids = null,
    excludePendingProcessing = true,
  } = {}) {
    const statusArr = splitCsvOrArray(statuses);
    const idsArr = splitCsvOrArray(ids)?.map((s) => Number(s)).filter((n) => Number.isFinite(n));

    const whereParts = [];
    const params = [];

    if (idsArr && idsArr.length > 0) {
      const placeholders = idsArr.map(() => '?').join(',');
      whereParts.push(`id IN (${placeholders})`);
      params.push(...idsArr);
    }
    if (statusArr && statusArr.length > 0) {
      const placeholders = statusArr.map(() => '?').join(',');
      whereParts.push(`status IN (${placeholders})`);
      params.push(...statusArr);
    }

    const whereClause = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';

    let rows = [];
    try {
      const [r] = await pool.execute(
        `SELECT id, status FROM provisioning_jobs ${whereClause} ORDER BY id ASC`,
        params
      );
      rows = Array.isArray(r) ? r : [];
    } catch (err) {
      if (!isMissingTableError(err)) throw err;
      rows = [];
    }

    const byStatus = {
      pending: 0,
      processing: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
      other: 0,
    };
    let protectedCount = 0;
    const deletableIds = [];

    for (const row of rows) {
      const s = String(row.status || '').toLowerCase();
      if (s === 'pending') byStatus.pending++;
      else if (s === 'processing') byStatus.processing++;
      else if (s === 'completed') byStatus.completed++;
      else if (s === 'failed') byStatus.failed++;
      else if (s === 'cancelled') byStatus.cancelled++;
      else byStatus.other++;

      const isProtected = excludePendingProcessing && (s === 'pending' || s === 'processing');
      if (isProtected) {
        protectedCount++;
      } else {
        deletableIds.push(Number(row.id));
      }
    }

    return {
      totalMatches: rows.length,
      protectedCount,
      byStatus,
      ids: deletableIds,
    };
  }

  // ----------------------------------------------------------------
  // 9. provisioningJobsCleanupByIds
  // ----------------------------------------------------------------
  async function provisioningJobsCleanupByIds({ ids, actorUserId, scope = 'list' }) {
    if (!actorUserId) {
      return { ok: false, reason: 'actorUserId is required.' };
    }
    const idsArr = splitCsvOrArray(ids)?.map((s) => Number(s)).filter((n) => Number.isFinite(n));
    if (!idsArr || idsArr.length === 0) {
      return {
        ok: true,
        deletedJobCount: 0,
        deletedResultCount: 0,
        deletedIds: [],
        protectedSkipped: 0,
      };
    }

    const preview = await provisioningJobsPreviewCleanup({ ids: idsArr });
    const deletable = preview.ids;
    const protectedSkipped = preview.protectedCount;

    if (deletable.length === 0) {
      return {
        ok: true,
        deletedJobCount: 0,
        deletedResultCount: 0,
        deletedIds: [],
        protectedSkipped,
      };
    }

    let conn;
    try {
      conn = await pool.getConnection();
      try {
        await conn.beginTransaction();

        const placeholders = deletable.map(() => '?').join(',');

        const [resR] = await conn.execute(
          `DELETE IGNORE FROM provisioning_job_results WHERE job_id IN (${placeholders})`,
          deletable
        );
        const deletedResultCount = Number(resR.affectedRows || 0);

        const [resJ] = await conn.execute(
          `DELETE IGNORE FROM provisioning_jobs WHERE id IN (${placeholders})`,
          deletable
        );
        const deletedJobCount = Number(resJ.affectedRows || 0);

        const totalDeleted = deletedJobCount + deletedResultCount;
        let sampleIds;
        if (deletable.length > 50) {
          sampleIds = deletable.slice(0, 20).concat(deletable.slice(-20));
        } else {
          sampleIds = deletable;
        }

        const auditMeta = {
          scope,
          deletedJobCount,
          deletedResultCount,
          deletedIds: sampleIds,
          totalDeleted,
          protectedSkipped,
        };
        try {
          await conn.execute(
            `INSERT INTO audit_logs
              (event_type, actor_user_id, target_user_id, metadata, created_at)
             VALUES (?, ?, NULL, ?, CURRENT_TIMESTAMP(6))`,
            [
              'ADMIN_PROVISIONING_JOB_DELETED',
              Number(actorUserId),
              JSON.stringify(auditMeta),
            ]
          );
        } catch (auditErr) {
          if (!isMissingTableError(auditErr)) throw auditErr;
        }

        await conn.commit();

        return {
          ok: true,
          deletedJobCount,
          deletedResultCount,
          deletedIds: deletable,
          protectedSkipped,
        };
      } catch (txErr) {
        try { await conn.rollback(); } catch (_) { /* noop */ }
        throw txErr;
      }
    } catch (err) {
      return { ok: false, reason: String(err.message || err) };
    } finally {
      if (conn) {
        try { conn.release(); } catch (_) { /* noop */ }
      }
    }
  }

  // ----------------------------------------------------------------
  // 10. cleanupCandidates.listPotentialTestUsers
  // ----------------------------------------------------------------
  function buildEmailLikeClauses(patterns) {
    const pats = Array.isArray(patterns) && patterns.length > 0
      ? patterns
      : DEFAULT_TEST_PATTERNS;
    return pats.map((p) => `%${String(p).replace(/^%|%$/g, '')}%`);
  }

  async function listPotentialTestUsers({ patterns = null, limit = 200 } = {}) {
    const likes = buildEmailLikeClauses(patterns);
    const whereClauses = likes.map(() => `u.email LIKE ?`).join(' OR ');
    const lim = Math.max(1, Math.min(500, Number(limit) || 200));

    const sql = `
      SELECT u.id, u.email, u.role, u.status, u.created_at, u.last_login_at,
             u.full_name, u.country, u.customer_class, u.account_type,
             COALESCE(subq.subscriptions_active_count, 0) AS subscriptions_active_count,
             COALESCE(oq.orders_count, 0) AS orders_count,
             COALESCE(pq.vpn_peers_count, 0) AS vpn_peers_count,
             COALESCE(jq.jobs_count, 0) AS jobs_count
        FROM users u
        LEFT JOIN (
          SELECT user_id, COUNT(*) AS subscriptions_active_count
            FROM subscriptions
           WHERE status IN ('active','exhausted','expired','suspended')
           GROUP BY user_id
        ) subq ON subq.user_id = u.id
        LEFT JOIN (
          SELECT user_id, COUNT(*) AS orders_count FROM orders GROUP BY user_id
        ) oq ON oq.user_id = u.id
        LEFT JOIN (
          SELECT user_id, COUNT(*) AS vpn_peers_count FROM vpn_wg_peers GROUP BY user_id
        ) pq ON pq.user_id = u.id
        LEFT JOIN (
          SELECT user_id, COUNT(*) AS jobs_count FROM provisioning_jobs GROUP BY user_id
        ) jq ON jq.user_id = u.id
       WHERE (${whereClauses})
       ORDER BY u.created_at DESC
       LIMIT ${lim}
    `;

    try {
      const [rows] = await pool.query(sql, likes);
      return Array.isArray(rows)
        ? rows.map((row) => ({ ...row, ...classifyEvidence(row), reason: classifyEvidence(row).reasons.join('; ') }))
        : [];
    } catch (err) {
      if (isMissingTableError(err)) return [];
      throw err;
    }
  }

  // ----------------------------------------------------------------
  // 11. cleanupCandidates.listPotentialTestVpnClients
  // ----------------------------------------------------------------
  async function listPotentialTestVpnClients({ userIds = null, patterns = null, limit = 200 } = {}) {
    const params = [];
    const where = [];

    const userIdArr = splitCsvOrArray(userIds)?.map((s) => Number(s)).filter((n) => Number.isFinite(n));
    if (userIdArr && userIdArr.length > 0) {
      const ph = userIdArr.map(() => '?').join(',');
      where.push(`p.user_id IN (${ph})`);
      params.push(...userIdArr);
    }

    const likes = buildEmailLikeClauses(patterns);
    if (likes.length > 0) {
      const emailClause = likes.map(() => `u.email LIKE ?`).join(' OR ');
      where.push(`(${emailClause})`);
      params.push(...likes);
    }

    const whereClause = where.length ? `WHERE ${where.join(' OR ')}` : '';
    const lim = Math.max(1, Math.min(500, Number(limit) || 200));

    const sql = `
      SELECT p.id AS peerId, p.wg_peer_id AS wgPeerId, p.status, p.peer_name AS peerName,
             p.user_id AS userId, u.email AS userEmail, u.account_type AS accountType,
             p.device_id AS deviceId, d.device_name AS deviceName,
             p.subscription_id AS subscriptionId, pl.code AS planCode,
             n.code AS nodeCode, p.created_at AS createdAt
        FROM vpn_wg_peers p
        LEFT JOIN users u ON u.id = p.user_id
        LEFT JOIN vpn_devices d ON d.id = p.device_id
        LEFT JOIN subscriptions s ON s.id = p.subscription_id
        LEFT JOIN plans pl ON pl.id = s.plan_id
        LEFT JOIN vpn_nodes n ON n.id = p.node_id
       ${whereClause}
       ORDER BY p.id DESC
       LIMIT ${lim}
    `;

    try {
      const [rows] = await pool.query(sql, params);
      return Array.isArray(rows)
        ? rows.map((row) => {
            const evidence = classifyEvidence({
              ...row,
              email: row.userEmail,
              account_type: row.accountType,
              peer_name: row.peerName,
              device_name: row.deviceName,
            });
            const protectedInfra = PROTECTED_INFRA_PEER_NAMES.includes(String(row.peerName || row.deviceName || '').toUpperCase());
            return {
              ...row,
              classification: protectedInfra ? 'TEST' : evidence.classification,
              protected: protectedInfra,
              reason: protectedInfra
                ? 'Protected infrastructure test peer; do not delete until real Korea phone test passes'
                : evidence.reasons.join('; '),
            };
          })
        : [];
    } catch (err) {
      if (isMissingTableError(err)) return [];
      throw err;
    }
  }

  // ----------------------------------------------------------------
  // 12. cleanupCandidates.listRejectedTestOrders
  // ----------------------------------------------------------------
  async function listRejectedTestOrders({ userIds = null, dryRunOnly = false, limit = 200 } = {}) {
    const params = [];
    const where = [];

    where.push(`o.status IN ('rejected','cancelled','expired','pending_payment')`);
    where.push(`(o.payment_status = 'unpaid' OR o.payment_status = 'rejected')`);

    const userIdArr = splitCsvOrArray(userIds)?.map((s) => Number(s)).filter((n) => Number.isFinite(n));
    if (userIdArr && userIdArr.length > 0) {
      const ph = userIdArr.map(() => '?').join(',');
      where.push(`o.user_id IN (${ph})`);
      params.push(...userIdArr);
    } else {
      const likes = buildEmailLikeClauses(null);
      const emailClause = likes.map(() => `u.email LIKE ?`).join(' OR ');
      where.push(`(${emailClause})`);
      params.push(...likes);
    }

    let dryRunSelect = 'NULL AS dryRun';
    let hasDryRunColumn = false;
    try {
      await pool.execute(`SELECT dry_run FROM orders LIMIT 1`);
      hasDryRunColumn = true;
      dryRunSelect = 'o.dry_run AS dryRun';
      if (dryRunOnly) {
        where.push(`o.dry_run = 1`);
      }
    } catch (_) {
      if (dryRunOnly) {
        return [];
      }
    }

    const whereClause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const lim = Math.max(1, Math.min(500, Number(limit) || 200));

    const sql = `
      SELECT o.id, o.order_number AS orderNumber, o.status,
             o.payment_status AS paymentStatus, o.amount, o.currency,
             p.code AS planCode, o.billing_period AS billingPeriod,
             o.created_at AS createdAt, o.user_id AS userId, u.email AS userEmail, u.account_type AS accountType,
             o.subscription_id AS subscriptionId,
             ${dryRunSelect},
             u.email AS _email_for_pattern
        FROM orders o
        JOIN plans p ON p.id = o.plan_id
        JOIN users u ON u.id = o.user_id
       ${whereClause}
       ORDER BY o.id DESC
       LIMIT ${lim}
    `;

    let rows = [];
    try {
      const [r] = await pool.query(sql, params);
      rows = Array.isArray(r) ? r : [];
    } catch (err) {
      if (isMissingTableError(err)) return [];
      throw err;
    }

    return rows.map((row) => {
      const email = String(row._email_for_pattern || row.userEmail || '');
      const matchesPattern =
        /(@phase2\.stea\.local|stea-phase1-test\+|accept-real-|accept-dry-)/i.test(email);
      const dryRowVal = hasDryRunColumn
        ? (row.dryRun === 1 || row.dryRun === true || String(row.dryRun) === '1')
        : false;
      const { _email_for_pattern, ...rest } = row;
      return {
        ...rest,
        dryRun: dryRowVal,
        isTestPattern: matchesPattern || dryRowVal,
        ...classifyEvidence({
          ...rest,
          email: row.userEmail,
          account_type: row.accountType,
          dryRun: dryRowVal,
        }),
      };
    });
  }

  async function classificationReport({ limit = 500 } = {}) {
    const lim = Math.max(1, Math.min(1000, Number(limit) || 500));
    const rows = await safeRows(
      pool,
      `SELECT u.id, u.email, u.role, u.status, u.created_at, u.last_login_at,
              u.full_name, u.country, u.customer_class, u.account_type,
              s.id AS subscription_id, s.status AS subscription_status,
              s.billing_period AS subscription_billing_period, s.expires_at AS subscription_expires_at,
              o.id AS order_id, o.order_number, o.status AS order_status,
              o.payment_status, o.billing_period, o.amount, o.currency,
              pay.id AS payment_id, pay.status AS payment_status_row,
              d.id AS device_id, d.device_name, d.status AS device_status,
              p.id AS peer_id, p.peer_name, p.status AS peer_status,
              p.wg_peer_id, n.code AS node_code,
              j.id AS job_id, j.job_type, j.status AS job_status
         FROM users u
         LEFT JOIN subscriptions s ON s.user_id = u.id
         LEFT JOIN orders o ON o.user_id = u.id
         LEFT JOIN payments pay ON pay.user_id = u.id
         LEFT JOIN vpn_devices d ON d.user_id = u.id
         LEFT JOIN vpn_wg_peers p ON p.user_id = u.id
         LEFT JOIN vpn_nodes n ON n.id = p.node_id
         LEFT JOIN provisioning_jobs j ON j.user_id = u.id
        ORDER BY u.id DESC
        LIMIT ${lim}`,
      [],
      []
    );

    const byUser = new Map();
    for (const row of rows) {
      const id = Number(row.id);
      if (!byUser.has(id)) {
        const evidence = classifyEvidence(row);
        byUser.set(id, {
          user: {
            id,
            email: row.email,
            name: row.full_name || null,
            role: row.role,
            status: row.status,
            account_type: row.account_type || 'unknown',
            created_at: row.created_at,
          },
          classification: evidence.classification,
          reasons: evidence.reasons,
          subscriptions: new Map(),
          trials: new Map(),
          devices: new Map(),
          peers: new Map(),
          payments: new Map(),
          provisioningJobs: new Map(),
        });
      }
      const entry = byUser.get(id);
      const mergeEvidence = classifyEvidence(row);
      entry.reasons = uniqueReasons(entry.reasons.concat(mergeEvidence.reasons));
      if (mergeEvidence.classification === 'TEST' && entry.classification !== 'REAL') entry.classification = 'TEST';
      if (row.subscription_id) {
        const sub = { id: Number(row.subscription_id), status: row.subscription_status, billingPeriod: row.subscription_billing_period, expiresAt: row.subscription_expires_at };
        entry.subscriptions.set(sub.id, sub);
        if (sub.billingPeriod === 'trial') entry.trials.set(sub.id, sub);
      }
      if (row.device_id) entry.devices.set(Number(row.device_id), { id: Number(row.device_id), name: row.device_name, status: row.device_status });
      if (row.peer_id) {
        const protectedInfra = PROTECTED_INFRA_PEER_NAMES.includes(String(row.peer_name || row.device_name || '').toUpperCase());
        entry.peers.set(Number(row.peer_id), {
          id: Number(row.peer_id),
          peerName: row.peer_name,
          status: row.peer_status,
          nodeCode: row.node_code || null,
          wgPeerIdPrefix: prefix12(row.wg_peer_id),
          protected: protectedInfra,
        });
        if (protectedInfra) {
          entry.classification = 'TEST';
          entry.reasons = uniqueReasons(entry.reasons.concat(['Protected infrastructure test peer; preserve temporarily']));
        }
      }
      if (row.payment_id) entry.payments.set(Number(row.payment_id), { id: Number(row.payment_id), status: row.payment_status_row, orderId: row.order_id ? Number(row.order_id) : null });
      if (row.job_id) entry.provisioningJobs.set(Number(row.job_id), { id: Number(row.job_id), type: row.job_type, status: row.job_status });
    }

    const users = Array.from(byUser.values()).map((entry) => ({
      ...entry,
      subscriptions: Array.from(entry.subscriptions.values()),
      trials: Array.from(entry.trials.values()),
      devices: Array.from(entry.devices.values()),
      peers: Array.from(entry.peers.values()),
      payments: Array.from(entry.payments.values()),
      provisioningJobs: Array.from(entry.provisioningJobs.values()),
      deletionAllowed: entry.classification === 'TEST' && entry.user.account_type === 'test',
    }));
    const counts = users.reduce((acc, item) => {
      const key = item.classification === 'TEST' ? 'test' : item.classification === 'UNCERTAIN' ? 'uncertain' : 'real';
      acc[key] += 1;
      return acc;
    }, { real: 0, test: 0, uncertain: 0 });
    return { counts, users };
  }

  // ================================================================
  // Return the public API
  // ================================================================
  return {
    duplicateOrderDetector: {
      groupOrders,
      findGroups,
    },
    userDeletePreview,
    userHardDelete,
    vpnPeerDeletePreview,
    vpnPeerHardDelete,
    orderDeletePreview,
    orderHardDelete,
    provisioningJobsPreviewCleanup,
    provisioningJobsCleanupByIds,
    cleanupCandidates: {
      listPotentialTestUsers,
      listPotentialTestVpnClients,
      listRejectedTestOrders,
      classificationReport,
    },
  };
};
