package httpserver

import (
	"crypto/sha1"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/HanamiSakiP/u-ani/internal/bgmtv"
	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/controllers"
	"github.com/HanamiSakiP/u-ani/internal/db"
	"github.com/HanamiSakiP/u-ani/internal/logger"
	"github.com/HanamiSakiP/u-ani/internal/postprocessor"
	"github.com/HanamiSakiP/u-ani/internal/script"
	"github.com/HanamiSakiP/u-ani/internal/utils"
)

const (
	coverURL       = "/covers"
	scriptIDPrefix = "script:"
)

func jsonify(data any) map[string]any {
	return map[string]any{
		"version":     config.Version,
		"danmaku_api": config.Cfg.HTTP.DanmakuAPIURL,
		"data":        data,
	}
}

func localCoverPath(s string) string {
	if s == "" {
		return ""
	}
	// Older subscriptions created from cached 时间表/推荐 detail pages stored
	// the localized /covers/... path directly. Accept that form too so their
	// cover keeps showing without re-adding the subscription.
	if strings.HasPrefix(s, coverURL+"/") {
		key := strings.TrimPrefix(s, coverURL+"/")
		if _, file := utils.ConvertCoverURLToPath(key); utils.IsImage(file) {
			return s
		}
		return ""
	}
	if _, file := utils.ConvertCoverURLToPath(s); utils.IsImage(file) {
		return coverURL + "/" + utils.NormalizePath(s)
	}
	return ""
}

func coverPath(s string) string {
	if p := localCoverPath(s); p != "" {
		return p
	}
	if s == "" {
		return ""
	}
	// Prefer showing cover info immediately: queue local caching in background
	// and return the original URL so the frontend can display it (via image
	// proxy when needed).
	go controllers.EnsureCovers([]string{s})
	return s
}

func scriptID(name string) string {
	sum := sha1.Sum([]byte(name))
	return scriptIDPrefix + hex.EncodeToString(sum[:])
}

func sortedEpisodes(set map[int]bool) []int {
	out := make([]int, 0, len(set))
	for ep := range set {
		out = append(out, ep)
	}
	sort.Ints(out)
	return out
}

// recentUpdateTime returns the most recent of the local subscription update
// and the last aired episode. The 追番 "最近更新" sort used only the stored
// follow timestamp, which is zero for older imports and never changes when an
// episode merely airs, so rows appeared in alphabetical order instead.
func recentUpdateTime(updated int64, meta itemMeta) int64 {
	// A completed show's broadcast end date already is the last episode's air
	// date. Do not add the episode offset again: that pushed recently finished
	// shows weeks into the future and made them sort above still-airing shows.
	if meta.completed {
		if end, ok := bgmtv.ParseSubjectDate(meta.endDate); ok {
			return end.Unix()
		}
	}
	date := strings.TrimSpace(meta.airDate)
	episodes := meta.airedEpisodes
	if meta.completed && meta.totalEpisodes > 0 {
		episodes = meta.totalEpisodes
	}
	if date == "" || episodes <= 0 {
		return updated
	}
	start, ok := bgmtv.ParseSubjectDate(date)
	if !ok {
		return updated
	}
	last := start.AddDate(0, 0, (episodes-1)*7)
	if meta.completed {
		// Completed shows keep sorting by their actual last episode even when a
		// local sync or download touched the subscription row more recently.
		return last.Unix()
	}
	if meta.inTimeline {
		// For a currently airing show, "最近更新" means the latest broadcast
		// episode, not when the subscription row was added or refreshed.
		return last.Unix()
	}
	if last.Unix() > updated {
		return last.Unix()
	}
	return updated
}

func followedItem(f *db.Followed, b *db.Bangumi) map[string]any {
	meta := itemMetaForName(b.Name)
	kazumiEpisodes, kazumiPlayer := kazumiDownloadInfoForMeta(meta)
	downloaded := len(kazumiEpisodes) > 0
	updateDay := b.UpdateDay
	if meta.updateDay != "" {
		updateDay = meta.updateDay
	}
	return map[string]any{
		"id":               b.ID,
		"subject_id":       meta.subjectID,
		"name":             b.Name,
		"bangumi_name":     b.Name,
		"subtitle_group":   nonNilStrings(b.SubtitleGroup),
		"update_day":       updateDay,
		"cover":            localCoverPath(b.Cover),
		"status":           f.Status,
		"episodes":         sortedEpisodes(f.Episodes),
		"episode":          f.Episode(),
		"updated_time":     f.UpdatedTime,
		"subtitle":         nonNilStrings(f.Subtitle),
		"include":          nonNilStrings(f.Include),
		"exclude":          nonNilStrings(f.Exclude),
		"regex":            f.Regex,
		"season":           f.Season,
		"episode_offset":   f.EpisodeOffset,
		"display_name":     f.DisplayName,
		"is_script":        f.IsScript,
		"collection_type":  meta.collection,
		"aliases":          meta.aliases,
		"custom_aliases":   meta.customAliases,
		"cached":           downloaded || meta.cached,
		"downloaded":       downloaded,
		"downloaded_count": len(kazumiEpisodes),
		"kazumi_episodes":  kazumiEpisodes,
		"player":           kazumiPlayer,
		"total_episodes":   meta.totalEpisodes,
		"air_date":         meta.airDate,
		"end_date":         meta.endDate,
		"aired_episodes":   meta.airedEpisodes,
		"completed":        meta.completed,
		"airing":           meta.inTimeline,
		"recent_time":      recentUpdateTime(f.UpdatedTime, meta),
	}
}

// cachedInfoField mirrors the JSON shape of bgmtv.InfoField stored in the
// overview cache.
type cachedInfoField struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

type overviewEpisodeInfo struct {
	Eps           int               `json:"eps"`
	Date          string            `json:"date"`
	Info          string            `json:"info"`
	InfoFields    []cachedInfoField `json:"info_fields"`
	TotalEpisodes int               `json:"total_episodes"`
	EndDate       string            `json:"end_date"`
	AiredEpisodes int               `json:"aired_episodes"`
	Completed     *bool             `json:"completed"`
}

