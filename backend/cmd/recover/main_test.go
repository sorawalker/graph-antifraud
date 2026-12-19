package main

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

func TestListWithoutDatabase(t *testing.T) {
	t.Setenv("DATA_KEY", strings.Repeat("12", 32))
	t.Setenv("DATABASE_URL", "")
	t.Setenv("NEO4J_URI", "")
	source := t.TempDir()
	vault, err := store.OpenVault(source, os.Getenv("DATA_KEY"))
	if err != nil {
		t.Fatal(err)
	}
	// The catalog reads real encrypted objects even when both databases are gone.
	const id = "abcdefghijklmnopqrstuvwxyz"
	const fixture = `{"version":1,"manifest":{"id":"abcdefghijklmnopqrstuvwxyz","kind":"full","created_at":"2026-01-01T00:00:00Z","bytes":27,"sha256":"f40f376bb84c41143723ac59e7766390121bc39704c36e649f886187b59fda94"},"payload":{"changed":{},"deleted":{}}}`
	if err := vault.Write("backups/"+id+".backup", []byte(fixture)); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	if err := run(context.Background(), []string{"-source", source, "-list"}, &out, &out); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(out.String(), id) {
		t.Fatalf("catalog lacks %s: %s", id, out.String())
	}
}

func TestIncompleteSourceDoesNotCreateDirectories(t *testing.T) {
	t.Setenv("DATA_KEY", strings.Repeat("12", 32))
	source := t.TempDir()
	var out bytes.Buffer
	if err := run(context.Background(), []string{"-source", source, "-list"}, &out, &out); err == nil {
		t.Fatal("expected an error for an incomplete source directory")
	}
	if _, err := os.Stat(filepath.Join(source, "backups")); !os.IsNotExist(err) {
		t.Fatalf("stat backups: %v", err)
	}
}

func TestExistingTargetIsRejected(t *testing.T) {
	t.Setenv("DATA_KEY", strings.Repeat("12", 32))
	t.Setenv("DATABASE_URL", "postgres://localhost/recovery")
	t.Setenv("NEO4J_URI", "bolt://localhost")
	source, target := t.TempDir(), t.TempDir()
	if _, err := store.OpenVault(source, os.Getenv("DATA_KEY")); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	err := run(context.Background(), []string{"-source", source, "-target", target, "-id", "abcdefghijklmnopqrstuvwxyz"}, &out, &out)
	if !os.IsExist(err) {
		t.Fatalf("expected error for existing target, got %v", err)
	}
}
