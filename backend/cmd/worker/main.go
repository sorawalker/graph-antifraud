package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/sorawalker/graph-antifraud/backend/internal/queue"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
	"github.com/sorawalker/graph-antifraud/backend/migrations"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context) error {
	connections, err := store.Connect(ctx)
	if err != nil {
		return err
	}
	defer connections.Close()
	if err := migrations.Check(ctx, connections.DB); err != nil {
		return err
	}
	return queue.Run(ctx, connections.DB, connections.Graph, os.Getenv("KAFKA_BROKERS"))
}
