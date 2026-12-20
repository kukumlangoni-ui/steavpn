FROM --platform=linux/amd64 node:22-alpine

# Shadow-su user (node) ships with official node:*-alpine image; switch to non-root for production runtime
ENV APP_HOME=/app \
    NODE_ENV=production \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false

WORKDIR $APP_HOME
RUN mkdir -p $APP_HOME && chown -R node:node $APP_HOME

# Install mariadb-client (provides mysql binary) for one-off secure migration/grant jobs via Cloud SQL socket.
# Not used by the HTTP service at runtime.
# Also install build toolchain (python3/make/g++) ONLY during npm ci so optional native deps can build
# if they leak in; we purge them afterwards to keep the image small.
RUN apk add --no-cache mariadb-client 2>/dev/null || apk add --no-cache mysql-client \
    && apk add --no-cache --virtual .gyp-deps python3 make g++ linux-headers binutils-gold

# Install dependencies FIRST (layer caching benefit).
# If package-lock.json is absent, generate a minimal one via `npm install --package-lock-only` so `npm ci` still works.
COPY --chown=node:node package.json ./
COPY --chown=node:node package-lock.json* ./
USER node
RUN if [ ! -f package-lock.json ]; then npm install --package-lock-only --omit=optional >/dev/null 2>&1; fi \
    && npm ci --omit=dev --omit=optional --no-audit --no-fund \
    || npm install --omit=dev --omit=optional --no-audit --no-fund

# Drop the build toolchain from the final image (we are USER node now, so switch back to root to apk del)
USER root
RUN apk del .gyp-deps 2>/dev/null || true \
    && rm -rf /tmp/* /var/cache/apk/* /root/.npm /root/.cache

# Copy application code (no .env — secrets live in Secret Manager / Cloud Run env)
COPY --chown=node:node services ./services
COPY --chown=node:node scripts ./scripts
# package.json + package-lock.json are already copied in the install layer (before USER node).
# They live in WORKDIR so Node can still resolve package.main.
USER node

EXPOSE 8080
# Cloud Run always sets PORT env variable (default 8080); our config honors PORT over MASTER_API_PORT

# Graceful SIGTERM handling is in services/master-api/index.js (listens for SIGTERM/SIGINT)

# Health check: GET /api/health -> JSON { status:'ok', database:'connected' }
CMD ["node", "services/master-api/index.js"]
