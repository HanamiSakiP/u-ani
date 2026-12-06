package controllers

import (
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"sync"

	"github.com/HanamiSakiP/u-ani/internal/db"
	"github.com/HanamiSakiP/u-ani/internal/kazumi"
	"github.com/HanamiSakiP/u-ani/internal/logger"
)

// KazumiUpdateDetail describes the result of one subscription that was
// processed by UpdateFromKazumi.
type KazumiUpdateDetail struct {
	Name    string `json:"name"`
	Rule    string `json:"rule,omitempty"`
	Source  string `json:"source,omitempty"`
	Started int    `json:"started"`
	Skipped int    `json:"skipped"`
	Failed  int    `json:"failed"`
	Error   string `json:"error,omitempty"`
}

// KazumiUpdateResult is the aggregate result of an automatic Kazumi update.
type KazumiUpdateResult struct {
	Bangumi int                  `json:"bangumi"`
	Started int                  `json:"started"`
	Skipped int                  `json:"skipped"`
	Failed  int                  `json:"failed"`
	Details []KazumiUpdateDetail `json:"details"`
}

// UpdateFromKazumi performs a "追更下载" through installed Kazumi rules. For
// every selected subscription it searches all installed rules, picks the best
// matching source, loads its episode lines and queues every episode that has
// not been downloaded through Kazumi yet. Downloads run in the background and
// are visible in the normal download task list.
func UpdateFromKazumi(names []string) (KazumiUpdateResult, error) {
	result := KazumiUpdateResult{Details: []KazumiUpdateDetail{}}
	if err := ensureDB(); err != nil {
		return result, err
	}
	repo, err := kazumi.CurrentRepository()
	if err != nil {
		return result, err
	}
	installed, err := repo.ListInstalled()
	if err != nil {
		return result, err
	}
	rules := make([]*kazumi.Rule, 0, len(installed))
	for _, item := range installed {
		rule, err := repo.LoadRule(item.Name)
		if err != nil {
			logger.Warning("kazumi update: skip invalid rule %s: %v", item.Name, err)
			continue
		}
		rules = append(rules, rule)
	}
	if len(rules) == 0 {
		return result, fmt.Errorf("还没有安装 Kazumi 规则，无法使用 Kazumi 下载")
	}

	subscriptions, err := kazumiUpdateSubscriptions(names)
	if err != nil {
		return result, err
	}
	for _, followed := range subscriptions {
		detail := kazumiUpdateOne(followed, rules)
		result.Bangumi++
		result.Started += detail.Started
		result.Skipped += detail.Skipped
		result.Failed += detail.Failed
		result.Details = append(result.Details, detail)
		if detail.Error != "" {
			logger.Warning("kazumi update %s: %s", detail.Name, detail.Error)
		}
	}
	return result, nil
}

func kazumiUpdateSubscriptions(names []string) ([]db.Followed, error) {
	out := []db.Followed{}
	if len(names) > 0 {
		seen := map[string]bool{}
		for _, name := range names {
			name = strings.TrimSpace(name)
			if name == "" || seen[name] {
				continue
			}
			seen[name] = true
			followed, err := db.Conn.GetFollowed(name)
			if err != nil {
				logger.Warning("kazumi update: missing followed bangumi '%s'", name)
				continue
			}
			if followed.Status == db.FollowedStatusDeleted || followed.IsScript {
				continue
			}
			out = append(out, *followed)
		}
		return out, nil
	}
	list, err := db.Conn.AllFollowedBangumi(db.BangumiStatusUpdating)
	if err != nil {
		return nil, err
	}
	for i := range list {
		followed := list[i].Followed
		if followed.Status == db.FollowedStatusDeleted || followed.IsScript {
			continue
		}
		out = append(out, followed)
	}
	return out, nil
}

type kazumiSourceCandidate struct {
	rule   *kazumi.Rule
	source string
	name   string
	score  int
}

