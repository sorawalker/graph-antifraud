package app

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/auth"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
)

type metadata struct {
	Name       string `json:"name"`
	Category   string `json:"category"`
	Department string `json:"department"`
}

func (m metadata) valid() bool {
	for _, s := range []string{m.Name, m.Department} {
		if strings.TrimSpace(s) == "" || utf8.RuneCountInString(s) > 120 || strings.IndexFunc(s, unicode.IsControl) >= 0 {
			return false
		}
	}
	return slices.Contains([]string{"training", "p2p", "business"}, m.Category)
}

func (s *Server) readVersion(c *gin.Context) {
	v, data, err := s.read(c)
	if err != nil {
		fail(c, err)
		return
	}
	result, err := dataset.Parse(data, v.Format)
	respond(c, 200, result, err)
}

func (s *Server) source(c *gin.Context) {
	v, data, err := s.read(c)
	if err != nil {
		fail(c, err)
		return
	}
	c.Header("Content-Disposition", "attachment; filename="+v.ID+"."+v.Format)
	c.Data(200, "application/octet-stream", data)
}

func (s *Server) sample(c *gin.Context) {
	seed, err := strconv.ParseInt(c.DefaultQuery("seed", "42"), 10, 64)
	groups, err2 := strconv.Atoi(c.DefaultQuery("groups", "4"))
	if err != nil || err2 != nil || groups < 1 || groups > dataset.MaxGroups {
		fail(c, invalid("Задайте целое начальное значение и от 1 до 120 групп"))
		return
	}
	format := c.DefaultQuery("format", "json")
	rows, _ := dataset.Generate(seed, groups, c.Query("dirty") == "true")
	var data []byte
	switch format {
	case "csv":
		data, err = dataset.CSV(rows)
	case "json":
		data, err = json.Marshal(rows)
	default:
		fail(c, invalid("Выберите формат CSV или JSON"))
		return
	}
	if err != nil {
		fail(c, err)
		return
	}
	c.Header("Content-Disposition", "attachment; filename=transfers."+format)
	c.Data(200, "application/octet-stream", data)
}

func (s *Server) upload(c *gin.Context) {
	header, err := c.FormFile("file")
	if err != nil || header.Size == 0 || header.Size > maxFile {
		fail(c, invalid("Прикрепите непустой CSV или JSON объёмом до 5 МБ"))
		return
	}
	format := strings.ToLower(strings.TrimPrefix(filepath.Ext(header.Filename), "."))
	meta := metadata{
		Name:       strings.TrimSpace(c.DefaultPostForm("name", header.Filename)),
		Category:   c.DefaultPostForm("category", "training"),
		Department: strings.TrimSpace(c.DefaultPostForm("department", "Аналитика")),
	}
	kind := c.DefaultPostForm("kind", "original")
	if !meta.valid() || !slices.Contains([]string{"original", "derived", "backup"}, kind) {
		fail(c, invalid("Укажите название, подразделение, категорию и вид копии"))
		return
	}
	parent := c.PostForm("parent_id")
	if parent != "" && !uuid.MatchString(parent) {
		fail(c, invalid("Некорректная исходная версия"))
		return
	}
	f, err := header.Open()
	if err != nil {
		fail(c, err)
		return
	}
	defer func() { _ = f.Close() }()
	data, err := io.ReadAll(f)
	if err != nil {
		fail(c, err)
		return
	}
	s.create(c, meta, kind, format, parent, data, "version.import", "")
}

func compressedSize(data []byte) (int64, error) {
	var b bytes.Buffer
	writer := gzip.NewWriter(&b)
	if _, err := writer.Write(data); err != nil {
		return 0, err
	}
	if err := writer.Close(); err != nil {
		return 0, err
	}
	return int64(b.Len()), nil
}

