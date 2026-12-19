package auth

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

func authRouter(db *pgxpool.Pool) *gin.Engine {
	router := gin.New()
	Register(router.Group("/api"), db)
	return router
}

func request(router http.Handler, method, path, body string, cookie *http.Cookie, tls bool) *httptest.ResponseRecorder {
	scheme := "http"
	if tls {
		scheme = "https"
	}
	req := httptest.NewRequest(method, scheme+"://example.test/api"+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if cookie != nil {
		req.AddCookie(cookie)
	}
	out := httptest.NewRecorder()
	router.ServeHTTP(out, req)
	return out
}

func status(t *testing.T, response *httptest.ResponseRecorder, want int) {
	t.Helper()
	if response.Code != want {
		t.Fatalf("status = %d, want %d: %s", response.Code, want, response.Body)
	}
	if want >= 400 {
		var body struct{ Error string }
		if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil || body.Error == "" {
			t.Fatalf("expected JSON error, got %s", response.Body)
		}
	}
}

func responseUser(t *testing.T, response *httptest.ResponseRecorder, role string) User {
	t.Helper()
	var user User
	if err := json.Unmarshal(response.Body.Bytes(), &user); err != nil || user.ID == "" || user.Login == "" || user.Role != role {
		t.Fatalf("expected user with role %q, got %s", role, response.Body)
	}
	if bytes.Contains(response.Body.Bytes(), []byte("password")) {
		t.Fatal("response contains a password field")
	}
	return user
}

func TestAuthRejectsInvalidRequestsBeforeDatabase(t *testing.T) {
	router := authRouter(nil)
	for _, tc := range []struct {
		method, path, body string
		want               int
	}{
		{"GET", "/me", "", 401},
		{"GET", "/users", "", 401},
		{"POST", "/register", "{}", 400},
		{"POST", "/register", `{"login":"admin","password":"correct horse"}`, 400},
		{"POST", "/register", `{"login":"a","password":"short"}`, 400},
		{"POST", "/login", "{invalid", 400},
	} {
		t.Run(tc.method+tc.path+tc.body, func(t *testing.T) {
			status(t, request(router, tc.method, tc.path, tc.body, nil, false), tc.want)
		})
	}
	status(t, request(router, "GET", "/me", "", &http.Cookie{Name: sessionCookie, Value: "invalid"}, false), 401)
}

func TestSessionCookie(t *testing.T) {
	for _, secure := range []bool{false, true} {
		req := httptest.NewRequest("GET", "http://example.test", nil)
		if secure {
			req = httptest.NewRequest("GET", "https://example.test", nil)
		}
		response := httptest.NewRecorder()
		setSessionCookie(response, req, "opaque", 3600)
		cookies := response.Result().Cookies()
		if len(cookies) != 1 || cookies[0].Name != sessionCookie || cookies[0].Domain != "" ||
			cookies[0].Secure != secure || !cookies[0].HttpOnly || cookies[0].SameSite != http.SameSiteLaxMode ||
			cookies[0].Path != "/api" || cookies[0].MaxAge != 3600 {
			t.Fatalf("unexpected cookie for TLS=%t: %v", secure, cookies)
		}
	}
}

func testPool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL is not set")
	}
	ctx := context.Background()
	db, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)

	schema := pgx.Identifier{"auth_test_" + strings.ToLower(rand.Text())}.Sanitize()
	if _, err := db.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE"); err != nil {
			t.Error(err)
		}
	})
	config, err := pgxpool.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	config.ConnConfig.RuntimeParams["search_path"] = schema
	isolated, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(isolated.Close)
	ddl, err := os.ReadFile("../store/schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := isolated.Exec(ctx, string(ddl)); err != nil {
		t.Fatal(err)
	}
	return isolated
}

