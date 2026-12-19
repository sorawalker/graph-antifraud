package analysis

import (
	"context"
	"errors"
	"fmt"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
)

// Init installs the indexes and uniqueness constraints used by the projection.
func Init(ctx context.Context, driver neo4j.Driver) error {
	for _, label := range []string{"Account", "Client", "Transaction", "Device", "IPAddress", "Alert"} {
		query := fmt.Sprintf("CREATE CONSTRAINT projection_%s IF NOT EXISTS FOR (n:%s) REQUIRE (n.dataset_version, n.id) IS UNIQUE", label, label)
		if _, err := neo4j.ExecuteQuery(ctx, driver, query, nil, neo4j.EagerResultTransformer); err != nil {
			return fmt.Errorf("initialize graph constraint for %s: %w", label, err)
		}
	}
	_, err := neo4j.ExecuteQuery(ctx, driver,
		"CREATE INDEX projection_version IF NOT EXISTS FOR (n:Projected) ON (n.dataset_version)",
		nil, neo4j.EagerResultTransformer)
	if err != nil {
		return fmt.Errorf("initialize graph version index: %w", err)
	}
	return nil
}

// UpgradeAlerts fills the missing technical attribute on v1 projections.
func UpgradeAlerts(ctx context.Context, driver neo4j.Driver) error {
	_, err := neo4j.ExecuteQuery(ctx, driver, `
 MATCH (a:Projected:Alert {rule:'shared'})
 WHERE coalesce(a.shared_by,'') = ''
 SET a.shared_by = CASE WHEN a.explanation CONTAINS 'общий IP-адрес' THEN 'ip' ELSE 'device' END
 `, nil, neo4j.EagerResultTransformer)
	return err
}

const projectTransfers = `
UNWIND $rows AS row
MERGE (tx:Transaction {dataset_version: $version, id: row.id})
ON CREATE SET tx += row
WITH tx, row
WHERE all(key IN keys(row) WHERE tx[key] = row[key])
SET tx:Projected
MERGE (source:Account {dataset_version: $version, id: row.from_account})
MERGE (target:Account {dataset_version: $version, id: row.to_account})
MERGE (sender:Client {dataset_version: $version, id: row.from_client})
MERGE (recipient:Client {dataset_version: $version, id: row.to_client})
SET source:Projected, target:Projected, sender:Projected, recipient:Projected
MERGE (sender)-[:OWNS]->(source)
MERGE (recipient)-[:OWNS]->(target)
MERGE (source)-[:SENT]->(tx)
MERGE (tx)-[:TO]->(target)
FOREACH (deviceID IN CASE WHEN row.device = '' THEN [] ELSE [row.device] END |
    MERGE (device:Device {dataset_version: $version, id: deviceID})
    SET device:Projected
    MERGE (tx)-[:USED_DEVICE]->(device))
FOREACH (address IN CASE WHEN row.ip = '' THEN [] ELSE [row.ip] END |
    MERGE (ip:IPAddress {dataset_version: $version, id: address})
    SET ip:Projected
    MERGE (tx)-[:FROM_IP]->(ip))
RETURN count(*) AS written
`

// Project atomically adds transfers to a version. Replaying a transfer requires identical data.
func Project(ctx context.Context, driver neo4j.Driver, version string, rows []dataset.Transfer) error {
	if version == "" {
		return errors.New("dataset version is required")
	}
	values := make([]map[string]any, 0, len(rows))
	for _, row := range rows {
		if row.ID == "" || row.From == "" || row.To == "" || row.FromClient == "" || row.ToClient == "" ||
			row.AmountMinor <= 0 || row.Currency == "" || row.OccurredAt.IsZero() {
			return fmt.Errorf("invalid transfer %q in graph projection", row.ID)
		}
		values = append(values, map[string]any{
			"id": row.ID, "from_account": row.From, "to_account": row.To,
			"from_client": row.FromClient, "to_client": row.ToClient, "amount_minor": row.AmountMinor,
			"currency": row.Currency, "occurred_at": row.OccurredAt.UTC(), "device": row.Device, "ip": row.IP,
		})
	}
	if err := writeCounted(ctx, driver, version, projectTransfers, values); err != nil {
		return fmt.Errorf("project dataset version %q: %w", version, err)
	}
	return nil
}

func writeCounted(ctx context.Context, driver neo4j.Driver, version, query string, rows []map[string]any) (err error) {
	if len(rows) == 0 {
		return nil
	}
	session := driver.NewSession(ctx, neo4j.SessionConfig{})
	defer func() {
		err = errors.Join(err, session.Close(ctx))
	}()
	_, err = session.ExecuteWrite(ctx, func(tx neo4j.ManagedTransaction) (any, error) {
		result, err := tx.Run(ctx, query, map[string]any{"version": version, "rows": rows})
		if err != nil {
			return nil, err
		}
		record, err := result.Single(ctx)
		if err != nil {
			return nil, err
		}
		written, _, err := neo4j.GetRecordValue[int64](record, "written")
		if err != nil {
			return nil, err
		}
		if written != int64(len(rows)) {
			return nil, fmt.Errorf("graph write matched %d of %d rows", written, len(rows))
		}
		return nil, nil
	})
	return err
}

// DeleteVersion removes the projection and alerts of one version.
func DeleteVersion(ctx context.Context, driver neo4j.Driver, version string) error {
	if version == "" {
		return errors.New("dataset version is required")
	}
	_, err := neo4j.ExecuteQuery(ctx, driver,
		"MATCH (n:Projected {dataset_version: $version}) DETACH DELETE n",
		map[string]any{"version": version}, neo4j.EagerResultTransformer)
	if err != nil {
		return fmt.Errorf("delete graph version %q: %w", version, err)
	}
	return nil
}

// Counts returns the nodes and directed relationships of one projected version.
func Counts(ctx context.Context, driver neo4j.Driver, version string) (nodes, edges int64, err error) {
	if version == "" {
		return 0, 0, errors.New("dataset version is required")
	}
	const query = `
MATCH (n:Projected {dataset_version: $version})
RETURN count(n) AS nodes,
       coalesce(sum(COUNT { (n)-->(:Projected {dataset_version: $version}) }), 0) AS edges
`
	result, err := neo4j.ExecuteQuery(ctx, driver, query, map[string]any{"version": version},
		neo4j.EagerResultTransformer, neo4j.ExecuteQueryWithReadersRouting())
	if err != nil {
		return 0, 0, fmt.Errorf("count graph version %q: %w", version, err)
	}
	nodes, _, err = neo4j.GetRecordValue[int64](result.Records[0], "nodes")
	if err != nil {
		return 0, 0, err
	}
	edges, _, err = neo4j.GetRecordValue[int64](result.Records[0], "edges")
	return nodes, edges, err
}