// resolveAiringProgress fills the airing fields exposed to the Web UI. An
// explicit completed flag or broadcast end date is authoritative. A show listed
// in the current-season 时间表 stays "airing" even when the weekly estimate
// reaches the planned total; otherwise that estimate decides completion.
func resolveAiringProgress(total int, airDate, endDate string, aired int, completed *bool, now time.Time, inTimeline bool) (int, bool) {
	today := now.Format("2006-01-02")
	endKnown := false
	endPassed := false
	if end, ok := bgmtv.ParseSubjectDate(endDate); ok {
		endKnown = true
		endPassed = end.Format("2006-01-02") <= today
	}
	if completed != nil && *completed {
		if total > 0 {
			aired = total
		}
		return aired, true
	}
	if endPassed {
		if total > 0 {
			aired = total
		}
		return aired, true
	}
	if total > 0 {
		if aired <= 0 {
			aired = bgmtv.EstimateAiredEpisodes(airDate, total, now)
		}
		if aired > total {
			aired = total
		}
	} else if inTimeline && aired <= 0 {
		// The timeline can lack a planned total. Still estimate the latest
		// broadcast episode so "更新中" shows progress and sorting has a date.
		aired = bgmtv.EstimateAiredEpisodes(airDate, 0, now)
	}
	if aired < 0 {
		aired = 0
	}
	if endKnown {
		// A future end date means the show is still airing even when the
		// weekly estimate happens to reach the planned total early.
		return aired, false
	}
	if inTimeline {
		// The current-season 时间表 is the source of truth for "still airing":
		// a mid-season break can make the date estimate reach the planned total
		// early, but the show must keep its 更新中 badge until it actually
		// finishes.
		return aired, false
	}
	return aired, total > 0 && aired >= total
}

// subjectTotalEpisodes returns the most reliable total episode count available
// from cached subject metadata. The API's eps field is often 0 for older or
// still-airing shows, so the parsed infobox is used as a fallback.
func subjectTotalEpisodes(explicit int, info string, fields []cachedInfoField) int {
	if explicit > 0 {
		return explicit
	}
	for _, field := range fields {
		if !isEpisodeCountKey(field.Key) {
			continue
		}
		if value := leadingInt(field.Value); value > 0 {
			return value
		}
	}
	for _, line := range strings.Split(info, "\n") {
		line = strings.TrimSpace(line)
		line = strings.TrimSpace(strings.TrimPrefix(line, "|"))
		index := strings.IndexAny(line, "=:：")
		if index <= 0 {
			continue
		}
		if !isEpisodeCountKey(strings.TrimSpace(line[:index])) {
			continue
		}
		if value := leadingInt(strings.TrimSpace(line[index+1:])); value > 0 {
			return value
		}
	}
	// The current-season 时间表 summary is not an infobox: entries look like
	// "12话 / 2026年10月5日 / ..." and used to leave the total at 0, so the
	// 更新中 progress badge had no episode count.
	for _, part := range strings.Split(info, "/") {
		part = strings.TrimSpace(part)
		if !strings.ContainsAny(part, "话話集") {
			continue
		}
		if value := leadingInt(part); value > 0 {
			return value
		}
	}
	return 0
}

func isEpisodeCountKey(key string) bool {
	key = strings.ToLower(strings.TrimSpace(key))
	for _, token := range []string{"话数", "話數", "集数", "集數"} {
		if strings.Contains(key, token) {
			return true
		}
	}
	return false
}

func leadingInt(value string) int {
	value = strings.TrimSpace(value)
	value = strings.TrimLeft(value, "全共约約")
	value = strings.TrimSpace(value)
	start := -1
	for index, r := range value {
		if r >= '0' && r <= '9' {
			start = index
			break
		}
		if r != ' ' && r != '\t' {
			return 0
		}
	}
	if start < 0 {
		return 0
	}
	end := start
	for end < len(value) && value[end] >= '0' && value[end] <= '9' {
		end++
	}
	n, _ := strconv.Atoi(value[start:end])
	return n
}

// itemMetaForName resolves aliases, subject link and collection state once so
// that listing many subscriptions does not repeat the same SQLite queries.
type itemMeta struct {
	names         []string
	subjectID     int
	aliases       []string
	customAliases []string
	collection    int
	cached        bool
	totalEpisodes int
	airDate       string
	endDate       string
	airedEpisodes int
	completed     bool
	inTimeline    bool
	updateDay     string
}

func itemMetaForName(name string) itemMeta {
	meta := itemMeta{names: []string{name}, collection: 3, customAliases: []string{}, aliases: []string{}}
	if db.Conn == nil {
		return meta
	}
	seenAlias := map[string]bool{"": true}
	addAlias := func(value string) {
		value = strings.TrimSpace(value)
		if value == "" || seenAlias[value] {
			return
		}
		seenAlias[value] = true
		meta.aliases = append(meta.aliases, value)
	}
	if followed, err := db.Conn.GetFollowed(name); err == nil && followed.DisplayName != "" {
		meta.names = append(meta.names, followed.DisplayName)
	}
	if manual, err := db.Conn.GetManualBangumi(name); err == nil {
		for _, alias := range manual.SearchNames {
			addAlias(alias)
			meta.names = append(meta.names, alias)
		}
	}
	if aliases, err := db.Conn.ListCustomAliases(name); err == nil {
		meta.customAliases = aliases
		for _, alias := range aliases {
			addAlias(alias)
			meta.names = append(meta.names, alias)
		}
	}
	var completed *bool
	if subjectID, err := db.Conn.GetSubjectIDByBangumiName(name); err == nil && subjectID > 0 {
		meta.subjectID = subjectID
		if value, err := db.Conn.GetBangumiCollection(subjectID); err == nil && value > 0 {
			meta.collection = value
		}
		if cache, err := db.Conn.GetBangumiCache(int64(subjectID)); err == nil && cache.Overview != "" {
			meta.cached = true
			var overview overviewEpisodeInfo
			if json.Unmarshal([]byte(cache.Overview), &overview) == nil {
				meta.totalEpisodes = overview.TotalEpisodes
				if meta.totalEpisodes <= 0 {
					meta.totalEpisodes = subjectTotalEpisodes(overview.Eps, overview.Info, overview.InfoFields)
				}
				meta.airDate = strings.TrimSpace(overview.Date)
				if meta.airDate == "" {
					// Cached overviews often only carry the first broadcast
					// date inside the summary text ("12话 / 2025年7月7日 / ...").
					if date, ok := bgmtv.ParseSubjectDate(overview.Info); ok {
						meta.airDate = date.Format("2006-01-02")
					}
				}
				meta.endDate = strings.TrimSpace(overview.EndDate)
				if meta.endDate == "" {
					meta.endDate = bgmtv.InfoEndDate(overview.Info)
				}
				meta.airedEpisodes = overview.AiredEpisodes
				completed = overview.Completed
			}
		}
	}
	// A subject the user marked as 看过 is finished from their point of view,
	// even when the cached overview only has a vague season ("2026年冬") and no
	// episode count. Without this it stayed "更新中" forever.
	if meta.collection == 2 {
		done := true
		completed = &done
	}
	// The current-season timetable is the authoritative "still airing" signal
	// for the 更新中 badge. It also fills missing total/air-date values for
	// subscriptions that have no subject cache yet.
	lookup := loadCalendarTimelineLookup()
	if item, ok := lookup.itemFor(meta); ok {
		meta.inTimeline = true
		if day := lookup.dayFor(meta); day != "" {
			meta.updateDay = calendarDayName(day)
		}
		if meta.totalEpisodes <= 0 {
			meta.totalEpisodes = subjectTotalEpisodes(item.Eps, item.Info, nil)
		}
		if meta.airDate == "" {
			meta.airDate = strings.TrimSpace(item.Date)
			if meta.airDate == "" {
				// Calendar entries often leave date empty and only expose the
				// first broadcast date inside the summary text.
				if date, ok := bgmtv.ParseSubjectDate(item.Info); ok {
					meta.airDate = date.Format("2006-01-02")
				}
			}
		}
		if meta.endDate == "" {
			meta.endDate = bgmtv.InfoEndDate(item.Info)
		}
	}
	meta.airedEpisodes, meta.completed = resolveAiringProgress(
		meta.totalEpisodes, meta.airDate, meta.endDate, meta.airedEpisodes, completed, time.Now(), meta.inTimeline,
	)
	return meta
}

