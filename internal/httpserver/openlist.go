package httpserver

import (
	"context"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/httpx"
	"github.com/HanamiSakiP/u-ani/internal/openlist"
)

func apiOpenListRouter(w http.ResponseWriter, r *http.Request, route string) {
	switch {
	case r.Method == http.MethodGet && route == "list":
		handleOpenListList(w, r)
	case r.Method == http.MethodGet && route == "search":
		handleOpenListSearch(w, r)
	case r.Method == http.MethodGet && route == "match":
		handleOpenListMatch(w, r)
	case r.Method == http.MethodGet && route == "status":
		writeJSON(w, http.StatusOK, openListPublicStatus())
	case (r.Method == http.MethodGet || r.Method == http.MethodHead) && route == "stream":
		handleOpenListStream(w, r)
	default:
		writeError(w, http.StatusNotFound, "Not Found")
	}
}

func adminOpenListRouter(w http.ResponseWriter, r *http.Request, route string) {
	switch {
	case r.Method == http.MethodGet && route == "":
		writeJSON(w, http.StatusOK, openListStatus())
	case r.Method == http.MethodPatch && route == "":
		adminOpenListSettings(w, r)
	case r.Method == http.MethodPost && route == "test":
		adminOpenListTest(w, r)
	default:
		writeError(w, http.StatusNotFound, "Not Found")
	}
}

func openListStatus() map[string]any {
	cfg := config.Cfg.OpenList
	return map[string]any{
		"enabled":      cfg.Enabled,
		"configured":   strings.TrimSpace(cfg.URL) != "",
		"url":          strings.TrimSpace(cfg.URL),
		"username":     cfg.Username,
		"root":         openlist.Root(),
		"token_set":    strings.TrimSpace(cfg.Token) != "",
		"password_set": cfg.Password != "",
		"auto_match":   cfg.AutoMatch,
	}
}

// openListPublicStatus exposes only what the browse page needs. It never
// includes tokens, passwords or usernames.
func openListPublicStatus() map[string]any {
	cfg := config.Cfg.OpenList
	return map[string]any{
		"enabled":    cfg.Enabled,
		"configured": strings.TrimSpace(cfg.URL) != "",
		"url":        strings.TrimSpace(cfg.URL),
		"root":       openlist.Root(),
		"auto_match": cfg.AutoMatch,
	}
}

func adminOpenListSettings(w http.ResponseWriter, r *http.Request) {
	var body struct {
		URL       *string `json:"url"`
		Token     *string `json:"token"`
		Username  *string `json:"username"`
		Password  *string `json:"password"`
		Root      *string `json:"root"`
		Enabled   *bool   `json:"enabled"`
		AutoMatch *bool   `json:"auto_match"`
	}
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	previous := config.Cfg.OpenList
	next := previous
	if body.URL != nil {
		next.URL = strings.TrimRight(strings.TrimSpace(*body.URL), "/")
	}
	if body.Token != nil {
		next.Token = strings.TrimSpace(*body.Token)
	}
	if body.Username != nil {
		next.Username = strings.TrimSpace(*body.Username)
	}
	if body.Password != nil {
		next.Password = *body.Password
	}
	if body.Root != nil {
		root := strings.TrimSpace(*body.Root)
		if root == "" {
			root = "/"
		}
		if !strings.HasPrefix(root, "/") {
			root = "/" + root
		}
		next.Root = path.Clean(root)
	}
	if body.Enabled != nil {
		next.Enabled = *body.Enabled
	}
	if body.AutoMatch != nil {
		next.AutoMatch = *body.AutoMatch
	}
	config.Cfg.OpenList = next
	if err := config.Validate(&config.Cfg); err != nil {
		config.Cfg.OpenList = previous
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if err := config.Cfg.Save(); err != nil {
		config.Cfg.OpenList = previous
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	openlist.Reset()
	openListLinkCache.Range(func(key, _ any) bool {
		openListLinkCache.Delete(key)
		return true
	})
	writeJSON(w, http.StatusOK, openListStatus())
}

func adminOpenListTest(w http.ResponseWriter, r *http.Request) {
	client, err := openlist.Current()
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "message": err.Error()})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 10*time.Second)
	defer cancel()
	start := time.Now()
	data, err := client.List(ctx, openlist.Root(), 1, 20, true)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "message": err.Error()})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":         true,
		"message":    "连接成功",
		"latency_ms": time.Since(start).Milliseconds(),
		"entries":    len(data.Content),
		"total":      data.Total,
	})
}

