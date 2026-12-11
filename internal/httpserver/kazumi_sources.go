package httpserver

import (
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/kazumi"
)

type kazumiSource struct {
	Rule     string `json:"rule"`
	Name     string `json:"name"`
	Source   string `json:"source"`
	Error    string `json:"error,omitempty"`
	HasMatch bool   `json:"has_match"`
}

// Rule searches are shared by the aggregate source list and the per-rule
// search endpoint. Kazumi keeps plugin results for the current info session;
// this cache does the same so a background prefetch and the following
// "播放来源" click never fetch the same rule twice.
const ruleSearchCacheTTL = 10 * time.Minute

type ruleSearchEntry struct {
	at    time.Time
	items []kazumi.SearchItem
}

type ruleSearchCall struct {
	done  chan struct{}
	items []kazumi.SearchItem
	err   error
}

var (
	ruleSearchMu       sync.Mutex
	ruleSearchCache    = map[string]ruleSearchEntry{}
	ruleSearchInflight = map[string]*ruleSearchCall{}
)

func ruleSearchKey(rule *kazumi.Rule, keyword string) string {
	return strings.ToLower(rule.Name) + "|" + rule.Version + "|" + strings.ToLower(strings.TrimSpace(keyword))
}

func searchRuleShared(rule *kazumi.Rule, keyword string) ([]kazumi.SearchItem, error) {
	key := ruleSearchKey(rule, keyword)
	ruleSearchMu.Lock()
	if entry, ok := ruleSearchCache[key]; ok && time.Since(entry.at) < ruleSearchCacheTTL {
		items := entry.items
		ruleSearchMu.Unlock()
		return items, nil
	}
	if call, ok := ruleSearchInflight[key]; ok {
		ruleSearchMu.Unlock()
		<-call.done
		return call.items, call.err
	}
	call := &ruleSearchCall{done: make(chan struct{})}
	ruleSearchInflight[key] = call
	ruleSearchMu.Unlock()

	items, err := kazumi.Search(rule, keyword)

	ruleSearchMu.Lock()
	call.items = items
	call.err = err
	delete(ruleSearchInflight, key)
	if err == nil {
		// Keep the in-memory map bounded when many titles are browsed.
		if len(ruleSearchCache) >= 300 {
			oldestKey := ""
			var oldest time.Time
			for entryKey, entry := range ruleSearchCache {
				if oldestKey == "" || entry.at.Before(oldest) {
					oldestKey = entryKey
					oldest = entry.at
				}
			}
			delete(ruleSearchCache, oldestKey)
		}
		ruleSearchCache[key] = ruleSearchEntry{at: time.Now(), items: items}
	}
	ruleSearchMu.Unlock()
	close(call.done)
	return items, err
}

// handleKazumiSources searches every installed rule in parallel. This mirrors
// Kazumi's "开始观看" flow: after opening a subject, show all installed source
// rules that can find it.
//
// Results are cached by keyword: the pre-play page paints the previous source
// list immediately and a stale cache is refreshed in the background.
func handleKazumiSources(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Keyword string `json:"keyword"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	keyword := strings.TrimSpace(body.Keyword)
	if keyword == "" {
		writeError(w, http.StatusBadRequest, "keyword is required")
		return
	}
	key := watchCacheKey("sources", strings.ToLower(keyword))
	if data, at, ok := watchSourcesCache.get(key); ok {
		writeJSON(w, http.StatusOK, map[string]any{"sources": data, "cached": true})
		if time.Since(at) >= watchSourcesTTL {
			go refreshKazumiSources(key, keyword)
		}
		return
	}
	sources, err := searchKazumiSources(keyword)
	if err != nil {
		writeKazumiError(w, err)
		return
	}
	watchSourcesCache.set(key, sources)
	writeJSON(w, http.StatusOK, map[string]any{"sources": sources})
}

func refreshKazumiSources(key, keyword string) {
	if !watchSourcesCache.beginRefresh(key) {
		return
	}
	defer watchSourcesCache.endRefresh(key)
	sources, err := searchKazumiSources(keyword)
	if err != nil {
		// Keep the stale cache instead of blanking the pre-play page.
		return
	}
	watchSourcesCache.set(key, sources)
}

func searchKazumiSources(keyword string) ([]kazumiSource, error) {
	repo, err := kazumi.CurrentRepository()
	if err != nil {
		return nil, err
	}
	rules, err := repo.ListInstalled()
	if err != nil {
		return nil, err
	}

	type result struct {
		rule  kazumi.InstalledRule
		items []kazumi.SearchItem
		err   error
	}
	results := make([]result, 0, len(rules))
	var mu sync.Mutex
	var wg sync.WaitGroup
	// Kazumi starts every installed rule at once instead of limiting the pool;
	// do the same so the source list is not queued behind 4 slow sites.
	for _, installed := range rules {
		installed := installed
		wg.Add(1)
		go func() {
			defer wg.Done()
			rule, err := repo.LoadRule(installed.Name)
			if err != nil {
				mu.Lock()
				results = append(results, result{rule: installed, err: err})
				mu.Unlock()
				return
			}
			items, err := searchRuleShared(rule, keyword)
			mu.Lock()
			results = append(results, result{rule: installed, items: items, err: err})
			mu.Unlock()
		}()
	}
	wg.Wait()
	sort.SliceStable(results, func(i, j int) bool {
		return strings.ToLower(results[i].rule.Name) < strings.ToLower(results[j].rule.Name)
	})

	normalizedKeyword := normalizeSourceName(keyword)
	out := make([]kazumiSource, 0, len(results))
	for _, item := range results {
		if item.err != nil {
			out = append(out, kazumiSource{Rule: item.rule.Name, Error: item.err.Error()})
			continue
		}
		for index, search := range item.items {
			if index >= 5 {
				break
			}
			name := search.Name
			out = append(out, kazumiSource{
				Rule: item.rule.Name, Name: name, Source: search.Src,
				HasMatch: sourceNameMatches(normalizedKeyword, name),
			})
		}
	}
	return out, nil
}

func normalizeSourceName(value string) string {
	var builder strings.Builder
	for _, ch := range strings.ToLower(value) {
		if (ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9') || (ch >= 0x4e00 && ch <= 0x9fff) {
			builder.WriteRune(ch)
		}
	}
	return builder.String()
}

func sourceNameMatches(keyword, name string) bool {
	normalized := normalizeSourceName(name)
	if keyword == "" || normalized == "" {
		return false
	}
	return strings.Contains(normalized, keyword) || strings.Contains(keyword, normalized)
}
