//go:build integration

package analysis

import (
	"context"
	"os"
	"reflect"
	"testing"
	"time"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
)

func TestProjectAndDetect(t *testing.T) {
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
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	if err := Init(ctx, driver); err != nil {
		t.Fatal(err)
	}
	version := "projection-" + time.Now().UTC().Format(time.RFC3339Nano)
	other := version + "-other"
	t.Cleanup(func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		for _, v := range []string{version, other} {
			if err := DeleteVersion(cleanup, driver, v); err != nil {
				t.Error(err)
			}
		}
	})

	start := time.Date(2026, 12, 19, 10, 0, 0, 0, time.UTC)
	row := func(id, from, to string, minute int, amount int64) dataset.Transfer {
		return dataset.Transfer{
			ID: id, From: from, To: to, FromClient: "client-" + from, ToClient: "client-" + to,
			AmountMinor: amount, Currency: "RUB", OccurredAt: start.Add(time.Duration(minute) * time.Minute),
		}
	}
	rows := []dataset.Transfer{
		row("c1", "A", "B", 0, 100), row("c2", "B", "C", 1, 100), row("c3", "C", "A", 2, 100),
		row("t1", "D", "E", 0, 100), row("t2", "E", "F", 1, 105),
		row("t3", "F", "G", 2, 100), row("t4", "G", "H", 3, 95), row("t5", "H", "I", 4, 99),
		// The possible extension exceeds tolerance.
		row("t6", "I", "J", 5, 120),
		row("s1", "K", "M", 0, 100), row("s2", "L", "M", 1, 100), row("s3", "N", "M", 2, 100),
		row("s4", "K", "M", 100, 100), row("s5", "L", "M", 101, 100), row("s6", "N", "M", 102, 100),
		// Same IP with a different recipient.
		row("noise", "N", "A", 2, 100),
		row("d1", "K", "A", 200, 100), row("d2", "L", "B", 201, 100), row("d3", "N", "C", 202, 100),
	}
	for i := 9; i < 16; i++ {
		rows[i].IP = "192.0.2.1"
	}
	for i := 9; i < 12; i++ {
		rows[i].Device = "shared-device"
	}
	for i := 16; i < len(rows); i++ {
		rows[i].Device = "device-multiple-recipients"
	}
	for range 2 {
		if err := Project(ctx, driver, version, rows); err != nil {
			t.Fatal(err)
		}
	}
	if err := Project(ctx, driver, other, rows[:1]); err != nil {
		t.Fatal(err)
	}
	if nodes, edges, err := Counts(ctx, driver, version); err != nil || nodes != 50 || edges != 65 {
		t.Fatalf("counts after projecting twice = (%d, %d, %v), want (50, 65, nil)", nodes, edges, err)
	}
	conflict := row("c1", "A", "Z", 5, 100)
	if err := Project(ctx, driver, version, []dataset.Transfer{row("extra", "X", "Y", 7, 100), conflict}); err == nil {
		t.Fatal("conflicting projection succeeded")
	}
	if nodes, edges, err := Counts(ctx, driver, version); err != nil || nodes != 50 || edges != 65 {
		t.Fatalf("counts after failed projection = (%d, %d, %v)", nodes, edges, err)
	}

	got, timings, err := Detect(ctx, driver, version, DefaultParams())
	if err != nil {
		t.Fatal(err)
	}
	want := map[string][][]string{
		"cycle": {{"c1", "c2", "c3"}}, "transit": {{"t1", "t2", "t3", "t4", "t5"}},
		"shared": {{"d1", "d2", "d3"}, {"s1", "s2", "s3"}, {"s4", "s5", "s6"}},
	}
	byRule := make(map[string][][]string)
	for _, signal := range got {
		if signal.Explanation == "" {
			t.Errorf("missing explanation for %v", signal.IDs)
		}
		byRule[signal.Rule] = append(byRule[signal.Rule], signal.IDs)
		t.Logf("%s %v: %s", signal.Rule, signal.IDs, signal.Explanation)
	}
	if !reflect.DeepEqual(byRule, want) || len(timings) != len(want) {
		t.Fatalf("signals = %v, timings = %v, want %v", byRule, timings, want)
	}
	for rule := range want {
		if elapsed, found := timings[rule]; !found || elapsed < 0 {
			t.Errorf("invalid timing for %s in %v", rule, timings)
		}
	}
	for range 2 {
		if err := SaveAlerts(ctx, driver, version, "run-1", got); err != nil {
			t.Fatal(err)
		}
	}
	if nodes, edges, err := Counts(ctx, driver, version); err != nil || nodes != 55 || edges != 82 {
		t.Fatalf("counts after saving alerts twice = (%d, %d, %v), want (55, 82, nil)", nodes, edges, err)
	}
	if err := SaveAlerts(ctx, driver, version, "run-2", []Signal{got[0], {Rule: "cycle", IDs: []string{"missing"}}}); err == nil {
		t.Fatal("saved alert with missing evidence")
	}
	if nodes, edges, err := Counts(ctx, driver, version); err != nil || nodes != 55 || edges != 82 {
		t.Fatalf("counts after failed save = (%d, %d, %v)", nodes, edges, err)
	}
	if err := DeleteVersion(ctx, driver, version); err != nil {
		t.Fatal(err)
	}
	if nodes, edges, err := Counts(ctx, driver, version); err != nil || nodes != 0 || edges != 0 {
		t.Fatalf("deleted version counts = (%d, %d, %v)", nodes, edges, err)
	}
	if nodes, edges, err := Counts(ctx, driver, other); err != nil || nodes != 5 || edges != 4 {
		t.Fatalf("other version counts = (%d, %d, %v)", nodes, edges, err)
	}
	if signals, _, err := Detect(ctx, driver, version, DefaultParams()); err != nil || len(signals) != 0 {
		t.Fatalf("empty version signals = (%v, %v)", signals, err)
	}
}

func TestGraphUpgradeKeepsStoredResource(t *testing.T) {
	ctx := t.Context()
	driver, err := neo4j.NewDriver(os.Getenv("NEO4J_TEST_URI"), neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = driver.Close(context.Background()) }()
	version := "migration-" + time.Now().UTC().Format(time.RFC3339Nano)
	defer func() { _ = DeleteVersion(context.Background(), driver, version) }()
	params := map[string]any{"version": version}
	if _, err := neo4j.ExecuteQuery(ctx, driver, `
 CREATE (:Projected:Alert {dataset_version:$version, id:'old', rule:'shared',explanation:'3 разных клиентов использовали общий IP-адрес для переводов на счёт X за 60 мин.'}),
 (:Projected:Alert {dataset_version:$version, id:'current', rule:'shared',shared_by:'ip',explanation:'other language'})`, params, neo4j.EagerResultTransformer); err != nil {
		t.Fatal(err)
	}
	if err := UpgradeAlerts(ctx, driver); err != nil {
		t.Fatal(err)
	}
	result, err := neo4j.ExecuteQuery(ctx, driver, "MATCH (a:Alert {dataset_version:$version, shared_by:'ip'}) RETURN a.id", params, neo4j.EagerResultTransformer)
	if err != nil || len(result.Records) != 2 {
		t.Fatalf("expected old and current resource in graph: %+v, %v", result, err)
	}
}
