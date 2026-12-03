package httpserver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/openlist"
)

func TestOpenListAPIListMatchAndStream(t *testing.T) {
	var server *httptest.Server
	server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/fs/list":
			if r.Header.Get("Authorization") != "tok" {
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]any{"code": 401, "message": "unauthorized"})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]any{
					"content": []map[string]any{
						{"name": "anime", "is_dir": true},
						{"name": "readme.txt", "is_dir": false, "size": 10},
					},
					"total": 2,
				},
			})
		case "/api/fs/search":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]any{
					"content": []map[string]any{
						{"name": "葬送的芙莉莲 - 01.mp4", "is_dir": false, "size": 100, "parent": "/anime/葬送的芙莉莲"},
					},
					"total": 1,
				},
			})
		case "/api/fs/get":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]any{
					"name":    "葬送的芙莉莲 - 01.mp4",
					"is_dir":  false,
					"raw_url": server.URL + "/file",
				},
			})
		case "/file":
			if r.Header.Get("Range") != "" {
				w.Header().Set("Content-Range", "bytes 0-3/10")
				w.WriteHeader(http.StatusPartialContent)
				_, _ = w.Write([]byte("0123"))
				return
			}
			_, _ = w.Write([]byte("0123456789"))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	previous := config.Cfg.OpenList
	config.Cfg.OpenList = config.OpenListConfig{
		URL:       server.URL,
		Token:     "tok",
		Root:      "/",
		Enabled:   true,
		AutoMatch: true,
	}
	t.Cleanup(func() {
		config.Cfg.OpenList = previous
		openlist.Reset()
		openListLinkCache.Range(func(key, _ any) bool {
			openListLinkCache.Delete(key)
			return true
		})
	})
	openlist.Reset()

	request := func(target string, rangeHeader string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, target, nil)
		if rangeHeader != "" {
			req.Header.Set("Range", rangeHeader)
		}
		rec := httptest.NewRecorder()
		apiRouter(rec, req)
		return rec
	}

	list := request("/api/openlist/list?path=/", "")
	if list.Code != http.StatusOK || !strings.Contains(list.Body.String(), "anime") {
		t.Fatalf("list status=%d body=%s", list.Code, list.Body.String())
	}

	status := request("/api/openlist/status", "")
	if status.Code != http.StatusOK || strings.Contains(status.Body.String(), "tok") || !strings.Contains(status.Body.String(), `"enabled":true`) {
		t.Fatalf("status status=%d body=%s", status.Code, status.Body.String())
	}

	match := request("/api/openlist/match?name=%E8%91%AC%E9%80%81%E7%9A%84%E8%8A%99%E8%8E%89%E8%8E%B2", "")
	if match.Code != http.StatusOK {
		t.Fatalf("match status=%d body=%s", match.Code, match.Body.String())
	}
	var matchPayload struct {
		Enabled bool `json:"enabled"`
		Player  map[string]struct {
			Path string `json:"path"`
		} `json:"player"`
	}
	if err := json.Unmarshal(match.Body.Bytes(), &matchPayload); err != nil {
		t.Fatal(err)
	}
	if !matchPayload.Enabled || matchPayload.Player["1"].Path == "" {
		t.Fatalf("unexpected match payload: %s", match.Body.String())
	}

	stream := request("/api/openlist/stream?path=%2Fanime%2F%E8%91%AC%E9%80%81%E7%9A%84%E8%8A%99%E8%8E%89%E8%8E%B2%2F%E8%91%AC%E9%80%81%E7%9A%84%E8%8A%99%E8%8E%89%E8%8E%B2%20-%2001.mp4", "bytes=0-3")
	if stream.Code != http.StatusPartialContent || stream.Body.String() != "0123" {
		t.Fatalf("stream status=%d body=%q", stream.Code, stream.Body.String())
	}
}

func TestOpenListRejectsPathsOutsideRoot(t *testing.T) {
	previous := config.Cfg.OpenList
	config.Cfg.OpenList = config.OpenListConfig{
		URL:     "https://openlist.example.com",
		Token:   "tok",
		Root:    "/media",
		Enabled: true,
	}
	t.Cleanup(func() {
		config.Cfg.OpenList = previous
		openlist.Reset()
	})
	openlist.Reset()

	req := httptest.NewRequest(http.MethodGet, "/api/openlist/list?path=/other", nil)
	rec := httptest.NewRecorder()
	apiRouter(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status=%d body=%s", rec.Code, rec.Body.String())
	}
}
