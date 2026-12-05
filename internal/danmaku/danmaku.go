// Package danmaku implements the small subset of the DanDanPlay open API
// used by the Web player: title search, episode lookup and comment fetching.
package danmaku

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/httpx"
)

const (
	// DefaultBaseURL is DanDanPlay's public API endpoint.
	DefaultBaseURL = "https://api.dandanplay.net"
	// DefaultAppID and DefaultAppSecret are the credentials published by the
	// upstream Kazumi client. They can be overridden with danmaku_app_id /
	// danmaku_app_key (or UANI_HTTP_DANMAKU_APP_ID / _KEY).
	DefaultAppID     = "qb998n8g3u"
	DefaultAppSecret = "dwk4pqKtvzrKf4sAnMSrVrB43qR227uW"
)

// Anime is one DanDanPlay search result.
type Anime struct {
	AnimeID         int64   `json:"animeId"`
	AnimeTitle      string  `json:"animeTitle"`
	Type            string  `json:"type"`
	TypeDescription string  `json:"typeDescription"`
	ImageURL        string  `json:"imageUrl"`
	StartDate       string  `json:"startDate"`
	EpisodeCount    int     `json:"episodeCount"`
	Rating          float64 `json:"rating"`
}

// Episode is one DanDanPlay episode entry.
type Episode struct {
	EpisodeID     int64  `json:"episodeId"`
	EpisodeTitle  string `json:"episodeTitle"`
	EpisodeNumber string `json:"episodeNumber"`
	AirDate       string `json:"airDate"`
}

// Entry is a single danmaku comment in the shape consumed by the canvas
// renderer: time in seconds, type 1/4/5, RGB color and text.
type Entry struct {
	Time    float64 `json:"time"`
	Type    int     `json:"type"`
	Color   int     `json:"color"`
	Source  string  `json:"source"`
	Message string  `json:"message"`
}

// BangumiInfo is the episode metadata returned by the bangumi endpoint.
type BangumiInfo struct {
	AnimeID  int64     `json:"animeId"`
	Episodes []Episode `json:"episodes"`
}

// Client talks to a DanDanPlay-compatible API.
type Client struct {
	BaseURL   string
	AppID     string
	AppSecret string
}

// NewFromConfig builds a client from the running config.
func NewFromConfig() *Client {
	base := strings.TrimSpace(config.Cfg.HTTP.DanmakuAPIURL)
	if base == "" {
		base = DefaultBaseURL
	}
	appID := strings.TrimSpace(config.Cfg.HTTP.DanmakuAppID)
	appSecret := strings.TrimSpace(config.Cfg.HTTP.DanmakuAppKey)
	// Keep the built-in credentials only for the official endpoint. A custom
	// proxy should explicitly opt in by setting its own credentials.
	if appID == "" && appSecret == "" && isOfficialBase(base) {
		appID, appSecret = DefaultAppID, DefaultAppSecret
	}
	return &Client{
		BaseURL:   strings.TrimRight(base, "/"),
		AppID:     appID,
		AppSecret: appSecret,
	}
}

func isOfficialBase(base string) bool {
	u, err := url.Parse(strings.TrimSpace(base))
	if err != nil {
		return false
	}
	return strings.EqualFold(u.Host, "api.dandanplay.net")
}

type searchResponse struct {
	Animes []Anime `json:"animes"`
}

type bangumiResponse struct {
	Bangumi *BangumiInfo `json:"bangumi"`
}

type rawComment struct {
	CID int64  `json:"cid"`
	P   string `json:"p"`
	M   string `json:"m"`
}

type commentResponse struct {
	Count    int          `json:"count"`
	Comments []rawComment `json:"comments"`
}

// Search finds anime by title.
func (c *Client) Search(ctx context.Context, keyword string) ([]Anime, error) {
	keyword = strings.TrimSpace(keyword)
	if keyword == "" {
		return []Anime{}, nil
	}
	var out searchResponse
	query := url.Values{"keyword": []string{keyword}}
	if err := c.get(ctx, "/api/v2/search/anime", query, &out); err != nil {
		return nil, err
	}
	return out.Animes, nil
}

