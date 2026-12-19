package migrations

import (
	"fmt"
	"io/fs"
	"strings"
	"testing"
)

func TestMigrationPairs(t *testing.T) {
	paths, err := fs.Glob(files, "*.sql")
	if err != nil || len(paths) != 2*Required {
		t.Fatalf("want %d up/down pairs, got %v (%v)", Required, paths, err)
	}
	for i := 1; i <= Required; i++ {
		matches, err := fs.Glob(files, fmt.Sprintf("%06d_*.up.sql", i))
		if err != nil || len(matches) != 1 {
			t.Fatalf("expected one up file for version %d: %v", i, matches)
		}
		for _, ext := range []string{"up.sql", "down.sql"} {
			name := strings.TrimSuffix(matches[0], "up.sql") + ext
			data, err := files.ReadFile(name)
			if err != nil || strings.TrimSpace(string(data)) == "" {
				t.Errorf("%s is missing or empty: %v", name, err)
			}
		}
	}
}
