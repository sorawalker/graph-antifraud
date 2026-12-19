package queue

import (
	"context"
	"fmt"
	"log"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/twmb/franz-go/pkg/kgo"
)

const (
	invalidEvent  = "Некорректное сообщение о задании анализа."
	unknownEvent  = "Сообщение не соответствует сохранённому заданию."
	invalidParams = "Некорректные параметры или версия правил анализа."
	graphFailure  = "Не удалось выполнить анализ или сохранить результат в графе."
)

type deadLetter struct {
	Event     *Event `json:"event,omitempty"`
	Partition int32  `json:"partition"`
	Offset    int64  `json:"offset"`
	Error     string `json:"error"`
}

func consumer(brokers, group string) (*kgo.Client, error) {
	return kafkaClient(brokers,
		kgo.ConsumerGroup(group), kgo.ConsumeTopics(requestedTopic),
		kgo.ConsumeResetOffset(kgo.NewOffset().AtStart()), kgo.DisableAutoCommit(),
		kgo.BlockRebalanceOnPoll(), kgo.RebalanceTimeout(2*time.Minute),
	)
}

// Run consumes analysis requests until cancellation, reconnecting from the last committed offset on failure.
func Run(ctx context.Context, db *pgxpool.Pool, graph neo4j.Driver, brokers string) error {
	for ctx.Err() == nil {
		client, err := consumer(brokers, workerGroup)
		if err != nil {
			return err
		}
		err = consume(ctx, client, db, graph)
		client.CloseAllowingRebalance()
		if err != nil && ctx.Err() == nil {
			log.Printf("Обработка задания анализа будет повторена: %v", err)
			wait(ctx, time.Second)
		}
	}
	return nil
}

func consume(ctx context.Context, client *kgo.Client, db *pgxpool.Pool, graph neo4j.Driver) error {
	for ctx.Err() == nil {
		fetches := client.PollRecords(ctx, 1)
		records := fetches.Records()
		if len(records) == 0 {
			client.AllowRebalance()
			if err := fetches.Err(); err != nil {
				return err
			}
			continue
		}
		record := records[0]
		err := handleRecord(ctx, client, db, graph, record)
		if err == nil {
			commitCtx, cancel := context.WithTimeout(ctx, deliveryTimeout)
			err = client.CommitRecords(commitCtx, record)
			cancel()
		}
		client.AllowRebalance()
		if err != nil {
			return err
		}
	}
	return nil
}

func handleRecord(ctx context.Context, client *kgo.Client, db *pgxpool.Pool, graph neo4j.Driver, record *kgo.Record) error {
	event, err := decodeEvent(record.Value)
	reason := invalidEvent
	key := fmt.Sprintf("%d:%d", record.Partition, record.Offset)
	letter := deadLetter{Partition: record.Partition, Offset: record.Offset}
	if err == nil {
		reason, err = process(ctx, db, graph, event)
		if err != nil {
			return err
		}
		if reason == "" {
			return nil
		}
		if reason != unknownEvent {
			key = event.EventID
			letter.Event = &event
		}
	}
	letter.Error = reason
	if err := send(ctx, client, deadLetterTopic, key, letter); err != nil {
		return fmt.Errorf("send analysis dead letter: %w", err)
	}
	return nil
}
