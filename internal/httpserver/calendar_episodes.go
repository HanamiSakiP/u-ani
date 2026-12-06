package httpserver

import (
	"net/http"

	"github.com/HanamiSakiP/u-ani/internal/controllers"
)

type calendarEpisodesRequest struct {
	Names []string `json:"names"`
}

// adminCalendarEpisodes refreshes the "latest released episode" values shown
// over the broadcast calendar covers. It is intentionally manual because every
// refresh performs network requests against the configured data source.
func adminCalendarEpisodes(w http.ResponseWriter, r *http.Request) {
	var body calendarEpisodesRequest
	if r.ContentLength != 0 {
		if err := decodeBody(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	result, err := controllers.RefreshCalendarEpisodes(body.Names)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}
