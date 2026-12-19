package analysis

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"slices"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
)

type Signal struct {
	Rule        string   `json:"rule"`
	IDs         []string `json:"ids"`
	SharedBy    string   `json:"shared_by,omitempty"`
	Explanation string   `json:"explanation"`
}

// Key is the durable identity of a rule and its evidence within one run.
func (s Signal) Key(run string) string {
	ids := slices.Clone(s.IDs)
	slices.Sort(ids)
	ids = slices.Compact(ids)
	payload, _ := json.Marshal([]any{run, s.Rule, ids})
	digest := sha256.Sum256(payload)
	return hex.EncodeToString(digest[:])
}

const saveAlerts = `
UNWIND $rows AS row
CALL (row) {
    UNWIND row.ids AS transactionID
    MATCH (tx:Transaction {dataset_version: $version, id: transactionID})
    RETURN collect(DISTINCT tx) AS evidence
}
WITH row, evidence WHERE size(evidence) = size(row.ids)
MERGE (alert:Alert {dataset_version: $version, id: row.id})
SET alert:Projected, alert.run_id = row.run_id, alert.rule = row.rule, alert.explanation = row.explanation, alert.shared_by = row.shared_by
FOREACH (tx IN evidence | MERGE (alert)-[:EVIDENCE]->(tx))
RETURN count(*) AS written
`

func SaveAlerts(ctx context.Context, driver neo4j.Driver, version, run string, signals []Signal) error {
	if version == "" || run == "" {
		return errors.New("dataset version and run ID are required")
	}
	rows := make([]map[string]any, 0, len(signals))
	for _, signal := range signals {
		if signal.Rule == "" || len(signal.IDs) == 0 || slices.Contains(signal.IDs, "") {
			return errors.New("alert rule and transaction IDs are required")
		}
		ids := slices.Clone(signal.IDs)
		slices.Sort(ids)
		rows = append(rows, map[string]any{
			"id": signal.Key(run), "run_id": run, "rule": signal.Rule,
			"ids": slices.Compact(ids), "explanation": signal.Explanation, "shared_by": signal.SharedBy,
		})
	}
	if err := writeCounted(ctx, driver, version, saveAlerts, rows); err != nil {
		return fmt.Errorf("save alerts for run %q: %w", run, err)
	}
	return nil
}
