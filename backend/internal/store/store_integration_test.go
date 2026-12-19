//go:build integration

package store

import (
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestMigrateTwice(t *testing.T) {
	ctx := t.Context()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Fatal("TEST_DATABASE_URL is required")
	}
	db, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for i := 0; i < 2; i++ {
		if err := Migrate(ctx, db); err != nil {
			t.Fatal(err)
		}
	}
	var policies int
	if err := db.QueryRow(ctx, "SELECT COUNT(*) FROM policies").Scan(&policies); err != nil || policies != 3 {
		t.Fatalf("policies %d, %v", policies, err)
	}
}
