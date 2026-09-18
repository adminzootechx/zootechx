#!/usr/bin/env bash
#
# Push this project's production environment variables from .env to Vercel.
#
#   npm run vercel:env
#
# Reads .env, sends each value straight to Vercel over the API, and prints only
# the name and the length. No value is ever echoed, written to a log, or left on
# the clipboard. Run it again after rotating a key — it overwrites in place.
#
# Two values are deliberately not read from .env, because what development
# needs and what production needs genuinely differ:
#   NEXT_PUBLIC_APP_URL  localhost there, the deployed origin here
#   STORAGE_PROVIDER     local disk there; the serverless filesystem is
#                        read-only, so writing a PDF here fails with EROFS

set -euo pipefail
cd "$(dirname "$0")/.."

VERCEL="npx --yes vercel@latest"
TARGET="${VERCEL_TARGET:-production}"
APP_URL="${APP_URL:-https://zootechx-swart.vercel.app}"
STORAGE="${STORAGE:-blob}"

# name:sensitivity. Config values are compiled into the browser bundle and are
# public by definition; everything else is a Secret Vercel will not show again.
VARS=(
  "DATABASE_URL:sensitive"
  "DIRECT_URL:sensitive"
  "AUTH_SECRET:sensitive"
  "VAULT_MASTER_KEY:sensitive"
  "CRON_SECRET:sensitive"
)

# Present only once email is configured with `npm run setup:email`. Absent is
# not a failure — a deployment without a mailer is a normal state, and the app
# refuses to send rather than pretending, so nothing is lost silently.
OPTIONAL=(
  "EMAIL_PROVIDER:no-sensitive"
  "SMTP_HOST:no-sensitive"
  "SMTP_PORT:no-sensitive"
  "SMTP_USER:sensitive"
  "SMTP_PASSWORD:sensitive"
  "SENDGRID_API_KEY:sensitive"
  "EMAIL_FROM:no-sensitive"
  "EMAIL_FROM_NAME:no-sensitive"
)

read_env() {
  local line val
  line=$(grep -m1 "^$1=" .env) || return 1
  val="${line#*=}"
  val="${val%$'\r'}"
  [[ $val == \"*\" ]] && val="${val:1:${#val}-2}"
  [[ $val == \'*\' ]] && val="${val:1:${#val}-2}"
  printf '%s' "$val"
}

push() {
  local key="$1" flag="$2" val="$3" out status
  if [ -z "$val" ]; then
    printf '  %-20s no value in .env — skipped\n' "$key"
    return 1
  fi
  set +e
  out=$(printf '%s' "$val" | $VERCEL env add "$key" "$TARGET" --force "--$flag" 2>&1)
  status=$?
  set -e
  if [ $status -eq 0 ]; then
    printf '  %-20s → %s  ✓  %s, %d chars\n' "$key" "$TARGET" \
      "$([ "$flag" = sensitive ] && echo Secret || echo Config)" "${#val}"
    return 0
  fi
  # Mask the value before showing anything the CLI said.
  printf '  %-20s → FAILED\n' "$key"
  printf '%s\n' "$out" | sed "s|$val|<value>|g" | sed 's/^/      /'
  return 1
}

echo ""
echo "Pushing to the $TARGET environment of the linked Vercel project."
echo ""

failed=0
for entry in "${VARS[@]}"; do
  push "${entry%%:*}" "${entry##*:}" "$(read_env "${entry%%:*}" || true)" || failed=$((failed + 1))
done
push "NEXT_PUBLIC_APP_URL" "no-sensitive" "$APP_URL" || failed=$((failed + 1))
push "STORAGE_PROVIDER" "no-sensitive" "$STORAGE" || failed=$((failed + 1))

for entry in "${OPTIONAL[@]}"; do
  key="${entry%%:*}"
  value="$(read_env "$key" || true)"
  [ -z "$value" ] && continue
  push "$key" "${entry##*:}" "$value" || failed=$((failed + 1))
done

echo ""
if [ $failed -eq 0 ]; then
  echo "All set. Redeploy for them to take effect:"
  echo ""
  echo "  npx vercel@latest --prod"
  echo ""
else
  echo "$failed variable(s) did not go through. Nothing above printed a value."
  exit 1
fi
