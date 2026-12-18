#!/bin/bash
# Postgres 전체를 백업한다. 결과 파일에는 실제 계정·세션이 들어 있으니 서버에만 두고 저장소에는 올리지 않는다.
#   사용: bash ops/backup-db.sh  →  ~/backup-yoyo-YYMMDDHHMM.sql.gz
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=~/backup-yoyo-$(date +%y%m%d%H%M).sql.gz
docker compose exec -T db pg_dump -U yoyo -d yoyo --clean --if-exists | gzip > "$OUT"
echo "saved $OUT"
