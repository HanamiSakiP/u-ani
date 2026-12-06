package httpserver

import (
	"net/http"

	"github.com/HanamiSakiP/u-ani/internal/controllers"
	"github.com/HanamiSakiP/u-ani/internal/logger"
)

type updateKazumiRequest struct {
	Names []string `json:"names"`
}

func adminUpdateKazumi(w http.ResponseWriter, r *http.Request) {
	var body updateKazumiRequest
	if r.ContentLength != 0 {
		if err := decodeBody(r, &body); err != nil {
			writeError(w, http.StatusBadRequest, err.Error())
			return
		}
	}
	async := r.URL.Query().Get("async") != "0"
	if async {
		go func(names []string) {
			result, err := controllers.UpdateFromKazumi(names)
			if err != nil {
				logger.Warning("kazumi update failed: %v", err)
				return
			}
			logger.Info("kazumi update finished: %d bangumi, %d started, %d skipped, %d failed",
				result.Bangumi, result.Started, result.Skipped, result.Failed)
		}(append([]string(nil), body.Names...))
		writeJSON(w, http.StatusAccepted, map[string]any{"updated": "started", "async": true})
		return
	}
	result, err := controllers.UpdateFromKazumi(body.Names)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, result)
}