func (s *Server) create(c *gin.Context, m metadata, kind, format, parent string, data []byte, action, transferID string) {
	started := time.Now()
	parsed, err := dataset.Parse(data, format)
	if err != nil {
		fail(c, invalid(err.Error()))
		return
	}
	if action == "version.import" && parsed.Quality.Total == 0 {
		fail(c, invalid("В файле нет операций"))
		return
	}
	if action != "version.import" && parsed.Quality.Total != parsed.Quality.Valid {
		fail(c, invalid("Изменения не прошли проверку. "+parsed.Issues[0].Reason))
		return
	}
	compressed, err := compressedSize(data)
	if err != nil {
		fail(c, err)
		return
	}
	ctx := c.Request.Context()
	// The reservation survives a crash between the filesystem, graph and catalogue commits.
	var id string
	if err := s.DB.QueryRow(ctx, "INSERT INTO garbage(id) VALUES(gen_random_uuid()) RETURNING id::text").Scan(&id); err != nil {
		fail(c, err)
		return
	}
	err = s.write(ctx, func(tx pgx.Tx) error {
		if _, err := tx.Exec(ctx, "DELETE FROM garbage WHERE id=$1", id); err != nil {
			return err
		}
		series := id
		revision := 1
		if parent != "" {
			var archived bool
			if err := tx.QueryRow(ctx, `SELECT series::text, archived_at IS NOT NULL FROM versions WHERE id=$1 FOR UPDATE`, parent).Scan(&series, &archived); err != nil {
				return err
			}
			if archived {
				return conflict("Архивная версия доступна только для чтения")
			}
		}
		// Numbers of removed revisions remain reserved, including after a restore.
		if err := tx.QueryRow(ctx, `INSERT INTO series(id,last_revision)
   SELECT $1, COALESCE(max(revision),0)+1 FROM versions WHERE series=$1
   ON CONFLICT(id) DO UPDATE SET last_revision=series.last_revision+1
   RETURNING last_revision`, series).Scan(&revision); err != nil {
			return err
		}
		if err := s.Vault.Write("sources/"+id, data); err != nil {
			return err
		}
		if err := analysis.Project(ctx, s.Graph, id, parsed.Transfers); err != nil {
			return err
		}
		_, err := tx.Exec(ctx, `INSERT INTO versions(id,series,revision,name,format,category,department,kind,owner_id,
   bytes,compressed_bytes,sha256,quality,issues,import_us)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
			id, series, revision, m.Name, format, m.Category, m.Department, kind, auth.Current(c).ID,
			len(data), compressed, fmt.Sprintf("%x", sha256.Sum256(data)), parsed.Quality, parsed.Issues, time.Since(started).Microseconds())
		if err != nil {
			return err
		}
		detail := fmt.Sprintf("%s · v%d · %s", m.Name, revision, id)
		if transferID != "" {
			detail += " · " + transferID
		}
		if err := record(c, tx, action, detail); err != nil {
			return err
		}
		return snapshot(ctx, tx)
	})
	if err != nil {
		s.cleanup(id)
		fail(c, err)
		return
	}
	s.respondVersion(c, id, 201)
}

func (s *Server) mutate(c *gin.Context) {
	ctx := c.Request.Context()
	parent := c.Param("id")
	v, err := version(ctx, s.DB, parent)
	if err != nil {
		fail(c, err)
		return
	}
	if v.ArchivedAt != nil {
		fail(c, conflict("Сначала верните версию из архива"))
		return
	}
	raw, err := s.Vault.Read("sources/" + parent)
	if err != nil {
		fail(c, err)
		return
	}
	result, err := dataset.Parse(raw, v.Format)
	if err != nil {
		fail(c, err)
		return
	}
	if result.Quality.Total != result.Quality.Valid && c.Query("valid_only") != "true" {
		fail(c, conflict("Подтвердите создание новой версии только из прошедших проверку операций"))
		return
	}
	var transfer dataset.Transfer
	if c.Request.Method != http.MethodDelete && c.ShouldBindJSON(&transfer) != nil {
		fail(c, invalid("Проверьте сумму в минимальных единицах и дату с часовым поясом"))
		return
	}
	rows := result.Transfers
	id := c.Param("transfer")
	action := "transfer.add"
	if c.Request.Method == http.MethodPost {
		rows = append(rows, transfer)
		id = transfer.ID
	} else {
		idx := slices.IndexFunc(rows, func(t dataset.Transfer) bool { return t.ID == id })
		if idx < 0 {
			fail(c, pgx.ErrNoRows)
			return
		}
		if c.Request.Method == http.MethodDelete {
			rows = slices.Delete(rows, idx, idx+1)
			action = "transfer.remove"
		} else {
			if transfer.ID != id {
				fail(c, invalid("Идентификатор операции нельзя изменить"))
				return
			}
			rows[idx] = transfer
			action = "transfer.edit"
		}
	}
	data, err := json.Marshal(rows)
	if err != nil {
		fail(c, err)
		return
	}
	if len(data) > maxFile {
		fail(c, invalid("Новая версия превышает 5 МБ"))
		return
	}
	s.create(c, metadata{v.Name, v.Category, v.Department}, "derived", "json", parent, data, action, id)
}

func (s *Server) editMetadata(c *gin.Context) {
	var m metadata
	if c.ShouldBindJSON(&m) != nil || !m.valid() {
		fail(c, invalid("Проверьте название, категорию и подразделение"))
		return
	}
	id := c.Param("id")
	ctx := c.Request.Context()
	err := s.write(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `UPDATE versions SET name=$2,category=$3,department=$4,modified_at=now()
   WHERE id=$1 AND archived_at IS NULL`, id, m.Name, m.Category, m.Department)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return conflict("Версия не найдена или находится в архиве")
		}
		if err := record(c, tx, "version.edit", id+" · "+m.Name+" · "+m.Department+" · "+m.Category); err != nil {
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

func (s *Server) cleanup(id string) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := s.write(ctx, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, "DELETE FROM garbage WHERE id=$1 AND NOT EXISTS (SELECT FROM versions WHERE id=$1)", id)
		if err != nil || tag.RowsAffected() == 0 {
			return err
		}
		if err := analysis.DeleteVersion(ctx, s.Graph, id); err != nil {
			return err
		}
		return s.Vault.Remove("sources/" + id)
	}); err != nil {
		log.Printf("cleanup %s: %v", id, err)
	}
}
