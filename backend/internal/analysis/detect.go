package analysis

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
)

type Params struct {
	WindowMinutes    int `json:"window_minutes"`
	TolerancePercent int `json:"tolerance_percent"`
	MinClients       int `json:"min_clients"`
}

func DefaultParams() Params {
	return Params{WindowMinutes: 60, TolerancePercent: 5, MinClients: 3}
}

func (p Params) Validate() error {
	if p.WindowMinutes < 1 || p.WindowMinutes > 1440 {
		return errors.New("window_minutes must be between 1 and 1440")
	}
	if p.TolerancePercent < 0 || p.TolerancePercent > 50 {
		return errors.New("tolerance_percent must be between 0 and 50")
	}
	if p.MinClients < 3 || p.MinClients > 20 {
		return errors.New("min_clients must be between 3 and 20")
	}
	return nil
}

// Detect runs each rule on the specified version and measures each complete rule in microseconds.
func Detect(ctx context.Context, driver neo4j.Driver, version string, params Params) ([]Signal, map[string]int64, error) {
	if version == "" {
		return nil, nil, errors.New("dataset version is required")
	}
	if err := params.Validate(); err != nil {
		return nil, nil, err
	}
	window := time.Duration(params.WindowMinutes) * time.Minute
	timings := make(map[string]int64, 3)
	signals := make([]Signal, 0)

	start := time.Now()
	cycles, err := FindCycles(ctx, driver, version, window)
	if err != nil {
		return nil, nil, err
	}
	for _, path := range cycles {
		signals = append(signals, Signal{
			Rule: "cycle", IDs: path,
			Explanation: fmt.Sprintf("%d переводов в одной валюте вернули средства на исходный счёт в пределах %d мин.", len(path), params.WindowMinutes),
		})
	}
	timings["cycle"] = time.Since(start).Microseconds()

	start = time.Now()
	paths, err := findPaths(ctx, driver, findTransitPaths, version, window, params.TolerancePercent)
	if err != nil {
		return nil, nil, err
	}
	for _, path := range maximalPaths(paths) {
		signals = append(signals, Signal{
			Rule: "transit", IDs: path,
			Explanation: fmt.Sprintf("%d последовательных переводов в одной валюте за %d мин. Соседние суммы различаются не более чем на %d%%.", len(path), params.WindowMinutes, params.TolerancePercent),
		})
	}
	timings["transit"] = time.Since(start).Microseconds()

	start = time.Now()
	shared, err := findShared(ctx, driver, version, window, params.MinClients)
	if err != nil {
		return nil, nil, err
	}
	signals = append(signals, shared...)
	timings["shared"] = time.Since(start).Microseconds()
	return signals, timings, nil
}

const findTransitPaths = `
MATCH (start:Account {dataset_version: $datasetVersion})
      -[:SENT]->(first:Transaction {dataset_version: $datasetVersion})
      -[:TO]->(middle:Account {dataset_version: $datasetVersion})
WHERE start <> middle
WITH start, first, middle, first.occurred_at + $window AS deadline
MATCH (middle)
      ((source:Account {dataset_version: $datasetVersion})
       -[:SENT]->(transfer:Transaction {dataset_version: $datasetVersion}
           WHERE transfer.currency = first.currency
             AND transfer.occurred_at > first.occurred_at AND transfer.occurred_at <= deadline)
       -[:TO]->(:Account)){2,4}
      (target:Account {dataset_version: $datasetVersion})
WITH [first] + transfer AS transfers, [start.id] + [account IN source | account.id] + [target.id] AS accounts
WHERE all(account IN accounts WHERE single(other IN accounts WHERE other = account))
  AND all(i IN range(1, size(transfers) - 1)
           WHERE transfers[i - 1].occurred_at < transfers[i].occurred_at
             AND abs(transfers[i].amount_minor - transfers[i - 1].amount_minor)
               <= (transfers[i - 1].amount_minor / 100) * $tolerance
                 + (transfers[i - 1].amount_minor % 100) * $tolerance / 100)
RETURN DISTINCT [tx IN transfers | tx.id] AS transfer_ids
ORDER BY transfer_ids
`

func maximalPaths(paths [][]string) [][]string {
	nested := make(map[string]bool)
	for _, path := range paths {
		for start := range path {
			for end := start + 3; end <= len(path); end++ {
				if start == 0 && end == len(path) {
					continue
				}
				key, _ := json.Marshal(path[start:end])
				nested[string(key)] = true
			}
		}
	}
	longest := make([][]string, 0, len(paths))
	for _, path := range paths {
		key, _ := json.Marshal(path)
		if !nested[string(key)] {
			longest = append(longest, path)
		}
	}
	return longest
}
