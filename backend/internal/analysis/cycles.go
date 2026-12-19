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
      ((source:Account {dataset_version: $datasetVersion})
       -[:SENT]->(transfer:Transaction {dataset_version: $datasetVersion})
       -[:TO]->(:Account)){3,5}
      (start)
WHERE all(account IN source WHERE single(other IN source WHERE other.id = account.id))
  AND all(tx IN transfer WHERE tx.currency = head(transfer).currency)
WITH transfer, [tx IN transfer | datetime({datetime: tx.occurred_at, timezone: '+00:00'})] AS times
WHERE all(i IN range(1, size(times) - 1) WHERE times[i - 1] < times[i])
  AND last(times) <= head(times) + $window
RETURN DISTINCT [tx IN transfer | tx.id] AS transfer_ids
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
	result, err := neo4j.ExecuteQuery(ctx, driver, findCycles, map[string]any{
		"datasetVersion": datasetVersion,
		"window":         neo4j.DurationOf(0, 0, int64(window/time.Second), int(window%time.Second)),
	}, neo4j.EagerResultTransformer, neo4j.ExecuteQueryWithReadersRouting())
	if err != nil {
		return nil, fmt.Errorf("find cycles in dataset version %q: %w", datasetVersion, err)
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
