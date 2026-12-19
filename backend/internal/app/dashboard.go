package app

import (
	"context"
	"encoding/json"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/ecology"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

type settings struct {
	ecology.Settings
	Policies []policy `json:"policies"`
}

func snapshot(ctx context.Context, tx pgx.Tx) error {
	if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock(16309)"); err != nil {
		return err
	}
	versions, err := store.Versions(ctx, tx)
	if err != nil {
		return err
	}
	cfg, err := readSettings(ctx, tx)
	if err != nil {
		return err
	}
	r := ecology.Calculate(versions, cfg.Settings, time.Now())
	_, err = tx.Exec(ctx, `INSERT INTO snapshots(created_at,bytes,score,redundancy,stale,defects) VALUES(clock_timestamp(),$1,$2,$3,$4,$5)`,
		r.Bytes, r.Score, r.Redundancy, r.Stale, r.Defects)
	return err
}

func (s *Server) dashboard(c *gin.Context) {
	ctx := c.Request.Context()
	cfg, err := readSettings(ctx, s.DB)
	if err != nil {
		fail(c, err)
		return
	}
	versions, err := store.Versions(ctx, s.DB)
	if err != nil {
		fail(c, err)
		return
	}
	var users, alerts, confirmed, suspect, pgBytes int64
	err = s.DB.QueryRow(ctx, `SELECT (SELECT count(*) FROM users),count(*),
 count(*) FILTER(WHERE status='confirmed'),
 (SELECT count(DISTINCT (r.version_id,op)) FROM alerts a JOIN runs r ON r.id=a.run_id
 CROSS JOIN LATERAL jsonb_array_elements_text(a.ids) op),
 pg_database_size(current_database()) FROM alerts`).Scan(&users, &alerts, &confirmed, &suspect, &pgBytes)
	if err != nil {
		fail(c, err)
		return
	}
	rows, err := s.DB.Query(ctx, `SELECT row_to_json(h) FROM (SELECT * FROM snapshots ORDER BY created_at DESC LIMIT 100) h ORDER BY created_at`)
	if err != nil {
		fail(c, err)
		return
	}
	history, err := pgx.CollectRows(rows, pgx.RowTo[json.RawMessage])
	if err != nil {
		fail(c, err)
		return
	}
	ids := make([]string, len(versions))
	for i, v := range versions {
		ids[i] = v.ID
	}
	counts, err := neo4j.ExecuteQuery(ctx, s.Graph, `UNWIND $ids AS id MATCH (n:Projected {dataset_version:id})
 RETURN count(n) AS nodes,coalesce(sum(COUNT { (n)-->(:Projected) }),0) AS edges`, map[string]any{"ids": ids}, neo4j.EagerResultTransformer)
	if err != nil {
		fail(c, err)
		return
	}
	now := time.Now()
	out := gin.H{"at": now, "settings": cfg, "report": ecology.Calculate(versions, cfg.Settings, now), "history": history,
		"users": users, "alerts": alerts, "confirmed": confirmed, "suspicious_transfers": suspect, "postgres_bytes": pgBytes,
		"nodes": counts.Records[0].Values[0], "edges": counts.Records[0].Values[1]}
	if strings.HasSuffix(c.FullPath(), "/export") {
		c.Header("Content-Disposition", "attachment; filename=ecology.json")
		c.IndentedJSON(200, out)
		return
	}
	c.JSON(200, out)
}
