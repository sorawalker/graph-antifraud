ALTER TABLE alerts ADD COLUMN IF NOT EXISTS shared_by text CHECK (shared_by IN ('ip','device'));

-- Before version 2 the detector only stored the shared resource in its explanation.
UPDATE alerts SET shared_by = CASE WHEN explanation LIKE '%общий IP-адрес%' THEN 'ip' ELSE 'device' END
WHERE rule = 'shared' AND shared_by IS NULL;
