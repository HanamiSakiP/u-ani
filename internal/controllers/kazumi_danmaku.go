package controllers

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/danmaku"
	"github.com/HanamiSakiP/u-ani/internal/db"
)

// KazumiDanmakuCacheInfo describes the companion danmaku cache of one
// downloaded media file.
type KazumiDanmakuCacheInfo struct {
	Cached  bool   `json:"cached"`
	Count   int    `json:"count"`
	AnimeID int64  `json:"anime_id,omitempty"`
	Path    string `json:"path,omitempty"`
}

// normalizeKazumiDanmakuPath accepts the URLs used by the Web UI and returns a
// path relative to the Kazumi download directory.
func normalizeKazumiDanmakuPath(raw string) string {
	path := strings.TrimSpace(raw)
	path = strings.TrimPrefix(path, "/")
	path = strings.TrimPrefix(path, "kazumi-files/")
	return path
}

// kazumiDanmakuCacheCandidatesFor returns every cache filename uani and
// Kazumi may have written for a video. uani writes <episode>.danmaku.json,
// while older/renamed files can use <video-name>.danmaku.json.
func kazumiDanmakuCacheCandidatesFor(rel string, episodes []int) ([]string, error) {
	abs, err := kazumiFileAbs(normalizeKazumiDanmakuPath(rel))
	if err != nil {
		return nil, err
	}
	dir := filepath.Dir(abs)
	candidates := make([]string, 0, len(episodes)+1)
	add := func(value string) {
		for _, existing := range candidates {
			if existing == value {
				return
			}
		}
		candidates = append(candidates, value)
	}
	for _, episode := range episodes {
		if episode > 0 {
			add(filepath.Join(dir, fmt.Sprintf("%d.danmaku.json", episode)))
		}
	}
	add(strings.TrimSuffix(abs, filepath.Ext(abs)) + ".danmaku.json")
	return candidates, nil
}

func kazumiDanmakuCacheCandidates(rel string, episode int) ([]string, error) {
	return kazumiDanmakuCacheCandidatesFor(rel, []int{episode})
}

// kazumiDanmakuEpisodeCandidates returns the episode numbers that may be
// encoded in a filename. Download records usually provide the right number,
// but legacy files may be named "EP03.mp4" or "Show.03.1080p.mp4".
func kazumiDanmakuEpisodeCandidates(abs string, episode int) []int {
	seen := map[int]bool{}
	out := make([]int, 0, 4)
	add := func(value int) {
		if value <= 0 || seen[value] {
			return
		}
		seen[value] = true
		out = append(out, value)
	}
	add(episode)
	base := filepath.Base(abs)
	add(episodeFromFileName(base))
	stem := strings.TrimSuffix(base, filepath.Ext(base))
	for index := 0; index < len(stem); {
		if stem[index] < '0' || stem[index] > '9' {
			index++
			continue
		}
		end := index
		for end < len(stem) && stem[end] >= '0' && stem[end] <= '9' {
			end++
		}
		if value, err := strconv.Atoi(stem[index:end]); err == nil {
			add(value)
		}
		index = end
	}
	return out
}

func kazumiDanmakuReadCandidates(rel string, episode int) ([]string, error) {
	abs, err := kazumiFileAbs(normalizeKazumiDanmakuPath(rel))
	if err != nil {
		return nil, err
	}
	return kazumiDanmakuCacheCandidatesFor(rel, kazumiDanmakuEpisodeCandidates(abs, episode))
}

// ReadKazumiDanmakuCache loads the companion cache next to a downloaded video.
// The returned path is the cache file that was actually used.
func ReadKazumiDanmakuCache(rel string, episode int) ([]danmaku.Entry, int64, string, bool) {
	candidates, err := kazumiDanmakuReadCandidates(rel, episode)
	if err != nil {
		return nil, 0, "", false
	}
	for _, candidate := range candidates {
		data, err := os.ReadFile(candidate)
		if err != nil {
			continue
		}
		items, animeID, err := danmaku.ParseCached(data)
		if err != nil {
			continue
		}
		return items, animeID, candidate, true
	}
	return nil, 0, "", false
}

// KazumiDanmakuCacheStatus reports whether a video already has a companion
// danmaku cache and, for reasonably sized files, how many comments it holds.
// Very large caches are reported as cached without parsing them so listing a
// big library does not read hundreds of megabytes on every refresh.
func KazumiDanmakuCacheStatus(rel string, episode int) (bool, int) {
	const countLimit = 4 << 20 // 4 MiB
	candidates, err := kazumiDanmakuReadCandidates(rel, episode)
	if err != nil {
		return false, 0
	}
	for _, candidate := range candidates {
		info, err := os.Stat(candidate)
		if err != nil || info.IsDir() {
			continue
		}
		if info.Size() > countLimit {
			return true, 0
		}
		data, err := os.ReadFile(candidate)
		if err != nil {
			continue
		}
		items, _, err := danmaku.ParseCached(data)
		if err != nil {
			continue
		}
		return true, len(items)
	}
	return false, 0
}

