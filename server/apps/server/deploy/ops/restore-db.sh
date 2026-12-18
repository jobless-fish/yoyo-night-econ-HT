#!/bin/bash
# backup-db.sh로 만든 파일을 되살린다. 지금 DB 내용을 덮어쓰니 먼저 backup-db.sh로 한 번 더 백업할 것.
#   사용: bash ops/restore-db.sh ~/backup-yoyo-YYMMDDHHMM.sql.gz
set -euo pipefail
[ -f "${1:-}" ] || { echo "백업 파일을 지정해 주세요"; exit 1; }
cd "$(dirname "$0")/.."
gunzip -c "$1" | docker compose exec -T db psql -U yoyo -d yoyo -v ON_ERROR_STOP=1
