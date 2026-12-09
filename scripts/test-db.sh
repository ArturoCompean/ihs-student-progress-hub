#!/usr/bin/env bash
# Rebuilds a scratch database and runs migrations, seed and RLS tests against local PostgreSQL.
set -euo pipefail
DB=${DB:-ihs_test}
cd "$(dirname "$0")/.."
psql -v ON_ERROR_STOP=1 -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
run() { psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$1"; }
run supabase/tests/00_local_auth_stub.sql
for f in supabase/migrations/*.sql; do echo "migrate $f"; run "$f"; done
psql -q -d "$DB" -c "grant select, insert, update, delete on all tables in schema public to authenticated; grant usage on all sequences in schema public to authenticated;"
echo "seed"; run supabase/seed.sql
echo "tests"; run supabase/tests/rls_and_schedule.test.sql
