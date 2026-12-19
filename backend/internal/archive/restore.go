package archive

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

type Report struct {
	Versions  int64            `json:"versions"`
	Transfers int64            `json:"transfers"`
	Alerts    int64            `json:"alerts"`
	Nodes     int64            `json:"nodes"`
	Edges     int64            `json:"edges"`
	Rows      map[string]int64 `json:"rows"`
}

const cleanupTimeout = 30 * time.Second

// Restore performs a verification restore and removes its file and graph projections.
func Restore(ctx context.Context, s *store.Connections, vault *store.Vault, id string) (report Report, err error) {
	ctx, cancel := context.WithTimeout(ctx, operationTimeout)
	defer cancel()
	state, err := load(ctx, vault, id)
	if err != nil {
		return Report{}, err
	}
	dir, err := os.MkdirTemp("", "antifraud-restore-")
	if err != nil {
		return Report{}, err
	}
	defer func() { err = errors.Join(err, os.RemoveAll(dir)) }()
	var key [32]byte
	rand.Read(key[:])
	target, err := store.OpenVault(dir, hex.EncodeToString(key[:]))
	if err != nil {
		return Report{}, err
	}

	tx, err := s.DB.Begin(ctx)
	if err != nil {
		return Report{}, err
	}
	defer func() {
		cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cleanupTimeout)
		defer cancel()
		err = errors.Join(err, tx.Rollback(cleanupCtx))
	}()
	prefix := "archive_verify_" + strings.ToLower(rand.Text())
	schema := pgx.Identifier{prefix}.Sanitize()
	if _, err := tx.Exec(ctx, "CREATE SCHEMA "+schema+"; SET LOCAL search_path TO "+schema+"; SET LOCAL TIME ZONE 'UTC'"); err != nil {
		return Report{}, err
	}
	if _, err := tx.Exec(ctx, store.Schema); err != nil {
		return Report{}, err
	}
	assets := restoreAssets{vault: target, driver: s.Graph}
	defer func() { err = errors.Join(err, assets.cleanup(ctx)) }()
	return restore(ctx, tx, &assets, state, prefix+"/")
}

// Recover writes an archive into a fresh database and a separate vault.
func Recover(ctx context.Context, s *store.Connections, vault *store.Vault, id string, target *store.Vault) (report Report, err error) {
	if target == nil || vault == target {
		return Report{}, errors.New("укажите отдельный каталог для восстановленных исходников")
	}
	ctx, cancel := context.WithTimeout(ctx, operationTimeout)
	defer cancel()
	state, err := load(ctx, vault, id)
	if err != nil {
		return Report{}, err
	}
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.ReadCommitted})
	if err != nil {
		return Report{}, err
	}
	defer func() {
		cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cleanupTimeout)
		defer cancel()
		_ = tx.Rollback(cleanupCtx)
	}()
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(16307); SELECT pg_advisory_xact_lock(16308)"); err != nil {
		return Report{}, err
	}
	var populated bool
	if err := tx.QueryRow(ctx, `
		SELECT EXISTS (
			SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
			WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
				AND c.relkind IN ('r', 'p', 'v', 'm', 'f', 'S')
		)
	`).Scan(&populated); err != nil {
		return Report{}, err
	}
	if populated {
		return Report{}, errors.New("восстановление требует отдельной пустой базы PostgreSQL")
	}
	if _, err := tx.Exec(ctx, "SET LOCAL search_path TO public; SET LOCAL TIME ZONE 'UTC'"); err != nil {
		return Report{}, err
	}
	if _, err := tx.Exec(ctx, store.Schema); err != nil {
		return Report{}, err
	}
	if _, err := tx.Exec(ctx, "CREATE TABLE migrations (version int PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())"); err != nil {
		return Report{}, err
	}
	var marker time.Time
	if err := tx.QueryRow(ctx, "INSERT INTO migrations (version, applied_at) VALUES (1, clock_timestamp()) RETURNING applied_at").
		Scan(&marker); err != nil {
		return Report{}, err
	}
	if _, err := neo4j.ExecuteQuery(ctx, s.Graph, `
		CREATE CONSTRAINT IF NOT EXISTS FOR (r:ArchiveRecoveryReservation) REQUIRE r.key IS UNIQUE
	`, nil, neo4j.EagerResultTransformer); err != nil {
		return Report{}, err
	}
	owner := map[string]any{"owner": rand.Text()}
	// Keep the reservation through the asset rollback, including a lost connection to Neo4j.
	defer func() {
		cleanupCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cleanupTimeout)
		defer cancel()
		_, releaseErr := neo4j.ExecuteQuery(cleanupCtx, s.Graph, `
			MATCH (r:ArchiveRecoveryReservation {key: 'recover', owner: $owner}) DELETE r
		`, owner, neo4j.EagerResultTransformer)
		if releaseErr != nil {
			err = errors.Join(err, fmt.Errorf("снять резервацию графа: %w", releaseErr))
		}
	}()
	reservation, err := neo4j.ExecuteQuery(ctx, s.Graph, `
		MERGE (r:ArchiveRecoveryReservation {key: 'recover'})
		ON CREATE SET r.owner = $owner
		RETURN r.owner = $owner AS acquired
	`, owner, neo4j.EagerResultTransformer)
	if err != nil {
		return Report{}, err
	}
	acquired, _, err := neo4j.GetRecordValue[bool](reservation.Records[0], "acquired")
	if err != nil {
		return Report{}, err
	}
	if !acquired {
		return Report{}, errors.New("граф зарезервирован другим восстановлением")
	}
	if err := requireFreshVersions(ctx, s.Graph, state["versions"]); err != nil {
		return Report{}, err
	}
	assets := restoreAssets{vault: target, driver: s.Graph}
	preserveAssets := false
	defer func() {
		if err != nil && !preserveAssets {
			err = errors.Join(err, assets.cleanup(ctx))
		}
	}()
	report, err = restore(ctx, tx, &assets, state, "")
	if err != nil {
		return Report{}, err
	}
	if err := ctx.Err(); err != nil {
		return Report{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		committed, checkErr := verifyCommit(ctx, s, marker)
		if checkErr != nil {
			preserveAssets = true
			return Report{}, errors.Join(err, checkErr)
		}
		if !committed {
			return Report{}, err
		}
	}
	return report, nil
}

