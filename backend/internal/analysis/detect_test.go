package analysis

import (
	"slices"
	"testing"
)

func TestParamsValidation(t *testing.T) {
	for _, params := range []Params{DefaultParams(), {1, 0, 3}, {1440, 50, 20}} {
		if err := params.Validate(); err != nil {
			t.Errorf("valid params %+v: %v", params, err)
		}
	}
	for _, params := range []Params{
		{0, 5, 3}, {1441, 5, 3}, {60, -1, 3}, {60, 51, 3}, {60, 5, 2}, {60, 5, 21},
	} {
		if signals, timings, err := Detect(t.Context(), nil, "v1", params); err == nil || signals != nil || timings != nil {
			t.Errorf("Detect with invalid params %+v = (%v, %v, %v)", params, signals, timings, err)
		}
	}
}

func TestSignalKey(t *testing.T) {
	first := Signal{Rule: "cycle", IDs: []string{"t2", "t1"}}
	key := first.Key("run")
	if !slices.Equal(first.IDs, []string{"t2", "t1"}) {
		t.Fatal("Key changed the order of evidence")
	}
	same := Signal{Rule: "cycle", IDs: []string{"t1", "t2", "t2"}, Explanation: "explanation"}
	other := Signal{Rule: "transit", IDs: same.IDs}
	if key != same.Key("run") || key == same.Key("other-run") || key == other.Key("run") {
		t.Fatal("Key must identify the run, rule and set of transactions")
	}
}
