-- A pre-migrate v2 installation already has the constrained column.
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS shared_by text CHECK (shared_by IN ('ip','device'));
