#!/usr/bin/env bash
# Pushes each secret from ../gymflow-admin/.env.local into the admin SST app. Run from infra/ after
# `aws configure`. Create the file with `npx vercel env pull .env.local` inside gymflow-admin/.
set -euo pipefail
ENV_FILE="../gymflow-admin/.env.local"
NAMES=(
  SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY ADMIN_PANEL_SECRET ADMIN_JWT_SECRET
  SENTRY_AUTH_TOKEN RESEND_API_KEY RESEND_WEBHOOK_SECRET
  UPSTASH_REDIS_REST_URL UPSTASH_REDIS_REST_TOKEN AI_API_KEY
  FIREBASE_PRIVATE_KEY FIREBASE_CLIENT_EMAIL CRON_SECRET
  ORIGIN_VERIFY_SECRET ORIGIN_VERIFY_SECRET_PREVIOUS
)
# First run only: generate the origin-verification secret and keep it in the env file so later runs push the same
# value (a new value on every run would break the header match). Never printed.
if ! grep -q "^ORIGIN_VERIFY_SECRET=" "$ENV_FILE"; then
  printf '\nORIGIN_VERIFY_SECRET=%s\n' "$(openssl rand -hex 32)" >> "$ENV_FILE"
  echo "generated: ORIGIN_VERIFY_SECRET (saved in $ENV_FILE)"
fi
for name in "${NAMES[@]}"; do
  line=$(grep -m1 "^${name}=" "$ENV_FILE" || true)
  if [ -z "$line" ]; then echo "MISSING: $name"; continue; fi
  value="${line#*=}"
  value="${value%$'\r'}"          # Windows line endings
  value="${value%\"}"; value="${value#\"}"
  # FIREBASE_PRIVATE_KEY keeps its literal \n sequences: the value is passed through unchanged.
  # Through stdin, not as an argument: a value starting with "-" (a PEM key) was read as a flag and the
  # script stopped there, and an argument is visible in the process list.
  printf '%s' "$value" | npx sst secret set "$name" --stage production --config sst.admin.config.ts >/dev/null
  echo "set: $name"
done
