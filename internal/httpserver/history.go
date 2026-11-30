package httpserver

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/HanamiSakiP/u-ani/internal/controllers"
	"github.com/HanamiSakiP/u-ani/internal/db"
)

func apiHistoryRouter(w http.ResponseWriter, r *http.Request, path string) {
	switch {
	case r.Method == http.MethodGet && path == "":
		handleHistoryList(w, r)
	case r.Method == http.MethodGet && path == "show":
		handleHistoryShow(w, r)
	case r.Method == http.MethodGet && path == "progress":
		handleHistoryProgress(w, r)
	case r.Method == http.MethodPost && path == "":
		handleHistoryRecord(w, r)
	case r.Method == http.MethodDelete && path == "":
		handleHistoryDelete(w, r)
	default:
		writeError(w, http.StatusNotFound, "Not Found")
	}
}

func handleHistoryList(w http.ResponseWriter, r *http.Request) {
	payload := map[string]any{}
	if r.URL.Query().Get("sync") == "1" {
		if result, err := controllers.SyncWebDAVHistory(); err != nil {
			payload["sync_error"] = err.Error()
		} else {
			payload["sync"] = result
			payload["sync_message"] = controllers.HistorySyncSummary(result)
		}
	}
	items, err := controllers.ListWatchHistory()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	payload["items"] = items
	writeJSON(w, http.StatusOK, payload)
}

func handleHistoryShow(w http.ResponseWriter, r *http.Request) {
	subjectID, _ := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("subject_id")))
	items, err := controllers.ListWatchHistoryForShow(subjectID, r.URL.Query().Get("name"))
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	finished := 0
	for _, item := range items {
		if item.Finished {
			finished++
		}
	}
	payload := map[string]any{"items": items, "count": len(items), "finished": finished}
	if len(items) > 0 {
		payload["latest"] = items[0]
	}
	writeJSON(w, http.StatusOK, payload)
}

func handleHistoryProgress(w http.ResponseWriter, r *http.Request) {
	subjectID, _ := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("subject_id")))
	episode, _ := strconv.Atoi(strings.TrimSpace(r.URL.Query().Get("episode")))
	name := strings.TrimSpace(r.URL.Query().Get("name"))
	item, err := controllers.FindWatchHistoryProgress(
		subjectID,
		name,
		episode,
		r.URL.Query().Get("kind"),
		r.URL.Query().Get("source"),
	)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	if item == nil {
		writeJSON(w, http.StatusOK, map[string]any{"found": false})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"found": true, "item": item})
}

func handleHistoryRecord(w http.ResponseWriter, r *http.Request) {
	var body db.WatchHistory
	if err := decodeBody(r, &body); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	item, err := controllers.RecordWatchHistory(body)
	if err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"item": item})
}

func handleHistoryDelete(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	if query.Get("all") == "1" || query.Get("clear") == "1" || (query.Get("name") == "" && query.Get("subject_id") == "") {
		if err := controllers.ClearWatchHistory(); err != nil {
			writeError(w, http.StatusInternalServerError, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"cleared": true})
		return
	}
	subjectID, _ := strconv.Atoi(strings.TrimSpace(query.Get("subject_id")))
	if err := controllers.DeleteWatchHistoryGroup(
		subjectID,
		query.Get("name"),
		query.Get("kind"),
		query.Get("source"),
	); err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"deleted": true})
}
