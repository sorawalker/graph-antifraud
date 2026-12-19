// Package archive stores encrypted snapshots and incremental changes.
package archive

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

const full = "full"
const incremental = "incremental"
const sources = "sources"
const archiveSuffix = ".backup"
const operationTimeout = 5 * time.Minute

type Manifest struct {
	ID        string    `json:"id"`
	Kind      string    `json:"kind"`
	Parent    string    `json:"parent"`
	CreatedAt time.Time `json:"created_at"`
	Bytes     int64     `json:"bytes"`
	SHA256    string    `json:"sha256"`
	Changed   int       `json:"changed"`
	Deleted   int       `json:"deleted"`
	Error     string    `json:"error,omitempty"`
}

type snapshot map[string]map[string]json.RawMessage

type delta struct {
	Changed snapshot            `json:"changed"`
	Deleted map[string][]string `json:"deleted"`
}

type archiveFile struct {
	Version  int             `json:"version"`
	Manifest Manifest        `json:"manifest"`
	Payload  json.RawMessage `json:"payload"`
}

func Create(ctx context.Context, s *store.Connections, vault *store.Vault, kind string) (Manifest, error) {
	if kind != full && kind != incremental {
		return Manifest{}, errors.New("тип копии должен быть full или incremental")
	}
	ctx, cancel := context.WithTimeout(ctx, operationTimeout)
	defer cancel()
	tx, err := s.DB.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.ReadCommitted})
	if err != nil {
		return Manifest{}, err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(16308)"); err != nil {
		return Manifest{}, err
	}
	if _, err := tx.Exec(ctx, "LOCK TABLE "+strings.Join(tables, ", ")+" IN SHARE MODE"); err != nil {
		return Manifest{}, err
	}
	var active bool
	if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM runs WHERE status IN ('queued', 'running'))").Scan(&active); err != nil {
		return Manifest{}, err
	}
	if active {
		return Manifest{}, errors.New("дождитесь завершения активных запусков анализа")
	}

	var previous snapshot
	var parent string
	if kind == incremental {
		manifests, err := list(ctx, vault)
		if err != nil {
			return Manifest{}, err
		}
		for _, manifest := range manifests {
			if manifest.Error != "" {
				continue
			}
			previous, err = load(ctx, vault, manifest.ID)
			if err == nil {
				parent = manifest.ID
				break
			}
		}
		if err := ctx.Err(); err != nil {
			return Manifest{}, err
		}
		if parent == "" {
			return Manifest{}, errors.New("сначала создайте полную резервную копию")
		}
	}
	state, err := readTables(ctx, tx)
	if err != nil {
		return Manifest{}, err
	}
	for id, row := range state["versions"] {
		if err := ctx.Err(); err != nil {
			return Manifest{}, err
		}
		version, err := sourceVersion(row)
		if err != nil {
			return Manifest{}, err
		}
		data, err := vault.Read(sourceName(id))
		if err != nil {
			return Manifest{}, fmt.Errorf("прочитать исходник %s: %w", id, err)
		}
		if err := version.verify(data); err != nil {
			return Manifest{}, err
		}
		encoded, err := json.Marshal(data)
		if err != nil {
			return Manifest{}, err
		}
		state.put(sources, id, encoded)
	}
	if err := ctx.Err(); err != nil {
		return Manifest{}, err
	}
	return save(vault, kind, parent, difference(previous, state), time.Now().UTC())
}

func List(vault *store.Vault) ([]Manifest, error) {
	return list(context.Background(), vault)
}

func list(ctx context.Context, vault *store.Vault) ([]Manifest, error) {
	items, err := vault.Backups()
	if err != nil {
		return nil, err
	}
	result := make([]Manifest, 0, len(items))
	indices := make(map[string]int, len(items))
	for _, item := range items {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		id, ok := strings.CutSuffix(item.Name(), archiveSuffix)
		if !ok {
			continue
		}
		manifest, _, err := read(vault, id)
		if err != nil {
			var pathErr *os.PathError
			if errors.As(err, &pathErr) {
				err = pathErr.Err
			}
			manifest = Manifest{ID: id, Error: err.Error()}
		}
		indices[id] = len(result)
		result = append(result, manifest)
	}
	checked := make(map[string]bool, len(result))
	var checkChain func(*Manifest) bool
	checkChain = func(manifest *Manifest) bool {
		if manifest.Kind != incremental || manifest.Error != "" {
			return manifest.Error == ""
		}
		if complete, seen := checked[manifest.ID]; seen {
			return complete
		}
		checked[manifest.ID] = false
		parent, exists := indices[manifest.Parent]
		if !exists || !checkChain(&result[parent]) {
			manifest.Error = fmt.Sprintf("недоступна родительская копия %s", manifest.Parent)
		}
		checked[manifest.ID] = manifest.Error == ""
		return manifest.Error == ""
	}
	for i := range result {
		checkChain(&result[i])
	}
	sort.Slice(result, func(i, j int) bool {
		if result[i].CreatedAt.Equal(result[j].CreatedAt) {
			return result[i].ID > result[j].ID
		}
		return result[i].CreatedAt.After(result[j].CreatedAt)
	})
	return result, nil
}

