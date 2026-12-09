#!/usr/bin/env sh
# Copies the local docker-compose Postgres (container playnexus-db-1) into an EMPTY Neon database.
# Usage (from apps/api):  sh scripts/copy-local-db-to-neon.sh
# Reads NEON_DIRECT_URL from the environment or apps/api/.env – never prints it.
# Use the DIRECT (non "-pooler") Neon connection string: pg_restore cannot run through PgBouncer.
set -eu
cd "$(dirname "$0")/.."
CONTAINER="${PG_CONTAINER:-playnexus-db-1}"

if [ -z "${NEON_DIRECT_URL:-}" ] && [ -f .env ]; then
  NEON_DIRECT_URL="$(grep -E '^NEON_DIRECT_URL=' .env | head -1 | cut -d= -f2- | sed 's/^"//;s/"$//')"
fi
[ -n "${NEON_DIRECT_URL:-}" ] || { echo "NEON_DIRECT_URL is not set (apps/api/.env)"; exit 1; }
case "$NEON_DIRECT_URL" in *-pooler*) echo "Use the DIRECT Neon URL (without -pooler) for the copy"; exit 1;; esac
case "$NEON_DIRECT_URL" in *sslmode=*) ;; *) echo "NEON_DIRECT_URL must include sslmode=require"; exit 1;; esac

docker inspect "$CONTAINER" >/dev/null 2>&1 || { echo "Container $CONTAINER not running"; exit 1; }

# Refuse to overwrite: the target must have no tables in schema public.
existing="$(docker exec -e T="$NEON_DIRECT_URL" "$CONTAINER" sh -c 'psql "$T" -tAc "select count(*) from information_schema.tables where table_schema='"'"'public'"'"'"')"
if [ "$existing" != "0" ]; then
  echo "Target Neon database is not empty ($existing tables in public). Aborting – nothing changed."; exit 1
fi

echo "Dumping local database…"
docker exec "$CONTAINER" sh -c 'pg_dump -U playnexus -d playnexus -Fc --no-owner --no-acl -f /tmp/pn.dump'
echo "Restoring into Neon…"
docker exec -e T="$NEON_DIRECT_URL" "$CONTAINER" sh -c 'pg_restore --no-owner --no-acl --exit-on-error -d "$T" /tmp/pn.dump; rc=$?; rm -f /tmp/pn.dump; exit $rc'
echo "Verifying row counts…"
for t in '"User"' '"LeagueSeason"' '"LeagueMatch"' '"HistMatch"' '"_prisma_migrations"'; do
  a="$(docker exec "$CONTAINER" psql -U playnexus -d playnexus -tAc "select count(*) from $t" 2>/dev/null || echo n/a)"
  b="$(docker exec -e T="$NEON_DIRECT_URL" "$CONTAINER" sh -c "psql \"\$T\" -tAc 'select count(*) from $t'" 2>/dev/null || echo n/a)"
  echo "$t local=$a neon=$b"
done
echo "Done."