func kazumiDownloadInfoForMeta(meta itemMeta) ([]int, map[string]map[string]string) {
	player := map[string]map[string]string{}
	if db.Conn == nil {
		return []int{}, player
	}
	videos, _ := db.Conn.KazumiVideosForNames(meta.names, meta.subjectID)
	if len(videos) == 0 {
		controllers.RepairKazumiDownloadLinksOnce()
		videos, _ = db.Conn.KazumiVideosForNames(meta.names, meta.subjectID)
	}
	episodes := make([]int, 0, len(videos))
	for episode, relative := range videos {
		episodes = append(episodes, episode)
		player[strconv.Itoa(episode)] = map[string]string{
			"path": kazumiPlayerPath(relative),
			"kind": "kazumi",
		}
	}
	sort.Ints(episodes)
	return episodes, player
}

func kazumiNamesForName(name string) ([]string, int) {
	names := []string{name}
	if followed, err := db.Conn.GetFollowed(name); err == nil && followed.DisplayName != "" {
		names = append(names, followed.DisplayName)
	}
	if manual, err := db.Conn.GetManualBangumi(name); err == nil {
		names = append(names, manual.SearchNames...)
	}
	if aliases, err := db.Conn.ListCustomAliases(name); err == nil {
		names = append(names, aliases...)
	}
	subjectID, _ := db.Conn.GetSubjectIDByBangumiName(name)
	return names, subjectID
}

func kazumiDownloadInfoForName(name string) ([]int, map[string]map[string]string) {
	player := map[string]map[string]string{}
	if db.Conn == nil {
		return []int{}, player
	}
	names, subjectID := kazumiNamesForName(name)
	videos, _ := db.Conn.KazumiVideosForNames(names, subjectID)
	if len(videos) == 0 {
		controllers.RepairKazumiDownloadLinksOnce()
		videos, _ = db.Conn.KazumiVideosForNames(names, subjectID)
	}
	episodes := make([]int, 0, len(videos))
	for episode, relative := range videos {
		episodes = append(episodes, episode)
		player[strconv.Itoa(episode)] = map[string]string{
			"path": kazumiPlayerPath(relative),
			"kind": "kazumi",
		}
	}
	sort.Ints(episodes)
	return episodes, player
}

// downloadedInfoForSubject resolves completed Kazumi downloads for a bgm.tv
// subject. Matching uses the subject id and every known title/alias so a
// Japanese title, a Chinese title, or a legacy download row without a subject
// link all contribute to the same episode count.
//
// A short-lived in-memory index keeps large browse pages (the recommend page
// returns all category caches at once) from running one SQL query per card.
func downloadedInfoForSubject(subjectID int, names ...string) ([]int, map[string]map[string]string) {
	player := map[string]map[string]string{}
	if db.Conn == nil {
		return []int{}, player
	}
	seen := map[string]bool{}
	values := make([]string, 0, len(names))
	for _, name := range names {
		name = strings.TrimSpace(name)
		if name != "" && !seen[name] {
			seen[name] = true
			values = append(values, name)
		}
	}

	downloadedIndexMu.Lock()
	if downloadedIndexCache.conn != db.Conn || downloadedIndexCache.bySubject == nil || time.Since(downloadedIndexCache.at) > 3*time.Second {
		downloadedIndexCache = buildDownloadedIndexLocked()
	}
	merged := map[int]string{}
	if subjectID > 0 {
		for episode, path := range downloadedIndexCache.bySubject[subjectID] {
			merged[episode] = path
		}
	}
	for _, name := range values {
		for episode, path := range downloadedIndexCache.byName[name] {
			merged[episode] = path
		}
	}
	downloadedIndexMu.Unlock()

	episodes := make([]int, 0, len(merged))
	for episode, path := range merged {
		episodes = append(episodes, episode)
		player[strconv.Itoa(episode)] = map[string]string{
			"path": kazumiPlayerPath(path),
			"kind": "kazumi",
		}
	}
	sort.Ints(episodes)
	return episodes, player
}

type downloadedEpisodeIndex struct {
	at        time.Time
	conn      *db.DB
	bySubject map[int]map[int]string
	byName    map[string]map[int]string
}

var (
	downloadedIndexMu     sync.Mutex
	downloadedIndexCache  downloadedEpisodeIndex
	downloadedIndexRepair sync.Once
)

func buildDownloadedIndexLocked() downloadedEpisodeIndex {
	// Link legacy downloads once so subject-id matches work for old files too.
	downloadedIndexRepair.Do(controllers.RepairKazumiDownloadLinksOnce)
	index := downloadedEpisodeIndex{
		at:        time.Now(),
		conn:      db.Conn,
		bySubject: map[int]map[int]string{},
		byName:    map[string]map[int]string{},
	}
	tasks, err := db.Conn.AllKazumiDownloads()
	if err != nil {
		return index
	}
	for _, task := range tasks {
		if task.Status != db.KazumiDownloadDone || strings.TrimSpace(task.Path) == "" {
			continue
		}
		if task.BangumiID > 0 {
			if index.bySubject[task.BangumiID] == nil {
				index.bySubject[task.BangumiID] = map[int]string{}
			}
			if _, exists := index.bySubject[task.BangumiID][task.Episode]; !exists {
				index.bySubject[task.BangumiID][task.Episode] = task.Path
			}
		}
		if name := strings.TrimSpace(task.Name); name != "" {
			if index.byName[name] == nil {
				index.byName[name] = map[int]string{}
			}
			if _, exists := index.byName[name][task.Episode]; !exists {
				index.byName[name][task.Episode] = task.Path
			}
		}
	}
	return index
}

