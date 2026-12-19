//go:build integration

package app

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/neo4j/neo4j-go-driver/v6/neo4j"
	"github.com/sorawalker/graph-antifraud/backend/internal/analysis"
	"github.com/sorawalker/graph-antifraud/backend/internal/auth"
	"github.com/sorawalker/graph-antifraud/backend/internal/dataset"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
	"github.com/sorawalker/graph-antifraud/backend/migrations"
)

func testServer(t *testing.T) *Server {
	t.Helper()
	ctx := t.Context()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" || os.Getenv("NEO4J_TEST_URI") == "" {
		t.Fatal("missing integration test URLs")
	}
	cfg, err := pgxpool.ParseConfig(url)
	if err != nil {
		t.Fatal(err)
	}
	schema := fmt.Sprintf("app_%x", []byte(rand.Text()))
	cfg.ConnConfig.RuntimeParams["search_path"] = schema
	db, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	driver, err := neo4j.NewDriver(os.Getenv("NEO4J_TEST_URI"), neo4j.NoAuth())
	if err != nil {
		t.Fatal(err)
	}
	conns := &store.Connections{DB: db, Graph: driver}
	t.Cleanup(func() {
		defer conns.Close()
		ctx := context.Background()
		versions, err := store.Versions(ctx, db)
		if err != nil {
			t.Error(err)
		}
		for _, v := range versions {
			if err := analysis.DeleteVersion(ctx, driver, v.ID); err != nil {
				t.Error(err)
			}
		}
		if _, err := db.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	if err := migrations.Up(ctx, db); err != nil {
		t.Fatal(err)
	}
	if err := auth.Bootstrap(ctx, db, "admin-test"); err != nil {
		t.Fatal(err)
	}
	if err := analysis.Init(ctx, driver); err != nil {
		t.Fatal(err)
	}
	vault, err := store.OpenVault(t.TempDir(), strings.Repeat("cf", 32))
	if err != nil {
		t.Fatal(err)
	}
	return &Server{Connections: conns, Vault: vault}
}

type client struct {
	t      *testing.T
	router http.Handler
	cookie *http.Cookie
}

func (cl *client) call(method, path string, body any, code int) []byte {
	cl.t.Helper()
	var b bytes.Buffer
	content := "application/json"
	switch value := body.(type) {
	case []byte:
		w := multipart.NewWriter(&b)
		f, err := w.CreateFormFile("file", "операции.json")
		if err != nil {
			cl.t.Fatal(err)
		}
		if _, err = f.Write(value); err != nil {
			cl.t.Fatal(err)
		}
		if err = w.Close(); err != nil {
			cl.t.Fatal(err)
		}
		content = w.FormDataContentType()
	case string:
		b.WriteString(value)
	default:
		if body != nil {
			if err := json.NewEncoder(&b).Encode(body); err != nil {
				cl.t.Fatal(err)
			}
		}
	}
	req := httptest.NewRequest(method, "/api"+path, &b)
	req.Header.Set("Content-Type", content)
	if cl.cookie != nil {
		req.AddCookie(cl.cookie)
	}
	recorder := httptest.NewRecorder()
	cl.router.ServeHTTP(recorder, req)
	if recorder.Code != code {
		cl.t.Fatalf("%s %s: got %d expected %d: %.500s", method, path, recorder.Code, code, recorder.Body.String())
	}
	if cookies := recorder.Result().Cookies(); len(cookies) > 0 {
		cl.cookie = cookies[0]
	}
	return recorder.Body.Bytes()
}

func decode[T any](t *testing.T, data []byte) T {
	t.Helper()
	var out T
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatalf("decode: %s: %.400s", err, data)
	}
	return out
}