func kazumiUpdateOne(followed db.Followed, rules []*kazumi.Rule) KazumiUpdateDetail {
	detail := KazumiUpdateDetail{Name: followed.BangumiName}
	searchNames := kazumiSearchNames(followed)
	if len(searchNames) == 0 {
		detail.Error = "缺少番剧名称"
		return detail
	}
	candidate, err := findKazumiSource(rules, searchNames)
	if err != nil {
		detail.Error = err.Error()
		return detail
	}
	detail.Rule = candidate.rule.Name
	detail.Source = candidate.name
	roads, err := kazumi.Chapters(candidate.rule, candidate.source)
	if err != nil {
		detail.Error = fmt.Sprintf("加载剧集失败：%v", err)
		return detail
	}
	road := bestKazumiRoad(roads)
	if road == nil || len(road.URLs) == 0 {
		detail.Error = "该来源没有可用剧集"
		return detail
	}
	subjectID := 0
	if id, err := db.Conn.GetSubjectIDByBangumiName(followed.BangumiName); err == nil {
		subjectID = id
	}
	downloaded, err := db.Conn.KazumiEpisodesForNames(searchNames, subjectID)
	if err != nil {
		downloaded = nil
	}
	have := make(map[int]bool, len(downloaded))
	for _, episode := range downloaded {
		if episode > 0 {
			have[episode] = true
		}
	}
	queued := map[int]bool{}
	alreadyDownloaded := 0
	for index, source := range road.URLs {
		if strings.TrimSpace(source) == "" {
			continue
		}
		episode := kazumiEpisodeNumber(road.Names, index)
		if episode <= 0 || have[episode] || queued[episode] {
			if have[episode] {
				alreadyDownloaded++
			}
			if queued[episode] {
				detail.Skipped++
			}
			continue
		}
		queued[episode] = true
		title := ""
		if index < len(road.Names) {
			title = strings.TrimSpace(road.Names[index])
		}
		if title == "" {
			title = fmt.Sprintf("%s EP%d", followed.BangumiName, episode)
		}
		_, err := StartKazumiDownload(KazumiDownloadOptions{
			Rule:      candidate.rule.Name,
			Name:      followed.BangumiName,
			BangumiID: subjectID,
			Title:     title,
			Episode:   episode,
			Source:    source,
		})
		if err != nil {
			if err == ErrKazumiAlreadyDownloaded {
				detail.Skipped++
				continue
			}
			detail.Failed++
			logger.Warning("kazumi update: queue %s EP%d failed: %v", followed.BangumiName, episode, err)
			continue
		}
		detail.Started++
	}
	if detail.Started == 0 && detail.Failed == 0 && detail.Skipped == 0 && alreadyDownloaded == 0 {
		detail.Error = "没有找到可下载的剧集"
	}
	return detail
}

// kazumiSearchNames collects the canonical name plus every alias stored for a
// subscription. Aliases are what makes bgm.tv subscriptions match Chinese,
// Japanese and English rule titles.
func kazumiSearchNames(followed db.Followed) []string {
	values := []string{followed.BangumiName, followed.DisplayName}
	if manual, err := db.Conn.GetManualBangumi(followed.BangumiName); err == nil {
		values = append(values, manual.SearchNames...)
	}
	if aliases, err := db.Conn.ListCustomAliases(followed.BangumiName); err == nil {
		values = append(values, aliases...)
	}
	seen := map[string]bool{}
	out := make([]string, 0, len(values))
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value == "" || seen[value] {
			continue
		}
		seen[value] = true
		out = append(out, value)
	}
	return out
}

var kazumiEpisodePattern = regexp.MustCompile(`\d{1,4}`)

func kazumiEpisodeNumber(names []string, index int) int {
	if index >= 0 && index < len(names) {
		if episode := parseKazumiEpisodeName(names[index]); episode > 0 {
			return episode
		}
	}
	return index + 1
}

func parseKazumiEpisodeName(value string) int {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0
	}
	for _, match := range kazumiEpisodePattern.FindAllStringIndex(value, -1) {
		start, end := match[0], match[1]
		// Ignore resolutions such as 1080p and dimensions such as 1920x1080.
		if end < len(value) && (value[end] == 'p' || value[end] == 'P' || value[end] == 'x' || value[end] == 'X') {
			continue
		}
		if start > 0 && (value[start-1] == 'x' || value[start-1] == 'X') {
			continue
		}
		episode, err := strconv.Atoi(value[start:end])
		if err == nil && episode > 0 {
			return episode
		}
	}
	return 0
}

