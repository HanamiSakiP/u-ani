// Package bgmtv is a small client for the public bgm.tv (Bangumi) API.
package bgmtv

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/config"
	"github.com/HanamiSakiP/u-ani/internal/httpx"
	"github.com/HanamiSakiP/u-ani/internal/kazumi"
)

// APIBase can be overridden in tests.
var APIBase = "https://api.bgm.tv"

// publicNextMirror is a public next.bgm.tv mirror used as a last-resort
// fallback. In many networks api.bgm.tv / next.bgm.tv are unreachable, and
// the signed Kazumi mirror rejects public comment requests, so without this
// fallback the 吐槽 tab can never load.
var publicNextMirror = "https://next.bangumi.lat"

const userAgent = "uani/1.0.1 (https://github.com/HanamiSakiP/u-ani)"

var (
	subjectIDPattern   = regexp.MustCompile(`(?i)(?:bgm\.tv|bangumi\.tv)/subject/(\d+)`)
	wikiBracketPattern = regexp.MustCompile(`\[([^\[\]]+)\]`)
	seasonPattern      = regexp.MustCompile(`^(\d{4})-([1-4])$`)
)

// Images contains the cover URLs returned by bgm.tv.
type Images struct {
	Large  string `json:"large"`
	Common string `json:"common"`
	Medium string `json:"medium"`
	Small  string `json:"small"`
	Grid   string `json:"grid"`
}

// UnmarshalJSON accepts both the standard image object and the older/string
// shapes used by some mirrors so search results always keep their covers.
func (images *Images) UnmarshalJSON(data []byte) error {
	data = bytes.TrimSpace(data)
	if len(data) == 0 || string(data) == "null" {
		return nil
	}
	if data[0] == '"' {
		var value string
		if err := json.Unmarshal(data, &value); err != nil {
			return err
		}
		images.Large = normalizeImageHost(value)
		return nil
	}
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	pick := func(keys ...string) string {
		for _, key := range keys {
			value, ok := raw[key]
			if !ok {
				continue
			}
			var text string
			if err := json.Unmarshal(value, &text); err == nil && text != "" {
				return text
			}
		}
		return ""
	}
	images.Large = normalizeImageHost(pick("large", "Large", "original", "image", "cover", "url"))
	images.Common = normalizeImageHost(pick("common", "Common"))
	images.Medium = normalizeImageHost(pick("medium", "Medium"))
	images.Small = normalizeImageHost(pick("small", "Small"))
	images.Grid = normalizeImageHost(pick("grid", "Grid", "thumbnail"))
	return nil
}

// normalizeImageHost rewrites cover URLs served by the next API mirror to the
// official Bangumi image host so the existing image proxy and acceleration
// settings keep working.
func normalizeImageHost(raw string) string {
	raw = strings.TrimSpace(raw)
	for _, prefix := range []string{"https://lain.bangumi.lat/", "http://lain.bangumi.lat/"} {
		if strings.HasPrefix(raw, prefix) {
			return "https://lain.bgm.tv/" + strings.TrimPrefix(raw, prefix)
		}
	}
	return raw
}

// Infobox is one infobox entry. Its value can be a string, an object or a
// list of either, so it is decoded lazily.
type Infobox struct {
	Key   string          `json:"key"`
	Value json.RawMessage `json:"value"`
}

// Rating is the Bangumi rating summary.
type Rating struct {
	Score float64 `json:"score"`
	Rank  int     `json:"rank"`
	Total int     `json:"total"`
}

// Tag is one Bangumi subject tag.
type Tag struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

// CollectionStats is the public collection summary of a subject. Bangumi's
// v0 subject endpoint returns it as an object; the p1 endpoint may omit it.
type CollectionStats struct {
	Wish    int `json:"wish"`
	Collect int `json:"collect"`
	Doing   int `json:"doing"`
	OnHold  int `json:"on_hold"`
	Dropped int `json:"dropped"`
}

// Platform describes the broadcast platform returned by the next API.
type Platform struct {
	Type   string `json:"type"`
	TypeCN string `json:"typeCN"`
	Alias  string `json:"alias"`
}

// UnmarshalJSON accepts both the p1 object shape and the plain string
// returned by the v0 search API (for example "TV"), so search results can
// share the Subject type with the details endpoint.
func (platform *Platform) UnmarshalJSON(data []byte) error {
	data = bytes.TrimSpace(data)
	if len(data) == 0 || string(data) == "null" {
		return nil
	}
	if data[0] == '"' {
		var value string
		if err := json.Unmarshal(data, &value); err != nil {
			return err
		}
		platform.Type = value
		platform.TypeCN = value
		return nil
	}
	type plain Platform
	var value plain
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	*platform = Platform(value)
	return nil
}

// Person is a staff member or voice actor.
type Person struct {
	ID       int      `json:"id"`
	Name     string   `json:"name"`
	Type     int      `json:"type"`
	Images   Images   `json:"images"`
	Career   []string `json:"career"`
	Relation string   `json:"relation"`
	Eps      string   `json:"eps"`
}

// Character is a subject character and its voice actors.
type Character struct {
	ID       int      `json:"id"`
	Name     string   `json:"name"`
	Relation string   `json:"relation"`
	Type     int      `json:"type"`
	Images   Images   `json:"images"`
	Actors   []Person `json:"actors"`
}

// Relation is a related subject.
type Relation struct {
	ID       int    `json:"id"`
	Name     string `json:"name"`
	NameCN   string `json:"name_cn"`
	Relation string `json:"relation"`
	Type     int    `json:"type"`
	Images   Images `json:"images"`
}

// CommentUser is the author of a subject comment.
type CommentUser struct {
	ID       int             `json:"id"`
	Username string          `json:"username"`
	Nickname string          `json:"nickname"`
	Avatar   json.RawMessage `json:"avatar"`
}

// Comment is one subject or episode comment ("吐槽").
type Comment struct {
	User      CommentUser `json:"user"`
	Rate      int         `json:"rate"`
	Comment   string      `json:"comment"`
	Content   string      `json:"content"`
	UpdatedAt int64       `json:"updatedAt"`
	Updated   int64       `json:"updated"`
	CreatedAt int64       `json:"createdAt"`
	Replies   []Comment   `json:"replies"`
}

// Episode is one Bangumi episode entry. The v0 API uses "episode" while the
// next/p1 API uses "ep"; both are kept so either shape can be decoded.
type Episode struct {
	ID          int     `json:"id"`
	Type        int     `json:"type"`
	Name        string  `json:"name"`
	NameCN      string  `json:"name_cn"`
	NameCNCamel string  `json:"nameCN"`
	Sort        float64 `json:"sort"`
	Episode     float64 `json:"episode"`
	Ep          float64 `json:"ep"`
	AirDate     string  `json:"airdate"`
	Duration    string  `json:"duration"`
	Comment     int     `json:"comment"`
}

// Number returns the episode number regardless of which API shape supplied it.
func (e Episode) Number() float64 {
	if e.Episode > 0 {
		return e.Episode
	}
	if e.Ep > 0 {
		return e.Ep
	}
	return e.Sort
}

// CommentPage is a page of subject comments.
type CommentPage struct {
	List  []Comment `json:"list"`
	Total int       `json:"total"`
}

// InfoField is one parsed infobox key/value pair.
type InfoField struct {
	Key   string `json:"key"`
	Value string `json:"value"`
}

// Subject is a bgm.tv subject (anime, book, game, ...).
type Subject struct {
	ID          int              `json:"id"`
	URL         string           `json:"url"`
	Type        int              `json:"type"`
	Name        string           `json:"name"`
	NameCN      string           `json:"name_cn"`
	NameCNCamel string           `json:"nameCN"`
	Date        string           `json:"date"`
	Eps         int              `json:"eps"`
	Images      Images           `json:"images"`
	Infobox     []Infobox        `json:"infobox"`
	Summary     string           `json:"summary"`
	Rating      Rating           `json:"rating"`
	Tags        []Tag            `json:"tags"`
	MetaTags    []string         `json:"metaTags"`
	Platform    Platform         `json:"platform"`
	Collection  *CollectionStats `json:"collection"`
	// Info is the raw infobox wikitext returned by the next/p1 API used by
	// Kazumi. It is parsed for aliases when Infobox is absent.
	Info string `json:"info"`
}

// CalendarItem is an entry in the bgm.tv weekly calendar.
type CalendarItem struct {
	ID         int      `json:"id"`
	Name       string   `json:"name"`
	NameCN     string   `json:"name_cn"`
	Images     Images   `json:"images"`
	Date       string   `json:"date"`
	Eps        int      `json:"eps"`
	Info       string   `json:"info"`
	Rating     Rating   `json:"rating"`
	MetaTags   []string `json:"metaTags"`
	Platform   Platform `json:"platform"`
	Watchers   int      `json:"watchers"`
	AirWeekday int      `json:"air_weekday"`
}

// CalendarDay is one weekday of the bgm.tv calendar.
type CalendarDay struct {
	Weekday struct {
		En string `json:"en"`
		Cn string `json:"cn"`
		Ja string `json:"ja"`
		ID int    `json:"id"`
	} `json:"weekday"`
	Items []CalendarItem `json:"items"`
}

// ParseSubjectID accepts a numeric subject id or a bgm.tv / bangumi.tv URL.
func ParseSubjectID(value string) (int, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0, fmt.Errorf("empty bgm.tv subject")
	}
	if match := subjectIDPattern.FindStringSubmatch(value); len(match) == 2 {
		id, err := strconv.Atoi(match[1])
		if err != nil || id <= 0 {
			return 0, fmt.Errorf("invalid bgm.tv subject id %q", match[1])
		}
		return id, nil
	}
	id, err := strconv.Atoi(value)
	if err != nil || id <= 0 {
		return 0, fmt.Errorf("invalid bgm.tv subject %q; use a subject id or https://bgm.tv/subject/<id>", value)
	}
	return id, nil
}

// FetchSubject fetches a subject by id from the bgm.tv API.
func FetchSubject(id int) (*Subject, error) {
	var subject Subject
	if err := getJSON(subjectAPIURL(id), &subject); err != nil {
		return nil, err
	}
	if subject.ID == 0 {
		subject.ID = id
	}
	normalizeSubject(&subject)
	if subject.Name == "" && subject.NameCN == "" {
		return nil, fmt.Errorf("bgm.tv subject %d has no title", id)
	}
	return &subject, nil
}