func TestCatalog(t *testing.T) {
	s := testServer(t)
	h := s.Router()
	admin := client{t, h, nil}
	analyst := client{t, h, nil}
	admin.call("GET", "/versions", nil, 401)
	admin.call("POST", "/login", `{"login":"admin","password":"admin-test"}`, 200)
	user := decode[auth.User](t, analyst.call("POST", "/register", `{"login":"test","password":"test-password"}`, 201))
	analyst.call("POST", "/versions", []byte("{broken"), 400)
	rows, _ := dataset.Generate(42, 1, false)
	data, err := json.Marshal(rows)
	if err != nil {
		t.Fatal(err)
	}
	v := decode[store.Version](t, analyst.call("POST", "/versions", data, 201))
	if v.ID == "" || v.Bytes != int64(len(data)) || v.Quality.Valid != len(rows) || v.Revision != 1 || v.Owner != "test" {
		t.Fatalf("first version %+v", v)
	}
	second := decode[store.Version](t, analyst.call("POST", "/versions", data, 201))
	if second.DuplicateOf != v.ID {
		t.Fatal("duplicate not marked")
	}
	path := "/versions/" + v.ID
	analyst.call("GET", "/versions/wrong", nil, 400)
	if !bytes.Equal(analyst.call("GET", path+"/source", nil, 200), data) {
		t.Fatal("source changed")
	}
	edited := rows[0]
	edited.AmountMinor++
	next := decode[store.Version](t, analyst.call("PUT", path+"/transfers/"+edited.ID, edited, 201))
	if next.ID == v.ID || next.Series != v.Series || next.Revision != 2 || next.Kind != "derived" {
		t.Fatalf("derived %+v", next)
	}
	original := decode[dataset.Result](t, analyst.call("GET", path, nil, 200))
	if original.Transfers[0].AmountMinor != rows[0].AmountMinor {
		t.Fatal("modified original")
	}
	analyst.call("PATCH", path, `{"name":"Набор операций","category":"p2p","department":"Переводы"}`, 200)
	analyst.call("DELETE", path, `{"confirm":true}`, 403)
	admin.call("DELETE", path, `{"confirm":true}`, 409)
	admin.call("POST", path+"/archive", `{"archived":true}`, 200)
	analyst.call("POST", path+"/transfers", edited, 409)
	admin.call("DELETE", path, `{"confirm":false}`, 400)
	admin.call("DELETE", path, `{"confirm":true}`, 204)
	admin.call("GET", path, nil, 404)
	if nodes, _, err := analysis.Counts(t.Context(), s.Graph, v.ID); err != nil || nodes != 0 {
		t.Fatalf("orphaned nodes %d: %v", nodes, err)
	}
	if _, err := s.Vault.Read("sources/" + v.ID); !os.IsNotExist(err) {
		t.Fatalf("file still present: %v", err)
	}
	admin.call("PATCH", "/users/"+user.ID, `{"role":"auditor"}`, 200)
	analyst.call("POST", "/versions", data, 403)
	analyst.call("GET", "/audit", nil, 200)
}

