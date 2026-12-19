// Package store owns database connections and immutable encrypted files.
package store

import (
	"context"
	"errors"
	"log"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j/config"
)

type Connections struct {
	DB    *pgxpool.Pool
	Graph neo4j.Driver
}

func Postgres(ctx context.Context) (*pgxpool.Pool, error) {
	cfg, err := pgxpool.ParseConfig(os.Getenv("DATABASE_URL"))
	if err != nil {
		return nil, err
	}
	if pass := os.Getenv("POSTGRES_PASSWORD"); pass != "" {
		cfg.ConnConfig.Password = pass
	}
	cfg.ConnConfig.ConnectTimeout = 5 * time.Second
	return pgxpool.NewWithConfig(ctx, cfg)
}

func Connect(ctx context.Context) (*Connections, error) {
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
	db, err := Postgres(ctx)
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
