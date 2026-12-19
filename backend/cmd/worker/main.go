package main

import (
	"context"
	"log"
	"os"
	"os/signal"
	"syscall"

	"github.com/sorawalker/graph-antifraud/backend/internal/queue"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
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
	return queue.Run(ctx, connections.DB, connections.Graph, os.Getenv("KAFKA_BROKERS"))
}
