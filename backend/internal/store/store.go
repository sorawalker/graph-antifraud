// Package store owns PostgreSQL migrations and immutable encrypted files.
package store

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"log"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j/config"
)

//go:embed schema.sql
var schemaV1 string

const schemaV2 = "ALTER TABLE alerts ADD COLUMN IF NOT EXISTS shared_by text CHECK (shared_by IN ('ip','device'));"

// BackfillSharedBy upgrades alerts after the rows of a legacy backup have been verified.
//
//go:embed shared_by.sql
var BackfillSharedBy string

var Schema = schemaV1 + "\n" + schemaV2

func Migrate(ctx context.Context, db *pgxpool.Pool) error {
	return pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(16307);
   CREATE TABLE IF NOT EXISTS migrations (version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`); err != nil {
			return err
		}
		for i, statement := range []string{schemaV1, schemaV2 + "\n" + BackfillSharedBy} {
			version := i + 1
			var installed bool
			if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM migrations WHERE version=$1)", version).Scan(&installed); err != nil {
				return err
			}
			if installed {
				continue
			}
			if _, err := tx.Exec(ctx, statement); err != nil {
				return fmt.Errorf("schema v%d: %w", version, err)
			}
			if _, err := tx.Exec(ctx, "INSERT INTO migrations(version) VALUES($1)", version); err != nil {
				return err
			}
		}
		return nil
	})
}

type Connections struct {
	DB    *pgxpool.Pool
	Graph neo4j.Driver
}

func Connect(ctx context.Context) (*Connections, error) {
	cfg, err := pgxpool.ParseConfig(os.Getenv("DATABASE_URL"))
	if err != nil {
		return nil, err
	}
	if pass := os.Getenv("POSTGRES_PASSWORD"); pass != "" {
		cfg.ConnConfig.Password = pass
	}
	cfg.ConnConfig.ConnectTimeout = 5 * time.Second
	user, password, ok := strings.Cut(os.Getenv("NEO4J_AUTH"), "/")
	if !ok || user == "" || password == "" {
		return nil, errors.New("set NEO4J_AUTH=user/password")
	}
	driver, err := neo4j.NewDriver(os.Getenv("NEO4J_URI"), neo4j.BasicAuth(user, password, ""), func(c *config.Config) {
		c.MaxTransactionRetryTime = 3 * time.Second
		c.SocketConnectTimeout = 5 * time.Second
	})
	if err != nil {
		return nil, err
	}
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		_ = driver.Close(ctx)
		return nil, err
	}
	return &Connections{DB: db, Graph: driver}, nil
}

func (s *Connections) Close() {
	s.DB.Close()
	if err := s.Graph.Close(context.Background()); err != nil {
		log.Print(err)
	}
}

func Audit(ctx context.Context, tx pgx.Tx, user, action, detail string) error {
	_, err := tx.Exec(ctx, "INSERT INTO audit(user_id,action,detail) VALUES(NULLIF($1,'')::uuid,$2,$3)", user, action, detail)
	return err
}