// FetchCalendar fetches the current weekly calendar from bgm.tv. The official
// next API (used by Kazumi) returns an object keyed by weekday number, while
// the legacy API returns an array.
func FetchCalendar() ([]CalendarDay, error) {
	var raw json.RawMessage
	if err := getJSON(calendarAPIURL(), &raw); err != nil {
		return nil, err
	}
	trimmed := strings.TrimSpace(string(raw))
	if strings.HasPrefix(trimmed, "[") {
		var days []CalendarDay
		if err := json.Unmarshal(raw, &days); err != nil {
			return nil, err
		}
		return days, nil
	}
	return parseNextCalendar(raw)
}

// SeasonRange converts a YYYY-Q season key into the [start, end) range used
// by the Bangumi season search. Kazumi deliberately starts one month early so
// anime whose air date is a few days before the season are included.
func SeasonRange(season string) (time.Time, time.Time, error) {
	match := seasonPattern.FindStringSubmatch(strings.TrimSpace(season))
	if len(match) != 3 {
		return time.Time{}, time.Time{}, fmt.Errorf("invalid season %q; use YYYY-Q", season)
	}
	year, err := strconv.Atoi(match[1])
	if err != nil || year < 1900 || year > 2200 {
		return time.Time{}, time.Time{}, fmt.Errorf("invalid season year %q", match[1])
	}
	quarter, err := strconv.Atoi(match[2])
	if err != nil || quarter < 1 || quarter > 4 {
		return time.Time{}, time.Time{}, fmt.Errorf("invalid season quarter %q", match[2])
	}
	seasonIndex := quarter - 1
	startMonth := seasonIndex * 3
	startYear := year
	if startMonth == 0 {
		startMonth = 12
		startYear--
	}
	start := time.Date(startYear, time.Month(startMonth), 1, 0, 0, 0, 0, time.UTC)
	end := time.Date(year, time.Month((seasonIndex+1)*3), 1, 0, 0, 0, 0, time.UTC)
	return start, end, nil
}

// FetchSeasonCalendar loads a past season's anime schedule. The current season
// uses FetchCalendar because Bangumi's p1 calendar already groups entries by
// weekday; older seasons are reconstructed from the v0 search endpoint.
func FetchSeasonCalendar(season string) ([]CalendarDay, error) {
	start, end, err := SeasonRange(season)
	if err != nil {
		return nil, err
	}
	if isPublicAPIBase() {
		mode, _ := kazumi.NormalizeBangumiAcceleration(config.Cfg.Kazumi.BangumiAcceleration)
		if mode == kazumi.BangumiAccelerationMirror {
			query := url.Values{}
			// KazumiWeb sends Dart DateTime strings here. Keep the same shape
			// so the mirror keeps working with either client.
			const layout = "2006-01-02 15:04:05.000"
			query.Set("start", start.Format(layout))
			query.Set("end", end.Format(layout))
			var raw json.RawMessage
			if err := getJSON("https://api.kazumi.fyi/kazumi/v1/calendar/season?"+query.Encode(), &raw); err != nil {
				return nil, err
			}
			return parseNextCalendar(raw)
		}
	}

	base := strings.TrimRight(APIBase, "/")
	if isPublicAPIBase() {
		base = "https://api.bgm.tv"
	}
	type result struct {
		subjects []Subject
		err      error
	}
	const pageCount = 4
	const pageSize = 20
	results := make(chan result, pageCount)
	for page := 0; page < pageCount; page++ {
		page := page
		go func() {
			body := map[string]any{
				"keyword": "",
				"sort":    "rank",
				"filter": map[string]any{
					"type":     []int{2},
					"tag":      []string{"日本"},
					"air_date": []string{">=" + start.Format("2006-01-02"), "<" + end.Format("2006-01-02")},
					"rank":     []string{">0", "<=99999"},
					"nsfw":     true,
				},
			}
			target := fmt.Sprintf("%s/v0/search/subjects?limit=%d&offset=%d", base, pageSize, page*pageSize)
			var payload struct {
				Data []Subject `json:"data"`
			}
			err := postJSON(target, body, &payload)
			results <- result{subjects: payload.Data, err: err}
		}()
	}

	byDay := make([][]CalendarItem, 7)
	seen := map[int]bool{}
	var lastErr error
	for i := 0; i < pageCount; i++ {
		item := <-results
		if item.err != nil {
			lastErr = item.err
			continue
		}
		for j := range item.subjects {
			subject := &item.subjects[j]
			normalizeSubject(subject)
			if subject.ID <= 0 || seen[subject.ID] {
				continue
			}
			weekday := weekdayFromDate(subject.Date)
			if weekday < 1 || weekday > 7 {
				continue
			}
			seen[subject.ID] = true
			byDay[weekday-1] = append(byDay[weekday-1], CalendarItem{
				ID:         subject.ID,
				Name:       subject.Name,
				NameCN:     subject.NameCN,
				Images:     subject.Images,
				Date:       subject.Date,
				Eps:        subject.Eps,
				Info:       subject.Info,
				Rating:     subject.Rating,
				MetaTags:   subject.MetaTags,
				Platform:   subject.Platform,
				Watchers:   subject.Rating.Total,
				AirWeekday: weekday,
			})
		}
	}
	if len(seen) == 0 && lastErr != nil {
		return nil, lastErr
	}

	weekdays := []struct {
		en, cn, ja string
		id         int
	}{
		{"Mon", "星期一", "月曜日", 1},
		{"Tue", "星期二", "火曜日", 2},
		{"Wed", "星期三", "水曜日", 3},
		{"Thu", "星期四", "木曜日", 4},
		{"Fri", "星期五", "金曜日", 5},
		{"Sat", "星期六", "土曜日", 6},
		{"Sun", "星期日", "日曜日", 7},
	}
	days := make([]CalendarDay, 0, 7)
	for index, weekday := range weekdays {
		day := CalendarDay{}
		day.Weekday.En = weekday.en
		day.Weekday.Cn = weekday.cn
		day.Weekday.Ja = weekday.ja
		day.Weekday.ID = weekday.id
		day.Items = byDay[index]
		days = append(days, day)
	}
	return days, nil
}

func weekdayFromDate(date string) int {
	value := strings.TrimSpace(date)
	if value == "" {
		return 0
	}
	parsed, err := time.Parse("2006-01-02", value)
	if err != nil {
		return 0
	}
	return ((int(parsed.Weekday()) + 6) % 7) + 1
}

func subjectAPIURL(id int) string {
	if isPublicAPIBase() {
		return fmt.Sprintf("https://next.bgm.tv/p1/subjects/%d", id)
	}
	return fmt.Sprintf("%s/v0/subjects/%d", strings.TrimRight(APIBase, "/"), id)
}

func calendarAPIURL() string {
	if isPublicAPIBase() {
		return "https://next.bgm.tv/p1/calendar"
	}
	return strings.TrimRight(APIBase, "/") + "/calendar"
}

func isPublicAPIBase() bool {
	u, err := url.Parse(APIBase)
	if err != nil {
		return false
	}
	return u.Host == "api.bgm.tv" || u.Host == "next.bgm.tv"
}

