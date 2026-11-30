package httpserver

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/bgmtv"
)

func TestBangumiSearchHandler(t *testing.T) {
	setupHTTPTest(t)
	var gotBody struct {
		Keyword string `json:"keyword"`
		Sort    string `json:"sort"`
		Filter  struct {
			Tag        []string `json:"tag"`
			AirDate    []string `json:"air_date"`
			Rank       []string `json:"rank"`
			Rating     []string `json:"rating"`
			AirWeekday []int    `json:"air_weekday"`
		} `json:"filter"`
	}
	apiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v0/search/subjects" || r.Method != http.MethodPost {
			http.NotFound(w, r)
			return
		}
		if err := json.NewDecoder(r.Body).Decode(&gotBody); err != nil {
			t.Fatal(err)
		}
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": []map[string]any{{
				"id": 101, "name": "Test", "name_cn": "测试番剧", "date": "2024-01-06",
				"images": map[string]string{"large": "https://lain.bgm.tv/x.jpg"},
				"rating": map[string]any{"score": 8.4, "rank": 20, "total": 300},
			}},
		})
	}))
	defer apiServer.Close()
	oldBase := bgmtv.APIBase
	bgmtv.APIBase = apiServer.URL
	defer func() { bgmtv.APIBase = oldBase }()

	server := httptest.NewServer(Handler())
	defer server.Close()

	path := "/api/bangumi/search?keyword=test&sort=score&tag=%E6%97%A5%E6%9C%AC&airDate=2024-01-01..2024-04-01&rank=1..500&score=7..9.5&weekday=1,6&offset=20&limit=20"
	resp := request(t, server, http.MethodGet, path, nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d", resp.StatusCode)
	}
	body := decodeJSON(t, resp)
	items, _ := body["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("items = %#v", body)
	}
	item, _ := items[0].(map[string]any)
	if item["name_cn"] != "测试番剧" || item["score"] != 8.4 {
		t.Fatalf("item = %#v", item)
	}
	if body["rawCount"] != float64(1) {
		t.Fatalf("rawCount = %#v", body["rawCount"])
	}
	if gotBody.Keyword != "test" || gotBody.Sort != "score" {
		t.Fatalf("body = %#v", gotBody)
	}
	if strings.Join(gotBody.Filter.Tag, ",") != "日本" {
		t.Fatalf("tags = %#v", gotBody.Filter.Tag)
	}
	if strings.Join(gotBody.Filter.AirDate, ",") != ">=2024-01-01,<2024-04-01" {
		t.Fatalf("air_date = %#v", gotBody.Filter.AirDate)
	}
	if strings.Join(gotBody.Filter.Rank, ",") != ">=1,<=500" || strings.Join(gotBody.Filter.Rating, ",") != ">=7.0,<=9.5" {
		t.Fatalf("rank/rating = %#v / %#v", gotBody.Filter.Rank, gotBody.Filter.Rating)
	}
	if len(gotBody.Filter.AirWeekday) != 2 || gotBody.Filter.AirWeekday[0] != 1 || gotBody.Filter.AirWeekday[1] != 6 {
		t.Fatalf("air_weekday = %#v", gotBody.Filter.AirWeekday)
	}
}

func TestBangumiSearchHandlerRequiresKeywordOrFilter(t *testing.T) {
	setupHTTPTest(t)
	server := httptest.NewServer(Handler())
	defer server.Close()
	resp := request(t, server, http.MethodGet, "/api/bangumi/search", nil, "")
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("status = %d", resp.StatusCode)
	}
}