func (s snapshot) put(group, id string, value json.RawMessage) {
	if s[group] == nil {
		s[group] = make(map[string]json.RawMessage)
	}
	s[group][id] = value
}

func difference(before, after snapshot) delta {
	result := delta{Changed: make(snapshot), Deleted: make(map[string][]string)}
	for group, rows := range after {
		for id, row := range rows {
			if !bytes.Equal(row, before[group][id]) {
				result.Changed.put(group, id, row)
			}
		}
	}
	for group, rows := range before {
		for id := range rows {
			if _, found := after[group][id]; !found {
				result.Deleted[group] = append(result.Deleted[group], id)
			}
		}
		slices.Sort(result.Deleted[group])
	}
	return result
}

func (d delta) counts() (changed, deleted int) {
	for _, rows := range d.Changed {
		changed += len(rows)
	}
	for _, rows := range d.Deleted {
		deleted += len(rows)
	}
	return changed, deleted
}

func save(vault *store.Vault, kind, parent string, d delta, createdAt time.Time) (Manifest, error) {
	payload, err := json.Marshal(d)
	if err != nil {
		return Manifest{}, err
	}
	manifest := Manifest{
		ID: strings.ToLower(rand.Text()), Kind: kind, Parent: parent,
		CreatedAt: createdAt.UTC(), Bytes: int64(len(payload)), SHA256: digest(payload),
	}
	manifest.Changed, manifest.Deleted = d.counts()
	data, err := json.Marshal(archiveFile{Version: 1, Manifest: manifest, Payload: payload})
	if err != nil {
		return Manifest{}, err
	}
	if err := vault.Write(objectName(manifest.ID), data); err != nil {
		return Manifest{}, err
	}
	return manifest, nil
}

func read(vault *store.Vault, id string) (Manifest, delta, error) {
	if !validID(id) {
		return Manifest{}, delta{}, errors.New("некорректный идентификатор резервной копии")
	}
	data, err := vault.Read(objectName(id))
	if err != nil {
		return Manifest{}, delta{}, fmt.Errorf("прочитать резервную копию %s: %w", id, err)
	}
	var file archiveFile
	if err := json.Unmarshal(data, &file); err != nil {
		return Manifest{}, delta{}, fmt.Errorf("формат резервной копии %s: %w", id, err)
	}
	m := file.Manifest
	if file.Version != 1 || m.ID != id || m.CreatedAt.IsZero() || m.Error != "" ||
		m.Kind == full && (m.Parent != "" || m.Deleted != 0) ||
		m.Kind == incremental && !validID(m.Parent) || m.Kind != full && m.Kind != incremental ||
		m.Bytes != int64(len(file.Payload)) || m.SHA256 != digest(file.Payload) {
		return Manifest{}, delta{}, fmt.Errorf("неверный манифест или контрольная сумма копии %s", id)
	}
	var d delta
	if err := json.Unmarshal(file.Payload, &d); err != nil {
		return Manifest{}, delta{}, err
	}
	changed, deleted := d.counts()
	if changed != m.Changed || deleted != m.Deleted {
		return Manifest{}, delta{}, fmt.Errorf("неверное количество записей в копии %s", id)
	}
	return m, d, nil
}

func load(ctx context.Context, vault *store.Vault, id string) (snapshot, error) {
	var chain []delta
	seen := make(map[string]bool)
	for {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if seen[id] {
			return nil, errors.New("цикл в цепочке резервных копий")
		}
		seen[id] = true
		manifest, d, err := read(vault, id)
		if err != nil {
			return nil, err
		}
		chain = append(chain, d)
		if manifest.Kind == full {
			break
		}
		id = manifest.Parent
	}
	state := make(snapshot)
	for i := len(chain) - 1; i >= 0; i-- {
		for group, ids := range chain[i].Deleted {
			for _, id := range ids {
				if _, exists := state[group][id]; !exists {
					return nil, fmt.Errorf("отсутствует удаляемая запись %s/%s", group, id)
				}
				delete(state[group], id)
			}
			if len(state[group]) == 0 {
				delete(state, group)
			}
		}
		for group, rows := range chain[i].Changed {
			if group != sources && !slices.Contains(tables, group) {
				return nil, fmt.Errorf("неизвестная группа записей %q", group)
			}
			for id, value := range rows {
				state.put(group, id, value)
			}
		}
	}
	return state, nil
}

func validID(id string) bool {
	return len(id) >= 26 && len(id) <= 64 &&
		strings.IndexFunc(id, func(c rune) bool { return (c < 'a' || c > 'z') && (c < '2' || c > '7') }) == -1
}

func objectName(id string) string { return "backups/" + id + archiveSuffix }

func sourceName(id string) string { return sources + "/" + id }

func digest(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}