type openListEntryPayload struct {
	Name     string `json:"name"`
	Path     string `json:"path"`
	IsDir    bool   `json:"is_dir"`
	Size     int64  `json:"size"`
	Modified string `json:"modified"`
	Type     int    `json:"type"`
	Video    bool   `json:"video"`
}

func openListEntry(file openlist.File, full string) openListEntryPayload {
	return openListEntryPayload{
		Name:     file.Name,
		Path:     full,
		IsDir:    file.IsDir,
		Size:     file.Size,
		Modified: file.Modified,
		Type:     file.Type,
		Video:    !file.IsDir && openlist.IsVideo(file.Name),
	}
}

func handleOpenListList(w http.ResponseWriter, r *http.Request) {
	if !openlist.Enabled() {
		writeError(w, http.StatusServiceUnavailable, "OpenList 未启用，请先在设置中配置")
		return
	}
	dir, err := openlist.CleanPath(r.URL.Query().Get("path"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	page := parsePositiveInt(r.URL.Query().Get("page"), 1)
	perPage := parsePositiveInt(r.URL.Query().Get("per_page"), 200)
	if perPage > 500 {
		perPage = 500
	}
	refresh := r.URL.Query().Get("refresh") == "1"
	client, err := openlist.Current()
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	data, err := client.List(ctx, dir, page, perPage, refresh)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	entries := make([]openListEntryPayload, 0, len(data.Content))
	for _, file := range data.Content {
		entries = append(entries, openListEntry(file, joinOpenListPath(dir, file.Name)))
	}
	sort.SliceStable(entries, func(i, j int) bool {
		if entries[i].IsDir != entries[j].IsDir {
			return entries[i].IsDir
		}
		return strings.ToLower(entries[i].Name) < strings.ToLower(entries[j].Name)
	})
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled":  true,
		"root":     openlist.Root(),
		"path":     dir,
		"entries":  entries,
		"total":    data.Total,
		"page":     page,
		"per_page": perPage,
		"readme":   data.Readme,
	})
}

func handleOpenListSearch(w http.ResponseWriter, r *http.Request) {
	if !openlist.Enabled() {
		writeError(w, http.StatusServiceUnavailable, "OpenList 未启用，请先在设置中配置")
		return
	}
	keyword := strings.TrimSpace(r.URL.Query().Get("keyword"))
	if keyword == "" {
		writeError(w, http.StatusBadRequest, "keyword is required")
		return
	}
	parent, err := openlist.CleanPath(r.URL.Query().Get("path"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	client, err := openlist.Current()
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 25*time.Second)
	defer cancel()
	data, err := client.Search(ctx, parent, keyword, 1, 200)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	entries := make([]openListEntryPayload, 0, len(data.Content))
	for _, file := range data.Content {
		base := strings.TrimSpace(file.Parent)
		if base == "" {
			base = parent
		}
		entries = append(entries, openListEntry(file, joinOpenListPath(base, file.Name)))
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled": true,
		"root":    openlist.Root(),
		"path":    parent,
		"keyword": keyword,
		"entries": entries,
		"total":   data.Total,
	})
}

