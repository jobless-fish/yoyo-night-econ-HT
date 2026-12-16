BEGIN;

CREATE TABLE owner_registrations (
    owner_id uuid PRIMARY KEY REFERENCES demo_devices(id),
    store_id bigint NOT NULL UNIQUE REFERENCES stores(id),
    road_address text NOT NULL,
    verification_source text NOT NULL CHECK (verification_source IN ('live', 'demo')),
    benefit_kind text NOT NULL CHECK (benefit_kind IN ('side', 'coupon', 'percentage')),
    benefit_won integer,
    use_demo boolean NOT NULL DEFAULT false,
    registered_at timestamptz NOT NULL DEFAULT now(),
    CHECK (
        (benefit_kind = 'percentage' AND benefit_won IS NULL) OR
        (benefit_kind IN ('side', 'coupon') AND benefit_won IS NOT NULL AND benefit_won BETWEEN 3000 AND 20000)
    )
);

COMMIT;
