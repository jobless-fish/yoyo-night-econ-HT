BEGIN;

ALTER TABLE match_requests
    ADD COLUMN party_size integer CHECK (party_size > 0),
    ADD COLUMN benefit_label text,
    ADD COLUMN benefit_won integer CHECK (benefit_won >= 3000);

CREATE TABLE demo_devices (
    id uuid PRIMARY KEY
);

ALTER TABLE matches
    ADD COLUMN device_id uuid REFERENCES demo_devices(id),
    ADD COLUMN idempotency_key uuid,
    ADD COLUMN state text NOT NULL DEFAULT 'held' CHECK (state IN ('held', 'arrived', 'seated', 'expired')),
    ADD COLUMN arrived_at timestamptz,
    ADD COLUMN seated_at timestamptz,
    ADD COLUMN accepted_at timestamptz NOT NULL DEFAULT now(),
    ADD CONSTRAINT matches_device_idempotency UNIQUE (device_id, idempotency_key);

CREATE UNIQUE INDEX matches_one_active_per_device
    ON matches(device_id) WHERE state IN ('held', 'arrived') AND device_id IS NOT NULL;

CREATE INDEX matches_device_accepted_at ON matches(device_id, accepted_at);

COMMIT;
