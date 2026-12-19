-- Before version 2 the detector only stored the shared resource in its explanation.
UPDATE alerts SET shared_by = CASE WHEN explanation LIKE '%общий IP-адрес%' THEN 'ip' ELSE 'device' END
WHERE rule = 'shared' AND shared_by IS NULL;

ALTER TABLE alerts ADD CONSTRAINT alerts_shared_resource
    CHECK ((rule = 'shared') = (shared_by IS NOT NULL));

ALTER TABLE IF EXISTS migrations RENAME TO legacy_schema_history;