// applyDownloadedInfo adds the downloaded episode count to a card/detail
// payload so 放送日历, Kazumi 时间表 and Kazumi 推荐 can all show the same badge.
func applyDownloadedInfo(payload map[string]any, subjectID int, names ...string) {
	if payload == nil {
		return
	}
	episodes, _ := downloadedInfoForSubject(subjectID, names...)
	if len(episodes) == 0 {
		payload["downloaded"] = false
		payload["downloaded_count"] = 0
		payload["downloaded_episodes"] = []int{}
		return
	}
	payload["downloaded"] = true
	payload["downloaded_count"] = len(episodes)
	payload["downloaded_episodes"] = episodes
	payload["kazumi_episodes"] = episodes
}

func kazumiPlayerForName(name string) map[string]map[string]string {
	_, player := kazumiDownloadInfoForName(name)
	return player
}

func kazumiPlayerPath(relative string) string {
	return "/kazumi-files/" + filepath.ToSlash(relative)
}

func mergedPlayer(name string, episodes []int, season, offset int, display string) map[string]map[string]string {
	player := getPlayer(name, episodes, season, offset, display)
	for episode, info := range kazumiPlayerForName(name) {
		player[episode] = info
	}
	return player
}

func bangumiCachedForName(name string, downloaded bool) bool {
	if db.Conn == nil {
		return false
	}
	if downloaded {
		return true
	}
	subjectID, err := db.Conn.GetSubjectIDByBangumiName(name)
	if err != nil {
		return false
	}
	cache, err := db.Conn.GetBangumiCache(int64(subjectID))
	return err == nil && cache.Overview != ""
}

func aliasesForBangumiName(name string) []string {
	seen := map[string]bool{}
	out := []string{}
	add := func(value string) {
		value = strings.TrimSpace(value)
		if value == "" || seen[value] {
			return
		}
		seen[value] = true
		out = append(out, value)
	}
	if db.Conn != nil {
		if manual, err := db.Conn.GetManualBangumi(name); err == nil {
			for _, alias := range manual.SearchNames {
				add(alias)
			}
		}
		if values, err := db.Conn.ListCustomAliases(name); err == nil {
			for _, alias := range values {
				add(alias)
			}
		}
	}
	return out
}

func customAliasesForBangumiName(name string) []string {
	if db.Conn == nil {
		return nil
	}
	values, _ := db.Conn.ListCustomAliases(name)
	return values
}

func collectionTypeForBangumi(name string) int {
	if db.Conn == nil {
		return 3
	}
	if id, err := db.Conn.GetSubjectIDByBangumiName(name); err == nil {
		if value, err := db.Conn.GetBangumiCollection(id); err == nil && value > 0 {
			return value
		}
	}
	return 3
}

func nonNilStrings(values []string) []string {
	if values == nil {
		return []string{}
	}
	return values
}

func apiRouter(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimPrefix(r.URL.Path, "/api/")
	switch {
	case r.Method == http.MethodGet && strings.HasPrefix(path, "index/"):
		handleIndex(w, r, strings.TrimPrefix(path, "index/"))
	case r.Method == http.MethodGet && strings.HasPrefix(path, "player/"):
		handlePlayer(w, r, strings.TrimPrefix(path, "player/"))
	case r.Method == http.MethodGet && path == "calendar":
		handleCalendar(w, r)
	case r.Method == http.MethodGet && path == "image":
		handleImage(w, r)
	case path == "history" || strings.HasPrefix(path, "history/"):
		apiHistoryRouter(w, r, strings.TrimPrefix(strings.TrimPrefix(path, "history"), "/"))
	case r.Method == http.MethodGet && path == "kazumi/timeline":
		handleKazumiTimeline(w, r)
	case r.Method == http.MethodGet && path == "kazumi/recommend/all":
		handleKazumiRecommendCategories(w, r)
	case r.Method == http.MethodGet && path == "kazumi/recommend":
		handleKazumiRecommend(w, r)
	case r.Method == http.MethodGet && path == "bangumi/search":
		handleBangumiSearch(w, r)
	case r.Method == http.MethodGet && path == "kazumi/lookup":
		handleKazumiLookup(w, r)
	case r.Method == http.MethodGet && strings.HasPrefix(path, "kazumi/subject/"):
		handleKazumiSubjectRoute(w, r, strings.TrimPrefix(path, "kazumi/subject/"))
	case r.Method == http.MethodGet && path == "danmaku":
		apiDanmakuRouter(w, r, "")
	case r.Method == http.MethodGet && strings.HasPrefix(path, "danmaku/"):
		apiDanmakuRouter(w, r, strings.TrimPrefix(path, "danmaku/"))
	case path == "openlist" || strings.HasPrefix(path, "openlist/"):
		apiOpenListRouter(w, r, strings.TrimPrefix(strings.TrimPrefix(path, "openlist"), "/"))
	case strings.HasPrefix(path, "admin/"):
		adminRouter(w, r, strings.TrimPrefix(path, "admin/"))
	default:
		writeError(w, http.StatusNotFound, "Not Found")
	}
}

// bangumiSummary returns the upstream Bangumi response fields plus the
// extra fields used by the embedded 追番 UI (collection filter, cached badge
// and downloaded episode numbers).
func bangumiSummary(item map[string]any) map[string]any {
	out := map[string]any{}
	for _, key := range []string{
		"id", "subject_id", "status", "episode", "cover", "bangumi_name", "updated_time",
		"display_name", "update_day", "episodes", "subtitle", "include",
		"exclude", "regex", "season", "episode_offset", "is_script",
		"collection_type", "aliases", "custom_aliases", "cached", "downloaded", "kazumi_episodes",
		"total_episodes", "air_date", "end_date", "aired_episodes", "completed", "airing", "recent_time",
	} {
		if value, ok := item[key]; ok {
			out[key] = value
		}
	}
	if _, ok := out["display_name"]; !ok {
		out["display_name"] = ""
	}
	return out
}

