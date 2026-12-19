package app

import (
	"fmt"
	"log"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/sorawalker/graph-antifraud/backend/internal/archive"
)

func (s *Server) backups(c *gin.Context) {
	list, err := archive.List(s.Vault)
	if err != nil {
		log.Printf("read backups: %v", err)
		fail(c, conflict("Не удалось проверить копии. Проверьте ключ и целостность файлов"))
		return
	}
	respond(c, 200, list, nil)
}

func (s *Server) backup(c *gin.Context) {
	var request struct {
		Kind string `json:"kind"`
	}
	if c.ShouldBindJSON(&request) != nil || (request.Kind != "full" && request.Kind != "incremental") {
		fail(c, invalid("Выберите вид резервной копии"))
		return
	}
	ctx := c.Request.Context()
	manifest, err := archive.Create(ctx, s.Connections, s.Vault, request.Kind)
	if err != nil {
		log.Printf("create backup: %v", err)
		fail(c, conflict("Не удалось создать копию. Дождитесь окончания анализа и проверьте наличие целой базовой копии для инкремента"))
		return
	}
	err = s.write(ctx, func(tx pgx.Tx) error { return record(c, tx, "backup."+manifest.Kind, manifest.ID) })
	respond(c, 201, manifest, err)
}

func (s *Server) restore(c *gin.Context) {
	ctx, id := c.Request.Context(), c.Param("id")
	report, err := archive.Restore(ctx, s.Connections, s.Vault, id)
	if err != nil {
		log.Printf("restore failed: %v", err)
		fail(c, conflict("Проверка восстановления не пройдена. Проверьте доступность хранилищ, ключ и целостность цепочки копий"))
		return
	}
	err = s.write(ctx, func(tx pgx.Tx) error {
		return record(c, tx, "backup.verify", fmt.Sprintf("%s · %d версий · %d переводов · %d сигналов", id, report.Versions, report.Transfers, report.Alerts))
	})
	respond(c, 200, report, err)
}
