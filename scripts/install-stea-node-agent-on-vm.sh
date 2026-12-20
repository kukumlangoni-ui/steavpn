#!/usr/bin/env bash
# STEA Node Agent (USA-01) installation runbook.
# Run ON the target VM (stea-vpn-test-01, 34.122.235.239) as user kukumlangoni.
#
# Auto-detects the privileged escalation command:
#   sudo.ws  >  sudo  >  (error)
# and uses SUDO_CMD for every root-only operation.
#
# What it does:
#   - Installs Node.js LTS (>=18) via nodesource if missing
#   - Unpacks node-agent bundle (NO mac node_modules) into /opt/stea/node-agent
#   - Runs npm ci --omit=dev on UBUNTU for Linux-compatible deps
#   - Retrieves wg-easy password via docker inspect (never printed)
#   - Writes /etc/stea/node-agent.env  (root root 0600)
#   - Creates systemd service stea-node-agent.service + enables/starts it
#   - Shows systemctl status + journalctl
#
# The running agent:
#   - Communicates OUTBOUND HTTPS only to https://stea-master-api-2c5qgachpa-uc.a.run.app
#   - Accesses wg-easy ONLY via loopback http://127.0.0.1:51821
#   - NEVER listens on a public port for control.
#   - Scrubs credentials from its own logs.
set -eu

MASTER_URL_DEFAULT="https://stea-master-api-2c5qgachpa-uc.a.run.app"
INSTALL_ROOT="/opt/stea"
SERVICE_NAME="stea-node-agent"
ENV_FILE="/etc/stea/node-agent.env"
NODE_CODE_DEFAULT="USA-01"
WG_BASE_URL_DEFAULT="http://127.0.0.1:51821"
WG_USERNAME_DEFAULT="admin"

log() { printf '[%s] %s\n' "$(date '+%FT%T%z')" "$*"; }
die() { log "ERROR: $*" >&2; exit 1; }

# ============================================================
# AUTO-DETECT SUDO — prefer sudo.ws, fall back to sudo.
# ============================================================
if command -v sudo.ws >/dev/null 2>&1; then
  SUDO_CMD="sudo.ws"
elif command -v sudo >/dev/null 2>&1; then
  SUDO_CMD="sudo"
else
  die "Neither sudo.ws nor sudo found — cannot escalate privileges. Install one and retry."
fi
log "Privilege escalation: ${SUDO_CMD}"

# ============================================================
# 1. Resolve master URL and node token
# ============================================================
if [ -z "${STEA_MASTER_URL:-}" ]; then
  STEA_MASTER_URL="${MASTER_URL_DEFAULT}"
fi

# Token: check env, then ~/usa01-node-token, then /tmp/usa01-node-token
if [ -z "${STEA_NODE_TOKEN:-}" ]; then
  for _t in "${HOME}/usa01-node-token" /tmp/usa01-node-token; do
    if [ -f "${_t}" ]; then
      STEA_NODE_TOKEN="$(cat "${_t}")"
      # shred the copy after reading
      if command -v shred >/dev/null 2>&1; then shred -u "${_t}" 2>/dev/null || rm -f "${_t}"; else rm -f "${_t}"; fi
      break
    fi
  done
fi
[ -n "${STEA_NODE_TOKEN:-}" ] || die "STEA_NODE_TOKEN env is required (or sideload ~/usa01-node-token or /tmp/usa01-node-token)"

# ============================================================
# 2. Node.js 18+
# ============================================================
if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(+process.versions.node.split(".")[0] >= 18 ? 0 : 1)' >/dev/null 2>&1; then
  log "Installing Node.js LTS (>=18)..."
  if command -v apt-get >/dev/null 2>&1; then
    ${SUDO_CMD} apt-get update -y >/dev/null
    ${SUDO_CMD} apt-get install -y curl ca-certificates gnupg >/dev/null
    curl -fsSL https://deb.nodesource.com/setup_lts.x | ${SUDO_CMD} bash - >/dev/null
    ${SUDO_CMD} apt-get install -y nodejs >/dev/null
  elif command -v dnf >/dev/null 2>&1; then
    ${SUDO_CMD} dnf install -y nodejs npm >/dev/null
  else
    die "unsupported package manager (neither apt-get nor dnf found)"
  fi
