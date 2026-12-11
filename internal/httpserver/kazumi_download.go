package httpserver

import (
	"errors"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/controllers"
	"github.com/HanamiSakiP/u-ani/internal/kazumi"
)

type kazumiSearchRequest struct {
	Rule    string `json:"rule"`
	Keyword string `json:"keyword"`
}

func adminKazumiSearch(w http.ResponseWriter, r *http.Request) {
	var body kazumiSearchRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	rule, err := kazumi.CurrentRule(strings.TrimSpace(body.Rule))
	if err != nil {
		writeKazumiError(w, err)
		return
	}
	results, err := searchRuleShared(rule, body.Keyword)
	if err != nil {
		writeKazumiError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"results": results, "rule": rule.Name})
}

type kazumiChaptersRequest struct {
	Rule   string `json:"rule"`
	Source string `json:"source"`
}

func adminKazumiChapters(w http.ResponseWriter, r *http.Request) {
	var body kazumiChaptersRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	rule, err := kazumi.CurrentRule(strings.TrimSpace(body.Rule))
	if err != nil {
		writeKazumiError(w, err)
		return
	}
	key := watchCacheKey("chapters", strings.ToLower(rule.Name), body.Source)
	if data, at, ok := watchChaptersCache.get(key); ok {
		writeJSON(w, http.StatusOK, map[string]any{"roads": data, "cached": true})
		if time.Since(at) >= watchChaptersTTL {
			go refreshKazumiChapters(key, rule.Name, body.Source)
		}
		return
	}
	roads, err := kazumi.Chapters(rule, body.Source)
	if err != nil {
		writeKazumiError(w, err)
		return
	}
	watchChaptersCache.set(key, roads)
	writeJSON(w, http.StatusOK, map[string]any{"roads": roads})
}

func refreshKazumiChapters(key, ruleName, source string) {
	if !watchChaptersCache.beginRefresh(key) {
		return
	}
	defer watchChaptersCache.endRefresh(key)
	rule, err := kazumi.CurrentRule(ruleName)
	if err != nil {
		return
	}
	roads, err := kazumi.Chapters(rule, source)
	if err != nil {
		return
	}
	watchChaptersCache.set(key, roads)
}

func adminKazumiStartDownload(w http.ResponseWriter, r *http.Request) {
	var body controllers.KazumiDownloadOptions
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	task, err := controllers.StartKazumiDownload(body)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"task": task})
}

func adminKazumiDownloads(w http.ResponseWriter, r *http.Request) {
	tasks, err := controllers.ListKazumiDownloads()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"tasks": tasks})
}

func adminKazumiFiles(w http.ResponseWriter, r *http.Request) {
	files, err := controllers.ListKazumiFiles()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"files": files, "root": controllers.KazumiFilesDir()})
}

type kazumiDanmakuCacheRequest struct {
	Path      string `json:"path"`
	Name      string `json:"name"`
	BangumiID int    `json:"bangumi_id"`
	Episode   int    `json:"episode"`
}

func adminKazumiCacheDanmaku(w http.ResponseWriter, r *http.Request) {
	var body kazumiDanmakuCacheRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if strings.TrimSpace(body.Path) == "" {
		writeError(w, http.StatusBadRequest, "path is required")
		return
	}
	info, err := controllers.CacheKazumiDanmakuForFile(body.Path, body.BangumiID, body.Episode, body.Name)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, info)
}

func adminKazumiDeleteDanmakuCache(w http.ResponseWriter, r *http.Request) {
	path := strings.TrimSpace(r.URL.Query().Get("path"))
	if path == "" {
		writeError(w, http.StatusBadRequest, "path is required")
		return
	}
	episode, _ := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("episode")))
	if err := controllers.DeleteKazumiDanmakuCache(path, episode); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}

func adminKazumiDeleteFile(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Query().Get("path")
	if err := controllers.DeleteKazumiFile(path); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": path})
}

func adminKazumiRuleFile(w http.ResponseWriter, r *http.Request) {
	name, err := url.PathUnescape(strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/api/admin/kazumi/rules/"), "/file"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if r.Method == http.MethodGet {
		raw, err := kazumi.ReadCurrentRule(name)
		if err != nil {
			writeKazumiError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"name": name, "content": string(raw)})
		return
	}
	var body struct {
		Content string `json:"content"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	repo, err := kazumi.CurrentRepository()
	if err != nil {
		writeKazumiError(w, err)
		return
	}
	if err := repo.SaveRule(name, []byte(body.Content)); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	clearRuleDependentWatchCaches()
	writeJSON(w, http.StatusOK, map[string]any{"name": name, "saved": true})
}

func adminKazumiDeleteDownload(w http.ResponseWriter, r *http.Request, rawID string) {
	id, err := strconv.ParseInt(rawID, 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid task id")
		return
	}
	if r.URL.Query().Get("delete") == "1" {
		if err := controllers.DeleteKazumiDownload(id); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"deleted": id})
		return
	}
	if err := controllers.CancelKazumiDownload(id); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"canceled": id})
}

func adminKazumiRetryDownload(w http.ResponseWriter, r *http.Request, rawID string) {
	id, err := strconv.ParseInt(rawID, 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, "invalid task id")
		return
	}
	force := r.URL.Query().Get("force") == "1" || strings.EqualFold(r.URL.Query().Get("force"), "true")
	task, err := controllers.RetryKazumiDownload(id, force)
	if err != nil {
		if errors.Is(err, controllers.ErrKazumiAlreadyDownloaded) {
			writeError(w, http.StatusConflict, err.Error())
			return
		}
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"task": task})
}

func adminKazumiResolve(w http.ResponseWriter, r *http.Request) {
	var body kazumiChaptersRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	rule, err := kazumi.CurrentRule(strings.TrimSpace(body.Rule))
	if err != nil {
		writeKazumiError(w, err)
		return
	}
	input, media, referer, err := kazumi.ResolvePlayback(rule, body.Source)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	if input == "" {
		writeError(w, http.StatusNotFound, "没有解析到可播放地址")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"url": input, "media": media, "referer": referer,
	})
}