func requireFreshVersions(ctx context.Context, driver neo4j.Driver, rows map[string]json.RawMessage) error {
	ids := make([]string, 0, len(rows))
	for id := range rows {
		ids = append(ids, id)
	}
	if len(ids) == 0 {
		return nil
	}
	result, err := neo4j.ExecuteQuery(ctx, driver,
		"MATCH (n) WHERE n.dataset_version IN $ids RETURN n.dataset_version AS version LIMIT 1",
		map[string]any{"ids": ids}, neo4j.EagerResultTransformer)
	if err != nil {
		return err
	}
	if len(result.Records) != 0 {
		return errors.New("граф уже содержит версии из восстанавливаемой копии")
	}
	return nil
}

func verifyCommit(ctx context.Context, s *store.Connections, marker time.Time) (bool, error) {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cleanupTimeout)
	defer cancel()
	var persisted time.Time
	err := pgx.BeginTxFunc(ctx, s.DB, pgx.TxOptions{IsoLevel: pgx.ReadCommitted}, func(tx pgx.Tx) error {
		// Taking the same migration lock waits for the previous transaction to finish.
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(16307)"); err != nil {
			return err
		}
		return tx.QueryRow(ctx, "SELECT applied_at FROM public.migrations WHERE version=1").Scan(&persisted)
	})
	var dbErr *pgconn.PgError
	if errors.Is(err, pgx.ErrNoRows) || errors.As(err, &dbErr) && dbErr.Code == "42P01" {
		return false, nil
	}
	if err != nil {
		return false, fmt.Errorf("результат COMMIT не подтверждён, файлы и граф сохранены: %w", err)
	}
	if !marker.Equal(persisted) {
		return false, errors.New("метка миграции изменилась, файлы и граф сохранены")
	}
	return true, nil
}

type restoreAssets struct {
	vault    *store.Vault
	driver   neo4j.Driver
	files    []string
	versions []string
}

func (a *restoreAssets) cleanup(ctx context.Context) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), cleanupTimeout)
	defer cancel()
	var err error
	for _, version := range a.versions {
		err = errors.Join(err, analysis.DeleteVersion(ctx, a.driver, version))
	}
	for _, path := range a.files {
		err = errors.Join(err, a.vault.Remove(path))
	}
	return err
}

