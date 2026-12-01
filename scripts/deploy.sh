#!/usr/bin/env bash
# Deploy STI Time Off to Cloud Run + Cloud SQL.
# Secrets (DATABASE_URL, SESSION_SECRET, Google OAuth, email) are NOT passed
# on the command line. Put them in Secret Manager and wire them below.
set -euo pipefail

PROJECT="${PROJECT:?Set PROJECT to the Google Cloud project id}"
REGION="${REGION:-us-central1}"
SERVICE="${SERVICE:-sti-time-off}"
SQL_INSTANCE="${SQL_INSTANCE:?Set SQL_INSTANCE to project:region:instance}"
IMAGE="gcr.io/${PROJECT}/${SERVICE}:$(git rev-parse --short HEAD)"

gcloud config set project "${PROJECT}"
gcloud builds submit --tag "${IMAGE}" .

gcloud run deploy "${SERVICE}" \
  --image "${IMAGE}" \
  --region "${REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --add-cloudsql-instances "${SQL_INSTANCE}" \
  --set-env-vars "NODE_ENV=production,HOSTED_DOMAIN=setxind.com,SEED_DEMO=false,DEV_AUTH_BYPASS=false" \
  --set-secrets "DATABASE_URL=sti-time-off-database-url:latest,SESSION_SECRET=sti-time-off-session-secret:latest,GOOGLE_CLIENT_ID=sti-time-off-google-client-id:latest,GOOGLE_CLIENT_SECRET=sti-time-off-google-client-secret:latest"

echo "Set APP_BASE_URL and GOOGLE_REDIRECT_URI to the Cloud Run URL, then redeploy those two env vars."
echo "Redirect URI: https://<service>/api/auth/google/callback"