func handleIndex(w http.ResponseWriter, r *http.Request, kind string) {
	if kind != "index" && kind != "old" {
		writeError(w, http.StatusBadRequest, "type should be `index` or `old`")
		return
	}
	old := kind == "old"
	if r.URL.Query().Get("refresh") != "1" {
		indexMu.Lock()
		entry, ok := indexCache[kind]
		indexMu.Unlock()
		if ok && time.Since(entry.at) < 10*time.Second {
			writeJSON(w, http.StatusOK, entry.payload)
			return
		}
	}
	if err := ensureDB(); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	status := db.BangumiStatusUpdating
	if old {
		status = db.BangumiStatusEnd
	}
	list, err := db.Conn.AllFollowedBangumi(status)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	data := make([]map[string]any, 0, len(list))
	for i := range list {
		data = append(data, bangumiSummary(followedItem(&list[i].Followed, &list[i].Bangumi)))
	}

	if !old {
		// Append locally installed script entries.
		models := script.GetModels()
		for _, m := range models {
			row, err := db.Conn.GetScript(m.Name)
			if err != nil || row.Status == db.FollowedStatusDeleted {
				continue
			}
			data = append(data, bangumiSummary(map[string]any{
				"id":           scriptID(m.Name),
				"bangumi_name": m.Name,
				"updated_time": row.UpdatedTime,
				"status":       row.Status,
				"cover":        localCoverPath(m.Cover),
				"episodes":     sortedEpisodes(row.Episodes),
				"episode":      row.Episode(),
			}))
		}
		sortByUpdated(data, false)
	} else {
		sortByUpdated(data, true)
	}

	// 追番优先显示已经下载视频的封面信息并排在前面（仅本地信息）。
	sort.SliceStable(data, func(i, j int) bool {
		if !old {
			ci, _ := data[i]["completed"].(bool)
			cj, _ := data[j]["completed"].(bool)
			if ci != cj {
				return !ci
			}
		}
		di, _ := data[i]["downloaded"].(bool)
		dj, _ := data[j]["downloaded"].(bool)
		if di != dj {
			return di
		}
		ci, _ := data[i]["cover"].(string)
		cj, _ := data[j]["cover"].(string)
		if (ci != "") != (cj != "") {
			return ci != ""
		}
		return false
	})

	payload := jsonify(data)
	indexMu.Lock()
	indexCache[kind] = indexCacheEntry{at: time.Now(), payload: payload}
	indexMu.Unlock()
	writeJSON(w, http.StatusOK, payload)
}

func sortByUpdated(items []map[string]any, ascending bool) {
	itemTime := func(item map[string]any) int64 {
		if value, ok := item["recent_time"].(int64); ok && value > 0 {
			return value
		}
		if value, ok := item["updated_time"].(int64); ok {
			return value
		}
		return 0
	}
	sort.SliceStable(items, func(i, j int) bool {
		if !ascending {
			// 追番 "最近更新" must keep still-airing shows above finished ones.
			// Older subscriptions often have no air date at all, so relying on
			// their timestamp alone still pushed completed shows to the top.
			leftDone, _ := items[i]["completed"].(bool)
			rightDone, _ := items[j]["completed"].(bool)
			if leftDone != rightDone {
				return !leftDone
			}
		}
		left := itemTime(items[i])
		right := itemTime(items[j])
		if left == 0 {
			left = 1
		}
		if right == 0 {
			right = 1
		}
		if ascending {
			return left < right
		}
		return left > right
	})
}

func handlePlayer(w http.ResponseWriter, r *http.Request, bangumiID string) {
	if err := ensureDB(); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	var item map[string]any
	if b, err := db.Conn.GetBangumiByID(bangumiID); err == nil {
		if f, err := db.Conn.GetFollowedNotDeleted(b.Name); err == nil {
			item = followedItem(f, b)
		}
	}
	if item == nil && strings.HasPrefix(bangumiID, scriptIDPrefix) {
		for _, m := range script.GetModels() {
			if scriptID(m.Name) != bangumiID {
				continue
			}
			row, err := db.Conn.GetScript(m.Name)
			if err != nil || row.Status == db.FollowedStatusDeleted {
				continue
			}
			item = map[string]any{
				"id":           bangumiID,
				"bangumi_name": m.Name,
				"updated_time": row.UpdatedTime,
				"status":       row.Status,
				"cover":        localCoverPath(m.Cover),
				"episodes":     sortedEpisodes(row.Episodes),
				"episode":      row.Episode(),
			}
			break
		}
	}
	if item == nil {
		writeError(w, http.StatusNotFound, "bangumi not found")
		return
	}

	episodes := intSlice(item["episodes"])
	delete(item, "episodes")
	season := 1
	if value, ok := item["season"].(int); ok {
		season = value
	}
	offset, _ := item["episode_offset"].(int)
	display, _ := item["display_name"].(string)
	name := fmt.Sprint(item["bangumi_name"])
	player := mergedPlayer(name, episodes, season, offset, display)
	summary := bangumiSummary(item)
	summary["player"] = player

	writeJSON(w, http.StatusOK, jsonify(summary))
}

func intSlice(value any) []int {
	switch v := value.(type) {
	case []int:
		return v
	case []any:
		out := make([]int, 0, len(v))
		for _, item := range v {
			if n, ok := item.(int); ok {
				out = append(out, n)
			}
		}
		return out
	default:
		return nil
	}
}

// calendarTimelineLookup maps the current season's timetable entries to their
// weekday. 放送日历 uses this so a subscription always lands on the same day as
// the 时间表 current quarter, even when the stored update_day is missing or
// stale. Only the lookup is shared; the timeline data itself is not modified.
type calendarTimelineLookup struct {
	bySubject  map[int]string
	byName     map[string]string
	itemByID   map[int]bgmtv.CalendarItem
	itemByName map[string]bgmtv.CalendarItem
}

// peekKazumiTimeline returns the already loaded current-season timetable
// without touching the network or replacing its contents. 放送日历 only needs a
// read-only reference; the 时间表 page itself remains the only writer.
func peekKazumiTimeline() []bgmtv.CalendarDay {
	timelineMu.Lock()
	if len(timelineCache) > 0 {
		days := timelineCache
		timelineMu.Unlock()
		return days
	}
	timelineMu.Unlock()
	if disk, ok := loadTimelineDiskCache(); ok {
		timelineMu.Lock()
		if len(timelineCache) == 0 {
			timelineCache = disk
			timelineAt = timelineDiskModTime()
		}
		days := timelineCache
		timelineMu.Unlock()
		return days
	}
	return nil
}

func loadCalendarTimelineLookup() calendarTimelineLookup {
	lookup := calendarTimelineLookup{
		bySubject:  map[int]string{},
		byName:     map[string]string{},
		itemByID:   map[int]bgmtv.CalendarItem{},
		itemByName: map[string]bgmtv.CalendarItem{},
	}
	days := peekKazumiTimeline()
	for _, day := range days {
		key := calendarDayKey(day.Weekday.En)
		if key == "" {
			continue
		}
		for _, item := range day.Items {
			if item.ID > 0 {
				lookup.bySubject[item.ID] = key
				lookup.itemByID[item.ID] = item
			}
			for _, name := range []string{item.Name, item.NameCN} {
				if normalized := normalizeCalendarTitle(name); normalized != "" {
					lookup.byName[normalized] = key
					lookup.itemByName[normalized] = item
				}
			}
		}
	}
	return lookup
}