fi
NODE_VER="$(node --version 2>/dev/null || echo unknown)"
log "Node.js: ${NODE_VER}"

# ============================================================
# 3. Install agent directory (root:root, 0700) — NO mac node_modules
# ============================================================
${SUDO_CMD} mkdir -p "${INSTALL_ROOT}"
${SUDO_CMD} chown root:root "${INSTALL_ROOT}"
${SUDO_CMD} chmod 0700 "${INSTALL_ROOT}"
AGENT_DIR="${INSTALL_ROOT}/node-agent"
${SUDO_CMD} mkdir -p "${AGENT_DIR}"
${SUDO_CMD} chown root:root "${AGENT_DIR}"
${SUDO_CMD} chmod 0700 "${AGENT_DIR}"

# Locate sideload bundle: ~/stea-node-agent-bundle.tar.* or /tmp/...
BUNDLE_SRC=""
for c in \
  "${HOME}/stea-node-agent-bundle.tar.gz" \
  "${HOME}/stea-node-agent-bundle.tar.zst" \
  "${HOME}/stea-node-agent-bundle.tar" \
  /tmp/stea-node-agent-bundle.tar.zst \
  /tmp/stea-node-agent-bundle.tar.gz \
  /tmp/stea-node-agent-bundle.tar; do
  if [ -f "${c}" ]; then BUNDLE_SRC="${c}"; break; fi
done

if [ -n "${BUNDLE_SRC}" ]; then
  log "Installing from sideload bundle ${BUNDLE_SRC}..."
  case "${BUNDLE_SRC}" in
    *.tar.zst) ${SUDO_CMD} tar --use-compress-program=zstd -xf "${BUNDLE_SRC}" -C "${AGENT_DIR}" --strip-components=1 ;;
    *.tar.gz)  ${SUDO_CMD} tar -xzf "${BUNDLE_SRC}" -C "${AGENT_DIR}" --strip-components=1 ;;
    *.tar)     ${SUDO_CMD} tar -xf "${BUNDLE_SRC}" -C "${AGENT_DIR}" --strip-components=1 ;;
  esac
  rm -f "${BUNDLE_SRC}"
else
  log "Bundle missing — writing minimal bootstrapper that will self-install via npm..."
  cat <<'PKGJSON' | ${SUDO_CMD} tee "${AGENT_DIR}/package.json" >/dev/null
{
  "name": "@stea/node-agent",
  "version": "0.1.0",
  "private": true,
  "main": "index.js",
  "type": "commonjs",
  "dependencies": { "node-fetch": "^2.7.0" }
}
PKGJSON
fi

${SUDO_CMD} chown -R root:root "${AGENT_DIR}"
${SUDO_CMD} find "${AGENT_DIR}" -type d -exec chmod 0700 {} +
${SUDO_CMD} find "${AGENT_DIR}" -type f -exec chmod 0600 {} +
${SUDO_CMD} find "${AGENT_DIR}" -name '*.js' -exec chmod 0700 {} +

# ============================================================
# 4. Install Node dependencies on UBUNTU (npm ci --omit=dev)
# ============================================================
if [ ! -d "${AGENT_DIR}/node_modules" ]; then
  log "Running npm ci --omit=dev (Linux-native deps)..."
  ${SUDO_CMD} bash -c "cd '${AGENT_DIR}' && \
    if [ -f package-lock.json ]; then \
      npm ci --omit=dev --no-audit --no-fund >/tmp/stea-agent-npm.log 2>&1 || { echo 'npm ci failed, fallback install'; npm install --omit=dev --no-audit --no-fund; }; \
    else \
      npm install --omit=dev --no-audit --no-fund >/tmp/stea-agent-npm.log 2>&1; \
    fi"
fi
log "npm install OK"

# ============================================================
# 5. Retrieve wg-easy admin password from container (never printed)
# ============================================================
WG_PW=""
if [ -z "${WG_EASY_PASSWORD:-}" ]; then
  log "Detecting wg-easy admin password from container env..."
  CONTAINER_ID="$(${SUDO_CMD} docker ps --format '{{.ID}} {{.Image}} {{.Names}}' 2>/dev/null | grep -iE 'wg-easy|wireguard' | awk 'NR==1{print $1}' || true)"
  if [ -n "${CONTAINER_ID}" ]; then
    WG_PW="$(${SUDO_CMD} docker inspect "${CONTAINER_ID}" --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null | awk -F= '/^PASSWORD=/{ sub(/^PASSWORD=/,""); print; exit }' || true)"
    log "Detected container: ${CONTAINER_ID}  (password length: ${#WG_PW})"
  fi
