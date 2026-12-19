// Package ecology calculates catalog metrics and estimates the effects of retention actions.
package ecology

import (
	"cmp"
	"math"
	"slices"
	"time"

	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

var defaultWeights = [3]float64{0.3, 0.2, 0.5}

type Settings struct {
	DarkDays int     `json:"dark_days"`
	RubPerGB float64 `json:"rub_per_gb"`
	KWhPerGB float64 `json:"kwh_per_gb"`
}

type Breakdown struct {
	Name    string `json:"name"`
	Objects int    `json:"objects"`
	Bytes   int64  `json:"bytes"`
}

type Estimate struct {
	Bytes       int64   `json:"bytes"`
	RubPerMonth float64 `json:"rub_per_month"`
	KWhPerMonth float64 `json:"kwh_per_month"`
}

type Candidate struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	AgeDays float64  `json:"age_days"`
	Savings Estimate `json:"savings"`
}

type Recommendation struct {
	Action     string   `json:"action"`
	Message    string   `json:"message"`
	Savings    Estimate `json:"savings"`
	ScoreDelta *float64 `json:"score_delta"`
}

type Report struct {
	Objects                 int              `json:"objects"`
	Bytes                   int64            `json:"bytes"`
	CompressedBytes         int64            `json:"compressed_bytes"`
	ByCategory              []Breakdown      `json:"by_category"`
	ByType                  []Breakdown      `json:"by_type"`
	ByDepartment            []Breakdown      `json:"by_department"`
	ByKind                  []Breakdown      `json:"by_kind"`
	Score                   *float64         `json:"score"`
	Redundancy              float64          `json:"redundancy"`
	Stale                   float64          `json:"stale"`
	Defects                 float64          `json:"defects"`
	FileDuplicateShare      float64          `json:"file_duplicate_share"`
	OperationDuplicateShare float64          `json:"operation_duplicate_share"`
	BackupShare             float64          `json:"backup_share"`
	DerivedShare            float64          `json:"derived_share"`
	CompressionRatio        *float64         `json:"compression_ratio"`
	AvgAgeDays              float64          `json:"avg_age_days"`
	MaxAgeDays              float64          `json:"max_age_days"`
	ExpiredShare            float64          `json:"expired_share"`
	Quality                 dataset.Quality  `json:"quality"`
	MissingShare            float64          `json:"missing_share"`
	InvalidShare            float64          `json:"invalid_share"`
	ConflictShare           float64          `json:"conflict_share"`
	TotalCost               Estimate         `json:"total_cost"`
	RedundantCost           Estimate         `json:"redundant_cost"`
	StaleCost               Estimate         `json:"stale_cost"`
	ArchiveCandidates       []Candidate      `json:"archive_candidates"`
	DeleteCandidates        []Candidate      `json:"delete_candidates"`
	ArchiveSavings          Estimate         `json:"archive_savings"`
	DeleteSavings           Estimate         `json:"delete_savings"`
	PotentialSavings        Estimate         `json:"potential_savings"`
	Recommendations         []Recommendation `json:"recommendations"`
}

// Index expects fractions and nonnegative weights totaling one, in redundancy, stale, defects order.
func Index(redundancy, stale, defects float64, weights [3]float64) float64 {
	penalty := weights[0]*redundancy + weights[1]*stale + weights[2]*defects
	return max(0, min(100, 100*(1-penalty)))
}

type catalogMetrics struct {
	hashes        map[string]bool
	quality       dataset.Quality
	objects       int
	staleObjects  int
	fileCopies    int
	effectiveRows int
	redundantRows int
}

func (m *catalogMetrics) add(version store.Version, stale bool) bool {
	m.objects++
	if stale {
		m.staleObjects++
	}
	q := version.Quality
	m.quality.Total += q.Total
	m.quality.Valid += q.Valid
	m.quality.Missing += q.Missing
	m.quality.Invalid += q.Invalid
	m.quality.Conflict += q.Conflict
	m.quality.Duplicates += q.Duplicates

	// Give empty files one unit so a full copy still contributes to redundancy.
	size := max(1, q.Total)
	m.effectiveRows += size
	fileCopy := version.SHA256 != "" && m.hashes[version.SHA256]
	if version.SHA256 != "" {
		m.hashes[version.SHA256] = true
	}
	if fileCopy {
		m.fileCopies++
		m.redundantRows += size
	} else {
		m.redundantRows += q.Duplicates
	}
	return fileCopy
}