// itemFor returns the timeline entry matching a subscription by subject id or
// any known title/alias.
func (lookup calendarTimelineLookup) itemFor(meta itemMeta) (bgmtv.CalendarItem, bool) {
	if meta.subjectID > 0 {
		if item, ok := lookup.itemByID[meta.subjectID]; ok {
			return item, true
		}
	}
	for _, name := range meta.names {
		if item, ok := lookup.itemByName[normalizeCalendarTitle(name)]; ok {
			return item, true
		}
	}
	return bgmtv.CalendarItem{}, false
}

func (lookup calendarTimelineLookup) dayFor(meta itemMeta) string {
	if meta.subjectID > 0 {
		if day, ok := lookup.bySubject[meta.subjectID]; ok {
			return day
		}
	}
	for _, name := range meta.names {
		if day, ok := lookup.byName[normalizeCalendarTitle(name)]; ok {
			return day
		}
	}
	return ""
}

func calendarDayKey(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "mon", "monday", "周一", "星期一":
		return "mon"
	case "tue", "tuesday", "周二", "星期二":
		return "tue"
	case "wed", "wednesday", "周三", "星期三":
		return "wed"
	case "thu", "thursday", "周四", "星期四":
		return "thu"
	case "fri", "friday", "周五", "星期五":
		return "fri"
	case "sat", "saturday", "周六", "星期六":
		return "sat"
	case "sun", "sunday", "周日", "星期日", "星期天":
		return "sun"
	default:
		return ""
	}
}

func normalizeCalendarTitle(value string) string {
	var builder strings.Builder
	for _, r := range strings.ToLower(strings.TrimSpace(value)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			builder.WriteRune(r)
		}
	}
	return builder.String()
}

func calendarDayName(key string) string {
	switch key {
	case "mon":
		return "Mon"
	case "tue":
		return "Tue"
	case "wed":
		return "Wed"
	case "thu":
		return "Thu"
	case "fri":
		return "Fri"
	case "sat":
		return "Sat"
	case "sun":
		return "Sun"
	default:
		return ""
	}
}

func handleCalendar(w http.ResponseWriter, r *http.Request) {
	if err := ensureDB(); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	weekly, err := db.Conn.GetUpdatingBangumi(nil)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}

	lists := map[string][]map[string]any{
		"sat": {}, "sun": {}, "mon": {}, "tue": {},
		"wed": {}, "thu": {}, "fri": {},
	}
	latestEpisodes := controllers.CalendarEpisodeCache()
	timeline := loadCalendarTimelineLookup()
	for _, items := range weekly {
		for _, item := range items {
			// The broadcast calendar only contains the user's own
			// subscriptions. Timetable-only entries and soft-deleted
			// subscriptions are omitted.
			if item.FollowedStatus == nil || *item.FollowedStatus == db.FollowedStatusDeleted {
				continue
			}
			meta := itemMetaForName(item.Name)
			// A finished show must leave 放送日历 even when the source calendar
			// or a manual subscription keeps the bangumi row marked as updating.
			// A row the source already marked as ended only stays when it is
			// still present in the current-season 时间表.
			if meta.completed || (item.Status == db.BangumiStatusEnd && !meta.inTimeline) {
				continue
			}
			// Prefer the 时间表 current-quarter weekday, then fall back to the
			// locally stored day for shows that are not in this season's list.
			day := timeline.dayFor(meta)
			if day == "" {
				day = calendarDayKey(item.UpdateDay)
			}
			if day == "" {
				continue
			}
			subs, _ := db.Conn.GetSubtitlesByIDs(item.SubtitleGroup)
			subtitleNames := make([]string, 0, len(subs))
			for _, sub := range subs {
				subtitleNames = append(subtitleNames, sub.Name)
			}
			entry := map[string]any{
				"id":             item.ID,
				"cover":          localCoverPath(item.Cover),
				"name":           item.Name,
				"update_day":     calendarDayName(day),
				"status":         nullableInt(item.FollowedStatus),
				"episode":        nullableInt(item.Episode),
				"subtitle_group": subtitleNames,
				"followed":       false,
				"total_episodes": meta.totalEpisodes,
				"air_date":       meta.airDate,
				"end_date":       meta.endDate,
				"aired_episodes": meta.airedEpisodes,
				"completed":      meta.completed,
			}
			if info, ok := latestEpisodes[item.Name]; ok && info.Episode > 0 {
				entry["latest_episode"] = info.Episode
				entry["latest_episode_updated"] = info.UpdatedAt
				entry["latest_episode_source"] = info.Source
			}
			kazumiEpisodes, _ := kazumiDownloadInfoForMeta(meta)
			applyDownloadedInfo(entry, meta.subjectID, meta.names...)
			if followed, err := db.Conn.GetFollowedNotDeleted(item.Name); err == nil {
				installedSet := map[int]bool{}
				for ep := range followed.Episodes {
					installedSet[ep] = true
				}
				for _, ep := range kazumiEpisodes {
					installedSet[ep] = true
				}
				installed := make([]int, 0, len(installedSet))
				for ep := range installedSet {
					installed = append(installed, ep)
				}
				sort.Ints(installed)
				entry["followed"] = true
				entry["installed_episodes"] = installed
				entry["installed_count"] = len(installed)
				entry["bangumi_name"] = item.Name
				entry["season"] = followed.Season
				entry["episode_offset"] = followed.EpisodeOffset
				entry["display_name"] = followed.DisplayName
			}
			lists[day] = append(lists[day], entry)
		}
	}
	out := map[string]any{}
	for _, day := range []string{"sat", "sun", "mon", "tue", "wed", "thu", "fri"} {
		if len(lists[day]) == 0 {
			out[day] = nil
			continue
		}
		out[day] = lists[day]
	}
	writeJSON(w, http.StatusOK, out)
}

func nullableInt(value *int) any {
	if value == nil {
		return nil
	}
	return *value
}

func ensureDB() error {
	if db.Conn != nil {
		return nil
	}
	_, err := db.New()
	return err
}

var (
	coverSyncMu   sync.Mutex
	coverSyncLast time.Time

	indexMu    sync.Mutex
	indexCache = map[string]indexCacheEntry{}
)

type indexCacheEntry struct {
	at      time.Time
	payload any
}

// ensureCoversAsync downloads missing local covers for subscriptions and the
// source calendar, at most once every 30 seconds.
func ensureCoversAsync() {
	coverSyncMu.Lock()
	if time.Since(coverSyncLast) < 30*time.Second {
		coverSyncMu.Unlock()
		return
	}
	coverSyncLast = time.Now()
	coverSyncMu.Unlock()
	go controllers.DownloadCovers(false)
}