// BangumiByBgmID resolves a Bangumi.tv subject id to DanDanPlay episodes.
func (c *Client) BangumiByBgmID(ctx context.Context, bgmID int) (*BangumiInfo, error) {
	if bgmID <= 0 {
		return nil, fmt.Errorf("invalid Bangumi id")
	}
	var out bangumiResponse
	if err := c.get(ctx, fmt.Sprintf("/api/v2/bangumi/bgmtv/%d", bgmID), nil, &out); err != nil {
		return nil, err
	}
	if out.Bangumi == nil || out.Bangumi.AnimeID <= 0 {
		return nil, nil
	}
	return out.Bangumi, nil
}

// EpisodesByAnimeID returns the episode list of a DanDanPlay anime.
func (c *Client) EpisodesByAnimeID(ctx context.Context, animeID int64) (*BangumiInfo, error) {
	if animeID <= 0 {
		return nil, fmt.Errorf("invalid anime id")
	}
	var out bangumiResponse
	if err := c.get(ctx, fmt.Sprintf("/api/v2/bangumi/%d", animeID), nil, &out); err != nil {
		return nil, err
	}
	if out.Bangumi == nil {
		return nil, fmt.Errorf("danmaku anime not found")
	}
	return out.Bangumi, nil
}

// CommentsByEpisodeID fetches comments for one DanDanPlay episode id.
func (c *Client) CommentsByEpisodeID(ctx context.Context, episodeID int64) ([]Entry, error) {
	if episodeID <= 0 {
		return nil, fmt.Errorf("invalid episode id")
	}
	var out commentResponse
	query := url.Values{"withRelated": []string{"true"}}
	if err := c.get(ctx, fmt.Sprintf("/api/v2/comment/%d", episodeID), query, &out); err != nil {
		return nil, err
	}
	return convertComments(out.Comments), nil
}

// CommentsByBangumiEpisode resolves the Bangumi episode and fetches comments.
// It returns the resolved DanDanPlay anime id so callers can explain failures.
func (c *Client) CommentsByBangumiEpisode(ctx context.Context, bgmID, episode int) ([]Entry, int64, error) {
	info, err := c.BangumiByBgmID(ctx, bgmID)
	if err != nil {
		return nil, 0, err
	}
	if info == nil {
		return []Entry{}, 0, nil
	}
	episodeID := matchEpisodeID(info.Episodes, episode)
	if episodeID <= 0 {
		// DanDanPlay's episode id is conventionally animeId followed by a
		// four-digit episode number; this fallback keeps older entries usable.
		episodeID, _ = strconv.ParseInt(fmt.Sprintf("%d%04d", info.AnimeID, episode), 10, 64)
	}
	if episodeID <= 0 {
		return []Entry{}, info.AnimeID, nil
	}
	entries, err := c.CommentsByEpisodeID(ctx, episodeID)
	if err != nil {
		return nil, info.AnimeID, err
	}
	return entries, info.AnimeID, nil
}

// CommentsByAnimeEpisode fetches comments by DanDanPlay anime id. It is used
// as a best-effort fallback when no bgm.tv mapping exists.
func (c *Client) CommentsByAnimeEpisode(ctx context.Context, animeID int64, episode int) ([]Entry, error) {
	info, err := c.EpisodesByAnimeID(ctx, animeID)
	if err != nil {
		return nil, err
	}
	episodeID := matchEpisodeID(info.Episodes, episode)
	if episodeID <= 0 {
		episodeID, _ = strconv.ParseInt(fmt.Sprintf("%d%04d", info.AnimeID, episode), 10, 64)
	}
	if episodeID <= 0 {
		return []Entry{}, nil
	}
	return c.CommentsByEpisodeID(ctx, episodeID)
}

func matchEpisodeID(episodes []Episode, episode int) int64 {
	if episode <= 0 {
		return 0
	}
	wanted := strconv.Itoa(episode)
	for _, item := range episodes {
		if strings.TrimSpace(item.EpisodeNumber) == wanted {
			return item.EpisodeID
		}
	}
	if episode <= len(episodes) {
		if id := episodes[episode-1].EpisodeID; id > 0 {
			return id
		}
	}
	return 0
}

