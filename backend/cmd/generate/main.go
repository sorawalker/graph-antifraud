// Command generate writes a reproducible dataset and its ground truth.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"os"
	"path/filepath"

	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
)

func main() {
	seed := flag.Int64("seed", 42, "начальное значение генератора")
	groups := flag.Int("groups", 12, fmt.Sprintf("число групп (1–%d)", dataset.MaxGroups))
	out := flag.String("out", ".", "каталог для результатов")
	flag.Parse()
	if err := run(*seed, *groups, *out); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(seed int64, groups int, out string) error {
	if groups < 1 || groups > dataset.MaxGroups {
		return fmt.Errorf("число групп должно быть от 1 до %d", dataset.MaxGroups)
	}
	if err := os.MkdirAll(out, 0o755); err != nil {
		return fmt.Errorf("создание каталога: %w", err)
	}
	clean, truth := dataset.Generate(seed, groups, false)
	raw, _ := dataset.Generate(seed, groups, true)
	for _, file := range []struct {
		name  string
		value any
	}{{"raw.json", raw}, {"clean.json", clean}, {"truth.json", truth}} {
		data, err := json.MarshalIndent(file.value, "", "  ")
		if err != nil {
			return fmt.Errorf("кодирование %s: %w", file.name, err)
		}
		if err := os.WriteFile(filepath.Join(out, file.name), append(data, '\n'), 0o644); err != nil {
			return fmt.Errorf("запись %s: %w", file.name, err)
		}
	}
	return nil
}