func adminRouter(w http.ResponseWriter, r *http.Request, path string) {
	if !adminAuthorized(r) {
		writeError(w, http.StatusForbidden, "wrong api token")
		return
	}
	switch {
	case r.Method == http.MethodPost && path == "auth":
		writeJSON(w, http.StatusOK, map[string]any{})
	case r.Method == http.MethodPost && path == "add":
		adminAdd(w, r)
	case r.Method == http.MethodPost && path == "delete":
		adminDelete(w, r)
	case r.Method == http.MethodPost && path == "update":
		adminUpdate(w, r)
	case r.Method == http.MethodPost && path == "update/kazumi":
		adminUpdateKazumi(w, r)
	case r.Method == http.MethodPost && path == "calendar/episodes":
		adminCalendarEpisodes(w, r)
	case r.Method == http.MethodPost && path == "search":
		adminSearch(w, r)
	case r.Method == http.MethodGet && strings.HasPrefix(path, "filter/"):
		adminGetFilter(w, r, strings.TrimPrefix(path, "filter/"))
	case r.Method == http.MethodPatch && strings.HasPrefix(path, "filter/"):
		adminPatchFilter(w, r, strings.TrimPrefix(path, "filter/"))
	case r.Method == http.MethodGet && strings.HasPrefix(path, "seen/"):
		adminSeen(w, r, strings.TrimPrefix(path, "seen/"))
	case r.Method == http.MethodPost && path == "seen_forget":
		adminSeenChange(w, r, true)
	case r.Method == http.MethodPost && path == "seen_mark":
		adminSeenChange(w, r, false)
	case r.Method == http.MethodGet && path == "cache/export":
		adminCacheExport(w, r)
	case r.Method == http.MethodPost && path == "cache/import":
		adminCacheImport(w, r)
	case r.Method == http.MethodGet && path == "upgrade":
		adminUpgradeStatus(w, r)
	case r.Method == http.MethodPost && path == "upgrade":
		adminUpgrade(w, r)
	case r.Method == http.MethodPost && path == "upgrade/source":
		adminSyncSource(w, r)
	case r.Method == http.MethodPost && path == "play-local":
		adminPlayLocal(w, r)
	case r.Method == http.MethodGet && path == "http/settings":
		adminHTTPSettings(w, r)
	case r.Method == http.MethodPatch && path == "http/settings":
		adminPatchHTTPSettings(w, r)
	case r.Method == http.MethodGet && path == "source":
		adminSourceSettings(w, r)
	case r.Method == http.MethodPatch && path == "source":
		adminPatchSourceSettings(w, r)
	case r.Method == http.MethodPost && path == "source/search":
		adminSourceSearch(w, r)
	case r.Method == http.MethodPost && path == "source/download":
		adminSourceDownload(w, r)
	case path == "sync/follows":
		adminFollowSyncSettings(w, r)
	case strings.HasPrefix(path, "bangumi/"):
		adminBangumiRouter(w, r, strings.TrimPrefix(path, "bangumi/"))
	case strings.HasPrefix(path, "webdav"):
		adminWebDAVRouter(w, r, strings.TrimPrefix(strings.TrimPrefix(path, "webdav"), "/"))
	case path == "openlist" || strings.HasPrefix(path, "openlist/"):
		adminOpenListRouter(w, r, strings.TrimPrefix(strings.TrimPrefix(path, "openlist"), "/"))
	case strings.HasPrefix(path, "kazumi/"):
		adminKazumiRouter(w, r, strings.TrimPrefix(path, "kazumi/"))
	default:
		writeError(w, http.StatusNotFound, "Not Found")
	}
}

func adminAuthorized(r *http.Request) bool {
	header := r.Header.Get("Authorization")
	if !strings.HasPrefix(header, "Bearer ") {
		return false
	}
	return strings.TrimPrefix(header, "Bearer ") == config.Cfg.HTTP.AdminToken
}

type addRequest struct {
	Bangumi       *string `json:"bangumi"`
	Name          *string `json:"name"`
	BgmID         any     `json:"bgm_id"`
	BgmURL        *string `json:"bgm_url"`
	Season        *int    `json:"season"`
	EpisodeOffset *int    `json:"episode_offset"`
	DisplayName   *string `json:"display_name"`
}

func adminAdd(w http.ResponseWriter, r *http.Request) {
	var body addRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	episode := 0

	var bgm string
	if body.BgmURL != nil && *body.BgmURL != "" {
		bgm = *body.BgmURL
	} else if body.BgmID != nil {
		bgm = fmt.Sprint(body.BgmID)
	}
	if bgm != "" {
		result := controllers.AddFromBgmTV(bgm, &episode, body.Season, body.EpisodeOffset, body.DisplayName)
		if result.Status == "error" {
			writeError(w, http.StatusNotFound, result.Message)
			return
		}
		writeJSON(w, http.StatusOK, addResultPayload(result))
		return
	}

	name := ""
	if body.Bangumi != nil {
		name = *body.Bangumi
	} else if body.Name != nil {
		name = *body.Name
	}
	if name == "" {
		writeError(w, http.StatusBadRequest, "missing bangumi name")
		return
	}
	result := controllers.Add(name, &episode, body.Season, body.EpisodeOffset, body.DisplayName)
	if result.Status == "error" {
		writeError(w, http.StatusNotFound, result.Message)
		return
	}
	writeJSON(w, http.StatusOK, addResultPayload(result))
}

func addResultPayload(result controllers.Result) map[string]any {
	payload := map[string]any{
		"status":  result.Status,
		"message": result.Message,
	}
	for key, value := range result.Data {
		payload[key] = value
	}
	return payload
}

type deleteRequest struct {
	Bangumi   *string `json:"bangumi"`
	Name      *string `json:"name"`
	SubjectID *int    `json:"subject_id"`
}

func adminDelete(w http.ResponseWriter, r *http.Request) {
	var body deleteRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	name := ""
	if body.Bangumi != nil {
		name = *body.Bangumi
	} else if body.Name != nil {
		name = *body.Name
	}
	if err := ensureDB(); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	followed, err := db.Conn.GetFollowedNotDeleted(name)
	if err != nil {
		writeError(w, http.StatusNotFound, "bangumi not exists or not followed")
		return
	}
	followed.Status = db.FollowedStatusDeleted
	if err := db.Conn.SaveFollowed(followed); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	var subjectID int
	var clearErr error
	if body.SubjectID != nil && *body.SubjectID > 0 {
		subjectID = *body.SubjectID
		_ = db.Conn.SaveBangumiLink(name, subjectID)
		clearErr = controllers.ClearBangumiCollection(subjectID)
	} else {
		subjectID, clearErr = controllers.ClearSubscriptionCollection(name)
	}
	payload := map[string]any{"subject_id": subjectID}
	if clearErr != nil {
		payload["collection_error"] = clearErr.Error()
	}
	writeJSON(w, http.StatusOK, payload)
}

