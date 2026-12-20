#!/usr/bin/env bash
# ------------------------------------------------------------------------------
# STEA VPN — Phase 1.5 / Master API redeploy
#
# Purpose:
#   Redeploy the existing Cloud Run service `stea-master-api` in project
#   `steavpn`, region `us-central1` using the latest repository source. The
#   prior deployed image is missing the Phase 1.5 admin endpoints
#   (/api/admin/dashboard, /api/admin/servers, /api/admin/plans,
#    /api/admin/users/:id, /api/admin/provisioning).
#
# Prerequisites (install once):
#   1. Google Cloud SDK (gcloud):  https://cloud.google.com/sdk/docs/install
#   2. Authenticate:
#        gcloud auth login
#        gcloud config set project steavpn
#
# Usage (run from repo root):
#   cd /Users/mac/Desktop/steavpn
#   bash scripts/deploy-cloud-run-master-api.sh
#
# What it does:
#   - Uses Dockerfile at repo root to build on Google Cloud Build (--source=.)
#   - Deploys new revision to existing Cloud Run service stea-master-api
#   - Preserves existing env / secrets / Cloud SQL / traffic (100% new revision)
# ------------------------------------------------------------------------------

set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT="${GOOGLE_CLOUD_PROJECT:-steavpn}"
REGION="${CLOUD_RUN_REGION:-us-central1}"
SERVICE="${CLOUD_RUN_SERVICE:-stea-master-api}"
TAG="phase1-5-$(date +%Y%m%d%H%M%S)-$(openssl rand -hex 3 2>/dev/null || echo local)"

command -v gcloud >/dev/null 2>&1 || {
  echo "❌ gcloud CLI not found. Install Google Cloud SDK first and authenticate." >&2
  echo "   https://cloud.google.com/sdk/docs/install" >&2
  echo "" >&2
  echo "   Then run:" >&2
  echo "     gcloud auth login" >&2
  echo "     gcloud config set project ${PROJECT}" >&2
  exit 2
}

echo "🛡️  STEA VPN — redeploy ${SERVICE} (${REGION} / project=${PROJECT})"
echo "   Docker build source: $(pwd)"
echo "   Revision tag:        ${TAG}"
echo ""

# Confirm current gcloud project is correct
ACTIVE_PROJECT="$(gcloud config get-value project 2>/dev/null || true)"
if [ "${ACTIVE_PROJECT}" != "${PROJECT}" ]; then
  echo "⚠️  gcloud active project = '${ACTIVE_PROJECT}'. Switching to '${PROJECT}'..."
  gcloud config set project "${PROJECT}"
fi

# 1. Build + push via Cloud Build, then deploy to Cloud Run. This uses the
#    repo-root Dockerfile (services/master-api/Dockerfile expects package.json
#    at repo root and copies services/, scripts/).
#
#    NOTE: If you get a Cloud Build quota / API error, enable:
#      gcloud services enable cloudbuild.googleapis.com run.googleapis.com artifactregistry.googleapis.com
gcloud run deploy "${SERVICE}" \
  --project "${PROJECT}" \
  --region "${REGION}" \
  --source . \
  --tag "${TAG}" \
  --no-traffic 2>&1 | tee /tmp/stea-cloud-run-build.log

# Capture revision name from deploy output.
REVISION="$(grep -oE 'Deploying container to Cloud Run service \[.+\] in project \[.+\] region \[.+\]\s*$' /tmp/stea-cloud-run-build.log || true)"
if [ -z "${REVISION}" ]; then
  # Fallback: list latest revision
  LATEST_REV="$(gcloud run revisions list --project "${PROJECT}" --region "${REGION}" --service "${SERVICE}" --format='value(metadata.name)' --sort-by='~metadata.creationTimestamp' --limit=1)"
  echo ""
  echo "🧪 Latest revision after deploy: ${LATEST_REV}"
  echo ""
  echo "Promoting 100% traffic to ${LATEST_REV}..."
  gcloud run services update-traffic "${SERVICE}" \
    --project "${PROJECT}" \
    --region "${REGION}" \
    --to-revisions="${LATEST_REV}=100"
else
  echo "⚠️  Deploy was executed with --no-traffic by default above. Promote manually via:"
  echo "   gcloud run services update-traffic ${SERVICE} --project ${PROJECT} --region ${REGION} --to-revisions=<REV>=100"
fi

echo ""
echo "🔍 Post-deploy smoke test (same-origin via Firebase Hosting):"
echo "   curl -I -sS https://steavpn.web.app/api/health | head -5"
echo "   curl -sS -X POST https://steavpn.web.app/api/auth/admin/login ... (superAdmin creds)"
echo "   curl -sS -b '__session=...' https://steavpn.web.app/api/admin/dashboard"
echo ""
echo "✅ After 100% traffic promotion, the new admin endpoints should return 200"
echo "   /api/admin/dashboard"
echo "   /api/admin/servers"
echo "   /api/admin/plans"
echo "   /api/admin/users/:id"
echo "   /api/admin/provisioning"
