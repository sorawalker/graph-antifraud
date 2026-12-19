package main

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/sorawalker/graph-antifraud/backend/internal/ecology"

	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
)

func TestEvaluateMatchesRuleAndExactSortedIDs(t *testing.T) {
	truth := []dataset.Case{
		{Rule: "cycle", IDs: []string{"1", "2", "3"}},
		{Rule: "shared", IDs: []string{"3", "2", "1"}},
		{Rule: "transit", IDs: []string{"5", "6", "7"}},
	}
	signals := []analysis.Signal{
		{Rule: "cycle", IDs: []string{"3", "2", "1"}},
		{Rule: "cycle", IDs: []string{"2", "3", "1"}},
		{Rule: "cycle", IDs: []string{"1", "2", "3", "3"}},
		{Rule: "shared", IDs: []string{"1", "2"}},
		{Rule: "cycle", IDs: []string{"5", "6", "7"}},
		{Rule: "unregistered", IDs: []string{"1", "2"}},
	}
	got := evaluate(truth, signals)
	assertCounts(t, got["cycle"], 1, 3, 0)
	assertCounts(t, got["shared"], 0, 1, 1)
	assertCounts(t, got["transit"], 0, 0, 1)
	assertCounts(t, got["unregistered"], 0, 1, 0)
	assertCounts(t, got["all"], 1, 5, 2)
	if *got["cycle"].Precision != .25 || *got["cycle"].Recall != 1 || *got["cycle"].F1 != .4 {
		t.Fatalf("unexpected cycle metrics: %+v", got["cycle"])
	}
	if got["transit"].Precision != nil || *got["transit"].Recall != 0 || *got["transit"].F1 != 0 {
		t.Fatalf("unexpected transit metrics: %+v", got["transit"])
	}
	if *got["unregistered"].Precision != 0 || got["unregistered"].Recall != nil || *got["unregistered"].F1 != 0 {
		t.Fatalf("unexpected metrics with no truth: %+v", got["unregistered"])
	}
	if signals[0].IDs[0] != "3" || truth[1].IDs[0] != "3" {
		t.Fatal("evaluation modified its inputs")
	}
}

func TestEvaluateEmptyExperiment(t *testing.T) {
	m := evaluate(nil, nil)["all"]
	if m.Precision != nil || m.Recall != nil || m.F1 != nil {
		t.Fatalf("undefined metrics must remain null: %+v", m)
	}
	out, err := json.Marshal(m)
	if err != nil || string(out) != `{"tp":0,"fp":0,"fn":0,"precision":null,"recall":null,"f1":null}` {
		t.Fatalf("empty JSON = %s, %v", out, err)
	}
}

func TestMedian(t *testing.T) {
	for _, test := range []struct {
		values []int64
		want   float64
	}{{[]int64{12, 6, 8}, 8}, {[]int64{20, 3, 4, 5}, 4.5}, {[]int64{5}, 5}} {
		if got := median(test.values); got != test.want {
			t.Errorf("median(%v) = %.2f, want %.2f", test.values, got, test.want)
		}
	}
}

func assertCounts(t *testing.T, got metrics, tp, fp, fn int) {
	t.Helper()
	if got.TP != tp || got.FP != fp || got.FN != fn {
		t.Fatalf("got %+v, want tp=%d fp=%d fn=%d", got, tp, fp, fn)
	}
}

func TestReportRetainsMeasurementsInOrder(t *testing.T) {
	input := experimentInput{samples: map[string][]int64{"parse": {82, 32, 55}}}
	got, err := input.report(nil, ecology.Settings{})
	if err != nil {
		t.Fatal(err)
	}
	if got.TimingUS["parse"] != 55 || input.samples["parse"][0] != 82 {
		t.Error("observations reordered while calculating median")
	}
	data, err := json.Marshal(got)
	if err != nil || !strings.Contains(string(data), `"samples_us":{"parse":[82,32,55]}`) {
		t.Fatalf("missing observations: %s (%v)", data, err)
	}
}
