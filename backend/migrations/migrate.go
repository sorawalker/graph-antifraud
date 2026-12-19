// Package migrations owns the versioned PostgreSQL schema shared by deployment and recovery.
package migrations

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"time"

	"github.com/golang-migrate/migrate/v4"
	pgxmigrate "github.com/golang-migrate/migrate/v4/database/pgx/v5"
	"github.com/golang-migrate/migrate/v4/source/iofs"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
)

//go:embed *.up.sql *.down.sql
var files embed.FS

// Required is the schema version this build can read and write.
const Required = 3

// Check is deliberately read-only. API and workers never initialize a database.
func Check(ctx context.Context, db *pgxpool.Pool) error {
	var version int
	var dirty bool
	if err := db.QueryRow(ctx, "SELECT version, dirty FROM schema_migrations").Scan(&version, &dirty); err != nil {
		return fmt.Errorf("schema unavailable, run migrations first: %w", err)
	}
	if dirty {
		return migrate.ErrDirty{Version: version}
	}
	if version != Required {
		return fmt.Errorf("schema version %d, expected %d", version, Required)
	}
	return nil
}

func Up(ctx context.Context, db *pgxpool.Pool) error {
	if err := run(ctx, db, false); err != nil {
		return err
	}
	return Check(ctx, db)
}

// DownOne reverts only the current revision. Never drop the initial schema from this command.
func DownOne(ctx context.Context, db *pgxpool.Pool) error {
	if err := Check(ctx, db); err != nil {
		return err
	}
	return run(ctx, db, true)
}

func run(ctx context.Context, db *pgxpool.Pool, down bool) (err error) {
	src, err := iofs.New(files, ".")
	if err != nil {
		return err
	}
	cfg := db.Config().ConnConfig.Copy()
	cfg.RuntimeParams["lock_timeout"] = "10s"
	cfg.RuntimeParams["statement_timeout"] = "90s"
	conn := stdlib.OpenDB(*cfg)
	defer func() { err = errors.Join(err, conn.Close()) }()
	if err := conn.PingContext(ctx); err != nil {
		return err
	}
	driver, err := pgxmigrate.WithInstance(conn, &pgxmigrate.Config{StatementTimeout: 90 * time.Second})
	if err != nil {
		return err
	}
	runner, err := migrate.NewWithInstance("iofs", src, "pgx5", driver)
	if err != nil {
		return errors.Join(err, driver.Close())
	}
	defer func() {
		sourceErr, databaseErr := runner.Close()
		err = errors.Join(err, sourceErr, databaseErr)
	}()
	if down {
		return runner.Migrate(Required - 1)
	}
	if err := runner.Up(); !errors.Is(err, migrate.ErrNoChange) {
		return err
	}
	return nil
}
