package controllers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/danmaku"
)

func TestCacheKazumiDanmakuWritesCompatibleFile(t *testing.T) {
	setupControllersDB(t)
	oldHTTP := config.Cfg.HTTP
	t.Cleanup(func() { config.Cfg.HTTP = oldHTTP })

	dmServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/v2/bangumi/bgmtv/400602":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"bangumi": map[string]any{
					"animeId": 17617,
					"episodes": []map[string]any{
						{"episodeId": 176170002, "episodeNumber": "2"},
					},
				},
			})
		case "/api/v2/comment/176170002":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"count": 1,
				"comments": []map[string]any{
					{"cid": 1, "p": "3.5,1,16777215,abc", "m": "好耶"},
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

	dir := t.TempDir()
	cacheKazumiDanmaku("测试番剧", 400602, dir, 2)

	data, err := os.ReadFile(filepath.Join(dir, "2.danmaku.json"))
	if err != nil {
		t.Fatal(err)
	}
	entries, animeID, err := danmaku.ParseCached(data)
	if err != nil {
		t.Fatal(err)
	}
	if animeID != 17617 || len(entries) != 1 {
		t.Fatalf("entries = %#v, animeID = %d", entries, animeID)
	}
	if entries[0].Message != "好耶" || entries[0].Time != 3.5 {
		t.Fatalf("unexpected entry: %#v", entries[0])
	}
}

func TestCacheKazumiDanmakuSkipsWithoutBangumiID(t *testing.T) {
	setupControllersDB(t)
	dir := t.TempDir()
	cacheKazumiDanmaku("没有条目的番剧", 0, dir, 1)
	if _, err := os.Stat(filepath.Join(dir, "1.danmaku.json")); !os.IsNotExist(err) {
		t.Fatalf("unexpected cache file: %v", err)
	}
}
