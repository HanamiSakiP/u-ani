package controllers

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/db"
	"github.com/HanamiSakiP/u-ani/internal/kazumi"
	"github.com/HanamiSakiP/u-ani/internal/model"
)

func TestMaxCalendarEpisode(t *testing.T) {
	episodes := []model.Episode{{Episode: 3}, {Episode: 12}, {Episode: 0}, {Episode: 7}}
	if got := maxCalendarEpisode(episodes); got != 12 {
		t.Fatalf("maxCalendarEpisode = %d, want 12", got)
	}
	if got := maxCalendarEpisode(nil); got != 0 {
		t.Fatalf("maxCalendarEpisode(nil) = %d, want 0", got)
	}
}

func TestNormalizeCalendarEpisodeNames(t *testing.T) {
	got := normalizeCalendarEpisodeNames([]string{" A ", "", "A", "B", "  "})
	if len(got) != 2 || got[0] != "A" || got[1] != "B" {
		t.Fatalf("normalizeCalendarEpisodeNames = %#v, want [A B]", got)
	}
}

func TestCalendarKazumiSearchNamesIncludesAliases(t *testing.T) {
	setupControllersDB(t)
	if err := db.Conn.SaveBangumi(model.WebsiteBangumi{ID: "b1", Name: "Test Anime", UpdateDay: "Mon"}); err != nil {
		t.Fatal(err)
	}
	if err := db.Conn.SaveFollowed(&db.Followed{
		BangumiName: "Test Anime",
		Episodes:    map[int]bool{},
		Status:      db.FollowedStatusFollowed,
		DisplayName: "测试番剧",
	}); err != nil {
		t.Fatal(err)
	}
	if err := db.Conn.SaveManualBangumi(&db.ManualBangumi{
		BangumiName: "Test Anime",
		SearchNames: []string{"Test Anime JP"},
	}); err != nil {
		t.Fatal(err)
	}
	if err := db.Conn.SaveCustomAlias("Test Anime", "Test Anime Custom"); err != nil {
		t.Fatal(err)
	}

	names := calendarKazumiSearchNames("Test Anime")
	want := []string{"Test Anime", "测试番剧", "Test Anime JP", "Test Anime Custom"}
	for _, value := range want {
		found := false
		for _, name := range names {
			if name == value {
				found = true
				break
			}
		}
		if !found {
			t.Fatalf("calendarKazumiSearchNames = %#v, missing %q", names, value)
		}
	}
}

func TestCalendarEpisodeCacheRoundTrip(t *testing.T) {
	oldCache := config.Cfg.CachePath
	config.Cfg.CachePath = t.TempDir()
	defer func() { config.Cfg.CachePath = oldCache }()

	if cache := CalendarEpisodeCache(); len(cache) != 0 {
		t.Fatalf("empty cache = %#v", cache)
	}

	calendarEpisodesMu.Lock()
	cache := readCalendarEpisodesLocked()
	cache["Test Anime"] = CalendarEpisodeEntry{Episode: 9, UpdatedAt: 123456}
	err := writeCalendarEpisodesLocked(cache)
	calendarEpisodesMu.Unlock()
	if err != nil {
		t.Fatal(err)
	}

	loaded := CalendarEpisodeCache()
	entry, ok := loaded["Test Anime"]
	if !ok || entry.Episode != 9 || entry.UpdatedAt != 123456 {
		t.Fatalf("loaded cache = %#v", loaded)
	}
}

func TestFindKazumiSourceCandidatesFallsBackToFirstResult(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/search":
			fmt.Fprint(w, `<html><body>
				<div class="item"><h2>转生成为魔剑了 第二季</h2><a href="/show/1">详情</a></div>
			</body></html>`)
		case "/show/1":
			fmt.Fprint(w, `<html><body>
				<div class="road"><a href="/play/1/1">第01集</a><a href="/play/1/2">第02集</a></div>
			</body></html>`)
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()

	rule := &kazumi.Rule{
		Name:          "giriGiriLove",
		BaseURL:       server.URL + "/",
		SearchURL:     server.URL + "/search?q=@keyword",
		SearchList:    "//div[@class='item']",
		SearchName:    "//h2",
		SearchResult:  "//a",
		ChapterRoads:  "//div[@class='road']",
		ChapterResult: "//a",
	}

	// The subscription name and the rule's localized title do not share a
	// usable substring, so the strict match is empty and the first result is
	// used as a fallback, just like the watch page.
	strict, fallback, err := findKazumiSourceCandidates([]*kazumi.Rule{rule}, []string{"转生就是剑 第二季"})
	if err != nil {
		t.Fatal(err)
	}
	if strict.rule != nil {
		t.Fatalf("expected no strict match, got %#v", strict)
	}
	if fallback.name != "转生成为魔剑了 第二季" {
		t.Fatalf("fallback = %#v, want the first rule result", fallback)
	}
	episode, ok := kazumiLatestFromCandidate(fallback)
	if !ok || episode != 2 {
		t.Fatalf("kazumiLatestFromCandidate = %d, %v; want 2, true", episode, ok)
	}
}
