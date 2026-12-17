BEGIN;

INSERT INTO stores (slug, name, average_spend_won, late_average_spend_won)
VALUES
    ('demo', '요요 시연 매장', 20000, 18000),
    ('demo-a', '성수 시연 매장 A', 20000, 18000),
    ('demo-b', '성수 시연 매장 B', 20000, 18000),
    ('demo-c', '성수 시연 매장 C', 20000, 18000),
    ('demo-d', '성수 시연 매장 D', 20000, 18000),
    ('demo-e', '성수 시연 매장 E', 20000, 18000)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO store_tables (store_id, label, capacity)
SELECT id, '4인 테이블', 4 FROM stores
WHERE slug IN ('demo', 'demo-a', 'demo-b', 'demo-c', 'demo-d', 'demo-e')
ON CONFLICT (store_id, label) DO NOTHING;

INSERT INTO benefit_presets (store_id, label, amount_won)
SELECT id, '시연용 금액할인', 4000 FROM stores
WHERE slug IN ('demo', 'demo-a', 'demo-b', 'demo-c', 'demo-d', 'demo-e')
ON CONFLICT (store_id, label) DO NOTHING;

COMMIT;