func TestAuthPostgres(t *testing.T) {
	db := testPool(t)
	ctx := context.Background()
	if err := Bootstrap(ctx, db, ""); err == nil {
		t.Fatal("bootstrap accepted an empty password")
	}
	if err := Bootstrap(ctx, db, "example bootstrap"); err != nil {
		t.Fatal(err)
	}
	if err := Bootstrap(ctx, db, ""); err != nil {
		t.Fatal(err)
	}
	router := authRouter(db)
	login := func(body string, role string) (*http.Cookie, User) {
		response := request(router, "POST", "/login", body, nil, true)
		status(t, response, 200)
		return response.Result().Cookies()[0], responseUser(t, response, role)
	}
	adminCookie, admin := login(`{"login":"admin","password":"example bootstrap"}`, "admin")
	status(t, request(router, "POST", "/login", `{"login":"admin","password":"wrong"}`, nil, false), 401)
	status(t, request(router, "POST", "/login", `{"login":"nobody","password":"wrong"}`, nil, false), 401)

	register := `{"login":"anya","password":"example analyst","role":"admin"}`
	response := request(router, "POST", "/register", register, nil, true)
	status(t, response, 201)
	analyst := responseUser(t, response, "analyst")
	analystCookie := response.Result().Cookies()[0]
	status(t, request(router, "POST", "/register", register, nil, false), 409)
	status(t, request(router, "GET", "/users", "", analystCookie, true), 403)

	response = request(router, "GET", "/users", "", adminCookie, true)
	status(t, response, 200)
	var users []User
	if err := json.Unmarshal(response.Body.Bytes(), &users); err != nil || len(users) != 2 {
		t.Fatalf("expected two users, got %s", response.Body)
	}
	status(t, request(router, "PATCH", "/users/"+admin.ID, `{"role":"auditor"}`, adminCookie, true), 409)
	status(t, request(router, "PATCH", "/users/not-an-id", `{"role":"auditor"}`, adminCookie, true), 400)
	status(t, request(router, "PATCH", "/users/"+analyst.ID, `{"role":"owner"}`, adminCookie, true), 400)
	response = request(router, "PATCH", "/users/"+analyst.ID, `{"role":"auditor"}`, adminCookie, true)
	status(t, response, 200)
	responseUser(t, response, "auditor")
	response = request(router, "GET", "/me", "", analystCookie, true)
	status(t, response, 200)
	responseUser(t, response, "auditor")

	status(t, request(router, "POST", "/logout", "", analystCookie, true), 204)
	status(t, request(router, "GET", "/me", "", analystCookie, true), 401)
	analystCookie, _ = login(`{"login":"anya","password":"example analyst"}`, "auditor")
	if _, err := db.Exec(ctx, "UPDATE sessions SET expires_at = $1 WHERE user_id = $2", time.Now().Add(-time.Hour), analyst.ID); err != nil {
		t.Fatal(err)
	}
	status(t, request(router, "GET", "/me", "", analystCookie, true), 401)

	var actions int
	if err := db.QueryRow(ctx, "SELECT count(DISTINCT action) FROM audit").Scan(&actions); err != nil || actions < 5 {
		t.Fatalf("expected audit entries for bootstrap, register, login, logout and role change: count=%d, err=%v", actions, err)
	}

	// A failing audit write must roll back a successful account insert.
	if _, err := db.Exec(ctx, "ALTER TABLE audit ADD CONSTRAINT reject_audit_insert CHECK (false) NOT VALID"); err != nil {
		t.Fatal(err)
	}
	status(t, request(router, "POST", "/register", `{"login":"rollback","password":"example analyst"}`, nil, true), 500)
	var exists bool
	if err := db.QueryRow(ctx, "SELECT EXISTS(SELECT 1 FROM users WHERE login = 'rollback')").Scan(&exists); err != nil || exists {
		t.Fatalf("registration was not rolled back: exists=%t, err=%v", exists, err)
	}
}

func TestConcurrentAdminDemotions(t *testing.T) {
	db := testPool(t)
	if err := Bootstrap(context.Background(), db, "example bootstrap"); err != nil {
		t.Fatal(err)
	}
	router := authRouter(db)
	response := request(router, "POST", "/login", `{"login":"admin","password":"example bootstrap"}`, nil, true)
	status(t, response, 200)
	first := responseUser(t, response, "admin")
	firstCookie := response.Result().Cookies()[0]
	response = request(router, "POST", "/register", `{"login":"other","password":"example bootstrap"}`, nil, true)
	status(t, response, 201)
	second := responseUser(t, response, "analyst")
	secondCookie := response.Result().Cookies()[0]
	status(t, request(router, "PATCH", "/users/"+second.ID, `{"role":"admin"}`, firstCookie, true), 200)

	var distinctHashes int
	if err := db.QueryRow(context.Background(), "SELECT count(DISTINCT password_hash) FROM users").Scan(&distinctHashes); err != nil || distinctHashes != 2 {
		t.Fatalf("accounts with the same password should have distinct hashes: count=%d, err=%v", distinctHashes, err)
	}

	start := make(chan struct{})
	results := make(chan int, 2)
	demote := func(target User, cookie *http.Cookie) {
		<-start
		results <- request(router, "PATCH", "/users/"+target.ID, `{"role":"auditor"}`, cookie, true).Code
	}
	go demote(first, secondCookie)
	go demote(second, firstCookie)
	close(start)
	a, b := <-results, <-results
	if (a != 200 || b != 403) && (a != 403 || b != 200) {
		t.Fatalf("expected one successful demotion and one forbidden response, got %d and %d", a, b)
	}
	var admins int
	if err := db.QueryRow(context.Background(), "SELECT count(*) FROM users WHERE role = 'admin'").Scan(&admins); err != nil || admins != 1 {
		t.Fatalf("expected exactly one admin: count=%d, err=%v", admins, err)
	}
}