func parseNextCalendar(raw json.RawMessage) ([]CalendarDay, error) {
	var payload map[string][]struct {
		Subject struct {
			ID       int      `json:"id"`
			Name     string   `json:"name"`
			NameCN   string   `json:"nameCN"`
			Images   Images   `json:"images"`
			Date     string   `json:"date"`
			Eps      int      `json:"eps"`
			Info     string   `json:"info"`
			Rating   Rating   `json:"rating"`
			MetaTags []string `json:"metaTags"`
			Platform Platform `json:"platform"`
		} `json:"subject"`
		Watchers int `json:"watchers"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, err
	}
	weekdays := []struct {
		en, cn, ja string
		id         int
	}{
		{"Mon", "星期一", "月曜日", 1},
		{"Tue", "星期二", "火曜日", 2},
		{"Wed", "星期三", "水曜日", 3},
		{"Thu", "星期四", "木曜日", 4},
		{"Fri", "星期五", "金曜日", 5},
		{"Sat", "星期六", "土曜日", 6},
		{"Sun", "星期日", "日曜日", 7},
	}
	days := make([]CalendarDay, 0, 7)
	for index, weekday := range weekdays {
		day := CalendarDay{}
		day.Weekday.En = weekday.en
		day.Weekday.Cn = weekday.cn
		day.Weekday.Ja = weekday.ja
		day.Weekday.ID = weekday.id
		key := strconv.Itoa(index + 1)
		for _, item := range payload[key] {
			watchers := item.Watchers
			if watchers == 0 {
				// The season endpoint does not return watcher counts; rating
				// totals are a useful popularity proxy for sorting/display.
				watchers = item.Subject.Rating.Total
			}
			day.Items = append(day.Items, CalendarItem{
				ID:         item.Subject.ID,
				Name:       item.Subject.Name,
				NameCN:     item.Subject.NameCN,
				Images:     item.Subject.Images,
				Date:       item.Subject.Date,
				Eps:        item.Subject.Eps,
				Info:       item.Subject.Info,
				Rating:     item.Subject.Rating,
				MetaTags:   item.Subject.MetaTags,
				Platform:   item.Subject.Platform,
				Watchers:   watchers,
				AirWeekday: weekday.id,
			})
		}
		days = append(days, day)
	}
	return days, nil
}

// User is the Bangumi account associated with an Access Token.
type User struct {
	ID       int    `json:"id"`
	Username string `json:"username"`
	Nickname string `json:"nickname"`
	Avatar   Images `json:"avatar"`
}

// Collection is one subject in a user's Bangumi collection list. Type uses the
// official values: 1 wish, 2 watched, 3 watching, 4 on hold, 5 dropped.
type Collection struct {
	SubjectID   int     `json:"subject_id"`
	SubjectType int     `json:"subject_type"`
	Type        int     `json:"type"`
	EpStatus    int     `json:"ep_status"`
	VolStatus   int     `json:"vol_status"`
	UpdatedAt   string  `json:"updated_at"`
	Subject     Subject `json:"subject"`
}

// Collection type values used by the Bangumi collection API.
const (
	CollectionWish     = 1
	CollectionWatched  = 2
	CollectionWatching = 3
	CollectionOnHold   = 4
	CollectionDropped  = 5
)

var collectionTypeAliases = map[string]int{
	"1":             CollectionWish,
	"wish":          CollectionWish,
	"plan_to_watch": CollectionWish,
	"plantowatch":   CollectionWish,
	"想看":            CollectionWish,
	"2":             CollectionWatched,
	"watched":       CollectionWatched,
	"collect":       CollectionWatched,
	"看过":            CollectionWatched,
	"3":             CollectionWatching,
	"watching":      CollectionWatching,
	"do":            CollectionWatching,
	"在看":            CollectionWatching,
	"4":             CollectionOnHold,
	"on_hold":       CollectionOnHold,
	"onhold":        CollectionOnHold,
	"hold":          CollectionOnHold,
	"搁置":            CollectionOnHold,
	"5":             CollectionDropped,
	"dropped":       CollectionDropped,
	"drop":          CollectionDropped,
	"抛弃":            CollectionDropped,
}

// NormalizeCollectionTypes validates collection type names and returns the
// canonical spelling used by the sync configuration, e.g. ["watching"].
func NormalizeCollectionTypes(values []string) ([]string, error) {
	ids, err := ParseCollectionTypes(values)
	if err != nil {
		return nil, err
	}
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		out = append(out, CollectionTypeName(id))
	}
	return out, nil
}

// ParseCollectionTypes converts user supplied collection type names ("在看",
// "watching", "3", ...) into the numeric Bangumi values. "all" selects every
// collection bucket.
func ParseCollectionTypes(values []string) ([]int, error) {
	seen := map[int]bool{}
	var out []int
	add := func(id int) {
		if id < CollectionWish || id > CollectionDropped || seen[id] {
			return
		}
		seen[id] = true
		out = append(out, id)
	}
	for _, value := range values {
		for _, part := range strings.Split(value, ",") {
			key := strings.ToLower(strings.TrimSpace(part))
			if key == "" {
				continue
			}
			if key == "all" || key == "全部" || key == "*" {
				for id := CollectionWish; id <= CollectionDropped; id++ {
					add(id)
				}
				continue
			}
			id, ok := collectionTypeAliases[key]
			if !ok {
				return nil, fmt.Errorf("unknown Bangumi collection type %q (use wish, watched, watching, on_hold, dropped or all)", part)
			}
			add(id)
		}
	}
	if len(out) == 0 {
		return nil, nil
	}
	sort.Ints(out)
	return out, nil
}

// CollectionTypeName returns the canonical name of a Bangumi collection type.
func CollectionTypeName(value int) string {
	switch value {
	case CollectionWish:
		return "wish"
	case CollectionWatched:
		return "watched"
	case CollectionWatching:
		return "watching"
	case CollectionOnHold:
		return "on_hold"
	case CollectionDropped:
		return "dropped"
	default:
		return fmt.Sprintf("unknown_%d", value)
	}
}

// GetCurrentUser resolves the account behind an Access Token.
func GetCurrentUser(token string) (*User, error) {
	token = strings.TrimSpace(token)
	if token == "" {
		return nil, fmt.Errorf("Bangumi Access Token should not be empty")
	}
	var user User
	if err := getJSONAuth(authAPIBase()+"/v0/me", token, &user); err != nil {
		if strings.Contains(err.Error(), "HTTP 401") {
			return nil, fmt.Errorf("Bangumi Access Token is invalid or expired: %w", err)
		}
		return nil, err
	}
	if strings.TrimSpace(user.Username) == "" {
		return nil, fmt.Errorf("Bangumi user information is incomplete")
	}
	return &user, nil
}

// GetCollections fetches every collection of the given subject type for a
// user. subjectType uses Bangumi's subject type (2 = anime); pass 0 for all.
func GetCollections(username, token string, subjectType, pageLimit int) ([]Collection, error) {
	username = strings.TrimSpace(username)
	if username == "" {
		return nil, fmt.Errorf("Bangumi username should not be empty")
	}
	if strings.TrimSpace(token) == "" {
		return nil, fmt.Errorf("Bangumi Access Token should not be empty")
	}
	if pageLimit <= 0 || pageLimit > 50 {
		pageLimit = 50
	}
	base := authAPIBase() + "/v0/users/" + url.PathEscape(username) + "/collections"
	var all []Collection
	seen := map[int]bool{}
	for offset := 0; ; {
		query := url.Values{}
		if subjectType > 0 {
			query.Set("subject_type", strconv.Itoa(subjectType))
		}
		query.Set("limit", strconv.Itoa(pageLimit))
		query.Set("offset", strconv.Itoa(offset))
		var page struct {
			Data   []Collection `json:"data"`
			Total  int          `json:"total"`
			Limit  int          `json:"limit"`
			Offset int          `json:"offset"`
		}
		if err := getJSONAuth(base+"?"+query.Encode(), token, &page); err != nil {
			return nil, err
		}
		if len(page.Data) == 0 {
			break
		}
		for _, item := range page.Data {
			item.normalize()
			if item.SubjectID == 0 || seen[item.SubjectID] {
				continue
			}
			seen[item.SubjectID] = true
			all = append(all, item)
		}
		offset += len(page.Data)
		effectiveLimit := pageLimit
		if page.Limit > 0 {
			effectiveLimit = page.Limit
		}
		if page.Total > 0 && offset >= page.Total {
			break
		}
		if len(page.Data) < effectiveLimit {
			break
		}
	}
	return all, nil
}

// UpdateCollection changes the collection type of one subject. This mirrors
// Kazumi's Bangumi write path and is used by optional progress/status sync.
func UpdateCollection(subjectID int, token string, collectionType int) error {
	return UpdateCollectionContext(context.Background(), subjectID, token, collectionType)
}

// UpdateCollectionContext is the context-aware variant used by the Web UI so
// a slow Bangumi mirror cannot block a local collection status change.
func UpdateCollectionContext(ctx context.Context, subjectID int, token string, collectionType int) error {
	if subjectID <= 0 {
		return fmt.Errorf("invalid Bangumi subject id %d", subjectID)
	}
	return UpdateCollectionTargetContext(ctx, CollectionTarget(subjectID), token, collectionType)
}

// CollectionTarget returns the write endpoint for a subject collection. It is
// exported so callers can resolve mirrors and acceleration settings on the
// request goroutine before handing the write to a background worker.
func CollectionTarget(subjectID int) string {
	return fmt.Sprintf("%s/v0/users/-/collections/%d", authAPIBase(), subjectID)
}

// UpdateCollectionTargetContext writes a collection type to an already
// resolved target URL. It performs no global config lookup, which keeps
// background sync workers safe from configuration changes and tests.
func UpdateCollectionTargetContext(ctx context.Context, target, token string, collectionType int) error {
	if collectionType < CollectionWish || collectionType > CollectionDropped {
		return fmt.Errorf("invalid Bangumi collection type %d", collectionType)
	}
	if strings.TrimSpace(token) == "" {
		return fmt.Errorf("Bangumi Access Token should not be empty")
	}
	if strings.TrimSpace(target) == "" {
		return fmt.Errorf("Bangumi collection target should not be empty")
	}
	return postJSONAuthContext(ctx, target, token, map[string]any{"type": collectionType})
}

// DeleteCollection removes a subject from the user's Bangumi collection.
func DeleteCollection(subjectID int, token string) error {
	if subjectID <= 0 {
		return fmt.Errorf("invalid Bangumi subject id %d", subjectID)
	}
	if strings.TrimSpace(token) == "" {
		return fmt.Errorf("Bangumi Access Token should not be empty")
	}
	target := fmt.Sprintf("%s/v0/users/-/collections/%d", authAPIBase(), subjectID)
	err := doJSON(http.MethodDelete, target, nil, token, nil)
	// A subject that is not in the collection is already in the desired state.
	if err != nil && strings.Contains(err.Error(), "HTTP 404") {
		return nil
	}
	return err
}

func (c *Collection) normalize() {
	if c.Subject.ID == 0 {
		c.Subject.ID = c.SubjectID
	}
	if c.SubjectID == 0 {
		c.SubjectID = c.Subject.ID
	}
	if c.Subject.URL == "" && c.Subject.ID > 0 {
		c.Subject.URL = fmt.Sprintf("https://bgm.tv/subject/%d", c.Subject.ID)
	}
}

// authAPIBase selects the endpoint used for authenticated requests. The
// official Kazumi client uses api.bgmapi.com when the Bangumi mirror is
// enabled, and api.bgm.tv for direct/ECH access.
func authAPIBase() string {
	if !isPublicAPIBase() {
		return strings.TrimRight(APIBase, "/")
	}
	mode, _ := kazumi.NormalizeBangumiAcceleration(config.Cfg.Kazumi.BangumiAcceleration)
	if mode == kazumi.BangumiAccelerationMirror {
		return "https://api.bgmapi.com"
	}
	return "https://api.bgm.tv"
}

// WeekdayMap returns subject id -> English weekday ("Mon" ... "Sun") from one
// calendar request. It is used to avoid downloading the calendar once per
// synchronized subject.
func WeekdayMap() map[int]string {
	out := map[int]string{}
	days, err := FetchCalendar()
	if err != nil {
		return out
	}
	for _, day := range days {
		weekday := normalizeWeekday(day.Weekday.En)
		if weekday == "" {
			continue
		}
		for _, item := range day.Items {
			out[item.ID] = weekday
		}
	}
	return out
}

// FetchRecommended returns popular anime (Kazumi recommendation page).
func FetchRecommended(limit, offset int, tag string) ([]Subject, error) {
	if limit <= 0 {
		limit = 24
	}
	if limit > 50 {
		limit = 50
	}
	if offset < 0 {
		offset = 0
	}
	var lastErr error
	for _, rawURL := range recommendAPIURLs(limit, offset, tag) {
		var raw json.RawMessage
		if err := getJSON(rawURL, &raw); err != nil {
			lastErr = err
			continue
		}
		subjects, err := parseRecommended(raw)
		if err != nil {
			lastErr = err
			continue
		}
		if len(subjects) > 0 || tag == "" {
			return subjects, nil
		}
	}
	if tag != "" {
		// The popular mirror may be unavailable while the regular Bangumi
		// search mirrors still work. Tag + rank search keeps category pages
		// usable (and paginated) in that case.
		minRank := 1
		subjects, err := SearchSubjectsFiltered(SubjectSearchOptions{
			Offset:  offset,
			Limit:   limit,
			Sort:    "rank",
			Tags:    []string{tag},
			RankMin: &minRank,
		})
		if err == nil && len(subjects) > 0 {
			return subjects, nil
		}
		if err != nil {
			lastErr = err
		}
	}
	if lastErr != nil {
		return nil, lastErr
	}
	return nil, fmt.Errorf("no recommendation endpoint available")
}

func parseRecommended(raw json.RawMessage) ([]Subject, error) {
	trimmed := strings.TrimSpace(string(raw))
	var items []json.RawMessage
	if strings.HasPrefix(trimmed, "[") {
		if err := json.Unmarshal(raw, &items); err != nil {
			return nil, err
		}
	} else {
		var envelope struct {
			Data []json.RawMessage `json:"data"`
		}
		if err := json.Unmarshal(raw, &envelope); err != nil {
			return nil, err
		}
		items = envelope.Data
	}
	out := make([]Subject, 0, len(items))
	for _, item := range items {
		var wrapper struct {
			Subject Subject `json:"subject"`
		}
		if err := json.Unmarshal(item, &wrapper); err == nil && wrapper.Subject.ID != 0 {
			normalizeSubject(&wrapper.Subject)
			out = append(out, wrapper.Subject)
			continue
		}
		var subject Subject
		if err := json.Unmarshal(item, &subject); err == nil && subject.ID != 0 {
			normalizeSubject(&subject)
			out = append(out, subject)
		}
	}
	return out, nil
}

// recommendAPIURLs returns every network route that can serve the requested
// recommendation page. The official next.bgm.tv trending endpoint has no tag
// filter, so categories such as 日常 / 原创 must use the Kazumi popular mirror
// (which supports limit/offset/tag pagination) even when 番剧条目加速 is set
// to direct or ECH. The remaining routes are fallbacks for 热门番组.
func recommendAPIURLs(limit, offset int, tag string) []string {
	if !isPublicAPIBase() {
		query := url.Values{}
		query.Set("limit", strconv.Itoa(limit))
		query.Set("offset", strconv.Itoa(offset))
		if tag != "" {
			query.Set("tag", tag)
		}
		return []string{strings.TrimRight(APIBase, "/") + "/recommend?" + query.Encode()}
	}

	mirrorQuery := url.Values{}
	mirrorQuery.Set("limit", strconv.Itoa(limit))
	mirrorQuery.Set("offset", strconv.Itoa(offset))
	if tag != "" {
		mirrorQuery.Set("tag", tag)
	}
	mirrorURL := "https://api.kazumi.fyi/kazumi/v1/popular/subjects?" + mirrorQuery.Encode()

	trendQuery := url.Values{}
	trendQuery.Set("type", "2")
	trendQuery.Set("limit", strconv.Itoa(limit))
	trendQuery.Set("offset", strconv.Itoa(offset))
	trendURLs := []string{
		"https://next.bgm.tv/p1/trending/subjects?" + trendQuery.Encode(),
		"https://next.bangumi.lat/p1/trending/subjects?" + trendQuery.Encode(),
	}

	if tag != "" {
		// Tag filtering is only available from the mirror popular endpoint.
		return []string{mirrorURL}
	}
	mode, _ := kazumi.NormalizeBangumiAcceleration(config.Cfg.Kazumi.BangumiAcceleration)
	urls := make([]string, 0, 3)
	if mode == kazumi.BangumiAccelerationMirror {
		urls = append(urls, mirrorURL)
	}
	urls = append(urls, trendURLs...)
	urls = append(urls, mirrorURL)
	seen := map[string]bool{}
	out := make([]string, 0, len(urls))
	for _, rawURL := range urls {
		if seen[rawURL] {
			continue
		}
		seen[rawURL] = true
		out = append(out, rawURL)
	}
	return out
}

func recommendAPIURL(limit, offset int, tag string) string {
	urls := recommendAPIURLs(limit, offset, tag)
	if len(urls) == 0 {
		return ""
	}
	return urls[0]
}

func normalizeSubject(subject *Subject) {
	if subject == nil {
		return
	}
	if subject.NameCN == "" && subject.NameCNCamel != "" {
		subject.NameCN = subject.NameCNCamel
	}
	if subject.URL == "" && subject.ID > 0 {
		subject.URL = fmt.Sprintf("https://bgm.tv/subject/%d", subject.ID)
	}
	if subject.Type == 0 {
		subject.Type = 2
	}
}

// FetchCharacters returns the characters of a subject.
func FetchCharacters(id int) ([]Character, error) {
	var out []Character
	if err := getJSON(v0SubjectURL(id, "/characters"), &out); err != nil {
		return nil, err
	}
	return out, nil
}

// FetchStaff returns the production staff of a subject.
func FetchStaff(id int) ([]Person, error) {
	var out []Person
	if err := getJSON(v0SubjectURL(id, "/persons"), &out); err != nil {
		return nil, err
	}
	return out, nil
}

// FetchRelations returns related subjects.
func FetchRelations(id int) ([]Relation, error) {
	var out []Relation
	if err := getJSON(v0SubjectURL(id, "/subjects"), &out); err != nil {
		return nil, err
	}
	return out, nil
}

// FetchComments returns the first page of subject comments. The official
// next API and configured mirrors are queried concurrently so one slow or
// incompatible endpoint cannot block the others.
func FetchComments(id, offset, limit int) (*CommentPage, error) {
	if offset < 0 {
		offset = 0
	}
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	candidates := []string{}
	add := func(rawURL string) {
		rawURL = strings.TrimSpace(rawURL)
		if rawURL == "" {
			return
		}
		candidates = append(candidates, rawURL)
	}
	if isPublicAPIBase() {
		active := strings.TrimRight(kazumi.ActiveBangumiMirror(), "/")
		if active != "" {
			add(fmt.Sprintf("%s/p1/subjects/%d/comments?limit=%d&offset=%d", active, id, limit, offset))
			add(fmt.Sprintf("%s/comments/%d?limit=%d&offset=%d", active, id, limit, offset))
		}
		add(fmt.Sprintf("https://next.bgm.tv/p1/subjects/%d/comments?limit=%d&offset=%d", id, limit, offset))
		add(fmt.Sprintf("https://api.bgm.tv/comments/%d?limit=%d&offset=%d", id, limit, offset))
		for _, mirror := range kazumi.BangumiMirrors() {
			mirror = strings.TrimRight(mirror, "/")
			add(fmt.Sprintf("%s/p1/subjects/%d/comments?limit=%d&offset=%d", mirror, id, limit, offset))
			add(fmt.Sprintf("%s/comments/%d?limit=%d&offset=%d", mirror, id, limit, offset))
		}
		for _, mirror := range kazumi.BangumiSearchMirrors() {
			mirror = strings.TrimRight(mirror, "/")
			add(fmt.Sprintf("%s/p1/subjects/%d/comments?limit=%d&offset=%d", mirror, id, limit, offset))
			add(fmt.Sprintf("%s/comments/%d?limit=%d&offset=%d", mirror, id, limit, offset))
		}
		add(fmt.Sprintf("%s/p1/subjects/%d/comments?limit=%d&offset=%d", strings.TrimRight(publicNextMirror, "/"), id, limit, offset))
	} else {
		add(commentsAPIURL(id, offset, limit))
		add(fmt.Sprintf("%s/p1/subjects/%d/comments?limit=%d&offset=%d", strings.TrimRight(APIBase, "/"), id, limit, offset))
		add(fmt.Sprintf("%s/comments/%d?limit=%d&offset=%d", strings.TrimRight(APIBase, "/"), id, limit, offset))
	}
	seen := map[string]bool{}
	urls := make([]string, 0, len(candidates))
	for _, rawURL := range candidates {
		if seen[rawURL] {
			continue
		}
		seen[rawURL] = true
		urls = append(urls, rawURL)
	}
	if len(urls) == 0 {
		return nil, fmt.Errorf("Bangumi comments endpoint is not configured")
	}
	type result struct {
		page *CommentPage
		err  error
	}
	results := make(chan result, len(urls))
	for _, rawURL := range urls {
		rawURL := rawURL
		go func() {
			timeout := 5 * time.Second
			if strings.Contains(rawURL, "next.bgm.tv") || strings.Contains(rawURL, "api.bgm.tv") {
				timeout = 6500 * time.Millisecond
			}
			var raw json.RawMessage
			// Official hosts (next.bgm.tv / api.bgm.tv) are often unreachable
			// with plain TLS in mainland networks but work through the ECH
			// transport used by episode comments. Using the direct client here
			// made the detail 吐槽 tab fail while the player's episode comments
			// still loaded.
			if err := getJSONTimeout(rawURL, &raw, timeout); err != nil {
				results <- result{err: err}
				return
			}
			page, err := decodeCommentPage(raw)
			if err != nil {
				results <- result{err: err}
				return
			}
			results <- result{page: page}
		}()
	}
	timer := time.NewTimer(10 * time.Second)
	defer timer.Stop()
	var lastErr error
	var emptyPage *CommentPage
	for range urls {
		select {
		case item := <-results:
			if item.err != nil {
				lastErr = item.err
				continue
			}
			if item.page == nil {
				continue
			}
			// Some mirrors answer unsupported comment endpoints with an
			// empty 200 response. Keep waiting for a candidate that actually
			// has comments and only fall back to the empty page at the end.
			if len(item.page.List) > 0 {
				return item.page, nil
			}
			if emptyPage == nil {
				emptyPage = item.page
			}
		case <-timer.C:
			if emptyPage != nil {
				return emptyPage, nil
			}
			if lastErr == nil {
				lastErr = fmt.Errorf("Bangumi comments request timed out")
			}
			return nil, lastErr
		}
	}
	if emptyPage != nil {
		return emptyPage, nil
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("Bangumi comments returned no data")
	}
	return nil, lastErr
}

// FetchEpisodes returns the episode list of a subject. The v0 endpoint is
// preferred; next/p1 and configured mirrors are tried in parallel because
// they are not available in every network.
func FetchEpisodes(subjectID int) ([]Episode, error) {
	if subjectID <= 0 {
		return nil, fmt.Errorf("invalid Bangumi subject id")
	}
	urls := episodeListURLs(subjectID)
	if len(urls) == 0 {
		return nil, fmt.Errorf("Bangumi episodes endpoint is not configured")
	}
	items, err := fetchFirstEpisodeList(urls, 8*time.Second)
	if err != nil {
		return nil, err
	}
	if len(items) == 0 {
		return nil, fmt.Errorf("Bangumi episodes endpoint returned no data")
	}
	return items, nil
}

func fetchFirstEpisodeList(urls []string, overall time.Duration) ([]Episode, error) {
	type result struct {
		items []Episode
		err   error
	}
	if len(urls) == 0 {
		return nil, fmt.Errorf("no endpoint configured")
	}
	results := make(chan result, len(urls))
	for _, rawURL := range urls {
		rawURL := rawURL
		go func() {
			var raw json.RawMessage
			if err := getJSONTimeout(rawURL, &raw, 6*time.Second); err != nil {
				results <- result{err: err}
				return
			}
			items, err := decodeEpisodeList(raw)
			if err != nil {
				results <- result{err: err}
				return
			}
			results <- result{items: items}
		}()
	}
	timer := time.NewTimer(overall)
	defer timer.Stop()
	var lastErr error
	for range urls {
		select {
		case item := <-results:
			if item.err != nil {
				lastErr = item.err
				continue
			}
			// Mirrors sometimes answer with an empty list even though another
			// mirror has the real episode data, so keep waiting for non-empty.
			if len(item.items) > 0 {
				return item.items, nil
			}
		case <-timer.C:
			if lastErr == nil {
				lastErr = fmt.Errorf("Bangumi episodes request timed out")
			}
			return nil, lastErr
		}
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("Bangumi episodes returned no data")
	}
	return nil, lastErr
}

func episodeListURLs(subjectID int) []string {
	candidates := []string{}
	add := func(rawURL string) {
		rawURL = strings.TrimSpace(rawURL)
		if rawURL != "" {
			candidates = append(candidates, rawURL)
		}
	}
	base := strings.TrimRight(APIBase, "/")
	if isPublicAPIBase() {
		for _, mirror := range append([]string{kazumi.ActiveBangumiMirror()}, kazumi.BangumiMirrors()...) {
			mirror = strings.TrimRight(strings.TrimSpace(mirror), "/")
			if mirror == "" {
				continue
			}
			add(fmt.Sprintf("%s/v0/episodes?subject_id=%d&type=0&limit=100&offset=0", mirror, subjectID))
			add(fmt.Sprintf("%s/p1/episodes?subject_id=%d&limit=100&offset=0", mirror, subjectID))
		}
		add(fmt.Sprintf("https://api.bgm.tv/v0/episodes?subject_id=%d&type=0&limit=100&offset=0", subjectID))
		add(fmt.Sprintf("https://next.bgm.tv/p1/episodes?subject_id=%d&limit=100&offset=0", subjectID))
		add(fmt.Sprintf("%s/v0/episodes?subject_id=%d&type=0&limit=100&offset=0", strings.TrimRight(publicNextMirror, "/"), subjectID))
	} else {
		add(fmt.Sprintf("%s/v0/episodes?subject_id=%d&type=0&limit=100&offset=0", base, subjectID))
		add(fmt.Sprintf("%s/p1/episodes?subject_id=%d&limit=100&offset=0", base, subjectID))
		add(fmt.Sprintf("%s/episodes?subject_id=%d&limit=100&offset=0", base, subjectID))
	}
	seen := map[string]bool{}
	out := make([]string, 0, len(candidates))
	for _, rawURL := range candidates {
		if seen[rawURL] {
			continue
		}
		seen[rawURL] = true
		out = append(out, rawURL)
	}
	return out
}

// FetchEpisodeComments returns one episode's metadata and comments.
func FetchEpisodeComments(subjectID, episode int) (*Episode, []Comment, error) {
	if episode <= 0 {
		return nil, nil, fmt.Errorf("invalid episode number")
	}
	episodes, err := FetchEpisodes(subjectID)
	if err != nil {
		return nil, nil, err
	}
	var picked *Episode
	for i := range episodes {
		if int(episodes[i].Number()) == episode {
			picked = &episodes[i]
			break
		}
	}
	if picked == nil && episode <= len(episodes) {
		picked = &episodes[episode-1]
	}
	if picked == nil || picked.ID <= 0 {
		return nil, []Comment{}, nil
	}
	urls := episodeCommentURLs(picked.ID)
	items, err := fetchFirstEpisodeComments(urls, 8*time.Second)
	if err != nil {
		return picked, nil, err
	}
	return picked, items, nil
}

func fetchFirstEpisodeComments(urls []string, overall time.Duration) ([]Comment, error) {
	type result struct {
		items []Comment
		err   error
	}
	if len(urls) == 0 {
		return nil, fmt.Errorf("no endpoint configured")
	}
	results := make(chan result, len(urls))
	for _, rawURL := range urls {
		rawURL := rawURL
		go func() {
			var raw json.RawMessage
			if err := getJSONTimeout(rawURL, &raw, 6*time.Second); err != nil {
				results <- result{err: err}
				return
			}
			items, err := decodeEpisodeComments(raw)
			if err != nil {
				results <- result{err: err}
				return
			}
			results <- result{items: items}
		}()
	}
	timer := time.NewTimer(overall)
	defer timer.Stop()
	var lastErr error
	var emptyList []Comment
	for range urls {
		select {
		case item := <-results:
			if item.err != nil {
				lastErr = item.err
				continue
			}
			if len(item.items) > 0 {
				return item.items, nil
			}
			if emptyList == nil {
				emptyList = []Comment{}
			}
		case <-timer.C:
			if emptyList != nil {
				return emptyList, nil
			}
			if lastErr == nil {
				lastErr = fmt.Errorf("Bangumi episode comments request timed out")
			}
			return nil, lastErr
		}
	}
	if emptyList != nil {
		return emptyList, nil
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("Bangumi episode comments returned no data")
	}
	return nil, lastErr
}

func episodeCommentURLs(episodeID int) []string {
	candidates := []string{}
	add := func(rawURL string) {
		rawURL = strings.TrimSpace(rawURL)
		if rawURL != "" {
			candidates = append(candidates, rawURL)
		}
	}
	base := strings.TrimRight(APIBase, "/")
	if isPublicAPIBase() {
		for _, mirror := range append([]string{kazumi.ActiveBangumiMirror()}, kazumi.BangumiMirrors()...) {
			mirror = strings.TrimRight(strings.TrimSpace(mirror), "/")
			if mirror == "" {
				continue
			}
			add(fmt.Sprintf("%s/p1/episodes/%d/comments", mirror, episodeID))
			add(fmt.Sprintf("%s/v0/episodes/%d/comments", mirror, episodeID))
		}
		add(fmt.Sprintf("https://next.bgm.tv/p1/episodes/%d/comments", episodeID))
		add(fmt.Sprintf("https://api.bgm.tv/p1/episodes/%d/comments", episodeID))
		add(fmt.Sprintf("https://api.bgm.tv/v0/episodes/%d/comments", episodeID))
		add(fmt.Sprintf("%s/p1/episodes/%d/comments", strings.TrimRight(publicNextMirror, "/"), episodeID))
	} else {
		add(fmt.Sprintf("%s/p1/episodes/%d/comments", base, episodeID))
		add(fmt.Sprintf("%s/v0/episodes/%d/comments", base, episodeID))
		add(fmt.Sprintf("%s/episodes/%d/comments", base, episodeID))
	}
	seen := map[string]bool{}
	out := make([]string, 0, len(candidates))
	for _, rawURL := range candidates {
		if seen[rawURL] {
			continue
		}
		seen[rawURL] = true
		out = append(out, rawURL)
	}
	return out
}

func decodeEpisodeList(raw json.RawMessage) ([]Episode, error) {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || string(raw) == "null" {
		return nil, fmt.Errorf("episodes endpoint returned no data")
	}
	var list []Episode
	if err := json.Unmarshal(raw, &list); err == nil {
		return list, nil
	}
	var payload struct {
		Data     []Episode `json:"data"`
		Episodes []Episode `json:"episodes"`
		List     []Episode `json:"list"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, fmt.Errorf("decode episodes response: %w", err)
	}
	if payload.Data != nil {
		return payload.Data, nil
	}
	if payload.Episodes != nil {
		return payload.Episodes, nil
	}
	return payload.List, nil
}

