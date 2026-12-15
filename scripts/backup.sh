#!/bin/sh
# Восстановление: gunzip -c backups/db-ДАТА.sql.gz | docker compose exec -T db psql -U pizza pizza
set -eu
D=$(date +%Y-%m-%d_%H%M)
pg_dump -h "${DB_HOST:-db}" -p "${DB_PORT:-5432}" -U "${DB_USER:-pizza}" --clean --if-exists "${DB_NAME:-pizza}" > /tmp/db.sql
gzip -c /tmp/db.sql > "${OUT:-/backups}/db-$D.sql.gz"; rm /tmp/db.sql
[ -d /uploads ] && tar -czf "${OUT:-/backups}/uploads-$D.tar.gz" -C /uploads .
find "${OUT:-/backups}" -name '*.gz' -mtime +14 -delete
echo "Копия готова: $D"
