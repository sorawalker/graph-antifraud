-- The human-readable explanation still describes each matching resource.
ALTER TABLE alerts DROP COLUMN shared_by;
DO $rollback$
BEGIN
    IF to_regclass('migrations') IS NOT NULL THEN
        DELETE FROM migrations WHERE version = 2;
    END IF;
END
$rollback$;