func decodeEpisodeComments(raw json.RawMessage) ([]Comment, error) {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || string(raw) == "null" {
		return nil, fmt.Errorf("episode comments endpoint returned no data")
	}
	var list []Comment
	if err := json.Unmarshal(raw, &list); err == nil {
		normalizeComments(list)
		return list, nil
	}
	var payload struct {
		Data     []Comment `json:"data"`
		List     []Comment `json:"list"`
		Comments []Comment `json:"comments"`
		Result   struct {
			Data     []Comment `json:"data"`
			List     []Comment `json:"list"`
			Comments []Comment `json:"comments"`
		} `json:"result"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, fmt.Errorf("decode episode comments response: %w", err)
	}
	list = firstCommentList(payload.Data, payload.List, payload.Comments, payload.Result.Data, payload.Result.List, payload.Result.Comments)
	if list == nil {
		return nil, fmt.Errorf("episode comments endpoint returned no data")
	}
	normalizeComments(list)
	return list, nil
}

// decodeCommentPage accepts the shapes returned by the official next API and
// the various mirrors. Some endpoints wrap the list in an envelope, while
// older APIs return a bare array.
func decodeCommentPage(raw json.RawMessage) (*CommentPage, error) {
	raw = bytes.TrimSpace(raw)
	if len(raw) == 0 || string(raw) == "null" {
		return nil, fmt.Errorf("comments endpoint returned no comment data")
	}
	var list []Comment
	if err := json.Unmarshal(raw, &list); err == nil {
		normalizeComments(list)
		return &CommentPage{List: list, Total: len(list)}, nil
	}
	var payload struct {
		List     []Comment `json:"list"`
		Data     []Comment `json:"data"`
		Comments []Comment `json:"comments"`
		Result   *struct {
			List     []Comment `json:"list"`
			Data     []Comment `json:"data"`
			Comments []Comment `json:"comments"`
			Total    *int      `json:"total"`
		} `json:"result"`
		Total *int   `json:"total"`
		Code  int    `json:"code"`
		Error string `json:"error"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return nil, err
	}
	if payload.Code >= 400 || payload.Error != "" {
		msg := strings.TrimSpace(payload.Error)
		if msg == "" {
			msg = "request rejected"
		}
		return nil, fmt.Errorf("comments endpoint rejected the request: %s", msg)
	}
	list = firstCommentList(payload.List, payload.Data, payload.Comments)
	total := payload.Total
	if payload.Result != nil {
		if len(list) == 0 {
			list = firstCommentList(payload.Result.List, payload.Result.Data, payload.Result.Comments)
		}
		if total == nil {
			total = payload.Result.Total
		}
	}
	// At least one recognized field must be present; otherwise this is an
	// unrelated JSON document (for example an HTML error rendered by a mirror).
	if payload.List == nil && payload.Data == nil && payload.Comments == nil && payload.Total == nil && payload.Result == nil {
		return nil, fmt.Errorf("comments endpoint returned no comment data")
	}
	normalizeComments(list)
	out := &CommentPage{List: list}
	if total != nil {
		out.Total = *total
	}
	return out, nil
}