func (m catalogMetrics) defects() float64 {
	return fraction(m.quality.Missing+m.quality.Invalid+m.quality.Conflict, m.quality.Total)
}

func (m catalogMetrics) score() float64 {
	return Index(fraction(m.redundantRows, m.effectiveRows), fraction(m.staleObjects, m.objects), m.defects(), defaultWeights)
}

// Calculate uses file volumes in the supplied catalog. Storage-engine sizes and trends are measured separately.
func Calculate(versions []store.Version, settings Settings, now time.Time) Report {
	catalog := catalogMetrics{hashes: make(map[string]bool)}
	retained := catalogMetrics{hashes: make(map[string]bool)}
	result := Report{
		Objects: len(versions), ArchiveCandidates: []Candidate{}, DeleteCandidates: []Candidate{}, Recommendations: []Recommendation{},
	}
	categories, formats := make(breakdown), make(breakdown)
	departments, kinds := make(breakdown), make(breakdown)
	var redundantBytes, staleBytes, archiveBytes, deleteBytes, compressionBase int64
	var ageSum float64
	var expired, backups, derived int

	// The earliest version retains the bytes of a set of identical files.
	ordered := slices.Clone(versions)
	slices.SortFunc(ordered, func(a, b store.Version) int {
		if order := a.CreatedAt.Compare(b.CreatedAt); order != 0 {
			return order
		}
		return cmp.Compare(a.ID, b.ID)
	})
	for _, version := range ordered {
		result.Bytes += version.Bytes
		if version.CompressedBytes > 0 {
			compressionBase += version.Bytes
			result.CompressedBytes += version.CompressedBytes
		}
		categories.add(version.Category, version.Bytes)
		formats.add(version.Format, version.Bytes)
		departments.add(version.Department, version.Bytes)
		kinds.add(version.Kind, version.Bytes)
		switch version.Kind {
		case "backup":
			backups++
		case "derived":
			derived++
		}

		accessedAt := version.AccessedAt
		if accessedAt.IsZero() {
			accessedAt = version.CreatedAt
		}
		idleDays := daysSince(now, accessedAt)
		age := daysSince(now, version.CreatedAt)
		ageSum += age
		result.MaxAgeDays = max(result.MaxAgeDays, age)
		stale := settings.DarkDays > 0 && idleDays >= float64(settings.DarkDays)
		if stale {
			staleBytes += version.Bytes
		}
		if catalog.add(version, stale) {
			redundantBytes += version.Bytes
		} else {
			// Estimate per-row storage only where file-level measurement is unavailable.
			redundantBytes += int64(math.Round(float64(version.Bytes) * fraction(version.Quality.Duplicates, version.Quality.Total)))
		}

		candidate := Candidate{ID: version.ID, Name: version.Name, AgeDays: age}
		if version.DeleteDays > 0 && age >= float64(version.DeleteDays) {
			expired++
			deleteBytes += version.Bytes
			candidate.Savings = estimate(version.Bytes, settings)
			result.DeleteCandidates = append(result.DeleteCandidates, candidate)
			continue
		}
		retained.add(version, stale)
		if version.ArchivedAt == nil && version.ArchiveDays > 0 && idleDays >= float64(version.ArchiveDays) {
			var saving int64
			if version.CompressedBytes > 0 {
				saving = max(0, version.Bytes-version.CompressedBytes)
			}
			archiveBytes += saving
			candidate.Savings = estimate(saving, settings)
			result.ArchiveCandidates = append(result.ArchiveCandidates, candidate)
		}
	}

	result.ByCategory, result.ByType = categories.sorted(), formats.sorted()
	result.ByDepartment, result.ByKind = departments.sorted(), kinds.sorted()
	result.Redundancy = fraction(catalog.redundantRows, catalog.effectiveRows)
	result.Stale = fraction(catalog.staleObjects, catalog.objects)
	result.Defects = catalog.defects()
	result.FileDuplicateShare = fraction(catalog.fileCopies, catalog.objects)
	result.OperationDuplicateShare = fraction(catalog.quality.Duplicates, catalog.quality.Total)
	result.BackupShare = fraction(backups, catalog.objects)
	result.DerivedShare = fraction(derived, catalog.objects)
	result.ExpiredShare = fraction(expired, catalog.objects)
	result.Quality = catalog.quality
	result.MissingShare = fraction(result.Quality.Missing, result.Quality.Total)
	result.InvalidShare = fraction(result.Quality.Invalid, result.Quality.Total)
	result.ConflictShare = fraction(result.Quality.Conflict, result.Quality.Total)
	if result.CompressedBytes > 0 {
		ratio := float64(compressionBase) / float64(result.CompressedBytes)
		result.CompressionRatio = &ratio
	}
	result.TotalCost = estimate(result.Bytes, settings)
	result.RedundantCost = estimate(redundantBytes, settings)
	result.StaleCost = estimate(staleBytes, settings)
	result.ArchiveSavings = estimate(archiveBytes, settings)
	result.DeleteSavings = estimate(deleteBytes, settings)
	result.PotentialSavings = estimate(archiveBytes+deleteBytes, settings)
	if catalog.objects > 0 {
		result.AvgAgeDays = ageSum / float64(catalog.objects)
		score := catalog.score()
		result.Score = &score
		result.recommend(retained)
	}
	return result
}

