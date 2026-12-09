#!/usr/bin/env bash
# Rebuilds the local development database (fictional demo data only). Usage: scripts/reset-dev-db.sh [dbname]
set -euo pipefail
DB=${1:-ihs_dev}
cd "$(dirname "$0")/.."
psql -v ON_ERROR_STOP=1 -q -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB"
run() { psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$1"; }
run supabase/tests/00_local_auth_stub.sql
for f in supabase/migrations/*.sql; do run "$f"; done
psql -q -d "$DB" -c "grant select, insert, update, delete on all tables in schema public to authenticated; grant usage on all sequences in schema public to authenticated;"
run supabase/seed.sql
rm -rf .data/storage
echo "$DB ready"
