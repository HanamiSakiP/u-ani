package httpserver

import (
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
)

func TestHistoryAPI(t *testing.T) {
	setupHTTPTest(t)
	server := httptest.NewServer(Handler())
	defer server.Close()

	record := map[string]any{
		"subject_id": 101, "bangumi_name": "葬送的芙莉莲", "display_name": "葬送的芙莉莲",
		"cover":   "https://lain.bgm.tv/pic/cover/l/test.jpg",
		"episode": 3, "episode_title": "第 3 集", "kind": "online",
		"source": "mikan", "source_name": "Mikan", "source_url": "https://example.test/anime",
		"episode_index": 2, "progress": 120, "duration": 1440, "updated_time": 100,
	}
	resp := request(t, server, http.MethodPost, "/api/history", record, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("record status = %d", resp.StatusCode)
	}
	resp.Body.Close()

	resp = request(t, server, http.MethodGet, "/api/history", nil, "")
	payload := decodeJSON(t, resp)
	items, _ := payload["items"].([]any)
	if len(items) != 1 {
		t.Fatalf("history items = %#v", payload["items"])
	}
	item, _ := items[0].(map[string]any)
	if item["key"] == "" || item["count"] != float64(1) {
		t.Fatalf("history item = %#v", item)
	}

	query := url.Values{
		"kind":       {"online"},
		"subject_id": {"101"},
		"name":       {"葬送的芙莉莲"},
		"episode":    {"3"},
		"source":     {"mikan"},
	}.Encode()
	resp = request(t, server, http.MethodGet, "/api/history/progress?"+query, nil, "")
	payload = decodeJSON(t, resp)
	if payload["found"] != true {
		t.Fatalf("progress payload = %#v", payload)
	}

	for _, showQuery := range []string{
		"subject_id=101",
		"name=" + url.QueryEscape("葬送的芙莉莲"),
	} {
		resp = request(t, server, http.MethodGet, "/api/history/show?"+showQuery, nil, "")
		payload = decodeJSON(t, resp)
		if payload["count"] != float64(1) || payload["finished"] != float64(0) {
			t.Fatalf("show payload (%s) = %#v", showQuery, payload)
		}
		showItems, _ := payload["items"].([]any)
		if len(showItems) != 1 {
			t.Fatalf("show items (%s) = %#v", showQuery, payload["items"])
		}
		showItem, _ := showItems[0].(map[string]any)
		if showItem["episode"] != float64(3) || showItem["finished"] != false {
			t.Fatalf("show item (%s) = %#v", showQuery, showItem)
		}
	}

	deleteQuery := url.Values{
		"kind":       {"online"},
		"subject_id": {"101"},
		"name":       {"葬送的芙莉莲"},
		"source":     {"mikan"},
	}.Encode()
	resp = request(t, server, http.MethodDelete, "/api/history?"+deleteQuery, nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("delete status = %d", resp.StatusCode)
	}
	resp.Body.Close()

	resp = request(t, server, http.MethodGet, "/api/history", nil, "")
	payload = decodeJSON(t, resp)
	if items, _ := payload["items"].([]any); len(items) != 0 {
		t.Fatalf("history should be empty: %#v", payload["items"])
	}

	resp = request(t, server, http.MethodDelete, "/api/history?all=1", nil, "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("clear status = %d", resp.StatusCode)
	}
	resp.Body.Close()
}

func TestWebDAVSyncHistorySetting(t *testing.T) {
	setupHTTPTest(t)
	server := httptest.NewServer(Handler())
	defer server.Close()

	resp := request(t, server, http.MethodPatch, "/api/admin/webdav", map[string]any{"sync_history": false}, testToken)
	payload := decodeJSON(t, resp)
	if payload["sync_history"] != false {
		t.Fatalf("sync_history = %#v", payload["sync_history"])
	}

	resp = request(t, server, http.MethodPatch, "/api/admin/webdav", map[string]any{"sync_history": true}, testToken)
	payload = decodeJSON(t, resp)
	if payload["sync_history"] != true {
		t.Fatalf("sync_history = %#v", payload["sync_history"])
	}
}
