// Package queue delivers analysis requests from the PostgreSQL outbox through Kafka.
package queue

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/twmb/franz-go/pkg/kgo"
)

const (
	requestedTopic  = "fraud.analysis.requested"
	deadLetterTopic = "fraud.analysis.dlq"
	workerGroup     = "fraud-analysis-worker"
	deliveryTimeout = 5 * time.Second
)

type Event struct {
	EventID        string `json:"event_id"`
	RunID          string `json:"run_id"`
	DatasetVersion string `json:"dataset_version"`
	RuleVersion    string `json:"rule_version"`
}

func decodeEvent(body []byte) (Event, error) {
	var event Event
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&event); err != nil {
		return Event{}, err
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return Event{}, errors.New("expected exactly one JSON event")
	}
	for _, id := range []*string{&event.EventID, &event.RunID, &event.DatasetVersion} {
		var uuid pgtype.UUID
		if err := uuid.Scan(*id); err != nil || !uuid.Valid {
			return Event{}, errors.New("invalid event identifier")
		}
		*id = uuid.String()
	}
	if event.RuleVersion == "" {
		return Event{}, errors.New("missing rule version")
	}
	return event, nil
}

func kafkaClient(brokers string, options ...kgo.Opt) (*kgo.Client, error) {
	seeds := strings.Split(brokers, ",")
	for i := range seeds {
		seeds[i] = strings.TrimSpace(seeds[i])
		if seeds[i] == "" {
			return nil, errors.New("KAFKA_BROKERS is required")
		}
	}
	return kgo.NewClient(append([]kgo.Opt{
		kgo.SeedBrokers(seeds...), kgo.AllowAutoTopicCreation(),
		kgo.RecordDeliveryTimeout(deliveryTimeout),
	}, options...)...)
}

func send(ctx context.Context, client *kgo.Client, topic, key string, value any) error {
	body, err := json.Marshal(value)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(ctx, deliveryTimeout)
	defer cancel()
	return client.ProduceSync(ctx, &kgo.Record{Topic: topic, Key: []byte(key), Value: body}).FirstErr()
}

func wait(ctx context.Context, interval time.Duration) {
	timer := time.NewTimer(interval)
	defer timer.Stop()
	select {
	case <-timer.C:
	case <-ctx.Done():
	}
}
