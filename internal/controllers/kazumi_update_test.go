package controllers

import (
	"testing"

	"github.com/HanamiSakiP/u-ani/internal/kazumi"
)

func TestParseKazumiEpisodeName(t *testing.T) {
	cases := []struct {
		name  string
		value string
		want  int
	}{
		{name: "chinese", value: "第12集", want: 12},
		{name: "english prefix", value: "EP05", want: 5},
		{name: "subtitle group", value: "【字幕组】葬送的芙莉莲 - 07", want: 7},
		{name: "resolution only", value: "1080p", want: 0},
		{name: "dimensions", value: "1920x1080", want: 0},
		{name: "empty", value: "  ", want: 0},
	}
	for _, tc := range cases {
		if got := parseKazumiEpisodeName(tc.value); got != tc.want {
			t.Errorf("%s: parseKazumiEpisodeName(%q) = %d, want %d", tc.name, tc.value, got, tc.want)
		}
	}
}

func TestKazumiEpisodeNumberFallsBackToIndex(t *testing.T) {
	names := []string{"第一话", "EP 03"}
	if got := kazumiEpisodeNumber(names, 0); got != 1 {
		t.Fatalf("index 0 = %d, want 1", got)
	}
	if got := kazumiEpisodeNumber(names, 1); got != 3 {
		t.Fatalf("index 1 = %d, want 3", got)
	}
	if got := kazumiEpisodeNumber(names, 5); got != 6 {
		t.Fatalf("out of range = %d, want 6", got)
	}
}

func TestKazumiNameScore(t *testing.T) {
	names := []string{"葬送的芙莉莲", "sousou no frieren"}
	if got := kazumiNameScore(names, "葬送的芙莉莲"); got != 10000 {
		t.Fatalf("exact alias score = %d, want 10000", got)
	}
	if got := kazumiNameScore(names, "葬送的芙莉莲 第二季"); got == 0 {
		t.Fatal("expected a positive score for a containing alias")
	}
	if got := kazumiNameScore(names, "完全无关的番剧"); got != 0 {
		t.Fatalf("unrelated score = %d, want 0", got)
	}
}

func TestBestKazumiRoad(t *testing.T) {
	roads := []kazumi.Road{
		{Name: "line-1", URLs: []string{"a"}},
		{Name: "line-2", URLs: []string{"a", "b", "c"}},
		{Name: "empty"},
	}
	best := bestKazumiRoad(roads)
	if best == nil || best.Name != "line-2" {
		t.Fatalf("bestKazumiRoad = %#v, want line-2", best)
	}
	if got := bestKazumiRoad(nil); got != nil {
		t.Fatalf("bestKazumiRoad(nil) = %#v, want nil", got)
	}
}