func firstCommentList(lists ...[]Comment) []Comment {
	for _, list := range lists {
		if len(list) > 0 {
			return list
		}
	}
	for _, list := range lists {
		if list != nil {
			return list
		}
	}
	return nil
}

func normalizeComments(list []Comment) {
	for i := range list {
		if list[i].Comment == "" {
			list[i].Comment = list[i].Content
		}
		if list[i].UpdatedAt == 0 {
			if list[i].Updated != 0 {
				list[i].UpdatedAt = list[i].Updated
			} else {
				list[i].UpdatedAt = list[i].CreatedAt
			}
		}
	}
}

// GetCollection returns the current user's collection type for one subject.
func GetCollection(username string, subjectID int, token string) (int, error) {
	username = strings.TrimSpace(username)
	if username == "" {
		return 0, fmt.Errorf("Bangumi username is not configured")
	}
	if subjectID <= 0 {
		return 0, fmt.Errorf("invalid Bangumi subject id %d", subjectID)
	}
	target := fmt.Sprintf("%s/v0/users/%s/collections/%d", authAPIBase(), url.PathEscape(username), subjectID)
	var payload struct {
		Type int `json:"type"`
	}
	if err := getJSONAuth(target, token, &payload); err != nil {
		return 0, err
	}
	return payload.Type, nil
}

