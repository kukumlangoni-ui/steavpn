function createRepositories(pool) {
  const users = {
    async findByEmail(email) {
      const [rows] = await pool.execute(
        `SELECT id, email, password_hash, role, status, auth_version,
                must_change_password,
                created_at, updated_at, last_login_at
           FROM users WHERE email = ? LIMIT 1`,
        [email]
      );
      return rows[0] || null;
    },
    async findById(id) {
      const [rows] = await pool.execute(
        `SELECT id, email, password_hash, role, status, auth_version,
                must_change_password,
                created_at, updated_at, last_login_at
           FROM users WHERE id = ? LIMIT 1`,
        [id]
      );
      return rows[0] || null;
    },
    async createCustomer(email, passwordHash) {
      const [res] = await pool.execute(
        `INSERT INTO users (email, password_hash, role, status, auth_version)
         VALUES (?, ?, 'customer', 'active', 1)`,
        [email, passwordHash]
      );
      return this.findById(res.insertId);
    },
    async recordLogin(id) {
      await pool.execute('UPDATE users SET last_login_at = CURRENT_TIMESTAMP(6) WHERE id = ?', [id]);
    },
    async changePassword(id, passwordHash) {
      await pool.execute(
        `UPDATE users
            SET password_hash = ?,
                must_change_password = 0,
                auth_version = auth_version + 1,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [passwordHash, id]
      );
      return this.findById(id);
    },
    async list(limit = 50, offset = 0) {
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 50));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      const [rows] = await pool.query(
        `SELECT u.id, u.email, NULL AS phone, u.role, u.status, u.created_at, u.last_login_at,
                s.id AS subscription_id, s.status AS subscription_status,
                s.expires_at AS expiry_date, s.bandwidth_limit_gb, s.bandwidth_used_gb,
                p.name AS plan_name, p.code AS plan_code
           FROM users u
           LEFT JOIN subscriptions s ON s.user_id = u.id AND s.status = 'active'
           LEFT JOIN plans p ON s.plan_id = p.id
          ORDER BY u.id DESC LIMIT ${lim} OFFSET ${off}`
      );
      return rows;
    },
    async getDetailForAdmin(id) {
      const [[user]] = await pool.execute(
        `SELECT id, email, NULL AS phone, role, status, created_at, updated_at, last_login_at
           FROM users WHERE id = ? LIMIT 1`,
        [id]
      );
      if (!user) return null;
      const [subscriptions] = await pool.execute(
        `SELECT s.*, p.name AS plan_name, p.code AS plan_code, p.bandwidth_limit_gb AS plan_bandwidth_limit_gb
           FROM subscriptions s
           JOIN plans p ON s.plan_id = p.id
          WHERE s.user_id = ?
          ORDER BY s.id DESC`,
        [id]
      );
      const [orders] = await pool.execute(
        `SELECT o.*, p.name AS plan_name, p.code AS plan_code, u.email AS user_email,
                pay.id AS payment_id, pay.status AS payment_status, pay.payer_name,
                pay.payment_reference, pay.proof_storage_path
           FROM orders o
           JOIN plans p ON o.plan_id = p.id
           JOIN users u ON o.user_id = u.id
           LEFT JOIN payments pay ON pay.order_id = o.id
          WHERE o.user_id = ?
          ORDER BY o.id DESC LIMIT 50`,
        [id]
      );
      const [devices] = await pool.execute(
        `SELECT * FROM vpn_devices WHERE user_id = ? ORDER BY id DESC`,
        [id]
      );
      const [provisioningJobs] = await pool.execute(
        `SELECT j.*, u.email AS user_email
           FROM provisioning_jobs j
           JOIN users u ON j.user_id = u.id
          WHERE j.user_id = ?
          ORDER BY j.id DESC`,
        [id]
      );
      return { user, subscriptions, orders, devices, provisioningJobs };
    },
  };

  const PLAN_COLS = `id, code, name, description, short_description, bandwidth_limit_gb, max_devices,
         monthly_price, quarterly_price, yearly_price, currency,
         is_trial, trial_days, featured, badge_text, is_active, sort_order, archived_at, created_at, updated_at`;

  const plans = {
    async listActive() {
      const [rows] = await pool.execute(
        `SELECT ${PLAN_COLS} FROM plans
          WHERE is_active = 1 AND archived_at IS NULL ORDER BY sort_order ASC, id ASC`
      );
      return rows;
    },
    async listAll() {
      const [rows] = await pool.execute(
        `SELECT ${PLAN_COLS} FROM plans ORDER BY sort_order ASC, id ASC`
      );
      return rows;
    },
    async findByCode(code) {
      const [rows] = await pool.execute(
        `SELECT ${PLAN_COLS} FROM plans WHERE code = ? LIMIT 1`,
        [code]
      );
      return rows[0] || null;
    },
    async findById(id) {
      const [rows] = await pool.execute(
        `SELECT ${PLAN_COLS} FROM plans WHERE id = ? LIMIT 1`,
        [id]
      );
      return rows[0] || null;
    },
    async create(data) {
      const [res] = await pool.execute(
        `INSERT INTO plans (code, name, description, short_description, bandwidth_limit_gb, max_devices,
            monthly_price, quarterly_price, yearly_price, currency, is_trial, trial_days, featured, badge_text, is_active, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.code, data.name, data.description || null, data.shortDescription || null,
          data.bandwidthLimitGb || 0, data.maxDevices || 0,
          data.monthlyPrice || 0, data.quarterlyPrice || 0, data.yearlyPrice || 0,
          data.currency || 'CNY', data.isTrial ? 1 : 0, data.trialDays || 0,
          data.featured ? 1 : 0, data.badgeText || null,
          data.isActive === false ? 0 : 1, data.sortOrder || 0,
        ]
      );
      return this.findById(res.insertId);
    },
    async update(id, fields) {
      const cols = [];
      const params = [];
      const fieldMap = {
        name: 'name', description: 'description', shortDescription: 'short_description',
        bandwidthLimitGb: 'bandwidth_limit_gb', maxDevices: 'max_devices',
        monthlyPrice: 'monthly_price', quarterlyPrice: 'quarterly_price', yearlyPrice: 'yearly_price',
        currency: 'currency', isTrial: 'is_trial', trialDays: 'trial_days',
        featured: 'featured', badgeText: 'badge_text', isActive: 'is_active', sortOrder: 'sort_order',
      };
      for (const [key, value] of Object.entries(fields)) {
        const col = fieldMap[key];
        if (!col) continue;
        cols.push(`${col} = ?`);
        if (typeof value === 'boolean') params.push(value ? 1 : 0);
        else if (value === null) params.push(null);
        else params.push(value);
      }
      if (cols.length === 0) return this.findById(id);
      params.push(id);
      await pool.execute(`UPDATE plans SET ${cols.join(', ')} WHERE id = ?`, params);
      return this.findById(id);
    },
    async setActive(id, active) {
      await pool.execute(`UPDATE plans SET is_active = ? WHERE id = ?`, [active ? 1 : 0, id]);
      return this.findById(id);
    },
    async archive(id) {
      await pool.execute(`UPDATE plans SET archived_at = CURRENT_TIMESTAMP(6), is_active = 0 WHERE id = ?`, [id]);
      return this.findById(id);
    },
    async hasOrders(planId) {
      const [[row]] = await pool.execute(
        `SELECT COUNT(*) AS c FROM orders WHERE plan_id = ?`, [planId]
      );
      return row.c > 0;
    },
  };

  const orders = {
    async create({ orderNumber, userId, planId, billingPeriod, amount, currency = 'CNY', customerNote = null,
                   planNameSnapshot = null, planCodeSnapshot = null, bandwidthGbSnapshot = null,
                   maxDevicesSnapshot = null, baseAmount = null, baseCurrency = null,
                   exchangeRate = null, countryCode = null, pricingVersion = 'legacy' }) {
      const [res] = await pool.execute(
        `INSERT INTO orders (order_number, user_id, plan_id, plan_name_snapshot, plan_code_snapshot,
            bandwidth_gb_snapshot, max_devices_snapshot, billing_period, amount, currency,
            base_amount, base_currency, exchange_rate, country_code, pricing_version,
            status, payment_status, customer_note)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_payment', 'unpaid', ?)`,
        [orderNumber, userId, planId, planNameSnapshot, planCodeSnapshot,
         bandwidthGbSnapshot, maxDevicesSnapshot, billingPeriod, amount, currency,
         baseAmount, baseCurrency, exchangeRate, countryCode, pricingVersion,
         customerNote]
      );
      return this.findById(res.insertId);
    },
    async findById(id) {
      const [rows] = await pool.execute(
        `SELECT o.*, p.name AS plan_name, p.code AS plan_code, u.email AS user_email
           FROM orders o
           JOIN plans p ON o.plan_id = p.id
           JOIN users u ON o.user_id = u.id
          WHERE o.id = ? LIMIT 1`,
        [id]
      );
      return rows[0] || null;
    },
    async findByNumber(orderNumber) {
      const [rows] = await pool.execute(
        `SELECT o.*, p.name AS plan_name, p.code AS plan_code, u.email AS user_email
           FROM orders o
           JOIN plans p ON o.plan_id = p.id
           JOIN users u ON o.user_id = u.id
          WHERE o.order_number = ? LIMIT 1`,
        [orderNumber]
      );
      return rows[0] || null;
    },
    async listByUser(userId) {
      const [rows] = await pool.execute(
        `SELECT o.*, p.name AS plan_name, p.code AS plan_code
           FROM orders o
           JOIN plans p ON o.plan_id = p.id
          WHERE o.user_id = ?
          ORDER BY o.id DESC`,
        [userId]
      );
      return rows;
    },
    async listAll({ status = null, search = null, limit = 50, offset = 0 } = {}) {
      let query = `SELECT o.*, p.name AS plan_name, p.code AS plan_code, u.email AS user_email,
                          pay.id AS payment_id, pay.provider AS payment_provider, pay.method AS payment_method,
                          pay.external_payment_id, pay.external_payment_status,
                          pay.payer_name, pay.payment_reference, pay.proof_storage_path
                     FROM orders o
                     JOIN plans p ON o.plan_id = p.id
                     JOIN users u ON o.user_id = u.id
                     LEFT JOIN payments pay ON pay.order_id = o.id`;
      const where = [];
      const params = [];

      if (status) {
        where.push('o.status = ?');
        params.push(status);
      }
      if (search) {
        where.push('(o.order_number LIKE ? OR u.email LIKE ?)');
        params.push(`%${search}%`, `%${search}%`);
      }
      if (where.length > 0) {
        query += ' WHERE ' + where.join(' AND ');
      }
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 50));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      query += ` ORDER BY o.id DESC LIMIT ${lim} OFFSET ${off}`;

      const [rows] = await pool.query(query, params);
      return rows;
    },
  };

  const PAYMENT_COLS = `id, order_id, user_id, method, provider, external_payment_id, external_payment_status, payer_name, payment_reference,
         proof_storage_path, proof_original_name, proof_mime_type,
         receipt_storage_path, receipt_content_type, receipt_size_bytes, receipt_uploaded_at, receipt_deleted_at, receipt_cleanup_pending,
         amount_claimed, currency, status, submitted_at, reviewed_at, reviewed_by, verified_at, admin_note, provider_metadata, created_at, updated_at`;

  const payments = {
    async create({ orderId, userId, method = 'manual_wechat', provider = 'manual', externalPaymentId = null, externalPaymentStatus = null, payerName = null, paymentReference = null,
                   proofStoragePath = null, proofOriginalName = null, proofMimeType = null,
                   receiptStoragePath = null, receiptContentType = null, receiptSizeBytes = null,
                   amountClaimed = null, currency = 'CNY', providerMetadata = null }) {
      const receiptUploadedAt = receiptStoragePath ? new Date() : null;
      await pool.execute(
        `INSERT INTO payments (order_id, user_id, method, provider, external_payment_id, external_payment_status, payer_name, payment_reference,
           proof_storage_path, proof_original_name, proof_mime_type,
           receipt_storage_path, receipt_content_type, receipt_size_bytes, receipt_uploaded_at,
           amount_claimed, currency, provider_metadata, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'submitted')`,
        [orderId, userId, method, provider, externalPaymentId, externalPaymentStatus, payerName, paymentReference,
         proofStoragePath, proofOriginalName, proofMimeType,
         receiptStoragePath, receiptContentType, receiptSizeBytes, receiptUploadedAt,
         amountClaimed, currency, providerMetadata ? JSON.stringify(providerMetadata) : null]
      );
      return this.findByOrderId(orderId);
    },
    async findByOrderId(orderId) {
      const [rows] = await pool.execute(
        `SELECT ${PAYMENT_COLS} FROM payments WHERE order_id = ? ORDER BY id DESC LIMIT 1`,
        [orderId]
      );
      return rows[0] || null;
    },
    async findById(id) {
      const [rows] = await pool.execute(
        `SELECT ${PAYMENT_COLS} FROM payments WHERE id = ? LIMIT 1`,
        [id]
      );
      return rows[0] || null;
    },
    async updateReceipt(paymentId, { receiptStoragePath, receiptContentType, receiptSizeBytes }) {
      await pool.execute(
        `UPDATE payments
            SET receipt_storage_path = ?,
                receipt_content_type = ?,
                receipt_size_bytes = ?,
                receipt_uploaded_at = CURRENT_TIMESTAMP(6),
                receipt_deleted_at = NULL,
                receipt_cleanup_pending = 0,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [receiptStoragePath, receiptContentType, receiptSizeBytes, paymentId]
      );
      return this.findById(paymentId);
    },
    async clearReceipt(paymentId, { cleanupPending = false } = {}) {
      await pool.execute(
        `UPDATE payments
            SET receipt_storage_path = NULL,
                receipt_content_type = NULL,
                receipt_size_bytes = NULL,
                receipt_deleted_at = CURRENT_TIMESTAMP(6),
                receipt_cleanup_pending = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [cleanupPending ? 1 : 0, paymentId]
      );
      return this.findById(paymentId);
    },
    async setCleanupPending(paymentId, pending = true) {
      await pool.execute(
        `UPDATE payments SET receipt_cleanup_pending = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
        [pending ? 1 : 0, paymentId]
      );
      return this.findById(paymentId);
    },
    async listPendingCleanup({ limit = 100 } = {}) {
      const [rows] = await pool.execute(
        `SELECT ${PAYMENT_COLS} FROM payments
          WHERE receipt_cleanup_pending = 1
             OR (receipt_storage_path IS NOT NULL
                 AND status IN ('verified','rejected')
                 AND receipt_deleted_at IS NULL)
          ORDER BY id ASC LIMIT ?`,
        [limit]
      );
      return rows;
    },
    async listAbandoned({ olderThanMinutes = 30, limit = 200 } = {}) {
      const [rows] = await pool.execute(
        `SELECT ${PAYMENT_COLS} FROM payments
          WHERE receipt_storage_path IS NOT NULL
            AND receipt_deleted_at IS NULL
            AND status IN ('submitted')
            AND receipt_uploaded_at < DATE_SUB(CURRENT_TIMESTAMP(6), INTERVAL ? MINUTE)
          ORDER BY id ASC LIMIT ?`,
        [olderThanMinutes, limit]
      );
      return rows;
    },
  };

  const subscriptions = {
    async create({ userId, planId, orderId, status = 'active', bandwidthLimitGb, billingPeriod, startsAt, expiresAt }) {
      const [res] = await pool.execute(
        `INSERT INTO subscriptions (user_id, plan_id, order_id, status, bandwidth_limit_gb, bandwidth_used_gb, billing_period, starts_at, expires_at, activated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, CURRENT_TIMESTAMP(6))`,
        [userId, planId, orderId, status, bandwidthLimitGb, billingPeriod, startsAt, expiresAt]
      );
      return this.findById(res.insertId);
    },
    async findById(id) {
      const [rows] = await pool.execute(
        `SELECT s.*, p.name AS plan_name, p.code AS plan_code,
                GREATEST(
                  1,
                  COALESCE(
                    NULLIF(o.max_devices_snapshot, 0),
                    NULLIF(p.max_devices, 0),
                    1
                  )
                ) AS max_devices
           FROM subscriptions s
           JOIN plans p ON s.plan_id = p.id
           LEFT JOIN orders o ON o.id = s.order_id
          WHERE s.id = ? LIMIT 1`,
        [id]
      );
      return rows[0] || null;
    },
    async findActiveByUserId(userId) {
      const [rows] = await pool.execute(
        // BLOCKER 2 FIX: Only return truly active subscriptions.
        // Previously the status filter included inactive statuses, which meant
        // expired trial users could still provision profiles, fetch configs,
        // and download QR codes.
        // Now: status = active AND (expires_at IS NULL OR expires_at > NOW()).
        `SELECT s.*, p.name AS plan_name, p.code AS plan_code,
                GREATEST(
                  1,
                  COALESCE(
                    NULLIF(o.max_devices_snapshot, 0),
                    NULLIF(p.max_devices, 0),
                    1
                  )
                ) AS max_devices
           FROM subscriptions s
           JOIN plans p ON s.plan_id = p.id
           LEFT JOIN orders o ON o.id = s.order_id
          WHERE s.user_id = ? AND s.status = 'active'
            AND (s.expires_at IS NULL OR s.expires_at > NOW())
          ORDER BY s.id DESC LIMIT 1`,
        [userId]
      );
      return rows[0] || null;
    },
    async listByUser(userId) {
      const [rows] = await pool.execute(
        `SELECT s.*, p.name AS plan_name, p.code AS plan_code,
                GREATEST(
                  1,
                  COALESCE(
                    NULLIF(o.max_devices_snapshot, 0),
                    NULLIF(p.max_devices, 0),
                    1
                  )
                ) AS max_devices
           FROM subscriptions s
           JOIN plans p ON s.plan_id = p.id
           LEFT JOIN orders o ON o.id = s.order_id
          WHERE s.user_id = ?
          ORDER BY s.id DESC`,
        [userId]
      );
      return rows;
    },
    async setStatus(id, status) {
      return pool.execute(
        `UPDATE subscriptions SET status = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
        [status, id],
      );
    },
    async extendExpiry(id, newExpiresAt) {
      return pool.execute(
        `UPDATE subscriptions SET expires_at = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
        [newExpiresAt, id],
      );
    },
    async assignUpstream(subscriptionId, upstreamSubscriptionId, adminUserId) {
      await pool.execute(
        `UPDATE subscriptions
            SET upstream_subscription_id = ?,
                assigned_at = CURRENT_TIMESTAMP(6),
                assigned_by = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [upstreamSubscriptionId, adminUserId || null, subscriptionId]
      );
      return this.findById(subscriptionId);
    },
    async removeUpstream(subscriptionId, adminUserId) {
      await pool.execute(
        `UPDATE subscriptions
            SET upstream_subscription_id = NULL,
                assigned_at = NULL,
                assigned_by = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [adminUserId || null, subscriptionId]
      );
      return this.findById(subscriptionId);
    },
    async getAssignedUpstreamForCustomer(subscriptionId, userId) {
      const [rows] = await pool.execute(
        `SELECT u.id, u.name, u.subscription_url, u.status, u.expiry_date,
                s.assigned_at
           FROM subscriptions s
           JOIN upstream_subscriptions u ON s.upstream_subscription_id = u.id
          WHERE s.id = ? AND s.user_id = ? AND s.status = 'active' LIMIT 1`,
        [subscriptionId, userId]
      );
      return rows[0] || null;
    },
    async resetBandwidth(id) {
      return pool.execute(
        `UPDATE subscriptions SET bandwidth_used_gb = 0, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
        [id],
      );
    },
    async addBandwidthUsedGb(id, gbDelta) {
      const gb = Math.max(0, Number(gbDelta) || 0);
      if (!gb) return;
      await pool.execute(
        `UPDATE subscriptions
            SET bandwidth_used_gb = bandwidth_used_gb + ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [gb, id],
      );
    },
    async listExpiredCandidates() {
      const [rows] = await pool.execute(
        `SELECT s.*, p.name AS plan_name, p.code AS plan_code
           FROM subscriptions s
           JOIN plans p ON p.id = s.plan_id
          WHERE s.status IN ('active','exhausted')
            AND s.expires_at <= CURRENT_TIMESTAMP(6)
          ORDER BY s.id ASC LIMIT 200`,
      );
      return rows;
    },
    async listExhaustedCandidates() {
      const [rows] = await pool.execute(
        `SELECT s.*, p.name AS plan_name, p.code AS plan_code
           FROM subscriptions s
           JOIN plans p ON p.id = s.plan_id
          WHERE s.status = 'active'
            AND s.bandwidth_limit_gb > 0
            AND s.bandwidth_used_gb >= s.bandwidth_limit_gb
          ORDER BY s.id ASC LIMIT 200`,
      );
      return rows;
    },
    async sweepBandwidthExhaustion() {
      const cands = await this.listExhaustedCandidates();
      const touched = [];
      for (const s of cands) {
        await this.setStatus(s.id, 'exhausted');
        const jobsEnqueued = await provisioningJobsExtended.enqueueJobsForSubPeersByStatus({
          subscriptionId: s.id,
          statuses: ['active', 'pending'],
          jobType: 'disable_peer',
        });
        touched.push({
          id: s.id,
          userId: s.user_id,
          planCode: s.plan_code,
          usedGb: Number(s.bandwidth_used_gb || 0),
          limitGb: Number(s.bandwidth_limit_gb || 0),
          disableJobsEnqueued: Array.isArray(jobsEnqueued) ? jobsEnqueued.length : 0,
        });
      }
      return { subscriptionsExhausted: touched.length, details: touched };
    },
    async sweepSubscriptionExpiry() {
      const cands = await this.listExpiredCandidates();
      const touched = [];
      for (const s of cands) {
        await this.setStatus(s.id, 'expired');
        const jobsEnqueued = await provisioningJobsExtended.enqueueJobsForSubPeersByStatus({
          subscriptionId: s.id,
          statuses: ['active'],
          jobType: 'disable_peer',
        });
        touched.push({
          id: s.id,
          userId: s.user_id,
          planCode: s.plan_code,
          expiresAt: s.expires_at,
          previousStatus: s.status,
          disableJobsEnqueued: Array.isArray(jobsEnqueued) ? jobsEnqueued.length : 0,
        });
      }
      const reconciliationJobs = await provisioningJobsExtended.enqueueExpiryDisableJobsForActiveExpiredPeers();
      return {
        subscriptionsExpired: touched.length,
        details: touched,
        reconciliationDisableJobs: Array.isArray(reconciliationJobs) ? reconciliationJobs.length : 0,
        reconciliationJobIds: reconciliationJobs,
      };
    },
    async findLatestByUserAndPlan(userId, planId) {
      const [rows] = await pool.execute(
        `SELECT s.*, p.name AS plan_name, p.code AS plan_code
           FROM subscriptions s
           JOIN plans p ON p.id = s.plan_id
          WHERE s.user_id = ? AND s.plan_id = ?
          ORDER BY s.id DESC LIMIT 1`,
        [userId, planId],
      );
      return rows[0] || null;
    },
    async addBandwidthAllowance(id, gbDelta) {
      const gb = Math.max(0, Number(gbDelta) || 0);
      if (!gb) return this.findById(id);
      await pool.execute(
        `UPDATE subscriptions
            SET bandwidth_limit_gb = bandwidth_limit_gb + ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [gb, id],
      );
      return this.findById(id);
    },
    async suspend(id) {
      await this.setStatus(id, 'suspended');
      return this.findById(id);
    },
    async reactivate(id) {
      await this.setStatus(id, 'active');
      return this.findById(id);
    },
    async cancel(id) {
      await this.setStatus(id, 'cancelled');
      return this.findById(id);
    },
    async changePlan(id, planId) {
      await pool.execute(
        `UPDATE subscriptions
            SET plan_id = ?,
                bandwidth_limit_gb = (SELECT bandwidth_limit_gb FROM plans WHERE id = ?),
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [planId, planId, id],
      );
      return this.findById(id);
    },
  };

  const devices = {
    async create({ userId, subscriptionId, deviceName, platform = null, nodeId = null }) {
      const [res] = await pool.execute(
        `INSERT INTO vpn_devices (user_id, subscription_id, node_id, device_name, platform, status)
         VALUES (?, ?, ?, ?, ?, 'pending')`,
        [userId, subscriptionId, nodeId, deviceName, platform]
      );
      return this.findById(res.insertId);
    },
    async findById(id) {
      const [rows] = await pool.execute(
        `SELECT * FROM vpn_devices WHERE id = ? LIMIT 1`,
        [id]
      );
      return rows[0] || null;
    },
    async listByUser(userId) {
      // Device lists represent PHYSICAL devices, not WireGuard profiles.
      // One vpn_devices row may legitimately own multiple vpn_wg_peers rows
      // (for example USA + Tokyo). Joining peers directly here would multiply
      // one physical device into multiple API device objects.
      const [rows] = await pool.execute(
        `SELECT *
           FROM vpn_devices
          WHERE user_id = ?
          ORDER BY id DESC`,
        [userId]
      );

      if (!rows.length) return rows;

      const [peerSummaryRows] = await pool.execute(
        `SELECT device_id,
                COUNT(*) AS peerCount,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS activePeerCount,
                MAX(latest_metrics_at) AS latestMetricsAt
           FROM vpn_wg_peers
          WHERE user_id = ?
          GROUP BY device_id`,
        [userId]
      );

      const peerSummaryByDevice = new Map();

      for (const summary of peerSummaryRows) {
        const deviceId = Number(summary.device_id || 0);
        if (deviceId <= 0) continue;

        peerSummaryByDevice.set(deviceId, {
          peerCount: Number(summary.peerCount || 0),
          activePeerCount: Number(summary.activePeerCount || 0),
          latestMetricsAt: summary.latestMetricsAt || null,
        });
      }

      const [jobs] = await pool.execute(
        `SELECT id, device_id, status
           FROM provisioning_jobs
          WHERE user_id = ?
          ORDER BY id DESC`,
        [userId]
      );

      const latestStatusByDevice = new Map();

      for (const job of jobs) {
        const deviceId = Number(job.device_id || 0);

        if (deviceId > 0 && !latestStatusByDevice.has(deviceId)) {
          latestStatusByDevice.set(deviceId, job.status || null);
        }
      }

      return rows.map((device) => {
        const peerSummary = peerSummaryByDevice.get(Number(device.id)) || {
          peerCount: 0,
          activePeerCount: 0,
          latestMetricsAt: null,
        };

        const activeNodeId = Number(device.active_node_id || device.node_id || 0);

        return {
          ...device,
          active_node_id: activeNodeId > 0 ? activeNodeId : null,
          ...peerSummary,
          hasActivePeer: peerSummary.activePeerCount > 0,
          // Multi-server subscriptions intentionally keep several active
          // WireGuard profiles. This is no longer an anomaly.
          anomalyMultipleActiveProfiles: false,
          provisioningStatus:
            latestStatusByDevice.get(Number(device.id)) || null,
        };
      });
    },
    async rename(id, userId, newName) {
      const safeName = String(newName || '').slice(0, 128);
      if (!safeName) throw new Error('Device name required.');
      // IDOR: only the owner can rename
      const [upd] = await pool.execute(
        `UPDATE vpn_devices
            SET device_name = ?, display_name = ?, customer_label = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND user_id = ?`,
        [safeName, safeName, safeName, id, userId],
      );
      if (!Number(upd.affectedRows || 0)) return null;
      return this.findById(id);
    },
    async setStatus(id, status) {
      return pool.execute(
        `UPDATE vpn_devices SET status = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
        [status, id],
      );
    },
    async revoke(id, userId) {
      // IDOR check
      const dev = await this.findById(id);
      if (!dev || String(dev.user_id) !== String(userId)) return null;
      await this.setStatus(id, 'revoked');
      // Flip associated peer row to revoked
      await pool.execute(
        `UPDATE vpn_wg_peers
            SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP(6), updated_at = CURRENT_TIMESTAMP(6)
          WHERE device_id = ?`,
        [id],
      );
      return this.findById(id);
    },
    // Safe rebind: only the owner can rebind a device onto a different
    // subscription owned by the same user. Used to reconcile stale
    // device.subscription_id pointers after renewal / subscription change
    // without weakening ownership checks.
    async rebindSubscription(id, userId, nextSubscriptionId) {
      const [upd] = await pool.execute(
        `UPDATE vpn_devices
            SET subscription_id = ?, updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND user_id = ?`,
        [nextSubscriptionId, id, userId],
      );
      if (!Number(upd.affectedRows || 0)) return null;
      return this.findById(id);
    },
  };

  const provisioningJobs = {
    async create({ userId, subscriptionId, deviceId = null, jobType = 'provision_subscription', idempotencyKey }) {
      const [res] = await pool.execute(
        `INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, job_type, status, idempotency_key)
         VALUES (?, ?, ?, ?, 'pending', ?)`,
        [userId, subscriptionId, deviceId, jobType, idempotencyKey]
      );
      return this.findById(res.insertId);
    },
    async findById(id) {
      const [rows] = await pool.execute(
        `SELECT j.*, u.email AS user_email
           FROM provisioning_jobs j
           JOIN users u ON j.user_id = u.id
          WHERE j.id = ? LIMIT 1`,
        [id]
      );
      return rows[0] || null;
    },
    async findByIdempotencyKey(key) {
      const [rows] = await pool.execute(
        `SELECT j.*, u.email AS user_email
           FROM provisioning_jobs j
           JOIN users u ON j.user_id = u.id
          WHERE j.idempotency_key = ? LIMIT 1`,
        [key]
      );
      return rows[0] || null;
    },
    async list(limit = 50, offset = 0) {
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 50));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      const [rows] = await pool.query(
        `SELECT j.*, u.email AS user_email
           FROM provisioning_jobs j
           JOIN users u ON j.user_id = u.id
          ORDER BY j.id DESC LIMIT ${lim} OFFSET ${off}`
      );
      return rows;
    },
  };

  const orderStatusHistory = {
    async record({ orderId, oldStatus = null, newStatus, actorUserId = null, actorRole = 'system', note = null }) {
      await pool.execute(
        `INSERT INTO order_status_history (order_id, old_status, new_status, actor_user_id, actor_role, note)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [orderId, oldStatus, newStatus, actorUserId, actorRole, note]
      );
    },
  };

  const audit = {
    async record(eventType, payload = {}) {
      const {
        actorUserId = null,
        targetUserId = null,
        subjectHash = null,
        safeIdentifierHash = null,
        ipHash = null,
        metadata = null,
      } = payload;
      const subject = safeIdentifierHash || subjectHash || null;
      await pool.execute(
        `INSERT INTO audit_logs (event_type, actor_user_id, target_user_id, safe_identifier_hash, ip_hash, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP(6))`,
        [eventType, actorUserId, targetUserId, subject, ipHash, metadata ? JSON.stringify(metadata) : null]
      );
    },
    async list({ eventTypes = null, actorUserId = null, targetUserId = null, limit = 100, offset = 0 } = {}) {
      const where = [];
      const params = [];
      if (Array.isArray(eventTypes) && eventTypes.length) {
        where.push(`event_type IN (${eventTypes.map(() => '?').join(',')})`);
        params.push(...eventTypes);
      } else if (typeof eventTypes === 'string' && eventTypes) {
        where.push('event_type = ?');
        params.push(eventTypes);
      }
      if (actorUserId) { where.push('actor_user_id = ?'); params.push(Number(actorUserId)); }
      if (targetUserId) { where.push('target_user_id = ?'); params.push(Number(targetUserId)); }
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 100));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      const sql = `SELECT id, event_type, actor_user_id, target_user_id, metadata, created_at
           FROM audit_logs
          ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
          ORDER BY created_at DESC, id DESC LIMIT ${lim} OFFSET ${off}`;
      const [rows] = await pool.query(sql, params);
      return rows;
    },
    async count({ eventTypes = null } = {}) {
      const where = [];
      const params = [];
      if (Array.isArray(eventTypes) && eventTypes.length) {
        where.push(`event_type IN (${eventTypes.map(() => '?').join(',')})`);
        params.push(...eventTypes);
      }
      const sql = `SELECT COUNT(*) AS c FROM audit_logs ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
      const [[row]] = await pool.query(sql, params);
      return Number(row?.c || 0);
    },
  };

  const NODE_LIST_COLS = `id, code, name, country, city, region, provider, status, environment,
         public_hostname AS publicHostname, protocol,
         wireguard_port AS wireguardPort,
         last_heartbeat_at AS lastHeartbeatAt, agent_version AS agentVersion,
         wg_easy_version AS wgEasyVersion,
         cpu_percent AS cpuPercent, ram_percent AS ramPercent, disk_percent AS diskPercent,
         peer_count_current AS peerCountCurrent, peer_capacity AS peerCapacity,
         peer_capacity_admin AS peerCapacityAdmin,
         provisioning_enabled AS provisioningEnabled,
         wireguard_healthy AS wireguardHealthy,
         execution_mode AS executionMode,
         maintenance_note AS maintenanceNote,
         disabled_at AS disabledAt,
         traffic_rx_gb AS trafficRxGb, traffic_tx_gb AS trafficTxGb,
         node_secret_version AS nodeSecretVersion,
         created_at AS createdAt, updated_at AS updatedAt`;

  const vpnNodes = {
    async list() {
      try {
        const [rows] = await pool.execute(
          `SELECT ${NODE_LIST_COLS} FROM vpn_nodes ORDER BY id ASC`,
        );
        // Operational health uses heartbeat age, not merely the
        // existence of a historical heartbeat timestamp. The thresholds
        // (45s / 120s) mirror the business_settings defaults; the API layer
        // overrides `online`/`state` via computeNodeStatus() when serving the
        // admin dashboard so operators can tune them live.
        return rows.map((r) => ({
          ...r,
          online: (() => {
            if (r.status !== 'active' || !r.lastHeartbeatAt) return 'offline';
            const ageSec = Math.max(0, (Date.now() - new Date(r.lastHeartbeatAt).getTime()) / 1000);
            if (ageSec <= 45) return 'online';
            if (ageSec <= 120) return 'degraded';
            return 'offline';
          })(),
        }));
      } catch (err) {
        if (err && (err.code === 'ER_NO_SUCH_TABLE' || String(err.message || '').includes('exist'))) {
          return [];
        }
        throw err;
      }
    },
    async findByCode(code) {
      const [rows] = await pool.execute(`SELECT * FROM vpn_nodes WHERE code = ? LIMIT 1`, [code]);
      return rows[0] || null;
    },
    async findById(id) {
      const [rows] = await pool.execute(`SELECT * FROM vpn_nodes WHERE id = ? LIMIT 1`, [id]);
      return rows[0] || null;
    },
    async create({ code, name, country, city, region, provider, publicHostname, wireguardPort = 51820, environment = 'production', peerCapacityAdmin = null, provisioningEnabled = 1, status = 'active' }) {
      const [res] = await pool.execute(
        `INSERT INTO vpn_nodes
            (code, name, country, city, region, provider, status, environment,
             public_hostname, protocol, wireguard_port,
             peer_capacity_admin, provisioning_enabled)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'wireguard', ?, ?, ?)`,
        [code, name || code, country || null, city || null, region || null,
         provider || null, status, environment,
         publicHostname || null, wireguardPort,
         peerCapacityAdmin, provisioningEnabled ? 1 : 0],
      );
      return this.findById(res.insertId);
    },
    async update(id, fields) {
      const fieldMap = {
        name: 'name', country: 'country', city: 'city', region: 'region',
        provider: 'provider', environment: 'environment',
        publicHostname: 'public_hostname', wireguardPort: 'wireguard_port',
        peerCapacityAdmin: 'peer_capacity_admin',
        provisioningEnabled: 'provisioning_enabled',
        maintenanceNote: 'maintenance_note',
        status: 'status',
      };
      const sets = [];
      const params = [];
      for (const [key, value] of Object.entries(fields)) {
        const col = fieldMap[key];
        if (!col) continue;
        if (col === 'provisioning_enabled' && typeof value === 'boolean') {
          sets.push(`${col} = ?`); params.push(value ? 1 : 0);
        } else {
          sets.push(`${col} = ?`); params.push(value);
        }
      }
      if (!sets.length) return this.findById(id);
      sets.push('updated_at = CURRENT_TIMESTAMP(6)');
      params.push(id);
      await pool.execute(`UPDATE vpn_nodes SET ${sets.join(', ')} WHERE id = ?`, params);
      return this.findById(id);
    },
    async setStatus(id, status, note = null) {
      const fields = { status };
      if (note !== null) fields.maintenanceNote = note;
      return this.update(id, fields);
    },
    async setProvisioningEnabled(id, enabled) {
      return this.update(id, { provisioningEnabled: !!enabled });
    },
    async deactivate(id) {
      await pool.execute(
        `UPDATE vpn_nodes SET status = 'disabled', disabled_at = CURRENT_TIMESTAMP(6), provisioning_enabled = 0, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
        [id],
      );
      return this.findById(id);
    },
    async countActivePeers(id) {
      const [[row]] = await pool.execute(
        `SELECT COUNT(*) AS c FROM vpn_wg_peers WHERE node_id = ? AND status IN ('active','pending','disabled')`,
        [id],
      );
      return Number(row?.c || 0);
    },
    async countAllPeers(id) {
      const [[row]] = await pool.execute(
        `SELECT COUNT(*) AS c FROM vpn_wg_peers WHERE node_id = ?`,
        [id],
      );
      return Number(row?.c || 0);
    },
    /**
     * Atomically update the heartbeat row for a node. Idempotent per (id).
     * Accepts a plain object of operational metrics.
     */
    async updateHeartbeat(nodeId, patch) {
      const fields = [];
      const values = [];
      const add = (col, val) => { if (val !== undefined && val !== null) { fields.push(`${col} = ?`); values.push(val); } };
      add('last_heartbeat_at', new Date());
      add('agent_version', patch.agentVersion || patch.agent_version || null);
      add('wg_easy_version', patch.wgEasyVersion || patch.wg_easy_version || null);
      add('environment', patch.environment || null);
      add('cpu_percent', patch.cpuPercent ?? patch.cpu_percent ?? null);
      add('ram_percent', patch.ramPercent ?? patch.ram_percent ?? null);
      add('disk_percent', patch.diskPercent ?? patch.disk_percent ?? null);
      add('peer_count_current', patch.peerCountCurrent ?? patch.peer_count_current ?? null);
      add('peer_capacity', patch.peerCapacity ?? patch.peer_capacity ?? null);

      const wireguardHealthy =
        patch.wireguardHealthy ??
        patch.wireguard_healthy ??
        null;

      // Heartbeat health is point-in-time state. Missing/null must clear
      // any previously persisted healthy value so another Cloud Run
      // instance cannot treat stale WireGuard health as current.
      fields.push('wireguard_healthy = ?');
      values.push(
        typeof wireguardHealthy === 'boolean'
          ? (wireguardHealthy ? 1 : 0)
          : null
      );

      const executionMode =
        patch.executionMode ??
        patch.execution_mode;

      if (executionMode === 'safe' || executionMode === 'live') {
        fields.push('execution_mode = ?');
        values.push(executionMode);
      }

      // Traffic in bytes from agent -> convert to GB DECIMAL
      if (Number.isFinite(+patch.trafficRxBytes) && +patch.trafficRxBytes >= 0) {
        fields.push('traffic_rx_gb = ?');
        values.push(Number(patch.trafficRxBytes) / 1_000_000_000);
      }
      if (Number.isFinite(+patch.trafficTxBytes) && +patch.trafficTxBytes >= 0) {
        fields.push('traffic_tx_gb = ?');
        values.push(Number(patch.trafficTxBytes) / 1_000_000_000);
      }
      if (!fields.length) return this.findById(nodeId);
      values.push(nodeId);
      await pool.execute(`UPDATE vpn_nodes SET ${fields.join(', ')} WHERE id = ?`, values);
      return this.findById(nodeId);
    },
  };

  // ------------------------------------------------------------------
  // node_secrets: per-node authentication material (Step 3)
  // ------------------------------------------------------------------
  const nodeSecrets = {
    async findByHash(hash) {
      const [rows] = await pool.execute(
        `SELECT ns.id, ns.node_id, ns.secret_version, ns.token_prefix, ns.status, ns.expires_at,
                n.code AS node_code, n.status AS node_status, n.environment AS node_environment
           FROM node_secrets ns
           JOIN vpn_nodes n ON n.id = ns.node_id
          WHERE ns.token_hash = ?
            AND ns.status IN ('active','rotating')
            AND (ns.expires_at IS NULL OR ns.expires_at > CURRENT_TIMESTAMP(6))
          LIMIT 1`,
        [hash],
      );
      return rows[0] || null;
    },
    async recordUse(id) {
      return pool.execute(
        `UPDATE node_secrets SET last_used_at = CURRENT_TIMESTAMP(6), updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
        [id],
      );
    },
    /**
     * Issue a new secret version for a node. Used by admin CLI. Never
     * returns the raw token again after this call.
     */
    async issue(nodeId, { tokenHash, tokenPrefix, version = 1, expiresAt = null } = {}) {
      const [res] = await pool.execute(
        `INSERT INTO node_secrets (node_id, secret_version, token_hash, token_prefix, status, issued_at, expires_at)
         VALUES (?, ?, ?, ?, 'active', CURRENT_TIMESTAMP(6), ?)
         ON DUPLICATE KEY UPDATE
           token_hash = VALUES(token_hash),
           token_prefix = VALUES(token_prefix),
           status = 'active',
           expires_at = VALUES(expires_at),
           updated_at = CURRENT_TIMESTAMP(6)`,
        [nodeId, version, tokenHash, tokenPrefix, expiresAt],
      );
      return { id: res.insertId, nodeId, version };
    },
    async listActiveByNode(nodeId) {
      const [rows] = await pool.execute(
        `SELECT id, node_id, secret_version, token_prefix, status, last_used_at, issued_at, expires_at
           FROM node_secrets WHERE node_id = ? ORDER BY secret_version DESC`,
        [nodeId],
      );
      return rows;
    },
    async revoke(nodeId, version, revokedBy = null) {
      return pool.execute(
        `UPDATE node_secrets
            SET status = 'revoked', revoked_at = CURRENT_TIMESTAMP(6), updated_at = CURRENT_TIMESTAMP(6)
          WHERE node_id = ? AND secret_version = ?`,
        [nodeId, version, revokedBy],
      );
    },
  };

  // ------------------------------------------------------------------
  // vpn_wg_peers: authoritative mapping device ↔ node ↔ wg-easy peer
  // ------------------------------------------------------------------
  const vpnWgPeers = {
    async upsert({ nodeId, deviceId, subscriptionId, userId, wgPeerId, peerName, publicKey = null, ipv4 = null, ipv6 = null, status = 'active' }) {
      // Device + Node is unique. Atomically update peer id/public keys.
      const [res] = await pool.execute(
        `INSERT INTO vpn_wg_peers
            (node_id, device_id, subscription_id, user_id, wg_peer_id, peer_name, wg_public_key, address_assigned, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           wg_peer_id = VALUES(wg_peer_id),
           peer_name = VALUES(peer_name),
           wg_public_key = COALESCE(VALUES(wg_public_key), wg_public_key),
           address_assigned = COALESCE(VALUES(address_assigned), address_assigned),
           status = VALUES(status),
           disabled_at = CASE WHEN VALUES(status) IN ('disabled','revoked','failed') THEN COALESCE(disabled_at, CURRENT_TIMESTAMP(6)) ELSE NULL END,
           revoked_at  = CASE WHEN VALUES(status) = 'revoked' THEN COALESCE(revoked_at, CURRENT_TIMESTAMP(6)) ELSE NULL END,
           encrypted_profile_material = NULL,
           profile_material_version = 0,
           profile_material_generated_at = NULL,
           updated_at = CURRENT_TIMESTAMP(6)`,
        [nodeId, deviceId, subscriptionId, userId, wgPeerId, peerName, publicKey,
         [ipv4, ipv6].filter(Boolean).join(', ') || null, status],
      );
      if (res.insertId) return this.findById(res.insertId);
      const [rows] = await pool.execute(
        `SELECT * FROM vpn_wg_peers WHERE device_id = ? AND node_id = ? LIMIT 1`,
        [deviceId, nodeId],
      );
      return rows[0] || null;
    },
    async findById(id) {
      const [rows] = await pool.execute(`SELECT * FROM vpn_wg_peers WHERE id = ? LIMIT 1`, [id]);
      return rows[0] || null;
    },
    async findByDeviceAndNode(deviceId, nodeId) {
      const [rows] = await pool.execute(
        `SELECT * FROM vpn_wg_peers WHERE device_id = ? AND node_id = ? LIMIT 1`,
        [deviceId, nodeId],
      );
      return rows[0] || null;
    },
    async findByDeviceNodeAndWgPeerId(deviceId, nodeId, wgPeerId) {
      if (!wgPeerId) return null;
      const [rows] = await pool.execute(
        `SELECT * FROM vpn_wg_peers WHERE device_id = ? AND node_id = ? AND wg_peer_id = ? LIMIT 1`,
        [deviceId, nodeId, wgPeerId],
      );
      return rows[0] || null;
    },
    async setStatus(id, status) {
      return pool.execute(
        `UPDATE vpn_wg_peers
            SET status = ?,
                disabled_at = CASE WHEN ? IN ('disabled','revoked','failed') THEN COALESCE(disabled_at, CURRENT_TIMESTAMP(6)) ELSE NULL END,
                revoked_at  = CASE WHEN ? = 'revoked' THEN COALESCE(revoked_at, CURRENT_TIMESTAMP(6)) ELSE NULL END,
                encrypted_profile_material = CASE WHEN ? = 'revoked' THEN NULL ELSE encrypted_profile_material END,
                profile_material_version = CASE WHEN ? = 'revoked' THEN 0 ELSE profile_material_version END,
                profile_material_generated_at = CASE WHEN ? = 'revoked' THEN NULL ELSE profile_material_generated_at END,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [status, status, status, status, status, status, id],
      );
    },
    // Safe rebind of peer row(s) to a new subscription owned by the SAME user.
    // The WHERE clause only touches rows where user_id matches; other users'
    // peers are never reachable via this helper. Critically: this does NOT
    // write to latest_rx_bytes / latest_tx_bytes so the peer's byte baselines
    // are preserved exactly as they were (no reset of customer bandwidth baselines).
    async rebindPeersByDevice(deviceId, userId, nextSubscriptionId) {
      const [upd] = await pool.execute(
        `UPDATE vpn_wg_peers
            SET subscription_id = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE device_id = ? AND user_id = ?`,
        [nextSubscriptionId, deviceId, userId],
      );
      return Number(upd.affectedRows || 0);
    },
    async recordMetrics(nodeId, wgPeerId, { rxBytes, txBytes, at = new Date() } = {}) {
      return pool.execute(
        `UPDATE vpn_wg_peers
            SET latest_rx_bytes = ?, latest_tx_bytes = ?, latest_metrics_at = ?, updated_at = CURRENT_TIMESTAMP(6)
          WHERE node_id = ? AND wg_peer_id = ? LIMIT 1`,
        [rxBytes || 0, txBytes || 0, at, nodeId, wgPeerId],
      );
    },
    async recordMetricsWithDelta(nodeId, wgPeerId, { rxBytes, txBytes, at = new Date() } = {}) {
      const rxN = Math.max(0, Number(rxBytes) || 0);
      const txN = Math.max(0, Number(txBytes) || 0);
      const [prevRows] = await pool.execute(
        `SELECT id, latest_rx_bytes, latest_tx_bytes, subscription_id
           FROM vpn_wg_peers
          WHERE node_id = ? AND wg_peer_id = ? LIMIT 1`,
        [nodeId, wgPeerId],
      );
      const prev = prevRows[0];
      if (!prev) return { deltaRxBytes: 0, deltaTxBytes: 0, applied: false };
      const prevRx = Number(prev.latest_rx_bytes || 0);
      const prevTx = Number(prev.latest_tx_bytes || 0);
      let deltaRx = rxN - prevRx;
      let deltaTx = txN - prevTx;
      if (deltaRx < 0) deltaRx = rxN; // counter reset
      if (deltaTx < 0) deltaTx = txN;
      deltaRx = Math.max(0, deltaRx);
      deltaTx = Math.max(0, deltaTx);
      await pool.execute(
        `UPDATE vpn_wg_peers
            SET latest_rx_bytes = ?, latest_tx_bytes = ?, latest_metrics_at = ?, updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [rxN, txN, at, prev.id],
      );
      if (prev.subscription_id && (deltaRx || deltaTx)) {
        const gbDelta = (deltaRx + deltaTx) / 1_000_000_000;
        await pool.execute(
          `UPDATE subscriptions
              SET bandwidth_used_gb = bandwidth_used_gb + ?,
                  updated_at = CURRENT_TIMESTAMP(6)
            WHERE id = ?`,
          [gbDelta, prev.subscription_id],
        );
      }
      return { id: prev.id, deltaRxBytes: deltaRx, deltaTxBytes: deltaTx, applied: true };
    },
    async listBySubscriptionId(subscriptionId) {
      const [rows] = await pool.execute(
        `SELECT * FROM vpn_wg_peers WHERE subscription_id = ? ORDER BY id ASC`,
        [subscriptionId],
      );
      return rows;
    },
    // Multi-Server WireGuard: all peers for one physical device (across every
    // node the customer has a profile on). Used by the dashboard "My VPN
    // Servers" section and by full-device revocation.
    async listByDeviceId(deviceId) {
      const [rows] = await pool.execute(
        `SELECT * FROM vpn_wg_peers WHERE device_id = ? ORDER BY id ASC`,
        [deviceId],
      );
      return rows;
    },
    // All peers for one user (across all their devices + nodes). Used by the
    // customer-level server catalog to determine profileStatus per node.
    async listByUserId(userId) {
      const [rows] = await pool.execute(
        `SELECT * FROM vpn_wg_peers WHERE user_id = ? ORDER BY id ASC`,
        [userId],
      );
      return rows;
    },
    async listByStatusesAndSubscription(subscriptionId, statuses) {
      const placeholders = statuses.map(() => '?').join(',');
      const [rows] = await pool.execute(
        `SELECT * FROM vpn_wg_peers
          WHERE subscription_id = ? AND status IN (${placeholders})
          ORDER BY id ASC`,
        [subscriptionId, ...statuses],
      );
      return rows;
    },
    async findByIdWithOwner(id) {
      const [rows] = await pool.execute(
        `SELECT
            p.*,
            d.user_id AS device_user_id,
            n.public_hostname AS node_public_hostname,
            n.wireguard_port AS node_wireguard_port
           FROM vpn_wg_peers p
           LEFT JOIN vpn_devices d ON d.id = p.device_id
           LEFT JOIN vpn_nodes n ON n.id = p.node_id
          WHERE p.id = ? LIMIT 1`,
        [id],
      );
      return rows[0] || null;
    },
    async findByPublicKeyAndNode(publicKey, nodeId) {
      const [rows] = await pool.execute(
        `SELECT * FROM vpn_wg_peers WHERE wg_public_key = ? AND node_id = ? LIMIT 1`,
        [publicKey, nodeId],
      );
      return rows[0] || null;
    },
    /**
     * Fetch exactly the columns needed to check/save the encrypted profile
     * cache for a peer, plus the full ownership tuple used as AES-GCM AAD.
     *
     * Safe: returns the BLOB and INT columns only; no plaintext private key
     * will ever be here. Caller decrypts in-process.
     */
    async getByIdForProfileCache(id) {
      const [rows] = await pool.execute(
        `SELECT
            p.id,
            p.device_id,
            p.subscription_id,
            p.user_id,
            p.node_id,
            p.status,
            p.wg_peer_id,
            p.wg_public_key,
            p.address_assigned,
            p.updated_at,
            p.encrypted_profile_material,
            p.profile_material_version,
            p.profile_material_generated_at,
            d.user_id AS device_user_id
           FROM vpn_wg_peers p
           LEFT JOIN vpn_devices d ON d.id = p.device_id
          WHERE p.id = ? LIMIT 1`,
        [id],
      );
      return rows[0] || null;
    },
    async updateProfileMaterial(id, { encryptedBlob, version, generatedAt }) {
      return pool.execute(
        `UPDATE vpn_wg_peers
            SET encrypted_profile_material = ?,
                profile_material_version = ?,
                profile_material_generated_at = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? LIMIT 1`,
        [encryptedBlob || null, Number(version) || 0, generatedAt || null, id],
      );
    },
    async clearProfileMaterial(id) {
      return pool.execute(
        `UPDATE vpn_wg_peers
            SET encrypted_profile_material = NULL,
                profile_material_version = 0,
                profile_material_generated_at = NULL,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? LIMIT 1`,
        [id],
      );
    },
    async reconcileSingleActiveServerPerDevice() {
      const [anomalousDevices] = await pool.execute(
        `SELECT device_id, COUNT(*) AS activeCount
           FROM vpn_wg_peers
          WHERE status IN ('active', 'pending')
          GROUP BY device_id
         HAVING activeCount > 1`
      );

      const reconciled = [];

      for (const row of anomalousDevices) {
        const deviceId = Number(row.device_id);
        const [devRows] = await pool.execute(
          `SELECT id, user_id, subscription_id, node_id, active_node_id, status FROM vpn_devices WHERE id = ? LIMIT 1`,
          [deviceId]
        );
        const dev = devRows[0];
        if (!dev) continue;

        const canonicalNodeId = Number(dev.active_node_id || dev.node_id || 0);

        const [activePeers] = await pool.execute(
          `SELECT id, node_id, wg_peer_id, subscription_id, user_id, status FROM vpn_wg_peers WHERE device_id = ? AND status IN ('active', 'pending')`,
          [deviceId]
        );

        let keeperId = null;
        if (canonicalNodeId > 0) {
          const match = activePeers.find((p) => Number(p.node_id) === canonicalNodeId);
          if (match) keeperId = match.id;
        }
        if (!keeperId && activePeers.length > 0) {
          keeperId = activePeers[activePeers.length - 1].id;
        }

        const disabledPeers = [];
        for (const peer of activePeers) {
          if (peer.id === keeperId) continue;
          await pool.execute(
            `UPDATE vpn_wg_peers
                SET status = 'disabled', disabled_at = COALESCE(disabled_at, CURRENT_TIMESTAMP(6)), updated_at = CURRENT_TIMESTAMP(6)
              WHERE id = ?`,
            [peer.id]
          );

          if (peer.wg_peer_id) {
            const idemKey = `reconcile_disable_dev_${deviceId}_node_${peer.node_id}_${Date.now()}`;
            await pool.execute(
              `INSERT INTO provisioning_jobs
                 (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot, created_at, updated_at)
               VALUES (?, ?, ?, ?, 'disable_peer', 'pending', ?, ?, CURRENT_TIMESTAMP(6), CURRENT_TIMESTAMP(6))`,
              [peer.user_id, peer.subscription_id, deviceId, peer.node_id, idemKey, peer.wg_peer_id]
            );
          }
          disabledPeers.push({ peerId: peer.id, nodeId: peer.node_id });
        }

        reconciled.push({ deviceId, canonicalNodeId, disabledPeers });
      }

      return { reconciledCount: reconciled.length, details: reconciled };
    },
    /**
     * Admin VPN clients list with all joins needed for the operations table.
     * Safe columns only — never returns wg private keys (they aren't stored).
     */
    async listForAdmin({ search = null, status = null, nodeId = null, limit = 50, offset = 0 } = {}) {
      const where = [];
      const params = [];
      if (status) { where.push('p.status = ?'); params.push(status); }
      if (nodeId) { where.push('p.node_id = ?'); params.push(Number(nodeId)); }
      if (search) {
        where.push('(u.email LIKE ? OR p.peer_name LIKE ? OR d.device_name LIKE ? OR p.wg_peer_id LIKE ?)');
        const like = `%${search}%`;
        params.push(like, like, like, like);
      }
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 50));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      const sql = `SELECT p.id, p.node_id, p.device_id, p.subscription_id, p.user_id,
            p.wg_peer_id, p.wg_public_key, p.peer_name, p.status,
            p.address_assigned AS addressAssigned,
            p.latest_rx_bytes AS latestRxBytes, p.latest_tx_bytes AS latestTxBytes,
            p.latest_metrics_at AS latestMetricsAt,
            p.created_at AS createdAt, p.updated_at AS updatedAt,
            p.disabled_at AS disabledAt, p.revoked_at AS revokedAt,
            n.code AS nodeCode, n.name AS nodeName, n.country AS nodeCountry, n.city AS nodeCity,
            n.public_hostname AS nodePublicHostname, n.wireguard_port AS nodeWireguardPort,
            d.device_name AS deviceName, d.platform AS devicePlatform, d.status AS deviceStatus,
            u.email AS userEmail, u.status AS userStatus,
            s.status AS subscriptionStatus, s.expires_at AS subscriptionExpiresAt,
            s.bandwidth_limit_gb AS bandwidthLimitGb, s.bandwidth_used_gb AS bandwidthUsedGb,
            pl.code AS planCode, pl.name AS planName
           FROM vpn_wg_peers p
           LEFT JOIN vpn_nodes n ON n.id = p.node_id
           LEFT JOIN vpn_devices d ON d.id = p.device_id
           LEFT JOIN users u ON u.id = p.user_id
           LEFT JOIN subscriptions s ON s.id = p.subscription_id
           LEFT JOIN plans pl ON pl.id = s.plan_id
          ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
          ORDER BY p.id DESC LIMIT ${lim} OFFSET ${off}`;
      const [rows] = await pool.query(sql, params);
      return rows;
    },
    async countForAdmin({ search = null, status = null, nodeId = null } = {}) {
      const where = [];
      const params = [];
      if (status) { where.push('p.status = ?'); params.push(status); }
      if (nodeId) { where.push('p.node_id = ?'); params.push(Number(nodeId)); }
      if (search) {
        where.push('(u.email LIKE ? OR p.peer_name LIKE ? OR d.device_name LIKE ? OR p.wg_peer_id LIKE ?)');
        const like = `%${search}%`;
        params.push(like, like, like, like);
      }
      const sql = `SELECT COUNT(*) AS c FROM vpn_wg_peers p
           LEFT JOIN vpn_devices d ON d.id = p.device_id
           LEFT JOIN users u ON u.id = p.user_id
          ${where.length ? 'WHERE ' + where.join(' AND ') : ''}`;
      const [[row]] = await pool.query(sql, params);
      return Number(row?.c || 0);
    },
    async findByIdWithDetails(id) {
      const [rows] = await pool.query(
        `SELECT p.*, n.code AS nodeCode, n.name AS nodeName, n.country AS nodeCountry,
                n.public_hostname AS nodePublicHostname, n.wireguard_port AS nodeWireguardPort,
                d.device_name AS deviceName, d.platform AS devicePlatform, d.status AS deviceStatus,
                u.email AS userEmail,
                s.status AS subscriptionStatus, s.expires_at AS subscriptionExpiresAt,
                s.bandwidth_limit_gb AS bandwidthLimitGb, s.bandwidth_used_gb AS bandwidthUsedGb
           FROM vpn_wg_peers p
           LEFT JOIN vpn_nodes n ON n.id = p.node_id
           LEFT JOIN vpn_devices d ON d.id = p.device_id
           LEFT JOIN users u ON u.id = p.user_id
           LEFT JOIN subscriptions s ON s.id = p.subscription_id
          WHERE p.id = ? LIMIT 1`,
        [id],
      );
      return rows[0] || null;
    },
  };

  // ------------------------------------------------------------------
  // provisioningJobs extended for Step 5/6 leasing + completion
  // ------------------------------------------------------------------
  const provisioningJobsExtended = {
    ...provisioningJobs,

    /**
     * Claim a single pending job for a node.
     * Safe against race conditions thanks to lease_owner UNIQUE-ness
     * isn't required, because we:
     *   (1) SELECT with status='pending' AND (no lease OR expired) SKIP LOCKED-ish via NOW() compare
     *   (2) UPDATE with WHERE clause including the same predicate + a lock via transaction if available
     *       → use inline WHERE on single row to fail count if another node grabbed it between (1) and (2).
     * Returns the claimed job, or null if nothing to do.
     */
    async claimPending({ nodeId, leaseSec = 90, jobTypes = null }) {
      const leaseExpires = new Date(Date.now() + Math.max(20, Number(leaseSec)) * 1000);
      const typesFilter = Array.isArray(jobTypes) && jobTypes.length
        ? `AND job_type IN (${jobTypes.map(() => '?').join(',')})`
        : '';
      // Param order MUST match how they appear in the WHERE clause:
      // (node_id = ?), then (node_code_assignment = ?), then job_type IN (?,?,...).
      const params = [];
      params.push(nodeId); // WHERE node_id=? (pending branch)

      // Load the node's code so we can honour node_code_assignment targeting
      // and skip rows permanently locked as __LEGACY__.
      let nodeCode = null;
      try {
        const [[n]] = await pool.execute(`SELECT code FROM vpn_nodes WHERE id = ? LIMIT 1`, [nodeId]);
        nodeCode = n?.code || null;
      } catch (_) { /* column missing or DB error — treat as NULL to avoid blocking claim */ }

      const assignmentFilter = nodeCode
        ? ` AND (node_code_assignment IS NULL OR node_code_assignment = ? OR node_code_assignment = '__ANY__')`
        : ` AND (node_code_assignment IS NULL OR node_code_assignment = '__ANY__')`;
      if (nodeCode) params.push(nodeCode); // WHERE node_code_assignment=?
      if (Array.isArray(jobTypes) && jobTypes.length) params.push(...jobTypes); // WHERE job_type IN (?,?,...)

      // Use inline UPDATE with ordering to keep it single-statement + race-free:
      // pick the OLDEST pending job (with failed attempts < max_attempts) whose
      // lease either doesn't exist or is expired, assign our node id as lease_owner
      // and bump attempt_count + status=processing atomically.
      //
      // LEASE RECOVERY: Also reclaim status='processing' rows whose lease has
      // expired (agent crashed / partitioned). In that case original node_id may
      // differ from the failed agent's node_id; we overwrite node_id/lease to ours
      // BUT only if no explicit node_id = OTHER restriction exists.
      const [upd] = await pool.execute(
        `UPDATE provisioning_jobs
            SET status = 'processing',
                node_id = ?,
                lease_owner = ?,
                lease_expires_at = ?,
                attempt_count = attempt_count + 1,
                started_at = COALESCE(started_at, CURRENT_TIMESTAMP(6)),
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE (
                  (status = 'pending' AND attempt_count < max_attempts AND (node_id IS NULL OR node_id = ?))
               OR (status = 'processing' AND lease_expires_at < CURRENT_TIMESTAMP(6))
                )
            AND (lease_expires_at IS NULL OR lease_expires_at < CURRENT_TIMESTAMP(6))
            AND (
              job_type NOT IN ('provision_subscription','create_peer')
              OR device_id IS NOT NULL
            )
            ${assignmentFilter}
            ${typesFilter}
          ORDER BY id ASC
          LIMIT 1`,
        // SET params first: node_id, lease_owner, lease_expires_at; then WHERE params that were built above
        [nodeId, String(nodeId), leaseExpires, ...params],
      );
      const changedRows = Number(upd.affectedRows || 0);
      if (!changedRows) return null;

      // Retrieve exactly that job (the node_id + lease match guarantees ownership)
      const [rows] = await pool.execute(
        `SELECT j.*, u.email AS user_email, d.device_name AS device_name,
                s.plan_id AS sub_plan_id, s.status AS sub_status,
                p.code AS plan_code, p.name AS plan_name
           FROM provisioning_jobs j
           JOIN users u ON j.user_id = u.id
           LEFT JOIN vpn_devices d ON d.id = j.device_id
           LEFT JOIN subscriptions s ON s.id = j.subscription_id
           LEFT JOIN plans p ON p.id = s.plan_id
          WHERE j.lease_owner = ? AND j.status = 'processing' AND j.node_id = ?
          ORDER BY j.id DESC LIMIT 1`,
        [String(nodeId), nodeId],
      );
      return rows[0] || null;
    },

    /**
     * Transition a job the node owns into completed/failed state.
     * Idempotent by (job_id, node_id) — completing an already completed
     * job is a no-op that returns the existing row.
     */
    async complete(jobId, nodeId, { safeSummary, resultJson = null, wgPeerSnapshot = null }) {
      // Append a result row for traceability
      await pool.execute(
        `INSERT INTO provisioning_job_results
            (job_id, node_id, result_status, safe_summary, result_json)
         VALUES (?, ?, 'succeeded', ?, ?)`,
        [jobId, nodeId, String(safeSummary || 'completed by node').slice(0, 512),
         resultJson ? JSON.stringify(resultJson) : null],
      );
      await pool.execute(
        `UPDATE provisioning_jobs
            SET status = 'completed',
                completed_at = CURRENT_TIMESTAMP(6),
                wg_peer_id_snapshot = COALESCE(?, wg_peer_id_snapshot),
                last_error_code = NULL,
                last_error_message = NULL,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND node_id = ? AND lease_owner = ? AND status IN ('processing','completed')`,
        [wgPeerSnapshot || null, jobId, nodeId, String(nodeId)],
      );
      return this.findById(jobId);
    },

    async fail(jobId, nodeId, { errorCode = 'EXECUTION_ERROR', errorMessage = null, safeSummary = null, resultJson = null }) {
      await pool.execute(
        `INSERT INTO provisioning_job_results
            (job_id, node_id, result_status, safe_summary, result_json)
         VALUES (?, ?, 'failed', ?, ?)`,
        [jobId, nodeId, String(safeSummary || errorMessage || 'job failed').slice(0, 512),
         resultJson ? JSON.stringify(resultJson) : null],
      );
      const [[row]] = await pool.execute(
        `SELECT attempt_count, max_attempts FROM provisioning_jobs WHERE id = ? LIMIT 1`,
        [jobId],
      );
      const dead = row && row.attempt_count >= row.max_attempts;
      await pool.execute(
        `UPDATE provisioning_jobs
            SET status = ?,
                last_error_code = ?,
                last_error_message = ?,
                lease_owner = NULL,
                lease_expires_at = NULL,
                completed_at = CASE WHEN ? THEN CURRENT_TIMESTAMP(6) ELSE NULL END,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND node_id = ?`,
        [dead ? 'failed' : 'pending',
         String(errorCode || 'EXECUTION_ERROR').slice(0, 64),
         String(errorMessage || '').slice(0, 2000),
         dead ? 1 : 0,
         jobId, nodeId],
      );
      return this.findById(jobId);
    },

    /**
     * Append a claim trace row (used by tests and admin visibility).
     */
    async appendResult(jobId, nodeId, { resultStatus = 'claimed', safeSummary = null, resultJson = null }) {
      return pool.execute(
        `INSERT INTO provisioning_job_results
            (job_id, node_id, result_status, safe_summary, result_json)
         VALUES (?, ?, ?, ?, ?)`,
        [jobId, nodeId, resultStatus, String(safeSummary || '').slice(0, 512),
         resultJson ? JSON.stringify(resultJson) : null],
      );
    },

    /**
     * Admin: retry a failed/cancelled job by clearing its lease and
     * resetting attempt_count so the node-agent can claim it again.
     */
    async retry(jobId) {
      const [upd] = await pool.execute(
        `UPDATE provisioning_jobs
            SET status = 'pending',
                attempt_count = 0,
                lease_owner = NULL,
                lease_expires_at = NULL,
                started_at = NULL,
                completed_at = NULL,
                last_error_code = NULL,
                last_error_message = NULL,
                node_id = COALESCE(node_id, (SELECT n.id FROM (SELECT id FROM vpn_nodes WHERE status='active' ORDER BY id ASC LIMIT 1) n)),
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND status IN ('failed','cancelled','completed','pending','processing')`,
        [jobId],
      );
      if (!Number(upd.affectedRows || 0)) return null;
      return this.findById(jobId);
    },

    /**
     * Admin: archive legacy device-less pending jobs by marking
     * node_code_assignment = '__LEGACY__' so they are never claimed.
     * Never deletes financial/customer records.
     */
    async archiveLegacy({ dryRun = true } = {}) {
      const [[{ n }]] = await pool.execute(
        `SELECT COUNT(*) AS n FROM provisioning_jobs
           WHERE status IN ('pending','processing','failed','completed')
             AND (node_code_assignment IS NULL
                  OR node_code_assignment NOT IN (SELECT code FROM vpn_nodes WHERE code IS NOT NULL))
             AND node_code_assignment <> '__LEGACY__'`,
      );
      if (dryRun) return { dryRun: true, wouldArchiveCount: Number(n || 0) };
      const [upd] = await pool.execute(
        `UPDATE provisioning_jobs
            SET node_code_assignment = '__LEGACY__', updated_at = CURRENT_TIMESTAMP(6)
          WHERE status IN ('pending','processing','failed','completed')
            AND (node_code_assignment IS NULL
                 OR node_code_assignment NOT IN (SELECT code FROM vpn_nodes WHERE code IS NOT NULL))
            AND node_code_assignment <> '__LEGACY__'
          LIMIT 10000`,
      );
      return { dryRun: false, archivedCount: Number(upd.affectedRows || 0), scanned: Number(n || 0) };
    },

    /**
     * Admin: bulk retry all failed jobs that still have a device_id.
     */
    async bulkRetryFailed() {
      const [rows] = await pool.execute(
        `SELECT id FROM provisioning_jobs
          WHERE status = 'failed' AND device_id IS NOT NULL
          ORDER BY id ASC LIMIT 1000`,
      );
      const retried = [];
      for (const r of rows) {
        const j = await this.retry(Number(r.id));
        if (j) retried.push(Number(j.id));
      }
      return { attempted: rows.length, retried };
    },

    /**
     * Admin: filtered job list + summary counts for the operations page.
     */
    async listWithFilters({ status = null, jobType = null, nodeId = null, search = null, limit = 50, offset = 0 } = {}) {
      const where = [];
      const params = [];
      if (status) { where.push('j.status = ?'); params.push(status); }
      if (jobType) { where.push('j.job_type = ?'); params.push(jobType); }
      if (nodeId) { where.push('j.node_id = ?'); params.push(Number(nodeId)); }
      if (search) {
        where.push('(u.email LIKE ? OR j.idempotency_key LIKE ?)');
        const like = `%${search}%`;
        params.push(like, like);
      }
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 50));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      const sql = `SELECT j.*, u.email AS user_email, d.device_name AS device_name,
                n.code AS node_code, n.name AS node_name,
                s.status AS sub_status
           FROM provisioning_jobs j
           JOIN users u ON j.user_id = u.id
           LEFT JOIN vpn_devices d ON d.id = j.device_id
           LEFT JOIN vpn_nodes n ON n.id = j.node_id
           LEFT JOIN subscriptions s ON s.id = j.subscription_id
          ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
          ORDER BY j.id DESC LIMIT ${lim} OFFSET ${off}`;
      const [rows] = await pool.query(sql, params);
      return rows;
    },

    async summary() {
      const [[row]] = await pool.execute(
        `SELECT
           SUM(status='pending') AS pending,
           SUM(status='processing') AS processing,
           SUM(status='failed') AS failed,
           SUM(status='completed') AS completed,
           SUM(status='cancelled') AS cancelled,
           SUM(status='pending' AND device_id IS NULL) AS deviceless_pending,
           SUM(node_code_assignment = '__LEGACY__') AS legacy
         FROM provisioning_jobs`,
      );
      return {
        pending: Number(row?.pending || 0),
        processing: Number(row?.processing || 0),
        failed: Number(row?.failed || 0),
        completed: Number(row?.completed || 0),
        cancelled: Number(row?.cancelled || 0),
        devicelessPending: Number(row?.deviceless_pending || 0),
        legacy: Number(row?.legacy || 0),
      };
    },
  };

  provisioningJobsExtended.enqueueJobForPeerIdempotent = async ({ peer, jobType, reason = null }) => {
    if (!peer || !peer.id) return null;
    if (!peer.wg_peer_id || !peer.node_id || !peer.device_id) return null;
    if (['disabled', 'revoked'].includes(String(peer.status))) return null;

    let existing;
    if (pool._tables?.provisioning_jobs) {
      existing = pool._tables.provisioning_jobs
        .filter((job) =>
          String(job.subscription_id) === String(peer.subscription_id) &&
          String(job.device_id) === String(peer.device_id) &&
          String(job.node_id) === String(peer.node_id) &&
          String(job.job_type) === String(jobType) &&
          String(job.wg_peer_id_snapshot) === String(peer.wg_peer_id)
        )
        .sort((a, b) => Number(b.id || 0) - Number(a.id || 0))
        .slice(0, 20);
    } else {
      const [rows] = await pool.execute(
        `SELECT id, status, attempt_count, max_attempts
           FROM provisioning_jobs
          WHERE subscription_id = ?
            AND device_id = ?
            AND node_id = ?
            AND job_type = ?
            AND wg_peer_id_snapshot = ?
          ORDER BY id DESC
          LIMIT 20`,
        [peer.subscription_id, peer.device_id, peer.node_id, jobType, peer.wg_peer_id],
      );
      existing = rows;
    }

    for (const job of existing) {
      if (['pending', 'processing'].includes(String(job.status))) return null;
      if (
        String(job.status) === 'completed' &&
        jobType === 'disable_peer' &&
        String(peer.status) === 'disabled'
      ) {
        return null;
      }
    }

    const latest = existing[0];
    if (
      latest &&
      String(latest.status) === 'failed' &&
      Number(latest.attempt_count || 0) < Number(latest.max_attempts || 0)
    ) {
      return null;
    }

    const idemBase = reason === 'expiry'
      ? `expiry_disable_peer_${peer.subscription_id}_${peer.id}_${peer.wg_peer_id}`
      : `${jobType}_peer_${peer.id}_${peer.wg_peer_id}`;
    const retrySuffix = latest && String(latest.status) === 'failed'
      ? `_retry_${Number(latest.id)}`
      : '';
    const idem = `${idemBase}${retrySuffix}`;
    try {
      const [res] = await pool.execute(
        `INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
        [peer.user_id, peer.subscription_id, peer.device_id, peer.node_id, jobType, idem, peer.wg_peer_id],
      );
      return Number(res.insertId);
    } catch (err) {
      if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) return null;
      throw err;
    }
  };

  provisioningJobsExtended.enqueueJobsForSubPeersByStatus = async ({ subscriptionId, statuses, jobType }) => {
    const peers = await vpnWgPeers.listByStatusesAndSubscription(subscriptionId, statuses);
    const out = [];
    for (const p of peers) {
      const id = await provisioningJobsExtended.enqueueJobForPeerIdempotent({ peer: p, jobType });
      if (id) out.push(id);
    }
    return out;
  };
  provisioningJobsExtended.enqueueExpiryDisableJobsForActiveExpiredPeers = async () => {
    let peers;
    if (pool._tables?.vpn_wg_peers && pool._tables?.subscriptions) {
      const expiredSubIds = new Set(
        pool._tables.subscriptions
          .filter((s) => String(s.status) === 'expired')
          .map((s) => String(s.id))
      );
      peers = pool._tables.vpn_wg_peers
        .filter((p) =>
          expiredSubIds.has(String(p.subscription_id)) &&
          String(p.status) === 'active' &&
          p.wg_peer_id != null &&
          p.node_id != null
        )
        .sort((a, b) => Number(a.id || 0) - Number(b.id || 0));
    } else {
      const [rows] = await pool.execute(
        `SELECT vp.*
           FROM vpn_wg_peers vp
           JOIN subscriptions s ON s.id = vp.subscription_id
          WHERE s.status = 'expired'
            AND vp.status = 'active'
            AND vp.wg_peer_id IS NOT NULL
            AND vp.node_id IS NOT NULL
          ORDER BY vp.id ASC`,
      );
      peers = rows;
    }
    const out = [];
    for (const peer of peers) {
      const id = await provisioningJobsExtended.enqueueJobForPeerIdempotent({
        peer,
        jobType: 'disable_peer',
        reason: 'expiry',
      });
      if (id) out.push(id);
    }
    return out;
  };
  provisioningJobsExtended.enqueueJobForPeer = async ({ peer, jobType }) => {
    const idem = `${jobType}_peer_${peer.id}_${Date.now()}_${Math.floor(Math.random()*1e6)}`;
    const [res] = await pool.execute(
      `INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [peer.user_id, peer.subscription_id, peer.device_id, peer.node_id, jobType, idem, peer.wg_peer_id],
    );
    return { id: Number(res.insertId) };
  };
  provisioningJobsExtended.enqueueTransientPeerJob = async ({ jobType, peer, userId }) => {
    if (!['fetch_config','fetch_qrcode'].includes(jobType)) throw new Error('bad transient job type');
    const idem = `${jobType}_peer_${peer.id}_${Date.now()}_${Math.floor(Math.random()*1e6)}`;
    const [res] = await pool.execute(
      `INSERT INTO provisioning_jobs (user_id, subscription_id, device_id, node_id, job_type, status, idempotency_key, wg_peer_id_snapshot)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
      [userId, peer.subscription_id, peer.device_id, peer.node_id, jobType, idem, peer.wg_peer_id],
    );
    return { id: Number(res.insertId) };
  };
  provisioningJobsExtended.waitForJobResult = async (jobId, { timeoutMs = 90000, intervalMs = 500 } = {}) => {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const [rows] = await pool.execute(
        `SELECT j.id, j.status, j.completed_at, j.last_error_code, j.last_error_message,
                r.result_status, r.safe_summary, r.result_json, r.created_at AS result_created_at
           FROM provisioning_jobs j
           LEFT JOIN provisioning_job_results r ON r.job_id = j.id
             AND r.result_status IN ('succeeded','failed','dry-run')
          WHERE j.id = ?
          ORDER BY r.id DESC LIMIT 1`,
        [jobId],
      );
      const r = rows[0];
      if (r && (r.status === 'completed' || r.status === 'failed')) return r;
      await new Promise(res => setTimeout(res, intervalMs));
    }
    throw new Error('Transient job timed out.');
  };

  // ── Payment Methods ──────────────────────────────────────────────
  const PAYMENT_METHOD_COLS = `id, code, display_name, enabled, recipient_name, instructions,
         qr_storage_path, qr_mime_type, qr_size_bytes, sort_order, created_at, updated_at, updated_by`;

  const paymentMethods = {
    async listAll() {
      const [rows] = await pool.execute(
        `SELECT ${PAYMENT_METHOD_COLS} FROM payment_methods ORDER BY sort_order ASC, id ASC`
      );
      return rows;
    },
    async listEnabled() {
      const [rows] = await pool.execute(
        `SELECT id, code, display_name, recipient_name, instructions,
                qr_storage_path, sort_order
           FROM payment_methods
          WHERE enabled = 1 AND qr_storage_path IS NOT NULL
          ORDER BY sort_order ASC, id ASC`
      );
      return rows;
    },
    async findByCode(code) {
      const [rows] = await pool.execute(
        `SELECT ${PAYMENT_METHOD_COLS} FROM payment_methods WHERE code = ? LIMIT 1`,
        [code]
      );
      return rows[0] || null;
    },
    async update(code, fields) {
      const cols = [];
      const params = [];
      const fieldMap = {
        displayName: 'display_name', enabled: 'enabled', recipientName: 'recipient_name',
        instructions: 'instructions', qrStoragePath: 'qr_storage_path', qrMimeType: 'qr_mime_type',
        qrSizeBytes: 'qr_size_bytes', sortOrder: 'sort_order', updatedBy: 'updated_by',
      };
      for (const [key, value] of Object.entries(fields)) {
        const col = fieldMap[key];
        if (!col) continue;
        cols.push(`${col} = ?`);
        if (typeof value === 'boolean') params.push(value ? 1 : 0);
        else if (value === null) params.push(null);
        else params.push(value);
      }
      if (cols.length === 0) return this.findByCode(code);
      cols.push('updated_at = CURRENT_TIMESTAMP(6)');
      params.push(code);
      await pool.execute(`UPDATE payment_methods SET ${cols.join(', ')} WHERE code = ?`, params);
      return this.findByCode(code);
    },
    async setQr(code, storagePath, mimeType, sizeBytes, updatedBy) {
      return this.update(code, { qrStoragePath: storagePath, qrMimeType: mimeType, qrSizeBytes: sizeBytes, updatedBy });
    },
    async removeQr(code, updatedBy) {
      return this.update(code, { qrStoragePath: null, qrMimeType: null, qrSizeBytes: null, updatedBy });
    },
  };

  // ── Business Settings ────────────────────────────────────────────
  const businessSettings = {
    async getAll() {
      const [rows] = await pool.execute(
        `SELECT setting_key, setting_value FROM business_settings`
      );
      const obj = {};
      for (const r of rows) obj[r.setting_key] = r.setting_value;
      return obj;
    },
    async get(key) {
      const [rows] = await pool.execute(
        `SELECT setting_value FROM business_settings WHERE setting_key = ? LIMIT 1`, [key]
      );
      return rows[0]?.setting_value ?? null;
    },
    async set(key, value, updatedBy = null) {
      await pool.execute(
        `INSERT INTO business_settings (setting_key, setting_value, updated_by)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by), updated_at = CURRENT_TIMESTAMP(6)`,
        [key, value == null ? null : String(value), updatedBy]
      );
      return value;
    },
    async setMany(settings, updatedBy = null) {
      for (const [key, value] of Object.entries(settings)) {
        await this.set(key, value, updatedBy);
      }
      return this.getAll();
    },
  };


  // ── Subscription Access Tokens ───────────────────────────────────
  //
  // These tokens back stable customer profile/subscription URLs.
  // Only the SHA-256 hash is stored in MySQL. The plaintext token is
  // returned once to the authenticated customer and must never be logged.
  const subscriptionAccessTokens = {
    async create({ userId, subscriptionId, deviceId = null, tokenHash, tokenPrefix }) {
      const [res] = await pool.execute(
        `INSERT INTO subscription_access_tokens
            (user_id, subscription_id, device_id, token_hash, token_prefix, status)
         VALUES (?, ?, ?, ?, ?, 'active')`,
        [
          userId,
          subscriptionId,
          deviceId || null,
          String(tokenHash),
          String(tokenPrefix).slice(0, 16),
        ],
      );

      return this.findById(res.insertId);
    },

    async findById(id) {
      const [rows] = await pool.execute(
        `SELECT id, user_id, subscription_id, device_id, token_hash, token_prefix,
                status, created_at, last_used_at, revoked_at
           FROM subscription_access_tokens
          WHERE id = ?
          LIMIT 1`,
        [id],
      );

      return rows[0] || null;
    },

    async findActiveByHash(tokenHash) {
      const [rows] = await pool.execute(
        `SELECT id, user_id, subscription_id, device_id, token_hash, token_prefix,
                status, created_at, last_used_at, revoked_at
           FROM subscription_access_tokens
          WHERE token_hash = ?
            AND status = 'active'
          LIMIT 1`,
        [String(tokenHash)],
      );

      return rows[0] || null;
    },

    async findLatestActiveForSubscription({ userId, subscriptionId }) {
      const [rows] = await pool.execute(
        `SELECT id, user_id, subscription_id, device_id, token_hash, token_prefix,
                status, created_at, last_used_at, revoked_at
           FROM subscription_access_tokens
          WHERE user_id = ?
            AND subscription_id = ?
            AND status = 'active'
          ORDER BY id DESC
          LIMIT 1`,
        [userId, subscriptionId],
      );

      return rows[0] || null;
    },

    async findLatestActiveForInstallation({ userId, subscriptionId, deviceId }) {
      const [rows] = await pool.execute(
        `SELECT id, user_id, subscription_id, device_id, token_hash, token_prefix,
                status, created_at, last_used_at, revoked_at
           FROM subscription_access_tokens
          WHERE user_id = ?
            AND subscription_id = ?
            AND device_id = ?
            AND status = 'active'
          ORDER BY id DESC
          LIMIT 1`,
        [userId, subscriptionId, deviceId],
      );

      return rows[0] || null;
    },

    async touchLastUsed(id) {
      await pool.execute(
        `UPDATE subscription_access_tokens
            SET last_used_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?
            AND status = 'active'`,
        [id],
      );

      return true;
    },

    async revoke(id) {
      await pool.execute(
        `UPDATE subscription_access_tokens
            SET status = 'revoked',
                revoked_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?
            AND status = 'active'`,
        [id],
      );

      return this.findById(id);
    },

    async revokeAllForSubscription({ userId, subscriptionId }) {
      const [res] = await pool.execute(
        `UPDATE subscription_access_tokens
            SET status = 'revoked',
                revoked_at = CURRENT_TIMESTAMP(6)
          WHERE user_id = ?
            AND subscription_id = ?
            AND status = 'active'`,
        [userId, subscriptionId],
      );

      return {
        revokedCount: Number(res.affectedRows || 0),
      };
    },
  };

  // ── Receipt cleanup queue ─────────────────────────────────────────
  const receiptCleanupQueue = {
    async enqueue({ objectPath, source, paymentId = null, orderId = null, maxAttempts = 5 }) {
      const [res] = await pool.execute(
        `INSERT INTO receipt_cleanup_queue (object_path, source, payment_id, order_id, max_attempts)
         VALUES (?, ?, ?, ?, ?)`,
        [objectPath, source, paymentId, orderId, maxAttempts]
      );
      return { id: res.insertId };
    },
    async listPending({ limit = 100 } = {}) {
      const [rows] = await pool.execute(
        `SELECT * FROM receipt_cleanup_queue
          WHERE resolved_at IS NULL AND attempt_count < max_attempts
          ORDER BY id ASC LIMIT ?`,
        [limit]
      );
      return rows;
    },
    async markAttempt(id, error = null) {
      await pool.execute(
        `UPDATE receipt_cleanup_queue
            SET attempt_count = attempt_count + 1,
                last_error = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [error ? String(error).slice(0, 512) : null, id]
      );
    },
    async resolve(id) {
      await pool.execute(
        `UPDATE receipt_cleanup_queue
            SET resolved_at = CURRENT_TIMESTAMP(6),
                last_error = NULL,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [id]
      );
    },
  };

  // ==== Referral system (V1) =============================================
  // See migration 0012_referral_system.js for schema and idempotency notes.

  const referralCodes = {
    async findByCode(code) {
      const [rows] = await pool.execute(
        `SELECT rc.*, u.email AS referrer_email, u.status AS referrer_user_status
           FROM referral_codes rc
           JOIN users u ON u.id = rc.user_id
          WHERE rc.code = ? AND rc.status = 'active' LIMIT 1`,
        [code]
      );
      return rows[0] || null;
    },
    async findByUserId(userId) {
      const [rows] = await pool.execute(
        `SELECT * FROM referral_codes WHERE user_id = ? LIMIT 1`,
        [userId]
      );
      return rows[0] || null;
    },
    async create(userId, code) {
      await pool.execute(
        `INSERT INTO referral_codes (user_id, code, status)
         VALUES (?, ?, 'active')`,
        [userId, code]
      );
      return this.findByUserId(userId);
    },
    async ensureForUser(userId, { generate, maxRetries = 12 } = {}) {
      const existing = await this.findByUserId(userId);
      if (existing) return existing;
      const gen = typeof generate === 'function' ? generate : null;
      if (!gen) {
        const e = new Error('REFERRAL_CODE_NO_GENERATOR');
        throw e;
      }
      let lastErr = null;
      for (let attempt = 0; attempt < maxRetries; attempt++) {
        const code = gen();
        if (!code) break;
        try {
          return await this.create(userId, code);
        } catch (err) {
          if (err && (err.code === 'ER_DUP_ENTRY' || err.errno === 1062)) {
            lastErr = err;
            continue;
          }
          throw err;
        }
      }
      const e = new Error('REFERRAL_CODE_GENERATION_EXHAUSTED');
      e.cause = lastErr;
      throw e;
    },
    async deactivate(userId) {
      await pool.execute(
        `UPDATE referral_codes SET status = 'revoked', updated_at = CURRENT_TIMESTAMP(6) WHERE user_id = ?`,
        [userId]
      );
      return this.findByUserId(userId);
    },
  };

  const referralAttributions = {
    async create({ referredUserId, referrerUserId, referralCodeId, registrationSource = null }) {
      await pool.execute(
        `INSERT INTO referral_attributions
           (referred_user_id, referrer_user_id, referral_code_id, registration_source, status)
         VALUES (?, ?, ?, ?, 'active')`,
        [referredUserId, referrerUserId, referralCodeId, registrationSource]
      );
      return this.findByReferredUserId(referredUserId);
    },
    async findByReferredUserId(userId) {
      const [rows] = await pool.execute(
        `SELECT * FROM referral_attributions WHERE referred_user_id = ? LIMIT 1`,
        [userId]
      );
      return rows[0] || null;
    },
    async countActiveByReferrerUserId(referrerUserId) {
      const [[row]] = await pool.execute(
        `SELECT COUNT(*) AS c FROM referral_attributions WHERE referrer_user_id = ? AND status = 'active'`,
        [referrerUserId]
      );
      return Number(row?.c || 0);
    },
    async listByReferrerUserId(referrerUserId, { limit = 50, offset = 0 } = {}) {
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 50));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      const [rows] = await pool.execute(
        `SELECT a.*, u.email AS referred_email, u.created_at AS referred_registered_at
           FROM referral_attributions a
           JOIN users u ON u.id = a.referred_user_id
          WHERE a.referrer_user_id = ?
          ORDER BY a.id DESC LIMIT ${lim} OFFSET ${off}`,
        [referrerUserId]
      );
      return rows;
    },
    async listForAdmin({ referrerUserId = null, limit = 50, offset = 0 } = {}) {
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 50));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      const where = [];
      const params = [];
      if (referrerUserId) {
        where.push('a.referrer_user_id = ?');
        params.push(Number(referrerUserId));
      }
      const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';
      const [rows] = await pool.query(
        `SELECT a.*, ru.email AS referrer_email, uu.email AS referred_email
           FROM referral_attributions a
           JOIN users ru ON ru.id = a.referrer_user_id
           JOIN users uu ON uu.id = a.referred_user_id
          ${whereClause}
          ORDER BY a.id DESC LIMIT ${lim} OFFSET ${off}`,
        params
      );
      return rows;
    },
  };

  const referralCommissions = {
    async create({ attributionId, referrerUserId, referredUserId, qualifyingOrderId,
                   orderAmount, orderCurrency, commissionRate, commissionAmount }) {
      const [res] = await pool.execute(
        `INSERT INTO referral_commissions
           (attribution_id, referrer_user_id, referred_user_id, qualifying_order_id,
            order_amount, order_currency, commission_rate, commission_amount, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
        [attributionId, referrerUserId, referredUserId, qualifyingOrderId,
         orderAmount, orderCurrency, commissionRate, commissionAmount]
      );
      return this.findById(res.insertId);
    },
    async findById(id) {
      const [rows] = await pool.execute(
        `SELECT * FROM referral_commissions WHERE id = ? LIMIT 1`,
        [id]
      );
      return rows[0] || null;
    },
    async findByOrderId(orderId) {
      const [rows] = await pool.execute(
        `SELECT * FROM referral_commissions WHERE qualifying_order_id = ? LIMIT 1`,
        [orderId]
      );
      return rows[0] || null;
    },
    async findByAttributionId(attributionId) {
      const [rows] = await pool.execute(
        `SELECT * FROM referral_commissions WHERE attribution_id = ? LIMIT 1`,
        [attributionId]
      );
      return rows[0] || null;
    },
    async findByReferredUserId(userId) {
      const [rows] = await pool.execute(
        `SELECT * FROM referral_commissions WHERE referred_user_id = ? LIMIT 1`,
        [userId]
      );
      return rows[0] || null;
    },
    async listByReferrerUserId(referrerUserId, { limit = 50, offset = 0 } = {}) {
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 50));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      const [rows] = await pool.execute(
        `SELECT c.*, u.email AS referred_email, o.order_number AS qualifying_order_number
           FROM referral_commissions c
           JOIN users u ON u.id = c.referred_user_id
           LEFT JOIN orders o ON o.id = c.qualifying_order_id
          WHERE c.referrer_user_id = ?
          ORDER BY c.id DESC LIMIT ${lim} OFFSET ${off}`,
        [referrerUserId]
      );
      return rows;
    },
    async getSummaryForReferrer(referrerUserId) {
      const [[row]] = await pool.execute(
        `SELECT
           COUNT(*) AS invited_count,
           SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_customers,
           SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
           SUM(CASE WHEN status = 'paid' THEN commission_amount ELSE 0 END) AS paid_commission,
           SUM(CASE WHEN status = 'pending' THEN commission_amount ELSE 0 END) AS pending_commission,
           SUM(CASE WHEN status IN ('pending','paid') THEN commission_amount ELSE 0 END) AS total_earned,
           MAX(order_currency) AS currency
         FROM referral_commissions
         WHERE referrer_user_id = ?`,
        [referrerUserId]
      );
      return row || {};
    },
    async getSummaryForAdmin() {
      const [[row]] = await pool.execute(
        `SELECT
           COUNT(*) AS total_commissions,
           COUNT(DISTINCT referrer_user_id) AS total_referrers,
           COUNT(DISTINCT referred_user_id) AS total_referred_customers,
           SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
           SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paid_count,
           SUM(CASE WHEN status = 'voided' THEN 1 ELSE 0 END) AS voided_count,
           SUM(CASE WHEN status = 'pending' THEN commission_amount ELSE 0 END) AS pending_commission,
           SUM(CASE WHEN status = 'paid' THEN commission_amount ELSE 0 END) AS paid_commission,
           MAX(order_currency) AS currency
         FROM referral_commissions`
      );
      return row || {};
    },
    async listForAdmin({ status = null, search = null, limit = 50, offset = 0 } = {}) {
      const where = [];
      const params = [];
      if (status) {
        where.push('c.status = ?');
        params.push(status);
      }
      if (search) {
        where.push('(ru.email LIKE ? OR uu.email LIKE ? OR o.order_number LIKE ?)');
        const like = `%${search}%`;
        params.push(like, like, like);
      }
      const lim = Math.max(1, Math.min(500, Number.isFinite(+limit) ? parseInt(limit, 10) : 50));
      const off = Math.max(0, Number.isFinite(+offset) ? parseInt(offset, 10) : 0);
      const whereClause = where.length ? 'WHERE ' + where.join(' AND ') : '';
      const [rows] = await pool.query(
        `SELECT c.*, ru.email AS referrer_email, uu.email AS referred_email,
                o.order_number AS qualifying_order_number
           FROM referral_commissions c
           JOIN users ru ON ru.id = c.referrer_user_id
           JOIN users uu ON uu.id = c.referred_user_id
           LEFT JOIN orders o ON o.id = c.qualifying_order_id
          ${whereClause}
          ORDER BY c.id DESC LIMIT ${lim} OFFSET ${off}`,
        params
      );
      return rows;
    },
    async markPaid(id, { paidBy, payoutReference = null, payoutNote = null }) {
      await pool.execute(
        `UPDATE referral_commissions
            SET status = 'paid',
                paid_at = COALESCE(paid_at, CURRENT_TIMESTAMP(6)),
                paid_by = ?,
                payout_reference = ?,
                payout_note = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND status = 'pending'`,
        [paidBy, payoutReference, payoutNote, id]
      );
      return this.findById(id);
    },
    async markVoided(id, { voidedBy, reason = null }) {
      await pool.execute(
        `UPDATE referral_commissions
            SET status = 'voided',
                voided_at = COALESCE(voided_at, CURRENT_TIMESTAMP(6)),
                voided_by = ?,
                voided_reason = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND status IN ('pending','paid')`,
        [voidedBy, reason, id]
      );
      return this.findById(id);
    },
    async restorePending(id) {
      await pool.execute(
        `UPDATE referral_commissions
            SET status = 'pending',
                voided_at = NULL,
                voided_by = NULL,
                voided_reason = NULL,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ? AND status = 'voided'`,
        [id]
      );
      return this.findById(id);
    },
  };

  const upstreamSubscriptions = {
    async listAll() {
      const [rows] = await pool.execute(
        `SELECT u.*,
                COUNT(s.id) AS assigned_customer_count
           FROM upstream_subscriptions u
           LEFT JOIN subscriptions s ON s.upstream_subscription_id = u.id
          GROUP BY u.id
          ORDER BY u.id DESC`
      );
      return rows;
    },
    async listActive() {
      const [rows] = await pool.execute(
        `SELECT u.*,
                COUNT(s.id) AS assigned_customer_count
           FROM upstream_subscriptions u
           LEFT JOIN subscriptions s ON s.upstream_subscription_id = u.id AND s.status = 'active'
          WHERE u.status = 'active'
          GROUP BY u.id
          ORDER BY u.name ASC, u.id DESC`
      );
      return rows;
    },
    async findById(id) {
      const [rows] = await pool.execute(
        `SELECT u.*,
                COUNT(s.id) AS assigned_customer_count
           FROM upstream_subscriptions u
           LEFT JOIN subscriptions s ON s.upstream_subscription_id = u.id
          WHERE u.id = ?
          GROUP BY u.id
          LIMIT 1`,
        [id]
      );
      if (!rows[0]) return null;
      const upstream = rows[0];
      const [assignedCustomers] = await pool.execute(
        `SELECT s.id AS subscription_id, s.user_id, s.status AS subscription_status,
                s.starts_at, s.expires_at, s.assigned_at,
                u.email AS user_email, p.name AS plan_name
           FROM subscriptions s
           JOIN users u ON s.user_id = u.id
           JOIN plans p ON s.plan_id = p.id
          WHERE s.upstream_subscription_id = ?
          ORDER BY s.assigned_at DESC, s.id DESC`,
        [id]
      );
      return { ...upstream, assignedCustomers };
    },
    async create(data) {
      const [res] = await pool.execute(
        `INSERT INTO upstream_subscriptions
           (name, provider, subscription_url, cost, currency, purchase_date, expiry_date, status, capacity_notes, internal_notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.name,
          data.provider,
          data.subscriptionUrl || data.subscription_url || null,
          data.cost || 0,
          data.currency || 'CNY',
          data.purchaseDate || data.purchase_date || null,
          data.expiryDate || data.expiry_date || null,
          data.status || 'active',
          data.capacityNotes || data.capacity_notes || null,
          data.internalNotes || data.internal_notes || null,
        ]
      );
      return this.findById(res.insertId);
    },
    async update(id, data) {
      await pool.execute(
        `UPDATE upstream_subscriptions
            SET name = ?,
                provider = ?,
                subscription_url = ?,
                cost = ?,
                currency = ?,
                purchase_date = ?,
                expiry_date = ?,
                status = ?,
                capacity_notes = ?,
                internal_notes = ?,
                updated_at = CURRENT_TIMESTAMP(6)
          WHERE id = ?`,
        [
          data.name,
          data.provider,
          data.subscriptionUrl || data.subscription_url || null,
          data.cost || 0,
          data.currency || 'CNY',
          data.purchaseDate || data.purchase_date || null,
          data.expiryDate || data.expiry_date || null,
          data.status || 'active',
          data.capacityNotes || data.capacity_notes || null,
          data.internalNotes || data.internal_notes || null,
          id,
        ]
      );
      return this.findById(id);
    },
    async updateStatus(id, status) {
      await pool.execute(
        `UPDATE upstream_subscriptions SET status = ?, updated_at = CURRENT_TIMESTAMP(6) WHERE id = ?`,
        [status, id]
      );
      return this.findById(id);
    },
    async delete(id) {
      const [activeAssigned] = await pool.execute(
        `SELECT COUNT(*) AS c FROM subscriptions WHERE upstream_subscription_id = ?`,
        [id]
      );
      if (activeAssigned[0]?.c > 0) {
        throw new Error('Cannot delete upstream subscription with assigned customers. Unassign or reassign customers first.');
      }
      return pool.execute(`DELETE FROM upstream_subscriptions WHERE id = ?`, [id]);
    },
  };

  const resellerAdmin = {
    async getDashboardSummary() {
      const [[customersCount]] = await pool.execute(
        `SELECT COUNT(*) AS total_customers FROM users WHERE role = 'customer'`
      );
      const [[subsCount]] = await pool.execute(
        `SELECT 
           COUNT(CASE WHEN status = 'active' AND (expires_at IS NULL OR expires_at > NOW()) THEN 1 END) AS active_customers,
           COUNT(CASE WHEN status = 'expired' OR (expires_at IS NOT NULL AND expires_at <= NOW()) THEN 1 END) AS expired_customers,
           COUNT(CASE WHEN status = 'active' AND (expires_at IS NULL OR expires_at > NOW()) AND (upstream_subscription_id IS NULL) THEN 1 END) AS unassigned_paid_customers
         FROM subscriptions`
      );
      const [[ordersCount]] = await pool.execute(
        `SELECT COUNT(*) AS pending_payments FROM orders WHERE status IN ('pending_payment', 'payment_review')`
      );
      const [[upstreamCount]] = await pool.execute(
        `SELECT 
           COUNT(CASE WHEN status = 'active' THEN 1 END) AS active_upstream,
           COUNT(CASE WHEN status = 'active' AND expiry_date IS NOT NULL AND expiry_date <= DATE_ADD(NOW(), INTERVAL 7 DAY) THEN 1 END) AS expiring_upstream
         FROM upstream_subscriptions`
      );
      const [[revenueCount]] = await pool.execute(
        `SELECT COALESCE(SUM(amount), 0) AS total_revenue FROM orders WHERE status = 'approved'`
      );
      const [[costCount]] = await pool.execute(
        `SELECT COALESCE(SUM(cost), 0) AS total_upstream_cost FROM upstream_subscriptions WHERE status = 'active'`
      );

      const totalRevenue = Number(revenueCount.total_revenue || 0);
      const totalCost = Number(costCount.total_upstream_cost || 0);

      return {
        totalCustomers: Number(customersCount.total_customers || 0),
        activeCustomers: Number(subsCount.active_customers || 0),
        expiredCustomers: Number(subsCount.expired_customers || 0),
        pendingPayments: Number(ordersCount.pending_payments || 0),
        activeUpstream: Number(upstreamCount.active_upstream || 0),
        expiringUpstream: Number(upstreamCount.expiring_upstream || 0),
        unassignedPaidCustomers: Number(subsCount.unassigned_paid_customers || 0),
        totalRevenue,
        totalUpstreamCost: totalCost,
        estimatedGrossProfit: totalRevenue - totalCost,
      };
    },
    async listCustomersForAdmin(params = {}) {
      const search = params.search ? `%${params.search.trim()}%` : null;
      const statusFilter = params.status || null;
      const limit = Math.max(1, Math.min(500, parseInt(params.limit || 50, 10)));
      const offset = Math.max(0, parseInt(params.offset || 0, 10));

      let sql = `
        SELECT u.id AS user_id, u.email, u.status AS user_status, u.created_at AS user_created_at,
               s.id AS subscription_id, s.status AS subscription_status, s.starts_at, s.expires_at,
               s.upstream_subscription_id, s.assigned_at,
               p.name AS plan_name, p.code AS plan_code,
               up.name AS upstream_name, up.provider AS upstream_provider, up.subscription_url AS upstream_subscription_url,
               ord.last_order_status, ord.last_payment_status, ord.last_order_id, ord.last_payment_method
          FROM users u
          LEFT JOIN subscriptions s ON s.user_id = u.id AND s.id = (SELECT id FROM subscriptions WHERE user_id = u.id ORDER BY id DESC LIMIT 1)
          LEFT JOIN plans p ON s.plan_id = p.id
          LEFT JOIN upstream_subscriptions up ON s.upstream_subscription_id = up.id
          LEFT JOIN (
            SELECT o1.user_id, o1.id AS last_order_id, o1.status AS last_order_status, o1.payment_status AS last_payment_status,
                   pm.method AS last_payment_method
              FROM orders o1
              LEFT JOIN payments pm ON pm.order_id = o1.id
             WHERE o1.id IN (SELECT MAX(id) FROM orders GROUP BY user_id)
          ) ord ON ord.user_id = u.id
         WHERE u.role = 'customer'
      `;

      const args = [];

      if (search) {
        sql += ` AND (u.email LIKE ? OR p.name LIKE ? OR up.name LIKE ?)`;
        args.push(search, search, search);
      }

      if (statusFilter === 'unassigned') {
        sql += ` AND s.status = 'active' AND s.upstream_subscription_id IS NULL`;
      } else if (statusFilter === 'active') {
        sql += ` AND s.status = 'active' AND (s.expires_at IS NULL OR s.expires_at > NOW())`;
      } else if (statusFilter === 'expired') {
        sql += ` AND (s.status = 'expired' OR (s.expires_at IS NOT NULL AND s.expires_at <= NOW()))`;
      } else if (statusFilter === 'suspended') {
        sql += ` AND s.status = 'suspended'`;
      } else if (statusFilter === 'pending_payment') {
        sql += ` AND ord.last_order_status IN ('pending_payment', 'payment_review')`;
      }

      sql += ` ORDER BY u.id DESC LIMIT ${limit} OFFSET ${offset}`;

      const [rows] = await pool.query(sql, args);
      return rows;
    }
  };

    return { users, plans, orders, payments, subscriptions, devices, provisioningJobs: provisioningJobsExtended, orderStatusHistory, audit, vpnNodes, nodeSecrets, vpnWgPeers, paymentMethods, businessSettings, subscriptionAccessTokens, receiptCleanupQueue, referralCodes, referralAttributions, referralCommissions, upstreamSubscriptions, resellerAdmin };
}

module.exports = { createRepositories };
