package queue

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/twmb/franz-go/pkg/kgo"
)

// Publish polls the outbox until cancellation. Publication and marking it sent are at-least-once.
func Publish(ctx context.Context, db *pgxpool.Pool, brokers string) error {
	client, err := kafkaClient(brokers)
	if err != nil {
		return err
	}
	defer client.Close()
	for ctx.Err() == nil {
		sent, err := publishOne(ctx, db, client)
		switch {
		case err != nil && ctx.Err() == nil:
			log.Printf("Публикация задания анализа будет повторена: %v", err)
			wait(ctx, time.Second)
		case !sent:
			wait(ctx, 500*time.Millisecond)
		}
	}
	return nil
}

func lockBackup(ctx context.Context, tx pgx.Tx) error {
	_, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock_shared(16308)")
	return err
}

func publishOne(ctx context.Context, db *pgxpool.Pool, client *kgo.Client) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	var sent bool
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if err := lockBackup(ctx, tx); err != nil {
			return err
		}
		const query = `
SELECT o.id::text, r.id::text, r.version_id::text, r.rule_version
FROM outbox o JOIN runs r ON r.id = o.run_id
WHERE r.status IN ('queued', 'running')
  AND (o.sent_at IS NULL OR o.sent_at <= statement_timestamp() - interval '2 minutes')
  AND (r.started_at IS NULL OR r.started_at <= statement_timestamp() - interval '2 minutes')
ORDER BY coalesce(o.sent_at, r.created_at), o.id
LIMIT 1 FOR UPDATE OF o, r SKIP LOCKED`
		var event Event
		err := tx.QueryRow(ctx, query).Scan(&event.EventID, &event.RunID, &event.DatasetVersion, &event.RuleVersion)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		if err := send(ctx, client, requestedTopic, event.RunID, event); err != nil {
			return fmt.Errorf("send analysis request: %w", err)
		}
		if _, err := tx.Exec(ctx, "UPDATE outbox SET sent_at=clock_timestamp() WHERE id=$1", event.EventID); err != nil {
			return err
		}
		sent = true
		return nil
	})
	return sent && err == nil, err
}
