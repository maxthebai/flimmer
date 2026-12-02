#!/usr/bin/env bash
# Flimmer aktualisieren – lokal oder per SSH auf deinem Server.
#
#   ./scripts/update.sh                       # Werte aus scripts/update.env
#   ./scripts/update.sh max@192.168.10.222    # per SSH, Standardordner ~/flimmer
#   ./scripts/update.sh max@pi ~/docker/flimmer
#   ./scripts/update.sh --local               # direkt auf dem Server (z. B. per Cron)
#
# Ablauf: DB-Backup → git pull → Images ziehen/bauen → Neustart → Health-Check
#         → bei Fehler automatischer Rollback auf die vorherige Version.
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
[ -f "$HERE/update.env" ] && source "$HERE/update.env"

TARGET="${1:-${FLIMMER_HOST:-}}"
DIR="${2:-${FLIMMER_DIR:-~/flimmer}}"
BRANCH="${FLIMMER_BRANCH:-main}"
PORT="${FLIMMER_PORT:-8080}"
SSH_OPTS="${FLIMMER_SSH_OPTS:--o ConnectTimeout=10}"

remote_script() {
cat <<SCRIPT
set -euo pipefail
cd $DIR
c() { printf '\033[1;35m▸ %s\033[0m\n' "\$*"; }
COMPOSE="docker compose"; \$COMPOSE version >/dev/null 2>&1 || COMPOSE="docker-compose"

c "Backup der Datenbank"
mkdir -p backups
if [ -f data/flimmer.db ]; then
  if command -v sqlite3 >/dev/null; then sqlite3 data/flimmer.db ".backup backups/flimmer-\$(date +%F-%H%M).db"
  else cp data/flimmer.db "backups/flimmer-\$(date +%F-%H%M).db"; fi
  ls -1t backups/flimmer-*.db | tail -n +8 | xargs -r rm --
fi

PREV=""
if [ -d .git ]; then
  PREV=\$(git rev-parse HEAD)
  c "Code aktualisieren (\$(git rev-parse --short HEAD) → origin/$BRANCH)"
  git fetch --quiet origin $BRANCH
  if [ "\$(git rev-parse HEAD)" = "\$(git rev-parse origin/$BRANCH)" ]; then echo "Code ist aktuell."; fi
  git merge --ff-only origin/$BRANCH
fi

c "Images ziehen / bauen"
\$COMPOSE pull --ignore-buildable 2>/dev/null || \$COMPOSE pull || true
ok=0
if FLIMMER_VERSION=\$(git rev-parse --short HEAD 2>/dev/null || echo manual) \$COMPOSE up -d --build --remove-orphans; then
  c "Warte auf Flimmer …"
else
  echo "✖ Start fehlgeschlagen"
fi
for i in \$(seq 1 40); do
  docker ps >/dev/null 2>&1 || break
  if curl -fsS "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then ok=1; break; fi
  sleep 3
done
if [ \$ok = 1 ]; then
  c "Flimmer läuft ✔"
  docker image prune -f >/dev/null || true
  exit 0
fi

echo "✖ Health-Check fehlgeschlagen. Letzte Logs:"
\$COMPOSE logs --tail=40 flimmer || true
if [ -n "\$PREV" ]; then
  c "Rollback auf \${PREV:0:7}"
  git reset --hard "\$PREV"
  \$COMPOSE up -d --build
fi
exit 1
SCRIPT
}

if [ "$TARGET" = "--local" ] || [ -z "$TARGET" ]; then
  [ -z "$TARGET" ] && echo "Kein Host angegeben – aktualisiere lokal in $DIR"
  remote_script | bash
else
  echo "Verbinde mit $TARGET …"
  # shellcheck disable=SC2086
  remote_script | ssh $SSH_OPTS "$TARGET" bash
fi
