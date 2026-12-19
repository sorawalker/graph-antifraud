package queue

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestDecodeEvent(t *testing.T) {
	const id = "550e8400-e29b-41d4-a716-446655440000"
	event := Event{EventID: id, RunID: id, DatasetVersion: id, RuleVersion: "v1"}
	body, err := json.Marshal(event)
	if err != nil {
		t.Fatal(err)
	}
	got, err := decodeEvent(body)
	if err != nil || got != event {
		t.Fatalf("decodeEvent = (%+v, %v), want %+v", got, err, event)
	}
	got, err = decodeEvent([]byte(strings.ReplaceAll(string(body), id, strings.ToUpper(id))))
	if err != nil || got != event {
		t.Fatalf("decodeEvent failed to canonicalize IDs: (%+v, %v)", got, err)
	}
	for _, invalid := range []string{
		`{}`,
		`null`,
		`{"event_id":"not a UUID"}`,
		string(body) + `{}`,
		string(body[:len(body)-1]) + `,"unrecognized":true}`,
	} {
		if _, err := decodeEvent([]byte(invalid)); err == nil {
			t.Errorf("decodeEvent accepted %q", invalid)
		}
	}
}
