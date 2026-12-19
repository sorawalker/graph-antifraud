//go:build integration

package analysis

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"os"
	"reflect"
	"strconv"
	"testing"
	"time"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
)

func TestFindCycles(t *testing.T) {
	uri := os.Getenv("NEO4J_TEST_URI")
	if uri == "" {
		t.Fatal("set NEO4J_TEST_URI to run against a dedicated test database")
	}
	driver, err := neo4j.NewDriver(uri, neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := driver.Close(context.Background()); err != nil {
			t.Error(err)
		}
	})

	const start = "2026-12-19T10:00:00Z"
	const next = "2026-12-19T10:01:00Z"
	const boundary = "2026-12-19T10:02:00Z"
	const over = "2026-12-19T10:02:00.000000001Z"
	const fullCycle = "ABCA"

	tests := []struct {
		name                 string
		path                 string
		times                []string
		otherCurrency        bool
		otherTransferVersion bool
		otherAccountVersion  bool
		want                 [][]string
	}{
		{name: "three accounts at the exact window boundary", path: fullCycle, times: []string{start, next, boundary}, want: [][]string{{"t3", "t2", "t1"}}},
		{name: "four accounts", path: "ABCDA", want: [][]string{{"t4", "t3", "t2", "t1"}}},
		{name: "five accounts", path: "ABCDEA", want: [][]string{{"t5", "t4", "t3", "t2", "t1"}}},
		{name: "two accounts", path: "ABA"},
		{name: "six accounts", path: "ABCDEFA"},
		{name: "empty dataset"},
		{name: "open path", path: "ABCD"},
		{name: "repeated account", path: "ABACA"},
		{name: "nonchronological path", path: fullCycle, times: []string{start, boundary, next}},
		{name: "equal instants in different time zones", path: fullCycle, times: []string{start, "2026-12-19T13:00:00+03:00", boundary}},
		{name: "window exceeded by one nanosecond", path: fullCycle, times: []string{start, next, over}},
		{name: "different currency", path: fullCycle, otherCurrency: true},
		{name: "transfer from another version", path: fullCycle, otherTransferVersion: true},
		{name: "account from another version", path: fullCycle, otherAccountVersion: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			fixture := newCycleFixture(t, driver)
			ctx, cancel := context.WithTimeout(t.Context(), 15*time.Second)
			defer cancel()
			for i := 0; i < len(tt.path)-1; i++ {
				at := time.Date(2026, 12, 19, 10, 0, i, 0, time.UTC).Format(time.RFC3339Nano)
				if len(tt.times) != 0 {
					at = tt.times[i]
				}
				sourceVersion, targetVersion, transferVersion := fixture, fixture, fixture
				currency := "RUB"
				if i == 1 && tt.otherCurrency {
					currency = "USD"
				}
				if i == 1 && tt.otherTransferVersion {
					transferVersion += "-other"
				}
				if tt.otherAccountVersion {
					if i == 1 {
						targetVersion += "-other"
					}
					if i == 2 {
						sourceVersion += "-other"
					}
				}
				_, err := neo4j.ExecuteQuery(ctx, driver, seedTransfer, map[string]any{
					"fixture": fixture, "source": tt.path[i : i+1], "target": tt.path[i+1 : i+2],
					"sourceVersion": sourceVersion, "targetVersion": targetVersion, "transferVersion": transferVersion,
					"id": "t" + strconv.Itoa(len(tt.path)-1-i), "at": at, "currency": currency,
				}, neo4j.EagerResultTransformer)
				if err != nil {
					t.Fatal(err)
				}
			}
			got, err := FindCycles(ctx, driver, fixture, 2*time.Minute)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("path %s, expected %v, found %v", tt.path, tt.want, got)
			if len(got) != len(tt.want) || (len(got) > 0 && !reflect.DeepEqual(got, tt.want)) {
				t.Errorf("FindCycles = %v, want %v", got, tt.want)
			}
		})
	}
}

func TestFindCyclesGraphUnavailable(t *testing.T) {
	driver, err := neo4j.NewDriver("bolt://127.0.0.1:0", neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := driver.Close(context.Background()); err != nil {
			t.Error(err)
		}
	})
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	if got, err := FindCycles(ctx, driver, "unavailable", time.Minute); err == nil || got != nil {
		t.Fatalf("FindCycles = (%v, %v), want no result and a graph error", got, err)
	} else {
		t.Logf("graph error: %v", err)
	}
}

const seedTransfer = `
MERGE (source:Account {id: $source, dataset_version: $sourceVersion, cycle_test_fixture: $fixture})
MERGE (target:Account {id: $target, dataset_version: $targetVersion, cycle_test_fixture: $fixture})
CREATE (source)-[:SENT]->(:Transaction {
    id: $id, dataset_version: $transferVersion, occurred_at: datetime($at),
    currency: $currency, cycle_test_fixture: $fixture
})-[:TO]->(target)
`

func newCycleFixture(t *testing.T, driver neo4j.Driver) string {
	t.Helper()
	var id [16]byte
	if _, err := rand.Read(id[:]); err != nil {
		t.Fatal(err)
	}
	fixture := "cycles-test-" + hex.EncodeToString(id[:])
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if _, err := neo4j.ExecuteQuery(ctx, driver,
			"MATCH (n {cycle_test_fixture: $fixture}) DETACH DELETE n",
			map[string]any{"fixture": fixture}, neo4j.EagerResultTransformer,
		); err != nil {
			t.Errorf("clean up cycle fixture %s: %v", fixture, err)
		}
	})
	return fixture
}