func bestKazumiRoad(roads []kazumi.Road) *kazumi.Road {
	var best *kazumi.Road
	for i := range roads {
		road := &roads[i]
		if len(road.URLs) == 0 {
			continue
		}
		if best == nil || len(road.URLs) > len(best.URLs) {
			best = road
		}
	}
	return best
}

func findKazumiSource(rules []*kazumi.Rule, names []string) (kazumiSourceCandidate, error) {
	strict, _, lastErr := findKazumiSourceCandidates(rules, names)
	if strict.rule != nil {
		return strict, nil
	}
	if lastErr != nil {
		return strict, fmt.Errorf("搜索 Kazumi 来源失败：%v", lastErr)
	}
	return strict, fmt.Errorf("没有匹配到 Kazumi 来源")
}

// findKazumiSourceCandidates searches every rule and returns both the best
// title-matched candidate and the first usable result from any rule. The
// fallback mirrors the watch page, which accepts the first result when a rule
// returns localized titles that do not textually match the subscription name.
func findKazumiSourceCandidates(rules []*kazumi.Rule, names []string) (kazumiSourceCandidate, kazumiSourceCandidate, error) {
	normalized := make([]string, 0, len(names))
	for _, name := range names {
		if value := normalizeForMatch(name); value != "" {
			normalized = append(normalized, value)
		}
	}
	if len(normalized) == 0 {
		return kazumiSourceCandidate{}, kazumiSourceCandidate{}, fmt.Errorf("缺少番剧名称")
	}

	var (
		mu       sync.Mutex
		wg       sync.WaitGroup
		best     kazumiSourceCandidate
		fallback kazumiSourceCandidate
		lastErr  error
		stopOnce sync.Once
	)
	sem := make(chan struct{}, 6)
	done := make(chan struct{})
	for _, rule := range rules {
		rule := rule
		wg.Add(1)
		go func() {
			defer wg.Done()
			select {
			case <-done:
				return
			default:
			}
			sem <- struct{}{}
			defer func() { <-sem }()
			select {
			case <-done:
				return
			default:
			}
			candidate, ruleFallback, err := searchRuleForNames(rule, names, normalized)
			exact := false
			mu.Lock()
			if err != nil {
				lastErr = err
			}
			if candidate.score > best.score {
				best = candidate
				exact = candidate.score >= 10000
			}
			if fallback.rule == nil && ruleFallback.rule != nil {
				fallback = ruleFallback
			}
			mu.Unlock()
			// An exact title match is good enough; stop waiting for slower rules.
			if exact {
				stopOnce.Do(func() { close(done) })
			}
		}()
	}
	wg.Wait()
	return best, fallback, lastErr
}

func searchRuleForNames(rule *kazumi.Rule, names, normalized []string) (kazumiSourceCandidate, kazumiSourceCandidate, error) {
	best := kazumiSourceCandidate{rule: rule}
	fallback := kazumiSourceCandidate{}
	var lastErr error
	for _, name := range names {
		items, err := kazumi.Search(rule, name)
		if err != nil {
			lastErr = err
			continue
		}
		for _, item := range items {
			if strings.TrimSpace(item.Src) == "" {
				continue
			}
			if fallback.rule == nil {
				fallback = kazumiSourceCandidate{rule: rule, source: item.Src, name: item.Name}
			}
			score := kazumiNameScore(normalized, item.Name)
			if score > best.score {
				best.score = score
				best.source = item.Src
				best.name = item.Name
			}
		}
		// An exact title match is good enough; skip the remaining aliases.
		if best.score >= 10000 {
			break
		}
	}
	if best.score == 0 {
		return best, fallback, lastErr
	}
	return best, fallback, nil
}

func kazumiNameScore(names []string, candidate string) int {
	value := normalizeForMatch(candidate)
	if value == "" {
		return 0
	}
	score := 0
	for _, name := range names {
		switch {
		case value == name:
			return 10000
		case strings.Contains(value, name) || strings.Contains(name, value):
			if length := len([]rune(name)); length > score {
				score = length
			}
		}
	}
	return score
}
