#!/bin/sh
# 새 볼륨에서 한 번만 실행된다(Postgres 공식 이미지 규칙). 순서: 마이그레이션 → 시드 → 시연 매장 테이블.
# 시연 매장 테이블 3개는 apps/server/src/matching/repository.ts의 PGlite 경로와 같은 값이다.
set -eu
run() { psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" "$@"; }
for file in $(ls /yoyo-db/migrations/*.sql | sort); do
  echo "yoyo initdb: $file"; run -f "$file"
done
run -f /yoyo-db/seed.sql
run <<'SQL'
INSERT INTO store_tables (store_id, label, capacity)
  SELECT id, fixture.label, 4 FROM stores
  CROSS JOIN (VALUES ('테라스 4인'), ('창가 4인'), ('홀 4인')) AS fixture(label)
  WHERE slug = 'demo' ON CONFLICT (store_id, label) DO NOTHING;
SQL
