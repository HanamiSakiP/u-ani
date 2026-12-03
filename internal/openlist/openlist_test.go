package openlist

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/config"
)

func TestClientLoginListAndGet(t *testing.T) {
	const token = "test-token"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/auth/login":
			var body map[string]string
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				t.Fatalf("decode login: %v", err)
			}
			if body["username"] != "user" || body["password"] != "pass" {
				t.Fatalf("unexpected credentials: %#v", body)
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]string{"token": token},
			})
		case "/api/fs/list":
			if r.Header.Get("Authorization") != token {
				w.WriteHeader(http.StatusUnauthorized)
				_ = json.NewEncoder(w).Encode(map[string]any{"code": 401, "message": "unauthorized"})
				return
			}
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]any{
					"content": []map[string]any{
						{"name": "番剧", "is_dir": true},
						{"name": "01.mp4", "is_dir": false, "size": 100},
					},
					"total": 2,
				},
			})
		case "/api/fs/get":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]any{
					"name":    "01.mp4",
					"is_dir":  false,
					"raw_url": "/d/%E7%95%AA%E5%89%A7/01.mp4?sign=abc",
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	client, err := New(server.URL, "", "user", "pass")
	if err != nil {
		t.Fatal(err)
	}
	data, err := client.List(context.Background(), "/", 1, 200, false)
	if err != nil {
		t.Fatal(err)
	}
	if len(data.Content) != 2 || data.Content[0].Name != "番剧" || !data.Content[0].IsDir {
		t.Fatalf("unexpected list: %#v", data.Content)
	}
	file, err := client.Get(context.Background(), "/番剧/01.mp4")
	if err != nil {
		t.Fatal(err)
	}
	if got, want := client.ResolveURL(file.RawURL), server.URL+"/d/%E7%95%AA%E5%89%A7/01.mp4?sign=abc"; got != want {
		t.Fatalf("ResolveURL = %q, want %q", got, want)
	}
}

func TestMatchEpisodes(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/api/fs/search":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"code": 200,
				"data": map[string]any{
					"content": []map[string]any{
						{"name": "葬送的芙莉莲 - 02.mp4", "is_dir": false, "size": 200, "parent": "/anime/葬送的芙莉莲"},
						{"name": "葬送的芙莉莲 - 01.mkv", "is_dir": false, "size": 100, "parent": "/anime/葬送的芙莉莲"},
						{"name": "葬送的芙莉莲 第二季 - 01.mkv", "is_dir": false, "size": 50, "parent": "/anime/葬送的芙莉莲 第二季"},
						{"name": "其他番剧 - 01.mp4", "is_dir": false, "size": 300, "parent": "/anime/其他番剧"},
					},
					"total": 4,
				},
			})
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	client, err := New(server.URL, "token", "", "")
	if err != nil {
		t.Fatal(err)
	}
	matches, err := client.MatchEpisodes(context.Background(), "/", []string{"葬送的芙莉莲", "葬送的芙莉莲 第二季"}, 20)
	if err != nil {
		t.Fatal(err)
	}
	if len(matches) != 2 {
		t.Fatalf("expected 2 matches, got %#v", matches)
	}
	if matches[0].Episode != 1 || matches[1].Episode != 2 {
		t.Fatalf("unexpected episodes: %#v", matches)
	}
	if matches[0].Path != "/anime/葬送的芙莉莲 第二季/葬送的芙莉莲 第二季 - 01.mkv" {
		t.Fatalf("unexpected path: %q", matches[0].Path)
	}
}

func TestResolveURLKeepsSubPath(t *testing.T) {
	client, err := New("https://example.com/openlist", "tok", "", "")
	if err != nil {
		t.Fatal(err)
	}
	cases := map[string]string{
		"/d/a.mp4?sign=1":           "https://example.com/openlist/d/a.mp4?sign=1",
		"/openlist/d/a.mp4?sign=1":  "https://example.com/openlist/d/a.mp4?sign=1",
		"d/a.mp4":                   "https://example.com/openlist/d/a.mp4",
		"https://cdn.example.com/a": "https://cdn.example.com/a",
	}
	for raw, want := range cases {
		if got := client.ResolveURL(raw); got != want {
			t.Errorf("ResolveURL(%q) = %q, want %q", raw, got, want)
		}
	}
	if got, want := client.DownloadURL("/番剧/01.mp4", "abc"), "https://example.com/openlist/d/%E7%95%AA%E5%89%A7/01.mp4?sign=abc"; got != want {
		t.Errorf("DownloadURL = %q, want %q", got, want)
	}
}

func TestLooseEpisodeNumber(t *testing.T) {
	cases := map[string]int{
		"葬送的芙莉莲 - 01.mkv":               1,
		"[Group] Anime [1080p][12].mkv": 12,
		"Anime 720p x264.mkv":           0,
		"Anime 10bit.mkv":               0,
		"Anime 60fps.mkv":               0,
		"Anime - 05v2.mp4":              5,
	}
	for name, want := range cases {
		if got := looseEpisodeNumber(name); got != want {
			t.Errorf("looseEpisodeNumber(%q) = %d, want %d", name, got, want)
		}
	}
}

func TestIsExtraFile(t *testing.T) {
	extras := []string{"Anime OP.mkv", "Anime ED1.mp4", "Anime NCOP.mkv", "Anime PV.mkv", "Anime 预告.mp4", "Anime Sample.mkv"}
	for _, name := range extras {
		if !isExtraFile(name) {
			t.Errorf("isExtraFile(%q) = false, want true", name)
		}
	}
	episodes := []string{"Anime - 01.mkv", "Anime 12.mp4", "Anime Opening.mkv"}
	for _, name := range episodes {
		if isExtraFile(name) {
			t.Errorf("isExtraFile(%q) = true, want false", name)
		}
	}
}

func TestCleanPathConfinesToRoot(t *testing.T) {
	previous := config.Cfg.OpenList.Root
	config.Cfg.OpenList.Root = "/media"
	t.Cleanup(func() { config.Cfg.OpenList.Root = previous })

	if got, err := CleanPath("/media/anime/01.mp4"); err != nil || got != "/media/anime/01.mp4" {
		t.Fatalf("CleanPath inside root = %q, %v", got, err)
	}
	if _, err := CleanPath("/other/01.mp4"); err == nil {
		t.Fatal("expected path outside root to be rejected")
	}
	if _, err := CleanPath("/media/../secret"); err == nil {
		t.Fatal("expected traversal outside root to be rejected")
	}
}
