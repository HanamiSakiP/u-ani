package httpserver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/bgmtv"
)

func TestJSONCacheStorePersists(t *testing.T) {
	setupHTTPTest(t)
	store := newJSONCacheStore("watch-cache-test.json")
	store.set("key", []map[string]any{{"name": "cached"}})
	data, at, ok := store.get("key")
	if !ok || at.IsZero() || len(data) == 0 {
		t.Fatalf("cache miss: ok=%v at=%v data=%s", ok, at, data)
	}
	// A fresh store must read the same payload from disk.
	other := newJSONCacheStore("watch-cache-test.json")
	data, _, ok = other.get("key")
	if !ok {
		t.Fatal("persisted cache miss")
	}
	var decoded []map[string]any
	if err := json.Unmarshal(data, &decoded); err != nil || len(decoded) != 1 || decoded[0]["name"] != "cached" {
		t.Fatalf("unexpected cached payload: %s (%v)", data, err)
	}
	store.clear()
	if _, _, ok := store.get("key"); ok {
		t.Fatal("cache was not cleared")
	}
}

func TestEpisodeCommentsCached(t *testing.T) {
	setupHTTPTest(t)
	var commentCalls int32
	apiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v0/episodes":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": []map[string]any{
					{"id": 9101, "ep": 1, "name": "Ep1", "name_cn": "第一话", "airdate": "2026-01-01"},
				},
			})
		case "/p1/episodes/9101/comments":
			atomic.AddInt32(&commentCalls, 1)
			_ = json.NewEncoder(w).Encode([]map[string]any{{
				"user":      map[string]any{"id": 1, "username": "u", "nickname": "测试用户"},
				"content":   "好看",
				"createdAt": 1700000000,
			}})
		default:
			http.NotFound(w, r)
		}
	}))
	defer apiServer.Close()
	oldBase := bgmtv.APIBase
	bgmtv.APIBase = apiServer.URL
	defer func() { bgmtv.APIBase = oldBase }()

	server := httptest.NewServer(Handler())
	defer server.Close()

	first := decodeJSON(t, request(t, server, http.MethodGet, "/api/kazumi/subject/102/episode-comments?episode=1", nil, ""))
	if first["cached"] == true {
		t.Fatalf("first response should not be cached: %v", first)
	}
	second := decodeJSON(t, request(t, server, http.MethodGet, "/api/kazumi/subject/102/episode-comments?episode=1", nil, ""))
	if second["cached"] != true {
		t.Fatalf("second response should come from cache: %v", second)
	}
	items, _ := second["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("cached comments = %v", second)
	}
	if calls := atomic.LoadInt32(&commentCalls); calls != 1 {
		t.Fatalf("comment endpoint calls = %d, want 1", calls)
	}
	decodeJSON(t, request(t, server, http.MethodGet, "/api/kazumi/subject/102/episode-comments?episode=1&refresh=1", nil, ""))
	if calls := atomic.LoadInt32(&commentCalls); calls != 2 {
		t.Fatalf("refresh should bypass cache, calls = %d", calls)
	}
}
