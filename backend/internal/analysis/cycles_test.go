package analysis

import (
	"strings"
	"testing"
	"time"
)

func TestFindCyclesRejectsInvalidInput(t *testing.T) {
	tests := []struct {
		name           string
		datasetVersion string
		window         time.Duration
		wantError      string
	}{
		{name: "empty dataset version", window: time.Minute, wantError: "dataset version is required"},
		{name: "zero window", datasetVersion: "v1", wantError: "window must be positive"},
		{name: "negative window", datasetVersion: "v1", window: -time.Second, wantError: "window must be positive"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got, err := FindCycles(t.Context(), nil, tt.datasetVersion, tt.window)
			if got != nil || err == nil || !strings.Contains(err.Error(), tt.wantError) {
				t.Fatalf("FindCycles = (%v, %v), want an error about %s", got, err, tt.wantError)
			}
		})
	}
}