// CacheKazumiDanmakuForFile fetches and stores danmaku for one downloaded
// video. It is used by the Web UI's independent "缓存弹幕" action so users do
// not have to re-download an episode to obtain its danmaku cache.
func CacheKazumiDanmakuForFile(rel string, bangumiID, episode int, name string) (*KazumiDanmakuCacheInfo, error) {
	clean := normalizeKazumiDanmakuPath(rel)
	abs, err := kazumiFileAbs(clean)
	if err != nil {
		return nil, err
	}
	if episode <= 0 {
		if candidates := kazumiDanmakuEpisodeCandidates(abs, 0); len(candidates) > 0 {
			episode = candidates[0]
		}
	}
	if episode <= 0 {
		return nil, fmt.Errorf("分集编号不能为空")
	}
	if bangumiID <= 0 {
		bangumiID = resolveKazumiDanmakuBangumiID(clean, name, episode)
	}
	if bangumiID <= 0 {
		return nil, fmt.Errorf("该视频没有关联 Bangumi 条目，无法自动缓存弹幕")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	client := danmaku.NewFromConfig()
	entries, animeID, err := client.CommentsByBangumiEpisode(ctx, bangumiID, episode)
	if err != nil {
		return nil, err
	}
	// Mirror the player's automatic matching: some Bangumi entries have no
	// DanDanPlay bgm.tv mapping, so try a title search before giving up.
	if animeID == 0 && len(entries) == 0 && strings.TrimSpace(name) != "" {
		if animes, searchErr := client.Search(ctx, name); searchErr == nil {
			for index, anime := range animes {
				if index >= 3 || anime.AnimeID <= 1 || anime.AnimeID >= 100000 {
					break
				}
				found, fetchErr := client.CommentsByAnimeEpisode(ctx, anime.AnimeID, episode)
				if fetchErr != nil || len(found) == 0 {
					continue
				}
				entries, animeID = found, anime.AnimeID
				break
			}
		}
	}
	if len(entries) == 0 {
		return nil, fmt.Errorf("这一集没有获取到弹幕")
	}
	data, err := danmaku.MarshalCached(entries, animeID)
	if err != nil {
		return nil, err
	}
	target := filepath.Join(filepath.Dir(abs), fmt.Sprintf("%d.danmaku.json", episode))
	if err := writeKazumiDanmakuCache(target, data); err != nil {
		return nil, err
	}
	return &KazumiDanmakuCacheInfo{
		Cached:  true,
		Count:   len(entries),
		AnimeID: animeID,
		Path:    target,
	}, nil
}

// DeleteKazumiDanmakuCache removes every companion cache for one video.
func DeleteKazumiDanmakuCache(rel string, episode int) error {
	clean := normalizeKazumiDanmakuPath(rel)
	if episode <= 0 {
		if abs, err := kazumiFileAbs(clean); err == nil {
			if candidates := kazumiDanmakuEpisodeCandidates(abs, 0); len(candidates) > 0 {
				episode = candidates[0]
			}
		}
	}
	candidates, err := kazumiDanmakuCacheCandidates(clean, episode)
	if err != nil {
		return err
	}
	for _, candidate := range candidates {
		if err := os.Remove(candidate); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	return nil
}

// resolveKazumiDanmakuBangumiID finds the bgm.tv subject linked to a download.
// The request may only carry a file path, so fall back to the completed task
// record and finally to the series name.
func resolveKazumiDanmakuBangumiID(rel, name string, episode int) int {
	if db.Conn == nil {
		return 0
	}
	clean := strings.TrimPrefix(filepath.ToSlash(filepath.Clean(filepath.FromSlash(rel))), "./")
	if clean != "" {
		if tasks, err := db.Conn.AllKazumiDownloads(); err == nil {
			for _, task := range tasks {
				if task.BangumiID <= 0 {
					continue
				}
				if normalizeKazumiDanmakuPath(task.Path) == clean {
					return task.BangumiID
				}
			}
			if name != "" {
				for _, task := range tasks {
					if task.BangumiID > 0 && task.Episode == episode && strings.TrimSpace(task.Name) == strings.TrimSpace(name) {
						return task.BangumiID
					}
				}
			}
		}
	}
	lookup := strings.TrimSpace(name)
	if lookup == "" {
		lookup = firstPathSegment(clean)
	}
	if lookup != "" {
		if subjectID, err := db.Conn.GetSubjectIDByBangumiName(lookup); err == nil && subjectID > 0 {
			return subjectID
		}
	}
	return 0
}

func writeKazumiDanmakuCache(target string, data []byte) error {
	temp := target + ".tmp"
	if err := os.WriteFile(temp, data, 0o644); err != nil {
		return err
	}
	if err := os.Rename(temp, target); err != nil {
		_ = os.Remove(temp)
		return err
	}
	return nil
}
