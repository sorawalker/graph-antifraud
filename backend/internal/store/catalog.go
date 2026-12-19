package store

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
)

type Queryer interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}

type Version struct {
	ID              string          `json:"id"`
	Series          string          `json:"series"`
	Revision        int             `json:"revision"`
	Name            string          `json:"name"`
	Format          string          `json:"format"`
	Category        string          `json:"category"`
	Department      string          `json:"department"`
	Kind            string          `json:"kind"`
	Owner           string          `json:"owner"`
	CreatedAt       time.Time       `json:"created_at"`
	ModifiedAt      time.Time       `json:"modified_at"`
	AccessedAt      time.Time       `json:"accessed_at"`
	ArchivedAt      *time.Time      `json:"archived_at"`
	Bytes           int64           `json:"bytes"`
	CompressedBytes int64           `json:"compressed_bytes"`
	SHA256          string          `json:"sha256"`
	Quality         dataset.Quality `json:"quality"`
	Issues          []dataset.Issue `json:"issues,omitempty"`
	ImportUS        int64           `json:"import_us"`
	DuplicateOf     string          `json:"duplicate_of,omitempty"`
	ArchiveDays     int             `json:"archive_days"`
	DeleteDays      int             `json:"delete_days"`
}

func Versions(ctx context.Context, db Queryer) ([]Version, error) {
	rows, err := db.Query(ctx, `SELECT v.id::text, v.series::text, v.revision, v.name, v.format, v.category,
 v.department, v.kind, u.login, v.created_at, v.modified_at, v.accessed_at, v.archived_at,
 v.bytes, v.compressed_bytes, v.sha256, v.quality, v.issues, v.import_us,
 COALESCE(NULLIF(first_value(v.id) OVER (PARTITION BY v.sha256 ORDER BY v.created_at,v.id),v.id)::text,''),
 p.archive_days,p.delete_days
 FROM versions v JOIN users u ON v.owner_id=u.id JOIN policies p ON v.category=p.id
 ORDER BY v.created_at DESC, v.id`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Version])
}
