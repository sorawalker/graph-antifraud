package analysis

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
)

const sharedTransfers = `
MATCH (tx:Transaction {dataset_version: $version})-[:TO]->(recipient:Account {dataset_version: $version})
MATCH (tx)-[link:USED_DEVICE|FROM_IP]->(artifact {dataset_version: $version})
WITH recipient, link, artifact, tx
RETURN CASE type(link) WHEN 'FROM_IP' THEN recipient.id ELSE '' END AS recipient,
       type(link) AS kind, artifact.id AS artifact,
       tx.id AS id, tx.from_client AS client, tx.occurred_at AS at
ORDER BY recipient, kind, artifact, at, id
`

type sharedGroup struct {
	recipient string
	kind      string
	artifact  string
}

type sharedTransfer struct {
	id     string
	client string
	at     time.Time
}

func findShared(ctx context.Context, driver neo4j.Driver, version string, window time.Duration, minClients int) ([]Signal, error) {
	result, err := neo4j.ExecuteQuery(ctx, driver, sharedTransfers, map[string]any{"version": version},
		neo4j.EagerResultTransformer, neo4j.ExecuteQueryWithReadersRouting())
	if err != nil {
		return nil, fmt.Errorf("find shared devices or IP addresses: %w", err)
	}
	var signals []Signal
	seen := make(map[string]bool)
	var group sharedGroup
	var groupTransfers []sharedTransfer
	for _, record := range result.Records {
		values := record.AsMap()
		recipient, hasRecipient := values["recipient"].(string)
		kind, hasKind := values["kind"].(string)
		artifact, hasArtifact := values["artifact"].(string)
		id, hasID := values["id"].(string)
		client, hasClient := values["client"].(string)
		at, hasTime := values["at"].(time.Time)
		if !hasRecipient || !hasKind || !hasArtifact || !hasID || !hasClient || !hasTime {
			return nil, errors.New("invalid data for shared device or IP rule")
		}
		next := sharedGroup{recipient: recipient, kind: kind, artifact: artifact}
		if group != next {
			signals = appendShared(signals, seen, group, groupTransfers, window, minClients)
			group = next
			groupTransfers = groupTransfers[:0]
		}
		groupTransfers = append(groupTransfers, sharedTransfer{id: id, client: client, at: at})
	}
	return appendShared(signals, seen, group, groupTransfers, window, minClients), nil
}

func appendShared(signals []Signal, seen map[string]bool, group sharedGroup, transfers []sharedTransfer, window time.Duration, minClients int) []Signal {
	sharedBy := "device"
	resource := "общее устройство"
	destination := ""
	if group.kind == "FROM_IP" {
		sharedBy = "ip"
		resource = "общий IP-адрес"
		destination = " на счёт " + group.recipient
	}
	clients := make(map[string]int)
	right := 0
	for left, first := range transfers {
		previousRight := right
		for right < len(transfers) && transfers[right].at.Sub(first.at) <= window {
			clients[transfers[right].client]++
			right++
		}
		if right > previousRight && len(clients) >= minClients {
			ids := make([]string, right-left)
			for i, transfer := range transfers[left:right] {
				ids[i] = transfer.id
			}
			signal := Signal{Rule: "shared", IDs: ids, SharedBy: sharedBy}
			key := signal.Key("")
			if !seen[key] {
				seen[key] = true
				signal.Explanation = fmt.Sprintf("%d разных клиентов использовали %s для переводов%s за %d мин.",
					len(clients), resource, destination, int(window.Minutes()))
				signals = append(signals, signal)
			}
		}
		clients[first.client]--
		if clients[first.client] == 0 {
			delete(clients, first.client)
		}
	}
	return signals
}
