package queue

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
)

type job struct {
	status     string
	params     []byte
	validCount string
}

func process(ctx context.Context, db *pgxpool.Pool, graph neo4j.Driver, event Event) (string, error) {
	startCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	reason, err := jobStep(startCtx, db, event, func(tx pgx.Tx, run job) (string, error) {
		if run.status != "queued" {
			return "", nil
		}
		_, err := tx.Exec(startCtx, "UPDATE runs SET status='running', started_at=clock_timestamp() WHERE id=$1", event.RunID)
		return "", err
	})
	cancel()
	if err != nil || reason != "" {
		return reason, err
	}

	ctx, cancel = context.WithTimeout(ctx, 65*time.Second)
	defer cancel()
	return jobStep(ctx, db, event, func(tx pgx.Tx, run job) (string, error) {
		var params analysis.Params
		if event.RuleVersion != "v1" || json.Unmarshal(run.params, &params) != nil || params.Validate() != nil {
			return fail(ctx, tx, event.RunID, invalidParams)
		}
		expected, err := strconv.ParseInt(run.validCount, 10, 64)
		if err != nil || expected <= 0 {
			return fail(ctx, tx, event.RunID, "В метаданных версии нет корректного числа операций.")
		}
		signals, timings, err := analyze(ctx, graph, event, params, expected)
		if err != nil {
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			var mismatch projectionMismatch
			if errors.As(err, &mismatch) {
				return fail(ctx, tx, event.RunID, mismatch.Error())
			}
			return fail(ctx, tx, event.RunID, graphFailure)
		}
		for _, signal := range signals {
			_, err := tx.Exec(ctx, `
INSERT INTO alerts(id, run_id, rule, ids, explanation, shared_by) VALUES($1,$2,$3,$4,$5,NULLIF($6,''))
ON CONFLICT(id) DO NOTHING`, signal.Key(event.RunID), event.RunID, signal.Rule, signal.IDs, signal.Explanation, signal.SharedBy)
			if err != nil {
				return "", err
			}
		}
		_, err = tx.Exec(ctx, `
UPDATE runs SET status='done', finished_at=clock_timestamp(), timings=$2, error=NULL WHERE id=$1`,
			event.RunID, timings)
		return "", err
	})
}

func jobStep(ctx context.Context, db *pgxpool.Pool, event Event, work func(pgx.Tx, job) (string, error)) (string, error) {
	var reason string
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		if err := lockBackup(ctx, tx); err != nil {
			return err
		}
		var run job
		err := tx.QueryRow(ctx, "SELECT coalesce(quality->>'valid','') FROM versions WHERE id=$1 FOR SHARE", event.DatasetVersion).Scan(&run.validCount)
		if errors.Is(err, pgx.ErrNoRows) {
			reason = unknownEvent
			return nil
		}
		if err != nil {
			return err
		}
		var previousError *string
		err = tx.QueryRow(ctx, `
SELECT r.status,r.params,r.error
FROM runs r JOIN outbox o ON o.run_id=r.id
WHERE r.id=$1 AND r.version_id=$2 AND o.id=$3 AND r.rule_version=$4
FOR UPDATE OF r`, event.RunID, event.DatasetVersion, event.EventID, event.RuleVersion).Scan(&run.status, &run.params, &previousError)
		if errors.Is(err, pgx.ErrNoRows) {
			reason = unknownEvent
			return nil
		}
		if err != nil {
			return err
		}
		switch run.status {
		case "done":
			return nil
		case "failed":
			reason = graphFailure
			if previousError != nil && *previousError != "" {
				reason = *previousError
			}
			return nil
		}
		reason, err = work(tx, run)
		return err
	})
	if err != nil {
		return "", fmt.Errorf("persist analysis run %s: %w", event.RunID, err)
	}
	return reason, nil
}

func fail(ctx context.Context, tx pgx.Tx, runID, reason string) (string, error) {
	_, err := tx.Exec(ctx, "UPDATE runs SET status='failed', finished_at=clock_timestamp(), error=$2 WHERE id=$1", runID, reason)
	return reason, err
}

func analyze(ctx context.Context, graph neo4j.Driver, event Event, params analysis.Params, expected int64) ([]analysis.Signal, map[string]int64, error) {
	var err error
	for attempt := 1; attempt <= 3 && ctx.Err() == nil; attempt++ {
		attemptCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
		var signals []analysis.Signal
		var timings map[string]int64
		err = verifyProjection(attemptCtx, graph, event.DatasetVersion, expected)
		var mismatch projectionMismatch
		if errors.As(err, &mismatch) {
			cancel()
			return nil, nil, err
		}
		if err == nil {
			signals, timings, err = analysis.Detect(attemptCtx, graph, event.DatasetVersion, params)
		}
		if err == nil {
			err = analysis.SaveAlerts(attemptCtx, graph, event.DatasetVersion, event.RunID, signals)
		}
		cancel()
		if err == nil {
			return signals, timings, nil
		}
		if attempt < 3 {
			wait(ctx, time.Duration(attempt)*250*time.Millisecond)
		}
	}
	if ctx.Err() != nil {
		err = ctx.Err()
	}
	return nil, nil, err
}
