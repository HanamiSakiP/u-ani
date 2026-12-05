package httpserver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/bgmtv"
	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/controllers"
	"github.com/HanamiSakiP/u-ani/internal/danmaku"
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

func TestDanmakuEndpointUsesLocalCache(t *testing.T) {
	setupHTTPTest(t)
	dir := filepath.Join(config.Cfg.SavePath, "kazumi", "测试番剧")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	data, err := danmaku.MarshalCached([]danmaku.Entry{
		{Time: 1.5, Type: 1, Color: 16777215, Source: "local", Message: "缓存弹幕"},
	}, 9001)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "1.danmaku.json"), data, 0o644); err != nil {
		t.Fatal(err)
	}
	// Point the upstream at a closed port: a cache hit must not touch it.
	config.Cfg.HTTP.DanmakuAPIURL = "http://127.0.0.1:1"

	server := httptest.NewServer(Handler())
	defer server.Close()

	path := url.QueryEscape("/kazumi-files/测试番剧/1.mp4")
	resp := request(t, server, http.MethodGet, "/api/danmaku?bangumiId=400602&episode=1&path="+path, nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("cached danmaku status = %d", resp.StatusCode)
	}
	payload := decodeJSON(t, resp)
	if payload["cached"] != true || payload["dandanBangumiId"] != float64(9001) {
		t.Fatalf("unexpected cached payload: %#v", payload)
	}
	items, _ := payload["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("cached items = %v", payload["items"])
	}
	first := items[0].(map[string]any)
	if first["message"] != "缓存弹幕" || first["time"] != 1.5 {
		t.Fatalf("unexpected cached entry: %v", first)
	}
}

func TestAdminKazumiDanmakuCacheEndpoint(t *testing.T) {
	setupHTTPTest(t)
	oldHTTP := config.Cfg.HTTP
	t.Cleanup(func() { config.Cfg.HTTP = oldHTTP })

	dmServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v2/bangumi/bgmtv/400602":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"bangumi": map[string]any{
					"animeId": 17617,
					"episodes": []map[string]any{
						{"episodeId": 176170003, "episodeNumber": "3"},
					},
				},
			})
		case "/api/v2/comment/176170003":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"count": 1,
				"comments": []map[string]any{
					{"cid": 1, "p": "7.5,1,16777215,abc", "m": "独立缓存"},
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer dmServer.Close()
	config.Cfg.HTTP.DanmakuAPIURL = dmServer.URL
	config.Cfg.HTTP.DanmakuAppID = ""
	config.Cfg.HTTP.DanmakuAppKey = ""

	dir := filepath.Join(controllers.KazumiFilesDir(), "测试番剧")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	video := filepath.Join(dir, "3.mp4")
	if err := os.WriteFile(video, []byte("video"), 0o644); err != nil {
		t.Fatal(err)
	}
	cachePath := filepath.Join(dir, "3.danmaku.json")
	// A legacy file whose episode number is not at the start of the name must
	// still be marked as cached in the media list.
	if err := os.WriteFile(filepath.Join(dir, "EP04.mp4"), []byte("video"), 0o644); err != nil {
		t.Fatal(err)
	}
	legacyCache, err := danmaku.MarshalCached([]danmaku.Entry{{Time: 1, Type: 1, Message: "旧文件"}}, 17617)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "4.danmaku.json"), legacyCache, 0o644); err != nil {
		t.Fatal(err)
	}

	server := httptest.NewServer(Handler())
	defer server.Close()

	resp := request(t, server, http.MethodPost, "/api/admin/kazumi/danmaku/cache", map[string]any{
		"path": "测试番剧/3.mp4", "bangumi_id": 400602, "episode": 3, "name": "测试番剧",
	}, testToken)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("cache danmaku status = %d", resp.StatusCode)
	}
	payload := decodeJSON(t, resp)
	if payload["cached"] != true || payload["count"] != float64(1) {
		t.Fatalf("unexpected cache response: %#v", payload)
	}
	data, err := os.ReadFile(cachePath)
	if err != nil {
		t.Fatal(err)
	}
	entries, animeID, err := danmaku.ParseCached(data)
	if err != nil {
		t.Fatal(err)
	}
	if animeID != 17617 || len(entries) != 1 || entries[0].Message != "独立缓存" {
		t.Fatalf("cached entries = %#v, animeID = %d", entries, animeID)
	}

	resp = request(t, server, http.MethodGet, "/api/admin/kazumi/files", nil, testToken)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("files status = %d", resp.StatusCode)
	}
	files, _ := decodeJSON(t, resp)["files"].([]any)
	marked := false
	legacyMarked := false
	for _, raw := range files {
		file, _ := raw.(map[string]any)
		switch file["path"] {
		case "测试番剧/3.mp4":
			marked = file["danmaku_cached"] == true && file["danmaku_count"] == float64(1)
		case "测试番剧/EP04.mp4":
			legacyMarked = file["danmaku_cached"] == true && file["danmaku_count"] == float64(1)
		}
	}
	if !marked || !legacyMarked {
		t.Fatalf("file list did not mark cached danmaku: %#v", files)
	}

	resp = request(t, server, http.MethodDelete, "/api/admin/kazumi/danmaku/cache?path="+url.QueryEscape("测试番剧/3.mp4")+"&episode=3", nil, testToken)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("delete danmaku cache status = %d", resp.StatusCode)
	}
	if _, err := os.Stat(cachePath); !os.IsNotExist(err) {
		t.Fatalf("cache file still exists: %v", err)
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
