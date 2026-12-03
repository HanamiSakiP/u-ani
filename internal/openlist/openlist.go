// Package openlist implements the small subset of the OpenList / AList HTTP
// API used by uani: login, directory listing, file lookup and search.
package openlist

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/httpx"
)

// File is one entry returned by /api/fs/list, /api/fs/get or /api/fs/search.
type File struct {
	Name     string `json:"name"`
	Size     int64  `json:"size"`
	IsDir    bool   `json:"is_dir"`
	Modified string `json:"modified"`
	Created  string `json:"created"`
	Sign     string `json:"sign"`
	Thumb    string `json:"thumb"`
	Type     int    `json:"type"`
	RawURL   string `json:"raw_url"`
	Provider string `json:"provider"`
	Parent   string `json:"parent"`
}

// ListData is the payload of /api/fs/list and /api/fs/search.
type ListData struct {
	Content  []File `json:"content"`
	Total    int    `json:"total"`
	Readme   string `json:"readme"`
	Write    bool   `json:"write"`
	Provider string `json:"provider"`
}

// Client talks to one OpenList instance.
type Client struct {
	base     string
	token    string
	username string
	password string

	mu        sync.Mutex
	authToken string
	authAt    time.Time
}

var (
	currentMu  sync.Mutex
	current    *Client
	currentKey string
)

// New builds a client. The base URL may include a sub path such as
// https://example.com/openlist.
func New(base, token, username, password string) (*Client, error) {
	base = strings.TrimRight(strings.TrimSpace(base), "/")
	if base == "" {
		return nil, errors.New("OpenList URL is not configured")
	}
	u, err := url.Parse(base)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
		return nil, errors.New("OpenList URL must be an HTTP or HTTPS URL")
	}
	return &Client{
		base:     base,
		token:    strings.TrimSpace(token),
		username: strings.TrimSpace(username),
		password: password,
	}, nil
}

// Current returns a client for the current configuration. The instance is
// reused until the URL or credentials change so login tokens survive between
// requests.
func Current() (*Client, error) {
	cfg := config.Cfg.OpenList
	key := strings.Join([]string{
		strings.TrimRight(strings.TrimSpace(cfg.URL), "/"),
		strings.TrimSpace(cfg.Token),
		strings.TrimSpace(cfg.Username),
		cfg.Password,
	}, "\x00")
	currentMu.Lock()
	defer currentMu.Unlock()
	if current != nil && currentKey == key {
		return current, nil
	}
	client, err := New(cfg.URL, cfg.Token, cfg.Username, cfg.Password)
	if err != nil {
		return nil, err
	}
	current = client
	currentKey = key
	return client, nil
}

// Reset drops the cached client. Call it after settings are changed.
func Reset() {
	currentMu.Lock()
	current = nil
	currentKey = ""
	currentMu.Unlock()
}

// Enabled reports whether the OpenList integration is enabled and configured.
func Enabled() bool {
	cfg := config.Cfg.OpenList
	return cfg.Enabled && strings.TrimSpace(cfg.URL) != ""
}

// Root returns the configured browse root as a clean absolute path.
func Root() string {
	root := strings.TrimSpace(config.Cfg.OpenList.Root)
	if root == "" {
		return "/"
	}
	root = path.Clean("/" + root)
	return root
}

// WithinRoot reports whether p is the configured root or one of its children.
func WithinRoot(p string) bool {
	root := Root()
	p = path.Clean("/" + strings.TrimSpace(p))
	if root == "/" {
		return true
	}
	return p == root || strings.HasPrefix(p, root+"/")
}

// CleanPath normalises an OpenList path and confines it to the configured
// root. It returns an error for paths outside the root.
func CleanPath(p string) (string, error) {
	p = strings.TrimSpace(p)
	if p == "" {
		p = "/"
	}
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	p = path.Clean(p)
	if !WithinRoot(p) {
		return "", fmt.Errorf("path %q is outside the OpenList root %q", p, Root())
	}
	return p, nil
}

// BaseURL returns the configured instance URL without a trailing slash.
func (c *Client) BaseURL() string { return c.base }

type apiEnvelope struct {
	Code    int             `json:"code"`
	Message string          `json:"message"`
	Data    json.RawMessage `json:"data"`
}

func (c *Client) ensureToken(ctx context.Context, force bool) (string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if !force {
		if c.authToken != "" && time.Since(c.authAt) < 20*time.Hour {
			return c.authToken, nil
		}
		if c.token != "" {
			return c.token, nil
		}
	}
	if c.username == "" && c.password == "" {
		return "", errors.New("OpenList token or username/password is required")
	}
	body, _ := json.Marshal(map[string]string{
		"username": c.username,
		"password": c.password,
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+"/api/auth/login", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "uani/"+config.Version+" (openlist)")
	resp, err := httpx.Client().Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return "", err
	}
	var envelope struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
		Data    struct {
			Token string `json:"token"`
		} `json:"data"`
	}
	if err := json.Unmarshal(data, &envelope); err != nil {
		return "", fmt.Errorf("OpenList login: HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(data)))
	}
	if envelope.Code != http.StatusOK || envelope.Data.Token == "" {
		message := envelope.Message
		if message == "" {
			message = strings.TrimSpace(string(data))
		}
		return "", fmt.Errorf("OpenList login failed: %s", message)
	}
	c.authToken = envelope.Data.Token
	c.authAt = time.Now()
	return c.authToken, nil
}

