package app

import (
	"encoding/json"
	"fmt"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/auth"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
)

func (s *Server) startRun(c *gin.Context) {
	p := analysis.DefaultParams()
	if c.ShouldBindJSON(&p) != nil || p.Validate() != nil {
		fail(c, invalid("Проверьте параметры. Окно 1–1440 минут, отклонение 0–50 %, число клиентов 3–20"))
		return
	}
	id, ctx := c.Param("id"), c.Request.Context()
	var run string
	err := s.write(ctx, func(tx pgx.Tx) error {
		var archived bool
		var count int
		if err := tx.QueryRow(ctx, `SELECT archived_at IS NOT NULL, (quality->>'valid')::int FROM versions WHERE id=$1 FOR UPDATE`, id).Scan(&archived, &count); err != nil {
			return err
		}
		if archived {
			return conflict("Архивную версию нужно вернуть в работу")
		}
		if count == 0 {
			return conflict("Для анализа нужны корректные операции")
		}
		if err := tx.QueryRow(ctx, `INSERT INTO runs(version_id,user_id,rule_version,params)
    VALUES($1,$2,'v1',$3) RETURNING id::text`, id, auth.Current(c).ID, p).Scan(&run); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "INSERT INTO outbox(run_id) VALUES($1)", run); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "UPDATE versions SET accessed_at=now() WHERE id=$1", id); err != nil {
			return err
		}
		return record(c, tx, "analysis.request", id+" · "+run)
	})
	respond(c, 202, gin.H{"id": run, "status": "queued"}, err)
}

const runQuery = `SELECT to_jsonb(r) || jsonb_build_object('name',v.name,'revision',v.revision,'user',u.login,
 'alert_count',(SELECT count(*) FROM alerts WHERE run_id=r.id))
 FROM runs r JOIN versions v ON v.id=r.version_id JOIN users u ON u.id=r.user_id`

func (s *Server) runs(c *gin.Context) {
	rowsJSON(c, s.DB, runQuery+" ORDER BY r.created_at DESC")
}
func (s *Server) run(c *gin.Context) {
	var row json.RawMessage
	err := s.DB.QueryRow(c.Request.Context(), runQuery+" WHERE r.id=$1", c.Param("id")).Scan(&row)
	respond(c, 200, row, err)
}

const alertQuery = `SELECT to_jsonb(a) || jsonb_build_object('name',v.name,'revision',v.revision,
 'version_id',v.id,'created_at',r.created_at,'params',r.params)
 FROM alerts a JOIN runs r ON r.id=a.run_id JOIN versions v ON v.id=r.version_id`

func (s *Server) alerts(c *gin.Context) {
	rowsJSON(c, s.DB, alertQuery+" WHERE ($1='' OR r.id::text=$1) ORDER BY r.created_at DESC, a.rule, a.id", c.Query("run_id"))
}

func (s *Server) alert(c *gin.Context) {
	var details json.RawMessage
	ctx := c.Request.Context()
	if err := s.DB.QueryRow(ctx, alertQuery+" WHERE a.id=$1", c.Param("id")).Scan(&details); err != nil {
		fail(c, err)
		return
	}
	var alert struct {
		VersionID string   `json:"version_id"`
		IDs       []string `json:"ids"`
	}
	if err := json.Unmarshal(details, &alert); err != nil {
		fail(c, err)
		return
	}
	v, err := version(ctx, s.DB, alert.VersionID)
	if err != nil {
		fail(c, err)
		return
	}
	data, err := s.Vault.Read("sources/" + v.ID)
	if err != nil {
		fail(c, err)
		return
	}
	parsed, err := dataset.Parse(data, v.Format)
	if err != nil {
		fail(c, err)
		return
	}
	byID := make(map[string]dataset.Transfer, len(parsed.Transfers))
	for _, t := range parsed.Transfers {
		byID[t.ID] = t
	}
	evidence := make([]dataset.Transfer, 0, len(alert.IDs))
	for _, id := range alert.IDs {
		transfer, ok := byID[id]
		if !ok {
			fail(c, fmt.Errorf("missing evidence for %s", id))
			return
		}
		evidence = append(evidence, transfer)
	}
	err = s.write(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "UPDATE versions SET accessed_at=now() WHERE id=$1", v.ID); err != nil {
			return err
		}
		return record(c, tx, "alert.read", c.Param("id"))
	})
	respond(c, 200, gin.H{"alert": details, "evidence": evidence}, err)
}

func (s *Server) decide(c *gin.Context) {
	var decision struct {
		Status string `json:"status"`
	}
	if c.ShouldBindJSON(&decision) != nil {
		fail(c, invalid("Выберите решение"))
		return
	}
	id, ctx := c.Param("id"), c.Request.Context()
	err := s.write(ctx, func(tx pgx.Tx) error {
		var status string
		if err := tx.QueryRow(ctx, "SELECT status FROM alerts WHERE id=$1 FOR UPDATE", id).Scan(&status); err != nil {
			return err
		}
		allowed := status == "new" && decision.Status == "review" || status == "review" && (decision.Status == "confirmed" || decision.Status == "rejected")
		if !allowed {
			return conflict("Такой переход статуса недоступен. Обновите список сигналов")
		}
		if _, err := tx.Exec(ctx, "UPDATE alerts SET status=$2,updated_at=now() WHERE id=$1", id, decision.Status); err != nil {
			return err
		}
		return record(c, tx, "alert.decision", id+" · "+status+" → "+decision.Status)
	})
	respond(c, 200, decision, err)
}
