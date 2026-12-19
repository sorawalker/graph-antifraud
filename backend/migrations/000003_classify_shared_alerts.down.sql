-- Keep valid classifications, including values supplied after the upgrade.
ALTER TABLE alerts DROP CONSTRAINT alerts_shared_resource;

-- Pre-migrate API builds consult the old ledger before touching any tables.
ALTER TABLE IF EXISTS legacy_schema_history RENAME TO migrations;
CREATE TABLE IF NOT EXISTS migrations (
    version integer PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO migrations (version) VALUES (1), (2) ON CONFLICT (version) DO NOTHING;
