-- Keep valid classifications, including values supplied after the upgrade.
ALTER TABLE alerts DROP CONSTRAINT alerts_shared_resource;
