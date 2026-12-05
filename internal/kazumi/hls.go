package kazumi

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/httpx"
)

// DownloadHLS downloads an HLS playlist (including AES-128 encrypted
// segments) to outputBase. It returns the final file path. The extension is
// .mp4 for fMP4 playlists and .ts otherwise. The optional concurrency value
// controls how many fragments are fetched at once, matching the "分片并发数"
// download setting; omitted or non-positive values download sequentially.
func DownloadHLS(ctx context.Context, playlistURL, outputBase string, headers map[string]string, concurrency ...int) (string, error) {
	playlist, err := loadHLSPlaylist(ctx, playlistURL, headers)
	if err != nil {
		return "", err
	}
	ext := ".ts"
	if playlist.hasMap || playlist.fmp4 {
		ext = ".mp4"
	}
	output := outputBase + ext

	workers := 1
	if len(concurrency) > 0 {
		workers = concurrency[0]
	}
	if workers < 1 {
		workers = 1
	}
	if workers > len(playlist.segments) {
		workers = len(playlist.segments)
	}

	var mapData []byte
	if playlist.mapURL != "" {
		mapData, err = fetchHLSBytes(ctx, playlist.mapURL, headers)
		if err != nil {
			return "", err
		}
	}
	var key []byte
	if playlist.key != nil {
		key, err = fetchHLSBytes(ctx, playlist.key.uri, headers)
		if err != nil {
			return "", fmt.Errorf("fetch HLS key: %w", err)
		}
	}

	parts := make([]string, len(playlist.segments))
	if err := downloadHLSSegments(ctx, outputBase, playlist, headers, key, workers, parts); err != nil {
		cleanupHLSParts(parts)
		return "", err
	}

	file, err := os.Create(output)
	if err != nil {
		cleanupHLSParts(parts)
		return "", err
	}
	fail := func(err error) (string, error) {
		_ = file.Close()
		_ = os.Remove(output)
		cleanupHLSParts(parts)
		return "", err
	}
	if len(mapData) > 0 {
		if _, err := file.Write(mapData); err != nil {
			return fail(err)
		}
	}
	for _, part := range parts {
		if part == "" {
			return fail(fmt.Errorf("HLS segment download was incomplete"))
		}
		source, err := os.Open(part)
		if err != nil {
			return fail(err)
		}
		_, copyErr := io.Copy(file, source)
		_ = source.Close()
		if copyErr != nil {
			return fail(copyErr)
		}
	}
	if err := file.Close(); err != nil {
		_ = os.Remove(output)
		cleanupHLSParts(parts)
		return "", err
	}
	cleanupHLSParts(parts)
	return output, nil
}

func downloadHLSSegments(ctx context.Context, outputBase string, playlist *hlsPlaylist, headers map[string]string, key []byte, workers int, parts []string) error {
	workCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	var next int64 = -1
	var firstErr error
	var errOnce sync.Once
	var wg sync.WaitGroup
	for worker := 0; worker < workers; worker++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for {
				if workCtx.Err() != nil {
					return
				}
				index := int(atomic.AddInt64(&next, 1))
				if index >= len(playlist.segments) {
					return
				}
				data, err := fetchHLSBytes(workCtx, playlist.segments[index], headers)
				if err == nil && playlist.key != nil {
					iv := playlist.key.iv
					if len(iv) == 0 {
						iv = make([]byte, 16)
						binary.BigEndian.PutUint64(iv[8:], uint64(index))
					}
					data, err = decryptHLS(data, key, iv)
				}
				if err != nil {
					errOnce.Do(func() {
						firstErr = fmt.Errorf("segment %d: %w", index+1, err)
						cancel()
					})
					return
				}
				part := fmt.Sprintf("%s.hls-%06d", outputBase, index)
				if err := os.WriteFile(part, data, 0o644); err != nil {
					errOnce.Do(func() {
						firstErr = fmt.Errorf("segment %d: %w", index+1, err)
						cancel()
					})
					return
				}
				parts[index] = part
			}
		}()
	}
	wg.Wait()
	if firstErr != nil {
		return firstErr
	}
	return workCtx.Err()
}

func cleanupHLSParts(parts []string) {
	for _, part := range parts {
		if part != "" {
			_ = os.Remove(part)
		}
	}
}

type hlsKey struct {
	uri string
	iv  []byte
}

type hlsPlaylist struct {
	segments []string
	key      *hlsKey
	mapURL   string
	hasMap   bool
	fmp4     bool
}

func loadHLSPlaylist(ctx context.Context, rawURL string, headers map[string]string) (*hlsPlaylist, error) {
	data, err := fetchHLSBytes(ctx, rawURL, headers)
	if err != nil {
		return nil, err
	}
	text := string(data)
	if strings.Contains(text, "#EXT-X-STREAM-INF") {
		variant, err := pickHLSVariant(rawURL, text)
		if err != nil {
			return nil, err
		}
		data, err = fetchHLSBytes(ctx, variant, headers)
		if err != nil {
			return nil, err
		}
	}
	return parseHLSMedia(rawURL, string(data))
}

func pickHLSVariant(baseURL, text string) (string, error) {
	lines := strings.Split(text, "\n")
	bestBandwidth := -1
	bestURL := ""
	for i, line := range lines {
		line = strings.TrimSpace(line)
		if !strings.HasPrefix(line, "#EXT-X-STREAM-INF:") {
			continue
		}
		bandwidth := parseHLSBandwidth(line)
		for j := i + 1; j < len(lines); j++ {
			next := strings.TrimSpace(lines[j])
			if next == "" || strings.HasPrefix(next, "#") {
				continue
			}
			if bandwidth > bestBandwidth {
				bestBandwidth = bandwidth
				bestURL = resolveHLSURL(baseURL, next)
			}
			break
		}
	}
	if bestURL == "" {
		return "", fmt.Errorf("HLS master playlist has no variants")
	}
	return bestURL, nil
}

