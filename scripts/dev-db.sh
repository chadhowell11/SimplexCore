#!/usr/bin/env bash
# A throwaway local Postgres for development and `npm run test:db` (no Supabase needed for SimplexCore's own schema).
#   bash scripts/dev-db.sh        start it (port 54329) and print the SXC_DATABASE_URL to use
#   bash scripts/dev-db.sh stop   stop it
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)/.dev-db"
PORT="${SXC_DEV_DB_PORT:-54329}"
BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
[ -n "$BIN" ] || BIN="$(dirname "$(command -v initdb)")"
RUN_AS=()
if [ "$(id -u)" = "0" ]; then RUN_AS=(runuser -u postgres --); mkdir -p "$DIR"; chown postgres "$DIR"; fi
if [ "${1:-start}" = "stop" ]; then "${RUN_AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" stop -m fast || true; exit 0; fi
if [ ! -d "$DIR/data" ]; then "${RUN_AS[@]}" "$BIN/initdb" -D "$DIR/data" -U postgres --auth=trust >/dev/null; fi
if ! "${RUN_AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" status >/dev/null 2>&1; then
  "${RUN_AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=localhost" -l "$DIR/log" start >/dev/null
fi
for i in $(seq 1 30); do "$BIN/pg_isready" -h localhost -p "$PORT" >/dev/null 2>&1 && break; sleep 0.5; done
echo "SXC_DATABASE_URL=postgres://postgres@localhost:$PORT/postgres"
