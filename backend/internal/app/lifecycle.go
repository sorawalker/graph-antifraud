package app

import (
	"context"
	"fmt"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

func (s *Server) archiveVersion(c *gin.Context) {
	var request struct {
		Archived *bool `json:"archived"`
	}
	if c.ShouldBindJSON(&request) != nil || request.Archived == nil {
		fail(c, invalid("Укажите действие с архивом"))
		return
	}
	id, ctx := c.Param("id"), c.Request.Context()
	err := s.write(ctx, func(tx pgx.Tx) error {
		var name string
		err := tx.QueryRow(ctx, `UPDATE versions SET archived_at=CASE WHEN $2 THEN now() END,
   accessed_at=CASE WHEN $2 THEN accessed_at ELSE now() END,modified_at=now()
   WHERE id=$1 RETURNING name`, id, *request.Archived).Scan(&name)
		if err != nil {
			return err
		}
		action := "version.archive"
		if !*request.Archived {
			action = "version.unarchive"
		}
		if err := record(c, tx, action, name+" · "+id); err != nil {
			return err
		}
		return snapshot(ctx, tx)
	})
	if err != nil {
		fail(c, err)
		return
	}
	s.respondVersion(c, id, 200)
}

func (s *Server) removeVersion(c *gin.Context) {
	var request struct {
		Confirm bool `json:"confirm"`
	}
	if c.ShouldBindJSON(&request) != nil || !request.Confirm {
		fail(c, invalid("Подтвердите удаление версии и её результатов"))
		return
	}
	ctx, id := c.Request.Context(), c.Param("id")
	err := s.write(ctx, func(tx pgx.Tx) error {
		var archived, pending bool
		var name string
		if err := tx.QueryRow(ctx, "SELECT name,archived_at IS NOT NULL FROM versions WHERE id=$1 FOR UPDATE", id).Scan(&name, &archived); err != nil {
			return err
		}
		if !archived {
			return conflict("Перед удалением переместите версию в архив")
		}
		if err := tx.QueryRow(ctx, "SELECT EXISTS(SELECT FROM runs WHERE version_id=$1 AND status IN ('queued','running'))", id).Scan(&pending); err != nil {
			return err
		}
		if pending {
			return conflict("Дождитесь окончания анализа")
		}
		if _, err := tx.Exec(ctx, "INSERT INTO garbage(id) VALUES ($1)", id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, "DELETE FROM versions WHERE id=$1", id); err != nil {
			return err
		}
		if err := record(c, tx, "version.delete", name+" · "+id); err != nil {
			return err
		}
		return snapshot(ctx, tx)
	})
	if err != nil {
		fail(c, err)
		return
	}
	s.cleanup(id)
	c.Status(204)
}

// Maintain archives inactive versions. Only an explicit administrator request can delete them.
func (s *Server) Maintain(ctx context.Context) error {
	if err := s.write(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "DELETE FROM sessions WHERE expires_at<=now()"); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `WITH moved AS (
   UPDATE versions AS v SET archived_at=now(),modified_at=now()
   FROM policies p WHERE v.category=p.id AND v.archived_at IS NULL
   AND v.accessed_at<=now()-make_interval(days=>p.archive_days)
   RETURNING v.id,v.name)
   INSERT INTO audit(action,detail) SELECT 'version.auto_archive',name||' · '||id::text FROM moved`)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		return snapshot(ctx, tx)
	}); err != nil {
		return fmt.Errorf("archive stale versions: %w", err)
	}
	rows, err := s.DB.Query(ctx, `SELECT id::text FROM garbage WHERE created_at<now()-interval '5 minutes'`)
	if err != nil {
		return err
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, id := range ids {
		s.cleanup(id)
	}
	// A graph commit can survive a failed PostgreSQL commit. Only terminal failures are safe to reconcile.
	rows, err = s.DB.Query(ctx, "SELECT id::text FROM runs WHERE status='failed'")
	if err != nil {
		return err
	}
	failed, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil || len(failed) == 0 {
		return err
	}
	_, err = neo4j.ExecuteQuery(ctx, s.Graph, "MATCH (a:Alert) WHERE a.run_id IN $ids DETACH DELETE a", map[string]any{"ids": failed}, neo4j.EagerResultTransformer)
	return err
}

func (s *Server) editSettings(c *gin.Context) {
	var cfg settings
	if c.ShouldBindJSON(&cfg) != nil || cfg.DarkDays < 1 || cfg.DarkDays > 36500 ||
		cfg.RubPerGB < 0 || cfg.KWhPerGB < 0 || cfg.RubPerGB > 1e9 || cfg.KWhPerGB > 1e9 || len(cfg.Policies) != 3 {
		fail(c, invalid("Укажите неотрицательные тарифы, срок от 1 до 36 500 дней и три правила хранения"))
		return
	}
	seen := map[string]bool{}
	for _, p := range cfg.Policies {
		if seen[p.ID] || p.ArchiveDays < 1 || p.DeleteDays < p.ArchiveDays || p.DeleteDays > 36500 {
			fail(c, invalid("Срок хранения должен быть не короче срока до архивации и не больше 36 500 дней"))
			return
		}
		seen[p.ID] = true
	}
	ctx := c.Request.Context()
	err := s.write(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, `UPDATE settings SET dark_days=$1,rub_per_gb=$2,kwh_per_gb=$3 WHERE id=1`, cfg.DarkDays, cfg.RubPerGB, cfg.KWhPerGB); err != nil {
			return err
		}
		for _, p := range cfg.Policies {
			tag, err := tx.Exec(ctx, `UPDATE policies SET archive_days=$2,delete_days=$3 WHERE id=$1`, p.ID, p.ArchiveDays, p.DeleteDays)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 1 {
				return invalid("Неизвестная категория")
			}
		}
		if err := record(c, tx, "settings.update", fmt.Sprint(cfg)); err != nil {
			return err
		}
		return snapshot(ctx, tx)
	})
	if err != nil {
		fail(c, err)
		return
	}
	respond(c, 200, cfg, s.Maintain(ctx))
}

func (s *Server) settings(c *gin.Context) {
	cfg, err := readSettings(c.Request.Context(), s.DB)
	respond(c, 200, cfg, err)
}

type policy struct {
	ID          string `json:"id"`
	ArchiveDays int    `json:"archive_days"`
	DeleteDays  int    `json:"delete_days"`
}

func readSettings(ctx context.Context, db store.Queryer) (settings, error) {
	var cfg settings
	rows, err := db.Query(ctx, `SELECT dark_days,rub_per_gb::float8,kwh_per_gb::float8,
 (SELECT json_agg(p ORDER BY id) FROM policies p) FROM settings WHERE id=1`)
	if err != nil {
		return cfg, err
	}
	defer rows.Close()
	if !rows.Next() {
		if rows.Err() != nil {
			return cfg, rows.Err()
		}
		return cfg, pgx.ErrNoRows
	}
	err = rows.Scan(&cfg.DarkDays, &cfg.RubPerGB, &cfg.KWhPerGB, &cfg.Policies)
	return cfg, err
}
