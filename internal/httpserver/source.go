package httpserver

import (
	"fmt"
	"net/http"
	"net/url"
	"strings"

	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/db"
	"github.com/HanamiSakiP/u-ani/internal/download"
	"github.com/HanamiSakiP/u-ani/internal/model"
	"github.com/HanamiSakiP/u-ani/internal/source"
)

func sourceSiteLabel(id string) string {
	for _, site := range config.SupportWebsite {
		if site.ID == id {
			return site.View
		}
	}
	return id
}

func sourceSiteName(id string) string {
	label := sourceSiteLabel(id)
	if index := strings.Index(label, " "); index > 0 {
		return label[:index]
	}
	return label
}

func sourceSitesPayload() []map[string]string {
	out := make([]map[string]string, 0, len(config.SupportWebsite))
	for _, site := range config.SupportWebsite {
		out = append(out, map[string]string{
			"id":    site.ID,
			"label": sourceSiteLabel(site.ID),
			"name":  sourceSiteName(site.ID),
		})
	}
	return out
}

func sourceSettingsPayload() map[string]any {
	current := string(config.Cfg.DataSource)
	return map[string]any{
		"data_source":       current,
		"data_source_label": sourceSiteLabel(current),
		"data_source_name":  sourceSiteName(current),
		"sites":             sourceSitesPayload(),
		"download_delegate": config.Cfg.DownloadDelegate,
	}
}

func adminSourceSettings(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, sourceSettingsPayload())
}

type sourceSettingsPatchRequest struct {
	DataSource string `json:"data_source"`
	Source     string `json:"source"`
}

func adminPatchSourceSettings(w http.ResponseWriter, r *http.Request) {
	var body sourceSettingsPatchRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	target := strings.TrimSpace(body.DataSource)
	if target == "" {
		target = strings.TrimSpace(body.Source)
	}
	valid := false
	for _, site := range config.SupportWebsite {
		if site.ID == target {
			valid = true
			break
		}
	}
	if !valid {
		writeError(w, http.StatusBadRequest, "data_source should be one of mikan_project, bangumi_moe, dmhy")
		return
	}
	if string(config.Cfg.DataSource) == target {
		writeJSON(w, http.StatusOK, sourceSettingsPayload())
		return
	}
	if err := ensureDB(); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	previous := config.Cfg.DataSource
	config.Cfg.DataSource = config.Source(target)
	if err := config.Cfg.Save(); err != nil {
		config.Cfg.DataSource = previous
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	// Switching sources invalidates the current source's IDs and cached
	// torrents. Keep the same behaviour as `uani source <name>`.
	if err := db.Conn.RecreateSourceTables(); err != nil {
		config.Cfg.DataSource = previous
		_ = config.Cfg.Save()
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, sourceSettingsPayload())
}

type sourceSearchRequest struct {
	Names   []string `json:"names"`
	Keyword string   `json:"keyword"`
	Count   int      `json:"count"`
}

func cleanSourceNames(values []string) []string {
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

func adminSourceSearch(w http.ResponseWriter, r *http.Request) {
	var body sourceSearchRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	names := cleanSourceNames(body.Names)
	keyword := strings.TrimSpace(body.Keyword)
	if keyword != "" && !containsString(names, keyword) {
		names = append([]string{keyword}, names...)
	}
	if len(names) == 0 {
		writeError(w, http.StatusBadRequest, "missing names or keyword")
		return
	}
	count := body.Count
	if count <= 0 {
		count = config.Cfg.MaxPath
	}
	if count <= 0 || count > 10 {
		count = 3
	}
	src, err := source.New()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	episodes, err := source.GetManualEpisodes(src, names, count)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	if episodes == nil {
		episodes = []model.Episode{}
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"data_source":       string(config.Cfg.DataSource),
		"data_source_label": sourceSiteLabel(string(config.Cfg.DataSource)),
		"data_source_name":  sourceSiteName(string(config.Cfg.DataSource)),
		"names":             names,
		"episodes":          episodes,
	})
}

func containsString(values []string, target string) bool {
	for _, value := range values {
		if value == target {
			return true
		}
	}
	return false
}

type sourceDownloadRequest struct {
	Name    string `json:"name"`
	Title   string `json:"title"`
	URL     string `json:"download"`
	Episode int    `json:"episode"`
}

func validTorrentURL(raw string) bool {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return false
	}
	switch strings.ToLower(parsed.Scheme) {
	case "magnet":
		return true
	case "http", "https":
		return parsed.Host != ""
	default:
		return false
	}
}

func adminSourceDownload(w http.ResponseWriter, r *http.Request) {
	var body sourceDownloadRequest
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	rawURL := strings.TrimSpace(body.URL)
	if rawURL == "" {
		writeError(w, http.StatusBadRequest, "missing download url")
		return
	}
	if !validTorrentURL(rawURL) {
		writeError(w, http.StatusBadRequest, "download url must be a magnet, http or https link")
		return
	}
	name := strings.TrimSpace(body.Name)
	if name == "" {
		name = strings.TrimSpace(body.Title)
	}
	title := strings.TrimSpace(body.Title)
	if title == "" {
		title = name
	}
	episode := body.Episode
	if episode < 0 {
		episode = 0
	}
	if !download.DownloadEpisode(model.Episode{
		Name:     name,
		Title:    title,
		Episode:  episode,
		Download: rawURL,
	}) {
		writeError(w, http.StatusBadGateway, fmt.Sprintf("failed to queue download: %s", title))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"queued":  true,
		"name":    name,
		"title":   title,
		"episode": episode,
	})
}
