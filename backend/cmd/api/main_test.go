package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/sorawalker/graph-antifraud/backend/internal/app"
	"github.com/sorawalker/graph-antifraud/backend/internal/store"
)

func TestRoutes(t *testing.T) {
	server := app.Server{Connections: &store.Connections{}}
	r := server.Router()
	for _, tc := range []struct {
		method, path, origin string
		want                 int
	}{
		{"GET", "/api/health", "", 200},
		{"GET", "/api/author", "", 401},
		{"GET", "/api/versions", "", 401},
		{"GET", "/api/audit", "", 401},
		{"POST", "/api/register", "https://foreign.invalid", 403},
		{"POST", "/api/versions", "", 401},
		{"GET", "/api/unknown", "", 404},
	} {
		t.Run(tc.method+tc.path, func(t *testing.T) {
			w := httptest.NewRecorder()
			req := httptest.NewRequest(tc.method, tc.path, nil)
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			r.ServeHTTP(w, req)
			if w.Code != tc.want || !strings.Contains(w.Header().Get("Content-Type"), "application/json") {
				t.Fatalf("%d: %s", w.Code, w.Body)
			}
			if tc.want == http.StatusOK && w.Body.String() != `{"status":"ok"}` {
				t.Fatal(w.Body)
			}
		})
	}
}