func commentsAPIURL(id, offset, limit int) string {
	if !isPublicAPIBase() {
		return fmt.Sprintf("%s/comments/%d?limit=%d&offset=%d", strings.TrimRight(APIBase, "/"), id, limit, offset)
	}
	return fmt.Sprintf("https://next.bgm.tv/p1/subjects/%d/comments?limit=%d&offset=%d", id, limit, offset)
}

func getJSONDirect(rawURL string, out any) error {
	return getJSONDirectTimeout(rawURL, out, 4500*time.Millisecond)
}

// getJSONTimeout fetches a Bangumi URL with the configured acceleration mode.
// ECH is best-effort and falls back to normal TLS.
func getJSONTimeout(rawURL string, out any, timeout time.Duration) error {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	// Official hosts use Kazumi's ECH transport; mirrors and custom endpoints
	// are already explicit candidates, so they are requested as-is.
	useECH := kazumi.ShouldUseECH(rawURL)
	headers := map[string]string{
		"User-Agent": userAgent,
		"Accept":     "application/json",
	}
	resp, err := kazumi.Get(ctx, rawURL, headers, useECH)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return fmt.Errorf("bgm.tv API HTTP %d", resp.StatusCode)
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

func getJSONDirectTimeout(rawURL string, out any, timeout time.Duration) error {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")
	resp, err := httpx.Client().Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return fmt.Errorf("bgm.tv API HTTP %d", resp.StatusCode)
	}
	return json.NewDecoder(resp.Body).Decode(out)
}

func v0SubjectURL(id int, suffix string) string {
	base := strings.TrimRight(APIBase, "/")
	if isPublicAPIBase() {
		base = "https://api.bgm.tv"
	}
	return fmt.Sprintf("%s/v0/subjects/%d%s", base, id, suffix)
}

// ParseSubjectInfo converts the p1 infobox wikitext into display fields.
func ParseSubjectInfo(info string) []InfoField {
	var out []InfoField
	var blockKey string
	var blockValues []string
	flush := func() {
		if blockKey != "" && len(blockValues) > 0 {
			out = append(out, InfoField{Key: blockKey, Value: strings.Join(blockValues, " / ")})
		}
		blockKey = ""
		blockValues = nil
	}
	for _, line := range strings.Split(info, "\n") {
		trimmed := strings.TrimSpace(line)
		if trimmed == "" {
			continue
		}
		if blockKey != "" {
			if strings.HasPrefix(trimmed, "}") {
				flush()
				continue
			}
			if values := bracketValues(trimmed); len(values) > 0 {
				blockValues = append(blockValues, values...)
			}
			continue
		}
		if !strings.HasPrefix(trimmed, "|") {
			continue
		}
		body := strings.TrimSpace(strings.TrimPrefix(trimmed, "|"))
		index := strings.Index(body, "=")
		if index <= 0 {
			continue
		}
		key := strings.TrimSpace(body[:index])
		value := strings.TrimSpace(body[index+1:])
		if key == "" || key == "中文名" {
			continue
		}
		if strings.HasPrefix(value, "{") {
			inner := strings.TrimPrefix(value, "{")
			if end := strings.LastIndex(inner, "}"); end >= 0 {
				out = append(out, InfoField{Key: key, Value: strings.Join(bracketValues(inner[:end]), " / ")})
			} else {
				blockKey = key
				blockValues = bracketValues(inner)
			}
			continue
		}
		// An empty field (e.g. "|播放结束=") is common in Bangumi infoboxes.
		// It must not start a multi-line block, otherwise every following field
		// would be swallowed.
		if value == "" {
			continue
		}
		out = append(out, InfoField{Key: key, Value: strings.Join(bracketValues(value), " / ")})
	}
	flush()
	return out
}

// WeekdayForSubject returns the English weekday ("Mon" ... "Sun") for a
// subject if it appears in the bgm.tv calendar.
func WeekdayForSubject(subjectID int) string {
	days, err := FetchCalendar()
	if err != nil {
		return ""
	}
	for _, day := range days {
		for _, item := range day.Items {
			if item.ID == subjectID {
				if wd := normalizeWeekday(day.Weekday.En); wd != "" {
					return wd
				}
			}
		}
	}
	return ""
}

// WeekdayForDate derives the broadcast weekday from a subject air date. Weekly
// anime keeps the same weekday after the first episode, so this is a reliable
// fallback when the subject is missing from the current calendar (for example
// an older season that is still being followed).
func WeekdayForDate(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	for _, layout := range []string{"2006-01-02", "2006-1-2", "2006/01/02", "2006/1/2"} {
		if date, err := time.Parse(layout, value); err == nil {
			return normalizeWeekday(date.Weekday().String())
		}
	}
	return ""
}

// subjectDatePattern accepts both the API's ISO date and the infobox's Chinese
// date forms ("2011-09-23", "2011/9/23", "2011年9月23日").
var subjectDatePattern = regexp.MustCompile(`(\d{4})\s*[-/年]\s*(\d{1,2})(?:\s*[-/月]\s*(\d{1,2}))?`)

// ParseSubjectDate extracts the first date from an infobox value.
func ParseSubjectDate(value string) (time.Time, bool) {
	match := subjectDatePattern.FindStringSubmatch(strings.TrimSpace(value))
	if match == nil {
		return time.Time{}, false
	}
	year, _ := strconv.Atoi(match[1])
	month, _ := strconv.Atoi(match[2])
	day := 1
	if match[3] != "" {
		day, _ = strconv.Atoi(match[3])
	}
	if year <= 0 || month < 1 || month > 12 || day < 1 || day > 31 {
		return time.Time{}, false
	}
	return time.Date(year, time.Month(month), day, 0, 0, 0, 0, time.Local), true
}

// InfoEpisodeTotal reads the planned episode count from an infobox.
func InfoEpisodeTotal(info string) int {
	for _, field := range ParseSubjectInfo(info) {
		if !isEpisodeCountKey(field.Key) {
			continue
		}
		if value := leadingDigits(field.Value); value > 0 {
			return value
		}
	}
	return 0
}

// InfoEndDate reads the broadcast end date from an infobox. A missing field is
// normal for still-airing shows; an empty result means the end is unknown.
func InfoEndDate(info string) string {
	for _, field := range ParseSubjectInfo(info) {
		key := strings.TrimSpace(field.Key)
		if !strings.Contains(key, "结束") && !strings.Contains(key, "結束") {
			continue
		}
		if date, ok := ParseSubjectDate(field.Value); ok {
			return date.Format("2006-01-02")
		}
	}
	return ""
}

// SubjectEpisodeTotal returns the number of planned episodes for a subject.
func SubjectEpisodeTotal(subject *Subject) int {
	if subject == nil {
		return 0
	}
	if subject.Eps > 0 {
		return subject.Eps
	}
	return InfoEpisodeTotal(subject.Info)
}

// SubjectEndDate returns the normalized broadcast end date, if known.
func SubjectEndDate(subject *Subject) string {
	if subject == nil {
		return ""
	}
	return InfoEndDate(subject.Info)
}

// EstimateAiredEpisodes estimates how many weekly episodes have aired from the
// first episode date. The result is capped by total when it is known.
func EstimateAiredEpisodes(dateStr string, total int, now time.Time) int {
	start, ok := ParseSubjectDate(dateStr)
	if !ok {
		return 0
	}
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	if start.After(today) {
		return 0
	}
	weeks := int(today.Sub(start).Hours()/(7*24)) + 1
	if weeks < 0 {
		weeks = 0
	}
	if total > 0 && weeks > total {
		weeks = total
	}
	return weeks
}

// SubjectAiredEpisodes returns how many episodes have aired according to the
// known end date or, failing that, the weekly broadcast date.
func SubjectAiredEpisodes(subject *Subject, now time.Time) int {
	if subject == nil {
		return 0
	}
	total := SubjectEpisodeTotal(subject)
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	if end, ok := ParseSubjectDate(SubjectEndDate(subject)); ok && !end.After(today) {
		if total > 0 {
			return total
		}
	}
	return EstimateAiredEpisodes(subject.Date, total, now)
}

