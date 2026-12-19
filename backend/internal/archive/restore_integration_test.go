//go:build integration

package archive

import (
	"context"
	"crypto/rand"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
	"github.com/sorawalker/graph-antifraud/backend/migrations"
)

func TestBackupAndRestorePostgresNeo4j(t *testing.T) {
	dsn, uri := os.Getenv("TEST_DATABASE_URL"), os.Getenv("NEO4J_TEST_URI")
	if dsn == "" || uri == "" {
		t.Skip("TEST_DATABASE_URL and NEO4J_TEST_URI are required")
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()
	driver, err := neo4j.NewDriver(uri, neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = driver.Close(context.Background()) })
	parent, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(parent.Close)
	suffix := strings.ToLower(rand.Text())
	schema := pgx.Identifier{"archive_test_" + suffix}.Sanitize()
	if _, err := parent.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := parent.Exec(context.Background(), "DROP SCHEMA "+schema+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.RuntimeParams["search_path"] = schema
	db, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if err := migrations.Up(ctx, db); err != nil {
		t.Fatal(err)
	}
	s := &store.Connections{DB: db, Graph: driver}
	vault, _ := newVault(t)
	target, _ := newVault(t)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := db.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}

	const user = "00000000-0000-0000-0000-000000000001"
	const version = "00000000-0000-0000-0000-000000000002"
	const removeVersion = "00000000-0000-0000-0000-000000000003"
	const run = "00000000-0000-0000-0000-000000000004"
	const series = "00000000-0000-0000-0000-000000000005"
	source := []byte(`[{"id":"test","from":"a","to":"b","from_client":"x","to_client":"y","amount_minor":100,"currency":"RUB","occurred_at":"2024-01-01T00:00:00Z","device":"phone","ip":"192.0.2.1"},
		{"id":"test2","from":"a","to":"b","from_client":"x","to_client":"y","amount_minor":110,"currency":"RUB","occurred_at":"2024-01-02T00:00:00Z"}]`)
	exec("INSERT INTO users (id,login,password_hash,role) VALUES ($1,'admin','hash','admin')", user)
	exec("INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ('\\x0102',$1,now())", user)
	exec("INSERT INTO garbage (id) VALUES ($1)", removeVersion)
	exec("INSERT INTO series (id, last_revision) VALUES ($1, 5)", series)
	for _, id := range []string{version, removeVersion} {
		exec(`INSERT INTO versions (id, name, format, category, department, kind, owner_id, bytes, compressed_bytes, sha256, quality, issues)
		      VALUES ($1, 'source <original>', 'json', 'p2p', 'research', 'original', $2, $3, $3, $4, '{}', '[]')`,
			id, user, len(source), digest(source))
		if err := vault.Write(sourceName(id), source); err != nil {
			t.Fatal(err)
		}
	}
	exec("INSERT INTO runs (id,version_id,user_id,rule_version,params,status) VALUES ($1,$2,$3,'1','{}','queued')", run, version, user)
	if _, err := Create(ctx, s, vault, "full"); err == nil || !strings.Contains(err.Error(), "активных") {
		t.Fatalf("active run accepted: %v", err)
	}
	exec("UPDATE runs SET status='done'")
	// Emulate a mixed chain exported before the v3 constraint was introduced.
	exec("ALTER TABLE alerts DROP CONSTRAINT alerts_shared_resource")
	signals := []analysis.Signal{
		{Rule: "shared", IDs: []string{"test"}, Explanation: "3 разных клиентов использовали общее устройство для переводов за 60 мин."},
		{Rule: "shared", SharedBy: "ip", IDs: []string{"test2"}, Explanation: "second signal"},
	}
	for _, signal := range signals {
		exec("INSERT INTO alerts (id,run_id,rule,ids,explanation,shared_by) VALUES ($1,$2,$3,$4,$5,NULLIF($6,''))", signal.Key(run), run, signal.Rule, signal.IDs, signal.Explanation, signal.SharedBy)
	}
	// First row has the legacy v1 representation, without a shared_by field.
	signals[0].SharedBy = "device"
	if err := vault.Write(objectName(strings.Repeat("x", 26)), []byte("{}")); err != nil {
		t.Fatal(err)
	}
	if _, err := Create(ctx, s, vault, "incremental"); err == nil || !strings.Contains(err.Error(), "сначала создайте полную") {
		t.Fatalf("incremental accepted a vault without a valid full copy: %v", err)
	}
	first, err := Create(ctx, s, vault, "full")
	if err != nil {
		t.Fatal(err)
	}
	exec("DELETE FROM versions WHERE id=$1", removeVersion)
	if err := vault.Remove(sourceName(removeVersion)); err != nil {
		t.Fatal(err)
	}
	exec("UPDATE alerts SET status='review'")
	second, err := Create(ctx, s, vault, "incremental")
	if err != nil {
		t.Fatal(err)
	}
	if second.Parent != first.ID || second.Changed != 2 || second.Deleted != 2 {
		t.Fatalf("unexpected incremental manifest: %+v", second)
	}
	report, err := Restore(ctx, s, vault, first.ID)
	if err != nil {
		t.Fatal(err)
	}
	if report.Versions != 2 || report.Transfers != 4 || report.Alerts != 2 || report.Nodes != 18 || report.Edges != 18 {
		t.Fatalf("full report: %+v", report)
	}
	report, err = Restore(ctx, s, vault, second.ID)
	if err != nil {
		t.Fatal(err)
	}
	if report.Versions != 1 || report.Transfers != 2 || report.Alerts != 2 || report.Nodes != 10 || report.Edges != 10 {
		t.Fatalf("incremental report: %+v", report)
	}
	if nodes, edges, err := analysis.Counts(ctx, driver, version); err != nil || nodes != 0 || edges != 0 {
		t.Fatalf("verification modified live graph: nodes=%d, edges=%d, err=%v", nodes, edges, err)
	}

	missingEvidence := analysis.Signal{Rule: "shared", IDs: []string{"absent"}, Explanation: "invalid evidence"}
	exec("UPDATE alerts SET id=$1, ids=$2 WHERE id=$3", missingEvidence.Key(run), missingEvidence.IDs, signals[0].Key(run))
	broken, err := Create(ctx, s, vault, "incremental")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Restore(ctx, s, vault, broken.ID); err == nil {
		t.Fatal("restore accepted a signal with missing graph evidence")
	}
	remaining, err := neo4j.ExecuteQuery(ctx, driver, `
		MATCH (n) WHERE n.dataset_version ENDS WITH $version OR n.dataset_version ENDS WITH $removed
		RETURN n LIMIT 1
	`, map[string]any{"version": "/" + version, "removed": "/" + removeVersion}, neo4j.EagerResultTransformer)
	if err != nil || len(remaining.Records) != 0 {
		t.Fatalf("temporary graph projection remains after verification: %v", err)
	}
	var schemas int
	if err := db.QueryRow(ctx, "SELECT count(*) FROM pg_namespace WHERE nspname LIKE 'archive_verify_%'").Scan(&schemas); err != nil || schemas != 0 {
		t.Fatalf("temporary PostgreSQL schema remains after verification: count=%d, err=%v", schemas, err)
	}

	dbName := "archive_recover_" + suffix
	dbIdent := pgx.Identifier{dbName}.Sanitize()
	if _, err := parent.Exec(ctx, "CREATE DATABASE "+dbIdent); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := parent.Exec(context.Background(), "DROP DATABASE "+dbIdent); err != nil {
			t.Error(err)
		}
	})
	config.ConnConfig.Database = dbName
	delete(config.ConnConfig.RuntimeParams, "search_path")
	recoveredDB, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(recoveredDB.Close)
	t.Cleanup(func() { _ = analysis.DeleteVersion(context.Background(), driver, version) })
	destination := &store.Connections{DB: recoveredDB, Graph: driver}
	_, err = neo4j.ExecuteQuery(ctx, driver,
		`CREATE (:ArchiveRecoveryReservation {key: 'recover', owner: 'another-process'})`, nil, neo4j.EagerResultTransformer)
	if err != nil {
		t.Fatal(err)
	}
	release := func() {
		_, err := neo4j.ExecuteQuery(context.Background(), driver,
			`MATCH (r:ArchiveRecoveryReservation {key: 'recover', owner: 'another-process'}) DELETE r`, nil, neo4j.EagerResultTransformer)
		if err != nil {
			t.Error(err)
		}
	}
	t.Cleanup(release)
	if _, err := Recover(ctx, destination, vault, second.ID, target); err == nil || !strings.Contains(err.Error(), "граф зарезервирован") {
		t.Fatalf("recovery failed to honor the graph reservation: %v", err)
	}
	if _, err := Restore(ctx, s, vault, second.ID); err != nil {
		t.Fatalf("another recovery blocked the verification restore: %v", err)
	}
	release()
	if _, err := Recover(ctx, destination, vault, broken.ID, target); err == nil {
		t.Fatal("recovery accepted a signal with missing graph evidence")
	}
	recovered, err := Recover(ctx, destination, vault, second.ID, target)
	if err != nil {
		t.Fatal(err)
	}
	if recovered.Nodes != report.Nodes || recovered.Versions != report.Versions {
		t.Fatalf("recovered report: %+v", recovered)
	}
	for _, signal := range signals {
		result, err := neo4j.ExecuteQuery(ctx, driver, `
			MATCH (a:Alert {dataset_version: $version, id: $id})-[:EVIDENCE]->(x:Transaction)
			WHERE a.explanation = $explanation AND a.shared_by = $sharedBy AND x.id = $transfer RETURN x.id
		`, map[string]any{"version": version, "id": signal.Key(run), "transfer": signal.IDs[0], "explanation": signal.Explanation, "sharedBy": signal.SharedBy},
			neo4j.EagerResultTransformer)
		if err != nil || len(result.Records) != 1 {
			t.Fatalf("recovered graph lost signal evidence for %q: %v", signal.IDs[0], err)
		}
	}
	var legacy string
	if err := recoveredDB.QueryRow(ctx, "SELECT shared_by FROM alerts WHERE id=$1", signals[0].Key(run)).Scan(&legacy); err != nil || legacy != "device" {
		t.Fatalf("recovered SQL did not upgrade legacy alert: %q, err=%v", legacy, err)
	}
	var alertStatus string
	if err := recoveredDB.QueryRow(ctx, "SELECT status FROM alerts").Scan(&alertStatus); err != nil || alertStatus != "review" {
		t.Fatalf("recovered alert status: %q, err=%v", alertStatus, err)
	}
	var lastRevision int
	if err := recoveredDB.QueryRow(ctx, "SELECT last_revision FROM series WHERE id=$1", series).Scan(&lastRevision); err != nil || lastRevision != 5 {
		t.Fatalf("recovered series revision: %d, err=%v", lastRevision, err)
	}
	for _, transient := range []string{"sessions", "garbage"} {
		var count int
		if err := recoveredDB.QueryRow(ctx, "SELECT count(*) FROM "+pgx.Identifier{transient}.Sanitize()).Scan(&count); err != nil || count != 0 {
			t.Fatalf("recovered %s has %d records, err=%v", transient, count, err)
		}
	}
	if data, err := target.Read(sourceName(version)); err != nil || string(data) != string(source) {
		t.Fatalf("recovered source: %s, err=%v", data, err)
	}
	if err := migrations.Up(ctx, recoveredDB); err != nil {
		t.Fatal(err)
	}
	if _, err := Recover(ctx, destination, vault, second.ID, target); err == nil {
		t.Fatal("recovery accepted a populated destination DB")
	}
}

func TestRecoveryCommitOutcome(t *testing.T) {
	ctx := t.Context()
	db, err := pgxpool.New(ctx, os.Getenv("TEST_DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, commit := range []bool{false, true} {
		tx, err := db.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		var xid string
		if err := tx.QueryRow(ctx, "SELECT pg_current_xact_id()::text").Scan(&xid); err != nil {
			t.Fatal(err)
		}
		if commit {
			err = tx.Commit(ctx)
		} else {
			err = tx.Rollback(ctx)
		}
		if err != nil {
			t.Fatal(err)
		}
		success, err := verifyCommit(ctx, &store.Connections{DB: db}, xid)
		if err != nil || success != commit {
			t.Fatalf("commit=%t, observed=%t: %v", commit, success, err)
		}
	}
}
