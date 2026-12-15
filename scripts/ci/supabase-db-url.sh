#!/usr/bin/env bash
# Finds the Supabase connection pooler (session mode, port 5432) that serves this
# project and writes SUPABASE_DB_URL to $GITHUB_ENV. GitHub runners have no IPv6,
# so the direct db.<ref>.supabase.co host can't be used.
#
# Needs: SUPABASE_PROJECT_REF, SUPABASE_DB_PASSWORD.
# Optional: SUPABASE_POOLER_HOST to skip detection (e.g. aws-0-eu-central-1.pooler.supabase.com).
set -euo pipefail

: "${SUPABASE_PROJECT_REF:?SUPABASE_PROJECT_REF is required}"
: "${SUPABASE_DB_PASSWORD:?SUPABASE_DB_PASSWORD is required}"

user="postgres.${SUPABASE_PROJECT_REF}"
export PGPASSWORD="$SUPABASE_DB_PASSWORD" PGCONNECT_TIMEOUT=5

if [[ -n "${SUPABASE_POOLER_HOST:-}" ]]; then
  hosts=("$SUPABASE_POOLER_HOST")
else
  regions=(eu-central-1 eu-west-1 eu-west-2 eu-west-3 eu-central-2 eu-north-1
           us-east-1 us-east-2 us-west-1 us-west-2 ca-central-1 sa-east-1
           ap-south-1 ap-southeast-1 ap-southeast-2 ap-northeast-1 ap-northeast-2)
  hosts=()
  for r in "${regions[@]}"; do
    hosts+=("aws-0-${r}.pooler.supabase.com" "aws-1-${r}.pooler.supabase.com")
  done
fi

for host in "${hosts[@]}"; do
  if psql "host=${host} port=5432 dbname=postgres user=${user} sslmode=require" \
       -tAc 'select 1' >/dev/null 2>&1; then
    echo "Connected via pooler host: ${host}"
    pw_enc=$(python3 -c 'import os,urllib.parse;print(urllib.parse.quote(os.environ["PGPASSWORD"],safe=""))')
    url="postgresql://${user}:${pw_enc}@${host}:5432/postgres?sslmode=require"
    echo "::add-mask::${url}"
    echo "SUPABASE_DB_URL=${url}" >> "$GITHUB_ENV"
    exit 0
  fi
done

echo "::error::Could not connect to any Supabase pooler. Check SUPABASE_DB_PASSWORD (and SUPABASE_PROJECT_REF)."
exit 1