func restore(ctx context.Context, tx pgx.Tx, assets *restoreAssets, state snapshot, prefix string) (Report, error) {
	counts, err := restoreTables(ctx, tx, state)
	if err != nil {
		return Report{}, err
	}
	if len(state[sources]) != len(state["versions"]) {
		return Report{}, errors.New("число исходников не совпадает с числом версий набора")
	}
	if _, err := tx.Exec(ctx, store.BackfillSharedBy); err != nil {
		return Report{}, err
	}
	signals, err := restoreSignals(ctx, tx)
	if err != nil {
		return Report{}, err
	}
	report := Report{Versions: counts["versions"], Rows: counts}
	for id, row := range state["versions"] {
		if err := ctx.Err(); err != nil {
			return Report{}, err
		}
		version, err := sourceVersion(row)
		if err != nil {
			return Report{}, err
		}
		var uuid pgtype.UUID
		if err := uuid.Scan(id); err != nil || !uuid.Valid {
			return Report{}, fmt.Errorf("некорректный идентификатор версии %q", id)
		}
		var data []byte
		if raw := state[sources][id]; raw == nil {
			return Report{}, fmt.Errorf("отсутствует исходник версии %s", id)
		} else if err := json.Unmarshal(raw, &data); err != nil {
			return Report{}, err
		}
		if err := version.verify(data); err != nil {
			return Report{}, err
		}
		path := sourceName(id)
		if err := assets.vault.Write(path, data); err != nil {
			return Report{}, fmt.Errorf("восстановить файл версии %s: %w", id, err)
		}
		assets.files = append(assets.files, path)
		data, err = assets.vault.Read(path)
		if err != nil {
			return Report{}, err
		}
		if err := version.verify(data); err != nil {
			return Report{}, err
		}
		parsed, err := dataset.Parse(data, version.Format)
		if err != nil {
			return Report{}, fmt.Errorf("разобрать исходник версии %s: %w", id, err)
		}
		if err := restoreGraph(ctx, assets, prefix+id, parsed.Transfers, signals[id], &report); err != nil {
			return Report{}, err
		}
	}
	if report.Alerts != counts["alerts"] {
		return Report{}, errors.New("число восстановленных сигналов не совпадает со снимком")
	}
	return report, nil
}

func restoreSignals(ctx context.Context, tx pgx.Tx) (map[string]map[string][]analysis.Signal, error) {
	rows, err := tx.Query(ctx, `
		SELECT a.id, r.version_id::text, a.run_id::text, a.rule, a.ids, a.explanation, coalesce(a.shared_by, '')
		FROM alerts a JOIN runs r ON r.id = a.run_id
	`)
	if err != nil {
		return nil, err
	}
	result := make(map[string]map[string][]analysis.Signal)
	var id, version, run string
	var signal analysis.Signal
	_, err = pgx.ForEachRow(rows, []any{&id, &version, &run, &signal.Rule, &signal.IDs, &signal.Explanation, &signal.SharedBy}, func() error {
		if signal.Key(run) != id {
			return fmt.Errorf("идентификатор сигнала %s не совпадает с его содержимым", id)
		}
		if result[version] == nil {
			result[version] = make(map[string][]analysis.Signal)
		}
		result[version][run] = append(result[version][run], signal)
		signal.IDs = nil
		return nil
	})
	return result, err
}

func restoreGraph(ctx context.Context, assets *restoreAssets, id string, transfers []dataset.Transfer,
	signals map[string][]analysis.Signal, report *Report) error {
	nodes, edges, err := analysis.Counts(ctx, assets.driver, id)
	if err != nil {
		return err
	}
	if nodes != 0 || edges != 0 {
		return fmt.Errorf("граф уже содержит версию %s", id)
	}
	assets.versions = append(assets.versions, id)
	if err := analysis.Project(ctx, assets.driver, id, transfers); err != nil {
		return err
	}
	expectedNodes, expectedEdges := transferCounts(transfers)
	for run, list := range signals {
		if err := analysis.SaveAlerts(ctx, assets.driver, id, run, list); err != nil {
			return err
		}
		expectedNodes += int64(len(list))
		for _, signal := range list {
			evidence := make(map[string]struct{})
			for _, transfer := range signal.IDs {
				evidence[transfer] = struct{}{}
			}
			expectedEdges += int64(len(evidence))
		}
		report.Alerts += int64(len(list))
	}
	nodes, edges, err = analysis.Counts(ctx, assets.driver, id)
	if err != nil {
		return err
	}
	if nodes != expectedNodes || edges != expectedEdges {
		return fmt.Errorf("граф версии %s содержит %d узлов и %d связей, ожидалось %d и %d",
			id, nodes, edges, expectedNodes, expectedEdges)
	}
	report.Transfers += int64(len(transfers))
	report.Nodes += nodes
	report.Edges += edges
	return nil
}

func transferCounts(transfers []dataset.Transfer) (nodes, edges int64) {
	accounts, clients := make(map[string]struct{}), make(map[string]struct{})
	devices, addresses := make(map[string]struct{}), make(map[string]struct{})
	ownership := make(map[[2]string]struct{})
	for _, transfer := range transfers {
		accounts[transfer.From], accounts[transfer.To] = struct{}{}, struct{}{}
		clients[transfer.FromClient], clients[transfer.ToClient] = struct{}{}, struct{}{}
		ownership[[2]string{transfer.FromClient, transfer.From}] = struct{}{}
		ownership[[2]string{transfer.ToClient, transfer.To}] = struct{}{}
		edges += 2
		if transfer.Device != "" {
			devices[transfer.Device] = struct{}{}
			edges++
		}
		if transfer.IP != "" {
			addresses[transfer.IP] = struct{}{}
			edges++
		}
	}
	nodes = int64(len(transfers) + len(accounts) + len(clients) + len(devices) + len(addresses))
	return nodes, edges + int64(len(ownership))
}