type updateRequest struct {
	Names     []string `json:"names"`
	NotIgnore bool     `json:"not_ignore"`
}

func adminUpdate(w http.ResponseWriter, r *http.Request) {
	var body updateRequest
	if r.ContentLength != 0 {
		if err := decodeBody(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	async := r.URL.Query().Get("async") != "0"
	if async {
		go func(names []string, notIgnore bool) {
			if err := controllers.Update(names, true, notIgnore); err != nil {
				logger.Warning("update failed: %v", err)
				return
			}
			if config.Cfg.EnablePathFormatter {
				postprocessor.ProcessCompletedDownloads()
			}
		}(append([]string(nil), body.Names...), body.NotIgnore)
		writeJSON(w, http.StatusAccepted, map[string]any{"updated": "started", "async": true})
		return
	}
	if err := controllers.Update(body.Names, true, body.NotIgnore); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if config.Cfg.EnablePathFormatter {
		postprocessor.ProcessCompletedDownloads()
	}
	writeJSON(w, http.StatusOK, map[string]any{"updated": true})
}

type searchRequest struct {
	Keyword    string  `json:"keyword"`
	Count      int     `json:"count"`
	Regex      *string `json:"regex"`
	Dupe       bool    `json:"dupe"`
	MinEpisode *int    `json:"min_episode"`
	MaxEpisode *int    `json:"max_episode"`
	Tag        bool    `json:"tag"`
	Subtitle   *string `json:"subtitle"`
}

func adminSearch(w http.ResponseWriter, r *http.Request) {
	var body searchRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if body.Keyword == "" {
		writeError(w, http.StatusBadRequest, "missing keyword")
		return
	}
	result := controllers.Search(body.Keyword, body.Count, body.Regex, body.Dupe, body.MinEpisode, body.MaxEpisode, body.Tag, body.Subtitle)
	if result.Status != "success" {
		writeError(w, http.StatusBadGateway, result.Message)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data":    result.Data["data"],
		"options": result.Options,
	})
}

func adminGetFilter(w http.ResponseWriter, r *http.Request, name string) {
	if err := ensureDB(); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	followed, err := db.Conn.GetFollowedNotDeleted(name)
	if err != nil {
		writeError(w, http.StatusNotFound, "bangumi not followed")
		return
	}
	bangumi, err := db.Conn.GetBangumiByName(name)
	if err != nil {
		writeError(w, http.StatusNotFound, "bangumi not exists")
		return
	}
	available, _ := db.Conn.GetSubtitlesByIDs(bangumi.SubtitleGroup)
	selected, _ := db.Conn.GetSubtitlesByIDs(followed.Subtitle)
	writeJSON(w, http.StatusOK, map[string]any{
		"available_subtitle": subtitleNames(available),
		"selected_subtitle":  subtitleNames(selected),
		"include":            nonNilStrings(followed.Include),
		"exclude":            nonNilStrings(followed.Exclude),
		"regex":              followed.Regex,
		"season":             followed.Season,
		"episode_offset":     followed.EpisodeOffset,
		"display_name":       followed.DisplayName,
	})
}

type filterPatchRequest struct {
	SelectedSubtitle *[]string `json:"selected_subtitle"`
	Include          *[]string `json:"include"`
	Exclude          *[]string `json:"exclude"`
	Regex            *string   `json:"regex"`
}

func adminPatchFilter(w http.ResponseWriter, r *http.Request, name string) {
	var body filterPatchRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := ensureDB(); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	followed, err := db.Conn.GetFollowedNotDeleted(name)
	if err != nil {
		writeError(w, http.StatusNotFound, "bangumi not followed")
		return
	}
	bangumi, err := db.Conn.GetBangumiByName(name)
	if err != nil {
		writeError(w, http.StatusNotFound, "bangumi not exists")
		return
	}

	if body.SelectedSubtitle != nil {
		available, _ := db.Conn.GetSubtitlesByIDs(bangumi.SubtitleGroup)
		byName := map[string]string{}
		for _, s := range available {
			byName[s.Name] = s.ID
		}
		ids := make([]string, 0, len(*body.SelectedSubtitle))
		for _, selected := range *body.SelectedSubtitle {
			id, ok := byName[selected]
			if !ok {
				writeError(w, http.StatusNotFound, fmt.Sprintf("字幕组 %s 不可用", selected))
				return
			}
			ids = append(ids, id)
		}
		followed.Subtitle = ids
	}
	if body.Include != nil {
		followed.Include = *body.Include
	}
	if body.Exclude != nil {
		followed.Exclude = *body.Exclude
	}
	if body.Regex != nil {
		followed.Regex = *body.Regex
	}
	if err := db.Conn.SaveFollowed(followed); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{})
}

func subtitleNames(items []db.Subtitle) []string {
	out := make([]string, 0, len(items))
	for _, item := range items {
		out = append(out, item.Name)
	}
	return out
}

func adminSeen(w http.ResponseWriter, r *http.Request, name string) {
	result := controllers.Seen(name)
	if result.Status != "success" {
		writeError(w, http.StatusNotFound, result.Message)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"bangumi":       result.Data["bangumi"],
		"total_episode": result.Data["total_episode"],
		"seen":          result.Data["seen"],
	})
}

type seenRequest struct {
	Bangumi  *string `json:"bangumi"`
	Name     *string `json:"name"`
	Episode  *int    `json:"episode"`
	Episodes *[]int  `json:"episodes"`
}

func adminSeenChange(w http.ResponseWriter, r *http.Request, forget bool) {
	var body seenRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	name := ""
	if body.Bangumi != nil {
		name = *body.Bangumi
	} else if body.Name != nil {
		name = *body.Name
	}
	var episodes []int
	if body.Episodes != nil {
		episodes = *body.Episodes
	} else if body.Episode != nil {
		episodes = []int{*body.Episode}
	}

	var result controllers.Result
	if forget {
		result = controllers.SeenForgetBatch(name, episodes)
	} else {
		result = controllers.SeenMarkBatch(name, episodes)
	}
	if result.Status != "success" {
		writeError(w, http.StatusNotFound, result.Message)
		return
	}
	data := map[string]any{
		"bangumi": result.Data["bangumi"],
		"seen":    result.Data["seen"],
	}
	if body.Episodes == nil {
		if body.Episode != nil {
			data["episode"] = *body.Episode
		} else {
			data["episode"] = nil
		}
	} else {
		data["episodes"] = result.Episodes
	}
	writeJSON(w, http.StatusOK, data)
}
