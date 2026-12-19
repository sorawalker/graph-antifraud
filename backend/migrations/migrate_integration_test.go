//go:build integration

package migrations

import (
	"context"
	"crypto/rand"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func isolated(t *testing.T) *pgxpool.Pool {
	t.Helper()
	ctx := t.Context()
	cfg, err := pgxpool.ParseConfig(os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	schema := pgx.Identifier{"migration_test_" + strings.ToLower(rand.Text())}.Sanitize()
	if _, err = db.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	sub, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(sub.Close)
	return sub
}

func TestMigrations(t *testing.T) {
	db := isolated(t)
	ctx := t.Context()
	if Check(ctx, db) == nil {
		t.Fatal("empty database reported ready")
	}
	for range 2 {
		if err := Up(ctx, db); err != nil {
			t.Fatal(err)
		}
		if err := Check(ctx, db); err != nil {
			t.Fatal(err)
		}
	}
	var policies int
	if err := db.QueryRow(ctx, "SELECT count(*) FROM policies").Scan(&policies); err != nil || policies != 3 {
		t.Fatalf("policies %d: %v", policies, err)
	}
	if err := DownOne(ctx, db); err != nil {
		t.Fatal(err)
	}
	var oldVersions int
	if err := db.QueryRow(ctx, "SELECT count(*) FROM migrations WHERE version IN (1,2)").Scan(&oldVersions); err != nil || oldVersions != 2 {
		t.Fatalf("old API cannot read schema: %v", err)
	}
	if Check(ctx, db) == nil {
		t.Fatal("a rolled-back database was accepted")
	}
	if err := Up(ctx, db); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, "UPDATE schema_migrations SET dirty=true"); err != nil {
		t.Fatal(err)
	}
	if Check(ctx, db) == nil || Up(ctx, db) == nil {
		t.Fatal("dirty migration ignored")
	}
}

func TestParallelMigration(t *testing.T) {
	db := isolated(t)
	results := make(chan error, 2)
	for range 2 {
		go func() { results <- Up(t.Context(), db) }()
	}
	for range 2 {
		if err := <-results; err != nil {
			t.Error(err)
		}
	}
	if err := Check(t.Context(), db); err != nil {
		t.Fatal(err)
	}
}

func TestUnknownLegacy(t *testing.T) {
	db := isolated(t)
	ctx := t.Context()
	if _, err := db.Exec(ctx, "CREATE TABLE migrations(version int PRIMARY KEY); INSERT INTO migrations VALUES(5)"); err != nil {
		t.Fatal(err)
	}
	if Up(ctx, db) == nil {
		t.Fatal("unrecognized old migration history accepted")
	}
	var n int
	if err := db.QueryRow(ctx, "SELECT version FROM migrations").Scan(&n); err != nil || n != 5 {
		t.Fatal("modified unrelated metadata")
	}
}

func TestAdoptPreviousRelease(t *testing.T) {
	for _, legacy := range []string{"v1", "v2", "recovered-v2"} {
		t.Run(legacy, func(t *testing.T) {
			db := isolated(t)
			ctx := t.Context()
			baseline, err := files.ReadFile("000001_initial.up.sql")
			if err != nil {
				t.Fatal(err)
			}
			exec := func(sql string) {
				t.Helper()
				if _, err := db.Exec(ctx, sql); err != nil {
					t.Fatal(err)
				}
			}
			exec(string(baseline))
			exec(`
    CREATE TABLE migrations(version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO migrations(version) VALUES(1);
    UPDATE settings SET dark_days=48;
    INSERT INTO users(login,password_hash,role) VALUES('keeper','test','auditor');
    INSERT INTO versions(name,format,category,department,kind,owner_id,bytes,compressed_bytes,sha256,quality,issues)
      SELECT 'file','json','p2p','office','original',id,1,1,repeat('a',64),'{}','[]' FROM users;
    INSERT INTO runs(version_id,user_id,rule_version,params,status)
      SELECT id,owner_id,'v1','{}','done' FROM versions;
    INSERT INTO alerts(id,run_id,rule,ids,explanation)
      SELECT 'A',id,'shared','["a"]','3 разных клиентов использовали общий IP-адрес для переводов на счёт X за 60 мин.' FROM runs;
   `)
			if legacy == "recovered-v2" {
				// Previous recover wrote a v1 marker after creating the v2 column.
				exec("ALTER TABLE alerts ADD COLUMN shared_by text CHECK(shared_by IN ('ip','device'))")
			}
			if legacy == "v2" {
				exec(`ALTER TABLE alerts ADD COLUMN shared_by text CHECK(shared_by IN ('ip','device'));
    INSERT INTO migrations(version) VALUES(2);
    UPDATE alerts SET shared_by='ip',explanation='previously classified'`)
			}
			if err := Up(ctx, db); err != nil {
				t.Fatal(err)
			}
			var kept bool
			if err := db.QueryRow(ctx, `SELECT a.shared_by='ip' AND u.login='keeper' AND u.role='auditor' AND s.dark_days=48
    FROM alerts a JOIN runs r ON r.id=a.run_id JOIN users u ON u.id=r.user_id CROSS JOIN settings s WHERE a.id='A'`).Scan(&kept); err != nil || !kept {
				t.Fatalf("legacy data missing: %v", err)
			}
			if _, err := db.Exec(ctx, "UPDATE alerts SET shared_by=NULL"); err == nil {
				t.Fatal("missing shared cause accepted")
			}
		})
	}
}