// SubjectCompleted reports whether every planned episode has aired. An
// explicit broadcast end date wins; otherwise the weekly schedule estimate is
// capped by the planned episode count.
func SubjectCompleted(subject *Subject, now time.Time) bool {
	if subject == nil {
		return false
	}
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	if end, ok := ParseSubjectDate(SubjectEndDate(subject)); ok {
		return !end.After(today)
	}
	total := SubjectEpisodeTotal(subject)
	if total <= 0 {
		return false
	}
	return SubjectAiredEpisodes(subject, now) >= total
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

func leadingDigits(value string) int {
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

// PreferredName returns the Chinese title when available for zh locales and
// the original title otherwise.
func (s *Subject) PreferredName(lang string) string {
	if strings.HasPrefix(strings.ToLower(lang), "zh") && strings.TrimSpace(s.NameCN) != "" {
		return strings.TrimSpace(s.NameCN)
	}
	if strings.TrimSpace(s.Name) != "" {
		return strings.TrimSpace(s.Name)
	}
	return strings.TrimSpace(s.NameCN)
}

// CoverURL returns the best available cover image URL.
func (s *Subject) CoverURL() string {
	for _, candidate := range []string{s.Images.Large, s.Images.Common, s.Images.Medium, s.Images.Small, s.Images.Grid} {
		if candidate != "" {
			return candidate
		}
	}
	return ""
}

// SearchNames returns the title, Chinese title, and known aliases used to
// match torrents from the configured data source.
func (s *Subject) SearchNames() []string {
	seen := map[string]bool{}
	var out []string
	add := func(value string) {
		value = strings.TrimSpace(value)
		if value == "" || seen[value] {
			return
		}
		seen[value] = true
		out = append(out, value)
	}
	add(s.Name)
	add(s.NameCN)
	for _, box := range s.Infobox {
		if !isAliasKey(box.Key) {
			continue
		}
		for _, value := range infoboxValues(box.Value) {
			add(value)
		}
	}
	if strings.TrimSpace(s.Info) != "" {
		for _, value := range infoAliases(s.Info) {
			add(value)
		}
	}
	return out
}

// infoAliases extracts the title/alias fields from the next/p1 API's raw
// infobox wikitext. For example:
//
//	|别名={
//	[Cowboy Bebop]
//	[宇宙牛仔]
//	}
func infoAliases(info string) []string {
	var out []string
	inBlock := false
	for _, line := range strings.Split(info, "\n") {
		trimmed := strings.TrimSpace(line)
		if inBlock {
			if strings.HasPrefix(trimmed, "}") {
				inBlock = false
				continue
			}
			if trimmed != "" {
				out = append(out, bracketValues(trimmed)...)
			}
			continue
		}
		if !strings.HasPrefix(trimmed, "|") {
			continue
		}
		body := strings.TrimSpace(strings.TrimPrefix(trimmed, "|"))
		index := strings.Index(body, "=")
		if index <= 0 {
			continue
		}
		key := strings.TrimSpace(body[:index])
		value := strings.TrimSpace(body[index+1:])
		if !isAliasKey(key) {
			continue
		}
		if strings.HasPrefix(value, "{") {
			inner := strings.TrimPrefix(value, "{")
			if end := strings.LastIndex(inner, "}"); end >= 0 {
				out = append(out, bracketValues(inner[:end])...)
				continue
			}
			inBlock = true
			for _, item := range bracketValues(inner) {
				out = append(out, item)
			}
			continue
		}
		if value == "" {
			inBlock = true
			continue
		}
		out = append(out, bracketValues(value)...)
	}
	return out
}

func bracketValues(value string) []string {
	value = strings.TrimSpace(value)
	if value == "" || value == "{" || value == "}" {
		return nil
	}
	matches := wikiBracketPattern.FindAllStringSubmatch(value, -1)
	if len(matches) > 0 {
		out := make([]string, 0, len(matches))
		for _, match := range matches {
			if len(match) > 1 {
				out = append(out, strings.TrimSpace(match[1]))
			}
		}
		return out
	}
	value = strings.Trim(value, "{}[] ")
	if value == "" {
		return nil
	}
	return []string{value}
}

func isAliasKey(key string) bool {
	key = strings.ToLower(strings.TrimSpace(key))
	for _, marker := range []string{"别名", "别称", "英文名", "日文名", "罗马字", "中文名"} {
		if strings.Contains(key, marker) {
			return true
		}
	}
	return false
}

func infoboxValues(raw json.RawMessage) []string {
	if len(raw) == 0 || string(raw) == "null" {
		return nil
	}
	var text string
	if err := json.Unmarshal(raw, &text); err == nil {
		return splitAlias(text)
	}
	var items []any
	if err := json.Unmarshal(raw, &items); err == nil {
		var out []string
		for _, item := range items {
			switch value := item.(type) {
			case string:
				out = append(out, splitAlias(value)...)
			case map[string]any:
				for _, key := range []string{"v", "value", "name"} {
					if text, ok := value[key].(string); ok && text != "" {
						out = append(out, splitAlias(text)...)
						break
					}
				}
			}
		}
		return out
	}
	var object map[string]any
	if err := json.Unmarshal(raw, &object); err == nil {
		for _, key := range []string{"v", "value", "name"} {
			if text, ok := object[key].(string); ok && text != "" {
				return splitAlias(text)
			}
		}
	}
	return nil
}

func splitAlias(value string) []string {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}
	var out []string
	for _, line := range strings.Split(value, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			out = append(out, line)
		}
	}
	return out
}

func normalizeWeekday(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "mon", "monday", "星期一":
		return "Mon"
	case "tue", "tuesday", "星期二":
		return "Tue"
	case "wed", "wednesday", "星期三":
		return "Wed"
	case "thu", "thursday", "星期四":
		return "Thu"
	case "fri", "friday", "星期五":
		return "Fri"
	case "sat", "saturday", "星期六":
		return "Sat"
	case "sun", "sunday", "星期日", "星期天":
		return "Sun"
	default:
		return ""
	}
}

func getJSON(url string, out any) error {
	return doJSON(http.MethodGet, url, nil, "", out)
}

func getJSONAuth(url, token string, out any) error {
	return doJSON(http.MethodGet, url, nil, token, out)
}

func postJSON(url string, payload any, out any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return doJSON(http.MethodPost, url, data, "", out)
}

func postJSONAuth(url, token string, payload any) error {
	return postJSONAuthContext(context.Background(), url, token, payload)
}

func postJSONAuthContext(parent context.Context, url, token string, payload any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return doJSONContext(parent, http.MethodPost, url, data, token, nil)
}

func doJSON(method, url string, body []byte, token string, out any) error {
	return doJSONContext(context.Background(), method, url, body, token, out)
}

func doJSONContext(parent context.Context, method, url string, body []byte, token string, out any) error {
	ctx, cancel := context.WithTimeout(parent, 12*time.Second)
	defer cancel()
	mode, _ := kazumi.NormalizeBangumiAcceleration(config.Cfg.Kazumi.BangumiAcceleration)
	target := kazumi.ApplyBangumiURL(url, mode)
	headers := map[string]string{
		"User-Agent": userAgent,
		"Accept":     "application/json",
	}
	if token != "" {
		headers["Authorization"] = "Bearer " + token
	}
	if body != nil {
		headers["Content-Type"] = "application/json"
	}

	var resp *http.Response
	var err error
	if method == http.MethodGet {
		resp, err = kazumi.Get(ctx, target, headers, mode == kazumi.BangumiAccelerationECH)
	} else {
		var req *http.Request
		req, err = http.NewRequestWithContext(ctx, method, target, bytes.NewReader(body))
		if err != nil {
			return err
		}
		for key, value := range headers {
			req.Header.Set(key, value)
		}
		resp, err = httpx.Client().Do(req)
	}
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("bgm.tv API HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	if out == nil {
		return nil
	}
	if err := json.NewDecoder(resp.Body).Decode(out); err != nil {
		return fmt.Errorf("decode bgm.tv response: %w", err)
	}
	return nil
}

// SearchAPIBase can be overridden by tests.
var SearchAPIBase = "https://api.bgm.tv"

// SearchSubjects searches Bangumi subjects through all available public
// endpoints concurrently. Custom mirrors are included, which allows users to
// point at a mirror that supports search without Kazumi's app signature.
func SearchSubjects(keyword string, limit int) ([]Subject, error) {
	keyword = strings.TrimSpace(keyword)
	if keyword == "" {
		return []Subject{}, nil
	}
	if limit <= 0 || limit > 50 {
		limit = 24
	}
	public := isPublicAPIBase()
	base := strings.TrimRight(SearchAPIBase, "/")
	if !public {
		base = strings.TrimRight(APIBase, "/")
	}
	type searchFunc func() ([]Subject, error)
	var jobs []searchFunc
	seenJob := map[string]bool{}
	addJob := func(key string, fn searchFunc) {
		if seenJob[key] {
			return
		}
		seenJob[key] = true
		jobs = append(jobs, fn)
	}
	if public {
		for _, mirror := range kazumi.BangumiSearchMirrors() {
			mirror := strings.TrimRight(mirror, "/")
			if mirror == "" {
				continue
			}
			addJob("v0:"+mirror, func() ([]Subject, error) { return searchSubjectsV0(mirror, keyword, limit) })
			addJob("legacy:"+mirror, func() ([]Subject, error) { return searchSubjectsLegacy(mirror, keyword, limit) })
		}
	} else {
		addJob("v0:"+base, func() ([]Subject, error) { return searchSubjectsV0(base, keyword, limit) })
		addJob("legacy:"+base, func() ([]Subject, error) { return searchSubjectsLegacy(base, keyword, limit) })
	}
	if len(jobs) == 0 {
		return nil, fmt.Errorf("Bangumi search endpoint is not configured")
	}
	type result struct {
		subjects []Subject
		err      error
	}
	results := make(chan result, len(jobs))
	for _, job := range jobs {
		job := job
		go func() {
			subjects, err := job()
			results <- result{subjects: subjects, err: err}
		}()
	}
	timer := time.NewTimer(6 * time.Second)
	defer timer.Stop()
	var lastErr error
	var fallback []Subject
	// Once any mirror returns usable results, don't keep the user waiting for
	// slow mirrors just to find a cover. A short grace period lets a fast
	// cover-bearing response win without turning every coverless result into
	// a multi-second wait.
	var coverGrace *time.Timer
	var coverGraceC <-chan time.Time
	defer func() {
		if coverGrace != nil {
			coverGrace.Stop()
		}
	}()
	for range jobs {
		select {
		case item := <-results:
			if item.err == nil && len(item.subjects) > 0 {
				// A fast mirror may return names without covers. Wait only a
				// moment for a source that includes images so search result
				// cards render correctly.
				if subjectsHaveCovers(item.subjects) {
					return item.subjects, nil
				}
				if fallback == nil {
					fallback = item.subjects
					coverGrace = time.NewTimer(400 * time.Millisecond)
					coverGraceC = coverGrace.C
				}
				continue
			}
			if item.err != nil {
				lastErr = item.err
			}
		case <-coverGraceC:
			return fallback, nil
		case <-timer.C:
			if fallback != nil {
				return fallback, nil
			}
			if lastErr == nil {
				lastErr = fmt.Errorf("Bangumi search timed out")
			}
			return nil, lastErr
		}
	}
	if fallback != nil {
		return fallback, nil
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("Bangumi search returned no results")
	}
	return nil, lastErr
}

