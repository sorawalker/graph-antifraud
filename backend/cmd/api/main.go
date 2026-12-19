package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/app"
	"github.com/sorawalker/graph-antifraud/backend/internal/auth"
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
	vault, err := store.OpenVault(os.Getenv("DATA_DIR"), os.Getenv("DATA_KEY"))
	if err != nil {
		return err
	}
	if err = migrations.Check(ctx, connections.DB); err != nil {
		return err
	}
	if err = auth.Bootstrap(ctx, connections.DB, os.Getenv("ADMIN_PASSWORD")); err != nil {
		return err
	}
	if err = analysis.Init(ctx, connections.Graph); err != nil {
		return err
	}
	if err = analysis.UpgradeAlerts(ctx, connections.Graph); err != nil {
		return err
	}
	svc := &app.Server{Connections: connections, Vault: vault}
	server := &http.Server{Addr: ":8080", Handler: svc.Router(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 150 * time.Second, IdleTimeout: 60 * time.Second}

	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	var workers sync.WaitGroup
	workers.Go(func() { cancel(queue.Publish(ctx, connections.DB, os.Getenv("KAFKA_BROKERS"))) })
	workers.Go(func() {
		ticker := time.NewTicker(time.Minute)
		defer ticker.Stop()
		for ctx.Err() == nil {
			if err := svc.Maintain(ctx); err != nil && ctx.Err() == nil {
				log.Print(err)
			}
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	})
	workers.Go(func() {
		if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			cancel(err)
		}
	})
	<-ctx.Done()
	shutdown, stop := context.WithTimeout(context.Background(), 10*time.Second)
	defer stop()
	err = server.Shutdown(shutdown)
	workers.Wait()
	if cause := context.Cause(ctx); !errors.Is(cause, context.Canceled) {
		return errors.Join(cause, err)
	}
	return err
}
