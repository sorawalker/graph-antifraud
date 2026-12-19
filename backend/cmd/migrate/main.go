// Command migrate applies embedded PostgreSQL migrations independently of the API.
package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/sorawalker/graph-antifraud/backend/internal/store"
	"github.com/sorawalker/graph-antifraud/backend/migrations"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:]); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, args []string) error {
	if len(args) != 1 || (args[0] != "up" && args[0] != "version" && args[0] != "down-one") {
		return errors.New("usage: migrate up | version | down-one")
	}
	db, err := store.Postgres(ctx)
	if err != nil {
		return err
	}
	defer db.Close()
	switch args[0] {
	case "up":
		err = migrations.Up(ctx, db)
	case "down-one":
		err = migrations.DownOne(ctx, db)
	}
	if err != nil {
		return err
	}
	var version int
	var dirty bool
	if err := db.QueryRow(ctx, "SELECT version, dirty FROM schema_migrations").Scan(&version, &dirty); err != nil {
		return err
	}
	fmt.Printf("PostgreSQL version=%d dirty=%t required=%d\n", version, dirty, migrations.Required)
	return nil
}
