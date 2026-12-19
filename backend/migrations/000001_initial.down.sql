-- Destructive baseline rollback. Only use on disposable databases.
DROP TABLE garbage, snapshots, alerts, outbox, runs, versions, series, policies, settings, audit, sessions, users;
DROP TABLE IF EXISTS migrations;
