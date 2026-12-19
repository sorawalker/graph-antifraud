package analysis

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
)

// Normalize to UTC so equal instants with different offsets compare as equal.
const findCycles = `
MATCH (start:Account {dataset_version: $datasetVersion})
      -[:SENT]->(first:Transaction {dataset_version: $datasetVersion})
      -[:TO]->(middle:Account {dataset_version: $datasetVersion})
WHERE start <> middle
WITH start, first, middle, datetime({datetime: first.occurred_at, timezone: '+00:00'}) AS first_at
WITH start, first, middle, first_at, first_at + $window AS deadline
MATCH (middle)
      ((source:Account {dataset_version: $datasetVersion})
       -[:SENT]->(transfer:Transaction {dataset_version: $datasetVersion})
       -[:TO]->(:Account)
       WHERE transfer.currency = first.currency
         AND datetime({datetime: transfer.occurred_at, timezone: '+00:00'}) > first_at
         AND datetime({datetime: transfer.occurred_at, timezone: '+00:00'}) <= deadline){2,4}
      (start)
WITH [first] + transfer AS transfers, [start.id] + [account IN source | account.id] AS accounts,
     [tx IN transfer | datetime({datetime: tx.occurred_at, timezone: '+00:00'})] AS times
WHERE all(account IN accounts WHERE single(other IN accounts WHERE other = account))
  AND all(i IN range(1, size(times) - 1) WHERE times[i - 1] < times[i])
RETURN DISTINCT [tx IN transfers | tx.id] AS transfer_ids
ORDER BY transfer_ids
`

// FindCycles returns the transaction IDs of each cycle in chronological order.
func FindCycles(ctx context.Context, driver neo4j.Driver, datasetVersion string, window time.Duration) ([][]string, error) {
	if datasetVersion == "" {
		return nil, errors.New("dataset version is required")
	}
	if window <= 0 {
		return nil, errors.New("window must be positive")
	}
	return findPaths(ctx, driver, findCycles, datasetVersion, window, 0)
}

func findPaths(ctx context.Context, driver neo4j.Driver, query, datasetVersion string, window time.Duration, tolerance int) ([][]string, error) {
	result, err := neo4j.ExecuteQuery(ctx, driver, query, map[string]any{
		"datasetVersion": datasetVersion,
		"window":         neo4j.DurationOf(0, 0, int64(window/time.Second), int(window%time.Second)),
		"tolerance":      tolerance,
	}, neo4j.EagerResultTransformer, neo4j.ExecuteQueryWithReadersRouting())
	if err != nil {
		return nil, fmt.Errorf("find paths in dataset version %q: %w", datasetVersion, err)
	}

	cycles := make([][]string, 0, len(result.Records))
	for _, record := range result.Records {
		values, isNull, err := neo4j.GetRecordValue[[]any](record, "transfer_ids")
		if err != nil {
			return nil, fmt.Errorf("read cycle transaction IDs: %w", err)
		}
		if isNull {
			return nil, errors.New("cycle transaction IDs are null")
		}
		ids := make([]string, len(values))
		for i, value := range values {
			id, ok := value.(string)
			if !ok {
				return nil, fmt.Errorf("cycle transaction ID at position %d: expected string, got %T", i+1, value)
			}
			ids[i] = id
		}
		cycles = append(cycles, ids)
	}
	return cycles, nil
}
