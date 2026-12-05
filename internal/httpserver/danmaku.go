package httpserver

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/HanamiSakiP/u-ani/internal/controllers"
	"github.com/HanamiSakiP/u-ani/internal/danmaku"
)

// apiDanmakuRouter handles the read-only danmaku endpoints used by the Web
// player. They mirror the routes exposed by KazumiWeb.
func apiDanmakuRouter(w http.ResponseWriter, r *http.Request, rest string) {
	switch rest {
	case "":
		handleDanmakuAuto(w, r)
	case "search":
		handleDanmakuSearch(w, r)
	case "episodes":
		handleDanmakuEpisodes(w, r)
	case "episode":
		handleDanmakuByEpisode(w, r)
	default:
		writeError(w, http.StatusNotFound, "Not Found")
	}
}

func handleDanmakuAuto(w http.ResponseWriter, r *http.Request) {
	bangumiID, _ := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("bangumiId")))
	episode, _ := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("episode")))
	if bangumiID <= 0 || episode <= 0 {
		writeError(w, http.StatusBadRequest, "bangumiId and episode are required")
		return
	}
	// Downloaded episodes can carry a Kazumi-style danmaku cache next to the
	// video. Use it before the network so local playback keeps working offline;
	// the player passes refresh=1 when the user explicitly reloads danmaku.
	if r.URL.Query().Get("refresh") != "1" {
		if items, animeID, ok := readCachedDanmaku(r.URL.Query().Get("path"), episode); ok {
			writeJSON(w, http.StatusOK, map[string]any{
				"bangumiId":       bangumiID,
				"episode":         episode,
				"dandanBangumiId": animeID,
				"cached":          true,
				"items":           items,
			})
			return
		}
	}
	client := danmaku.NewFromConfig()
	items, dandanID, err := client.CommentsByBangumiEpisode(r.Context(), bangumiID, episode)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	payload := map[string]any{
		"bangumiId":       bangumiID,
		"episode":         episode,
		"dandanBangumiId": dandanID,
		"items":           items,
	}
	// Not every Bangumi entry has a bgm.tv mapping on DanDanPlay. When the
	// player supplied the series title, search by title as a best-effort
	// fallback instead of showing an empty panel.
	if dandanID == 0 && len(items) == 0 {
		if keyword := strings.TrimSpace(r.URL.Query().Get("keyword")); keyword != "" {
			if animes, searchErr := client.Search(r.Context(), keyword); searchErr == nil {
				for index, anime := range animes {
					if index >= 3 || anime.AnimeID <= 1 || anime.AnimeID >= 100000 {
						break
					}
					found, fetchErr := client.CommentsByAnimeEpisode(r.Context(), anime.AnimeID, episode)
					if fetchErr != nil || len(found) == 0 {
						continue
					}
					items = found
					dandanID = anime.AnimeID
					payload["dandanBangumiId"] = dandanID
					payload["items"] = items
					payload["matchedBy"] = "title"
					delete(payload, "reason")
					break
				}
			}
		}
	}
	if dandanID == 0 {
		payload["reason"] = "dandan_bangumi_not_found"
	}
	writeJSON(w, http.StatusOK, payload)
}

// readCachedDanmaku loads <episode>.danmaku.json next to a Kazumi video. It
// rejects paths outside the managed download directory through KazumiFileAbs.
func readCachedDanmaku(rawPath string, episode int) ([]danmaku.Entry, int64, bool) {
	path := strings.TrimSpace(rawPath)
	if path == "" {
		return nil, 0, false
	}
	items, animeID, _, ok := controllers.ReadKazumiDanmakuCache(path, episode)
	return items, animeID, ok
}

func handleDanmakuSearch(w http.ResponseWriter, r *http.Request) {
	keyword := strings.TrimSpace(r.URL.Query().Get("keyword"))
	if keyword == "" {
		writeError(w, http.StatusBadRequest, "keyword is required")
		return
	}
	client := danmaku.NewFromConfig()
	items, err := client.Search(r.Context(), keyword)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func handleDanmakuEpisodes(w http.ResponseWriter, r *http.Request) {
	animeID, _ := strconv.ParseInt(strings.TrimSpace(r.URL.Query().Get("animeId")), 10, 64)
	if animeID <= 0 {
		writeError(w, http.StatusBadRequest, "animeId is required")
		return
	}
	client := danmaku.NewFromConfig()
	info, err := client.EpisodesByAnimeID(r.Context(), animeID)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"animeId": info.AnimeID,
		"items":   info.Episodes,
	})
}

func handleDanmakuByEpisode(w http.ResponseWriter, r *http.Request) {
	episodeID, _ := strconv.ParseInt(strings.TrimSpace(r.URL.Query().Get("episodeId")), 10, 64)
	if episodeID <= 0 {
		writeError(w, http.StatusBadRequest, "episodeId is required")
		return
	}
	client := danmaku.NewFromConfig()
	items, err := client.CommentsByEpisodeID(r.Context(), episodeID)
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"episodeId": episodeID,
		"items":     items,
	})
}
