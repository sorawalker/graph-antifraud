package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"os"
	"regexp"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/sorawalker/graph-antifraud/backend/internal/auth"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

type Server struct {
	*store.Connections
	Vault *store.Vault
}

const maxFile = 5 << 20

func (s *Server) Router() *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())
	protection := http.NewCrossOriginProtection()
	r.Use(func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Header("X-Content-Type-Options", "nosniff")
		if err := protection.Check(c.Request); err != nil {
			c.AbortWithStatusJSON(403, gin.H{"error": "Отправьте запрос со страницы приложения"})
			return
		}
		limit := int64(32 << 10)
		if c.Request.Method == "POST" && c.Request.URL.Path == "/api/versions" {
			limit = maxFile + 64<<10
		}
		if c.Request.ContentLength > limit {
			c.AbortWithStatusJSON(413, gin.H{"error": "Запрос слишком большой. Ограничение для файла — 5 МБ"})
			return
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, limit)
		ctx, cancel := context.WithTimeout(c.Request.Context(), 2*time.Minute)
		defer cancel()
		c.Request = c.Request.WithContext(ctx)
		c.Next()
	})
	r.NoRoute(func(c *gin.Context) { c.JSON(404, gin.H{"error": "Адрес не найден"}) })
	api := r.Group("/api")
	api.GET("/health", func(c *gin.Context) { c.JSON(200, gin.H{"status": "ok"}) })
	auth.Register(api, s.DB)
	read := api.Group("", auth.Require(s.DB))
	edit := api.Group("", auth.Require(s.DB, "admin", "analyst"))
	admin := api.Group("", auth.Require(s.DB, "admin"))
	inspect := api.Group("", auth.Require(s.DB, "admin", "auditor"))
	read.GET("/author", func(c *gin.Context) {
		c.JSON(200, gin.H{
			"name": os.Getenv("AUTHOR_NAME"), "group": os.Getenv("AUTHOR_GROUP"),
			"university": os.Getenv("AUTHOR_UNIVERSITY"), "contact": os.Getenv("AUTHOR_CONTACT"),
			"experience": os.Getenv("AUTHOR_EXPERIENCE"), "started": os.Getenv("AUTHOR_STARTED"),
			"finished": os.Getenv("AUTHOR_FINISHED"),
		})
	})
	read.GET("/versions", s.versions)
	read.GET("/versions/:id", s.readVersion)
	edit.GET("/versions/:id/source", s.source)
	edit.GET("/sample", s.sample)
	edit.POST("/versions", s.upload)
	edit.PATCH("/versions/:id", s.editMetadata)
	edit.POST("/versions/:id/transfers", s.mutate)
	edit.PUT("/versions/:id/transfers/:transfer", s.mutate)
	edit.DELETE("/versions/:id/transfers/:transfer", s.mutate)
	admin.POST("/versions/:id/archive", s.archiveVersion)
	admin.DELETE("/versions/:id", s.removeVersion)
	inspect.GET("/audit", s.audit)
	read.GET("/dashboard", s.dashboard)
	read.GET("/dashboard/export", s.dashboard)
	read.GET("/settings", s.settings)
	admin.PUT("/settings", s.editSettings)
	edit.POST("/versions/:id/runs", s.startRun)
	read.GET("/runs", s.runs)
	read.GET("/runs/:id", s.run)
	read.GET("/alerts", s.alerts)
	read.GET("/alerts/:id", s.alert)
	edit.PATCH("/alerts/:id", s.decide)
	admin.GET("/backups", s.backups)
	admin.POST("/backups", s.backup)
	admin.POST("/backups/:id/restore", s.restore)
	return r
}

type refusal struct {
	code    int
	message string
}

func (e refusal) Error() string     { return e.message }
func invalid(message string) error  { return refusal{400, message} }
func conflict(message string) error { return refusal{409, message} }

func fail(c *gin.Context, err error) {
	var reject refusal
	var dbErr *pgconn.PgError
	switch {
	case errors.As(err, &reject):
	case errors.Is(err, pgx.ErrNoRows):
		reject = refusal{404, "Запись не найдена"}
	case errors.As(err, &dbErr) && dbErr.Code == "22P02":
		reject = refusal{400, "Некорректный идентификатор или формат данных"}
	case errors.As(err, &dbErr) && dbErr.Code == "23505":
		reject = refusal{409, "Запись уже существует. Обновите список"}
	default:
		log.Printf("%s: %v", c.FullPath(), err)
		reject = refusal{503, "Не удалось выполнить операцию. Проверьте доступность хранилищ и повторите попытку"}
	}
	c.JSON(reject.code, gin.H{"error": reject.message})
}

var uuid = regexp.MustCompile("^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$")

func (s *Server) write(ctx context.Context, fn func(pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, s.DB, func(tx pgx.Tx) error {
		// Backup takes the exclusive lock before reading the catalogue and its source files.
		if _, err := tx.Exec(ctx, "SELECT pg_advisory_xact_lock_shared(16308)"); err != nil {
			return err
		}
		return fn(tx)
	})
}

func respond(c *gin.Context, status int, data any, err error) {
	if err != nil {
		fail(c, err)
		return
	}
	c.JSON(status, data)
}

func rowsJSON(c *gin.Context, db store.Queryer, query string, args ...any) {
	rows, err := db.Query(c.Request.Context(), query, args...)
	if err != nil {
		fail(c, err)
		return
	}
	records, err := pgx.CollectRows(rows, pgx.RowTo[json.RawMessage])
	respond(c, 200, records, err)
}

func (s *Server) audit(c *gin.Context) {
	rowsJSON(c, s.DB, `SELECT json_build_object('id',a.id,'user',COALESCE(u.login,'Система'),
 'action',action,'detail',detail,'created_at',a.created_at)
 FROM audit a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC`)
}

func (s *Server) versions(c *gin.Context) {
	versions, err := store.Versions(c.Request.Context(), s.DB)
	respond(c, 200, versions, err)
}

func version(ctx context.Context, db store.Queryer, id string) (store.Version, error) {
	if !uuid.MatchString(id) {
		return store.Version{}, invalid("Некорректный идентификатор версии")
	}
	versions, err := store.Versions(ctx, db)
	if err != nil {
		return store.Version{}, err
	}
	for _, v := range versions {
		if v.ID == id {
			return v, nil
		}
	}
	return store.Version{}, pgx.ErrNoRows
}

func (s *Server) respondVersion(c *gin.Context, id string, status int) {
	v, err := version(c.Request.Context(), s.DB, id)
	respond(c, status, v, err)
}

func record(c *gin.Context, tx pgx.Tx, action, detail string) error {
	return store.Audit(c.Request.Context(), tx, auth.Current(c).ID, action, detail)
}

func (s *Server) read(c *gin.Context) (store.Version, []byte, error) {
	ctx := c.Request.Context()
	v, err := version(ctx, s.DB, c.Param("id"))
	if err != nil {
		return v, nil, err
	}
	data, err := s.Vault.Read("sources/" + v.ID)
	if err != nil {
		return v, nil, fmt.Errorf("read version %s: %w", v.ID, err)
	}
	err = s.write(ctx, func(tx pgx.Tx) error {
		res, err := tx.Exec(ctx, "UPDATE versions SET accessed_at=now() WHERE id=$1", v.ID)
		if err != nil {
			return err
		}
		if res.RowsAffected() == 0 {
			return pgx.ErrNoRows
		}
		return record(c, tx, "version.read", v.ID)
	})
	return v, data, err
}