func (c *Client) post(ctx context.Context, endpoint string, body any, out any) error {
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}
	for attempt := 0; attempt < 2; attempt++ {
		token, err := c.ensureToken(ctx, attempt > 0)
		if err != nil {
			return err
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+endpoint, bytes.NewReader(payload))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Authorization", token)
		req.Header.Set("User-Agent", "uani/"+config.Version+" (openlist)")
		resp, err := httpx.Client().Do(req)
		if err != nil {
			return err
		}
		data, readErr := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
		resp.Body.Close()
		if readErr != nil {
			return readErr
		}
		if resp.StatusCode == http.StatusUnauthorized && attempt == 0 && (c.token == "" || c.username != "" || c.password != "") {
			continue
		}
		var envelope apiEnvelope
		if err := json.Unmarshal(data, &envelope); err != nil {
			return fmt.Errorf("OpenList %s: HTTP %d: %s", endpoint, resp.StatusCode, strings.TrimSpace(string(data)))
		}
		if envelope.Code != http.StatusOK {
			if envelope.Code == http.StatusUnauthorized && attempt == 0 && (c.token == "" || c.username != "" || c.password != "") {
				continue
			}
			message := envelope.Message
			if message == "" {
				message = strings.TrimSpace(string(data))
			}
			return fmt.Errorf("OpenList %s: %s", endpoint, message)
		}
		if out != nil && len(envelope.Data) > 0 && string(envelope.Data) != "null" {
			if err := json.Unmarshal(envelope.Data, out); err != nil {
				return fmt.Errorf("OpenList %s: invalid response: %w", endpoint, err)
			}
		}
		return nil
	}
	return errors.New("OpenList authentication failed")
}

// List returns one page of a directory.
func (c *Client) List(ctx context.Context, dir string, page, perPage int, refresh bool) (*ListData, error) {
	if page <= 0 {
		page = 1
	}
	if perPage <= 0 || perPage > 500 {
		perPage = 200
	}
	var out ListData
	err := c.post(ctx, "/api/fs/list", map[string]any{
		"path":     dir,
		"password": "",
		"page":     page,
		"per_page": perPage,
		"refresh":  refresh,
	}, &out)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

// Get returns the metadata for one file or directory.
func (c *Client) Get(ctx context.Context, filePath string) (*File, error) {
	var out File
	if err := c.post(ctx, "/api/fs/get", map[string]any{
		"path":     filePath,
		"password": "",
	}, &out); err != nil {
		return nil, err
	}
	return &out, nil
}

// Search searches below parent for keywords.
func (c *Client) Search(ctx context.Context, parent, keyword string, page, perPage int) (*ListData, error) {
	if page <= 0 {
		page = 1
	}
	if perPage <= 0 || perPage > 500 {
		perPage = 200
	}
	var out ListData
	err := c.post(ctx, "/api/fs/search", map[string]any{
		"parent":   parent,
		"keywords": keyword,
		"scope":    0,
		"page":     page,
		"per_page": perPage,
		"password": "",
	}, &out)
	if err != nil {
		return nil, err
	}
	return &out, nil
}

// ResolveURL turns a raw_url returned by OpenList into an absolute URL.
func (c *Client) ResolveURL(raw string) string {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return ""
	}
	if strings.HasPrefix(raw, "http://") || strings.HasPrefix(raw, "https://") {
		return raw
	}
	base, err := url.Parse(c.base)
	if err != nil {
		return raw
	}
	if strings.HasPrefix(raw, "//") {
		return base.Scheme + ":" + raw
	}
	if strings.HasPrefix(raw, "/") {
		origin := base.Scheme + "://" + base.Host
		basePath := strings.TrimRight(base.Path, "/")
		// OpenList deployed below a sub path may return URLs without that
		// prefix. Keep the configured sub path unless raw already has it.
		if basePath != "" && !strings.HasPrefix(raw, basePath+"/") {
			return origin + basePath + raw
		}
		return origin + raw
	}
	return strings.TrimRight(c.base, "/") + "/" + strings.TrimLeft(raw, "/")
}

// DownloadURL builds a signed /d/<path> URL for an entry that has no raw_url.
func (c *Client) DownloadURL(filePath, sign string) string {
	base, err := url.Parse(c.base)
	if err != nil {
		return ""
	}
	u := base.Scheme + "://" + base.Host + strings.TrimRight(base.Path, "/") + "/d" + escapePath(filePath)
	if sign != "" {
		u += "?sign=" + url.QueryEscape(sign)
	}
	return u
}

func escapePath(p string) string {
	segments := strings.Split(strings.TrimPrefix(p, "/"), "/")
	for i, segment := range segments {
		segments[i] = url.PathEscape(segment)
	}
	return "/" + strings.Join(segments, "/")
}

// IsVideo reports whether a file name looks like a playable video.
func IsVideo(name string) bool {
	switch strings.ToLower(path.Ext(name)) {
	case ".mp4", ".mkv", ".avi", ".webm", ".flv", ".rmvb", ".mov", ".ts", ".m4v", ".m2ts", ".wmv":
		return true
	default:
		return false
	}
}
