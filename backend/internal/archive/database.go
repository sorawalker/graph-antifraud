package archive

import (
	"context"
	"encoding/json"
	"fmt"
	"reflect"

	"github.com/jackc/pgx/v5"
)

// Restore parent rows before dependents. Sessions and transient garbage are excluded.
var tables = []string{"users", "settings", "policies", "series", "versions", "runs", "outbox", "alerts", "snapshots", "audit"}

func readTables(ctx context.Context, tx pgx.Tx) (snapshot, error) {
	if _, err := tx.Exec(ctx, "SET LOCAL TIME ZONE 'UTC'"); err != nil {
		return nil, err
	}
	state := make(snapshot)
	for _, table := range tables {
		rowJSON := "to_jsonb(t)"
		if table == "alerts" {
			// Keep the representation of v1 backups when no shared resource was recorded.
			rowJSON = "jsonb_strip_nulls(to_jsonb(t))"
		}
		rows, err := tx.Query(ctx, "SELECT id::text, "+rowJSON+" FROM "+pgx.Identifier{table}.Sanitize()+" t")
		if err != nil {
			return nil, err
		}
		var id string
		var raw json.RawMessage
		if _, err := pgx.ForEachRow(rows, []any{&id, &raw}, func() error {
			row, err := json.Marshal(raw)
			if err == nil {
				state.put(table, id, row)
			}
			return err
		}); err != nil {
			return nil, fmt.Errorf("прочитать таблицу %s: %w", table, err)
		}
	}
	return state, nil
}

// A v1 snapshot has no shared_by key. Normalize only those rows after the
// complete archive chain has been authenticated and before validating the import.
func upgradeLegacyAlerts(ctx context.Context, tx pgx.Tx, state snapshot) error {
	if len(state["alerts"]) == 0 {
		return nil
	}
	payload, err := json.Marshal(state["alerts"])
	if err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `
 SELECT key, value || jsonb_build_object('shared_by',
    CASE WHEN value->>'explanation' LIKE '%общий IP-адрес%' THEN 'ip'
         WHEN value->>'explanation' LIKE '%общее устройство%' THEN 'device' END)
 FROM jsonb_each($1::jsonb)
 WHERE value->>'rule' = 'shared' AND NOT value ? 'shared_by'
 `, payload)
	if err != nil {
		return err
	}
	var id string
	var raw json.RawMessage
	_, err = pgx.ForEachRow(rows, []any{&id, &raw}, func() error {
		row, err := json.Marshal(raw)
		if err == nil {
			state.put("alerts", id, row)
		}
		return err
	})
	return err
}

func restoreTables(ctx context.Context, tx pgx.Tx, state snapshot) (map[string]int64, error) {
	if err := upgradeLegacyAlerts(ctx, tx, state); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, "DELETE FROM settings; DELETE FROM policies"); err != nil {
		return nil, err
	}
	for _, table := range tables {
		if len(state[table]) == 0 {
			continue
		}
		rows := make([]json.RawMessage, 0, len(state[table]))
		for _, row := range state[table] {
			rows = append(rows, row)
		}
		payload, err := json.Marshal(rows)
		if err != nil {
			return nil, err
		}
		name := pgx.Identifier{table}.Sanitize()
		if _, err := tx.Exec(ctx, "INSERT INTO "+name+" SELECT * FROM jsonb_populate_recordset(NULL::"+name+", $1::jsonb)", payload); err != nil {
			return nil, fmt.Errorf("восстановить таблицу %s: %w", table, err)
		}
	}
	reloaded, err := readTables(ctx, tx)
	if err != nil {
		return nil, err
	}
	counts := make(map[string]int64, len(tables))
	for _, table := range tables {
		if !reflect.DeepEqual(reloaded[table], state[table]) {
			return nil, fmt.Errorf("содержимое восстановленной таблицы %s отличается от снимка", table)
		}
		counts[table] = int64(len(reloaded[table]))
	}
	return counts, nil
}

type versionSource struct {
	ID     string `json:"id"`
	Format string `json:"format"`
	SHA256 string `json:"sha256"`
	Bytes  int64  `json:"bytes"`
}

func sourceVersion(row json.RawMessage) (versionSource, error) {
	var v versionSource
	err := json.Unmarshal(row, &v)
	return v, err
}

func (v versionSource) verify(data []byte) error {
	if v.Bytes != int64(len(data)) || v.SHA256 != digest(data) {
		return fmt.Errorf("исходник версии %s не совпадает с размером или контрольной суммой в каталоге", v.ID)
	}
	return nil
}
