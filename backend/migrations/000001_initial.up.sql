-- One-time adoption of the two historical releases. The old ledger is kept for audit.
DO $bootstrap$
BEGIN
    IF to_regclass('migrations') IS NOT NULL THEN
        IF (SELECT array_agg(version ORDER BY version) FROM migrations)
              NOT IN (ARRAY[1], ARRAY[1,2])
            OR NOT EXISTS (SELECT 1 FROM migrations)
            OR (SELECT count(*) FROM pg_tables WHERE schemaname = current_schema()
                AND tablename IN ('users','sessions','audit','settings','policies','series',
                                  'versions','runs','outbox','alerts','snapshots','garbage')) <> 12
            -- Legacy recovery recorded v1 even when it had already created the v2 column.
            OR (EXISTS (SELECT 1 FROM migrations WHERE version = 2)
                AND NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                                AND table_name = 'alerts' AND column_name = 'shared_by'))
            OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                       AND table_name = 'alerts' AND column_name = 'shared_by' AND data_type <> 'text') THEN
            RAISE EXCEPTION 'Unrecognized legacy schema, refusing to adopt';
        END IF;
        RETURN;
    END IF;
    CREATE TABLE users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        login text UNIQUE NOT NULL,
        password_hash text NOT NULL,
        role text NOT NULL CHECK (role IN ('admin', 'analyst', 'auditor')),
        created_at timestamptz NOT NULL DEFAULT now()
    );

    CREATE TABLE sessions (
        token_hash bytea PRIMARY KEY,
        user_id uuid NOT NULL REFERENCES users(id),
        expires_at timestamptz NOT NULL
    );
    CREATE INDEX sessions_expiry ON sessions(expires_at);

    CREATE TABLE audit (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid REFERENCES users(id),
        action text NOT NULL,
        detail text NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX audit_time ON audit(created_at DESC);

    CREATE TABLE settings (
        id integer PRIMARY KEY CHECK (id = 1),
        dark_days integer NOT NULL CHECK (dark_days BETWEEN 1 AND 36500),
        rub_per_gb numeric NOT NULL CHECK (rub_per_gb >= 0),
        kwh_per_gb numeric NOT NULL CHECK (kwh_per_gb >= 0)
    );
    INSERT INTO settings VALUES (1, 90, 2.2128, 0.000189);

    CREATE TABLE policies (
        id text PRIMARY KEY,
        archive_days integer NOT NULL CHECK (archive_days BETWEEN 1 AND 36500),
        delete_days integer NOT NULL CHECK (delete_days BETWEEN archive_days AND 36500)
    );
    INSERT INTO policies VALUES ('p2p', 180, 365), ('business', 365, 730), ('training', 30, 90);

    CREATE TABLE series (
        id uuid PRIMARY KEY,
        last_revision integer NOT NULL CHECK (last_revision > 0)
    );

    CREATE TABLE versions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        series uuid NOT NULL DEFAULT gen_random_uuid(),
        revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
        name text NOT NULL,
        format text NOT NULL CHECK (format IN ('csv', 'json')),
        category text NOT NULL REFERENCES policies(id),
        department text NOT NULL,
        kind text NOT NULL CHECK (kind IN ('original', 'derived', 'backup')),
        owner_id uuid NOT NULL REFERENCES users(id),
        created_at timestamptz NOT NULL DEFAULT now(),
        modified_at timestamptz NOT NULL DEFAULT now(),
        accessed_at timestamptz NOT NULL DEFAULT now(),
        archived_at timestamptz,
        bytes bigint NOT NULL CHECK (bytes > 0),
        compressed_bytes bigint NOT NULL CHECK (compressed_bytes > 0),
        sha256 text NOT NULL CHECK (length(sha256) = 64),
        quality jsonb NOT NULL,
        issues jsonb NOT NULL,
        import_us bigint NOT NULL DEFAULT 0,
        UNIQUE (series, revision)
    );
    CREATE INDEX versions_sha256 ON versions(sha256);
    CREATE INDEX versions_created ON versions(created_at DESC);

    CREATE TABLE runs (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        version_id uuid NOT NULL REFERENCES versions(id) ON DELETE CASCADE,
        user_id uuid NOT NULL REFERENCES users(id),
        rule_version text NOT NULL,
        params jsonb NOT NULL,
        status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
        created_at timestamptz NOT NULL DEFAULT now(),
        started_at timestamptz,
        finished_at timestamptz,
        timings jsonb,
        error text
    );
    CREATE INDEX runs_version ON runs(version_id, created_at DESC);

    CREATE TABLE outbox (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        run_id uuid NOT NULL UNIQUE REFERENCES runs(id) ON DELETE CASCADE,
        sent_at timestamptz
    );

    CREATE TABLE alerts (
        id text PRIMARY KEY,
        run_id uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
        rule text NOT NULL CHECK (rule IN ('cycle','transit','shared')),
        ids jsonb NOT NULL,
        explanation text NOT NULL,
        status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','review','confirmed','rejected')),
        updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE INDEX alerts_run ON alerts(run_id);

    CREATE TABLE snapshots (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        created_at timestamptz NOT NULL DEFAULT now(),
        bytes bigint NOT NULL,
        score numeric,
        redundancy numeric NOT NULL,
        stale numeric NOT NULL,
        defects numeric NOT NULL
    );
    CREATE INDEX snapshots_time ON snapshots(created_at);

    -- If a database commit fails after projecting or deleting a file, cleanup is retried.
    CREATE TABLE garbage (
        id uuid PRIMARY KEY,
        created_at timestamptz NOT NULL DEFAULT now()
    );
END
$bootstrap$;
