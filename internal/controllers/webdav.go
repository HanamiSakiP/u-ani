package controllers

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/db"
	"github.com/HanamiSakiP/u-ani/internal/logger"
	"github.com/HanamiSakiP/u-ani/internal/webdav"
)

const (
	webdavCollectPath = "/kazumiSync/uani-collectibles.json"
	webdavHistoryPath = "/kazumiSync/uani-history.json"
)

// WebDAVStatus is the public WebDAV sync configuration view.
type WebDAVStatus struct {
	URL              string `json:"url"`
	Username         string `json:"username"`
	PasswordSet      bool   `json:"password_set"`
	Enabled          bool   `json:"enabled"`
	SyncCollectibles bool   `json:"sync_collectibles"`
	SyncHistory      bool   `json:"sync_history"`
	SyncDirection    string `json:"sync_direction"`
	LastSync         int64  `json:"last_sync"`
}

type webdavCollectible struct {
	BangumiID int    `json:"bangumi_id"`
	Name      string `json:"name"`
	Type      int    `json:"type"`
	UpdatedAt int64  `json:"updated_at"`
}

type webdavSnapshot struct {
	Version      int                 `json:"version"`
	UpdatedAt    int64               `json:"updated_at"`
	Collectibles []webdavCollectible `json:"collectibles"`
}

type webdavHistorySnapshot struct {
	Version   int               `json:"version"`
	UpdatedAt int64             `json:"updated_at"`
	Entries   []db.WatchHistory `json:"entries"`
	Deleted   map[string]int64  `json:"deleted,omitempty"`
}

// GetWebDAVStatus returns the current WebDAV settings without the password.
func GetWebDAVStatus() WebDAVStatus {
	return WebDAVStatus{
		URL: config.Cfg.WebDAV.URL, Username: config.Cfg.WebDAV.Username,
		PasswordSet: config.Cfg.WebDAV.Password != "", Enabled: config.Cfg.WebDAV.Enabled,
		SyncCollectibles: config.Cfg.WebDAV.SyncCollectibles, SyncHistory: config.Cfg.WebDAV.SyncHistory,
		SyncDirection: config.Cfg.WebDAV.SyncDirection,
		LastSync:      config.Cfg.WebDAV.LastSync,
	}
}

// ConfigureWebDAV validates and persists WebDAV sync settings.
func ConfigureWebDAV(url, username, password *string, enabled, syncCollectibles, syncHistory *bool, direction *string) error {
	if url != nil {
		config.Cfg.WebDAV.URL = strings.TrimRight(strings.TrimSpace(*url), "/")
	}
	if username != nil {
		config.Cfg.WebDAV.Username = *username
	}
	if password != nil {
		config.Cfg.WebDAV.Password = *password
	}
	if enabled != nil {
		config.Cfg.WebDAV.Enabled = *enabled
	}
	if syncCollectibles != nil {
		config.Cfg.WebDAV.SyncCollectibles = *syncCollectibles
	}
	if syncHistory != nil {
		config.Cfg.WebDAV.SyncHistory = *syncHistory
	}
	if direction != nil {
		config.Cfg.WebDAV.SyncDirection = strings.ToLower(strings.TrimSpace(*direction))
	}
	if err := config.Validate(&config.Cfg); err != nil {
		return err
	}
	if config.ConfigFilePath == "" {
		return nil
	}
	return config.Cfg.Save()
}

