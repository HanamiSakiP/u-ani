package httpserver

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/kazumi"
)

func TestSearchRuleSharedDeduplicatesAndCaches(t *testing.T) {
	ruleSearchMu.Lock()
	ruleSearchCache = map[string]ruleSearchEntry{}
	ruleSearchInflight = map[string]*ruleSearchCall{}
	ruleSearchMu.Unlock()

	var hits int64
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt64(&hits, 1)
		time.Sleep(120 * time.Millisecond)
		fmt.Fprint(w, `<html><body><div class="item"><a href="/play/1">孤独摇滚</a></div></body></html>`)
	}))
	defer server.Close()

	rule := &kazumi.Rule{
		Name:         "cache-test",
		Version:      "1",
		BaseURL:      server.URL,
		SearchURL:    server.URL + "/search?wd=@keyword",
		SearchList:   `//div[@class="item"]`,
		SearchName:   `//a`,
		SearchResult: `//a`,
	}

	const workers = 8
	var wg sync.WaitGroup
	errs := make(chan error, workers)
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			items, err := searchRuleShared(rule, "孤独摇滚")
			if err != nil {
				errs <- err
				return
			}
			if len(items) != 1 || items[0].Name != "孤独摇滚" {
				errs <- fmt.Errorf("items = %#v", items)
			}
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
	if got := atomic.LoadInt64(&hits); got != 1 {
		t.Fatalf("concurrent searches hit the network %d times, want 1", got)
	}

	items, err := searchRuleShared(rule, "孤独摇滚")
	if err != nil {
		t.Fatal(err)
	}
	if len(items) != 1 {
		t.Fatalf("cached items = %#v", items)
	}
	if got := atomic.LoadInt64(&hits); got != 1 {
		t.Fatalf("cached search hit the network again, total hits = %d", got)
	}
}
