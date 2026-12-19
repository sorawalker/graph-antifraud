package main

import (
	"strings"
	"testing"
)

func TestUnknownCommandsDoNotOpenDatabase(t *testing.T) {
	for _, args := range [][]string{nil, {"down"}, {"force", "1"}, {"up", "2"}} {
		err := run(t.Context(), args)
		if err == nil || !strings.HasPrefix(err.Error(), "usage:") {
			t.Fatalf("%v: %v", args, err)
		}
	}
}
