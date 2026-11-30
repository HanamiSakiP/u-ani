package httpserver

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/HanamiSakiP/u-ani/internal/bgmtv"
	"github.com/HanamiSakiP/u-ani/internal/controllers"
)

// handleBangumiSearch mirrors KazumiWeb's /api/bangumi/search endpoint. It
// accepts a keyword and/or advanced filters and returns the same card shape
// used by 推荐 / 时间表 so the search grid can reuse the detail dialog.
func handleBangumiSearch(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	keyword := strings.TrimSpace(query.Get("keyword"))
	sort := query.Get("sort")
	switch sort {
	case "heat", "rank", "score", "match":
	default:
		sort = "heat"
	}
	tags := []string{}
	for _, tag := range query["tag"] {
		if tag = strings.TrimSpace(tag); tag != "" {
			tags = append(tags, tag)
		}
	}
	weekdays := []int{}
	for _, raw := range strings.Split(query.Get("weekday"), ",") {
		raw = strings.TrimSpace(raw)
		if raw == "" {
			continue
		}
		day, err := strconv.Atoi(raw)
		if err == nil && day >= 1 && day <= 7 {
			weekdays = append(weekdays, day)
		}
	}

	start, end := "", ""
	if raw := strings.TrimSpace(query.Get("airDate")); raw != "" {
		parts := strings.Split(raw, "..")
		if len(parts) != 2 || !validSearchDate(parts[0]) || !validSearchDate(parts[1]) {
			writeError(w, http.StatusBadRequest, "airDate must be YYYY-MM-DD..YYYY-MM-DD")
			return
		}
		start, end = parts[0], parts[1]
	}
	rankMin, rankMax, err := parseSearchIntRange(query.Get("rank"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "rank must be min..max")
		return
	}
	scoreMin, scoreMax, err := parseSearchFloatRange(query.Get("score"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "score must be min..max")
		return
	}
	hasFilter := len(tags) > 0 || start != "" || rankMin != nil || rankMax != nil ||
		scoreMin != nil || scoreMax != nil || len(weekdays) > 0
	if keyword == "" && !hasFilter {
		writeError(w, http.StatusBadRequest, "keyword or filters are required")
		return
	}
	offset, _ := strconv.Atoi(query.Get("offset"))
	if offset < 0 {
		offset = 0
	}
	limit, _ := strconv.Atoi(query.Get("limit"))
	if limit <= 0 || limit > 50 {
		limit = 20
	}

	subjects, err := bgmtv.SearchSubjectsFiltered(bgmtv.SubjectSearchOptions{
		Keyword:      keyword,
		Offset:       offset,
		Limit:        limit,
		Sort:         sort,
		Tags:         tags,
		AirDateStart: start,
		AirDateEnd:   end,
		RankMin:      rankMin,
		RankMax:      rankMax,
		ScoreMin:     scoreMin,
		ScoreMax:     scoreMax,
		Weekdays:     weekdays,
	})
	if err != nil {
		writeError(w, http.StatusBadGateway, err.Error())
		return
	}
	items := make([]map[string]any, 0, len(subjects))
	covers := make([]string, 0, len(subjects))
	for i := range subjects {
		items = append(items, subjectPayload(&subjects[i], false))
		if cover := cardCover(subjects[i].Images); cover != "" {
			covers = append(covers, cover)
		}
	}
	if len(covers) > 0 {
		go controllers.EnsureCovers(covers)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"items":    enrichDownloadedItems(items),
		"rawCount": len(subjects),
		"keyword":  keyword,
		"offset":   offset,
		"sort":     sort,
	})
}

func validSearchDate(value string) bool {
	_, err := time.Parse("2006-01-02", value)
	return err == nil
}

func parseSearchIntRange(raw string) (*int, *int, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" || !strings.Contains(raw, "..") {
		return nil, nil, nil
	}
	parts := strings.Split(raw, "..")
	if len(parts) != 2 {
		return nil, nil, nil
	}
	var minValue, maxValue *int
	if value := strings.TrimSpace(parts[0]); value != "" {
		parsed, err := strconv.Atoi(value)
		if err != nil {
			return nil, nil, err
		}
		minValue = &parsed
	}
	if value := strings.TrimSpace(parts[1]); value != "" {
		parsed, err := strconv.Atoi(value)
		if err != nil {
			return nil, nil, err
		}
		maxValue = &parsed
	}
	if minValue == nil && maxValue == nil {
		return nil, nil, nil
	}
	return minValue, maxValue, nil
}

func parseSearchFloatRange(raw string) (*float64, *float64, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" || !strings.Contains(raw, "..") {
		return nil, nil, nil
	}
	parts := strings.Split(raw, "..")
	if len(parts) != 2 {
		return nil, nil, nil
	}
	var minValue, maxValue *float64
	if value := strings.TrimSpace(parts[0]); value != "" {
		parsed, err := strconv.ParseFloat(value, 64)
		if err != nil {
			return nil, nil, err
		}
		minValue = &parsed
	}
	if value := strings.TrimSpace(parts[1]); value != "" {
		parsed, err := strconv.ParseFloat(value, 64)
		if err != nil {
			return nil, nil, err
		}
		maxValue = &parsed
	}
	if minValue == nil && maxValue == nil {
		return nil, nil, nil
	}
	return minValue, maxValue, nil
}