func TestRetentionAndDashboard(t *testing.T) {
	s := testServer(t)
	admin := client{t, s.Router(), nil}
	admin.call("POST", "/login", `{"login":"admin","password":"admin-test"}`, 200)
	admin.call("PUT", "/settings", `{"dark_days":0}`, 400)
	admin.call("PUT", "/settings", `{"dark_days":1,"rub_per_gb":4,"kwh_per_gb":0.012,"policies":[{"id":"training","archive_days":2,"delete_days":20},{"id":"p2p","archive_days":1,"delete_days":30},{"id":"business","archive_days":90,"delete_days":180}]}`, 200)
	data := admin.call("GET", "/sample?dirty=true&groups=2", nil, 200)
	v := decode[store.Version](t, admin.call("POST", "/versions", data, 201))
	if _, err := s.DB.Exec(t.Context(), "UPDATE versions SET created_at=now()-interval '10 days',accessed_at=now()-interval '9 days' WHERE id=$1", v.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Maintain(t.Context()); err != nil {
		t.Fatal(err)
	}
	list := decode[[]store.Version](t, admin.call("GET", "/versions", nil, 200))
	if len(list) != 1 || list[0].ArchivedAt == nil {
		t.Fatal("automatic archive failed")
	}
	var result struct {
		Report struct {
			Stale float64
			Score float64
			Bytes int64
		}
		Nodes   int
		Users   int
		History []json.RawMessage
	}
	if err := json.Unmarshal(admin.call("GET", "/dashboard", nil, 200), &result); err != nil {
		t.Fatal(err)
	}
	if result.Report.Stale != 1 || result.Report.Score >= 80 || result.Report.Bytes != v.Bytes || result.Users != 1 || result.Nodes == 0 || len(result.History) < 2 {
		t.Fatalf("dashboard: %+v", result)
	}
	admin.call("GET", "/dashboard/export", nil, 200)
}

func TestRunAndDecisions(t *testing.T) {
	s := testServer(t)
	a := client{t, s.Router(), nil}
	a.call("POST", "/login", `{"login":"admin","password":"admin-test"}`, 200)
	data := a.call("GET", "/sample?groups=1", nil, 200)
	v := decode[store.Version](t, a.call("POST", "/versions", data, 201))
	path := "/versions/" + v.ID + "/runs"
	a.call("POST", path, `{"window_minutes":0}`, 400)
	run := decode[struct{ ID string }](t, a.call("POST", path, `{}`, 202))
	if run.ID == "" {
		t.Fatal("missing analysis run ID")
	}
	a.call("GET", "/runs", nil, 200)
	a.call("GET", "/runs/"+run.ID, nil, 200)
	a.call("POST", "/backups", `{"kind":"full"}`, 409)
	var n int
	if err := s.DB.QueryRow(t.Context(), "SELECT count(*) FROM outbox WHERE run_id=$1", run.ID).Scan(&n); err != nil || n != 1 {
		t.Fatal("outbox entry missing", err)
	}
	parsed, err := dataset.Parse(data, "json")
	if err != nil {
		t.Fatal(err)
	}
	sig := analysis.Signal{Rule: "cycle", IDs: []string{parsed.Transfers[0].ID, parsed.Transfers[1].ID, parsed.Transfers[2].ID}, Explanation: "проверка"}
	if _, err := s.DB.Exec(t.Context(), "INSERT INTO alerts(id,run_id,rule,ids,explanation) VALUES($1,$2,$3,$4,$5)", sig.Key(run.ID), run.ID, sig.Rule, sig.IDs, sig.Explanation); err != nil {
		t.Fatal(err)
	}
	a.call("GET", "/alerts", nil, 200)
	alert := "/alerts/" + sig.Key(run.ID)
	result := decode[struct{ Evidence []dataset.Transfer }](t, a.call("GET", alert, nil, 200))
	if len(result.Evidence) != 3 || result.Evidence[0].ID != sig.IDs[0] {
		t.Fatalf("evidence: %+v", result)
	}
	a.call("PATCH", alert, `{"status":"confirmed"}`, 409)
	a.call("PATCH", alert, `{"status":"review"}`, 200)
	a.call("PATCH", alert, `{"status":"confirmed"}`, 200)
	a.call("PATCH", alert, `{"status":"rejected"}`, 409)
}

func TestRestoreViaAPI(t *testing.T) {
	s := testServer(t)
	a := client{t, s.Router(), nil}
	a.call("POST", "/login", `{"login":"admin","password":"admin-test"}`, 200)
	a.call("POST", "/backups", `{"kind":"incremental"}`, 409)
	a.call("POST", "/backups", `{"kind":"full"}`, 201)
	data := a.call("GET", "/sample?groups=1", nil, 200)
	v := decode[store.Version](t, a.call("POST", "/versions", data, 201))
	incr := decode[struct{ ID string }](t, a.call("POST", "/backups", `{"kind":"incremental"}`, 201))
	a.call("GET", "/backups", nil, 200)
	result := decode[struct {
		Versions  int
		Transfers int
	}](t, a.call("POST", "/backups/"+incr.ID+"/restore", nil, 200))
	if result.Versions != 1 || result.Transfers != v.Quality.Valid {
		t.Fatalf("restore: %+v", result)
	}
}

func TestRetiredRevisionAndFailedSignals(t *testing.T) {
	s := testServer(t)
	a := client{t, s.Router(), nil}
	a.call("POST", "/login", `{"login":"admin","password":"admin-test"}`, 200)
	data := a.call("GET", "/sample?groups=1", nil, 200)
	v := decode[store.Version](t, a.call("POST", "/versions", data, 201))
	rows := decode[[]dataset.Transfer](t, data)
	row := rows[0]
	row.AmountMinor++
	path := "/versions/" + v.ID
	previous := decode[store.Version](t, a.call("PUT", path+"/transfers/"+row.ID, row, 201))
	p := "/versions/" + previous.ID
	a.call("POST", p+"/archive", `{"archived":true}`, 200)
	a.call("DELETE", p, `{"confirm":true}`, 204)
	row.AmountMinor++
	next := decode[store.Version](t, a.call("PUT", path+"/transfers/"+row.ID, row, 201))
	if next.Revision != 3 {
		t.Errorf("reused retired v%d", next.Revision)
	}
	var changes int
	if err := s.DB.QueryRow(t.Context(), "SELECT count(*) FROM audit WHERE action='transfer.edit' AND detail LIKE $1", "%"+row.ID+"%").Scan(&changes); err != nil || changes != 2 {
		t.Errorf("transfer audit: %d %v", changes, err)
	}
	run := decode[struct{ ID string }](t, a.call("POST", path+"/runs", `{}`, 202))
	before, _, err := analysis.Counts(t.Context(), s.Graph, v.ID)
	if err != nil {
		t.Fatal(err)
	}
	sig := analysis.Signal{Rule: "cycle", IDs: []string{row.ID}, Explanation: "прерванная запись"}
	if err = analysis.SaveAlerts(t.Context(), s.Graph, v.ID, run.ID, []analysis.Signal{sig}); err != nil {
		t.Fatal(err)
	}
	if _, err = s.DB.Exec(t.Context(), "UPDATE runs SET status='failed' WHERE id=$1", run.ID); err != nil {
		t.Fatal(err)
	}
	if err = s.Maintain(t.Context()); err != nil {
		t.Fatal(err)
	}
	after, _, err := analysis.Counts(t.Context(), s.Graph, v.ID)
	if err != nil || after != before {
		t.Errorf("stray signals after failure: %d -> %d %v", before, after, err)
	}
}