func convertComments(items []rawComment) []Entry {
	out := make([]Entry, 0, len(items))
	for _, item := range items {
		parts := strings.SplitN(strings.TrimSpace(item.P), ",", 5)
		if len(parts) < 3 || strings.TrimSpace(item.M) == "" {
			continue
		}
		seconds, err := strconv.ParseFloat(strings.TrimSpace(parts[0]), 64)
		if err != nil || seconds < 0 {
			continue
		}
		mode, _ := strconv.Atoi(strings.TrimSpace(parts[1]))
		color, _ := strconv.Atoi(strings.TrimSpace(parts[2]))
		source := ""
		if len(parts) > 3 {
			source = strings.TrimSpace(parts[3])
		}
		if mode == 0 {
			mode = 1
		}
		out = append(out, Entry{
			Time:    seconds,
			Type:    mode,
			Color:   color,
			Source:  source,
			Message: item.M,
		})
	}
	return out
}

// CachedDanmaku matches the danmaku.json format written by Kazumi downloads.
// Keeping the same shape lets existing Kazumi downloads be read by uani and
// makes uani's cache reusable by Kazumi-compatible tools.
type CachedDanmaku struct {
	DanDanBangumiID int64         `json:"danDanBangumiID"`
	Danmakus        []CachedEntry `json:"danmakus"`
}

// CachedEntry is one Kazumi-style danmaku record ("m" message, "p" params).
type CachedEntry struct {
	M string `json:"m"`
	P string `json:"p"`
}

// MarshalCached serializes comments into Kazumi's cached danmaku format.
func MarshalCached(entries []Entry, animeID int64) ([]byte, error) {
	payload := CachedDanmaku{
		DanDanBangumiID: animeID,
		Danmakus:        make([]CachedEntry, 0, len(entries)),
	}
	for _, item := range entries {
		timeValue := strconv.FormatFloat(item.Time, 'f', -1, 64)
		payload.Danmakus = append(payload.Danmakus, CachedEntry{
			M: item.Message,
			P: fmt.Sprintf("%s,%d,%d,%s", timeValue, item.Type, item.Color, item.Source),
		})
	}
	return json.Marshal(payload)
}

// ParseCached reads both the current wrapper format and the legacy plain
// array format used by older Kazumi versions.
func ParseCached(data []byte) ([]Entry, int64, error) {
	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 {
		return []Entry{}, 0, nil
	}
	if trimmed[0] == '[' {
		var items []CachedEntry
		if err := json.Unmarshal(trimmed, &items); err != nil {
			return nil, 0, err
		}
		return cachedEntriesToEntries(items), 0, nil
	}
	var payload CachedDanmaku
	if err := json.Unmarshal(trimmed, &payload); err != nil {
		return nil, 0, err
	}
	return cachedEntriesToEntries(payload.Danmakus), payload.DanDanBangumiID, nil
}

func cachedEntriesToEntries(items []CachedEntry) []Entry {
	raw := make([]rawComment, 0, len(items))
	for _, item := range items {
		raw = append(raw, rawComment{P: item.P, M: item.M})
	}
	return convertComments(raw)
}

func (c *Client) get(ctx context.Context, path string, query url.Values, out any) error {
	target := c.BaseURL + path
	if len(query) > 0 {
		target += "?" + query.Encode()
	}
	if ctx == nil {
		ctx = context.Background()
	}
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "uani/1.0.1 (https://github.com/HanamiSakiP/u-ani)")
	req.Header.Set("Accept", "application/json")
	if c.AppID != "" && c.AppSecret != "" {
		timestamp := time.Now().Unix()
		sum := sha256.Sum256([]byte(c.AppID + strconv.FormatInt(timestamp, 10) + path + c.AppSecret))
		req.Header.Set("X-Auth", "1")
		req.Header.Set("X-AppId", c.AppID)
		req.Header.Set("X-Timestamp", strconv.FormatInt(timestamp, 10))
		req.Header.Set("X-Signature", base64.StdEncoding.EncodeToString(sum[:]))
	}
	resp, err := httpx.Client().Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("danmaku API HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
		return fmt.Errorf("decode danmaku response: %w", err)
	}
	return nil
}