// SyncWebDAV merges local collection states with the WebDAV snapshot.
func SyncWebDAV(direction string) (map[string]any, error) {
	if err := ensureDB(); err != nil {
		return nil, err
	}
	client, err := webdav.Current()
	if err != nil {
		return nil, err
	}
	local := localCollectibles()
	remote := webdavSnapshot{}
	if data, exists, err := client.Get(webdavCollectPath); err != nil {
		return nil, err
	} else if exists {
		_ = json.Unmarshal(data, &remote)
	}
	direction = strings.ToLower(strings.TrimSpace(direction))
	if direction == "" {
		direction = config.Cfg.WebDAV.SyncDirection
	}
	if direction == "" || direction == "bi" {
		direction = "download"
	}
	merged := local
	switch direction {
	case "upload":
		merged = local
	default:
		direction = "download"
		merged = remote.Collectibles
	}
	applied := 0
	for _, item := range merged {
		if err := db.Conn.SaveBangumiCollection(item.BangumiID, item.Type); err == nil {
			applied++
		}
	}
	if direction != "download" {
		snapshot := webdavSnapshot{Version: 1, UpdatedAt: time.Now().Unix(), Collectibles: merged}
		data, _ := json.MarshalIndent(snapshot, "", "  ")
		if err := client.Put(webdavCollectPath, data); err != nil {
			return nil, err
		}
	}
	result := map[string]any{"local": len(local), "remote": len(remote.Collectibles), "merged": len(merged), "applied": applied, "direction": direction}
	if history, err := SyncWebDAVHistory(); err != nil {
		if config.Cfg.WebDAV.SyncHistory {
			result["history_error"] = err.Error()
		}
	} else {
		result["history"] = history
	}
	config.Cfg.WebDAV.LastSync = time.Now().Unix()
	if config.ConfigFilePath != "" {
		_ = config.Cfg.Save()
	}
	return result, nil
}

func localCollectibles() []webdavCollectible {
	followed, err := db.Conn.AllFollowed()
	if err != nil {
		return nil
	}
	out := []webdavCollectible{}
	for _, item := range followed {
		if item.Status == db.FollowedStatusDeleted || item.IsScript {
			continue
		}
		subjectID, err := db.Conn.GetSubjectIDByBangumiName(item.BangumiName)
		if err != nil {
			continue
		}
		collectionType := 3
		if value, err := db.Conn.GetBangumiCollection(subjectID); err == nil && value > 0 {
			collectionType = value
		}
		out = append(out, webdavCollectible{BangumiID: subjectID, Name: item.BangumiName, Type: collectionType, UpdatedAt: item.UpdatedTime})
	}
	return out
}

func mergeCollectibles(local, remote []webdavCollectible) []webdavCollectible {
	byID := map[int]webdavCollectible{}
	for _, item := range local {
		byID[item.BangumiID] = item
	}
	for _, item := range remote {
		if current, ok := byID[item.BangumiID]; !ok || item.UpdatedAt > current.UpdatedAt {
			byID[item.BangumiID] = item
		}
	}
	out := make([]webdavCollectible, 0, len(byID))
	for _, item := range byID {
		out = append(out, item)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].BangumiID < out[j].BangumiID })
	return out
}

// WebDAVSyncSummary formats a short summary.
func WebDAVSyncSummary(result map[string]any) string {
	message := fmt.Sprintf("WebDAV 同步完成：本地 %v，远端 %v，合并 %v", result["local"], result["remote"], result["merged"])
	if history, ok := result["history"].(map[string]any); ok {
		if _, skipped := history["skipped"]; !skipped {
			message += fmt.Sprintf("；观看历史 %v 条", history["merged"])
		}
	}
	if errText, ok := result["history_error"]; ok {
		message += fmt.Sprintf("；观看历史同步失败：%v", errText)
	}
	return message
}

