package main

import (
	"encoding/json"
	"slices"

	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
)

type metrics struct {
	TP        int      `json:"tp"`
	FP        int      `json:"fp"`
	FN        int      `json:"fn"`
	Precision *float64 `json:"precision"`
	Recall    *float64 `json:"recall"`
	F1        *float64 `json:"f1"`
}

func ruleKey(rule string, ids []string) string {
	sorted := slices.Clone(ids)
	slices.Sort(sorted)
	key, _ := json.Marshal([]any{rule, sorted})
	return string(key)
}

func signalKeys(signals []analysis.Signal) []string {
	keys := make([]string, 0, len(signals))
	for _, signal := range signals {
		keys = append(keys, ruleKey(signal.Rule, signal.IDs))
	}
	slices.Sort(keys)
	return keys
}

func evaluate(truth []dataset.Case, signals []analysis.Signal) map[string]metrics {
	remaining := make(map[string]string, len(truth))
	for _, expected := range truth {
		remaining[ruleKey(expected.Rule, expected.IDs)] = expected.Rule
	}
	outcomes := map[string]metrics{"cycle": {}, "transit": {}, "shared": {}}
	for _, signal := range signals {
		key := ruleKey(signal.Rule, signal.IDs)
		m := outcomes[signal.Rule]
		if _, ok := remaining[key]; ok {
			m.TP++
			delete(remaining, key)
		} else {
			m.FP++
		}
		outcomes[signal.Rule] = m
	}
	for _, rule := range remaining {
		m := outcomes[rule]
		m.FN++
		outcomes[rule] = m
	}
	var overall metrics
	for rule, m := range outcomes {
		overall.TP += m.TP
		overall.FP += m.FP
		overall.FN += m.FN
		outcomes[rule] = rates(m)
	}
	outcomes["all"] = rates(overall)
	return outcomes
}

func rates(m metrics) metrics {
	m.Precision = division(m.TP, m.TP+m.FP)
	m.Recall = division(m.TP, m.TP+m.FN)
	m.F1 = division(2*m.TP, 2*m.TP+m.FP+m.FN)
	return m
}

func division(numerator, denominator int) *float64 {
	if denominator == 0 {
		return nil
	}
	value := float64(numerator) / float64(denominator)
	return &value
}

func median(values []int64) float64 {
	values = slices.Clone(values)
	slices.Sort(values)
	middle := len(values) / 2
	if len(values)%2 != 0 {
		return float64(values[middle])
	}
	return (float64(values[middle-1]) + float64(values[middle])) / 2
}
