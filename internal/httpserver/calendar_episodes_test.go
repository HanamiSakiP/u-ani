package httpserver

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/controllers"
)

func TestCalendarIncludesLatestEpisodeCache(t *testing.T) {
	setupHTTPTest(t)
	seedBangumi(t, "", 0)

	dir := controllers.KazumiCacheDir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	cache := `{"Test Anime":{"episode":12,"updated_at":123456,"source":"kazumi"}}`
	if err := os.WriteFile(filepath.Join(dir, "calendar_episodes.json"), []byte(cache), 0o644); err != nil {
		t.Fatal(err)
	}

	server := httptest.NewServer(Handler())
	defer server.Close()
	resp := request(t, server, http.MethodGet, "/api/calendar", nil, "")
	calendar := decodeJSON(t, resp)
	mon, _ := calendar["mon"].([]any)
	if len(mon) != 1 {
		t.Fatalf("calendar mon = %#v", calendar["mon"])
	}
	entry, _ := mon[0].(map[string]any)
	if entry["latest_episode"] != float64(12) {
		t.Fatalf("latest_episode = %#v, want 12", entry["latest_episode"])
	}
	if entry["latest_episode_updated"] != float64(123456) {
		t.Fatalf("latest_episode_updated = %#v, want 123456", entry["latest_episode_updated"])
	}
	if entry["latest_episode_source"] != "kazumi" {
		t.Fatalf("latest_episode_source = %#v, want kazumi", entry["latest_episode_source"])
	}
}
