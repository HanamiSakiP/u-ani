package openlist

import (
	"context"
	"path"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"

	"github.com/HanamiSakiP/u-ani/internal/episode"
)

var looseEpisode = regexp.MustCompile(`(?:^|[^0-9])(\d{1,3})(?:[^0-9]|$)`)

var extraFile = regexp.MustCompile(`(?:^|[^a-z])(ncop|nced|op\d*|ed\d*|pv\d*|cm\d*|menu|preview|trailer|sample)(?:[^a-z]|$)`)

var resolutionNumbers = map[int]bool{
	240: true, 360: true, 480: true, 540: true, 576: true, 720: true,
	1080: true, 1440: true, 2160: true, 264: true, 265: true,
}

// Match is one video file matched to an anime episode.
type Match struct {
	Path     string `json:"path"`
	Name     string `json:"name"`
	Size     int64  `json:"size"`
	Episode  int    `json:"episode"`
	Modified string `json:"modified"`
}

type matchCandidate struct {
	match Match
	score int
}

// MatchEpisodes searches the OpenList instance for video files belonging to
// any of names. It first uses /api/fs/search, then falls back to a bounded
// directory walk for storage drivers that do not implement search.
func (c *Client) MatchEpisodes(ctx context.Context, root string, names []string, max int) ([]Match, error) {
	names = cleanNames(names)
	if len(names) == 0 {
		return nil, nil
	}
	if max <= 0 {
		max = 200
	}
	found := map[string]matchCandidate{}
	seen := map[string]bool{}

	add := func(file File, full string) {
		if file.IsDir || !IsVideo(file.Name) || isExtraFile(file.Name) || seen[full] {
			return
		}
		seen[full] = true
		score := matchScore(full, names)
		if score == 0 {
			return
		}
		ep := episodeForFile(full, file.Name)
		if ep <= 0 || ep > 10000 {
			return
		}
		found[full] = matchCandidate{
			match: Match{
				Path:     full,
				Name:     file.Name,
				Size:     file.Size,
				Episode:  ep,
				Modified: file.Modified,
			},
			score: score,
		}
	}

	var lastErr error
	for _, name := range names {
		data, err := c.Search(ctx, root, name, 1, 200)
		if err != nil {
			lastErr = err
			continue
		}
		for _, file := range data.Content {
			parent := strings.TrimSpace(file.Parent)
			if parent == "" {
				parent = root
			}
			add(file, joinPath(parent, file.Name))
		}
	}
	if len(found) == 0 {
		walkErr := c.walkMatches(ctx, root, names, add)
		if walkErr != nil && lastErr == nil {
			lastErr = walkErr
		}
	}
	if len(found) == 0 {
		return nil, lastErr
	}

	candidates := make([]matchCandidate, 0, len(found))
	for _, candidate := range found {
		candidates = append(candidates, candidate)
	}
	sort.SliceStable(candidates, func(i, j int) bool {
		return candidates[i].match.Episode < candidates[j].match.Episode
	})
	out := make([]Match, 0, len(candidates))
	outScore := make([]int, 0, len(candidates))
	byEpisode := map[int]int{}
	for _, item := range candidates {
		if index, ok := byEpisode[item.match.Episode]; ok {
			if item.score > outScore[index] || (item.score == outScore[index] && item.match.Size > out[index].Size) {
				out[index] = item.match
				outScore[index] = item.score
			}
			continue
		}
		if len(out) >= max {
			continue
		}
		byEpisode[item.match.Episode] = len(out)
		out = append(out, item.match)
		outScore = append(outScore, item.score)
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Episode < out[j].Episode })
	return out, nil
}