func (r *Report) recommend(retained catalogMetrics) {
	if len(r.DeleteCandidates) > 0 {
		recommendation := Recommendation{
			Action: "delete", Message: "Проверьте версии с истёкшим сроком хранения и подтвердите удаление.",
			Savings: r.DeleteSavings,
		}
		if retained.objects > 0 {
			delta := retained.score() - *r.Score
			recommendation.ScoreDelta = &delta
		}
		r.Recommendations = append(r.Recommendations, recommendation)
	}
	if len(r.ArchiveCandidates) > 0 {
		delta := 0.0
		r.Recommendations = append(r.Recommendations, Recommendation{
			Action: "archive", Message: "Архивируйте неиспользуемые версии по правилу хранения. Экономия возможна при замене файла сжатой копией.",
			Savings: r.ArchiveSavings, ScoreDelta: &delta,
		})
	}
	if r.Redundancy > 0 {
		delta := Index(0, r.Stale, r.Defects, defaultWeights) - *r.Score
		r.Recommendations = append(r.Recommendations, Recommendation{
			Action: "review_duplicates", Message: "Сверьте совпадения файлов и повторные операции. Прогноз предполагает устранение всех повторов при тех же долях дефектов и неактивных версий.",
			Savings: r.RedundantCost, ScoreDelta: &delta,
		})
	}
	if r.Defects > 0 {
		delta := Index(r.Redundancy, r.Stale, 0, defaultWeights) - *r.Score
		r.Recommendations = append(r.Recommendations, Recommendation{
			Action: "repair", Message: "Восстановите обязательные поля, исправьте значения и проверьте владельцев счетов.",
			ScoreDelta: &delta,
		})
	}
}

func fraction(numerator, denominator int) float64 {
	if denominator <= 0 {
		return 0
	}
	return float64(numerator) / float64(denominator)
}

func daysSince(now, then time.Time) float64 {
	if then.IsZero() {
		return 0
	}
	return max(0, now.Sub(then).Hours()/24)
}

func estimate(size int64, settings Settings) Estimate {
	gigabytes := float64(size) / 1e9
	return Estimate{Bytes: size, RubPerMonth: gigabytes * settings.RubPerGB, KWhPerMonth: gigabytes * settings.KWhPerGB}
}

type breakdown map[string]Breakdown

func (b breakdown) add(name string, size int64) {
	entry := b[name]
	entry.Name = name
	entry.Objects++
	entry.Bytes += size
	b[name] = entry
}

func (b breakdown) sorted() []Breakdown {
	entries := make([]Breakdown, 0, len(b))
	for _, entry := range b {
		entries = append(entries, entry)
	}
	slices.SortFunc(entries, func(a, b Breakdown) int { return cmp.Compare(a.Name, b.Name) })
	return entries
}
