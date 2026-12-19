package ecology

import (
	"encoding/json"
	"math"
	"testing"
	"time"

	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

func TestCalculateCatalog(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	dates := func(days int) time.Time { return now.AddDate(0, 0, -days) }
	base := store.Version{
		ID: "first", Format: "csv", Category: "p2p", Department: "operations", Kind: "original",
		SHA256: "same", Bytes: 1_000_000_000, CompressedBytes: 500_000_000,
		Quality:   dataset.Quality{Total: 10, Valid: 7, Duplicates: 2, Invalid: 1},
		CreatedAt: dates(100), AccessedAt: dates(40), ArchiveDays: 30, DeleteDays: 120,
	}
	copyOfBase := base
	copyOfBase.ID = "copy"
	copyOfBase.Kind = "backup"
	copyOfBase.CreatedAt = dates(90)
	copyOfBase.AccessedAt = dates(2)
	copyOfBase.DeleteDays = 90
	fresh := store.Version{
		ID: "fresh", Format: "json", Category: "p2p", Department: "analytics", Kind: "derived",
		SHA256: "distinct", Bytes: 2_000_000_000, CompressedBytes: 1_000_000_000,
		Quality:   dataset.Quality{Total: 20, Valid: 17, Missing: 2, Conflict: 1},
		CreatedAt: dates(10), AccessedAt: dates(8), ArchiveDays: 30, DeleteDays: 120,
	}
	result := Calculate([]store.Version{fresh, copyOfBase, base}, Settings{DarkDays: 40, RubPerGB: 8, KWhPerGB: 2}, now)
	if result.Objects != 3 || result.Bytes != 4_000_000_000 || result.CompressedBytes != 2_000_000_000 {
		t.Fatalf("unexpected volume: %+v", result)
	}
	if len(result.ByType) != 2 || result.ByType[0].Name != "csv" || result.ByType[0].Objects != 2 ||
		len(result.ByCategory) != 1 || len(result.ByDepartment) != 2 || len(result.ByKind) != 3 {
		t.Fatalf("unexpected breakdowns: %+v", result)
	}
	closeTo(t, result.Redundancy, .3)
	closeTo(t, result.FileDuplicateShare, 1.0/3)
	closeTo(t, result.OperationDuplicateShare, .1)
	closeTo(t, result.BackupShare, 1.0/3)
	closeTo(t, result.DerivedShare, 1.0/3)
	closeTo(t, *result.CompressionRatio, 2)
	closeTo(t, result.Stale, 1.0/3)
	closeTo(t, result.ExpiredShare, 1.0/3)
	closeTo(t, result.AvgAgeDays, 200.0/3)
	closeTo(t, result.MaxAgeDays, 100)
	closeTo(t, result.Defects, .125)
	closeTo(t, result.MissingShare, .05)
	closeTo(t, result.InvalidShare, .05)
	closeTo(t, result.ConflictShare, .025)
	closeTo(t, *result.Score, 100*(1-.3*.3-.2/3-.5*.125))
	if result.Quality.Total != 40 || result.Quality.Duplicates != 4 {
		t.Fatalf("unexpected quality: %+v", result.Quality)
	}
	if len(result.DeleteCandidates) != 1 || result.DeleteCandidates[0].ID != "copy" ||
		len(result.ArchiveCandidates) != 1 || result.ArchiveCandidates[0].ID != "first" {
		t.Fatalf("unexpected retention candidates: %+v", result)
	}
	if result.PotentialSavings.Bytes != 1_500_000_000 || result.RedundantCost.Bytes != 1_200_000_000 ||
		result.StaleCost.Bytes != 1_000_000_000 {
		t.Fatalf("unexpected estimates: %+v", result)
	}
	closeTo(t, result.PotentialSavings.RubPerMonth, 12)
	closeTo(t, result.PotentialSavings.KWhPerMonth, 3)
	closeTo(t, result.TotalCost.RubPerMonth, 32)
	if _, err := json.Marshal(result); err != nil {
		t.Fatal(err)
	}
}

func TestEmptyCatalogAndWeights(t *testing.T) {
	r := Calculate(nil, Settings{}, time.Time{})
	if r.Score != nil || r.CompressionRatio != nil || r.Objects != 0 || r.Recommendations == nil {
		t.Fatalf("unexpected empty report: %+v", r)
	}
	closeTo(t, Index(.6, .1, .2, [3]float64{.3, .2, .5}), 70)
	closeTo(t, Index(.6, .1, .2, [3]float64{.6, .2, .2}), 58)
	closeTo(t, Index(.6, .1, .2, [3]float64{.1, .2, .7}), 78)
}

func TestRetainOnlyOneRecommendationPerVersion(t *testing.T) {
	now := time.Now()
	created := now.AddDate(0, 0, -60)
	version := store.Version{
		ID: "version", Bytes: 1_000, CompressedBytes: 800, CreatedAt: created, AccessedAt: created,
		ArchiveDays: 30, DeleteDays: 60, Quality: dataset.Quality{Total: 10, Duplicates: 3},
	}
	r := Calculate([]store.Version{version}, Settings{DarkDays: 30}, now)
	closeTo(t, r.Redundancy, .3)
	if len(r.DeleteCandidates) != 1 || len(r.ArchiveCandidates) != 0 || r.PotentialSavings.Bytes != 1_000 {
		t.Fatalf("overlapping or missing recommendations: %+v", r)
	}
}

func TestDuplicateEmptyFilesAndExistingArchive(t *testing.T) {
	now := time.Date(2026, 12, 19, 12, 0, 0, 0, time.UTC)
	archivedAt := now.AddDate(0, 0, -10)
	original := store.Version{
		ID: "original", SHA256: "empty", Bytes: 100, CompressedBytes: 120,
		CreatedAt: now.AddDate(0, 0, -70), ArchivedAt: &archivedAt, ArchiveDays: 30, DeleteDays: 120,
	}
	copyOfOriginal := original
	copyOfOriginal.ID = "copy"
	copyOfOriginal.CreatedAt = now.AddDate(0, 0, -60)
	copyOfOriginal.ArchivedAt = nil
	result := Calculate([]store.Version{copyOfOriginal, original}, Settings{DarkDays: 30}, now)
	closeTo(t, result.Redundancy, .5)
	closeTo(t, result.OperationDuplicateShare, 0)
	closeTo(t, result.Defects, 0)
	closeTo(t, result.Stale, 1)
	if len(result.ArchiveCandidates) != 1 || result.ArchiveCandidates[0].ID != "copy" ||
		result.PotentialSavings.Bytes != 0 || result.RedundantCost.Bytes != 100 {
		t.Fatalf("unexpected archive savings for incompressible files: %+v", result)
	}
}

func closeTo(t *testing.T, got, want float64) {
	t.Helper()
	if math.Abs(got-want) > 1e-9 {
		t.Errorf("got %.10f, want %.10f", got, want)
	}
}

func TestReviewDuplicatesSeparatesProjectedSavings(t *testing.T) {
	now := time.Now()
	v := store.Version{ID: "first", SHA256: "a", Bytes: 200, Quality: dataset.Quality{Total: 10, Valid: 8, Duplicates: 2}, CreatedAt: now, AccessedAt: now}
	copyVersion := v
	copyVersion.ID = "second"
	r := Calculate([]store.Version{v, copyVersion}, Settings{RubPerGB: 1}, now)
	if len(r.Recommendations) != 1 {
		t.Fatalf("recommendations: %+v", r.Recommendations)
	}
	rec := r.Recommendations[0]
	if rec.Action != "review_duplicates" || rec.Savings.Bytes != 240 || rec.ScoreDelta == nil || math.Abs(*rec.ScoreDelta-18) > 1e-8 {
		t.Fatalf("deduplication forecast: %+v", rec)
	}
}