func (c *Client) walkMatches(ctx context.Context, root string, names []string, add func(File, string)) error {
	type dirEntry struct {
		path  string
		depth int
	}
	queue := []dirEntry{{path: root}}
	visited := 0
	var lastErr error
	for len(queue) > 0 && visited < 60 {
		if err := ctx.Err(); err != nil {
			return err
		}
		current := queue[0]
		queue = queue[1:]
		visited++
		data, err := c.List(ctx, current.path, 1, 500, false)
		if err != nil {
			lastErr = err
			continue
		}
		for _, file := range data.Content {
			full := joinPath(current.path, file.Name)
			if file.IsDir {
				if current.depth < 3 {
					queue = append(queue, dirEntry{path: full, depth: current.depth + 1})
				}
				continue
			}
			add(file, full)
		}
	}
	return lastErr
}

func cleanNames(names []string) []string {
	seen := map[string]bool{}
	out := make([]string, 0, len(names))
	for _, name := range names {
		name = strings.TrimSpace(name)
		normalized := normalizeText(name)
		if normalized == "" || seen[normalized] {
			continue
		}
		seen[normalized] = true
		out = append(out, name)
	}
	return out
}

// matchScore returns the length of the longest configured name contained in
// the full path. A longer match (for example a season-specific title) wins
// over a shorter alias when two files claim the same episode number.
func matchScore(full string, names []string) int {
	normalizedPath := normalizeText(full)
	if normalizedPath == "" {
		return 0
	}
	score := 0
	for _, name := range names {
		normalized := normalizeText(name)
		if normalized != "" && len(normalized) > score && strings.Contains(normalizedPath, normalized) {
			score = len(normalized)
		}
	}
	return score
}

func normalizeText(value string) string {
	var builder strings.Builder
	builder.Grow(len(value))
	for _, r := range strings.ToLower(value) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			builder.WriteRune(r)
		}
	}
	return builder.String()
}

// isExtraFile filters openings, endings, previews and other non-episode
// videos so they do not get mistaken for numbered episodes.
func isExtraFile(name string) bool {
	base := strings.ToLower(strings.TrimSuffix(name, path.Ext(name)))
	if strings.Contains(base, "特别") || strings.Contains(base, "预告") || strings.Contains(base, "花絮") {
		return true
	}
	return extraFile.MatchString(base)
}

func episodeForFile(full, name string) int {
	if ep := episode.Parse(name); ep > 0 {
		return ep
	}
	if ep := looseEpisodeNumber(name); ep > 0 {
		return ep
	}
	parent := path.Base(path.Dir(full))
	if parent == "." || parent == "/" || parent == "" {
		return 0
	}
	if len(parent) <= 4 {
		if ep, err := strconv.Atoi(parent); err == nil && ep > 0 {
			return ep
		}
	}
	if ep := episode.Parse(parent); ep > 0 {
		return ep
	}
	return looseEpisodeNumber(parent)
}

// looseEpisodeNumber handles simple names such as "番剧 - 01.mkv" that the
// stricter release-title parser intentionally leaves alone.
func looseEpisodeNumber(value string) int {
	value = strings.ToLower(value)
	value = strings.TrimSuffix(value, path.Ext(value))
	matches := looseEpisode.FindAllStringSubmatchIndex(value, -1)
	for index := len(matches) - 1; index >= 0; index-- {
		match := matches[index]
		if len(match) < 4 || match[2] < 0 || match[3] < 0 {
			continue
		}
		number, err := strconv.Atoi(value[match[2]:match[3]])
		if err != nil || number <= 0 || resolutionNumbers[number] {
			continue
		}
		// Skip codec and bit-depth markers such as "x264", "10bit" or "60fps",
		// and version suffixes such as "05v2".
		if match[2] > 0 && (value[match[2]-1] == 'x' || value[match[2]-1] == 'v') {
			continue
		}
		rest := value[match[3]:]
		if rest != "" && strings.ContainsRune("pik", rune(rest[0])) {
			continue
		}
		if strings.HasPrefix(rest, "bit") || strings.HasPrefix(rest, "fps") {
			continue
		}
		return number
	}
	return 0
}

func joinPath(parent, name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return path.Clean("/" + parent)
	}
	if strings.HasPrefix(name, "/") {
		return path.Clean(name)
	}
	return path.Clean("/" + strings.Trim(parent, "/") + "/" + name)
}
