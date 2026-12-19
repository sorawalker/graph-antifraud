package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/archive"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.Args[1:], os.Stdout, os.Stderr); err != nil {
		log.Fatal(err)
	}
}

func run(ctx context.Context, args []string, out, stderr io.Writer) error {
	flags := flag.NewFlagSet("recover", flag.ContinueOnError)
	flags.SetOutput(stderr)
	source := flags.String("source", "", "каталог исходного зашифрованного хранилища")
	target := flags.String("target", "", "путь к новому каталогу восстановления")
	id := flags.String("id", "", "идентификатор резервной копии")
	list := flags.Bool("list", false, "вывести манифесты резервных копий без подключения к базам")
	if err := flags.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			return nil
		}
		return err
	}
	if flags.NArg() != 0 || *source == "" ||
		(*list && (*target != "" || *id != "")) ||
		(!*list && (*target == "" || *id == "")) {
		return errors.New("укажите -source и -list или -source, -target и -id")
	}

	// OpenVault creates missing directories. Require both before opening the source.
	for _, name := range []string{"backups", "sources"} {
		path := filepath.Join(*source, name)
		info, err := os.Stat(path)
		if err != nil {
			return err
		}
		if !info.IsDir() {
			return fmt.Errorf("%s должен быть каталогом", path)
		}
	}
	key := os.Getenv("DATA_KEY")
	vault, err := store.OpenVault(*source, key)
	if err != nil {
		return err
	}
	if *list {
		manifests, err := archive.List(vault)
		if err != nil {
			return err
		}
		return json.NewEncoder(out).Encode(manifests)
	}

	if os.Getenv("DATABASE_URL") == "" || os.Getenv("NEO4J_URI") == "" {
		return errors.New("задайте DATABASE_URL и NEO4J_URI для отдельных пустых баз")
	}
	if err := os.Mkdir(*target, 0700); err != nil {
		return err
	}
	destination, err := store.OpenVault(*target, key)
	if err != nil {
		return err
	}
	connections, err := store.Connect(ctx)
	if err != nil {
		return err
	}
	defer connections.Close()

	result, err := neo4j.ExecuteQuery(ctx, connections.Graph, "MATCH (n) RETURN 1 LIMIT 1",
		nil, neo4j.EagerResultTransformer)
	if err != nil {
		return fmt.Errorf("проверить целевую Neo4j: %w", err)
	}
	if len(result.Records) != 0 {
		return errors.New("восстановление требует отдельной пустой базы Neo4j")
	}
	report, err := archive.Recover(ctx, connections, vault, *id, destination)
	if err != nil {
		return err
	}
	if err := json.NewEncoder(out).Encode(report); err != nil {
		return fmt.Errorf("восстановление завершено, вывод отчёта: %w", err)
	}
	return nil
}
