package controllers

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/db"
	"github.com/HanamiSakiP/u-ani/internal/kazumi"
	"github.com/HanamiSakiP/u-ani/internal/model"
	"github.com/HanamiSakiP/u-ani/internal/source"
)

// CalendarEpisodeEntry is the cached "latest available episode" for one show
// in the broadcast calendar. Updating it requires a network request, so the
// result is persisted and only refreshed when the user asks for it.
type CalendarEpisodeEntry struct {
	Episode   int    `json:"episode"`
	UpdatedAt int64  `json:"updated_at"`
	Source    string `json:"source,omitempty"`
}

// CalendarEpisodeRefresh is the result of one manual calendar episode refresh.
type CalendarEpisodeRefresh struct {
	Updated  int                             `json:"updated"`
	Failed   int                             `json:"failed"`
	Episodes map[string]CalendarEpisodeEntry `json:"episodes"`
	Errors   map[string]string               `json:"errors,omitempty"`
}

var calendarEpisodesMu sync.Mutex

// The calendar only needs the newest released episode, which is on the first
// page of the data source. Keeping this at one avoids the up-to-three page
// fetch that the normal update path performs per show.
const calendarEpisodePageLimit = 1

// calendarEpisodeWorkers bounds parallel show refreshes. Each show first tries
// Kazumi rule search, which itself fans out over installed rules, so the outer
// worker count stays small to avoid flooding the network.
const calendarEpisodeWorkers = 3

func calendarEpisodesPath() string {
	return filepath.Join(KazumiCacheDir(), "calendar_episodes.json")
}

// CalendarEpisodeCache returns the persisted latest-episode values keyed by
// bangumi name. Missing or invalid cache files simply produce an empty map.
func CalendarEpisodeCache() map[string]CalendarEpisodeEntry {
	calendarEpisodesMu.Lock()
	defer calendarEpisodesMu.Unlock()
	return readCalendarEpisodesLocked()
}

func readCalendarEpisodesLocked() map[string]CalendarEpisodeEntry {
	out := map[string]CalendarEpisodeEntry{}
	data, err := os.ReadFile(calendarEpisodesPath())
	if err != nil {
		return out
	}
	if err := json.Unmarshal(data, &out); err != nil {
		return map[string]CalendarEpisodeEntry{}
	}
	if out == nil {
		return map[string]CalendarEpisodeEntry{}
	}
	return out
}

