//go:build integration

package queue

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
	"github.com/twmb/franz-go/pkg/kgo"
)

func TestKafkaDelivery(t *testing.T) {
	testDB, uri, brokers := os.Getenv("TEST_DATABASE_URL"), os.Getenv("NEO4J_TEST_URI"), os.Getenv("KAFKA_TEST_BROKERS")
	if testDB == "" || uri == "" || brokers == "" {
		t.Fatal("TEST_DATABASE_URL, NEO4J_TEST_URI and KAFKA_TEST_BROKERS are required")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 80*time.Second)
	defer cancel()
	db := isolatedDB(t, ctx, testDB)
	graph, err := neo4j.NewDriver(uri, neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := graph.Close(context.Background()); err != nil {
			t.Error(err)
		}
	})
	if err := analysis.Init(ctx, graph); err != nil {
		t.Fatal(err)
	}
	userID, versionID := seedVersion(t, ctx, db)
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := analysis.DeleteVersion(ctx, graph, versionID); err != nil {
			t.Error(err)
		}
	})
	var transfers []dataset.Transfer
	for i, path := range [][2]string{{"A", "B"}, {"B", "C"}, {"C", "A"}} {
		transfers = append(transfers, dataset.Transfer{
			ID: path[0], From: path[0], To: path[1], FromClient: path[0], ToClient: path[1],
			AmountMinor: 100, Currency: "RUB", OccurredAt: time.Unix(int64(i)+10, 0).UTC(),
		})
	}
	transfers[0].Device = "device-A"
	transfers[0].IP = "127.0.0.1"
	if err := analysis.Project(ctx, graph, versionID, transfers); err != nil {
		t.Fatal(err)
	}
	event := seedRun(t, ctx, db, userID, versionID)
	forged := event
	forged.EventID = versionID
	if reason, err := process(ctx, db, graph, forged); err != nil || reason != unknownEvent {
		t.Fatalf("mismatched event = (%q, %v), want unknown event", reason, err)
	}
	var status string
	if err := db.QueryRow(ctx, "SELECT status FROM runs WHERE id=$1", event.RunID).Scan(&status); err != nil || status != "queued" {
		t.Fatalf("mismatched event changed queued run: (%s, %v)", status, err)
	}

	unavailable, err := kafkaClient("127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(unavailable.Close)
	if sent, err := publishOne(ctx, db, unavailable); err == nil || sent {
		t.Fatalf("outbox sent with unavailable broker: (%t, %v)", sent, err)
	}
	verifySent(t, ctx, db, event, false)

	producer, err := kafkaClient(brokers)
	if err != nil {
		t.Fatal(err)
	}
	defer producer.Close()
	if sent, err := publishOne(ctx, db, producer); err != nil || !sent {
		t.Fatalf("outbox recovery failed: (%t, %v)", sent, err)
	}
	verifySent(t, ctx, db, event, true)

	group := "queue-test-" + event.RunID
	first, err := consumer(brokers, group)
	if err != nil {
		t.Fatal(err)
	}
	firstClosed := false
	defer func() {
		if !firstClosed {
			first.CloseAllowingRebalance()
		}
	}()
	record := nextRecord(t, ctx, first, func(r *kgo.Record) bool { return string(r.Key) == event.RunID })
	if got, err := decodeEvent(record.Value); err != nil || got != event {
		t.Fatalf("published event = (%+v, %v), want %+v", got, err, event)
	}
	closedDB, err := pgxpool.New(ctx, testDB)
	if err != nil {
		t.Fatal(err)
	}
	closedDB.Close()
	if err := handleRecord(ctx, first, closedDB, graph, record); err == nil {
		t.Fatal("worker accepted a record while PostgreSQL was unavailable")
	}
	if _, err := db.Exec(ctx, `
CREATE FUNCTION reject_alert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'test failure writing alert'; END; $$;
CREATE TRIGGER reject_alert BEFORE INSERT ON alerts FOR EACH ROW EXECUTE FUNCTION reject_alert()
`); err != nil {
		t.Fatal(err)
	}
	if err := handleRecord(ctx, first, db, graph, record); err == nil {
		t.Fatal("worker accepted a record after an alert insert failed")
	}
	verifyRun(t, ctx, db, event, "running", 0)
	if _, err := db.Exec(ctx, "DROP TRIGGER reject_alert ON alerts"); err != nil {
		t.Fatal(err)
	}
	if err := handleRecord(ctx, first, db, graph, record); err != nil {
		t.Fatal(err)
	}
	verifyRun(t, ctx, db, event, "done", 1)
	first.CloseAllowingRebalance()
	firstClosed = true

	restarted, err := consumer(brokers, group)
	if err != nil {
		t.Fatal(err)
	}
	defer restarted.CloseAllowingRebalance()
	replay := nextRecord(t, ctx, restarted, func(r *kgo.Record) bool { return string(r.Key) == event.RunID })
	if replay.Offset != record.Offset || replay.Partition != record.Partition {
		t.Fatal("restart did not replay the uncommitted record")
	}
	if err := handleRecord(ctx, restarted, db, graph, replay); err != nil {
		t.Fatal(err)
	}
	if err := restarted.CommitRecords(ctx, replay); err != nil {
		t.Fatal(err)
	}
	restarted.AllowRebalance()
	verifyRun(t, ctx, db, event, "done", 1)
	if nodes, edges, err := analysis.Counts(ctx, graph, versionID); err != nil || nodes != 12 || edges != 14 {
		t.Fatalf("graph counts after replay = (%d, %d, %v), want (12, 14, nil)", nodes, edges, err)
	}

	failed := seedRun(t, ctx, db, userID, versionID)
	if sent, err := publishOne(ctx, db, producer); err != nil || !sent {
		t.Fatalf("outbox for failed run = (%t, %v)", sent, err)
	}
	brokenGraph, err := neo4j.NewDriver(uri, neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	if err := brokenGraph.Close(ctx); err != nil {
		t.Fatal(err)
	}
	failedRecord := nextRecord(t, ctx, restarted, func(r *kgo.Record) bool { return string(r.Key) == failed.RunID })
	if err := handleRecord(ctx, restarted, db, brokenGraph, failedRecord); err != nil {
		t.Fatal(err)
	}
	if err := restarted.CommitRecords(ctx, failedRecord); err != nil {
		t.Fatal(err)
	}
	restarted.AllowRebalance()
	verifyRun(t, ctx, db, failed, "failed", 0)

	poisonKey := "poison-" + event.RunID
	if err := send(ctx, producer, requestedTopic, poisonKey, "private data must stay out of DLQ"); err != nil {
		t.Fatal(err)
	}
	poison := nextRecord(t, ctx, restarted, func(r *kgo.Record) bool { return string(r.Key) == poisonKey })
	if err := handleRecord(ctx, restarted, db, graph, poison); err != nil {
		t.Fatal(err)
	}
	if err := restarted.CommitRecords(ctx, poison); err != nil {
		t.Fatal(err)
	}
	restarted.AllowRebalance()

	dlq, err := kafkaClient(brokers, kgo.ConsumeTopics(deadLetterTopic))
	if err != nil {
		t.Fatal(err)
	}
	defer dlq.Close()
	var gotFailed, gotPoison bool
	nextRecord(t, ctx, dlq, func(r *kgo.Record) bool {
		var letter deadLetter
		if err := json.Unmarshal(r.Value, &letter); err != nil {
			t.Fatal(err)
		}
		if letter.Event != nil && *letter.Event == failed && letter.Error == graphFailure {
			gotFailed = true
		}
		if letter.Partition == poison.Partition && letter.Offset == poison.Offset && letter.Event == nil && letter.Error == invalidEvent {
			gotPoison = true
		}
		return gotFailed && gotPoison
	})
	t.Log("Broker outage recovered, PostgreSQL failure redelivered, worker restart preserved evidence, both invalid messages reached DLQ")

	t.Run("lost message", func(t *testing.T) {
		for _, status := range []string{"queued", "running"} {
			t.Run(status, func(t *testing.T) {
				event := seedRun(t, ctx, db, userID, versionID)
				t.Cleanup(func() {
					if _, err := db.Exec(ctx, "DELETE FROM runs WHERE id=$1", event.RunID); err != nil {
						t.Error(err)
					}
				})
				if _, err := db.Exec(ctx, "UPDATE outbox SET sent_at=now() WHERE id=$1", event.EventID); err != nil {
					t.Fatal(err)
				}
				if sent, err := publishOne(ctx, db, producer); err != nil || sent {
					t.Fatalf("fresh delivery was retried: (%t, %v)", sent, err)
				}
				if _, err := db.Exec(ctx, `UPDATE outbox SET sent_at=now()-interval '10 minutes' WHERE id=$1`, event.EventID); err != nil {
					t.Fatal(err)
				}
				if status == "running" {
					if _, err := db.Exec(ctx, `UPDATE runs SET status='running', started_at=now() WHERE id=$1`, event.RunID); err != nil {
						t.Fatal(err)
					}
					if sent, err := publishOne(ctx, db, producer); err != nil || sent {
						t.Fatalf("freshly started run was republished: (%t, %v)", sent, err)
					}
					if _, err := db.Exec(ctx, `UPDATE runs SET status='running', started_at=now()-interval '10 minutes' WHERE id=$1`, event.RunID); err != nil {
						t.Fatal(err)
					}
				}
				tx, err := db.Begin(ctx)
				if err != nil {
					t.Fatal(err)
				}
				defer func() { _ = tx.Rollback(ctx) }()
				if _, err := tx.Exec(ctx, "SELECT id FROM runs WHERE id=$1 FOR UPDATE", event.RunID); err != nil {
					t.Fatal(err)
				}
				if sent, err := publishOne(ctx, db, producer); err != nil || sent {
					t.Fatalf("locked run was republished: (%t, %v)", sent, err)
				}
				if err := tx.Rollback(ctx); err != nil {
					t.Fatal(err)
				}
				if sent, err := publishOne(ctx, db, producer); err != nil || !sent {
					t.Fatalf("expired delivery was not retried: (%t, %v)", sent, err)
				}
				if sent, err := publishOne(ctx, db, producer); err != nil || sent {
					t.Fatalf("delivery was retried again without delay: (%t, %v)", sent, err)
				}
				retry := nextRecord(t, ctx, restarted, func(r *kgo.Record) bool { return string(r.Key) == event.RunID })
				if got, err := decodeEvent(retry.Value); err != nil || got != event {
					t.Fatalf("retry event = (%+v, %v), want %+v", got, err, event)
				}
				if err := handleRecord(ctx, restarted, db, graph, retry); err != nil {
					t.Fatal(err)
				}
				restarted.AllowRebalance()
				verifyRun(t, ctx, db, event, "done", 1)
				if _, err := db.Exec(ctx, `UPDATE outbox SET sent_at=now()-interval '10 minutes' WHERE id=$1`, event.EventID); err != nil {
					t.Fatal(err)
				}
				if sent, err := publishOne(ctx, db, producer); err != nil || sent {
					t.Fatalf("completed run was republished: (%t, %v)", sent, err)
				}
			})
		}
	})

	for _, damage := range []struct {
		name, query          string
		transactions, linked int64
	}{
		{"missing edge", "MATCH (:Transaction {dataset_version: $version, id: 'A'})-[r:TO]->() DELETE r", 3, 2},
		{"missing projection", "MATCH (n:Projected {dataset_version: $version}) DETACH DELETE n", 0, 0},
	} {
		t.Run(damage.name, func(t *testing.T) {
			if _, err := neo4j.ExecuteQuery(ctx, graph, damage.query, map[string]any{"version": versionID}, neo4j.EagerResultTransformer); err != nil {
				t.Fatal(err)
			}
			event := seedRun(t, ctx, db, userID, versionID)
			reason, err := process(ctx, db, graph, event)
			var status string
			var message *string
			var alerts int
			if dbErr := db.QueryRow(ctx, `SELECT status,error,(SELECT count(*) FROM alerts WHERE run_id=$1) FROM runs WHERE id=$1`, event.RunID).Scan(&status, &message, &alerts); dbErr != nil {
				t.Fatal(dbErr)
			}
			want := projectionMismatch{expected: 3, transactions: damage.transactions, linked: damage.linked}.Error()
			if status != "failed" || alerts != 0 || message == nil || *message != want || reason != want || err != nil {
				t.Fatalf("damaged projection produced status %q, %d alerts, error %v and outcome (%q, %v)", status, alerts, message, reason, err)
			}
			if replay, err := process(ctx, db, graph, event); err != nil || replay != reason {
				t.Fatalf("failed run reported a different error on replay: (%q, %v)", replay, err)
			}
		})
	}
}

func isolatedDB(t *testing.T, ctx context.Context, address string) *pgxpool.Pool {
	t.Helper()
	base, err := pgxpool.New(ctx, address)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(base.Close)
	schema := pgx.Identifier{fmt.Sprintf("queue_test_%d", time.Now().UnixNano())}.Sanitize()
	if _, err := base.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := base.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	cfg, err := pgxpool.ParseConfig(address)
	if err != nil {
		t.Fatal(err)
	}
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	if err := store.Migrate(ctx, db); err != nil {
		t.Fatal(err)
	}
	return db
}

func seedVersion(t *testing.T, ctx context.Context, db *pgxpool.Pool) (string, string) {
	t.Helper()
	var userID, versionID string
	if err := db.QueryRow(ctx, "INSERT INTO users(login,password_hash,role) VALUES('queue','test','analyst') RETURNING id::text").Scan(&userID); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(ctx, `
INSERT INTO versions(name,format,category,department,kind,owner_id,bytes,compressed_bytes,sha256,quality,issues)
VALUES('queue','json','training','training','original',$1,10,10,repeat('a',64),'{"valid":3}','[]') RETURNING id::text`, userID).Scan(&versionID); err != nil {
		t.Fatal(err)
	}
	return userID, versionID
}

func seedRun(t *testing.T, ctx context.Context, db *pgxpool.Pool, userID, versionID string) Event {
	t.Helper()
	event := Event{RuleVersion: "v1", DatasetVersion: versionID}
	if err := db.QueryRow(ctx, `
INSERT INTO runs(version_id,user_id,rule_version,params) VALUES($1,$2,$3,$4) RETURNING id::text`,
		versionID, userID, event.RuleVersion, analysis.DefaultParams()).Scan(&event.RunID); err != nil {
		t.Fatal(err)
	}
	if err := db.QueryRow(ctx, "INSERT INTO outbox(run_id) VALUES($1) RETURNING id::text", event.RunID).Scan(&event.EventID); err != nil {
		t.Fatal(err)
	}
	return event
}

func verifySent(t *testing.T, ctx context.Context, db *pgxpool.Pool, event Event, want bool) {
	t.Helper()
	var sent bool
	if err := db.QueryRow(ctx, "SELECT sent_at IS NOT NULL FROM outbox WHERE id=$1", event.EventID).Scan(&sent); err != nil || sent != want {
		t.Fatalf("outbox sent = (%t, %v), want %t", sent, err, want)
	}
}

func verifyRun(t *testing.T, ctx context.Context, db *pgxpool.Pool, event Event, wantStatus string, wantAlerts int) {
	t.Helper()
	var status string
	var started, finished bool
	var alerts int
	var message *string
	var timings map[string]int64
	if err := db.QueryRow(ctx, `
SELECT status,started_at IS NOT NULL,coalesce(finished_at >= started_at,false),error,timings,
       (SELECT count(*) FROM alerts WHERE run_id=runs.id)
FROM runs WHERE id=$1`, event.RunID).Scan(&status, &started, &finished, &message, &timings, &alerts); err != nil {
		t.Fatal(err)
	}
	if status != wantStatus || !started || finished != (wantStatus != "running") || alerts != wantAlerts {
		t.Fatalf("run = status:%s started:%t finished:%t alerts:%d, want %s and %d alerts", status, started, finished, alerts, wantStatus, wantAlerts)
	}
	if status == "failed" && (message == nil || *message != graphFailure) {
		t.Fatalf("unexpected run error: %v", message)
	}
	if status == "done" && (message != nil || len(timings) != 3) {
		t.Fatalf("unexpected completed run error or timings: %v, %v", message, timings)
	}
}

func nextRecord(t *testing.T, ctx context.Context, client *kgo.Client, matches func(*kgo.Record) bool) *kgo.Record {
	t.Helper()
	for ctx.Err() == nil {
		fetches := client.PollRecords(ctx, 1)
		for _, record := range fetches.Records() {
			if matches(record) {
				return record
			}
		}
		client.AllowRebalance()
		if fetches.IsClientClosed() {
			t.Fatal("Kafka client closed while waiting for a record")
		}
	}
	t.Fatal(ctx.Err())
	return nil
}