// SyncWebDAVHistory merges local watch history with the history snapshot on
// WebDAV. Unlike collectibles the merge is always bidirectional: the newest
// progress for each episode wins, and tombstones prevent deleted history from
// being resurrected by another device.
func SyncWebDAVHistory() (map[string]any, error) {
	if !config.Cfg.WebDAV.SyncHistory {
		return map[string]any{"skipped": "sync_history disabled"}, nil
	}
	if !config.Cfg.WebDAV.Enabled || strings.TrimSpace(config.Cfg.WebDAV.URL) == "" {
		return map[string]any{"skipped": "webdav disabled"}, nil
	}
	if err := ensureDB(); err != nil {
		return nil, err
	}
	client, err := webdav.Current()
	if err != nil {
		return nil, err
	}
	localEntries, err := db.Conn.ListWatchHistory()
	if err != nil {
		return nil, err
	}
	localDeleted, err := db.Conn.ListWatchHistoryTombstones()
	if err != nil {
		return nil, err
	}
	remote := webdavHistorySnapshot{}
	if data, exists, err := client.Get(webdavHistoryPath); err != nil {
		return nil, err
	} else if exists && len(data) > 0 {
		if err := json.Unmarshal(data, &remote); err != nil {
			return nil, fmt.Errorf("decode WebDAV history snapshot: %w", err)
		}
	}
	entries, deleted := mergeWatchHistory(localEntries, localDeleted, remote.Entries, remote.Deleted)
	if err := db.Conn.ReplaceWatchHistory(entries); err != nil {
		return nil, err
	}
	if err := db.Conn.ReplaceWatchHistoryTombstones(deleted); err != nil {
		return nil, err
	}
	snapshot := webdavHistorySnapshot{Version: 1, UpdatedAt: time.Now().Unix(), Entries: entries, Deleted: deleted}
	data, err := json.MarshalIndent(snapshot, "", "  ")
	if err != nil {
		return nil, err
	}
	if err := client.Put(webdavHistoryPath, data); err != nil {
		return nil, err
	}
	return map[string]any{
		"local": len(localEntries), "remote": len(remote.Entries),
		"merged": len(entries), "deleted": len(deleted),
	}, nil
}

func mergeWatchHistory(local []db.WatchHistory, localDeleted map[string]int64, remote []db.WatchHistory, remoteDeleted map[string]int64) ([]db.WatchHistory, map[string]int64) {
	deleted := map[string]int64{}
	for _, source := range []map[string]int64{localDeleted, remoteDeleted} {
		for key, ts := range source {
			if key == "" {
				continue
			}
			if ts > deleted[key] {
				deleted[key] = ts
			}
		}
	}
	byKey := map[string]db.WatchHistory{}
	add := func(item db.WatchHistory) {
		normalizeHistoryItem(&item)
		if item.UpdatedTime <= 0 {
			item.UpdatedTime = time.Now().Unix()
		}
		group := db.WatchHistoryGroupKey(item)
		if ts, ok := deleted["*"]; ok && ts >= item.UpdatedTime {
			return
		}
		if ts, ok := deleted[group]; ok && ts >= item.UpdatedTime {
			return
		}
		key := fmt.Sprintf("%s\x1f%d\x1f%d", group, item.Episode, item.Road)
		current, ok := byKey[key]
		if !ok || item.UpdatedTime > current.UpdatedTime || (item.UpdatedTime == current.UpdatedTime && item.Progress > current.Progress) {
			byKey[key] = item
		}
	}
	for _, item := range local {
		add(item)
	}
	for _, item := range remote {
		add(item)
	}
	out := make([]db.WatchHistory, 0, len(byKey))
	for _, item := range byKey {
		out = append(out, item)
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].UpdatedTime != out[j].UpdatedTime {
			return out[i].UpdatedTime > out[j].UpdatedTime
		}
		return out[i].BangumiName < out[j].BangumiName
	})
	return out, deleted
}

var (
	historySyncMu    sync.Mutex
	historySyncTimer *time.Timer
)

// scheduleHistorySync coalesces frequent progress updates into one background
// WebDAV merge shortly after playback pauses or stops.
func scheduleHistorySync() {
	cfg := config.Cfg.WebDAV
	if !cfg.Enabled || !cfg.SyncHistory || strings.TrimSpace(cfg.URL) == "" {
		return
	}
	historySyncMu.Lock()
	defer historySyncMu.Unlock()
	if historySyncTimer != nil {
		historySyncTimer.Stop()
	}
	historySyncTimer = time.AfterFunc(8*time.Second, func() {
		if _, err := SyncWebDAVHistory(); err != nil {
			logger.Warning("WebDAV history sync failed: %v", err)
		}
	})
}

// HistorySyncSummary formats a short history sync summary.
func HistorySyncSummary(result map[string]any) string {
	if result == nil {
		return ""
	}
	if skipped, ok := result["skipped"]; ok {
		return fmt.Sprintf("观看历史同步已跳过：%v", skipped)
	}
	return fmt.Sprintf("观看历史同步完成：本地 %v，远端 %v，合并 %v", result["local"], result["remote"], result["merged"])
}
