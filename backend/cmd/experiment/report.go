package main

import (
	"bytes"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strconv"

	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
	"github.com/sorawalker/graph-antifraud/backend/internal/ecology"
)

type report struct {
	SchemaVersion int              `json:"schema_version"`
	Seed          int64            `json:"seed"`
	Groups        int              `json:"groups"`
	Repeats       int              `json:"repeats"`
	Warmups       int              `json:"warmups"`
	TruthCases    int              `json:"truth_cases"`
	TruthSHA256   string           `json:"truth_sha256"`
	Params        analysis.Params  `json:"params"`
	Settings      ecology.Settings `json:"ecology_settings"`
	Runtime       runtimeInfo      `json:"runtime"`
	Datasets      []datasetReport  `json:"datasets"`
}

type runtimeInfo struct {
	Go   string `json:"go"`
	OS   string `json:"os"`
	Arch string `json:"arch"`
	CPUs int    `json:"logical_cpus"`
}

type graphCounts struct {
	Nodes int64 `json:"nodes"`
	Edges int64 `json:"edges"`
}

type weightScore struct {
	Name    string     `json:"name"`
	Weights [3]float64 `json:"weights"`
	Score   float64    `json:"score"`
}

type ecologySummary struct {
	Redundancy float64       `json:"redundancy"`
	Stale      float64       `json:"stale"`
	Defects    float64       `json:"defects"`
	Weights    []weightScore `json:"sensitivity"`
}

type datasetReport struct {
	SamplesUS       map[string][]int64 `json:"samples_us"`
	Name            string             `json:"name"`
	Bytes           int64              `json:"bytes"`
	CompressedBytes int64              `json:"compressed_bytes"`
	SHA256          string             `json:"sha256"`
	Quality         dataset.Quality    `json:"quality"`
	Graph           graphCounts        `json:"graph"`
	Signals         int                `json:"signals"`
	Metrics         map[string]metrics `json:"metrics"`
	TimingUS        map[string]float64 `json:"median_us"`
	Ecology         ecologySummary     `json:"ecology"`
}

func writeReport(out string, result report) error {
	jsonData, err := json.MarshalIndent(result, "", "  ")
	if err != nil {
		return err
	}
	csvData, err := metricsCSV(result)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(out, 0o755); err != nil {
		return err
	}
	for _, file := range []struct {
		name string
		data []byte
	}{{"report.json", append(jsonData, '\n')}, {"metrics.csv", csvData}} {
		if err := os.WriteFile(filepath.Join(out, file.name), file.data, 0o644); err != nil {
			return fmt.Errorf("запись %s: %w", file.name, err)
		}
	}
	return nil
}

func metricsCSV(result report) ([]byte, error) {
	var out bytes.Buffer
	writer := csv.NewWriter(&out)
	if err := writer.Write([]string{
		"dataset", "rule", "tp", "fp", "fn", "precision", "recall", "f1",
		"median_parse_us", "median_project_us", "median_import_us", "median_rule_or_total_detect_us",
		"nodes", "edges", "signals", "total", "valid", "missing", "invalid", "conflict", "duplicates",
		"ecology_default", "ecology_equal", "ecology_storage_and_staleness",
	}); err != nil {
		return nil, err
	}
	for _, d := range result.Datasets {
		for _, rule := range slices.Sorted(maps.Keys(d.Metrics)) {
			m := d.Metrics[rule]
			timingKey := rule
			if rule == "all" {
				timingKey = "detect"
			}
			fields := []string{
				d.Name, rule, strconv.Itoa(m.TP), strconv.Itoa(m.FP), strconv.Itoa(m.FN),
				optionalNumber(m.Precision), optionalNumber(m.Recall), optionalNumber(m.F1),
				number(d.TimingUS["parse"]), number(d.TimingUS["project"]), number(d.TimingUS["import"]),
				number(d.TimingUS[timingKey]), strconv.FormatInt(d.Graph.Nodes, 10), strconv.FormatInt(d.Graph.Edges, 10),
				strconv.Itoa(d.Signals), strconv.Itoa(d.Quality.Total), strconv.Itoa(d.Quality.Valid),
				strconv.Itoa(d.Quality.Missing), strconv.Itoa(d.Quality.Invalid), strconv.Itoa(d.Quality.Conflict),
				strconv.Itoa(d.Quality.Duplicates),
			}
			for _, weight := range d.Ecology.Weights {
				fields = append(fields, number(weight.Score))
			}
			if err := writer.Write(fields); err != nil {
				return nil, err
			}
		}
	}
	writer.Flush()
	return out.Bytes(), writer.Error()
}

func optionalNumber(value *float64) string {
	if value == nil {
		return ""
	}
	return number(*value)
}

func number(value float64) string {
	return strconv.FormatFloat(value, 'f', -1, 64)
}