func writeCalendarEpisodesLocked(cache map[string]CalendarEpisodeEntry) error {
	data, err := json.MarshalIndent(cache, "", "  ")
	if err != nil {
		return err
	}
	path := calendarEpisodesPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

// RefreshCalendarEpisodes looks up the latest released episode for every
// requested show through the configured data source. When names is empty all
// currently followed, non-script shows are refreshed. Requests run in a small
// worker pool because the data source calls are network-bound.
func RefreshCalendarEpisodes(names []string) (CalendarEpisodeRefresh, error) {
	result := CalendarEpisodeRefresh{
		Episodes: map[string]CalendarEpisodeEntry{},
		Errors:   map[string]string{},
	}
	if err := ensureDB(); err != nil {
		return result, err
	}
	if _, err := source.New(); err != nil {
		return result, err
	}

	targets := normalizeCalendarEpisodeNames(names)
	if len(targets) == 0 {
		list, err := db.Conn.AllFollowedBangumi(db.BangumiStatusUpdating)
		if err != nil {
			return result, err
		}
		for _, item := range list {
			followed := item.Followed
			if followed.Status == db.FollowedStatusDeleted || followed.IsScript {
				continue
			}
			targets = append(targets, followed.BangumiName)
		}
		targets = normalizeCalendarEpisodeNames(targets)
	}
	if len(targets) == 0 {
		return result, nil
	}

	type outcome struct {
		name    string
		episode int
		source  string
		err     error
	}
	outcomes := make(chan outcome, len(targets))
	sem := make(chan struct{}, calendarEpisodeWorkers)
	rules := installedCalendarKazumiRules()
	var wg sync.WaitGroup
	for _, name := range targets {
		name := name
		wg.Add(1)
		go func() {
			defer wg.Done()
			sem <- struct{}{}
			defer func() { <-sem }()
			episode, episodeSource, err := calendarLatestEpisodeFor(name, rules)
			outcomes <- outcome{name: name, episode: episode, source: episodeSource, err: err}
		}()
	}
	go func() {
		wg.Wait()
		close(outcomes)
	}()

	updates := map[string]CalendarEpisodeEntry{}
	now := time.Now().Unix()
	for item := range outcomes {
		if item.err != nil || item.episode <= 0 {
			result.Failed++
			if item.err != nil {
				result.Errors[item.name] = item.err.Error()
			} else {
				result.Errors[item.name] = "没有找到已更新的剧集"
			}
			continue
		}
		updates[item.name] = CalendarEpisodeEntry{Episode: item.episode, UpdatedAt: now, Source: item.source}
	}
	if len(updates) == 0 {
		return result, nil
	}

	calendarEpisodesMu.Lock()
	cache := readCalendarEpisodesLocked()
	for name, entry := range updates {
		cache[name] = entry
	}
	err := writeCalendarEpisodesLocked(cache)
	calendarEpisodesMu.Unlock()
	if err != nil {
		return result, err
	}
	for name, entry := range updates {
		result.Episodes[name] = entry
	}
	result.Updated = len(updates)
	return result, nil
}

func installedCalendarKazumiRules() []*kazumi.Rule {
	repo, err := kazumi.CurrentRepository()
	if err != nil {
		return nil
	}
	installed, err := repo.ListInstalled()
	if err != nil {
		return nil
	}
	rules := make([]*kazumi.Rule, 0, len(installed))
	for _, item := range installed {
		rule, err := repo.LoadRule(item.Name)
		if err != nil {
			continue
		}
		rules = append(rules, rule)
	}
	return rules
}

// calendarLatestEpisodeFor mirrors the watch page's source search: one rule
// search per installed Kazumi rule using the show's own name, with the same
// worker pool behaviour. If Kazumi rules are installed we do not fall back to
// the torrent data source, because that path is much slower and would make
// "更新集数" feel different from "开始观看". The data source is only used when
// no Kazumi rules are installed at all.
func calendarLatestEpisodeFor(name string, rules []*kazumi.Rule) (int, string, error) {
	if len(rules) > 0 {
		searchNames := calendarKazumiSearchNames(name)
		// First search only the canonical name, matching the fast watch-page
		// search. Aliases are tried when that lookup has no exact title match.
		strict, fallback, _ := findKazumiSourceCandidates(rules, searchNames[:1])
		if episode, ok := kazumiLatestFromCandidate(strict); ok {
			return episode, "kazumi", nil
		}
		if len(searchNames) > 1 {
			strictAlias, fallbackAlias, _ := findKazumiSourceCandidates(rules, searchNames[1:])
			if episode, ok := kazumiLatestFromCandidate(strictAlias); ok {
				return episode, "kazumi", nil
			}
			if fallback.rule == nil {
				fallback = fallbackAlias
			}
		}
		// Match the watch page: if a rule returned a result but its localized
		// title does not textually match the subscription name, still use the
		// first result instead of failing.
		if episode, ok := kazumiLatestFromCandidate(fallback); ok {
			return episode, "kazumi", nil
		}
		if len(searchNames) > 1 {
			return 0, "", fmt.Errorf("没有匹配到 Kazumi 来源（已尝试别名）")
		}
		return 0, "", fmt.Errorf("没有匹配到 Kazumi 来源")
	}

	var followed *db.Followed
	if f, err := db.Conn.GetFollowed(name); err == nil && f.Status != db.FollowedStatusDeleted && !f.IsScript {
		followed = f
	}
	src, err := source.New()
	if err != nil {
		return 0, "", err
	}
	if followed != nil {
		bangumi, err := db.Conn.GetBangumiByName(name)
		if err != nil {
			return 0, "", err
		}
		episodes, err := source.GetMaximumEpisode(src, bangumi, false, calendarEpisodePageLimit)
		if err != nil {
			return 0, "", err
		}
		return maxCalendarEpisode(episodes), "datasource", nil
	}
	episodes, err := source.GetManualEpisodes(src, []string{name}, calendarEpisodePageLimit)
	if err != nil {
		return 0, "", err
	}
	return maxCalendarEpisode(episodes), "datasource", nil
}

// calendarKazumiSearchNames returns the canonical name followed by the stored
// display name, manual search names and custom aliases. The list is capped so
// a failed lookup does not fan out over an unbounded number of aliases.
func calendarKazumiSearchNames(name string) []string {
	const maxNames = 8
	seen := map[string]bool{name: true}
	out := []string{name}
	followed, err := db.Conn.GetFollowed(name)
	if err != nil || followed.Status == db.FollowedStatusDeleted || followed.IsScript {
		return out
	}
	for _, value := range kazumiSearchNames(*followed) {
		value = strings.TrimSpace(value)
		if value == "" || seen[value] {
			continue
		}
		seen[value] = true
		out = append(out, value)
		if len(out) >= maxNames {
			break
		}
	}
	return out
}

func kazumiLatestFromCandidate(candidate kazumiSourceCandidate) (int, bool) {
	if candidate.rule == nil || strings.TrimSpace(candidate.source) == "" {
		return 0, false
	}
	roads, err := kazumi.Chapters(candidate.rule, candidate.source)
	if err != nil {
		return 0, false
	}
	road := bestKazumiRoad(roads)
	if road == nil {
		return 0, false
	}
	max := 0
	for index := range road.URLs {
		if episode := kazumiEpisodeNumber(road.Names, index); episode > max {
			max = episode
		}
	}
	return max, max > 0
}

func maxCalendarEpisode(episodes []model.Episode) int {
	max := 0
	for _, episode := range episodes {
		if episode.Episode > max {
			max = episode.Episode
		}
	}
	return max
}

func normalizeCalendarEpisodeNames(names []string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(names))
	for _, name := range names {
		name = strings.TrimSpace(name)
		if name == "" || seen[name] {
			continue
		}
		seen[name] = true
		out = append(out, name)
	}
	return out
}
