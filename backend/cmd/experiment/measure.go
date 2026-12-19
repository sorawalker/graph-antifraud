package main

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
	"github.com/sorawalker/graph-antifraud/backend/internal/ecology"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

type observation struct {
	quality dataset.Quality
	graph   graphCounts
	signals []analysis.Signal
	timing  map[string]int64
}

func measure(ctx context.Context, driver neo4j.Driver, params analysis.Params, data []byte) (got observation, err error) {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	version := "experiment-" + rand.Text()

	start := time.Now()
	parsed, err := dataset.Parse(data, "json")
	parseUS := time.Since(start).Microseconds()
	if err != nil {
		return got, err
	}

	// Register cleanup before projection so cancellation or a failed measurement still removes its version.
	defer func() {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 30*time.Second)
		defer cancel()
		err = errors.Join(err, analysis.DeleteVersion(cleanup, driver, version))
	}()
	projectStart := time.Now()
	if err := analysis.Project(ctx, driver, version, parsed.Transfers); err != nil {
		return got, err
	}
	projectUS := time.Since(projectStart).Microseconds()
	importUS := time.Since(start).Microseconds()

	detectStart := time.Now()
	signals, timings, err := analysis.Detect(ctx, driver, version, params)
	detectUS := time.Since(detectStart).Microseconds()
	if err != nil {
		return got, err
	}
	nodes, edges, err := analysis.Counts(ctx, driver, version)
	if err != nil {
		return got, err
	}
	timings["parse"] = parseUS
	timings["project"] = projectUS
	timings["import"] = importUS
	timings["detect"] = detectUS
	return observation{
		quality: parsed.Quality, graph: graphCounts{Nodes: nodes, Edges: edges}, signals: signals, timing: timings,
	}, nil
}

type experimentInput struct {
	name    string
	data    []byte
	first   observation
	keys    []string
	samples map[string][]int64
}

func (input *experimentInput) add(got observation) error {
	keys := signalKeys(got.signals)
	if input.samples == nil {
		input.first = got
		input.keys = keys
		input.samples = make(map[string][]int64)
	} else if input.first.quality != got.quality || input.first.graph != got.graph || !slices.Equal(input.keys, keys) {
		return errors.New("повтор дал отличающиеся показатели качества или графовые результаты")
	}
	for step, timing := range got.timing {
		input.samples[step] = append(input.samples[step], timing)
	}
	return nil
}

func (input experimentInput) report(truth []dataset.Case, settings ecology.Settings) (datasetReport, error) {
	timing := make(map[string]float64, len(input.samples))
	for step, values := range input.samples {
		timing[step] = median(values)
	}
	compressed, err := compressedSize(input.data)
	if err != nil {
		return datasetReport{}, err
	}
	at := time.Date(2025, time.January, 15, 0, 0, 0, 0, time.UTC)
	version := store.Version{
		Name: input.name + ".json", Format: "json", Kind: "original", Category: "training",
		Bytes: int64(len(input.data)), CompressedBytes: compressed, Quality: input.first.quality,
		CreatedAt: at, AccessedAt: at,
	}
	eco := ecology.Calculate([]store.Version{version}, settings, at)
	return datasetReport{
		Name: version.Name, Bytes: version.Bytes, CompressedBytes: compressed, SHA256: fingerprint(input.data),
		Quality: input.first.quality, Graph: input.first.graph, Signals: len(input.first.signals),
		Metrics: evaluate(truth, input.first.signals), TimingUS: timing, SamplesUS: input.samples,
		Ecology: ecologySummary{Redundancy: eco.Redundancy, Stale: eco.Stale, Defects: eco.Defects, Weights: sensitivity(eco)},
	}, nil
}

func fingerprint(data []byte) string {
	return fmt.Sprintf("%x", sha256.Sum256(data))
}

func compressedSize(data []byte) (int64, error) {
	var buffer bytes.Buffer
	writer := gzip.NewWriter(&buffer)
	_, err := writer.Write(data)
	if err := errors.Join(err, writer.Close()); err != nil {
		return 0, err
	}
	return int64(buffer.Len()), nil
}

func sensitivity(r ecology.Report) []weightScore {
	schemes := []weightScore{
		{Name: "default", Weights: [3]float64{.3, .2, .5}},
		{Name: "equal", Weights: [3]float64{1.0 / 3, 1.0 / 3, 1.0 / 3}},
		{Name: "storage_and_staleness", Weights: [3]float64{.4, .4, .2}},
	}
	for i := range schemes {
		schemes[i].Score = ecology.Index(r.Redundancy, r.Stale, r.Defects, schemes[i].Weights)
	}
	return schemes
}