func handleOpenListMatch(w http.ResponseWriter, r *http.Request) {
	if !openlist.Enabled() || !config.Cfg.OpenList.AutoMatch {
		writeJSON(w, http.StatusOK, map[string]any{"enabled": false, "episodes": []any{}, "player": map[string]any{}})
		return
	}
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	names := []string{name}
	if aliases := strings.TrimSpace(r.URL.Query().Get("aliases")); aliases != "" {
		for _, alias := range strings.Split(aliases, ",") {
			if alias = strings.TrimSpace(alias); alias != "" {
				names = append(names, alias)
			}
		}
	}
	if name == "" {
		writeError(w, http.StatusBadRequest, "name is required")
		return
	}
	client, err := openlist.Current()
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"enabled": false, "message": err.Error(), "episodes": []any{}, "player": map[string]any{}})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 12*time.Second)
	defer cancel()
	matches, err := client.MatchEpisodes(ctx, openlist.Root(), names, 200)
	if err != nil && len(matches) == 0 {
		writeJSON(w, http.StatusOK, map[string]any{"enabled": true, "episodes": []any{}, "player": map[string]any{}, "message": err.Error()})
		return
	}
	episodes := make([]map[string]any, 0, len(matches))
	player := map[string]any{}
	for _, match := range matches {
		stream := openListStreamURL(match.Path)
		episodes = append(episodes, map[string]any{
			"episode": match.Episode,
			"name":    match.Name,
			"path":    match.Path,
			"size":    match.Size,
			"stream":  stream,
		})
		player[strconv.Itoa(match.Episode)] = map[string]any{
			"path": stream,
			"kind": "openlist",
			"name": match.Name,
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"enabled":  true,
		"name":     name,
		"episodes": episodes,
		"player":   player,
	})
}

func handleOpenListStream(w http.ResponseWriter, r *http.Request) {
	if !openlist.Enabled() {
		http.NotFound(w, r)
		return
	}
	filePath, err := openlist.CleanPath(r.URL.Query().Get("path"))
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	if !openlist.IsVideo(filePath) {
		writeError(w, http.StatusBadRequest, "only video files can be streamed")
		return
	}
	client, err := openlist.Current()
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	rawURL, err := resolveOpenListLink(r.Context(), client, filePath)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	req, err := http.NewRequestWithContext(r.Context(), r.Method, rawURL, nil)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	req.Header.Set("User-Agent", "uani/"+config.Version+" (openlist stream)")
	if value := r.Header.Get("Range"); value != "" {
		req.Header.Set("Range", value)
	}
	if value := r.Header.Get("If-Range"); value != "" {
		req.Header.Set("If-Range", value)
	}
	resp, err := httpx.StreamClient().Do(req)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	defer resp.Body.Close()
	if resp.StatusCode >= http.StatusBadRequest {
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		writeError(w, http.StatusBadGateway, "OpenList stream: HTTP "+strconv.Itoa(resp.StatusCode)+": "+strings.TrimSpace(string(data)))
		return
	}
	for _, key := range []string{"Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified", "Cache-Control"} {
		if value := resp.Header.Get(key); value != "" {
			w.Header().Set(key, value)
		}
	}
	if w.Header().Get("Content-Type") == "" || w.Header().Get("Content-Type") == "application/octet-stream" {
		if mediaType := mime.TypeByExtension(strings.ToLower(path.Ext(filePath))); mediaType != "" {
			w.Header().Set("Content-Type", mediaType)
		}
	}
	w.WriteHeader(resp.StatusCode)
	if r.Method != http.MethodHead {
		_, _ = io.Copy(w, resp.Body)
	}
}

type openListLinkEntry struct {
	url string
	at  time.Time
}

var openListLinkCache sync.Map

func resolveOpenListLink(ctx context.Context, client *openlist.Client, filePath string) (string, error) {
	if value, ok := openListLinkCache.Load(filePath); ok {
		if entry, ok := value.(openListLinkEntry); ok && time.Since(entry.at) < 3*time.Minute {
			return entry.url, nil
		}
	}
	entry, err := client.Get(ctx, filePath)
	if err != nil {
		return "", err
	}
	raw := client.ResolveURL(entry.RawURL)
	if raw == "" {
		raw = client.DownloadURL(filePath, entry.Sign)
	}
	if raw == "" {
		return "", errors.New("OpenList did not return a download URL")
	}
	openListLinkCache.Store(filePath, openListLinkEntry{url: raw, at: time.Now()})
	return raw, nil
}

func openListStreamURL(filePath string) string {
	return "/api/openlist/stream?path=" + url.QueryEscape(filePath)
}

func joinOpenListPath(parent, name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return path.Clean("/" + parent)
	}
	if strings.HasPrefix(name, "/") {
		return path.Clean(name)
	}
	return path.Clean("/" + strings.Trim(parent, "/") + "/" + name)
}

func parsePositiveInt(value string, fallback int) int {
	if value == "" {
		return fallback
	}
	number, err := strconv.Atoi(value)
	if err != nil || number <= 0 {
		return fallback
	}
	return number
}
