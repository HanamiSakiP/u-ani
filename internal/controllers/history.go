package controllers

import (
	"fmt"
	"math"
	"strings"
	"time"
	"unicode"

	"github.com/HanamiSakiP/u-ani/internal/db"
)

// WatchHistoryEntry is one grouped row on the history page: the newest
// progress of a series plus the number of watched episodes in that group.
type WatchHistoryEntry struct {
	db.WatchHistory
	Key      string `json:"key"`
	Count    int    `json:"count"`
	Finished bool   `json:"finished"`
}

func normalizeHistoryItem(item *db.WatchHistory) {
	if item == nil {
		return
	}
	item.Kind = db.NormalizeWatchHistoryKind(item.Kind)
	item.BangumiName = strings.TrimSpace(item.BangumiName)
	item.Source = strings.TrimSpace(item.Source)
	if item.Kind == "offline" || item.Source == "" {
		item.Source = "local"
	}
	if item.Progress < 0 || math.IsNaN(item.Progress) || math.IsInf(item.Progress, 0) {
		item.Progress = 0
	}
	if item.Duration < 0 || math.IsNaN(item.Duration) || math.IsInf(item.Duration, 0) {
		item.Duration = 0
	}
	if item.Duration > 0 && item.Progress > item.Duration {
		item.Progress = item.Duration
	}
	// Near the end of the video the episode is treated as finished, matching
	// Kazumi's behavior of clearing the resume position.
	if item.Duration > 0 && item.Progress >= item.Duration-15 {
		item.Progress = 0
	}
}

// ListWatchHistory returns one entry per series/source, newest first.
func ListWatchHistory() ([]WatchHistoryEntry, error) {
	if err := ensureDB(); err != nil {
		return nil, err
	}
	rows, err := db.Conn.ListWatchHistory()
	if err != nil {
		return nil, err
	}
	out := []WatchHistoryEntry{}
	index := map[string]int{}
	episodes := map[string]map[int]bool{}
	for _, row := range rows {
		normalizeHistoryItem(&row)
		key := db.WatchHistoryGroupKey(row)
		if at, ok := index[key]; ok {
			if episodes[key] == nil {
				episodes[key] = map[int]bool{}
			}
			episodes[key][row.Episode] = true
			out[at].Count = len(episodes[key])
			continue
		}
		index[key] = len(out)
		episodes[key] = map[int]bool{row.Episode: true}
		out = append(out, WatchHistoryEntry{
			WatchHistory: row,
			Key:          key,
			Count:        1,
			Finished:     row.Duration > 0 && row.Progress <= 0,
		})
	}
	return out, nil
}

// WatchHistoryShowEntry is one episode's newest progress for a series. It is
// used by the detail page's local info panel.
type WatchHistoryShowEntry struct {
	db.WatchHistory
	Finished bool `json:"finished"`
}

// ListWatchHistoryForShow returns the newest progress per episode for one
// series, newest first. Rows match by subject id when available, and fall back
// to the series name so history recorded before a Bangumi link still shows up.
func ListWatchHistoryForShow(subjectID int, name string) ([]WatchHistoryShowEntry, error) {
	if err := ensureDB(); err != nil {
		return nil, err
	}
	names := map[string]bool{}
	if normalized := normalizeHistoryName(name); normalized != "" {
		names[normalized] = true
	}
	out := []WatchHistoryShowEntry{}
	if subjectID <= 0 && len(names) == 0 {
		return out, nil
	}
	rows, err := db.Conn.ListWatchHistory()
	if err != nil {
		return nil, err
	}
	seen := map[int]bool{}
	for _, row := range rows {
		normalizeHistoryItem(&row)
		if !historyMatchesShow(row, subjectID, names) || seen[row.Episode] {
			continue
		}
		seen[row.Episode] = true
		out = append(out, WatchHistoryShowEntry{
			WatchHistory: row,
			Finished:     row.Duration > 0 && row.Progress <= 0,
		})
	}
	return out, nil
}

func historyMatchesShow(item db.WatchHistory, subjectID int, names map[string]bool) bool {
	if subjectID > 0 && item.SubjectID == subjectID {
		return true
	}
	if len(names) == 0 {
		return false
	}
	return names[normalizeHistoryName(item.BangumiName)] || names[normalizeHistoryName(item.DisplayName)]
}

// normalizeHistoryName mirrors the Web UI's name matching so episode rows can
// be found even when their stored title only differs by punctuation or spaces.
func normalizeHistoryName(value string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(strings.TrimSpace(value)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// RecordWatchHistory upserts one episode's playback position.
func RecordWatchHistory(item db.WatchHistory) (db.WatchHistory, error) {
	if err := ensureDB(); err != nil {
		return item, err
	}
	normalizeHistoryItem(&item)
	if item.BangumiName == "" {
		return item, fmt.Errorf("bangumi_name is required")
	}
	if item.Episode <= 0 {
		return item, fmt.Errorf("episode should be positive")
	}
	if item.UpdatedTime <= 0 {
		item.UpdatedTime = time.Now().Unix()
	}
	if err := db.Conn.SaveWatchHistory(&item); err != nil {
		return item, err
	}
	scheduleHistorySync()
	return item, nil
}

// FindWatchHistoryProgress returns the saved position for one episode. If the
// exact streaming rule has no record, other rules for the same episode match.
func FindWatchHistoryProgress(subjectID int, name string, episode int, kind, source string) (*db.WatchHistory, error) {
	if err := ensureDB(); err != nil {
		return nil, err
	}
	name = strings.TrimSpace(name)
	kind = db.NormalizeWatchHistoryKind(kind)
	source = strings.TrimSpace(source)
	if kind == "offline" {
		source = "local"
	}
	item, err := db.Conn.FindWatchHistory(subjectID, name, episode, kind, source)
	if err == nil {
		return item, nil
	}
	if err != db.ErrNotFound || source == "" || source == "local" {
		if err == db.ErrNotFound {
			return nil, nil
		}
		return nil, err
	}
	item, err = db.Conn.FindWatchHistory(subjectID, name, episode, kind, "")
	if err == db.ErrNotFound {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return item, nil
}

// DeleteWatchHistoryGroup removes a whole series history card.
func DeleteWatchHistoryGroup(subjectID int, name, kind, source string) error {
	if err := ensureDB(); err != nil {
		return err
	}
	item := db.WatchHistory{SubjectID: subjectID, BangumiName: name, Kind: kind, Source: source}
	normalizeHistoryItem(&item)
	key := db.WatchHistoryGroupKey(item)
	if subjectID > 0 {
		if err := db.Conn.DeleteWatchHistoryGroup(subjectID, item.BangumiName, item.Kind, item.Source); err != nil {
			return err
		}
	} else if err := db.Conn.DeleteWatchHistoryGroupByName(item.BangumiName, item.Kind, item.Source); err != nil {
		return err
	}
	if err := db.Conn.SaveWatchHistoryTombstone(key, time.Now().Unix()); err != nil {
		return err
	}
	scheduleHistorySync()
	return nil
}

// ClearWatchHistory removes every history row and records a clear-all
// tombstone so WebDAV peers also drop their local copies.
func ClearWatchHistory() error {
	if err := ensureDB(); err != nil {
		return err
	}
	if err := db.Conn.ClearWatchHistory(); err != nil {
		return err
	}
	if err := db.Conn.SaveWatchHistoryTombstone("*", time.Now().Unix()); err != nil {
		return err
	}
	scheduleHistorySync()
	return nil
}