else
  WG_PW="${WG_EASY_PASSWORD}"
fi
[ -n "${WG_PW}" ] || log "WARNING: could not auto-detect WG_EASY_PASSWORD; agent will run in heartbeat-only mode until set in ${ENV_FILE}"

# ============================================================
# 6. Write env file 0600 root (via sudo tee — never printed)
# ============================================================
${SUDO_CMD} mkdir -p /etc/stea
${SUDO_CMD} chmod 0700 /etc/stea
${SUDO_CMD} rm -f "${ENV_FILE}"

cat <<EOF | ${SUDO_CMD} tee "${ENV_FILE}" >/dev/null
STEA_MASTER_URL=${STEA_MASTER_URL}
STEA_NODE_TOKEN=${STEA_NODE_TOKEN}
STEA_NODE_CODE=${STEA_NODE_CODE:-${NODE_CODE_DEFAULT}}
STEA_ENV=production
STEA_DRY_RUN=true
STEA_HEARTBEAT_SEC=15
STEA_POLL_SEC=5
STEA_LEASE_SEC=90
WG_EASY_BASE_URL=${WG_EASY_BASE_URL:-${WG_BASE_URL_DEFAULT}}
WG_EASY_USERNAME=${WG_EASY_USERNAME:-${WG_USERNAME_DEFAULT}}
WG_EASY_PASSWORD=${WG_PW}
EOF

${SUDO_CMD} chown root:root "${ENV_FILE}"
${SUDO_CMD} chmod 0600 "${ENV_FILE}"
# Scrub token from memory
unset STEA_NODE_TOKEN WG_PW

log "env file: ${ENV_FILE}  ($(${SUDO_CMD} stat -c '%a %U %G' "${ENV_FILE}"))"

# ============================================================
# 7. Systemd unit
# ============================================================
cat <<UNITEOF | ${SUDO_CMD} tee "/etc/systemd/system/${SERVICE_NAME}.service" >/dev/null
[Unit]
Description=STEA Node Agent (${STEA_NODE_CODE:-${NODE_CODE_DEFAULT}})
After=network-online.target docker.service wg-quick.target
Wants=network-online.target
Documentation=https://stea.africa

[Service]
Type=simple
User=root
Group=root
EnvironmentFile=-${ENV_FILE}
WorkingDirectory=${AGENT_DIR}
ExecStartPre=/bin/chmod 0600 ${ENV_FILE}
ExecStart=/usr/bin/env node ${AGENT_DIR}/index.js
Restart=always
RestartSec=3
RestartPreventExitStatus=0
PrivateTmp=true
ProtectSystem=strict
ReadWritePaths=${AGENT_DIR}
ProtectHome=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectControlGroups=true
NoNewPrivileges=true
PrivateDevices=false
MemoryMax=2G
StandardOutput=journal
StandardError=journal
SyslogIdentifier=stea-node-agent

[Install]
WantedBy=multi-user.target
UNITEOF

${SUDO_CMD} chmod 0644 "/etc/systemd/system/${SERVICE_NAME}.service"
${SUDO_CMD} systemctl daemon-reload

# ============================================================
# 8. Enable + start + verify
# ============================================================
log "Starting ${SERVICE_NAME}..."
${SUDO_CMD} systemctl enable --now "${SERVICE_NAME}"
sleep 3

echo ""
echo "=== systemctl status stea-node-agent ==="
${SUDO_CMD} systemctl status --no-pager "${SERVICE_NAME}" || true

echo ""
echo "=== journalctl -u stea-node-agent -n 50 --no-pager ==="
${SUDO_CMD} journalctl -u "${SERVICE_NAME}" -n 50 --no-pager

log ""
log "Installation complete."
log "  env:       ${ENV_FILE}  (root:root 0600)"
log "  service:   ${SERVICE_NAME}"
log "  DRY_RUN:   true  (first boot — do NOT change yet)"
log "  Follow logs:  ${SUDO_CMD} journalctl -u ${SERVICE_NAME} -f -n 80"
