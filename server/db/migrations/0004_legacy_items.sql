-- W2-6: 자리콜(jaricall) Lambda의 DynamoDB 단일 테이블을 Postgres로 옮긴 것.
-- DynamoDB 키: pk(HASH) 하나, GSI 없음. t = 항목 종류(user·email·session·store·call), ttl = 만료(초, DynamoDB TTL과 같음).
-- 여러 번 실행해도 안전하다(서버 시작 시에도 실행).
CREATE TABLE IF NOT EXISTS legacy_items (
  pk text PRIMARY KEY,
  t text NOT NULL DEFAULT '',
  data jsonb NOT NULL,
  ttl bigint
);
CREATE INDEX IF NOT EXISTS legacy_items_t ON legacy_items (t);
