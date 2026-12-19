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

func TestUpgradeExistingAlerts(t *testing.T) {
	ctx := t.Context()
	cfg, err := pgxpool.ParseConfig(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = "pg_temp"
	cfg.MaxConns = 1
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	_, err = db.Exec(ctx, `CREATE TEMP TABLE migrations (version integer PRIMARY KEY);
 INSERT INTO migrations VALUES(1);
 CREATE TEMP TABLE alerts (rule text, explanation text);
 INSERT INTO alerts VALUES('shared','3 разных клиентов использовали общий IP-адрес для переводов на счёт X за 60 мин.'),
 ('shared','3 разных клиентов использовали общее устройство для переводов за 60 мин.'), ('cycle','cycle')`)
	if err != nil {
		t.Fatal(err)
	}
	if err := Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	var correct int
	err = db.QueryRow(ctx, `SELECT count(*) FROM alerts WHERE
 (rule='cycle' AND shared_by IS NULL) OR
 (explanation LIKE '%IP-адрес%' AND shared_by='ip') OR
 (explanation LIKE '%устройство%' AND shared_by='device')`).Scan(&correct)
	if err != nil || correct != 3 {
		t.Fatalf("upgrade: %d rows, %v", correct, err)
	}
}