func parseHLSBandwidth(line string) int {
	index := strings.Index(line, "BANDWIDTH=")
	if index < 0 {
		return 0
	}
	rest := line[index+len("BANDWIDTH="):]
	end := strings.IndexAny(rest, ",:")
	if end >= 0 {
		rest = rest[:end]
	}
	value, _ := strconv.Atoi(strings.TrimSpace(rest))
	return value
}

func parseHLSMedia(baseURL, text string) (*hlsPlaylist, error) {
	playlist := &hlsPlaylist{}
	sequence := 0
	for _, rawLine := range strings.Split(text, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}
		if strings.HasPrefix(line, "#EXT-X-MEDIA-SEQUENCE:") {
			sequence, _ = strconv.Atoi(strings.TrimPrefix(line, "#EXT-X-MEDIA-SEQUENCE:"))
			continue
		}
		if strings.HasPrefix(line, "#EXT-X-KEY:") {
			attrs := parseHLSAttrs(strings.TrimPrefix(line, "#EXT-X-KEY:"))
			if strings.EqualFold(attrs["METHOD"], "AES-128") && attrs["URI"] != "" {
				iv := []byte(nil)
				if rawIV := strings.TrimPrefix(attrs["IV"], "0x"); rawIV != "" {
					if decoded, err := hex.DecodeString(rawIV); err == nil && len(decoded) == 16 {
						iv = decoded
					}
				}
				playlist.key = &hlsKey{uri: resolveHLSURL(baseURL, attrs["URI"]), iv: iv}
			}
			continue
		}
		if strings.HasPrefix(line, "#EXT-X-MAP:") {
			attrs := parseHLSAttrs(strings.TrimPrefix(line, "#EXT-X-MAP:"))
			if attrs["URI"] != "" {
				playlist.hasMap = true
				playlist.mapURL = resolveHLSURL(baseURL, attrs["URI"])
				if !strings.Contains(strings.ToLower(attrs["URI"]), ".ts") {
					playlist.fmp4 = true
				}
			}
			continue
		}
		if strings.HasPrefix(line, "#") {
			continue
		}
		playlist.segments = append(playlist.segments, resolveHLSURL(baseURL, line))
	}
	if len(playlist.segments) == 0 {
		return nil, fmt.Errorf("HLS playlist has no segments")
	}
	_ = sequence
	return playlist, nil
}

func parseHLSAttrs(value string) map[string]string {
	out := map[string]string{}
	for _, part := range splitHLSAttrs(value) {
		index := strings.Index(part, "=")
		if index <= 0 {
			continue
		}
		key := strings.TrimSpace(part[:index])
		item := strings.TrimSpace(part[index+1:])
		item = strings.Trim(item, `"`)
		out[key] = item
	}
	return out
}

func splitHLSAttrs(value string) []string {
	var out []string
	var current strings.Builder
	quoted := false
	for _, ch := range value {
		switch ch {
		case '"':
			quoted = !quoted
			current.WriteRune(ch)
		case ',':
			if quoted {
				current.WriteRune(ch)
			} else {
				out = append(out, current.String())
				current.Reset()
			}
		default:
			current.WriteRune(ch)
		}
	}
	if current.Len() > 0 {
		out = append(out, current.String())
	}
	return out
}

func fetchHLSBytes(ctx context.Context, rawURL string, headers map[string]string) ([]byte, error) {
	var lastErr error
	for attempt := 0; attempt < 3; attempt++ {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		if attempt > 0 {
			timer := time.NewTimer(time.Duration(attempt) * time.Second)
			select {
			case <-ctx.Done():
				timer.Stop()
				return nil, ctx.Err()
			case <-timer.C:
			}
		}
		data, err := fetchHLSBytesOnce(ctx, rawURL, headers)
		if err == nil {
			return data, nil
		}
		lastErr = err
	}
	return nil, lastErr
}

func fetchHLSBytesOnce(ctx context.Context, rawURL string, headers map[string]string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, rawURL, nil)
	if err != nil {
		return nil, err
	}
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	if req.Header.Get("User-Agent") == "" {
		req.Header.Set("User-Agent", defaultRuleUserAgent)
	}
	resp, err := httpx.Client().Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 64<<20))
}

func decryptHLS(data, key, iv []byte) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	if len(data)%aes.BlockSize != 0 {
		return nil, fmt.Errorf("encrypted segment is not block aligned")
	}
	mode := cipher.NewCBCDecrypter(block, iv)
	out := make([]byte, len(data))
	mode.CryptBlocks(out, data)
	if padding := int(out[len(out)-1]); padding > 0 && padding <= aes.BlockSize && padding <= len(out) {
		out = out[:len(out)-padding]
	}
	return out, nil
}

func resolveHLSURL(base, reference string) string {
	parsed, err := url.Parse(strings.TrimSpace(reference))
	if err != nil {
		return reference
	}
	if parsed.IsAbs() {
		return parsed.String()
	}
	baseURL, err := url.Parse(base)
	if err != nil {
		return reference
	}
	return baseURL.ResolveReference(parsed).String()
}

// HLSOutputPath returns the preferred output path for an HLS download.
func HLSOutputPath(dir string, episode int) string {
	return filepath.Join(dir, strconv.Itoa(episode))
}

// HLSContentType reports whether a response looks like an HLS playlist.
func HLSContentType(contentType string, body []byte) bool {
	contentType = strings.ToLower(contentType)
	return strings.Contains(contentType, "mpegurl") ||
		bytes.Contains(body[:min(len(body), 64)], []byte("#EXTM3U"))
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}
