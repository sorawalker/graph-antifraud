package archive

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/sorawalker/graph-antifraud/backend/migrations"
)

// Migrate in a private schema because golang-migrate commits each revision.
// PostgreSQL only sees restored tables in public after the final transaction commits.
type staging struct {
	name string
	db   *pgxpool.Pool
}

func newStaging(ctx context.Context, db *pgxpool.Pool) (*staging, error) {
	s := &staging{name: "archive_verify_" + strings.ToLower(rand.Text())}
	cfg := db.Config()
	cfg.ConnConfig.RuntimeParams["search_path"] = pgx.Identifier{s.name}.Sanitize()
	cfg.MinConns = 0
	cfg.MaxConns = 1
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return nil, err
	}
	s.db = pool
	if _, err := pool.Exec(ctx, "CREATE SCHEMA "+pgx.Identifier{s.name}.Sanitize()); err != nil {
		pool.Close()
		return nil, err
	}
	if err := migrations.Up(ctx, pool); err != nil {
		return nil, errors.Join(err, s.close(ctx))
	}
	return s, nil
}

func (s *staging) close(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cleanupTimeout)
	defer cancel()
	defer s.db.Close()
	_, err := s.db.Exec(ctx, "DROP SCHEMA "+pgx.Identifier{s.name}.Sanitize()+" CASCADE")
	return err
}

func (s *staging) publish(ctx context.Context, tx pgx.Tx) error {
	rows, err := tx.Query(ctx, "SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename", s.name)
	if err != nil {
		return err
	}
	names, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, name := range names {
		if _, err := tx.Exec(ctx, "ALTER TABLE "+pgx.Identifier{s.name, name}.Sanitize()+" SET SCHEMA public"); err != nil {
			return fmt.Errorf("перенести таблицу %s: %w", name, err)
		}
	}
	return nil
}
