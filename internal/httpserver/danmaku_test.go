package httpserver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/bgmtv"
	"github.com/HanamiSakiP/u-ani/internal/config"
)

func TestDanmakuEndpoints(t *testing.T) {
	setupHTTPTest(t)
	dmServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-AppId") != "test-app" || r.Header.Get("X-Signature") == "" {
			t.Errorf("missing danmaku signature headers: %v", r.Header)
		}
		switch r.URL.Path {
		case "/api/v2/bangumi/bgmtv/400602":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"bangumi": map[string]any{
					"animeId": 17617,
					"episodes": []map[string]any{
						{"episodeId": 176170001, "episodeNumber": "1", "episodeTitle": "第1话"},
					},
				},
			})
		case "/api/v2/comment/176170001":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"count": 2,
				"comments": []map[string]any{
					{"cid": 1, "p": "2.5,1,16777215,abc", "m": "好耶"},
					{"cid": 2, "p": "10,5,15138835,def", "m": "前方高能"},
				},
			})
		case "/api/v2/search/anime":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"animes": []map[string]any{{"animeId": 17617, "animeTitle": "葬送的芙莉莲", "episodeCount": 28}},
			})
		case "/api/v2/bangumi/17617":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"bangumi": map[string]any{
					"animeId": 17617,
					"episodes": []map[string]any{
						{"episodeId": 176170001, "episodeNumber": "1", "episodeTitle": "第1话"},
					},
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer dmServer.Close()
	config.Cfg.HTTP.DanmakuAPIURL = dmServer.URL
	config.Cfg.HTTP.DanmakuAppID = "test-app"
	config.Cfg.HTTP.DanmakuAppKey = "test-secret"

	server := httptest.NewServer(Handler())
	defer server.Close()

	resp := request(t, server, http.MethodGet, "/api/danmaku?bangumiId=400602&episode=1", nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("danmaku status = %d", resp.StatusCode)
	}
	payload := decodeJSON(t, resp)
	items, _ := payload["items"].([]any)
	if len(items) != 2 {
		t.Fatalf("danmaku items = %v", payload["items"])
	}
	first := items[0].(map[string]any)
	if first["message"] != "好耶" || first["type"] != float64(1) || first["time"] != 2.5 {
		t.Fatalf("unexpected danmaku entry: %v", first)
	}

	resp = request(t, server, http.MethodGet, "/api/danmaku/search?keyword=%E8%91%AC%E9%80%81", nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("danmaku search status = %d", resp.StatusCode)
	}
	search := decodeJSON(t, resp)
	if len(search["items"].([]any)) != 1 {
		t.Fatalf("unexpected danmaku search: %v", search)
	}

	resp = request(t, server, http.MethodGet, "/api/danmaku/episodes?animeId=17617", nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("danmaku episodes status = %d", resp.StatusCode)
	}
	episodes := decodeJSON(t, resp)
	if len(episodes["items"].([]any)) != 1 {
		t.Fatalf("unexpected danmaku episodes: %v", episodes)
	}

	resp = request(t, server, http.MethodGet, "/api/danmaku/episode?episodeId=176170001", nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("danmaku by episode status = %d", resp.StatusCode)
	}
	if len(decodeJSON(t, resp)["items"].([]any)) != 2 {
		t.Fatalf("unexpected danmaku by episode")
	}
}

func TestEpisodeCommentsEndpoints(t *testing.T) {
	setupHTTPTest(t)
	apiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/v0/episodes":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"data": []map[string]any{
					{"id": 9001, "ep": 1, "name": "Ep1", "name_cn": "第一话", "airdate": "2026-01-01"},
				},
			})
		case "/p1/episodes/9001/comments":
			_ = json.NewEncoder(w).Encode([]map[string]any{{
				"user":      map[string]any{"id": 1, "username": "u", "nickname": "测试用户", "avatar": map[string]any{"medium": "https://lain.bgm.tv/pic/user/m/1.jpg"}},
				"content":   "好看",
				"createdAt": 1700000000,
				"replies":   []map[string]any{{"user": map[string]any{"nickname": "回复者"}, "content": "同意", "createdAt": 1700000010}},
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

	resp := request(t, server, http.MethodGet, "/api/kazumi/subject/101/episodes", nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("episodes status = %d", resp.StatusCode)
	}
	episodes := decodeJSON(t, resp)
	if len(episodes["items"].([]any)) != 1 {
		t.Fatalf("unexpected episodes: %v", episodes)
	}

	resp = request(t, server, http.MethodGet, "/api/kazumi/subject/101/episode-comments?episode=1", nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("episode comments status = %d", resp.StatusCode)
	}
	payload := decodeJSON(t, resp)
	items, _ := payload["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("episode comments = %v", payload)
	}
	item := items[0].(map[string]any)
	if item["content"] != "好看" || item["created_at"] != float64(1700000000) {
		t.Fatalf("unexpected episode comment: %v", item)
	}
	if len(item["replies"].([]any)) != 1 {
		t.Fatalf("unexpected replies: %v", item["replies"])
	}
}
