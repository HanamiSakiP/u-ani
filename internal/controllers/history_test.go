package controllers

import (
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/db"
)

func TestWatchHistoryLifecycle(t *testing.T) {
	setupControllersDB(t)

	base := db.WatchHistory{
		SubjectID: 101, BangumiName: "葬送的芙莉莲", DisplayName: "葬送的芙莉莲",
		Episode: 3, Kind: "online", Source: "mikan", SourceName: "Mikan",
		SourceURL: "https://example.test/anime", EpisodeIndex: 2,
		Progress: 120, Duration: 1440, UpdatedTime: 100,
	}
	if _, err := RecordWatchHistory(base); err != nil {
		t.Fatal(err)
	}
	second := base
	second.Episode = 4
	second.Progress = 30
	second.UpdatedTime = 200
	if _, err := RecordWatchHistory(second); err != nil {
		t.Fatal(err)
	}

	entries, err := ListWatchHistory()
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 1 {
		t.Fatalf("entries = %#v, want one grouped series", entries)
	}
	if entries[0].Episode != 4 || entries[0].Count != 2 {
		t.Fatalf("grouped entry = %#v", entries[0])
	}

	found, err := FindWatchHistoryProgress(101, "葬送的芙莉莲", 3, "online", "mikan")
	if err != nil {
		t.Fatal(err)
	}
	if found == nil || found.Progress != 120 {
		t.Fatalf("progress = %#v", found)
	}
	if found, _ := FindWatchHistoryProgress(101, "葬送的芙莉莲", 3, "online", "other-rule"); found == nil || found.Progress != 120 {
		t.Fatalf("rule fallback progress = %#v", found)
	}

	if err := DeleteWatchHistoryGroup(101, "葬送的芙莉莲", "online", "mikan"); err != nil {
		t.Fatal(err)
	}
	entries, err = ListWatchHistory()
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("entries after delete = %#v", entries)
	}
	tombstones, err := db.Conn.ListWatchHistoryTombstones()
	if err != nil {
		t.Fatal(err)
	}
	if len(tombstones) != 1 {
		t.Fatalf("tombstones = %#v", tombstones)
	}

	if err := ClearWatchHistory(); err != nil {
		t.Fatal(err)
	}
	tombstones, err = db.Conn.ListWatchHistoryTombstones()
	if err != nil {
		t.Fatal(err)
	}
	if tombstones["*"] == 0 {
		t.Fatalf("clear-all tombstone missing: %#v", tombstones)
	}
}

func TestMergeWatchHistoryUsesNewestAndHonorsTombstones(t *testing.T) {
	group := func(progress float64, updated int64) db.WatchHistory {
		return db.WatchHistory{
			SubjectID: 7, BangumiName: "测试番剧", Episode: 1, Kind: "online",
			Source: "rule", Progress: progress, Duration: 1000, UpdatedTime: updated,
		}
	}
	local := []db.WatchHistory{group(10, 100)}
	remote := []db.WatchHistory{group(50, 200)}
	merged, _ := mergeWatchHistory(local, nil, remote, nil)
	if len(merged) != 1 || merged[0].Progress != 50 {
		t.Fatalf("merged = %#v", merged)
	}

	key := db.WatchHistoryGroupKey(local[0])
	merged, deleted := mergeWatchHistory(local, map[string]int64{key: 300}, remote, nil)
	if len(merged) != 0 {
		t.Fatalf("tombstone should remove entries, got %#v", merged)
	}
	if deleted[key] != 300 {
		t.Fatalf("deleted = %#v", deleted)
	}

	newer := group(80, 400)
	merged, _ = mergeWatchHistory([]db.WatchHistory{newer}, map[string]int64{key: 300}, remote, nil)
	if len(merged) != 1 || merged[0].Progress != 80 {
		t.Fatalf("newer progress should survive tombstone: %#v", merged)
	}
}