func subjectsHaveCovers(subjects []Subject) bool {
	for i := range subjects {
		if subjects[i].CoverURL() != "" {
			return true
		}
	}
	return false
}

func searchSubjectsLegacy(base, keyword string, limit int) ([]Subject, error) {
	target := fmt.Sprintf("%s/search/subject/%s?type=2&responseGroup=large&max_results=%d", strings.TrimRight(base, "/"), url.PathEscape(keyword), limit)
	var payload struct {
		List []struct {
			ID      int    `json:"id"`
			URL     string `json:"url"`
			Type    int    `json:"type"`
			Name    string `json:"name"`
			NameCN  string `json:"name_cn"`
			AirDate string `json:"air_date"`
			Images  Images `json:"images"`
			Summary string `json:"summary"`
			Rating  Rating `json:"rating"`
		} `json:"list"`
	}
	if err := getJSONDirect(target, &payload); err != nil {
		return nil, err
	}
	out := make([]Subject, 0, len(payload.List))
	for _, item := range payload.List {
		out = append(out, Subject{
			ID: item.ID, URL: item.URL, Type: item.Type, Name: item.Name,
			NameCN: item.NameCN, Date: item.AirDate, Images: item.Images,
			Summary: item.Summary, Rating: item.Rating,
		})
	}
	return out, nil
}

func searchSubjectsV0(base, keyword string, limit int) ([]Subject, error) {
	target := fmt.Sprintf("%s/v0/search/subjects?limit=%d&offset=0", strings.TrimRight(base, "/"), limit)
	body := map[string]any{
		"keyword": keyword,
		"sort":    "match",
		"filter":  map[string]any{"type": []int{2}},
	}
	var payload struct {
		Data []Subject `json:"data"`
	}
	if err := postJSONDirect(target, body, &payload); err != nil {
		return nil, err
	}
	for i := range payload.Data {
		normalizeSubject(&payload.Data[i])
	}
	return payload.Data, nil
}

// SubjectSearchOptions describes an advanced Bangumi subject search. The
// field names mirror KazumiWeb's /api/bangumi/search query parameters.
type SubjectSearchOptions struct {
	Keyword      string
	Offset       int
	Limit        int
	Sort         string
	Tags         []string
	AirDateStart string
	AirDateEnd   string
	RankMin      *int
	RankMax      *int
	ScoreMin     *float64
	ScoreMax     *float64
	Weekdays     []int
}

func normalizeSearchSort(sort string) string {
	switch sort {
	case "heat", "rank", "score", "match":
		return sort
	default:
		return "heat"
	}
}

// buildSubjectSearchBody converts the options into the shape accepted by
// /v0/search/subjects. Empty keyword is allowed as long as a filter is set.
func buildSubjectSearchBody(opts SubjectSearchOptions) map[string]any {
	tags := make([]string, 0, len(opts.Tags))
	seen := map[string]bool{}
	for _, tag := range opts.Tags {
		tag = strings.TrimSpace(tag)
		if tag == "" || seen[tag] {
			continue
		}
		seen[tag] = true
		tags = append(tags, tag)
	}
	sortMode := normalizeSearchSort(opts.Sort)
	filter := map[string]any{
		"type": []int{2},
		"tag":  tags,
		"nsfw": false,
	}
	switch {
	case opts.RankMin != nil || opts.RankMax != nil:
		values := []string{}
		if opts.RankMin != nil {
			values = append(values, fmt.Sprintf(">=%d", *opts.RankMin))
		}
		if opts.RankMax != nil {
			values = append(values, fmt.Sprintf("<=%d", *opts.RankMax))
		}
		filter["rank"] = values
	case sortMode == "rank":
		filter["rank"] = []string{">0", "<=99999"}
	default:
		filter["rank"] = []string{">=0", "<=99999"}
	}
	if opts.AirDateStart != "" && opts.AirDateEnd != "" {
		filter["air_date"] = []string{">=" + opts.AirDateStart, "<" + opts.AirDateEnd}
	}
	if opts.ScoreMin != nil || opts.ScoreMax != nil {
		values := []string{}
		if opts.ScoreMin != nil {
			values = append(values, ">="+strconv.FormatFloat(*opts.ScoreMin, 'f', 1, 64))
		}
		if opts.ScoreMax != nil {
			values = append(values, "<="+strconv.FormatFloat(*opts.ScoreMax, 'f', 1, 64))
		}
		filter["rating"] = values
	}
	if len(opts.Weekdays) > 0 {
		days := make([]int, 0, len(opts.Weekdays))
		daySeen := map[int]bool{}
		for _, day := range opts.Weekdays {
			if day < 1 || day > 7 || daySeen[day] {
				continue
			}
			daySeen[day] = true
			days = append(days, day)
		}
		sort.Ints(days)
		if len(days) > 0 {
			filter["air_weekday"] = days
		}
	}
	return map[string]any{
		"keyword": strings.TrimSpace(opts.Keyword),
		"sort":    sortMode,
		"filter":  filter,
	}
}

func searchSubjectsFilteredAt(base string, opts SubjectSearchOptions) ([]Subject, error) {
	limit := opts.Limit
	if limit <= 0 || limit > 50 {
		limit = 20
	}
	offset := opts.Offset
	if offset < 0 {
		offset = 0
	}
	target := fmt.Sprintf("%s/v0/search/subjects?limit=%d&offset=%d", strings.TrimRight(base, "/"), limit, offset)
	var payload struct {
		Data []Subject `json:"data"`
	}
	if err := postJSONDirect(target, buildSubjectSearchBody(opts), &payload); err != nil {
		return nil, err
	}
	for i := range payload.Data {
		normalizeSubject(&payload.Data[i])
	}
	return payload.Data, nil
}

// SearchSubjectsFiltered queries Bangumi's v0 subject search with the same
// filters as KazumiWeb (tags, air date, rank, score and weekday). Mirrors are
// raced when the public API is in use so one unavailable endpoint does not
// block the search page.
func SearchSubjectsFiltered(opts SubjectSearchOptions) ([]Subject, error) {
	keyword := strings.TrimSpace(opts.Keyword)
	hasFilter := len(opts.Tags) > 0 || opts.AirDateStart != "" || opts.AirDateEnd != "" ||
		opts.RankMin != nil || opts.RankMax != nil || opts.ScoreMin != nil || opts.ScoreMax != nil ||
		len(opts.Weekdays) > 0
	if keyword == "" && !hasFilter {
		return []Subject{}, nil
	}
	opts.Keyword = keyword
	bases := []string{}
	if isPublicAPIBase() {
		for _, mirror := range kazumi.BangumiSearchMirrors() {
			mirror = strings.TrimRight(mirror, "/")
			if mirror != "" {
				bases = append(bases, mirror)
			}
		}
	} else {
		if base := strings.TrimRight(APIBase, "/"); base != "" {
			bases = append(bases, base)
		}
	}
	if len(bases) == 0 {
		return nil, fmt.Errorf("Bangumi search endpoint is not configured")
	}

	type result struct {
		subjects []Subject
		err      error
	}
	results := make(chan result, len(bases))
	for _, base := range bases {
		base := base
		go func() {
			subjects, err := searchSubjectsFilteredAt(base, opts)
			results <- result{subjects: subjects, err: err}
		}()
	}
	timer := time.NewTimer(8 * time.Second)
	defer timer.Stop()
	var emptyGrace *time.Timer
	var emptyGraceC <-chan time.Time
	defer func() {
		if emptyGrace != nil {
			emptyGrace.Stop()
		}
	}()
	var lastErr error
	sawSuccess := false
	for range bases {
		select {
		case item := <-results:
			if item.err == nil {
				sawSuccess = true
				if len(item.subjects) > 0 {
					return item.subjects, nil
				}
				// A mirror that does not implement the advanced filters can
				// answer with an empty list. Give the remaining mirrors a short
				// grace period before accepting "no results".
				if emptyGrace == nil {
					emptyGrace = time.NewTimer(600 * time.Millisecond)
					emptyGraceC = emptyGrace.C
				}
				continue
			}
			lastErr = item.err
		case <-emptyGraceC:
			return []Subject{}, nil
		case <-timer.C:
			if sawSuccess {
				return []Subject{}, nil
			}
			if subjects, err := searchSubjectsBasicFallback(keyword, opts); err == nil {
				return subjects, nil
			}
			if lastErr == nil {
				lastErr = fmt.Errorf("Bangumi search timed out")
			}
			return nil, lastErr
		}
	}
	if sawSuccess {
		return []Subject{}, nil
	}
	if subjects, err := searchSubjectsBasicFallback(keyword, opts); err == nil {
		return subjects, nil
	}
	if lastErr == nil {
		lastErr = fmt.Errorf("Bangumi search returned no results")
	}
	return nil, lastErr
}

// searchSubjectsBasicFallback keeps the search page usable when none of the
// configured mirrors implement /v0/search/subjects. It only applies to a
// keyword-only first page because the legacy endpoints cannot express the
// advanced filters or pagination.
func searchSubjectsBasicFallback(keyword string, opts SubjectSearchOptions) ([]Subject, error) {
	if keyword == "" || opts.Offset != 0 {
		return nil, fmt.Errorf("no basic search fallback")
	}
	if len(opts.Tags) > 0 || opts.AirDateStart != "" || opts.AirDateEnd != "" ||
		opts.RankMin != nil || opts.RankMax != nil || opts.ScoreMin != nil || opts.ScoreMax != nil ||
		len(opts.Weekdays) > 0 {
		return nil, fmt.Errorf("no basic search fallback")
	}
	return SearchSubjects(keyword, opts.Limit)
}

func postJSONDirect(rawURL string, payload any, out any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 4500*time.Millisecond)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, rawURL, bytes.NewReader(data))
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", userAgent)
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	resp, err := httpx.Client().Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 256))
		return fmt.Errorf("bgm.tv API HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}
	return json.NewDecoder(resp.Body).Decode(out)
}
