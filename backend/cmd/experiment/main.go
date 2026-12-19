// Command experiment measures graph antifraud rules on paired synthetic inputs.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j/config"
	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
	"github.com/sorawalker/graph-antifraud/backend/internal/ecology"
)

const warmups = 1

func main() {
	seed := flag.Int64("seed", 42, "начальное значение генератора")
	groups := flag.Int("groups", 24, fmt.Sprintf("число групп (1–%d)", dataset.MaxGroups))
	repeats := flag.Int("repeats", 5, "число измеряемых повторов после прогрева")
	out := flag.String("out", "../.cache/experiment", "каталог отчёта")
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, *seed, *groups, *repeats, *out); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, seed int64, groups, repeats int, out string) (err error) {
	if groups < 1 || groups > dataset.MaxGroups {
		return fmt.Errorf("число групп должно быть от 1 до %d", dataset.MaxGroups)
	}
	if repeats < 1 {
		return errors.New("число повторов должно быть положительным")
	}
	driver, err := connect()
	if err != nil {
		return err
	}
	defer func() {
		cleanup, cancel := context.WithTimeout(context.WithoutCancel(ctx), 20*time.Second)
		defer cancel()
		err = errors.Join(err, driver.Close(cleanup))
	}()
	if err := analysis.Init(ctx, driver); err != nil {
		return err
	}

	clean, truth := dataset.Generate(seed, groups, false)
	raw, _ := dataset.Generate(seed, groups, true)
	inputs := [2]experimentInput{{name: "clean"}, {name: "raw"}}
	for i, transfers := range [][]dataset.Transfer{clean, raw} {
		data, err := json.MarshalIndent(transfers, "", "  ")
		if err != nil {
			return err
		}
		inputs[i].data = append(data, '\n')
	}

	params := analysis.DefaultParams()
	for iteration := -warmups; iteration < repeats; iteration++ {
		for offset := range inputs {
			// Alternate the order so one dataset does not consistently run first.
			input := &inputs[((iteration+warmups)%len(inputs)+offset)%len(inputs)]
			got, err := measure(ctx, driver, params, input.data)
			if err != nil {
				return fmt.Errorf("%s, повтор %d: %w", input.name, iteration+1, err)
			}
			if iteration >= 0 {
				if err := input.add(got); err != nil {
					return fmt.Errorf("%s, повтор %d: %w", input.name, iteration+1, err)
				}
			}
		}
	}

	settings := ecology.Settings{DarkDays: 90, RubPerGB: 2.2128, KWhPerGB: .000189}
	truthJSON, err := json.MarshalIndent(truth, "", "  ")
	if err != nil {
		return err
	}
	result := report{
		SchemaVersion: 1, Seed: seed, Groups: groups, Repeats: repeats, Warmups: warmups,
		TruthCases: len(truth), TruthSHA256: fingerprint(append(truthJSON, '\n')),
		Params: params, Settings: settings,
		Runtime: runtimeInfo{Go: runtime.Version(), OS: runtime.GOOS, Arch: runtime.GOARCH, CPUs: runtime.NumCPU()},
	}
	for _, input := range inputs {
		datasetResult, err := input.report(truth, settings)
		if err != nil {
			return fmt.Errorf("отчёт для %s: %w", input.name, err)
		}
		result.Datasets = append(result.Datasets, datasetResult)
	}
	return writeReport(out, result)
}

func connect() (neo4j.Driver, error) {
	uri := os.Getenv("NEO4J_URI")
	user, password, ok := strings.Cut(os.Getenv("NEO4J_AUTH"), "/")
	if uri == "" || !ok || user == "" || password == "" {
		return nil, errors.New("задайте NEO4J_URI и NEO4J_AUTH=user/password для тестового Neo4j")
	}
	return neo4j.NewDriver(uri, neo4j.BasicAuth(user, password, ""), func(c *config.Config) {
		c.MaxTransactionRetryTime = 3 * time.Second
		c.SocketConnectTimeout = 5 * time.Second
	})
}
