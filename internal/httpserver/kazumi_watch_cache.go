package httpserver

import (
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"sort"
	"sync"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/controllers"
)

// Network-backed playback data (rule search results, episode roads and
// per-episode comments) used to be re-fetched every time the pre-play page
// opened, so the local parts of the page showed up immediately while sources
// and comments lagged behind by several seconds. These caches let the page
// paint the last known payload at once and refresh it in the background, the
// same way the timeline/recommendation caches already work.

const (
	watchSourcesTTL   = 30 * time.Minute
	watchChaptersTTL  = 30 * time.Minute
	episodeCommentTTL = 6 * time.Hour

	// Entries older than this are dropped when the cache is written. They are
	// never served after this age, so keeping them around only wastes space.
	watchCacheMaxAge = 14 * 24 * time.Hour
	watchCacheMaxEnt = 400
)

type jsonCacheEntry struct {
	At   time.Time       `json:"at"`
	Data json.RawMessage `json:"data"`
}

type jsonCacheStore struct {
	mu         sync.Mutex
	filename   string
	dir        string
	entries    map[string]jsonCacheEntry
	refreshing map[string]bool
	loaded     bool
}

func newJSONCacheStore(filename string) *jsonCacheStore {
	return &jsonCacheStore{
		filename:   filename,
		entries:    map[string]jsonCacheEntry{},
		refreshing: map[string]bool{},
	}
}

var (
	watchSourcesCache    = newJSONCacheStore("watch-sources.json")
	watchChaptersCache   = newJSONCacheStore("watch-chapters.json")
	episodeCommentsCache = newJSONCacheStore("episode-comments.json")
)

func (s *jsonCacheStore) path() string {
	return filepath.Join(controllers.KazumiCacheDir(), s.filename)
}

// ensureLoadedLocked loads the cache lazily. The cache directory can change
// between test runs (and after a data directory switch), so a different
// directory invalidates the in-memory copy instead of serving stale paths.
func (s *jsonCacheStore) ensureLoadedLocked() {
	dir := controllers.KazumiCacheDir()
	if s.loaded && s.dir == dir {
		return
	}
	s.dir = dir
	s.loaded = true
	s.entries = map[string]jsonCacheEntry{}
	s.refreshing = map[string]bool{}
	data, err := os.ReadFile(s.path())
	if err != nil {
		return
	}
	var entries map[string]jsonCacheEntry
	if json.Unmarshal(data, &entries) != nil {
		return
	}
	for key, entry := range entries {
		if entry.Data == nil || time.Since(entry.At) > watchCacheMaxAge {
			continue
		}
		s.entries[key] = entry
	}
}

// get returns a cached payload together with the time it was stored. The
// caller decides whether it is fresh enough to serve without a refresh.
func (s *jsonCacheStore) get(key string) (json.RawMessage, time.Time, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLoadedLocked()
	entry, ok := s.entries[key]
	if !ok || entry.Data == nil || time.Since(entry.At) > watchCacheMaxAge {
		return nil, time.Time{}, false
	}
	return entry.Data, entry.At, true
}

func (s *jsonCacheStore) set(key string, value any) {
	data, err := json.Marshal(value)
	if err != nil {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.ensureLoadedLocked()
	s.entries[key] = jsonCacheEntry{At: time.Now(), Data: data}
	s.saveLocked()
}

func (s *jsonCacheStore) saveLocked() {
	type keyedEntry struct {
		key   string
		entry jsonCacheEntry
	}
	items := make([]keyedEntry, 0, len(s.entries))
	now := time.Now()
	for key, entry := range s.entries {
		if entry.Data == nil || now.Sub(entry.At) > watchCacheMaxAge {
			delete(s.entries, key)
			continue
		}
		items = append(items, keyedEntry{key: key, entry: entry})
	}
	// Keep the file bounded: drop the oldest entries when there are too many.
	if len(items) > watchCacheMaxEnt {
		sort.Slice(items, func(i, j int) bool { return items[i].entry.At.After(items[j].entry.At) })
		for _, item := range items[watchCacheMaxEnt:] {
			delete(s.entries, item.key)
		}
	}
	data, err := json.Marshal(s.entries)
	if err != nil {
		return
	}
	path := s.path()
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return
	}
	_ = os.Rename(tmp, path)
}

// beginRefresh claims the refresh slot for key. It returns false when another
// request is already refreshing the same payload, so stale caches are never
// fetched by several goroutines at once.
func (s *jsonCacheStore) beginRefresh(key string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.refreshing[key] {
		return false
	}
	s.refreshing[key] = true
	return true
}

func (s *jsonCacheStore) endRefresh(key string) {
	s.mu.Lock()
	delete(s.refreshing, key)
	s.mu.Unlock()
}

func (s *jsonCacheStore) clear() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.entries = map[string]jsonCacheEntry{}
	s.refreshing = map[string]bool{}
	s.loaded = true
	_ = os.Remove(s.path())
}

func watchCacheKey(parts ...string) string {
	hash := sha1.New()
	for index, part := range parts {
		if index > 0 {
			hash.Write([]byte{0})
		}
		hash.Write([]byte(part))
	}
	return hex.EncodeToString(hash.Sum(nil))
}

// clearRuleDependentWatchCaches drops source/road caches after the installed
// rules change. Comments are Bangumi data and stay valid.
func clearRuleDependentWatchCaches() {
	watchSourcesCache.clear()
	watchChaptersCache.clear()
}
