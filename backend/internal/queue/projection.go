package queue

import (
	"context"
	"fmt"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
)

type projectionMismatch struct {
	expected, transactions, linked int64
}

func (e projectionMismatch) Error() string {
	return fmt.Sprintf("Неполная проекция графа. Ожидалось операций: %d, найдено: %d, со всеми связями: %d.", e.expected, e.transactions, e.linked)
}

func verifyProjection(ctx context.Context, graph neo4j.Driver, version string, expected int64) error {
	const query = `
MATCH (tx:Transaction {dataset_version: $version})
WITH tx,
     tx:Projected
     AND COUNT { ()-[:SENT]->(tx) } = 1
     AND COUNT { (tx)-[:TO]->() } = 1
     AND EXISTS {
         (:Client:Projected {dataset_version: $version, id: tx.from_client})-[:OWNS]->
         (:Account:Projected {dataset_version: $version, id: tx.from_account})-[:SENT]->(tx)
     }
     AND EXISTS {
         (tx)-[:TO]->(:Account:Projected {dataset_version: $version, id: tx.to_account})<-[:OWNS]-
         (:Client:Projected {dataset_version: $version, id: tx.to_client})
     }
     AND COUNT { (tx)-[:USED_DEVICE]->() } = CASE WHEN tx.device = '' THEN 0 ELSE 1 END
     AND (tx.device = '' OR EXISTS {
         (tx)-[:USED_DEVICE]->(:Device:Projected {dataset_version: $version, id: tx.device})
     })
     AND COUNT { (tx)-[:FROM_IP]->() } = CASE WHEN tx.ip = '' THEN 0 ELSE 1 END
     AND (tx.ip = '' OR EXISTS {
         (tx)-[:FROM_IP]->(:IPAddress:Projected {dataset_version: $version, id: tx.ip})
     }) AS linked
RETURN count(tx) AS transactions, count(CASE WHEN linked THEN 1 END) AS linked`
	result, err := neo4j.ExecuteQuery(ctx, graph, query, map[string]any{"version": version},
		neo4j.EagerResultTransformer, neo4j.ExecuteQueryWithReadersRouting())
	if err != nil {
		return err
	}
	transactions, _, err := neo4j.GetRecordValue[int64](result.Records[0], "transactions")
	if err != nil {
		return err
	}
	linked, _, err := neo4j.GetRecordValue[int64](result.Records[0], "linked")
	if err != nil {
		return err
	}
	if transactions != expected || linked != expected {
		return projectionMismatch{expected: expected, transactions: transactions, linked: linked}
	}
	return nil
}
