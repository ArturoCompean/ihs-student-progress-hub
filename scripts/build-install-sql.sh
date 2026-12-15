#!/usr/bin/env bash
# Builds the two copy-paste files for Supabase's SQL Editor (each runs as one transaction):
#   1-estructura.sql  = migrations 0001–0003 (the new enum value must be committed before it is used)
#   2-permisos-y-catalogo.sql = migrations 0004+ and the real base catalog (no personal data)
set -euo pipefail
cd "$(dirname "$0")/.."
out=supabase/install
{ echo "-- PASO 1 de 3. Generado por scripts/build-install-sql.sh. Copia TODO y presiona Run."; for f in supabase/migrations/000[1-3]_*.sql; do echo; echo "-- ===== $f"; cat "$f"; done; } > $out/1-estructura.sql
{ echo "-- PASO 2 de 3. Generado por scripts/build-install-sql.sh. Copia TODO y presiona Run."; for f in supabase/migrations/*.sql; do case "$f" in *000[1-3]_*) continue;; esac; echo; echo "-- ===== $f"; cat "$f"; done; echo; echo "-- ===== permisos de la app"; cat $out/permisos-api.sql; echo; echo "-- ===== catálogo base"; cat $out/catalogo-base.sql; } > $out/2-permisos-y-catalogo.sql
# Updates for a database installed before a migration existed: one file per migration from 0010 on, plus grants.
mkdir -p $out/actualizaciones
for f in supabase/migrations/*.sql; do
  n=$(basename "$f" .sql); num=${n%%_*}; [ "$num" -ge 10 ] 2>/dev/null || [ "${num#0}" -ge 10 ] 2>/dev/null || continue
  { echo "-- ACTUALIZACIÓN $n. Generado por scripts/build-install-sql.sh. Copia TODO y presiona Run (una sola vez)."; echo; cat "$f"; echo; echo "-- ===== permisos de la app"; cat $out/permisos-api.sql; } > "$out/actualizaciones/$n.sql"
done
echo "written $out/1-estructura.sql, $out/2-permisos-y-catalogo.sql and $out/actualizaciones/"
